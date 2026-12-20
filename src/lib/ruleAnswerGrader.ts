import type {
  AnswerCheckRule,
  AttemptEvidenceStatus,
  Question,
  QuestionAttempt,
  StructuredQuestionPrompt,
} from '../types/exam.ts';

/**
 * P2-ANSWER & P2-EVIDENCE Deterministic Rule-Based Grading Engine
 *
 * Security & Academic Integrity Guarantees:
 * - Zero `eval()`, zero `new Function()`, zero AI judgment dependency.
 * - Strict Thai digit (๐-๙) and whitespace normalization without sloppy fuzzy matching.
 * - Fraction/mixed-number rational arithmetic via exact GCD (no floating-point ambiguity on reduced check).
 * - Legacy pre-P2 attempts without `assistanceTracked: true` strictly map to `assistanceStatus: 'unknown'`.
 */

export const P2_EVIDENCE_POLICY_VERSION = '2026-12-12-p2.1';

const THAI_DIGIT_MAP: Record<string, string> = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
};

export function normalizeThaiDigits(raw: string): string {
  return raw
    .replace(/[๐-๙]/g, (ch) => THAI_DIGIT_MAP[ch] ?? ch)
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[−–—]/g, '-')
    .replace(/⁄/g, '/');
}

export function normalizeAllowlistText(raw: string, caseSensitive = false): string {
  const base = normalizeThaiDigits(raw)
    .trim()
    .replace(/\s+/g, ' ');
  return caseSensitive ? base : base.toLowerCase();
}

export interface ParsedRational {
  num: number;
  den: number;
  value: number;
  isReduced: boolean;
  format: 'integer' | 'decimal' | 'fraction' | 'mixed';
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Parses an integer, decimal, simple fraction (`a/b`), or mixed number (`w a/b`)
 * without `eval()`. Returns `null` if invalid or denominator === 0.
 */
export function parseStrictRational(rawInput: string): ParsedRational | null {
  const cleaned = normalizeThaiDigits(rawInput)
    .trim()
    .replace(/,/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;

  // Mixed number: e.g. "1 1/2" or "-2 3/4"
  const mixedMatch = /^([+-]?\d+)\s+(\d+)\/(\d+)$/.exec(cleaned);
  if (mixedMatch) {
    const whole = Number(mixedMatch[1]);
    const partNum = Number(mixedMatch[2]);
    const den = Number(mixedMatch[3]);
    if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(partNum) || !Number.isSafeInteger(den) || den <= 0) {
      return null;
    }
    if (partNum >= den) {
      // Improper fractional part inside mixed number is still mathematically valid, mark not reduced
      const sign = whole < 0 || cleaned.startsWith('-') ? -1 : 1;
      const absNum = Math.abs(whole) * den + partNum;
      return {
        num: sign * absNum,
        den,
        value: (sign * absNum) / den,
        isReduced: false,
        format: 'mixed',
      };
    }
    const sign = whole < 0 || cleaned.startsWith('-') ? -1 : 1;
    const absNum = Math.abs(whole) * den + partNum;
    const g = gcdInt(partNum, den);
    return {
      num: sign * absNum,
      den,
      value: (sign * absNum) / den,
      isReduced: g === 1,
      format: 'mixed',
    };
  }

  // Simple fraction: e.g. "3/4", "-2/4"
  const fracMatch = /^([+-]?\d+)\/([+-]?\d+)$/.exec(cleaned);
  if (fracMatch) {
    let num = Number(fracMatch[1]);
    let den = Number(fracMatch[2]);
    if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) {
      return null;
    }
    if (den < 0) {
      num = -num;
      den = -den;
    }
    const g = gcdInt(num, den);
    return {
      num,
      den,
      value: num / den,
      isReduced: g === 1 && den > 0,
      format: 'fraction',
    };
  }

  // Integer or decimal: e.g. "42", "-3.5", "0.25"
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) {
    const value = Number(cleaned);
    if (!Number.isFinite(value)) return null;
    const isInt = !cleaned.includes('.');
    if (isInt) {
      return {
        num: Math.trunc(value),
        den: 1,
        value,
        isReduced: true,
        format: 'integer',
      };
    }
    const decDigits = cleaned.split('.')[1]?.length ?? 0;
    const scale = Math.pow(10, Math.min(decDigits, 9));
    const num = Math.round(value * scale);
    const g = gcdInt(num, scale);
    return {
      num: num / g,
      den: scale / g,
      value,
      isReduced: true,
      format: 'decimal',
    };
  }

  return null;
}

export interface RuleGradeInput {
  selectedIndex?: number | null;
  textAnswer?: string | null;
  structuredAnswer?: Record<string, unknown> | null;
}

