import {
  DIFFICULTY_ORDER,
  Difficulty,
  MAX_QUESTION_BANK_CAPACITY,
  Question,
  SUBJECT_MAP,
  SubjectKey,
  normalizeDifficulty,
} from '../types/exam';

export interface ExpansionTemplateSpec {
  id: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  hasSvg: boolean;
  description: string;
}

export const EXPANSION_TEMPLATES: ExpansionTemplateSpec[] = [
  {
    id: 'TPL-MAT-BAR',
    subject: 'math',
    topic: 'อัตราส่วนและบาร์โมเดล',
    subtopic: 'Singapore Math Bar Model',
    difficulty: 'ADVANCED',
    hasSvg: true,
    description: 'โจทย์บาร์โมเดลอัตราส่วน 2 ปริมาณ พร้อมแผนภาพ SVG อัตโนมัติ',
  },
  {
    id: 'TPL-MAT-RECT',
    subject: 'math',
    topic: 'เรขาคณิตและพื้นที่',
    subtopic: 'พื้นที่แรเงาและรอบรูป',
    difficulty: 'HARD',
    hasSvg: true,
    description: 'โจทย์พื้นที่สามเหลี่ยมแรเงาในสี่เหลี่ยมผืนผ้า พร้อมแผนภาพ SVG',
  },
  {
    id: 'TPL-SCI-OHM',
    subject: 'science',
    topic: 'ไฟฟ้าและวงจรไฟฟ้า',
    subtopic: 'ความสัมพันธ์ V = I × R',
    difficulty: 'HARD',
    hasSvg: true,
    description: 'โจทย์วงจรไฟฟ้าและกำลังไฟฟ้า พร้อมแผนภาพวงจร SVG',
  },
  {
    id: 'TPL-ENG-TIME',
    subject: 'english',
    topic: 'Reading & Notice Analysis',
    subtopic: 'Schedule & Ticket Comprehension',
    difficulty: 'NORMAL',
    hasSvg: true,
    description: 'โจทย์อ่านป้ายประกาศและคำนวณค่าเข้าชม พร้อมการ์ดภาพจำลอง',
  },
  {
    id: 'TPL-THA-PROVERB',
    subject: 'thai',
    topic: 'การอ่านวิเคราะห์และหลักภาษา',
    subtopic: 'การตีความข้อความสั้น',
    difficulty: 'ADVANCED',
    hasSvg: true,
    description: 'โจทย์วิเคราะห์ประเด็นสำคัญจากย่อหน้า พร้อมกรอบบทอ่าน',
  },
  {
    id: 'TPL-SOC-ECON',
    subject: 'social',
    topic: 'เศรษฐศาสตร์และการออม',
    subtopic: 'การวางแผนรายรับ-รายจ่าย',
    difficulty: 'NORMAL',
    hasSvg: true,
    description: 'โจทย์วิเคราะห์ตารางงบประมาณและการออม พร้อมตารางข้อมูล',
  },
  {
    id: 'TPL-APT-MATRIX',
    subject: 'aptitude',
    topic: 'เหตุผลเชิงตัวเลข (Numerical Reasoning)',
    subtopic: 'ตารางความสัมพันธ์ 3×3',
    difficulty: 'HARD',
    hasSvg: true,
    description: 'โจทย์เมทริกซ์ตัวเลข 3×3 พร้อมแผนภาพตาราง SVG',
  },
  {
    id: 'TPL-APT-ROT',
    subject: 'aptitude',
    topic: 'แบบรูปภาพ (Visual Patterns)',
    subtopic: 'การหมุนทิศทางเป็นลำดับ',
    difficulty: 'EXPERT',
    hasSvg: true,
    description: 'โจทย์ลำดับการหมุนลูกศร 45°/90°/135° พร้อมแผนภาพ SVG',
  },
];

export interface BatchGenerationResult {
  generated: Question[];
  skippedDuplicates: number;
  capacityReached: boolean;
}

function normalizeTextKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function placeChoicesDeterministically(
  correct: string,
  distractors: [string, string, string],
  targetIndex: 0 | 1 | 2 | 3
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } {
  const unique = Array.from(new Set([correct, ...distractors]));
  let pad = 1;
  while (unique.length < 4) {
    unique.push(`${correct} (${pad++})`);
  }
  const wrong3 = unique.slice(1, 4);
  const out = [...wrong3];
  out.splice(targetIndex, 0, unique[0]);
  return {
    choices: [out[0], out[1], out[2], out[3]],
    correctIndex: targetIndex,
  };
}

