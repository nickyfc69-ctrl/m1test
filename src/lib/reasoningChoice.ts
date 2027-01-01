/**
 * Reasoning-choice step ("เลือกวิธีคิดก่อนดูเฉลย") — client-only library.
 * Adapted from upstream rev.18 concept onto our own session/API shapes
 * (no upstream store/auth involved).
 *
 * Scope (Paul rule — O-NET / M.1 exam-useful only): ONLY practice mode and
 * Daily Pretest get this step. Strict exam / full_mock / speed / adaptive /
 * weak_point / wrong_book / learning / PvP must never show it, so timed
 * exam conditions stay realistic.
 *
 * Anti-leak design:
 * - Option texts are hand-written method/principle descriptions. They never
 *   embed the question text, the choice texts, or any computed result, and
 *   they contain no digits at all, so a final numeric answer cannot appear.
 * - The correct option describes the method only, never the outcome.
 * - Option ids are opaque hashes; the stored record carries no correctness
 *   flag, so nothing in storage reveals whether the method was right
 *   (important for the secure Daily Pretest). Correctness is re-derived
 *   deterministically from (question, seed) when a summary is shown.
 */
import type { ExamModeType, ReasoningChoiceRecord } from '../types/exam';

export type ReasoningOutcome = 'known' | 'guessed' | 'wrong';

export const REASONING_OUTCOME_LABELS: Record<ReasoningOutcome, string> = {
  known: 'รู้จริง',
  guessed: 'เดาถูก',
  wrong: 'ผิด',
};

/** Minimal question shape so both ExamRunner Question and Daily Pretest
 *  server questions (questionText, no topic) can use this library. */
export interface ReasoningQuestionLike {
  subject: string;
  topic?: string | null;
  subtopic?: string | null;
  question: string;
  questionType?: string | null;
}

export interface ReasoningOption {
  /** Opaque deterministic id (never encodes correctness in readable form). */
  id: string;
  text: string;
  isCorrect: boolean;
  templateId: string;
}

/* ------------------------------------------------------------------ */
/* Memorisation / recall detection — these questions skip the step.    */
/* ------------------------------------------------------------------ */

const MEMORISATION_PATTERNS: RegExp[] = [
  /วันแม่|วันพ่อ|วันสำคัญ|วันหยุด|นักขัตฤกษ์|วันเฉลิม|วันรัฐธรรมนูญ|วันจักรี|วันปิยมหาราช|วันครู|วันเด็ก|วันสงกรานต์|วันลอยกระทง|วันเข้าพรรษา|วันออกพรรษา|วันวิสาขบูชา|วันมาฆบูชา|วันอาสาฬหบูชา|วันพระ/,
  /ตรงกับวันที่|วันที่เท่าไร|วันที่เท่าไหร่|เดือนอะไร|พ\.ศ\. ?\d|ค\.ศ\. ?\d|รัชกาลที่/,
  /ลักษณะนาม|ราชาศัพท์|สำนวน|สุภาษิต|คำพังเพย|คำสุภาพ|สะกดคำ|คำอ่าน|อ่านว่า|เขียนอย่างไร|คำใดเขียนถูก|คำใดเขียนผิด|อักษรนำ|คำควบกล้ำ|ตัวการันต์|วรรณยุกต์|ไตรยางศ์|อักษรสามหมู่/,
  /คำศัพท์|vocabulary|แปลว่า|แปลเป็น|มีความหมายว่า|หมายความว่า|ความหมายของคำ|synonym|antonym|คำเหมือน|คำตรงข้าม/,
  /ชื่อเฉพาะ|เมืองหลวง|สกุลเงิน|ธงชาติ|เพลงชาติ|ใครเป็นผู้|ผู้แต่ง|ผู้ก่อตั้ง|ผู้ประดิษฐ์|ผู้ค้นพบ|ประพันธ์โดย|แต่งโดย|ตั้งอยู่ที่จังหวัด|จังหวัดใด|ประเทศใด|แม่น้ำสายใด|ภูเขา.*ชื่อ|ชื่ออะไร|ชื่อว่าอะไร/,
  /ท่องจำ|ความจำล้วน|ข้อเท็จจริง/,
];

