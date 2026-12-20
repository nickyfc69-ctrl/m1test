/**
 * Illustration inference engine for MATH + APTITUDE questions.
 *
 * Deterministically infers a parametric illustration (type + data) from the
 * question stem alone. Design rules:
 *
 * - `choices` / the correct answer are NEVER read. Every numeric label in the
 *   emitted `data` is copied from a value that literally appears in the stem
 *   (Thai or Arabic numerals), so a diagram cannot leak the answer.
 * - The quantity being asked for is always labelled '?' (unknown), never with
 *   a computed value. Derived values (e.g. radius from a given diameter,
 *   remainder percent, per-unit ratio value, next sequence term, opposite
 *   cube-net face, mirrored grid position) are never emitted.
 * - When the stem references a figure/table whose data is not present in the
 *   text, or parsing is ambiguous, the engine returns null rather than
 *   inventing a diagram.
 * - Pure arithmetic drill, algebra manipulation and property-recall items
 *   (odd-one-out etc.) get no illustration.
 *
 * `category: 'must'`    – the figure carries the problem (geometry figure,
 *                         chart/table data, fraction model, coordinate grid,
 *                         pattern/spatial transformation).
 * `category: 'helpful'` – the figure supports a word problem (bar model for
 *                         ratio/percent/proportion, fraction-of-quantity bar,
 *                         clock angle, schematic solid, ...).
 *
 * Data conventions (consumed by src/components/QuestionIllustration.tsx):
 * - geometry:        data.shape ∈ rectangle|square|triangle|parallelogram|
 *                    rhombus|trapezoid|kite|circle|semicircle|annulus|
 *                    regular_polygon|right_triangle|angle|coordinate_grid|
 *                    cube|cuboid|cylinder|cone|sphere|pyramid|prism|net|
 *                    composite. Dimension fields hold label strings such as
 *                    '14 ซม.' or '?' plus numeric *Value twins when known.
 * - fraction_number_line: data.kind ∈ bar|circle|number_line with
 *                    divisions/shaded or start/end/divisions/marker fields.
 * - bar_model:       data.kind ∈ ratio|percent, data.bars[{label,units,note,
 *                    isUnknown?,valuePercent?}], optional totalLabel and
 *                    proportionalMode for percent bars.
 * - chart_table:     data.kind ∈ bar|line|pie|pictograph|table with
 *                    bars/points/slices/headers+rows as appropriate.
 * - aptitude_pattern: data.kind ∈ sequence|rotation|mirror (plus legacy
 *                    data.variant for the current renderer).
 * Every payload carries Thai `title`, Thai `altText` describing only the
 * givens, and `notToScale: true` for schematic figures.
 */

import type { IllustrationType } from '../../src/types/exam.ts';

export type IllustrationCategory = 'must' | 'helpful';

export interface MathAptitudeQuestionInput {
  id: string;
  subject: string;
  topic: string;
  subtopic: string;
  question: string;
  choices: string[];
}

export interface InferredIllustration {
  type: Exclude<IllustrationType, 'none'>;
  data: Record<string, unknown>;
  category: IllustrationCategory;
}

interface Ctx {
  subject: 'math' | 'aptitude';
  topic: string;
  subtopic: string;
  /** Stem with Thai numerals converted to Arabic and dashes normalised. */
  text: string;
}

/* ------------------------------------------------------------------ */
/* Text / number helpers                                               */
/* ------------------------------------------------------------------ */

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙';

