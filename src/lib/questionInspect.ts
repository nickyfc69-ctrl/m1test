import {
  DIFFICULTY_ORDER,
  DIFFICULTY_QUOTA_PER_SUBJECT,
  Difficulty,
  Question,
  SUBJECTS,
  SubjectKey,
} from '../types/exam';

export interface QuestionBankInspection {
  total: number;
  activeCount: number;
  illustratedCount: number;
  bySubject: Record<SubjectKey, number>;
  byDifficulty: Record<Difficulty, number>;
  bySubjectDifficulty: Record<SubjectKey, Record<Difficulty, number>>;
  answerDistribution: [number, number, number, number];
  duplicateIds: string[];
  duplicateCodes: string[];
  duplicateQuestions: string[];
  invalidIds: string[];
  quotaMatches: boolean;
  isValid: boolean;
}

/**
 * Client-safe metadata inspector.
 * Never imports protected question banks or relies on client-side answer keys.
 */
export function inspectQuestionBank(questions: Question[]): QuestionBankInspection {
  const bySubject: Record<SubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
    aptitude: 0,
  };
  const emptyDiff = (): Record<Difficulty, number> => ({
    BASIC: 0,
    NORMAL: 0,
    ADVANCED: 0,
    HARD: 0,
    EXPERT: 0,
  });
  const byDifficulty = emptyDiff();
  const bySubjectDifficulty: Record<SubjectKey, Record<Difficulty, number>> = {
    math: emptyDiff(),
    science: emptyDiff(),
    english: emptyDiff(),
    thai: emptyDiff(),
    social: emptyDiff(),
    aptitude: emptyDiff(),
  };

  const answerDistribution: [number, number, number, number] = [0, 0, 0, 0];
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  const seenTexts = new Set<string>();
  const duplicateIds: string[] = [];
  const duplicateCodes: string[] = [];
  const duplicateQuestions: string[] = [];
  const invalidIds: string[] = [];
  let activeCount = 0;
  let illustratedCount = 0;

  for (const q of questions) {
    if (q.subject in bySubject) {
      bySubject[q.subject] += 1;
    } else {
      invalidIds.push(q.id || 'UNKNOWN');
    }

    if (DIFFICULTY_ORDER.includes(q.difficulty)) {
      byDifficulty[q.difficulty] += 1;
      if (q.subject in bySubjectDifficulty) {
        bySubjectDifficulty[q.subject][q.difficulty] += 1;
      }
    } else {
      invalidIds.push(q.code || q.id);
    }

    if (q.active) activeCount += 1;
    if (q.illustration_type && q.illustration_type !== 'none') {
      illustratedCount += 1;
    }

    if (seenIds.has(q.id)) duplicateIds.push(q.id);
    else seenIds.add(q.id);

    if (seenCodes.has(q.code)) duplicateCodes.push(q.code);
    else seenCodes.add(q.code);

    if (q.question) {
      const normalizedText = q.question.trim().toLowerCase().replace(/\s+/g, ' ');
      if (seenTexts.has(normalizedText)) duplicateQuestions.push(q.code || q.id);
      else seenTexts.add(normalizedText);
    }

    if (typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3) {
      answerDistribution[q.correctIndex] += 1;
    }
  }

  const quotaMatches = SUBJECTS.every((s) =>
    DIFFICULTY_ORDER.every(
      (d) => bySubjectDifficulty[s.key][d] >= DIFFICULTY_QUOTA_PER_SUBJECT[d]
    )
  );

  return {
    total: questions.length,
    activeCount,
    illustratedCount,
    bySubject,
    byDifficulty,
    bySubjectDifficulty,
    answerDistribution,
    duplicateIds,
    duplicateCodes,
    duplicateQuestions,
    invalidIds,
    quotaMatches,
    isValid:
      questions.length >= 600 &&
      duplicateIds.length === 0 &&
      duplicateCodes.length === 0 &&
      duplicateQuestions.length === 0 &&
      invalidIds.length === 0 &&
      SUBJECTS.every((s) => bySubject[s.key] >= 100) &&
      quotaMatches,
  };
}
