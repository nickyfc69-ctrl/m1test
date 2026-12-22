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
 *                    data.variant for the current renderer). Sequence
 *                    payloads are normalised to the renderer's
 *                    variant 'number_sequence' with data.numbers.
 * - bar_model ratio payloads are normalised to kind 'ratio_bar' with
 *   data.parts; percent payloads keep legacy data.bars (no kind), which
 *   is what the renderer actually draws. Additional renderer-supported
 *   forms used by the extension rules: geometry line_segments /
 *   parallel_angles / composite_l, chart_table pictograph (perIcon 1,
 *   icon 'circle') and table, fraction_bar / fraction_circle, and
 *   map_timeline compass / timeline events for direction and
 *   clock/calendar stems (givens only, asked value '?').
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

/* Renderer-faithful payload builders for the extension rules below.
   Every label is a stem literal; the asked quantity is always '?'. */

function seqPayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  terms: string[],
  extra: Record<string, unknown> = {},
): InferredIllustration {
  const numbers = terms.includes('?') ? terms : [...terms, '?'];
  return make('aptitude_pattern', category, title, altText, {
    kind: 'sequence', variant: 'number_sequence', terms, numbers,
    askStep: terms.length + 1, ...extra,
  });
}

function tablePayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  headers: string[],
  rows: string[][],
  extra: Record<string, unknown> = {},
): InferredIllustration {
  return make('chart_table', category, title, altText, {
    kind: 'table', headers, rows, ...extra,
  });
}

/** Legacy bar model: equal schematic bars carrying literal notes. */
function barsPayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  bars: Array<{ label: string; note: string; isUnknown?: boolean }>,
  totalLabel: string,
  extra: Record<string, unknown> = {},
): InferredIllustration {
  return make('bar_model', category, title, altText, {
    bars: bars.map((b) => ({ label: b.label, units: 4, note: b.note, isUnknown: b.isUnknown })),
    totalLabel, ...extra,
  });
}

function ratioBarPayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  parts: Array<{ label: string; value: number; note: string }>,
  totalLabel: string,
): InferredIllustration {
  return make('bar_model', category, title, altText, {
    kind: 'ratio_bar', parts, totalLabel,
    ratio: parts.map((p) => p.value),
  });
}

function timelinePayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  events: Array<{ year: string; label: string }>,
  extra: Record<string, unknown> = {},
): InferredIllustration {
  return make('map_timeline', category, title, altText, {
    kind: 'timeline', events, ...extra,
  });
}

function segmentsPayload(
  category: IllustrationCategory,
  title: string,
  altText: string,
  segments: Array<{ label: string; length: number; lengthLabel: string }>,
  note: string,
): InferredIllustration {
  return make('geometry', category, title, altText, {
    shape: 'line_segments', segments, note,
  });
}

/** Parse a mixed number / fraction / decimal literal, e.g. "4 3/5", "3/4", "2.45". */
function parseAmount(raw: string): number {
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(raw.trim());
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(raw.trim());
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return Number(raw.replace(/,/g, ''));
}

