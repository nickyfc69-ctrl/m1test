import { DIFFICULTY_ORDER } from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  Difficulty,
  IllustrationType,
  ProtectedQuestion,
  SubjectKey,
} from '../src/types/exam.ts';
import { assessChoiceLengthBias } from './questionBank/choiceLengthBalancer.ts';

export type QcIssueCategory =
  | 'INCORRECT_ANSWER'
  | 'INCORRECT_EXPLANATION'
  | 'INCORRECT_TOPIC'
  | 'INCORRECT_SUBTOPIC'
  | 'ILLUSTRATION_MISMATCH'
  | 'DUPLICATE'
  | 'NEAR_DUPLICATE'
  | 'INVALID_DIFFICULTY'
  | 'STRUCTURAL_ERROR'
  | 'AMBIGUITY'
  | 'CHOICE_LENGTH_BIAS';

export interface QuestionQcResult {
  questionId: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  illustrationType: IllustrationType;
  templateId: string;
  status: AcademicQcStatus;
  deterministicVerified: boolean;
  structuralPassed: boolean;
  diagramConsistent: boolean;
  topicConsistent: boolean;
  subtopicConsistent: boolean;
  answerVerified: boolean | null; // true = independently verified, false = mismatch, null = qualitative/needs SME
  nearDuplicateOf: string | null;
  exactDuplicateOf: string | null;
  issueCategories: QcIssueCategory[];
  flags: string[];
  validatorEvidence: string;
}

export interface AcademicQcSummaryReport {
  generatedAt: string;
  totalQuestions: number;
  validatedQuestions: number;
  reviewRequiredQuestions: number;
  incorrectAnswers: number;
  incorrectExplanations: number;
  incorrectTopics: number;
  incorrectSubtopics: number;
  illustrationMismatches: number;
  duplicateQuestions: number;
  nearDuplicateQuestions: number;
  invalidDifficulties: number;
  approvedForExamCount: number;
  blockedFromExamCount: number;
  byStatus: Record<AcademicQcStatus, number>;
  bySubject: Record<
    SubjectKey,
    {
      total: number;
      autoValidated: number;
      reviewRequired: number;
      approved: number;
      rejected: number;
      flaggedWarnings: number;
    }
  >;
  structuralErrors: number;
  deterministicMathVerified: number;
  deterministicSequenceVerified: number;
  deterministicScienceVerified: number;
  deterministicSpatialVerified: number;
  diagramMismatchFlags: number;
  nearDuplicatePairs: Array<{ idA: string; idB: string; similarity: number; exact?: boolean }>;
  multipleEquivalentChoiceFlags: number;
  choiceLengthBiasWarnings: number;
  flaggedItems: QuestionQcResult[];
  allItems: QuestionQcResult[];
  honestDisclosure: string;
}

const VALID_DIFFICULTIES = new Set<string>(DIFFICULTY_ORDER);
const VALID_SUBJECTS = new Set<SubjectKey>([
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
]);

/* ==================== PHASE 3: STRICT TEMPLATE & ILLUSTRATION COMPATIBILITY REGISTRY ==================== */

/**
 * Allowed illustration types per subject. Any combination outside this registry
 * is rejected automatically during audit and admin save.
 */
const ALLOWED_ILLUSTRATIONS_BY_SUBJECT: Record<SubjectKey, Set<IllustrationType>> = {
  math: new Set([
    'none',
    'geometry',
    'bar_model',
    'fraction_number_line',
    'chart_table',
    'aptitude_pattern',
  ]),
  science: new Set([
    'none',
    'science_experiment',
    'circuit',
    'human_body',
    'chart_table',
    'geometry',
    'map_timeline',
  ]),
  english: new Set(['none', 'english_scene', 'chart_table', 'map_timeline']),
  thai: new Set(['none', 'thai_reading', 'chart_table']),
  social: new Set(['none', 'map_timeline', 'chart_table', 'science_experiment']),
  aptitude: new Set([
    'none',
    'aptitude_pattern',
    'geometry',
    'chart_table',
    'bar_model',
  ]),
};

export interface SemanticCompatibilityResult {
  compatible: boolean;
  templateId: string;
  topicConsistent: boolean;
  subtopicConsistent: boolean;
  diagramConsistent: boolean;
  categories: QcIssueCategory[];
  flags: string[];
}

function combinedTextOf(q: ProtectedQuestion): string {
  return `${q.topic} ${q.subtopic} ${q.question}`.toLowerCase();
}

function extractAllNumbers(text: string): number[] {
  const matches = text.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g) ?? [];
  return matches.map(Number).filter((n) => Number.isFinite(n));
}

/**
 * PHASE 3 STRICT VALIDATOR:
 * Validates SUBJECT + TOPIC + SUBTOPIC + QUESTION_TYPE + TEMPLATE_ID + ILLUSTRATION_TYPE + ILLUSTRATION_PARAMETERS.
 * Automatically rejects semantic mismatches (such as cuboid geometry on arithmetic mean,
 * electrical circuit on separating mixtures, human body on sedimentary rock, answer leaks in SVG, etc.).
 */
