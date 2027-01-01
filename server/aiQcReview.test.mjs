/** AI QC re-review migration gates. npx tsx server/aiQcReview.test.mjs */
import { getAuthDatabase } from './db.ts';
import { ensureProtectedQuestionBankSeeded } from './secureQuestionStore.ts';
import { AI_QC_MATH_FIXES, AI_QC_MATH_SUSPECTS, AI_QC_MATH_REVIEWED_COUNT } from './questionBank/aiQcMath2026.ts';
import { AI_QC_SCIENCE_FIXES, AI_QC_SCIENCE_SUSPECTS, AI_QC_SCIENCE_REVIEWED_COUNT } from './questionBank/aiQcScience2026.ts';
import { AI_QC_ENGLISH_FIXES, AI_QC_ENGLISH_SUSPECTS, AI_QC_ENGLISH_REVIEWED_COUNT } from './questionBank/aiQcEnglish2026.ts';
import { AI_QC_THAI_FIXES, AI_QC_THAI_SUSPECTS, AI_QC_THAI_REVIEWED_COUNT } from './questionBank/aiQcThai2026.ts';
import { AI_QC_SOCIAL_FIXES, AI_QC_SOCIAL_SUSPECTS, AI_QC_SOCIAL_REVIEWED_COUNT } from './questionBank/aiQcSocial2026.ts';
import { AI_QC_APTITUDE_FIXES, AI_QC_APTITUDE_SUSPECTS, AI_QC_APTITUDE_REVIEWED_COUNT } from './questionBank/aiQcAptitude2026.ts';
import { UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS } from './questionBank/upstreamExplanationUpgrade2027.ts';

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log(`  ok - ${n}`); } else { failed++; console.error(`  FAIL - ${n} ${x}`); } };

const SUBJECTS = [
  ['math', AI_QC_MATH_FIXES, AI_QC_MATH_SUSPECTS, AI_QC_MATH_REVIEWED_COUNT],
  ['science', AI_QC_SCIENCE_FIXES, AI_QC_SCIENCE_SUSPECTS, AI_QC_SCIENCE_REVIEWED_COUNT],
  ['english', AI_QC_ENGLISH_FIXES, AI_QC_ENGLISH_SUSPECTS, AI_QC_ENGLISH_REVIEWED_COUNT],
  ['thai', AI_QC_THAI_FIXES, AI_QC_THAI_SUSPECTS, AI_QC_THAI_REVIEWED_COUNT],
  ['social', AI_QC_SOCIAL_FIXES, AI_QC_SOCIAL_SUSPECTS, AI_QC_SOCIAL_REVIEWED_COUNT],
  ['aptitude', AI_QC_APTITUDE_FIXES, AI_QC_APTITUDE_SUSPECTS, AI_QC_APTITUDE_REVIEWED_COUNT],
];

const declaredTotal = SUBJECTS.reduce((a, [, , , n]) => a + n, 0);
check('declared reviewed total 3480', declaredTotal === 3480, `got ${declaredTotal}`);

const db = getAuthDatabase(':memory:');
ensureProtectedQuestionBankSeeded(db);

const mig = db.prepare("SELECT key FROM app_migrations WHERE key='V3_3_9_AI_QC_2026'").get();
check('V3_3_9 migration recorded', !!mig);

const reviews = db.prepare('SELECT * FROM ai_qc_reviews').all();
check('ai_qc_reviews total 3480', reviews.length === 3480, `got ${reviews.length}`);
const byStatus = {};
for (const r of reviews) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
const expectedFixed = SUBJECTS.reduce((a, [, f]) => a + Object.keys(f).length, 0);
const expectedSuspect = SUBJECTS.reduce((a, [, , s]) => a + Object.keys(s).length, 0);
check(`AI_QC_FIXED ${expectedFixed}`, byStatus.AI_QC_FIXED === expectedFixed, JSON.stringify(byStatus));
check(`AI_QC_SUSPECT ${expectedSuspect}`, byStatus.AI_QC_SUSPECT === expectedSuspect, JSON.stringify(byStatus));
check('AI_QC_PASSED remainder', byStatus.AI_QC_PASSED === 3480 - expectedFixed - expectedSuspect, JSON.stringify(byStatus));
check('reviewer recorded', reviews.every((r) => r.reviewer === 'AI-QC-2026-12-22' && r.reviewed_at));
check('fixed/suspect notes present', reviews
  .filter((r) => r.status !== 'AI_QC_PASSED')
  .every((r) => r.note && r.note.trim().length > 0));

