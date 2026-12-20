import {
  DIFFICULTY_ORDER,
  DIFFICULTY_QUOTA_PER_SUBJECT,
  SUBJECTS,
} from '../../src/types/exam.ts';
import type {
  Difficulty,
  IllustrationType,
  Question,
  SubjectKey,
} from '../../src/types/exam.ts';
import { MATH_AND_SCIENCE_QUESTIONS } from './questionsMathScience.ts';
import type { LegacySeedQuestion } from './questionsMathScience.ts';
import { ENG_THAI_SOCIAL_QUESTIONS } from './questionsEngThaiSocial.ts';
import { buildSubject100 } from './questionBuilderUtils.ts';
import { buildV21Math80 } from './v21Math80.ts';
import { buildV21Science80 } from './v21Science80.ts';
import { buildV21English80 } from './v21English80.ts';
import { buildV21Thai80 } from './v21Thai80.ts';
import { buildV21Social80 } from './v21Social80.ts';
import { buildV30Aptitude100 } from './v30Aptitude100.ts';

// Verified subtopic enrichment for preserved legacy questions (001..020)
const LEGACY_SUBTOPICS: Record<string, string> = {
  'q-mat-003': 'การบวกและการหารเศษส่วน',
  'q-mat-006': 'การแก้สมการเชิงเส้นและการแทนค่า',
  'q-mat-012': 'การหาค่าเฉลี่ยเลขคณิตและผลรวมข้อมูล',
  'q-mat-013': 'สมการโจทย์ปัญหาอายุ',
  'q-sci-004': 'การแยกสารผสมด้วยสมบัติทางกายภาพ',
  'q-sci-009': 'ประเภทหินและซากดึกดำบรรพ์',
  'q-sci-020': 'การออกแบบการทดลองและตัวแปร',
  'q-eng-015': 'Notice & Entry Condition Reading',
  'q-tha-015': 'การจับใจความสำคัญ',
  'q-soc-015': 'การสถาปนากรุงธนบุรี',
};

// Semantically validated SVG illustrations for preserved legacy questions (001..020)
// Unrelated legacy diagrams (q-mat-003, q-mat-006, q-mat-013, q-sci-004, q-sci-009) were removed in V3.0.5.
const LEGACY_ILLUSTRATIONS: Record<
  string,
  { type: IllustrationType; data: Record<string, unknown>; subtopic?: string }
> = {
  'q-mat-012': {
    type: 'chart_table',
    subtopic: 'การหาค่าเฉลี่ยเลขคณิตและผลรวมข้อมูล',
    data: {
      title: 'สรุปข้อมูลคะแนนสอบเฉลี่ยของนักเรียน',
      headers: ['สถานการณ์', 'จำนวนนักเรียน (คน)', 'คะแนนเฉลี่ย (คะแนน)'],
      rows: [
        ['เดิม (ก่อนเพิ่ม)', '9', '74'],
        ['หลังเพิ่มนักเรียนคนที่ 10', '10', '76'],
        ['คะแนนนักเรียนคนที่ 10', '1', '?'],
      ],
    },
  },
  'q-sci-020': {
    type: 'science_experiment',
    subtopic: 'การออกแบบการทดลองและตัวแปร',
    data: {
      title: 'การทดลองปลูกถั่วเขียวรับแสงแดด',
      leftLabel: 'กระถาง A',
      leftDetail: 'วางกลางแดด',
      rightLabel: 'กระถาง B',
      rightDetail: 'วางในกล่องทึบ',
      note: 'รดน้ำเท่ากัน ใช้ดินชนิดเดียวกัน — ระบุตัวแปรต้นของการทดลอง',
    },
  },
  'q-eng-015': {
    type: 'english_scene',
    subtopic: 'Notice & Entry Condition Reading',
    data: {
      title: 'CITY SCIENCE MUSEUM',
      lines: [
        'Open: Tue – Sun (09:00 – 17:00)',
        'Closed on Mondays',
        'Free entry: Students under 13 with school ID',
      ],
      footer: 'Please check opening hours and ID requirements before visiting.',
    },
  },
  'q-tha-015': {
    type: 'thai_reading',
    subtopic: 'การจับใจความสำคัญ',
    data: {
      title: 'บทความสั้น : การพักผ่อนกับสมอง',
      passage:
        'การนอนหลับอย่างเพียงพอวันละ 8–9 ชั่วโมงช่วยให้สมองจัดระเบียบความจำได้ดีขึ้น ลดความเครียด และทำให้เด็กวัยเรียนมีสมาธิในห้องเรียนมากขึ้น',
      note: 'พิจารณาใจความสำคัญของข้อความ',
    },
  },
  'q-soc-015': {
    type: 'map_timeline',
    subtopic: 'การสถาปนากรุงธนบุรี',
    data: {
      title: 'ช่วงเปลี่ยนผ่านราชธานีไทย (กรุงศรีอยุธยา → กรุงธนบุรี → รัตนโกสินทร์)',
      events: [
        { year: 'พ.ศ. 1893', label: 'สถาปนาอยุธยา' },
        { year: 'พ.ศ. ?', label: 'สถาปนากรุงธนบุรี' },
        { year: '15 ปี', label: 'สมัยกรุงธนบุรี' },
        { year: 'พ.ศ. 2325', label: 'สถาปนารัตนโกสินทร์' },
      ],
    },
  },
};