const AMOUNT = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d[\d,]*(?:\.\d+)?`;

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
  if (!has(t, 'รูปคลี่', 'แผ่นกระดาษรูปกากบาท', 'พับเป็นลูกบาศก์', 'พับประกอบเป็นลูกบาศก์', 'ตาข่ายของลูกบาศก์')) return null;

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

  const FACE = String.raw`[0-9A-Za-zก-๙★●▲◆■♥]+`;
  const row = new RegExp(String.raw`(?:แถวกลาง|แถวแนวนอน)[^:：]*?(?:เป็นเลข|คือ|เป็น)\s*(${FACE})\s*,\s*(${FACE})\s*,\s*(${FACE})\s*,\s*(${FACE})`).exec(t)
    ?? new RegExp(String.raw`เรียงจากซ้ายไปขวาคือ\s*(${FACE})\s*,\s*(${FACE})\s*,\s*(${FACE})\s*,\s*(${FACE})`).exec(t)
    // Space-separated faces: "แถวกลางเรียงจากซ้ายไปขวาเป็นหน้า A B C D
    // มีหน้า E ติดอยู่ด้านบนของหน้า B และหน้า F ติดอยู่ด้านล่างของหน้า B"
    ?? new RegExp(String.raw`แถวกลางเรียงจากซ้ายไปขวาเป็นหน้า\s+(${FACE})\s+(${FACE})\s+(${FACE})\s+(${FACE})\s`).exec(t);
  if (row) {
    const [, a, b, c, d] = row;
    const topM = new RegExp(`(?:เลข|หน้า)\\s*(${FACE})\\s*ติด(?:อยู่)?(?:ด้านบน|เหนือ)(?:ของ)?(?:เลข|หน้า)?\\s*${b}`).exec(t);
    const botM = new RegExp(`(?:เลข|หน้า)\\s*(${FACE})\\s*ติด(?:อยู่)?(?:ด้านล่าง|ใต้)(?:ของ)?(?:เลข|หน้า)?\\s*${b}`).exec(t);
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
    // Component table: the renderer has no pyramid/cylinder net layout,
    // and inventing a fold layout would go beyond the stem.
    return tablePayload('must', 'ส่วนประกอบของรูปคลี่',
      `รูปคลี่ประกอบด้วยรูปสี่เหลี่ยมจัตุรัส 1 รูป และรูปสามเหลี่ยมหน้าจั่วที่เท่ากัน ${triangles} รูป เมื่อพับเข้าด้วยกันจะได้รูปทรง ?`,
      ['ส่วนประกอบ', 'จำนวน'],
      [['รูปสี่เหลี่ยมจัตุรัส', '1 รูป'], ['รูปสามเหลี่ยมหน้าจั่ว', `${triangles} รูป`], ['รูปทรงเมื่อพับ', '?']],
      { solid: 'pyramid', baseShape: 'square', triangles, squares: 1 });
  }
  if (has(t, 'รูปคลี่ของทรงกระบอก', 'รูปคลี่ทรงกระบอก')) {
    return tablePayload('must', 'ส่วนประกอบของรูปคลี่ทรงกระบอก',
      'รูปคลี่ของทรงกระบอก ประกอบด้วยรูปสี่เหลี่ยมผืนผ้าและรูปวงกลม 2 รูป',
      ['ส่วนประกอบ', 'จำนวน'],
      [['รูปสี่เหลี่ยมผืนผ้า', '1 รูป'], ['รูปวงกลม', '2 รูป']],
      { solid: 'cylinder', circles: 2, rectangles: 1 });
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
  const radius = valAfter(t, ['รัศมีฐาน', 'รัศมี'], 16);
  const diameter = valAfter(t, ['เส้นผ่านศูนย์กลางฐาน', 'เส้นผ่านศูนย์กลาง'], 16);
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
  // A wheel described by diameter/radius and revolutions is a circle figure.
  const wheel = t.includes('ล้อ') && has(t, 'เส้นผ่านศูนย์กลาง', 'รัศมี');
  if (!t.includes('วงกลม') && !t.includes('วงแหวน') && !wheel) return null;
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
    const rounds = /หมุนครบ\s*(\d[\d,]*)\s*รอบ/.exec(t) ?? /หมุน\s*(\d[\d,]*)\s*รอบ/.exec(t);
    return make('geometry', 'must', wheel ? 'ล้อวงกลม' : 'วงกลม',
      `${wheel ? 'ล้อวงกลม' : 'วงกลม'}${radius ? `รัศมี ${radius.label}` : diameter ? `เส้นผ่านศูนย์กลาง ${diameter.label}` : `เส้นรอบวงยาว ${circumference!.label}`}${rounds ? ` หมุนครบ ${rounds[1]} รอบ` : ''} ค่าที่ถามคือ ?`,
      {
        shape: 'circle',
        radiusLabel: radius ? radius.label : diameter ? `เส้นผ่านศูนย์กลาง ${diameter.label}` : '?',
        diameterLabel: diameter ? diameter.label : undefined,
        circumferenceLabel: circumference && !radius && !diameter ? circumference.label : undefined,
        ...dimFields('radius', radius),
        note: rounds
          ? `หมุนครบ ${rounds[1]} รอบ ระยะทาง = ?`
          : circumference && !radius && !diameter ? `เส้นรอบวง ${circumference.label}` : undefined,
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
  const side = valAfter(t, ['สี่เหลี่ยมจัตุรัสยาวด้านละ', 'จัตุรัสยาวด้านละ', 'สี่เหลี่ยมจัตุรัสมีด้านยาว', 'ด้านละ', 'ด้านยาว'], 18);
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
    return tablePayload('must', 'ตารางข้อมูลสองกลุ่ม',
      `นักเรียนทั้งหมด ${total[1]} คน ชอบ${groups[0][1]} ${groups[0][2]} คน ชอบ${groups[1][1]} ${groups[1][2]} คน ชอบทั้งสองอย่างคือ ? คน`,
      ['กลุ่ม', 'จำนวน'],
      [
        ['ทั้งหมด', `${total[1]} คน`],
        [`ชอบ${groups[0][1]}`, `${groups[0][2]} คน`],
        [`ชอบ${groups[1][1]}`, `${groups[1][2]} คน`],
        ['ชอบทั้งสองอย่าง', '? คน'],
      ],
      { venn: true, overlapLabel: '?', totalLabel: `ทั้งหมด ${total[1]} คน` });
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
    /(\d+)\s*ตัว(?:ต่อกัน)?(?:จะ)?นั่งได้\s*(\d+)\s*คน/g,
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
/* Extensions: suitable-but-missed patterns audited on none rows       */
/* ------------------------------------------------------------------ */

/** 3x3 number matrix / magic square with given cells; unknowns stay '?'. */
function ruleMagicSquareMatrix(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const bracketRows = [...t.matchAll(/แถว\s*\d+\s*:\s*\[([^\]]+)\]/g)]
    .map((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean));
  if (bracketRows.length >= 2 && bracketRows.every((r) => r.length >= 2)) {
    const rows = bracketRows.map((r) => r.map((c) => (c.includes('?') ? '?' : c)));
    return make('aptitude_pattern', 'must', 'ตารางตัวเลข 3x3',
      `ตารางตัวเลข ${rows.map((r) => r.join(', ')).join(' / ')} ตัวเลขในช่อง ? คือ ?`,
      { kind: 'sequence', variant: 'number_matrix', rows });
  }
  if (!t.includes('จัตุรัสกล')) return null;
  const rows: string[][] = [['?', '?', '?'], ['?', '?', '?'], ['?', '?', '?']];
  const positions: Array<[RegExp, number, number]> = [
    [/(?:ช่อง)?ตรงกลาง(?:เท่ากับ|คือ)\s*(\d+)/, 1, 1],
    [/มุม(?:ซ้ายบน|บนซ้าย)(?:เท่ากับ|คือ)\s*(\d+)/, 0, 0],
    [/มุม(?:ขวาบน|บนขวา)(?:เท่ากับ|คือ)\s*(\d+)/, 0, 2],
    [/มุม(?:ซ้ายล่าง|ล่างซ้าย)(?:เท่ากับ|คือ)\s*(\d+)/, 2, 0],
    [/มุม(?:ขวาล่าง|ล่างขวา)(?:เท่ากับ|คือ)\s*(\d+)/, 2, 2],
  ];
  let given = 0;
  for (const [re, r, c] of positions) {
    const m = re.exec(t);
    if (m) { rows[r][c] = m[1]; given += 1; }
  }
  if (given < 2) return null;
  const sum = /ผลบวก[^0-9]{0,40}?เท่ากับ\s*(\d+)/.exec(t);
  return make('aptitude_pattern', 'must', 'จัตุรัสกล 3x3',
    `จัตุรัสกลขนาด 3x3${sum ? ` ผลบวกทุกแถว ทุกหลัก และทุกแนวทแยงเท่ากับ ${sum[1]}` : ''} ตัวเลขที่กำหนดคือ ${rows.flat().filter((c) => c !== '?').join(', ')} ตัวเลขในช่องที่ถามคือ ?`,
    {
      kind: 'sequence', variant: 'number_matrix', rows,
      note: sum ? `ผลบวกแต่ละแถว = ${sum[1]}` : undefined,
    });
}

/**
 * Input-output / operator-example / analogy-mapping tables and counting
 * choices. Only the given pairs/counts are tabulated; the asked output
 * or number of ways stays '?'.
 */
function ruleInputOutputTable(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Row tables stated in the stem: แถวที่ 1: [4, 7, 32] / (3, 4 → 14)
  const rowTable = [...t.matchAll(/แถวที่\s*\d+\s*:\s*(?:\[|\()\s*(\d+)\s*,\s*(\d+)\s*(?:,|→)\s*(\d+|\?)\s*(?:\]|\))/g)];
  if (rowTable.length >= 2 && rowTable.some((m) => m[3] === '?')) {
    return tablePayload('must', 'ตารางตัวเลขสามแถว',
      `ตารางตัวเลขที่กำหนดคือ ${rowTable.map((m) => `${m[1]}, ${m[2]}, ${m[3]}`).join(' และ ')} ตัวเลขในช่อง ? คือ ?`,
      ['ตัวเลขที่ 1', 'ตัวเลขที่ 2', 'ตัวเลขที่ 3'],
      rowTable.map((m) => [m[1], m[2], m[3]]));
  }

  // Balance-scale equivalence chain: A = n B, B = m C, A = ? C
  const balance = [...t.matchAll(/([ก-๙]{2,16})หนึ่งผลหนักเท่ากับ([ก-๙]{2,16})\s*(\d+)\s*ผล/g)];
  if (balance.length >= 2) {
    const rows = balance.map((m) => [`${m[1]} 1 ผล`, `${m[2]} ${m[3]} ผล`]);
    rows.push([`${balance[0][1]} 1 ผล`, `${balance[balance.length - 1][2]} ? ผล`]);
    return tablePayload('helpful', 'ตารางน้ำหนักเทียบเท่า',
      `${balance.map((m) => `${m[1]}หนึ่งผลหนักเท่ากับ${m[2]} ${m[3]} ผล`).join(' และ ')} ${balance[0][1]}หนึ่งผลหนักเท่ากับ${balance[balance.length - 1][2]}กี่ผล คือ ?`,
      ['น้ำหนักที่กำหนด', 'เทียบเท่ากับ'], rows);
  }

  // Operator examples: 3◆5 = 16, 6◆2 = 16, find 7◆4 (operator may be '?')
  const opExamples = [...t.matchAll(/(\d+)\s*([◆★●■▲?])\s*(\d+)\s*=\s*(\d+)/g)];
  if (opExamples.length >= 2) {
    const tail = t.slice((opExamples[opExamples.length - 1].index ?? 0) + opExamples[opExamples.length - 1][0].length);
    const ask = /(\d+)\s*([◆★●■▲?])\s*(\d+)/.exec(tail);
    if (ask) {
      const rows = opExamples.map((m) => [`${m[1]} ${m[2]} ${m[3]}`, m[4]]);
      rows.push([`${ask[1]} ${ask[2]} ${ask[3]}`, '?']);
      return tablePayload('must', 'ตารางตัวอย่างตัวดำเนินการ',
        `ตัวอย่างที่กำหนดคือ ${opExamples.map((m) => `${m[1]} ${m[2]} ${m[3]} = ${m[4]}`).join(', ')} ค่าของ ${ask[1]} ${ask[2]} ${ask[3]} คือ ?`,
        ['นิพจน์', 'ผลลัพธ์'], rows);
    }
  }

  // Pair mapping: (2, 3) → 7; (3, 4) → 13; pair (6, 7) → ?
  const pairMap = [...t.matchAll(/\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*→\s*(\d+)/g)];
  if (pairMap.length >= 2) {
    const ask = /คู่\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/.exec(t);
    const rows = pairMap.map((m) => [`(${m[1]}, ${m[2]})`, m[3]]);
    if (ask) rows.push([`(${ask[1]}, ${ask[2]})`, '?']);
    return tablePayload('must', 'ตารางความสัมพันธ์ของคู่จำนวน',
      `คู่จำนวนที่กำหนดคือ ${pairMap.map((m) => `(${m[1]}, ${m[2]}) ให้ผลลัพธ์ ${m[3]}`).join(', ')} ผลลัพธ์ที่ถามคือ ?`,
      ['คู่จำนวน', 'ผลลัพธ์'], rows);
  }

  // Input-output mapping: ใส่ 3 ได้ 10 / 2 → 9 / 24 → 6, asked input given
  const ioPairs = [...t.matchAll(/ใส่\s*(\d+)\s*ได้\s*(\d+)/g)]
    .map((m) => [m[1], m[2]] as [string, string]);
  const arrowPairs = ioPairs.length >= 2 ? ioPairs
    : [...t.matchAll(/(?<![\d(])(\d+)\s*→\s*(\d+)(?!\s*→)/g)]
      .map((m) => [m[1], m[2]] as [string, string]);
  if (arrowPairs.length >= 2 && has(t, 'ความสัมพันธ์', 'เครื่อง', 'เปลี่ยน', 'ใส่', 'แบบรูป', 'ตัวตั้งต้น', 'ผลลัพธ์')) {
    const askInput = /(?:ถ้าใส่|ใส่)\s*(\d+)\s*จะได้/.exec(t)
      ?? /ตัวตั้งต้นเป็น\s*(\d+)/.exec(t)
      ?? /แล้ว\s*(\d+)\s*จะเปลี่ยนเป็น/.exec(t)
      ?? /และ\s*(\d+)\s*→\s*\?/.exec(t);
    const rows = arrowPairs.map(([a, b]) => [a, b]);
    if (askInput && !rows.some(([a]) => a === askInput[1])) rows.push([askInput[1], '?']);
    if (rows.length >= 3) {
      return tablePayload('must', 'ตารางความสัมพันธ์เข้า-ออก',
        `ความสัมพันธ์ที่กำหนดคือ ${arrowPairs.map(([a, b]) => `${a} ให้ผลลัพธ์ ${b}`).join(', ')} ผลลัพธ์ที่ถามคือ ?`,
        ['ตัวตั้งต้น', 'ผลลัพธ์'], rows);
    }
  }

  // Analogy mapping: 8 → 64 และ 12 → ? / G → I และ P → ?
  const analogy = /แบบรูป\s*([0-9A-Z]+)\s*→\s*([0-9A-Z]+)\s*และ\s*([0-9A-Z]+)\s*→\s*\?/.exec(t);
  if (analogy) {
    return tablePayload('must', 'ตารางแบบรูปความสัมพันธ์',
      `แบบรูปที่กำหนดคือ ${analogy[1]} เปลี่ยนเป็น ${analogy[2]} แล้ว ${analogy[3]} จะเปลี่ยนเป็น ?`,
      ['ตัวตั้งต้น', 'ผลลัพธ์'], [[analogy[1], analogy[2]], [analogy[3], '?']]);
  }

  // Counting choices / arrangements / handshakes: given counts tabulated.
  const choiceItems = [...t.matchAll(/(เสื้อ|กางเกง|หมวก|อาหารจานหลัก|เครื่องดื่ม|ของหวาน)\s*(\d+)\s*(ตัว|ใบ|อย่าง)/g)];
  if (choiceItems.length >= 2 && has(t, 'กี่แบบ', 'เลือก')) {
    const rows = choiceItems.map((m) => [m[1], `${m[2]} ${m[3]}`]);
    rows.push(['จำนวนชุดที่เลือกได้', '? แบบ']);
    return tablePayload('helpful', 'ตารางจำนวนตัวเลือก',
      `ตัวเลือกที่กำหนดคือ ${choiceItems.map((m) => `${m[1]} ${m[2]} ${m[3]}`).join(', ')} เลือกอย่างละหนึ่งชิ้นได้ทั้งหมด ? แบบ`,
      ['รายการ', 'จำนวน'], rows);
  }
  const handshake = /นักเรียน\s*(\d+)\s*คน[^.]*จับมือ/.exec(t);
  const choose = /เลือก(?:นักเรียน|หนังสือ)\s*(\d+)\s*(คน|เล่ม)จาก\s*(\d+)\s*(คน|เล่ม)/.exec(t);
  const arrange = /เรียง(?:หนังสือต่างกัน|นักเรียน)\s*(\d+)\s*(เล่ม|คน)/.exec(t)
    ?? /เรียงตัวอักษร\s*([A-Z](?:\s*,\s*[A-Z])+)/.exec(t);
  const digits = /เลขโดด\s*([0-9](?:\s*,\s*[0-9])+)\s*สร้างจำนวนสองหลัก/.exec(t);
  const roundRobin = /(?:แบดมินตัน\s*)?(\d+)\s*ทีมแบบพบกันหมด/.exec(t);
  if (handshake || choose || arrange || digits || roundRobin) {
    const given = handshake
      ? `นักเรียน ${handshake[1]} คนจับมือทักทายกันครบทุกคู่ คู่ละหนึ่งครั้ง`
      : choose
        ? `เลือก${choose[2] === 'คน' ? 'นักเรียน' : 'หนังสือ'} ${choose[1]} ${choose[2]}จาก ${choose[3]} ${choose[4]} โดยไม่สนลำดับ`
        : digits
          ? `ใช้เลขโดด ${digits[1]} สร้างจำนวนสองหลักโดยเลขโดดไม่ซ้ำกัน`
          : roundRobin
            ? `การแข่งขัน ${roundRobin[1]} ทีมแบบพบกันหมด ทุกทีมแข่งกับทุกทีมอื่นทีมละ 1 ครั้ง`
            : `เรียงลำดับ ${arrange![1]}${arrange![2] ? ` ${arrange![2]}` : ''} ให้ครบทุกตัว`;
    const rows: string[][] = handshake
      ? [['จำนวนนักเรียน', `${handshake[1]} คน`], ['การจับมือทั้งหมด', '? ครั้ง']]
      : choose
        ? [['จำนวนทั้งหมด', `${choose[3]} ${choose[4]}`], ['จำนวนที่เลือก', `${choose[1]} ${choose[2]}`], ['จำนวนวิธีเลือก', '? วิธี']]
        : digits
          ? [['เลขโดดที่กำหนด', digits[1]], ['จำนวนสองหลักที่สร้างได้', '? จำนวน']]
          : roundRobin
            ? [['จำนวนทีม', `${roundRobin[1]} ทีม`], ['จำนวนคู่แข่งขัน', '? คู่']]
            : [['สิ่งที่ต้องเรียง', `${arrange![1]}${arrange![2] ? ` ${arrange![2]}` : ''}`], ['จำนวนวิธีเรียง', '? วิธี']];
    return tablePayload('helpful', 'ตารางการนับจำนวนวิธี',
      `${given} จำนวนวิธีทั้งหมดคือ ?`, ['รายการ', 'จำนวน'], rows);
  }
  return null;
}

/** Sequences in phrasings the original rule missed (no colon/แบบรูป). */
function ruleSequenceExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const topicSeq = has(ctx.topic + ctx.subtopic, 'แบบรูป', 'อนุกรม', 'ลำดับ');

  // Fraction sequence: อนุกรมเศษส่วน: 1/2, 2/3, ... , ___
  const fracSeq = /(?:อนุกรม|แบบรูป)เศษส่วน:\s*((?:\d+\/\d+)(?:\s*,\s*\d+\/\d+){2,})/.exec(t);
  if (fracSeq) {
    const terms = fracSeq[1].split(',').map((x) => x.trim());
    return seqPayload('must', 'อนุกรมเศษส่วน',
      `อนุกรมเศษส่วน ${terms.join(', ')} เศษส่วนตัวถัดไปคือ ?`, terms);
  }

  // Repeating colour cycle: ชุดละ 4 สี คือ แดง เหลือง เขียว ฟ้า ... เม็ดที่ 27
  const COLORS = ['แดง', 'เหลือง', 'เขียว', 'ฟ้า', 'น้ำเงิน', 'ม่วง', 'ชมพู', 'ส้ม', 'ขาว', 'ดำ', 'น้ำตาล', 'เทา'];
  if (has(t, 'เรียงซ้ำ', 'วนซ้ำ', 'เรียงสลับสี')) {
    const words = t.split(/[\s,]+/).filter((w) => COLORS.includes(w));
    const cycle: string[] = [];
    for (const w of words) {
      if (cycle.includes(w)) break;
      cycle.push(w);
    }
    const askPos = /(?:เม็ดที่|ดวงที่|ตำแหน่งที่|ตัวที่)\s*(\d+)/.exec(t);
    if (cycle.length >= 3 && askPos) {
      return seqPayload('must', 'แบบรูปสีเรียงซ้ำ',
        `แบบรูปสีเรียงซ้ำเป็นชุด ${cycle.join(' ')} สีในตำแหน่งที่ ${askPos[1]} คือ ?`,
        cycle, { repeating: true, askStep: Number(askPos[1]), note: `ตำแหน่งที่ ${askPos[1]} = ?` });
    }
  }

  // Letter / word sequence: ตัวอักษรถัดไปในลำดับ A, C, E, ... / คือ M, T, ...
  const letterSeq = /(?:ตัวอักษรถัดไปในลำดับ|ตัวอักษรแรก[^:]*?คือ|ตัวอักษรต่อไปนี้[^:]*:|จงหาตัวอักษรถัดไป:)\s*([A-Z](?:\s*,\s*[A-Z]){2,})/.exec(t)
    ?? /(?:อยู่ในตำแหน่ง[^:]*:|ตามลำดับ:)\s*([A-Z](?:\s*,\s*[A-Z]){2,})/.exec(t);
  if (letterSeq && !has(t, 'ไม่เข้าพวก', 'ต่างจากพวก')) {
    const terms = letterSeq[1].split(',').map((x) => x.trim());
    return seqPayload('must', 'อนุกรมตัวอักษร',
      `อนุกรมตัวอักษร ${terms.join(', ')} ตัวอักษรถัดไปคือ ?`, terms);
  }
  const wordSeq = /เรียงตามลำดับตัวอักษรคือ\s*([a-z]+(?:\s*,\s*[a-z]+){2,})/.exec(t);
  if (wordSeq) {
    const terms = wordSeq[1].split(',').map((x) => x.trim());
    return seqPayload('must', 'แบบรูปคำตามลำดับตัวอักษร',
      `คำเรียงตามลำดับตัวอักษรคือ ${terms.join(', ')} คำถัดไปคือ ?`, terms);
  }

  // Numeric sequence: จำนวนถัดไปในอนุกรม 4, 7, 12, ... / พิจารณาอนุกรม ...
  // ช่องว่าง / missing middle term 23, ___, 47, 59, 71
  if (has(t, 'อนุกรม') || topicSeq) {
    const TOK = String.raw`-?\d[\d,]*(?:\.\d+)?`;
    const missing = new RegExp(String.raw`อนุกรม\s*((?:${TOK})(?:\s*,\s*(?:${TOK}))*)\s*,\s*___\s*,\s*((?:${TOK})(?:\s*,\s*(?:${TOK}))*)\s*(?:คือ|ช่องว่าง|$)`).exec(t);
    if (missing) {
      const before = missing[1].split(',').map((x) => x.trim()).filter(Boolean);
      const after = missing[2].split(',').map((x) => x.trim()).filter(Boolean);
      const terms = [...before, '?', ...after];
      if (terms.length >= 4 && terms.length <= 8) {
        return seqPayload('must', 'อนุกรมจำนวน',
          `อนุกรมจำนวน ${terms.join(', ')} จำนวนที่หายไปคือ ?`, terms,
          { askStep: before.length + 1 });
      }
    }
    const list = new RegExp(String.raw`(?:จำนวนถัดไปในอนุกรม|พิจารณาอนุกรม|อนุกรม)\s*((?:${TOK})(?:\s*,\s*(?:${TOK})){2,})\s*(?:,\s*)?(?:…|\.\.\.|ช่องว่าง|จำนวนถัดไป|คือข้อใด|$)`).exec(t);
    if (list && !t.includes('→')) {
      const terms = list[1].split(',').map((x) => x.trim()).filter(Boolean);
      if (terms.length >= 3 && terms.length <= 8) {
        return seqPayload('must', 'อนุกรมจำนวน',
          `อนุกรมจำนวน ${terms.join(', ')} จำนวนถัดไปคือ ?`, terms);
      }
    }
  }

  // Start + constant increment: แบบรูปเริ่มจาก 5 และเพิ่มขึ้นครั้งละ 6
  const startInc = /แบบรูป(?:เลขคณิต)?เริ่มจาก\s*(\d+)\s*และเพิ่มขึ้นครั้งละ\s*(\d+)\s*จำนวนในลำดับที่\s*(\d+|สิบ|สิบเอ็ด|สิบสอง|สิบห้า|ยี่สิบ)/.exec(t);
  if (startInc) {
    const stepWords: Record<string, number> = { สิบ: 10, สิบเอ็ด: 11, สิบสอง: 12, สิบห้า: 15, ยี่สิบ: 20 };
    const askStep = stepWords[startInc[3]] ?? Number(startInc[3]);
    return seqPayload('must', 'แบบรูปจำนวนเพิ่มขึ้นคงที่',
      `แบบรูปเริ่มจาก ${startInc[1]} และเพิ่มขึ้นครั้งละ ${startInc[2]} จำนวนในลำดับที่ ${askStep} คือ ?`,
      [startInc[1]], { askStep, note: `เพิ่มขึ้นครั้งละ ${startInc[2]} ลำดับที่ ${askStep} = ?` });
  }

  // Arithmetic sum expression: 1 + 2 + 3 + ... + 40 / 1, 3, 5, ..., 39
  const sumExpr = /ผลบวก[^0-9]*?(\d+)\s*\+\s*(\d+)\s*\+\s*(?:(\d+)\s*\+\s*)?\.\.\.\s*\+\s*(\d+)/.exec(t)
    ?? /ผลบวก[^:]*?ได้แก่\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*\.\.\.\s*,\s*(\d+)/.exec(t);
  if (sumExpr) {
    const terms = [sumExpr[1], sumExpr[2], ...(sumExpr[3] ? [sumExpr[3]] : []), '...', sumExpr[4]];
    return seqPayload('helpful', 'แบบรูปผลบวกจำนวนเรียงกัน',
      `ผลบวกของจำนวนเรียงกัน ${terms.join(', ')} ผลบวกทั้งหมดคือ ?`, terms,
      { note: 'ผลบวกทั้งหมด = ?' });
  }

  // Daily savings growth: วันแรก 15 บาท วันที่สอง 20 บาท วันที่สาม 25 บาท
  const savings = /วันแรก\s*(\d+)\s*บาท\s*วันที่สอง\s*(\d+)\s*บาท\s*วันที่สาม\s*(\d+)\s*บาท/.exec(t);
  if (savings) {
    const days = /ครบ\s*(\d+)\s*วัน/.exec(t);
    const inc = /เพิ่มขึ้นวันละ\s*(\d+)\s*บาท/.exec(t);
    const pairs = [savings[1], savings[2], savings[3]].map((v, i) => ({
      label: `วันที่ ${i + 1}`, value: Number(v),
    }));
    return make('chart_table', 'helpful', 'แผนภูมิแท่งเงินออมรายวัน',
      `ออมเงินวันแรก ${savings[1]} บาท วันที่สอง ${savings[2]} บาท วันที่สาม ${savings[3]} บาท${inc ? ` เพิ่มขึ้นวันละ ${inc[1]} บาท` : ''}${days ? ` เมื่อครบ ${days[1]} วัน` : ''} เงินรวมทั้งหมดคือ ?`,
      {
        kind: 'bar', unit: 'บาท', bars: pairs,
        headers: ['วัน', 'จำนวน (บาท)'],
        rows: pairs.map((p) => [p.label, String(p.value)]),
        note: days ? `ครบ ${days[1]} วัน รวม = ? บาท` : 'รวมทั้งหมด = ? บาท',
      });
  }
  return null;
}

/**
 * Charts/tables/statistics whose data is in the stem but whose phrasing
 * the original chart rule missed (topic-only chart reference, ร้อยละ
 * pie slices, weekday/month data lists, mean-change tables).
 */
function ruleChartStatsExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const topic = ctx.topic + ctx.subtopic;

  // Pie slices stated as % or ร้อยละ, chart named in topic or as แผนภูมิวงกลม
  if (has(t, 'แผนภูมิวงกลม', 'แผนภูมิรูปวงกลม') || topic.includes('แผนภูมิรูปวงกลม')) {
    const slices: Array<{ label: string; value: number }> = [];
    for (const m of t.matchAll(/([ก-๙]{2,20})\s*(\d+(?:\.\d+)?)\s*%/g)) {
      const label = cleanLabel(m[1].replace(/^.*?(?:พบว่า|คือ|เป็น)\s*/, ''));
      if (label && !slices.some((s) => s.label === label)) {
        slices.push({ label, value: Number(m[2]) });
      }
    }
    const single = /([ก-๙]{2,24}?)คิดเป็นร้อยละ\s*(\d+(?:\.\d+)?)/.exec(t);
    if (single && slices.length === 0) {
      slices.push({ label: cleanLabel(single[1].replace(/^.*?(?:โดย|นักเรียนที่)\s*/, '')), value: Number(single[2]) });
    }
    if (slices.length >= 1) {
      const remainder = /ที่เหลือ(?:ชอบ|เป็น)?([ก-๙]{2,20})/.exec(t);
      const total = valAfter(t, ['ทั้งหมด', 'นักเรียน'], 20);
      const rows = slices.map((s) => [s.label, `${s.value}%`]);
      if (remainder || slices.length === 1) {
        rows.push([remainder ? cleanLabel(remainder[1]) : 'ส่วนที่เหลือ', '?']);
      }
      const sum = slices.reduce((a, s) => a + s.value, 0);
      const complete = !remainder && slices.length >= 2 && Math.abs(sum - 100) < 0.01;
      return make('chart_table', 'must', 'แผนภูมิรูปวงกลม',
        `แผนภูมิรูปวงกลมแสดงสัดส่วน ${rows.map((r) => `${r[0]} ${r[1]}`).join(', ')}${total ? ` จากทั้งหมด ${total.label}` : ''} ค่าที่ถามคือ ?`,
        {
          kind: complete ? 'pie' : 'table',
          unit: complete ? '%' : undefined,
          bars: complete ? slices : undefined,
          slices: slices.map((s) => ({ ...s, percentLabel: `${s.value}%` })),
          headers: ['รายการ', 'ร้อยละ'],
          rows,
          totalLabel: total ? `ทั้งหมด ${total.label}` : undefined,
          note: total ? `ทั้งหมด ${total.label}` : undefined,
        });
    }
  }

  // Two-way table without a ตารางแสดง trigger phrase
  const twoWay = [...t.matchAll(/([ก-๙]{2,16})\s*\(\s*ชาย\s*(\d+)\s*,\s*หญิง\s*(\d+)\s*\)/g)];
  if (twoWay.length >= 2) {
    return tablePayload('must', 'ตารางข้อมูลสองทาง',
      `ตารางแสดงจำนวนแยกชายหญิง ${twoWay.map((m) => `${m[1]} ชาย ${m[2]} คน หญิง ${m[3]} คน`).join(', ')} ค่าที่ถามคือ ?`,
      ['รายการ', 'ชาย (คน)', 'หญิง (คน)'],
      twoWay.map((m) => [m[1], m[2], m[3]]));
  }

  // Line-graph data: พ.ค. 110, มิ.ย. 145, ... / 06:00 น. = 24°C, ...
  const monthPairs = [...t.matchAll(/(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s*(\d[\d,]*(?:\.\d+)?)/g)];
  const tempPairs = [...t.matchAll(/(\d{1,2}[:.]\d{2})\s*น\.\s*=\s*(-?\d+(?:\.\d+)?)\s*°C/g)];
  if (monthPairs.length >= 3 || tempPairs.length >= 3) {
    const pairs = (tempPairs.length >= 3 ? tempPairs : monthPairs)
      .map((m) => ({ label: tempPairs.length >= 3 ? `${m[1]} น.` : m[1], value: Number(m[2].replace(/,/g, '')) }));
    const unit = tempPairs.length >= 3 ? '°C' : (t.includes('มิลลิเมตร') ? 'มิลลิเมตร' : '');
    return make('chart_table', 'must', 'กราฟเส้นแสดงข้อมูล',
      `กราฟเส้นแสดงข้อมูล ${pairs.map((p) => `${p.label} ${fmt(p.value)}${unit ? ` ${unit}` : ''}`).join(', ')} ค่าที่ถามคือ ?`,
      {
        kind: 'line', unit, bars: pairs, points: pairs,
        headers: ['รายการ', unit ? `จำนวน (${unit})` : 'จำนวน'],
        rows: pairs.map((p) => [p.label, fmt(p.value)]),
      });
  }

  // Weekday / month data list in a data-presentation topic
  if (has(topic, 'ข้อมูล', 'ตาราง', 'แผนภูมิ', 'สถิติ') || has(t, 'ดังนี้')) {
    const pairs = parseDataPairs(t);
    if (pairs.length >= 3) {
      return chartFromPairs('bar', 'แผนภูมิแท่งแสดงข้อมูล', pairs);
    }
    // เดือนแรกขาย 85 เล่ม เดือนสอง 95 เล่ม เดือนสาม 78 เล่ม รวม 360 เล่ม
    const monthSales = [...t.matchAll(/(เดือนแรก|เดือนสอง|เดือนสาม|เดือนที่\s*\d+)[^0-9]{0,12}?(\d[\d,]*)\s*เล่ม/g)];
    const totalSales = /รวม\s*(\d[\d,]*)\s*เล่ม/.exec(t);
    if (monthSales.length >= 3) {
      const rows = monthSales.map((m) => [m[1], m[2]]);
      rows.push(['เดือนที่ถาม', '?']);
      return tablePayload('must', 'ตารางข้อมูลรายเดือน',
        `ข้อมูลรายเดือนที่กำหนดคือ ${monthSales.map((m) => `${m[1]} ${m[2]} เล่ม`).join(', ')}${totalSales ? ` รวม ${totalSales[1]} เล่ม` : ''} เดือนที่ถามขายได้ ? เล่ม`,
        ['เดือน', 'จำนวน (เล่ม)'], rows,
        { note: totalSales ? `รวม ${totalSales[1]} เล่ม` : undefined });
    }
    // Race times table: ป่าน 2 นาที 18 วินาที ปอ 135 วินาที ...
    const race = [...t.matchAll(/([ก-๙]{2,12})\s+(\d+\s*นาที\s*\d+\s*วินาที|\d+\s*วินาที)/g)];
    if (race.length >= 3) {
      return tablePayload('must', 'ตารางเวลาแข่งขัน',
        `เวลาแข่งขันที่กำหนดคือ ${race.map((m) => `${m[1]} ${m[2]}`).join(', ')} ผู้ที่เร็วที่สุดคือ ?`,
        ['ชื่อ', 'เวลา'], race.map((m) => [m[1], m[2]]));
    }
  }

  // Mean list phrasings: คะแนนสอบสี่ครั้งคือ 12, 15, 18, 15 / วันละ 18, 22, ...
  if (has(t, 'เฉลี่ย') && has(topic, 'สถิติ', 'ค่าเฉลี่ย', 'ข้อมูล', 'แผนภูมิ')) {
    const list = /(?:คือ|วันละ|ได้คะแนน|หนัก)\s*(-?\d+(?:\s*,\s*-?\d+)+(?:\s*และ\s*-?\d+)?)/.exec(t);
    if (list) {
      const values = [...list[1].matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      if (values.length >= 3 && values.length <= 10) {
        const unit = t.includes('กิโลกรัม') ? 'กิโลกรัม' : t.includes('หน้า') ? 'หน้า' : 'คะแนน';
        const pairs = values.map((v, i) => ({ label: `ข้อมูลที่ ${i + 1}`, value: v, unit }));
        const chart = chartFromPairs('bar', 'แผนภูมิแท่งข้อมูลที่กำหนด', pairs);
        const targetMean = /เฉลี่ย[^.]*?เท่ากับ\s*(\d+(?:\.\d+)?)\s*(?:คะแนน|กิโลกรัม)?/.exec(t)
          ?? /เฉลี่ย[^.]*?เป็น\s*(\d+(?:\.\d+)?)\s*(?:คะแนน|กิโลกรัม)/.exec(t);
        if (targetMean && has(t, 'ต้องได้กี่', 'ต้องสอบ', 'คนที่สี่', 'คนที่ 4', 'ครั้งที่สี่', 'ครั้งที่ 4')) {
          const data = chart.data as Record<string, unknown>;
          return {
            ...chart, category: 'helpful' as const,
            data: {
              ...data,
              bars: [...(data.bars as Array<Record<string, unknown>>),
                { label: 'ข้อมูลที่ถาม', value: 0, note: '?', isUnknown: true }],
              showValues: true,
              altText: `แผนภูมิแท่งข้อมูลที่กำหนดคือ ${values.join(', ')} ค่าเฉลี่ยที่ต้องการคือ ${targetMean[1]} ${unit} ข้อมูลที่ถามคือ ?`,
              totalLabel: `ค่าเฉลี่ย ${targetMean[1]} ${unit}`,
              note: `ค่าเฉลี่ย ${targetMean[1]} ${unit} ข้อมูลที่ถาม = ?`,
            },
          };
        }
        return { ...chart, category: 'helpful' as const };
      }
    }
    // Weighted mean / mean change tables (givens only)
    const rooms = [...t.matchAll(/ห้อง(?:แรก|ที่สอง)มีนักเรียน\s*(\d+)\s*คน\s*คะแนนเฉลี่ย\s*(\d+(?:\.\d+)?)\s*คะแนน/g)];
    if (rooms.length >= 2) {
      return tablePayload('helpful', 'ตารางคะแนนเฉลี่ยสองห้อง',
        `${rooms.map((m, i) => `ห้องที่ ${i + 1} มีนักเรียน ${m[1]} คน คะแนนเฉลี่ย ${m[2]} คะแนน`).join(' ')} คะแนนเฉลี่ยรวมคือ ?`,
        ['ห้อง', 'จำนวนนักเรียน (คน)', 'คะแนนเฉลี่ย'],
        [...rooms.map((m, i) => [`ห้องที่ ${i + 1}`, m[1], m[2]]), ['รวม', '?', '?']]);
    }
    const meanChange = /เฉลี่ยของ(?:นักเรียน\s*)?(\d+)\s*คน(?:เท่ากับ|=)?\s*(\d+(?:\.\d+)?)\s*(กิโลกรัม|คะแนน)/.exec(t)
      ?? /คะแนนสอบเฉลี่ยของนักเรียน\s*(\d+)\s*คนเท่ากับ\s*(\d+(?:\.\d+)?)\s*คะแนน/.exec(t)
      ?? /สอบวิชาคณิตศาสตร์\s*(\d+)\s*ครั้ง[^.]*?คะแนนเฉลี่ย\s*(\d+(?:\.\d+)?)\s*คะแนน/.exec(t);
    if (meanChange) {
      const unit = meanChange[3] ?? 'คะแนน';
      const later = /เฉลี่ย(?:ของทั้ง\s*)?(\d+)\s*คน(?:กลายเป็น|เพิ่มขึ้นเป็น|เป็น)\s*(\d+(?:\.\d+)?)/.exec(t)
        ?? /คะแนนเฉลี่ยทั้ง\s*(\d+)\s*ครั้งเป็น\s*(\d+(?:\.\d+)?)/.exec(t);
      const rows = [[`${meanChange[1]} คน/ครั้ง`, `${meanChange[2]} ${unit}`]];
      if (later) rows.push([`${later[1]} คน/ครั้ง`, `${later[2]} ${unit}`]);
      rows.push(['ค่าที่ถาม', '?']);
      return tablePayload('helpful', 'ตารางค่าเฉลี่ยก่อนและหลัง',
        `ค่าเฉลี่ยเดิมของ ${meanChange[1]} คน/ครั้งคือ ${meanChange[2]} ${unit}${later ? ` ค่าเฉลี่ยใหม่ของ ${later[1]} คน/ครั้งคือ ${later[2]} ${unit}` : ''} ค่าที่ถามคือ ?`,
        ['จำนวน', 'ค่าเฉลี่ย'], rows);
    }
    // Missing score from a stated mean: ค่าเฉลี่ยเท่ากับ 85 ... สามครั้งแรกได้ 80, 88 และ 82
    const meanFirst = /ค่าเฉลี่ยเท่ากับ\s*(\d+(?:\.\d+)?)\s*คะแนน[^.]*?ได้\s*(\d+(?:\s*,\s*\d+)+(?:\s*และ\s*\d+)?)\s*คะแนน/.exec(t);
    if (meanFirst) {
      const values = [...meanFirst[2].matchAll(/\d+/g)].map((m) => Number(m[0]));
      const pairs = values.map((v, i) => ({ label: `ครั้งที่ ${i + 1}`, value: v, unit: 'คะแนน' }));
      const chart = chartFromPairs('bar', 'แผนภูมิแท่งคะแนนสอบ', pairs);
      const data = chart.data as Record<string, unknown>;
      return {
        ...chart, category: 'helpful' as const,
        data: {
          ...data,
          bars: [...(data.bars as Array<Record<string, unknown>>),
            { label: 'ครั้งที่ถาม', value: 0, note: '?', isUnknown: true }],
          altText: `คะแนนที่กำหนดคือ ${values.join(', ')} คะแนน ค่าเฉลี่ยเท่ากับ ${meanFirst[1]} คะแนน คะแนนครั้งที่ถามคือ ?`,
          totalLabel: `ค่าเฉลี่ย ${meanFirst[1]} คะแนน`,
          note: `ค่าเฉลี่ย ${meanFirst[1]} คะแนน ครั้งที่ถาม = ?`,
        },
      };
    }
  }
  return null;
}

const COLOR_HEX: Record<string, string> = {
  แดง: '#DC2626', ฟ้า: '#38BDF8', น้ำเงิน: '#2563EB', เขียว: '#16A34A',
  เหลือง: '#EAB308', ขาว: '#E5E7EB', ดำ: '#111827', ชมพู: '#EC4899',
  ส้ม: '#F97316', ม่วง: '#7C3AED', เทา: '#6B7280', น้ำตาล: '#92400E',
};

/**
 * Probability / guarantee models: coloured balls or socks as a pictograph
 * (one icon = one given item), dice as a conditions table. The asked
 * probability / minimum number stays '?'; no outcome enumeration.
 */
function ruleProbabilityExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  const balls = [...t.matchAll(/(?:ลูกบอล|ลูกแก้ว|ถุงเท้า)?สี(แดง|ฟ้า|น้ำเงิน|เขียว|เหลือง|ขาว|ดำ|ชมพู|ส้ม|ม่วง|เทา|น้ำตาล)\s*(\d+)\s*(ลูก|ข้าง)/g)];
  const probContext = has(t, 'ความน่าจะเป็น', 'โอกาส', 'หยิบ', 'สุ่ม', 'รับประกัน', 'มั่นใจ');
  if (balls.length >= 2 && probContext) {
    const unit = balls[0][3];
    const bars = balls.map((m) => ({
      label: `สี${m[1]}`, value: Number(m[2]), color: COLOR_HEX[m[1]],
    }));
    const asked = /(?:ได้|หยิบได้|ไม่ได้|ไม่ใช่)สี(แดง|ฟ้า|น้ำเงิน|เขียว|เหลือง|ขาว|ดำ|ชมพู|ส้ม|ม่วง)/.exec(t);
    return make('chart_table', 'must', 'แผนภาพรูปภาพจำนวนในถุง',
      `ในถุงมี${balls.map((m) => `สี${m[1]} ${m[2]} ${unit}`).join(' ')}${asked ? ` ความน่าจะเป็นที่จะได้สี${asked[1]}คือ ?` : ' จำนวนที่ต้องหยิบอย่างน้อยที่สุดคือ ?'}`,
      {
        kind: 'pictograph', icon: 'circle', perIcon: 1, unit,
        bars, showValues: true,
        headers: ['สี', `จำนวน (${unit})`],
        rows: bars.map((b) => [b.label, String(b.value)]),
        note: asked ? `ความน่าจะเป็น = ?` : 'หยิบอย่างน้อยที่สุด = ?',
      });
  }

  // Guarantee with colours named but no counts (socks in a drawer)
  const sockColors = /ถุงเท้าสี(แดง|ดำ|ขาว|น้ำเงิน|เขียว)(?:\s*,\s*สี?(แดง|ดำ|ขาว|น้ำเงิน|เขียว))?(?:\s*และสี(แดง|ดำ|ขาว|น้ำเงิน|เขียว))?/.exec(t);
  if (sockColors && has(t, 'รับประกัน', 'อย่างน้อย')) {
    const colors = [sockColors[1], sockColors[2], sockColors[3]].filter(Boolean) as string[];
    if (colors.length >= 2) {
      return tablePayload('helpful', 'ตารางสีถุงเท้าในลิ้นชัก',
        `ในลิ้นชักมีถุงเท้าสี${colors.join(' สี')}ปนกันอยู่ หยิบโดยไม่มองอย่างน้อย ? ข้างจึงรับประกันได้ว่ามีถุงเท้าสีเดียวกันอย่างน้อยหนึ่งคู่`,
        ['สีถุงเท้า', 'จำนวน'],
        [...colors.map((c) => [`สี${c}`, 'หลายคู่']), ['หยิบอย่างน้อยที่สุด', '? ข้าง']]);
    }
  }

  // Dice probability: conditions table, no outcome grid (that is the solution)
  const dice = /ทอดลูกเต๋า(หนึ่งลูก|สองลูก|1\s*ลูก|2\s*ลูก)/.exec(t);
  if (dice && t.includes('ความน่าจะเป็น')) {
    const condition = /ความน่าจะเป็นที่(.+?)(?:เท่ากับ|เป็นเท่าใด|คือข้อใด|$)/.exec(t);
    return tablePayload('helpful', 'ตารางเงื่อนไขการทอดลูกเต๋า',
      `ทอดลูกเต๋า${dice[1]}หนึ่งครั้ง${condition ? ` เงื่อนไขที่ถามคือ${condition[1].trim()}` : ''} ความน่าจะเป็นคือ ?`,
      ['รายการ', 'ที่กำหนด'],
      [['จำนวนลูกเต๋า', dice[1]], ['เงื่อนไขที่ถาม', condition ? condition[1].trim() : '?'], ['ความน่าจะเป็น', '?']]);
  }

  // Coin-flip probability if present in the bank phrasing
  const coin = /โยนเหรียญ\s*(\d+|หนึ่ง|สอง)\s*(?:เหรียญ|ครั้ง)/.exec(t);
  if (coin && t.includes('ความน่าจะเป็น')) {
    const condition = /ความน่าจะเป็นที่(.+?)(?:เท่ากับ|เป็นเท่าใด|คือข้อใด|$)/.exec(t);
    return tablePayload('helpful', 'ตารางเงื่อนไขการโยนเหรียญ',
      `โยนเหรียญ${condition ? ` เงื่อนไขที่ถามคือ${condition[1].trim()}` : ''} ความน่าจะเป็นคือ ?`,
      ['รายการ', 'ที่กำหนด'],
      [['การโยนเหรียญ', coin[0]], ['เงื่อนไขที่ถาม', condition ? condition[1].trim() : '?'], ['ความน่าจะเป็น', '?']]);
  }
  return null;
}

/**
 * Two-set (and one three-set) Venn data as a table: total, each group,
 * overlap / neither exactly as given, asked region '?'. The renderer has
 * no Venn shape, so a faithful table replaces the old composite payload.
 */
function ruleVennExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Three sets with pairwise overlaps given
  const three = /เด็ก\s*(\d+)\s*คน:\s*ชอบ([ก-๙]{2,16})\s*(\d+)\s*คน\s*ชอบ([ก-๙]{2,16})\s*(\d+)\s*คน\s*ชอบ([ก-๙]{2,16})\s*(\d+)\s*คน\s*มี\s*(\d+)\s*คนชอบทั้ง([ก-๙]{2,16})และ([ก-๙]{2,16})\s*(\d+)\s*คนชอบทั้ง([ก-๙]{2,16})และ([ก-๙]{2,16})\s*(\d+)\s*คนชอบทั้ง([ก-๙]{2,16})และ([ก-๙]{2,16})\s*และมี\s*(\d+)\s*คนชอบครบทั้ง\s*3\s*ชนิด/.exec(t);
  if (three) {
    const rows = [
      ['ทั้งหมด', `${three[1]} คน`],
      [`ชอบ${three[2]}`, `${three[3]} คน`],
      [`ชอบ${three[4]}`, `${three[5]} คน`],
      [`ชอบ${three[6]}`, `${three[7]} คน`],
      [`ชอบทั้ง${three[9]}และ${three[10]}`, `${three[8]} คน`],
      [`ชอบทั้ง${three[12]}และ${three[13]}`, `${three[11]} คน`],
      [`ชอบทั้ง${three[15]}และ${three[16]}`, `${three[14]} คน`],
      ['ชอบครบทั้ง 3 ชนิด', `${three[17]} คน`],
      ['ไม่ชอบทั้ง 3 ชนิดเลย', '? คน'],
    ];
    return tablePayload('must', 'ตารางข้อมูลสามกลุ่ม',
      `เด็กทั้งหมด ${three[1]} คน ชอบ${three[2]} ${three[3]} คน ชอบ${three[4]} ${three[5]} คน ชอบ${three[6]} ${three[7]} คน ชอบครบทั้ง 3 ชนิด ${three[17]} คน ไม่ชอบทั้ง 3 ชนิดเลยคือ ? คน`,
      ['กลุ่ม', 'จำนวน'], rows);
  }

  const totalM = /(?:นักเรียน|ห้อง[^ ]*มีนักเรียน|กลุ่มหนึ่งมี|มีนักเรียน|นักเรียนห้องหนึ่งมี)\s*(\d+)\s*คน/.exec(t)
    ?? /มีนักเรียน\s*(\d+)\s*คน/.exec(t)
    ?? /นักเรียน\s*(\d+)\s*คน/.exec(t);
  if (!totalM) return null;

  interface Group { label: string; count: string }
  const groups: Group[] = [];
  const addGroup = (label: string, count: string) => {
    const clean = cleanLabel(label).replace(/^(ชมรม|วิชา)/, (m) => m);
    // 'เรียน' inside 'นักเรียนกลุ่มหนึ่งมี 30 คน' must not become a group.
    if (/มี$|หนึ่ง|กลุ่ม|ห้อง/.test(clean)) return;
    if (clean.length >= 2 && clean.length <= 24 && !groups.some((g) => g.label === clean)) {
      groups.push({ label: clean, count });
    }
  };
  // ชอบคณิต 24 คน / สมัครชมรมหุ่นยนต์ 22 คน / เข้าชมรมดนตรี 32 คน
  for (const m of t.matchAll(/(?:ชอบ|สมัคร|เข้าชมรม|เรียน|เล่น|อ่าน|พูด|เคยไป|ว่ายน้ำเป็น|ขี่จักรยานเป็น)([ก-๙]{2,24}?)\s*(\d+)\s*คน/g)) {
    addGroup(m[1], m[2]);
  }
  // มี 22 คนเล่นฟุตบอล / มี 20 คนเรียนเปียโน / ผู้เล่นเปียโนได้ 12 คน
  for (const m of t.matchAll(/มี\s*(\d+)\s*คน(เล่น|เรียน|อ่าน|พูด|ชอบ|เคยไป)([ก-๙]{2,24}?)(?=\s*(?:มี|และ|นักเรียน|$))/g)) {
    addGroup(m[3], m[1]);
  }
  for (const m of t.matchAll(/ผู้เล่น([ก-๙]{2,16})ได้\s*(\d+)\s*คน/g)) addGroup(m[1], m[2]);
  for (const m of t.matchAll(/เล่น([ก-๙]{2,16})ได้\s*(\d+)\s*คน/g)) addGroup(m[1], m[2]);
  // ว่ายน้ำเป็น 34 คน style already covered; มีสัตว์เลี้ยง 47 คน / มีต้นไม้ 42 คน
  for (const m of t.matchAll(/มี(สัตว์เลี้ยง|ต้นไม้ที่บ้าน|ต้นไม้)\s*(\d+)\s*คน/g)) addGroup(m[1], m[2]);
  // เรียนพิเศษวันเสาร์ 52 คน
  for (const m of t.matchAll(/(เรียนพิเศษวัน(?:เสาร์|อาทิตย์|จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์))\s*(\d+)\s*คน/g)) {
    addGroup(m[1], m[2]);
  }
  if (groups.length < 2) return null;
  const [g1, g2] = groups.slice(0, 2);

  const overlap = /มี\s*(\d+)\s*คนทำทั้งสองอย่าง/.exec(t)
    ?? /(\d+)\s*คนทำทั้งสองอย่าง/.exec(t);
  const neither = /มี\s*(\d+)\s*คนไม่(?:ชอบ|สมัคร|เข้า)[^.]*?ทั้งสอง/.exec(t)
    ?? /และมี\s*(\d+)\s*คนที่ไม่/.exec(t);
  const atLeastOne = has(t, 'อย่างน้อย 1', 'อย่างน้อยหนึ่ง');
  const neitherRelation = /จำนวนคนที่ไม่เข้าชมรมใดเลยเป็น\s*(\d+)\s*เท่าของคนที่เข้าทั้งสองชมรม/.exec(t);
  if (!overlap && !neither && !atLeastOne && !neitherRelation
    && !has(t, 'ทั้งสอง', 'เพียงอย่างเดียว', 'ไม่ทำทั้งสอง', 'ไม่เข้ากลุ่ม')) return null;

  const rows: string[][] = [
    ['ทั้งหมด', `${totalM[1]} คน`],
    [g1.label, `${g1.count} คน`],
    [g2.label, `${g2.count} คน`],
    ['ทั้งสองอย่าง', overlap ? `${overlap[1]} คน` : '? คน'],
  ];
  if (neither) rows.push(['ไม่เข้ากลุ่มใดเลย', `${neither[1]} คน`]);
  else if (neitherRelation) rows.push(['ไม่เข้าชมรมใดเลย', `${neitherRelation[1]} เท่าของคนที่เข้าทั้งสองชมรม`]);
  else if (atLeastOne) rows.push(['เข้าอย่างน้อย 1 กลุ่ม', 'ทุกคน']);
  else rows.push(['ไม่เข้ากลุ่มใดเลย', '? คน']);

  return tablePayload('must', 'ตารางข้อมูลสองกลุ่ม',
    `นักเรียนทั้งหมด ${totalM[1]} คน ${g1.label} ${g1.count} คน ${g2.label} ${g2.count} คน${overlap ? ` ทำทั้งสองอย่าง ${overlap[1]} คน` : ''}${neither ? ` ไม่เข้ากลุ่มใดเลย ${neither[1]} คน` : ''} ค่าที่ถามคือ ? คน`,
    ['กลุ่ม', 'จำนวน'], rows,
    { kind: 'table', venn: true, overlapLabel: overlap ? `${overlap[1]} คน` : '?' });
}

/**
 * Fraction models the original rule missed: two-step fraction-of-whole
 * chains (bars labelled with each given fraction, never combined),
 * length/quantity segments, dividing a quantity into fraction-sized
 * parts, number-line midpoints, and a data table of fraction distances.
 */
function ruleFractionExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Half then a fraction of the remainder, remainder count given
  const halfChain = /ขายไปครึ่งหนึ่ง[^.]*?ขายไปอีก\s*(\d+\/\d+)\s*ของที่เหลือ[^.]*?เหลือ[^0-9]*?(\d+)\s*ผล/.exec(t);
  if (halfChain) {
    return barsPayload('helpful', 'บาร์โมเดลเศษส่วนของที่เหลือ',
      `บาร์โมเดลช่วงเช้าขายไปครึ่งหนึ่งของที่มี ช่วงบ่ายขายไปอีก ${halfChain[1]} ของที่เหลือ ตอนเย็นเหลือ ${halfChain[2]} ผล เดิมมีทั้งหมด ? ผล`,
      [
        { label: 'เดิมทั้งหมด', note: '? ผล', isUnknown: true },
        { label: 'ขายช่วงเช้า', note: 'ครึ่งหนึ่ง' },
        { label: 'ขายช่วงบ่าย', note: `${halfChain[1]} ของที่เหลือ` },
        { label: 'เหลือตอนเย็น', note: `${halfChain[2]} ผล` },
      ], 'เดิมทั้งหมด = ? ผล');
  }

  // Midpoint on a number line: กึ่งกลางระหว่าง 5/6 กับ 1 / 2.4 กับ 3.0
  const midpoint = /กึ่งกลางระหว่าง\s*(\d+\/\d+|\d+(?:\.\d+)?)\s*กับ\s*(\d+\/\d+|\d+(?:\.\d+)?)/.exec(t);
  if (midpoint && t.includes('เส้นจำนวน')) {
    return make('fraction_number_line', 'must', 'จุดกึ่งกลางบนเส้นจำนวน',
      `จุดบนเส้นจำนวนอยู่กึ่งกลางระหว่าง ${midpoint[1]} กับ ${midpoint[2]} พอดี จุดนั้นแทนจำนวน ?`,
      {
        kind: 'number_line', start: midpoint[1], end: midpoint[2],
        divisions: 2, highlightStep: 1, markerLabel: '?',
      });
  }

  // Fraction distances data table: กิตติ 7/4 กม., นาวิน 11/6 กม., ...
  const fracData = [...t.matchAll(/([ก-๙]{2,16})\s+(\d+\/\d+)\s*(กม\.|กิโลเมตร|เมตร)/g)];
  if (fracData.length >= 3) {
    return tablePayload('must', 'ตารางระยะทางที่กำหนด',
      `ระยะทางที่กำหนดคือ ${fracData.map((m) => `${m[1]} ${m[2]} ${m[3]}`).join(', ')} ผู้ที่วิ่งได้ระยะทางมากที่สุดคือ ?`,
      ['ชื่อ', 'ระยะทาง'], fracData.map((m) => [m[1], `${m[2]} ${m[3]}`]));
  }

  // Fraction of an unknown whole equals a given value: 3/5 ของจำนวนหนึ่งเท่ากับ 24
  const fracEquals = /(\d+)\s*\/\s*(\d+)\s*ของจำนวนหนึ่งเท่ากับ\s*(\d[\d,]*)/.exec(t);
  if (fracEquals) {
    const n = Number(fracEquals[1]);
    const d = Number(fracEquals[2]);
    if (d >= 2 && d <= 16 && n < d) {
      return make('fraction_number_line', 'helpful', 'แถบเศษส่วนของจำนวนหนึ่ง',
        `แถบแทนจำนวนหนึ่ง แบ่งเป็น ${d} ส่วนเท่าๆ กัน ส่วนที่ระบายสีคือ ${n}/${d} ของจำนวนนั้น ซึ่งเท่ากับ ${fracEquals[3]} จำนวนนั้นคือ ?`,
        {
          kind: 'fraction_bar', divisions: d, shaded: n, numerator: n, denominator: d,
          label: `${n}/${d} = ${fracEquals[3]}`, markerLabel: '?', start: '0', end: '1',
          note: 'จำนวนทั้งหมด = ?',
        });
    }
  }

  // Two-step fraction-of-whole chain (each given fraction labelled on its
  // own bar; fractions are never combined into a common denominator).
  const chainFracs = [...t.matchAll(/(\d+)\s*\/\s*(\d+)\s*ของ(ทั้งหมด|ที่เหลือ|เงินที่มีเดิม|เงินที่มี|เล่ม|ส้มทั้งหมด|เงาะที่เหลือ|พื้นที่|ความยาวเดิม|เงินทั้งหมด|ส้มที่เหลือ)/g)];
  if (chainFracs.length >= 2 && has(t, 'เหลือ', 'ทั้งหมด', 'เดิม')) {
    const total = valAfter(t, ['มีเงินจำนวน', 'เงินจำนวน', 'เก็บเงาะได้', 'เก็บมะม่วงได้', 'มีหนังสือเล่มหนึ่งมี', 'หนังสือเล่มหนึ่งมี', 'ยาว'], 20);
    const remainder = /เหลือ[^0-9]{0,24}?(\d[\d,]*)\s*(บาท|กิโลกรัม|ผล|หน้า|ไร่|เซนติเมตร|เมตร)/.exec(t)
      ?? /ที่เหลืออีก\s*(\d[\d,]*)\s*(ไร่|บาท|ผล|หน้า)/.exec(t);
    const bars = [
      { label: 'ทั้งหมด', note: total && total.unit ? total.label : '?', isUnknown: !(total && total.unit) },
      ...chainFracs.slice(0, 3).map((m, i) => ({
        label: `ส่วนที่ ${i + 1}`, note: `${m[1]}/${m[2]} ของ${m[3]}`,
      })),
      { label: 'ส่วนที่เหลือ', note: remainder ? `${remainder[1]} ${remainder[2]}` : '?', isUnknown: !remainder },
    ];
    return barsPayload('helpful', 'บาร์โมเดลเศษส่วนของจำนวนทั้งหมด',
      `บาร์โมเดลจำนวนทั้งหมด${total && total.unit ? ` ${total.label}` : ''} ${chainFracs.map((m) => `ส่วนหนึ่งคือ ${m[1]}/${m[2]} ของ${m[3]}`).join(' ')}${remainder ? ` ส่วนที่เหลือคือ ${remainder[1]} ${remainder[2]}` : ''} ค่าที่ถามคือ ?`,
      bars, 'ค่าที่ถาม = ?');
  }

  // Dividing a quantity into fraction-sized parts / cutting segments.
  const amounts = [...t.matchAll(new RegExp(`(${AMOUNT})\\s*(เมตร|ลิตร|กิโลกรัม|เซนติเมตร|ถาด)`, 'g'))]
    .map((m) => ({ raw: m[1], value: parseAmount(m[1]), unit: m[2], label: `${m[1]} ${m[2]}` }))
    .filter((a) => Number.isFinite(a.value) && a.value > 0);
  const hasFraction = /\d+\s+\d+\/\d+|\d+\/\d+/.test(t);
  if (hasFraction && amounts.length >= 2 && has(t, 'เหลือ', 'ตัด', 'แบ่ง', 'ต่อกัน', 'สั้นกว่า', 'ยาวกว่า', 'ตัก')) {
    const unit = amounts[0].unit;
    const sameUnit = amounts.filter((a) => a.unit === unit).slice(0, 4);
    if (sameUnit.length >= 2) {
      const divide = has(t, 'ท่อนละ', 'ขวดละ', 'ถุงละ', 'ผืนละ') || /แบ่ง[^.]*?(?:ท่อน|ขวด|ถุง)/.test(t);
      const labels = divide
        ? ['ทั้งหมด', 'แต่ละส่วน']
        : sameUnit.map((_, i) => (i === 0 ? 'จำนวนแรก' : `ส่วนที่ ${i}`));
      const segments = sameUnit.map((a, i) => ({
        label: labels[i] ?? `ส่วนที่ ${i + 1}`, length: a.value, lengthLabel: a.label,
      }));
      return segmentsPayload('helpful', 'แผนภาพส่วนของจำนวนที่กำหนด',
        `จำนวนที่กำหนดคือ ${sameUnit.map((a) => a.label).join(', ')} ${divide ? 'จำนวนส่วนที่แบ่งได้คือ ?' : 'ค่าที่ถามคือ ?'}`,
        segments, divide ? 'จำนวนส่วน = ?' : 'ค่าที่ถาม = ?');
    }
  }

  // Single-fraction conversion model (denominator small enough to draw):
  // เศษส่วน 9/20 คิดเป็นกี่เปอร์เซ็นต์ / 7/8 เขียนเป็นทศนิยม
  const convert = /เศษส่วน\s*(\d+)\s*\/\s*(\d+)\s*(?:เขียนเป็น|คิดเป็น|เขียนในรูป)(ทศนิยม|ร้อยละ|เปอร์เซ็นต์)/.exec(t);
  if (convert) {
    const n = Number(convert[1]);
    const d = Number(convert[2]);
    if (d >= 2 && d <= 20 && n < d) {
      return make('fraction_number_line', 'helpful', 'แถบเศษส่วน',
        `แถบแบ่งเป็น ${d} ส่วนเท่าๆ กัน ระบายสี ${n} ส่วน คิดเป็นเศษส่วน ${n}/${d} เขียนเป็น${convert[3]}ได้ ?`,
        {
          kind: 'fraction_bar', divisions: d, shaded: n, numerator: n, denominator: d,
          label: `${n}/${d} = ?`, markerLabel: '?', start: '0', end: '1',
        });
    }
  }
  return null;
}

/**
 * Percent models missed by the original rule: ร้อยละ wording, percent of
 * a stated quantity, part/whole percent asked, two successive percent
 * changes, discount-then-profit reverse cost, mixtures/dilution, and
 * simple interest. Bars carry given percents/amounts only.
 */
function rulePercentExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (has(t, 'แผนภูมิรูปวงกลม', 'แผนภูมิวงกลม')) return null;
  const pcts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|เปอร์เซ็นต์)/g)].map((m) => Number(m[1]));
  const roiLa = [...t.matchAll(/ร้อยละ\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  const allPcts = pcts.length ? pcts : roiLa;
  if (!allPcts.length) {
    // Part/whole percent asked with no percent stated: 64 คนจาก 80 คน
    const partWhole = /(\d[\d,]*)\s*(คน|เล่ม|ชิ้น)?\s*จาก\s*(?:นักเรียนทั้งหมด|หนังสือทั้งหมด|ผู้เข้าชมทั้งหมด|ต้นไม้ทั้งหมด)?\s*(\d[\d,]*)/.exec(t)
      ?? /ทั้งหมด\s*(\d[\d,]*)\s*คน[^.]*?(\d[\d,]*)\s*คน\s*คิดเป็นร้อยละ/.exec(t);
    if (partWhole && has(t, 'ร้อยละ', 'เปอร์เซ็นต์')) {
      const reversed = /ทั้งหมด/.test(partWhole[0]) && partWhole[0].indexOf('ทั้งหมด') < 6;
      const part = reversed ? partWhole[2] : partWhole[1];
      const whole = reversed ? partWhole[1] : partWhole[3];
      if (part && whole) {
        return barsPayload('helpful', 'บาร์โมเดลร้อยละของส่วนย่อย',
          `บาร์โมเดลจำนวนทั้งหมด ${whole} ส่วนย่อยคือ ${part} คิดเป็นร้อยละ ?`,
          [
            { label: 'ทั้งหมด', note: whole },
            { label: 'ส่วนย่อย', note: part },
            { label: 'ร้อยละ', note: '?%', isUnknown: true },
          ], 'ร้อยละ = ?');
      }
    }
    const increase = /(?:เพิ่มจาก|มีสมาชิก)\s*(\d[\d,]*)\s*คน[^.]*?(?:เป็น|เพิ่มขึ้นเป็น)\s*(\d[\d,]*)\s*คน/.exec(t)
      ?? /ชมรมเพิ่มจาก\s*(\d[\d,]*)\s*คน\s*เป็น\s*(\d[\d,]*)\s*คน/.exec(t);
    if (increase && has(t, 'ร้อยละ', 'เปอร์เซ็นต์')) {
      return barsPayload('helpful', 'บาร์โมเดลร้อยละที่เพิ่มขึ้น',
        `บาร์โมเดลจำนวนเดิม ${increase[1]} คน จำนวนใหม่ ${increase[2]} คน เพิ่มขึ้นคิดเป็นร้อยละ ?`,
        [
          { label: 'จำนวนเดิม', note: `${increase[1]} คน` },
          { label: 'จำนวนใหม่', note: `${increase[2]} คน` },
          { label: 'เพิ่มขึ้น', note: '?%', isUnknown: true },
        ], 'เพิ่มขึ้นร้อยละ = ?');
    }
    const buySell = /ซื้อ[^0-9]{0,24}?(\d[\d,]*)\s*บาท\s*ขายไป\s*(\d[\d,]*)\s*บาท/.exec(t);
    if (buySell && has(t, 'กำไรร้อยละ', 'กำไรกี่เปอร์เซ็นต์', 'ร้อยละเท่าไร')) {
      return barsPayload('helpful', 'บาร์โมเดลร้อยละกำไร',
        `บาร์โมเดลราคาทุน ${buySell[1]} บาท ราคาขาย ${buySell[2]} บาท กำไรคิดเป็นร้อยละ ? ของราคาทุน`,
        [
          { label: 'ราคาทุน', note: `${buySell[1]} บาท` },
          { label: 'ราคาขาย', note: `${buySell[2]} บาท` },
          { label: 'กำไร', note: '?%', isUnknown: true },
        ], 'กำไรร้อยละ = ?');
    }
    const isPercentOf = /(\d[\d,]*)\s*เป็นร้อยละเท่าไรของ\s*(\d[\d,]*)/.exec(t);
    if (isPercentOf) {
      return barsPayload('helpful', 'บาร์โมเดลร้อยละ',
        `บาร์โมเดลจำนวนทั้งหมด ${isPercentOf[2]} ส่วนย่อยคือ ${isPercentOf[1]} เป็นร้อยละ ? ของจำนวนทั้งหมด`,
        [
          { label: 'ทั้งหมด', note: isPercentOf[2] },
          { label: 'ส่วนย่อย', note: isPercentOf[1] },
          { label: 'ร้อยละ', note: '?%', isUnknown: true },
        ], 'ร้อยละ = ?');
    }
    return null;
  }

  // Mixture of two solutions / dilution to a target concentration
  const mixParts = [...t.matchAll(/(\d[\d,]*)\s*(มิลลิลิตร|มล\.|กรัม)[^.]*?เข้มข้น\s*(\d+(?:\.\d+)?)\s*%/g)];
  const mixParts2 = [...t.matchAll(/เข้มข้น\s*(\d+(?:\.\d+)?)\s*%\s*(?:จำนวน|ปริมาตร)?\s*(\d[\d,]*)\s*(กรัม|มล\.|มิลลิลิตร)/g)];
  if (mixParts.length >= 2 || mixParts2.length >= 1 && has(t, 'เติม', 'ผสม')) {
    const parts = mixParts.length >= 2
      ? mixParts.map((m) => ({ amount: `${m[1]} ${m[2]}`, pct: m[3] }))
      : mixParts2.map((m) => ({ amount: `${m[2]} ${m[3]}`, pct: m[1] }));
    const add = /เติม(น้ำเปล่า|น้ำตาลบริสุทธิ์|น้ำ)[^.]*?(?:อีก\s*(\d[\d,]*)\s*(กรัม|มิลลิลิตร))?/.exec(t);
    const target = /(?:เหลือ|เป็น|ได้[^.]*?เข้มข้น)\s*(\d+(?:\.\d+)?)\s*%/.exec(t.slice(t.lastIndexOf('%') - 30));
    const bars: Array<{ label: string; note: string; isUnknown?: boolean }> = parts.map((p, i) => ({
      label: `สารละลายที่ ${i + 1}`, note: `${p.amount} เข้มข้น ${p.pct}%`,
    }));
    if (add) bars.push({ label: `เติม${add[1]}`, note: add[2] ? `${add[2]} ${add[3]}` : '?', isUnknown: !add[2] });
    bars.push({ label: 'ความเข้มข้นสุดท้าย', note: target && parts.length < 2 ? `${target[1]}%` : '?%', isUnknown: parts.length >= 2 });
    return barsPayload('helpful', 'บาร์โมเดลการผสมสารละลาย',
      `บาร์โมเดล${parts.map((p, i) => `สารละลายที่ ${i + 1} จำนวน ${p.amount} เข้มข้น ${p.pct}%`).join(' ')}${add ? ` เติม${add[1]}${add[2] ? ` ${add[2]} ${add[3]}` : ''}` : ''} ค่าที่ถามคือ ?`,
      bars, 'ค่าที่ถาม = ?');
  }

  // Simple interest: principal, rate per year, years
  const interest = /(?:ฝากเงิน|กู้เงิน|ฝาก)[^.]*?(\d[\d,]*)\s*บาท[^.]*?(?:ดอกเบี้ย(?:อย่างง่าย)?\s*)?(?:ร้อยละ|อัตรา(?:ดอกเบี้ย)?\s*ร้อยละ)?\s*(\d+(?:\.\d+)?)\s*(?:%|เปอร์เซ็นต์)?\s*ต่อปี/.exec(t)
    ?? /ฝากเงิน[^.]*?(\d[\d,]*)\s*บาท[^.]*?ดอกเบี้ย\s*(\d+(?:\.\d+)?)%\s*ต่อปี/.exec(t);
  if (interest && has(t, 'ดอกเบี้ย')) {
    const years = /(?:เป็นเวลา|ครบ|เมื่อครบ)\s*(\d+)\s*ปี(?:\s*(\d+)\s*เดือน)?/.exec(t)
      ?? /(\d+)\s*ปีเต็ม/.exec(t);
    const yearLabel = years ? `${years[1]} ปี${years[2] ? ` ${years[2]} เดือน` : ''}` : '1 ปี';
    return barsPayload('helpful', 'บาร์โมเดลดอกเบี้ยอย่างง่าย',
      `บาร์โมเดลเงินต้น ${interest[1]} บาท อัตราดอกเบี้ยร้อยละ ${interest[2]} ต่อปี เป็นเวลา ${yearLabel} ค่าที่ถามคือ ?`,
      [
        { label: 'เงินต้น', note: `${interest[1]} บาท` },
        { label: 'อัตราดอกเบี้ย', note: `ร้อยละ ${interest[2]} ต่อปี` },
        { label: 'เวลา', note: yearLabel },
        { label: 'ค่าที่ถาม', note: '?', isUnknown: true },
      ], 'ค่าที่ถาม = ?');
  }

  // Two successive percent changes / set price then discount
  if (allPcts.length >= 2 && has(t, 'ปรับราคา', 'ลดราคา', 'ตั้งราคา', 'กำไร')) {
    const price = /ราคา\s*(\d[\d,]*)\s*บาท/.exec(t) ?? /ทุน\s*(\d[\d,]*)\s*บาท/.exec(t)
      ?? /ติด(?:ป้าย)?ราคา[^0-9]{0,16}?(\d[\d,]*)\s*บาท/.exec(t);
    const changes = [...t.matchAll(/(ปรับราคาขึ้น|ลดราคาลง|ลดราคา|ลดจากราคาที่ลดแล้วอีก|กำไร|ลดให้ลูกค้า|ลด)\s*(?:ให้ได้กำไร\s*)?(\d+(?:\.\d+)?)\s*%/g)];
    if (changes.length >= 2) {
      const bars = [
        { label: price ? 'ราคาเริ่มต้น' : 'ราคาเดิม', note: price ? `${price[1]} บาท` : '?', isUnknown: !price },
        ...changes.slice(0, 3).map((m, i) => ({
          label: `ขั้นที่ ${i + 1}`, note: `${m[1]} ${m[2]}%`, isUnknown: true,
        })),
        { label: 'ค่าที่ถาม', note: '?', isUnknown: true },
      ];
      return barsPayload('helpful', 'บาร์โมเดลร้อยละสองขั้น',
        `บาร์โมเดล${price ? `ราคาเริ่มต้น ${price[1]} บาท ` : ''}${changes.map((m) => `${m[1]} ${m[2]}%`).join(' แล้ว')} ค่าที่ถามคือ ?`,
        bars, 'ค่าที่ถาม = ?');
    }
    // Discount then still profit, cost asked: ลดราคา 20% แต่ยังได้กำไร 20%
    const discountProfit = /ลดราคา[^0-9]*?(\d+(?:\.\d+)?)%[^.]*?กำไร\s*(\d+(?:\.\d+)?)%/.exec(t);
    if (discountProfit && price) {
      return barsPayload('helpful', 'บาร์โมเดลส่วนลดและกำไร',
        `บาร์โมเดลราคาติดป้าย ${price[1]} บาท ลดราคาให้ลูกค้า ${discountProfit[1]}% แต่ยังได้กำไร ${discountProfit[2]}% จากราคาทุน ราคาทุนคือ ?`,
        [
          { label: 'ราคาติดป้าย', note: `${price[1]} บาท` },
          { label: 'ส่วนลด', note: `${discountProfit[1]}%`, isUnknown: true },
          { label: 'กำไรจากทุน', note: `${discountProfit[2]}%`, isUnknown: true },
          { label: 'ราคาทุน', note: '?', isUnknown: true },
        ], 'ราคาทุน = ?');
    }
  }

  // Chicken/duck percent of total with target percent after adding ducks
  const farm = /รวมกัน\s*(\d[\d,]*)\s*ตัว[^.]*?เป็นไก่\s*(\d+(?:\.\d+)?)%[^.]*?สัดส่วนของไก่ลดลงเหลือ\s*(\d+(?:\.\d+)?)%/.exec(t);
  if (farm) {
    return barsPayload('helpful', 'บาร์โมเดลสัดส่วนสัตว์ในฟาร์ม',
      `บาร์โมเดลไก่และเป็ดรวมกัน ${farm[1]} ตัว เป็นไก่ ${farm[2]}% ต้องซื้อเป็ดมาเพิ่มอีก ? ตัวจึงจะทำให้สัดส่วนของไก่ลดลงเหลือ ${farm[3]}% ของสัตว์ทั้งหมด`,
      [
        { label: 'สัตว์ทั้งหมดเดิม', note: `${farm[1]} ตัว` },
        { label: 'ไก่', note: `${farm[2]}%` },
        { label: 'เป็ดที่ซื้อเพิ่ม', note: '? ตัว', isUnknown: true },
        { label: 'สัดส่วนไก่ใหม่', note: `${farm[3]}%` },
      ], 'เป็ดที่ซื้อเพิ่ม = ? ตัว');
  }

  if (allPcts.length !== 1) return null;
  const p = allPcts[0];
  if (p <= 0 || p >= 100) return null;

  // Percent of a stated quantity: 25% ของนักเรียน 240 คน / ร้อยละ 35 ของ 400
  const ofQty = new RegExp(String.raw`(?:${p}\s*(?:%|เปอร์เซ็นต์)|ร้อยละ\s*${p})\s*ของ(?:นักเรียน|หนังสือ|ผู้เข้าชม|เงิน|จำนวน)?\s*(\d[\d,]*)\s*(คน|เล่ม|บาท|ชิ้น)?`).exec(t);
  if (ofQty) {
    return make('bar_model', 'helpful', 'แถบร้อยละของจำนวนทั้งหมด',
      `แถบแทนจำนวนทั้งหมด ${ofQty[1]}${ofQty[2] ? ` ${ofQty[2]}` : ''} ส่วนที่ระบายสีคือ ${p}% ของทั้งหมด ค่าที่ถามคือ ?`,
      {
        kind: 'percent_bar', percent: p, label: `${p}% ของ ${ofQty[1]}${ofQty[2] ? ` ${ofQty[2]}` : ''} = ?`,
        bars: [
          { label: 'ทั้งหมด', units: 100, valuePercent: 100, note: `${ofQty[1]}${ofQty[2] ? ` ${ofQty[2]}` : ''}` },
          { label: 'ส่วนที่กล่าวถึง', units: p, valuePercent: p, note: `${p}%` },
        ],
        totalLabel: 'ค่าที่ถาม = ?',
      });
  }

  // Part is p% of whole, whole asked: รถรับส่ง 135 คน คิดเป็น 30% ของทั้งโรงเรียน
  const partIsPct = /(\d[\d,]*)\s*(คน|บาท|เล่ม|ชิ้น)[^.]*?คิดเป็น\s*(\d+(?:\.\d+)?)%/.exec(t);
  if (partIsPct && Number(partIsPct[3]) === p) {
    return barsPayload('helpful', 'บาร์โมเดลร้อยละ',
      `บาร์โมเดลส่วนย่อยคือ ${partIsPct[1]} ${partIsPct[2]} คิดเป็น ${p}% ของจำนวนทั้งหมด จำนวนทั้งหมดคือ ?`,
      [
        { label: 'ทั้งหมด', note: '?', isUnknown: true },
        { label: 'ส่วนย่อย', note: `${partIsPct[1]} ${partIsPct[2]} (${p}%)` },
      ], 'จำนวนทั้งหมด = ?');
  }

  // Profit percent on a stated cost, selling price asked (ตั้งราคาให้ได้กำไร)
  const cost = /(?:ซื้อ[^.]*?คู่ละ|ราคาทุน|ทุน|ซื้อ[^.]*?ตัวละ|ซื้อมา[^.]*?ราคา)\s*(\d[\d,]*)\s*บาท/.exec(t)
    ?? /ซื้อ[^.]*?มา(?:คู่ละ|ตัวละ)?\s*(\d[\d,]*)\s*บาท/.exec(t);
  if (cost && has(t, 'กำไร')) {
    return barsPayload('helpful', 'บาร์โมเดลร้อยละกำไร',
      `บาร์โมเดลต้นทุน ${cost[1]} บาท ต้องการกำไร ${p}% ของต้นทุน ราคาขายคือ ?`,
      [
        { label: 'ต้นทุน', note: `${cost[1]} บาท` },
        { label: 'กำไร', note: `${p}%` },
        { label: 'ราคาขาย', note: '?', isUnknown: true },
      ], 'ราคาขาย = ?');
  }

  // Price change reverse: ปรับราคาขึ้น 15% แล้วขายในราคา 920 บาท ราคาเดิม?
  const reverse = /(ปรับราคาขึ้น|ลดราคา)\s*(\d+(?:\.\d+)?)%[^.]*?ราคา\s*(\d[\d,]*)\s*บาท/.exec(t);
  if (reverse && Number(reverse[2]) === p) {
    return barsPayload('helpful', 'บาร์โมเดลร้อยละหาราคาเดิม',
      `บาร์โมเดลสินค้า${reverse[1]} ${p}% แล้วขายในราคา ${reverse[3]} บาท ราคาเดิมคือ ?`,
      [
        { label: 'ราคาเดิม', note: '?', isUnknown: true },
        { label: reverse[1], note: `${p}%` },
        { label: 'ราคาขาย', note: `${reverse[3]} บาท` },
      ], 'ราคาเดิม = ?');
  }

  return null;
}

/**
 * Ratio forms missed originally: chained ratios tabulated separately
 * (never combined), simplify-ratio with large parts, ratio after adding
 * to one side, and ratio change with one side fixed (ต่อ wording).
 */
function ruleRatioExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Chained age ratios with ต่อ wording and one real age given
  const ageChain = /อัตราส่วนอายุของ([ก-๙]+)ต่อ([ก-๙]+)เป็น\s*(\d+)\s*:\s*(\d+)\s*และอัตราส่วนอายุของ([ก-๙]+)ต่อ([ก-๙]+)เป็น\s*(\d+)\s*:\s*(\d+)[^.]*?([ก-๙]+)อายุ\s*(\d+)\s*ปี/.exec(t);
  if (ageChain) {
    return tablePayload('helpful', 'ตารางอัตราส่วนอายุต่อเนื่อง',
      `อัตราส่วนอายุของ${ageChain[1]}ต่อ${ageChain[2]}เป็น ${ageChain[3]} : ${ageChain[4]} และอัตราส่วนอายุของ${ageChain[5]}ต่อ${ageChain[6]}เป็น ${ageChain[7]} : ${ageChain[8]} ${ageChain[9]}อายุ ${ageChain[10]} ปี อายุที่ถามคือ ? ปี`,
      ['อัตราส่วนที่กำหนด', 'ค่า'],
      [
        [`${ageChain[1]} : ${ageChain[2]}`, `${ageChain[3]} : ${ageChain[4]}`],
        [`${ageChain[5]} : ${ageChain[6]}`, `${ageChain[7]} : ${ageChain[8]}`],
        [`อายุของ${ageChain[9]}`, `${ageChain[10]} ปี`],
        ['อายุที่ถาม', '? ปี'],
      ]);
  }

  // Chained ratios: อัตราส่วน A : B เท่ากับ 2 : 3 และ B : C เท่ากับ 4 : 5
  const chained = [...t.matchAll(/อัตราส่วน(?:จำนวน|อายุของ)?\s*([ก-๙A-Z][ก-๙A-Z0-9. ]{0,18}?)\s*:\s*([ก-๙A-Z][ก-๙A-Z0-9. ]{0,18}?)\s*(?:เท่ากับ|เป็น)\s*(\d+)\s*:\s*(\d+)/g)];
  const chainedShort = [...t.matchAll(/อัตราส่วนของ\s*([ก-๙])\s*:\s*([ก-๙])\s*เท่ากับ\s*(\d+)\s*:\s*(\d+)\s*และ\s*([ก-๙])\s*:\s*([ก-๙])\s*เท่ากับ\s*(\d+)\s*:\s*(\d+)/g)];
  if (chainedShort.length >= 1) {
    const m = chainedShort[0];
    return tablePayload('helpful', 'ตารางอัตราส่วนต่อเนื่อง',
      `อัตราส่วนที่กำหนดคือ ${m[1]} : ${m[2]} เท่ากับ ${m[3]} : ${m[4]} และ ${m[5]} : ${m[6]} เท่ากับ ${m[7]} : ${m[8]} อัตราส่วนรวมที่ถามคือ ?`,
      ['อัตราส่วนที่กำหนด', 'ค่า'],
      [[`${m[1]} : ${m[2]}`, `${m[3]} : ${m[4]}`], [`${m[5]} : ${m[6]}`, `${m[7]} : ${m[8]}`], ['อัตราส่วนรวม', '?']]);
  }
  if (chained.length >= 2) {
    const total = valAfter(t, ['รวมทั้งหมด', 'มีทั้งหมด', 'ทั้งหมด'], 20);
    const known = /([ก-๙]{2,16})อายุ\s*(\d+)\s*ปี/.exec(t);
    const rows = chained.slice(0, 3).map((m) => [
      `${cleanLabel(m[1])} : ${cleanLabel(m[2])}`, `${m[3]} : ${m[4]}`,
    ]);
    if (total && total.unit) rows.push(['รวมทั้งหมด', total.label]);
    if (known) rows.push([`อายุของ${known[1]}`, `${known[2]} ปี`]);
    rows.push(['ค่าที่ถาม', '?']);
    return tablePayload('helpful', 'ตารางอัตราส่วนต่อเนื่อง',
      `อัตราส่วนที่กำหนดคือ ${chained.map((m) => `${cleanLabel(m[1])} : ${cleanLabel(m[2])} เท่ากับ ${m[3]} : ${m[4]}`).join(' และ ')}${total && total.unit ? ` รวมทั้งหมด ${total.label}` : ''} ค่าที่ถามคือ ?`,
      ['อัตราส่วนที่กำหนด', 'ค่า'], rows);
  }

  // Ratio change, one side fixed: สารคดีต่อนิยายเป็น 3 ต่อ 5 ... เพิ่มสารคดี 30 เล่ม อัตราส่วนใหม่ 9 ต่อ 10
  const ratioChange = /อัตราส่วนจำนวน([ก-๙]{2,20})ต่อ([ก-๙]{2,20})เป็น\s*(\d+)\s*ต่อ\s*(\d+)[^.]*?เพิ่ม[^0-9]*?(\d[\d,]*)\s*เล่ม[^.]*?อัตราส่วนใหม่กลายเป็น\s*(\d+)\s*ต่อ\s*(\d+)/.exec(t);
  if (ratioChange) {
    return tablePayload('helpful', 'ตารางอัตราส่วนก่อนและหลัง',
      `อัตราส่วน${ratioChange[1]}ต่อ${ratioChange[2]}เดิมเป็น ${ratioChange[3]} ต่อ ${ratioChange[4]} มีผู้บริจาค${ratioChange[1]}เพิ่มอีก ${ratioChange[5]} เล่ม โดยจำนวน${ratioChange[2]}เท่าเดิม อัตราส่วนใหม่กลายเป็น ${ratioChange[6]} ต่อ ${ratioChange[7]} เดิมมี${ratioChange[2]} ? เล่ม`,
      ['ช่วงเวลา', `อัตราส่วน ${ratioChange[1]} : ${ratioChange[2]}`],
      [
        ['เดิม', `${ratioChange[3]} : ${ratioChange[4]}`],
        [`เพิ่ม${ratioChange[1]}`, `${ratioChange[5]} เล่ม`],
        ['ใหม่', `${ratioChange[6]} : ${ratioChange[7]}`],
        [`เดิม${ratioChange[2]}`, '? เล่ม'],
      ]);
  }

  const ratio = /อัตราส่วน[^0-9]{0,48}?(\d+)\s*:\s*(\d+)/.exec(t)
    ?? /เป็นอัตราส่วน\s*(\d+)\s*:\s*(\d+)/.exec(t)
    ?? /ต่อ[^0-9]{0,24}?เป็น\s*(\d+)\s*:\s*(\d+)/.exec(t);
  if (!ratio) return null;
  const a = Number(ratio[1]);
  const b = Number(ratio[2]);
  const namePair = /อัตราส่วน(สี[ก-๙]+)ต่อ(สี[ก-๙]+)/.exec(t)
    ?? /อัตราส่วน(นักเรียนชาย)ต่อ(นักเรียนหญิง)/.exec(t)
    ?? /อัตราส่วน(แอปเปิล)ต่อ(ส้ม)/.exec(t)
    ?? /(ลูกแก้วสี[ก-๙]+)ต่อ(สี[ก-๙]+)เป็นอัตราส่วน/.exec(t);
  const labels: [string, string] = namePair
    ? [namePair[1], namePair[2].startsWith('สี') && namePair[1].includes('ลูกแก้ว') ? `ลูกแก้ว${namePair[2]}` : namePair[2]]
    : ['ส่วนแรก', 'ส่วนที่สอง'];

  // Simplify ratio with parts above the old unit-cell cap
  if (has(t, 'อัตราส่วนอย่างต่ำ', 'อย่างต่ำได้')) {
    return ratioBarPayload('helpful', 'แถบอัตราส่วน',
      `แถบอัตราส่วน${labels[0]} ${a} ส่วน และ${labels[1]} ${b} ส่วน ในอัตราส่วน ${a} : ${b} เขียนเป็นอัตราส่วนอย่างต่ำได้ ?`,
      [
        { label: labels[0], value: a, note: `${a} ส่วน` },
        { label: labels[1], value: b, note: `${b} ส่วน` },
      ], `อัตราส่วน ${a} : ${b} อย่างต่ำ = ?`);
  }

  // Ratio after adding to one side, total given
  const addSide = /รวม\s*(\d[\d,]*)\s*ลูก[^.]*?เติมลูกแก้วสี[ก-๙]+อีก\s*(\d[\d,]*)\s*ลูก/.exec(t);
  if (addSide) {
    return ratioBarPayload('helpful', 'แถบอัตราส่วน',
      `แถบอัตราส่วน${labels[0]} ${a} ส่วน และ${labels[1]} ${b} ส่วน ในอัตราส่วน ${a} : ${b} มีลูกแก้วรวม ${addSide[1]} ลูก เติม${labels[0]}อีก ${addSide[2]} ลูก อัตราส่วนใหม่คือ ?`,
      [
        { label: labels[0], value: a, note: `${a} ส่วน + ${addSide[2]} ลูก` },
        { label: labels[1], value: b, note: `${b} ส่วน` },
      ], `รวม ${addSide[1]} ลูก อัตราส่วนใหม่ = ?`);
  }
  return null;
}

/**
 * Proportion / rate / work / meeting / age-multiple / coin-and-legs
 * bar and segment models. Given quantities only; asked value '?'.
 */
function ruleProportionExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const topic = ctx.topic + ctx.subtopic;

  // Direct proportion table (บัญญัติไตรยางศ์): two quantity pairs, one '?'
  if (topic.includes('บัญญัติไตรยางศ์') || has(t, 'เทียบบัญญัติไตรยางศ์')) {
    const inverse = /คนงาน\s*(\d+)\s*คน[^.]*?เสร็จภายใน\s*(\d+)\s*วัน[^.]*?เสร็จภายใน\s*(\d+)\s*วัน/.exec(t)
      ?? /ช่างทาสี\s*(\d+)\s*คน[^.]*?เสร็จในเวลา\s*(\d+)\s*ชั่วโมง[^.]*?เสร็จภายใน\s*(\d+)\s*ชั่วโมง/.exec(t);
    if (inverse) {
      const unit = t.includes('วัน') && !t.includes('ชั่วโมง') ? 'วัน' : 'ชั่วโมง';
      return tablePayload('helpful', 'ตารางสัดส่วนผกผันแรงงานและเวลา',
        `แรงงาน ${inverse[1]} คนทำงานเสร็จภายใน ${inverse[2]} ${unit} หากต้องการให้เสร็จภายใน ${inverse[3]} ${unit} จะต้องใช้แรงงาน ? คน`,
        ['สถานการณ์', 'จำนวนคน', 'เวลา'],
        [['เดิม', `${inverse[1]} คน`, `${inverse[2]} ${unit}`], ['ต้องการ', '? คน', `${inverse[3]} ${unit}`]]);
    }
    const pairs = [...t.matchAll(/(\d[\d,]*)\s*(ด้าม|ลิตร|กิโลเมตร|ถ้วย|มิลลิลิตร|แผ่น|นาที|ขวด|ดวง|เล่ม|เครื่อง|ชิ้น|บาท|กิโลกรัม)/g)]
      .map((m) => ({ value: m[1], unit: m[2] }));
    if (pairs.length >= 3) {
      const rows = pairs.slice(0, 4).map((p, i) => [`ปริมาณที่ ${i + 1}`, `${p.value} ${p.unit}`]);
      rows.push(['ค่าที่ถาม', '?']);
      return tablePayload('helpful', 'ตารางเทียบสัดส่วน',
        `ปริมาณที่กำหนดคือ ${pairs.slice(0, 4).map((p) => `${p.value} ${p.unit}`).join(', ')} ค่าที่ถามคือ ?`,
        ['รายการ', 'ปริมาณ'], rows);
    }
  }

  // Meeting / catch-up motion as a segment diagram
  const meeting = /อยู่ห่างกัน\s*(\d[\d,]*)\s*(กม\.|กิโลเมตร|เมตร)[^.]*?อัตราเร็ว\s*(\d[\d,]*)\s*(?:กม\.\/ชม\.|กิโลเมตรต่อชั่วโมง)?\s*และ\s*(\d[\d,]*)/.exec(t)
    ?? /อยู่ห่างกัน\s*(\d[\d,]*)\s*(กิโลเมตร|เมตร)[^.]*?อัตราเร็ว\s*(\d[\d,]*)\s*กิโลเมตรต่อชั่วโมง[^.]*?อัตราเร็ว\s*(\d[\d,]*)\s*กิโลเมตรต่อชั่วโมง/.exec(t);
  if (meeting && has(t, 'เข้าหากัน', 'สวนทาง', 'พบกัน')) {
    return make('geometry', 'helpful', 'แผนภาพการเดินทางเข้าหากัน',
      `จุดเริ่มต้นทั้งสองอยู่ห่างกัน ${meeting[1]} ${meeting[2]} เดินทางเข้าหากันด้วยอัตราเร็ว ${meeting[3]} และ ${meeting[4]} กิโลเมตรต่อชั่วโมง จะพบกันเมื่อเวลาผ่านไป ? ชั่วโมง`,
      {
        shape: 'line_segments',
        points: ['จุดเริ่มต้นที่ 1', 'จุดพบกัน ?', 'จุดเริ่มต้นที่ 2'],
        distances: ['?', '?'],
        note: `ระยะทางรวม ${meeting[1]} ${meeting[2]} อัตราเร็ว ${meeting[3]} และ ${meeting[4]} กม./ชม. เวลา = ?`,
      });
  }
  const catchUp = /วิ่งนำหน้าอยู่\s*(\d[\d,]*)\s*กม\.\s*ด้วยอัตราเร็ว\s*(\d[\d,]*)\s*กม\.\/ชม\.\s*รถคันที่สองวิ่งไล่ตาม[^.]*?อัตราเร็ว\s*(\d[\d,]*)\s*กม\.\/ชม\./.exec(t);
  if (catchUp) {
    return make('geometry', 'helpful', 'แผนภาพการไล่ทันกัน',
      `รถคันแรกวิ่งนำหน้าอยู่ ${catchUp[1]} กม. ด้วยอัตราเร็ว ${catchUp[2]} กม./ชม. รถคันที่สองวิ่งไล่ตามด้วยอัตราเร็ว ${catchUp[3]} กม./ชม. จะไล่ทันในเวลา ? ชั่วโมง`,
      {
        shape: 'line_segments',
        points: ['รถคันที่สอง', 'รถคันแรก', 'จุดไล่ทัน ?'],
        distances: [`${catchUp[1]} กม.`, '?'],
        note: `อัตราเร็ว ${catchUp[2]} และ ${catchUp[3]} กม./ชม. เวลา = ?`,
      });
  }

  // Work together / pipes together: each solo time given, together '?'
  const workPair = [...t.matchAll(/(?:ท่อน้ำ\s*[A-Zกข]|ท่อแรก|ท่อที่สอง|คนงานคนแรก|คนที่สอง|ช่างคนหนึ่ง|ช่างอีกคน|ก|ข|คนแรก|อีกคน)[^.]*?(?:เสร็จใน|เต็มถังใน|เต็มใน|ใช้เวลา)\s*(\d+)\s*(ชั่วโมง|นาที|วัน)/g)];
  const workList = /เสร็จคนเดียวในเวลา\s*(\d+)\s*,\s*(\d+)\s*และ\s*(\d+)\s*(ชั่วโมง|นาที|วัน)/.exec(t);
  if ((workPair.length >= 2 || workList) && has(t, 'พร้อมกัน', 'ร่วมกัน', 'ช่วยกัน')) {
    const times = workList
      ? [workList[1], workList[2], workList[3]].map((v) => `${v} ${workList[4]}`)
      : workPair.slice(0, 3).map((m) => `${m[1]} ${m[2]}`);
    return barsPayload('helpful', 'บาร์โมเดลการทำงานร่วมกัน',
      `เวลาทำงานคนเดียวที่กำหนดคือ ${times.join(', ')} เมื่อทำงานร่วมกันจะเสร็จในเวลา ?`,
      [
        ...times.map((v, i) => ({ label: `ผู้ทำที่ ${i + 1}`, note: `คนเดียว ${v}` })),
        { label: 'ทำร่วมกัน', note: '?', isUnknown: true },
      ], 'เวลาทำร่วมกัน = ?');
  }

  // Age multiple + sum / future multiple
  const ageMultiple = /อายุ(?:ของ)?([ก-๙]{2,16})?(?:มีอายุ)?เป็น\s*(\d+)\s*เท่าของ(?:อายุ)?([ก-๙]{2,16})/.exec(t)
    ?? /([ก-๙]{2,16})อายุเป็น\s*(\d+)\s*เท่าของ([ก-๙]{2,16})/.exec(t);
  if (ageMultiple && has(t, 'รวมกัน', 'ผลรวมอายุ', 'อายุรวม')) {
    const sum = /(?:รวมกัน|ผลรวมอายุของทั้งสองเท่ากับ|รวมกันเท่ากับ|รวมกันได้)\s*(\d+)\s*ปี/.exec(t)
      ?? /รวมกัน\s*(\d+)\s*ปี/.exec(t);
    const mult = Number(ageMultiple[2]);
    if (mult >= 2 && mult <= 10) {
      return ratioBarPayload('helpful', 'แถบอัตราส่วนอายุ',
        `แถบอัตราส่วนอายุ${ageMultiple[1] ?? 'ผู้ใหญ่'}เป็น ${mult} เท่าของอายุ${ageMultiple[3]}${sum ? ` อายุรวมกัน ${sum[1]} ปี` : ''} อายุที่ถามคือ ? ปี`,
        [
          { label: ageMultiple[3], value: 1, note: '1 ส่วน' },
          { label: ageMultiple[1] ?? 'ผู้ใหญ่', value: mult, note: `${mult} ส่วน` },
        ], sum ? `อายุรวมกัน ${sum[1]} ปี อายุที่ถาม = ?` : 'อายุที่ถาม = ?');
    }
  }

  // Coins / legs / exam-score systems tabulated with givens only
  const coins = /เหรียญ\s*(\d+)\s*บาท\s*และเหรียญ\s*(\d+)\s*บาทรวม(?:กัน)?\s*(\d+)\s*เหรียญ[^.]*?(?:เงินทั้งหมด|คิดเป็นเงิน)\s*(\d[\d,]*)\s*บาท/.exec(t)
    ?? /เหรียญห้าบาทและเหรียญสิบบาทรวม\s*(\d+)\s*เหรียญ\s*คิดเป็นเงิน\s*(\d[\d,]*)\s*บาท/.exec(t);
  if (coins) {
    const denoms = coins.length === 5 ? [coins[1], coins[2]] : ['5', '10'];
    const count = coins.length === 5 ? coins[3] : coins[1];
    const money = coins.length === 5 ? coins[4] : coins[2];
    return tablePayload('helpful', 'ตารางเหรียญและมูลค่ารวม',
      `มีเหรียญ ${denoms[0]} บาทและเหรียญ ${denoms[1]} บาทรวมกัน ${count} เหรียญ คิดเป็นเงินทั้งหมด ${money} บาท จำนวนเหรียญที่ถามคือ ? เหรียญ`,
      ['รายการ', 'ที่กำหนด'],
      [[`เหรียญ ${denoms[0]} บาท`, '? เหรียญ'], [`เหรียญ ${denoms[1]} บาท`, '? เหรียญ'],
       ['จำนวนเหรียญรวม', `${count} เหรียญ`], ['เงินรวม', `${money} บาท`]]);
  }
  const legs = /ไก่และกระต่ายรวม(?:กัน)?\s*(\d+)\s*ตัว\s*นับขารวม(?:กัน)?ได้\s*(\d+)\s*ขา/.exec(t);
  if (legs) {
    return tablePayload('helpful', 'ตารางจำนวนตัวและจำนวนขา',
      `ในเล้ามีไก่และกระต่ายรวมกัน ${legs[1]} ตัว นับขารวมกันได้ ${legs[2]} ขา มีกระต่าย ? ตัว`,
      ['รายการ', 'ที่กำหนด'],
      [['ไก่', '? ตัว'], ['กระต่าย', '? ตัว'], ['จำนวนตัวรวม', `${legs[1]} ตัว`], ['จำนวนขารวม', `${legs[2]} ขา`]]);
  }
  const examScore = /ข้อสอบมี\s*(\d+)\s*ข้อ\s*ตอบถูกได้ข้อละ\s*(\d+)\s*คะแนน\s*ตอบผิดหักข้อละ\s*(\d+)\s*คะแนน[^.]*?ได้\s*(\d+)\s*คะแนน/.exec(t);
  if (examScore) {
    return tablePayload('helpful', 'ตารางคะแนนสอบ',
      `ข้อสอบมี ${examScore[1]} ข้อ ตอบถูกได้ข้อละ ${examScore[2]} คะแนน ตอบผิดหักข้อละ ${examScore[3]} คะแนน ทำครบทุกข้อและได้ ${examScore[4]} คะแนน ตอบถูก ? ข้อ`,
      ['รายการ', 'ที่กำหนด'],
      [['จำนวนข้อทั้งหมด', `${examScore[1]} ข้อ`], ['ตอบถูก', `ข้อละ ${examScore[2]} คะแนน`],
       ['ตอบผิด', `หักข้อละ ${examScore[3]} คะแนน`], ['คะแนนรวม', `${examScore[4]} คะแนน`], ['ตอบถูก', '? ข้อ']]);
  }

  // Sum and difference of two numbers as a bar model
  const sumDiff = /จำนวนสองจำนวน(?:รวมกันได้|มีผลบวกเท่ากับ)\s*(\d[\d,]*)\s*และ(?:ต่างกัน|มีผลต่างเท่ากับ)\s*(\d[\d,]*)/.exec(t);
  if (sumDiff) {
    return barsPayload('helpful', 'บาร์โมเดลผลบวกและผลต่าง',
      `บาร์โมเดลจำนวนสองจำนวนรวมกันได้ ${sumDiff[1]} และต่างกัน ${sumDiff[2]} จำนวนที่ถามคือ ?`,
      [
        { label: 'จำนวนที่มากกว่า', note: '?' , isUnknown: true },
        { label: 'จำนวนที่น้อยกว่า', note: '?', isUnknown: true },
      ], `รวมกัน ${sumDiff[1]} ต่างกัน ${sumDiff[2]} จำนวนที่ถาม = ?`);
  }

  // Equal grouping (HCF context): counts of two/three items, sets asked
  const grouping = /จำนวน\s*(\d[\d,]*)\s*และ\s*(\d[\d,]*)\s*ชิ้นตามลำดับ[^.]*?จัดเป็นชุด/.exec(t)
    ?? /มี([ก-๙]{2,16})\s*(\d[\d,]*)\s*(เล่ม|แท่ง|ก้อน|ลูก|ชิ้น)\s*([ก-๙]{2,16})\s*(\d[\d,]*)\s*(เล่ม|แท่ง|ก้อน|ลูก|ชิ้น)\s*และ([ก-๙]{2,16})\s*(\d[\d,]*)\s*(เล่ม|แท่ง|ก้อน|ลูก|ชิ้น)[^.]*?จัดใส่(?:ถุง|ตะกร้า)/.exec(t);
  if (grouping) {
    if (grouping.length === 3) {
      return ratioBarPayload('helpful', 'แถบจำนวนของที่จัดเป็นชุด',
        `แถบจำนวนของสองชนิดคือ ${grouping[1]} ชิ้นและ ${grouping[2]} ชิ้น ต้องการจัดเป็นชุดให้แต่ละชุดมีของทั้งสองอย่างเท่ากันทุกชุดและไม่เหลือเศษ จะจัดได้มากที่สุด ? ชุด`,
        [
          { label: 'ชนิดที่ 1', value: Number(grouping[1].replace(/,/g, '')), note: `${grouping[1]} ชิ้น` },
          { label: 'ชนิดที่ 2', value: Number(grouping[2].replace(/,/g, '')), note: `${grouping[2]} ชิ้น` },
        ], 'จัดได้มากที่สุด = ? ชุด');
    }
    const items = [
      { label: grouping[1], value: Number(grouping[2].replace(/,/g, '')), note: `${grouping[2]} ${grouping[3]}` },
      { label: grouping[4], value: Number(grouping[5].replace(/,/g, '')), note: `${grouping[5]} ${grouping[6]}` },
      { label: grouping[7], value: Number(grouping[8].replace(/,/g, '')), note: `${grouping[8]} ${grouping[9]}` },
    ];
    return ratioBarPayload('helpful', 'แถบจำนวนของที่จัดเป็นชุด',
      `แถบจำนวนของที่กำหนดคือ ${items.map((i) => `${i.label} ${i.note}`).join(', ')} ต้องการจัดให้แต่ละชุดมีของแต่ละชนิดเท่ากันและไม่เหลือเศษ จะจัดได้มากที่สุด ? ชุด`,
      items, 'จัดได้มากที่สุด = ? ชุด');
  }
  // Ribbons/ropes cut into equal longest pieces
  const ribbons = /ริบบิ้นสี[ก-๙]+ยาว\s*(\d+)\s*ซม\.\s*สี[ก-๙]+ยาว\s*(\d+)\s*ซม\.\s*และสี[ก-๙]+ยาว\s*(\d+)\s*ซม\./.exec(t)
    ?? /เชือกสามเส้นยาว\s*(\d+)\s*,\s*(\d+)\s*และ\s*(\d+)\s*เซนติเมตร/.exec(t);
  if (ribbons) {
    const lens = [ribbons[1], ribbons[2], ribbons[3]].map(Number);
    return segmentsPayload('helpful', 'แผนภาพความยาวเชือกที่กำหนด',
      `เชือกสามเส้นยาว ${lens.join(', ')} เซนติเมตร ต้องการตัดเป็นท่อนยาวเท่ากันทุกเส้นโดยไม่เหลือเศษ และให้แต่ละท่อนยาวที่สุด จะตัดได้ท่อนละ ? เซนติเมตร`,
      lens.map((v, i) => ({ label: `เส้นที่ ${i + 1}`, length: v, lengthLabel: `${v} ซม.` })),
      'ความยาวแต่ละท่อน = ? ซม.');
  }

  // Containers / remainder division: total and per-container size given
  const containers = /(\d[\d,]*)\s*(ชิ้น|คน|เล่ม)\s*(?:บรรจุกล่องละ|แบ่งใส่ถุงถุงละ|ที่นั่งได้คันละ|นั่งได้มากที่สุด|เที่ยวละ|กล่องละ|ถุงละ)\s*(\d[\d,]*)\s*(ชิ้น|คน)?/.exec(t)
    ?? /(?:รถตู้แต่ละคันนั่งได้มากที่สุด|รถตู้ที่นั่งได้คันละ|เรือที่นั่งได้เที่ยวละ)\s*(\d+)\s*คน/.exec(t);
  if (containers && has(t, 'อย่างน้อยกี่', 'กี่กล่อง', 'กี่ถุง', 'กี่คัน', 'กี่เที่ยว', 'เหลือกี่')) {
    if (containers.length >= 4 && containers[2]) {
      return segmentsPayload('helpful', 'แผนภาพการแบ่งบรรจุ',
        `จำนวนทั้งหมด ${containers[1]} ${containers[2]} แบ่งบรรจุครั้งละ ${containers[3]} ${containers[4] ?? containers[2]} จำนวนภาชนะที่ต้องใช้คือ ?`,
        [
          { label: 'ทั้งหมด', length: Number(containers[1].replace(/,/g, '')), lengthLabel: `${containers[1]} ${containers[2]}` },
          { label: 'แต่ละภาชนะ', length: Number(containers[3].replace(/,/g, '')), lengthLabel: `${containers[3]} ${containers[4] ?? containers[2]}` },
        ], 'จำนวนภาชนะ = ?');
    }
  }
  return null;
}

/**
 * Geometry figures missed originally: complementary/supplementary and
 * around-a-point angles, angle-type identification, parallel-line check
 * with both angles given, wall-with-windows and L-shape composites,
 * desk rectangle, triangle with area + one dimension, counting figures
 * in described grids, and grid-path endpoints.
 */
function ruleGeometryExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Parallel lines check: both same-side interior angles given
  const parallelCheck = /มุมภายในบนข้างเดียวกันของเส้นตัดมีขนาด\s*(\d+(?:\.\d+)?)\s*องศา\s*และ\s*(\d+(?:\.\d+)?)\s*องศา/.exec(t);
  if (parallelCheck) {
    return make('geometry', 'must', 'เส้นขนานและเส้นตัดขวาง',
      `เส้นตัดเส้นหนึ่งตัดเส้นตรงสองเส้น มุมภายในบนข้างเดียวกันของเส้นตัดมีขนาด ${parallelCheck[1]}° และ ${parallelCheck[2]}° สรุปได้ว่า ?`,
      {
        shape: 'parallel_angles', parallel: true,
        angle1: `${parallelCheck[1]}°`, angle2: `${parallelCheck[2]}°`,
        angles: [`${parallelCheck[1]}°`, `${parallelCheck[2]}°`],
      });
  }

  // Complementary / supplementary pair, one angle given
  const compSupp = /มุมสองมุมประกอบกันเป็น(มุมฉาก|มุมตรง)พอดี\s*มุมหนึ่งมีขนาด\s*(\d+(?:\.\d+)?)\s*องศา/.exec(t);
  if (compSupp) {
    const right = compSupp[1] === 'มุมฉาก';
    return make('geometry', 'must', right ? 'มุมประกอบกันเป็นมุมฉาก' : 'มุมประกอบกันเป็นมุมตรง',
      `มุมสองมุมประกอบกันเป็น${compSupp[1]}พอดี มุมหนึ่งมีขนาด ${compSupp[2]}° อีกมุมหนึ่งมีขนาด ? องศา`,
      {
        shape: 'angle', kind: right ? 'right_angle_split' : 'straight_line',
        degrees: Number(compSupp[2]), label: `${compSupp[2]}°`,
        angles: [`${compSupp[2]}°`, '?'], angle1: `${compSupp[2]}°`, angle2: '?',
        note: `อีกมุมหนึ่ง = ?° (รวมเป็น${compSupp[1]})`,
      });
  }

  // Angles around a point, two given
  const aroundPoint = /มุมสามมุมรอบจุดหนึ่งมีขนาด\s*(\d+(?:\.\d+)?)\s*องศา\s*,\s*(\d+(?:\.\d+)?)\s*องศา\s*และมุมที่สาม/.exec(t);
  if (aroundPoint) {
    return make('geometry', 'must', 'มุมรอบจุด',
      `มุมสามมุมรอบจุดหนึ่งมีขนาด ${aroundPoint[1]}°, ${aroundPoint[2]}° และมุมที่สาม มุมที่สามมีขนาด ? องศา`,
      {
        shape: 'angle', kind: 'around_point',
        degrees: Number(aroundPoint[1]), label: `${aroundPoint[1]}°`,
        angles: [`${aroundPoint[1]}°`, `${aroundPoint[2]}°`, '?'],
        note: `มุมที่กำหนด ${aroundPoint[1]}° และ ${aroundPoint[2]}° มุมที่สาม = ?°`,
      });
  }

  // Angle type from a given size / interior angle of a regular polygon
  const angleType = /มุมที่มีขนาด\s*(\d+(?:\.\d+)?)\s*องศา\s*(?:จัดเป็น|เป็น)มุมชนิดใด/.exec(t)
    ?? /มุมภายในแต่ละมุมเท่ากับ\s*(\d+(?:\.\d+)?)\s*องศา/.exec(t);
  if (angleType) {
    const deg = Number(angleType[1]);
    if (deg > 0 && deg < 360) {
      return make('geometry', 'helpful', 'มุมที่กำหนด',
        `มุมที่กำหนดมีขนาด ${deg}° ค่าที่ถามคือ ?`,
        {
          shape: 'angle', degrees: deg, label: `${deg}°`,
          angles: [`${deg}°`], note: 'ค่าที่ถาม = ?',
        });
    }
  }

  // Wall with windows / desk rectangle (dimensions in stem, no shape word)
  const wall = /ผนัง[^.]*?กว้าง\s*(\d+(?:\.\d+)?)\s*เมตร\s*สูง\s*(\d+(?:\.\d+)?)\s*เมตร[^.]*?หน้าต่างกระจก\s*(\d+)\s*บาน\s*แต่ละบานกว้าง\s*(\d+(?:\.\d+)?)\s*เมตร\s*สูง\s*(\d+(?:\.\d+)?)\s*เมตร/.exec(t);
  if (wall) {
    return make('geometry', 'must', 'ผนังที่มีหน้าต่าง',
      `ผนังกว้าง ${wall[1]} เมตร สูง ${wall[2]} เมตร มีหน้าต่างกระจก ${wall[3]} บาน แต่ละบานกว้าง ${wall[4]} เมตร สูง ${wall[5]} เมตร พื้นที่ผนังส่วนที่ไม่ใช่หน้าต่างคือ ? ตารางเมตร`,
      {
        shape: 'rectangle', width: `${wall[1]} เมตร`, height: `${wall[2]} เมตร`,
        widthValue: Number(wall[1]), heightValue: Number(wall[2]),
        cutout: { label: `หน้าต่าง ${wall[3]} บาน` },
        note: `หน้าต่าง ${wall[3]} บาน บานละ ${wall[4]} x ${wall[5]} เมตร พื้นที่ทาสี = ?`,
      });
  }
  const desk = /โต๊ะเรียนยาว\s*(\d+(?:\.\d+)?)\s*เซนติเมตร\s*กว้าง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร/.exec(t);
  if (desk) {
    return make('geometry', 'must', 'หน้าโต๊ะเรียนรูปสี่เหลี่ยมผืนผ้า',
      `โต๊ะเรียนยาว ${desk[1]} เซนติเมตร กว้าง ${desk[2]} เซนติเมตร พื้นที่หน้าโต๊ะคือ ? ตารางเมตร`,
      {
        shape: 'rectangle', width: `${desk[1]} ซม.`, height: `${desk[2]} ซม.`,
        widthValue: Number(desk[1]), heightValue: Number(desk[2]),
      });
  }

  // L-shape from two rectangles (arrangement not fully specified: overall
  // dimensions stay '?', part dimensions are labelled in the note)
  const lShape = /รูปตัวแอลประกอบด้วยสี่เหลี่ยมผืนผ้าแนวตั้งกว้าง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร\s*สูง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร\s*และสี่เหลี่ยมผืนผ้าแนวนอนกว้าง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร\s*สูง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร/.exec(t);
  if (lShape) {
    return make('geometry', 'must', 'รูปประกอบตัวแอล',
      `รูปตัวแอลประกอบด้วยสี่เหลี่ยมผืนผ้าแนวตั้งกว้าง ${lShape[1]} เซนติเมตร สูง ${lShape[2]} เซนติเมตร และสี่เหลี่ยมผืนผ้าแนวนอนกว้าง ${lShape[3]} เซนติเมตร สูง ${lShape[4]} เซนติเมตร โดยสองรูปไม่ซ้อนทับกัน พื้นที่ทั้งหมดคือ ? ตารางเซนติเมตร`,
      {
        shape: 'composite_l', width: '?', height: '?',
        notchWidth: '?', notchHeight: '?',
        parts: [
          { shape: 'rectangle', width: `${lShape[1]} ซม.`, height: `${lShape[2]} ซม.` },
          { shape: 'rectangle', width: `${lShape[3]} ซม.`, height: `${lShape[4]} ซม.` },
        ],
        note: `แนวตั้ง ${lShape[1]} x ${lShape[2]} ซม. แนวนอน ${lShape[3]} x ${lShape[4]} ซม. พื้นที่ = ?`,
      });
  }

  // Triangle with area and height (base asked) or area and base
  const triAreaHeight = /รูปสามเหลี่ยมมีพื้นที่\s*(\d[\d,]*)\s*ตารางเซนติเมตร\s*และส่วนสูง\s*(\d+(?:\.\d+)?)\s*เซนติเมตร/.exec(t);
  if (triAreaHeight) {
    return make('geometry', 'must', 'รูปสามเหลี่ยม',
      `รูปสามเหลี่ยมมีพื้นที่ ${triAreaHeight[1]} ตารางเซนติเมตร และส่วนสูง ${triAreaHeight[2]} เซนติเมตร ฐานยาว ? เซนติเมตร`,
      {
        shape: 'triangle', base: '?', height: `${triAreaHeight[2]} ซม.`,
        heightValue: Number(triAreaHeight[2]), showHeight: true,
        note: `พื้นที่ ${triAreaHeight[1]} ตร.ซม. ฐาน = ?`,
      });
  }

  // Counting figures in described grids / subdivided shapes
  const gridCount = /ตารางขนาด\s*(\d+)\s*x\s*(\d+)\s*ช่องเล็ก/.exec(t)
    ?? /ตารางสี่เหลี่ยมผืนผ้าขนาด\s*(\d+)\s*แถว\s*(\d+)\s*คอลัมน์/.exec(t);
  if (gridCount && has(t, 'กี่รูป', 'รวมกัน')) {
    const rows = Number(gridCount[1]);
    const cols = Number(gridCount[2]);
    return make('geometry', 'must', 'ตารางนับรูปเรขาคณิต',
      `ตารางขนาด ${rows}x${cols} ช่องเล็ก จำนวนรูปทุกขนาดรวมกันคือ ? รูป`,
      {
        shape: 'coordinate_grid', gridRows: rows, gridCols: cols,
        gridSize: Math.max(rows, cols), xMax: cols, yMax: rows,
        points: [{ label: 'มุมตาราง', x: 0, y: 0 }, { label: '?', x: cols, y: rows }],
        showCoordinates: false, unknownLabel: '?',
        note: `ตาราง ${rows} แถว ${cols} คอลัมน์ จำนวนรูปทั้งหมด = ?`,
      });
  }
  if (t.includes('สี่เหลี่ยมจัตุรัส') && t.includes('เส้นทแยงมุมทั้งสองเส้น')) {
    return make('geometry', 'must', 'รูปสี่เหลี่ยมจัตุรัสแบ่งด้วยเส้นทแยงมุมทั้งสองเส้น',
      'รูปสี่เหลี่ยมจัตุรัสหนึ่งรูปถูกลากเส้นทแยงมุมทั้งสองเส้นตัดกันที่จุดศูนย์กลาง มีสามเหลี่ยมเล็กที่เกิดจากเส้นทแยงมุม ? รูป',
      {
        shape: 'square', side: '?', width: '?', height: '?',
        showDiagonal: true, diagonalLabel: 'เส้นทแยงมุมทั้งสองเส้น',
        note: 'สามเหลี่ยมเล็ก = ? รูป',
      });
  }
  if (t.includes('สามเหลี่ยมด้านเท่า') && has(t, 'จุดกึ่งกลางด้านตรงข้าม', 'จุดศูนย์กลาง')) {
    return make('geometry', 'must', 'รูปสามเหลี่ยมด้านเท่าแบ่งจากจุดยอด',
      'รูปสามเหลี่ยมด้านเท่าหนึ่งรูปถูกแบ่งโดยลากเส้นจากจุดยอดทั้งสามไปยังจุดกึ่งกลางด้านตรงข้าม ทำให้เกิดสามเหลี่ยมเล็กหกรูปรอบจุดศูนย์กลาง จำนวนรูปสามเหลี่ยมทั้งหมดคือ ? รูป',
      {
        shape: 'triangle', kind: 'equilateral', base: '?',
        angleLabels: ['?', '?', '?'],
        note: 'สามเหลี่ยมเล็ก 6 รูปรอบจุดศูนย์กลาง รวมทั้งหมด = ? รูป',
      });
  }

  // Grid paths: right/up steps to a destination (endpoint coordinates are
  // the given step counts; number of paths stays '?')
  const gridPath = /เดินไปทางขวา\s*(\d+)\s*ก้าวและขึ้นด้านบน\s*(\d+)\s*ก้าว/.exec(t)
    ?? /ตารางถนนขนาดกว้าง\s*(\d+)\s*ช่วงตึก[^.]*?สูง\s*(\d+)\s*ช่วงตึก/.exec(t);
  if (gridPath && has(t, 'เส้นทาง', 'เดินได้เฉพาะ')) {
    const right = Number(gridPath[1]);
    const up = Number(gridPath[2]);
    return make('geometry', 'must', 'ตารางเส้นทางเดินขวาหรือขึ้นบน',
      `จากจุดเริ่มต้นต้องเดินไปทางขวา ${right} ก้าวและขึ้นด้านบน ${up} ก้าวเพื่อถึงจุดหมาย โดยเดินได้เฉพาะสองทิศนี้ จะมีเส้นทางที่ต่างกัน ? เส้นทาง`,
      {
        shape: 'coordinate_grid', gridRows: up, gridCols: right,
        xMax: right, yMax: up,
        points: [
          { label: 'จุดเริ่มต้น', x: 0, y: 0 },
          { label: 'จุดหมาย', x: right, y: up },
        ],
        unknownLabel: '?',
        note: `ขวา ${right} ก้าว ขึ้นบน ${up} ก้าว เส้นทางทั้งหมด = ?`,
      });
  }
  return null;
}

/** Compass direction: facing + turns, walk legs with turns, sunrise. */
function ruleDirectionExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const DIRS = 'เหนือ|ใต้|ตะวันออก|ตะวันตก|ตะวันออกเฉียงเหนือ|ตะวันตกเฉียงเหนือ|ตะวันออกเฉียงใต้|ตะวันตกเฉียงใต้';

  const facingTurn = new RegExp(`หันหน้าไปทิศ(${DIRS})`).exec(t)
    ?? new RegExp(`หันหน้าไปทางทิศ(${DIRS})`).exec(t);
  if (facingTurn && has(t, 'หันไปทางขวา', 'หันไปทางซ้าย', 'หมุนตัว')) {
    const turns = [...t.matchAll(/หันไปทาง(ขวา|ซ้าย)\s*(\d+)\s*องศา/g)]
      .map((m) => `หันไปทาง${m[1]} ${m[2]} องศา`);
    if (turns.length >= 1) {
      return make('map_timeline', 'helpful', 'แผนภาพทิศทั้งแปด',
        `ยืนหันหน้าไปทิศ${facingTurn[1]} แล้ว${turns.join(' จากนั้น')} สุดท้ายหันหน้าไปทิศ ?`,
        {
          kind: 'compass', direction: facingTurn[1], highlight: facingTurn[1],
          centerLabel: 'จุดยืน', facing: facingTurn[1], turns,
          note: `${turns.join(' จากนั้น')} ทิศสุดท้าย = ?`,
        });
    }
  }

  // Walk north, turn right, walk, turn right, walk (relative turns only;
  // final position/direction are never plotted)
  const walk = new RegExp(`เดินจากจุดเริ่มต้นไปทางทิศ(${DIRS})\\s*(\\d+(?:\\.\\d+)?)\\s*เมตร\\s*แล้วเลี้ยว(ขวา|ซ้าย)เดินไปอีก\\s*(\\d+(?:\\.\\d+)?)\\s*เมตร\\s*จากนั้นเลี้ยว(ขวา|ซ้าย)อีกครั้งเดินลงมา\\s*(\\d+(?:\\.\\d+)?)\\s*เมตร`).exec(t);
  if (walk) {
    return make('map_timeline', 'must', 'แผนภาพทิศทางการเดิน',
      `เดินจากจุดเริ่มต้นไปทางทิศ${walk[1]} ${walk[2]} เมตร แล้วเลี้ยว${walk[3]}เดินไปอีก ${walk[4]} เมตร จากนั้นเลี้ยว${walk[5]}อีกครั้งเดินลงมา ${walk[6]} เมตร ขณะนี้อยู่ห่างจากจุดเริ่มต้น ? เมตร และอยู่ทางทิศ ?`,
      {
        kind: 'compass', direction: walk[1], highlight: walk[1],
        centerLabel: 'จุดเริ่มต้น',
        legs: [
          { direction: walk[1], distance: Number(walk[2]), label: `${walk[2]} เมตร` },
          { turn: walk[3], distance: Number(walk[4]), label: `${walk[4]} เมตร` },
          { turn: walk[5], distance: Number(walk[6]), label: `${walk[6]} เมตร` },
        ],
        note: `เลี้ยว${walk[3]} ${walk[4]} เมตร เลี้ยว${walk[5]} ${walk[6]} เมตร ระยะห่างและทิศ = ?`,
      });
  }

  // Facing the sunrise: generic compass, no direction highlighted
  // (highlighting east would cue the reasoning step).
  if (has(t, 'หันหน้าเข้าหาดวงอาทิตย์', 'ดวงอาทิตย์ที่กำลังขึ้น')) {
    const side = /ด้าน(ซ้าย|ขวา)มือ/.exec(t);
    return make('map_timeline', 'helpful', 'แผนภาพทิศทั้งแปด',
      `ในตอนเช้าตรู่ ยืนหันหน้าเข้าหาดวงอาทิตย์ที่กำลังขึ้น ด้าน${side ? side[1] : ''}มือคือทิศ ?`,
      {
        kind: 'compass', direction: '', centerLabel: 'จุดยืน',
        note: `ด้าน${side ? side[1] : ''}มือ = ทิศ ?`,
      });
  }
  return null;
}

/**
 * Clock/calendar/time as a timeline of givens: start time + durations,
 * start/end times, weekday of a given date vs asked date, bus/train
 * intervals, and clock-hand angle at a stated o'clock (angle '?').
 */
function ruleClockCalendarExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const WEEKDAYS = 'จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์|อาทิตย์';
  const MONTHS = 'มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม';

  // Clock hands at an exact hour
  const oclock = /เวลา\s*(\d{1,2})\s*(?:นาฬิกาตรง|โมงตรง)/.exec(t)
    ?? /แสดงเวลา\s*(\d{1,2})\s*นาฬิกาตรง/.exec(t);
  if (oclock && has(t, 'เข็มสั้น', 'เข็มยาว')) {
    return timelinePayload('helpful', 'เส้นเวลานาฬิกา',
      `นาฬิกาแสดงเวลา ${oclock[1]} นาฬิกาตรง เข็มสั้นกับเข็มยาวทำมุมกัน ? องศา`,
      [
        { year: `${oclock[1]} นาฬิกาตรง`, label: 'เข็มสั้นและเข็มยาว' },
        { year: 'มุมระหว่างเข็ม', label: '? องศา' },
      ], { note: 'มุมระหว่างเข็ม = ? องศา' });
  }

  // Weekday: given date/weekday -> asked date/weekday
  const dateWeekday = new RegExp(`วันที่\\s*(\\d+)\\s*(${MONTHS})?[^.]*?ตรงกับวัน(${WEEKDAYS})[^.]*?วันที่\\s*(\\d+)\\s*(${MONTHS})?`).exec(t)
    ?? new RegExp(`วันที่\\s*(\\d+)\\s*ของเดือน[^.]*?ตรงกับวัน(${WEEKDAYS})[^.]*?วันที่\\s*(\\d+)\\s*ของเดือน`).exec(t)
    ?? new RegExp(`วันที่\\s*(\\d+)\\s*(${MONTHS})\\s*เป็นวัน(${WEEKDAYS})[^.]*?วันที่\\s*(\\d+)\\s*(${MONTHS})`).exec(t);
  if (dateWeekday && has(t, 'วันใด', 'วันอะไร')) {
    const fiveGroups = dateWeekday.length >= 6;
    const first = fiveGroups && dateWeekday[2]
      ? `วันที่ ${dateWeekday[1]} ${dateWeekday[2]}` : `วันที่ ${dateWeekday[1]}`;
    const weekday = fiveGroups ? dateWeekday[3] : dateWeekday[2];
    const secondDate = fiveGroups ? dateWeekday[4] : dateWeekday[3];
    const secondMonth = fiveGroups ? dateWeekday[5] : undefined;
    const second = secondMonth ? `วันที่ ${secondDate} ${secondMonth}` : `วันที่ ${secondDate}`;
    return timelinePayload('helpful', 'เส้นเวลาปฏิทิน',
      `${first} ตรงกับวัน${weekday} ${second} จะตรงกับวัน ?`,
      [
        { year: first, label: `วัน${weekday}` },
        { year: second, label: 'วัน ?' },
      ], { note: `${second} = วัน ?` });
  }
  const todayPlus = new RegExp(`(?:วันนี้เป็นวัน|วันนี้เป็น|ถ้าวันนี้เป็นวัน)(${WEEKDAYS})[^.]*?อีก\\s*(\\d+)\\s*วัน`).exec(t)
    ?? new RegExp(`วันนี้เป็นวัน(${WEEKDAYS})\\s*อีก\\s*(\\d+)\\s*วัน`).exec(t);
  if (todayPlus) {
    return timelinePayload('helpful', 'เส้นเวลาปฏิทิน',
      `วันนี้เป็นวัน${todayPlus[1]} อีก ${todayPlus[2]} วันข้างหน้าจะตรงกับวัน ?`,
      [
        { year: 'วันนี้', label: `วัน${todayPlus[1]}` },
        { year: `อีก ${todayPlus[2]} วัน`, label: 'วัน ?' },
      ], { note: `อีก ${todayPlus[2]} วัน = วัน ?` });
  }
  const yesterdayTomorrow = new RegExp(`เมื่อวานนี้เป็นวัน(${WEEKDAYS})\\s*พรุ่งนี้`).exec(t)
    ?? new RegExp(`อีก\\s*(\\d+)\\s*วันข้างหน้าเป็นวัน(${WEEKDAYS})\\s*เมื่อวานนี้`).exec(t);
  if (yesterdayTomorrow) {
    const isYesterday = t.includes('เมื่อวานนี้เป็นวัน');
    return timelinePayload('helpful', 'เส้นเวลาปฏิทิน',
      isYesterday
        ? `เมื่อวานนี้เป็นวัน${yesterdayTomorrow[1]} พรุ่งนี้จะตรงกับวัน ?`
        : `อีก ${yesterdayTomorrow[1]} วันข้างหน้าเป็นวัน${yesterdayTomorrow[2]} เมื่อวานนี้เป็นวัน ?`,
      isYesterday
        ? [{ year: 'เมื่อวานนี้', label: `วัน${yesterdayTomorrow[1]}` }, { year: 'พรุ่งนี้', label: 'วัน ?' }]
        : [{ year: 'เมื่อวานนี้', label: 'วัน ?' }, { year: `อีก ${yesterdayTomorrow[1]} วัน`, label: `วัน${yesterdayTomorrow[2]}` }],
      { note: 'วันที่ถาม = วัน ?' });
  }
  // Next year Jan 1 / Dec 31 weekday
  const yearWeekday = new RegExp(`วันที่\\s*1\\s*มกราคม[^.]*?ตรงกับวัน(${WEEKDAYS})[^.]*?วันที่\\s*(1\\s*มกราคมของปีถัดไป|31\\s*ธันวาคม)`).exec(t)
    ?? new RegExp(`วันที่\\s*1\\s*มกราคมเป็นวัน(${WEEKDAYS})[^.]*?วันที่\\s*(31\\s*ธันวาคม)`).exec(t);
  if (yearWeekday) {
    return timelinePayload('helpful', 'เส้นเวลาปฏิทินข้ามปี',
      `วันที่ 1 มกราคมตรงกับวัน${yearWeekday[1]} วันที่ ${yearWeekday[2]}จะตรงกับวัน ?`,
      [
        { year: '1 มกราคม', label: `วัน${yearWeekday[1]}` },
        { year: yearWeekday[2], label: 'วัน ?' },
      ], { note: 'วันที่ถาม = วัน ?' });
  }

  // Start time + durations / start-end / end-duration
  const startTime = /เวลา\s*(\d{1,2}[:.]\d{2})\s*น\./.exec(t);
  const durations = [...t.matchAll(/(\d+)\s*ชั่วโมง\s*(\d+)\s*นาที|(\d+)\s*นาที/g)]
    .map((m) => (m[1] ? `${m[1]} ชั่วโมง ${m[2]} นาที` : `${m[3]} นาที`))
    .filter((d) => !/ทุก/.test(t.slice(Math.max(0, t.indexOf(d) - 8), t.indexOf(d))));
  const endTime = /(?:สิ้นสุดเวลา|ถึงสถานีปลายทางเวลา|เสร็จเวลา|ถึงเวลา)\s*(\d{1,2}[:.]\d{2})\s*น\./.exec(t);
  if (startTime && (durations.length >= 1 || endTime) && has(t, 'เวลาใด', 'นานเท่าไร', 'กี่นาที', 'ใช้เวลา', 'เสร็จเวลา', 'ถึงปลายทาง')) {
    const events: Array<{ year: string; label: string }> = [
      { year: `${startTime[1]} น.`, label: 'เวลาเริ่มต้นที่กำหนด' },
    ];
    for (const d of durations.slice(0, 3)) events.push({ year: d, label: 'ระยะเวลาที่กำหนด' });
    if (endTime && endTime[1] !== startTime[1]) events.push({ year: `${endTime[1]} น.`, label: 'เวลาสิ้นสุดที่กำหนด' });
    events.push({ year: 'ค่าที่ถาม', label: '?' });
    if (events.length >= 3) {
      return timelinePayload('helpful', 'เส้นเวลา',
        `เวลาเริ่มต้นที่กำหนดคือ ${startTime[1]} น.${durations.length ? ` ระยะเวลาที่กำหนดคือ ${durations.slice(0, 3).join(', ')}` : ''}${endTime ? ` เวลาสิ้นสุดที่กำหนดคือ ${endTime[1]} น.` : ''} ค่าที่ถามคือ ?`,
        events.slice(0, 6), { note: 'ค่าที่ถาม = ?' });
    }
  }

  // Recurring departures meeting again (LCM timetable)
  const departures = [...t.matchAll(/(?:สาย|ท่อ|ระฆัง)[^0-9]{0,20}?ทุก\s*(?:ๆ\s*)?(\d+)\s*นาที/g)];
  const departStart = /ออกพร้อมกันเวลา\s*(\d{1,2}[:.]\d{2})\s*น\./.exec(t)
    ?? /ดังพร้อมกันครั้งแรกเวลา\s*(\d{1,2}[:.]\d{2})\s*น\./.exec(t);
  if (departures.length >= 2 && departStart) {
    const events = departures.slice(0, 3).map((m, i) => ({
      year: `ทุก ${m[1]} นาที`, label: `สายที่ ${i + 1}`,
    }));
    events.unshift({ year: `${departStart[1]} น.`, label: 'ออกพร้อมกันครั้งแรก' });
    events.push({ year: 'ออกพร้อมกันอีกครั้ง', label: 'เวลา ?' });
    return timelinePayload('helpful', 'เส้นเวลาตารางเดินรถ',
      `รถแต่ละสายออกจากท่าทุก ${departures.map((m) => m[1]).join(', ')} นาที ออกพร้อมกันเวลา ${departStart[1]} น. จะออกพร้อมกันอีกครั้งในเวลา ?`,
      events, { note: 'เวลาออกพร้อมกันอีกครั้ง = ?' });
  }
  const busInterval = /ออกจากท่ารถทุก\s*(?:ๆ\s*)?(\d+)\s*นาที[^.]*?คันแรกออกเวลา\s*(\d{1,2}[:.]\d{2})\s*น\.[^.]*?คันที่\s*(\d+)/.exec(t);
  if (busInterval) {
    return timelinePayload('helpful', 'เส้นเวลาตารางเดินรถ',
      `รถโดยสารออกจากท่ารถทุก ${busInterval[1]} นาที คันแรกออกเวลา ${busInterval[2]} น. รถคันที่ ${busInterval[3]} จะออกเวลา ?`,
      [
        { year: `${busInterval[2]} น.`, label: 'รถคันแรก' },
        { year: `ทุก ${busInterval[1]} นาที`, label: 'ช่วงเวลาออกรถ' },
        { year: `รถคันที่ ${busInterval[3]}`, label: 'เวลา ?' },
      ], { note: `รถคันที่ ${busInterval[3]} ออกเวลา ?` });
  }
  return null;
}

/** Seating/standing row scaffold: empty position boxes, conditions in alt. */
function ruleSeatingExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  const row = /(?:เด็ก|นักเรียน)\s*(\d+)\s*คน[^.]*?(?:ยืนเรียง|นั่งเรียง|ยืนเข้าแถว|เรียงแถว)/.exec(t)
    ?? /คน\s*(\d+)\s*คน\s*\([^)]*\)\s*นั่งรอบโต๊ะกลม/.exec(t);
  if (row) {
    const n = Number(row[1]);
    if (n >= 3 && n <= 7) {
      const round = t.includes('รอบโต๊ะกลม');
      return seqPayload('helpful', round ? 'ตำแหน่งรอบโต๊ะกลม' : 'ตำแหน่งในแถวจากซ้ายไปขวา',
        `${round ? `คน ${n} คนนั่งรอบโต๊ะกลม` : `เด็ก ${n} คนเรียงแถวจากซ้ายไปขวา`} จัดตำแหน่งตามเงื่อนไขที่โจทย์กำหนด ตำแหน่งที่ถามคือ ?`,
        Array.from({ length: n }, () => '?'),
        { seats: n, note: round ? `โต๊ะกลม ${n} ที่นั่ง ตำแหน่งที่ถาม = ?` : `ตำแหน่งที่ 1 ถึง ${n} จากซ้ายไปขวา` });
    }
  }
  return null;
}

/** Segment diagrams: bridge crossing times, rope cutting, hourglasses, fence posts. */
function ruleSegmentsExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;

  // Snail climbing out of a well: depth, daytime climb, night slip
  const snail = /บ่อลึก\s*(\d+)\s*เมตร[^.]*?กลางวันไต่ขึ้นได้\s*(\d+)\s*เมตร[^.]*?กลางคืนลื่นลงมา\s*(\d+)\s*เมตร/.exec(t);
  if (snail) {
    return segmentsPayload('helpful', 'แผนภาพหอยทากไต่บ่อ',
      `หอยทากอยู่ก้นบ่อลึก ${snail[1]} เมตร ตอนกลางวันไต่ขึ้นได้ ${snail[2]} เมตร ตอนกลางคืนลื่นลงมา ${snail[3]} เมตร จะไต่พ้นปากบ่อในวันที่ ?`,
      [
        { label: 'ความลึกของบ่อ', length: Number(snail[1]), lengthLabel: `${snail[1]} เมตร` },
        { label: 'กลางวันไต่ขึ้น', length: Number(snail[2]), lengthLabel: `${snail[2]} เมตร` },
        { label: 'กลางคืนลื่นลง', length: Number(snail[3]), lengthLabel: `${snail[3]} เมตร` },
      ], 'วันที่ไต่พ้นปากบ่อ = ?');
  }

  // Two unmarked jugs, target volume stated
  const jugs = /เหยือกเปล่าขนาด\s*(\d+)\s*ลิตร\s*และ\s*(\d+)\s*ลิตร[^.]*?ตวงน้ำให้ได้พอดี\s*"?(\d+)\s*ลิตร/.exec(t);
  if (jugs) {
    return tablePayload('helpful', 'ตารางเหยือกตวงน้ำ',
      `มีเหยือกเปล่าขนาด ${jugs[1]} ลิตร และ ${jugs[2]} ลิตร อย่างละใบ ไม่มีขีดบอกปริมาตร ต้องการตวงน้ำให้ได้พอดี ${jugs[3]} ลิตร ขั้นตอนที่ถามคือ ?`,
      ['รายการ', 'ที่กำหนด'],
      [
        ['เหยือกใบที่ 1', `${jugs[1]} ลิตร`],
        ['เหยือกใบที่ 2', `${jugs[2]} ลิตร`],
        ['น้ำที่ต้องการ', `${jugs[3]} ลิตร`],
        ['ขั้นตอนสำคัญ', '?'],
      ]);
  }

  const bridge = /ใช้เวลา(?:ข้าม)?\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*และ\s*(\d+)\s*นาที/.exec(t);
  if (bridge && has(t, 'ข้ามสะพาน', 'ข้ามครบ')) {
    const times = [bridge[1], bridge[2], bridge[3], bridge[4]].map(Number);
    return segmentsPayload('helpful', 'แผนภาพเวลาข้ามสะพานของแต่ละคน',
      `คน 4 คนต้องข้ามสะพานด้วยไฟฉาย 1 กระบอก เดินได้ทีละไม่เกิน 2 คน ใช้เวลา ${times.join(', ')} นาทีตามลำดับ เวลาที่น้อยที่สุดที่ทั้ง 4 คนจะข้ามครบคือ ? นาที`,
      times.map((v, i) => ({ label: `คนที่ ${i + 1}`, length: v, lengthLabel: `${v} นาที` })),
      'เวลารวมน้อยที่สุด = ? นาที');
  }

  const ropeCut = /ตัดเชือก[^.]*?ออกเป็น\s*(\d+)\s*ท่อน/.exec(t);
  if (ropeCut) {
    return segmentsPayload('helpful', 'แผนภาพเชือกที่ต้องตัด',
      `ต้องการตัดเชือกเส้นหนึ่งออกเป็น ${ropeCut[1]} ท่อน โดยไม่พับเชือกเลย จะต้องตัด ? ครั้ง`,
      [{ label: 'เชือก', length: Number(ropeCut[1]), lengthLabel: `ตัดเป็น ${ropeCut[1]} ท่อน` }],
      'จำนวนครั้งที่ตัด = ?');
  }

  const hourglass = /นาฬิกาทราย\s*2\s*อันขนาด\s*(\d+)\s*นาที\s*และ\s*(\d+)\s*นาที[^.]*?จับเวลา[^0-9]*?(\d+)\s*นาที/.exec(t);
  if (hourglass) {
    return segmentsPayload('helpful', 'แผนภาพนาฬิกาทราย',
      `มีนาฬิกาทราย 2 อันขนาด ${hourglass[1]} นาที และ ${hourglass[2]} นาที ต้องการจับเวลาให้ได้พอดี ${hourglass[3]} นาที วิธีเริ่มคือ ?`,
      [
        { label: 'อันที่ 1', length: Number(hourglass[1]), lengthLabel: `${hourglass[1]} นาที` },
        { label: 'อันที่ 2', length: Number(hourglass[2]), lengthLabel: `${hourglass[2]} นาที` },
      ], `เป้าหมาย ${hourglass[3]} นาที วิธีเริ่ม = ?`);
  }

  const fence = /ถนนตรงยาว\s*(\d[\d,]*)\s*เมตร\s*ปักเสาไฟห่างกันต้นละ\s*(\d[\d,]*)\s*เมตร/.exec(t);
  if (fence) {
    return make('geometry', 'helpful', 'แผนภาพการปักเสาตามแนวตรง',
      `ถนนตรงยาว ${fence[1]} เมตร ปักเสาไฟห่างกันต้นละ ${fence[2]} เมตร โดยปักทั้งต้นทางและปลายทาง ต้องใช้เสาไฟ ? ต้น`,
      {
        shape: 'line_segments',
        points: ['ต้นทาง', '?', 'ปลายทาง'],
        distances: [`${fence[2]} เมตร`, '?'],
        note: `ถนนยาว ${fence[1]} เมตร ห่างกันต้นละ ${fence[2]} เมตร จำนวนเสา = ? ต้น`,
      });
  }

  // Decimal length/quantity segments (rope, bottles, heights, basket)
  const decAmounts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(เมตร|ลิตร|กิโลกรัม)/g)]
    .map((m) => ({ value: Number(m[1]), unit: m[2], label: `${m[1]} ${m[2]}` }));
  if (decAmounts.length >= 2 && has(t, 'เหลือ', 'ต่อกัน', 'รวมกัน', 'มากกว่า', 'เตี้ยกว่า', 'หนัก')
    && has(ctx.topic + ctx.subtopic, 'ทศนิยม')) {
    const unit = decAmounts[0].unit;
    const same = decAmounts.filter((a) => a.unit === unit).slice(0, 4);
    if (same.length >= 2) {
      return segmentsPayload('helpful', 'แผนภาพปริมาณทศนิยมที่กำหนด',
        `ปริมาณที่กำหนดคือ ${same.map((a) => a.label).join(', ')} ค่าที่ถามคือ ?`,
        same.map((a, i) => ({ label: `จำนวนที่ ${i + 1}`, length: a.value, lengthLabel: a.label })),
        'ค่าที่ถาม = ?');
    }
  }
  return null;
}

/** Standard die faces given, opposite/rolled face stays '?'. */
function ruleDiceExtend(ctx: Ctx): InferredIllustration | null {
  const t = ctx.text;
  if (!t.includes('ลูกเต๋า')) return null;
  const top = /(?:หงายด้านแต้ม|หน้าด้านบนเป็นแต้ม)\s*(\d+)/.exec(t);
  if (!top) return null;
  const front = /หน้าด้านหน้า[^0-9]*?เป็นแต้ม\s*(\d+)/.exec(t);
  const left = /หน้าด้านซ้ายเป็นแต้ม\s*(\d+)/.exec(t);
  const faceLabels = [
    { symbol: `แต้ม ${top[1]}`, position: 'บน' },
    ...(front ? [{ symbol: `แต้ม ${front[1]}`, position: 'หน้า' }] : []),
    ...(left ? [{ symbol: `แต้ม ${left[1]}`, position: 'ซ้าย' }] : []),
  ];
  const ops = [...t.matchAll(/พลิกลูกเต๋าไปทางด้าน(หลัง|ขวา|ซ้าย|หน้า)[^.]*?(?:\d+\s*รอบ)?/g)].map((m) => m[0]);
  return make('geometry', 'must', 'ลูกเต๋ามาตรฐาน',
    `ลูกเต๋ามาตรฐานมีผลรวมแต้มบนหน้าตรงข้ามกันเท่ากับ 7 เสมอ หน้าด้านบนเป็นแต้ม ${top[1]}${front ? ` หน้าด้านหน้าเป็นแต้ม ${front[1]}` : ''}${left ? ` หน้าด้านซ้ายเป็นแต้ม ${left[1]}` : ''} แต้มที่ถามคือ ?`,
    {
      shape: 'cube', side: '?', width: '?', height: '?', l: '?', w: '?', h: '?',
      faceLabels, operations: ops,
      note: `ด้านบนแต้ม ${top[1]} แต้มที่ถาม = ?`,
    });
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

const RULES: Array<(ctx: Ctx) => InferredIllustration | null> = [
  ruleCubeNet,
  ruleSolidNet,
  ruleMagicSquareMatrix,
  ruleNumberMatrix,
  ruleRotationSequence,
  ruleGridTransform,
  ruleMirrorObject,
  ruleChart,
  ruleChartStatsExtend,
  ruleGrowthPairs,
  ruleSequence,
  ruleSequenceExtend,
  ruleInputOutputTable,
  ruleGridCounting,
  ruleGeometryExtend,
  ruleFoldMirrorCube,
  ruleDiceExtend,
  ruleGearsRoundTable,
  ruleSeatingExtend,
  ruleDirection,
  ruleDirectionExtend,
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
  ruleClockCalendarExtend,
  ruleFractionNumberLine,
  ruleFractionModel,
  ruleFractionExtend,
  ruleBarRatio,
  ruleRatioExtend,
  ruleBarPercent,
  rulePercentExtend,
  ruleVenn,
  ruleVennExtend,
  ruleProbabilityExtend,
  ruleDataList,
  ruleProportionExtend,
  ruleSegmentsExtend,
];

/**
 * Normalise legacy payload variants to the forms the current renderer
 * actually draws (variant 'sequence' / kind 'ratio' / kind 'percent' /
 * shape 'angle' with kind 'parallel_angles' otherwise fall through to a
 * generic fallback or a misleading default). Labels are untouched.
 */
function normalizeForRenderer(result: InferredIllustration): InferredIllustration {
  const data = { ...result.data };
  const variant = typeof data.variant === 'string' ? data.variant : '';

  if (result.type === 'aptitude_pattern') {
    if (variant === 'sequence' && Array.isArray(data.terms)) {
      const terms = (data.terms as unknown[]).map(String);
      const unknownCount = typeof data.unknownCount === 'number' ? data.unknownCount : 1;
      data.variant = 'number_sequence';
      data.numbers = terms.includes('?')
        ? terms
        : [...terms, ...Array.from({ length: unknownCount }, () => '?')];
    } else if (variant === 'round_table') {
      const seats = typeof data.seats === 'number' ? data.seats : 4;
      data.variant = 'number_sequence';
      data.numbers = Array.from({ length: Math.min(seats, 7) }, () => '?');
      data.note = `โต๊ะกลม ${seats} ที่นั่ง ตำแหน่งที่ถาม = ?`;
    } else if (variant === 'mirror_clock') {
      data.variant = 'number_sequence';
      data.numbers = [String(data.mirrorTime ?? '?'), '?'];
      data.note = 'เวลาจริง = ?';
    } else if (variant === 'mirror_word') {
      data.variant = 'number_sequence';
      data.numbers = [String(data.glyph ?? data.text ?? '?'), '?'];
      data.note = 'ภาพในกระจก = ?';
    } else if (variant === 'gears' && Array.isArray(data.gears)) {
      data.variant = 'number_sequence';
      data.numbers = [
        ...(data.gears as Array<Record<string, unknown>>)
          .map((g) => `${String(g.label)} ${String(g.teeth)}ซี่`),
        '?',
      ];
      data.note = 'เฟืองสุดท้ายหมุนทิศ ? ครบ ? รอบ';
    } else if (variant === 'spatial_grid' && typeof data.glyph === 'string') {
      const ops = Array.isArray(data.operations) ? (data.operations as unknown[]).map(String) : [];
      data.variant = 'number_sequence';
      data.numbers = [data.glyph, ...ops.slice(0, 2), '?'];
      data.note = 'ทิศที่ขาด้านสั้นชี้ไป = ?';
    } else if (variant === 'rotation_sequence'
      && Array.isArray(data.angles) && data.angles.length === 0
      && typeof data.startDirection === 'string') {
      const rotations = Array.isArray(data.rotations)
        ? (data.rotations as Array<Record<string, unknown>>)
          .map((r) => `${r.direction === 'clockwise' ? 'ตามเข็ม' : 'ทวนเข็ม'} ${String(r.degrees)}°`)
        : [];
      data.variant = 'number_sequence';
      data.numbers = [`ทิศ${data.startDirection}`, ...rotations.slice(0, 3), '?'];
      data.note = 'ทิศสุดท้าย = ?';
    }
  }

  if (result.type === 'bar_model') {
    if (data.kind === 'ratio' && Array.isArray(data.bars)) {
      data.kind = 'ratio_bar';
      data.parts = (data.bars as Array<Record<string, unknown>>).map((b) => ({
        label: String(b.label ?? ''),
        value: typeof b.units === 'number' ? b.units : 1,
        note: String(b.note ?? ''),
      }));
    } else if (data.kind === 'percent') {
      // Legacy bars + proportionalMode is the drawn form; kind 'percent'
      // would render a single 0% bar.
      delete data.kind;
    }
  }

  if (result.type === 'geometry') {
    if (data.shape === 'angle' && data.kind === 'parallel_angles') {
      data.shape = 'parallel_angles';
    }
    if (data.shape === 'composite') {
      if (data.width === undefined) data.width = '?';
      if (data.height === undefined) data.height = '?';
    }
    if (data.shape === 'net' && data.solid === 'cuboid') {
      data.kind = 'cuboid';
      data.w = data.cutSquare ?? '?';
      data.l = data.width ?? '?';
      data.h = data.height ?? '?';
    }
    if (data.shape === 'coordinate_grid') {
      const points = Array.isArray(data.points) ? data.points as Array<Record<string, unknown>> : [];
      const drawable = points.filter((p) => typeof p.x === 'number' && typeof p.y === 'number');
      if (drawable.length === 0) {
        const startCell = typeof data.startCell === 'string' ? data.startCell : undefined;
        data.points = [{ label: startCell ?? 'จุดเริ่มต้น', x: 0, y: 0 }];
        if (startCell && !data.note) data.note = `เริ่มที่ช่อง ${startCell} จะหยุดที่ช่อง ?`;
        if (data.compass && !data.note) data.note = 'ทิศที่ถาม = ?';
        if (!data.note) data.note = 'ค่าที่ถาม = ?';
      }
    }
  }

  if (result.type === 'fraction_number_line' && data.kind === 'circle') {
    data.kind = 'fraction_circle';
    delete data.label; // shaded fraction may itself be the asked value
  }

  if (result.type === 'chart_table' && data.kind === 'pie' && Array.isArray(data.slices)) {
    const slices = data.slices as Array<Record<string, unknown>>;
    const complete = slices.every((s) => typeof s.value === 'number')
      && Math.abs(slices.reduce((a, s) => a + (s.value as number), 0) - 100) < 0.01;
    if (complete) {
      data.bars = slices.map((s) => ({ label: String(s.label), value: s.value as number }));
      data.unit = '%';
    } else {
      // A remainder slice of unknown size cannot be drawn to scale;
      // the headers/rows table carries the givens faithfully.
      data.kind = 'table';
    }
  }

  return { ...result, data };
}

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
    if (result) return normalizeForRenderer(result);
  }
  return null;
}