/**
 * Deterministic parameterized template generator supporting expansion up to 50,000 questions.
 * Never auto-generates 50,000 items at once; operates strictly in user-triggered batches
 * with duplicate detection and pending_review staging workflow.
 */
export function generateValidatedQuestionBatch(params: {
  existingQuestions: Question[];
  pendingQuestions: Question[];
  subject: SubjectKey | 'all';
  difficulty: Difficulty | 'all';
  batchSize: number;
  seedOffset?: number;
}): BatchGenerationResult {
  const { existingQuestions, pendingQuestions, subject, difficulty } = params;
  const totalCurrent = existingQuestions.length + pendingQuestions.length;
  const remainingCapacity = Math.max(0, MAX_QUESTION_BANK_CAPACITY - totalCurrent);
  const targetBatch = Math.min(Math.max(1, Math.min(500, params.batchSize)), remainingCapacity);

  if (targetBatch <= 0) {
    return { generated: [], skippedDuplicates: 0, capacityReached: true };
  }

  const seenIds = new Set<string>([
    ...existingQuestions.map((q) => q.id),
    ...pendingQuestions.map((q) => q.id),
  ]);
  const seenCodes = new Set<string>([
    ...existingQuestions.map((q) => q.code),
    ...pendingQuestions.map((q) => q.code),
  ]);
  const seenTexts = new Set<string>([
    ...existingQuestions.map((q) => normalizeTextKey(q.question)),
    ...pendingQuestions.map((q) => normalizeTextKey(q.question)),
  ]);

  const subjectKeys: SubjectKey[] =
    subject === 'all'
      ? ['math', 'science', 'english', 'thai', 'social', 'aptitude']
      : [subject];

  const generated: Question[] = [];
  let skippedDuplicates = 0;
  let seq = (params.seedOffset ?? totalCurrent) + 1;
  let attempts = 0;
  const maxAttempts = targetBatch * 6;
  const nowIso = new Date().toISOString();

  while (generated.length < targetBatch && attempts < maxAttempts) {
    attempts += 1;
    const subj = subjectKeys[(seq + attempts) % subjectKeys.length];
    const diff: Difficulty =
      difficulty === 'all'
        ? DIFFICULTY_ORDER[(seq + generated.length) % DIFFICULTY_ORDER.length]
        : difficulty;
    const targetChoiceIdx = ((seq + generated.length) % 4) as 0 | 1 | 2 | 3;

    const built = synthesizeOneFromTemplate(subj, diff, seq, targetChoiceIdx, nowIso);
    seq += 1;

    const textKey = normalizeTextKey(built.question);
    if (seenIds.has(built.id) || seenCodes.has(built.code) || seenTexts.has(textKey)) {
      skippedDuplicates += 1;
      continue;
    }

    // Strict choice uniqueness validation
    if (new Set(built.choices.map((c) => c.trim())).size !== 4) {
      skippedDuplicates += 1;
      continue;
    }

    seenIds.add(built.id);
    seenCodes.add(built.code);
    seenTexts.add(textKey);
    generated.push(built);
  }

  return {
    generated,
    skippedDuplicates,
    capacityReached: totalCurrent + generated.length >= MAX_QUESTION_BANK_CAPACITY,
  };
}