export function validateSemanticTemplateCompatibility(
  q: ProtectedQuestion
): SemanticCompatibilityResult {
  const flags: string[] = [];
  const categories: QcIssueCategory[] = [];
  let topicConsistent = true;
  let subtopicConsistent = true;
  let diagramConsistent = true;

  const illType: IllustrationType = q.illustration_type || 'none';
  const illData = (q.illustration_data ?? {}) as Record<string, unknown>;
  const shape = typeof illData.shape === 'string' ? illData.shape : '';
  const variant = typeof illData.variant === 'string' ? illData.variant : '';
  const mode = typeof illData.mode === 'string' ? illData.mode : '';
  const system = typeof illData.system === 'string' ? illData.system : '';
  const templateId =
    illType === 'none'
      ? `${q.subject.toUpperCase()}:TEXT_ONLY`
      : `${q.subject.toUpperCase()}:${illType.toUpperCase()}${
          shape ? `:${shape}` : variant ? `:${variant}` : mode ? `:${mode}` : system ? `:${system}` : ''
        }`;

  const qLower = q.question.toLowerCase();
  const topicLower = (q.topic || '').trim().toLowerCase();
  const subtopicLower = (q.subtopic || '').trim().toLowerCase();
  const allText = combinedTextOf(q);

  // 1. Topic & subtopic presence check
  if (!topicLower || topicLower.length < 2) {
    topicConsistent = false;
    categories.push('INCORRECT_TOPIC');
    flags.push('Missing or invalid topic classification');
  }
  if (!subtopicLower || subtopicLower.length < 2) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push('Missing or invalid subtopic classification');
  }

  // 2. Semantic Subtopic-vs-Question Contradiction Rules (catches M1-MAT-012 class of bugs!)
  if (
    /ทรงสี่เหลี่ยม|ปริมาตร|ความจุ/.test(subtopicLower) &&
    !/ทรงสี่เหลี่ยม|ปริมาตร|ความจุ|ลิตร|ถัง|แท็งก์|น้ำ|กล่อง|ลูกบาศก์|กว้าง.*ยาว.*สูง/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" contradicts question stem (no volume/capacity context)`);
  }
  if (
    /ค่าเฉลี่ย/.test(qLower) &&
    /(?:ทรงสี่เหลี่ยม|วงกลม|คางหมู|เส้นขนาน|วงจรไฟฟ้า|ระบบย่อย)/.test(subtopicLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches Arithmetic Mean question`);
  }
  if (
    /พื้นที่สี่เหลี่ยมคางหมู/.test(subtopicLower) &&
    !/คางหมู|ด้านคู่ขนาน/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches non-trapezoid question`);
  }
  if (
    /พื้นที่วงกลม|เส้นรอบวง/.test(subtopicLower) &&
    !/วงกลม|รัศมี|เส้นผ่านศูนย์กลาง|ครึ่งวงกลม|วงแหวน/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches non-circle question`);
  }
  if (
    /เส้นขนาน/.test(subtopicLower) &&
    !/เส้นขนาน|มุมภายใน|มุมแย้ง|เส้นตัด/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches non-parallel-lines question`);
  }
  if (
    /วงจรไฟฟ้า|ต่อขนาน|ต่ออนุกรม/.test(subtopicLower) &&
    !/วงจร|ไฟฟ้า|หลอดไฟ|ความต้านทาน|แบตเตอรี่|แอมแปร์|โวลต์|โอห์ม|สวิตช์/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches non-circuit question`);
  }
  if (
    /ระบบย่อยอาหาร/.test(subtopicLower) &&
    !/ย่อย|กระเพาะ|ลำไส้|ตับ|เอนไซม์|อาหาร|น้ำดี|ปาก/.test(qLower)
  ) {
    subtopicConsistent = false;
    categories.push('INCORRECT_SUBTOPIC');
    flags.push(`Subtopic "${q.subtopic}" mismatches non-digestive-system question`);
  }

  // 3. Subject vs Illustration Type registry check
  if (!ALLOWED_ILLUSTRATIONS_BY_SUBJECT[q.subject]?.has(illType)) {
    diagramConsistent = false;
    categories.push('ILLUSTRATION_MISMATCH');
    flags.push(`Illustration type "${illType}" is incompatible with subject "${q.subject}"`);
  }

  if (illType === 'none') {
    return {
      compatible: topicConsistent && subtopicConsistent && diagramConsistent,
      templateId,
      topicConsistent,
      subtopicConsistent,
      diagramConsistent,
      categories: Array.from(new Set(categories)),
      flags,
    };
  }

  if (!q.illustration_data || typeof q.illustration_data !== 'object') {
    diagramConsistent = false;
    categories.push('ILLUSTRATION_MISMATCH');
    flags.push(`Illustration type "${illType}" declared without illustration_data`);
    return {
      compatible: false,
      templateId,
      topicConsistent,
      subtopicConsistent,
      diagramConsistent,
      categories: Array.from(new Set(categories)),
      flags,
    };
  }

  const rawJson = JSON.stringify(illData);
  if (/correctIndex|answerKey/i.test(rawJson)) {
    diagramConsistent = false;
    categories.push('ILLUSTRATION_MISMATCH');
    flags.push('Illustration data contains forbidden answer-key metadata');
  }

  // 4. Deep Semantic Illustration Rules per Illustration Type
  if (illType === 'geometry') {
    const validShapes = new Set([
      'rectangle',
      'right_triangle',
      'shaded_rect_triangle',
      'trapezoid',
      'circle',
      'semicircle',
      'annulus',
      'regular_polygon',
      'cuboid',
      'parallel_angles',
    ]);
    if (!validShapes.has(shape)) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push(`Unknown geometry shape "${shape}"`);
    }

    if (shape === 'cuboid') {
      if (!/ทรงสี่เหลี่ยม|ปริมาตร|ความจุ|ถัง|กล่อง|แท็งก์|น้ำ|ลูกบาศก์|กว้าง.*ยาว.*สูง/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry cuboid illustration does not match question stem');
      } else {
        // Cross-check numeric dimensions in illustration against question numbers
        const qNums = extractAllNumbers(q.question);
        for (const key of ['lengthLabel', 'widthLabel', 'heightLabel'] as const) {
          const lbl = typeof illData[key] === 'string' ? illData[key] : '';
          const lblNums = extractAllNumbers(lbl);
          if (lblNums.length > 0 && qNums.length > 0 && !lblNums.every((n) => qNums.includes(n))) {
            diagramConsistent = false;
            categories.push('ILLUSTRATION_MISMATCH');
            flags.push(`Cuboid label ${key}="${lbl}" does not match dimensions in question`);
          }
        }
      }
    } else if (shape === 'trapezoid') {
      if (!/คางหมู|ด้านคู่ขนาน/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry trapezoid illustration used on non-trapezoid question');
      }
    } else if (shape === 'circle') {
      if (!/วงกลม|รัศมี|เส้นผ่านศูนย์กลาง/.test(qLower) || /ครึ่งวงกลม|วงแหวน/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry circle illustration mismatches semicircle/annulus or non-circle question');
      }
    } else if (shape === 'semicircle') {
      if (!/ครึ่งวงกลม/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry semicircle illustration used on non-semicircle question');
      }
    } else if (shape === 'annulus') {
      if (!/วงแหวน|ถนนรอบ|รัศมี.*นอก|รัศมี.*ใน|พื้นที่.*รอบ/.test(allText)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry annulus illustration used on non-annulus question');
      }
    } else if (shape === 'regular_polygon') {
      if (!/รูปหลายเหลี่ยม|รูป\s*\d+\s*เหลี่ยม|มุมภายใน/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry regular_polygon illustration used on non-polygon question');
      }
    } else if (shape === 'parallel_angles') {
      if (!/เส้นขนาน|มุมภายใน|มุมแย้ง|เส้นตัด/.test(qLower) || /รูป\s*\d+\s*เหลี่ยม/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry parallel_angles illustration mismatches question stem');
      }
    } else if (shape === 'shaded_rect_triangle' || shape === 'rectangle') {
      if (!/สี่เหลี่ยมผืนผ้า|แรเงา|สามเหลี่ยม|กระเบื้อง|พื้นห้อง|สนาม|แปลง|กว้าง.*ยาว/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push(`Geometry ${shape} illustration mismatches question stem`);
      }
    } else if (shape === 'right_triangle') {
      if (!/สามเหลี่ยมมุมฉาก|พีทาโกรัส|ด้านประกอบมุมฉาก|ด้านตรงข้ามมุมฉาก/.test(qLower)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Geometry right_triangle illustration mismatches question stem');
      }
    }
  } else if (illType === 'circuit') {
    if (!/วงจร|ไฟฟ้า|หลอดไฟ|ความต้านทาน|แบตเตอรี่|แอมแปร์|โวลต์|โอห์ม|สวิตช์/.test(qLower)) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Electrical circuit illustration used on non-electricity question');
    }
    if (
      /A.*B.*C|3\s*ดวง|สามดวง/.test(q.question) &&
      mode !== 'series_parallel' &&
      !Array.isArray(illData.bulbs)
    ) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('3-bulb mixed circuit question requires series_parallel circuit template');
    }
    const note = typeof illData.note === 'string' ? illData.note : '';
    if (/เพิ่มขึ้นจาก|ลดลงจาก|เท่ากับคำตอบ|ตอบ/.test(note)) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Circuit illustration note leaks solution calculation');
    }
  } else if (illType === 'human_body') {
    if (!/ร่างกาย|หัวใจ|เลือด|ย่อย|กระเพาะ|ลำไส้|ตับ|เอนไซม์|อวัยวะ|ปอด|ไต|หลอดเลือด|หายใจ|กะบังลม|ซี่โครง|หลอดลม|สมอง|ประสาท/.test(qLower)) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Human body illustration used on non-biology question');
    }
    if (
      typeof illData.highlightIndex === 'number' &&
      illData.highlightIndex >= 0 &&
      /ห้องใด|อวัยวะใด|ส่วนใด/.test(qLower)
    ) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Human body illustration highlightIndex leaks the target organ/chamber');
    }
  } else if (illType === 'bar_model') {
    const bars = Array.isArray(illData.bars) ? illData.bars : [];
    if (bars.length < 2) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Bar model requires at least 2 bars');
    }
    // Check markup/discount proportion integrity
    if (/ติดราคาเพิ่ม|ลดราคา/.test(qLower) && !illData.proportionalMode) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Markup/discount bar model must use proportionalMode to prevent distorted proportions');
    }
  } else if (illType === 'map_timeline') {
    const events = Array.isArray(illData.events)
      ? (illData.events as Array<{ year?: string; label?: string }>)
      : [];
    const correctChoice = q.choices[q.correctIndex] ?? '';
    const yearMatch = correctChoice.match(/พ\.ศ\.\s*(\d{4})/);
    if (yearMatch) {
      const targetYear = yearMatch[1];
      const titleStr = typeof illData.title === 'string' ? illData.title : '';
      if (titleStr.includes(targetYear) || events.some((e) => (e.year ?? '').includes(targetYear))) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push(`Timeline leaks exact target year "${targetYear}"`);
      }
    }
    if (/เรียงลำดับเหตุการณ์/.test(qLower) && events.length >= 3) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push('Chronological ordering question must not display an already-ordered timeline');
    }
  } else if (illType === 'thai_reading') {
    if (/บังคับเอก|บังคับโท|ฉันทลักษณ์/.test(qLower)) {
      const passage = typeof illData.passage === 'string' ? illData.passage : '';
      if (/เอก\s*7|โท\s*4|เอก\s*๗|โท\s*๔/.test(passage)) {
        diagramConsistent = false;
        categories.push('ILLUSTRATION_MISMATCH');
        flags.push('Thai reading card leaks prosody answer count');
      }
    }
  } else if (illType === 'english_scene') {
    // Check age-limit contradiction (e.g. stem says "under 13" while card says "under 12")
    const stemAge = q.question.match(/under\s+(\d+)/i);
    const lines = Array.isArray(illData.lines) ? (illData.lines as string[]).join(' ') : '';
    const cardAge = lines.match(/under\s+(\d+)/i);
    if (stemAge && cardAge && stemAge[1] !== cardAge[1]) {
      diagramConsistent = false;
      categories.push('ILLUSTRATION_MISMATCH');
      flags.push(
        `English notice card contradicts stem: card says "under ${cardAge[1]}" vs stem "under ${stemAge[1]}"`
      );
    }
  }

  return {
    compatible: topicConsistent && subtopicConsistent && diagramConsistent,
    templateId,
    topicConsistent,
    subtopicConsistent,
    diagramConsistent,
    categories: Array.from(new Set(categories)),
    flags,
  };
}

/* ==================== SIMILARITY & PARSING UTILITIES ==================== */

function normalizeTextForSim(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildNgrams(text: string, n = 3): Set<string> {
  const s = text.replace(/\s+/g, '');
  const out = new Set<string>();
  if (s.length <= n) {
    if (s.length > 0) out.add(s);
    return out;
  }
  for (let i = 0; i <= s.length - n; i += 1) {
    out.add(s.slice(i, i + n));
  }
  return out;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function parseNumericChoice(
  choice: string
): { value: number; hasUnit: boolean; isPercent: boolean; rawSign?: 'profit' | 'loss' } | null {
  const cleaned = choice.trim().replace(/,/g, '');

  // Profit / Loss percent choices like "กำไร 4%" / "ขาดทุน 4%" / "เท่าทุน (0%)"
  if (/เท่าทุน/.test(cleaned)) {
    return { value: 0, hasUnit: true, isPercent: true };
  }
  const profitLoss = cleaned.match(/^(กำไร|ขาดทุน)\s*(\d+(?:\.\d+)?)\s*%$/);
  if (profitLoss) {
    const val = Number(profitLoss[2]);
    return {
      value: profitLoss[1] === 'ขาดทุน' ? -val : val,
      hasUnit: true,
      isPercent: true,
      rawSign: profitLoss[1] === 'ขาดทุน' ? 'loss' : 'profit',
    };
  }

  // Pure mixed fraction like "2 1/2"
  const mixedFrac = cleaned.match(/^(-?\d+)\s+(\d+)\/(\d+)(?:\s|$)/);
  if (mixedFrac) {
    const whole = Number(mixedFrac[1]);
    const num = Number(mixedFrac[2]);
    const den = Number(mixedFrac[3]);
    if (den !== 0) {
      const sign = whole < 0 ? -1 : 1;
      return {
        value: whole + sign * (num / den),
        hasUnit: cleaned.length > mixedFrac[0].trim().length,
        isPercent: false,
      };
    }
  }

  // Pure fraction like "3/4" or "17/20"
  const fracMatch = cleaned.match(/^(-?\d+)\/(\d+)(?:\s|$)/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den !== 0) {
      return {
        value: num / den,
        hasUnit: cleaned.length > fracMatch[0].trim().length,
        isPercent: false,
      };
    }
  }

  // Percentage like "25%" or "ร้อยละ 25"
  const pctMatch = cleaned.match(/^(?:ร้อยละ\s*)?(-?\d+(?:\.\d+)?)\s*%?$/);
  if (pctMatch && /%|ร้อยละ/.test(cleaned)) {
    return { value: Number(pctMatch[1]), hasUnit: true, isPercent: true };
  }

  // Number with common Thai/SI units (supports leading label like "หน้า 6", "เหลือ 45 นาที")
  const numWithUnit = cleaned.match(
    /^(?:หน้า\s*|ประมาณ\s*)?(-?\d+(?:\.\d+)?)(?:\s*(?:ซม\.|ม\.|กม\.|บาท|คน|วัน|ชั่วโมง|ชม\.|นาที|วินาที|ลิตร|ตร\.ซม\.|ตร\.ม\.|ลบ\.ซม\.|องศา|°|กิโลกรัม|กก\.|กรัม|g\/cm³|กรัม\/ลบ\.ซม\.|ชิ้น|เล่ม|ข้อ|ตัว|ใบ|ผล|เมตร|เซนติเมตร|แผ่น|นัด|ครั้ง|ปี|นิวตัน|N|แอมแปร์|A|โอห์ม|Ω|โวลต์|V|แคลอรี|cal|กิโลแคลอรี|kcal|คะแนน|จุด|รูป|ลูก|กม\.\/ชม\.|ม\.\/วินาที|กม\.\/ชั่วโมง))?$/i
  );
  if (numWithUnit) {
    return {
      value: Number(numWithUnit[1]),
      hasUnit: numWithUnit[0].trim() !== numWithUnit[1],
      isPercent: false,
    };
  }
  return null;
}

function safeEvalArithmetic(exprRaw: string): number | null {
  const expr = exprRaw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '')
    .replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(expr) || expr.length < 3 || expr.length > 80) return null;
  if (!/[+\-*/]/.test(expr)) return null;

  let pos = 0;
  const peek = () => expr[pos] ?? '';
  const consume = () => expr[pos++] ?? '';

  function parseExpr(): number {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('div0');
        val /= rhs;
      } else {
        val *= rhs;
      }
    }
    return val;
  }

  function parseFactor(): number {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      return -parseFactor();
    }
    if (peek() === '(') {
      consume();
      const inner = parseExpr();
      if (consume() !== ')') throw new Error('unclosed');
      return inner;
    }
    const start = pos;
    while (/[0-9.]/.test(peek())) consume();
    if (pos === start) throw new Error('nan');
    const n = Number(expr.slice(start, pos));
    if (!Number.isFinite(n)) throw new Error('nan');
    return n;
  }

  try {
    const result = parseExpr();
    if (pos !== expr.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

/* ==================== PHASE 4: INDEPENDENT DETERMINISTIC SOLVERS ==================== */

interface DeterministicSolverMatch {
  predicted: number;
  predictedText?: string;
  rule: string;
  domain: 'math' | 'sequence' | 'science' | 'spatial';
  tolerance?: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function modPow(base: number, exp: number, mod: number): number {
  let result = 1;
  let b = base % mod;
  let e = exp;
  while (e > 0) {
    if (e % 2 === 1) result = (result * b) % mod;
    e = Math.floor(e / 2);
    b = (b * b) % mod;
  }
  return result;
}

function solveNumericSequence(stem: string): DeterministicSolverMatch | null {
  if (/(?:พจน์ที่\s*\d+|ผลบวกของ|ตำแหน่งที่\s*\d+)/.test(stem)) return null;
  const m = stem.match(/(\d+(?:\s*,\s*\d+){3,})\s*,\s*(?:\?|\.\.\.|___|จำนวนถัดไป)/);
  if (!m) return null;
  const nums = m[1].split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
  if (nums.length < 4) return null;

  // 1. Arithmetic
  const diffs1 = nums.slice(1).map((v, i) => v - nums[i]);
  if (diffs1.every((d) => d === diffs1[0])) {
    return { predicted: nums[nums.length - 1] + diffs1[0], rule: `arithmetic (+${diffs1[0]})`, domain: 'sequence' };
  }
  // 2. Quadratic (constant 2nd diff)
  const diffs2 = diffs1.slice(1).map((v, i) => v - diffs1[i]);
  if (diffs2.length >= 2 && diffs2.every((d) => d === diffs2[0])) {
    const nextDiff = diffs1[diffs1.length - 1] + diffs2[0];
    return { predicted: nums[nums.length - 1] + nextDiff, rule: `quadratic (+${nextDiff})`, domain: 'sequence' };
  }
  // 3. Geometric
  if (nums.every((n) => n > 0)) {
    const ratios = nums.slice(1).map((v, i) => v / nums[i]);
    if (ratios.every((r) => Math.abs(r - ratios[0]) < 1e-9)) {
      return { predicted: nums[nums.length - 1] * ratios[0], rule: `geometric (×${ratios[0]})`, domain: 'sequence' };
    }
  }
  // 4. Fibonacci
  let isFib = true;
  for (let i = 2; i < nums.length; i += 1) {
    if (nums[i] !== nums[i - 1] + nums[i - 2]) {
      isFib = false;
      break;
    }
  }
  if (isFib) {
    return { predicted: nums[nums.length - 1] + nums[nums.length - 2], rule: 'fibonacci sum', domain: 'sequence' };
  }
  // 5. Affine a[n] = k*a[n-1] + c
  for (const k of [2, 3, 4]) {
    const c = nums[1] - k * nums[0];
    let ok = true;
    for (let i = 2; i < nums.length; i += 1) {
      if (nums[i] !== k * nums[i - 1] + c) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return { predicted: k * nums[nums.length - 1] + c, rule: `affine (${k}n${c >= 0 ? '+' : ''}${c})`, domain: 'sequence' };
    }
  }
  return null;
}

function applyLinearFollowUp(stem: string, x: number, baseRule: string): DeterministicSolverMatch {
  // Support follow-up expressions like "จงหาค่าของ 2x + 5" or "ค่าของ 3x - 4"
  const followUp = stem.match(/(?:ค่าของ|จงหา)\s*(\d*)\s*x\s*([+\-−])\s*(\d+)/i);
  if (followUp) {
    const k = followUp[1] ? Number(followUp[1]) : 1;
    const op = followUp[2];
    const m = Number(followUp[3]);
    const val = op === '+' ? k * x + m : k * x - m;
    return {
      predicted: val,
      rule: `${baseRule} => ${k}x ${op} ${m} = ${val}`,
      domain: 'math',
    };
  }
  return { predicted: x, rule: baseRule, domain: 'math' };
}

function solveLinearEquation(stem: string): DeterministicSolverMatch | null {
  // Pattern A: a(x - b) + c = d or a(x + b) - c = d
  const parenEq = stem.match(/(\d+)\s*\(\s*x\s*([+\-−])\s*(\d+)\s*\)\s*([+\-−])\s*(\d+)\s*=\s*(\d+)/i);
  if (parenEq) {
    const a = Number(parenEq[1]);
    const op1 = parenEq[2];
    const b = Number(parenEq[3]);
    const op2 = parenEq[4];
    const c = Number(parenEq[5]);
    const d = Number(parenEq[6]);
    if (a !== 0) {
      const afterC = op2 === '+' ? d - c : d + c;
      const inner = afterC / a;
      const x = op1 === '+' ? inner - b : inner + b;
      if (Number.isFinite(x)) {
        return applyLinearFollowUp(stem, x, `linear paren eq => x=${x}`);
      }
    }
  }

  // Pattern B: ax + b = c
  const m = stem.match(/(\d*)\s*x\s*([+\-−])\s*(\d+)\s*=\s*(\d+)/i);
  if (m) {
    const a = m[1] ? Number(m[1]) : 1;
    const op = m[2];
    const b = Number(m[3]);
    const c = Number(m[4]);
    if (a !== 0) {
      const rhs = op === '+' ? c - b : c + b;
      const x = rhs / a;
      if (Number.isFinite(x)) {
        return applyLinearFollowUp(stem, x, `linear eq ${a}x ${op} ${b} = ${c} => x=${x}`);
      }
    }
  }
  return null;
}

function solveDirectStemExpression(stem: string): DeterministicSolverMatch | null {
  if (/(?:ตาราง\s*\d+\s*[×x]\s*\d+|แผนภาพ|เส้นจำนวน|[A-Za-z]\s*[+\-−×÷*/]|[+\-−×÷*/]\s*[A-Za-z])/.test(stem)) {
    return null;
  }
  const matches = stem.match(/[0-9,]+(?:\.[0-9]+)?(?:\s*[+\-−×÷*/]\s*\(?[0-9,]+(?:\.[0-9]+)?\)?)+/g);
  if (!matches || matches.length !== 1) return null;
  const idx = stem.indexOf(matches[0]);
  let candidate = matches[0];
  if (idx > 0 && stem[idx - 1] === '(') {
    const closeIdx = stem.indexOf(')', idx + candidate.length);
    if (closeIdx !== -1 && closeIdx - idx < 80) {
      candidate = stem.slice(idx - 1, closeIdx + 1);
    }
  }
  if (!/(?:ค่าของ|ผลลัพธ์ของ|มีค่าเท่ากับ|เท่ากับข้อใด|เท่ากับเท่าใด)/.test(stem)) {
    return null;
  }
  const val = safeEvalArithmetic(candidate);
  if (val === null) return null;
  return { predicted: val, rule: `direct arithmetic (${candidate} = ${val})`, domain: 'math' };
}

function solveIllustrationBackedMath(q: ProtectedQuestion): DeterministicSolverMatch | null {
  const d = (q.illustration_data ?? {}) as Record<string, unknown>;
  const stem = q.question;

  // 1. Fraction number line
  if (q.illustration_type === 'fraction_number_line') {
    const start = Number(d.start);
    const end = Number(d.end);
    const divisions = Number(d.divisions);
    const markerStep = Number(d.markerStep);
    if (Number.isFinite(start) && Number.isFinite(end) && divisions > 0 && Number.isFinite(markerStep)) {
      const p = start + ((end - start) * markerStep) / divisions;
      if (/2P\s*\+\s*3\/4/.test(stem)) {
        return { predicted: 2 * p + 0.75, rule: `number line 2P + 3/4 (P=${p})`, domain: 'math' };
      }
      if (/P\s*มีค่าเท่ากับ|จุด\s*P/.test(stem) && !/[+\-×÷]/.test(stem)) {
        return { predicted: p, rule: `number line P=${p}`, domain: 'math' };
      }
    }
  }

  // 2. Geometry templates
  if (q.illustration_type === 'geometry') {
    const shape = String(d.shape || '');
    const nums = extractAllNumbers(stem);

    if (shape === 'shaded_rect_triangle' || (shape === 'rectangle' && Boolean(d.shadedTriangle))) {
      const wM = stem.match(/กว้าง\s*(\d+(?:\.\d+)?)/);
      const hM = stem.match(/ยาว\s*(\d+(?:\.\d+)?)/);
      if (wM && hM) {
        const area = (Number(wM[1]) * Number(hM[1])) / 2;
        return { predicted: area, rule: `shaded triangle = (${wM[1]}×${hM[1]})/2 = ${area}`, domain: 'math' };
      }
    }
    if (shape === 'trapezoid') {
      const topM = stem.match(/คู่ขนานยาว\s*(\d+(?:\.\d+)?)\s*(?:ซม\.|ม\.)?\s*และ\s*(\d+(?:\.\d+)?)/);
      const hM = stem.match(/สูง\s*(\d+(?:\.\d+)?)/);
      if (topM && hM) {
        const area = 0.5 * (Number(topM[1]) + Number(topM[2])) * Number(hM[1]);
        return { predicted: area, rule: `trapezoid 0.5*(${topM[1]}+${topM[2]})*${hM[1]} = ${area}`, domain: 'math' };
      }
    }
    if (shape === 'circle') {
      const rM = stem.match(/รัศมี\s*(\d+(?:\.\d+)?)/);
      if (rM) {
        const r = Number(rM[1]);
        const pi = /3\.14/.test(stem) ? 3.14 : 22 / 7;
        if (/พื้นที่/.test(stem)) {
          return { predicted: pi * r * r, rule: `circle area πr² (r=${r})`, domain: 'math', tolerance: 0.2 };
        }
        if (/ความยาวรอบวง|เส้นรอบวง/.test(stem)) {
          return { predicted: 2 * pi * r, rule: `circle circumference 2πr (r=${r})`, domain: 'math', tolerance: 0.2 };
        }
      }
    }
    if (shape === 'semicircle') {
      const rM = stem.match(/รัศมี\s*(\d+(?:\.\d+)?)/);
      if (rM && /ความยาวรอบรูป/.test(stem)) {
        const r = Number(rM[1]);
        const pi = /3\.14/.test(stem) ? 3.14 : 22 / 7;
        return { predicted: pi * r + 2 * r, rule: `semicircle perimeter πr + 2r (r=${r})`, domain: 'math', tolerance: 0.2 };
      }
    }
    if (shape === 'annulus') {
      const outerM = stem.match(/รัศมี[^\d]*(\d+(?:\.\d+)?)/);
      const innerM = stem.match(/(?:วงใน|ด้านใน|รัศมี\s*r\s*=|ส่วนใน)[^\d]*(\d+(?:\.\d+)?)/);
      const pairM = stem.match(/(\d+(?:\.\d+)?)\s*(?:ม\.|ซม\.)\s*และ\s*(\d+(?:\.\d+)?)/);
      const R = pairM ? Math.max(Number(pairM[1]), Number(pairM[2])) : outerM ? Number(outerM[1]) : NaN;
      const r = pairM ? Math.min(Number(pairM[1]), Number(pairM[2])) : innerM ? Number(innerM[1]) : NaN;
      if (Number.isFinite(R) && Number.isFinite(r) && R > r) {
        const pi = /3\.14/.test(stem) ? 3.14 : 22 / 7;
        return { predicted: pi * (R * R - r * r), rule: `annulus π(R²-r²) (${R},${r})`, domain: 'math', tolerance: 0.5 };
      }
    }
    if (shape === 'regular_polygon') {
      const sides = Number(d.sides);
      if (sides >= 3 && /มุมภายในแต่ละมุม/.test(stem)) {
        return { predicted: ((sides - 2) * 180) / sides, rule: `regular ${sides}-gon interior angle`, domain: 'math' };
      }
      if (sides >= 3 && /ผลรวมมุมภายใน/.test(stem)) {
        return { predicted: (sides - 2) * 180, rule: `regular ${sides}-gon sum of interior angles`, domain: 'math' };
      }
    }
    if (shape === 'parallel_angles') {
      const angM = stem.match(/(\d+(?:\.\d+)?)\s*องศา/);
      if (angM && /ข้างเดียวกันของเส้นตัด/.test(stem)) {
        const deg = Number(angM[1]);
        return { predicted: 180 - deg, rule: `parallel interior angle 180 - ${deg}`, domain: 'math' };
      }
    }
    if (shape === 'cuboid') {
      const dimM = stem.match(/กว้าง\s*(\d+)\s*(?:ซม\.|เซนติเมตร)?\s*ยาว\s*(\d+)\s*(?:ซม\.|เซนติเมตร)?\s*สูง\s*(\d+)/);
      // Fill-rate question: tank with initial water height h0 filled at R liters/minute
      const rateM = stem.match(/มีน้ำอยู่สูง\s*(\d+(?:\.\d+)?)\s*(?:ซม\.)?.*อัตราไหล\s*(\d+(?:\.\d+)?)\s*ลิตรต่อนาที/);
      if (dimM && rateM && /กี่นาที/.test(stem)) {
        const W = Number(dimM[1]);
        const L = Number(dimM[2]);
        const H = Number(dimM[3]);
        const h0 = Number(rateM[1]);
        const rate = Number(rateM[2]);
        if (rate > 0 && H > h0) {
          const litersNeeded = (W * L * (H - h0)) / 1000;
          const mins = litersNeeded / rate;
          return { predicted: mins, rule: `cuboid fill time (${litersNeeded}L / ${rate} L/min = ${mins} min)`, domain: 'math' };
        }
      }
      if (dimM && /ลิตร/.test(stem) && !/กี่นาที|อัตราไหล/.test(stem)) {
        const vol = Number(dimM[1]) * Number(dimM[2]) * Number(dimM[3]);
        const fracM = stem.match(/(\d+)\/(\d+)\s*ของ(?:ถัง|ความจุ)/);
        const pctM = stem.match(/(\d+(?:\.\d+)?)\s*%\s*ของ(?:ถัง|ความจุ)/);
        const ratio = fracM
          ? Number(fracM[1]) / Number(fracM[2])
          : pctM
            ? Number(pctM[1]) / 100
            : 1;
        return { predicted: (vol * ratio) / 1000, rule: `cuboid liters (${dimM[1]}×${dimM[2]}×${dimM[3]}×${ratio}/1000)`, domain: 'math' };
      }
      if (nums.length >= 3 && /น้ำสูงขึ้น/.test(stem)) {
        const riseM = stem.match(/สูงขึ้น\s*(\d+(?:\.\d+)?)/);
        const baseM = stem.match(/กว้าง\s*(\d+)\s*(?:ซม\.)?\s*ยาว\s*(\d+)/);
        if (riseM && baseM) {
          const disp = Number(baseM[1]) * Number(baseM[2]) * Number(riseM[1]);
          return { predicted: disp, rule: `water displacement ${baseM[1]}×${baseM[2]}×${riseM[1]}`, domain: 'math' };
        }
      }
    }
  }

  // 3. Markup & Discount bar_model / percentage solver
  if (/ติดราคาเพิ่ม\s*(\d+)\s*%.*ลดราคาให้ลูกค้า\s*(\d+)\s*%/.test(stem)) {
    const m = stem.match(/ติดราคาเพิ่ม\s*(\d+)\s*%.*ลดราคาให้ลูกค้า\s*(\d+)\s*%/);
    if (m) {
      const markup = Number(m[1]);
      const discount = Number(m[2]);
      const netPct = ((1 + markup / 100) * (1 - discount / 100) - 1) * 100;
      return {
        predicted: Math.round(netPct * 100) / 100,
        rule: `markup +${markup}%, discount -${discount}% => net ${netPct.toFixed(2)}%`,
        domain: 'math',
        tolerance: 0.05,
      };
    }
  }

  // 4. Arithmetic Mean (Adding 1 student — directly covers M1-MAT-012!)
  const meanAdd = stem.match(
    /เฉลี่ยของนักเรียน\s*(\d+)\s*คน.*?(?:คือ|เท่ากับ)\s*(\d+(?:\.\d+)?).*?คนที่\s*(\d+).*?(?:เป็น|เท่ากับ)\s*(\d+(?:\.\d+)?)/
  );
  if (meanAdd) {
    const n1 = Number(meanAdd[1]);
    const avg1 = Number(meanAdd[2]);
    const n2 = Number(meanAdd[3]);
    const avg2 = Number(meanAdd[4]);
    if (n2 === n1 + 1) {
      const score = n2 * avg2 - n1 * avg1;
      return { predicted: score, rule: `mean add-one: ${n2}×${avg2} − ${n1}×${avg1} = ${score}`, domain: 'math' };
    }
  }

  // 5. Chart Table bar average
  if (q.illustration_type === 'chart_table' && Array.isArray(d.bars) && /เฉลี่ย/.test(stem)) {
    const bars = d.bars as Array<{ value?: number }>;
    const vals = bars.map((b) => Number(b.value)).filter((v) => Number.isFinite(v));
    if (vals.length >= 2 && !/คนที่\s*\d+/.test(stem)) {
      const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
      return { predicted: avg, rule: `chart bar average (${vals.join('+')})/${vals.length} = ${avg}`, domain: 'math', tolerance: 0.05 };
    }
  }

  // 6. Units digit of large power (e.g. 7^2026 or 3^2027)
  const powUnits = stem.match(/หลักหน่วยของ\s*(\d+)\^?([⁰¹²³⁴⁵⁶⁷⁸⁹]+|\d+)/);
  if (powUnits) {
    const supMap: Record<string, string> = {
      '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
      '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    };
    const base = Number(powUnits[1]);
    const expStr = powUnits[2].replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (ch) => supMap[ch] ?? ch);
    const exp = Number(expStr);
    if (Number.isFinite(base) && Number.isFinite(exp) && exp > 0) {
      return { predicted: modPow(base, exp, 10), rule: `units digit of ${base}^${exp} mod 10`, domain: 'math' };
    }
  }

  // 7. Round-robin matches n(n-1)/2
  const rrM = stem.match(/(\d+)\s*ทีม.*พบกันหมด.*ทีมละ\s*1\s*ครั้ง/);
  if (rrM) {
    const n = Number(rrM[1]);
    return { predicted: (n * (n - 1)) / 2, rule: `round-robin C(${n},2) = ${(n * (n - 1)) / 2}`, domain: 'math' };
  }

  // 8. GCD Square Tiling
  const tileM = stem.match(/กว้าง\s*(\d+)\s*(?:ซม\.|ม\.)\s*ยาว\s*(\d+)\s*(?:ซม\.|ม\.).*กระเบื้อง.*จัตุรัส.*ใหญ่ที่สุด.*กี่แผ่น/);
  if (tileM) {
    const w = Number(tileM[1]);
    const h = Number(tileM[2]);
    const g = gcd(w, h);
    return { predicted: (w / g) * (h / g), rule: `GCD tiling (${w}/${g})×(${h}/${g})`, domain: 'math' };
  }

  // 9. Dot growth pattern (Aptitude)
  if (q.illustration_type === 'aptitude_pattern' && d.variant === 'dot_growth') {
    const counts = Array.isArray(d.counts) ? (d.counts as number[]) : [];
    const targetM = stem.match(/รูปที่\s*(\d+)\s*(?:จะมี|มีจำนวน)/);
    if (counts.length >= 3 && targetM) {
      const targetN = Number(targetM[1]);
      // Check arithmetic/quadratic via 2nd diff
      const d1 = counts.slice(1).map((v, i) => v - counts[i]);
      const d2 = d1.slice(1).map((v, i) => v - d1[i]);
      if (d2.length >= 1 && d2.every((x) => x === d2[0])) {
        const a = d2[0] / 2;
        const b = d1[0] - 3 * a;
        const c = counts[0] - a - b;
        const pred = a * targetN * targetN + b * targetN + c;
        return { predicted: pred, rule: `dot_growth quadratic f(${targetN}) = ${pred}`, domain: 'spatial' };
      }
    }
  }

  // 10. Cube net opposite faces (Aptitude) — exact 3D fold verification (supports digits, letters & Unicode symbols)
  if (q.illustration_type === 'aptitude_pattern' && d.variant === 'cube_net') {
    const cells = Array.isArray(d.cells) ? (d.cells as Array<{ r: number; c: number; label: string }>) : [];
    const askM =
      stem.match(/สัญลักษณ์\s*["“]?([^"”\s]+)["”]?\s*จะอยู่ตรงข้าม/) ??
      stem.match(/ตรงข้ามกับหน้า\s*["“]?([^"”\s]+)["”]?/);
    if (cells.length === 6 && askM) {
      const targetLabel = askM[1];
      // 3D BFS cube folding from first cell
      type Vec3 = [number, number, number];
      const cellMap = new Map(cells.map((c) => [`${c.r},${c.c}`, c]));
      const start = cells[0];
      const visited = new Map<string, { label: string; n: Vec3; right: Vec3; down: Vec3 }>();
      visited.set(`${start.r},${start.c}`, {
        label: start.label,
        n: [0, 0, 1],
        right: [1, 0, 0],
        down: [0, 1, 0],
      });
      const queue = [start];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        const state = visited.get(`${cur.r},${cur.c}`)!;
        const dirs: Array<{ dr: number; dc: number; next: () => { n: Vec3; right: Vec3; down: Vec3 } }> = [
          {
            dr: 0,
            dc: 1,
            next: () => ({ n: state.right, right: [-state.n[0], -state.n[1], -state.n[2]], down: state.down }),
          },
          {
            dr: 0,
            dc: -1,
            next: () => ({ n: [-state.right[0], -state.right[1], -state.right[2]], right: state.n, down: state.down }),
          },
          {
            dr: 1,
            dc: 0,
            next: () => ({ n: state.down, right: state.right, down: [-state.n[0], -state.n[1], -state.n[2]] }),
          },
          {
            dr: -1,
            dc: 0,
            next: () => ({ n: [-state.down[0], -state.down[1], -state.down[2]], right: state.right, down: state.n }),
          },
        ];
        for (const dir of dirs) {
          const key = `${cur.r + dir.dr},${cur.c + dir.dc}`;
          const nb = cellMap.get(key);
          if (nb && !visited.has(key)) {
            visited.set(key, { label: nb.label, ...dir.next() });
            queue.push(nb);
          }
        }
      }
      if (visited.size === 6) {
        const states = Array.from(visited.values());
        const target = states.find((s) => s.label === targetLabel);
        if (target) {
          const opp = states.find(
            (s) => s.n[0] === -target.n[0] && s.n[1] === -target.n[1] && s.n[2] === -target.n[2]
          );
          if (opp) {
            return {
              predicted: /^\d+$/.test(opp.label) ? Number(opp.label) : NaN,
              predictedText: opp.label,
              rule: `3D cube net fold: opposite("${targetLabel}") = "${opp.label}"`,
              domain: 'spatial',
            };
          }
        }
      }
    }
  }

  return null;
}

function solveQuantitativeScience(q: ProtectedQuestion): DeterministicSolverMatch | null {
  if (q.subject !== 'science') return null;
  const stem = q.question;

  // 1. Density = mass / volume
  const densM = stem.match(/มวล\s*(\d+(?:\.\d+)?)\s*กรัม.*ปริมาตร\s*(\d+(?:\.\d+)?)\s*ลบ\.ซม\./);
  if (densM && /ความหนาแน่น/.test(stem)) {
    const m = Number(densM[1]);
    const v = Number(densM[2]);
    if (v > 0) {
      return { predicted: m / v, rule: `density ${m}/${v} = ${m / v}`, domain: 'science', tolerance: 0.05 };
    }
  }

  // 2. Heat Q = m * c * dt
  const heatM = stem.match(/มวล\s*(\d+(?:\.\d+)?)\s*กรัม.*จาก\s*(\d+(?:\.\d+)?)\s*°C\s*เป็น\s*(\d+(?:\.\d+)?)\s*°C/);
  if (heatM && /ความร้อน/.test(stem) && /น้ำ/.test(stem)) {
    const m = Number(heatM[1]);
    const t1 = Number(heatM[2]);
    const t2 = Number(heatM[3]);
    const qCal = m * 1 * Math.abs(t2 - t1);
    return { predicted: qCal, rule: `Q=mcΔt (${m}×1×${Math.abs(t2 - t1)}) = ${qCal}`, domain: 'science' };
  }

  // 3. Ohm's Law I = V / R (series)
  const ohmM = stem.match(/(\d+(?:\.\d+)?)\s*โวลต์.*ความต้านทาน\s*(\d+(?:\.\d+)?)\s*โอห์ม/);
  if (ohmM && /กระแสไฟฟ้า/.test(stem) && !/ขนาน/.test(stem)) {
    const v = Number(ohmM[1]);
    const r = Number(ohmM[2]);
    if (r > 0) {
      return { predicted: v / r, rule: `Ohm's law I=${v}/${r}`, domain: 'science', tolerance: 0.05 };
    }
  }

  return null;
}

