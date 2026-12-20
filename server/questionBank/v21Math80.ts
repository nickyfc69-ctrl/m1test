import type { Difficulty } from '../../src/types/exam.ts';
import type { CompactQuestionSeed } from './questionBuilderUtils.ts';

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function lcm(a: number, b: number): number {
  return (a * b) / gcd(a, b);
}

// Remaining difficulty quota for 80 new Math questions (preserved 20 = 4B, 5N, 5A, 4H, 2E)
// 80 new = 6 BASIC, 10 NORMAL, 20 ADVANCED, 26 HARD, 18 EXPERT

export function buildV21Math80(): CompactQuestionSeed[] {
  const out: CompactQuestionSeed[] = [];

  // 1) Singapore Math Bar Model — Ratio & Sum/Diff (10 questions: 2 BASIC, 2 NORMAL, 3 ADVANCED, 2 HARD, 1 EXPERT)
  const barCases: Array<{
    diff: Difficulty;
    aName: string;
    bName: string;
    uA: number;
    uB: number;
    unitVal: number;
    ask: 'sum' | 'diff' | 'transfer';
    item: string;
  }> = [
    { diff: 'BASIC', aName: 'ต้นกล้า', bName: 'ใบเตย', uA: 2, uB: 3, unitVal: 18, ask: 'sum', item: 'ลูกแก้ว' },
    { diff: 'BASIC', aName: 'มานะ', bName: 'ปิติ', uA: 3, uB: 4, unitVal: 15, ask: 'sum', item: 'สติกเกอร์' },
    { diff: 'NORMAL', aName: 'ออมสิน', bName: 'ข้าวหอม', uA: 2, uB: 5, unitVal: 24, ask: 'diff', item: 'บาท' },
    { diff: 'NORMAL', aName: 'ฟ้าใส', bName: 'น้ำฝน', uA: 3, uB: 7, unitVal: 16, ask: 'diff', item: 'หน้า' },
    { diff: 'ADVANCED', aName: 'กล่อง A', bName: 'กล่อง B', uA: 3, uB: 5, unitVal: 28, ask: 'transfer', item: 'ชิ้น' },
    { diff: 'ADVANCED', aName: 'ชั้น ป.5', bName: 'ชั้น ป.6', uA: 4, uB: 6, unitVal: 19, ask: 'transfer', item: 'เล่ม' },
    { diff: 'ADVANCED', aName: 'สวนส้ม', bName: 'สวนมะม่วง', uA: 3, uB: 7, unitVal: 25, ask: 'transfer', item: 'ต้น' },
    { diff: 'HARD', aName: 'ทีมสีฟ้า', bName: 'ทีมสีแดง', uA: 2, uB: 6, unitVal: 37, ask: 'transfer', item: 'คะแนน' },
    { diff: 'HARD', aName: 'ร้านแรก', bName: 'ร้านสอง', uA: 3, uB: 9, unitVal: 45, ask: 'transfer', item: 'บาท' },
    { diff: 'EXPERT', aName: 'ถังใหญ่', bName: 'ถังเล็ก', uA: 7, uB: 3, unitVal: 42, ask: 'transfer', item: 'ลิตร' },
  ];

  for (const c of barCases) {
    const valA = c.uA * c.unitVal;
    const valB = c.uB * c.unitVal;
    const total = valA + valB;
    const diffVal = Math.abs(valB - valA);
    const halfDiff = diffVal / 2;

    if (c.ask === 'sum') {
      out.push({
        topic: 'อัตราส่วนและบาร์โมเดล',
        subtopic: 'Singapore Math Bar Model (รวมทั้งหมด)',
        difficulty: c.diff,
        question: `จากบาร์โมเดล ${c.aName} และ ${c.bName} มีจำนวน${c.item}เป็นอัตราส่วน ${c.uA} : ${c.uB} ถ้า ${c.aName} มี ${valA} ${c.item} ทั้งสองคนมี${c.item}รวมกันทั้งหมดกี่${c.item}`,
        correct: `${total} ${c.item}`,
        distractors: [`${valB} ${c.item}`, `${total + c.unitVal} ${c.item}`, `${total - c.unitVal} ${c.item}`],
        explanation: `${c.uA} ส่วน = ${valA} → 1 ส่วน = ${c.unitVal} ${c.item} ทั้งหมดมี ${c.uA + c.uB} ส่วน = ${c.uA + c.uB} × ${c.unitVal} = ${total} ${c.item}`,
        hint: 'หาค่าของ 1 ส่วนก่อน แล้วคูณด้วยจำนวนส่วนทั้งหมด',
        illustration_type: 'bar_model',
        illustration_data: {
          title: `อัตราส่วน ${c.aName} : ${c.bName} = ${c.uA} : ${c.uB}`,
          bars: [
            { label: c.aName, units: c.uA, note: `${valA} ${c.item}` },
            { label: c.bName, units: c.uB, note: '?' },
          ],
          totalLabel: 'รวมทั้งหมด = ?',
        },
      });
    } else if (c.ask === 'diff') {
      out.push({
        topic: 'อัตราส่วนและบาร์โมเดล',
        subtopic: 'Singapore Math Bar Model (ผลต่าง)',
        difficulty: c.diff,
        question: `จากบาร์โมเดล ${c.aName} กับ ${c.bName} มีจำนวนรวมกัน ${total} ${c.item} ในอัตราส่วน ${c.uA} : ${c.uB} จงหาว่า ${c.bName} มีมากกว่า ${c.aName} กี่${c.item}`,
        correct: `${diffVal} ${c.item}`,
        distractors: [`${valB} ${c.item}`, `${diffVal + c.unitVal} ${c.item}`, `${Math.max(1, diffVal - c.unitVal)} ${c.item}`],
        explanation: `รวม ${c.uA + c.uB} ส่วน = ${total} → 1 ส่วน = ${c.unitVal} ผลต่างคือ ${c.uB - c.uA} ส่วน = ${c.uB - c.uA} × ${c.unitVal} = ${diffVal} ${c.item}`,
        hint: 'นำผลรวมหารด้วยจำนวนส่วนรวม แล้วคูณด้วยผลต่างของจำนวนส่วน',
        illustration_type: 'bar_model',
        illustration_data: {
          title: `เปรียบเทียบ ${c.aName} กับ ${c.bName}`,
          bars: [
            { label: c.aName, units: c.uA, note: `${c.uA} ส่วน` },
            { label: c.bName, units: c.uB, note: `${c.uB} ส่วน` },
          ],
          totalLabel: `รวม ${total} ${c.item} (ต่างกัน = ?)`,
        },
      });
    } else {
      const donor = valB > valA ? c.bName : c.aName;
      const receiver = valB > valA ? c.aName : c.bName;
      out.push({
        topic: 'อัตราส่วนและบาร์โมเดล',
        subtopic: 'การย้ายจำนวนให้เท่ากัน (Transfer Bar Model)',
        difficulty: c.diff,
        question: `จากบาร์โมเดล ${c.aName} และ ${c.bName} มีจำนวนรวมกัน ${total} ${c.item} ในอัตราส่วน ${c.uA} : ${c.uB} ต้องแบ่งจาก ${donor} ให้ ${receiver} กี่${c.item} ทั้งสองฝ่ายจึงจะมีเท่ากันพอดี`,
        correct: `${halfDiff} ${c.item}`,
        distractors: [`${diffVal} ${c.item}`, `${halfDiff + diffVal} ${c.item}`, `${Math.max(1, halfDiff - Math.round(c.unitVal / 2))} ${c.item}`],
        explanation: `รวม ${c.uA + c.uB} ส่วน = ${total} → 1 ส่วน = ${c.unitVal} ผลต่างคือ ${diffVal} ${c.item} เพื่อให้เท่ากันต้องแบ่งครึ่งของผลต่าง = ${diffVal} ÷ 2 = ${halfDiff} ${c.item}`,
        hint: 'การแบ่งให้เท่ากันต้องย้ายครึ่งหนึ่งของผลต่างระหว่างสองฝ่าย',
        illustration_type: 'bar_model',
        illustration_data: {
          title: `บาร์โมเดลก่อนการแบ่งให้เท่ากัน`,
          bars: [
            { label: c.aName, units: c.uA, note: `${c.uA} ส่วน` },
            { label: c.bName, units: c.uB, note: `${c.uB} ส่วน` },
          ],
          totalLabel: `รวม ${total} ${c.item} · ย้ายให้เท่ากัน = ?`,
        },
      });
    }
  }

  // 2) Geometry with SVG diagrams (16 questions: 2 BASIC, 2 NORMAL, 4 ADVANCED, 5 HARD, 3 EXPERT)
  // 2a. Shaded Triangle in Rectangle (4)
  const shadedCases: Array<{ diff: Difficulty; w: number; h: number }> = [
    { diff: 'BASIC', w: 16, h: 10 },
    { diff: 'NORMAL', w: 22, h: 14 },
    { diff: 'ADVANCED', w: 28, h: 15 },
    { diff: 'HARD', w: 34, h: 18 },
  ];
  for (const s of shadedCases) {
    const area = (s.w * s.h) / 2;
    out.push({
      topic: 'เรขาคณิตและพื้นที่',
      subtopic: 'พื้นที่แรเงาในรูปสี่เหลี่ยมผืนผ้า',
      difficulty: s.diff,
      question: `รูปสี่เหลี่ยมผืนผ้ากว้าง ${s.h} ซม. ยาว ${s.w} ซม. มีรูปสามเหลี่ยมแรเงาฐานติดด้านยาวและจุดยอดแตะด้านตรงข้าม พื้นที่ส่วนที่แรเงากี่ตารางเซนติเมตร`,
      correct: `${area} ตร.ซม.`,
      distractors: [`${s.w * s.h} ตร.ซม.`, `${area + s.h} ตร.ซม.`, `${area - s.h} ตร.ซม.`],
      explanation: `พื้นที่สามเหลี่ยม = 1/2 × ฐาน × สูง = 1/2 × ${s.w} × ${s.h} = ${area} ตร.ซม. (เท่ากับครึ่งหนึ่งของสี่เหลี่ยมผืนผ้าเสมอ)`,
      hint: 'สังเกตว่าฐานและความสูงของสามเหลี่ยมเท่ากับด้านยาวและด้านกว้างของสี่เหลี่ยมผืนผ้า',
      illustration_type: 'geometry',
      illustration_data: { shape: 'rectangle', width: `${s.w} ซม.`, height: `${s.h} ซม.`, shadedTriangle: true },
    });
  }

  // 2b. Trapezoids (3)
  const trapCases: Array<{ diff: Difficulty; a: number; b: number; h: number }> = [
    { diff: 'NORMAL', a: 12, b: 20, h: 10 },
    { diff: 'ADVANCED', a: 15, b: 27, h: 14 },
    { diff: 'HARD', a: 18, b: 34, h: 16 },
  ];
  for (const t of trapCases) {
    const area = ((t.a + t.b) * t.h) / 2;
    out.push({
      topic: 'เรขาคณิตและพื้นที่',
      subtopic: 'พื้นที่รูปสี่เหลี่ยมคางหมู',
      difficulty: t.diff,
      question: `จากแผนภาพรูปสี่เหลี่ยมคางหมูมีด้านคู่ขนานยาว ${t.a} ซม. และ ${t.b} ซม. สูง ${t.h} ซม. พื้นที่ของรูปนี้เท่ากับกี่ตารางเซนติเมตร`,
      correct: `${area} ตร.ซม.`,
      distractors: [`${(t.a + t.b) * t.h} ตร.ซม.`, `${area + t.h} ตร.ซม.`, `${t.b * t.h} ตร.ซม.`],
      explanation: `พื้นที่สี่เหลี่ยมคางหมู = 1/2 × (${t.a} + ${t.b}) × ${t.h} = 1/2 × ${t.a + t.b} × ${t.h} = ${area} ตร.ซม.`,
      hint: 'ใช้สูตร 1/2 × (ผลบวกด้านคู่ขนาน) × สูง',
      illustration_type: 'geometry',
      illustration_data: { shape: 'trapezoid', top: `${t.a} ซม.`, bottom: `${t.b} ซม.`, height: `สูง ${t.h} ซม.` },
    });
  }

  // 2c. Circles & Semicircles (3: 1 ADVANCED, 1 HARD, 1 EXPERT)
  const circleCases: Array<{ diff: Difficulty; r: number; kind: 'area' | 'semi_perim' | 'ring' }> = [
    { diff: 'ADVANCED', r: 21, kind: 'area' },
    { diff: 'HARD', r: 14, kind: 'semi_perim' },
    { diff: 'EXPERT', r: 21, kind: 'ring' },
  ];
  for (const cc of circleCases) {
    if (cc.kind === 'area') {
      const area = (22 / 7) * cc.r * cc.r;
      out.push({
        topic: 'วงกลม',
        subtopic: 'พื้นที่วงกลม (π ≈ 22/7)',
        difficulty: cc.diff,
        question: `จากแผนภาพวงกลมรัศมี ${cc.r} ซม. จงหาพื้นที่ของวงกลมนี้ (กำหนด π ≈ 22/7)`,
        correct: `${area} ตร.ซม.`,
        distractors: [`${2 * (22 / 7) * cc.r} ตร.ซม.`, `${area / 2} ตร.ซม.`, `${area + 154} ตร.ซม.`],
        explanation: `พื้นที่วงกลม = πr² = (22/7) × ${cc.r} × ${cc.r} = ${area} ตร.ซม.`,
        hint: 'แทนค่า r ลงในสูตร πr²',
        illustration_type: 'geometry',
        illustration_data: { shape: 'circle', radiusLabel: `r = ${cc.r} ซม.`, note: 'หาพื้นที่ทั้งหมด (π ≈ 22/7)' },
      });
    } else if (cc.kind === 'semi_perim') {
      const semi = (22 / 7) * cc.r + 2 * cc.r;
      out.push({
        topic: 'วงกลม',
        subtopic: 'ความยาวรอบรูปครึ่งวงกลม',
        difficulty: cc.diff,
        question: `แผ่นไม้รูปครึ่งวงกลมมีรัศมี ${cc.r} ซม. ความยาวรอบรูปทั้งหมดของแผ่นไม้ครึ่งวงกลมนี้เป็นกี่เซนติเมตร (กำหนด π ≈ 22/7)`,
        correct: `${semi} ซม.`,
        distractors: [`${(22 / 7) * cc.r} ซม.`, `${2 * (22 / 7) * cc.r} ซม.`, `${semi + 14} ซม.`],
        explanation: `ความยาวรอบรูปครึ่งวงกลม = ส่วนโค้งครึ่งวงกลม (πr) + เส้นผ่านศูนย์กลาง (2r) = (22/7 × ${cc.r}) + ${2 * cc.r} = ${(22 / 7) * cc.r} + ${2 * cc.r} = ${semi} ซม.`,
        hint: 'อย่าลืมบวกความยาวเส้นผ่านศูนย์กลาง (2r) ที่ปิดด้านตรงด้วย',
        illustration_type: 'geometry',
        illustration_data: { shape: 'semicircle', radiusLabel: `r = ${cc.r} ซม.`, note: 'หาความยาวรอบรูปครึ่งวงกลม (π ≈ 22/7)' },
      });
    } else {
      const inner = 14;
      const ring = (22 / 7) * (cc.r * cc.r - inner * inner);
      out.push({
        topic: 'วงกลม',
        subtopic: 'พื้นที่วงแหวน (Annulus)',
        difficulty: cc.diff,
        question: `ลานน้ำพุรูปวงกลมรัศมีภายนอก ${cc.r} เมตร มีสระน้ำตรงกลางรัศมี ${inner} เมตร พื้นที่ทางเดินวงแหวนรอบสระเป็นกี่ตารางเมตร (กำหนด π ≈ 22/7)`,
        correct: `${ring} ตร.ม.`,
        distractors: [`${(22 / 7) * (cc.r - inner) * (cc.r - inner)} ตร.ม.`, `${ring + 154} ตร.ม.`, `${ring - 154} ตร.ม.`],
        explanation: `พื้นที่วงแหวน = π(R² − r²) = (22/7) × (${cc.r}² − ${inner}²) = (22/7) × (${cc.r * cc.r - inner * inner}) = ${ring} ตร.ม.`,
        hint: 'ใช้พื้นที่วงใหญ่ลบพื้นที่วงเล็ก π(R² - r²)',
        illustration_type: 'geometry',
        illustration_data: { shape: 'annulus', outerRadiusLabel: `R = ${cc.r} ม.`, innerRadiusLabel: `r = ${inner} ม.`, note: 'หาพื้นที่ทางเดินวงแหวน (π ≈ 22/7)' },
      });
    }
  }

  // 2d. Parallel Lines & Angles (3: 1 BASIC, 1 HARD, 1 EXPERT)
  const angleCases: Array<{ diff: Difficulty; x: number; kind: 'interior' | 'algebra' | 'polygon' }> = [
    { diff: 'BASIC', x: 115, kind: 'interior' },
    { diff: 'HARD', x: 35, kind: 'algebra' },
    { diff: 'EXPERT', x: 10, kind: 'polygon' },
  ];
  for (const ac of angleCases) {
    if (ac.kind === 'interior') {
      const ans = 180 - ac.x;
      out.push({
        topic: 'มุมและเส้นขนาน',
        subtopic: 'มุมภายในบนข้างเดียวกันของเส้นตัด',
        difficulty: ac.diff,
        question: `จากแผนภาพเส้นตรง L₁ ขนานกับ L₂ มีเส้นตัดผ่านทำให้เกิดมุมภายในข้างเดียวกันขนาด ${ac.x}° และ y° ค่าของ y เท่ากับกี่องศา`,
        correct: `${ans}°`,
        distractors: [`${ac.x}°`, `${ans + 15}°`, `${90 - (ac.x - 90) / 2}°`],
        explanation: `มุมภายในบนข้างเดียวกันของเส้นตัดเส้นขนานรวมกันได้ 180° ดังนั้น y = 180° − ${ac.x}° = ${ans}°`,
        hint: 'มุมภายในบนข้างเดียวกันของเส้นตัดรวมกันเท่ากับ 180°',
        illustration_type: 'geometry',
        illustration_data: { shape: 'parallel_angles', angle1: `${ac.x}°`, angle2: 'y = ?' },
      });
    } else if (ac.kind === 'algebra') {
      // (2x + 15) + (3x - 10) = 180 -> 5x + 5 = 180 -> x = 35
      out.push({
        topic: 'มุมและเส้นขนาน',
        subtopic: 'สมการมุมบนเส้นขนาน',
        difficulty: ac.diff,
        question: `จากแผนภาพ L₁ // L₂ มุมภายในบนข้างเดียวกันของเส้นตัดมีขนาด (2x + 15)° และ (3x − 10)° ค่าของ x เท่ากับเท่าใด`,
        correct: `${ac.x}`,
        distractors: ['25', '30', '40'],
        explanation: `ผลรวมมุมภายในบนข้างเดียวกันเท่ากับ 180°: (2x + 15) + (3x − 10) = 180 → 5x + 5 = 180 → 5x = 175 → x = 35`,
        hint: 'จับนิพจน์ของมุมทั้งสองบวกกันให้เท่ากับ 180 แล้วแก้สมการ',
        illustration_type: 'geometry',
        illustration_data: { shape: 'parallel_angles', angle1: '(2x + 15)°', angle2: '(3x − 10)°' },
      });
    } else {
      // 10-sided regular polygon interior angle = (10-2)*180 / 10 = 144
      out.push({
        topic: 'มุมและเส้นขนาน',
        subtopic: 'มุมภายในรูปหลายเหลี่ยมด้านเท่ามุมเท่า',
        difficulty: ac.diff,
        question: `รูปสิบเหลี่ยมด้านเท่ามุมเท่า (Regular Decagon) มีขนาดมุมภายในแต่ละมุมเท่ากับกี่องศา`,
        correct: '144°',
        distractors: ['135°', '150°', '160°'],
        explanation: `ผลรวมมุมภายในรูป 10 เหลี่ยม = (10 − 2) × 180° = 1,440° แบ่งเป็น 10 มุมเท่าๆ กัน ได้มุมละ 1,440 ÷ 10 = 144°`,
        hint: 'หาผลรวมมุมภายในด้วย (n - 2) × 180° แล้วหารด้วย n',
        illustration_type: 'geometry',
        illustration_data: { shape: 'regular_polygon', sides: 10, label: 'รูปสิบเหลี่ยมด้านเท่า (n = 10)', note: 'มุมภายในแต่ละมุม = ?' },
      });
    }
  }

  // 2e. Cuboids & Water Displacement (3: 1 ADVANCED, 1 HARD, 1 EXPERT)
  const cuboidCases: Array<{ diff: Difficulty; l: number; w: number; h: number; rise: number; kind: 'vol' | 'stone' | 'pour' }> = [
    { diff: 'ADVANCED', l: 50, w: 30, h: 40, rise: 0, kind: 'vol' },
    { diff: 'HARD', l: 40, w: 25, h: 30, rise: 4, kind: 'stone' },
    { diff: 'EXPERT', l: 60, w: 40, h: 50, rise: 15, kind: 'pour' },
  ];
  for (const cb of cuboidCases) {
    if (cb.kind === 'vol') {
      const liters = (cb.l * cb.w * cb.h * 0.6) / 1000;
      out.push({
        topic: 'ปริมาตรและความจุ',
        subtopic: 'ความจุถังทรงสี่เหลี่ยมมุมฉาก',
        difficulty: cb.diff,
        question: `ตู้ปลาทรงสี่เหลี่ยมมุมฉากกว้าง ${cb.w} ซม. ยาว ${cb.l} ซม. สูง ${cb.h} ซม. เติมน้ำลงไป 60% ของความจุ จะมีน้ำในตู้ปลากี่ลิตร`,
        correct: `${liters} ลิตร`,
        distractors: [`${(cb.l * cb.w * cb.h) / 1000} ลิตร`, `${liters + 6} ลิตร`, `${liters - 6} ลิตร`],
        explanation: `ปริมาตรเต็ม = ${cb.l} × ${cb.w} × ${cb.h} = ${cb.l * cb.w * cb.h} ลบ.ซม. = ${(cb.l * cb.w * cb.h) / 1000} ลิตร คิดเป็น 60% = ${liters} ลิตร`,
        hint: '1 ลิตร = 1,000 ลบ.ซม.',
        illustration_type: 'geometry',
        illustration_data: { shape: 'cuboid', l: `${cb.l} ซม.`, w: `${cb.w} ซม.`, h: `${cb.h} ซม.`, fillRatio: 0.6 },
      });
    } else if (cb.kind === 'stone') {
      const stoneVol = cb.l * cb.w * cb.rise;
      out.push({
        topic: 'ปริมาตรและความจุ',
        subtopic: 'การแทนที่น้ำ (ปริมาตรวัตถุจม)',
        difficulty: cb.diff,
        question: `ถังทรงสี่เหลี่ยมมุมฉากฐานกว้าง ${cb.w} ซม. ยาว ${cb.l} ซม. มีน้ำอยู่ส่วนหนึ่ง เมื่อหย่อนก้อนโลหะจมมิดระดับน้ำสูงขึ้น ${cb.rise} ซม. ก้อนโลหะมีปริมาตรกี่ลูกบาศก์เซนติเมตร`,
        correct: `${stoneVol.toLocaleString()} ลบ.ซม.`,
        distractors: [`${(stoneVol / 2).toLocaleString()} ลบ.ซม.`, `${(stoneVol + 1000).toLocaleString()} ลบ.ซม.`, `${(cb.l * cb.w * cb.h).toLocaleString()} ลบ.ซม.`],
        explanation: `ปริมาตรวัตถุที่จมมิดเท่ากับปริมาตรน้ำที่สูงขึ้น = พื้นที่ฐาน × ความสูงที่เพิ่ม = ${cb.l} × ${cb.w} × ${cb.rise} = ${stoneVol.toLocaleString()} ลบ.ซม.`,
        hint: 'ปริมาตรก้อนโลหะ = กว้าง × ยาว × ความสูงน้ำที่เพิ่มขึ้น',
        illustration_type: 'geometry',
        illustration_data: { shape: 'cuboid', l: `${cb.l} ซม.`, w: `${cb.w} ซม.`, h: `น้ำขึ้น +${cb.rise} ซม.`, fillRatio: 0.55 },
      });
    } else {
      const rate = 6; // liters/min
      const totalNeedLiters = (cb.l * cb.w * (cb.h - cb.rise)) / 1000;
      const mins = totalNeedLiters / rate;
      out.push({
        topic: 'ปริมาตรและความจุ',
        subtopic: 'อัตราการไหลของน้ำเข้าถัง',
        difficulty: cb.diff,
        question: `ถังน้ำกว้าง ${cb.w} ซม. ยาว ${cb.l} ซม. สูง ${cb.h} ซม. มีน้ำอยู่สูง ${cb.rise} ซม. เปิดก๊อกน้ำอัตราไหล ${rate} ลิตรต่อนาที ต้องเปิดก๊อกกี่นาทีน้ำจึงจะเต็มถังพอดี`,
        correct: `${mins} นาที`,
        distractors: [`${mins + 4} นาที`, `${mins - 4} นาที`, `${(cb.l * cb.w * cb.h) / 1000 / rate} นาที`],
        explanation: `ความสูงที่ยังว่าง = ${cb.h} − ${cb.rise} = ${cb.h - cb.rise} ซม. ปริมาตรที่ต้องเติม = ${cb.l} × ${cb.w} × ${cb.h - cb.rise} = ${totalNeedLiters * 1000} ลบ.ซม. = ${totalNeedLiters} ลิตร ใช้เวลา ${totalNeedLiters} ÷ ${rate} = ${mins} นาที`,
        hint: 'หาปริมาตรส่วนที่ยังว่างเป็นลิตร แล้วหารด้วยอัตราการไหลต่อนาที',
        illustration_type: 'geometry',
        illustration_data: { shape: 'cuboid', l: `${cb.l} ซม.`, w: `${cb.w} ซม.`, h: `สูง ${cb.h} ซม. (มีน้ำ ${cb.rise} ซม.)`, fillRatio: 0.3 },
      });
    }
  }

  // 3) Fractions & Number Lines (8 questions: 2 BASIC, 2 NORMAL, 2 ADVANCED, 1 HARD, 1 EXPERT)
  const nlCases: Array<{ diff: Difficulty; div: number; step: number; start: number; end: number; ask: string }> = [
    { diff: 'BASIC', div: 8, step: 5, start: 0, end: 1, ask: 'frac' },
    { diff: 'BASIC', div: 5, step: 3, start: 0, end: 1, ask: 'dec' },
    { diff: 'NORMAL', div: 4, step: 3, start: 2, end: 3, ask: 'mixed' },
    { diff: 'NORMAL', div: 8, step: 6, start: 1, end: 2, ask: 'dec' },
    { diff: 'ADVANCED', div: 10, step: 7, start: 1, end: 3, ask: 'dec' },
    { diff: 'ADVANCED', div: 6, step: 5, start: 0, end: 3, ask: 'dec' },
    { diff: 'HARD', div: 8, step: 5, start: 2, end: 6, ask: 'dec' },
    { diff: 'EXPERT', div: 8, step: 3, start: 1, end: 5, ask: 'frac_ops' },
  ];
  for (const nl of nlCases) {
    const val = nl.start + ((nl.end - nl.start) * nl.step) / nl.div;
    if (nl.ask === 'frac') {
      const g = gcd(nl.step, nl.div);
      const ans = `${nl.step / g}/${nl.div / g}`;
      out.push({
        topic: 'เศษส่วนและเส้นจำนวน',
        subtopic: 'การอ่านค่าเศษส่วนบนเส้นจำนวน',
        difficulty: nl.diff,
        question: `จากเส้นจำนวนและแถบเศษส่วนที่แบ่งช่วง ${nl.start} ถึง ${nl.end} ออกเป็น ${nl.div} ส่วนเท่าๆ กัน จุด P แทนจำนวนใด`,
        correct: ans,
        distractors: [`${nl.step - 1}/${nl.div}`, `${nl.step + 1}/${nl.div}`, `${nl.div - nl.step}/${nl.div}`],
        explanation: `แต่ละช่องมีค่า 1/${nl.div} จุด P อยู่ที่ขีดที่ ${nl.step} จึงเท่ากับ ${nl.step}/${nl.div}`,
        hint: 'นับจำนวนช่องที่แบ่งทั้งหมดเป็นตัวส่วน และนับตำแหน่งจุด P เป็นตัวเศษ',
        illustration_type: 'fraction_number_line',
        illustration_data: { title: 'ตำแหน่งจุด P บนเส้นจำนวน', start: String(nl.start), end: String(nl.end), divisions: nl.div, highlightStep: nl.step, markerLabel: 'P = ?' },
      });
    } else if (nl.ask === 'mixed') {
      out.push({
        topic: 'เศษส่วนและเส้นจำนวน',
        subtopic: 'จำนวนคละบนเส้นจำนวน',
        difficulty: nl.diff,
        question: `บนเส้นจำนวนช่วง ${nl.start} ถึง ${nl.end} แบ่งเป็น ${nl.div} ช่องเท่ากัน จุด P แทนทศนิยมใด`,
        correct: `${val}`,
        distractors: [`${val - 0.25}`, `${val + 0.15}`, `${nl.start + 0.3}`],
        explanation: `1 ช่อง = 1/${nl.div} = 0.25 จุด P อยู่ขีดที่ ${nl.step} จึงเป็น ${nl.start} + ${nl.step}×0.25 = ${val}`,
        hint: 'แปลง 1/4 เป็นทศนิยม 0.25 ก่อนแล้วคูณด้วยตำแหน่งขีด',
        illustration_type: 'fraction_number_line',
        illustration_data: { title: `เส้นจำนวนระหว่าง ${nl.start} และ ${nl.end}`, start: String(nl.start), end: String(nl.end), divisions: nl.div, highlightStep: nl.step, markerLabel: 'P = ?' },
      });
    } else if (nl.ask === 'frac_ops') {
      // val = 1 + 4*(3/8) = 2.5 -> ask 2*P + 3/4 = 5.75
      const result = val * 2 + 0.75;
      out.push({
        topic: 'เศษส่วนและเส้นจำนวน',
        subtopic: 'การคำนวณผสมจากพิกัดเส้นจำนวน',
        difficulty: nl.diff,
        question: `จากเส้นจำนวนช่วง ${nl.start} ถึง ${nl.end} แบ่งเป็น ${nl.div} ช่องเท่ากัน ถ้าจุด P อยู่ตามแผนภาพ ค่าของ 2P + 3/4 เท่ากับข้อใด`,
        correct: `${result}`,
        distractors: [`${result - 0.5}`, `${result + 0.5}`, `${val + 0.75}`],
        explanation: `ช่วงยาว ${nl.end - nl.start} แบ่ง ${nl.div} ช่อง → ช่องละ 0.5 ดังนั้น P = ${nl.start} + ${nl.step}(0.5) = ${val} จะได้ 2(${val}) + 0.75 = ${result}`,
        hint: 'หาความยาวของ 1 ช่องบนเส้นจำนวนก่อน เพื่อหาค่า P',
        illustration_type: 'fraction_number_line',
        illustration_data: { title: `ช่วง ${nl.start} ถึง ${nl.end} (${nl.div} ช่อง)`, start: String(nl.start), end: String(nl.end), divisions: nl.div, highlightStep: nl.step, markerLabel: 'P' },
      });
    } else {
      const stepSize = (nl.end - nl.start) / nl.div;
      const ans = Number(val.toFixed(2));
      out.push({
        topic: 'เศษส่วนและเส้นจำนวน',
        subtopic: 'การแปลงสเกลเส้นจำนวนเป็นทศนิยม',
        difficulty: nl.diff,
        question: `เส้นจำนวนแสดงช่วงตั้งแต่ ${nl.start} ถึง ${nl.end} โดยแบ่งออกเป็น ${nl.div} ช่องเท่าๆ กัน จุด P มีค่าเท่ากับทศนิยมใด`,
        correct: `${ans}`,
        distractors: [`${Number((ans + stepSize).toFixed(2))}`, `${Number((ans - stepSize).toFixed(2))}`, `${Number((nl.start + nl.step / 10).toFixed(2))}`],
        explanation: `ความยาวทั้งหมด = ${nl.end} − ${nl.start} = ${nl.end - nl.start} แบ่ง ${nl.div} ช่อง ได้ช่องละ ${stepSize} ดังนั้น P = ${nl.start} + ${nl.step} × ${stepSize} = ${ans}`,
        hint: 'หาค่าต่อ 1 ช่องจาก (ปลาย - ต้น) ÷ จำนวนช่องทั้งหมด',
        illustration_type: 'fraction_number_line',
        illustration_data: { title: `สเกล ${nl.start} ถึง ${nl.end}`, start: String(nl.start), end: String(nl.end), divisions: nl.div, highlightStep: nl.step, markerLabel: 'P = ?' },
      });
    }
  }

  // 4) Profit, Loss & Successive Discounts (6 questions: 1 NORMAL, 2 ADVANCED, 2 HARD, 1 EXPERT)
  const profitCases: Array<{ diff: Difficulty; cost: number; markupPct: number; discPct: number; item: string }> = [
    { diff: 'NORMAL', cost: 400, markupPct: 25, discPct: 10, item: 'กระเป๋านักเรียน' },
    { diff: 'ADVANCED', cost: 1200, markupPct: 40, discPct: 25, item: 'นาฬิกาข้อมือ' },
    { diff: 'ADVANCED', cost: 1600, markupPct: 25, discPct: 12, item: 'หูฟังไร้สาย' },
    { diff: 'HARD', cost: 2500, markupPct: 40, discPct: 20, item: 'เครื่องคิดเลขวิทย์' },
    { diff: 'HARD', cost: 3200, markupPct: 50, discPct: 30, item: 'โต๊ะอ่านหนังสือ' },
    { diff: 'EXPERT', cost: 4000, markupPct: 60, discPct: 25, item: 'จักรยานเสือภูเขา' },
  ];
  for (const p of profitCases) {
    const marked = Math.round(p.cost * (1 + p.markupPct / 100));
    const sold = Math.round(marked * (1 - p.discPct / 100));
    const net = sold - p.cost;
    const netPct = Number(((Math.abs(net) / p.cost) * 100).toFixed(1));
    const status = net >= 0 ? `กำไร ${netPct}%` : `ขาดทุน ${netPct}%`;
    const alt1 = net >= 0 ? `กำไร ${p.markupPct - p.discPct}%` : `กำไร ${p.markupPct - p.discPct}%`;
    const alt2 = net >= 0 ? `ขาดทุน ${netPct}%` : `กำไร ${netPct}%`;
    const alt3 = `เท่าทุน (0%)`;
    const distractors: [string, string, string] = [
      alt1 === status ? `กำไร ${netPct + 5}%` : alt1,
      alt2 === status ? `กำไร ${netPct + 10}%` : alt2,
      alt3 === status ? `ขาดทุน 5%` : alt3,
    ];
    out.push({
      topic: 'ร้อยละและกำไรขาดทุน',
      subtopic: 'การตั้งราคาเผื่อลด (Markup & Discount)',
      difficulty: p.diff,
      question: `ร้านค้าซื้อ${p.item}ต้นทุน ${p.cost.toLocaleString()} บาท ติดป้ายราคาสูงกว่าทุน ${p.markupPct}% จากนั้นลดราคาจากป้าย ${p.discPct}% สรุปแล้วร้านค้าได้กำไรหรือขาดทุนกี่เปอร์เซ็นต์`,
      correct: status,
      distractors,
      explanation: `ราคาป้าย = ${p.cost} × ${(1 + p.markupPct / 100).toFixed(2)} = ${marked} บาท ราคาขายจริง = ${marked} × ${(1 - p.discPct / 100).toFixed(2)} = ${sold} บาท เทียบต้นทุน ${p.cost} บาท ต่างกัน ${net >= 0 ? '+' : ''}${net} บาท คิดเป็น${status}`,
      hint: 'ห้ามนำเปอร์เซ็นต์มาลบกันตรงๆ เพราะส่วนลดคิดจากราคาป้าย ไม่ใช่ต้นทุน',
      illustration_type: 'bar_model',
      illustration_data: {
        title: `โครงสร้างราคา ${p.item}`,
        proportionalMode: true,
        bars: [
          { label: 'ต้นทุน', units: 100, valuePercent: 100, note: `${p.cost.toLocaleString()} บ. (100%)` },
          { label: 'ราคาป้าย', units: 100 + p.markupPct, valuePercent: 100 + p.markupPct, note: `+${p.markupPct}% จากทุน` },
          { label: 'ขายจริง', units: 100, valuePercent: 100, isUnknown: true, note: `ลด ${p.discPct}% จากป้าย (?)` },
        ],
        totalLabel: 'สรุปกำไรหรือขาดทุน = ?%',
      },
    });
  }

  // 5) GCD & LCM Competitive Problems (8 questions: 1 NORMAL, 3 ADVANCED, 2 HARD, 2 EXPERT)
  const gcdLcmCases: Array<{ diff: Difficulty; a: number; b: number; c: number; rem: number; mode: 'lcm_rem' | 'gcd_tile' }> = [
    { diff: 'NORMAL', a: 12, b: 15, c: 20, rem: 3, mode: 'lcm_rem' },
    { diff: 'ADVANCED', a: 10, b: 14, c: 35, rem: 5, mode: 'lcm_rem' },
    { diff: 'ADVANCED', a: 16, b: 24, c: 36, rem: 7, mode: 'lcm_rem' },
    { diff: 'ADVANCED', a: 72, b: 108, c: 0, rem: 0, mode: 'gcd_tile' },
    { diff: 'HARD', a: 18, b: 27, c: 45, rem: 11, mode: 'lcm_rem' },
    { diff: 'HARD', a: 144, b: 180, c: 0, rem: 0, mode: 'gcd_tile' },
    { diff: 'EXPERT', a: 24, b: 36, c: 48, rem: 13, mode: 'lcm_rem' },
    { diff: 'EXPERT', a: 210, b: 294, c: 0, rem: 0, mode: 'gcd_tile' },
  ];
  for (const g of gcdLcmCases) {
    if (g.mode === 'lcm_rem') {
      const L = lcm(lcm(g.a, g.b), g.c);
      const ans = L + g.rem;
      out.push({
        topic: 'ห.ร.ม. และ ค.ร.น.',
        subtopic: 'ค.ร.น. แบบเหลือเศษเท่ากัน',
        difficulty: g.diff,
        question: `จำนวนนับที่น้อยที่สุดที่มากกว่า ${g.rem} ซึ่งหารด้วย ${g.a}, ${g.b} และ ${g.c} แล้วเหลือเศษ ${g.rem} เท่ากันทุกจำนวน คือจำนวนใด`,
        correct: `${ans}`,
        distractors: [`${L}`, `${L - g.rem}`, `${ans + g.a}`],
        explanation: `หา ค.ร.น. ของ ${g.a}, ${g.b}, ${g.c} ได้เท่ากับ ${L} เมื่อต้องการให้เหลือเศษ ${g.rem} ให้นำ ${L} + ${g.rem} = ${ans}`,
        hint: 'หา ค.ร.น. ของตัวหารทั้งหมด แล้วบวกด้วยเศษที่ต้องการ',
      });
    } else {
      const side = gcd(g.a, g.b);
      const tiles = (g.a / side) * (g.b / side);
      out.push({
        topic: 'ห.ร.ม. และ ค.ร.น.',
        subtopic: 'การปูกระเบื้องสี่เหลี่ยมจัตุรัสใหญ่ที่สุด (ห.ร.ม.)',
        difficulty: g.diff,
        question: `พื้นห้องรูปสี่เหลี่ยมผืนผ้ากว้าง ${g.a} ซม. ยาว ${g.b} ซม. ต้องการปูกระเบื้องรูปสี่เหลี่ยมจัตุรัสขนาดใหญ่ที่สุดโดยไม่ตัดกระเบื้อง จะต้องใช้กระเบื้องทั้งหมดกี่แผ่น`,
        correct: `${tiles} แผ่น`,
        distractors: [`${side} แผ่น`, `${tiles + 4} แผ่น`, `${tiles * 2} แผ่น`],
        explanation: `ขนาดกระเบื้องใหญ่ที่สุด = ห.ร.ม. ของ ${g.a} และ ${g.b} = ${side} ซม. จำนวนแผ่น = (${g.a}÷${side}) × (${g.b}÷${side}) = ${g.a / side} × ${g.b / side} = ${tiles} แผ่น`,
        hint: 'หา ห.ร.ม. เป็นความยาวด้านกระเบื้อง แล้วคำนวณจำนวนแผ่นด้านกว้าง × ด้านยาว',
        illustration_type: 'geometry',
        illustration_data: { shape: 'rectangle', width: `${g.b} ซม.`, height: `${g.a} ซม.`, shadedTriangle: false },
      });
    }
  }

  // 6) Speed, Relative Motion & Catch-up (8 questions: 2 ADVANCED, 4 HARD, 2 EXPERT)
  const speedCases: Array<{ diff: Difficulty; v1: number; v2: number; distOrHeadStart: number; kind: 'meet' | 'catch' }> = [
    { diff: 'ADVANCED', v1: 50, v2: 70, distOrHeadStart: 360, kind: 'meet' },
    { diff: 'ADVANCED', v1: 45, v2: 55, distOrHeadStart: 250, kind: 'meet' },
    { diff: 'HARD', v1: 60, v2: 90, distOrHeadStart: 60, kind: 'catch' },
    { diff: 'HARD', v1: 50, v2: 75, distOrHeadStart: 100, kind: 'catch' },
    { diff: 'HARD', v1: 65, v2: 85, distOrHeadStart: 450, kind: 'meet' },
    { diff: 'HARD', v1: 40, v2: 64, distOrHeadStart: 72, kind: 'catch' },
    { diff: 'EXPERT', v1: 72, v2: 96, distOrHeadStart: 108, kind: 'catch' },
    { diff: 'EXPERT', v1: 80, v2: 100, distOrHeadStart: 630, kind: 'meet' },
  ];
  for (const sp of speedCases) {
    if (sp.kind === 'meet') {
      const hrs = sp.distOrHeadStart / (sp.v1 + sp.v2);
      out.push({
        topic: 'อัตราเร็ว ระยะทาง เวลา',
        subtopic: 'การเคลื่อนที่สวนทางกัน (Relative Speed)',
        difficulty: sp.diff,
        question: `รถสองคันอยู่ห่างกัน ${sp.distOrHeadStart} กม. ออกวิ่งสวนทางเข้าหากันพร้อมกันด้วยอัตราเร็ว ${sp.v1} กม./ชม. และ ${sp.v2} กม./ชม. อีกกี่ชั่วโมงรถทั้งสองคันจะวิ่งมาพบกัน`,
        correct: `${hrs} ชั่วโมง`,
        distractors: [`${hrs + 1} ชั่วโมง`, `${Number((hrs + 0.5).toFixed(1))} ชั่วโมง`, `${Math.max(1, hrs - 1)} ชั่วโมง`],
        explanation: `วิ่งสวนทางกันนำอัตราเร็วมาบวกกัน = ${sp.v1} + ${sp.v2} = ${sp.v1 + sp.v2} กม./ชม. เวลาที่พบกัน = ${sp.distOrHeadStart} ÷ ${sp.v1 + sp.v2} = ${hrs} ชั่วโมง`,
        hint: 'อัตราเร็วสัมพัทธ์เมื่อวิ่งสวนทาง = v₁ + v₂',
      });
    } else {
      const hrs = sp.distOrHeadStart / (sp.v2 - sp.v1);
      out.push({
        topic: 'อัตราเร็ว ระยะทาง เวลา',
        subtopic: 'การไล่ทันกัน (Catch-up Motion)',
        difficulty: sp.diff,
        question: `รถคันแรกวิ่งนำหน้าอยู่ ${sp.distOrHeadStart} กม. ด้วยอัตราเร็ว ${sp.v1} กม./ชม. รถคันที่สองวิ่งไล่ตามในเส้นทางเดียวกันด้วยอัตราเร็ว ${sp.v2} กม./ชม. ต้องใช้เวลากี่ชั่วโมงรถคันที่สองจึงจะไล่ทัน`,
        correct: `${hrs} ชั่วโมง`,
        distractors: [`${hrs + 1} ชั่วโมง`, `${hrs + 2} ชั่วโมง`, `${Math.max(0.5, hrs - 1)} ชั่วโมง`],
        explanation: `แต่ละชั่วโมงคันหลังไล่ใกล้เข้ามา ${sp.v2} − ${sp.v1} = ${sp.v2 - sp.v1} กม. ดังนั้นเวลาที่ไล่ทัน = ${sp.distOrHeadStart} ÷ ${sp.v2 - sp.v1} = ${hrs} ชั่วโมง`,
        hint: 'เวลาไล่ทัน = ระยะห่างเริ่มต้น ÷ ผลต่างอัตราเร็ว',
      });
    }
  }

  // 7) Work Rate & Pipes (6 questions: 1 ADVANCED, 3 HARD, 2 EXPERT)
  const workCases: Array<{ diff: Difficulty; a: number; b: number; kind: 'together' | 'drain' }> = [
    { diff: 'ADVANCED', a: 10, b: 15, kind: 'together' },
    { diff: 'HARD', a: 20, b: 30, kind: 'together' },
    { diff: 'HARD', a: 12, b: 24, kind: 'drain' },
    { diff: 'HARD', a: 12, b: 20, kind: 'together' },
    { diff: 'EXPERT', a: 8, b: 24, kind: 'drain' },
    { diff: 'EXPERT', a: 12, b: 20, kind: 'drain' },
  ];
  for (const w of workCases) {
    if (w.kind === 'together') {
      const ans = (w.a * w.b) / (w.a + w.b);
      out.push({
        topic: 'โจทย์ปัญหาการทำงาน',
        subtopic: 'ท่อน้ำเปิดพร้อมกัน / ร่วมมือกันทำงาน',
        difficulty: w.diff,
        question: `ท่อน้ำ A เปิดเพียงท่อเดียวเติมน้ำเต็มถังใน ${w.a} นาที ท่อน้ำ B เปิดเพียงท่อเดียวเติมเต็มใน ${w.b} นาที หากเปิดทั้งสองท่อพร้อมกันน้ำจะเต็มถังในกี่นาที`,
        correct: `${ans} นาที`,
        distractors: [`${(w.a + w.b) / 2} นาที`, `${ans + 2} นาที`, `${Math.max(1, ans - 2)} นาที`],
        explanation: `ใน 1 นาทีเติมรวมกันได้ 1/${w.a} + 1/${w.b} = (${w.a + w.b})/(${w.a * w.b}) ของถัง ดังนั้นใช้เวลาเต็มถัง = ${w.a * w.b} ÷ ${w.a + w.b} = ${ans} นาที`,
        hint: 'ใช้อัตราการทำงานต่อ 1 นาทีบวกกันแล้วกลับเศษส่วน',
      });
    } else {
      const ans = (w.a * w.b) / (w.b - w.a);
      out.push({
        topic: 'โจทย์ปัญหาการทำงาน',
        subtopic: 'ท่อน้ำเข้าและท่อระบายออกพร้อมกัน',
        difficulty: w.diff,
        question: `ท่อน้ำเข้าเติมน้ำเต็มถังใน ${w.a} ชั่วโมง แต่ก้นถังมีท่อระบายน้ำออกจนหมดถังใน ${w.b} ชั่วโมง หากเปิดทั้งสองท่อพร้อมกันขณะถังว่าง จะเต็มถังในกี่ชั่วโมง`,
        correct: `${ans} ชั่วโมง`,
        distractors: [`${w.b - w.a} ชั่วโมง`, `${ans + 6} ชั่วโมง`, `${Math.max(2, ans - 4)} ชั่วโมง`],
        explanation: `ใน 1 ชม. น้ำเพิ่มสุทธิ 1/${w.a} − 1/${w.b} = (${w.b - w.a})/(${w.a * w.b}) ของถัง จึงเต็มใน ${w.a * w.b} ÷ ${w.b - w.a} = ${ans} ชั่วโมง`,
        hint: 'อัตราสุทธิ = อัตราเติมเข้า − อัตราระบายออก',
      });
    }
  }

  // 8) Sequences & Pattern Logic (6 questions: 1 ADVANCED, 3 HARD, 2 EXPERT)
  const seqCases: Array<{ diff: Difficulty; n: number; kind: 'gauss' | 'odd_sum' | 'arith' | 'handshake' }> = [
    { diff: 'ADVANCED', n: 40, kind: 'gauss' },
    { diff: 'HARD', n: 25, kind: 'odd_sum' },
    { diff: 'HARD', n: 15, kind: 'handshake' },
    { diff: 'HARD', n: 100, kind: 'gauss' },
    { diff: 'EXPERT', n: 20, kind: 'arith' },
    { diff: 'EXPERT', n: 18, kind: 'handshake' },
  ];
  for (const sq of seqCases) {
    if (sq.kind === 'gauss') {
      const sum = (sq.n * (sq.n + 1)) / 2;
      out.push({
        topic: 'แบบรูปและความสัมพันธ์',
        subtopic: 'อนุกรมเลขคณิต (ผลบวกเกาส์)',
        difficulty: sq.diff,
        question: `ผลบวกของจำนวนนับตั้งแต่ 1 ถึง ${sq.n} (1 + 2 + 3 + ... + ${sq.n}) มีค่าเท่ากับข้อใด`,
        correct: `${sum.toLocaleString()}`,
        distractors: [`${(sum - sq.n).toLocaleString()}`, `${(sum + sq.n).toLocaleString()}`, `${(sq.n * sq.n).toLocaleString()}`],
        explanation: `ใช้สูตรผลบวกเกาส์ = n(n + 1)/2 = ${sq.n} × ${sq.n + 1} ÷ 2 = ${sum.toLocaleString()}`,
        hint: 'จับคู่หัวท้าย (ต้น + ปลาย) × จำนวนพจน์ ÷ 2',
      });
    } else if (sq.kind === 'odd_sum') {
      const sum = sq.n * sq.n;
      out.push({
        topic: 'แบบรูปและความสัมพันธ์',
        subtopic: 'ผลบวกจำนวนคี่เรียงกัน',
        difficulty: sq.diff,
        question: `ผลบวกของจำนวนคี่ ${sq.n} จำนวนแรก (1 + 3 + 5 + ... + ${2 * sq.n - 1}) มีค่าเท่าใด`,
        correct: `${sum}`,
        distractors: [`${sum - sq.n}`, `${sum + sq.n}`, `${2 * sq.n * sq.n}`],
        explanation: `ผลบวกของจำนวนคี่ n จำนวนแรกเท่ากับ n² เสมอ ดังนั้น ${sq.n}² = ${sum}`,
        hint: 'สังเกตแบบรูป: 1=1², 1+3=2², 1+3+5=3²',
      });
    } else if (sq.kind === 'handshake') {
      const pairs = (sq.n * (sq.n - 1)) / 2;
      out.push({
        topic: 'ความน่าจะเป็นและการนับ',
        subtopic: 'โจทย์จับมือ / การจัดคู่แข่งขันพบกันหมด',
        difficulty: sq.diff,
        question: `การแข่งขันหมากรุกมีผู้เข้าแข่งขัน ${sq.n} คน ทุกคนต้องแข่งพบกันหมดคนละ 1 ครั้ง จะมีการแข่งขันทั้งหมดกี่คู่`,
        correct: `${pairs} คู่`,
        distractors: [`${sq.n * (sq.n - 1)} คู่`, `${pairs + sq.n} คู่`, `${Math.max(1, pairs - sq.n)} คู่`],
        explanation: `จำนวนคู่แบบพบกันหมด = n(n − 1)/2 = ${sq.n} × ${sq.n - 1} ÷ 2 = ${pairs} คู่`,
        hint: 'ใช้สูตร n(n - 1) ÷ 2 เพื่อไม่ให้นับซ้ำคู่ A-B กับ B-A',
      });
    } else {
      // 7, 11, 15, ... a_n = 7 + (n-1)*4
      const a20 = 7 + (sq.n - 1) * 4;
      const sum = (sq.n * (7 + a20)) / 2;
      out.push({
        topic: 'แบบรูปและความสัมพันธ์',
        subtopic: 'ผลรวมลำดับเลขคณิตเพิ่มคงที่',
        difficulty: sq.diff,
        question: `ลำดับเลขคณิต 7, 11, 15, 19, ... จงหาผลบวกของ ${sq.n} พจน์แรก`,
        correct: `${sum}`,
        distractors: [`${a20}`, `${sum - 20}`, `${sum + 40}`],
        explanation: `พจน์ที่ ${sq.n} = 7 + (${sq.n - 1})×4 = ${a20} ผลบวก ${sq.n} พจน์แรก = (${sq.n}/2) × (7 + ${a20}) = ${sum}`,
        hint: 'หาพจน์สุดท้ายก่อน แล้วใช้สูตร (จำนวนพจน์ ÷ 2) × (พจน์แรก + พจน์สุดท้าย)',
      });
    }
  }

  // 9) Charts & Data Interpretation (6 questions: 2 NORMAL, 2 ADVANCED, 2 HARD)
  const chartCases: Array<{ diff: Difficulty; title: string; bars: Array<{ label: string; value: number }>; ask: 'avg' | 'pct' }> = [
    { diff: 'NORMAL', title: 'ยอดขายหนังสือ 4 วัน (เล่ม)', bars: [{ label: 'จ.', value: 32 }, { label: 'อ.', value: 44 }, { label: 'พ.', value: 38 }, { label: 'พฤ.', value: 46 }], ask: 'avg' },
    { diff: 'NORMAL', title: 'คะแนนสอบย่อย 5 ครั้ง', bars: [{ label: 'ครั้ง1', value: 72 }, { label: 'ครั้ง2', value: 80 }, { label: 'ครั้ง3', value: 78 }, { label: 'ครั้ง4', value: 86 }, { label: 'ครั้ง5', value: 84 }], ask: 'avg' },
    { diff: 'ADVANCED', title: 'จำนวนนักเรียนชุมนุม 4 กลุ่ม', bars: [{ label: 'วิทย์', value: 45 }, { label: 'คณิต', value: 60 }, { label: 'หุ่นยนต์', value: 45 }, { label: 'ศิลปะ', value: 50 }], ask: 'pct' },
    { diff: 'ADVANCED', title: 'ปริมาณฝนรายเดือน (มม.)', bars: [{ label: 'พ.ค.', value: 120 }, { label: 'มิ.ย.', value: 150 }, { label: 'ก.ค.', value: 180 }, { label: 'ส.ค.', value: 150 }], ask: 'pct' },
    { diff: 'HARD', title: 'ยอดเงินออม 4 สัปดาห์ (บาท)', bars: [{ label: 'ส.1', value: 180 }, { label: 'ส.2', value: 240 }, { label: 'ส.3', value: 210 }, { label: 'ส.4', value: 330 }], ask: 'avg' },
    { diff: 'HARD', title: 'จำนวนผู้เข้าชมห้องสมุด (คน)', bars: [{ label: 'ป.3', value: 40 }, { label: 'ป.4', value: 50 }, { label: 'ป.5', value: 70 }, { label: 'ป.6', value: 90 }], ask: 'pct' },
  ];
  for (const ch of chartCases) {
    const sum = ch.bars.reduce((acc, b) => acc + b.value, 0);
    if (ch.ask === 'avg') {
      const avg = sum / ch.bars.length;
      out.push({
        topic: 'สถิติและแผนภูมิข้อมูล',
        subtopic: 'การหาค่าเฉลี่ยจากแผนภูมิแท่ง',
        difficulty: ch.diff,
        question: `จากแผนภูมิแท่ง "${ch.title}" จงหาค่าเฉลี่ยของข้อมูลทั้งหมดในแผนภูมิ`,
        correct: `${avg}`,
        distractors: [`${avg + 4}`, `${avg - 4}`, `${sum}`],
        explanation: `ผลรวมข้อมูลทั้งหมด = ${ch.bars.map((b) => b.value).join(' + ')} = ${sum} หารด้วยจำนวน ${ch.bars.length} รายการ ได้ค่าเฉลี่ย = ${avg}`,
        hint: 'นำค่าของแท่งทั้งหมดมารวมกันแล้วหารด้วยจำนวนแท่ง',
        illustration_type: 'chart_table',
        illustration_data: { title: ch.title, bars: ch.bars },
      });
    } else {
      const maxBar = [...ch.bars].sort((a, b) => b.value - a.value)[0];
      const pct = Number(((maxBar.value / sum) * 100).toFixed(1));
      out.push({
        topic: 'สถิติและแผนภูมิข้อมูล',
        subtopic: 'ร้อยละของข้อมูลจากแผนภูมิแท่ง',
        difficulty: ch.diff,
        question: `จากแผนภูมิแท่ง "${ch.title}" รายการ "${maxBar.label}" คิดเป็นร้อยละเท่าใดของผลรวมทั้งหมด`,
        correct: `${pct}%`,
        distractors: [`${Number((pct + 5).toFixed(1))}%`, `${Number((pct - 5).toFixed(1))}%`, `${maxBar.value}%`],
        explanation: `ผลรวมทั้งหมด = ${sum} รายการ ${maxBar.label} มีค่า ${maxBar.value} คิดเป็น (${maxBar.value}/${sum}) × 100 = ${pct}%`,
        hint: 'นำค่าของรายการที่ถาม หารด้วยผลรวมทั้งหมด แล้วคูณ 100',
        illustration_type: 'chart_table',
        illustration_data: { title: ch.title, bars: ch.bars },
      });
    }
  }

  // 10) Competitive Linear Equations, Mixtures & Logic (6 questions: 2 HARD, 4 EXPERT)
  const specialMath: CompactQuestionSeed[] = [
    {
      topic: 'สมการและโจทย์ปัญหา',
      subtopic: 'โจทย์ขาสัตว์ (ไก่และกระต่าย)',
      difficulty: 'HARD',
      question: 'ในฟาร์มแห่งหนึ่งมีไก่และกระต่ายรวมกัน 35 ตัว นับขารวมกันได้ 94 ขา อยากทราบว่ามีกระต่ายกี่ตัว',
      correct: '12 ตัว',
      distractors: ['14 ตัว', '23 ตัว', '18 ตัว'],
      explanation: 'สมมติเป็นไก่ทั้งหมด 35 ตัวจะมี 70 ขา ขาที่เกินมา 94 − 70 = 24 ขา กระต่ายมีขามากกว่าไก่ตัวละ 2 ขา ดังนั้นมีกระต่าย 24 ÷ 2 = 12 ตัว (ไก่ 23 ตัว)',
      hint: 'สมมติให้ทุกตัวเป็นไก่ (2 ขา) แล้วดูจำนวนขาที่เกินมาหารด้วย 2',
    },
    {
      topic: 'สมการและโจทย์ปัญหา',
      subtopic: 'โจทย์คะแนนสอบตอบถูก-หักคะแนนผิด',
      difficulty: 'HARD',
      question: 'ข้อสอบมี 40 ข้อ ตอบถูกได้ข้อละ 3 คะแนน ตอบผิดหักข้อละ 1 คะแนน ถ้านักเรียนทำครบทุกข้อและได้ 88 คะแนน นักเรียนตอบถูกกี่ข้อ',
      correct: '32 ข้อ',
      distractors: ['30 ข้อ', '34 ข้อ', '28 ข้อ'],
      explanation: 'ถ้าถูกหมดได้ 40 × 3 = 120 คะแนน คะแนนที่หายไป 120 − 88 = 32 คะแนน ผิด 1 ข้อคะแนนหาย 3 + 1 = 4 คะแนน ดังนั้นผิด 32 ÷ 4 = 8 ข้อ และถูก 40 − 8 = 32 ข้อ',
      hint: 'เมื่อทำผิด 1 ข้อ คะแนนจะลดลงจากคะแนนเต็ม 3 + 1 = 4 คะแนน',
    },
    {
      topic: 'ร้อยละและสารผสม',
      subtopic: 'ความเข้มข้นของสารละลาย (Mixture)',
      difficulty: 'EXPERT',
      question: 'น้ำเชื่อมเข้มข้น 20% ปริมาตร 300 มล. ต้องเติมน้ำตาลบริสุทธิ์เพิ่มอีกกี่กรัม (สมมติ 1 กรัม ≈ 1 มล.) จึงจะได้น้ำเชื่อมเข้มข้น 25%',
      correct: '20 กรัม',
      distractors: ['15 กรัม', '25 กรัม', '30 กรัม'],
      explanation: 'เดิมมีน้ำตาล 20% × 300 = 60 กรัม เติมน้ำตาล x กรัม: (60 + x)/(300 + x) = 25/100 = 1/4 → 240 + 4x = 300 + x → 3x = 60 → x = 20 กรัม',
      hint: 'ตั้งสมการ (น้ำตาลเดิม + x) ÷ (สารละลายรวมเดิม + x) = 0.25',
    },
    {
      topic: 'สมการและโจทย์ปัญหา',
      subtopic: 'โจทย์อายุหลายช่วงเวลา',
      difficulty: 'EXPERT',
      question: 'เมื่อ 5 ปีที่แล้ว อายุของพี่เป็น 3 เท่าของน้อง และอีก 7 ปีข้างหน้า อายุของพี่จะเป็น 2 เท่าของน้อง ปัจจุบันพี่อายุเท่าใด',
      correct: '41 ปี',
      distractors: ['36 ปี', '38 ปี', '44 ปี'],
      explanation: 'ให้ 5 ปีก่อนน้องอายุ x พี่อายุ 3x จาก 5 ปีก่อนถึงอีก 7 ปีข้างหน้าผ่านไป 12 ปี: 3x + 12 = 2(x + 12) → x = 12 ดังนั้นปัจจุบันพี่อายุ 3(12) + 5 = 41 ปี',
      hint: 'ระยะห่างเวลาระหว่าง 5 ปีก่อนกับอีก 7 ปีข้างหน้าคือ 12 ปี',
    },
    {
      topic: 'ความน่าจะเป็นและการนับ',
      subtopic: 'หลักการคูณและการสร้างจำนวน',
      difficulty: 'EXPERT',
      question: 'จากเลขโดด 1, 2, 3, 4, 5 ต้องการสร้างจำนวนคู่ 3 หลัก โดยห้ามใช้เลขโดดซ้ำกัน จะสร้างได้ทั้งหมดกี่จำนวน',
      correct: '24 จำนวน',
      distractors: ['18 จำนวน', '36 จำนวน', '60 จำนวน'],
      explanation: 'หลักหน่วยต้องเป็นเลขคู่ (2 หรือ 4) เลือกได้ 2 วิธี หลักร้อยเลือกจากเลขที่เหลือได้ 4 วิธี หลักสิบเลือกได้ 3 วิธี รวม 2 × 4 × 3 = 24 จำนวน',
      hint: 'เริ่มเลือกหลักหน่วยที่มีเงื่อนไข (เลขคู่) ก่อน',
    },
    {
      topic: 'ทฤษฎีจำนวนเบื้องต้น',
      subtopic: 'เลขหลักหน่วยของเลขยกกำลัง',
      difficulty: 'EXPERT',
      question: 'เลขโดดในหลักหน่วยของผลลัพธ์ 7²⁰²⁶ เท่ากับเลขใด',
      correct: '9',
      distractors: ['1', '3', '7'],
      explanation: 'หลักหน่วยของ 7ⁿ วนซ้ำทีละ 4 ตัวคือ 7, 9, 3, 1 นำ 2026 ÷ 4 เหลือเศษ 2 ตรงกับลำดับที่ 2 คือเลข 9',
      hint: 'หาแบบรูปวนซ้ำของหลักหน่วย 7¹, 7², 7³, 7⁴ แล้วนำเลขชี้กำลังหารด้วย 4 ดูเศษ',
    },
  ];
  out.push(...specialMath);

  return out;
}