function synthesizeOneFromTemplate(
  subject: SubjectKey,
  difficulty: Difficulty,
  seq: number,
  targetIndex: 0 | 1 | 2 | 3,
  createdAt: string
): Question {
  const short = SUBJECT_MAP[subject].shortCode;
  const numTag = String(seq).padStart(5, '0');
  const id = `q-exp-${short.toLowerCase()}-${numTag}`;
  const code = `M1-${short}-E${numTag}`;

  if (subject === 'math') {
    const useBar = seq % 2 === 0;
    if (useBar) {
      const uA = 2 + (seq % 4);
      const uB = uA + 1 + ((seq >> 2) % 4);
      const unitVal = 11 + ((seq * 7) % 43);
      const valA = uA * unitVal;
      const total = (uA + uB) * unitVal;
      const { choices, correctIndex } = placeChoicesDeterministically(
        `${total} ชิ้น`,
        [`${uB * unitVal} ชิ้น`, `${total + unitVal} ชิ้น`, `${total - unitVal} ชิ้น`],
        targetIndex
      );
      return {
        id,
        code,
        subject: 'math',
        topic: 'อัตราส่วนและบาร์โมเดล',
        subtopic: 'Singapore Math Bar Model (Template)',
        difficulty,
        question: `[ชุดขยาย #${seq}] กล่อง A และกล่อง B มีชิ้นส่วนในอัตราส่วน ${uA} : ${uB} หากกล่อง A มี ${valA} ชิ้น ทั้งสองกล่องมีชิ้นส่วนรวมกันกี่ชิ้น`,
        choices,
        correctIndex,
        explanation: `1 ส่วน = ${valA} ÷ ${uA} = ${unitVal} ชิ้น รวมทั้งหมด ${uA + uB} ส่วน = ${uA + uB} × ${unitVal} = ${total} ชิ้น`,
        hint: 'หาค่า 1 ส่วนจากข้อมูลของกล่อง A แล้วคูณด้วยจำนวนส่วนรวม',
        recommendedSeconds: 70,
        active: false,
        reviewStatus: 'pending_review',
        sourceTag: 'V3_EXPANSION_ENGINE',
        templateId: 'TPL-MAT-BAR',
        createdAt,
        illustration_type: 'bar_model',
        illustration_data: {
          title: `อัตราส่วน กล่อง A : กล่อง B = ${uA} : ${uB}`,
          bars: [
            { label: 'กล่อง A', units: uA, note: `${valA} ชิ้น` },
            { label: 'กล่อง B', units: uB, note: '?' },
          ],
          totalLabel: 'รวมทั้งหมด = ?',
        },
      };
    }

    const w = 12 + ((seq * 3) % 28);
    const h = 8 + ((seq * 5) % 18);
    const evenW = w % 2 === 0 ? w : w + 1;
    const area = (evenW * h) / 2;
    const { choices, correctIndex } = placeChoicesDeterministically(
      `${area} ตร.ซม.`,
      [`${evenW * h} ตร.ซม.`, `${area + h} ตร.ซม.`, `${Math.max(2, area - h)} ตร.ซม.`],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'math',
      topic: 'เรขาคณิตและพื้นที่',
      subtopic: 'พื้นที่แรเงาในรูปสี่เหลี่ยม (Template)',
      difficulty,
      question: `[ชุดขยาย #${seq}] รูปสี่เหลี่ยมผืนผ้ายาว ${evenW} ซม. กว้าง ${h} ซม. มีสามเหลี่ยมแรเงาฐานติดด้านยาวและจุดยอดแตะขอบตรงข้าม พื้นที่แรเงากี่ตารางเซนติเมตร`,
      choices,
      correctIndex,
      explanation: `พื้นที่สามเหลี่ยม = 1/2 × ${evenW} × ${h} = ${area} ตร.ซม.`,
      hint: 'พื้นที่สามเหลี่ยมที่มีฐานและสูงเท่าสี่เหลี่ยมผืนผ้าจะมีค่าเป็นครึ่งหนึ่งเสมอ',
      recommendedSeconds: 65,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-MAT-RECT',
      createdAt,
      illustration_type: 'geometry',
      illustration_data: { shape: 'rectangle', width: `${evenW} ซม.`, height: `${h} ซม.`, shadedTriangle: true },
    };
  }

  if (subject === 'science') {
    const r = 2 + (seq % 9);
    const i = 1 + ((seq >> 1) % 6);
    const v = r * i;
    const { choices, correctIndex } = placeChoicesDeterministically(
      `${v} โวลต์ (V)`,
      [`${v + r} โวลต์ (V)`, `${Math.max(1, v - i)} โวลต์ (V)`, `${r + i} โวลต์ (V)`],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'science',
      topic: 'ไฟฟ้าและวงจรไฟฟ้า',
      subtopic: 'กฎของโอห์มและการวิเคราะห์วงจร',
      difficulty,
      question: `[ชุดขยาย #${seq}] วงจรไฟฟ้าอนุกรมมีตัวต้านทานรวม ${r} โอห์ม และมีกระแสไฟฟ้าไหลผ่าน ${i} แอมแปร์ แหล่งกำเนิดไฟฟ้ามีความต่างศักย์กี่โวลต์`,
      choices,
      correctIndex,
      explanation: `จากกฎของโอห์ม V = I × R = ${i} × ${r} = ${v} โวลต์`,
      hint: 'ใช้ความสัมพันธ์ V = I × R',
      recommendedSeconds: 60,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-SCI-OHM',
      createdAt,
      illustration_type: 'circuit',
      illustration_data: {
        mode: 'series',
        title: `วงจรอนุกรม (R = ${r} Ω, I = ${i} A)`,
        voltage: 'V = ?',
        note: 'หาความต่างศักย์ของแหล่งกำเนิด',
      },
    };
  }

  if (subject === 'english') {
    const adultPrice = 60 + (seq % 8) * 15;
    const childPrice = adultPrice / 2;
    const adults = 1 + (seq % 3);
    const children = 1 + ((seq >> 1) % 3);
    const total = adults * adultPrice + children * childPrice;
    const { choices, correctIndex } = placeChoicesDeterministically(
      `${total} Baht`,
      [`${total + childPrice} Baht`, `${total - childPrice} Baht`, `${(adults + children) * adultPrice} Baht`],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'english',
      topic: 'Reading & Notice Analysis',
      subtopic: 'Ticket Price Calculation',
      difficulty,
      question: `[Set #${seq}] Read the museum notice. How much must ${adults} adult(s) and ${children} child(ren) pay in total?`,
      choices,
      correctIndex,
      explanation: `Total = (${adults} × ${adultPrice}) + (${children} × ${childPrice}) = ${adults * adultPrice} + ${children * childPrice} = ${total} Baht.`,
      hint: 'Multiply adult and child ticket prices separately, then add them together.',
      recommendedSeconds: 55,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-ENG-TIME',
      createdAt,
      illustration_type: 'english_scene',
      illustration_data: {
        title: `SCIENCE DISCOVERY HALL #${seq}`,
        lines: [
          `Adult Ticket: ${adultPrice} Baht`,
          `Child Ticket: ${childPrice} Baht`,
          'Open Daily: 09:00 – 17:00',
        ],
        footer: 'Please keep your receipt at the entrance.',
      },
    };
  }

  if (subject === 'thai') {
    const hours = 6 + (seq % 4);
    const minutes = 20 + (seq % 4) * 10;
    const { choices, correctIndex } = placeChoicesDeterministically(
      'การฝึกอ่านและทบทวนสม่ำเสมอช่วยเสริมสร้างความจำระยะยาว',
      [
        'ควรอ่านหนังสือเฉพาะคืนก่อนวันสอบเท่านั้น',
        'การพักผ่อนไม่มีผลต่อประสิทธิภาพการเรียนรู้',
        'การจดสรุปทำให้เสียเวลาโดยไม่จำเป็น',
      ],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'thai',
      topic: 'การอ่านจับใจความสำคัญ',
      subtopic: 'การสรุปสาระสำคัญจากบทความสั้น',
      difficulty,
      question: `[ชุดขยาย #${seq}] จากข้อความในกรอบ ใจความสำคัญที่สุดที่ผู้เขียนต้องการสื่อคือข้อใด`,
      choices,
      correctIndex,
      explanation: 'ใจความสำคัญคือประโยคหลักที่ครอบคลุมเนื้อหาทั้งหมด ได้แก่ การทบทวนสม่ำเสมอควบคู่การพักผ่อนช่วยเสริมความจำระยะยาว',
      hint: 'แยกประโยคใจความหลักออกจากรายละเอียดปลีกย่อย',
      recommendedSeconds: 50,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-THA-PROVERB',
      createdAt,
      illustration_type: 'thai_reading',
      illustration_data: {
        title: `บทอ่านสั้นชุดที่ ${seq} : วินัยการเรียนรู้`,
        passage: `นักเรียนที่แบ่งเวลาทบทวนบทเรียนวันละ ${minutes} นาทีอย่างต่อเนื่อง และนอนหลับให้เพียงพอ ${hours}–9 ชั่วโมงต่อคืน จะสามารถเชื่อมโยงความรู้เดิมกับความรู้ใหม่ได้อย่างแม่นยำกว่าการท่องจำเร่งด่วนก่อนสอบ`,
        note: 'พิจารณาประเด็นหลักของย่อหน้า',
      },
    };
  }

  if (subject === 'social') {
    const income = 400 + (seq % 12) * 50;
    const expense = Math.round(income * 0.65);
    const save = income - expense;
    const { choices, correctIndex } = placeChoicesDeterministically(
      `${save} บาท`,
      [`${save + 25} บาท`, `${Math.max(10, save - 25)} บาท`, `${expense} บาท`],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'social',
      topic: 'เศรษฐศาสตร์และการออม',
      subtopic: 'การวิเคราะห์บัญชีรายรับ-รายจ่าย',
      difficulty,
      question: `[ชุดขยาย #${seq}] จากตารางบัญชีรายสัปดาห์ของนักเรียนที่มีรายรับ ${income} บาท และรายจ่ายจำเป็น ${expense} บาท จะมีเงินออมคงเหลือสัปดาห์ละกี่บาท`,
      choices,
      correctIndex,
      explanation: `เงินออม = รายรับ − รายจ่าย = ${income} − ${expense} = ${save} บาท`,
      hint: 'นำรายรับรวมลบด้วยรายจ่ายทั้งหมด',
      recommendedSeconds: 50,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-SOC-ECON',
      createdAt,
      illustration_type: 'chart_table',
      illustration_data: {
        title: `สรุปรายรับ-รายจ่ายประจำสัปดาห์ (#${seq})`,
        headers: ['รายการ', 'จำนวนเงิน (บาท)'],
        rows: [
          ['รายรับรวม', String(income)],
          ['ค่าอาหารและเดินทาง', String(expense)],
          ['เงินออมคงเหลือ', '?'],
        ],
      },
    };
  }

  // Aptitude template (Matrix or Rotation)
  if (seq % 2 === 0) {
    const a1 = 2 + (seq % 5);
    const b1 = 3 + ((seq >> 1) % 5);
    const k = 1 + (seq % 6);
    const a2 = a1 + 2;
    const b2 = b1 + 1;
    const a3 = a1 + 3;
    const b3 = b1 + 2;
    const ans = a3 * b3 + k;
    const { choices, correctIndex } = placeChoicesDeterministically(
      `${ans}`,
      [`${ans + 3}`, `${Math.max(1, ans - 2)}`, `${ans + 6}`],
      targetIndex
    );
    return {
      id,
      code,
      subject: 'aptitude',
      topic: 'เหตุผลเชิงตัวเลข (Numerical Reasoning)',
      subtopic: 'ตารางความสัมพันธ์ 3×3 (Template)',
      difficulty,
      question: `[ชุดขยาย #${seq}] จากตารางความสัมพันธ์ตัวเลข 3×3 ในแผนภาพ ค่าของจำนวนที่แทนเครื่องหมาย ? คือข้อใด`,
      choices,
      correctIndex,
      explanation: `กฎแต่ละแถวคือ (ช่องที่ 1 × ช่องที่ 2) + ${k} ดังนั้น ? = (${a3} × ${b3}) + ${k} = ${ans}`,
      hint: 'ลองคูณตัวเลขสองช่องแรกในแต่ละแถวแล้วเทียบกับช่องที่สาม',
      recommendedSeconds: 60,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: 'V3_EXPANSION_ENGINE',
      templateId: 'TPL-APT-MATRIX',
      createdAt,
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'number_matrix',
        title: `ตารางความสัมพันธ์ตัวเลข 3×3 (#${seq})`,
        rows: [
          [String(a1), String(b1), String(a1 * b1 + k)],
          [String(a2), String(b2), String(a2 * b2 + k)],
          [String(a3), String(b3), '?'],
        ],
      },
    };
  }

  const startDeg = ((seq % 8) * 45) % 360;
  const stepDeg = seq % 3 === 0 ? 135 : 90;
  const angles = [0, 1, 2].map((i) => (startDeg + i * stepDeg) % 360);
  const nextDeg = (startDeg + 3 * stepDeg) % 360;
  const degLabel = (d: number) => `${d}°`;
  const { choices, correctIndex } = placeChoicesDeterministically(
    degLabel(nextDeg),
    [degLabel((nextDeg + 90) % 360), degLabel((nextDeg + 180) % 360), degLabel((nextDeg + 270) % 360)],
    targetIndex
  );
  return {
    id,
    code,
    subject: 'aptitude',
    topic: 'แบบรูปภาพ (Visual Patterns)',
    subtopic: 'การหมุนทิศทางเป็นลำดับ (Template)',
    difficulty,
    question: `[ชุดขยาย #${seq}] จากแผนภาพลำดับการหมุนลูกศรภาพที่ 1 → 2 → 3 มุมของลูกศรในภาพที่ 4 (?) คือข้อใด (วัดตามเข็มนาฬิกาจากทิศเหนือ 0°)`,
    choices,
    correctIndex,
    explanation: `ลูกศรหมุนตามเข็มนาฬิกาทีละ ${stepDeg}° (${angles.join('° → ')}°) ดังนั้นภาพที่ 4 อยู่ที่ ${nextDeg}°`,
    hint: 'วัดมุมเพิ่มระหว่างภาพที่ 1 กับภาพที่ 2 แล้วบวกเพิ่มเท่าเดิมจากภาพที่ 3',
    recommendedSeconds: 55,
    active: false,
    reviewStatus: 'pending_review',
    sourceTag: 'V3_EXPANSION_ENGINE',
    templateId: 'TPL-APT-ROT',
    createdAt,
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'rotation_sequence',
      title: `ลำดับการหมุนลูกศร (#${seq})`,
      angles,
    },
  };
}