function questionText(q: ReasoningQuestionLike): string {
  return `${q.topic ?? ''} ${q.subtopic ?? ''} ${q.question ?? ''}`;
}

export function isMemorisationQuestion(question: ReasoningQuestionLike): boolean {
  const text = questionText(question);
  return MEMORISATION_PATTERNS.some((re) => re.test(text));
}

/* ------------------------------------------------------------------ */
/* Templates. Every text is digit-free and result-free by construction */
/* ------------------------------------------------------------------ */

interface ReasoningTemplate {
  id: string;
  match: (q: ReasoningQuestionLike, text: string) => boolean;
  correct: string;
  distractors: [string, string, string];
}

const has = (re: RegExp) => (_q: ReasoningQuestionLike, text: string) => re.test(text);

const TEMPLATES: ReasoningTemplate[] = [
  {
    id: 'circle_area',
    match: (_q, t) => /วงกลม/.test(t) && /พื้นที่/.test(t),
    correct: 'ใช้สูตรพื้นที่วงกลม แทนรัศมีแล้วยกกำลังสองก่อนคูณ π',
    distractors: [
      'ใช้สูตรเส้นรอบวง แทนรัศมีแล้วคูณ π โดยไม่ยกกำลังสอง',
      'นำเส้นผ่านศูนย์กลางไปยกกำลังสองแล้วคูณ π ทันที',
      'นำรัศมีคูณ π ก่อน แล้วค่อยยกกำลังสองผลลัพธ์ทั้งหมด',
    ],
  },
  {
    id: 'circle_circumference',
    match: (_q, t) => /วงกลม/.test(t) && /เส้นรอบวง|เส้นรอบรูป|ความยาวรอบ/.test(t),
    correct: 'ใช้สูตรเส้นรอบวง คูณ π กับเส้นผ่านศูนย์กลาง (หรือสองเท่าของรัศมี)',
    distractors: [
      'ใช้สูตรพื้นที่วงกลม ยกกำลังสองรัศมีก่อนคูณ π',
      'นำรัศมีคูณ π อย่างเดียวโดยไม่คูณสอง',
      'นำเส้นผ่านศูนย์กลางบวก π แล้วคูณสอง',
    ],
  },
  {
    id: 'percent_discount',
    match: (_q, t) =>
      /(ร้อยละ|เปอร์เซ็นต์|%|ส่วนลด|ลดราคา)/.test(t) && /(ลด|ส่วนลด|จ่าย|ราคา)/.test(t),
    correct: 'หาส่วนลดจากราคาเต็มก่อน แล้วนำไปลบออกจากราคาเต็ม',
    distractors: [
      'นำเปอร์เซ็นต์ที่ลดไปลบออกจากราคาเต็มตรง ๆ',
      'หาราคาที่ต้องจ่ายก่อน แล้วจึงบวกส่วนลดกลับเข้าไป',
      'คิดส่วนลดจากราคาหลังลด แล้วนำไปลบออกจากราคาเต็มอีกครั้ง',
    ],
  },
  {
    id: 'percent_generic',
    match: has(/ร้อยละ|เปอร์เซ็นต์|%/),
    correct: 'เทียบฐานเป็นร้อยส่วนก่อน แล้วค่อยหาส่วนที่โจทย์ถามจากฐานนั้น',
    distractors: [
      'นำตัวเลขในโจทย์มาบวกกันก่อน แล้วจึงเทียบเป็นร้อยละ',
      'ใช้ตัวเลขที่โจทย์ถามเป็นฐาน แทนที่จะใช้ปริมาณทั้งหมดเป็นฐาน',
      'หารด้วยร้อยก่อนเสมอ โดยไม่ดูว่าโจทย์ถามส่วนใดของทั้งหมด',
    ],
  },
  {
    id: 'gcd_lcm',
    match: has(/ห\.ร\.ม|ค\.ร\.น|ตัวหารร่วม|ตัวคูณร่วม|หารร่วมมาก|คูณร่วมน้อย/),
    correct: 'แยกตัวประกอบของแต่ละจำนวน แล้วเลือกตัวประกอบร่วมตามชนิดที่โจทย์ถาม',
    distractors: [
      'นำจำนวนทั้งหมดมาบวกกัน แล้วหาตัวหารของผลบวกนั้น',
      'เลือกจำนวนที่มากที่สุดในโจทย์เป็นคำตอบโดยไม่แยกตัวประกอบ',
      'คูณจำนวนทั้งหมดเข้าด้วยกันเสมอ ไม่ว่าโจทย์ถามชนิดใด',
    ],
  },
  {
    id: 'fraction',
    match: has(/เศษส่วน|จำนวนคละ|ตัวส่วน|ตัวเศษ/),
    correct: 'ทำตัวส่วนให้เท่ากันก่อน แล้วจึงดำเนินการกับตัวเศษตามเครื่องหมาย',
    distractors: [
      'บวกหรือลบตัวเศษกับตัวส่วนแยกกันทันทีโดยไม่ทำตัวส่วนให้เท่า',
      'นำตัวส่วนมาบวกกันก่อน แล้วใช้ตัวเศษเดิมเป็นคำตอบ',
      'กลับเศษเป็นส่วนของทุกจำนวนก่อน แล้วจึงบวกกัน',
    ],
  },
  {
    id: 'equation',
    // Math only: ตัวแปร also means experiment variable in science.
    match: (q, t) =>
      q.subject === 'math' && /สมการ|ตัวแปร|หาค่า\s*[xXก-ฮ]\b|แทนค่า/.test(t),
    correct: 'ย้ายพจน์ที่ไม่มีตัวแปรไปอีกข้างโดยเปลี่ยนเครื่องหมาย แล้วหารด้วยสัมประสิทธิ์ของตัวแปร',
    distractors: [
      'ย้ายพจน์ข้ามเครื่องหมายเท่ากับโดยไม่เปลี่ยนเครื่องหมาย',
      'นำตัวเลขทุกตัวในสมการมาบวกกันเป็นค่าของตัวแปร',
      'หารทั้งสมการด้วยตัวแปรก่อน แล้วจึงย้ายพจน์ตัวเลข',
    ],
  },
  {
    id: 'ratio_speed',
    match: has(/อัตราส่วน|อัตราเร็ว|ความเร็ว|ระยะทาง|สัดส่วน|แผนที่.*มาตราส่วน|มาตราส่วน/),
    correct: 'ตั้งอัตราส่วนของปริมาณที่สัมพันธ์กันให้หน่วยตรงกัน แล้วเทียบหาส่วนที่โจทย์ถาม',
    distractors: [
      'นำปริมาณทั้งสองมาบวกกันก่อน แล้วจึงแบ่งตามอัตราส่วน',
      'สลับตำแหน่งของปริมาณในอัตราส่วน แล้วเทียบหาคำตอบ',
      'ใช้ปริมาณใดปริมาณหนึ่งเป็นคำตอบโดยไม่เทียบอัตราส่วน',
    ],
  },
  {
    id: 'sequence_pattern',
    // Math/aptitude only: ลำดับ also appears in food-chain wording.
    match: (q, t) =>
      (q.subject === 'math' || q.subject === 'aptitude') &&
      /อนุกรม|แบบรูป|ลำดับ|พจน์ถัดไป|จำนวนถัดไป/.test(t),
    correct: 'หาความสัมพันธ์ระหว่างพจน์ที่ติดกันก่อน แล้วใช้กฎนั้นหาพจน์ที่โจทย์ถาม',
    distractors: [
      'นำพจน์สุดท้ายมาบวกกับพจน์แรกเป็นพจน์ถัดไปเสมอ',
      'เดาพจน์ถัดไปจากตัวเลขที่เห็นบ่อยที่สุดในลำดับ',
      'เรียงพจน์ใหม่จากน้อยไปมาก แล้วอ่านพจน์ถัดไปจากลำดับที่เรียง',
    ],
  },
  {
    id: 'food_chain',
    match: has(/โซ่อาหาร|สายใยอาหาร|ผู้ผลิต|ผู้บริโภค|ผู้ย่อยสลาย/),
    correct: 'ไล่ทิศทางการถ่ายทอดพลังงานจากสิ่งมีชีวิตที่สร้างอาหารเองไปยังผู้กินลำดับถัดไป',
    distractors: [
      'ไล่จากผู้กินลำดับสุดท้ายย้อนกลับไปหาสิ่งมีชีวิตที่สร้างอาหารเอง',
      'จัดลำดับตามขนาดของสิ่งมีชีวิตจากใหญ่ไปเล็ก',
      'จัดลำดับตามจำนวนประชากรของสิ่งมีชีวิตแต่ละชนิด',
    ],
  },
  {
    id: 'science_experiment',
    match: has(/ทดลอง|ตัวแปร|สมมติฐาน|ควบคุมการทดลอง|สังเกตผล/),
    correct: 'เทียบผลเมื่อเปลี่ยนเฉพาะตัวแปรที่ศึกษา โดยควบคุมปัจจัยอื่นให้คงที่',
    distractors: [
      'เปลี่ยนหลายปัจจัยพร้อมกัน แล้วสรุปจากผลรวมที่เกิดขึ้น',
      'สรุปผลจากครั้งที่ได้ผลมากที่สุดเพียงครั้งเดียว',
      'เทียบผลกับสิ่งที่คาดไว้ล่วงหน้า โดยไม่ดูข้อมูลที่บันทึกจริง',
    ],
  },
  {
    id: 'english_grammar',
    match: (q, t) =>
      q.subject === 'english' &&
      /(grammar|ไวยากรณ์|tense|verb|comparative|superlative|passive|conditional|preposition|pronoun|adjective|adverb|article|question tag|reported speech|present|past|future|subject.?verb)/i.test(
        t
      ),
    correct: 'ดูโครงสร้างประโยคและคำบอกเวลา/เงื่อนไขก่อน แล้วเลือกรูปคำที่สอดคล้องกับโครงสร้างนั้น',
    distractors: [
      'เลือกคำที่ออกเสียงคล้ายคำในโจทย์ที่สุด',
      'เลือกรูปคำเดียวกับคำที่อยู่ข้างหน้าช่องว่างเสมอ',
      'แปลทีละคำแล้วเลือกคำที่แปลตรงตัวที่สุด โดยไม่ดูโครงสร้างประโยค',
    ],
  },
];

