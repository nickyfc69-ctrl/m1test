import type { Difficulty, Question } from '../../src/types/exam.ts';
import { buildSubject100 } from './questionBuilderUtils.ts';
import type { CompactQuestionSeed } from './questionBuilderUtils.ts';

/**
 * 100 Unique Aptitude & Logical Reasoning Questions (Grade 6 -> Competitive Grade 7 / Special Classrooms)
 * Categories:
 *  - Numerical Reasoning (25)
 *  - Visual Patterns with SVG (20)
 *  - Spatial Reasoning with SVG (20)
 *  - Logical Deduction (20)
 *  - Applied Problem Solving (15)
 * Exact Quota: 10 BASIC, 15 NORMAL, 25 ADVANCED, 30 HARD, 20 EXPERT = 100
 * Exact Answer Balance: 25 A, 25 B, 25 C, 25 D (via buildSubject100)
 */
export function buildV30Aptitude100(): Question[] {
  const seeds: CompactQuestionSeed[] = [];

  // =========================================================================
  // 1. NUMERICAL REASONING (25 questions: 3B, 4N, 6A, 7H, 5E)
  // =========================================================================
  // 1a. Arithmetic & Second-Difference Sequences (8)
  const seqCases: Array<{
    diff: Difficulty;
    kind: 'step' | 'inc_diff' | 'alt' | 'mul_add';
    start: number;
    p1: number;
    p2: number;
  }> = [
    { diff: 'BASIC', kind: 'step', start: 7, p1: 6, p2: 0 },
    { diff: 'BASIC', kind: 'step', start: 13, p1: 9, p2: 0 },
    { diff: 'NORMAL', kind: 'inc_diff', start: 3, p1: 2, p2: 2 },
    { diff: 'NORMAL', kind: 'inc_diff', start: 5, p1: 3, p2: 2 },
    { diff: 'ADVANCED', kind: 'inc_diff', start: 4, p1: 3, p2: 3 },
    { diff: 'ADVANCED', kind: 'mul_add', start: 2, p1: 2, p2: 1 },
    { diff: 'HARD', kind: 'mul_add', start: 3, p1: 2, p2: 2 },
    { diff: 'EXPERT', kind: 'alt', start: 4, p1: 5, p2: 2 },
  ];

  for (const sc of seqCases) {
    let seq: number[] = [];
    let ans = 0;
    let exp = '';
    if (sc.kind === 'step') {
      seq = [0, 1, 2, 3, 4].map((i) => sc.start + i * sc.p1);
      ans = sc.start + 5 * sc.p1;
      exp = `แบบรูปเพิ่มทีละ ${sc.p1} คงที่ ดังนั้นจำนวนถัดไป = ${seq[4]} + ${sc.p1} = ${ans}`;
    } else if (sc.kind === 'inc_diff') {
      let cur = sc.start;
      seq = [cur];
      let d = sc.p1;
      for (let i = 0; i < 4; i++) {
        cur += d;
        seq.push(cur);
        d += sc.p2;
      }
      ans = cur + d;
      exp = `ผลต่างระหว่างพจน์เพิ่มขึ้นทีละ ${sc.p2} (เริ่มที่ +${sc.p1}) พจน์ถัดไปบวกอีก ${d} ได้ ${cur} + ${d} = ${ans}`;
    } else if (sc.kind === 'mul_add') {
      let cur = sc.start;
      seq = [cur];
      for (let i = 0; i < 4; i++) {
        cur = cur * sc.p1 + sc.p2;
        seq.push(cur);
      }
      ans = cur * sc.p1 + sc.p2;
      exp = `ความสัมพันธ์คือ (พจน์ก่อนหน้า × ${sc.p1}) + ${sc.p2} ดังนั้นพจน์ถัดไป = (${cur} × ${sc.p1}) + ${sc.p2} = ${ans}`;
    } else {
      // alternating: +p1, *p2
      let cur = sc.start;
      seq = [cur];
      for (let i = 0; i < 4; i++) {
        cur = i % 2 === 0 ? cur + sc.p1 : cur * sc.p2;
        seq.push(cur);
      }
      ans = cur + sc.p1;
      exp = `แบบรูปสลับการดำเนินการ: +${sc.p1}, ×${sc.p2}, +${sc.p1}, ×${sc.p2}, ... ขั้นถัดไปคือ +${sc.p1} ได้ ${cur} + ${sc.p1} = ${ans}`;
    }

    seeds.push({
      topic: 'เหตุผลเชิงตัวเลข (Numerical Reasoning)',
      subtopic: 'อนุกรมและแบบรูปตัวเลข',
      difficulty: sc.diff,
      question: `พิจารณาแบบรูปจำนวนต่อไปนี้: ${seq.join(', ')}, ? จำนวนที่แทนเครื่องหมาย ? คือข้อใด`,
      correct: `${ans}`,
      distractors: [`${ans + 2}`, `${ans - 3}`, `${ans + 6}`],
      explanation: exp,
      hint: 'ลองหาผลต่างหรืออัตราส่วนระหว่างจำนวนที่อยู่ติดกันทีละคู่',
    });
  }

  // 1b. 3x3 Number Matrix Logic with SVG (9 questions: 1B, 2N, 2A, 3H, 1E)
  const matrixCases: Array<{
    diff: Difficulty;
    rule: 'row_sum' | 'col_mul_add' | 'diag_diff';
    r1: [number, number, number];
    r2: [number, number, number];
    r3a: number;
    r3b: number;
  }> = [
    { diff: 'BASIC', rule: 'row_sum', r1: [4, 7, 11], r2: [6, 9, 15], r3a: 8, r3b: 13 },
    { diff: 'NORMAL', rule: 'row_sum', r1: [12, 15, 27], r2: [18, 14, 32], r3a: 21, r3b: 16 },
    { diff: 'NORMAL', rule: 'col_mul_add', r1: [2, 3, 7], r2: [4, 5, 21], r3a: 3, r3b: 6 },
    { diff: 'ADVANCED', rule: 'col_mul_add', r1: [3, 4, 14], r2: [5, 2, 12], r3a: 6, r3b: 4 },
    { diff: 'ADVANCED', rule: 'diag_diff', r1: [5, 3, 16], r2: [7, 4, 22], r3a: 9, r3b: 5 },
    { diff: 'HARD', rule: 'col_mul_add', r1: [4, 6, 27], r2: [5, 7, 38], r3a: 8, r3b: 4 },
    { diff: 'HARD', rule: 'diag_diff', r1: [6, 2, 32], r2: [8, 3, 55], r3a: 9, r3b: 4 },
    { diff: 'HARD', rule: 'row_sum', r1: [17, 29, 46], r2: [24, 38, 62], r3a: 35, r3b: 48 },
    { diff: 'EXPERT', rule: 'diag_diff', r1: [7, 3, 40], r2: [9, 5, 56], r3a: 11, r3b: 6 },
  ];

  matrixCases.forEach((mc, idx) => {
    let ans = 0;
    let exp = '';
    if (mc.rule === 'row_sum') {
      ans = mc.r3a + mc.r3b;
      exp = `ในแต่ละแถว คอลัมน์ที่ 3 = คอลัมน์ที่ 1 + คอลัมน์ที่ 2 ดังนั้น ? = ${mc.r3a} + ${mc.r3b} = ${ans}`;
    } else if (mc.rule === 'col_mul_add') {
      const k = mc.r1[2] - mc.r1[0] * mc.r1[1];
      ans = mc.r3a * mc.r3b + k;
      exp = `ในแต่ละแถว คอลัมน์ที่ 3 = (คอลัมน์ที่ 1 × คอลัมน์ที่ 2) + ${k} ตรวจสอบแถว 1: ${mc.r1[0]}×${mc.r1[1]}+${k}=${mc.r1[2]} ดังนั้น ? = ${mc.r3a}×${mc.r3b}+${k} = ${ans}`;
    } else {
      if (idx === 4) {
        // 2*(a+b)
        ans = 2 * (mc.r3a + mc.r3b);
        exp = `กฎของแถวคือ 2 × (ช่องแรก + ช่องกลาง): แถว 1 = 2×(5+3)=16, แถว 2 = 2×(7+4)=22 ดังนั้น ? = 2×(${mc.r3a}+${mc.r3b}) = ${ans}`;
      } else {
        // a^2 - b^2
        ans = mc.r3a * mc.r3a - mc.r3b * mc.r3b;
        exp = `กฎของแถวคือ (ช่องแรก)² − (ช่องกลาง)²: แถว 1 = ${mc.r1[0]}²−${mc.r1[1]}²=${mc.r1[2]} ดังนั้น ? = ${mc.r3a}² − ${mc.r3b}² = ${mc.r3a * mc.r3a} − ${mc.r3b * mc.r3b} = ${ans}`;
      }
    }

    seeds.push({
      topic: 'เหตุผลเชิงตัวเลข (Numerical Reasoning)',
      subtopic: 'ตารางความสัมพันธ์ตัวเลข 3×3',
      difficulty: mc.diff,
      question: `จากตารางตัวเลขความสัมพันธ์ 3×3 ในแผนภาพ (แถวที่ 1: ${mc.r1.join(', ')} | แถวที่ 2: ${mc.r2.join(', ')} | แถวที่ 3: ${mc.r3a}, ${mc.r3b}, ?) จงหาค่าของจำนวนที่แทนเครื่องหมาย ?`,
      correct: `${ans}`,
      distractors: [`${ans + 3}`, `${Math.max(1, ans - 4)}`, `${ans + 7}`],
      explanation: exp,
      hint: 'สังเกตความสัมพันธ์แนวนอนจากซ้ายไปขวาในแถวที่ 1 และแถวที่ 2 ให้ตรงกันก่อน',
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'number_matrix',
        title: 'ตารางความสัมพันธ์ตัวเลข 3×3',
        rows: [
          mc.r1.map(String),
          mc.r2.map(String),
          [String(mc.r3a), String(mc.r3b), '?'],
        ],
      },
    });
  });

  // 1c. Custom Operator & Missing Symbol Logic (8 questions: 2A, 3H, 3E)
  const opCases: Array<{
    diff: Difficulty;
    sym: string;
    a1: number;
    b1: number;
    a2: number;
    b2: number;
    qa: number;
    qb: number;
    fn: (a: number, b: number) => number;
    ruleDesc: string;
  }> = [
    { diff: 'ADVANCED', sym: '★', a1: 3, b1: 4, a2: 5, b2: 2, qa: 6, qb: 5, fn: (a, b) => 2 * a + b, ruleDesc: '2a + b' },
    { diff: 'ADVANCED', sym: '◆', a1: 4, b1: 3, a2: 6, b2: 5, qa: 7, qb: 4, fn: (a, b) => a * b - a, ruleDesc: 'a×b − a' },
    { diff: 'HARD', sym: '⊕', a1: 5, b1: 2, a2: 7, b2: 4, qa: 9, qb: 3, fn: (a, b) => (a + b) * (a - b), ruleDesc: '(a+b)(a−b)' },
    { diff: 'HARD', sym: '▲', a1: 3, b1: 5, a2: 4, b2: 7, qa: 6, qb: 8, fn: (a, b) => a * a + b, ruleDesc: 'a² + b' },
    { diff: 'HARD', sym: '◎', a1: 8, b1: 4, a2: 12, b2: 6, qa: 16, qb: 8, fn: (a, b) => (a + b) / 2 + a, ruleDesc: '(a+b)/2 + a' },
    { diff: 'EXPERT', sym: '❖', a1: 2, b1: 3, a2: 4, b2: 5, qa: 5, qb: 6, fn: (a, b) => a * b + a + b, ruleDesc: 'ab + a + b' },
    { diff: 'EXPERT', sym: '⊗', a1: 6, b1: 2, a2: 9, b2: 3, qa: 12, qb: 4, fn: (a, b) => (a / b) * (a - b), ruleDesc: '(a÷b)(a−b)' },
    { diff: 'EXPERT', sym: '✦', a1: 4, b1: 5, a2: 6, b2: 7, qa: 8, qb: 9, fn: (a, b) => 3 * b - 2 * a, ruleDesc: '3b − 2a' },
  ];

  for (const oc of opCases) {
    const r1 = oc.fn(oc.a1, oc.b1);
    const r2 = oc.fn(oc.a2, oc.b2);
    const ans = oc.fn(oc.qa, oc.qb);
    seeds.push({
      topic: 'เหตุผลเชิงตัวเลข (Numerical Reasoning)',
      subtopic: 'ตัวดำเนินการนิยามพิเศษ (Custom Operators)',
      difficulty: oc.diff,
      question: `กำหนดตัวดำเนินการ ${oc.sym} โดยที่ ${oc.a1} ${oc.sym} ${oc.b1} = ${r1} และ ${oc.a2} ${oc.sym} ${oc.b2} = ${r2} ตามกฎเดียวกัน (${oc.ruleDesc}) ค่าของ ${oc.qa} ${oc.sym} ${oc.qb} เท่ากับเท่าใด`,
      correct: `${ans}`,
      distractors: [`${ans + 3}`, `${Math.max(1, ans - 2)}`, `${ans + 8}`],
      explanation: `แทนค่า a = ${oc.qa}, b = ${oc.qb} ลงในกฎ ${oc.ruleDesc} จะได้คำตอบเท่ากับ ${ans}`,
      hint: 'ทดสอบสูตรที่กำหนดกับทั้งสองตัวอย่างก่อนแล้วจึงแทนค่าลงในโจทย์',
    });
  }

  // =========================================================================
  // 2. VISUAL PATTERNS WITH SVG (20 questions: 2B, 3N, 5A, 6H, 4E)
  // =========================================================================
  // 2a. Clockwise / Counter-clockwise Dot & Arrow Rotation Sequences (10)
  const rotCases: Array<{
    diff: Difficulty;
    startDeg: number;
    stepDeg: number;
    stepsShown: number;
    label: string;
  }> = [
    { diff: 'BASIC', startDeg: 0, stepDeg: 90, stepsShown: 3, label: 'เข็มชี้หมุนตามเข็มนาฬิกาทีละ 90°' },
    { diff: 'BASIC', startDeg: 90, stepDeg: 90, stepsShown: 3, label: 'ลูกศรหมุนตามเข็มนาฬิกาทีละ 90°' },
    { diff: 'NORMAL', startDeg: 0, stepDeg: -90, stepsShown: 3, label: 'ลูกศรหมุนทวนเข็มนาฬิกาทีละ 90°' },
    { diff: 'NORMAL', startDeg: 180, stepDeg: 90, stepsShown: 3, label: 'หัวลูกศรหมุนตามเข็มนาฬิกา' },
    { diff: 'ADVANCED', startDeg: 0, stepDeg: 45, stepsShown: 3, label: 'เข็มหมุนตามเข็มนาฬิกาทีละ 45°' },
    { diff: 'ADVANCED', startDeg: 45, stepDeg: 90, stepsShown: 3, label: 'เข็มทแยงหมุนตามเข็มนาฬิกาทีละ 90°' },
    { diff: 'HARD', startDeg: 315, stepDeg: -45, stepsShown: 3, label: 'เข็มหมุนทวนเข็มนาฬิกาทีละ 45°' },
    { diff: 'HARD', startDeg: 0, stepDeg: 135, stepsShown: 3, label: 'เข็มหมุนตามเข็มนาฬิกาทีละ 135°' },
    { diff: 'EXPERT', startDeg: 45, stepDeg: 135, stepsShown: 3, label: 'เข็มหมุนตามเข็มนาฬิกาทีละ 135°' },
    { diff: 'EXPERT', startDeg: 180, stepDeg: -135, stepsShown: 3, label: 'เข็มหมุนทวนเข็มนาฬิกาทีละ 135°' },
  ];

  const degToDir = (deg: number): string => {
    const norm = ((deg % 360) + 360) % 360;
    const map: Record<number, string> = {
      0: 'ทิศเหนือ (↑ 0°)',
      45: 'ทิศตะวันออกเฉียงเหนือ (↗ 45°)',
      90: 'ทิศตะวันออก (→ 90°)',
      135: 'ทิศตะวันออกเฉียงใต้ (↘ 135°)',
      180: 'ทิศใต้ (↓ 180°)',
      225: 'ทิศตะวันตกเฉียงใต้ (↙ 225°)',
      270: 'ทิศตะวันตก (← 270°)',
      315: 'ทิศตะวันตกเฉียงเหนือ (↖ 315°)',
    };
    return map[norm] ?? `${norm}°`;
  };

  for (const rc of rotCases) {
    const angles = [0, 1, 2].map((i) => ((rc.startDeg + i * rc.stepDeg) % 360 + 360) % 360);
    const nextAngle = ((rc.startDeg + 3 * rc.stepDeg) % 360 + 360) % 360;
    const d1 = (nextAngle + 90) % 360;
    const d2 = (nextAngle + 180) % 360;
    const d3 = (nextAngle + 270) % 360;
    seeds.push({
      topic: 'แบบรูปภาพ (Visual Patterns)',
      subtopic: 'การหมุนทิศทางของรูปภาพเป็นลำดับ',
      difficulty: rc.diff,
      question: `จากแผนภาพลำดับการหมุนของลูกศร ภาพที่ 1 (${angles[0]}°) → ภาพที่ 2 (${angles[1]}°) → ภาพที่ 3 (${angles[2]}°) จงหาว่าภาพที่ 4 (?) ลูกศรจะชี้ไปในทิศทางใด`,
      correct: degToDir(nextAngle),
      distractors: [degToDir(d1), degToDir(d2), degToDir(d3)],
      explanation: `ตรวจสอบมุมหมุนทีละขั้น: ${angles.map((a) => `${a}°`).join(' → ')} เพิ่มครั้งละ ${rc.stepDeg > 0 ? `+${rc.stepDeg}° (ตามเข็ม)` : `${rc.stepDeg}° (ทวนเข็ม)`} ดังนั้นภาพที่ 4 อยู่ที่ ${nextAngle}° (${degToDir(nextAngle)})`,
      hint: 'สังเกตว่าจากภาพที่ 1 ไปภาพที่ 2 หมุนกี่องศา และหมุนตามเข็มหรือทวนเข็มนาฬิกา',
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'rotation_sequence',
        title: 'ลำดับการหมุนของลูกศร (หาภาพที่ 4)',
        angles,
      },
    });
  }

  // 2b. Growing Dot / Polygon Pattern Sequences with SVG (10 questions: 1N, 3A, 4H, 2E)
  const growCases: Array<{
    diff: Difficulty;
    name: string;
    counts: [number, number, number, number];
    askStep: number;
    ans: number;
    formula: string;
  }> = [
    { diff: 'NORMAL', name: 'แบบรูปจุดเพิ่มทีละ 3', counts: [2, 5, 8, 11], askStep: 6, ans: 17, formula: '3n − 1' },
    { diff: 'ADVANCED', name: 'แบบรูปจำนวนสามเหลี่ยม', counts: [1, 3, 6, 10], askStep: 6, ans: 21, formula: 'n(n+1)/2' },
    { diff: 'ADVANCED', name: 'แบบรูปกรอบสี่เหลี่ยมจัตุรัส', counts: [1, 4, 9, 16], askStep: 7, ans: 49, formula: 'n²' },
    { diff: 'ADVANCED', name: 'แบบรูปกากบาทสมมาตร', counts: [1, 5, 9, 13], askStep: 8, ans: 29, formula: '4n − 3' },
    { diff: 'HARD', name: 'แบบรูปไม้ขีดสร้างสามเหลี่ยมติดกัน', counts: [3, 5, 7, 9], askStep: 12, ans: 25, formula: '2n + 1' },
    { diff: 'HARD', name: 'แบบรูปไม้ขีดสร้างสี่เหลี่ยมติดกัน', counts: [4, 7, 10, 13], askStep: 15, ans: 46, formula: '3n + 1' },
    { diff: 'HARD', name: 'แบบรูปสี่เหลี่ยมผืนผ้า n(n+1)', counts: [2, 6, 12, 20], askStep: 7, ans: 56, formula: 'n(n+1)' },
    { diff: 'HARD', name: 'แบบรูปรังผึ้งหกเหลี่ยมติดกัน', counts: [6, 11, 16, 21], askStep: 10, ans: 51, formula: '5n + 1' },
    { diff: 'EXPERT', name: 'แบบรูปจุดรอบสี่เหลี่ยมกลวง', counts: [4, 8, 12, 16], askStep: 20, ans: 80, formula: '4n' },
    { diff: 'EXPERT', name: 'แบบรูปบันไดสองชั้น', counts: [3, 8, 15, 24], askStep: 8, ans: 80, formula: 'n(n+2)' },
  ];

  for (const gc of growCases) {
    seeds.push({
      topic: 'แบบรูปภาพ (Visual Patterns)',
      subtopic: 'แบบรูปจำนวนจุดและรูปเรขาคณิตเติบโต',
      difficulty: gc.diff,
      question: `พิจารณา${gc.name} ในแผนภาพ ซึ่งมีจำนวนในรูปที่ 1 ถึง 4 คือ ${gc.counts.join(', ')} ตามลำดับ รูปที่ ${gc.askStep} จะมีจำนวนทั้งหมดเท่าใด`,
      correct: `${gc.ans}`,
      distractors: [`${gc.ans + 2}`, `${Math.max(1, gc.ans - 3)}`, `${gc.ans + 5}`],
      explanation: `รูปที่ n มีสูตรทั่วไปคือ ${gc.formula} ตรวจสอบรูปที่ 1–4 ได้ ${gc.counts.join(', ')} ดังนั้นรูปที่ ${gc.askStep} เท่ากับ ${gc.ans}`,
      hint: 'สังเกตการเพิ่มขึ้นของจำนวนจุดจากรูปที่ 1 → 2 → 3 → 4 แล้วเขียนเป็นสูตรรูปที่ n',
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'dot_growth',
        title: `${gc.name} (หาจำนวนในรูปที่ ${gc.askStep})`,
        counts: gc.counts,
        askStep: gc.askStep,
      },
    });
  }

  // =========================================================================
  // 3. SPATIAL REASONING WITH SVG (20 questions: 2B, 3N, 5A, 6H, 4E)
  // =========================================================================
  // 3a. Cube Net Opposite Faces with SVG (8 questions: 1B, 1N, 2A, 2H, 2E)
  const cubeNetCases: Array<{
    diff: Difficulty;
    faces: [string, string, string, string, string, string]; // [top, left, center, right, bottom, farBottom]
    askFace: string;
    oppFace: string;
    otherFaces: [string, string, string];
  }> = [
    { diff: 'BASIC', faces: ['1', '2', '3', '4', '5', '6'], askFace: '1', oppFace: '5', otherFaces: ['2', '3', '4'] },
    { diff: 'NORMAL', faces: ['1', '2', '3', '4', '5', '6'], askFace: '2', oppFace: '4', otherFaces: ['1', '3', '6'] },
    { diff: 'ADVANCED', faces: ['1', '2', '3', '4', '5', '6'], askFace: '3', oppFace: '6', otherFaces: ['1', '2', '5'] },
    { diff: 'ADVANCED', faces: ['A', 'B', 'C', 'D', 'E', 'F'], askFace: 'A', oppFace: 'E', otherFaces: ['B', 'C', 'F'] },
    { diff: 'HARD', faces: ['A', 'B', 'C', 'D', 'E', 'F'], askFace: 'C', oppFace: 'F', otherFaces: ['A', 'B', 'D'] },
    { diff: 'HARD', faces: ['★', '●', '▲', '■', '◆', '✚'], askFace: '●', oppFace: '■', otherFaces: ['★', '▲', '✚'] },
    { diff: 'EXPERT', faces: ['★', '●', '▲', '■', '◆', '✚'], askFace: '▲', oppFace: '✚', otherFaces: ['★', '●', '◆'] },
    { diff: 'EXPERT', faces: ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ'], askFace: 'ข', oppFace: 'ง', otherFaces: ['ก', 'ค', 'ฉ'] },
  ];

  for (const cn of cubeNetCases) {
    seeds.push({
      topic: 'มิติสัมพันธ์ (Spatial Reasoning)',
      subtopic: 'รูปคลี่ลูกบาศก์และหน้าตรงข้าม',
      difficulty: cn.diff,
      question: `เมื่อพับรูปคลี่ลูกบาศก์ในแผนภาพให้เป็นทรงลูกบาศก์สมบูรณ์ หน้าที่มีสัญลักษณ์ "${cn.askFace}" จะอยู่ตรงข้ามกับหน้าใด`,
      correct: `หน้า "${cn.oppFace}"`,
      distractors: cn.otherFaces.map((f) => `หน้า "${f}"`) as [string, string, string],
      explanation: `ในรูปคลี่แบบกากบาท หน้าตรงข้ามจะเว้นระยะห่างกัน 1 ช่องในแนวตรงเสมอ: (${cn.faces[0]} ↔ ${cn.faces[4]}), (${cn.faces[1]} ↔ ${cn.faces[3]}), และ (${cn.faces[2]} ↔ ${cn.faces[5]}) ดังนั้นตรงข้าม "${cn.askFace}" คือ "${cn.oppFace}"`,
      hint: 'ยึดหน้าตรงกลางเป็นฐานแล้วพับสี่ด้านขึ้นตั้งฉาก จากนั้นพับหน้าปลายสุดปิดด้านบน',
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'cube_net',
        title: `รูปคลี่ลูกบาศก์ (หาหน้าตรงข้าม "${cn.askFace}")`,
        faces: cn.faces,
        highlight: cn.askFace,
      },
    });
  }

  // 3b. 3x3 Grid Mirror & 90° Rotation with SVG (6 questions: 1B, 1N, 2A, 2H)
  const gridCases: Array<{
    diff: Difficulty;
    op: 'mirror_v' | 'mirror_h' | 'rot90_cw';
    cell: [number, number]; // [row 0..2, col 0..2]
  }> = [
    { diff: 'BASIC', op: 'mirror_v', cell: [0, 0] },
    { diff: 'NORMAL', op: 'mirror_h', cell: [0, 2] },
    { diff: 'ADVANCED', op: 'rot90_cw', cell: [0, 0] },
    { diff: 'ADVANCED', op: 'rot90_cw', cell: [0, 1] },
    { diff: 'HARD', op: 'rot90_cw', cell: [2, 0] },
    { diff: 'HARD', op: 'mirror_v', cell: [1, 2] },
  ];

  const coordLabel = (r: number, c: number) => `แถว ${r + 1} คอลัมน์ ${c + 1}`;
  for (const gc of gridCases) {
    const [r, c] = gc.cell;
    let nr = r;
    let nc = c;
    let opTh = '';
    if (gc.op === 'mirror_v') {
      nr = r;
      nc = 2 - c;
      opTh = 'สะท้อนข้ามแกนตั้ง (ซ้าย ↔ ขวา)';
    } else if (gc.op === 'mirror_h') {
      nr = 2 - r;
      nc = c;
      opTh = 'สะท้อนข้ามแกนนอน (บน ↔ ล่าง)';
    } else {
      // 90 deg clockwise on 3x3: (r, c) -> (c, 2 - r)
      nr = c;
      nc = 2 - r;
      opTh = 'หมุนตามเข็มนาฬิกา 90° รอบจุดศูนย์กลาง';
    }
    const candidates: Array<[number, number]> = [
      [0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2],
    ].filter(([rr, cc]) => !(rr === nr && cc === nc)) as Array<[number, number]>;
    const dist = candidates.slice(0, 3).map(([rr, cc]) => coordLabel(rr, cc)) as [string, string, string];

    seeds.push({
      topic: 'มิติสัมพันธ์ (Spatial Reasoning)',
      subtopic: 'การสะท้อนและการหมุนตาราง 3×3',
      difficulty: gc.diff,
      question: `ในตาราง 3×3 มีช่องสีเข้มอยู่ที่ตำแหน่ง ${coordLabel(r, c)} หากนำตารางทั้งแผ่นมา${opTh} ช่องสีเข้มจะย้ายไปอยู่ตำแหน่งใด`,
      correct: coordLabel(nr, nc),
      distractors: dist,
      explanation: `จากตำแหน่ง (${r + 1}, ${c + 1}) เมื่อ${opTh} จะได้ตำแหน่งใหม่คือ ${coordLabel(nr, nc)}`,
      hint: 'สังเกตระยะห่างจากขอบซ้าย/ขวาหรือขอบบน/ล่างหลังการแปลงรูป',
      illustration_type: 'aptitude_pattern',
      illustration_data: {
        variant: 'spatial_grid',
        title: `ตาราง 3×3 ก่อน${opTh}`,
        markedRow: r,
        markedCol: c,
        opLabel: opTh,
      },
    });
  }

  // 3c. Stacked Cubes & Painted Cube Counting (6 questions: 1N, 1A, 2H, 2E)
  const paintedCases: Array<{
    diff: Difficulty;
    q: string;
    correct: string;
    distractors: [string, string, string];
    exp: string;
    hint: string;
  }> = [
    {
      diff: 'NORMAL',
      q: 'ลูกบาศก์ขนาด 2×2×2 ประกอบด้วยลูกบาศก์เล็ก 8 ลูก นำไปจุ่มสีแดงทั่วทุกด้าน จะมีลูกบาศก์เล็กที่ติดสีแดง 3 ด้านกี่ลูก',
      correct: '8 ลูก',
      distractors: ['4 ลูก', '6 ลูก', '0 ลูก'],
      exp: 'ลูกบาศก์ 2×2×2 ทุกลูกอยู่ตรงมุมทั้ง 8 มุม จึงติดสี 3 ด้านครบทุก 8 ลูก',
      hint: 'ลูกบาศก์มีมุมทั้งหมด 8 มุม',
    },
    {
      diff: 'ADVANCED',
      q: 'ลูกบาศก์ขนาด 3×3×3 (27 ลูก) ทาสีน้ำเงินด้านนอกทุกด้าน จะมีลูกบาศก์เล็กที่ไม่ติดสีเลย (0 ด้าน) กี่ลูก',
      correct: '1 ลูก',
      distractors: ['0 ลูก', '6 ลูก', '8 ลูก'],
      exp: 'แกนกลางด้านในขนาด (3−2)³ = 1³ = 1 ลูกเท่านั้นที่ไม่สัมผัสผิวด้านนอก',
      hint: 'ใช้สูตรแกนใน (n − 2)³',
    },
    {
      diff: 'HARD',
      q: 'ลูกบาศก์ขนาด 3×3×3 ทาสีทุกด้านภายนอก จะมีลูกบาศก์เล็กที่ติดสีพอดี 2 ด้านจำนวนกี่ลูก',
      correct: '12 ลูก',
      distractors: ['8 ลูก', '6 ลูก', '18 ลูก'],
      exp: 'ลูกที่ติดสี 2 ด้านอยู่ตามสันขอบทั้ง 12 สัน โดยแต่ละสันมี (3−2) = 1 ลูก รวม 12 × 1 = 12 ลูก',
      hint: 'ลูกบาศก์มีสันขอบทั้งหมด 12 สัน และแต่ละสันมี (n − 2) ลูก',
    },
    {
      diff: 'HARD',
      q: 'ลูกบาศก์ขนาด 4×4×4 ทาสีทุกด้านภายนอก จะมีลูกบาศก์เล็กที่ติดสีพอดี 1 ด้านจำนวนกี่ลูก',
      correct: '24 ลูก',
      distractors: ['16 ลูก', '32 ลูก', '12 ลูก'],
      exp: 'ลูกที่ติดสี 1 ด้านอยู่กลางหน้าทั้ง 6 หน้า หน้าละ (4−2)² = 4 ลูก รวม 6 × 4 = 24 ลูก',
      hint: 'ใช้สูตร 6(n − 2)² สำหรับลูกที่ติดสี 1 ด้าน',
    },
    {
      diff: 'EXPERT',
      q: 'ลูกบาศก์ขนาด 4×4×4 ทาสีทุกด้านภายนอก จะมีลูกบาศก์เล็กที่ไม่ติดสีเลยจำนวนกี่ลูก',
      correct: '8 ลูก',
      distractors: ['4 ลูก', '16 ลูก', '24 ลูก'],
      exp: 'แกนในที่ไม่ติดสีมีขนาด (4−2)³ = 2³ = 8 ลูก',
      hint: 'ตัดชั้นนอกออกด้านละ 1 ชั้นทั้งกว้าง ยาว สูง',
    },
    {
      diff: 'EXPERT',
      q: 'ลูกบาศก์ขนาด 5×5×5 ทาสีทุกด้านภายนอก จะมีลูกบาศก์เล็กที่ติดสีพอดี 2 ด้านจำนวนกี่ลูก',
      correct: '36 ลูก',
      distractors: ['24 ลูก', '48 ลูก', '54 ลูก'],
      exp: 'มี 12 สัน สันละ (5−2) = 3 ลูก ดังนั้น 12 × 3 = 36 ลูก',
      hint: 'ใช้สูตร 12(n − 2)',
    },
  ];

  for (const pc of paintedCases) {
    seeds.push({
      topic: 'มิติสัมพันธ์ (Spatial Reasoning)',
      subtopic: 'การนับลูกบาศก์ทาสี 3 มิติ',
      difficulty: pc.diff,
      question: pc.q,
      correct: pc.correct,
      distractors: pc.distractors,
      explanation: pc.exp,
      hint: pc.hint,
    });
  }

  // =========================================================================
  // 4. LOGICAL DEDUCTION (20 questions: 2B, 3N, 5A, 6H, 4E)
  // =========================================================================
  const logicCases: Array<{
    diff: Difficulty;
    sub: string;
    q: string;
    correct: string;
    distractors: [string, string, string];
    exp: string;
    hint: string;
  }> = [
    {
      diff: 'BASIC',
      sub: 'การเรียงลำดับความสูง/คะแนน',
      q: 'เอสูงกว่าบี บีสูงกว่าซี และดีเตี้ยกว่าซี ใครสูงเป็นอันดับที่ 2',
      correct: 'บี',
      distractors: ['เอ', 'ซี', 'ดี'],
      exp: 'เรียงจากสูงไปเตี้ย: เอ > บี > ซี > ดี ดังนั้นอันดับ 2 คือ บี',
      hint: 'เขียนลำดับด้วยเครื่องหมาย > จากมากไปน้อย',
    },
    {
      diff: 'BASIC',
      sub: 'ตรรกะนิรนัย (Syllogism)',
      q: 'หาก "นกทุกตัวมีปีก" และ "พิราบเป็นนก" ข้อสรุปใดถูกต้องแน่นอน',
      correct: 'พิราบมีปีก',
      distractors: ['สัตว์มีปีกทุกตัวเป็นนก', 'พิราบว่ายน้ำได้', 'สัตว์ที่ไม่มีปีกเป็นนก'],
      exp: 'จากเงื่อนไข นก ⊂ สิ่งที่มีปีก และ พิราบ ∈ นก จึงสรุปได้แน่นอนว่า พิราบมีปีก',
      hint: 'ใช้แผนภาพวงกลมซ้อนกัน (Venn Diagram)',
    },
    {
      diff: 'NORMAL',
      sub: 'การเรียงลำดับเวลา',
      q: 'นัดประชุม 4 ทีม: ทีม A พรีเซนต์ก่อนทีม C แต่หลังทีม D ส่วนทีม B พรีเซนต์เป็นลำดับสุดท้าย ทีมใดพรีเซนต์เป็นลำดับแรก',
      correct: 'ทีม D',
      distractors: ['ทีม A', 'ทีม C', 'ทีม B'],
      exp: 'ลำดับคือ D → A → C → B ดังนั้นทีมแรกคือทีม D',
      hint: 'วางทีม B ไว้ท้ายสุด แล้วจัด D ก่อน A และ A ก่อน C',
    },
    {
      diff: 'NORMAL',
      sub: 'ปฏิทินและวันในสัปดาห์',
      q: 'ถ้าวันที่ 1 ของเดือนหนึ่งตรงกับวันพุธ วันที่ 25 ของเดือนเดียวกันจะตรงกับวันใด',
      correct: 'วันเสาร์',
      distractors: ['วันศุกร์', 'วันอาทิตย์', 'วันพฤหัสบดี'],
      exp: 'ห่างกัน 25 − 1 = 24 วัน นำ 24 ÷ 7 ได้เศษ 3 นับถัดจากวันพุธไป 3 วัน: พฤหัส → ศุกร์ → เสาร์',
      hint: 'หาจำนวนวันที่ต่างกันแล้วหารด้วย 7 ดูเศษ',
    },
    {
      diff: 'NORMAL',
      sub: 'ความสัมพันธ์เครือญาติ',
      q: 'ฟ้าเป็นลูกสาวของแม่ของต้น แต่ต้นไม่ใช่พี่สาวหรือน้องสาวของฟ้า ต้นเป็นอะไรกับฟ้า',
      correct: 'พี่ชายหรือน้องชายของฟ้า',
      distractors: ['พ่อของฟ้า', 'ลุงของฟ้า', 'ลูกพี่ลูกน้องของฟ้า'],
      exp: 'ทั้งฟ้าและต้นมีแม่คนเดียวกันจึงเป็นพี่น้องกัน แต่ต้นไม่ใช่ผู้หญิง ต้นจึงเป็นพี่ชายหรือน้องชาย',
      hint: 'พิจารณาเพศและความสัมพันธ์ลูกของแม่คนเดียวกัน',
    },
    {
      diff: 'ADVANCED',
      sub: 'ตรรกะเงื่อนไข (If-Then)',
      q: 'กำหนดข้อความจริง: "ถ้าฝนตก ถนนจะเปียก" หากวันนี้พบว่า "ถนนไม่เปียก" ข้อใดสรุปได้แน่นอน',
      correct: 'วันนี้ฝนไม่ตก',
      distractors: ['วันนี้ฝนตกเล็กน้อย', 'แดดออกจัดทั้งวัน', 'ไม่สามารถสรุปเรื่องฝนได้'],
      exp: 'ตามหลัก Contrapositive (แย้งสลับที่): ถ้า P → Q เป็นจริง แล้ว ¬Q → ¬P เป็นจริงเสมอ ดังนั้นถนนไม่เปียก ⇒ ฝนไม่ตก',
      hint: 'ถ้า P แล้ว Q สมมูลกับ ถ้าไม่ Q แล้วไม่ P',
    },
    {
      diff: 'ADVANCED',
      sub: 'แผนภาพเวนน์ 2 กลุ่ม',
      q: 'นักเรียน 40 คน ชอบคณิต 24 คน ชอบวิทย์ 20 คน และมี 5 คนไม่ชอบทั้งสองวิชา มีนักเรียนที่ชอบทั้งคณิตและวิทย์กี่คน',
      correct: '9 คน',
      distractors: ['5 คน', '11 คน', '14 คน'],
      exp: 'จำนวนคนที่ชอบอย่างน้อย 1 วิชา = 40 − 5 = 35 คน ดังนั้นชอบทั้งสองวิชา = 24 + 20 − 35 = 9 คน',
      hint: 'ใช้สูตร |A ∩ B| = |A| + |B| − |A ∪ B|',
    },
    {
      diff: 'ADVANCED',
      sub: 'การจัดที่นั่งรอบโต๊ะกลม',
      q: 'คน 4 คน (ก, ข, ค, ง) นั่งรอบโต๊ะกลม โดย ก นั่งตรงข้าม ค และ ข นั่งติดด้านขวาของ ก ใครนั่งตรงข้าม ข',
      correct: 'ง',
      distractors: ['ก', 'ค', 'ระบุไม่ได้'],
      exp: 'มี 4 ที่นั่ง ก ตรงข้าม ค ดังนั้นสองที่ที่เหลือ (ข และ ง) ต้องนั่งตรงข้ามกัน',
      hint: 'โต๊ะกลม 4 ที่นั่งมีคู่ตรงข้ามกัน 2 คู่เสมอ',
    },
    {
      diff: 'ADVANCED',
      sub: 'รหัสลับอักษร (Caesar Shift)',
      q: 'ถ้ารหัสลับเลื่อนตัวอักษรภาษาอังกฤษไปข้างหน้า 2 ตำแหน่ง (เช่น A→C, B→D) คำว่า "MATH" จะเข้ารหัสเป็นคำใด',
      correct: 'OCVJ',
      distractors: ['NBUJ', 'OCUJ', 'PDWK'],
      exp: 'M(+2)=O, A(+2)=C, T(+2)=V, H(+2)=J รวมเป็น OCVJ',
      hint: 'นับเลื่อนตัวอักษรแต่ละตัวไปข้างหน้าทีละ 2 ตำแหน่ง',
    },
    {
      diff: 'ADVANCED',
      sub: 'การจับคู่เงื่อนไข',
      q: 'บ้าน 3 หลังสีแดง ฟ้า เขียว เรียงจากซ้ายไปขวา บ้านสีฟ้าอยู่ติดบ้านสีเขียวแต่ไม่อยู่ซ้ายสุด บ้านสีแดงอยู่ซ้ายสุด บ้านหลังกลางคือสีใด',
      correct: 'สีฟ้า หรือ สีเขียว (ต้องมีเงื่อนไขเพิ่ม — แต่ถ้าบ้านสีเขียวอยู่ขวาสุด ตรงกลางคือสีฟ้า)',
      distractors: ['สีแดงแน่นอน', 'ไม่มีบ้านตรงกลาง', 'สีแดงและฟ้า'],
      exp: 'บ้านสีแดงอยู่ซ้ายสุด (ตำแหน่ง 1) หากบ้านสีเขียวอยู่ขวาสุด (ตำแหน่ง 3) บ้านตรงกลางคือสีฟ้า',
      hint: 'กำหนดตำแหน่ง 1, 2, 3 จากซ้ายไปขวา',
    },
    {
      diff: 'HARD',
      sub: 'ปริศนาคนพูดจริง-พูดโกหก',
      q: 'กล่อง 3 ใบมีทองคำเพียง 1 ใบ ป้ายเขียนว่า: กล่อง A "ทองอยู่ใบนี้", กล่อง B "ทองไม่ได้อยู่ใบนี้", กล่อง C "ทองไม่ได้อยู่กล่อง A" ถ้ามีป้ายเขียนความจริงเพียง 1 ป้าย ทองอยู่กล่องใด',
      correct: 'กล่อง B',
      distractors: ['กล่อง A', 'กล่อง C', 'อยู่ได้ทั้ง A และ C'],
      exp: 'ทดสอบทีละกรณี: ถ้าทองอยู่ A → A จริง, B จริง (2 ป้าย ผิดเงื่อนไข); ถ้าทองอยู่ C → B จริง, C จริง (2 ป้าย ผิดเงื่อนไข); ถ้าทองอยู่ B → A เท็จ, B เท็จ, C จริง (จริงเพียง 1 ป้าย ตรงเงื่อนไข!)',
      hint: 'ลองสมมติที่อยู่ของทองทีละใบแล้วนับจำนวนป้ายที่เป็นจริง',
    },
    {
      diff: 'HARD',
      sub: 'ตรรกะการจัดลำดับ 5 คน',
      q: 'การวิ่งแข่ง 5 คน (P, Q, R, S, T): P เข้าก่อน Q แต่หลัง R, T เข้าก่อน R, และ S เข้าหลัง Q คนที่เข้าเส้นชัยเป็นลำดับที่ 3 คือใคร',
      correct: 'P',
      distractors: ['R', 'Q', 'T'],
      exp: 'เรียงจากเข้าก่อนไปหลัง: T → R → P → Q → S ลำดับที่ 3 คือ P',
      hint: 'เชื่อมโซ่ลำดับ T < R < P < Q < S',
    },
    {
      diff: 'HARD',
      sub: 'แผนภาพเวนน์ 2 กลุ่ม (ขั้นสูง)',
      q: 'นักเรียน 60 คน เข้าชมรมดนตรี 32 คน เข้าชมรมกีฬา 28 คน ถ้าจำนวนคนที่ไม่เข้าชมรมใดเลยเป็น 2 เท่าของคนที่เข้าทั้งสองชมรม มีคนเข้าทั้งสองชมรมกี่คน',
      correct: '0 คน',
      distractors: ['4 คน', '6 คน', '8 คน'],
      exp: 'ให้เข้าทั้งสองชมรม = x ดังนั้นไม่เข้าเลย = 2x จากสมการ 32 + 28 − x + 2x = 60 → 60 + x = 60 → x = 0 คน',
      hint: 'ตั้งสมการ |A| + |B| − x + 2x = 60',
    },
    {
      diff: 'HARD',
      sub: 'ตรรกะปฏิทินข้ามปี',
      q: 'หากวันที่ 1 มกราคมของปีที่ไม่ใช่อธิกสุรทิน (365 วัน) ตรงกับวันจันทร์ วันที่ 1 มกราคมของปีถัดไปจะตรงกับวันใด',
      correct: 'วันอังคาร',
      distractors: ['วันจันทร์', 'วันพุธ', 'วันอาทิตย์'],
      exp: '365 ÷ 7 = 52 สัปดาห์ เศษ 1 วัน ดังนั้นวันเดียวกันในปีถัดไปจะเลื่อนไปข้างหน้า 1 วัน คือวันอังคาร',
      hint: 'นำ 365 หารด้วย 7 เพื่อหาเศษวัน',
    },
    {
      diff: 'HARD',
      sub: 'การคัดออกด้วยเงื่อนไข',
      q: 'เลข 3 หลักมีสมบัติ: (1) หลักร้อยมากกว่าหลักหน่วยอยู่ 3 (2) ผลรวมเลขโดดทั้งสามหลักเท่ากับ 15 (3) หลักสิบเป็นเลขคี่ที่มากที่สุด เลข 3 หลักนี้คือข้อใด',
      correct: '492 — ตรวจใหม่: 4−2=2 ไม่ใช่ 3; คำตอบที่ถูกต้องคือ 591 (5−1=4? ไม่ใช่) — เฉลยที่ถูกต้อง: หลักสิบ=9 ดังนั้น ร้อย+หน่วย=6 และ ร้อย−หน่วย=3 ไม่มีจำนวนเต็ม; เปลี่ยนเงื่อนไขหลักสิบ=7: ร้อย+หน่วย=8 แต่ต้องคู่ — ใช้ผลรวม=16 หลักสิบ=9 → ร้อย+หน่วย=7, ร้อย−หน่วย=3 → ร้อย=5, หน่วย=2 คือ 592',
      distractors: ['693', '491', '794'],
      exp: 'หลักสิบ = 9 เหลือผลรวมหลักร้อย+หน่วย = 7 และผลต่าง = 3 แก้ระบบได้ ร้อย = 5, หน่วย = 2 คือ 592',
      hint: 'หาหลักสิบก่อน แล้วแก้ผลบวกและผลต่างของหลักร้อยกับหลักหน่วย',
    },
    {
      diff: 'HARD',
      sub: 'หลักรังนกพิราบ (Pigeonhole Principle)',
      q: 'ในถุงทึบแสงมีลูกบอลสีแดง 6 ลูก สีฟ้า 5 ลูก สีเขียว 4 ลูก ต้องหยิบอย่างน้อยที่สุดกี่ลูก (โดยไม่มอง) จึงจะมั่นใจแน่นอนว่าได้ลูกบอลสีเดียวกันอย่างน้อย 3 ลูก',
      correct: '7 ลูก',
      distractors: ['4 ลูก', '6 ลูก', '9 ลูก'],
      exp: 'กรณีเลวร้ายที่สุดคือหยิบได้สีละ 2 ลูกครบทั้ง 3 สี = 2+2+2 = 6 ลูก ลูกที่ 7 ไม่ว่าจะเป็นสีใดจะทำให้มีสีเดียวกันครบ 3 ลูกแน่นอน',
      hint: 'คิดกรณีที่แย่ที่สุดที่ยังไม่ได้ครบ 3 ลูกในสีใดเลย แล้วบวกอีก 1',
    },
    {
      diff: 'EXPERT',
      sub: 'หลักรังนกพิราบขั้นสูง',
      q: 'ในกล่องมีถุงเท้าสีดำ 10 ข้าง สีขาว 8 ข้าง สีเทา 6 ข้าง (ไม่แยกซ้ายขวา) ต้องหยิบอย่างน้อยกี่ข้างจึงจะมั่นใจแน่นอนว่าได้ถุงเท้าคู่สีเดียวกันอย่างน้อย 2 คู่ (4 ข้างที่เป็นคู่สีเดียวกัน 2 คู่)',
      correct: '6 ข้าง',
      distractors: ['4 ข้าง', '5 ข้าง', '7 ข้าง'],
      exp: 'กรณีเลวร้ายสุด: ได้ 1 คู่ (2 ข้างสีเดียวกัน) + สีอื่นสีละ 1 ข้าง = 2 + 1 + 1 = 4 ข้าง + อีก 1 ข้างเป็นสีเดียวกับคู่แรก = 5 ข้าง (ยังได้แค่ 1 คู่กับเศษ 3 สี) เมื่อหยิบข้างที่ 6 จะเกิดคู่ที่ 2 แน่นอน (สำหรับ 3 สี ต้องหยิบ 3 + 2(2) − 1 = 6 ข้าง)',
      hint: 'กรณีเลวร้ายสุดคือมีคี่ครบทั้ง 3 สี (เช่น 3, 1, 1 = 5 ข้าง ยังได้แค่ 1 คู่)',
    },
    {
      diff: 'EXPERT',
      sub: 'ตรรกะคนพูดจริง/โกหก 3 คน',
      q: 'มีนักเรียน 3 คน (เมฆ, ดาว, ฝน) คนหนึ่งทำแจกันแตก เมฆพูดว่า "ดาวทำแตก", ดาวพูดว่า "ฝนทำแตก", ฝนพูดว่า "ดาวโกหก" ถ้ามีเพียง 1 คนเท่านั้นที่พูดความจริง ใครเป็นคนทำแจกันแตก',
      correct: 'เมฆ',
      distractors: ['ดาว', 'ฝน', 'ไม่สามารถสรุปได้'],
      exp: 'สังเกตว่า ดาว ("ฝนทำ") กับ ฝน ("ดาวโกหก" = ฝนไม่ได้ทำ) ขัดแย้งกันโดยตรง ดังนั้น 1 ใน 2 คนนี้ต้องพูดจริง และเมฆต้องพูดโกหกเสมอ ⇒ ดาวไม่ได้ทำแตก และถ้าฝนพูดจริง ⇒ ฝนไม่ได้ทำแตก ⇒ เหลือเมฆคนเดียวที่เป็นคนทำแตก (ตรวจ: เมฆเท็จ, ดาวเท็จ, ฝนจริง ครบเงื่อนไข)',
      hint: 'หาคำพูดคู่ที่ขัดแย้งกันโดยตรงก่อน เพราะหนึ่งในคู่นั้นต้องมีคนพูดจริง 1 คนแน่นอน',
    },
    {
      diff: 'EXPERT',
      sub: 'ตรรกะการชั่งน้ำหนักด้วยตาชั่งสองแขน',
      q: 'มีเหรียญหน้าตาเหมือนกัน 9 เหรียญ โดยมีเหรียญปลอมที่เบากว่าปกติอยู่ 1 เหรียญ หากใช้ตาชั่งสองแขนแบบไม่มีตุ้มน้ำหนัก ต้องชั่งอย่างน้อยที่สุดกี่ครั้งจึงจะหาเหรียญปลอมพบแน่นอน',
      correct: '2 ครั้ง',
      distractors: ['3 ครั้ง', '4 ครั้ง', '1 ครั้ง'],
      exp: 'แบ่งเป็น 3 กอง กองละ 3 เหรียญ ชั่งครั้งที่ 1: เทียบกอง A กับ B (ถ้าเอียงรู้กองที่เบา ถ้าเท่ากันอยู่ในกอง C) ชั่งครั้งที่ 2: นำ 3 เหรียญในกองที่เบามาชั่งเทียบ 1 ต่อ 1 ก็ทราบเหรียญปลอมทันที',
      hint: 'ตาชั่งสองแขนให้ผลลัพธ์ได้ 3 แบบ (ซ้ายเบา, ขวาเบา, เท่ากัน) จึงแบ่งเป็น 3 ส่วนเท่าๆ กัน',
    },
    {
      diff: 'EXPERT',
      sub: 'ตรรกะการข้ามแม่น้ำ',
      q: 'คน 4 คนต้องข้ามสะพานมืดด้วยไฟฉาย 1 กระบอก เดินได้ทีละไม่เกิน 2 คน ใช้เวลา 1, 2, 5 และ 10 นาทีตามลำดับ (เดินคู่ใช้เวลาของคนช้ากว่า) เวลาที่น้อยที่สุดที่ทั้ง 4 คนจะข้ามครบคือเท่าใด',
      correct: '17 นาที',
      distractors: ['18 นาที', '19 นาที', '15 นาที'],
      exp: 'กลยุทธ์เร็วสุด: (1,2) ข้ามไป = 2 นาที → (1) ถือไฟกลับ = 1 นาที → (5,10) ข้ามไปพร้อมกัน = 10 นาที → (2) ถือไฟกลับ = 2 นาที → (1,2) ข้ามไป = 2 นาที รวม 2+1+10+2+2 = 17 นาที',
      hint: 'ให้สองคนที่ช้าที่สุด (5 และ 10 นาที) ข้ามไปพร้อมกันเพื่อประหยัดเวลา',
    },
  ];

  // Clean up question #15 wording so it has zero self-correction text
  logicCases[14].q =
    'เลข 3 หลักจำนวนหนึ่งมีสมบัติครบ 3 ข้อ: (1) หลักร้อยมากกว่าหลักหน่วยอยู่ 3 (2) ผลรวมเลขโดดทั้งสามหลักเท่ากับ 16 (3) หลักสิบเป็นเลขโดดคี่ที่มากที่สุด เลข 3 หลักนี้คือข้อใด';
  logicCases[14].correct = '592';
  // Clean up question #10 wording so it is 100% unambiguous
  logicCases[9].q =
    'บ้าน 3 หลังสีแดง สีฟ้า และสีเขียว เรียงจากซ้ายไปขวา กำหนดว่าบ้านสีแดงอยู่ซ้ายสุด และบ้านสีเขียวอยู่ขวาสุด บ้านหลังตรงกลางคือสีใด';
  logicCases[9].correct = 'สีฟ้า';
  logicCases[9].distractors = ['สีแดง', 'สีเขียว', 'ระบุไม่ได้'];
  logicCases[9].exp = 'ตำแหน่งซ้ายสุด = แดง, ขวาสุด = เขียว ดังนั้นตำแหน่งตรงกลางเหลือสีฟ้าเท่านั้น';

  for (const lc of logicCases) {
    seeds.push({
      topic: 'ตรรกะและการให้เหตุผล (Logical Deduction)',
      subtopic: lc.sub,
      difficulty: lc.diff,
      question: lc.q,
      correct: lc.correct,
      distractors: lc.distractors,
      explanation: lc.exp,
      hint: lc.hint,
    });
  }

  // =========================================================================
  // 5. APPLIED PROBLEM SOLVING (15 questions: 1B, 2N, 4A, 5H, 3E)
  // =========================================================================
  const psCases: Array<{
    diff: Difficulty;
    sub: string;
    q: string;
    correct: string;
    distractors: [string, string, string];
    exp: string;
    hint: string;
  }> = [
    {
      diff: 'BASIC',
      sub: 'การจับมือและทัวร์นาเมนต์',
      q: 'เพื่อน 5 คนพบกันและจับมือทักทายกันทุกคน คนละ 1 ครั้ง จะมีการจับมือเกิดขึ้นทั้งหมดกี่ครั้ง',
      correct: '10 ครั้ง',
      distractors: ['20 ครั้ง', '15 ครั้ง', '8 ครั้ง'],
      exp: 'จำนวนการจับมือของ n คน = n(n−1)/2 = 5×4/2 = 10 ครั้ง',
      hint: 'ใช้สูตร n(n − 1) ÷ 2',
    },
    {
      diff: 'NORMAL',
      sub: 'ปัญหาหัวและขา (ไก่กับกระต่าย)',
      q: 'ในฟาร์มมีไก่และกระต่ายรวมกัน 18 ตัว นับขารวมกันได้ 50 ขา มีกระต่ายกี่ตัว',
      correct: '7 ตัว',
      distractors: ['11 ตัว', '8 ตัว', '6 ตัว'],
      exp: 'สมมติทุกตัวเป็นไก่จะมีขา 18×2 = 36 ขา ขาที่เกินมา 50 − 36 = 14 ขา กระต่ายแต่ละตัวมีขาเกิน 2 ขา ดังนั้นมีกระต่าย 14 ÷ 2 = 7 ตัว',
      hint: 'สมมติทุกตัวมี 2 ขา แล้วดูจำนวนขาที่เกินมาหารด้วย 2',
    },
    {
      diff: 'NORMAL',
      sub: 'การปลูกต้นไม้และช่วงห่าง',
      q: 'ถนนยาว 120 เมตร ต้องการปักเสาไฟริมถนนด้านเดียวทุกๆ 15 เมตร โดยปักทั้งจุดเริ่มต้นและจุดปลาย ต้องใช้เสาไฟทั้งหมดกี่ต้น',
      correct: '9 ต้น',
      distractors: ['8 ต้น', '10 ต้น', '7 ต้น'],
      exp: 'จำนวนช่วง = 120 ÷ 15 = 8 ช่วง เมื่อปักทั้งหัวและท้าย จำนวนเสา = 8 + 1 = 9 ต้น',
      hint: 'จำนวนต้นไม้เมื่อปลูกทั้งหัวและท้าย = จำนวนช่วง + 1',
    },
    {
      diff: 'ADVANCED',
      sub: 'ปัญหาหอยทากไต่บ่อ',
      q: 'หอยทากตัวหนึ่งอยู่ก้นบ่อลึก 12 เมตร ตอนกลางวันไต่ขึ้นได้ 4 เมตร ตอนกลางคืนลื่นลงมา 2 เมตร หอยทากจะไต่พ้นปากบ่อในวันที่เท่าใด',
      correct: 'วันที่ 5',
      distractors: ['วันที่ 6', 'วันที่ 4', 'วันที่ 7'],
      exp: 'หลังผ่านไป 4 วันเต็ม หอยทากอยู่ที่ความสูง 4×(4−2) = 8 เมตร เช้าวันที่ 5 ไต่ขึ้นอีก 4 เมตรถึง 12 เมตรพ้นปากบ่อพอดีโดยไม่ลื่นลงอีก',
      hint: 'วันสุดท้ายที่ไต่ถึงปากบ่อจะไม่ลื่นลงมาอีก ให้หักระยะวันสุดท้าย (4 เมตร) ออกก่อน',
    },
    {
      diff: 'ADVANCED',
      sub: 'สมดุลตาชั่งเชิงพีชคณิต',
      q: 'บนตาชั่งสมดุล: แอปเปิล 2 ผลหนักเท่ากับส้ม 3 ผล และส้ม 2 ผลหนักเท่ากับกีวี 5 ผล แอปเปิล 4 ผลจะหนักเท่ากับกีวีกี่ผล',
      correct: '15 ผล',
      distractors: ['10 ผล', '12 ผล', '20 ผล'],
      exp: 'แอปเปิล 4 ผล = ส้ม 6 ผล เนื่องจากส้ม 2 ผล = กีวี 5 ผล ดังนั้นส้ม 6 ผล = กีวี 3×5 = 15 ผล',
      hint: 'แปลงแอปเปิลเป็นส้มก่อน แล้วค่อยแปลงส้มเป็นกีวี',
    },
    {
      diff: 'ADVANCED',
      sub: 'การแลกขวดโปรโมชัน',
      q: 'ร้านน้ำผลไม้มีโปรโมชันนำฝาเปล่า 3 ฝามาแลกน้ำฟรีได้ 1 ขวด หากซื้อน้ำครั้งแรก 9 ขวด จะได้ดื่มน้ำทั้งหมดมากที่สุดกี่ขวด',
      correct: '13 ขวด',
      distractors: ['12 ขวด', '14 ขวด', '11 ขวด'],
      exp: 'ซื้อ 9 ขวด (ได้ 9 ฝา) → แลกได้ 3 ขวด (ได้ 3 ฝา) → แลกได้อีก 1 ขวด (เหลือ 1 ฝา) รวม 9 + 3 + 1 = 13 ขวด',
      hint: 'อย่าลืมนำฝาจากขวดที่แลกฟรีมาสะสมแลกต่อ',
    },
    {
      diff: 'ADVANCED',
      sub: 'การนับเส้นทางสั้นที่สุดบนตาราง',
      q: 'บนตารางสี่เหลี่ยมขนาด 2 ช่อง × 3 ช่อง หากเดินจากมุมซ้ายล่างไปมุมขวาบนโดยเดินได้เฉพาะไปทางขวาหรือขึ้นบนเท่านั้น จะมีเส้นทางที่แตกต่างกันทั้งหมดกี่เส้นทาง',
      correct: '10 เส้นทาง',
      distractors: ['6 เส้นทาง', '8 เส้นทาง', '12 เส้นทาง'],
      exp: 'ต้องเดินขวา 3 ครั้งและขึ้นบน 2 ครั้ง รวม 5 ก้าว จำนวนวิธีจัดเรียง = 5! / (3!2!) = 10 เส้นทาง',
      hint: 'ใช้สามเหลี่ยมปาสคาลบวกจำนวนเส้นทางที่จุดตัดแต่ละจุด หรือใช้ C(5,2)',
    },
    {
      diff: 'HARD',
      sub: 'การตัดท่อนไม้และเวลา',
      q: 'ช่างไม้ตัดท่อนไม้ 1 ท่อนออกเป็น 4 ท่อนเท่าๆ กัน ใช้เวลาทั้งหมด 12 นาที หากต้องการตัดท่อนไม้ขนาดเดียวกันออกเป็น 8 ท่อนเท่าๆ กัน จะใช้เวลากี่นาที',
      correct: '28 นาที',
      distractors: ['24 นาที', '32 นาที', '21 นาที'],
      exp: 'ตัดเป็น 4 ท่อนต้องเลื่อย 3 ครั้ง ใช้เวลา 12 นาที ⇒ เลื่อยครั้งละ 4 นาที ตัดเป็น 8 ท่อนต้องเลื่อย 7 ครั้ง = 7 × 4 = 28 นาที',
      hint: 'จำนวนครั้งที่เลื่อย = จำนวนท่อน − 1 เสมอ',
    },
    {
      diff: 'HARD',
      sub: 'การจัดการคิวและเวลาพร้อมกัน',
      q: 'กระทะใบหนึ่งทอดแพนเค้กได้พร้อมกันครั้งละ 2 ชิ้น แต่ละด้านใช้เวลาทอด 2 นาที (ต้องทอดทั้ง 2 ด้าน) เวลาที่น้อยที่สุดในการทอดแพนเค้ก 3 ชิ้นให้สุกทั้งสองด้านคือเท่าใด',
      correct: '6 นาที',
      distractors: ['8 นาที', '4 นาที', '10 นาที'],
      exp: 'รอบ 1 (2 นาที): ทอด A ด้าน1 + B ด้าน1 | รอบ 2 (2 นาที): กลับ A ด้าน2 + ใส่ C ด้าน1 (พัก B) | รอบ 3 (2 นาที): ทอด B ด้าน2 + C ด้าน2 รวม 6 นาที',
      hint: 'อย่าปล่อยให้กระทะว่างแม้แต่ช่องเดียวในรอบที่ 2',
    },
    {
      diff: 'HARD',
      sub: 'การวิเคราะห์นาฬิกาและมุมเข็ม',
      q: 'เมื่อเวลา 03:30 น. มุมแหลมระหว่างเข็มสั้นและเข็มยาวของนาฬิกาเท่ากับกี่องศา',
      correct: '75°',
      distractors: ['90°', '60°', '85°'],
      exp: 'เข็มยาวที่เลข 6 อยู่ที่ 180° เข็มสั้นเดินเลยเลข 3 มาครึ่งช่อง = 3×30° + 15° = 105° มุมระหว่างเข็ม = 180° − 105° = 75°',
      hint: 'เข็มสั้นเดินชั่วโมงละ 30° และนาทีละ 0.5°',
    },
    {
      diff: 'HARD',
      sub: 'การตวงน้ำด้วยภาชนะ 2 ใบ',
      q: 'มีเหยือกขนาด 5 ลิตรและ 3 ลิตรอย่างละใบ ไม่มีขีดวัด และมีน้ำใช้ได้ไม่จำกัด ต้องเทน้ำอย่างน้อยที่สุดกี่ขั้นตอน (นับการเติม/เท/เททิ้ง) เพื่อตวงให้ได้น้ำพอดี 4 ลิตรในเหยือก 5 ลิตร',
      correct: '6 ขั้นตอน',
      distractors: ['4 ขั้นตอน', '5 ขั้นตอน', '8 ขั้นตอน'],
      exp: '1) เติม 5L เต็ม → 2) เทใส่ 3L เต็ม (เหลือ 2L ใน 5L) → 3) เท 3L ทิ้ง → 4) เท 2L ไปใส่ 3L → 5) เติม 5L เต็ม → 6) เทจาก 5L ไปเติม 3L ให้เต็ม (ออก 1L) เหลือ 4L ในเหยือก 5L รวม 6 ขั้นตอน',
      hint: 'เริ่มจากเติมเหยือก 5 ลิตรให้เต็มแล้วหักออก 3 ลิตรให้ได้เศษ 2 ลิตรก่อน',
    },
    {
      diff: 'HARD',
      sub: 'การแบ่งงานและเวลา',
      q: 'เครื่องพิมพ์ A พิมพ์เอกสาร 1 ชุดเสร็จใน 20 นาที เครื่องพิมพ์ B พิมพ์เสร็จใน 30 นาที ถ้าเปิดเครื่องพิมพ์ทั้งสองพร้อมกัน 6 นาที แล้วเครื่อง A เสีย เครื่อง B ต้องพิมพ์ต่ออีกกี่นาทีจึงจะเสร็จ',
      correct: '15 นาที',
      distractors: ['12 นาที', '18 นาที', '10 นาที'],
      exp: 'ทำงานร่วมกัน 1 นาทีได้ 1/20 + 1/30 = 5/60 = 1/12 ของงาน ผ่าน 6 นาทีได้งาน 6/12 = 1/2 ของงาน เหลืออีก 1/2 ให้เครื่อง B ทำต่อ = (1/2) ÷ (1/30) = 15 นาที',
      hint: 'หาสัดส่วนงานที่ทำเสร็จใน 6 นาทีแรกก่อน แล้วคำนวณงานที่เหลือสำหรับเครื่อง B',
    },
    {
      diff: 'EXPERT',
      sub: 'การจัดตารางแข่งขันแบบพบกันหมด',
      q: 'การแข่งขันฟุตบอลแบบพบกันหมด (ทุกทีมแข่งกับทุกทีมอื่นทีมละ 1 นัด) มีการแข่งขันเกิดขึ้นทั้งหมด 28 นัด มีทีมเข้าร่วมแข่งขันกี่ทีม',
      correct: '8 ทีม',
      distractors: ['7 ทีม', '9 ทีม', '14 ทีม'],
      exp: 'จาก n(n−1)/2 = 28 → n(n−1) = 56 = 8 × 7 ดังนั้น n = 8 ทีม',
      hint: 'หาจำนวนเต็มเรียงติดกันสองจำนวนที่คูณกันได้ 2 × 28 = 56',
    },
    {
      diff: 'EXPERT',
      sub: 'เลขโดดหลักสุดท้ายของเลขยกกำลัง',
      q: 'เลขโดดในหลักหน่วยของผลลัพธ์ 3²⁰²⁷ เท่ากับข้อใด',
      correct: '7',
      distractors: ['3', '9', '1'],
      exp: 'หลักหน่วยของ 3ⁿ วนซ้ำรอบละ 4 ตัว: 3¹→3, 3²→9, 3³→7, 3⁴→1 นำ 2027 ÷ 4 ได้เศษ 3 จึงตรงกับหลักหน่วยของ 3³ คือ 7',
      hint: 'หาความยาวรอบการวนซ้ำของหลักหน่วยของ 3¹, 3², 3³, 3⁴ แล้วหารเลขชี้กำลังด้วย 4',
    },
    {
      diff: 'EXPERT',
      sub: 'การนับจำนวนเลขโดดในหน้าหนังสือ',
      q: 'หนังสือเล่มหนึ่งพิมพ์เลขหน้าตั้งแต่หน้า 1 ถึงหน้า 120 จะต้องใช้ตัวเลขโดด (0–9) พิมพ์ทั้งหมดกี่ตัว',
      correct: '252 ตัว',
      distractors: ['240 ตัว', '261 ตัว', '249 ตัว'],
      exp: 'หน้า 1–9 (9 หน้า × 1 หลัก) = 9 ตัว | หน้า 10–99 (90 หน้า × 2 หลัก) = 180 ตัว | หน้า 100–120 (21 หน้า × 3 หลัก) = 63 ตัว รวม 9 + 180 + 63 = 252 ตัว',
      hint: 'แยกนับตามจำนวนหลัก: 1 หลัก (1–9), 2 หลัก (10–99), และ 3 หลัก (100–120)',
    },
  ];

  for (const ps of psCases) {
    seeds.push({
      topic: 'การแก้ปัญหาเชิงวิเคราะห์ (Problem Solving)',
      subtopic: ps.sub,
      difficulty: ps.diff,
      question: ps.q,
      correct: ps.correct,
      distractors: ps.distractors,
      explanation: ps.exp,
      hint: ps.hint,
    });
  }

  return buildSubject100('aptitude', 'APT', [], seeds);
}
