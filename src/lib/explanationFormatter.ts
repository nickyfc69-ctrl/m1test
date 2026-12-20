import { CHOICE_LABELS, SUBJECT_MAP, SubjectKey } from '../types/exam';
import {
  buildQuestionTranslationPack,
  translateStepToThai,
} from './stepTranslator';
import type {
  QuestionTranslationPack,
  StepTranslation,
} from './stepTranslator';

export type ExplanationDisplayMode = 'step_by_step' | 'detailed' | 'grade1';

export interface ExplanationModeOption {
  value: ExplanationDisplayMode;
  labelTh: string;
  shortLabelTh: string;
  descriptionTh: string;
}

export const EXPLANATION_MODE_OPTIONS: readonly ExplanationModeOption[] = [
  {
    value: 'step_by_step',
    labelTh: 'ทีละสเต็ป',
    shortLabelTh: 'ทีละขั้น',
    descriptionTh: 'แยกวิธีคิดเป็นลำดับขั้น 1 → 2 → 3 อ่านง่าย ทำตามได้ทีละขั้น',
  },
  {
    value: 'detailed',
    labelTh: 'แบบละเอียด',
    shortLabelTh: 'ละเอียด',
    descriptionTh: 'แสดงหลักการเต็มรูปแบบ คำอธิบายครบทุกประเด็น และจุดระวังตัวหลอก',
  },
  {
    value: 'grade1',
    labelTh: 'แบบเด็ก ป.1',
    shortLabelTh: 'แบบ ป.1',
    descriptionTh: 'อธิบายด้วยคำง่ายๆ สั้นๆ ไม่มีศัพท์ยาก เหมือนพี่สอนน้องเล็ก',
  },
] as const;

const STORAGE_KEY = 'smartm1_explanation_mode_v1';
const SYNC_EVENT = 'smartm1:explanation-mode-change';
const TRANSLATION_STORAGE_KEY = 'smartm1_explanation_translation_v1';
const TRANSLATION_SYNC_EVENT = 'smartm1:explanation-translation-change';
const VALID_MODES: ReadonlySet<string> = new Set(['step_by_step', 'detailed', 'grade1']);

export function loadExplanationMode(): ExplanationDisplayMode {
  if (typeof window === 'undefined') return 'step_by_step';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && VALID_MODES.has(raw)) {
      return raw as ExplanationDisplayMode;
    }
  } catch {
    // ignore storage errors
  }
  return 'step_by_step';
}

export function saveExplanationMode(mode: ExplanationDisplayMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
    window.dispatchEvent(new CustomEvent<ExplanationDisplayMode>(SYNC_EVENT, { detail: mode }));
  } catch {
    // ignore storage errors
  }
}

export function subscribeExplanationMode(
  listener: (mode: ExplanationDisplayMode) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<ExplanationDisplayMode>;
    if (custom.detail && VALID_MODES.has(custom.detail)) {
      listener(custom.detail);
    }
  };
  window.addEventListener(SYNC_EVENT, handler);
  return () => window.removeEventListener(SYNC_EVENT, handler);
}

export function loadShowStepTranslations(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(TRANSLATION_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function saveShowStepTranslations(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRANSLATION_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent<boolean>(TRANSLATION_SYNC_EVENT, { detail: enabled }));
  } catch {
    // ignore storage errors
  }
}

export function subscribeShowStepTranslations(listener: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<boolean>;
    if (typeof custom.detail === 'boolean') {
      listener(custom.detail);
    }
  };
  window.addEventListener(TRANSLATION_SYNC_EVENT, handler);
  return () => window.removeEventListener(TRANSLATION_SYNC_EVENT, handler);
}

export interface ExplanationFormatInput {
  explanation: string;
  question?: string;
  subject?: SubjectKey;
  topic?: string;
  subtopic?: string;
  hint?: string;
  choices?: readonly string[];
  correctIndex?: number | null;
  acceptedAnswers?: readonly string[];
  keyVocab?: string;
}

export interface FormattedStepItem {
  stepNumber: number;
  title: string;
  body: string;
  translation: StepTranslation;
}

export interface FormattedStepByStep {
  steps: FormattedStepItem[];
  answerSummary: string | null;
  answerTranslationTh: string | null;
  questionTranslation: QuestionTranslationPack;
}

