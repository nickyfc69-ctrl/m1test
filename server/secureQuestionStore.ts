import { DatabaseSync } from 'node:sqlite';
import {
  DIFFICULTY_ORDER,
  MAX_QUESTION_BANK_CAPACITY,
  SUBJECTS,
  isSecureExamMode,
  mapDifficultyToLevel6,
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  AnswerCheckRule,
  Difficulty,
  ExamModeType,
  GradeLevel,
  IllustrationType,
  ProtectedQuestion,
  Question,
  QuestionInputType,
  QuestionPoolType,
  SubjectKey,
  UnseenShortfallNotice,
  UnseenShortfallProposal,
  UnseenShortfallResolution,
} from '../src/types/exam.ts';
import { INITIAL_QUESTIONS_600 } from './questionBank/questionsBank.ts';
import { ORIGINAL_TRACK_QUESTIONS_36 } from './questionBank/originalTrackSet36.ts';
import { PRIMARY_P4_P5_QUESTIONS_72 } from './questionBank/primaryP4P5Set72.ts';
import { ENGLISH_MASTERY_P4_P6_60 } from './questionBank/englishMasterySet60.ts';
import { ENGLISH_P4_EXPANSION_80 } from './questionBank/englishP4Expansion80.ts';
import { ENGLISH_P5_EXPANSION_80 } from './questionBank/englishP5Expansion80.ts';
import { ENGLISH_P6_EXPANSION_80 } from './questionBank/englishP6Expansion80.ts';
import { MATH_P4_P5_EXPANSION_188 } from './questionBank/mathP4P5Expansion188.ts';
import { SCIENCE_P4_P5_EXPANSION_188 } from './questionBank/scienceP4P5Expansion188.ts';
import { THAI_P4_P5_EXPANSION_188 } from './questionBank/thaiP4P5Expansion188.ts';
import { SOCIAL_P4_P5_EXPANSION_188 } from './questionBank/socialP4P5Expansion188.ts';
import { APTITUDE_P4_P5_EXPANSION_188 } from './questionBank/aptitudeP4P5Expansion188.ts';
import { P4_P5_VISUAL_DIAGRAMS } from './questionBank/p4P5VisualDiagrams.ts';
import { MATH_DIFFICULTY_TIER_92 } from './questionBank/mathDifficultyTier92.ts';
import { SCIENCE_DIFFICULTY_TIER_92 } from './questionBank/scienceDifficultyTier92.ts';
import { ENGLISH_DIFFICULTY_TIER_92 } from './questionBank/englishDifficultyTier92.ts';
import { THAI_DIFFICULTY_TIER_92 } from './questionBank/thaiDifficultyTier92.ts';
import { SOCIAL_DIFFICULTY_TIER_92 } from './questionBank/socialDifficultyTier92.ts';
import { APTITUDE_DIFFICULTY_TIER_92 } from './questionBank/aptitudeDifficultyTier92.ts';
import { balanceQuestionChoices } from './questionBank/choiceLengthBalancer.ts';
import { ENGLISH_EP_GIFTED_UPGRADE_90 } from './questionBank/englishEpGiftedUpgrade90.ts';
import { STEM_GIFTED_UPGRADE_90 } from './questionBank/stemGiftedUpgrade90.ts';
import { ONET_P6_BANK_80 } from './questionBank/onetP6Bank80.ts';
import { ONET_P6_MATH_80 } from './questionBank/onetP6Math80.ts';
import { ONET_P6_THAI_80 } from './questionBank/onetP6Thai80.ts';
import { ONET_P6_SCIENCE_80 } from './questionBank/onetP6Science80.ts';
import { ONET_P6_ENGLISH_80 } from './questionBank/onetP6English80.ts';
import { MATH_EXPANSION_2026 } from './questionBank/mathExpansion2026.ts';
import { SCIENCE_EXPANSION_2026 } from './questionBank/scienceExpansion2026.ts';
import { THAI_EXPANSION_2026 } from './questionBank/thaiExpansion2026.ts';
import { SOCIAL_EXPANSION_2026 } from './questionBank/socialExpansion2026.ts';
import { APTITUDE_EXPANSION_2026 } from './questionBank/aptitudeExpansion2026.ts';
import { MATH_EXPANSION_1000_2026 } from './questionBank/mathExpansion1000_2026.ts';
import { SCIENCE_EXPANSION_1000_2026 } from './questionBank/scienceExpansion1000_2026.ts';
import { ENGLISH_EXPANSION_1000_2026 } from './questionBank/englishExpansion1000_2026.ts';
import { THAI_EXPANSION_1000_2026 } from './questionBank/thaiExpansion1000_2026.ts';
import { SOCIAL_EXPANSION_1000_2026 } from './questionBank/socialExpansion1000_2026.ts';
import { APTITUDE_EXPANSION_1000_2026 } from './questionBank/aptitudeExpansion1000_2026.ts';
import { AI_QC_MATH_FIXES, AI_QC_MATH_SUSPECTS } from './questionBank/aiQcMath2026.ts';
import { AI_QC_SCIENCE_FIXES, AI_QC_SCIENCE_SUSPECTS } from './questionBank/aiQcScience2026.ts';
import { AI_QC_ENGLISH_FIXES, AI_QC_ENGLISH_SUSPECTS } from './questionBank/aiQcEnglish2026.ts';
import { AI_QC_THAI_FIXES, AI_QC_THAI_SUSPECTS } from './questionBank/aiQcThai2026.ts';
import { AI_QC_SOCIAL_FIXES, AI_QC_SOCIAL_SUSPECTS } from './questionBank/aiQcSocial2026.ts';
import { AI_QC_APTITUDE_FIXES, AI_QC_APTITUDE_SUSPECTS } from './questionBank/aiQcAptitude2026.ts';
import { inferMathAptitudeIllustration } from './questionBank/illustrationMathAptitude.ts';
import { inferScienceSocialIllustration } from './questionBank/illustrationScienceSocial.ts';
import { inferThaiEnglishIllustration } from './questionBank/illustrationThaiEnglish.ts';
import {
  UPSTREAM_MERGE_2027_QUESTIONS,
  normalizeQuestionStem,
} from './questionBank/upstreamMerge2027.ts';
import { UPSTREAM_EXPLANATION_UPGRADE_2027_BY_SUBJECT } from './questionBank/upstreamExplanationUpgrade2027.ts';
import {
  runAcademicQualityControlAudit,
  validateSemanticTemplateCompatibility,
} from './academicQcValidator.ts';
import type {
  AcademicQcSummaryReport,
  QuestionQcResult,
} from './academicQcValidator.ts';
import { buildSanitizedStructuredPrompt } from '../src/lib/ruleAnswerGrader.ts';
import {
  applyQualityFix2026,
  planEnglishRebalance,
} from './questionBank/qualityFix2026.ts';
import type { QualityRow } from './questionBank/qualityFix2026.ts';

export type ExamTrackCategory = 'all' | 'pretest' | 'general' | 'gifted';

interface ProtectedQuestionRow {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  grade_level?: GradeLevel;
  pool: QuestionPoolType;
  question_type: QuestionInputType;
  question_text: string;
  choices_json: string;
  correct_index: number;
  accepted_answers_json: string | null;
  explanation: string;
  hint: string;
  recommended_seconds: number;
  active: number;
  illustration_type: IllustrationType;
  illustration_data_json: string | null;
  explanation_illustration_data_json: string | null;
  qc_status: AcademicQcStatus;
  qc_notes_json: string;
  source_tag: string | null;
  created_at: string;
  updated_at: string;
}

export interface QuestionMetadataSummary {
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  gradeLevel: GradeLevel;
  questionType: QuestionInputType;
  pool: QuestionPoolType;
  recommendedSeconds: number;
  active: boolean;
  illustration_type: IllustrationType;
  qcStatus: AcademicQcStatus;
}

export interface QuestionBankAggregateStats {
  total: number;
  activeCount: number;
  illustratedCount: number;
  maxCapacity: number;
  bySubject: Record<SubjectKey, number>;
  byDifficulty: Record<Difficulty, number>;
  byGradeLevel: Record<GradeLevel, number>;
  byQcStatus: Record<AcademicQcStatus, number>;
}

let cachedQcReport: AcademicQcSummaryReport | null = null;
let seededForDb = new WeakSet<DatabaseSync>();

function parseAcceptedAnswersAndRule(raw: string | null): {
  acceptedAnswers?: string[];
  answerCheckRule?: AnswerCheckRule;
} {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return { acceptedAnswers: parsed.map(String) };
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as { __ruleEnvelope?: unknown }).__ruleEnvelope === 1
    ) {
      const env = parsed as {
        acceptedAnswers?: unknown;
        answerCheckRule?: AnswerCheckRule;
      };
      return {
        acceptedAnswers: Array.isArray(env.acceptedAnswers)
          ? env.acceptedAnswers.map(String)
          : undefined,
        answerCheckRule: env.answerCheckRule,
      };
    }
  } catch {
    // ignore malformed legacy JSON
  }
  return {};
}

function serializeAcceptedAnswersAndRule(
  acceptedAnswers?: string[],
  answerCheckRule?: AnswerCheckRule
): string | null {
  if (answerCheckRule) {
    return JSON.stringify({
      __ruleEnvelope: 1,
      ...(acceptedAnswers && acceptedAnswers.length > 0 ? { acceptedAnswers } : {}),
      answerCheckRule,
    });
  }
  return acceptedAnswers ? JSON.stringify(acceptedAnswers) : null;
}

function rowToProtectedQuestion(row: ProtectedQuestionRow): ProtectedQuestion {
  const { acceptedAnswers, answerCheckRule } = parseAcceptedAnswersAndRule(
    row.accepted_answers_json
  );
  return {
    id: row.id,
    code: row.code,
    subject: row.subject,
    topic: row.topic,
    subtopic: row.subtopic,
    difficulty: row.difficulty,
    gradeLevel: normalizeGradeLevel(row.grade_level),
    pool: row.pool,
    questionType: row.question_type || 'mcq',
    question: row.question_text,
    choices: JSON.parse(row.choices_json) as [string, string, string, string],
    correctIndex: row.correct_index as 0 | 1 | 2 | 3,
    acceptedAnswers,
    answerCheckRule,
    explanation: row.explanation,
    hint: row.hint,
    recommendedSeconds: row.recommended_seconds,
    active: Boolean(row.active),
    illustration_type: row.illustration_type || 'none',
    illustration_data: row.illustration_data_json
      ? (JSON.parse(row.illustration_data_json) as Record<string, unknown>)
      : undefined,
    explanation_illustration_data: row.explanation_illustration_data_json
      ? (JSON.parse(row.explanation_illustration_data_json) as Record<string, unknown>)
      : undefined,
    reviewStatus: row.qc_status === 'REJECTED' ? 'rejected' : 'approved',
    qcStatus: row.qc_status,
    qcNotes: JSON.parse(row.qc_notes_json || '[]') as string[],
    sourceTag: row.source_tag ?? undefined,
    createdAt: row.created_at,
  };
}