function normalize(text: string): string {
  return text
    .replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
    .replace(/[−–—]/g, '-')
    .replace(/×/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Number token: integer/decimal, optional thousands commas, optional sign. */
const NUM = String.raw`-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?`;

/** Units recognised after a number, longest first so ตร.ซม. wins over ซม. */
const UNITS = [
  'ตารางเซนติเมตร', 'ตารางเมตร', 'ลูกบาศก์เซนติเมตร', 'ลูกบาศก์เมตร',
  'ตร.ซม.', 'ตร.ม.', 'ลบ.ซม.', 'ลบ.ม.',
  'เซนติเมตร', 'มิลลิเมตร', 'กิโลเมตร', 'เมตร', 'ซม.', 'มม.', 'กม.', 'ม.',
  'องศาเซลเซียส', 'องศา', '°',
  'กิโลกรัม', 'กรัม', 'ลิตร', 'มล.', 'บาท', 'คน', 'ชิ้น', 'เล่ม', 'แก้ว',
  'ต้น', 'คะแนน', 'หน้า', 'ลูก', 'ตัว', 'อัน', 'แผ่น', 'กล่อง', 'ถุง',
  'วัน', 'สัปดาห์', 'เดือน', 'ปี', 'ชั่วโมง', 'นาที', 'วินาที', 'ก้าน',
  'เส้น', 'รูป', 'ช่อง', 'ชั้น', 'ด้าน', 'แกน', 'องศา',
] as const;

const UNIT_RE = new RegExp(`^\\s*(${UNITS.map((u) => u.replace(/\./g, '\\.')).join('|')})`);

const SHORT_UNIT: Record<string, string> = {
  ตารางเซนติเมตร: 'ตร.ซม.',
  ตารางเมตร: 'ตร.ม.',
  ลูกบาศก์เซนติเมตร: 'ลบ.ซม.',
  ลูกบาศก์เมตร: 'ลบ.ม.',
  เซนติเมตร: 'ซม.',
  มิลลิเมตร: 'มม.',
  กิโลเมตร: 'กม.',
  เมตร: 'เมตร',
};

export interface Val {
  value: number;
  unit: string;
  /** Display label, e.g. '14 ซม.' — value and unit exactly as given. */
  label: string;
  index: number;
}

function fmt(n: number): string {
  return Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : String(n);
}

function makeVal(raw: string, unit: string, index: number): Val {
  const value = Number(raw.replace(/,/g, ''));
  const short = SHORT_UNIT[unit] ?? unit;
  const label = unit === '°' ? `${fmt(value)}°` : short ? `${fmt(value)} ${short}` : fmt(value);
  return { value, unit, label, index };
}

/** Parse a number (+optional unit) starting at or after `from`. */
function valAt(text: string, from: number): Val | null {
  const m = new RegExp(`^\\s*(${NUM})`).exec(text.slice(from));
  if (!m) return null;
  const rest = text.slice(from + m[0].length);
  const um = UNIT_RE.exec(rest);
  return makeVal(m[1], um ? um[1] : '', from + m[0].indexOf(m[1]));
}

/**
 * First value following any of `keywords` (within `window` chars of the end
 * of the keyword). Keywords are literal Thai phrases unless they contain
 * regex meta characters intended by the caller.
 */
function valAfter(text: string, keywords: string[], window = 28): Val | null {
  for (const kw of keywords) {
    let idx = text.indexOf(kw);
    while (idx !== -1) {
      const after = idx + kw.length;
      const slice = text.slice(after, after + window);
      const m = new RegExp(`(${NUM})`).exec(slice);
      if (m) {
        // Reject if another labelled quantity intervenes (e.g. "กว้าง ... ยาว 12"
        // when searching กว้าง and its own value is missing).
        const between = slice.slice(0, m.index).replace(/^\s*(ยาว|เท่ากับ|คือ|เป็น|อยู่)\s*/, '');
        if (!/(กว้าง|ยาว|สูง|ลึก|ฐาน|รัศมี|เส้นผ่านศูนย์กลาง|ด้านละ|รวมกัน|รวมทั้งหมด)/.test(between)) {
          return valAt(text, after + m.index);
        }
      }
      idx = text.indexOf(kw, idx + 1);
    }
  }
  return null;
}

/** Two values joined by และ / , / x after a keyword, e.g. ด้านคู่ขนานยาว 14 และ 22 เมตร. */
function pairAfter(text: string, keywords: string[], window = 44): [Val, Val] | null {
  for (const kw of keywords) {
    const idx = text.indexOf(kw);
    if (idx === -1) continue;
    const slice = text.slice(idx + kw.length, idx + kw.length + window);
    const m = new RegExp(`(${NUM})[^0-9]{0,28}?(?:และ|,|x|กับ)[^0-9]{0,18}?(${NUM})`).exec(slice);
    if (m) {
      const a = valAt(text, idx + kw.length + m.index);
      const b = valAt(text, idx + kw.length + m.index + m[0].lastIndexOf(m[2]));
      if (a && b) {
        // Shared trailing unit ("14 และ 22 เมตร") applies to both.
        if (!a.unit && b.unit) return [makeVal(String(a.value), b.unit, a.index), b];
        return [a, b];
      }
    }
  }
  return null;
}

function has(text: string, ...words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

const THAI_NUMBER_WORDS: Record<string, number> = {
  สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9, สิบ: 10,
  สิบเอ็ด: 11, สิบสอง: 12,
};

/** Parse "รูปหกเหลี่ยม" / "รูป 8 เหลี่ยม" side counts. */
function polygonSides(text: string): number | null {
  const digit = new RegExp(`รูป\\s*(${NUM})\\s*เหลี่ยม`).exec(text);
  if (digit) return Number(digit[1].replace(/,/g, ''));
  for (const [word, n] of Object.entries(THAI_NUMBER_WORDS)) {
    if (n < 5) continue; // สามเหลี่ยม/สี่เหลี่ยม are triangle/quadrilateral, not regular polygons here
    if (text.includes(`รูป${word}เหลี่ยม`) || text.includes(`${word}เหลี่ยมด้านเท่า`)) return n;
  }
  return null;
}

function make(
  type: InferredIllustration['type'],
  category: IllustrationCategory,
  title: string,
  altText: string,
  data: Record<string, unknown>,
): InferredIllustration {
  return {
    type,
    category,
    data: { title, altText, notToScale: true, unknown: '?', ...data },
  };
}

/* ------------------------------------------------------------------ */
/* Cube nets (textual)                                                 */
/* ------------------------------------------------------------------ */

/**
 * Textually described cube net:
 * "ตรงกลางคือหน้า ก ด้านบนติดกับหน้า ข ด้านล่างติดกับหน้า ค ด้านซ้ายติดกับ
 *  หน้า ง ด้านขวาติดกับหน้า จ และมีหน้า ฉ ติดอยู่กับขอบด้านบนของหน้า ข"
 * or cross net "แถวกลางเรียงแนวนอน 4 ช่องเป็นเลข 1, 2, 3, 4 โดยมีเลข 5
 * ติดด้านบนของเลข 2 และเลข 6 ติดด้านล่างของเลข 2".
 * Only the given layout is drawn; the opposite face stays '?'.
 */
function ruleCubeNet(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!has(t, 'รูปคลี่', 'แผ่นกระดาษรูปกากบาท', 'พับเป็นลูกบาศก์', 'พับประกอบเป็นลูกบาศก์')) return null;

  const grab = (re: RegExp): string | null => {
    const m = re.exec(t);
    return m ? m[1].trim() : null;
  };
  const center = grab(/ตรงกลางคือหน้า\s*["“]?([^"\s”]+)["”]?/);
  if (center) {
    const top = grab(/ด้านบนติดกับหน้า\s*["“]?([^"\s”]+)["”]?/);
    const bottom = grab(/ด้านล่างติดกับหน้า\s*["“]?([^"\s”]+)["”]?/);
    const left = grab(/ด้านซ้ายติดกับหน้า\s*["“]?([^"\s”]+)["”]?/);
    const right = grab(/ด้านขวาติดกับหน้า\s*["“]?([^"\s”]+)["”]?/);
    const extra = grab(/มีหน้า\s*["“]?([^"\s”]+)["”]?\s*ติดอยู่กับขอบด้านบน/);
    if (top && bottom && left && right && extra) {
      const cells = [
        { row: 0, col: 1, label: extra },
        { row: 1, col: 1, label: top },
        { row: 2, col: 0, label: left },
        { row: 2, col: 1, label: center },
        { row: 2, col: 2, label: right },
        { row: 3, col: 1, label: bottom },
      ];
      // Legacy renderer order: [top, left, center, right, bottom, farBottom]
      const faces = [top, left, center, right, bottom, extra];
      return make('aptitude_pattern', 'must', 'รูปคลี่ลูกบาศก์',
        `รูปคลี่ลูกบาศก์ ตรงกลางคือหน้า ${center} ด้านบน ${top} ด้านล่าง ${bottom} ด้านซ้าย ${left} ด้านขวา ${right} และหน้า ${extra} ติดขอบด้านบนของหน้า ${top} หน้าที่อยู่ตรงข้ามกันคือ ?`,
        { kind: 'sequence', variant: 'cube_net', faces, cells, highlight: center });
    }
    return null; // described incompletely — do not guess the layout
  }

  const row = /(?:แถวกลาง|แถวแนวนอน)[^:：]*?(?:เป็นเลข|คือ|เป็น)\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)/.exec(t)
    ?? /เรียงจากซ้ายไปขวาคือ\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)\s*,\s*([0-9A-Za-zก-๙]+)/.exec(t);
  if (row) {
    const [, a, b, c, d] = row;
    const topM = new RegExp(`(?:เลข|หน้า)\\s*([0-9A-Za-zก-๙]+)\\s*ติด(?:อยู่)?(?:ด้านบน|เหนือ)(?:ของ)?(?:เลข|หน้า)?\\s*${b}`).exec(t);
    const botM = new RegExp(`(?:เลข|หน้า)\\s*([0-9A-Za-zก-๙]+)\\s*ติด(?:อยู่)?(?:ด้านล่าง|ใต้)(?:ของ)?(?:เลข|หน้า)?\\s*${b}`).exec(t);
    if (topM && botM) {
      const cells = [
        { row: 0, col: 1, label: topM[1] },
        { row: 1, col: 0, label: a },
        { row: 1, col: 1, label: b },
        { row: 1, col: 2, label: c },
        { row: 1, col: 3, label: d },
        { row: 2, col: 1, label: botM[1] },
      ];
      const faces = [topM[1], a, b, c, botM[1], d];
      const asked = grab(/(?:ด้าน|หน้า)(?:เลข)?\s*([0-9A-Za-zก-๙]+)\s*จะอยู่ตรงข้าม/)
        ?? grab(/ตรงข้ามกับ(?:เลข|หน้า)?\s*([0-9A-Za-zก-๙]+)/);
      return make('aptitude_pattern', 'must', 'รูปคลี่ลูกบาศก์',
        `รูปคลี่ลูกบาศก์ แถวกลางเรียง ${a}, ${b}, ${c}, ${d} มี ${topM[1]} ติดด้านบนของ ${b} และ ${botM[1]} ติดด้านล่างของ ${b} หน้าที่อยู่ตรงข้ามกันคือ ?`,
        { kind: 'sequence', variant: 'cube_net', faces, cells, highlight: asked ?? b });
    }
  }
  return null; // net referenced but layout only in a missing figure
}

/** Net described by its faces, e.g. square + 4 congruent triangles → pyramid. */
function ruleSolidNet(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('รูปคลี่')) return null;
  if (has(t, 'สี่เหลี่ยมจัตุรัส') && has(t, 'สามเหลี่ยม')) {
    const tri = new RegExp(`สามเหลี่ยม[^0-9]{0,24}(${NUM})\\s*รูป`).exec(t)
      ?? new RegExp(`(${NUM})\\s*รูป[^.]{0,30}สามเหลี่ยม`).exec(t);
    const triangles = tri ? Number(tri[1]) : 4;
    return make('geometry', 'must', 'รูปคลี่พีระมิดฐานสี่เหลี่ยม',
      `รูปคลี่ประกอบด้วยรูปสี่เหลี่ยมจัตุรัส 1 รูป และรูปสามเหลี่ยมหน้าจั่วที่เท่ากัน ${triangles} รูป เมื่อพับเข้าด้วยกันจะได้รูปทรง ?`,
      { shape: 'net', solid: 'pyramid', baseShape: 'square', triangles, squares: 1 });
  }
  if (has(t, 'รูปคลี่ของทรงกระบอก', 'รูปคลี่ทรงกระบอก')) {
    return make('geometry', 'must', 'รูปคลี่ทรงกระบอก',
      'รูปคลี่ของทรงกระบอก ประกอบด้วยรูปสี่เหลี่ยมผืนผ้าและรูปวงกลม 2 รูป',
      { shape: 'net', solid: 'cylinder', circles: 2, rectangles: 1 });
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Aptitude patterns: matrix, rotation, mirror, sequence               */
/* ------------------------------------------------------------------ */

function ruleNumberMatrix(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!has(t, 'ตารางตัวเลข', 'เมทริกซ์')) return null;
  const rows: string[][] = [];
  const re = /แถวที่\s*\d+\s*:\s*([^|)]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const cells = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    if (cells.length >= 2) rows.push(cells.map((c) => (c.includes('?') ? '?' : c)));
  }
  if (rows.length < 2) return null;
  return make('aptitude_pattern', 'must', 'ตารางตัวเลขความสัมพันธ์',
    `ตารางตัวเลข ${rows.length} แถว ค่าที่กำหนดคือ ${rows.map((r) => r.join(', ')).join(' / ')} ค่าที่แทนเครื่องหมาย ? คือ ?`,
    { kind: 'sequence', variant: 'number_matrix', rows });
}

/** Arrow rotation sequence with the given frame angles; next frame is '?'. */
function ruleRotationSequence(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const frames = [...t.matchAll(/ภาพที่\s*\d+\s*\(\s*(-?\d+(?:\.\d+)?)\s*°?\s*\)/g)]
    .map((m) => Number(m[1]));
  if (frames.length >= 2 && has(t, 'หมุน', 'ลูกศร')) {
    return make('aptitude_pattern', 'must', 'ลำดับการหมุนของลูกศร',
      `ลูกศรหมุนเป็นลำดับ มุมที่กำหนดคือ ${frames.map((a) => `${a}°`).join(', ')} ภาพถัดไปลูกศรชี้ทิศ ?`,
      { kind: 'rotation', variant: 'rotation_sequence', angles: frames, unknownFrame: frames.length + 1 });
  }
  // Single arrow rotated by a list of given amounts; final direction unknown.
  const start = /ลูกศรชี้ไปทางทิศ(เหนือ|ใต้|ตะวันออก|ตะวันตก)/.exec(t);
  if (start && t.includes('หมุน')) {
    const rotations = [...t.matchAll(/หมุน(ตามเข็มนาฬิกา|ทวนเข็มนาฬิกา)[^0-9]{0,16}(\d+(?:\.\d+)?)\s*องศา/g)]
      .map((m) => ({ direction: m[1] === 'ตามเข็มนาฬิกา' ? 'clockwise' : 'counterclockwise', degrees: Number(m[2]) }));
    if (rotations.length >= 1) {
      return make('aptitude_pattern', 'must', 'การหมุนของลูกศร',
        `ลูกศรชี้ไปทางทิศ${start[1]} แล้ว${rotations.map((r) => `หมุน${r.direction === 'clockwise' ? 'ตามเข็มนาฬิกา' : 'ทวนเข็มนาฬิกา'} ${r.degrees} องศา`).join(' จากนั้น')} สุดท้ายลูกศรชี้ทิศ ?`,
        { kind: 'rotation', variant: 'rotation_sequence', startDirection: start[1], rotations, angles: [], unknownFrame: rotations.length + 1 });
    }
  }
  return null;
}

/** Marked cell in a grid that is mirrored/rotated; result cell stays '?'. */
function ruleGridTransform(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const grid = /ตาราง\s*(\d+)\s*x\s*(\d+)/.exec(t);
  const pos = /แถว\s*(\d+)\s*คอลัมน์\s*(\d+)/.exec(t);
  if (grid && pos && has(t, 'สะท้อน', 'หมุน')) {
    const size = Number(grid[1]);
    const mirror = t.includes('สะท้อน');
    const op = mirror
      ? (t.includes('แกนตั้ง') ? 'สะท้อนข้ามแกนตั้ง (ซ้าย-ขวา)' : t.includes('แกนนอน') ? 'สะท้อนข้ามแกนนอน (บน-ล่าง)' : 'สะท้อน')
      : `หมุน${t.includes('ทวนเข็มนาฬิกา') ? 'ทวนเข็มนาฬิกา' : 'ตามเข็มนาฬิกา'}${/(\d+)\s*°/.exec(t) ? ` ${/(\d+)\s*°/.exec(t)![1]}°` : ''}`;
    return make('aptitude_pattern', 'must', mirror ? 'การสะท้อนตาราง' : 'การหมุนตาราง',
      `ตาราง ${size}x${size} มีช่องสีเข้มที่แถว ${pos[1]} คอลัมน์ ${pos[2]} เมื่อ${op} ช่องสีเข้มจะย้ายไปตำแหน่ง ?`,
      {
        kind: mirror ? 'mirror' : 'rotation',
        variant: 'spatial_grid',
        gridSize: size,
        markedRow: Number(pos[1]) - 1,
        markedCol: Number(pos[2]) - 1,
        markedLabel: `แถว ${pos[1]} คอลัมน์ ${pos[2]}`,
        operation: op,
        opLabel: op,
      });
  }
  // Robot / token moving on a labelled grid; destination stays '?'.
  const robot = /ช่อง\s*([A-Z])(\d+)\s*บนตาราง\s*(\d+)\s*x\s*(\d+)/.exec(t);
  if (robot) {
    const moves = [...t.matchAll(/เดินไปทาง(ขวา|ซ้าย|บน|ล่าง)|เดิน(ลงล่าง|ขึ้นบน)|เลี้ยว(ขวา|ซ้าย)/g)]
      .map((m) => m[0]);
    const steps = [...t.matchAll(/(ขวา|ซ้าย|ลงล่าง|ขึ้นบน|ล่าง|บน)\s*(\d+)\s*ช่อง/g)]
      .map((m) => ({ direction: m[1], steps: Number(m[2]) }));
    return make('geometry', 'must', 'ตารางพิกัดและการเคลื่อนที่',
      `ตาราง ${robot[3]}x${robot[4]} เริ่มที่ช่อง ${robot[1]}${robot[2]} เคลื่อนที่ตามที่โจทย์กำหนด จะหยุดที่ช่อง ?`,
      {
        shape: 'coordinate_grid',
        gridSize: Number(robot[3]),
        columns: Number(robot[4]),
        startCell: `${robot[1]}${robot[2]}`,
        points: [{ label: `${robot[1]}${robot[2]}`, col: robot[1], row: Number(robot[2]) }],
        moves: steps.length ? steps : moves,
      });
  }
  return null;
}

/** Clock seen in a mirror, or a letter rotated/reflected. */
function ruleMirrorObject(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const clock = /กระจก[^0-9]{0,30}(\d{1,2})[:.](\d{2})/.exec(t)
    ?? /เห็นเข็มชี้เวลา\s*(\d{1,2})[:.](\d{2})/.exec(t);
  if (clock && t.includes('กระจก')) {
    const time = `${clock[1].padStart(2, '0')}:${clock[2]}`;
    return make('aptitude_pattern', 'must', 'ภาพสะท้อนนาฬิกาในกระจก',
      `มองนาฬิกาแบบเข็มผ่านกระจกเงาราบ เห็นเวลา ${time} น. เวลาจริงคือ ?`,
      { kind: 'mirror', variant: 'mirror_clock', object: 'clock', mirrorTime: time, timeLabel: `${time} น.` });
  }
  const letter = /ตัวอักษร\s*["“]?([A-Z])["”]?/.exec(t);
  if (letter && has(t, 'หมุน', 'สะท้อน', 'พลิก')) {
    const ops = [...t.matchAll(/(หมุนตามเข็มนาฬิกา|หมุนทวนเข็มนาฬิกา|พลิกสะท้อนซ้าย-ขวา|สะท้อนซ้าย-ขวา|สะท้อนบน-ล่าง)(?:\s*(\d+)\s*องศา)?/g)]
      .map((m) => m[0]);
    if (ops.length >= 1) {
      return make('aptitude_pattern', 'must', 'การหมุนและสะท้อนตัวอักษร',
        `ตัวอักษร ${letter[1]} วางตั้งปกติ แล้ว${ops.join(' จากนั้น')} ขาด้านสั้นจะชี้ไปทาง ?`,
        { kind: t.includes('สะท้อน') || t.includes('พลิก') ? 'mirror' : 'rotation', variant: 'spatial_grid', glyph: letter[1], operations: ops });
    }
  }
  return null;
}

/**
 * Explicit sequence: numeric list, letter list, or figure-count growth
 * ("รูปที่ 1 ถึง 4 คือ 2, 5, 8, 11 ตามลำดับ รูปที่ 6 ..."). Only given terms
 * are drawn, followed by '?'; differences/ratios are never labelled.
 */
function ruleSequence(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const topicSeq = has(ctx.topic + ctx.subtopic, 'แบบรูป', 'อนุกรม');
  if (!has(t, 'แบบรูป', 'อนุกรม', 'ลำดับต่อไปนี้') && !topicSeq) return null;

  // Figure-count growth
  const fig = /รูปที่\s*1\s*ถึง\s*\d+\s*คือ\s*([0-9][0-9,\s]*?)\s*ตามลำดับ/.exec(t)
    ?? /รูปที่\s*1\s*ใช้[^0-9]*(\d+)[^0-9]+รูปที่\s*2\s*ใช้[^0-9]*(\d+)[^0-9]+รูปที่\s*3\s*ใช้[^0-9]*(\d+)/.exec(t);
  if (fig) {
    const counts = fig[1].includes(',')
      ? fig[1].split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
      : [Number(fig[1]), Number(fig[2]), Number(fig[3])];
    const ask = /รูปที่\s*(\d+)\s*(?:จะ|ต้อง|มี)/.exec(t.slice((fig.index ?? 0) + fig[0].length));
    if (counts.length >= 3) {
      return make('aptitude_pattern', 'must', 'แบบรูปจำนวนที่เพิ่มขึ้น',
        `แบบรูปมีจำนวนในรูปที่ 1 ถึง ${counts.length} คือ ${counts.join(', ')} ตามลำดับ รูปที่ ${ask ? ask[1] : '?'} จะมีจำนวน ?`,
        {
          kind: 'sequence', variant: 'dot_growth', counts,
          terms: counts.map(String),
          askStep: ask ? Number(ask[1]) : counts.length + 1,
        });
    }
  }

  // Letter sequence
  const letters = /(?:แบบรูปตัวอักษร|อนุกรมตัวอักษร|ตัวอักษรตัวถัดไป|ชุดสระภาษาอังกฤษ)[^A-Z]*([A-Z](?:\s*,\s*[A-Z]){2,})/.exec(t)
    ?? /แบบรูป\s*([A-Z](?:\s*,\s*[A-Z]){2,})/.exec(t);
  if (letters) {
    const terms = letters[1].split(',').map((s) => s.trim());
    return make('aptitude_pattern', 'must', 'อนุกรมตัวอักษร',
      `อนุกรมตัวอักษร ${terms.join(', ')} ตัวอักษรถัดไปคือ ?`,
      { kind: 'sequence', variant: 'sequence', terms, askStep: terms.length + 1 });
  }

  // Repeating symbol cycle
  const symbols = [...t.matchAll(/[○△□▲●■★◆✚]/g)].map((m) => m[0]);
  if (symbols.length >= 4 && has(t, 'ซ้ำ', 'เรียงซ้ำ')) {
    const askPos = /ตำแหน่งที่\s*(\d+)|ตัวที่\s*(\d+)/.exec(t);
    return make('aptitude_pattern', 'must', 'แบบรูปสัญลักษณ์เรียงซ้ำ',
      `แบบรูปสัญลักษณ์เรียงซ้ำเป็นชุด ${symbols.join(' ')} สัญลักษณ์ในตำแหน่งที่ถามคือ ?`,
      {
        kind: 'sequence', variant: 'sequence', terms: symbols, repeating: true,
        askStep: askPos ? Number(askPos[1] ?? askPos[2]) : symbols.length + 1,
      });
  }

  // Alphanumeric / letter-pair sequence
  const alpha = /(?:แบบรูป|ชุดถัดไป|คู่ตัวอักษร)[^A-Z]*([A-Z]\d+(?:\s*,\s*[A-Z]\d+){2,}|[A-Z]{2}(?:\s*,\s*[A-Z]{2}){2,})/.exec(t);
  if (alpha) {
    const terms = alpha[1].split(',').map((x) => x.trim());
    return make('aptitude_pattern', 'must', 'แบบรูปตัวอักษรและตัวเลข',
      `แบบรูป ${terms.join(', ')} ชุดถัดไปคือ ?`,
      { kind: 'sequence', variant: 'sequence', terms, askStep: terms.length + 1 });
  }

  // Fraction sequence
  const fracSeq = /แบบรูปเศษส่วน:\s*((?:\d+\/\d+)(?:\s*,\s*\d+\/\d+){2,})/.exec(t);
  if (fracSeq) {
    const terms = fracSeq[1].split(',').map((x) => x.trim());
    return make('aptitude_pattern', 'must', 'แบบรูปเศษส่วน',
      `แบบรูปเศษส่วน ${terms.join(', ')} เศษส่วนตัวถัดไปคือ ?`,
      { kind: 'sequence', variant: 'sequence', terms, askStep: terms.length + 1 });
  }

  // Numeric sequence after a colon, ending with ? / ___ or a stated length
  const TOK = String.raw`-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?`;
  const list = new RegExp(String.raw`(?::|แบบรูป)\s*((?:${TOK})(?:\s*,\s*(?:${TOK})){2,})\s*(?:,\s*(?:\?|___))?`).exec(t)
    ?? new RegExp(String.raw`แบบรูปจำนวน[^:]*?((?:${TOK})(?:\s*,\s*(?:${TOK})){3,})\s*(?:,\s*\?)?`).exec(t);
  if (list && has(t, 'แบบรูป', 'อนุกรม')) {
    const terms = [...list[1].matchAll(new RegExp(TOK, 'g'))].map((m) => m[0]);
    if (terms.length >= 3 && terms.length <= 10) {
      const tail = t.slice((list.index ?? 0) + list[0].length);
      const middle = /^\s*,\s*(?:___|\?)\s*,\s*(-?\d[\d,]*(?:\.\d+)?)/.exec(tail);
      const twoUnknown = /^\s*,\s*\?\s*,\s*\?/.exec(tail) ?? /จำนวนสองตัวถัดไป/.exec(t);
      const letterUnknowns = /^\s*,\s*A\s*,\s*B/.exec(tail);
      const termMatch = /พจน์ที่\s*(\d+)/.exec(t);
      const displayTerms = middle ? [...terms, '?', middle[1]] : terms;
      return make('aptitude_pattern', 'must', 'แบบรูปจำนวน',
        `แบบรูปจำนวน ${displayTerms.join(', ')} ${middle ? 'จำนวนที่หายไปคือ ?' : 'จำนวนถัดไปคือ ?'}`,
        {
          kind: 'sequence', variant: 'sequence', terms: displayTerms,
          askStep: middle ? terms.length + 1 : termMatch ? Number(termMatch[1]) : terms.length + 1,
          unknownCount: twoUnknown || letterUnknowns ? 2 : 1,
          unknownLabels: letterUnknowns ? ['A', 'B'] : undefined,
        });
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Charts & tables (data must be present in the stem)                  */
/* ------------------------------------------------------------------ */

interface DataPair { label: string; value: number; unit: string }

function cleanLabel(raw: string): string {
  return raw
    .replace(/^(และ|กับ|ส่วน|โดย|พบว่า|แบ่งเป็น|คือ|เป็น|ได้แก่)\s*/, '')
    .replace(/\s*(ได้|เท่ากับ|คือ|เป็น|มีจำนวน|จำนวน)$/, '')
    .trim();
}

/**
 * Parse "label value unit" pairs from a data list, either comma-separated
 * ("จันทร์ 45, อังคาร 52") or space-separated with units
 * ("วันจันทร์ 12 ชิ้น วันอังคาร 18 ชิ้น", "เวลา 06:00 น. เท่ากับ 23 องศาเซลเซียส").
 */
function parseDataPairs(t: string): DataPair[] {
  const pairs: DataPair[] = [];

  // Time–value pairs (line graphs)
  const timePairs = [...t.matchAll(/เวลา\s*(\d{1,2}[:.]\d{2})\s*น\.\s*(?:เท่ากับ|คือ|เป็น)?\s*(-?\d+(?:\.\d+)?)\s*([ก-๙.]+)?/g)];
  if (timePairs.length >= 3) {
    return timePairs.map((m) => ({ label: `${m[1]} น.`, value: Number(m[2]), unit: m[3] ?? '' }));
  }

  // Comma-separated segments after a colon
  const colon = t.indexOf(':');
  if (colon !== -1) {
    const tail = t.slice(colon + 1);
    for (const seg of tail.split(',')) {
      const m = /^\s*([ก-๙A-Za-z][ก-๙A-Za-z0-9. ]*?)\s+(-?\d[\d,]*(?:\.\d+)?)\s*([ก-๙.]+)?\s*$/.exec(seg)
        ?? /^\s*([ก-๙A-Za-z][ก-๙A-Za-z0-9. ]*?)\s+(-?\d[\d,]*(?:\.\d+)?)\s*([ก-๙.]+)?(?:\s|$)/.exec(seg);
      if (m) {
        const label = cleanLabel(m[1]);
        if (label && label.length <= 24 && !/^(รวม|เฉลี่ย|ทั้งหมด|มากกว่า|น้อยกว่า)/.test(label)) {
          pairs.push({ label, value: Number(m[2].replace(/,/g, '')), unit: m[3] ?? '' });
        }
      }
      if (pairs.length >= 8) break;
    }
    if (pairs.length >= 3) return pairs;
    pairs.length = 0;
  }

  // Space-separated "label value unit" runs
  const unitAlt = '(?:ชิ้น|คน|แก้ว|ต้น|เล่ม|คะแนน|บาท|ตัว|อัน|กล่อง|ถุง|หน้า)';
  const re = new RegExp(`(วัน[ก-๙]+|สัปดาห์ที่\\s*\\d+|[ก-๙]{2,16})\\s+(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitAlt})`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const label = cleanLabel(m[1]);
    if (/^(รวม|เฉลี่ย|ทั้งหมด|มากกว่า|น้อยกว่า|จำนวน|นักเรียน|ยอดขาย)/.test(label)) continue;
    if (pairs.some((p) => p.label === label)) continue;
    pairs.push({ label, value: Number(m[2].replace(/,/g, '')), unit: m[3] });
    if (pairs.length >= 8) break;
  }
  return pairs.length >= 3 ? pairs : [];
}

function chartFromPairs(
  kind: 'bar' | 'line' | 'table',
  title: string,
  pairs: DataPair[],
): InferredIllustration {
  const unit = pairs.find((p) => p.unit)?.unit ?? '';
  const bars = pairs.map((p) => ({ label: p.label, value: p.value }));
  return make('chart_table', 'must', title,
    `${title} ข้อมูลที่กำหนดคือ ${pairs.map((p) => `${p.label} ${fmt(p.value)}${unit ? ` ${unit}` : ''}`).join(', ')}`,
    {
      kind,
      unit,
      bars: kind === 'table' ? undefined : bars,
      points: kind === 'line' ? bars : undefined,
      headers: ['รายการ', unit ? `จำนวน (${unit})` : 'จำนวน'],
      rows: pairs.map((p) => [p.label, fmt(p.value)]),
    });
}

function ruleChart(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Pie chart with percent slices stated in the stem
  if (has(t, 'แผนภูมิรูปวงกลม', 'แผนภูมิวงกลม')) {
    const slices: Array<{ label: string; value: number | null; percentLabel: string }> = [];
    let prevEnd = 0;
    for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) {
      // Label is the clause immediately before this percent, since the
      // previous percent (or the start of the stem).
      let segment = t.slice(prevEnd, m.index);
      prevEnd = (m.index ?? 0) + m[0].length;
      const cut = Math.max(
        segment.lastIndexOf('แบ่งเป็น'), segment.lastIndexOf('พบว่า'),
        segment.lastIndexOf('ได้แก่'), segment.lastIndexOf(':'),
      );
      if (cut !== -1) segment = segment.slice(cut).replace(/^(แบ่งเป็น|พบว่า|ได้แก่|:)\s*/, '');
      // "...ชอบอ่านหนังสือคิดเป็น 35%" — label precedes คิดเป็น
      if (segment.includes('คิดเป็น')) segment = segment.slice(0, segment.indexOf('คิดเป็น'));
      let label = cleanLabel(segment.replace(/^(นักเรียนที่|ผู้ที่|คนที่|และ)\s*/, '').trim());
      label = label.replace(/^.*?(?:แสดง|คือ|เป็น)\s*/, '').trim();
      if (!label || label.length > 24 || /\d/.test(label)) continue;
      if (slices.some((s) => s.label === label)) continue;
      slices.push({ label, value: Number(m[1]), percentLabel: `${m[1]}%` });
    }
    if (slices.length >= 1) {
      const remainder = has(t, 'ที่เหลือ', 'ส่วนที่เหลือ');
      if (remainder || slices.length === 1) {
        slices.push({ label: 'ส่วนที่เหลือ', value: null, percentLabel: '?' });
      }
      const total = valAfter(t, ['จำนวน', 'รวม'], 20);
      return make('chart_table', 'must', 'แผนภูมิรูปวงกลม',
        `แผนภูมิรูปวงกลมแสดงสัดส่วน ${slices.map((s) => `${s.label} ${s.percentLabel}`).join(', ')}${total ? ` จากทั้งหมด ${total.label}` : ''}`,
        {
          kind: 'pie',
          slices,
          totalLabel: total ? `ทั้งหมด ${total.label}` : undefined,
          headers: ['รายการ', 'ร้อยละ'],
          rows: slices.map((s) => [s.label, s.percentLabel]),
        });
    }
    return null; // pie referenced, slices not in stem
  }

  // Pictograph: icons per category, scale given; people counts stay '?'
  if (t.includes('แผนภูมิรูปภาพ')) {
    const scale = /1\s*รูปแทน[^0-9]*(\d+)\s*([ก-๙]+)/.exec(t);
    const items = [...t.matchAll(/(ชนิดที่[ก-๙0-9]+|กลุ่มที่[ก-๙0-9]+|[ก-๙]{2,14})\s*มีรูปภาพ\s*(\d+)\s*รูป/g)]
      .map((m) => ({ label: m[1], icons: Number(m[2]) }));
    if (scale && items.length >= 2) {
      return make('chart_table', 'must', 'แผนภูมิรูปภาพ',
        `แผนภูมิรูปภาพ รูปภาพ 1 รูปแทน ${scale[1]} ${scale[2]} ${items.map((i) => `${i.label}มีรูปภาพ ${i.icons} รูป`).join(', ')} จำนวนจริงคือ ?`,
        {
          kind: 'pictograph',
          scale: Number(scale[1]),
          scaleLabel: `1 รูปแทน ${scale[1]} ${scale[2]}`,
          items,
          headers: ['รายการ', 'จำนวนรูปภาพ'],
          rows: items.map((i) => [i.label, String(i.icons)]),
        });
    }
    return null;
  }

  const isBar = has(t, 'แผนภูมิแท่ง');
  const isLine = has(t, 'กราฟเส้น', 'แผนภูมิเส้น');
  const isTable = has(t, 'ตารางแสดง', 'ตารางบันทึก', 'ตารางต่อไปนี้', 'ตารางคะแนน', 'ตารางจำนวน');
  if (isBar || isLine || isTable) {
    // Conceptual question about chart choice / axis breaks: no data figure.
    if (has(t, 'เหตุใด', 'เหมาะสำหรับ', 'ย่นระยะ') && !/\d+\s*(ชิ้น|คน|แก้ว|ต้น|เล่ม|คะแนน)/.test(t)) return null;
    // Two-way table "มะม่วง (ชาย 14, หญิง 18), ส้ม (ชาย 16, หญิง 12)"
    const twoWay = [...t.matchAll(/([ก-๙]{2,16})\s*\(\s*ชาย\s*(\d+)\s*,\s*หญิง\s*(\d+)\s*\)/g)];
    if (twoWay.length >= 2) {
      return make('chart_table', 'must', 'ตารางข้อมูลสองทาง',
        `ตารางแสดงจำนวนแยกชายหญิง ${twoWay.map((m) => `${m[1]} ชาย ${m[2]} คน หญิง ${m[3]} คน`).join(', ')}`,
        {
          kind: 'table',
          headers: ['รายการ', 'ชาย (คน)', 'หญิง (คน)'],
          rows: twoWay.map((m) => [m[1], m[2], m[3]]),
        });
    }
    const pairs = parseDataPairs(t);
    if (pairs.length >= 3) {
      return chartFromPairs(isLine ? 'line' : isTable && !isBar ? 'table' : 'bar',
        isLine ? 'กราฟเส้นแสดงข้อมูล' : isTable && !isBar ? 'ตารางแสดงข้อมูล' : 'แผนภูมิแท่งแสดงข้อมูล',
        pairs);
    }
    return null; // chart/table referenced but data only in missing figure
  }
  return null;
}

/** Plain data list in a statistics item (mean/median/mode) → helpful bar chart. */
function ruleDataList(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!has(t, 'ค่าเฉลี่ย', 'มัธยฐาน', 'ฐานนิยม', 'ข้อมูลชุดหนึ่ง')) return null;
  if (!has(ctx.topic + ctx.subtopic, 'สถิติ', 'ค่าเฉลี่ย', 'ข้อมูล', 'วิเคราะห์ข้อมูล')) return null;
  const list = /(?:คือ|ได้คะแนน|คะแนน)\s*(-?\d+(?:\s*,\s*-?\d+)+(?:\s*และ\s*-?\d+)?)/.exec(t);
  if (!list) return null;
  const values = [...list[1].matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (values.length < 3 || values.length > 10) return null;
  const pairs = values.map((v, i) => ({ label: `ข้อมูลที่ ${i + 1}`, value: v, unit: '' }));
  const chart = chartFromPairs('bar', 'แผนภูมิแท่งข้อมูลที่กำหนด', pairs);
  // Mean with one unknown term: append a '?' bar, label the given mean.
  const mean = /ค่าเฉลี่ย[^.]*?(\d+(?:\.\d+)?)\s*คะแนน/.exec(t);
  if (mean && has(t, 'ต้องได้กี่คะแนน', 'สอบได้กี่คะแนน', 'ครั้งที่')) {
    const data = chart.data as Record<string, unknown>;
    const bars = [...(data.bars as Array<Record<string, unknown>>),
      { label: 'ข้อมูลที่ถาม', value: null, note: '?', isUnknown: true }];
    return {
      ...chart,
      category: 'helpful',
      data: {
        ...data,
        bars,
        altText: `แผนภูมิแท่งข้อมูลที่กำหนดคือ ${values.join(', ')} ค่าเฉลี่ยที่ต้องการคือ ${mean[1]} คะแนน ข้อมูลที่ถามคือ ?`,
        totalLabel: `ค่าเฉลี่ย ${mean[1]} คะแนน`,
      },
    };
  }
  if (values.length < 4) return null;
  return { ...chart, category: 'helpful' };
}

/* ------------------------------------------------------------------ */
/* Solids                                                              */
/* ------------------------------------------------------------------ */

function dimFields(prefix: string, v: Val | null): Record<string, unknown> {
  return v
    ? { [prefix]: v.label, [`${prefix}Value`]: v.value, [`${prefix}Unit`]: v.unit }
    : { [prefix]: '?' };
}

function rulePaintedCube(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const n = /(\d+)\s*x\s*\1\s*x\s*\1/.exec(t);
  if (n && t.includes('ลูกบาศก์') && has(t, 'ทาสี', 'จุ่มสี', 'ติดสี')) {
    const size = Number(n[1]);
    return make('geometry', 'must', 'ลูกบาศก์ทาสี',
      `ลูกบาศก์ใหญ่ขนาด ${size}x${size}x${size} ประกอบจากลูกบาศก์เล็ก ทาสีด้านนอกทุกด้าน จำนวนลูกเล็กที่ติดสีตามเงื่อนไขคือ ?`,
      {
        shape: 'cube', divisions: size, painted: true,
        side: `${size} ลูกเล็ก`, sideValue: size,
        width: `${size}`, height: `${size}`, l: `${size}`, w: `${size}`, h: `${size}`,
      });
  }
  // Stacked unit cubes described by layers / top view heights
  if (t.includes('ลูกบาศก์') && has(t, 'วางซ้อน', 'ซ้อนกัน', 'ซ้อนชั้น', 'มองจากด้านบน')) {
    const base = /(\d+)\s*x\s*(\d+)\s*ลูก/.exec(t);
    const layers = valAfter(t, ['สูง', 'ซ้อนกันสูง', 'เป็น'], 16);
    const heights = /ความสูงของแต่ละช่องคือ\s*([0-9]+(?:\s*,\s*[0-9]+)+)/.exec(t);
    if (base || heights) {
      return make('geometry', 'must', 'ลูกบาศก์วางซ้อนกัน',
        `กล่องลูกบาศก์ขนาดเท่ากันวางซ้อนกัน${base ? ` ชั้นล่างเรียงเป็นรูปสี่เหลี่ยมผืนผ้า ${base[1]}x${base[2]} ลูก` : ''}${heights ? ` ความสูงแต่ละช่องคือ ${heights[1].trim()} ลูก` : ''} จำนวนลูกบาศก์ทั้งหมดคือ ?`,
        {
          shape: 'composite',
          parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก' }],
          baseColumns: base ? Number(base[1]) : undefined,
          baseRows: base ? Number(base[2]) : undefined,
          layerHeights: heights
            ? heights[1].split(/[,\s]+/).filter((s) => /^\d+$/.test(s)).map(Number)
            : undefined,
          layersLabel: layers && layers.unit === 'ชั้น' ? layers.label : undefined,
        });
    }
    // Base described by width/length in cubes, height in layers
    const w = valAfter(t, ['กว้าง'], 14);
    const l = valAfter(t, ['ยาว'], 14);
    const h = valAfter(t, ['สูง'], 14);
    if (w && l && w.unit === 'ลูก' && l.unit === 'ลูก') {
      return make('geometry', 'must', 'ลูกบาศก์วางซ้อนกัน',
        `กล่องลูกบาศก์วางเรียงเป็นฐานกว้าง ${w.label} ยาว ${l.label}${h ? ` ซ้อนกันสูง ${h.label}` : ''} จำนวนลูกบาศก์ทั้งหมดคือ ?`,
        {
          shape: 'composite',
          parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก' }],
          baseColumns: l.value, baseRows: w.value,
          layers: h && h.unit === 'ชั้น' ? h.value : undefined,
          layersLabel: h ? h.label : undefined,
        });
    }
  }
  return null;
}

/** All กว้าง/ยาว/สูง triples in order (for one or two cuboids). */
function cuboidTriples(t: string): Array<{ w: Val; l: Val; h: Val | null }> {
  const triples: Array<{ w: Val; l: Val; h: Val | null }> = [];
  const re = /กว้าง\s*(-?\d[\d,]*(?:\.\d+)?)\s*([ก-๙.]*)\s*(?:และ\s*)?ยาว\s*(-?\d[\d,]*(?:\.\d+)?)\s*([ก-๙.]*)(?:\s*(?:และ\s*)?(?:สูง|ลึก)\s*(-?\d[\d,]*(?:\.\d+)?)\s*([ก-๙.]*))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const unit = m[4] || m[2] || m[6] || '';
    if (!/^(ซม\.|เซนติเมตร|เมตร|ม\.|มม\.|มิลลิเมตร)$/.test(unit)) continue;
    triples.push({
      w: makeVal(m[1], m[2] || unit, m.index),
      l: makeVal(m[3], m[4] || unit, m.index),
      h: m[5] ? makeVal(m[5], m[6] || unit, m.index) : null,
    });
  }
  return triples;
}

function ruleCuboid(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const triples = cuboidTriples(t);
  const cuboidContext = has(t, 'ทรงสี่เหลี่ยมมุมฉาก', 'ตู้ปลา', 'ถังน้ำ', 'กล่องพัสดุ', 'ลังไม้', 'บ่อน้ำ', 'แท่งคอนกรีต', 'กล่องไม้', 'ตู้', 'ถัง');
  if (!triples.length || !cuboidContext) return null;
  // A flat rectangle (กว้าง/ยาว only, no height anywhere) is not a cuboid.
  if (triples.every((x) => !x.h) && !has(t, 'ปริมาตร', 'ความจุ', 'จุน้ำ', 'ระดับน้ำ', 'ทรงสี่เหลี่ยมมุมฉาก')) return null;

  if (triples.length >= 2) {
    const parts = triples.slice(0, 2).map((x, i) => ({
      shape: 'cuboid',
      label: `ก้อนที่ ${i + 1}`,
      w: x.w.label, l: x.l.label, h: x.h ? x.h.label : '?',
      wValue: x.w.value, lValue: x.l.value, hValue: x.h?.value,
      unit: x.w.unit,
    }));
    return make('geometry', 'must', 'ทรงสี่เหลี่ยมมุมฉากสองก้อน',
      `ทรงสี่เหลี่ยมมุมฉากสองก้อน ${parts.map((p) => `${p.label} กว้าง ${p.w} ยาว ${p.l} สูง ${p.h}`).join(' และ ')} ค่าที่ถามคือ ?`,
      {
        shape: 'composite', parts,
        ...dimFields('w', triples[0].w), ...dimFields('l', triples[0].l), ...dimFields('h', triples[0].h),
        note: (() => {
          const wh = valAfter(t, ['มีน้ำสูง', 'น้ำสูง'], 14);
          return wh ? `ระดับน้ำก้อนแรก ${wh.label}` : undefined;
        })(),
      });
  }

  const { w, l, h } = triples[0];
  // Water level: only a directly given fraction/percent becomes fillRatio;
  // a given water height is labelled, never converted to a ratio.
  const fillFrac = /น้ำอยู่\s*(\d+)\s*\/\s*(\d+)\s*ของ/.exec(t)
    ?? /สูงของน้ำเป็น\s*(\d+)\s*\/\s*(\d+)\s*ของ/.exec(t);
  const fillPct = /น้ำ(?:ลงไป)?\s*(\d+(?:\.\d+)?)%\s*ของความจุ/.exec(t);
  const waterH = valAfter(t, ['เติมน้ำสูง', 'มีน้ำอยู่สูง', 'บรรจุอยู่สูง', 'อยู่สูง', 'น้ำสูง', 'มีน้ำสูง'], 16);
  const waterRise = valAfter(t, ['ระดับน้ำสูงขึ้น'], 16);
  const data: Record<string, unknown> = {
    shape: 'cuboid',
    ...dimFields('w', w), ...dimFields('l', l), ...dimFields('h', h),
    width: l.label, height: h ? h.label : '?',
  };
  if (fillFrac) {
    data.fillRatio = Number(fillFrac[1]) / Number(fillFrac[2]);
    data.fillLabel = `น้ำ ${fillFrac[1]}/${fillFrac[2]} ของถัง`;
  } else if (fillPct) {
    data.fillRatio = Number(fillPct[1]) / 100;
    data.fillLabel = `น้ำ ${fillPct[1]}% ของความจุ`;
  } else if (waterH && (!h || waterH.value !== h.value)) {
    data.fillLabel = `ระดับน้ำ ${waterH.label}`;
    data.waterHeight = waterH.label;
  }
  if (waterRise) data.note = `ระดับน้ำสูงขึ้น ${waterRise.label}`;
  return make('geometry', 'must', 'ทรงสี่เหลี่ยมมุมฉาก',
    `ทรงสี่เหลี่ยมมุมฉากกว้าง ${w.label} ยาว ${l.label} สูง ${h ? h.label : '?'}${data.fillLabel ? ` ${data.fillLabel}` : ''} ค่าที่ถามคือ ?`,
    data);
}

function ruleCube(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('ลูกบาศก์')) return null;
  const side = valAfter(t, ['ลูกบาศก์ยาวด้านละ', 'ลูกบาศก์ด้านละ', 'ทรงลูกบาศก์ยาวด้านละ', 'กล่องลูกบาศก์ยาวด้านละ', 'ด้านละ'], 18);
  if (side && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(side.unit)) {
    return make('geometry', 'must', 'ทรงลูกบาศก์',
      `ทรงลูกบาศก์ยาวด้านละ ${side.label} ค่าที่ถามคือ ?`,
      {
        shape: 'cube',
        ...dimFields('side', side),
        width: side.label, height: side.label,
        l: side.label, w: side.label, h: side.label,
      });
  }
  return null;
}

function ruleRoundSolids(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const radius = valAfter(t, ['รัศมี'], 16);
  const diameter = valAfter(t, ['เส้นผ่านศูนย์กลาง'], 16);
  const height = valAfter(t, ['สูง'], 16);

  if (t.includes('ทรงกระบอก')) {
    if (!radius && !diameter) return null;
    return make('geometry', 'must', 'ทรงกระบอก',
      `ทรงกระบอก${radius ? `รัศมี ${radius.label}` : `เส้นผ่านศูนย์กลาง ${diameter!.label}`}${height ? ` สูง ${height.label}` : ''} ค่าที่ถามคือ ?`,
      {
        shape: 'cylinder',
        radiusLabel: radius ? radius.label : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        heightLabel: height ? height.label : '?',
        ...dimFields('radius', radius), ...dimFields('height', height),
      });
  }
  if (has(t, 'กรวย')) {
    if (!radius && !diameter) return null;
    return make('geometry', 'must', 'กรวย',
      `กรวย${radius ? `รัศมีฐาน ${radius.label}` : `เส้นผ่านศูนย์กลางฐาน ${diameter!.label}`}${height ? ` สูง ${height.label}` : ''} ค่าที่ถามคือ ?`,
      {
        shape: 'cone',
        radiusLabel: radius ? radius.label : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        heightLabel: height ? height.label : '?',
        ...dimFields('radius', radius), ...dimFields('height', height),
      });
  }
  if (t.includes('ทรงกลม')) {
    if (!radius && !diameter) return null;
    return make('geometry', 'must', 'ทรงกลม',
      `ทรงกลม${radius ? `รัศมี ${radius.label}` : `เส้นผ่านศูนย์กลาง ${diameter!.label}`} ค่าที่ถามคือ ?`,
      {
        shape: 'sphere',
        radiusLabel: radius ? radius.label : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        ...dimFields('radius', radius),
      });
  }
  if (t.includes('พีระมิด') && !t.includes('รูปคลี่')) {
    const base = valAfter(t, ['ฐานยาวด้านละ', 'ฐานกว้าง', 'ฐานยาว'], 18);
    return make('geometry', 'must', 'พีระมิด',
      `พีระมิด${base ? `ฐานยาว ${base.label}` : ''}${height ? ` สูง ${height.label}` : ''} ค่าที่ถามคือ ?`,
      {
        shape: 'pyramid',
        baseLabel: base ? base.label : '?',
        heightLabel: height ? height.label : '?',
        ...dimFields('base', base), ...dimFields('height', height),
      });
  }
  if (t.includes('ปริซึม')) {
    const baseShape = t.includes('ฐานสามเหลี่ยม') ? 'triangle' : t.includes('ฐานสี่เหลี่ยม') ? 'square' : undefined;
    const base = valAfter(t, ['ฐานยาว', 'ฐานกว้าง'], 18);
    const length = valAfter(t, ['ยาว'], 16);
    // Property-count item: schematic only, counts stay '?'.
    const propertyOnly = has(t, 'จำนวนหน้า', 'จุดยอด', 'สันขอบ') && !base && !height;
    return make('geometry', propertyOnly ? 'helpful' : 'must', 'ปริซึม',
      `ปริซึม${baseShape === 'triangle' ? 'ฐานสามเหลี่ยม' : baseShape === 'square' ? 'ฐานสี่เหลี่ยม' : ''}${base ? ` ฐานยาว ${base.label}` : ''}${height ? ` สูง ${height.label}` : ''} ค่าที่ถามคือ ?`,
      {
        shape: 'prism', baseShape,
        baseLabel: base ? base.label : '?',
        heightLabel: height ? height.label : '?',
        lengthLabel: length && length !== base ? length.label : undefined,
        ...dimFields('base', base), ...dimFields('height', height),
      });
  }
  if (t.includes('ทรงสี่เหลี่ยมมุมฉาก') && has(t, 'จำนวนหน้า', 'จุดยอด', 'เส้นขอบ')) {
    return make('geometry', 'helpful', 'ทรงสี่เหลี่ยมมุมฉาก',
      'ทรงสี่เหลี่ยมมุมฉาก จำนวนหน้า จุดยอดมุม และเส้นขอบคือ ?',
      { shape: 'cuboid', w: '?', l: '?', h: '?', width: '?', height: '?' });
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Plane geometry                                                      */
/* ------------------------------------------------------------------ */

function ruleCircles(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (has(t, 'แผนภูมิรูปวงกลม', 'แผนภูมิวงกลม')) return null; // handled as chart
  if (!t.includes('วงกลม') && !t.includes('วงแหวน')) return null;
  // Odd-one-out / classification lists get no figure.
  if (has(t, 'ไม่เข้าพวก', 'ต่างจากพวก')) return null;

  const outer = valAfter(t, ['รัศมีภายนอก', 'รัศมีวงนอก', 'รัศมีนอก'], 16);
  const inner = valAfter(t, ['รัศมีภายใน', 'รัศมีวงใน', 'รัศมีใน', 'สระน้ำตรงกลางรัศมี', 'ตรงกลางรัศมี'], 16);
  const pathWidth = valAfter(t, ['ทางเดินรอบนอกกว้าง', 'ทางเดินกว้าง', 'สร้างทางเดินรอบนอกกว้าง'], 16);
  const radius = valAfter(t, ['รัศมี'], 16);
  if (t.includes('วงแหวน') || (outer && inner) || (pathWidth && radius)) {
    const innerR = inner ?? radius;
    return make('geometry', 'must', 'พื้นที่วงแหวน',
      `วงแหวน${outer ? `รัศมีภายนอก ${outer.label}` : 'รัศมีภายนอก ?'}${innerR ? ` รัศมีภายใน ${innerR.label}` : ''}${pathWidth ? ` ทางเดินกว้าง ${pathWidth.label}` : ''} พื้นที่วงแหวนคือ ?`,
      {
        shape: 'annulus',
        outerRadiusLabel: outer ? outer.label : '?',
        innerRadiusLabel: innerR ? innerR.label : '?',
        ...dimFields('outerRadius', outer),
        ...dimFields('innerRadius', innerR),
        note: pathWidth ? `ทางเดินกว้าง ${pathWidth.label}` : undefined,
      });
  }

  const diameter = valAfter(t, ['เส้นผ่านศูนย์กลาง'], 16);
  if (t.includes('ครึ่งวงกลม')) {
    if (!radius && !diameter) return null;
    return make('geometry', 'must', 'ครึ่งวงกลม',
      `ครึ่งวงกลม${radius ? `รัศมี ${radius.label}` : `เส้นผ่านศูนย์กลาง ${diameter!.label}`} ค่าที่ถามคือ ?`,
      {
        shape: 'semicircle',
        radiusLabel: radius ? radius.label : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        ...dimFields('radius', radius),
      });
  }

  const circumference = valAfter(t, ['เส้นรอบวงยาว', 'เส้นรอบวง'], 16);
  if (radius || diameter || circumference) {
    return make('geometry', 'must', 'วงกลม',
      `วงกลม${radius ? `รัศมี ${radius.label}` : diameter ? `เส้นผ่านศูนย์กลาง ${diameter.label}` : `เส้นรอบวงยาว ${circumference!.label}`} ค่าที่ถามคือ ?`,
      {
        shape: 'circle',
        radiusLabel: radius ? radius.label : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        circumferenceLabel: circumference && !radius && !diameter ? circumference.label : undefined,
        ...dimFields('radius', radius),
        note: circumference && !radius && !diameter ? `เส้นรอบวง ${circumference.label}` : undefined,
      });
  }
  return null;
}

function ruleTrapezoid(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('คางหมู')) return null;
  const pair = pairAfter(t, ['ด้านคู่ขนานยาว', 'ด้านคู่ขนาน AB ยาว', 'ด้านคู่ขนาน']);
  const height = valAfter(t, ['ระยะห่างระหว่างด้านคู่ขนานเท่ากับ', 'ระยะห่างระหว่างด้านคู่ขนาน', 'ระยะตั้งฉากระหว่างด้านคู่ขนานเท่ากับ', 'สูง'], 20);
  const area = valAfter(t, ['มีพื้นที่', 'พื้นที่'], 16);
  if (!pair) return null;
  const [a, b] = pair;
  const top = a.value <= b.value ? a : b;
  const bottom = a.value <= b.value ? b : a;
  const heightAsked = !height || /ความสูง[^.]{0,24}กี่/.test(t);
  return make('geometry', 'must', 'รูปสี่เหลี่ยมคางหมู',
    `รูปสี่เหลี่ยมคางหมูด้านคู่ขนานยาว ${a.label} และ ${b.label} สูง ${height && !heightAsked ? height.label : '?'}${area && heightAsked ? ` พื้นที่ ${area.label}` : ''} ค่าที่ถามคือ ?`,
    {
      shape: 'trapezoid',
      ...dimFields('top', top),
      ...dimFields('bottom', bottom),
      ...dimFields('height', heightAsked ? null : height),
      diagonal: t.includes('เส้นทแยงมุม') || undefined,
      note: area && heightAsked ? `พื้นที่ ${area.label}` : undefined,
    });
}

function ruleRhombusKiteParallelogram(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (has(t, 'สมบัติเฉพาะ', 'ชนิดใดที่มี', 'ข้อใดคือสมบัติ')) return null;

  if (t.includes('ขนมเปียกปูน') || t.includes('รูปว่าว')) {
    const kite = t.includes('รูปว่าว') && !t.includes('ขนมเปียกปูน');
    const diagonals = pairAfter(t, ['เส้นทแยงมุมยาว', 'เส้นทแยงมุม']);
    if (diagonals) {
      return make('geometry', 'must', kite ? 'รูปสี่เหลี่ยมรูปว่าว' : 'รูปสี่เหลี่ยมขนมเปียกปูน',
        `${kite ? 'รูปสี่เหลี่ยมรูปว่าว' : 'รูปสี่เหลี่ยมขนมเปียกปูน'}เส้นทแยงมุมยาว ${diagonals[0].label} และ ${diagonals[1].label} พื้นที่คือ ?`,
        {
          shape: kite ? 'kite' : 'rhombus',
          ...dimFields('diagonal1', diagonals[0]),
          ...dimFields('diagonal2', diagonals[1]),
        });
    }
    const side = valAfter(t, ['ยาวด้านละ', 'ด้านละ'], 16);
    const height = valAfter(t, ['ความสูง', 'ระยะห่างระหว่างด้านตรงข้าม', 'สูง'], 20);
    if (side || height) {
      return make('geometry', 'must', 'รูปสี่เหลี่ยมขนมเปียกปูน',
        `รูปสี่เหลี่ยมขนมเปียกปูน${side ? `ยาวด้านละ ${side.label}` : ''}${height ? ` สูง ${height.label}` : ''} พื้นที่คือ ?`,
        {
          shape: 'rhombus',
          ...dimFields('side', side),
          ...dimFields('height', height),
          width: side ? side.label : '?',
        });
    }
    return null;
  }

  if (t.includes('ด้านขนาน')) {
    const acute = valAfter(t, ['มุมแหลมขนาด', 'มุมแหลม'], 16);
    if (acute && acute.unit === 'องศา') {
      return make('geometry', 'must', 'รูปสี่เหลี่ยมด้านขนาน',
        `รูปสี่เหลี่ยมด้านขนานมีมุมแหลมขนาด ${acute.label} มุมป้านที่อยู่ติดกันมีขนาด ?`,
        {
          shape: 'parallelogram', base: '?', height: '?', width: '?',
          angles: [`${acute.value}°`, '?'], angle1: `${acute.value}°`, angle2: '?',
        });
    }
    const base = valAfter(t, ['ฐานยาว', 'ฐาน'], 16);
    const height = valAfter(t, ['สูง'], 16);
    const area = valAfter(t, ['มีพื้นที่', 'พื้นที่'], 16);
    const heightAsked = /สูงกี่|ความสูง[^.]{0,20}กี่/.test(t);
    if (base || area) {
      return make('geometry', 'must', 'รูปสี่เหลี่ยมด้านขนาน',
        `รูปสี่เหลี่ยมด้านขนาน${base ? `ฐานยาว ${base.label}` : ''} สูง ${height && !heightAsked ? height.label : '?'}${area ? ` พื้นที่ ${area.label}` : ''} ค่าที่ถามคือ ?`,
        {
          shape: 'parallelogram',
          ...dimFields('base', base),
          ...dimFields('height', heightAsked ? null : height),
          width: base ? base.label : '?',
          note: area ? `พื้นที่ ${area.label}` : undefined,
        });
    }
  }
  return null;
}

/** Rectangle/square composites: shaded triangle, path around, cut corners, midpoints. */
function ruleRectangleComposite(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const w = valAfter(t, ['กว้าง'], 16);
  const l = valAfter(t, ['ยาว'], 16);
  const dims = w && l && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(w.unit) && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(l.unit);

  // Square with a circle cut out / largest circle inside
  const side = valAfter(t, ['สี่เหลี่ยมจัตุรัสยาวด้านละ', 'จัตุรัสยาวด้านละ', 'ด้านละ'], 18);
  if (side && t.includes('วงกลม') && has(t, 'ตัด', 'บรรจุ')) {
    return make('geometry', 'must', 'รูปประกอบสี่เหลี่ยมจัตุรัสกับวงกลม',
      `กระดาษรูปสี่เหลี่ยมจัตุรัสยาวด้านละ ${side.label} ตัดรูปวงกลมที่ใหญ่ที่สุดออก พื้นที่ส่วนที่เหลือคือ ?`,
      {
        shape: 'composite',
        parts: [
          { shape: 'square', side: side.label, sideValue: side.value },
          { shape: 'circle', radiusLabel: '?' },
        ],
        width: side.label, height: side.label,
      });
  }

  if (!dims) {
    // Rectangle with given area and midpoint triangle (no side lengths given)
    const area = valAfter(t, ['มีพื้นที่', 'พื้นที่'], 16);
    if (t.includes('สี่เหลี่ยมผืนผ้า') && area && t.includes('จุดกึ่งกลาง')) {
      return make('geometry', 'must', 'รูปสี่เหลี่ยมผืนผ้ากับจุดกึ่งกลางด้าน',
        `รูปสี่เหลี่ยมผืนผ้ามีพื้นที่ ${area.label} จุดบนด้านเป็นจุดกึ่งกลาง พื้นที่รูปสามเหลี่ยมที่ถามคือ ?`,
        {
          shape: 'composite',
          parts: [
            { shape: 'rectangle', width: '?', height: '?' },
            { shape: 'triangle', label: 'พื้นที่ = ?' },
          ],
          width: '?', height: '?',
          note: `พื้นที่สี่เหลี่ยมผืนผ้า ${area.label}`,
        });
    }
    return null;
  }

  const width = w.value <= l.value ? w : l;
  const length = w.value <= l.value ? l : w;

  if (has(t, 'ทางเดิน') && has(t, 'ล้อมรอบ', 'รอบสระ', 'รอบ')) {
    const path = valAfter(t, ['ทางเดินกว้าง'], 16);
    if (path) {
      return make('geometry', 'must', 'ทางเดินรอบรูปสี่เหลี่ยมผืนผ้า',
        `รูปสี่เหลี่ยมผืนผ้ากว้าง ${width.label} ยาว ${length.label} มีทางเดินกว้าง ${path.label} ล้อมรอบทุกด้าน พื้นที่ทางเดินคือ ?`,
        {
          shape: 'composite',
          parts: [
            { shape: 'rectangle', width: length.label, height: width.label, label: 'พื้นที่ด้านใน' },
            { shape: 'rectangle', width: '?', height: '?', label: `ทางเดินกว้าง ${path.label}` },
          ],
          width: length.label, height: width.label,
          note: `ทางเดินกว้าง ${path.label}`,
        });
    }
  }

  if (t.includes('ตัดมุม') && has(t, 'พับ', 'กล่อง')) {
    const cut = valAfter(t, ['ตัดมุมทั้ง 4 ออกเป็นรูปสี่เหลี่ยมจัตุรัสยาวด้านละ', 'ด้านละ'], 20);
    if (cut) {
      return make('geometry', 'must', 'รูปคลี่กล่องไม่มีฝา',
        `แผ่นกระดาษรูปสี่เหลี่ยมผืนผ้ากว้าง ${width.label} ยาว ${length.label} ตัดมุมทั้ง 4 ออกเป็นรูปสี่เหลี่ยมจัตุรัสยาวด้านละ ${cut.label} แล้วพับเป็นกล่องไม่มีฝา ความจุคือ ?`,
        {
          shape: 'net', solid: 'cuboid', openTop: true,
          ...dimFields('width', length), ...dimFields('height', width),
          cutSquare: cut.label, cutSquareValue: cut.value,
        });
    }
  }

  if (has(t, 'ตัว L', 'ตัดมุมหนึ่งออก', 'ถูกตัดมุมออก')) {
    const cut = valAfter(t, ['สี่เหลี่ยมจัตุรัสยาวด้านละ', 'ด้านละ'], 18);
    if (cut) {
      return make('geometry', 'must', 'รูปประกอบตัดมุม',
        `รูปสี่เหลี่ยมผืนผ้ากว้าง ${width.label} ยาว ${length.label} ตัดมุมออกเป็นรูปสี่เหลี่ยมจัตุรัสยาวด้านละ ${cut.label} พื้นที่ส่วนที่เหลือคือ ?`,
        {
          shape: 'composite',
          parts: [
            { shape: 'rectangle', width: length.label, height: width.label },
            { shape: 'square', side: cut.label, label: 'ส่วนที่ตัดออก' },
          ],
          width: length.label, height: width.label,
          note: `ตัดมุมด้านละ ${cut.label}`,
        });
    }
  }

  if (has(t, 'แรเงา') && t.includes('สามเหลี่ยม')) {
    return make('geometry', 'must', 'พื้นที่แรเงาในรูปสี่เหลี่ยมผืนผ้า',
      `รูปสี่เหลี่ยมผืนผ้ากว้าง ${width.label} ยาว ${length.label} มีรูปสามเหลี่ยมแรเงาฐานติดด้านยาวและจุดยอดแตะด้านตรงข้าม พื้นที่ส่วนที่แรเงาคือ ?`,
      {
        shape: 'composite',
        parts: [
          { shape: 'rectangle', width: length.label, height: width.label },
          { shape: 'triangle', shaded: true, label: 'พื้นที่แรเงา = ?' },
        ],
        width: length.label, height: width.label, shadedTriangle: true,
      });
  }
  return null;
}

function ruleRectangleSquare(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (has(t, 'ไม่เข้าพวก', 'ต่างจากพวก', 'สมบัติ')) return null;

  // Percent change of sides (no dimensions given) → helpful schematic
  if (t.includes('สี่เหลี่ยมผืนผ้า') && /เพิ่มความยาวขึ้น\s*\d+%/.test(t)) {
    const up = /เพิ่มความยาวขึ้น\s*(\d+(?:\.\d+)?)%/.exec(t);
    const down = /ลดความกว้างลง\s*(\d+(?:\.\d+)?)%/.exec(t);
    if (up && down) {
      return make('geometry', 'helpful', 'รูปสี่เหลี่ยมผืนผ้าที่เปลี่ยนขนาดด้าน',
        `รูปสี่เหลี่ยมผืนผ้าเพิ่มความยาวขึ้น ${up[1]}% และลดความกว้างลง ${down[1]}% พื้นที่ใหม่เปลี่ยนแปลง ?`,
        {
          shape: 'rectangle', width: `ยาว +${up[1]}%`, height: `กว้าง -${down[1]}%`,
          lengthChangePercent: Number(up[1]), widthChangePercent: -Number(down[1]),
        });
    }
  }

  const w = valAfter(t, ['กว้าง'], 16);
  const l = valAfter(t, ['ยาว'], 16);
  if (t.includes('สี่เหลี่ยมผืนผ้า') && w && l
    && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(w.unit) && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(l.unit)) {
    const width = w.value <= l.value ? w : l;
    const length = w.value <= l.value ? l : w;
    return make('geometry', 'must', 'รูปสี่เหลี่ยมผืนผ้า',
      `รูปสี่เหลี่ยมผืนผ้ากว้าง ${width.label} ยาว ${length.label} ค่าที่ถามคือ ?`,
      {
        shape: 'rectangle',
        ...dimFields('width', length),
        ...dimFields('height', width),
      });
  }

  if (t.includes('สี่เหลี่ยมจัตุรัส')) {
    const side = valAfter(t, ['ยาวด้านละ', 'ด้านละ'], 16);
    if (side && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(side.unit)) {
      // Cutting into smaller squares: the small side may be the unknown.
      const cutAsk = has(t, 'ตัดแบ่ง', 'ตัดได้') && /ด้านละกี่/.test(t);
      return make('geometry', 'must', 'รูปสี่เหลี่ยมจัตุรัส',
        `รูปสี่เหลี่ยมจัตุรัสยาวด้านละ ${side.label}${cutAsk ? ' ตัดแบ่งเป็นรูปสี่เหลี่ยมจัตุรัสขนาดใหญ่ที่สุด แต่ละแผ่นยาวด้านละ ?' : ' ค่าที่ถามคือ ?'}`,
        {
          shape: 'square',
          ...dimFields('side', side),
          width: side.label, height: side.label,
        });
    }
    const area = valAfter(t, ['มีพื้นที่', 'พื้นที่'], 16);
    const perimeter = valAfter(t, ['ความยาวรอบรูป', 'รอบรูป'], 20)
      ?? (has(t, 'ดัดเป็นรูปสี่เหลี่ยมจัตุรัส', 'ดัดเป็นสี่เหลี่ยมจัตุรัส')
        ? valAfter(t, ['ลวดเส้นหนึ่งยาว', 'ลวดยาว', 'เชือกยาว'], 16)
        : null);
    if ((area && /ตร|ตาราง/.test(area.unit)) || perimeter) {
      const given = area && /ตร|ตาราง/.test(area.unit) ? area : perimeter!;
      return make('geometry', 'must', 'รูปสี่เหลี่ยมจัตุรัส',
        `รูปสี่เหลี่ยมจัตุรัส${given === area ? `มีพื้นที่ ${given.label}` : `มีความยาวรอบรูป ${given.label}`} ยาวด้านละ ?`,
        {
          shape: 'square', side: '?', width: '?', height: '?',
          note: given === area ? `พื้นที่ ${given.label}` : `รอบรูป ${given.label}`,
        });
    }
    if (t.includes('แกนสมมาตร')) {
      return make('geometry', 'helpful', 'รูปสี่เหลี่ยมจัตุรัส',
        'รูปสี่เหลี่ยมจัตุรัส มีแกนสมมาตรทั้งหมด ? แกน',
        { shape: 'square', side: '?', width: '?', height: '?', note: 'แกนสมมาตร = ?' });
    }
  }
  if (t.includes('สี่เหลี่ยมผืนผ้า') && t.includes('แกนสมมาตร')) {
    return make('geometry', 'helpful', 'รูปสี่เหลี่ยมผืนผ้า',
      'รูปสี่เหลี่ยมผืนผ้าที่ด้านกว้างไม่เท่ากับด้านยาว มีแกนสมมาตรทั้งหมด ? แกน',
      { shape: 'rectangle', width: 'ยาว', height: 'กว้าง', note: 'แกนสมมาตร = ?' });
  }
  return null;
}

function ruleTriangle(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('สามเหลี่ยม')) return null;
  if (has(t, 'ไม่เข้าพวก', 'ต่างจากพวก')) return null;

  // Subdivided triangle counting
  const dividers = /ลากเส้นตรงจากจุดยอด[^0-9]*(\d+)\s*เส้น/.exec(t)
    ?? /แบ่งจากจุดยอด[^0-9]*เส้นตรง\s*(\d+)\s*เส้น/.exec(t)
    ?? /เส้นตรงจากจุดยอดบนลงมายังฐานแบ่งฐานออกเป็น\s*(\d+)\s*ส่วน/.exec(t);
  if (dividers && has(t, 'นับ', 'ทั้งหมดกี่รูป', 'เกิดรูปสามเหลี่ยม')) {
    const isParts = t.includes('แบ่งฐานออกเป็น');
    const lines = isParts ? Number(dividers[1]) - 1 : Number(dividers[1]);
    return make('geometry', 'must', 'รูปสามเหลี่ยมที่แบ่งด้วยเส้นจากจุดยอด',
      `รูปสามเหลี่ยมใหญ่ถูกลากเส้นจากจุดยอดลงมายังฐาน ${lines} เส้น จะนับรูปสามเหลี่ยมทั้งหมดได้ ? รูป`,
      { shape: 'triangle', dividers: lines, baseParts: lines + 1, base: '?', height: '?' });
  }

  // Right triangle with legs (and maybe hypotenuse) given
  const legs = pairAfter(t, ['ด้านประกอบมุมฉากยาว', 'ด้านประกอบมุมฉาก']);
  if (legs) {
    const hyp = valAfter(t, ['ด้านตรงข้ามมุมฉากยาว', 'ด้านตรงข้ามมุมฉาก'], 18);
    return make('geometry', 'must', 'รูปสามเหลี่ยมมุมฉาก',
      `รูปสามเหลี่ยมมุมฉากด้านประกอบมุมฉากยาว ${legs[0].label} และ ${legs[1].label} ด้านตรงข้ามมุมฉากยาว ${hyp ? hyp.label : '?'}`,
      {
        shape: 'right_triangle',
        ...dimFields('base', legs[0]),
        ...dimFields('height', legs[1]),
        ...dimFields('hyp', hyp),
      });
  }

  const base = valAfter(t, ['ฐานยาว', 'ฐาน'], 16);
  const height = valAfter(t, ['ส่วนสูง', 'สูง'], 16);
  if (base && height && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(base.unit)) {
    return make('geometry', 'must', 'รูปสามเหลี่ยม',
      `รูปสามเหลี่ยมฐานยาว ${base.label} สูง ${height.label} พื้นที่คือ ?`,
      {
        shape: 'triangle',
        ...dimFields('base', base),
        ...dimFields('height', height),
      });
  }

  // Angle problems on a triangle: given angles labelled, asked angle '?'
  const angles = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:องศา|°)/g)]
    .map((m) => Number(m[1]))
    .filter((a) => a > 0 && a < 180);
  const rightAngle = t.includes('มุมฉาก') && !t.includes('สามเหลี่ยมมุมฉากมีด้าน');
  if (angles.length >= 1 && (rightAngle || angles.length >= 2 || t.includes('หน้าจั่ว'))) {
    const labels = [
      ...(rightAngle ? ['90°'] : []),
      ...angles.map((a) => `${a}°`),
      '?',
    ];
    return make('geometry', 'must', t.includes('หน้าจั่ว') ? 'รูปสามเหลี่ยมหน้าจั่ว' : 'รูปสามเหลี่ยม',
      `${t.includes('หน้าจั่ว') ? 'รูปสามเหลี่ยมหน้าจั่ว' : 'รูปสามเหลี่ยม'}มุมที่กำหนดคือ ${labels.slice(0, -1).join(', ')} มุมที่ถามคือ ?`,
      {
        shape: rightAngle ? 'right_triangle' : 'triangle',
        angles: labels,
        angle1: labels[0], angle2: labels[1] ?? '?',
        base: '?', height: '?', hyp: '?',
      });
  }
  return null;
}

function ruleRegularPolygon(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const sides = polygonSides(t);
  if (!sides || sides < 3 || sides > 16) return null;
  if (!has(t, 'ด้านเท่า', 'มุมภายใน', 'เส้นทแยงมุม', 'ผลบวกของมุม', 'ผลรวมของมุม')) return null;
  const side = valAfter(t, ['ยาวด้านละ', 'ด้านละ'], 16);
  return make('geometry', 'must', `รูป ${sides} เหลี่ยมด้านเท่า`,
    `รูป ${sides} เหลี่ยมด้านเท่า${side ? `ยาวด้านละ ${side.label}` : ''} ค่าที่ถามคือ ?`,
    {
      shape: 'regular_polygon',
      sides,
      label: `รูป ${sides} เหลี่ยมด้านเท่า`,
      ...dimFields('side', side),
      note: has(t, 'มุมภายใน', 'ผลบวกของมุม', 'ผลรวมของมุม') ? 'มุมภายใน = ?' : undefined,
    });
}

function ruleAngles(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Parallel lines with a transversal
  if (has(t, 'เส้นขนาน', 'ขนานกัน', 'L₁ ขนาน', 'ขนานกับ', '//')) {
    // Algebraic angle expressions are givens; x stays unknown.
    const exprs = [...t.matchAll(/\(\s*([^()]*x[^()]*)\)\s*°/g)].map((m) => `(${m[1].trim()})°`);
    if (exprs.length >= 2) {
      return make('geometry', 'must', 'เส้นขนานและเส้นตัดขวาง',
        `เส้นตรงสองเส้นขนานกัน มีเส้นตัดขวาง มุมที่กำหนดคือ ${exprs[0]} และ ${exprs[1]} ค่าของ x คือ ?`,
        {
          shape: 'angle', kind: 'parallel_angles', parallel: true,
          angle1: exprs[0], angle2: exprs[1], angles: exprs,
        });
    }
    const givenRaw = valAfter(t, ['ขนาด', 'กาง', 'มุมหนึ่งกาง', 'มุมภายในข้างเดียวกันขนาด'], 18);
    const given = (givenRaw && (givenRaw.unit === 'องศา' || givenRaw.unit === '°') ? givenRaw : null)
      ?? (() => {
        const m = /(\d+(?:\.\d+)?)\s*(?:°|องศา)/.exec(t);
        return m ? makeVal(m[1], '°', m.index) : null;
      })();
    const relation = /มุมใหญ่มีขนาดเป็น\s*(\d+(?:\.\d+)?)\s*เท่าของมุมเล็ก/.exec(t);
    if (!given && relation) {
      return make('geometry', 'must', 'เส้นขนานและเส้นตัดขวาง',
        `เส้นตรงสองเส้นขนานกัน มีเส้นตัดขวาง มุมใหญ่มีขนาดเป็น ${relation[1]} เท่าของมุมเล็ก มุมทั้งสองมีขนาดต่างกัน ? องศา`,
        {
          shape: 'angle', kind: 'parallel_angles', parallel: true,
          angle1: 'มุมเล็ก', angle2: `${relation[1]} เท่าของมุมเล็ก`,
          angles: ['มุมเล็ก', `${relation[1]} เท่าของมุมเล็ก`],
        });
    }
    if (given && given.value > 0 && given.value < 180) {
      return make('geometry', 'must', 'เส้นขนานและเส้นตัดขวาง',
        `เส้นตรงสองเส้นขนานกัน มีเส้นตัดขวาง มุมที่กำหนดกาง ${given.value}° มุมที่ถามคือ ?`,
        {
          shape: 'angle', kind: 'parallel_angles', parallel: true,
          angle1: `${given.value}°`, angle2: '?',
          angles: [`${given.value}°`, '?'],
        });
    }
    return null;
  }

  // Clock hands angle (time given, angle unknown)
  const clock = /เวลา\s*(\d{1,2})[:.](\d{2})\s*น\./.exec(t);
  if (clock && has(t, 'เข็มสั้น', 'เข็มยาว') && t.includes('มุม')) {
    const time = `${clock[1].padStart(2, '0')}:${clock[2]}`;
    return make('geometry', 'helpful', 'มุมระหว่างเข็มนาฬิกา',
      `นาฬิกาเวลา ${time} น. มุมระหว่างเข็มสั้นกับเข็มยาวกาง ? องศา`,
      { shape: 'angle', kind: 'clock', time, timeLabel: `${time} น.`, angle1: '?', angles: ['?'] });
  }

  const minuteHand = /เข็มยาวของนาฬิกาชี้ที่เลข\s*(\d+)[^.]*?ผ่านไป\s*(\d+)\s*นาที/.exec(t);
  if (minuteHand) {
    return make('geometry', 'helpful', 'การหมุนของเข็มยาว',
      `เข็มยาวของนาฬิกาชี้ที่เลข ${minuteHand[1]} เมื่อเวลาผ่านไป ${minuteHand[2]} นาที เข็มยาวจะหมุนตามเข็มนาฬิกาไป ? องศา และชี้ที่เลข ?`,
      {
        shape: 'angle', kind: 'clock', startNumber: Number(minuteHand[1]),
        minutes: Number(minuteHand[2]), angle1: '?', angles: ['?'],
      });
  }

  // Angles on a straight line / right angle split
  if (has(t, 'เส้นตรงเส้นหนึ่งถูกแบ่ง', 'มุมประชิด', 'มุมฉากถูกแบ่ง', 'บนเส้นตรง')) {
    const given = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:องศา|°)/g)].map((m) => Number(m[1]));
    const rightSplit = t.includes('มุมฉากถูกแบ่ง');
    const right = t.includes('มุมฉาก');
    if (given.length >= 1) {
      const labels = [...given.map((a) => `${a}°`), ...(right && !rightSplit ? ['มุมฉาก'] : []), '?'];
      return make('geometry', 'must', rightSplit ? 'มุมฉากที่ถูกแบ่ง' : 'มุมบนเส้นตรง',
        `${rightSplit ? 'มุมฉากถูกแบ่งเป็นมุมย่อย' : 'มุมเรียงติดกันบนเส้นตรง'} มุมที่กำหนดคือ ${labels.slice(0, -1).join(', ')} มุมที่เหลือคือ ?`,
        {
          shape: 'angle', kind: rightSplit ? 'right_angle_split' : 'straight_line',
          angles: labels, angle1: labels[0], angle2: '?',
        });
    }
  }

  // Quadrilateral with three given angles
  if (t.includes('สี่เหลี่ยม') && t.includes('มุม')) {
    const given = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:องศา|°)/g)].map((m) => Number(m[1]));
    if (given.length >= 3) {
      const labels = [...given.slice(0, 3).map((a) => `${a}°`), '?'];
      return make('geometry', 'must', 'มุมภายในรูปสี่เหลี่ยม',
        `รูปสี่เหลี่ยมมีมุมสามมุมกาง ${labels.slice(0, 3).join(', ')} มุมที่สี่คือ ?`,
        { shape: 'angle', kind: 'quadrilateral', angles: labels, angle1: labels[0], angle2: '?' });
    }
  }
  return null;
}

