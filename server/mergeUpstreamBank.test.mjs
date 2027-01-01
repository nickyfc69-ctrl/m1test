/** Upstream bank merge gates (2027-01-01, imm2tech/m1test rev.22).
 *  npx tsx server/mergeUpstreamBank.test.mjs
 *
 *  Ours 6,000 + 939 upstream-only (940 minus stem duplicate
 *  Q-DRV27-064) = 6,939. Explanation upgrade applies to the 2,788
 *  core-identical shared questions only; the 292 core-differing rows
 *  keep our core/explanation (upstreamReconcile2027.ts). QC honesty:
 *  299 FB/Drive "teacher review 0" imports are REVIEW_REQUIRED, 640
 *  keep APPROVED as upstream provenance only. AI QC records
 *  (3,278 passed / 169 fixed / 33 suspect) are preserved untouched.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getAuthDatabase } from './db.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getProtectedQuestionById,
  getQuestionBankAggregateStats,
  listQuestionMetadataIndex,
  toSanitizedPublicQuestion,
} from './secureQuestionStore.ts';
import {
  UPSTREAM_MERGE_2027_QUESTIONS,
  UPSTREAM_MERGE_DROPPED_STEM_DUP_ID,
  UPSTREAM_MERGE_REBALANCED_IDS,
  UPSTREAM_MERGE_SEVERE_LENGTH_FIX_IDS,
  normalizeQuestionStem,
} from './questionBank/upstreamMerge2027.ts';
import {
  UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS,
  UPSTREAM_EXPLANATION_UPGRADE_2027_BY_SUBJECT,
  UPSTREAM_EXPLANATION_UPGRADE_2027_COUNT,
} from './questionBank/upstreamExplanationUpgrade2027.ts';
import { UPSTREAM_RECONCILE_2027 } from './questionBank/upstreamReconcile2027.ts';

let passed = 0, failed = 0;
const check = (n, c, x = '') => { if (c) { passed++; console.log(`  ok - ${n}`); } else { failed++; console.error(`  FAIL - ${n} ${x}`); } };

const EXPECTED_BY_SUBJECT = {
  math: 1269, science: 1184, english: 1160,
  thai: 1118, social: 1123, aptitude: 1085,
};
const importedIds = new Set(UPSTREAM_MERGE_2027_QUESTIONS.map((q) => q.id));

// ---- fresh seed ----
const db = getAuthDatabase(':memory:');
ensureProtectedQuestionBankSeeded(db);
const rows = db.prepare('SELECT * FROM protected_questions ORDER BY subject,id').all();
const byId = new Map(rows.map((r) => [r.id, r]));

check('seed data has 939 imported questions', UPSTREAM_MERGE_2027_QUESTIONS.length === 939,
  `got ${UPSTREAM_MERGE_2027_QUESTIONS.length}`);
check('fresh seed total 6939', rows.length === 6939, `got ${rows.length}`);
for (const [subject, expected] of Object.entries(EXPECTED_BY_SUBJECT)) {
  const n = rows.filter((r) => r.subject === subject).length;
  check(`${subject} total ${expected}`, n === expected, `got ${n}`);
}
check('stem duplicate dropped', !byId.has(UPSTREAM_MERGE_DROPPED_STEM_DUP_ID));
check('our stem-duplicate original kept', byId.has('q-x26-sci-044'));
check('all imported ids present', [...importedIds].every((id) => byId.has(id)));

for (const key of [
  'V3_3_11_UPSTREAM_MERGE_BANK_939_2027',
  'V3_3_12_UPSTREAM_EXPLANATION_UPGRADE_2788_2027',
]) {
  const mig = db.prepare('SELECT key FROM app_migrations WHERE key = ?').get(key);
  check(`migration recorded ${key}`, !!mig);
}

// ---- QC honesty: exact counts ----
const qcCount = (status) => rows.filter((r) => r.qc_status === status).length;
check('REVIEW_REQUIRED exact 3779 (3480 ours + 299 teacher-review-0 imports)',
  qcCount('REVIEW_REQUIRED') === 3779, `got ${qcCount('REVIEW_REQUIRED')}`);
check('APPROVED exact 3120 (2480 ours + 640 upstream-provenance imports)',
  qcCount('APPROVED') === 3120, `got ${qcCount('APPROVED')}`);
check('AUTO_VALIDATED exact 40', qcCount('AUTO_VALIDATED') === 40, `got ${qcCount('AUTO_VALIDATED')}`);
const imported = rows.filter((r) => importedIds.has(r.id));
check('imported REVIEW_REQUIRED 299',
  imported.filter((r) => r.qc_status === 'REVIEW_REQUIRED').length === 299);
check('imported APPROVED 640',
  imported.filter((r) => r.qc_status === 'APPROVED').length === 640);
check('every imported APPROVED records upstream provenance (not our Human QC)',
  imported.filter((r) => r.qc_status === 'APPROVED')
    .every((r) => /upstream provenance \(imm2tech\/m1test rev\.22/.test(r.qc_notes_json)
      && /not Human QC by this team/.test(r.qc_notes_json)));
check('every imported REVIEW_REQUIRED keeps teacher review 0 note',
  imported.filter((r) => r.qc_status === 'REVIEW_REQUIRED')
    .every((r) => /teacher review 0/.test(r.qc_notes_json)));

// ---- AI QC preserved ----
const aiQc = db.prepare('SELECT * FROM ai_qc_reviews').all();
const aiByStatus = aiQc.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
check('ai_qc_reviews total 3480', aiQc.length === 3480, `got ${aiQc.length}`);
check('AI_QC_PASSED 3278', aiByStatus.AI_QC_PASSED === 3278, JSON.stringify(aiByStatus));
check('AI_QC_FIXED 169', aiByStatus.AI_QC_FIXED === 169, JSON.stringify(aiByStatus));
check('AI_QC_SUSPECT 33 unchanged', aiByStatus.AI_QC_SUSPECT === 33, JSON.stringify(aiByStatus));
check('all 33 suspects still REVIEW_REQUIRED',
  aiQc.filter((r) => r.status === 'AI_QC_SUSPECT')
    .every((r) => byId.get(r.question_id)?.qc_status === 'REVIEW_REQUIRED'));

// ---- explanation upgrade: 2788 applied, 292 reconcile untouched by map ----
check('explanation map count 2788', UPSTREAM_EXPLANATION_UPGRADE_2027_COUNT === 2788);
let mapEntries = 0, mapApplied = 0;
const mapIds = new Set();
for (const [subject, bySubjectId] of Object.entries(UPSTREAM_EXPLANATION_UPGRADE_2027_BY_SUBJECT)) {
  for (const [id, explanation] of Object.entries(bySubjectId)) {
    mapEntries++;
    mapIds.add(id);
    const row = byId.get(id);
    if (row && row.subject === subject && row.explanation === explanation) mapApplied++;
  }
}
check('explanation map entries 2788', mapEntries === 2788, `got ${mapEntries}`);
check('all 2788 upgraded explanations applied', mapApplied === 2788, `got ${mapApplied}`);
check('reconcile list 292', UPSTREAM_RECONCILE_2027.length === 292,
  `got ${UPSTREAM_RECONCILE_2027.length}`);
check('reconcile answer-text differs 27',
  UPSTREAM_RECONCILE_2027.filter((r) => r.answerTextDiffers).length === 27);
check('no reconcile id is in the explanation map',
  UPSTREAM_RECONCILE_2027.every((r) => !mapIds.has(r.id)));
check('no imported id is in the explanation map',
  [...importedIds].every((id) => !mapIds.has(id)));
// 6 AI_QC_FIXED explanations: upstream detailed text patched so the
// erroneous clause our AI QC removed does not come back.
check('patched AI-QC explanation ids = 6', UPSTREAM_EXPLANATION_PATCHED_AI_QC_IDS.length === 6);
const ERRONEOUS_CLAUSES = {
  'q-eng-034': 'I would like',
  'q-tha-017': 'ช้างหลวง',
  'q-tha-019': 'ในข้อ ข',
  'q-tha-045': 'ปลาร้า = ปลามัจฉะ',
  'q-tha-059': 'เดี๋ยว!',
  'q-soc-065': 'เปลี่ยนจตุสดมภ์เป็นเสนาบดี',
};
for (const [id, clause] of Object.entries(ERRONEOUS_CLAUSES)) {
  check(`patched explanation ${id} drops erroneous clause`,
    !!byId.get(id) && !byId.get(id).explanation.includes(clause));
}

// ---- dedupe: imported normalized stems collide with nothing else ----
const stemOwner = new Map();
let importedStemCollisions = 0;
for (const r of rows) {
  const stem = normalizeQuestionStem(r.question_text);
  if (importedIds.has(r.id) && stemOwner.has(stem)) importedStemCollisions++;
  if (!stemOwner.has(stem)) stemOwner.set(stem, r.id);
}
check('imported stems deduped against existing bank', importedStemCollisions === 0,
  `got ${importedStemCollisions}`);

// ---- severe length bias fixed in imported set; balance reported ----
check('severe-length fix list 20', UPSTREAM_MERGE_SEVERE_LENGTH_FIX_IDS.length === 20);
const severeImported = imported.filter((r) => {
  const ch = JSON.parse(r.choices_json);
  const lens = ch.map((c) => [...c].length);
  const longestDistractor = Math.max(...lens.filter((_, i) => i !== r.correct_index));
  return lens[r.correct_index] > longestDistractor
    && lens[r.correct_index] > 1.6 * longestDistractor;
});
check('severe length bias in imported set = 0', severeImported.length === 0,
  severeImported.map((r) => r.id).join(','));
check('rebalanced ids 115', UPSTREAM_MERGE_REBALANCED_IDS.length === 115,
  `got ${UPSTREAM_MERGE_REBALANCED_IDS.length}`);
const importedPos = [0, 0, 0, 0];
imported.forEach((r) => importedPos[r.correct_index]++);
check(`imported answer positions [237,247,239,216] (was [233,323,231,152] pre-merge)`,
  JSON.stringify(importedPos) === JSON.stringify([237, 247, 239, 216]),
  `got ${importedPos.join('/')}`);
const allPos = [0, 0, 0, 0];
rows.forEach((r) => allPos[r.correct_index]++);
console.log(`  all-bank answer positions=${allPos.join('/')}`);
check('all-bank answer positions balanced within 60',
  Math.max(...allPos) - Math.min(...allPos) <= 60, allPos.join('/'));

// ---- illustrations preserved; stats count stored only ----
const storedIllustrated = rows.filter(
  (r) => r.illustration_type && r.illustration_type !== 'none' && r.illustration_data_json
).length;
const stats = getQuestionBankAggregateStats(db);
console.log(`  illustrated stored=${storedIllustrated} stats=${stats.illustratedCount}`);
check('illustrated >= 3107 (pre-merge stored count preserved)', storedIllustrated >= 3107,
  `got ${storedIllustrated}`);
check('illustratedCount equals stored count (no overcount)',
  stats.illustratedCount === storedIllustrated,
  `stats ${stats.illustratedCount} vs stored ${storedIllustrated}`);
check('stats total 6939', stats.total === 6939, `got ${stats.total}`);

// ---- QC report covers the whole bank (LIMIT 5000 removed) ----
const report = getOrComputeAcademicQcReport(db, true);
check('QC report totalQuestions 6939 (no 5000 cap)', report.totalQuestions === 6939,
  `got ${report.totalQuestions}`);

// ---- no answer leak in public payload builders ----
for (const sampleId of [[...importedIds][0], [...mapIds][0]]) {
  const full = getProtectedQuestionById(db, sampleId);
  const pub = toSanitizedPublicQuestion(full);
  check(`sanitized payload ${sampleId} has no correctIndex/explanation/acceptedAnswers`,
    !('correctIndex' in pub) && !('explanation' in pub) && !('acceptedAnswers' in pub)
      && !('answerCheckRule' in pub));
}
const meta = listQuestionMetadataIndex(db, { limit: 5, offset: 0 });
check('metadata index carries no stem/choices/answer/explanation',
  meta.length === 5 && meta.every((m) => !('question' in m) && !('choices' in m)
    && !('correctIndex' in m) && !('explanation' in m)));

// ---- idempotent reseed (same db object) ----
const snapshot = (database) => database
  .prepare('SELECT * FROM protected_questions ORDER BY id').all()
  .map((r) => JSON.stringify(r)).join('|');
const before = snapshot(db);
ensureProtectedQuestionBankSeeded(db);
check('reseed idempotent (same db)', snapshot(db) === before);

// ---- old-DB simulation: 6,000-row DB -> merge migrations -> 6,939 ----
// Seed a file DB, roll it back to the pre-merge state (delete the 939
// imports + both merge migration keys), plant a custom row whose stem
// duplicates one import (must be skipped, custom row preserved), then
// reopen with a fresh db object so the migrations run again.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-upstream-bank-'));
const dbPath = path.join(tmpDir, 'old.db');
try {
  let fileDb = getAuthDatabase(dbPath);
  ensureProtectedQuestionBankSeeded(fileDb);
  const delImport = fileDb.prepare('DELETE FROM protected_questions WHERE id = ?');
  for (const id of importedIds) delImport.run(id);
  fileDb.prepare(
    "DELETE FROM app_migrations WHERE key IN ('V3_3_11_UPSTREAM_MERGE_BANK_939_2027','V3_3_12_UPSTREAM_EXPLANATION_UPGRADE_2788_2027')"
  ).run();
  const oldCount = fileDb.prepare('SELECT COUNT(*) AS n FROM protected_questions').get().n;
  check('old DB simulated at 6000', oldCount === 6000, `got ${oldCount}`);

  const dupTarget = UPSTREAM_MERGE_2027_QUESTIONS[0];
  fileDb.prepare(`
    INSERT INTO protected_questions (
      id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
      question_text, choices_json, correct_index, accepted_answers_json,
      explanation, hint, recommended_seconds, active,
      illustration_type, illustration_data_json, explanation_illustration_data_json,
      qc_status, qc_notes_json, source_tag, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SECURE_EXAM', 'mcq', ?, ?, ?, NULL, ?, ?, 60, 1,
      'none', NULL, NULL, 'REVIEW_REQUIRED', '[]', 'ADMIN_CUSTOM', ?, ?)
  `).run(
    'custom-stem-dup-1', 'CUSTOM-STEM-DUP-1', dupTarget.subject, dupTarget.topic,
    dupTarget.subtopic, dupTarget.difficulty, dupTarget.gradeLevel,
    dupTarget.question, JSON.stringify(dupTarget.choices), dupTarget.correctIndex,
    dupTarget.explanation, dupTarget.hint,
    new Date().toISOString(), new Date().toISOString()
  );
  fileDb.close();

  fileDb = getAuthDatabase(dbPath);
  ensureProtectedQuestionBankSeeded(fileDb);
  const migratedCount = fileDb.prepare('SELECT COUNT(*) AS n FROM protected_questions').get().n;
  // 6000 old + 1 custom + 938 imports (1 stem-skipped) = 6939
  check('old DB migrated 6000 -> 6939 (incl. custom, 1 import stem-skipped)',
    migratedCount === 6939, `got ${migratedCount}`);
  check('custom stem-duplicate row preserved',
    !!fileDb.prepare("SELECT id FROM protected_questions WHERE id='custom-stem-dup-1'").get());
  check('stem-duplicated import skipped on old DB',
    !fileDb.prepare('SELECT id FROM protected_questions WHERE id = ?').get(dupTarget.id));
  const aiOld = fileDb.prepare('SELECT COUNT(*) AS n FROM ai_qc_reviews').get().n;
  check('old DB ai_qc_reviews still 3480', aiOld === 3480, `got ${aiOld}`);

  // Idempotent across reopen: migrations gated, snapshot unchanged.
  const snap1 = snapshot(fileDb);
  fileDb.close();
  fileDb = getAuthDatabase(dbPath);
  ensureProtectedQuestionBankSeeded(fileDb);
  check('migration idempotent across reopen', snapshot(fileDb) === snap1);
  fileDb.close();
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\nmergeUpstreamBank: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