/**
 * STRICT SANITIZER: Strips all protected answer keys, accepted answers, answerCheckRule,
 * explanations, and explanation diagrams before sending to non-admin clients.
 */
export function toSanitizedPublicQuestion(
  q: ProtectedQuestion,
  options: { includeHint?: boolean } = {}
): Question {
  const { level6 } = mapDifficultyToLevel6(q.difficulty, q.level6);
  const structuredPrompt = buildSanitizedStructuredPrompt(q);
  return {
    id: q.id,
    code: q.code,
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: q.difficulty,
    gradeLevel: normalizeGradeLevel(q.gradeLevel),
    level6,
    questionType: q.questionType ?? 'mcq',
    pool: q.pool ?? 'SECURE_EXAM',
    question: q.question,
    choices: [...q.choices] as [string, string, string, string],
    ...(structuredPrompt ? { structuredPrompt } : {}),
    hint: options.includeHint ? q.hint : '',
    hints: options.includeHint && q.hints ? ([...q.hints] as [string, string, string]) : undefined,
    recommendedSeconds: q.recommendedSeconds,
    active: q.active,
    illustration_type: q.illustration_type,
    illustration_data: q.illustration_data ? { ...q.illustration_data } : undefined,
    reviewStatus: q.reviewStatus ?? 'approved',
    qcStatus: q.qcStatus ?? 'REVIEW_REQUIRED',
    sourceTag: q.sourceTag,
    templateId: q.templateId,
    templateFamily: q.templateFamily,
    questionVersion: q.questionVersion ?? 1,
    createdAt: q.createdAt,
  };
}

/**
 * Idempotently seeds all 600 baseline questions into server-only SQLite `protected_questions`.
 * Never overwrites admin-modified records or QC statuses on existing IDs.
 */