/**
 * Validates and parses user-imported JSON questions (e.g., legally obtained O-NET or past exams).
 * Never fabricates or bundles copyrighted content; routes all valid imports into pending_review.
 */
export function parseAndValidateImportedQuestions(
  rawJson: string,
  sourceLabel: string,
  existingQuestions: Question[],
  pendingQuestions: Question[]
): { imported: Question[]; rejectedCount: number; errors: string[] } {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { imported: [], rejectedCount: 0, errors: ['รูปแบบ JSON ไม่ถูกต้อง กรุณาตรวจสอบเครื่องหมายและโครงสร้าง'] };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : null;

  if (!list) {
    return { imported: [], rejectedCount: 0, errors: ['ไฟล์ต้องเป็น Array ของข้อสอบ หรือ Object ที่มีฟิลด์ questions[]'] };
  }

  const seenTexts = new Set<string>([
    ...existingQuestions.map((q) => normalizeTextKey(q.question)),
    ...pendingQuestions.map((q) => normalizeTextKey(q.question)),
  ]);
  const validSubjects = new Set<SubjectKey>(['math', 'science', 'english', 'thai', 'social', 'aptitude']);
  const imported: Question[] = [];
  let rejectedCount = 0;
  const nowIso = new Date().toISOString();

  list.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      rejectedCount += 1;
      return;
    }
    const r = raw as Record<string, unknown>;
    const subj = String(r.subject ?? '').toLowerCase() as SubjectKey;
    const qText = String(r.question ?? '').trim();
    const choices = Array.isArray(r.choices) ? r.choices.map((c) => String(c).trim()) : [];
    const correctIndex = Number(r.correctIndex);
    const explanation = String(r.explanation ?? '').trim();

    if (
      !validSubjects.has(subj) ||
      qText.length < 6 ||
      choices.length !== 4 ||
      new Set(choices).size !== 4 ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex > 3 ||
      explanation.length < 4
    ) {
      rejectedCount += 1;
      errors.push(`รายการที่ ${idx + 1}: ข้อมูลไม่ครบถ้วนหรือตัวเลือกซ้ำกัน`);
      return;
    }

    const normText = normalizeTextKey(qText);
    if (seenTexts.has(normText)) {
      rejectedCount += 1;
      errors.push(`รายการที่ ${idx + 1}: โจทย์ซ้ำกับที่มีอยู่แล้วในคลัง`);
      return;
    }

    seenTexts.add(normText);
    const stamp = `${Date.now().toString(36)}-${idx + 1}`;
    const short = SUBJECT_MAP[subj].shortCode;
    imported.push({
      id: `q-imp-${short.toLowerCase()}-${stamp}`,
      code: `M1-${short}-IMP${idx + 1}`,
      subject: subj,
      topic: String(r.topic ?? 'ข้อสอบนำเข้า').trim() || 'ข้อสอบนำเข้า',
      subtopic: String(r.subtopic ?? sourceLabel).trim() || sourceLabel,
      difficulty: normalizeDifficulty(String(r.difficulty ?? 'NORMAL')),
      question: qText,
      choices: [choices[0], choices[1], choices[2], choices[3]],
      correctIndex: correctIndex as 0 | 1 | 2 | 3,
      explanation,
      hint: String(r.hint ?? 'วิเคราะห์โจทย์และตัดตัวเลือกที่ไม่สมเหตุสมผล').trim(),
      recommendedSeconds: Number(r.recommendedSeconds) || SUBJECT_MAP[subj].targetSeconds,
      active: false,
      reviewStatus: 'pending_review',
      sourceTag: sourceLabel,
      createdAt: nowIso,
      illustration_type: 'none',
    });
  });

  return { imported, rejectedCount, errors: errors.slice(0, 10) };
}