/* Generic fallbacks per subject — principle-level, never answer-shaped. */
const GENERIC_TEMPLATES: Record<string, Omit<ReasoningTemplate, 'match'>> = {
  math: {
    id: 'generic_math',
    correct: 'แยกโจทย์เป็นขั้น ๆ ว่าต้องหาอะไรก่อน แล้วคำนวณตามลำดับความสัมพันธ์ของปริมาณ',
    distractors: [
      'นำตัวเลขทุกตัวในโจทย์มาดำเนินการพร้อมกันในครั้งเดียว',
      'เลือกวิธีจากตัวเลขที่ใหญ่ที่สุดในโจทย์เป็นหลัก',
      'ลองแทนตัวเลือกทุกข้อลงไปก่อน โดยไม่วางแผนวิธีคิด',
    ],
  },
  science: {
    id: 'generic_science',
    correct: 'ใช้หลักการทางวิทยาศาสตร์เทียบกับเงื่อนไขในโจทย์ แล้วตัดตัวเลือกที่ขัดกับหลักการนั้น',
    distractors: [
      'เลือกตัวเลือกที่กล่าวถึงสิ่งที่ใหญ่ที่สุดหรือมากที่สุดเสมอ',
      'เลือกจากความคุ้นเคยของชื่อสิ่งของ โดยไม่เทียบเงื่อนไขในโจทย์',
      'เลือกตัวเลือกที่ยาวที่สุดเพราะน่าจะครบถ้วนที่สุด',
    ],
  },
  english: {
    id: 'generic_english',
    correct: 'อ่านบริบททั้งประโยค/ย่อหน้าก่อน แล้วเลือกคำตอบที่สอดคล้องกับความหมายรวม',
    distractors: [
      'แปลเฉพาะคำแรกของประโยคแล้วเลือกคำตอบทันที',
      'เลือกตัวเลือกที่มีคำซ้ำกับโจทย์มากที่สุดโดยไม่อ่านบริบท',
      'เลือกตัวเลือกที่สั้นที่สุดเสมอ',
    ],
  },
  thai: {
    id: 'generic_thai',
    correct: 'จับใจความสำคัญและจุดประสงค์ของผู้เขียนก่อน แล้วเทียบตัวเลือกกับเนื้อเรื่อง',
    distractors: [
      'เลือกตัวเลือกที่มีคำตรงกับในเรื่องมากที่สุดโดยไม่ดูใจความรวม',
      'เลือกจากรายละเอียดย่อยเพียงจุดเดียวของเรื่อง',
      'เลือกตัวเลือกที่กล่าวเกินจากเนื้อเรื่องไปมากที่สุด',
    ],
  },
  social: {
    id: 'generic_social',
    correct: 'วิเคราะห์เหตุและผลจากข้อมูลในโจทย์ แล้วเลือกข้อสรุปที่ข้อมูลสนับสนุนจริง',
    distractors: [
      'เลือกข้อสรุปจากความเห็นส่วนตัวโดยไม่ใช้ข้อมูลในโจทย์',
      'เลือกตัวเลือกที่กล่าวถึงเหตุการณ์เก่าแก่ที่สุด',
      'เลือกตัวเลือกที่ครอบคลุมทุกเรื่องมากที่สุด แม้ข้อมูลไม่สนับสนุน',
    ],
  },
  aptitude: {
    id: 'generic_aptitude',
    correct: 'หาเงื่อนไขและกฎที่ซ่อนอยู่ในโจทย์ก่อน แล้วทดสอบตัวเลือกกับกฎนั้นทีละข้อ',
    distractors: [
      'เลือกตัวเลือกแรกที่ดูใกล้เคียงโดยไม่ทดสอบกับเงื่อนไข',
      'ตัดตัวเลือกที่ยาวที่สุดออกก่อนเสมอ',
      'เลือกจากรูปแบบของตัวเลือก ไม่ใช่จากเงื่อนไขในโจทย์',
    ],
  },
};