/** Direction legs on a compass grid; displacement/direction stays '?'. */
function ruleDirection(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const facing = /หันหน้าไปทางทิศ(เหนือ|ใต้|ตะวันออก|ตะวันตก)/.exec(t);
  if (facing && has(t, 'ขวามือ', 'ซ้ายมือ', 'ด้านหลัง')) {
    const turn = /หมุนตัวไปทาง(ขวามือ|ซ้ายมือ)\s*(\d+)\s*องศา/.exec(t);
    return make('geometry', 'helpful', 'แผนภาพทิศทาง',
      `ยืนหันหน้าไปทางทิศ${facing[1]}${turn ? ` แล้วหมุนตัวไปทาง${turn[1]} ${turn[2]} องศา` : ''} ทิศที่ถามคือ ?`,
      {
        shape: 'coordinate_grid', compass: true, facing: facing[1],
        points: [{ label: 'จุดยืน', x: 0, y: 0 }],
        unknownLabel: '?',
      });
  }
  const relative = [...t.matchAll(/([ก-๙]{2,16})อยู่ทางทิศ(เหนือ|ใต้|ตะวันออก|ตะวันตก|ตะวันออกเฉียงเหนือ|ตะวันตกเฉียงเหนือ|ตะวันออกเฉียงใต้|ตะวันตกเฉียงใต้)ของ([ก-๙]{2,16})/g)];
  if (relative.length >= 2) {
    return make('geometry', 'helpful', 'แผนภาพตำแหน่งสัมพัทธ์',
      `${relative.map((m) => `${cleanLabel(m[1])}อยู่ทางทิศ${m[2]}ของ${m[3]}`).join(' และ ')} ทิศที่ถามคือ ?`,
      {
        shape: 'coordinate_grid', compass: true,
        relations: relative.map((m) => ({ place: cleanLabel(m[1]), direction: m[2], of: m[3] })),
        points: [{ label: relative[0][3], x: 0, y: 0 }],
        unknownLabel: '?',
      });
  }
  const legs = [...t.matchAll(/เดิน[^0-9]{0,14}?ทางทิศ(เหนือ|ใต้|ตะวันออก|ตะวันตก)\s*(\d+(?:\.\d+)?)\s*เมตร/g)]
    .map((m) => ({ direction: m[1], distance: Number(m[2]), label: `${m[2]} เมตร` }));
  if (legs.length >= 2) {
    return make('geometry', 'must', 'แผนภาพทิศทางการเดิน',
      `เดิน${legs.map((l) => `ไปทางทิศ${l.direction} ${l.label}`).join(' แล้ว')} ระยะทางตรงจากจุดเริ่มต้นคือ ?`,
      {
        shape: 'coordinate_grid', compass: true, legs,
        points: [{ label: 'จุดเริ่มต้น', x: 0, y: 0 }],
        unknownLabel: '?',
      });
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Fractions                                                           */
/* ------------------------------------------------------------------ */

function ruleFractionNumberLine(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('เส้นจำนวน')) return null;
  const range = /ช่วง(?:ตั้งแต่)?\s*(-?\d+(?:\.\d+)?)\s*ถึง\s*(-?\d+(?:\.\d+)?)/.exec(t);
  const divisionsM = /(?:ออกเป็น|แบ่งเป็น|แบ่งออกเป็น)\s*(\d+)\s*(?:ส่วน|ช่อง)/.exec(t);
  if (!range || !divisionsM) return null;
  const divisions = Number(divisionsM[1]);
  if (divisions < 2 || divisions > 20) return null;
  // Point position is only drawn when the stem states it; otherwise the
  // marker is explicitly unknown so no wrong position is implied.
  const step = /จุด\s*P\s*(?:อยู่)?(?:ที่)?(?:ช่องที่|ขีดที่|ส่วนที่)\s*(\d+)/.exec(t);
  return make('fraction_number_line', 'must', 'เส้นจำนวนและแถบเศษส่วน',
    `เส้นจำนวนช่วง ${range[1]} ถึง ${range[2]} แบ่งเป็น ${divisions} ส่วนเท่าๆ กัน จุด P แทนจำนวน ?`,
    {
      kind: 'number_line',
      start: range[1],
      end: range[2],
      divisions,
      highlightStep: step ? Number(step[1]) : null,
      markerUnknown: !step,
      markerLabel: 'P = ?',
    });
}

function ruleFractionModel(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  // Shaded parts of a whole / pizza slices: fraction itself is the given.
  const shaded = /ระบายสี\s*(\d+)\s*ส่วนจาก\s*(\d+)\s*ส่วน/.exec(t)
    ?? /แบ่ง(?:ออก)?เป็น\s*(\d+)\s*ชิ้น[^0-9]*?(?:กิน|ใช้|หยิบ)ไป\s*(\d+)\s*ชิ้น/.exec(t);
  if (shaded) {
    const isPizza = t.includes('ชิ้น');
    const denominator = isPizza ? Number(shaded[1]) : Number(shaded[2]);
    const numerator = isPizza ? Number(shaded[2]) : Number(shaded[1]);
    if (denominator >= 2 && denominator <= 20 && numerator < denominator) {
      return make('fraction_number_line', 'must', isPizza ? 'แบบจำลองเศษส่วนรูปวงกลม' : 'แถบเศษส่วน',
        `แบ่งทั้งหมดออกเป็น ${denominator} ส่วนเท่าๆ กัน ส่วนที่ระบายสีคือ ${numerator} ส่วน คิดเป็นเศษส่วน ?`,
        {
          kind: isPizza ? 'circle' : 'bar',
          divisions: denominator,
          shaded: numerator,
          numerator,
          denominator,
          fractionLabel: `${numerator}/${denominator}`,
          highlightStep: numerator,
          markerLabel: '?',
          start: '0', end: '1',
        });
    }
  }

  // Fraction of a quantity / remainder word problem → helpful fraction bar.
  // Only a single given fraction is modelled; multi-step fraction chains
  // would need a common denominator (a solution step), so they return null.
  const fracs = [...t.matchAll(/(?<![\d/])(\d+)\s*\/\s*(\d+)(?![\d/])/g)]
    .map((m) => ({ n: Number(m[1]), d: Number(m[2]) }))
    .filter((f) => !(f.n === 22 && f.d === 7)); // π approximation, not a fraction model
  const ofWhole = /(\d+)\s*\/\s*(\d+)\s*ของ(?!ที่เหลือ)/.exec(t);
  if (ofWhole && fracs.length === 1 && !has(t, 'ครึ่งหนึ่ง', 'ครึ่งของ', 'ของที่เหลือ')
    && has(t, 'เหลือ', 'ทั้งหมด', 'เดิม')) {
    const n = Number(ofWhole[1]);
    const d = Number(ofWhole[2]);
    if (d >= 2 && d <= 12 && n < d) {
      const remainder = valAfter(t, ['เหลือ', 'เหลืออยู่'], 20);
      const pct = /(\d+(?:\.\d+)?)%/.exec(t);
      return make('fraction_number_line', 'helpful', 'แถบเศษส่วนของจำนวนทั้งหมด',
        `แถบแทนจำนวนทั้งหมด แบ่งเป็น ${d} ส่วนเท่าๆ กัน ส่วนที่กล่าวถึงคือ ${n}/${d} ของทั้งหมด${pct ? ` และอีกส่วนหนึ่งคือ ${pct[1]}%` : ''}${remainder && remainder.unit ? ` ส่วนที่เหลือคือ ${remainder.label}` : ''} ค่าที่ถามคือ ?`,
        {
          kind: 'bar',
          divisions: d,
          shaded: n,
          numerator: n,
          denominator: d,
          fractionLabel: `${n}/${d}`,
          highlightStep: n,
          markerLabel: '?',
          start: '0', end: '1',
          remainderLabel: remainder && remainder.unit ? remainder.label : '?',
          note: pct ? `อีกส่วนหนึ่ง ${pct[1]}%` : undefined,
        });
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Bar model: ratio / scale / percent / proportion                     */
/* ------------------------------------------------------------------ */

function ruleBarRatio(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Map scale
  const scale = /มาตราส่วน\s*1\s*(?:ซม\.\s*)?:\s*([\d,]+)\s*(กม\.|กิโลเมตร)?/.exec(t);
  if (scale) {
    const mapDist = valAfter(t, ['บนแผนที่ได้', 'บนแผนที่ยาว', 'ในแผนที่ได้', 'ในแผนที่ยาว', 'ระยะทางบนแผนที่'], 20)
      ?? (() => {
        const m = /(\d+(?:\.\d+)?)\s*(?:เซนติเมตร|ซม\.)/.exec(t.slice((scale.index ?? 0) + scale[0].length));
        return m ? makeVal(m[1], 'ซม.', m.index) : null;
      })();
    const realDist = valAfter(t, ['ระยะทางจริง'], 16);
    const askReal = has(t, 'ระยะทางจริงกี่', 'ระยะทางจริงระหว่าง', 'คิดเป็นระยะทางจริง', 'ระยะทางจริงคือ');
    return make('bar_model', 'helpful', 'บาร์โมเดลมาตราส่วนแผนที่',
      `แผนที่มาตราส่วน 1 : ${scale[1]}${mapDist ? ` ระยะทางบนแผนที่ ${mapDist.label}` : ''}${realDist && !askReal ? ` ระยะทางจริง ${realDist.label}` : ''} ${askReal ? 'ระยะทางจริงคือ ?' : 'ระยะทางบนแผนที่คือ ?'}`,
      {
        kind: 'ratio',
        variant: 'scale',
        proportionalMode: true,
        bars: [
          { label: 'บนแผนที่', units: 1, valuePercent: 100, note: mapDist ? mapDist.label : '?', isUnknown: !mapDist },
          { label: 'ระยะทางจริง', units: 1, valuePercent: 100, note: askReal ? '?' : realDist ? realDist.label : '?', isUnknown: askReal },
        ],
        totalLabel: `มาตราส่วน 1 : ${scale[1]}`,
      });
  }

  if (!t.includes('อัตราส่วน')) return null;
  // Chained ratios (a:b and b:c) need combining — a solution step; skip.
  if ((t.match(/อัตราส่วน/g) ?? []).length >= 2) return null;
  const ratio = /อัตราส่วน[^0-9]{0,64}?(\d+)\s*:\s*(\d+)/.exec(t)
    ?? /ในอัตราส่วน\s*(\d+)\s*:\s*(\d+)/.exec(t);
  if (!ratio) return null;
  const a = Number(ratio[1]);
  const b = Number(ratio[2]);
  if (a < 1 || b < 1 || a > 12 || b > 12) return null;
  const third = /^\s*:\s*(\d+)/.exec(t.slice((ratio.index ?? 0) + ratio[0].length));
  if (third) {
    const c = Number(third[1]);
    if (c < 1 || c > 12) return null;
    const total3 = valAfter(t, ['รวมทั้งหมด', 'รวมกัน', 'มีทั้งหมด'], 20);
    const listNames = /([ก-๙]{2,24})\s+([ก-๙]{2,24})\s+และ([ก-๙]{2,24})\s+ในอัตราส่วน/.exec(t);
    const labels3 = listNames
      ? [listNames[1], listNames[2], listNames[3]]
      : ['ส่วนที่ 1', 'ส่วนที่ 2', 'ส่วนที่ 3'];
    const parts = [a, b, c];
    return make('bar_model', 'helpful', 'บาร์โมเดลอัตราส่วน',
      `บาร์โมเดล${labels3.map((l, i) => `${l} ${parts[i]} ส่วน`).join(' ')} ในอัตราส่วน ${a} : ${b} : ${c}${total3 ? ` รวมกัน ${total3.label}` : ''} ค่าที่ถามคือ ?`,
      {
        kind: 'ratio',
        bars: labels3.map((label, i) => ({ label, units: parts[i], note: '?' })),
        totalLabel: total3 ? `รวมกัน ${total3.label}` : `อัตราส่วน ${a} : ${b} : ${c}`,
        ratio: parts,
      });
  }

  // Names: "ต้นกล้า และ ใบเตย มี..." / "ของก้องต่อนิวคือ" / "นักเรียนชายต่อนักเรียนหญิง"
  let labels: [string, string] = ['ส่วนแรก', 'ส่วนที่สอง'];
  const namePair = /(ความกว้าง)ต่อ(ความยาว)/.exec(t)
    ?? /([ก-๙]{2,14})\s*และ\s*([ก-๙]{2,14})\s*มี/.exec(t)
    ?? /ของ([ก-๙]{2,14})ต่อ([ก-๙]{2,14})/.exec(t)
    ?? /จำนวน([ก-๙]{2,14})ต่อ(?:จำนวน)?([ก-๙]{2,14})/.exec(t)
    ?? /ให้([ก-๙]{2,14})และ([ก-๙]{2,14})ในอัตราส่วน/.exec(t)
    ?? /([ก-๙]{2,14})ผสมกับ([ก-๙]{2,14})ในอัตราส่วน/.exec(t)
    ?? /([ก-๙]{2,14})ต่อ([ก-๙]{2,14})(?:ในอัตราส่วน|เป็น)/.exec(t);
  const cleanName = (raw: string): string => {
    let name = cleanLabel(raw);
    const cut = Math.max(name.lastIndexOf('ใช้'), name.lastIndexOf('ให้'), name.lastIndexOf('กับ'));
    if (cut > 0 && name.length - cut >= 5) name = name.slice(cut + 3);
    return name;
  };
  if (namePair) labels = [cleanName(namePair[1]), cleanName(namePair[2])];

  const total = valAfter(t, ['รวมกัน', 'รวมทั้งหมด', 'แบ่งเงินรางวัล', 'มีทั้งหมด'], 20)
    ?? (() => {
      const m = /แบ่ง[^0-9]{0,14}?(\d[\d,]*(?:\.\d+)?)\s*(บาท|ลูก|เล่ม|ชิ้น)/.exec(t);
      return m ? makeVal(m[1], m[2], m.index) : null;
    })()
    ?? valAfter(t, ['ความยาวรอบสนามเท่ากับ', 'ความยาวรอบรูป'], 18);
  // A stated value for one named part, e.g. "ถ้า ต้นกล้า มี 36 ลูกแก้ว"
  let knownNote: [string | null, string | null] = [null, null];
  for (let i = 0; i < 2; i += 1) {
    if (labels[i] === 'ส่วนแรก' || labels[i] === 'ส่วนที่สอง') continue;
    const v = valAfter(t, [`${labels[i]} มี`, `${labels[i]}มี`], 18);
    if (v && v.value !== a && v.value !== b && (!total || v.value !== total.value)) knownNote[i] = v.label;
  }
  // Recipe-style proportion: first ingredient amount given, second asked.
  if (!knownNote[0] && !knownNote[1] && !total) {
    const given = /ใช[้่][ก-๙ ]{0,20}?(\d[\d,]*(?:\.\d+)?)\s*(กรัม|กิโลกรัม|ลิตร|มิลลิลิตร|มล\.)/.exec(t);
    if (given) knownNote = [`${fmt(Number(given[1].replace(/,/g, '')))} ${given[2]}`, null];
  }
  const diff = valAfter(t, ['มากกว่ากัน', 'มากกว่าอยู่'], 16)
    ?? (() => {
      const m = /มากกว่า[ก-๙ ]{0,16}?(\d[\d,]*(?:\.\d+)?)\s*(คน|ลูก|บาท|ชิ้น|เล่ม)/.exec(t);
      return m ? makeVal(m[1], m[2], m.index) : null;
    })();

  const bars = [
    { label: labels[0], units: a, note: knownNote[0] ?? '?' },
    { label: labels[1], units: b, note: knownNote[1] ?? '?' },
  ];
  const totalLabel = total
    ? `รวมกัน ${total.label}`
    : diff
      ? `ต่างกัน ${diff.label}`
      : `อัตราส่วน ${a} : ${b}`;
  return make('bar_model', 'helpful', 'บาร์โมเดลอัตราส่วน',
    `บาร์โมเดล${labels[0]} ${a} ส่วน และ${labels[1]} ${b} ส่วน ในอัตราส่วน ${a} : ${b}${total ? ` รวมกัน ${total.label}` : ''}${knownNote[0] ? ` ${labels[0]}มี ${knownNote[0]}` : ''}${knownNote[1] ? ` ${labels[1]}มี ${knownNote[1]}` : ''}${diff && !total ? ` ต่างกัน ${diff.label}` : ''} ค่าที่ถามคือ ?`,
    { kind: 'ratio', bars, totalLabel, ratio: [a, b] });
}

function ruleBarPercent(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const percents = [...t.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
  if (!percents.length) return null;
  if (has(t, 'แผนภูมิรูปวงกลม', 'แผนภูมิวงกลม')) return null;
  // Geometry percent-change and cuboid fill are handled earlier.
  if (has(t, 'สี่เหลี่ยมผืนผ้า', 'ทรงสี่เหลี่ยมมุมฉาก', 'ตู้ปลา')) return null;

  // Markup then discount chain: bars labelled with given percents only,
  // intermediate prices stay '?'.
  const costRaw = valAfter(t, ['ต้นทุน', 'ราคาทุน', 'ซื้อมาราคา', 'รับมาราคาใบละ', 'ราคาใบละ', 'ซื้อมาในราคาทุน', 'ซื้อมาราคา'], 18);
  const cost = costRaw && costRaw.unit === 'บาท' ? costRaw : null;
  const markup = /(?:บวกกำไรไว้|สูงกว่าทุน|ติดป้ายราคาสูงกว่าทุน|กำไรไว้)\s*(\d+(?:\.\d+)?)%/.exec(t)
    ?? /สูงกว่าต้นทุน\s*(\d+(?:\.\d+)?)%/.exec(t);
  const discount = /ลด(?:ราคา)?(?:จากป้าย|ให้ลูกค้า|ราคา)?\s*(\d+(?:\.\d+)?)%/.exec(t);
  if (markup && discount) {
    return make('bar_model', 'helpful', 'บาร์โมเดลร้อยละกำไรและส่วนลด',
      `บาร์โมเดล${cost ? `ต้นทุน ${cost.label} ` : ''}ติดป้ายสูงกว่าทุน ${markup[1]}% แล้วลดราคาจากป้าย ${discount[1]}% ผลสรุปกำไรหรือขาดทุนคือ ?`,
      {
        kind: 'percent',
        proportionalMode: true,
        bars: [
          { label: 'ต้นทุน', units: 100, valuePercent: 100, note: cost ? cost.label : '100%' },
          { label: 'ราคาป้าย', units: 100, valuePercent: 100, note: `+${markup[1]}%`, isUnknown: true },
          { label: 'ราคาขายจริง', units: 100, valuePercent: 100, note: `-${discount[1]}%`, isUnknown: true },
        ],
        totalLabel: 'กำไร/ขาดทุน = ?',
      });
  }

  // Single percent: profit/loss on cost, reverse (unknown whole), or a
  // plain percent of a stated total. Labels follow the stem's semantics;
  // computed amounts stay '?'.
  const p = percents[0];
  if (percents.length === 2 && has(t, 'กำไร') && has(t, 'ขาดทุน')) {
    const sale = valAfter(t, ['ราคาเรือนละ', 'ราคาชิ้นละ', 'ราคา'], 18);
    if (sale && sale.unit === 'บาท') {
      return make('bar_model', 'helpful', 'บาร์โมเดลร้อยละกำไรขาดทุนสองชิ้น',
        `บาร์โมเดลขายสินค้า 2 ชิ้นในราคาชิ้นละ ${sale.label} ชิ้นแรกได้กำไร ${percents[0]}% ชิ้นที่สองขาดทุน ${percents[1]}% โดยรวมกำไรหรือขาดทุน ?`,
        {
          kind: 'percent', proportionalMode: true,
          bars: [
            { label: 'ชิ้นแรก', units: 100, valuePercent: 100, note: `ขาย ${sale.label} กำไร ${percents[0]}%`, isUnknown: true },
            { label: 'ชิ้นที่สอง', units: 100, valuePercent: 100, note: `ขาย ${sale.label} ขาดทุน ${percents[1]}%`, isUnknown: true },
          ],
          totalLabel: 'กำไร/ขาดทุนรวม = ?',
        });
    }
  }
  if (percents.length !== 1 || p <= 0 || p >= 100) return null;
  const amount = (keywords: string[]): Val | null => {
    const v = valAfter(t, keywords, 22);
    return v && v.unit && v.value !== p ? v : null;
  };
  const money = amount(['จ่ายจริง', 'ขายไปราคา', 'ติดป้ายราคา', 'ติดราคา', 'ราคาทุน', 'ซื้อมา', 'มีสมาชิก', 'ทั้งหมด', 'รวมกัน', 'ราคา', 'ซื้อ']);
  const profit = has(t, 'กำไร');
  const loss = has(t, 'ขาดทุน');
  const discountOnly = has(t, 'ลดราคา', 'ลดให้', 'โปรโมชันลด', 'ส่วนลด');
  const asksWhole = has(t, 'ราคาทุนกี่', 'ต้นทุนของ', 'ต้นทุนคือ', 'ราคาทุนของ', 'ติดราคาป้ายไว้เดิมกี่', 'ราคาป้ายไว้เดิม');
  const extra = /เพิ่มอีก\s*(\d[\d,]*)\s*(คน|บาท|ชิ้น)/.exec(t);

  if (money && (profit || loss) && !asksWhole) {
    const kindLabel = profit ? 'กำไร' : 'ขาดทุน';
    return make('bar_model', 'helpful', 'บาร์โมเดลร้อยละกำไรขาดทุน',
      `บาร์โมเดลต้นทุน ${money.label} ${kindLabel} ${p}% ของต้นทุน ราคาขายคือ ?`,
      {
        kind: 'percent', proportionalMode: true,
        bars: [
          { label: 'ต้นทุน', units: 100, valuePercent: 100, note: money.label },
          { label: kindLabel, units: p, valuePercent: p, note: `${p}%` },
          { label: 'ราคาขาย', units: 100, valuePercent: 100, note: '?', isUnknown: true },
        ],
        totalLabel: 'ราคาขาย = ?',
      });
  }
  if (money && asksWhole && (profit || loss || discountOnly)) {
    const wholeLabel = discountOnly && !profit && !loss ? 'ราคาป้ายเดิม' : 'ต้นทุน';
    const partLabel = profit ? 'กำไร' : loss ? 'ขาดทุน' : 'ส่วนลด';
    return make('bar_model', 'helpful', 'บาร์โมเดลร้อยละ',
      `บาร์โมเดล${wholeLabel}คือ ? ${partLabel} ${p}% จำนวนเงินที่กำหนดคือ ${money.label}`,
      {
        kind: 'percent', proportionalMode: true,
        bars: [
          { label: wholeLabel, units: 100, valuePercent: 100, note: '?', isUnknown: true },
          { label: partLabel, units: p, valuePercent: p, note: `${p}%` },
          { label: 'จำนวนเงินที่กำหนด', units: 100, valuePercent: 100, note: money.label },
        ],
        totalLabel: `${wholeLabel} = ?`,
      });
  }
  if (money) {
    return make('bar_model', 'helpful', 'บาร์โมเดลร้อยละ',
      `บาร์โมเดลจำนวนทั้งหมด ${money.label} ส่วนที่กล่าวถึงคือ ${p}%${extra ? ` ต่อมามีเพิ่มอีก ${extra[1]} ${extra[2]}` : ''} ส่วนที่เหลือคือ ?`,
      {
        kind: 'percent', proportionalMode: true,
        bars: [
          { label: 'ทั้งหมด', units: 100, valuePercent: 100, note: money.label },
          { label: discountOnly ? 'ส่วนลด' : 'ส่วนที่กล่าวถึง', units: p, valuePercent: p, note: `${p}%` },
          { label: 'ส่วนที่เหลือ', units: 100, valuePercent: 100, note: '?', isUnknown: true },
        ],
        totalLabel: 'ค่าที่ถาม = ?',
        note: extra ? `เพิ่มอีก ${extra[1]} ${extra[2]}` : undefined,
      });
  }
  return null;
}

/** Two-set overlap (Venn) with given counts; overlap stays '?'. */
function ruleVenn(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const total = /มีนักเรียน\s*(\d+)\s*คน/.exec(t) ?? /ทั้งหมด\s*(\d+)\s*คน/.exec(t);
  const groups = [...t.matchAll(/ชอบ([ก-๙]{2,16})\s*(\d+)\s*คน/g)];
  if (total && groups.length >= 2 && has(t, 'ทั้ง', 'อย่างน้อย 1 ชนิด')) {
    return make('geometry', 'must', 'แผนภาพเวนน์สองกลุ่ม',
      `นักเรียนทั้งหมด ${total[1]} คน ชอบ${groups[0][1]} ${groups[0][2]} คน ชอบ${groups[1][1]} ${groups[1][2]} คน ชอบทั้งสองอย่างคือ ? คน`,
      {
        shape: 'composite',
        kind: 'venn',
        parts: [
          { shape: 'circle', label: groups[0][1], countLabel: `${groups[0][2]} คน` },
          { shape: 'circle', label: groups[1][1], countLabel: `${groups[1][2]} คน` },
        ],
        overlapLabel: '?',
        totalLabel: `ทั้งหมด ${total[1]} คน`,
      });
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Grids, stacked-cube heights, growth patterns, paper folding         */
/* ------------------------------------------------------------------ */

/** Counting squares/rectangles/paths in a stated grid. */
function ruleGridCounting(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const grid = /ตาราง[^0-9]{0,24}?(\d+)\s*(?:ช่อง\s*)?x\s*(\d+)\s*ช่อง/.exec(t)
    ?? /ตาราง[^0-9]{0,24}?(\d+)\s*แถว\s*x\s*(\d+)\s*คอลัมน์/.exec(t)
    ?? /ขนาด\s*(\d+)\s*x\s*(\d+)\s*ช่อง/.exec(t)
    ?? /ตารางขนาด\s*(\d+)\s*x\s*(\d+)/.exec(t)
    ?? /(\d+)\s*ช่อง\s*คูณ\s*(\d+)\s*ช่อง/.exec(t)
    ?? /ขนาด\s*(\d+)\s*x\s*(\d+)(?=\s*จะนับ|\s*มีรูป)/.exec(t);
  if (grid && has(t, 'นับ', 'ซ่อนอยู่', 'เส้นทาง', 'ทั้งหมดกี่รูป', 'ทั้งหมดกี่เส้นทาง')) {
    const rows = Number(grid[1]);
    const cols = Number(grid[2]);
    const path = t.includes('เส้นทาง');
    return make('geometry', 'must', path ? 'ตารางเส้นทาง' : 'ตารางนับรูปเรขาคณิต',
      `ตารางขนาด ${rows}x${cols} ช่อง ${path ? 'เดินได้เฉพาะไปทางขวาหรือขึ้นบน จำนวนเส้นทางทั้งหมดคือ ?' : 'จำนวนรูปที่ซ่อนอยู่ทั้งหมดคือ ?'}`,
      {
        shape: 'coordinate_grid', gridRows: rows, gridCols: cols,
        gridSize: Math.max(rows, cols),
        points: path ? [{ label: 'จุดเริ่ม', x: 0, y: 0 }] : [],
        unknownLabel: '?',
      });
  }
  // Square split by a diagonal
  if (t.includes('สี่เหลี่ยมจัตุรัส') && t.includes('เส้นทแยงมุม') && has(t, 'แบ่งครึ่ง', 'แบ่ง')) {
    return make('geometry', 'must', 'รูปสี่เหลี่ยมจัตุรัสแบ่งด้วยเส้นทแยงมุม',
      'รูปสี่เหลี่ยมจัตุรัส 1 รูป แบ่งด้วยเส้นทแยงมุม 1 เส้น จะได้รูปสามเหลี่ยมทั้งหมด ? รูป',
      {
        shape: 'composite',
        parts: [{ shape: 'square', side: '?' }, { shape: 'triangle', label: '?' }],
        width: '?', height: '?', diagonal: true,
      });
  }
  return null;
}

/** Stacked cubes with per-row / per-cell heights stated in the stem. */
function ruleStackedHeights(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('ลูกบาศก์')) return null;

  const rowHeights = [...t.matchAll(/แถวที่\s*\d+[^0-9]{0,24}?มีความสูง\s*([0-9]+(?:\s*,\s*[0-9]+)+)\s*ชั้น/g)]
    .map((m) => m[1].split(',').map((s) => Number(s.trim())));
  if (rowHeights.length >= 2) {
    return make('geometry', 'must', 'กองลูกบาศก์วางซ้อนกัน',
      `กองลูกบาศก์วางบนตาราง ความสูงแต่ละแถวคือ ${rowHeights.map((r) => r.join(', ')).join(' / ')} ชั้น จำนวนลูกบาศก์ทั้งหมดคือ ?`,
      {
        shape: 'composite',
        parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก' }],
        heightGrid: rowHeights,
        gridRows: rowHeights.length,
        gridCols: rowHeights[0].length,
      });
  }

  const quadrants = [...t.matchAll(/(บนซ้าย|บนขวา|ล่างซ้าย|ล่างขวา)\s*(\d+)\s*ลูก/g)];
  if (quadrants.length >= 3) {
    return make('geometry', 'must', 'กองลูกบาศก์มองจากด้านบน',
      `ลูกบาศก์วางซ้อนบนฐานตาราง มองจากด้านบนเห็นจำนวนชั้น ${quadrants.map((m) => `${m[1]} ${m[2]} ลูก`).join(', ')} จำนวนลูกบาศก์ทั้งหมดคือ ?`,
      {
        shape: 'composite',
        parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก' }],
        cellHeights: quadrants.map((m) => ({ position: m[1], height: Number(m[2]) })),
      });
  }

  const stairs = [...t.matchAll(/ชั้น(?:ล่างสุด|กลาง|บนสุด|ที่\s*\d+)[^0-9]{0,12}?มี\s*(\d+)\s*ลูก/g)];
  if (stairs.length >= 2 && has(t, 'ขั้นบันได', 'วางซ้อน')) {
    return make('geometry', 'must', 'ลูกบาศก์วางซ้อนเป็นขั้นบันได',
      `ลูกบาศก์วางซ้อนเป็นขั้นบันได แต่ละชั้นมี ${stairs.map((m) => m[1]).join(', ')} ลูก ค่าที่ถามคือ ?`,
      {
        shape: 'composite',
        parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก' }],
        layerCounts: stairs.map((m) => Number(m[1])),
      });
  }

  // Unit cubes in a row / joined pair (surface or visible faces)
  const row = /ลูกบาศก์ขนาด\s*1\s*x\s*1\s*x\s*1[^0-9]*จำนวน\s*(\d+)\s*ลูก/.exec(t)
    ?? /ลูกบาศก์ขนาดเท่ากัน\s*(\d+)\s*ลูกมาวางชิดติดกัน/.exec(t);
  if (row) {
    return make('geometry', 'must', 'ลูกบาศก์วางเรียงติดกัน',
      `ลูกบาศก์ขนาดเท่ากัน ${row[1]} ลูกวางเรียงติดกันเป็นแถว ค่าที่ถามคือ ?`,
      {
        shape: 'composite',
        parts: [{ shape: 'cube', label: 'ลูกบาศก์เล็ก', count: Number(row[1]) }],
        cubeCount: Number(row[1]),
      });
  }
  if (t.includes('ลูกบาศก์มาตรฐาน') && t.includes('หน้าสี่เหลี่ยมจัตุรัส')) {
    return make('geometry', 'helpful', 'ทรงลูกบาศก์',
      'ลูกบาศก์มาตรฐาน มีหน้าสี่เหลี่ยมจัตุรัสทั้งหมด ? หน้า',
      { shape: 'cube', side: '?', width: '?', height: '?', l: '?', w: '?', h: '?' });
  }
  return null;
}

/**
 * Growth patterns stated as (index, count) pairs in prose:
 * รูปที่ 1 ใช้ไม้ขีด 4 ก้าน รูปที่ 2 ใช้ 7 ก้าน ... / โต๊ะ 1 ตัวนั่งได้ 4 คน ...
 * ชั้นที่ 1 ใช้จุดรวม 1 จุด ... / ด้านละ 2 จุดใช้จุด 4 จุด ...
 */
function ruleGrowthPairs(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const patterns: RegExp[] = [
    /รูปที่\s*(\d+)\s*ใช้[^0-9]{0,16}?(\d+)\s*ก้าน/g,
    /(\d+)\s*ตัว(?:จะ)?นั่งได้\s*(\d+)\s*คน/g,
    /ชั้นที่\s*(\d+)\s*ใช้(?:จุด)?รวม\s*(\d+)\s*จุด/g,
    /ด้านละ\s*(\d+)\s*จุดใช้(?:จุด)?\s*(\d+)\s*จุด/g,
    /(?:รูปเดียว|หนึ่งรูป)ใช้\s*(\d+)\s*ก้าน/g,
  ];
  for (const re of patterns) {
    const pairs = [...t.matchAll(re)].map((m) => ({
      index: m.length > 2 ? Number(m[1]) : 1,
      count: Number(m[m.length - 1]),
    }));
    // "สองรูปติดกันใช้ 7 ก้าน สามรูปใช้ 10 ก้าน" style continuation
    if (pairs.length === 1 && pairs[0].index === 1) {
      const words: Record<string, number> = { สอง: 2, สาม: 3, สี่: 4 };
      for (const m of t.matchAll(/(สอง|สาม|สี่)รูป(?:ติดกัน)?ใช้\s*(\d+)\s*ก้าน/g)) {
        pairs.push({ index: words[m[1]], count: Number(m[2]) });
      }
    }
    const sorted = pairs.sort((a, b) => a.index - b.index);
    if (sorted.length >= 3 && sorted.every((p, i) => i === 0 || p.index === sorted[i - 1].index + 1)) {
      const counts = sorted.map((p) => p.count);
      const ask = /(?:รูปที่|ชั้นที่|โต๊ะ|วาง|ต่อโต๊ะ|สร้าง|ด้านละ)\s*(\d+)\s*(?:ตัว|รูป|ชั้น|จุด)?[^.]{0,24}?(?:กี่|ต้องใช้|จะใช้|นั่งได้กี่)/.exec(
        t.slice(t.lastIndexOf(String(counts[counts.length - 1]))),
      );
      return make('aptitude_pattern', 'must', 'แบบรูปจำนวนที่เพิ่มขึ้น',
        `แบบรูปมีจำนวนในรูปที่ ${sorted[0].index} ถึง ${sorted[sorted.length - 1].index} คือ ${counts.join(', ')} ตามลำดับ รูปที่ถามจะมีจำนวน ?`,
        {
          kind: 'sequence', variant: 'dot_growth', counts,
          terms: counts.map(String),
          askStep: ask ? Number(ask[1]) : counts.length + 1,
        });
    }
  }
  return null;
}

/** Paper folding/punching, mirror words, oriented cube faces. */
function ruleFoldMirrorCube(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  const word = /คำว่า\s*["“]([A-Z]+)["”][^.]*กระจก/.exec(t);
  if (word) {
    return make('aptitude_pattern', 'must', 'ภาพสะท้อนคำในกระจก',
      `คำว่า ${word[1]} ตัวพิมพ์ใหญ่ นำไปส่องหน้ากระจกเงาราบในแนวตั้ง ภาพที่เห็นอ่านเป็น ?`,
      { kind: 'mirror', variant: 'mirror_word', glyph: word[1], text: word[1] });
  }

  if (t.includes('กระดาษ') && t.includes('พับ') && has(t, 'เจาะรู', 'ตัดมุม', 'ตัด')) {
    const folds = [...t.matchAll(/พับครึ่ง[^0-9]{0,24}?(\d+)\s*ครั้ง/g)].map((m) => Number(m[1]));
    return make('geometry', 'must', 'การพับกระดาษ',
      `กระดาษรูปสี่เหลี่ยมจัตุรัสพับครึ่ง${folds.length ? ` ${folds.join(' และ ')} ครั้ง` : ''} แล้ว${t.includes('เจาะรู') ? 'เจาะรูตรงกึ่งกลางแผ่นที่พับไว้' : 'ตัดมุมออก'} เมื่อคลี่ออกจะเห็น ?`,
      {
        shape: 'square', side: '?', width: '?', height: '?',
        foldLines: true, folds: folds.length ? folds : undefined,
        note: t.includes('เจาะรู') ? 'เจาะรู = ? รู' : 'รูตรงกลางเป็นรูป ?',
      });
  }

  const faces = [...t.matchAll(/รูป([ก-๙]{2,12})อยู่ด้าน(บน|หน้า|ขวา|ซ้าย|หลัง|ล่าง)/g)];
  if (faces.length >= 2 && t.includes('ลูกบาศก์') && has(t, 'หมุน', 'พลิก')) {
    const ops = [...t.matchAll(/(?:พลิก|หมุน)[^0-9]{0,28}?(\d+)\s*องศา/g)].map((m) => m[0]);
    return make('geometry', 'must', 'ลูกบาศก์มีสัญลักษณ์บนหน้า',
      `ลูกบาศก์มี${faces.map((m) => `รูป${m[1]}อยู่ด้าน${m[2]}`).join(' ')} แล้วหมุนตามที่โจทย์กำหนด รูปที่ถามจะไปอยู่ด้าน ?`,
      {
        shape: 'cube', side: '?', width: '?', height: '?', l: '?', w: '?', h: '?',
        faceLabels: faces.map((m) => ({ symbol: m[1], position: m[2] })),
        operations: ops,
      });
  }
  return null;
}

/** Rectangle with one side given plus area/perimeter, or a side relation. */
function ruleRectanglePartial(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('สี่เหลี่ยมผืนผ้า')) return null;

  const relation = /กว้าง\s*(\d+(?:\.\d+)?)\s*(เมตร|เซนติเมตร|ซม\.)[^.]*?ยาวเป็น\s*(\d+(?:\.\d+)?)\s*เท่าของความกว้าง/.exec(t);
  if (relation) {
    return make('geometry', 'must', 'รูปสี่เหลี่ยมผืนผ้า',
      `รูปสี่เหลี่ยมผืนผ้ากว้าง ${relation[1]} ${relation[2]} ยาวเป็น ${relation[3]} เท่าของความกว้าง พื้นที่คือ ?`,
      {
        shape: 'rectangle',
        width: `ยาวเป็น ${relation[3]} เท่าของความกว้าง`,
        height: `${relation[1]} ${relation[2]}`,
        heightValue: Number(relation[1]),
      });
  }

  const perimeter = valAfter(t, ['ความยาวรอบรูป', 'รอบรูป'], 44);
  const area = valAfter(t, ['มีพื้นที่', 'พื้นที่'], 16);
  const side = valAfter(t, ['ด้านยาวเท่ากับ', 'ด้านยาว', 'กว้าง', 'ยาว'], 16);
  if (side && (perimeter || (area && /ตร|ตาราง/.test(area.unit)))
    && /^(ซม\.|เซนติเมตร|เมตร|ม\.)$/.test(side.unit)) {
    const given = perimeter ?? area!;
    return make('geometry', 'must', 'รูปสี่เหลี่ยมผืนผ้า',
      `รูปสี่เหลี่ยมผืนผ้า${perimeter ? `มีความยาวรอบรูป ${given.label}` : `มีพื้นที่ ${given.label}`} ด้านหนึ่งยาว ${side.label} อีกด้านหนึ่งยาว ?`,
      {
        shape: 'rectangle',
        width: side.label, widthValue: side.value,
        height: '?',
        note: perimeter ? `รอบรูป ${given.label}` : `พื้นที่ ${given.label}`,
      });
  }

  // Rectangle cut in half into two equal squares, square perimeter given
  if (has(t, 'ตัดแบ่งครึ่ง', 'แบ่งครึ่ง') && t.includes('สี่เหลี่ยมจัตุรัส') && perimeter) {
    return make('geometry', 'must', 'รูปสี่เหลี่ยมผืนผ้าตัดแบ่งเป็นรูปสี่เหลี่ยมจัตุรัส',
      `รูปสี่เหลี่ยมผืนผ้าตัดแบ่งครึ่งตามแนวยาวได้รูปสี่เหลี่ยมจัตุรัสขนาดเท่ากัน 2 รูป รูปสี่เหลี่ยมจัตุรัสแต่ละรูปมีความยาวรอบรูป ${perimeter.label} เดิมรูปสี่เหลี่ยมผืนผ้ามีความยาวรอบรูป ?`,
      {
        shape: 'composite',
        parts: [
          { shape: 'square', side: '?' },
          { shape: 'square', side: '?' },
        ],
        width: '?', height: '?',
        note: `รอบรูปสี่เหลี่ยมจัตุรัสแต่ละรูป ${perimeter.label}`,
      });
  }
  return null;
}

/** Cuboid with base area / volume given instead of all three dimensions. */
function rulePartialCuboid(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('ทรงสี่เหลี่ยมมุมฉาก')) return null;
  const baseArea = valAfter(t, ['พื้นที่ฐาน'], 18);
  const height = valAfter(t, ['สูง'], 16);
  if (baseArea && /ตร|ตาราง/.test(baseArea.unit) && height) {
    return make('geometry', 'must', 'ทรงสี่เหลี่ยมมุมฉาก',
      `ทรงสี่เหลี่ยมมุมฉากมีพื้นที่ฐาน ${baseArea.label} และสูง ${height.label} ปริมาตรคือ ?`,
      {
        shape: 'cuboid', w: '?', l: '?',
        ...dimFields('h', height),
        width: '?', height: height.label,
        note: `พื้นที่ฐาน ${baseArea.label}`,
      });
  }
  const volume = valAfter(t, ['มีปริมาตร', 'ปริมาตร'], 18);
  const w = valAfter(t, ['กว้าง'], 16);
  if (volume && /ลบ|ลูกบาศก์/.test(volume.unit) && w && height) {
    return make('geometry', 'must', 'ทรงสี่เหลี่ยมมุมฉาก',
      `ทรงสี่เหลี่ยมมุมฉากมีปริมาตร ${volume.label} กว้าง ${w.label} สูง ${height.label} ยาว ?`,
      {
        shape: 'cuboid',
        ...dimFields('w', w), l: '?', ...dimFields('h', height),
        width: '?', height: height.label,
        note: `ปริมาตร ${volume.label}`,
      });
  }
  return null;
}

/** Meshing gears and round-table seating (relations given, result '?'). */
function ruleGearsRoundTable(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const gears = [...t.matchAll(/เฟือง\s*([A-Z])\s*\(\s*(\d+)\s*ซี่\s*\)/g)];
  if (gears.length >= 2 && t.includes('หมุน')) {
    const turns = /หมุนเฟือง\s*[A-Z][^.]*?ครบ\s*(\d+)\s*รอบ/.exec(t);
    return make('aptitude_pattern', 'must', 'ฟันเฟืองขบต่อกัน',
      `ฟันเฟืองขบต่อกัน ${gears.map((g) => `เฟือง ${g[1]} ${g[2]} ซี่`).join(', ')}${turns ? ` หมุนเฟืองแรกครบ ${turns[1]} รอบ` : ''} เฟืองสุดท้ายจะหมุนทิศ ? ครบ ? รอบ`,
      {
        kind: 'rotation', variant: 'gears',
        gears: gears.map((g) => ({ label: g[1], teeth: Number(g[2]) })),
        turns: turns ? Number(turns[1]) : undefined,
      });
  }
  const seats = /โต๊ะกลมมีเก้าอี้\s*(\d+)\s*ตัว/.exec(t) ?? /นั่งรอบโต๊ะกลม\s*(\d+)\s*ที่นั่ง/.exec(t);
  if (seats) {
    const people = [...t.matchAll(/\b([A-Z])\b/g)].map((m) => m[1]);
    return make('aptitude_pattern', 'helpful', 'การจัดที่นั่งรอบโต๊ะกลม',
      `โต๊ะกลมมี ${seats[1]} ที่นั่ง จัดที่นั่งตามเงื่อนไขที่โจทย์กำหนด ตำแหน่งที่ถามคือ ?`,
      {
        kind: 'sequence', variant: 'round_table',
        seats: Number(seats[1]),
        people: [...new Set(people)],
      });
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

const RULES: Array<(ctx: Ctx) => InferredIllustration | null> = [
  ruleCubeNet,
  ruleSolidNet,
  ruleNumberMatrix,
  ruleRotationSequence,
  ruleGridTransform,
  ruleMirrorObject,
  ruleChart,
  ruleGrowthPairs,
  ruleSequence,
  ruleGridCounting,
  ruleFoldMirrorCube,
  ruleGearsRoundTable,
  ruleDirection,
  rulePaintedCube,
  ruleStackedHeights,
  ruleCuboid,
  rulePartialCuboid,
  ruleCube,
  ruleRoundSolids,
  ruleCircles,
  ruleTrapezoid,
  ruleRhombusKiteParallelogram,
  ruleRectangleComposite,
  ruleRectanglePartial,
  ruleRectangleSquare,
  ruleTriangle,
  ruleRegularPolygon,
  ruleAngles,
  ruleFractionNumberLine,
  ruleFractionModel,
  ruleBarRatio,
  ruleBarPercent,
  ruleVenn,
  ruleDataList,
];

/**
 * Infer a parametric illustration for a math/aptitude question, or null when
 * no faithful figure can be derived from the stem alone.
 */
export function inferMathAptitudeIllustration(
  q: MathAptitudeQuestionInput,
): InferredIllustration | null {
  const subjectRaw = (q.subject ?? '').toLowerCase();
  const subject: Ctx['subject'] | null =
    subjectRaw === 'math' || subjectRaw === 'mathematics' || q.subject === 'คณิตศาสตร์'
      ? 'math'
      : subjectRaw === 'aptitude' || q.subject === 'เชาวน์ปัญญา'
        ? 'aptitude'
        : null;
  if (!subject || !q.question) return null;

  const ctx: Ctx = {
    subject,
    topic: q.topic ?? '',
    subtopic: q.subtopic ?? '',
    text: normalize(q.question),
  };

  // Classification / property-recall stems: a figure would cue the answer
  // category rather than carry given data.
  if (has(ctx.text, 'ไม่เข้าพวก', 'ต่างจากพวกมากที่สุด', 'ข้อใดคือสมบัติเฉพาะ')) return null;

  for (const rule of RULES) {
    const result = rule(ctx);
    if (result) return result;
  }
  return null;
}
