// คลังข้อสอบอ่านแผนภูมิ/กราฟ/ตาราง: 60 ข้อ (ป.4 20 ข้อ, ป.5 20 ข้อ, ป.6 20 ข้อ)
// วิชา: คณิตศาสตร์ วิทยาศาสตร์ สังคมศึกษา | รูปแบบ: แผนภูมิแท่ง กราฟเส้น แผนภูมิวงกลม ตาราง
// คำตอบทุกข้อคำนวณจาก chart.values โดยตรงตอนสร้างข้อ (ตัวช่วยด้านล่าง) จึงตรวจซ้ำได้เสมอ
// แผนภูมิวงกลมทุกชุดผลรวมค่า = 100 (ร้อยละ) ข้อมูลเป็นสถานการณ์ในห้องเรียน/การสำรวจจำลอง

export interface ChartQuestion {
  id: string;
  grade: 'P4' | 'P5' | 'P6';
  subject: 'math' | 'science' | 'social';
  chart: {
    kind: 'bar' | 'line' | 'pie' | 'table';
    titleTh: string;
    unitTh: string;
    labels: string[];
    values: number[];
  };
  questionTh: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanationTh: string;
}

type Grade = ChartQuestion['grade'];
type Subject = ChartQuestion['subject'];
type Kind = ChartQuestion['chart']['kind'];
// ลำดับอาร์กิวเมนต์พื้นฐานของตัวช่วยสร้างข้อทุกตัว:
// [id, grade, subject, kind, titleTh, unitTh, labels, values]
type BaseArgs = [id: string, grade: Grade, subject: Subject, kind: Kind, titleTh: string, unitTh: string, labels: string[], values: number[]];

const KIND_TH: Record<Kind, string> = {
  bar: 'แผนภูมิแท่ง',
  line: 'กราฟเส้น',
  pie: 'แผนภูมิวงกลม',
  table: 'ตาราง',
};

const fmt = (n: number): string =>
  Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 100) / 100);

// ตำแหน่งตัวเลือกที่ถูกหมุนตามเลขท้าย id ให้กระจายครบทั้ง 4 ตำแหน่ง
const slotOf = (id: string): number => {
  const m = id.match(/(\d+)$/);
  return m ? (Number(m[1]) - 1) % 4 : 0;
};

function place(id: string, correct: string, distractors: string[]): Pick<ChartQuestion, 'choices' | 'correctIndex'> {
  const uniq = [...new Set(distractors.filter((d) => d !== correct))];
  if (uniq.length < 3) throw new Error(`chartBank ${id}: ตัวเลือกหลอกไม่พอ/ซ้ำกับคำตอบ`);
  const choices = uniq.slice(0, 3);
  const correctIndex = slotOf(id);
  choices.splice(correctIndex, 0, correct);
  return { choices: choices as [string, string, string, string], correctIndex };
}

function numericPlace(id: string, answer: number, suffix: string): Pick<ChartQuestion, 'choices' | 'correctIndex'> {
  const step =
    Math.abs(answer) >= 1000 ? 100 :
    Math.abs(answer) >= 500 ? 50 :
    Math.abs(answer) >= 100 ? 20 :
    Math.abs(answer) >= 50 ? 10 :
    Math.abs(answer) >= 20 ? 5 :
    Math.abs(answer) >= 10 ? 2 : 1;
  const raw = [answer - step, answer + step, answer + 2 * step];
  const distractors = raw.map((v) => (v <= 0 && answer > 0 ? answer + 3 * step + Math.abs(v) : v));
  return place(id, `${fmt(answer)}${suffix}`, distractors.map((v) => `${fmt(v)}${suffix}`));
}

function build(a: BaseArgs, questionTh: string, placed: Pick<ChartQuestion, 'choices' | 'correctIndex'>, explanationTh: string): ChartQuestion {
  const [id, grade, subject, kind, titleTh, unitTh, labels, values] = a;
  if (labels.length !== values.length || labels.length < 3) throw new Error(`chartBank ${id}: labels/values ไม่ตรงกัน`);
  if (kind === 'pie' && values.reduce((s, v) => s + v, 0) !== 100) throw new Error(`chartBank ${id}: แผนภูมิวงกลมรวมไม่เท่ากับ 100`);
  return { id, grade, subject, chart: { kind, titleTh, unitTh, labels, values }, questionTh, ...placed, explanationTh };
}

