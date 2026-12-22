/**
 * Integration tests for QC batch review. Run with:
 *   npx tsx server/qcBatchRoutes.test.mjs
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerQcBatchRoutes, stratifiedPick, computeFlags, stemKeyOf } from './qcBatchRoutes.ts';

let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  ok - ${name}`); }
  else { failed++; console.error(`  FAIL - ${name} ${extra}`); }
};
const eq = (name, a, b) => check(name, a === b, `(expected ${b}, got ${a})`);

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE protected_questions (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, subject TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT '', subtopic TEXT NOT NULL DEFAULT '',
    difficulty TEXT NOT NULL DEFAULT 'NORMAL',
    grade_level TEXT NOT NULL DEFAULT 'P6', pool TEXT NOT NULL DEFAULT 'SECURE_EXAM',
    question_type TEXT NOT NULL DEFAULT 'mcq', question_text TEXT NOT NULL,
    choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL DEFAULT 0,
    explanation TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    qc_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    qc_notes_json TEXT NOT NULL DEFAULT '[]', source_tag TEXT,
    created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
  );
`);
const ins = db.prepare(`INSERT INTO protected_questions
  (id, code, subject, topic, difficulty, grade_level, question_text, choices_json,
   correct_index, explanation, hint, active, qc_status)
  VALUES (?, ?, ?, 'หัวข้อ', ?, ?, ?, ?, ?, 'เฉลยอธิบาย', ?, ?, ?)`);
// 60 math REVIEW_REQUIRED across grades/difficulties
const diffs = ['BASIC', 'NORMAL', 'HARD', 'EXPERT'];
for (let i = 0; i < 60; i++) {
  ins.run(`m${i}`, `MAT-${i}`, 'math', diffs[i % 4], ['P4', 'P5', 'P6'][i % 3],
    `โจทย์คณิตข้อที่ ${i} เท่ากับเท่าใด`,
    JSON.stringify(['10', '20', '30', '40']), i % 4, 'คิดทีละขั้น', 1, 'REVIEW_REQUIRED');
}
// flagged: length bias + hint leak + near duplicate pair
ins.run('flag1', 'SCI-1', 'science', 'NORMAL', 'P6', 'ข้อใดถูกต้องเกี่ยวกับการสังเคราะห์แสง',
  JSON.stringify(['พืชสร้างอาหารเองได้โดยใช้แสงแดด น้ำ และแก๊สคาร์บอนไดออกไซด์', 'ใช่', 'ไม่ใช่', 'บางครั้ง']),
  0, 'คำตอบคือพืชสร้างอาหารเองได้โดยใช้แสงแดด น้ำ และแก๊สคาร์บอนไดออกไซด์', 1, 'REVIEW_REQUIRED');
ins.run('dup1', 'SCI-2', 'science', 'NORMAL', 'P5', 'น้ำมีจุดเดือดกี่องศาเซลเซียสที่ความดันปกติ 100',
  JSON.stringify(['100', '90', '80', '70']), 0, 'คิด', 1, 'REVIEW_REQUIRED');
ins.run('dup2', 'SCI-3', 'science', 'NORMAL', 'P5', 'น้ำมีจุดเดือดกี่องศาเซลเซียสที่ความดันปกติ 90',
  JSON.stringify(['100', '90', '80', '70']), 0, 'คิด', 1, 'REVIEW_REQUIRED');
// already approved / rejected
ins.run('done1', 'MAT-D1', 'math', 'NORMAL', 'P6', 'ข้ออนุมัติแล้ว',
  JSON.stringify(['ก', 'ข', 'ค', 'ง']), 0, 'คิด', 1, 'APPROVED');
ins.run('done2', 'MAT-D2', 'math', 'NORMAL', 'P6', 'ข้อปฏิเสธแล้ว',
  JSON.stringify(['ก', 'ข', 'ค', 'ง']), 0, 'คิด', 0, 'REJECTED');

const auditLog = [];
const app = express();
app.use(express.json());
const router = express.Router();
registerQcBatchRoutes(router, {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ error: 'no uid' });
    req.verifiedPrincipal = {
      id: uid, role: req.headers['x-test-role'] || 'STUDENT',
      status: 'ACTIVE', displayName: req.headers['x-test-name'] || '',
    };
    next();
  },
  logAudit: (p) => auditLog.push(p),
  getClientIp: () => '127.0.0.1',
  nowFn: () => Date.UTC(2026, 11, 22, 12, 0, 0),
});
app.use('/api', router);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

async function call(method, path, { uid = 'admin-1', role = 'SUPER_ADMIN', name = 'พอล', body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(uid ? { 'x-test-uid': uid } : {}),
      'x-test-role': role, 'x-test-name': encodeURIComponent(name),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text };
}
const statusOf = (id) => db.prepare('SELECT qc_status, active FROM protected_questions WHERE id = ?').get(id);

/* unit: flags + stratified */
{
  const counts = new Map([['k', 2]]);
  const f = computeFlags(['คำตอบที่ยาวมากมากมากมาก', 'สั้น', 'สั้น', 'สั้น'], 0, 'ใบ้คำตอบที่ยาวมากมากมากมาก', 'k', counts);
  eq('flag severe length bias', f.lengthBias, 'severe');
  check('flag hint contains answer', f.hintContainsAnswer);
  check('flag near duplicate', f.nearDuplicate);
  eq('stemKey ignores numbers', stemKeyOf('ข้อ 12 เท่าใด'), stemKeyOf('ข้อ 99 เท่าใด'));
  const rows = Array.from({ length: 90 }, (_, i) => ({
    grade_level: ['P4', 'P5', 'P6'][i % 3], difficulty: 'NORMAL', i,
  }));
  const picked = stratifiedPick(rows, 30, 'sequential');
  eq('stratified size', picked.length, 30);
  for (const g of ['P4', 'P5', 'P6']) {
    eq(`stratified ${g} balanced`, picked.filter((r) => r.grade_level === g).length, 10);
  }
}