export interface FormattedDetailed {
  topicLine: string | null;
  fullExplanation: string;
  detailedSteps: FormattedStepItem[];
  coreConcept: string | null;
  correctAnswerText: string | null;
  correctAnswerTranslationTh: string | null;
  distractorNotes: string[];
  examCautionTip: string;
  questionTranslation: QuestionTranslationPack;
}

export interface FormattedGrade1Step {
  stepNumber: number;
  text: string;
  translation: StepTranslation;
}

export interface FormattedGrade1 {
  storyIntro: string;
  easyBullets: string[];
  easySteps: FormattedGrade1Step[];
  answerBox: string | null;
  answerTranslationTh: string | null;
  memoryTip: string;
  questionTranslation: QuestionTranslationPack;
}

/**
 * Splits a raw Thai/English explanation into meaningful logical clauses
 * without breaking numbers, decimals, abbreviations (ค.ร.น., ห.ร.ม., ป.6, etc.), or math expressions.
 */
function splitExplanationIntoClauses(raw: string): string[] {
  const cleaned = raw.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // 1) Respect explicit line breaks or numbered markers first
  const byLines = cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const clauses: string[] = [];
  for (const line of byLines) {
    // Split on explicit step arrows, semicolons, or strong Thai logical connectors when line is long
    const subParts = line
      .split(
        /(?:\s*(?:→|=>|;)\s*|\s+(?=(?:ขั้นที่\s*\d|สเต็ป\s*\d|\(\d\)|\d\)\s|ดังนั้น|เพราะฉะนั้น|จึงได้|สรุปได้ว่า|ต่อมา|จากนั้น|ส่วนข้ออื่น|ส่วนตัวเลือกอื่น)))/
      )
      .map((p) => p.replace(/^[\-•·]\s*/, '').trim())
      .filter((p) => p.length > 0);

    for (const part of subParts) {
      if (part.length > 130) {
        // Gently split very long single sentences on Thai clause pauses like " และ " or " โดย " or ". "
        const gentle = part
          .split(/(?:\.\s+(?=[A-Zก-ฮ])|\s+(?=(?:โดยที่|ซึ่งหมายถึง|เพราะว่า|เนื่องจาก)))/)
          .map((g) => g.trim())
          .filter(Boolean);
        clauses.push(...gentle);
      } else {
        clauses.push(part);
      }
    }
  }

  // Merge tiny fragments (< 14 chars) into their neighbor so steps feel purposeful
  const merged: string[] = [];
  for (const clause of clauses) {
    if (merged.length > 0 && clause.length < 14 && !/^(\d|ขั้น)/.test(clause)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${clause}`;
    } else {
      merged.push(clause);
    }
  }

  return merged.length > 0 ? merged : [cleaned];
}

function resolveCorrectAnswerText(input: ExplanationFormatInput): string | null {
  if (input.acceptedAnswers && input.acceptedAnswers.length > 0) {
    return input.acceptedAnswers[0];
  }
  if (
    typeof input.correctIndex === 'number' &&
    input.choices &&
    input.choices[input.correctIndex]
  ) {
    const label = CHOICE_LABELS[input.correctIndex] ?? String(input.correctIndex + 1);
    return `ข้อ ${label}. ${input.choices[input.correctIndex]}`;
  }
  return null;
}

const STEP_TITLE_BY_INDEX = [
  'จับจุดสำคัญของโจทย์',
  'ลงมือคิดและเชื่อมโยงหลักการ',
  'ตรวจสอบความถูกต้อง',
  'สรุปผลลัพธ์ที่ได้',
];

export function formatStepByStepExplanation(input: ExplanationFormatInput): FormattedStepByStep {
  const answerSummary = resolveCorrectAnswerText(input);
  const questionTranslation = buildQuestionTranslationPack({
    question: input.question,
    choices: input.choices,
    correctIndex: input.correctIndex,
    subject: input.subject,
  });
  const correctChoiceTranslated = questionTranslation.choiceTranslations.find((c) => c.isCorrect);
  const answerTranslationTh = correctChoiceTranslated
    ? `${correctChoiceTranslated.label}. ${correctChoiceTranslated.translationTh}`
    : null;

  const rawExplanation = input.explanation.trim();
  const clauses = splitExplanationIntoClauses(rawExplanation);
  const steps: FormattedStepItem[] = [];

  if (input.hint && input.hint.trim().length > 0) {
    const hintTrimmed = input.hint.trim();
    // Only add hint as Step 1 if it isn't almost identical to the first clause
    if (!clauses[0] || !clauses[0].includes(hintTrimmed.slice(0, 20))) {
      steps.push({
        stepNumber: 1,
        title: 'จุดเริ่มต้นที่ต้องสังเกต',
        body: hintTrimmed,
        translation: translateStepToThai({
          stepText: hintTrimmed,
          stepIndex: 0,
          subject: input.subject,
          isFinalStep: false,
        }),
      });
    }
  }

  clauses.forEach((clause, idx) => {
    const stepNo = steps.length + 1;
    const isFinalConclusion =
      idx === clauses.length - 1 &&
      /(ดังนั้น|เพราะฉะนั้น|จึง|สรุป|คำตอบ|ตอบ)/.test(clause);
    const title = isFinalConclusion
      ? 'สรุปคำตอบ'
      : STEP_TITLE_BY_INDEX[Math.min(idx, STEP_TITLE_BY_INDEX.length - 1)];

    // Strip redundant leading numbering like "1) " or "ขั้นที่ 1: "
    const cleanBody = clause.replace(/^(?:ขั้นที่\s*\d+\s*[:.]?\s*|\d+[.)]\s*)/, '').trim();
    const finalBody = cleanBody || clause;
    steps.push({
      stepNumber: stepNo,
      title,
      body: finalBody,
      translation: translateStepToThai({
        stepText: finalBody,
        stepIndex: stepNo - 1,
        subject: input.subject,
        isFinalStep: isFinalConclusion || idx === clauses.length - 1,
      }),
    });
  });

  if (steps.length === 0) {
    const fallbackBody = 'ไม่พบคำอธิบายเพิ่มเติมสำหรับข้อสอบนี้';
    steps.push({
      stepNumber: 1,
      title: 'คำอธิบายเฉลย',
      body: fallbackBody,
      translation: translateStepToThai({
        stepText: fallbackBody,
        stepIndex: 0,
        subject: input.subject,
        isFinalStep: true,
      }),
    });
  }

  return {
    steps,
    answerSummary,
    answerTranslationTh,
    questionTranslation,
  };
}

const SUBJECT_EXAM_CAUTION: Record<SubjectKey, string> = {
  math: 'ทวนหน่วยวัด เครื่องหมายคำนวณ และตรวจคำตอบย้อนกลับในโจทย์ทุกครั้งเพื่อกันพลาดเรื่องเล็กน้อย',
  science: 'แยกให้ชัดระหว่าง “ตัวแปรต้น (สิ่งที่จัดให้ต่าง)” กับ “ตัวแปรตาม (ผลที่วัด)” และเช็กหลักเหตุผลทางวิทยาศาสตร์',
  english: 'สังเกตคำบอกเวลา (Tense), ประธานเอกพจน์/พหูพจน์ และบริบททั้งประโยคก่อนตัดตัวเลือกหลอก',
  thai: 'อ่านคำสำคัญในโจทย์ให้ครบว่าถาม “ข้อใดถูก” หรือ “ข้อใดไม่ใช่” และตรวจตัวสะกด/วรรณยุกต์ทีละคำ',
  social: 'ยึดหลักเหตุผลตามข้อเท็จจริงทางภูมิศาสตร์ ประวัติศาสตร์ และหน้าที่พลเมืองที่เป็นสากล',
  aptitude: 'เขียนลำดับหรือความสัมพันธ์ออกมาให้เห็นภาพทีละขั้น แล้วลองทดสอบกฎเดียวกันกับทุกช่วงของโจทย์',
};

export function formatDetailedExplanation(input: ExplanationFormatInput): FormattedDetailed {
  const subjectName = input.subject ? SUBJECT_MAP[input.subject]?.nameTh : null;
  const topicParts = [subjectName, input.topic, input.subtopic].filter(Boolean);
  const topicLine = topicParts.length > 0 ? topicParts.join(' · ') : null;
  const correctAnswerText = resolveCorrectAnswerText(input);
  const stepPack = formatStepByStepExplanation(input);

  const distractorNotes: string[] = [];
  if (
    typeof input.correctIndex === 'number' &&
    input.choices &&
    input.choices.length > 1
  ) {
    input.choices.forEach((choiceText, idx) => {
      if (idx !== input.correctIndex && choiceText.trim().length > 0) {
        const label = CHOICE_LABELS[idx] ?? String(idx + 1);
        const translatedChoice = stepPack.questionTranslation.choiceTranslations.find(
          (c) => c.label === label
        );
        const suffix =
          translatedChoice && translatedChoice.translationTh !== translatedChoice.original
            ? ` — แปลว่า: ${translatedChoice.translationTh}`
            : '';
        distractorNotes.push(`ข้อ ${label}. ${choiceText}${suffix}`);
      }
    });
  }

  const coreConcept = input.keyVocab
    ? `คำศัพท์/ประเด็นสำคัญ: ${input.keyVocab}`
    : input.hint?.trim() || null;

  const examCautionTip = input.subject
    ? SUBJECT_EXAM_CAUTION[input.subject]
    : 'ตรวจสอบเงื่อนไขสำคัญของโจทย์และตัดตัวเลือกที่ไม่สอดคล้องออกทีละข้อก่อนสรุปคำตอบ';

  return {
    topicLine,
    fullExplanation: input.explanation.trim() || 'ไม่พบคำอธิบายละเอียดสำหรับข้อสอบนี้',
    detailedSteps: stepPack.steps,
    coreConcept,
    correctAnswerText,
    correctAnswerTranslationTh: stepPack.answerTranslationTh,
    distractorNotes,
    examCautionTip,
    questionTranslation: stepPack.questionTranslation,
  };
}

/**
 * Curated kid-friendly (ป.1) simplification glossary: turns academic exam terms into
 * everyday words that a 6–7 year old (or parent reading with a child) immediately gets.
 */
const GRADE1_JARGON_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/ค\.ร\.น\./g, 'เลขน้อยสุดที่หารลงตัวพร้อมกัน (ค.ร.น.)'],
  [/ห\.ร\.ม\./g, 'เลขมากสุดที่แบ่งเท่าๆ กันได้ลงตัว (ห.ร.ม.)'],
  [/การสังเคราะห์ด้วยแสง/g, 'การทำอาหารของต้นไม้ด้วยแสงแดด'],
  [/สังเคราะห์ด้วยแสง/g, 'ทำอาหารของต้นไม้ด้วยแสงแดด'],
  [/คลอโรฟิลล์/g, 'สีเขียวในใบไม้ (คลอโรฟิลล์)'],
  [/คาร์บอนไดออกไซด์/g, 'อากาศเสียที่ต้นไม้ดูดไปใช้ (คาร์บอนไดออกไซด์)'],
  [/ออกซิเจน/g, 'อากาศดีที่เราหายใจ (ออกซิเจน)'],
  [/พลังงานจลน์/g, 'พลังตอนของกำลังวิ่งหรือขยับ (พลังงานจลน์)'],
  [/พลังงานศักย์/g, 'พลังที่เก็บสะสมไว้ตอนอยู่สูง (พลังงานศักย์)'],
  [/แรงเสียดทาน/g, 'แรงต้านที่ทำให้ของลื่นช้าลง (แรงเสียดทาน)'],
  [/แรงโน้มถ่วง/g, 'แรงดึงของโลกที่ทำให้ของตกสู่พื้น'],
  [/ตัวแปรต้น/g, 'สิ่งที่เราตั้งใจเปลี่ยนให้ต่างกัน'],
  [/ตัวแปรตาม/g, 'ผลลัพธ์ที่เราคอยสังเกตดู'],
  [/ตัวแปรควบคุม/g, 'สิ่งที่ต้องจัดให้เหมือนกันหมด'],
  [/Present Simple/gi, 'เรื่องที่ทำเป็นประจำทุกวัน (Present Simple)'],
  [/Present Continuous/gi, 'เรื่องที่กำลังทำอยู่ตอนนี้เลย (Present Continuous)'],
  [/Past Simple/gi, 'เรื่องที่เกิดขึ้นไปแล้วในอดีต (Past Simple)'],
  [/Present Perfect/gi, 'เรื่องที่ทำมาตั้งแต่อดีตจนถึงตอนนี้ (Present Perfect)'],
  [/Passive Voice/gi, 'ประโยคที่บอกว่า “ถูกทำ” (Passive Voice)'],
  [/Adverb/gi, 'คำขยายการกระทำ (บอกว่าทำอย่างไร)'],
  [/Adjective/gi, 'คำขยายลักษณะ (บอกว่าสวย ใหญ่ ดี)'],
  [/Noun/gi, 'คำนาม (ชื่อคน สัตว์ สิ่งของ)'],
  [/Verb/gi, 'คำกริยา (ท่าทางการกระทำ)'],
  [/เอกพจน์บุรุษที่ 3/g, 'คนเดียวหรือสิ่งเดียว (เช่น he, she, it)'],
  [/เอกพจน์/g, 'มีแค่ 1 อย่าง'],
  [/พหูพจน์/g, 'มีหลายอย่าง (ตั้งแต่ 2 ขึ้นไป)'],
  [/คำควบกล้ำแท้/g, 'ตัวอักษร 2 ตัวที่ออกเสียงพร้อมกันจริงๆ'],
  [/คำควบกล้ำไม่แท้/g, 'ตัวอักษร 2 ตัวที่ไม่ออกเสียง ร หรือเปลี่ยนเสียงเป็น ซ'],
  [/คำพ้องรูป/g, 'คำที่เขียนเหมือนกันเป๊ะ แต่อ่านและความหมายต่างกัน'],
  [/คำพ้องเสียง/g, 'คำที่อ่านออกเสียงเหมือนกัน แต่เขียนและความหมายต่างกัน'],
  [/อุปมาอุปไมย/g, 'การเปรียบเทียบจับคู่ให้เหมือนกัน'],
  [/อนุกรม/g, 'ชุดตัวเลขที่เรียงกันแบบมีกติกา'],
  [/เศษส่วน/g, 'การแบ่งของออกเป็นชิ้นเท่าๆ กัน (เศษส่วน)'],
  [/ร้อยละ/g, 'คิดจากทั้งหมด 100 ส่วน (ร้อยละ)'],
  [/เปอร์เซ็นต์/g, 'คิดจากทั้งหมด 100 ส่วน (%)'],
  [/ความน่าจะเป็น/g, 'โอกาสที่จะเกิดขึ้น'],
  [/ดังนั้น/g, 'ก็เลยได้คำตอบว่า'],
  [/เพราะฉะนั้น/g, 'ก็เลยรู้ได้เลยว่า'],
  [/สอดคล้องกับ/g, 'ตรงกันกับ'],
  [/บริบท/g, 'เนื้อเรื่องรอบๆ ประโยค'],
];

const GRADE1_STORY_INTRO: Record<SubjectKey, string> = {
  math: 'มาลองนับและคิดเลขข้อนี้กันแบบง่ายๆ เหมือนแบ่งขนมหรือนับของเล่นเลยนะ!',
  science: 'ข้อนี้เป็นเรื่องสนุกๆ รอบตัวเราในธรรมชาติ มาดูกันว่าเกิดอะไรขึ้น!',
  english: 'ข้อนี้ฝึกภาษาอังกฤษแบบสนุกๆ มาดูคำใบ้ในประโยคทีละนิดกันเลย!',
  thai: 'ข้อนี้มาเล่นเกมสังเกตคำภาษาไทยกัน อ่านออกเสียงช้าๆ แล้วจะเห็นคำตอบทันที!',
  social: 'ข้อนี้เป็นเรื่องรอบตัวในบ้าน โรงเรียน และสังคมของเรา มาดูเหตุผลง่ายๆ กัน!',
  aptitude: 'ข้อนี้เหมือนเกมนักสืบหาตัวช่วย มาค่อยๆ สังเกตรูปแบบทีละอันกันเลย!',
};

const GRADE1_MEMORY_TIP: Record<SubjectKey, string> = {
  math: 'จำง่ายๆ: ค่อยๆ วาดรูปหรือเขียนตัวเลขทีละบรรทัด แล้วลองเช็กซ้ำ 1 รอบ รับรองไม่ผิด!',
  science: 'จำง่ายๆ: นึกถึงสิ่งที่เคยเห็นในชีวิตจริง เช่น แดด น้ำ ต้นไม้ แล้วจะเดาเหตุผลถูกเลย!',
  english: 'จำง่ายๆ: ลองอ่านออกเสียงประโยคช้าๆ แล้วดูว่าพูดถึง “กี่คน” และ “ตอนไหน” นะ!',
  thai: 'จำง่ายๆ: อ่านออกเสียงทีละคำช้าๆ หูของเราจะช่วยบอกได้เลยว่าคำไหนใช่!',
  social: 'จำง่ายๆ: คิดถึงสิ่งที่ถูกต้อง ยุติธรรม และเป็นประโยชน์ต่อส่วนรวมไว้ก่อนเสมอ!',
  aptitude: 'จำง่ายๆ: มองหาว่า “มันเปลี่ยนไปทีละเท่าไร” หรือ “คู่ไหนเหมือนกัน” แค่นี้ก็ไขปริศนาได้แล้ว!',
};

function simplifyForGrade1(text: string): string {
  let simplified = text;
  for (const [pattern, replacement] of GRADE1_JARGON_REPLACEMENTS) {
    simplified = simplified.replace(pattern, replacement);
  }
  return simplified.trim();
}

export function formatGrade1Explanation(input: ExplanationFormatInput): FormattedGrade1 {
  const storyIntro = input.subject
    ? GRADE1_STORY_INTRO[input.subject]
    : 'มาค่อยๆ ดูข้อนี้ไปด้วยกันแบบง่ายๆ นะ ไม่ยากเลย!';

  const questionTranslation = buildQuestionTranslationPack({
    question: input.question,
    choices: input.choices,
    correctIndex: input.correctIndex,
    subject: input.subject,
  });
  const correctChoiceTranslated = questionTranslation.choiceTranslations.find((c) => c.isCorrect);
  const answerTranslationTh = correctChoiceTranslated
    ? `${correctChoiceTranslated.label}. ${correctChoiceTranslated.translationTh}`
    : null;

  const rawClauses = splitExplanationIntoClauses(input.explanation.trim());
  const easyBullets: string[] = [];
  const easySteps: FormattedGrade1Step[] = [];

  if (input.hint && input.hint.trim().length > 0) {
    const hintText = `ดูตรงนี้ก่อนนะ: ${simplifyForGrade1(input.hint.trim())}`;
    easyBullets.push(hintText);
    easySteps.push({
      stepNumber: easySteps.length + 1,
      text: hintText,
      translation: translateStepToThai({
        stepText: input.hint.trim(),
        stepIndex: 0,
        subject: input.subject,
        isFinalStep: false,
      }),
    });
  }

  const starters = ['1) เริ่มจากดูว่า ', '2) ต่อไปคือ ', '3) แล้วเราก็จะเห็นว่า ', '4) สรุปง่ายๆ คือ '];
  rawClauses.slice(0, 4).forEach((clause, idx) => {
    const stripped = clause.replace(/^(?:ขั้นที่\s*\d+\s*[:.]?\s*|\d+[.)]\s*)/, '').trim();
    const clean = simplifyForGrade1(stripped);
    if (!clean) return;
    const prefix = starters[Math.min(idx, starters.length - 1)];
    // Avoid double-leading connectors if the clause already starts with "ก็เลย..."
    const bulletText = /^(ก็เลย|เริ่มจาก|สรุป)/.test(clean)
      ? `${idx + 1}) ${clean}`
      : `${prefix}${clean}`;
    easyBullets.push(bulletText);
    easySteps.push({
      stepNumber: easySteps.length + 1,
      text: bulletText,
      translation: translateStepToThai({
        stepText: stripped || clean,
        stepIndex: easySteps.length,
        subject: input.subject,
        isFinalStep: idx === rawClauses.slice(0, 4).length - 1,
      }),
    });
  });

  if (easySteps.length === 0) {
    const fallback = 'ค่อยๆ อ่านโจทย์อีกรอบแล้วเทียบกับคำตอบด้านล่างได้เลยนะ!';
    easyBullets.push(fallback);
    easySteps.push({
      stepNumber: 1,
      text: fallback,
      translation: translateStepToThai({
        stepText: fallback,
        stepIndex: 0,
        subject: input.subject,
        isFinalStep: true,
      }),
    });
  }

  const answerText = resolveCorrectAnswerText(input);
  const answerBox = answerText ? `คำตอบที่ใช่เลยคือ ${answerText}` : null;
  const memoryTip = input.subject
    ? GRADE1_MEMORY_TIP[input.subject]
    : 'จำง่ายๆ: ค่อยๆ อ่านทีละนิด ไม่ต้องรีบ แล้วลองอธิบายให้เพื่อนหรือคุณพ่อคุณแม่ฟังดูนะ!';

  return {
    storyIntro,
    easyBullets,
    easySteps,
    answerBox,
    answerTranslationTh,
    memoryTip,
    questionTranslation,
  };
}