const head = (a: BaseArgs): string => `จาก${KIND_TH[a[3]]}เรื่อง “${a[4]}”`;
const unitSuffix = (a: BaseArgs): string => (a[3] === 'pie' ? '%' : ` ${a[5]}`);

// ---------- ตัวช่วยสร้างข้อ: คำตอบคำนวณจาก values เสมอ ----------
const q = {
  max: (...a: BaseArgs): ChartQuestion => {
    const values = a[7];
    const i = values.indexOf(Math.max(...values));
    return build(a, `${head(a)} รายการใดมีค่ามากที่สุด?`,
      place(a[0], a[6][i], a[6].filter((_, j) => j !== i)),
      `${a[6][i]} มีค่าสูงสุด คือ ${fmt(values[i])}${unitSuffix(a)}`);
  },
  min: (...a: BaseArgs): ChartQuestion => {
    const values = a[7];
    const i = values.indexOf(Math.min(...values));
    return build(a, `${head(a)} รายการใดมีค่าน้อยที่สุด?`,
      place(a[0], a[6][i], a[6].filter((_, j) => j !== i)),
      `${a[6][i]} มีค่าต่ำสุด คือ ${fmt(values[i])}${unitSuffix(a)}`);
  },
  second: (...a: BaseArgs): ChartQuestion => {
    const sorted = [...a[7]].sort((x, y) => y - x);
    const i = a[7].indexOf(sorted[1]);
    return build(a, `${head(a)} รายการใดมีค่ามากเป็นอันดับที่ 2?`,
      place(a[0], a[6][i], a[6].filter((_, j) => j !== i)),
      `ค่าสูงสุดคือ ${fmt(sorted[0])}${unitSuffix(a)} รองลงมาคือ ${a[6][i]} ${fmt(sorted[1])}${unitSuffix(a)}`);
  },
  value: (i: number, ...a: BaseArgs): ChartQuestion =>
    build(a, `${head(a)} ${a[6][i]}มีค่าเท่าใด?`,
      numericPlace(a[0], a[7][i], unitSuffix(a)),
      `อ่านค่าของ${a[6][i]}ได้ ${fmt(a[7][i])}${unitSuffix(a)}`),
  diff: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const d = Math.abs(a[7][i] - a[7][j]);
    const suffix = a[3] === 'pie' ? ' จุดร้อยละ' : ` ${a[5]}`;
    return build(a, `${head(a)} ${a[6][i]}กับ${a[6][j]}มีค่าต่างกันเท่าใด?`,
      numericPlace(a[0], d, suffix),
      `${a[6][i]} ${fmt(a[7][i])} และ${a[6][j]} ${fmt(a[7][j])} ต่างกัน ${fmt(Math.max(a[7][i], a[7][j]))} − ${fmt(Math.min(a[7][i], a[7][j]))} = ${fmt(d)}${suffix}`);
  },
  range: (...a: BaseArgs): ChartQuestion => {
    const hi = Math.max(...a[7]);
    const lo = Math.min(...a[7]);
    return build(a, `${head(a)} ค่าสูงสุดกับค่าต่ำสุดต่างกันเท่าใด?`,
      numericPlace(a[0], hi - lo, ` ${a[5]}`),
      `สูงสุด ${fmt(hi)} ${a[5]} ต่ำสุด ${fmt(lo)} ${a[5]} ต่างกัน ${fmt(hi)} − ${fmt(lo)} = ${fmt(hi - lo)} ${a[5]}`);
  },
  sumAll: (...a: BaseArgs): ChartQuestion => {
    const total = a[7].reduce((s, v) => s + v, 0);
    return build(a, `${head(a)} ทุกรายการรวมกันเป็นเท่าใด?`,
      numericPlace(a[0], total, ` ${a[5]}`),
      `${a[7].map(fmt).join(' + ')} = ${fmt(total)} ${a[5]}`);
  },
  sumTwo: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const total = a[7][i] + a[7][j];
    return build(a, `${head(a)} ${a[6][i]}กับ${a[6][j]}รวมกันเป็นเท่าใด?`,
      numericPlace(a[0], total, ` ${a[5]}`),
      `${fmt(a[7][i])} + ${fmt(a[7][j])} = ${fmt(total)} ${a[5]}`);
  },
  avg: (...a: BaseArgs): ChartQuestion => {
    const total = a[7].reduce((s, v) => s + v, 0);
    const mean = total / a[7].length;
    return build(a, `${head(a)} ค่าเฉลี่ยของทุกรายการเป็นเท่าใด?`,
      numericPlace(a[0], mean, ` ${a[5]}`),
      `ผลรวม ${a[7].map(fmt).join(' + ')} = ${fmt(total)} หารด้วย ${a[7].length} รายการ ได้ ${fmt(total)} ÷ ${a[7].length} = ${fmt(mean)} ${a[5]}`);
  },
  median: (...a: BaseArgs): ChartQuestion => {
    const sorted = [...a[7]].sort((x, y) => x - y);
    const mid = Math.floor(sorted.length / 2);
    const med = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return build(a, `${head(a)} ค่ามัธยฐานของข้อมูลชุดนี้คือเท่าใด?`,
      numericPlace(a[0], med, ` ${a[5]}`),
      `เรียงข้อมูลจากน้อยไปมากได้ ${sorted.map(fmt).join(', ')} ค่ากลางคือ ${fmt(med)} ${a[5]}`);
  },
  countAbove: (threshold: number, ...a: BaseArgs): ChartQuestion => {
    const hit = a[6].filter((_, i) => a[7][i] > threshold);
    const suffix = a[3] === 'pie' ? '%' : ` ${a[5]}`;
    return build(a, `${head(a)} มีกี่รายการที่มีค่ามากกว่า ${fmt(threshold)}${suffix}?`,
      numericPlace(a[0], hit.length, ' รายการ'),
      `รายการที่มากกว่า ${fmt(threshold)}${suffix} คือ ${hit.join(', ')} รวม ${hit.length} รายการ`);
  },
  times: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const t = a[7][i] / a[7][j];
    return build(a, `${head(a)} ${a[6][i]}มีค่าเป็นกี่เท่าของ${a[6][j]}?`,
      numericPlace(a[0], t, ' เท่า'),
      `${fmt(a[7][i])} ÷ ${fmt(a[7][j])} = ${fmt(t)} ดังนั้น${a[6][i]}เป็น ${fmt(t)} เท่าของ${a[6][j]}`);
  },
  increase: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const d = a[7][j] - a[7][i];
    return build(a, `${head(a)} จาก${a[6][i]}ถึง${a[6][j]} ค่าเพิ่มขึ้นเท่าใด?`,
      numericPlace(a[0], d, ` ${a[5]}`),
      `${fmt(a[7][j])} − ${fmt(a[7][i])} = ${fmt(d)} ${a[5]}`);
  },
  pctIncrease: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const pct = ((a[7][j] - a[7][i]) / a[7][i]) * 100;
    return build(a, `${head(a)} จาก${a[6][i]}ถึง${a[6][j]} ค่าเพิ่มขึ้นร้อยละเท่าใด?`,
      numericPlace(a[0], pct, '%'),
      `เพิ่มขึ้น ${fmt(a[7][j])} − ${fmt(a[7][i])} = ${fmt(a[7][j] - a[7][i])} คิดเป็น (${fmt(a[7][j] - a[7][i])} ÷ ${fmt(a[7][i])}) × 100 = ร้อยละ ${fmt(pct)}`);
  },
  combinedPie: (i: number, j: number, ...a: BaseArgs): ChartQuestion => {
    const total = a[7][i] + a[7][j];
    return build(a, `${head(a)} ${a[6][i]}กับ${a[6][j]}รวมกันคิดเป็นร้อยละเท่าใด?`,
      numericPlace(a[0], total, '%'),
      `${fmt(a[7][i])}% + ${fmt(a[7][j])}% = ${fmt(total)}%`);
  },
  pieCount: (i: number, total: number, totalUnitTh: string, ...a: BaseArgs): ChartQuestion => {
    const n = (a[7][i] / 100) * total;
    return build(a, `${head(a)} ถ้าทั้งหมดมี ${fmt(total)} ${totalUnitTh} ${a[6][i]}คิดเป็นเท่าใด?`,
      numericPlace(a[0], n, ` ${totalUnitTh}`),
      `${a[6][i]}คิดเป็นร้อยละ ${fmt(a[7][i])} ของ ${fmt(total)} ${totalUnitTh} คือ ${fmt(a[7][i])} ÷ 100 × ${fmt(total)} = ${fmt(n)} ${totalUnitTh}`);
  },
  share: (i: number, ...a: BaseArgs): ChartQuestion => {
    const total = a[7].reduce((s, v) => s + v, 0);
    const pct = (a[7][i] / total) * 100;
    return build(a, `${head(a)} ${a[6][i]}คิดเป็นร้อยละเท่าใดของทั้งหมด?`,
      numericPlace(a[0], pct, '%'),
      `ทั้งหมด ${a[7].map(fmt).join(' + ')} = ${fmt(total)} ${a[5]} ดังนั้น${a[6][i]}คิดเป็น (${fmt(a[7][i])} ÷ ${fmt(total)}) × 100 = ร้อยละ ${fmt(pct)}`);
  },
  trend: (...a: BaseArgs): ChartQuestion => {
    const v = a[7];
    const up = v.every((x, i) => i === 0 || x > v[i - 1]);
    const down = v.every((x, i) => i === 0 || x < v[i - 1]);
    const correct = up ? 'เพิ่มขึ้นอย่างต่อเนื่อง' : down ? 'ลดลงอย่างต่อเนื่อง' : 'เพิ่มขึ้นแล้วลดลง';
    const all = ['เพิ่มขึ้นอย่างต่อเนื่อง', 'ลดลงอย่างต่อเนื่อง', 'คงที่ตลอด', 'เพิ่มขึ้นแล้วลดลง'];
    return build(a, `${head(a)} แนวโน้มของข้อมูลเป็นอย่างไร?`,
      place(a[0], correct, all.filter((t) => t !== correct)),
      `ค่าตามลำดับคือ ${v.map(fmt).join(', ')} ${a[5]} จึง${correct} จาก ${fmt(v[0])} เป็น ${fmt(v[v.length - 1])} ${a[5]}`);
  },
};