/* auth */
eq('student forbidden stats', (await call('GET', '/admin/qc/stats', { role: 'STUDENT' })).status, 403);
eq('student forbidden batch-review', (await call('POST', '/admin/qc/batch-review', {
  role: 'STUDENT', body: { action: 'approve', ids: ['m0'], attestation: true },
})).status, 403);
eq('done1 untouched by student', statusOf('m0').qc_status, 'REVIEW_REQUIRED');

/* stats */
{
  const { data } = await call('GET', '/admin/qc/stats');
  eq('stats remaining', data.stats.remaining, 63);
  eq('stats math remaining', data.stats.bySubject.math.remaining, 60);
  eq('stats approved', data.stats.approved, 1);
  eq('stats rejected', data.stats.rejected, 1);
  check('stats byGrade present', data.stats.byGrade.P4 > 0);
  check('stats byDifficulty present', data.stats.byDifficulty.BASIC > 0);
}

/* batch fetch + flags */
{
  const { data } = await call('GET', '/admin/qc/batch?subject=math&size=20&mode=sequential');
  eq('batch size 20', data.questions.length, 20);
  eq('batch remaining math', data.remaining, 60);
  check('batch has correctIndex+explanation', data.questions[0].explanation.length > 0);
  const sci = await call('GET', '/admin/qc/batch?subject=science&size=20&mode=sequential');
  const flag1 = sci.data.questions.find((q) => q.id === 'flag1');
  check('science length bias flagged', flag1.flags.lengthBias !== 'none', JSON.stringify(flag1.flags));
  check('science hint leak flagged', flag1.flags.hintContainsAnswer);
  const dup = sci.data.questions.find((q) => q.id === 'dup1');
  check('near duplicate flagged', dup.flags.nearDuplicate);
  eq('invalid subject 400', (await call('GET', '/admin/qc/batch?subject=nope')).status, 400);
}