function matchTemplate(question: ReasoningQuestionLike): ReasoningTemplate | null {
  const text = questionText(question);
  for (const tpl of TEMPLATES) {
    if (tpl.match(question, text)) return tpl;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Eligibility                                                         */
/* ------------------------------------------------------------------ */

const STRUCTURED_TYPES = new Set(['step_fill', 'matching', 'ordering', 'answer_reason']);

function hasNumber(text: string): boolean {
  return /[0-9๐-๙]/.test(text);
}

/** Generic-fallback gate: only clearly reasoning/analysis questions qualify. */
function passesGenericGate(question: ReasoningQuestionLike, text: string): boolean {
  switch (question.subject) {
    case 'math':
      return (
        hasNumber(text) ||
        /คำนวณ|ตรรกะ|เหตุผล|เปรียบเทียบ|มากกว่าน้อยกว่า|เรียงลำดับ|เงื่อนไข|พื้นที่|ปริมาตร|มุม|เรขาคณิต/.test(text)
      );
    case 'aptitude':
      return (
        hasNumber(text) ||
        /ตรรกะ|เหตุผล|แบบรูป|อนุกรม|เงื่อนไข|เรียงลำดับ|เปรียบเทียบ|สรุปความ|วิเคราะห์/.test(text)
      );
    case 'science':
      return (
        /ทดลอง|ตัวแปร|สมมติฐาน|โซ่อาหาร|วิเคราะห์|สรุปผล|หลักฐาน|ผลกระทบ|ถ้า.*จะเกิด/.test(text) ||
        (hasNumber(text) && /คำนวณ|อัตรา|ความเร็ว|ระยะทาง|อุณหภูมิ|วัด|หน่วย/.test(text))
      );
    case 'english':
      return /grammar|ไวยากรณ์|tense|main idea|infer|purpose|pronoun.*refer|จับใจความ|สรุป|ตีความ/i.test(
        text
      );
    case 'thai':
      return /จับใจความ|ใจความสำคัญ|วิเคราะห์|ตีความ|สรุปความ|จุดประสงค์ของผู้เขียน|อ่าน.*แล้วตอบ/.test(text);
    case 'social':
      return /วิเคราะห์|เหตุและผล|ผลกระทบ|เปรียบเทียบ|สรุป|ตีความ|แผนที่|กราฟ|ตาราง/.test(text);
    default:
      return false;
  }
}

/**
 * True only for practice / daily_pretest AND a calculation/reasoning/
 * analysis question. Memorisation questions and structured question types
 * (which already carry their own reason step) always skip.
 */
export function isReasoningChoiceEligible(
  mode: ExamModeType,
  question: ReasoningQuestionLike | null | undefined
): boolean {
  if (mode !== 'practice' && mode !== 'daily_pretest') return false;
  if (!question) return false;
  if (question.questionType && STRUCTURED_TYPES.has(question.questionType)) return false;
  if (isMemorisationQuestion(question)) return false;
  if (matchTemplate(question)) return true;
  return passesGenericGate(question, questionText(question));
}

/* ------------------------------------------------------------------ */
/* Deterministic option building                                       */
/* ------------------------------------------------------------------ */

function hashString(input: string): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Four reasoning options (1 correct method + 3 plausible wrong methods),
 * shuffled deterministically from `seed` (callers pass `${sessionId}:${questionId}`).
 * Same seed → same order; different seed → (usually) different order.
 */
export function buildReasoningOptions(
  question: ReasoningQuestionLike,
  seed: string
): ReasoningOption[] {
  const specific = matchTemplate(question);
  const generic = GENERIC_TEMPLATES[question.subject] ?? GENERIC_TEMPLATES.aptitude;
  const tpl = specific ?? generic;

  const slots: Array<{ text: string; isCorrect: boolean }> = [
    { text: tpl.correct, isCorrect: true },
    ...tpl.distractors.map((text) => ({ text, isCorrect: false })),
  ];

  const rand = mulberry32(hashString(`${seed}|${tpl.id}`));
  const order = slots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  return order.map((slotIdx) => ({
    id: `rc-${hashString(`${seed}|${tpl.id}|${slotIdx}`).toString(36)}`,
    text: slots[slotIdx].text,
    isCorrect: slots[slotIdx].isCorrect,
    templateId: tpl.id,
  }));
}

/**
 * Re-derive whether a stored record picked the correct method.
 * Returns null when the record cannot be resolved (unknown option id).
 */
export function resolveReasoningCorrect(
  question: ReasoningQuestionLike,
  seed: string,
  record: ReasoningChoiceRecord | null | undefined
): boolean | null {
  if (!record) return null;
  const found = buildReasoningOptions(question, seed).find((o) => o.id === record.optionId);
  return found ? found.isCorrect : null;
}

/* ------------------------------------------------------------------ */
/* Outcome classification + summary                                    */
/* ------------------------------------------------------------------ */

/**
 * รู้จริง = answer correct + method correct
 * เดาถูก = answer correct + method wrong
 * ผิด    = answer wrong (regardless of method)
 */
export function classifyReasoningOutcome(
  answerCorrect: boolean,
  reasoningCorrect: boolean
): ReasoningOutcome {
  if (!answerCorrect) return 'wrong';
  return reasoningCorrect ? 'known' : 'guessed';
}

export interface ReasoningSummary {
  total: number;
  known: number;
  guessed: number;
  wrong: number;
  /** Method correct regardless of final answer (extra diagnostic). */
  methodCorrect: number;
}

export function summarizeReasoningOutcomes(
  items: Array<{ answerCorrect: boolean; reasoningCorrect: boolean }>
): ReasoningSummary {
  const summary: ReasoningSummary = {
    total: items.length,
    known: 0,
    guessed: 0,
    wrong: 0,
    methodCorrect: 0,
  };
  for (const item of items) {
    summary[classifyReasoningOutcome(item.answerCorrect, item.reasoningCorrect)] += 1;
    if (item.reasoningCorrect) summary.methodCorrect += 1;
  }
  return summary;
}