export const CHART_QUESTIONS: ChartQuestion[] = [
  // ================= ป.4 (20 ข้อ) =================
  q.max('chart-p4-01', 'P4', 'math', 'bar', 'ผลไม้ที่นักเรียนในห้องชอบ', 'คน', ['มะม่วง', 'ส้ม', 'แอปเปิล', 'กล้วย'], [18, 12, 9, 15]),
  q.value(2, 'chart-p4-02', 'P4', 'math', 'bar', 'หนังสือที่นักเรียนยืมจากห้องสมุดในหนึ่งสัปดาห์', 'เล่ม', ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์'], [24, 18, 30, 21, 27]),
  q.max('chart-p4-03', 'P4', 'science', 'line', 'อุณหภูมิอากาศในหนึ่งวัน', 'องศาเซลเซียส', ['เวลา 06.00 น.', 'เวลา 09.00 น.', 'เวลา 12.00 น.', 'เวลา 15.00 น.', 'เวลา 18.00 น.'], [24, 27, 31, 33, 29]),
  q.min('chart-p4-04', 'P4', 'science', 'table', 'สัตว์เลี้ยงในสวนของโรงเรียน', 'ตัว', ['นก', 'ปลา', 'กระต่าย', 'เต่า'], [12, 20, 6, 8]),
  q.max('chart-p4-05', 'P4', 'social', 'pie', 'วิธีเดินทางมาโรงเรียนของนักเรียน', 'ร้อยละ', ['เดิน', 'จักรยาน', 'รถยนต์', 'รถโรงเรียน'], [20, 25, 15, 40]),
  q.diff(2, 1, 'chart-p4-06', 'P4', 'math', 'table', 'คะแนนรวมของนักเรียนแต่ละกลุ่ม', 'คะแนน', ['กลุ่ม A', 'กลุ่ม B', 'กลุ่ม C', 'กลุ่ม D'], [85, 72, 90, 78]),
  q.increase(0, 4, 'chart-p4-07', 'P4', 'science', 'line', 'ความสูงของต้นทานตะวัน', 'เซนติเมตร', ['สัปดาห์ที่ 1', 'สัปดาห์ที่ 2', 'สัปดาห์ที่ 3', 'สัปดาห์ที่ 4', 'สัปดาห์ที่ 5'], [10, 18, 27, 38, 50]),
  q.value(1, 'chart-p4-08', 'P4', 'social', 'pie', 'กิจกรรมยามว่างที่นักเรียนชอบ', 'ร้อยละ', ['อ่านหนังสือ', 'เล่นกีฬา', 'เล่นดนตรี', 'วาดภาพ'], [30, 25, 20, 25]),
  q.max('chart-p4-09', 'P4', 'math', 'pie', 'สีที่นักเรียนในห้องชอบ', 'ร้อยละ', ['สีแดง', 'สีน้ำเงิน', 'สีเขียว', 'สีเหลือง'], [40, 30, 20, 10]),
  q.sumAll('chart-p4-10', 'P4', 'social', 'table', 'จำนวนนักเรียนแต่ละชั้น', 'คน', ['ชั้น ป.1', 'ชั้น ป.2', 'ชั้น ป.3', 'ชั้น ป.4'], [120, 110, 130, 100]),
  q.diff(3, 0, 'chart-p4-11', 'P4', 'science', 'bar', 'ปริมาณน้ำฝนรายเดือนที่โรงเรียนวัดได้', 'มิลลิเมตร', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน'], [10, 15, 25, 40]),
  q.avg('chart-p4-12', 'P4', 'math', 'line', 'เงินออมของนักเรียนรายสัปดาห์', 'บาท', ['สัปดาห์ที่ 1', 'สัปดาห์ที่ 2', 'สัปดาห์ที่ 3', 'สัปดาห์ที่ 4', 'สัปดาห์ที่ 5'], [50, 80, 110, 150, 200]),
  q.second('chart-p4-13', 'P4', 'social', 'bar', 'จำนวนร้านค้าในตลาดชุมชน', 'ร้าน', ['ร้านผัก', 'ร้านผลไม้', 'ร้านอาหาร', 'ร้านเสื้อผ้า'], [15, 12, 20, 9]),
  q.countAbove(10, 'chart-p4-14', 'P4', 'science', 'table', 'จำนวนเมล็ดที่งอกในแต่ละถาด', 'เมล็ด', ['ถาดที่ 1', 'ถาดที่ 2', 'ถาดที่ 3', 'ถาดที่ 4'], [8, 12, 10, 14]),
  q.times(1, 2, 'chart-p4-15', 'P4', 'math', 'bar', 'ลูกบอลแต่ละสีในห้องพละ', 'ลูก', ['สีแดง', 'สีน้ำเงิน', 'สีเขียว', 'สีเหลือง'], [16, 24, 8, 20]),
  q.value(3, 'chart-p4-16', 'P4', 'social', 'line', 'ผู้เข้าชมห้องสมุดชุมชนในหนึ่งสัปดาห์', 'คน', ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์'], [40, 55, 48, 62, 70]),
  q.combinedPie(1, 2, 'chart-p4-17', 'P4', 'science', 'pie', 'สัดส่วนอาหารของกระต่ายในหนึ่งวัน', 'ร้อยละ', ['หญ้าแห้ง', 'ผักสด', 'ผลไม้'], [50, 30, 20]),
  q.sumTwo(1, 2, 'chart-p4-18', 'P4', 'math', 'table', 'จำนวนนักเรียนในแต่ละชมรม', 'คน', ['ชมรมดนตรี', 'ชมรมกีฬา', 'ชมรมศิลปะ', 'ชมรมวิทยาศาสตร์'], [28, 35, 22, 25]),
  q.range('chart-p4-19', 'P4', 'social', 'bar', 'จำนวนครัวเรือนในหมู่บ้านจำลอง', 'ครัวเรือน', ['หมู่ที่ 1', 'หมู่ที่ 2', 'หมู่ที่ 3', 'หมู่ที่ 4'], [320, 280, 410, 350]),
  q.trend('chart-p4-20', 'P4', 'science', 'line', 'ระดับน้ำในถังเก็บน้ำของโรงเรียน', 'เซนติเมตร', ['วันที่ 1', 'วันที่ 2', 'วันที่ 3', 'วันที่ 4', 'วันที่ 5'], [60, 55, 48, 40, 35]),

  // ================= ป.5 (20 ข้อ) =================
  q.avg('chart-p5-01', 'P5', 'math', 'bar', 'ยอดขายขนมของสหกรณ์โรงเรียนในหนึ่งสัปดาห์', 'ชิ้น', ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์'], [120, 150, 135, 180, 165]),
  q.range('chart-p5-02', 'P5', 'science', 'line', 'อุณหภูมิเฉลี่ยรายเดือนที่โรงเรียนวัดได้', 'องศาเซลเซียส', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน', 'เดือนพฤษภาคม', 'เดือนมิถุนายน'], [26, 28, 30, 32, 31, 29]),
  q.combinedPie(0, 1, 'chart-p5-03', 'P5', 'social', 'pie', 'อาชีพของผู้ปกครองจากการสำรวจในห้องเรียน', 'ร้อยละ', ['ค้าขาย', 'เกษตรกร', 'รับราชการ', 'รับจ้าง'], [35, 25, 20, 20]),
  q.second('chart-p5-04', 'P5', 'math', 'table', 'คะแนนเฉลี่ยของห้องในแต่ละวิชา', 'คะแนน', ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์', 'ภาษาอังกฤษ', 'สังคมศึกษา'], [78, 85, 82, 75, 80]),
  q.sumAll('chart-p5-05', 'P5', 'science', 'bar', 'ปริมาณน้ำฝนรายเดือนที่โรงเรียนวัดได้', 'มิลลิเมตร', ['เดือนพฤษภาคม', 'เดือนมิถุนายน', 'เดือนกรกฎาคม', 'เดือนสิงหาคม', 'เดือนกันยายน'], [120, 180, 210, 240, 150]),
  q.max('chart-p5-06', 'P5', 'social', 'bar', 'ผู้โดยสารรถประจำทางจำลองแต่ละสายในหนึ่งวัน', 'คน', ['สาย A', 'สาย B', 'สาย C', 'สาย D'], [450, 380, 520, 410]),
  q.increase(0, 4, 'chart-p5-07', 'P5', 'math', 'line', 'ระยะทางวิ่งสะสมของนักเรียนในหนึ่งสัปดาห์', 'กิโลเมตร', ['วันที่ 1', 'วันที่ 2', 'วันที่ 3', 'วันที่ 4', 'วันที่ 5'], [2, 5, 9, 14, 20]),
  q.max('chart-p5-08', 'P5', 'science', 'table', 'ร้อยละของเมล็ดที่งอกที่อุณหภูมิต่างกัน', 'ร้อยละ', ['อุณหภูมิ 20 องศาเซลเซียส', 'อุณหภูมิ 25 องศาเซลเซียส', 'อุณหภูมิ 30 องศาเซลเซียส', 'อุณหภูมิ 35 องศาเซลเซียส'], [40, 65, 85, 60]),
  q.value(4, 'chart-p5-09', 'P5', 'social', 'line', 'จำนวนนักท่องเที่ยวในชุมชนจำลองรายเดือน', 'คน', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน', 'เดือนพฤษภาคม', 'เดือนมิถุนายน'], [800, 950, 1100, 1050, 1200, 1350]),
  q.pieCount(0, 5000, 'บาท', 'chart-p5-10', 'P5', 'math', 'pie', 'การใช้งบประมาณห้องเรียน', 'ร้อยละ', ['สื่อการเรียน', 'หนังสือ', 'อุปกรณ์', 'กิจกรรม'], [40, 30, 20, 10]),
  q.times(1, 2, 'chart-p5-11', 'P5', 'science', 'bar', 'ปริมาณน้ำที่ต้นไม้แต่ละต้นใช้ในหนึ่งสัปดาห์', 'ลิตร', ['ต้นที่ 1', 'ต้นที่ 2', 'ต้นที่ 3', 'ต้นที่ 4'], [12, 18, 9, 15]),
  q.sumTwo(0, 2, 'chart-p5-12', 'P5', 'social', 'table', 'จำนวนหนังสือในห้องสมุดโรงเรียน', 'เล่ม', ['นิทาน', 'การ์ตูน', 'วิทยาศาสตร์', 'ประวัติศาสตร์'], [340, 260, 180, 120]),
  q.avg('chart-p5-13', 'P5', 'math', 'bar', 'จำนวนไข่ที่ร้านชุมชนจำลองขายได้', 'ฟอง', ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี'], [96, 120, 108, 132]),
  q.increase(0, 5, 'chart-p5-14', 'P5', 'science', 'line', 'จำนวนผีเสื้อที่นับได้ในสวนโรงเรียน', 'ตัว', ['สัปดาห์ที่ 1', 'สัปดาห์ที่ 2', 'สัปดาห์ที่ 3', 'สัปดาห์ที่ 4', 'สัปดาห์ที่ 5', 'สัปดาห์ที่ 6'], [20, 28, 35, 50, 64, 80]),
  q.countAbove(25, 'chart-p5-15', 'P5', 'social', 'pie', 'สัดส่วนขยะรีไซเคิลที่แต่ละชั้นเก็บได้', 'ร้อยละ', ['ชั้น ป.4', 'ชั้น ป.5', 'ชั้น ป.6', 'ชั้น ม.1'], [20, 30, 35, 15]),
  q.share(0, 'chart-p5-16', 'P5', 'math', 'table', 'จำนวนนักเรียนในแต่ละชมรม', 'คน', ['ชมรมดนตรี', 'ชมรมกีฬา', 'ชมรมศิลปะ', 'ชมรมคอมพิวเตอร์'], [45, 60, 30, 15]),
  q.value(0, 'chart-p5-17', 'P5', 'science', 'pie', 'ส่วนประกอบของดินตัวอย่างในห้องทดลอง', 'ร้อยละ', ['ทราย', 'ดินเหนียว', 'อินทรียวัตถุ', 'น้ำ'], [45, 30, 15, 10]),
  q.increase(0, 5, 'chart-p5-18', 'P5', 'social', 'line', 'ราคาข้าวสารจำลองรายเดือน', 'บาทต่อกิโลกรัม', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน', 'เดือนพฤษภาคม', 'เดือนมิถุนายน'], [32, 34, 33, 36, 38, 40]),
  q.range('chart-p5-19', 'P5', 'math', 'bar', 'คะแนนรวมของแต่ละทีมในการแข่งขัน', 'คะแนน', ['ทีม A', 'ทีม B', 'ทีม C', 'ทีม D'], [240, 210, 270, 225]),
  q.diff(2, 0, 'chart-p5-20', 'P5', 'science', 'table', 'อัตราการเต้นของหัวใจหลังทำกิจกรรมต่างกัน', 'ครั้งต่อนาที', ['นั่งพัก', 'เดิน', 'วิ่ง', 'ปั่นจักรยาน'], [72, 88, 130, 110]),

  // ================= ป.6 (20 ข้อ) =================
  q.avg('chart-p6-01', 'P6', 'math', 'bar', 'ยอดขายของร้านจำลองรายไตรมาส', 'ชิ้น', ['ไตรมาสที่ 1', 'ไตรมาสที่ 2', 'ไตรมาสที่ 3', 'ไตรมาสที่ 4'], [240, 300, 270, 390]),
  q.median('chart-p6-02', 'P6', 'science', 'line', 'อุณหภูมิเฉลี่ยรายเดือนที่โรงเรียนวัดได้', 'องศาเซลเซียส', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน', 'เดือนพฤษภาคม'], [26, 28, 31, 29, 27]),
  q.pieCount(0, 2000, 'ไร่', 'chart-p6-03', 'P6', 'social', 'pie', 'การใช้ที่ดินในตำบลจำลอง', 'ร้อยละ', ['พื้นที่เกษตร', 'ที่อยู่อาศัย', 'ป่าไม้', 'แหล่งน้ำ'], [45, 25, 20, 10]),
  q.median('chart-p6-04', 'P6', 'math', 'table', 'คะแนนสอบของนักเรียน 5 คน', 'คะแนน', ['นักเรียนคนที่ 1', 'นักเรียนคนที่ 2', 'นักเรียนคนที่ 3', 'นักเรียนคนที่ 4', 'นักเรียนคนที่ 5'], [68, 75, 82, 90, 85]),
  q.sumAll('chart-p6-05', 'P6', 'science', 'bar', 'ปริมาณน้ำฝนรายเดือนที่โรงเรียนวัดได้', 'มิลลิเมตร', ['เดือนมิถุนายน', 'เดือนกรกฎาคม', 'เดือนสิงหาคม', 'เดือนกันยายน', 'เดือนตุลาคม'], [80, 140, 220, 260, 180]),
  q.pctIncrease(0, 3, 'chart-p6-06', 'P6', 'social', 'bar', 'ประชากรชุมชนจำลองรายปี', 'คน', ['ปี พ.ศ. 2565', 'ปี พ.ศ. 2566', 'ปี พ.ศ. 2567', 'ปี พ.ศ. 2568'], [4000, 4400, 4800, 5200]),
  q.pctIncrease(0, 4, 'chart-p6-07', 'P6', 'math', 'line', 'มูลค่าเงินออมจำลองรายเดือน', 'บาท', ['เดือนที่ 1', 'เดือนที่ 2', 'เดือนที่ 3', 'เดือนที่ 4', 'เดือนที่ 5'], [2000, 2200, 2400, 2600, 3000]),
  q.second('chart-p6-08', 'P6', 'science', 'table', 'ความเร็วสูงสุดโดยประมาณของสัตว์บางชนิด', 'กิโลเมตรต่อชั่วโมง', ['เสือ', 'ม้า', 'ชีตาห์', 'สิงโต'], [60, 70, 100, 80]),
  q.countAbove(1700, 'chart-p6-09', 'P6', 'social', 'line', 'จำนวนนักท่องเที่ยวในเมืองจำลองรายเดือน', 'คน', ['เดือนมกราคม', 'เดือนกุมภาพันธ์', 'เดือนมีนาคม', 'เดือนเมษายน', 'เดือนพฤษภาคม', 'เดือนมิถุนายน'], [1200, 1500, 1800, 1650, 2100, 2400]),
  q.combinedPie(0, 2, 'chart-p6-10', 'P6', 'math', 'pie', 'ค่าใช้จ่ายของครอบครัวจำลองในหนึ่งเดือน', 'ร้อยละ', ['อาหาร', 'ที่พักอาศัย', 'การเดินทาง', 'อื่น ๆ'], [40, 25, 20, 15]),
  q.times(2, 3, 'chart-p6-11', 'P6', 'science', 'bar', 'ไฟฟ้าที่ผลิตได้จากแหล่งพลังงานจำลองในหนึ่งวัน', 'หน่วย', ['แสงอาทิตย์', 'ลม', 'น้ำ', 'ชีวมวล'], [360, 240, 480, 120]),
  q.range('chart-p6-12', 'P6', 'social', 'table', 'รายได้ของชุมชนจำลองแยกตามอาชีพในหนึ่งปี', 'พันบาท', ['เกษตรกรรม', 'ค้าขาย', 'ท่องเที่ยว', 'หัตถกรรม'], [850, 620, 980, 450]),
  q.share(4, 'chart-p6-13', 'P6', 'math', 'bar', 'จำนวนผู้สมัครเรียนพิเศษแยกตามวิชา', 'คน', ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์', 'ภาษาอังกฤษ', 'สังคมศึกษา'], [180, 240, 210, 270, 300]),
  q.trend('chart-p6-14', 'P6', 'science', 'line', 'ค่าที่วัดได้จากเครื่องวัดก๊าซจำลองรายปี', 'ส่วนในล้านส่วน', ['ปีที่ 1', 'ปีที่ 2', 'ปีที่ 3', 'ปีที่ 4', 'ปีที่ 5'], [410, 415, 420, 425, 430]),
  q.diff(0, 3, 'chart-p6-15', 'P6', 'social', 'pie', 'วิธีเดินทางของคนในเมืองจำลอง', 'ร้อยละ', ['รถยนต์', 'รถไฟฟ้า', 'รถโดยสารประจำทาง', 'จักรยาน'], [35, 30, 20, 15]),
  q.avg('chart-p6-16', 'P6', 'math', 'table', 'คะแนนเฉลี่ยของนักเรียนแต่ละกลุ่ม', 'คะแนน', ['กลุ่ม A', 'กลุ่ม B', 'กลุ่ม C', 'กลุ่ม D', 'กลุ่ม E'], [88, 76, 94, 82, 90]),
  q.pctIncrease(0, 2, 'chart-p6-17', 'P6', 'science', 'bar', 'ความสูงเฉลี่ยของต้นพืชหลังทดลอง 4 สัปดาห์', 'เซนติเมตร', ['กลุ่มควบคุม', 'ปุ๋ยสูตร A', 'ปุ๋ยสูตร B', 'ปุ๋ยสูตร C'], [12, 18, 24, 15]),
  q.combinedPie(0, 1, 'chart-p6-18', 'P6', 'social', 'pie', 'สัดส่วนผู้ใช้บริการห้องสมุดชุมชนจำลอง', 'ร้อยละ', ['นักเรียน', 'ครู', 'ผู้ปกครอง', 'ประชาชนทั่วไป'], [50, 20, 15, 15]),
  q.pctIncrease(0, 4, 'chart-p6-19', 'P6', 'math', 'line', 'จำนวนสมาชิกชมรมวิทยาศาสตร์รายปี', 'คน', ['ปีที่ 1', 'ปีที่ 2', 'ปีที่ 3', 'ปีที่ 4', 'ปีที่ 5'], [40, 55, 70, 85, 100]),
  q.countAbove(6, 'chart-p6-20', 'P6', 'science', 'table', 'ค่า pH ของน้ำตัวอย่างในห้องทดลอง', 'ค่า pH', ['ตัวอย่าง A', 'ตัวอย่าง B', 'ตัวอย่าง C', 'ตัวอย่าง D', 'ตัวอย่าง E'], [6, 7, 5, 8, 7]),
];

/** ชุดข้อที่เหมาะกับระดับชั้น: ป.4 เห็นเฉพาะข้อ ป.4, ป.5 เห็น ป.4+ป.5, ป.6 เห็นทั้งหมด */
export function chartPoolForGrade(grade: Grade): ChartQuestion[] {
  const order: Record<Grade, number> = { P4: 0, P5: 1, P6: 2 };
  return CHART_QUESTIONS.filter((item) => order[item.grade] <= order[grade]);
}
