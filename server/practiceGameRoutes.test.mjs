/**
 * Tests for main-bank Bomb Defusal serving. Run with:
 *   npx tsx server/practiceGameRoutes.test.mjs
 * In-memory SQLite + fake requireVerifiedUser (x-test-uid header).
 */
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { registerPracticeGameRoutes, serveBombBatch } from './practiceGameRoutes.ts';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.error(`  FAIL - ${name} ${extra}`);
  }
}

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE protected_questions (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL, question_text TEXT NOT NULL,
    choices_json TEXT NOT NULL, correct_index INTEGER NOT NULL,
    explanation TEXT NOT NULL DEFAULT '', illustration_type TEXT,
    illustration_data_json TEXT, active INTEGER NOT NULL DEFAULT 1,
    qc_status TEXT NOT NULL DEFAULT 'APPROVED', question_type TEXT NOT NULL DEFAULT 'mcq',
    difficulty TEXT NOT NULL DEFAULT 'NORMAL'
  );
`);
const insert = db.prepare(
  `INSERT INTO protected_questions
   (id, subject, question_text, choices_json, correct_index, explanation, illustration_type, illustration_data_json, difficulty)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
);
const subjects = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
for (const subject of subjects) {
  for (let i = 0; i < 40; i++) {
    insert.run(
      `${subject}-${i}`,
      subject,
      `คำถาม ${subject} ข้อที่ ${i} คำตอบคือข้อใด`,
      JSON.stringify([`ถูก-${i}`, `ลวงก-${i}`, `ลวงข-${i}`, `ลวงค-${i}`]),
      0,
      `เฉลยข้อ ${i}`,
      i === 0 ? 'geometry' : 'none',
      i === 0 ? JSON.stringify({ shape: 'triangle', correctIndex: 0 }) : null,
      i % 10 === 9 ? 'EXPERT' : 'NORMAL'
    );
  }
}
// Inconvertible rows that must never be served.
insert.run('bad-1', 'math', 'ข้อใดถูก', JSON.stringify(['ถูกทุกข้อ', 'ก', 'ข', 'ค']), 0, '', 'none', null, 'NORMAL');
insert.run('bad-2', 'math', 'จากบทความข้างต้น ข้อใดถูก', JSON.stringify(['ก', 'ข', 'ค', 'ง']), 0, '', 'none', null, 'NORMAL');

// --- batch uniqueness + balance + subject filter ---
const b1 = serveBombBatch(db, 'u1', 'math', 30, []);
check('math batch size 30', b1.statements.length === 30, `got ${b1.statements.length}`);
check('batch ids unique', new Set(b1.statements.map((s) => s.id)).size === 30);
check('all math subject', b1.statements.every((s) => s.subject === 'math'));
check(
  'true/false balanced 15/15',
  b1.statements.filter((s) => s.isTrue).length === 15 &&
    b1.statements.filter((s) => !s.isTrue).length === 15
);
check(
  'true statements propose correct choice',
  b1.statements.filter((s) => s.isTrue).every((s) => s.statement.includes('“ถูก-'))
);
check(
  'false statements propose a distractor',
  b1.statements.filter((s) => !s.isTrue).every((s) => s.statement.includes('“ลวง'))
);
check('no correctIndex leaked', b1.statements.every((s) => !('correctIndex' in s)));
check('pool size excludes EXPERT (38 incl. 2 unconvertible)', b1.poolSize === 38, `got ${b1.poolSize}`);

// --- seen exclusion across batches (server-side persistence) ---
const b2 = serveBombBatch(db, 'u1', 'math', 30, []);
const overlap = b2.statements.filter((s) => b1.statements.some((x) => x.id === s.id));
check('second batch: only cycle-reset fill may overlap run ids', b2.cycleReset === true);
check(
  'second batch avoids last 20 served',
  b2.statements.every((s) => !b1.statements.slice(-20).some((x) => x.id === s.id)),
  `overlap=${overlap.length}`
);

// --- client seenIds exclusion ---
const clientSeen = Array.from({ length: 35 }, (_, i) => `science-${i}`);
const b3 = serveBombBatch(db, 'u2', 'science', 30, clientSeen);
check(
  'client seenIds excluded (reset keeps them out)',
  b3.statements.every((s) => !clientSeen.includes(s.id)) || b3.statements.length <= 5,
  `got ${b3.statements.length}`
);

// --- lang deck = english + thai only ---
const b4 = serveBombBatch(db, 'u3', 'lang', 30, []);
check(
  'lang deck only english/thai',
  b4.statements.every((s) => s.subject === 'english' || s.subject === 'thai')
);
check('lang pool 72 (2 subjects x36)', b4.poolSize === 72, `got ${b4.poolSize}`);

// --- all deck covers 6 subjects pool ---
const b5 = serveBombBatch(db, 'u4', 'all', 30, []);
check('all pool 218', b5.poolSize === 218, `got ${b5.poolSize}`);
check('all batch unique', new Set(b5.statements.map((s) => s.id)).size === 30);

// --- exhaustion: drain a deck fully, then reset notice ---
let drained = new Set();
let resetSeen = false;
for (let round = 0; round < 6; round++) {
  const batch = serveBombBatch(db, 'u5', 'math', 30, []);
  if (batch.cycleReset) resetSeen = true;
  batch.statements.forEach((s) => drained.add(s.id));
}
check('exhaustion triggers cycleReset', resetSeen);
check('drained covers most of pool', drained.size >= 34, `got ${drained.size}`);

// --- HTTP endpoint: auth + shape ---
const app = express();
app.use(express.json());
const router = express.Router();
registerPracticeGameRoutes(router, {
  db,
  requireVerifiedUser: () => (req, res, next) => {
    const uid = req.headers['x-test-uid'];
    if (!uid) return res.status(401).json({ ok: false, error: 'unauth' });
    req.verifiedPrincipal = { id: String(uid), status: 'ACTIVE' };
    next();
  },
  logAudit: () => {},
  getClientIp: () => '127.0.0.1',
});
app.use('/api', router);
const server = app.listen(0);
const port = server.address().port;
try {
  const unauth = await fetch(`http://127.0.0.1:${port}/api/game/bomb/statements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deck: 'math', count: 10 }),
  });
  check('unauthenticated rejected 401', unauth.status === 401);

  const res = await fetch(`http://127.0.0.1:${port}/api/game/bomb/statements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-test-uid': 'http-user' },
    body: JSON.stringify({ deck: 'lang', count: 10, seenIds: ['english-1'] }),
  });
  const data = await res.json();
  check('endpoint ok', res.status === 200 && data.ok === true);
  check('endpoint returns 10', data.statements?.length === 10);
  check('endpoint honours seenIds', !data.statements.some((s) => s.id === 'english-1'));
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