function checkExplanationArithmeticEquations(explanation: string): string[] {
  const warnings: string[] = [];
  const eqRegex = /([0-9,]+(?:\.[0-9]+)?(?:\s*[+\-−×÷*/]\s*[0-9,]+(?:\.[0-9]+)?)+)\s*=\s*(-?[0-9,]+(?:\.[0-9]+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = eqRegex.exec(explanation)) !== null) {
    const startIdx = m.index;
    const endIdx = m.index + m[0].length;
    const before = explanation.slice(Math.max(0, startIdx - 4), startIdx);
    const after = explanation.slice(endIdx, Math.min(explanation.length, endIdx + 24));
    // Skip partial sub-expressions, percentages ("1/4 = 25%"), fraction-divisions ("23/20 ÷ 23/20 = 1"), or remainders
    if (
      /[)*×/÷]\s*$/.test(before) ||
      /^\s*[\/×÷*%]/.test(after) ||
      /เศษ/.test(after) ||
      (/\d+\/\d+\s*[÷×]/.test(m[1]) || /[÷×]\s*\d+\/\d+/.test(m[1]))
    ) {
      continue;
    }
    const lhsVal = safeEvalArithmetic(m[1]);
    const rhsVal = Number(m[2].replace(/,/g, ''));
    if (lhsVal !== null && Number.isFinite(rhsVal)) {
      if (Math.abs(lhsVal - rhsVal) > 0.05) {
        warnings.push(`Explanation arithmetic error: "${m[1]} = ${m[2]}" actually evaluates to ${Number(lhsVal.toFixed(4))}`);
      }
    }
  }
  return warnings;
}

