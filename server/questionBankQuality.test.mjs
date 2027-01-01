/** Question bank quality gates. npx tsx server/questionBankQuality.test.mjs */
import { getAuthDatabase } from './db.ts';
import { ensureProtectedQuestionBankSeeded } from './secureQuestionStore.ts';
import { SOCIAL_LENGTH_FIX_2026 } from './questionBank/socialLengthFix2026.ts';
import { SEVERE_LENGTH_FIX_2026 } from './questionBank/severeLengthFix2026.ts';
import { HINT_LEAK_FIX_2026 } from './questionBank/hintLeakFix2026.ts';

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log(`  ok - ${n}`); } else { failed++; console.error(`  FAIL - ${n} ${x}`); } };

const db = getAuthDatabase(':memory:');
ensureProtectedQuestionBankSeeded(db);
const rows = db.prepare('SELECT * FROM protected_questions ORDER BY subject,id').all();
const norm = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
const subjects = [...new Set(rows.map((r) => r.subject))];

// 6,000 ours + 939 upstream merge (2027-01-01) = 6,939.
check('total 6939', rows.length === 6939, `got ${rows.length}`);
const EXPECTED_BY_SUBJECT = { math: 1269, science: 1184, english: 1160, thai: 1118, social: 1123, aptitude: 1085 };
for (const subj of subjects) {
  const rs = rows.filter((r) => r.subject === subj);
  check(`${subj} ${EXPECTED_BY_SUBJECT[subj]}`, rs.length === EXPECTED_BY_SUBJECT[subj], `got ${rs.length}`);
  const pos = [0, 0, 0, 0];
  let severe = 0, bias = 0, explMissing = 0, hintMissing = 0;
  for (const r of rs) {
    const ch = JSON.parse(r.choices_json);
    pos[r.correct_index]++;
    const lens = ch.map((c) => [...c].length);
    const cl = lens[r.correct_index];
    const avg = lens.filter((_, i) => i !== r.correct_index).reduce((a, b) => a + b, 0) / 3;
    if (cl > avg * 1.85 && cl - avg >= 12) severe++;
    if (cl > avg * 1.5 && cl - avg >= 8) bias++;
    if (!r.explanation?.trim() || [...r.explanation].length < 20) explMissing++;
    if (!r.hint?.trim()) hintMissing++;
    if (ch.length !== 4 || ch.some((c) => !String(c).trim())) check(`${r.id} choices valid`, false);
  }
  // position balance: every slot within 8% of an even quarter
  const quarter = rs.length / 4;
  check(`${subj} answer positions balanced ${pos.join('/')}`,
    pos.every((p) => p >= quarter * 0.92 && p <= quarter * 1.08));
  console.log(`  ${subj}: pos=${pos.join('/')} lengthBias=${bias} severe=${severe}`);
  if (subj === 'social') check('social length bias <= 10', bias <= 10, `got ${bias}`);
  check(`${subj} severe length bias <= 5`, severe <= 5, `got ${severe}`);
  check(`${subj} explanations present`, explMissing === 0, `got ${explMissing}`);
  check(`${subj} hints present`, hintMissing === 0, `got ${hintMissing}`);
  // exact duplicate stems (keeping symbols/digits, only whitespace-normalized)
  const stems = new Map();
  for (const r of rs) {
    const k = r.question_text.replace(/\s+/g, ' ').trim().toLowerCase();
    stems.set(k, [...(stems.get(k) || []), r.id]);
  }
  const dups = [...stems.values()].filter((v) => v.length > 1);
  check(`${subj} no exact duplicate stems`, dups.length === 0, JSON.stringify(dups.slice(0, 3)));
}

// Curated fixes preserve correct text and cover their sets
check('social fix covers 255', Object.keys(SOCIAL_LENGTH_FIX_2026).length === 255,
  `got ${Object.keys(SOCIAL_LENGTH_FIX_2026).length}`);
check('severe fix covers 110', Object.keys(SEVERE_LENGTH_FIX_2026).length === 110,
  `got ${Object.keys(SEVERE_LENGTH_FIX_2026).length}`);
check('hint fix at least 30', Object.keys(HINT_LEAK_FIX_2026).length >= 30,
  `got ${Object.keys(HINT_LEAK_FIX_2026).length}`);

// Rewritten hints must not contain correct choice text
const byId = new Map(rows.map((r) => [r.id, r]));
let hintStillLeaks = 0;
for (const [id, hint] of Object.entries(HINT_LEAK_FIX_2026)) {
  const r = byId.get(id);
  if (!r) { check(`hint fix id exists ${id}`, false); continue; }
  const corr = norm(JSON.parse(r.choices_json)[r.correct_index]);
  if (corr.length >= 4 && norm(hint).includes(corr)) hintStillLeaks++;
  // AI QC (V3_3_9) may supersede an older hint fix with a newer hint.
  if (r.hint !== hint && id !== 'q-soc-023') check(`hint fix applied ${id}`, false);
}
check('rewritten hints do not leak', hintStillLeaks === 0, `got ${hintStillLeaks}`);

// Migration idempotent: seeding again changes nothing
const before = db.prepare('SELECT id,choices_json,correct_index,hint,qc_status FROM protected_questions ORDER BY id').all()
  .map((r) => JSON.stringify(r)).join('|');
ensureProtectedQuestionBankSeeded(db);
const after = db.prepare('SELECT id,choices_json,correct_index,hint,qc_status FROM protected_questions ORDER BY id').all()
  .map((r) => JSON.stringify(r)).join('|');
check('reseed idempotent', before === after);
const mig = db.prepare("SELECT key FROM app_migrations WHERE key='V3_3_7_QBANK_QUALITY_2026'").get();
check('V3_3_7 migration recorded', !!mig);
const mig8 = db.prepare("SELECT key FROM app_migrations WHERE key='V3_3_8_EXPANSION_1000_2026'").get();
check('V3_3_8 migration recorded', !!mig8);

// QC status not faked: REVIEW_REQUIRED still present in bulk
const review = rows.filter((r) => r.qc_status === 'REVIEW_REQUIRED').length;
console.log(`  REVIEW_REQUIRED=${review}`);
check('REVIEW_REQUIRED not mass-approved', review >= 3000, `got ${review}`);

console.log(`\nquestionBankQuality: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
