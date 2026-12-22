import { balanceQuestionChoices } from './choiceLengthBalancer.ts';
import { SOCIAL_LENGTH_FIX_2026 } from './socialLengthFix2026.ts';
import { SEVERE_LENGTH_FIX_2026 } from './severeLengthFix2026.ts';
import { HINT_LEAK_FIX_2026 } from './hintLeakFix2026.ts';

/**
 * Quality batch 2026-12-22 (V3_3_7):
 * 1. English correct-answer positions were skewed A200/B262/C161/D77.
 *    Deterministically swap the correct choice with a target slot for a
 *    subset of eligible items so the subject lands exactly 175/175/175/175.
 *    Correct choice TEXT is never altered; order-sensitive items
 *    (error-identification segments, "all/both/none of the above",
 *    ordering questions) are never permuted.
 * 2. Social (255 items) and severe non-social (110 items) length-bias:
 *    curated distractor expansions, correct text unchanged.
 * 3. True hint leaks: rewritten guidance hints.
 * QC status is untouched: REVIEW_REQUIRED stays REVIEW_REQUIRED.
 */

export interface QualityRow {
  id: string;
  subject: string;
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
  hint: string;
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function isPermutationSafe(row: QualityRow): boolean {
  if (row.choices.some((c) => /^\([A-D]\)/i.test(c.trim()))) return false;
  if (row.choices.some((c) => /all of the above|none of the above|both [a-d] and [a-d]/i.test(c))) return false;
  if (/correct order|arrange|put .* in order|sequence of/i.test(row.question)) return false;
  // Choices that reference other choices by letter/position
  if (row.choices.some((c) => /\b(option|choice) [a-d]\b/i.test(c))) return false;
  return true;
}

/**
 * Returns map id -> new correctIndex for English rows to swap to.
 * Greedy: while any position > target and another < target, move
 * eligible items (deterministic hash order) from surplus to deficit.
 */
export function planEnglishRebalance(rows: QualityRow[]): Map<string, number> {
  const english = rows.filter((r) => r.subject === 'english');
  const target = Math.floor(english.length / 4);
  const counts = [0, 0, 0, 0];
  for (const r of english) counts[r.correctIndex] += 1;
  const plan = new Map<string, number>();
  const eligible = english
    .filter(isPermutationSafe)
    .sort((a, b) => hashId(a.id) - hashId(b.id));
  for (const row of eligible) {
    const from = row.correctIndex;
    if (counts[from] <= target) continue;
    // most-deficient target slot
    let to = -1;
    for (let i = 0; i < 4; i += 1) {
      if (counts[i] < target && (to === -1 || counts[i] < counts[to])) to = i;
    }
    if (to === -1) break;
    plan.set(row.id, to);
    counts[from] -= 1;
    counts[to] += 1;
  }
  return plan;
}

export interface QualityFixResult {
  choices: [string, string, string, string];
  correctIndex: number;
  hint: string;
  changed: boolean;
}

/** Apply all quality fixes to one row. englishPlan from planEnglishRebalance. */
export function applyQualityFix2026(
  row: QualityRow,
  englishPlan: Map<string, number>
): QualityFixResult {
  let choices = [...row.choices] as [string, string, string, string];
  let correctIndex = row.correctIndex;
  let hint = row.hint;
  let changed = false;

  const curated = SOCIAL_LENGTH_FIX_2026[row.id] ?? SEVERE_LENGTH_FIX_2026[row.id];
  if (curated && curated[correctIndex] === choices[correctIndex]) {
    if (curated.some((c, i) => c !== choices[i])) changed = true;
    choices = [...curated] as [string, string, string, string];
  } else {
    // Existing clause-trim balancer for remaining mild bias
    const res = balanceQuestionChoices({
      id: row.id,
      subject: row.subject as never,
      question: row.question,
      choices,
      correctIndex,
    });
    if (res.changed) {
      choices = res.choices;
      changed = true;
    }
  }

  const newHint = HINT_LEAK_FIX_2026[row.id];
  if (newHint && newHint !== hint) {
    hint = newHint;
    changed = true;
  }

  const target = englishPlan.get(row.id);
  if (target !== undefined && target !== correctIndex) {
    const tmp = choices[target];
    choices[target] = choices[correctIndex];
    choices[correctIndex] = tmp;
    correctIndex = target;
    changed = true;
  }

  return { choices, correctIndex, hint, changed };
}
