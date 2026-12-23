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
// AI QC records (separate from Human QC)
{
  const insAi = db.prepare(
    'INSERT INTO ai_qc_reviews (question_id, subject, status, reviewer, reviewed_at, note) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insAi.run('m0', 'math', 'AI_QC_SUSPECT', 'AI-QC-2026-12-22', '2026-12-22T00:00:00.000Z', 'น่าสงสัย');
  insAi.run('m1', 'math', 'AI_QC_FIXED', 'AI-QC-2026-12-22', '2026-12-22T00:00:00.000Z', 'แก้แล้ว');
  insAi.run('m2', 'math', 'AI_QC_PASSED', 'AI-QC-2026-12-22', '2026-12-22T00:00:00.000Z', '');
}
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
  eq('stats aiQc total', data.stats.aiQc.total, 3);
  eq('stats aiQc suspect', data.stats.aiQc.suspect, 1);
  eq('stats aiQc math fixed', data.stats.aiQc.bySubject.math.fixed, 1);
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
  const suspectBatch = await call('GET', '/admin/qc/batch?subject=math&size=20&mode=sequential&aiQc=suspect');
  eq('aiQc suspect filter size', suspectBatch.data.questions.length, 1);
  eq('aiQc suspect badge', suspectBatch.data.questions[0].aiQc.status, 'AI_QC_SUSPECT');
  eq('aiQc suspect note', suspectBatch.data.questions[0].aiQc.note, 'น่าสงสัย');
  eq('invalid aiQc filter 400', (await call('GET', '/admin/qc/batch?aiQc=nope')).status, 400);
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


/* guided sample 60 + approve-rest excludes AI suspect */
{
  // 25 aptitude REVIEW_REQUIRED: 2 suspect, 5 fixed, 18 passed
  for (let i = 0; i < 25; i++) {
    ins.run(`a${i}`, `APT-${i}`, 'aptitude', diffs[i % 4], ['P4', 'P5', 'P6'][i % 3],
      `โจทย์ความถนัดข้อที่ ${i} ข้อใดถูกต้อง`,
      JSON.stringify(['ก1', 'ข2', 'ค3', 'ง4']), i % 4, 'คิดทีละขั้น', 1, 'REVIEW_REQUIRED');
  }
  const insAi = db.prepare(
    'INSERT INTO ai_qc_reviews (question_id, subject, status, reviewer, reviewed_at, note) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (let i = 0; i < 25; i++) {
    const st = i < 2 ? 'AI_QC_SUSPECT' : i < 7 ? 'AI_QC_FIXED' : 'AI_QC_PASSED';
    insAi.run(`a${i}`, 'aptitude', st, 'AI-QC-2026-12-22', '2026-12-22T00:00:00.000Z', st === 'AI_QC_SUSPECT' ? 'รอคนตัดสิน' : '');
  }
  eq('guided student forbidden', (await call('GET', '/admin/qc/guided-sample', { role: 'STUDENT' })).status, 403);
  const g1 = await call('GET', '/admin/qc/guided-sample');
  const aptSample = g1.data.questions.filter((q) => q.subject === 'aptitude');
  eq('guided aptitude exactly 10', aptSample.length, 10);
  check('guided excludes suspect', aptSample.every((q) => q.aiQc?.status !== 'AI_QC_SUSPECT' && q.id !== 'a0' && q.id !== 'a1'));
  eq('guided mixes 3 AI-fixed', aptSample.filter((q) => q.aiQc?.status === 'AI_QC_FIXED').length, 3);
  eq('guided mixes 7 AI-passed', aptSample.filter((q) => q.aiQc?.status === 'AI_QC_PASSED').length, 7);
  eq('guided grade spread all grades', new Set(aptSample.map((q) => q.gradeLevel)).size, 3);
  check('guided difficulty spread >=3', new Set(aptSample.map((q) => q.difficulty)).size >= 3);
  check('guided payload has stem/choices/correct/explanation',
    aptSample.every((q) => q.stem && q.choices.length === 4 && q.explanation));
  // persisted: reload returns same pending ids
  const g2 = await call('GET', '/admin/qc/guided-sample');
  eq('guided reload same ids',
    JSON.stringify(g2.data.questions.filter((q) => q.subject === 'aptitude').map((q) => q.id).sort()),
    JSON.stringify(aptSample.map((q) => q.id).sort()));
  // progress in stats
  const st1 = (await call('GET', '/admin/qc/stats')).data.stats.bySubject.aptitude;
  eq('progress samplePending 10', st1.samplePending, 10);
  eq('progress sampleDone false', st1.sampleDone, false);
  eq('progress suspectRemaining 2', st1.suspectRemaining, 2);
  eq('progress willApprove 23', st1.willApprove, 23);
  // approve-rest blocked before sample done (no sampleIds, guided not done)
  eq('approve-rest blocked before sample', (await call('POST', '/admin/qc/approve-rest', {
    body: { subject: 'aptitude', sampleIds: [], attestation: true, confirm: true },
  })).status, 409);
  // attestation enforced on guided submit
  eq('guided submit no attestation 400', (await call('POST', '/admin/qc/batch-review', {
    body: { action: 'approve', ids: aptSample.map((q) => q.id), mode: 'guided_sample' },
  })).status, 400);
  // reject 1 sample -> top-up replacement on reload
  const rejectId = aptSample[0].id;
  await call('POST', '/admin/qc/batch-review', {
    body: { action: 'reject', ids: [rejectId], attestation: true, mode: 'guided_sample' },
  });
  const g3 = await call('GET', '/admin/qc/guided-sample');
  const apt3 = g3.data.questions.filter((q) => q.subject === 'aptitude');
  eq('guided top-up back to 10 pending', apt3.length, 10);
  check('guided top-up excludes rejected+suspect',
    apt3.every((q) => q.id !== rejectId && q.aiQc?.status !== 'AI_QC_SUSPECT'));
  // approve the 10 sample
  const appr = await call('POST', '/admin/qc/batch-review', {
    body: { action: 'approve', ids: apt3.map((q) => q.id), attestation: true, mode: 'guided_sample' },
  });
  eq('guided sample approved 10', appr.data.changed, 10);
  const st2 = (await call('GET', '/admin/qc/stats')).data.stats.bySubject.aptitude;
  eq('progress sampleApproved 10', st2.sampleApproved, 10);
  eq('progress sampleDone true', st2.sampleDone, true);
  // remaining: 25 - 1 rejected - 10 approved = 14, of which 2 suspect
  eq('progress remaining 14', st2.remaining, 14);
  eq('progress willApprove 12', st2.willApprove, 12);
  // approve-rest via guided proof, suspects excluded
  const rest = await call('POST', '/admin/qc/approve-rest', {
    body: { subject: 'aptitude', sampleIds: [], attestation: true, confirm: true },
  });
  eq('approve-rest changed excludes suspect', rest.data.changed, 12);
  eq('approve-rest suspectExcluded 2', rest.data.suspectExcluded, 2);
  eq('suspect a0 still REVIEW_REQUIRED', statusOf('a0').qc_status, 'REVIEW_REQUIRED');
  eq('suspect a1 still REVIEW_REQUIRED', statusOf('a1').qc_status, 'REVIEW_REQUIRED');
  eq('aptitude remaining = suspects only', rest.data.stats.bySubject.aptitude.remaining, 2);
  // idempotent
  const rest2 = await call('POST', '/admin/qc/approve-rest', {
    body: { subject: 'aptitude', sampleIds: [], attestation: true, confirm: true },
  });
  eq('approve-rest idempotent changed 0', rest2.data.changed, 0);
  eq('approve-rest idempotent suspectExcluded 2', rest2.data.suspectExcluded, 2);
  check('guided audit recorded', auditLog.some((a) => a.detail.includes('guided_sample')));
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
