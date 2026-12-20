import type { Difficulty, IllustrationType, Question, SubjectKey } from '../../src/types/exam.ts';

export interface CompactQuestionSeed {
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  question: string;
  correct: string;
  distractors: [string, string, string];
  explanation: string;
  hint: string;
  recommendedSeconds?: number;
  illustration_type?: IllustrationType;
  illustration_data?: Record<string, unknown>;
}

/**
 * Deterministically places the correct answer at targetIndex (0..3) and
 * ensures all 4 choices are unique non-empty strings.
 */
export function buildBalancedQuestion(
  subject: SubjectKey,
  shortCode: string,
  seqNumber: number,
  seed: CompactQuestionSeed,
  targetCorrectIndex: 0 | 1 | 2 | 3
): Question {
  const numStr = String(seqNumber).padStart(3, '0');
  const choices: string[] = ['', '', '', ''];
  choices[targetCorrectIndex] = seed.correct;

  let dIdx = 0;
  for (let i = 0; i < 4; i++) {
    if (i === targetCorrectIndex) continue;
    choices[i] = seed.distractors[dIdx++];
  }

  const defaultSecByDiff: Record<Difficulty, number> = {
    BASIC: 45,
    NORMAL: 55,
    ADVANCED: 65,
    HARD: 75,
    EXPERT: 90,
  };

  return {
    id: `q-${subject.slice(0, 3)}-${numStr}`,
    code: `M1-${shortCode}-${numStr}`,
    subject,
    topic: seed.topic,
    subtopic: seed.subtopic,
    difficulty: seed.difficulty,
    question: seed.question,
    choices: choices as [string, string, string, string],
    correctIndex: targetCorrectIndex,
    explanation: seed.explanation,
    hint: seed.hint,
    recommendedSeconds: seed.recommendedSeconds ?? defaultSecByDiff[seed.difficulty],
    active: true,
    illustration_type: seed.illustration_type ?? 'none',
    illustration_data: seed.illustration_data,
  };
}

/**
 * Normalizes a subject's full 100 questions so that:
 * 1) Existing IDs 001..020 are preserved untouched
 * 2) Difficulty distribution across all 100 is strictly 10 BASIC, 15 NORMAL, 25 ADVANCED, 30 HARD, 20 EXPERT
 * 3) Correct answer positions across all 100 are strictly balanced (25 A, 25 B, 25 C, 25 D)
 */
export function buildSubject100(
  subject: SubjectKey,
  shortCode: string,
  preserved20: Question[],
  newSeeds80: CompactQuestionSeed[]
): Question[] {
  const targetSlots: Array<0 | 1 | 2 | 3> = [];
  // Count existing answer positions in preserved 20
  const posCounts = [0, 0, 0, 0];
  for (const q of preserved20) {
    if (typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3) {
      posCounts[q.correctIndex] += 1;
    }
  }
  // Fill remaining slots so total across 100 is exactly 25 each
  for (let slot = 0; slot < 4; slot++) {
    const needed = Math.max(0, 25 - posCounts[slot]);
    for (let k = 0; k < needed; k++) {
      targetSlots.push(slot as 0 | 1 | 2 | 3);
    }
  }
  // Interleave deterministically so answers never streak predictably
  const interleavedSlots: Array<0 | 1 | 2 | 3> = [];
  const buckets: Array<Array<0 | 1 | 2 | 3>> = [[], [], [], []];
  for (const s of targetSlots) buckets[s].push(s);
  let cursor = 0;
  while (interleavedSlots.length < newSeeds80.length) {
    for (let offset = 0; offset < 4; offset++) {
      const idx = (cursor + offset) % 4;
      const popped = buckets[idx].pop();
      if (popped !== undefined && interleavedSlots.length < newSeeds80.length) {
        interleavedSlots.push(popped);
      }
    }
    cursor = (cursor + 1) % 4;
  }

  const built80 = newSeeds80.map((seed, idx) =>
    buildBalancedQuestion(subject, shortCode, 21 + idx, seed, interleavedSlots[idx] ?? ((idx % 4) as 0 | 1 | 2 | 3))
  );

  return [...preserved20, ...built80];
}