/* attestation required */
eq('no attestation 400', (await call('POST', '/admin/qc/batch-review', {
  body: { action: 'approve', ids: ['m0'] },
})).status, 400);
eq('m0 still pending', statusOf('m0').qc_status, 'REVIEW_REQUIRED');

/* batch approve + note + idempotent + skip non-pending */
{
  const ids = Array.from({ length: 20 }, (_, i) => `m${i}`);
  const { data } = await call('POST', '/admin/qc/batch-review', {
    body: { action: 'approve', ids: [...ids, 'done1', 'ghost'], attestation: true, subject: 'math', notes: { m0: 'ตรวจแล้ว' } },
  });
  eq('batch approve changed', data.changed, 20);
  eq('batch approve skipped done+ghost', data.skipped, 2);
  eq('m0 approved active', `${statusOf('m0').qc_status}/${statusOf('m0').active}`, 'APPROVED/1');
  const note = db.prepare('SELECT qc_notes_json FROM protected_questions WHERE id = ?').get('m0').qc_notes_json;
  check('note stored with reviewer', note.includes('ตรวจแล้ว'));
  const again = await call('POST', '/admin/qc/batch-review', {
    body: { action: 'approve', ids, attestation: true, subject: 'math' },
  });
  eq('idempotent re-submit changed 0', again.data.changed, 0);
  eq('idempotent re-submit skipped 20', again.data.skipped, 20);
  check('audit logged with ids', auditLog.some((a) =>
    a.eventType === 'ADMIN_QC_BATCH_REVIEWED' && a.detail.includes('changed=20') && a.detail.includes('m0')));
  const hist = db.prepare('SELECT COUNT(*) AS n FROM qc_batch_reviews').get();
  check('qc_batch_reviews rows recorded', hist.n >= 2);
}

/* reject excludes from pool (active=0) */
{
  const { data } = await call('POST', '/admin/qc/batch-review', {
    body: { action: 'reject', ids: ['flag1'], attestation: true, subject: 'science' },
  });
  eq('reject changed', data.changed, 1);
  eq('rejected inactive', `${statusOf('flag1').qc_status}/${statusOf('flag1').active}`, 'REJECTED/0');
}

/* approve-rest guards */
eq('approve-rest needs confirm', (await call('POST', '/admin/qc/approve-rest', {
  body: { subject: 'math', sampleIds: Array.from({ length: 20 }, (_, i) => `m${i}`), attestation: true },
})).status, 400);
eq('approve-rest sample too small', (await call('POST', '/admin/qc/approve-rest', {
  body: { subject: 'math', sampleIds: ['m0', 'm1'], attestation: true, confirm: true },
})).status, 400);
eq('approve-rest unreviewed sample 409', (await call('POST', '/admin/qc/approve-rest', {
  body: { subject: 'science', sampleIds: Array.from({ length: 10 }, (_, i) => `m${i}`), attestation: true, confirm: true },
})).status, 409);
{
  const { data } = await call('POST', '/admin/qc/approve-rest', {
    body: {
      subject: 'math',
      sampleIds: Array.from({ length: 20 }, (_, i) => `m${i}`),
      attestation: true, confirm: true,
    },
  });
  eq('approve-rest changed remaining math', data.changed, 40);
  eq('math remaining now 0', data.stats.bySubject.math.remaining, 0);
  check('approve-rest audit mode', auditLog.some((a) => a.detail.includes('approve_rest')));
}

/* CSV export */
{
  const { status, text } = await call('GET', '/admin/qc/export.csv');
  eq('csv 200', status, 200);
  check('csv has subject rows', text.includes('subject,math,'));
  check('csv has history', text.includes('approve_rest'));
  eq('csv student forbidden', (await call('GET', '/admin/qc/export.csv', { role: 'STUDENT' })).status, 403);
}

server.close();
console.log(`\nqcBatchRoutes: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