export function ensureProtectedQuestionBankSeeded(db: DatabaseSync): void {
  if (seededForDb.has(db)) return;

  const existingCountRow = db
    .prepare('SELECT COUNT(*) as cnt FROM protected_questions')
    .get() as { cnt: number };

  const baseline = INITIAL_QUESTIONS_600 as ProtectedQuestion[];
  if (existingCountRow.cnt < baseline.length) {
    const qcAudit = runAcademicQualityControlAudit(baseline);
    cachedQcReport = qcAudit.report;
    const qcById = new Map<string, QuestionQcResult>(
      qcAudit.results.map((r) => [r.questionId, r])
    );
    const nowIso = new Date().toISOString();

    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of baseline) {
        const qc = qcById.get(q.id);
        const notes = qc
          ? [qc.validatorEvidence, ...qc.flags]
          : ['Pending qualified human academic review'];
        insertStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          qc?.status ?? 'REVIEW_REQUIRED',
          JSON.stringify(notes),
          q.sourceTag ?? 'BASELINE_600',
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // One-time idempotent V3.0.5 academic content & semantic illustration baseline sync
  // Updates only BASELINE_600 records on existing deployments while preserving ADMIN_CUSTOM questions and exam history.
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
  const v305Applied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_0_5_ACADEMIC_QC_BASELINE_SYNC') as { key: string } | undefined;

  if (!v305Applied) {
    const qcAudit = runAcademicQualityControlAudit(baseline);
    cachedQcReport = qcAudit.report;
    const qcById = new Map<string, QuestionQcResult>(
      qcAudit.results.map((r) => [r.questionId, r])
    );
    const nowIso = new Date().toISOString();
    const updateBaselineStmt = db.prepare(`
      UPDATE protected_questions
      SET topic = ?, subtopic = ?, difficulty = ?, question_text = ?, choices_json = ?,
          correct_index = ?, explanation = ?, hint = ?,
          illustration_type = ?, illustration_data_json = ?,
          qc_status = CASE WHEN qc_status IN ('APPROVED', 'PUBLISHED') THEN qc_status ELSE ? END,
          qc_notes_json = ?, updated_at = ?
      WHERE id = ? AND (source_tag IS NULL OR source_tag = 'BASELINE_600')
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of baseline) {
        const qc = qcById.get(q.id);
        const notes = qc
          ? [qc.validatorEvidence, ...qc.flags]
          : ['Pending qualified human academic review'];
        updateBaselineStmt.run(
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.explanation,
          q.hint || '',
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          qc?.status ?? 'REVIEW_REQUIRED',
          JSON.stringify(notes),
          nowIso,
          q.id
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_0_5_ACADEMIC_QC_BASELINE_SYNC',
        nowIso
      );
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.0.6 seeding of 36 original track questions (Pre-Test, General, Gifted)
  const v306TrackApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_0_6_ORIGINAL_TRACK_SET_36') as { key: string } | undefined;

  if (!v306TrackApplied) {
    const nowIso = new Date().toISOString();
    const insertTrackStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ORIGINAL_TRACK_QUESTIONS_36) {
        insertTrackStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored M.1 track item (verified answer key)']),
          q.sourceTag ?? 'TRACK_GENERAL',
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_0_6_ORIGINAL_TRACK_SET_36',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.1 seeding of 72 original Primary Grade 4 (ป.4) & Grade 5 (ป.5) questions
  const v311GradeApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_1_PRIMARY_P4_P5_SET_72') as { key: string } | undefined;

  if (!v311GradeApplied) {
    const nowIso = new Date().toISOString();
    const insertGradeStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of PRIMARY_P4_P5_QUESTIONS_72) {
        insertGradeStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 60,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored primary curriculum item (verified answer key)']),
          q.sourceTag ?? `GRADE_${normalizeGradeLevel(q.gradeLevel)}_BASELINE`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_1_PRIMARY_P4_P5_SET_72',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.2 seeding of 60 original English Mastery questions & exercises (ป.4 / ป.5 / ป.6)
  const v312EnglishApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_2_ENGLISH_MASTERY_P4_P6_60') as { key: string } | undefined;

  if (!v312EnglishApplied) {
    const nowIso = new Date().toISOString();
    const insertEngStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ENGLISH_MASTERY_P4_P6_60) {
        insertEngStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored English Mastery P4-P6 item (verified answer key)']),
          q.sourceTag ?? `ENGLISH_MASTERY_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_2_ENGLISH_MASTERY_P4_P6_60',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.3 seeding of 240 original English Expansion questions (80 P4 + 80 P5 + 80 P6)
  // Brings each grade to 100+ verified English items and total question bank past 1,000 items.
  const v313EnglishExpansionApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_3_ENGLISH_EXPANSION_P4_P6_240') as { key: string } | undefined;

  if (!v313EnglishExpansionApplied) {
    const nowIso = new Date().toISOString();
    const insertEngExpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allEnglishExpansion240: ProtectedQuestion[] = [
      ...ENGLISH_P4_EXPANSION_80,
      ...ENGLISH_P5_EXPANSION_80,
      ...ENGLISH_P6_EXPANSION_80,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allEnglishExpansion240) {
        insertEngExpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored English Mastery P4-P6 expansion item (verified answer key)']),
          q.sourceTag ?? `ENGLISH_MASTERY_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_3_ENGLISH_EXPANSION_P4_P6_240',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.4 seeding of 940 original P4 & P5 questions across Math, Science, Thai, Social, and Aptitude
  // (94 per subject per grade × 5 subjects × 2 grades = 940 items) so every subject has >= 100 items in P4, P5, and P6.
  const v314AllSubjectsApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_4_PRIMARY_P4_P5_ALL_SUBJECTS_940') as { key: string } | undefined;

  if (!v314AllSubjectsApplied) {
    const nowIso = new Date().toISOString();
    const insertAllSubjStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allP4P5Expansion940: ProtectedQuestion[] = [
      ...MATH_P4_P5_EXPANSION_188,
      ...SCIENCE_P4_P5_EXPANSION_188,
      ...THAI_P4_P5_EXPANSION_188,
      ...SOCIAL_P4_P5_EXPANSION_188,
      ...APTITUDE_P4_P5_EXPANSION_188,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allP4P5Expansion940) {
        insertAllSubjStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored P4-P5 full-subject expansion item (verified answer key)']),
          q.sourceTag ?? `CURRICULUM_${normalizeGradeLevel(q.gradeLevel)}_${q.subject.toUpperCase()}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_4_PRIMARY_P4_P5_ALL_SUBJECTS_940',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.1.5 visual diagram enrichment for 49 curated ป.4 & ป.5 questions
  const v315VisualApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_1_5_P4_P5_VISUAL_DIAGRAMS') as { key: string } | undefined;

  if (!v315VisualApplied) {
    const nowIso = new Date().toISOString();
    const updateDiagramStmt = db.prepare(`
      UPDATE protected_questions
      SET illustration_type = ?, illustration_data_json = ?, updated_at = ?
      WHERE id = ? AND (illustration_type = 'none' OR illustration_data_json IS NULL)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const patch of P4_P5_VISUAL_DIAGRAMS) {
        updateDiagramStmt.run(
          patch.illustration_type,
          JSON.stringify(patch.illustration_data),
          nowIso,
          patch.questionId
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_1_5_P4_P5_VISUAL_DIAGRAMS',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.2.0 seeding of 552 difficulty-tier questions (92 per subject × 6 subjects)
  // so every grade level (P4, P5, P6) has >= 100 verified items in EVERY difficulty tier (BASIC..EXPERT) -> 2,500 total.
  const v320DiffTierApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_2_0_ALL_GRADES_ALL_DIFFICULTIES_552') as { key: string } | undefined;

  if (!v320DiffTierApplied) {
    const nowIso = new Date().toISOString();
    const insertDiffTierStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const allDifficultyTier552: ProtectedQuestion[] = [
      ...MATH_DIFFICULTY_TIER_92,
      ...SCIENCE_DIFFICULTY_TIER_92,
      ...ENGLISH_DIFFICULTY_TIER_92,
      ...THAI_DIFFICULTY_TIER_92,
      ...SOCIAL_DIFFICULTY_TIER_92,
      ...APTITUDE_DIFFICULTY_TIER_92,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of allDifficultyTier552) {
        insertDiffTierStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Original authored grade × difficulty-tier 100+ expansion item (verified answer key)']),
          q.sourceTag ?? `DIFFICULTY_TIER_${normalizeGradeLevel(q.gradeLevel)}_${q.subject.toUpperCase()}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_2_0_ALL_GRADES_ALL_DIFFICULTIES_552',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent V3.2.1 seeding of 90 competitive EP/Gifted English items (30 P4 + 30 P5 + 30 P6 HARD/EXPERT)
  // AND in-place rigor upgrade for the 9 tightened P4 EXPERT English items in existing SQLite databases.
  const v321EpEnglishApplied = db
    .prepare('SELECT key FROM app_migrations WHERE key = ?')
    .get('V3_2_1_ENGLISH_EP_GIFTED_UPGRADE_90') as { key: string } | undefined;

  if (!v321EpEnglishApplied) {
    const nowIso = new Date().toISOString();
    const insertEpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateUpgradedEngStmt = db.prepare(`
      UPDATE protected_questions
      SET subtopic = ?, question_text = ?, choices_json = ?, correct_index = ?,
          explanation = ?, hint = ?, updated_at = ?
      WHERE id = ?
    `);

    const upgradedIds = new Set([
      'q-dt-eng-031',
      'q-dt-eng-033',
      'q-dt-eng-034',
      'q-dt-eng-035',
      'q-dt-eng-036',
      'q-dt-eng-037',
      'q-dt-eng-038',
      'q-dt-eng-040',
      'q-dt-eng-043',
    ]);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ENGLISH_EP_GIFTED_UPGRADE_90) {
        insertEpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool || 'SECURE_EXAM',
          q.questionType || 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds || 95,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['Competitive EP/Gifted English M.1 Entrance item (B1-B2 verified answer key)']),
          q.sourceTag ?? `EP_GIFTED_CHALLENGE_${normalizeGradeLevel(q.gradeLevel)}`,
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      for (const q of ENGLISH_DIFFICULTY_TIER_92) {
        if (!upgradedIds.has(q.id)) continue;
        updateUpgradedEngStmt.run(
          q.subtopic || q.topic,
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.explanation,
          q.hint || '',
          nowIso,
          q.id
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_2_1_ENGLISH_EP_GIFTED_UPGRADE_90',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.0 migration: seed 90 Gifted/IPST STEM challenge items
  // (30 Math + 30 Science + 30 Aptitude; 10 P4 + 10 P5 + 10 P6 per subject, HARD/EXPERT)
  // Total verified bank: 2,590 + 90 = 2,680 items.
  const stemGiftedMigrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_0_STEM_GIFTED_UPGRADE_90'")
    .get() as { key: string } | undefined;

  if (!stemGiftedMigrated) {
    const nowIso = new Date().toISOString();
    const insertStemStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN');
    try {
      for (const q of STEM_GIFTED_UPGRADE_90) {
        insertStemStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 95,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['STEM Gifted/IPST v3.3.0 challenge bank']),
          q.sourceTag ?? 'STEM_GIFTED_UPGRADE_90',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_0_STEM_GIFTED_UPGRADE_90',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.1 psychometric migration: strip exclusive parenthetical hints on correct choices
  // and balance severe choice-length-bias outliers while preserving 100% academic accuracy.
  const choiceBalanceMigrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_1_CHOICE_LENGTH_BALANCE'")
    .get() as { key: string } | undefined;

  if (!choiceBalanceMigrated) {
    const nowIso = new Date().toISOString();
    const allRows = db
      .prepare(
        'SELECT id, subject, question_text, choices_json, correct_index FROM protected_questions WHERE active = 1'
      )
      .all() as unknown as Array<{
      id: string;
      subject: SubjectKey;
      question_text: string;
      choices_json: string;
      correct_index: number;
    }>;

    const updateChoicesStmt = db.prepare(
      'UPDATE protected_questions SET choices_json = ?, updated_at = ? WHERE id = ?'
    );

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of allRows) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(row.choices_json);
        } catch {
          continue;
        }
        if (!Array.isArray(parsed) || parsed.length !== 4) continue;
        const choices = parsed.map((x) => String(x)) as [string, string, string, string];
        const res = balanceQuestionChoices({
          id: row.id,
          subject: row.subject,
          question: row.question_text,
          choices,
          correctIndex: row.correct_index,
        });
        if (res.changed) {
          updateChoicesStmt.run(JSON.stringify(res.choices), nowIso, row.id);
        }
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_1_CHOICE_LENGTH_BALANCE',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.2 migration: seed 80 original O-NET P.6 blueprint questions
  // (20 Math + 20 Thai + 20 Science + 20 English; gradeLevel = 'P6', sourceTag = 'ONET_P6_BLUEPRINT_80')
  // Total verified bank: 2,680 + 80 = 2,760 items.
  const onetP6Migrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_2_ONET_P6_BANK_80'")
    .get() as { key: string } | undefined;

  if (!onetP6Migrated) {
    const nowIso = new Date().toISOString();
    const insertOnetStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of ONET_P6_BANK_80) {
        insertOnetStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 65,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['O-NET P.6 NIETS Blueprint v3.3.2 bank']),
          q.sourceTag ?? 'ONET_P6_BLUEPRINT_80',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_2_ONET_P6_BANK_80',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.3 migration: expand O-NET P.6 bank by 320 original questions
  // (+80 Math, +80 Thai, +80 Science, +80 English -> 100 per subject = 400 O-NET P.6 items)
  // Total verified bank: 2,760 + 320 = 3,080 items.
  const onetP6Expansion320Migrated = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_3_ONET_P6_EXPANSION_320'")
    .get() as { key: string } | undefined;

  if (!onetP6Expansion320Migrated) {
    const nowIso = new Date().toISOString();
    const insertOnetExpStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const onetExpansion320 = [
      ...ONET_P6_MATH_80,
      ...ONET_P6_THAI_80,
      ...ONET_P6_SCIENCE_80,
      ...ONET_P6_ENGLISH_80,
    ];

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of onetExpansion320) {
        insertOnetExpStmt.run(
          q.id,
          q.code,
          q.subject,
          q.topic,
          q.subtopic || q.topic,
          q.difficulty,
          normalizeGradeLevel(q.gradeLevel),
          q.pool ?? 'SECURE_EXAM',
          q.questionType ?? 'mcq',
          q.question,
          JSON.stringify(q.choices),
          q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation,
          q.hint || '',
          q.recommendedSeconds ?? 55,
          q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'APPROVED',
          JSON.stringify(['O-NET P.6 NIETS Blueprint v3.3.3 100-per-subject expansion']),
          q.sourceTag ?? 'ONET_P6_BLUEPRINT_80',
          q.createdAt ?? nowIso,
          nowIso
        );
      }

      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_3_ONET_P6_EXPANSION_320',
        nowIso
      );
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent v3.3.4 migration: question-bank audit fixes (2026-12-20).
  // Syncs 43 corrected seed items (exact-duplicate rewrites, image-reference
  // rewording, hint-leak fixes) into already-seeded databases.
  const v334AuditFixApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_4_QBANK_AUDIT_FIX_2026'")
    .get() as { key: string } | undefined;

  if (!v334AuditFixApplied) {
    const correctedIds = new Set([
      'q-soc-012','q-soc-024','q-soc-032','q-eng-057','q-eng-069','q-eng-081','q-eng-096',
      'q-p5-eng-02','q-p4-soc-06','q-p5-soc-05',
      'q-p4-mat-x045','q-p4-mat-x050','q-p4-mat-x061','q-p5-mat-x003','q-p5-mat-x021','q-p5-mat-x085','q-p5-mat-x086',
      'q-p4-sci-x010','q-p5-sci-x011','q-p5-sci-x031',
      'q-p5-tha-x072','q-p4-tha-x029',
      'q-p5-soc-x054','q-p5-soc-x027','q-p5-soc-x033','q-p5-soc-x074','q-p5-soc-x077',
      'q-p4-apt-x079','q-p5-apt-x091',
      'q-dt-mat-065','q-dt-sci-061','q-dt-tha-078','q-dt-apt-085','q-dt-apt-078','q-dt-eng-054',
      'q-eng-p4-e25',
      'q-onet-p6-mat-059','q-onet-p6-mat-067','q-onet-p6-mat-077',
      'q-onet-p6-sci-077','q-onet-p6-sci-097','q-onet-p6-eng-083','q-onet-p6-eng-020',
    ]);
    const seedPools: ProtectedQuestion[][] = [
      INITIAL_QUESTIONS_600 as ProtectedQuestion[],
      PRIMARY_P4_P5_QUESTIONS_72,
      MATH_P4_P5_EXPANSION_188, SCIENCE_P4_P5_EXPANSION_188, THAI_P4_P5_EXPANSION_188,
      SOCIAL_P4_P5_EXPANSION_188, APTITUDE_P4_P5_EXPANSION_188,
      MATH_DIFFICULTY_TIER_92, SCIENCE_DIFFICULTY_TIER_92, THAI_DIFFICULTY_TIER_92,
      APTITUDE_DIFFICULTY_TIER_92, ENGLISH_DIFFICULTY_TIER_92,
      ENGLISH_P4_EXPANSION_80,
      ONET_P6_MATH_80, ONET_P6_SCIENCE_80, ONET_P6_ENGLISH_80, ONET_P6_BANK_80,
    ];
    const byId = new Map<string, ProtectedQuestion>();
    for (const pool of seedPools) for (const q of pool) if (correctedIds.has(q.id) && !byId.has(q.id)) byId.set(q.id, q);
    const nowIso = new Date().toISOString();
    const updateStmt = db.prepare(`
      UPDATE protected_questions
      SET topic = ?, subtopic = ?, question_text = ?, choices_json = ?, correct_index = ?,
          explanation = ?, hint = ?, updated_at = ?
      WHERE id = ?
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of byId.values()) {
        updateStmt.run(q.topic, q.subtopic || q.topic, q.question, JSON.stringify(q.choices),
          q.correctIndex, q.explanation, q.hint || '', nowIso, q.id);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_4_QBANK_AUDIT_FIX_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.5 migration: 2026 expansion +1,120 original questions
  // (Math 172, Science 172, Thai 202, Social 302, Aptitude 272; English already 700)
  // Total verified bank: 3,080 + 1,120 = 4,200 items (700 per subject).
  // New items are qcStatus REVIEW_REQUIRED pending human academic review.
  const v335ExpansionApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_5_EXPANSION_2026_1120'")
    .get() as { key: string } | undefined;

  if (!v335ExpansionApplied) {
    const nowIso = new Date().toISOString();
    const insertExpansionStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const expansion2026: ProtectedQuestion[] = [
      ...MATH_EXPANSION_2026,
      ...SCIENCE_EXPANSION_2026,
      ...THAI_EXPANSION_2026,
      ...SOCIAL_EXPANSION_2026,
      ...APTITUDE_EXPANSION_2026,
    ];
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of expansion2026) {
        insertExpansionStmt.run(
          q.id, q.code, q.subject, q.topic, q.subtopic || q.topic, q.difficulty,
          normalizeGradeLevel(q.gradeLevel), q.pool || 'SECURE_EXAM', q.questionType || 'mcq',
          q.question, JSON.stringify(q.choices), q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation, q.hint || '', q.recommendedSeconds || 55, q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'REVIEW_REQUIRED',
          JSON.stringify(['Original authored 2026 expansion item; pending qualified human academic review']),
          q.sourceTag ?? 'EXPANSION_2026',
          q.createdAt ?? nowIso, nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_5_EXPANSION_2026_1120', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.6 migration: data-driven SVG illustrations (2026-12-20).
  // Infers illustration_type/data from question text for rows that have none;
  // existing curated illustrations are preserved. Inference engines never
  // read correctIndex; unknown values are labelled '?' so answers don't leak.
  const v336IllustrationsApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_6_ILLUSTRATIONS_2026'")
    .get() as { key: string } | undefined;

  if (!v336IllustrationsApplied) {
    const nowIso = new Date().toISOString();
    const rows = db.prepare(`
      SELECT id, subject, topic, subtopic, question_text, choices_json
      FROM protected_questions
      WHERE illustration_type IS NULL OR illustration_type = '' OR illustration_type = 'none'
    `).all() as unknown as Array<{
      id: string; subject: string; topic: string; subtopic: string;
      question_text: string; choices_json: string;
    }>;
    const updateIllusStmt = db.prepare(`
      UPDATE protected_questions
      SET illustration_type = ?, illustration_data_json = ?, updated_at = ?
      WHERE id = ?
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        let choices: string[] = [];
        try { choices = JSON.parse(row.choices_json) as string[]; } catch { choices = []; }
        const input = {
          id: row.id, subject: row.subject as ProtectedQuestion['subject'],
          topic: row.topic, subtopic: row.subtopic,
          question: row.question_text, choices,
        };
        const inferred =
          row.subject === 'math' || row.subject === 'aptitude'
            ? inferMathAptitudeIllustration(input)
            : row.subject === 'science' || row.subject === 'social'
              ? inferScienceSocialIllustration(input)
              : inferThaiEnglishIllustration(input);
        if (!inferred) continue;
        updateIllusStmt.run(inferred.type, JSON.stringify(inferred.data), nowIso, row.id);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_6_ILLUSTRATIONS_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.7 migration: question-bank quality batch (2026-12-22).
  // English answer-position rebalance to 175/175/175/175 (choice text
  // unchanged), curated distractor expansions for length bias (social 255 +
  // severe non-social 110), true hint-leak rewrites. QC status untouched:
  // REVIEW_REQUIRED items stay pending human review.
  const v337QualityApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_7_QBANK_QUALITY_2026'")
    .get() as { key: string } | undefined;

  if (!v337QualityApplied) {
    const nowIso = new Date().toISOString();
    const rows = db.prepare(`
      SELECT id, subject, question_text, choices_json, correct_index, hint
      FROM protected_questions WHERE active = 1
    `).all() as unknown as Array<{
      id: string; subject: string; question_text: string;
      choices_json: string; correct_index: number; hint: string;
    }>;
    const qualityRows: QualityRow[] = [];
    for (const row of rows) {
      let choices: string[] = [];
      try { choices = JSON.parse(row.choices_json) as string[]; } catch { continue; }
      if (!Array.isArray(choices) || choices.length !== 4) continue;
      qualityRows.push({
        id: row.id,
        subject: row.subject,
        question: row.question_text,
        choices: choices.map(String) as [string, string, string, string],
        correctIndex: row.correct_index,
        hint: row.hint || '',
      });
    }
    const englishPlan = planEnglishRebalance(qualityRows);
    const updateStmt = db.prepare(`
      UPDATE protected_questions
      SET choices_json = ?, correct_index = ?, hint = ?, updated_at = ?
      WHERE id = ?
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of qualityRows) {
        const res = applyQualityFix2026(row, englishPlan);
        if (!res.changed) continue;
        updateStmt.run(JSON.stringify(res.choices), res.correctIndex, res.hint, nowIso, row.id);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_7_QBANK_QUALITY_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.8 migration: expansion to 1,000 per subject (2026-12-22).
  // +300 original questions per subject x 6 = +1,800; total 6,000.
  // Answer positions 75/75/75/75 per new batch, grade-balanced,
  // qcStatus REVIEW_REQUIRED pending human academic review.
  const v338ExpansionApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_8_EXPANSION_1000_2026'")
    .get() as { key: string } | undefined;

  if (!v338ExpansionApplied) {
    const nowIso = new Date().toISOString();
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const expansion1000: ProtectedQuestion[] = [
      ...MATH_EXPANSION_1000_2026,
      ...SCIENCE_EXPANSION_1000_2026,
      ...ENGLISH_EXPANSION_1000_2026,
      ...THAI_EXPANSION_1000_2026,
      ...SOCIAL_EXPANSION_1000_2026,
      ...APTITUDE_EXPANSION_1000_2026,
    ];
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of expansion1000) {
        insertStmt.run(
          q.id, q.code, q.subject, q.topic, q.subtopic || q.topic, q.difficulty,
          normalizeGradeLevel(q.gradeLevel), q.pool || 'SECURE_EXAM', q.questionType || 'mcq',
          q.question, JSON.stringify(q.choices), q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation, q.hint || '', q.recommendedSeconds || 55, q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'REVIEW_REQUIRED',
          JSON.stringify(['Original authored 2026 expansion-to-1000 item; pending qualified human academic review']),
          q.sourceTag ?? 'EXPANSION_1000_2026',
          q.createdAt ?? nowIso, nowIso
        );
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_8_EXPANSION_1000_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }


  // Idempotent v3.3.9 migration: AI QC re-review of all 3,480
  // REVIEW_REQUIRED questions (2026-12-22, approved by Paul). This is
  // AI review only, NOT Human QC: qc_status is never changed here and
  // every item stays REVIEW_REQUIRED until a human approves it. Clear
  // errors are fixed in place (no correctIndex moves, so answer-position
  // balance is preserved) and each reviewed question gets an
  // ai_qc_reviews record: AI_QC_PASSED / AI_QC_FIXED / AI_QC_SUSPECT.
  const v339AiQcApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_9_AI_QC_2026'")
    .get() as { key: string } | undefined;

  if (!v339AiQcApplied) {
    const nowIso = new Date().toISOString();
    interface AiQcFix {
      questionText?: string;
      choices?: [string, string, string, string];
      correctIndex?: 0 | 1 | 2 | 3;
      explanation?: string;
      hint?: string;
      note: string;
    }
    const aiQcBySubject: Array<{
      subject: string;
      fixes: Record<string, AiQcFix>;
      suspects: Record<string, string>;
    }> = [
      { subject: 'math', fixes: AI_QC_MATH_FIXES, suspects: AI_QC_MATH_SUSPECTS },
      { subject: 'science', fixes: AI_QC_SCIENCE_FIXES, suspects: AI_QC_SCIENCE_SUSPECTS },
      { subject: 'english', fixes: AI_QC_ENGLISH_FIXES, suspects: AI_QC_ENGLISH_SUSPECTS },
      { subject: 'thai', fixes: AI_QC_THAI_FIXES, suspects: AI_QC_THAI_SUSPECTS },
      { subject: 'social', fixes: AI_QC_SOCIAL_FIXES, suspects: AI_QC_SOCIAL_SUSPECTS },
      { subject: 'aptitude', fixes: AI_QC_APTITUDE_FIXES, suspects: AI_QC_APTITUDE_SUSPECTS },
    ];
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS ai_qc_reviews (
          question_id TEXT PRIMARY KEY,
          subject TEXT NOT NULL,
          status TEXT NOT NULL,
          reviewer TEXT NOT NULL,
          reviewed_at TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT ''
        );
      `);
      const selectRow = db.prepare(
        'SELECT id, subject, question_text, choices_json, correct_index, explanation, hint, qc_status FROM protected_questions WHERE id = ?'
      );
      const updateRow = db.prepare(
        `UPDATE protected_questions
         SET question_text = ?, choices_json = ?, correct_index = ?,
             explanation = ?, hint = ?, updated_at = ?
         WHERE id = ?`
      );
      const insertReview = db.prepare(
        `INSERT OR IGNORE INTO ai_qc_reviews
         (question_id, subject, status, reviewer, reviewed_at, note)
         VALUES (?, ?, ?, 'AI-QC-2026-12-22', ?, ?)`
      );
      for (const { subject, fixes, suspects } of aiQcBySubject) {
        // Apply clear-error fixes (qc_status untouched).
        for (const [id, fix] of Object.entries(fixes)) {
          const row = selectRow.get(id) as unknown as {
            question_text: string; choices_json: string; correct_index: number;
            explanation: string; hint: string;
          } | undefined;
          if (!row) continue;
          updateRow.run(
            fix.questionText ?? row.question_text,
            fix.choices ? JSON.stringify(fix.choices) : row.choices_json,
            fix.correctIndex ?? row.correct_index,
            fix.explanation ?? row.explanation,
            fix.hint ?? row.hint,
            nowIso, id
          );
          insertReview.run(id, subject, 'AI_QC_FIXED', nowIso, fix.note);
        }
        for (const [id, reason] of Object.entries(suspects)) {
          insertReview.run(id, subject, 'AI_QC_SUSPECT', nowIso, reason);
        }
        // Every remaining REVIEW_REQUIRED question of this subject was
        // re-reviewed and passed as-is.
        const pending = db.prepare(
          "SELECT id FROM protected_questions WHERE subject = ? AND qc_status = 'REVIEW_REQUIRED'"
        ).all(subject) as unknown as Array<{ id: string }>;
        for (const { id } of pending) {
          insertReview.run(id, subject, 'AI_QC_PASSED', nowIso, '');
        }
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_9_AI_QC_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.10 migration: illustrations for the full 6,000 bank
  // (2026-12-22). V3_3_6 ran before the 1,800 expansion questions were
  // inserted, so they never received illustrations. This reruns the
  // (expanded) inference engines on rows that still have none, after the
  // AI QC stem fixes above; curated/existing illustrations are preserved.
  // Engines never read correctIndex; asked values stay '?'.
  const v3310IllustrationsApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_10_ILLUSTRATIONS_6000_2026'")
    .get() as { key: string } | undefined;

  if (!v3310IllustrationsApplied) {
    const nowIso = new Date().toISOString();
    const rows = db.prepare(`
      SELECT id, subject, topic, subtopic, question_text, choices_json
      FROM protected_questions
      WHERE illustration_type IS NULL OR illustration_type = '' OR illustration_type = 'none'
    `).all() as unknown as Array<{
      id: string; subject: string; topic: string; subtopic: string;
      question_text: string; choices_json: string;
    }>;
    const updateIllusStmt = db.prepare(`
      UPDATE protected_questions
      SET illustration_type = ?, illustration_data_json = ?, updated_at = ?
      WHERE id = ? AND (illustration_type IS NULL OR illustration_type = '' OR illustration_type = 'none')
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        let choices: string[] = [];
        try { choices = JSON.parse(row.choices_json) as string[]; } catch { choices = []; }
        const input = {
          id: row.id, subject: row.subject as ProtectedQuestion['subject'],
          topic: row.topic, subtopic: row.subtopic,
          question: row.question_text, choices,
        };
        const inferred =
          row.subject === 'math' || row.subject === 'aptitude'
            ? inferMathAptitudeIllustration(input)
            : row.subject === 'science' || row.subject === 'social'
              ? inferScienceSocialIllustration(input)
              : inferThaiEnglishIllustration(input);
        if (!inferred) continue;
        updateIllusStmt.run(inferred.type, JSON.stringify(inferred.data), nowIso, row.id);
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_10_ILLUSTRATIONS_6000_2026', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.11 migration: upstream bank merge (2027-01-01,
  // imm2tech/m1test rev.22). Imports the 939 upstream-only questions
  // (940 minus stem duplicate Q-DRV27-064; ours q-x26-sci-044 kept).
  // INSERT OR IGNORE by id, and a row is also skipped when its
  // normalized stem already exists (protects admin/custom rows on
  // existing deployments). QC honesty is baked into the seed data:
  // FB/Drive-inspired items whose upstream note says "teacher review
  // 0" arrive as REVIEW_REQUIRED (299); the other 640 keep APPROVED as
  // upstream provenance only, recorded in qc_notes_json — never as
  // Human QC by this team. Existing rows, illustrations, qc_status
  // and ai_qc_reviews are untouched. Newly inserted rows get the same
  // fill-only-'none' illustration inference as V3_3_10 (engines never
  // read correctIndex).
  const v3311UpstreamMergeApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_11_UPSTREAM_MERGE_BANK_939_2027'")
    .get() as { key: string } | undefined;

  if (!v3311UpstreamMergeApplied) {
    const nowIso = new Date().toISOString();
    const existingRows = db
      .prepare('SELECT id, question_text FROM protected_questions')
      .all() as unknown as Array<{ id: string; question_text: string }>;
    const existingIds = new Set(existingRows.map((r) => r.id));
    const existingStems = new Set(
      existingRows.map((r) => normalizeQuestionStem(r.question_text))
    );
    const insertMergeStmt = db.prepare(`
      INSERT OR IGNORE INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateMergeIllusStmt = db.prepare(`
      UPDATE protected_questions
      SET illustration_type = ?, illustration_data_json = ?, updated_at = ?
      WHERE id = ? AND (illustration_type IS NULL OR illustration_type = '' OR illustration_type = 'none')
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const q of UPSTREAM_MERGE_2027_QUESTIONS) {
        if (existingIds.has(q.id)) continue;
        const stem = normalizeQuestionStem(q.question);
        if (existingStems.has(stem)) continue;
        insertMergeStmt.run(
          q.id, q.code, q.subject, q.topic, q.subtopic || q.topic, q.difficulty,
          normalizeGradeLevel(q.gradeLevel), q.pool || 'SECURE_EXAM', q.questionType || 'mcq',
          q.question, JSON.stringify(q.choices), q.correctIndex,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.explanation, q.hint || '', q.recommendedSeconds || 55, q.active ? 1 : 0,
          q.illustration_type || 'none',
          q.illustration_data ? JSON.stringify(q.illustration_data) : null,
          q.explanation_illustration_data ? JSON.stringify(q.explanation_illustration_data) : null,
          q.qcStatus ?? 'REVIEW_REQUIRED',
          JSON.stringify(q.qcNotes ?? []),
          q.sourceTag ?? 'UPSTREAM_MERGE_2027',
          q.createdAt ?? nowIso, nowIso
        );
        existingIds.add(q.id);
        existingStems.add(stem);
        const input = {
          id: q.id, subject: q.subject, topic: q.topic,
          subtopic: q.subtopic || q.topic, question: q.question,
          choices: [...q.choices],
        };
        const inferred =
          q.subject === 'math' || q.subject === 'aptitude'
            ? inferMathAptitudeIllustration(input)
            : q.subject === 'science' || q.subject === 'social'
              ? inferScienceSocialIllustration(input)
              : inferThaiEnglishIllustration(input);
        if (inferred) {
          updateMergeIllusStmt.run(inferred.type, JSON.stringify(inferred.data), nowIso, q.id);
        }
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_11_UPSTREAM_MERGE_BANK_939_2027', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  // Idempotent v3.3.12 migration: upstream detailed explanations
  // (2027-01-01) for the 2,788 shared questions whose core content
  // (stem + choices + correct index) is identical in both banks.
  // Explanation column only; hint, illustration, qc_status and
  // ai_qc_reviews are preserved. The 292 core-differing shared
  // questions are deliberately NOT in the map (see
  // questionBank/upstreamReconcile2027.ts): our core and explanation
  // win there, including the 27 rows that key a different answer.
  const v3312ExplanationApplied = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'V3_3_12_UPSTREAM_EXPLANATION_UPGRADE_2788_2027'")
    .get() as { key: string } | undefined;

  if (!v3312ExplanationApplied) {
    const nowIso = new Date().toISOString();
    const updateExplanationStmt = db.prepare(`
      UPDATE protected_questions
      SET explanation = ?, updated_at = ?
      WHERE id = ? AND subject = ?
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [subject, byId] of Object.entries(
        UPSTREAM_EXPLANATION_UPGRADE_2027_BY_SUBJECT
      )) {
        for (const [id, explanation] of Object.entries(byId)) {
          updateExplanationStmt.run(explanation, nowIso, id, subject);
        }
      }
      db.prepare('INSERT OR REPLACE INTO app_migrations (key, applied_at) VALUES (?, ?)').run(
        'V3_3_12_UPSTREAM_EXPLANATION_UPGRADE_2788_2027', nowIso);
      db.exec('COMMIT');
      cachedQcReport = null;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
      throw err;
    }
  }

  seededForDb.add(db);
}

export function getProtectedQuestionById(
  db: DatabaseSync,
  id: string
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);
  const row = db
    .prepare('SELECT * FROM protected_questions WHERE id = ?')
    .get(id) as unknown as ProtectedQuestionRow | undefined;
  return row ? rowToProtectedQuestion(row) : null;
}

export function getProtectedQuestionsByIds(
  db: DatabaseSync,
  ids: string[]
): Map<string, ProtectedQuestion> {
  ensureProtectedQuestionBankSeeded(db);
  const map = new Map<string, ProtectedQuestion>();
  if (ids.length === 0) return map;

  // Bounded chunked IN-clause queries (safe for large exams & 50,000-question scale)
  const CHUNK_SIZE = 200;
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT * FROM protected_questions WHERE id IN (${placeholders})`)
      .all(...chunk) as unknown as ProtectedQuestionRow[];
    for (const row of rows) {
      map.set(row.id, rowToProtectedQuestion(row));
    }
  }
  return map;
}

export function getQuestionBankAggregateStats(db: DatabaseSync): QuestionBankAggregateStats {
  ensureProtectedQuestionBankSeeded(db);
  // illustratedCount counts stored illustrations only (type set AND
  // payload present). Do not port upstream's formula, which counted
  // every math/science row regardless of a stored illustration.
  const totals = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as activeCount,
        SUM(CASE WHEN illustration_type != 'none' AND illustration_data_json IS NOT NULL THEN 1 ELSE 0 END) as illustratedCount
      FROM protected_questions
    `)
    .get() as { total: number; activeCount: number; illustratedCount: number };

  const bySubject: Record<SubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
    aptitude: 0,
  };
  const subjRows = db
    .prepare('SELECT subject, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY subject')
    .all() as Array<{ subject: SubjectKey; cnt: number }>;
  for (const r of subjRows) {
    if (r.subject in bySubject) bySubject[r.subject] = r.cnt;
  }

  const byDifficulty: Record<Difficulty, number> = {
    BASIC: 0,
    NORMAL: 0,
    ADVANCED: 0,
    HARD: 0,
    EXPERT: 0,
  };
  const diffRows = db
    .prepare('SELECT difficulty, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY difficulty')
    .all() as Array<{ difficulty: Difficulty; cnt: number }>;
  for (const r of diffRows) {
    if (r.difficulty in byDifficulty) byDifficulty[r.difficulty] = r.cnt;
  }

  const byQcStatus: Record<AcademicQcStatus, number> = {
    DRAFT: 0,
    AUTO_VALIDATED: 0,
    REVIEW_REQUIRED: 0,
    APPROVED: 0,
    REJECTED: 0,
    PUBLISHED: 0,
  };
  const qcRows = db
    .prepare('SELECT qc_status, COUNT(*) as cnt FROM protected_questions GROUP BY qc_status')
    .all() as Array<{ qc_status: AcademicQcStatus; cnt: number }>;
  for (const r of qcRows) {
    if (r.qc_status in byQcStatus) byQcStatus[r.qc_status] = r.cnt;
  }

  const byGradeLevel: Record<GradeLevel, number> = {
    P4: 0,
    P5: 0,
    P6: 0,
  };
  const gradeRows = db
    .prepare('SELECT grade_level, COUNT(*) as cnt FROM protected_questions WHERE active = 1 GROUP BY grade_level')
    .all() as Array<{ grade_level: string | null; cnt: number }>;
  for (const r of gradeRows) {
    const normalized = normalizeGradeLevel(r.grade_level);
    byGradeLevel[normalized] = (byGradeLevel[normalized] ?? 0) + r.cnt;
  }

  return {
    total: totals.total || 0,
    activeCount: totals.activeCount || 0,
    illustratedCount: totals.illustratedCount || 0,
    maxCapacity: MAX_QUESTION_BANK_CAPACITY,
    bySubject,
    byDifficulty,
    byGradeLevel,
    byQcStatus,
  };
}

/**
 * Lightweight metadata-only index (NO question text, NO choices, NO answer keys, NO explanations).
 * Bounded to 5,000 rows per call; enables client WeakPoint / Adaptive / Readiness analytics safely.
 */
export function listQuestionMetadataIndex(
  db: DatabaseSync,
  options: { limit?: number; offset?: number } = {}
): QuestionMetadataSummary[] {
  ensureProtectedQuestionBankSeeded(db);
  const safeLimit = Math.max(1, Math.min(5000, Math.floor(options.limit ?? 2500)));
  const safeOffset = Math.max(0, Math.floor(options.offset ?? 0));

  const rows = db
    .prepare(`
      SELECT id, code, subject, topic, subtopic, difficulty, grade_level, question_type, pool,
             recommended_seconds, active, illustration_type, qc_status
      FROM protected_questions
      ORDER BY code ASC
      LIMIT ? OFFSET ?
    `)
    .all(safeLimit, safeOffset) as Array<{
    id: string;
    code: string;
    subject: SubjectKey;
    topic: string;
    subtopic: string;
    difficulty: Difficulty;
    grade_level: GradeLevel | null;
    question_type: QuestionInputType;
    pool: QuestionPoolType;
    recommended_seconds: number;
    active: number;
    illustration_type: IllustrationType;
    qc_status: AcademicQcStatus;
  }>;

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    subject: r.subject,
    topic: r.topic,
    subtopic: r.subtopic,
    difficulty: r.difficulty,
    gradeLevel: normalizeGradeLevel(r.grade_level),
    questionType: r.question_type || 'mcq',
    pool: r.pool || 'SECURE_EXAM',
    recommendedSeconds: r.recommended_seconds,
    active: Boolean(r.active),
    illustration_type: r.illustration_type || 'none',
    qcStatus: r.qc_status,
  }));
}

/**
 * Paginated, indexed query for the Question Bank UI (bounded <= 100 per page to block bulk dumps).
 * Returns sanitized questions for students, or full questions ONLY when `includeAnswerKeys === true` (ADMIN/SUPER_ADMIN).
 */
export function queryProtectedQuestionsPaginated(
  db: DatabaseSync,
  params: {
    page?: number;
    limit?: number;
    subject?: SubjectKey | 'all';
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    qcStatus?: AcademicQcStatus | 'all';
    search?: string;
    includeAnswerKeys: boolean;
  }
): {
  items: Question[];
  totalMatched: number;
  page: number;
  limit: number;
  totalPages: number;
} {
  ensureProtectedQuestionBankSeeded(db);
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const limit = Math.max(1, Math.min(100, Math.floor(params.limit ?? 25)));
  const offset = (page - 1) * limit;

  const whereParts: string[] = [];
  const bindParams: Array<string | number> = [];

  if (params.subject && params.subject !== 'all') {
    whereParts.push('subject = ?');
    bindParams.push(params.subject);
  }
  if (params.difficulty && params.difficulty !== 'all' && DIFFICULTY_ORDER.includes(params.difficulty)) {
    whereParts.push('difficulty = ?');
    bindParams.push(params.difficulty);
  }
  const normalizedGrade = normalizeGradeLevelFilter(params.gradeLevel);
  if (normalizedGrade !== 'all') {
    whereParts.push('grade_level = ?');
    bindParams.push(normalizedGrade);
  }
  if (params.qcStatus && params.qcStatus !== 'all') {
    whereParts.push('qc_status = ?');
    bindParams.push(params.qcStatus);
  }
  if (params.search && params.search.trim()) {
    const kw = `%${params.search.trim().slice(0, 80)}%`;
    if (params.includeAnswerKeys) {
      whereParts.push('(code LIKE ? OR topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ? OR explanation LIKE ?)');
      bindParams.push(kw, kw, kw, kw, kw);
    } else {
      whereParts.push('(code LIKE ? OR topic LIKE ? OR subtopic LIKE ? OR question_text LIKE ?)');
      bindParams.push(kw, kw, kw, kw);
    }
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const countRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM protected_questions ${whereSql}`)
    .get(...bindParams) as { cnt: number };

  const rows = db
    .prepare(`SELECT * FROM protected_questions ${whereSql} ORDER BY code ASC LIMIT ? OFFSET ?`)
    .all(...bindParams, limit, offset) as unknown as ProtectedQuestionRow[];

  const items = rows.map((row) => {
    const full = rowToProtectedQuestion(row);
    return params.includeAnswerKeys ? full : toSanitizedPublicQuestion(full, { includeHint: false });
  });

  const totalMatched = countRow.cnt || 0;
  return {
    items,
    totalMatched,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(totalMatched / limit)),
  };
}

function shuffleArrayInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Picks up to `limit` items while diversifying topics (round-robin across topics)
 * and randomizing order within each topic bucket.
 */
function pickTopicDiversified(pool: ProtectedQuestion[], limit: number, excludeIds: Set<string>): ProtectedQuestion[] {
  if (limit <= 0 || pool.length === 0) return [];
  const byTopic = new Map<string, ProtectedQuestion[]>();
  for (const q of pool) {
    if (excludeIds.has(q.id)) continue;
    const key = q.topic || 'general';
    const bucket = byTopic.get(key) ?? [];
    bucket.push(q);
    byTopic.set(key, bucket);
  }
  const buckets = shuffleArrayInPlace(Array.from(byTopic.values())).map((b) => shuffleArrayInPlace([...b]));
  const picked: ProtectedQuestion[] = [];
  let round = 0;
  while (picked.length < limit) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (picked.length >= limit) break;
      if (round < bucket.length) {
        const q = bucket[round];
        if (!excludeIds.has(q.id)) {
          picked.push(q);
          excludeIds.add(q.id);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound) break;
    round += 1;
  }
  return picked;
}

/**
 * Picks up to `targetCount` questions from an eligible pool while preserving
 * 6-subject balance (with explicit deterministic remainder rule when count % 6 !== 0)
 * and topic diversity.
 */
function pickBalancedFromPool(
  pool: ProtectedQuestion[],
  params: {
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    examTrack: ExamTrackCategory | null;
    targetCount: number;
    excludeIds: Set<string>;
  }
): ProtectedQuestion[] {
  const { subject, subjects, examTrack, targetCount, excludeIds } = params;
  if (targetCount <= 0 || pool.length === 0) return [];

  const activeSubjectSubset =
    Array.isArray(subjects) && subjects.length > 0 ? Array.from(new Set(subjects)) : null;

  // Track mode prioritizes authored track sourceTag items first, then matching difficulty backfill
  if (examTrack) {
    const trackSourceTag =
      examTrack === 'pretest'
        ? 'TRACK_PRETEST'
        : examTrack === 'general'
          ? 'TRACK_GENERAL'
          : 'TRACK_GIFTED';
    const primary = pool.filter((q) => q.sourceTag === trackSourceTag && !excludeIds.has(q.id));
    const secondary = pool.filter((q) => q.sourceTag !== trackSourceTag && !excludeIds.has(q.id));
    const pickedPrimary = pickBalancedFromPool(primary, {
      subject,
      subjects: activeSubjectSubset ?? undefined,
      examTrack: null,
      targetCount,
      excludeIds,
    });
    if (pickedPrimary.length >= targetCount) {
      return shuffleArrayInPlace(pickedPrimary).slice(0, targetCount);
    }
    const pickedSecondary = pickBalancedFromPool(secondary, {
      subject,
      subjects: activeSubjectSubset ?? undefined,
      examTrack: null,
      targetCount: targetCount - pickedPrimary.length,
      excludeIds,
    });
    return shuffleArrayInPlace([...pickedPrimary, ...pickedSecondary]).slice(0, targetCount);
  }

  if (activeSubjectSubset && activeSubjectSubset.length === 1) {
    const onlySubj = activeSubjectSubset[0];
    const filtered = pool.filter((q) => q.subject === onlySubj && !excludeIds.has(q.id));
    return shuffleArrayInPlace(pickTopicDiversified(filtered, targetCount, excludeIds));
  }

  if (!activeSubjectSubset && subject !== 'all') {
    const filtered = pool.filter((q) => q.subject === subject && !excludeIds.has(q.id));
    return shuffleArrayInPlace(pickTopicDiversified(filtered, targetCount, excludeIds));
  }

  const targetSubjectKeys: SubjectKey[] =
    activeSubjectSubset && activeSubjectSubset.length > 1
      ? activeSubjectSubset
      : SUBJECTS.map((s) => s.key);

  // Balanced multi-subject quota with explicit deterministic remainder rule (SPEC.md:100)
  const basePerSubject = Math.floor(targetCount / targetSubjectKeys.length);
  const remainder = targetCount % targetSubjectKeys.length;
  const picked: ProtectedQuestion[] = [];

  for (let i = 0; i < targetSubjectKeys.length; i += 1) {
    const subjKey = targetSubjectKeys[i];
    const quota = basePerSubject + (i < remainder ? 1 : 0);
    if (quota <= 0) continue;
    const subjPool = pool.filter((q) => q.subject === subjKey && !excludeIds.has(q.id));
    picked.push(...pickTopicDiversified(subjPool, quota, excludeIds));
  }

  // If any subject had fewer eligible items than its quota, top up from remaining eligible subjects
  // without ever lowering QC or breaking difficulty/track constraints
  if (picked.length < targetCount) {
    const allowedSet = new Set(targetSubjectKeys);
    const remainingPool = pool.filter((q) => allowedSet.has(q.subject) && !excludeIds.has(q.id));
    picked.push(...pickTopicDiversified(remainingPool, targetCount - picked.length, excludeIds));
  }

  return shuffleArrayInPlace(picked).slice(0, targetCount);
}

/**
 * Fetches all eligible active, non-REJECTED questions matching strict subject/difficulty/track criteria.
 * NEVER lowers QC threshold or includes inactive/REJECTED questions.
 */
function fetchEligibleQuestions(
  db: DatabaseSync,
  params: {
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty: Difficulty | null;
    gradeLevel: GradeLevel | null;
    examTrack: ExamTrackCategory | null;
    sourceTag?: string | null;
  }
): ProtectedQuestion[] {
  const { subject, subjects, difficulty, gradeLevel, examTrack, sourceTag } = params;
  const activeSubjectSubset =
    Array.isArray(subjects) && subjects.length > 0 ? Array.from(new Set(subjects)) : null;
  const cleanSourceTag = typeof sourceTag === 'string' && sourceTag.trim() ? sourceTag.trim() : null;

  if (examTrack && !cleanSourceTag) {
    const trackSourceTag =
      examTrack === 'pretest'
        ? 'TRACK_PRETEST'
        : examTrack === 'general'
          ? 'TRACK_GENERAL'
          : 'TRACK_GIFTED';
    const trackDiffs: [Difficulty, Difficulty] =
      examTrack === 'pretest'
        ? ['BASIC', 'NORMAL']
        : examTrack === 'general'
          ? ['NORMAL', 'ADVANCED']
          : ['HARD', 'EXPERT'];

    const conditions = [
      'active = 1',
      "qc_status != 'REJECTED'",
      '(source_tag = ? OR difficulty IN (?, ?))',
    ];
    const binds: Array<string | number> = [trackSourceTag, trackDiffs[0], trackDiffs[1]];
    if (activeSubjectSubset) {
      conditions.push(`subject IN (${activeSubjectSubset.map(() => '?').join(',')})`);
      binds.push(...activeSubjectSubset);
    } else if (subject !== 'all') {
      conditions.push('subject = ?');
      binds.push(subject);
    }
    if (difficulty) {
      conditions.push('difficulty = ?');
      binds.push(difficulty);
    }
    if (gradeLevel) {
      conditions.push('grade_level = ?');
      binds.push(gradeLevel);
    }
    const rows = db
      .prepare(`SELECT * FROM protected_questions WHERE ${conditions.join(' AND ')}`)
      .all(...binds) as unknown as ProtectedQuestionRow[];
    return rows.map(rowToProtectedQuestion);
  }

  const conditions = ['active = 1', "qc_status != 'REJECTED'"];
  const binds: Array<string | number> = [];
  if (cleanSourceTag) {
    conditions.push('source_tag = ?');
    binds.push(cleanSourceTag);
  }
  if (activeSubjectSubset) {
    conditions.push(`subject IN (${activeSubjectSubset.map(() => '?').join(',')})`);
    binds.push(...activeSubjectSubset);
  } else if (subject !== 'all') {
    conditions.push('subject = ?');
    binds.push(subject);
  }
  if (difficulty) {
    conditions.push('difficulty = ?');
    binds.push(difficulty);
  }
  if (gradeLevel) {
    conditions.push('grade_level = ?');
    binds.push(gradeLevel);
  }
  const rows = db
    .prepare(`SELECT * FROM protected_questions WHERE ${conditions.join(' AND ')}`)
    .all(...binds) as unknown as ProtectedQuestionRow[];
  return rows.map(rowToProtectedQuestion);
}

/**
 * WP-03: Collects all question IDs previously seen by a student across their server exam sessions,
 * merged with optional client-reported seen IDs (for cross-restart Firestore history awareness).
 */
export function getStudentSeenQuestionIds(
  db: DatabaseSync,
  ownerUserId: string,
  extraSeenIds?: string[]
): Set<string> {
  const seen = new Set<string>();
  const rows = db
    .prepare('SELECT question_ids_json FROM secure_exam_sessions WHERE owner_user_id = ?')
    .all(ownerUserId) as Array<{ question_ids_json: string }>;

  for (const row of rows) {
    try {
      const ids = JSON.parse(row.question_ids_json) as unknown;
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (typeof id === 'string' && id.trim()) seen.add(id.trim());
        }
      }
    } catch {
      // ignore malformed historical JSON
    }
  }

  if (Array.isArray(extraSeenIds)) {
    for (const id of extraSeenIds.slice(0, 2000)) {
      if (typeof id === 'string' && id.trim()) seen.add(id.trim());
    }
  }

  return seen;
}

export interface QuestionSelectionAnalysisResult {
  status:
    | 'ok'
    | 'shortfall_confirmation_required'
    | 'no_eligible_questions'
    | 'no_unseen_available';
  selected: ProtectedQuestion[];
  unseenShortfall?: UnseenShortfallNotice;
  proposal?: UnseenShortfallProposal;
  distributionRule: string;
}

/**
 * WP-03: Server-side Question Selection Engine with Unseen Shortfall Policy Enforcement.
 * - Never lowers QC threshold (`active = 1 AND qc_status != 'REJECTED'`).
 * - Never silently repeats seen questions or silently shrinks question count without explicit user confirmation.
 * - Preserves subject, topic diversity, difficulty, and exam track distribution rules.
 */
export function selectQuestionsWithShortfallAnalysis(
  db: DatabaseSync,
  params: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: ExamTrackCategory;
    sourceTag?: string;
    count: number;
    requestedQuestionIds?: string[];
    seenQuestionIds?: ReadonlySet<string>;
    shortfallResolution?: UnseenShortfallResolution;
  }
): QuestionSelectionAnalysisResult {
  ensureProtectedQuestionBankSeeded(db);

  const safeCount = Math.max(1, Math.min(120, Math.floor(params.count)));
  const diffFilter = params.difficulty && params.difficulty !== 'all' ? params.difficulty : null;
  const normalizedGradeFilter = normalizeGradeLevelFilter(params.gradeLevel);
  const gradeFilter: GradeLevel | null = normalizedGradeFilter === 'all' ? null : normalizedGradeFilter;
  const track = params.examTrack && params.examTrack !== 'all' ? params.examTrack : null;
  const sourceTagFilter =
    typeof params.sourceTag === 'string' && params.sourceTag.trim() ? params.sourceTag.trim() : null;
  const secureMode = isSecureExamMode(params.mode);
  const resolution: UnseenShortfallResolution = params.shortfallResolution ?? 'require_confirm';
  const activeSubjects =
    Array.isArray(params.subjects) && params.subjects.length > 0
      ? Array.from(new Set(params.subjects))
      : undefined;

  const distributionRule =
    sourceTagFilter === 'ONET_P6_BLUEPRINT_80'
      ? activeSubjects && activeSubjects.length > 1
        ? `จำลองสอบ O-NET ป.6 ตามผัง สทศ. กระจายสมดุลครบ ${activeSubjects.length} วิชาหลัก`
        : 'จำลองสอบ O-NET ป.6 ตามผัง สทศ. เฉพาะวิชาที่เลือก'
      : activeSubjects && activeSubjects.length > 1
        ? `กระจายสมดุลเฉพาะ ${activeSubjects.length} วิชาเป้าหมายตามสายการสอบ`
        : params.subject === 'all' && !activeSubjects
          ? safeCount % SUBJECTS.length === 0
            ? `กระจายเท่ากันครบ 6 วิชา (วิชาละ ${safeCount / SUBJECTS.length} ข้อ)`
            : `กระจายครบ 6 วิชา (ขั้นต่ำวิชาละ ${Math.floor(safeCount / SUBJECTS.length)} ข้อ + เพิ่มอีก 1 ข้อให้ ${safeCount % SUBJECTS.length} วิชาตามลำดับ)`
          : `คัดเลือกเฉพาะวิชาที่เลือกแบบกระจายหัวข้อ`;

  // Explicit targeted questionIds (e.g. Wrong Book / Weak Point drill): serve exact valid active non-REJECTED items
  if (Array.isArray(params.requestedQuestionIds) && params.requestedQuestionIds.length > 0) {
    const boundedIds = Array.from(new Set(params.requestedQuestionIds.slice(0, 120)));
    const map = getProtectedQuestionsByIds(db, boundedIds);
    const ordered: ProtectedQuestion[] = [];
    for (const id of boundedIds) {
      const q = map.get(id);
      if (q && q.active && q.qcStatus !== 'REJECTED') ordered.push(q);
    }
    if (ordered.length === 0) {
      return { status: 'no_eligible_questions', selected: [], distributionRule };
    }
    return { status: 'ok', selected: ordered, distributionRule };
  }

  const eligible = fetchEligibleQuestions(db, {
    subject: params.subject,
    subjects: activeSubjects,
    difficulty: diffFilter,
    gradeLevel: gradeFilter,
    examTrack: track,
    sourceTag: sourceTagFilter,
  });

  if (eligible.length === 0) {
    return { status: 'no_eligible_questions', selected: [], distributionRule };
  }

  const seenSet = params.seenQuestionIds ?? new Set<string>();
  const unseenPool = eligible.filter((q) => !seenSet.has(q.id));
  const seenPool = eligible.filter((q) => seenSet.has(q.id));

  // Case 1: Sufficient unseen eligible questions -> pick strictly unseen (0 repeats)
  if (unseenPool.length >= safeCount) {
    const picked = pickBalancedFromPool(unseenPool, {
      subject: params.subject,
      subjects: activeSubjects,
      examTrack: track,
      targetCount: safeCount,
      excludeIds: new Set<string>(),
    });
    return {
      status: 'ok',
      selected: picked,
      distributionRule,
    };
  }

  // Case 2 & 3: Unseen shortfall (0 < unseen < requested) OR Zero unseen (unseen === 0)
  const unseenAvailable = unseenPool.length;
  const totalEligible = eligible.length;
  const maxPossibleWithRepeats = Math.min(safeCount, totalEligible);
  const repeatedNeeded = Math.max(0, maxPossibleWithRepeats - unseenAvailable);
  const canUseUnseenOnly = unseenAvailable > 0;
  const canIncludeRepeats = seenPool.length > 0 && repeatedNeeded > 0;
  const allowedResolutions: Array<'use_unseen_only' | 'include_review_repeats'> = [];
  if (canUseUnseenOnly) allowedResolutions.push('use_unseen_only');
  if (canIncludeRepeats) allowedResolutions.push('include_review_repeats');

  const proposal: UnseenShortfallProposal = {
    requested: safeCount,
    unseenAvailable,
    totalEligible,
    repeatedNeeded,
    mode: params.mode,
    isSecureExam: secureMode,
    canUseUnseenOnly,
    canIncludeRepeats,
    allowedResolutions,
    distributionRule,
  };

  // Never silently repeat or silently change count without explicit user confirmation
  if (resolution === 'require_confirm') {
    return {
      status: 'shortfall_confirmation_required',
      selected: [],
      proposal,
      distributionRule,
    };
  }

  if (resolution === 'use_unseen_only') {
    if (unseenAvailable === 0) {
      return {
        status: 'no_unseen_available',
        selected: [],
        proposal,
        distributionRule,
      };
    }
    const picked = pickBalancedFromPool(unseenPool, {
      subject: params.subject,
      subjects: activeSubjects,
      examTrack: track,
      targetCount: unseenAvailable,
      excludeIds: new Set<string>(),
    });
    return {
      status: 'ok',
      selected: picked,
      unseenShortfall: {
        requested: safeCount,
        unseenAvailable,
        repeatedCount: 0,
        totalEligible,
        resolution: 'use_unseen_only',
        distributionRule,
      },
      distributionRule,
    };
  }

  // resolution === 'include_review_repeats':
  // Pick ALL unseen first (balanced), then top up with seen review items (balanced), never pretending they are new!
  const excludeIds = new Set<string>();
  const pickedUnseen = pickBalancedFromPool(unseenPool, {
    subject: params.subject,
    subjects: activeSubjects,
    examTrack: track,
    targetCount: Math.min(safeCount, unseenAvailable),
    excludeIds,
  });
  const remainingNeeded = Math.max(0, maxPossibleWithRepeats - pickedUnseen.length);
  const pickedRepeats = pickBalancedFromPool(seenPool, {
    subject: params.subject,
    subjects: activeSubjects,
    examTrack: track,
    targetCount: remainingNeeded,
    excludeIds,
  });
  const combined = shuffleArrayInPlace([...pickedUnseen, ...pickedRepeats]);

  return {
    status: 'ok',
    selected: combined,
    unseenShortfall: {
      requested: safeCount,
      unseenAvailable,
      repeatedCount: pickedRepeats.length,
      totalEligible,
      resolution: 'include_review_repeats',
      distributionRule,
    },
    distributionRule,
  };
}

/**
 * V3.3.0 Adaptive Exam Engine: picks the next active, non-REJECTED question at `targetDifficulty`,
 * preferring unseen items first and falling back gracefully to adjacent difficulty tiers only when needed.
 */
export function pickNextAdaptiveQuestion(
  db: DatabaseSync,
  params: {
    targetDifficulty: Difficulty;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    excludeIds: ReadonlySet<string>;
    seenQuestionIds?: ReadonlySet<string>;
  }
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);

  const normalizedGrade = normalizeGradeLevelFilter(params.gradeLevel);
  const gradeFilter: GradeLevel | null = normalizedGrade === 'all' ? null : normalizedGrade;
  const activeSubjects =
    Array.isArray(params.subjects) && params.subjects.length > 0
      ? Array.from(new Set(params.subjects))
      : undefined;
  const seenSet = params.seenQuestionIds ?? new Set<string>();

  const targetIdx = Math.max(0, DIFFICULTY_ORDER.indexOf(params.targetDifficulty));
  const tierSearchOrder: Difficulty[] = [params.targetDifficulty];
  for (let delta = 1; delta < DIFFICULTY_ORDER.length; delta += 1) {
    if (targetIdx + delta < DIFFICULTY_ORDER.length) {
      tierSearchOrder.push(DIFFICULTY_ORDER[targetIdx + delta]);
    }
    if (targetIdx - delta >= 0) {
      tierSearchOrder.push(DIFFICULTY_ORDER[targetIdx - delta]);
    }
  }

  for (const diff of tierSearchOrder) {
    const pool = fetchEligibleQuestions(db, {
      subject: params.subject,
      subjects: activeSubjects,
      difficulty: diff,
      gradeLevel: gradeFilter,
      examTrack: null,
    }).filter((q) => !params.excludeIds.has(q.id));

    if (pool.length === 0) continue;
    const unseen = pool.filter((q) => !seenSet.has(q.id));
    const candidates = unseen.length > 0 ? unseen : pool;
    const picked = shuffleArrayInPlace([...candidates])[0];
    if (picked) return picked;
  }

  return null;
}

/**
 * Selects balanced questions server-side for an exam session (backward-compatible wrapper).
 */
export function selectQuestionsForExam(
  db: DatabaseSync,
  params: {
    subject: SubjectKey | 'all';
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: ExamTrackCategory;
    count: number;
    requestedQuestionIds?: string[];
  }
): ProtectedQuestion[] {
  const analysis = selectQuestionsWithShortfallAnalysis(db, {
    mode: 'exam',
    subject: params.subject,
    difficulty: params.difficulty,
    gradeLevel: params.gradeLevel,
    examTrack: params.examTrack,
    count: params.count,
    requestedQuestionIds: params.requestedQuestionIds,
    seenQuestionIds: new Set<string>(),
    shortfallResolution: 'use_unseen_only',
  });
  return analysis.selected;
}

export function upsertProtectedQuestionAdmin(
  db: DatabaseSync,
  question: ProtectedQuestion
): ProtectedQuestion {
  ensureProtectedQuestionBankSeeded(db);

  // Phase 3 Strict Template Compatibility Gate: reject incompatible subject/topic/subtopic/illustration pairs
  const compat = validateSemanticTemplateCompatibility(question);
  if (!compat.compatible) {
    throw new Error(`Semantic template validation rejected: ${compat.flags.join('; ')}`);
  }

  // Run single-question deterministic QC check
  const singleAudit = runAcademicQualityControlAudit([question]).results[0];
  if (singleAudit && singleAudit.issueCategories.includes('INCORRECT_ANSWER')) {
    throw new Error(`Deterministic answer check failed: ${singleAudit.flags.join('; ')}`);
  }

  const nowIso = new Date().toISOString();
  const qcStatus: AcademicQcStatus =
    question.qcStatus && question.qcStatus !== 'DRAFT'
      ? question.qcStatus
      : singleAudit?.status ?? 'REVIEW_REQUIRED';
  const qcNotes =
    question.qcNotes && question.qcNotes.length > 0
      ? question.qcNotes
      : singleAudit
        ? [singleAudit.validatorEvidence, ...singleAudit.flags]
        : [];
  const activeVal = qcStatus === 'REJECTED' ? 0 : question.active ? 1 : 0;

  const existing = db
    .prepare('SELECT id FROM protected_questions WHERE id = ?')
    .get(question.id);

  const gradeLevel = normalizeGradeLevel(question.gradeLevel);
  if (!existing) {
    const totalRow = db
      .prepare('SELECT COUNT(*) as cnt FROM protected_questions')
      .get() as { cnt: number };
    if (totalRow.cnt >= MAX_QUESTION_BANK_CAPACITY) {
      throw new Error(`Question bank capacity limit (${MAX_QUESTION_BANK_CAPACITY}) reached`);
    }
    db.prepare(`
      INSERT INTO protected_questions (
        id, code, subject, topic, subtopic, difficulty, grade_level, pool, question_type,
        question_text, choices_json, correct_index, accepted_answers_json,
        explanation, hint, recommended_seconds, active,
        illustration_type, illustration_data_json, explanation_illustration_data_json,
        qc_status, qc_notes_json, source_tag, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      question.id,
      question.code,
      question.subject,
      question.topic,
      question.subtopic || question.topic,
      question.difficulty,
      gradeLevel,
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      serializeAcceptedAnswersAndRule(question.acceptedAnswers, question.answerCheckRule),
      question.explanation,
      question.hint || '',
      question.recommendedSeconds || 60,
      activeVal,
      question.illustration_type || 'none',
      question.illustration_data ? JSON.stringify(question.illustration_data) : null,
      question.explanation_illustration_data
        ? JSON.stringify(question.explanation_illustration_data)
        : null,
      qcStatus,
      JSON.stringify(qcNotes.slice(0, 20)),
      question.sourceTag ?? 'ADMIN_CUSTOM',
      question.createdAt ?? nowIso,
      nowIso
    );
  } else {
    db.prepare(`
      UPDATE protected_questions
      SET code = ?, subject = ?, topic = ?, subtopic = ?, difficulty = ?, grade_level = ?,
          pool = ?, question_type = ?, question_text = ?, choices_json = ?,
          correct_index = ?, accepted_answers_json = ?, explanation = ?, hint = ?,
          recommended_seconds = ?, active = ?, illustration_type = ?,
          illustration_data_json = ?, explanation_illustration_data_json = ?,
          qc_status = ?, qc_notes_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      question.code,
      question.subject,
      question.topic,
      question.subtopic || question.topic,
      question.difficulty,
      gradeLevel,
      question.pool || 'SECURE_EXAM',
      question.questionType || 'mcq',
      question.question,
      JSON.stringify(question.choices),
      question.correctIndex,
      serializeAcceptedAnswersAndRule(question.acceptedAnswers, question.answerCheckRule),
      question.explanation,
      question.hint || '',
      question.recommendedSeconds || 60,
      activeVal,
      question.illustration_type || 'none',
      question.illustration_data ? JSON.stringify(question.illustration_data) : null,
      question.explanation_illustration_data
        ? JSON.stringify(question.explanation_illustration_data)
        : null,
      qcStatus,
      JSON.stringify(qcNotes.slice(0, 20)),
      nowIso,
      question.id
    );
  }
  cachedQcReport = null;
  return getProtectedQuestionById(db, question.id)!;
}

export function updateQuestionQcStatusAdmin(
  db: DatabaseSync,
  questionId: string,
  qcStatus: AcademicQcStatus,
  note?: string
): ProtectedQuestion | null {
  ensureProtectedQuestionBankSeeded(db);
  const existing = getProtectedQuestionById(db, questionId);
  if (!existing) return null;
  const notes = [...(existing.qcNotes ?? [])];
  if (note && note.trim()) {
    notes.unshift(`[${new Date().toISOString().slice(0, 10)}] ${note.trim().slice(0, 240)}`);
  }
  // Automatically block REJECTED questions from exams; re-enable active when APPROVED/PUBLISHED
  const activeVal =
    qcStatus === 'REJECTED'
      ? 0
      : qcStatus === 'APPROVED' || qcStatus === 'PUBLISHED' || qcStatus === 'AUTO_VALIDATED'
        ? 1
        : existing.active
          ? 1
          : 0;
  db.prepare(`
    UPDATE protected_questions
    SET qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(qcStatus, JSON.stringify(notes.slice(0, 20)), activeVal, new Date().toISOString(), questionId);
  cachedQcReport = null;
  return getProtectedQuestionById(db, questionId);
}

export function revalidateProtectedQuestionsAdmin(
  db: DatabaseSync,
  questionId?: string
): { report: AcademicQcSummaryReport; updatedQuestion?: ProtectedQuestion | null } {
  ensureProtectedQuestionBankSeeded(db);
  // No row cap: the merged bank is 6,939 rows, so a LIMIT 5000 here
  // silently skipped the tail of the bank in revalidation/QC reports.
  const rows = db
    .prepare('SELECT * FROM protected_questions ORDER BY code ASC')
    .all() as unknown as ProtectedQuestionRow[];
  const questions = rows.map(rowToProtectedQuestion);
  const audit = runAcademicQualityControlAudit(questions);
  const nowIso = new Date().toISOString();

  const targetResults = questionId
    ? audit.results.filter((r) => r.questionId === questionId)
    : audit.results;

  const updateStmt = db.prepare(`
    UPDATE protected_questions
    SET qc_status = ?, qc_notes_json = ?, active = ?, updated_at = ?
    WHERE id = ?
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of targetResults) {
      const notes = [r.validatorEvidence, ...r.flags];
      const activeVal = r.status === 'REJECTED' ? 0 : 1;
      updateStmt.run(r.status, JSON.stringify(notes.slice(0, 20)), activeVal, nowIso, r.questionId);
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  cachedQcReport = audit.report;
  return {
    report: audit.report,
    updatedQuestion: questionId ? getProtectedQuestionById(db, questionId) : undefined,
  };
}

export function getOrComputeAcademicQcReport(db: DatabaseSync, forceRefresh = false): AcademicQcSummaryReport {
  ensureProtectedQuestionBankSeeded(db);
  if (cachedQcReport && !forceRefresh) return cachedQcReport;

  // No row cap: the merged bank is 6,939 rows, so a LIMIT 5000 here
  // silently skipped the tail of the bank in revalidation/QC reports.
  const rows = db
    .prepare('SELECT * FROM protected_questions ORDER BY code ASC')
    .all() as unknown as ProtectedQuestionRow[];
  const questions = rows.map(rowToProtectedQuestion);
  const audit = runAcademicQualityControlAudit(questions);
  cachedQcReport = audit.report;
  return audit.report;
}

export function invalidateAcademicQcReportCache(): void {
  cachedQcReport = null;
}