for (const [subject, fixes, suspects, reviewedCount] of SUBJECTS) {
  const rows = reviews.filter((r) => r.subject === subject);
  check(`${subject} reviewed ${reviewedCount}`, rows.length === reviewedCount, `got ${rows.length}`);
  check(`${subject} fixed ${Object.keys(fixes).length}`,
    rows.filter((r) => r.status === 'AI_QC_FIXED').length === Object.keys(fixes).length);
  check(`${subject} suspect ${Object.keys(suspects).length}`,
    rows.filter((r) => r.status === 'AI_QC_SUSPECT').length === Object.keys(suspects).length);
}

// Human QC untouched: every AI-reviewed question is still REVIEW_REQUIRED.
const notPending = db.prepare(
  `SELECT COUNT(*) AS n FROM ai_qc_reviews a
   JOIN protected_questions q ON q.id = a.question_id
   WHERE q.qc_status <> 'REVIEW_REQUIRED'`
).get();
check('qc_status untouched (all REVIEW_REQUIRED)', notPending.n === 0, `got ${notPending.n}`);
const pending = db.prepare(
  "SELECT COUNT(*) AS n FROM protected_questions WHERE qc_status='REVIEW_REQUIRED'"
).get();
// 3,480 AI-QC'd originals + 299 upstream-merge imports whose upstream
// note says "teacher review 0" (2027-01-01) = 3,779. The AI-QC'd set
// itself is unchanged (checked above via ai_qc_reviews).
check('REVIEW_REQUIRED still 3779 (3480 + 299 merge imports)', pending.n === 3779, `got ${pending.n}`);

// Fixes actually applied to the bank.
let fixesApplied = 0, fixesMissing = 0;
for (const [, fixes] of SUBJECTS) {
  for (const [id, fix] of Object.entries(fixes)) {
    const row = db.prepare(
      'SELECT question_text, choices_json, correct_index, explanation, hint FROM protected_questions WHERE id = ?'
    ).get(id);
    if (!row) { fixesMissing++; continue; }
    // Upstream merge (2027-01-01): for 6 core-identical AI_QC_FIXED
    // rows the short fixed explanation was superseded by the upstream
    // detailed explanation, patched to keep the AI QC correction
    // (UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS; mergeUpstreamBank.test
    // asserts the erroneous clauses are gone). All other fix fields
    // must still match exactly.
    const explanationSuperseded = UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS.includes(id);
    const ok =
      (fix.questionText === undefined || row.question_text === fix.questionText) &&
      (fix.choices === undefined || row.choices_json === JSON.stringify(fix.choices)) &&
      (fix.correctIndex === undefined || row.correct_index === fix.correctIndex) &&
      (fix.explanation === undefined || explanationSuperseded || row.explanation === fix.explanation) &&
      (fix.hint === undefined || row.hint === fix.hint);
    if (ok) fixesApplied++; else fixesMissing++;
  }
}
check(`all ${expectedFixed} fixes applied`, fixesApplied === expectedFixed && fixesMissing === 0,
  `applied=${fixesApplied} missing=${fixesMissing}`);

// No fix moves correctIndex (answer-position balance preserved).
const moves = SUBJECTS.flatMap(([, f]) => Object.values(f)).filter((f) => f.correctIndex !== undefined);
check('no correctIndex moves', moves.length === 0, `got ${moves.length}`);

// Migration idempotent: reseeding changes nothing.
const snapshot = () => JSON.stringify({
  q: db.prepare('SELECT id,question_text,choices_json,correct_index,explanation,hint,qc_status FROM protected_questions ORDER BY id').all(),
  a: db.prepare('SELECT * FROM ai_qc_reviews ORDER BY question_id').all(),
});
const before = snapshot();
ensureProtectedQuestionBankSeeded(db);
check('reseed idempotent', before === snapshot());

console.log(`\naiQcReview: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