/**
 * Enriches the 20 preserved legacy questions for one subject without altering
 * their IDs, codes, question texts, choices, or verified correctIndex.
 * Assigns an exact 5-tier difficulty distribution of:
 *   4 BASIC, 5 NORMAL, 5 ADVANCED, 4 HARD, 2 EXPERT (total 20)
 * so that combined with 80 new questions (6B, 10N, 20A, 26H, 18E), each
 * subject hits EXACTLY 10 BASIC, 15 NORMAL, 25 ADVANCED, 30 HARD, 20 EXPERT.
 */
function enrichPreserved20(legacyList: LegacySeedQuestion[]): Question[] {
  const rankMap: Record<string, number> = {
    easy: 0,
    BASIC: 0,
    medium: 1,
    NORMAL: 1,
    ADVANCED: 1,
    hard: 2,
    HARD: 2,
    EXPERT: 2,
  };

  // Sort indices by original difficulty ascending so easier legacy items get BASIC/NORMAL
  // and harder legacy items get HARD/EXPERT deterministically.
  const indexed = legacyList.map((q, idx) => ({ q, idx }));
  indexed.sort(
    (a, b) => (rankMap[a.q.difficulty] ?? 1) - (rankMap[b.q.difficulty] ?? 1) || a.idx - b.idx
  );

  const targetDiffs: Difficulty[] = [
    ...Array<Difficulty>(4).fill('BASIC'),
    ...Array<Difficulty>(5).fill('NORMAL'),
    ...Array<Difficulty>(5).fill('ADVANCED'),
    ...Array<Difficulty>(4).fill('HARD'),
    ...Array<Difficulty>(2).fill('EXPERT'),
  ];

  const assignedByIdx = new Map<number, Difficulty>();
  indexed.forEach((entry, sortedPos) => {
    assignedByIdx.set(entry.idx, targetDiffs[sortedPos] ?? 'NORMAL');
  });

  return legacyList.map((q, idx) => {
    const fixedQ =
      q.id === 'q-tha-012'
        ? {
            ...q,
            correctIndex: 2 as const,
            explanation:
              'คำว่า "สระ" ใน "สระผม" และ "สระน้ำ" เขียนรูปเหมือนกัน และออกเสียงว่า "สะ" เหมือนกัน แต่ความหมายต่างกัน จึงเป็นคำพ้องทั้งรูปและเสียง',
          }
        : q;

    const enrich = LEGACY_ILLUSTRATIONS[fixedQ.id];
    return {
      ...fixedQ,
      subtopic: enrich?.subtopic ?? LEGACY_SUBTOPICS[fixedQ.id] ?? fixedQ.topic,
      difficulty: assignedByIdx.get(idx) ?? 'NORMAL',
      illustration_type: enrich?.type ?? 'none',
      illustration_data: enrich?.data,
    };
  });
}

const legacyAll: LegacySeedQuestion[] = [
  ...MATH_AND_SCIENCE_QUESTIONS,
  ...ENG_THAI_SOCIAL_QUESTIONS,
];

const preservedMath = enrichPreserved20(legacyAll.filter((q) => q.subject === 'math'));
const preservedScience = enrichPreserved20(legacyAll.filter((q) => q.subject === 'science'));
const preservedEnglish = enrichPreserved20(legacyAll.filter((q) => q.subject === 'english'));
const preservedThai = enrichPreserved20(legacyAll.filter((q) => q.subject === 'thai'));
const preservedSocial = enrichPreserved20(legacyAll.filter((q) => q.subject === 'social'));

export const INITIAL_QUESTIONS_600: Question[] = [
  ...buildSubject100('math', 'MAT', preservedMath, buildV21Math80()),
  ...buildSubject100('science', 'SCI', preservedScience, buildV21Science80()),
  ...buildSubject100('english', 'ENG', preservedEnglish, buildV21English80()),
  ...buildSubject100('thai', 'THA', preservedThai, buildV21Thai80()),
  ...buildSubject100('social', 'SOC', preservedSocial, buildV21Social80()),
  ...buildV30Aptitude100(),
];

// Backward-compatible export aliases for existing references
export const INITIAL_QUESTIONS_500: Question[] = INITIAL_QUESTIONS_600;
export const INITIAL_QUESTIONS_100: Question[] = INITIAL_QUESTIONS_600;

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
    if (q.illustration_type && q.illustration_type !== 'none' && q.illustration_data) {
      illustratedCount += 1;
    }

    if (seenIds.has(q.id)) duplicateIds.push(q.id);
    else seenIds.add(q.id);

    if (seenCodes.has(q.code)) duplicateCodes.push(q.code);
    else seenCodes.add(q.code);

    const normalizedText = (q.question || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (seenTexts.has(normalizedText)) duplicateQuestions.push(q.code || q.id);
    else seenTexts.add(normalizedText);

    const choicesValid =
      Array.isArray(q.choices) &&
      q.choices.length === 4 &&
      q.choices.every((c) => typeof c === 'string' && c.trim().length > 0) &&
      new Set(q.choices.map((c) => c.trim())).size === 4;
    const answerValid =
      typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3;
    const textValid =
      typeof q.question === 'string' &&
      q.question.trim().length > 5 &&
      typeof q.explanation === 'string' &&
      q.explanation.trim().length > 5;

    if (typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex <= 3) {
      answerDistribution[q.correctIndex] += 1;
    }

    if (!choicesValid || !answerValid || !textValid) {
      invalidIds.push(q.code || q.id);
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