/* ==================== MAIN V3.0.5 AUDIT ENGINE ==================== */

/**
 * Runs complete V3.0.5 Academic Quality Control & Semantic Illustration Validation.
 * - Never equates structural validity with academic verification.
 * - Cross-subject exact & near-duplicate detection.
 * - Enforces strict template/illustration semantic compatibility.
 * - Independent deterministic solvers for quantitative & spatial domains.
 * - Automatically classifies critical failures as REJECTED so they are blocked from exams.
 */
export function runAcademicQualityControlAudit(
  questions: ProtectedQuestion[]
): {
  results: QuestionQcResult[];
  report: AcademicQcSummaryReport;
} {
  const results: QuestionQcResult[] = [];
  const byStatus: Record<AcademicQcStatus, number> = {
    DRAFT: 0,
    AUTO_VALIDATED: 0,
    REVIEW_REQUIRED: 0,
    APPROVED: 0,
    REJECTED: 0,
    PUBLISHED: 0,
  };
  const bySubject: AcademicQcSummaryReport['bySubject'] = {
    math: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
    science: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
    english: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
    thai: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
    social: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
    aptitude: { total: 0, autoValidated: 0, reviewRequired: 0, approved: 0, rejected: 0, flaggedWarnings: 0 },
  };

  let structuralErrors = 0;
  let incorrectAnswers = 0;
  let incorrectExplanations = 0;
  let incorrectTopics = 0;
  let incorrectSubtopics = 0;
  let illustrationMismatches = 0;
  let duplicateQuestions = 0;
  let nearDuplicateQuestions = 0;
  let invalidDifficulties = 0;
  let deterministicMathVerified = 0;
  let deterministicSequenceVerified = 0;
  let deterministicScienceVerified = 0;
  let deterministicSpatialVerified = 0;
  let multipleEquivalentChoiceFlags = 0;
  let choiceLengthBiasWarnings = 0;

  // Cross-subject exact + near-duplicate detection across the full set (bounded to 1,500 for fast synchronous O(n²))
  const normalizedMap = new Map<string, string>();
  const ngramsById = new Map<string, Set<string>>();
  const firstByNormStem = new Map<string, string>();
  const exactDuplicateMap = new Map<string, string>();
  const nearDuplicateMap = new Map<string, { otherId: string; sim: number }>();
  const nearDuplicatePairs: Array<{ idA: string; idB: string; similarity: number; exact?: boolean }> = [];

  const illSigMap = new Map<string, string>();
  const numSigMap = new Map<string, string>();

  for (const q of questions) {
    const norm = normalizeTextForSim(q.question);
    const illSig =
      q.illustration_type && q.illustration_type !== 'none'
        ? `${q.illustration_type}:${JSON.stringify(q.illustration_data ?? {})}`
        : '';
    const numSig = extractAllNumbers(q.question).join(',');
    normalizedMap.set(q.id, norm);
    illSigMap.set(q.id, illSig);
    numSigMap.set(q.id, numSig);
    ngramsById.set(q.id, buildNgrams(norm, 3));
    const exactKey = illSig ? `${norm}||${illSig}` : norm;
    if (norm.length >= 16) {
      const existing = firstByNormStem.get(exactKey);
      if (existing && existing !== q.id) {
        exactDuplicateMap.set(q.id, existing);
        nearDuplicatePairs.push({ idA: existing, idB: q.id, similarity: 1, exact: true });
      } else {
        firstByNormStem.set(exactKey, q.id);
      }
    }
  }

  // Pairwise n-gram scan (all subjects, cross-subject included, bounded to 1,200 questions per pass)
  // Distinct diagram payloads or distinct quantitative parameter sets are valid parameterized variations, not duplicates.
  const boundedAll = questions.slice(0, 1200);
  for (let i = 0; i < boundedAll.length; i += 1) {
    const a = boundedAll[i];
    const ngA = ngramsById.get(a.id)!;
    const illA = illSigMap.get(a.id) ?? '';
    const numA = numSigMap.get(a.id) ?? '';
    for (let j = i + 1; j < boundedAll.length; j += 1) {
      const b = boundedAll[j];
      if (exactDuplicateMap.get(b.id) === a.id) continue;
      // Different diagram data => distinct visual problem
      const illB = illSigMap.get(b.id) ?? '';
      if (illA && illB && illA !== illB) continue;
      // Same quantitative template with different numeric parameters and different answers => valid variation
      const numB = numSigMap.get(b.id) ?? '';
      if (
        numA &&
        numB &&
        numA !== numB &&
        a.choices[a.correctIndex] !== b.choices[b.correctIndex]
      ) {
        continue;
      }
      const ngB = ngramsById.get(b.id)!;
      const minS = Math.min(ngA.size, ngB.size);
      const maxS = Math.max(ngA.size, ngB.size);
      if (maxS === 0 || minS / maxS < 0.85) continue;
      const sim = jaccardSimilarity(ngA, ngB);
      if (sim >= 0.88) {
        const rounded = Math.round(sim * 1000) / 1000;
        nearDuplicatePairs.push({ idA: a.id, idB: b.id, similarity: rounded, exact: false });
        if (!nearDuplicateMap.has(b.id)) {
          nearDuplicateMap.set(b.id, { otherId: a.id, sim: rounded });
        }
      }
    }
  }

  for (const q of questions) {
    const flags: string[] = [];
    const issueCategories = new Set<QcIssueCategory>();
    let structuralPassed = true;
    let hasCriticalFailure = false;

    // 1. Structural & Difficulty Checks
    if (!VALID_SUBJECTS.has(q.subject)) {
      structuralPassed = false;
      hasCriticalFailure = true;
      issueCategories.add('STRUCTURAL_ERROR');
      flags.push(`Invalid subject "${q.subject}"`);
    }
    if (!VALID_DIFFICULTIES.has(q.difficulty)) {
      invalidDifficulties += 1;
      hasCriticalFailure = true;
      issueCategories.add('INVALID_DIFFICULTY');
      flags.push(`Invalid difficulty "${q.difficulty}"`);
    }
    if (!Array.isArray(q.choices) || q.choices.length !== 4 || q.choices.some((c) => !c || !c.trim())) {
      structuralPassed = false;
      hasCriticalFailure = true;
      issueCategories.add('STRUCTURAL_ERROR');
      flags.push('Invalid choices structure (must have 4 non-empty options)');
    } else if (new Set(q.choices.map((c) => c.trim().toLowerCase())).size !== 4) {
      structuralPassed = false;
      hasCriticalFailure = true;
      issueCategories.add('STRUCTURAL_ERROR');
      flags.push('Duplicate choice labels detected');
    }
    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 3) {
      structuralPassed = false;
      hasCriticalFailure = true;
      issueCategories.add('STRUCTURAL_ERROR');
      flags.push('Invalid correctIndex (must be 0..3)');
    }
    if (!q.explanation || q.explanation.trim().length < 10) {
      structuralPassed = false;
      hasCriticalFailure = true;
      incorrectExplanations += 1;
      issueCategories.add('INCORRECT_EXPLANATION');
      flags.push('Missing or too-short explanation');
    }

    // 2. Multiple-equivalent numeric choice ambiguity check
    const parsedChoices = q.choices.map((c) => parseNumericChoice(c));
    if (parsedChoices.every((p) => p !== null)) {
      const vals = parsedChoices.map((p) => `${p!.isPercent ? 'pct' : 'num'}:${Number(p!.value.toFixed(6))}`);
      if (new Set(vals).size < 4) {
        multipleEquivalentChoiceFlags += 1;
        issueCategories.add('AMBIGUITY');
        flags.push('Multiple choices evaluate to the same numerical value');
      }
    }

    // 2b. Psychometric Choice Length Bias check (non-blocking warning so SMEs & bank audits catch length giveaways)
    if (structuralPassed) {
      const lengthBias = assessChoiceLengthBias({
        choices: q.choices,
        correctIndex: q.correctIndex,
      });
      if (lengthBias.hasBias && lengthBias.reason) {
        choiceLengthBiasWarnings += 1;
        issueCategories.add('CHOICE_LENGTH_BIAS');
        flags.push(lengthBias.reason);
      }
    }

    // 3. Phase 3 Strict Semantic Template, Topic, Subtopic & Illustration Compatibility Check
    const semantic = validateSemanticTemplateCompatibility(q);
    if (!semantic.topicConsistent) {
      incorrectTopics += 1;
      hasCriticalFailure = true;
    }
    if (!semantic.subtopicConsistent) {
      incorrectSubtopics += 1;
      hasCriticalFailure = true;
    }
    if (!semantic.diagramConsistent) {
      illustrationMismatches += 1;
      hasCriticalFailure = true;
    }
    for (const cat of semantic.categories) issueCategories.add(cat);
    flags.push(...semantic.flags);

    // 4. Exact & Near-Duplicate checks
    const exactDup = exactDuplicateMap.get(q.id) ?? null;
    if (exactDup) {
      duplicateQuestions += 1;
      hasCriticalFailure = true;
      issueCategories.add('DUPLICATE');
      flags.push(`Exact duplicate of ${exactDup}`);
    }
    const nearDup = nearDuplicateMap.get(q.id) ?? null;
    if (nearDup) {
      nearDuplicateQuestions += 1;
      issueCategories.add('NEAR_DUPLICATE');
      flags.push(`Near-duplicate stem (${Math.round(nearDup.sim * 100)}% similar to ${nearDup.otherId})`);
    }

    // 5. Formatting / Punctuation cleanliness check
    if (/\s{2,}/.test(q.question) || /\?\?/.test(q.question)) {
      flags.push('Spacing/punctuation check recommended');
    }

    // 6. Phase 4 Independent Deterministic Verification
    let deterministicVerified = false;
    let answerVerified: boolean | null = null;
    let validatorEvidence =
      'Passed structural & semantic template checks; qualitative/conceptual verification requires qualified human SME review';

    const correctParsed = parsedChoices[q.correctIndex] ?? null;
    const solver: DeterministicSolverMatch | null =
      solveIllustrationBackedMath(q) ??
      solveNumericSequence(q.question) ??
      solveLinearEquation(q.question) ??
      solveDirectStemExpression(q.question) ??
      solveQuantitativeScience(q);

    if (solver && solver.predictedText) {
      const targetToken = solver.predictedText;
      const matchesChoice = (ch: string) => {
        const stripped = ch.replace(/["“”]/g, '').trim();
        return (
          stripped === targetToken ||
          stripped === `หน้า ${targetToken}` ||
          ch.includes(`"${targetToken}"`)
        );
      };
      if (matchesChoice(q.choices[q.correctIndex] ?? '')) {
        const otherMatches = q.choices.filter((c, idx) => idx !== q.correctIndex && matchesChoice(c));
        if (otherMatches.length === 0) {
          deterministicVerified = true;
          answerVerified = true;
          if (solver.domain === 'spatial') deterministicSpatialVerified += 1;
          else deterministicMathVerified += 1;
          validatorEvidence = `Deterministic solver verified (${solver.domain}): ${solver.rule} == choice[${q.correctIndex}] ("${q.choices[q.correctIndex]}")`;
        } else {
          answerVerified = false;
          hasCriticalFailure = true;
          issueCategories.add('AMBIGUITY');
          flags.push(`Ambiguity: multiple choices match computed label "${targetToken}"`);
        }
      } else {
        answerVerified = false;
        incorrectAnswers += 1;
        hasCriticalFailure = true;
        issueCategories.add('INCORRECT_ANSWER');
        flags.push(
          `Answer mismatch: ${solver.rule} computed "${targetToken}", but marked answer is "${q.choices[q.correctIndex]}"`
        );
      }
    } else if (solver && correctParsed && Number.isFinite(solver.predicted)) {
      const tol = solver.tolerance ?? 1e-3;
      if (Math.abs(solver.predicted - correctParsed.value) <= tol) {
        const otherMatches = parsedChoices.filter(
          (p, idx) => idx !== q.correctIndex && p !== null && Math.abs(p.value - solver.predicted) <= tol
        );
        if (otherMatches.length === 0) {
          deterministicVerified = true;
          answerVerified = true;
          if (solver.domain === 'sequence') deterministicSequenceVerified += 1;
          else if (solver.domain === 'science') deterministicScienceVerified += 1;
          else if (solver.domain === 'spatial') deterministicSpatialVerified += 1;
          else deterministicMathVerified += 1;
          validatorEvidence = `Deterministic solver verified (${solver.domain}): ${solver.rule} == choice[${q.correctIndex}] ("${q.choices[q.correctIndex]}")`;
        } else {
          answerVerified = false;
          hasCriticalFailure = true;
          issueCategories.add('AMBIGUITY');
          flags.push(`Ambiguity: multiple choices match computed value ${solver.predicted}`);
        }
      } else {
        answerVerified = false;
        incorrectAnswers += 1;
        hasCriticalFailure = true;
        issueCategories.add('INCORRECT_ANSWER');
        flags.push(
          `Answer mismatch: ${solver.rule} computed ${solver.predicted}, but marked answer is "${q.choices[q.correctIndex]}"`
        );
      }
    }

    // 7. Explanation arithmetic integrity check
    if (q.subject === 'math' || q.subject === 'aptitude' || q.subject === 'science') {
      const expWarnings = checkExplanationArithmeticEquations(q.explanation);
      if (expWarnings.length > 0) {
        incorrectExplanations += 1;
        issueCategories.add('INCORRECT_EXPLANATION');
        flags.push(...expWarnings.slice(0, 2));
        deterministicVerified = false;
      }
    }

    if (!structuralPassed) {
      structuralErrors += 1;
    }

    // Determine Final Honest Academic QC Status:
    // - Any critical failure => REJECTED (automatically blocked from exams!)
    // - If previously explicitly APPROVED/PUBLISHED by human SME and zero critical failures => preserve APPROVED/PUBLISHED
    // - If previously explicitly REJECTED by human SME => preserve REJECTED
    // - Else if independently proved by deterministic solver with zero flags => AUTO_VALIDATED
    // - Else => REVIEW_REQUIRED (NEVER fabricate human academic verification!)
    let status: AcademicQcStatus = 'REVIEW_REQUIRED';
    if (hasCriticalFailure || q.qcStatus === 'REJECTED') {
      status = 'REJECTED';
    } else if (q.qcStatus === 'APPROVED' || q.qcStatus === 'PUBLISHED') {
      status = q.qcStatus;
    } else if (deterministicVerified && flags.length === 0) {
      status = 'AUTO_VALIDATED';
    } else {
      status = 'REVIEW_REQUIRED';
    }

    byStatus[status] += 1;
    if (bySubject[q.subject]) {
      bySubject[q.subject].total += 1;
      if (status === 'AUTO_VALIDATED') bySubject[q.subject].autoValidated += 1;
      else if (status === 'APPROVED' || status === 'PUBLISHED') bySubject[q.subject].approved += 1;
      else if (status === 'REJECTED') bySubject[q.subject].rejected += 1;
      else bySubject[q.subject].reviewRequired += 1;
      if (flags.length > 0) bySubject[q.subject].flaggedWarnings += 1;
    }

    results.push({
      questionId: q.id,
      code: q.code,
      subject: q.subject,
      topic: q.topic,
      subtopic: q.subtopic,
      difficulty: q.difficulty,
      illustrationType: q.illustration_type || 'none',
      templateId: semantic.templateId,
      status,
      deterministicVerified,
      structuralPassed,
      diagramConsistent: semantic.diagramConsistent,
      topicConsistent: semantic.topicConsistent,
      subtopicConsistent: semantic.subtopicConsistent,
      answerVerified,
      nearDuplicateOf: nearDup?.otherId ?? null,
      exactDuplicateOf: exactDup,
      issueCategories: Array.from(issueCategories),
      flags,
      validatorEvidence,
    });
  }

  const flaggedItems = results.filter((r) => r.flags.length > 0 || r.status === 'REJECTED');
  const validatedQuestions = byStatus.AUTO_VALIDATED + byStatus.APPROVED + byStatus.PUBLISHED;
  const reviewRequiredQuestions = byStatus.REVIEW_REQUIRED + byStatus.DRAFT;
  const blockedFromExamCount = byStatus.REJECTED;
  const approvedForExamCount = questions.length - blockedFromExamCount;

  return {
    results,
    report: {
      generatedAt: new Date().toISOString(),
      totalQuestions: questions.length,
      validatedQuestions,
      reviewRequiredQuestions,
      incorrectAnswers,
      incorrectExplanations,
      incorrectTopics,
      incorrectSubtopics,
      illustrationMismatches,
      duplicateQuestions,
      nearDuplicateQuestions,
      invalidDifficulties,
      approvedForExamCount,
      blockedFromExamCount,
      byStatus,
      bySubject,
      structuralErrors,
      deterministicMathVerified,
      deterministicSequenceVerified,
      deterministicScienceVerified,
      deterministicSpatialVerified,
      diagramMismatchFlags: illustrationMismatches,
      nearDuplicatePairs,
      multipleEquivalentChoiceFlags,
      choiceLengthBiasWarnings,
      flaggedItems,
      allItems: results,
      honestDisclosure:
        'V3.0.5 Semantic & Deterministic QC Engine strictly separates structural checks from academic verification. Every question is validated for template compatibility (Subject+Topic+Subtopic+Illustration), answer leaks, cross-subject duplicates, and independent deterministic recalculation where mathematically/spatially decidable. Only deterministically verified items with zero warnings receive AUTO_VALIDATED; qualitative/conceptual items remain REVIEW_REQUIRED for qualified human SME approval. Any REJECTED item is automatically blocked from all exam sessions.',
    },
  };
}