export interface RuleGradeResult {
  isCorrect: boolean;
  reasonCode: string;
}

function normalizeUnitToken(raw: string): string {
  return normalizeThaiDigits(raw)
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

function splitNumberAndUnit(rawInput: string): { numPart: string; unitPart: string } | null {
  const cleaned = normalizeThaiDigits(rawInput).trim().replace(/,/g, '');
  if (!cleaned) return null;

  // Match optional mixed number, fraction, or decimal at the start followed by unit text
  const m =
    /^([+-]?\d+\s+\d+\s*\/\s*\d+|[+-]?\d+\s*\/\s*\d+|[+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(.*)$/.exec(
      cleaned
    );
  if (!m) return null;
  return {
    numPart: m[1].trim(),
    unitPart: m[2].trim(),
  };
}

export function gradeRuleBasedAnswer(
  rule: AnswerCheckRule,
  input: RuleGradeInput
): RuleGradeResult {
  switch (rule.kind) {
    case 'numeric': {
      const raw = typeof input.textAnswer === 'string' ? input.textAnswer : '';
      const parsed = parseStrictRational(raw);
      if (!parsed || parsed.format === 'fraction' || parsed.format === 'mixed') {
        return { isCorrect: false, reasonCode: 'INVALID_NUMERIC' };
      }
      const tol = typeof rule.tolerance === 'number' && rule.tolerance >= 0 ? rule.tolerance : 1e-6;
      const ok = rule.expected.some((exp) => {
        if (typeof rule.decimalPlaces === 'number') {
          const factor = Math.pow(10, rule.decimalPlaces);
          const roundedInput = Math.round(parsed.value * factor) / factor;
          const roundedExp = Math.round(exp * factor) / factor;
          return Math.abs(roundedInput - roundedExp) <= Math.max(tol, 1e-9);
        }
        return Math.abs(parsed.value - exp) <= tol;
      });
      return { isCorrect: ok, reasonCode: ok ? 'MATCH_NUMERIC' : 'MISMATCH_NUMERIC' };
    }

    case 'fraction': {
      const raw = typeof input.textAnswer === 'string' ? input.textAnswer : '';
      const parsed = parseStrictRational(raw);
      if (!parsed) return { isCorrect: false, reasonCode: 'INVALID_FRACTION' };

      const allowEquivalent = rule.allowEquivalent !== false;
      const allowDecimal = rule.allowDecimal === true;
      const requireReduced = rule.requireReduced === true;
      const tol = typeof rule.tolerance === 'number' && rule.tolerance >= 0 ? rule.tolerance : 1e-9;

      if (!allowDecimal && parsed.format === 'decimal') {
        return { isCorrect: false, reasonCode: 'DECIMAL_NOT_ALLOWED' };
      }
      if (requireReduced && !parsed.isReduced) {
        return { isCorrect: false, reasonCode: 'FRACTION_NOT_REDUCED' };
      }

      const ok = rule.expected.some((expStr) => {
        const exp = parseStrictRational(expStr);
        if (!exp) return false;
        if (!allowEquivalent) {
          // Exact numerator & denominator match required (e.g. must literally write 2/4 if expected is 2/4)
          return parsed.num === exp.num && parsed.den === exp.den;
        }
        // Exact rational cross-multiplication if integers, with tolerance fallback for decimal comparison
        if (parsed.format !== 'decimal' && exp.format !== 'decimal') {
          return parsed.num * exp.den === exp.num * parsed.den;
        }
        return Math.abs(parsed.value - exp.value) <= tol;
      });
      return { isCorrect: ok, reasonCode: ok ? 'MATCH_FRACTION' : 'MISMATCH_FRACTION' };
    }

    case 'numeric_unit': {
      const raw = typeof input.textAnswer === 'string' ? input.textAnswer : '';
      const parts = splitNumberAndUnit(raw);
      if (!parts) return { isCorrect: false, reasonCode: 'INVALID_NUMERIC_UNIT' };
      const parsedNum = parseStrictRational(parts.numPart);
      if (!parsedNum) return { isCorrect: false, reasonCode: 'INVALID_NUMERIC_VALUE' };

      const requireUnit = rule.requireUnit !== false;
      const unitKey = normalizeUnitToken(parts.unitPart);
      if (requireUnit && !unitKey) {
        return { isCorrect: false, reasonCode: 'MISSING_UNIT' };
      }

      const normalizedAllowed = new Map<string, number>();
      normalizedAllowed.set(normalizeUnitToken(rule.canonicalUnit), 1);
      for (const [u, mult] of Object.entries(rule.allowedUnits)) {
        normalizedAllowed.set(normalizeUnitToken(u), mult);
      }

      const multiplier = unitKey ? normalizedAllowed.get(unitKey) : 1;
      if (multiplier === undefined || !Number.isFinite(multiplier)) {
        return { isCorrect: false, reasonCode: 'WRONG_UNIT' };
      }

      const converted = parsedNum.value * multiplier;
      const tol = typeof rule.tolerance === 'number' && rule.tolerance >= 0 ? rule.tolerance : 1e-6;
      const ok = Math.abs(converted - rule.expectedValue) <= tol;
      return { isCorrect: ok, reasonCode: ok ? 'MATCH_NUMERIC_UNIT' : 'MISMATCH_VALUE' };
    }

    case 'short_answer': {
      const raw = typeof input.textAnswer === 'string' ? input.textAnswer : '';
      const normIn = normalizeAllowlistText(raw, Boolean(rule.caseSensitive));
      if (!normIn) return { isCorrect: false, reasonCode: 'EMPTY_SHORT_ANSWER' };
      const ok = rule.allowlist.some(
        (allowed) => normalizeAllowlistText(allowed, Boolean(rule.caseSensitive)) === normIn
      );
      return { isCorrect: ok, reasonCode: ok ? 'MATCH_ALLOWLIST' : 'MISMATCH_ALLOWLIST' };
    }

    case 'step_fill': {
      const structured = input.structuredAnswer ?? {};
      const stepsMap =
        structured.steps && typeof structured.steps === 'object'
          ? (structured.steps as Record<string, unknown>)
          : structured;
      if (rule.steps.length === 0) return { isCorrect: false, reasonCode: 'EMPTY_RULE_STEPS' };
      for (const step of rule.steps) {
        const val = stepsMap[step.key];
        const stepRes = gradeRuleBasedAnswer(step.rule, {
          textAnswer: typeof val === 'string' || typeof val === 'number' ? String(val) : '',
          structuredAnswer: typeof val === 'object' && val !== null ? (val as Record<string, unknown>) : null,
        });
        if (!stepRes.isCorrect) {
          return { isCorrect: false, reasonCode: `STEP_FAILED_${step.key}` };
        }
      }
      return { isCorrect: true, reasonCode: 'MATCH_ALL_STEPS' };
    }

    case 'matching': {
      const structured = input.structuredAnswer ?? {};
      const pairs =
        structured.pairs && typeof structured.pairs === 'object'
          ? (structured.pairs as Record<string, unknown>)
          : structured;
      const expectedEntries = Object.entries(rule.expectedPairs);
      if (expectedEntries.length === 0) return { isCorrect: false, reasonCode: 'EMPTY_MATCHING_RULE' };
      for (const [leftKey, expectedRight] of expectedEntries) {
        const actual = pairs[leftKey];
        if (typeof actual !== 'string' || actual.trim() !== expectedRight.trim()) {
          return { isCorrect: false, reasonCode: `MATCHING_MISMATCH_${leftKey}` };
        }
      }
      return { isCorrect: true, reasonCode: 'MATCH_ALL_PAIRS' };
    }

    case 'ordering': {
      const structured = input.structuredAnswer ?? {};
      const actualOrder = Array.isArray(structured.order)
        ? structured.order.map((x) => String(x).trim())
        : typeof input.textAnswer === 'string' && input.textAnswer.trim()
          ? input.textAnswer.split(/[,>→]/).map((x) => x.trim()).filter(Boolean)
          : [];
      if (actualOrder.length !== rule.expectedOrder.length) {
        return { isCorrect: false, reasonCode: 'ORDER_LENGTH_MISMATCH' };
      }
      const ok = rule.expectedOrder.every((item, idx) => actualOrder[idx] === item);
      return { isCorrect: ok, reasonCode: ok ? 'MATCH_ORDER' : 'MISMATCH_ORDER' };
    }

    case 'answer_reason': {
      const structured = input.structuredAnswer ?? {};
      const answerText =
        typeof structured.answerText === 'string'
          ? structured.answerText
          : typeof input.textAnswer === 'string'
            ? input.textAnswer
            : '';
      const reasonId = typeof structured.reasonId === 'string' ? structured.reasonId.trim() : '';

      const ansRes = gradeRuleBasedAnswer(rule.answerRule, {
        textAnswer: answerText,
        structuredAnswer:
          structured.answerStructured && typeof structured.answerStructured === 'object'
            ? (structured.answerStructured as Record<string, unknown>)
            : null,
      });
      const reasonOk = Boolean(reasonId) && rule.expectedReasonIds.includes(reasonId);
      const requireBoth = rule.requireBoth !== false;
      const ok = requireBoth ? ansRes.isCorrect && reasonOk : ansRes.isCorrect;
      if (!ansRes.isCorrect) return { isCorrect: false, reasonCode: 'ANSWER_PART_INCORRECT' };
      if (requireBoth && !reasonOk) return { isCorrect: false, reasonCode: 'REASON_PART_INCORRECT' };
      return { isCorrect: ok, reasonCode: 'MATCH_ANSWER_AND_REASON' };
    }
  }
}

/**
 * P2-EVIDENCE: Build 3 progressive Practice hints [แนวคิด, วิธีเริ่ม, ขั้นตอนเพิ่มเติม]
 * without leaking the final answer.
 */
export function deriveThreeStepHints(
  question: Pick<Question, 'hint' | 'hints' | 'topic' | 'subtopic'>
): [string, string, string] {
  if (
    Array.isArray(question.hints) &&
    question.hints.length === 3 &&
    question.hints.every((h) => typeof h === 'string' && h.trim().length > 0)
  ) {
    return [question.hints[0].trim(), question.hints[1].trim(), question.hints[2].trim()];
  }
  const baseHint = (question.hint || '').trim();
  const topicLabel = question.topic || 'บทเรียนนี้';
  const step1 = `แนวคิดหลัก: เชื่อมโยงโจทย์เข้ากับเรื่อง "${topicLabel}"${question.subtopic && question.subtopic !== topicLabel ? ` (${question.subtopic})` : ''} แล้วระบุสิ่งที่โจทย์กำหนดและสิ่งที่โจทย์ถามให้ชัด`;
  const step2 = baseHint
    ? `วิธีเริ่มต้น: ${baseHint}`
    : `วิธีเริ่มต้น: เขียนข้อมูลสำคัญจากโจทย์เป็นสัญลักษณ์หรือตารางสั้น ๆ และตัดตัวเลือกที่ไม่สมเหตุสมผลออกก่อน`;
  const step3 =
    'ขั้นตอนเพิ่มเติม: ตรวจสอบหน่วย เงื่อนไขพิเศษ และลองแทนค่าคำตอบกลับเข้าไปในโจทย์เพื่อยืนยันความถูกต้องก่อนส่ง';
  return [step1, step2, step3];
}

/**
 * P2-EVIDENCE: Classifies an attempt cleanly while strictly preserving legacy honesty:
 * - Legacy pre-P2 attempts (`assistanceTracked !== true`) MUST report `assistanceStatus: 'unknown'`
 *   and NEVER claim first-try independent mastery retroactively.
 * - Rapid responses (<=4s) are marked `needsVerification: true`, never accused of cheating.
 */
export function classifyAttemptEvidence(
  attempt: QuestionAttempt,
  options: { isCorrectOverride?: boolean | null; isTextInput?: boolean } = {}
): {
  evidenceStatus: AttemptEvidenceStatus;
  assistanceStatus: 'none' | 'hinted' | 'revealed' | 'unknown';
  needsVerification: boolean;
} {
  const isCorrect =
    options.isCorrectOverride !== undefined ? options.isCorrectOverride : attempt.isCorrect;

  if (attempt.isUnknown) {
    return {
      evidenceStatus: 'unknown_self_reported',
      assistanceStatus: attempt.assistanceTracked ? 'none' : 'unknown',
      needsVerification: false,
    };
  }

  const hasAnswer =
    attempt.selectedIndex !== null ||
    (typeof attempt.textAnswer === 'string' && attempt.textAnswer.trim().length > 0) ||
    hasStructuredAnswerValue(attempt.structuredAnswer);

  if (attempt.skipped || !hasAnswer) {
    return {
      evidenceStatus: 'unanswered',
      assistanceStatus: attempt.assistanceTracked ? 'none' : 'unknown',
      needsVerification: false,
    };
  }

  // Neutral verification flag (<=4s on MCQ; never compared identically for text inputs)
  const needsVerification =
    !options.isTextInput && attempt.timeSpentSec > 0 && attempt.timeSpentSec <= 4;

  if (attempt.assistanceTracked !== true) {
    return {
      evidenceStatus: isCorrect === true ? 'legacy_untracked_correct' : 'incorrect',
      assistanceStatus: 'unknown',
      needsVerification,
    };
  }

  const usedHint = (attempt.hintsUsedCount ?? 0) > 0 || (attempt.hintEvents?.length ?? 0) > 0;
  const answeredAtMs = attempt.answeredAt ? Date.parse(attempt.answeredAt) : Number.NaN;
  const hadPriorRevealEvent = (attempt.revealEvents ?? []).some((ev) => {
    if (ev.kind === 'retry_check') return true;
    const evMs = Date.parse(ev.at);
    return Number.isFinite(answeredAtMs) && Number.isFinite(evMs) && evMs < answeredAtMs;
  });
  const hadReveal = Boolean(attempt.isRetryAfterReveal) || hadPriorRevealEvent;
  const assistanceStatus: 'none' | 'hinted' | 'revealed' = hadReveal
    ? 'revealed'
    : usedHint
      ? 'hinted'
      : 'none';

  if (isCorrect !== true) {
    return {
      evidenceStatus: 'incorrect',
      assistanceStatus,
      needsVerification,
    };
  }

  return {
    evidenceStatus: assistanceStatus === 'none' ? 'independent_correct' : 'assisted_correct',
    assistanceStatus,
    needsVerification,
  };
}

/**
 * P2-ANSWER QC-verified reference rules covering all structured non-AI grading types.
 * Used for deterministic verification and authoring templates (does NOT alter the 636 live questions).
 */
export const QC_VERIFIED_P2_RULE_SAMPLES: Array<{
  id: string;
  inputType: string;
  promptTh: string;
  rule: AnswerCheckRule;
}> = [
  {
    id: 'p2-sample-numeric',
    inputType: 'numeric',
    promptTh: 'หาค่าเฉลี่ยของ 12, 15, 18 และ 21',
    rule: { kind: 'numeric', expected: [16.5], tolerance: 0.01 },
  },
  {
    id: 'p2-sample-fraction-equiv',
    inputType: 'fraction',
    promptTh: 'จงหาผลบวกของ 1/4 + 1/4 (อนุญาตเศษส่วนเท่ากันและทศนิยม)',
    rule: { kind: 'fraction', expected: ['1/2'], allowEquivalent: true, allowDecimal: true },
  },
  {
    id: 'p2-sample-fraction-reduced',
    inputType: 'fraction',
    promptTh: 'จงเขียน 6/8 ในรูปเศษส่วนอย่างต่ำ',
    rule: { kind: 'fraction', expected: ['3/4'], allowEquivalent: true, allowDecimal: false, requireReduced: true },
  },
  {
    id: 'p2-sample-numeric-unit',
    inputType: 'numeric_unit',
    promptTh: 'เชือกยาว 1.5 เมตร เท่ากับกี่เซนติเมตร (ระบุหน่วย)',
    rule: {
      kind: 'numeric_unit',
      expectedValue: 150,
      canonicalUnit: 'ซม.',
      allowedUnits: { 'ซม.': 1, 'เซนติเมตร': 1, cm: 1, 'ม.': 100, 'เมตร': 100, m: 100 },
      tolerance: 1e-6,
      requireUnit: true,
    },
  },
  {
    id: 'p2-sample-short-answer',
    inputType: 'short_answer',
    promptTh: 'ออร์แกเนลล์ที่ทำหน้าที่สังเคราะห์ด้วยแสงในเซลล์พืชคืออะไร',
    rule: { kind: 'short_answer', allowlist: ['คลอโรพลาสต์', 'chloroplast'] },
  },
  {
    id: 'p2-sample-step-fill',
    inputType: 'step_fill',
    promptTh: 'เติมขั้นตอนการแก้สมการ 2x + 4 = 14',
    rule: {
      kind: 'step_fill',
      steps: [
        { key: 'step1', label: '2x =', rule: { kind: 'numeric', expected: [10] } },
        { key: 'step2', label: 'x =', rule: { kind: 'numeric', expected: [5] } },
      ],
    },
  },
  {
    id: 'p2-sample-matching',
    inputType: 'matching',
    promptTh: 'จับคู่รูปเรขาคณิตกับสูตรพื้นที่',
    rule: {
      kind: 'matching',
      expectedPairs: { triangle: 'half_bh', rectangle: 'wl', circle: 'pi_r2' },
    },
  },
  {
    id: 'p2-sample-ordering',
    inputType: 'ordering',
    promptTh: 'เรียงลำดับเศษส่วนจากน้อยไปมาก: 1/2, 1/4, 3/4',
    rule: { kind: 'ordering', expectedOrder: ['1/4', '1/2', '3/4'] },
  },
  {
    id: 'p2-sample-answer-reason',
    inputType: 'answer_reason',
    promptTh: 'น้ำเดือดที่ความดันปกติกี่องศาเซลเซียส และเพราะเหตุใดความร้อนจึงคงที่ขณะเดือด',
    rule: {
      kind: 'answer_reason',
      answerRule: {
        kind: 'numeric_unit',
        expectedValue: 100,
        canonicalUnit: '°c',
        allowedUnits: { '°c': 1, c: 1, 'องศาเซลเซียส': 1 },
        requireUnit: false,
      },
      expectedReasonIds: ['latent_heat'],
      requireBoth: true,
    },
  },
];

/**
 * WP-02: Checks whether a structuredAnswer object contains at least one meaningful user response.
 * Prevents empty scaffolds (e.g. `{ steps: { s1: '' } }` or `{ order: [] }`) from falsely counting as answered.
 */
export function hasStructuredAnswerValue(
  structured: Record<string, unknown> | null | undefined
): boolean {
  if (!structured || typeof structured !== 'object' || Array.isArray(structured)) return false;

  if (structured.steps && typeof structured.steps === 'object' && !Array.isArray(structured.steps)) {
    const entries = Object.values(structured.steps as Record<string, unknown>);
    if (entries.some((v) => typeof v === 'string' && v.trim().length > 0)) return true;
  }

  if (structured.pairs && typeof structured.pairs === 'object' && !Array.isArray(structured.pairs)) {
    const entries = Object.values(structured.pairs as Record<string, unknown>);
    if (entries.some((v) => typeof v === 'string' && v.trim().length > 0)) return true;
  }

  if (Array.isArray(structured.order)) {
    if (structured.order.some((v) => typeof v === 'string' && v.trim().length > 0)) return true;
  }

  if (typeof structured.answerText === 'string' && structured.answerText.trim().length > 0) {
    return true;
  }
  if (typeof structured.reasonId === 'string' && structured.reasonId.trim().length > 0) {
    return true;
  }

  return false;
}

/**
 * WP-02: Formats a student's structuredAnswer into concise Thai text for result review tables.
 */
export function formatStructuredAnswerSummary(
  structured: Record<string, unknown> | null | undefined,
  prompt?: StructuredQuestionPrompt
): string {
  if (!hasStructuredAnswerValue(structured) || !structured) return 'ไม่ได้ตอบ';

  if (structured.steps && typeof structured.steps === 'object' && !Array.isArray(structured.steps)) {
    const stepsMap = structured.steps as Record<string, unknown>;
    const stepMeta = prompt?.kind === 'step_fill' ? prompt.steps : [];
    const parts = Object.entries(stepsMap)
      .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
      .map(([k, val]) => {
        const label = stepMeta.find((s) => s.key === k)?.label ?? k;
        return `${label} ${String(val).trim()}`;
      });
    if (parts.length > 0) return parts.join(' · ');
  }

  if (structured.pairs && typeof structured.pairs === 'object' && !Array.isArray(structured.pairs)) {
    const pairsMap = structured.pairs as Record<string, unknown>;
    const leftMeta = prompt?.kind === 'matching' ? prompt.leftItems : [];
    const rightMeta = prompt?.kind === 'matching' ? prompt.rightItems : [];
    const parts = Object.entries(pairsMap)
      .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
      .map(([lKey, rVal]) => {
        const lLabel = leftMeta.find((i) => i.id === lKey)?.label ?? lKey;
        const rLabel = rightMeta.find((i) => i.id === String(rVal))?.label ?? String(rVal);
        return `${lLabel} → ${rLabel}`;
      });
    if (parts.length > 0) return parts.join(' | ');
  }

  if (Array.isArray(structured.order)) {
    const itemsMeta = prompt?.kind === 'ordering' ? prompt.items : [];
    const parts = structured.order
      .map((id) => String(id).trim())
      .filter(Boolean)
      .map((id) => itemsMeta.find((i) => i.id === id)?.label ?? id);
    if (parts.length > 0) return parts.join(' → ');
  }

  const answerText = typeof structured.answerText === 'string' ? structured.answerText.trim() : '';
  const reasonId = typeof structured.reasonId === 'string' ? structured.reasonId.trim() : '';
  if (answerText || reasonId) {
    const reasonMeta = prompt?.kind === 'answer_reason' ? prompt.reasonOptions : [];
    const reasonLabel = reasonMeta.find((r) => r.id === reasonId)?.label ?? reasonId;
    if (answerText && reasonLabel) return `คำตอบ: ${answerText} (เหตุผล: ${reasonLabel})`;
    if (answerText) return `คำตอบ: ${answerText}`;
    return `เหตุผล: ${reasonLabel}`;
  }

  return 'บันทึกคำตอบแล้ว';
}

function deterministicSeedHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicShuffle<T>(items: T[], seed: string): T[] {
  const arr = [...items];
  let state = deterministicSeedHash(seed) || 1;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function inferInputModeFromRule(rule?: AnswerCheckRule): 'decimal' | 'text' {
  if (!rule) return 'text';
  return rule.kind === 'numeric' ? 'decimal' : 'text';
}

/**
 * WP-02 STRICT NON-SECRET SANITIZER:
 * Derives client-safe StructuredQuestionPrompt metadata for `step_fill`, `matching`, `ordering`,
 * and `answer_reason` without EVER leaking expected answers, expectedPairs, expectedOrder, or expectedReasonIds.
 */
export function buildSanitizedStructuredPrompt(
  question: Pick<Question, 'id' | 'questionType' | 'choices' | 'illustration_data' | 'answerCheckRule' | 'structuredPrompt'>
): StructuredQuestionPrompt | undefined {
  const qType = question.questionType;
  if (
    qType !== 'step_fill' &&
    qType !== 'matching' &&
    qType !== 'ordering' &&
    qType !== 'answer_reason'
  ) {
    return undefined;
  }

  const rawOverride =
    question.structuredPrompt ??
    (question.illustration_data?.structuredPrompt &&
    typeof question.illustration_data.structuredPrompt === 'object' &&
    !Array.isArray(question.illustration_data.structuredPrompt)
      ? (question.illustration_data.structuredPrompt as Record<string, unknown>)
      : undefined);

  const rule = question.answerCheckRule;

  if (qType === 'step_fill') {
    const overrideSteps =
      rawOverride && rawOverride.kind === 'step_fill' && Array.isArray((rawOverride as { steps?: unknown }).steps)
        ? ((rawOverride as { steps: Array<{ key?: unknown; label?: unknown; placeholder?: unknown; inputMode?: unknown }> }).steps)
        : [];
    if (overrideSteps.length > 0) {
      return {
        kind: 'step_fill',
        steps: overrideSteps
          .map((s, idx) => ({
            key: typeof s.key === 'string' && s.key.trim() ? s.key.trim() : `step${idx + 1}`,
            label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : `ขั้นที่ ${idx + 1}`,
            placeholder: typeof s.placeholder === 'string' ? s.placeholder : undefined,
            inputMode: s.inputMode === 'decimal' ? ('decimal' as const) : ('text' as const),
          })),
      };
    }
    if (rule && rule.kind === 'step_fill' && Array.isArray(rule.steps) && rule.steps.length > 0) {
      return {
        kind: 'step_fill',
        steps: rule.steps.map((step, idx) => ({
          key: step.key,
          label: step.label?.trim() || `ขั้นที่ ${idx + 1}`,
          placeholder: step.rule.kind === 'numeric' ? 'กรอกตัวเลข' : 'กรอกคำตอบขั้นตอนนี้',
          inputMode: inferInputModeFromRule(step.rule),
        })),
      };
    }
    return {
      kind: 'step_fill',
      steps: [
        { key: 'step1', label: 'ขั้นที่ 1', placeholder: 'กรอกคำตอบขั้นที่ 1', inputMode: 'text' },
        { key: 'step2', label: 'ขั้นที่ 2', placeholder: 'กรอกคำตอบขั้นที่ 2', inputMode: 'text' },
      ],
    };
  }

  if (qType === 'matching') {
    const overrideLeft =
      rawOverride && rawOverride.kind === 'matching' && Array.isArray((rawOverride as { leftItems?: unknown }).leftItems)
        ? ((rawOverride as { leftItems: Array<{ id?: unknown; label?: unknown }> }).leftItems)
            .filter((i) => typeof i?.id === 'string' && i.id.trim().length > 0)
            .map((i) => ({ id: String(i.id).trim(), label: typeof i.label === 'string' && i.label.trim() ? i.label.trim() : String(i.id).trim() }))
        : [];
    const overrideRight =
      rawOverride && rawOverride.kind === 'matching' && Array.isArray((rawOverride as { rightItems?: unknown }).rightItems)
        ? ((rawOverride as { rightItems: Array<{ id?: unknown; label?: unknown }> }).rightItems)
            .filter((i) => typeof i?.id === 'string' && i.id.trim().length > 0)
            .map((i) => ({ id: String(i.id).trim(), label: typeof i.label === 'string' && i.label.trim() ? i.label.trim() : String(i.id).trim() }))
        : [];

    let leftItems = overrideLeft;
    let rightItems = overrideRight;

    if ((leftItems.length === 0 || rightItems.length === 0) && rule && rule.kind === 'matching') {
      const entries = Object.entries(rule.expectedPairs ?? {});
      if (leftItems.length === 0) {
        leftItems = entries.map(([k]) => ({ id: k, label: k }));
      }
      if (rightItems.length === 0) {
        const uniqueRight = Array.from(new Set(entries.map(([, v]) => String(v))));
        rightItems = uniqueRight.map((v) => ({ id: v, label: v }));
      }
    }

    // Deterministically shuffle rightItems so array order NEVER leaks expectedPairs
    const shuffledRight = deterministicShuffle(rightItems, `${question.id}:matching:right`);
    if (
      rule &&
      rule.kind === 'matching' &&
      shuffledRight.length >= 2 &&
      leftItems.length === shuffledRight.length
    ) {
      const allAligned = leftItems.every(
        (l, idx) => rule.expectedPairs[l.id] === shuffledRight[idx]?.id
      );
      if (allAligned) {
        const first = shuffledRight.shift()!;
        shuffledRight.push(first);
      }
    }

    return {
      kind: 'matching',
      leftItems,
      rightItems: shuffledRight,
    };
  }

  if (qType === 'ordering') {
    const overrideItems =
      rawOverride && rawOverride.kind === 'ordering' && Array.isArray((rawOverride as { items?: unknown }).items)
        ? ((rawOverride as { items: Array<{ id?: unknown; label?: unknown }> }).items)
            .filter((i) => typeof i?.id === 'string' && i.id.trim().length > 0)
            .map((i) => ({ id: String(i.id).trim(), label: typeof i.label === 'string' && i.label.trim() ? i.label.trim() : String(i.id).trim() }))
        : [];
    const directionLabel =
      rawOverride && rawOverride.kind === 'ordering' && typeof (rawOverride as { directionLabel?: unknown }).directionLabel === 'string'
        ? String((rawOverride as { directionLabel: string }).directionLabel)
        : undefined;

    const baseItems =
      overrideItems.length > 0
        ? overrideItems
        : rule && rule.kind === 'ordering'
          ? rule.expectedOrder.map((id) => ({ id, label: id }))
          : (question.choices ?? [])
              .map((c) => c.trim())
              .filter(Boolean)
              .map((c) => ({ id: c, label: c }));

    // Deterministically scramble items and guarantee initial display order !== expectedOrder (when >= 2)
    const scrambled = deterministicShuffle(baseItems, `${question.id}:ordering:items`);
    if (rule && rule.kind === 'ordering' && scrambled.length >= 2) {
      const matchesExpected =
        scrambled.length === rule.expectedOrder.length &&
        scrambled.every((item, idx) => item.id === rule.expectedOrder[idx]);
      if (matchesExpected) {
        const tmp = scrambled[0];
        scrambled[0] = scrambled[scrambled.length - 1];
        scrambled[scrambled.length - 1] = tmp;
      }
    }

    return {
      kind: 'ordering',
      directionLabel,
      items: scrambled,
    };
  }

  // answer_reason
  const overrideReasons =
    rawOverride &&
    rawOverride.kind === 'answer_reason' &&
    Array.isArray((rawOverride as { reasonOptions?: unknown }).reasonOptions)
      ? ((rawOverride as { reasonOptions: Array<{ id?: unknown; label?: unknown }> }).reasonOptions)
          .filter((r) => typeof r?.id === 'string' && r.id.trim().length > 0)
          .map((r) => ({
            id: String(r.id).trim(),
            label: typeof r.label === 'string' && r.label.trim() ? r.label.trim() : String(r.id).trim(),
          }))
      : [];

  const fallbackReasons =
    overrideReasons.length > 0
      ? overrideReasons
      : (question.choices ?? [])
          .map((choice, idx) => ({ id: `reason_${idx + 1}`, label: choice.trim() }))
          .filter((r) => r.label.length > 0);

  const answerInputMode: 'decimal' | 'text' =
    rawOverride && rawOverride.kind === 'answer_reason' && (rawOverride as { answerInputMode?: unknown }).answerInputMode === 'decimal'
      ? 'decimal'
      : rule && rule.kind === 'answer_reason'
        ? inferInputModeFromRule(rule.answerRule)
        : 'text';

  return {
    kind: 'answer_reason',
    answerLabel:
      rawOverride && rawOverride.kind === 'answer_reason' && typeof (rawOverride as { answerLabel?: unknown }).answerLabel === 'string'
        ? String((rawOverride as { answerLabel: string }).answerLabel)
        : 'ส่วนที่ 1: คำตอบของคุณ',
    answerPlaceholder:
      rawOverride && rawOverride.kind === 'answer_reason' && typeof (rawOverride as { answerPlaceholder?: unknown }).answerPlaceholder === 'string'
        ? String((rawOverride as { answerPlaceholder: string }).answerPlaceholder)
        : answerInputMode === 'decimal'
          ? 'พิมพ์คำตอบเป็นตัวเลข'
          : 'พิมพ์คำตอบของคุณ...',
    answerInputMode,
    reasonLabel:
      rawOverride && rawOverride.kind === 'answer_reason' && typeof (rawOverride as { reasonLabel?: unknown }).reasonLabel === 'string'
        ? String((rawOverride as { reasonLabel: string }).reasonLabel)
        : 'ส่วนที่ 2: เลือกเหตุผลที่รองรับคำตอบ',
    reasonOptions: fallbackReasons,
  };
}

