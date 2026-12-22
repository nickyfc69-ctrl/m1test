import type { IllustrationType } from '../../src/types/exam.ts';

/**
 * Illustration inference engine for SCIENCE + SOCIAL questions.
 *
 * Design contract
 * ---------------
 * - Input is the seeded question record. Only `subject/topic/subtopic/question`
 *   are read. `choices` (and therefore the answer key, which is not even part
 *   of the input) are NEVER used to build a diagram, so a diagram can only
 *   restate information the stem itself gives, plus generic schematic labels
 *   (compass points, states of matter, organ names, civics powers, ...).
 * - CRITICAL anti-reveal rules are enforced per rule below, e.g.:
 *   food chains keep a '?' slot instead of completing the chain; circuits are
 *   drawn exactly as described with no brightness/result annotation; maps show
 *   a compass and only positions the stem states; map scale is shown as given
 *   with the real distance left as '?'; force diagrams contain only the given
 *   forces (never the resultant); timelines plot only years/events printed in
 *   the stem; ordering questions get unordered/'?' schematics or null.
 * - When a stem references data that is not in the text (e.g. "จากตาราง..."
 *   with no numbers in the stem) or a diagram would risk being wrong or
 *   misleading, the engine returns null rather than inventing content.
 *
 * Data schema (renderer-facing, verified against QuestionIllustration.tsx)
 * --------------------------------------------------------------------------
 * Common: { kind, title, altText (Thai), notToScale?, note? }
 * - circuit:            { kind:'circuit', mode:'series'|'parallel'|'series_parallel',
 *                         bulbCount, batteries, voltage ('' when unstated, so the
 *                         renderer does not invent 3V), switch:'open'|'closed'
 *                         (only when the stem states it), switchLabel? }
 *                         There is no compare renderer: compared setups are
 *                         drawn as a chart_table instead of a fake series loop.
 * - science_experiment: special kinds plant{stages/labels+values},
 *                         water_cycle{labels{evaporation,condensation,
 *                         precipitation,collection}}, food_chain{chain<=5},
 *                         force{forces[{label,direction:'push'|'pull'}],objectLabel},
 *                         magnet{objects[]}, shadow{lightLabel,objectLabel,screenLabel},
 *                         states_of_matter{labels[3]}, lever{leftLabel,rightLabel,
 *                         fulcrumLabel}, pulley{loadLabel,pullLabel}. Every other
 *                         kind (experiment/ecosystem/weather/earth_moon_sun/...)
 *                         renders the legacy two-box leftLabel/leftDetail vs
 *                         rightLabel/rightDetail, so those fields must carry the
 *                         whole schematic. Extra fields are audit metadata only.
 * - human_body:         { kind:'human_body', system, steps[<=4], highlightIndex:-1 }
 * - chart_table:        { kind:'bar'|'line'|'pie'|'table'|'structure',
 *                         bars[{label,value}] (line/pie read bars, not points/slices),
 *                         headers+rows (table/structure), unit? }
 * - map_timeline:       { kind:'compass'|'map'|'region'|'timeline',
 *                         compass{direction?,centerLabel}, map{places[{label,x,y}],
 *                         riverLabel?} (no places -> fallback, so scale/legend/
 *                         region schematics use chart_table), region{regions[]},
 *                         timeline{events[{year,label}]<=6} }
 *
 * Extension pass (none rows): suitable-but-missed stems get stem-only
 * schematics -- classification/comparison tables with a '?' column, cause/
 * process two-boxes with the asked result as '?', and masked target steps.
 * Pure recall whose only possible diagram would label the answer is skipped.
 */

export interface ScienceSocialQuestionInput {
  id: string;
  subject: string;
  topic: string;
  subtopic: string;
  question: string;
  choices: string[];
}

export type IllustrationCategory = 'must' | 'helpful';

export interface InferredIllustration {
  type: IllustrationType;
  data: Record<string, unknown>;
  category: IllustrationCategory;
}

/* ------------------------------------------------------------------ helpers */

const THAI_DIGITS: Record<string, string> = {
  '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4',
  '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9',
};

const norm = (s: string): string =>
  (s || '').replace(/[๐-๙]/g, (d) => THAI_DIGITS[d] ?? d).replace(/−/g, '-').replace(/\s+/g, ' ').trim();

const has = (text: string, re: RegExp): boolean => re.test(text);

const WORD_NUMBERS: Record<string, number> = {
  หนึ่ง: 1, สอง: 2, สาม: 3, สี่: 4, ห้า: 5, หก: 6, เจ็ด: 7, แปด: 8, เก้า: 9, สิบ: 10,
};

/** Count of a noun: "หลอดไฟ 2 ดวง" / "หลอดไฟสองดวง" / "2 ดวง" near keyword. */
function countNear(text: string, keyword: RegExp, unit: string): number | null {
  const kw = `(?:${keyword.source})`;
  const digit = new RegExp(`${kw}[^0-9]{0,24}?(\\d+)\\s*${unit}`);
  const m1 = text.match(digit);
  if (m1) return parseInt(m1[1], 10);
  const word = new RegExp(`${kw}[^0-9]{0,16}?(${Object.keys(WORD_NUMBERS).join('|')})\\s*${unit}`);
  const m2 = text.match(word);
  if (m2) return WORD_NUMBERS[m2[1]] ?? null;
  const before = new RegExp(`(\\d+)\\s*${unit}[^0-9]{0,16}?${kw}`);
  const m3 = text.match(before);
  if (m3) return parseInt(m3[1], 10);
  return null;
}

const clip = (s: string, max = 42): string => {
  const t = norm(s).replace(/["“”]/g, '');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Question asks for an ordering / sequence (diagrams must not show the order). */
const asksOrder = (q: string): boolean =>
  has(q, /เรียงลำดับ|ลำดับ(ที่)?ถูกต้อง|ลำดับขั้นตอน|ขั้นตอนใด(เกิด)?ก่อน|เกิดก่อนหลัง|ก่อนและหลัง|ตามลำดับ/);

/** Question asks to identify/name the thing a generic diagram would label. */
const asksIdentify = (q: string): boolean =>
  has(q, /คือข้อใด|คืออะไร|เรียกว่าอะไร|กระบวนการใด|อวัยวะใด|หน่วยงานใด|ภูมิภาคใด|ภาคใด|ทิศใด|ลำดับใด|สถานะใด|เป็นอย่างไร|จะเกิดอะไรขึ้น|ผลที่เกิดขึ้น/);

interface Ctx {
  q: string; // normalized question
  topic: string;
  subtopic: string;
  all: string; // topic + subtopic + question
  subject: string;
}

const make = (
  type: IllustrationType,
  category: IllustrationCategory,
  data: Record<string, unknown>,
): InferredIllustration => ({ type, category, data });

/** Terms from `list` that actually appear in the stem, in stem order. */
function termsIn(q: string, list: string[]): string[] {
  return list
    .map((name) => ({ name, idx: q.indexOf(name) }))
    .filter((x) => x.idx >= 0)
    .sort((a, b) => a.idx - b.idx || b.name.length - a.name.length)
    .map((x) => x.name)
    .filter((name, i, arr) => arr.indexOf(name) === i)
    // drop a short term contained in an earlier longer one (เกลือ in เกลือแกง)
    .filter((name, i, arr) => !arr.slice(0, i).some((prev) => prev.includes(name)));
}

/** Legacy two-box science_experiment schematic (the only generic renderer). */
function twoBox(
  title: string,
  leftLabel: string,
  leftDetail: string,
  rightLabel: string,
  rightDetail: string,
  note: string,
  category: IllustrationCategory = 'helpful',
  kind = 'experiment',
): InferredIllustration {
  return make('science_experiment', category, {
    kind,
    title,
    leftLabel: clip(leftLabel, 30),
    leftDetail: clip(leftDetail, 44),
    rightLabel: clip(rightLabel, 30),
    rightDetail: clip(rightDetail, 44),
    notToScale: true,
    note,
    altText: `${title} แสดง ${clip(leftLabel, 30)} ${clip(leftDetail, 44)} เทียบกับ ${clip(rightLabel, 30)} ${clip(rightDetail, 44)} โดยส่วนที่เป็นคำตอบแสดงเป็นเครื่องหมายคำถาม`,
  });
}

/** chart_table table/structure schematic; '?' cells are the asked values. */
function tableIllus(
  title: string,
  headers: string[],
  rows: string[][],
  note: string,
  category: IllustrationCategory = 'helpful',
  kind: 'table' | 'structure' = 'table',
): InferredIllustration {
  return make('chart_table', category, {
    kind,
    title,
    headers,
    rows: rows.slice(0, 10),
    notToScale: true,
    note,
    altText: `${title} แสดง ${rows.slice(0, 10).map((r) => r.join(' ')).join(' ')} โดยช่องที่เป็นคำตอบแสดงเป็นเครื่องหมายคำถาม`,
  });
}

/** First clause of the stem, for restating a stated scenario/setup. */
const scenarioOf = (q: string, max = 64): string => {
  const first = q.split(/ข้อใด|เพราะเหตุใด|จะเป็นอย่างไร|คืออะไร|เรียกว่าอะไร|เท่าใด|หรือไม่/)[0];
  // Stems starting with เหตุใด...: the scenario follows the question word.
  const cleaned = first.replace(/^เหตุใด\s*/, '').trim();
  return clip(cleaned.length >= 8 ? cleaned : q, max);
};

/* ------------------------------------------------------------------ circuit */

function inferCircuit(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const circuitContext =
    has(q, /วงจรไฟฟ้า|วงจรเปิด|วงจรปิด|ลัดวงจร/) ||
    (has(q, /วงจร/) && has(q, /ถ่าน|หลอด|กระแสไฟฟ้า|ความต้านทาน|โวลต์|โอห์ม|เซลล์ไฟฟ้า/)) ||
    (has(q, /หลอดไฟ|หลอดไฟฟ้า/) && has(q, /อนุกรม|ขนาน|สวิตช์|ถ่านไฟฉาย|แบตเตอรี่|สายไฟ|ต่อหลอด|ต่อวงจร|ต่อกับ/)) ||
    (has(q, /สวิตช์/) && has(q, /หลอด|วงจร|ไฟฟ้า/)) ||
    (has(q, /ถ่านไฟฉาย|แบตเตอรี่|เซลล์ไฟฟ้า/) && has(q, /หลอดไฟ|วงจร|ต่อกับ|สายไฟ/));
  if (!circuitContext) return null;
  // Symbol-identification and electrical-safety stems: a labelled circuit
  // would either reveal the symbol's meaning or add nothing. Skip.
  if (has(q, /สัญลักษณ์/) && asksIdentify(q)) return null;
  if (has(q, /ไฟฟ้าดูด|ป้องกันอันตราย|วิธีป้องกัน/) && !has(q, /อนุกรม|ขนาน|สวิตช์/)) return null;
  if (has(q, /ประจุไฟฟ้า|ถูด้วยผ้า|ไม้บรรทัดพลาสติก.*ถู/) && !has(q, /วงจร/)) return null;

  const series = has(q, /อนุกรม/);
  const parallel = has(q, /ขนาน/) && !has(q, /เส้นใบเรียงขนาน|เรียงขนานกัน/);
  const bulbs = countNear(q, /หลอดไฟ|หลอดไฟฟ้า/, 'ดวง')
    ?? (has(q, /หลอดไฟแต่ละ|หลอดไฟฟ้าแต่ละ|หลอดไฟหลาย|หลอดไฟฟ้าหลาย|ภายในบ้าน|บ้านพักอาศัย/) ? 2 : 1);
  // "จำนวน 3 ก้อน" describes the setup; a later "ใช้ถ่านเพียง 1 ก้อน" is only
  // the comparison baseline, so the explicit count wins.
  const batteries = (q.match(/จำนวน\s*(\d+)\s*ก้อน/) ? Number(q.match(/จำนวน\s*(\d+)\s*ก้อน/)![1]) : null)
    ?? countNear(q, /ถ่านไฟฉาย|ถ่าน|แบตเตอรี่/, 'ก้อน')
    ?? (has(q, /ถ่าน/) && q.match(/(\d+)\s*ก้อน/) ? Number(q.match(/(\d+)\s*ก้อน/)![1]) : null)
    ?? 1;
  const voltMatch = q.match(/(\d+(?:\.\d+)?)\s*โวลต์/);
  const voltage = voltMatch ? `${voltMatch[1]} V` : undefined;
  const switchPresent = has(q, /สวิตช์/);
  const switchState = has(q, /ปิดสวิตช์|สวิตช์ปิด|กดสวิตช์/) ? 'closed'
    : has(q, /เปิดสวิตช์|สวิตช์เปิด|วงจรเปิด/) ? 'open' : 'unspecified';
  const testObjectSlot = has(q, /วงจรเปิด/) && has(q, /แตะเชื่อม|ต่อคั่น|นำวัตถุ|ช่องว่าง/);
  const reversedBattery = has(q, /กลับขั้ว/)
    ? (q.match(/ใส่(ก้อนกลาง|ก้อนที่\s*\d+|ก้อนแรก|ก้อนสุดท้าย)กลับขั้ว/)?.[1] ?? 'หนึ่งก้อน')
    : undefined;

  const bulbCount = Math.max(1, Math.min(6, bulbs));
  const batteryCount = Math.max(1, Math.min(6, batteries));
  const resistance = q.match(/ความต้านทาน\s*(\d+(?:\.\d+)?)\s*โอห์ม/)?.[1];
  const base: Record<string, unknown> = {
    kind: 'circuit',
    title: 'แผนภาพวงจรไฟฟ้าตามที่โจทย์กำหนด',
    bulbCount,
    batteries: batteryCount,
    // '' suppresses the renderer's invented 3V default when unstated.
    voltage: voltage ?? '',
    notToScale: true,
    note: resistance
      ? `หลอดไฟมีความต้านทาน ${resistance} โอห์มตามโจทย์ ไม่แสดงกระแสไฟฟ้าที่เป็นคำตอบ`
      : 'แสดงเฉพาะการต่อตามที่โจทย์กำหนด ไม่แสดงผลความสว่าง',
  };
  // Renderer only draws a switch from the string form, and only a stated
  // open/closed state may be drawn; an unspecified switch stays undrawn.
  if (switchState === 'open' || switchState === 'closed') {
    base.switch = switchState;
    base.switchLabel = testObjectSlot ? 'ช่องว่างสำหรับทดสอบวัตถุ' : 'สวิตช์';
  }
  if (testObjectSlot) base.testObjectSlot = true;
  if (reversedBattery) base.reversedBattery = clip(reversedBattery, 20);

  // Compared setups have no circuit renderer (mode:'compare' would draw a
  // series loop), so list the stated setups in a table, results as '?'.
  const compareTable = (rows: string[][]): InferredIllustration =>
    tableIllus(
      'ตารางเปรียบเทียบการต่อวงจรไฟฟ้าตามโจทย์',
      ['ชุดวงจร', 'แบบการต่อ', 'หลอดไฟ', 'ถ่านไฟฉาย', 'ผลที่ต้องพิจารณา'],
      rows,
      'แสดงเฉพาะแบบการต่อและจำนวนอุปกรณ์ตามโจทย์ ไม่แสดงผลความสว่าง',
      'must',
    );
  if (!series && !parallel && has(q, /แบบใด|ต่อแบบใด|นิยมต่อ.*แบบ/)) {
    return compareTable([
      ['แบบที่ 1', 'อนุกรม', `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?'],
      ['แบบที่ 2', 'ขนาน', `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?'],
    ]);
  }
  if (series && parallel) {
    const batterySeriesOnly = has(q, /ถ่าน[^.]{0,40}แบบอนุกรม/) && !has(q, /หลอด[^.]{0,30}(อนุกรม|ขนาน)/);
    if (!batterySeriesOnly) {
      const labels = [...q.matchAll(/ชุด\s*([ABกข])[^.]{0,40}?แบบ(อนุกรม|ขนาน)/g)]
        .map((m) => [`ชุด ${m[1]}`, m[2], `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?']);
      return compareTable(labels.length >= 2 ? labels.slice(0, 2) : [
        ['แบบที่ 1', 'อนุกรม', `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?'],
        ['แบบที่ 2', 'ขนาน', `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?'],
      ]);
    }
  }
  // Connection type unstated with several bulbs: a loop drawing would imply
  // series, so tabulate the stated counts instead.
  if (!series && !parallel && bulbCount > 1) {
    return compareTable([['วงจรตามโจทย์', '?', `${bulbCount} ดวง`, `${batteryCount} ก้อน`, '?']]);
  }

  const mode = parallel ? 'parallel' : 'series';
  if (series && has(q, /ถ่าน[^.]{0,40}แบบอนุกรม/)) base.batteryConnection = 'series';
  const modeTh = mode === 'parallel' ? 'แบบขนาน' : series ? 'แบบอนุกรม' : 'วงจรอย่างง่าย';
  return make('circuit', 'must', {
    ...base,
    mode,
    altText: `แผนภาพวงจรไฟฟ้า${modeTh} หลอดไฟ ${bulbCount} ดวง ถ่านไฟฉาย ${batteryCount} ก้อน${voltage ? ` ${voltage}` : ''}${resistance ? ` หลอดไฟมีความต้านทาน ${resistance} โอห์ม` : ''}${switchPresent ? ' มีสวิตช์' : ''} ไม่แสดงผลความสว่างหรือกระแสไฟฟ้าที่เป็นคำตอบ`,
  });
}

/* ---------------------------------------------------------------- food chain */

const ORGANISMS = [
  'แพลงก์ตอนพืช', 'แพลงก์ตอนสัตว์', 'ต้นข้าว', 'ข้าว', 'หญ้า', 'สาหร่าย', 'พืชน้ำ', 'ต้นไม้',
  'ตั๊กแตน', 'หนอน', 'ผีเสื้อ', 'ผึ้ง', 'กระต่าย', 'กบ', 'งู', 'เหยี่ยว', 'นกกระยาง', 'นก',
  'กุ้งฝอย', 'กุ้ง', 'ปลาเล็ก', 'ปลาทูน่า', 'ปลาช่อน', 'ปลาการ์ตูน', 'ปลา', 'สุนัขจิ้งจอก', 'เสือ', 'สิงโต',
  'กวาง', 'หนู', 'แมว', 'ไก่', 'เป็ด', 'วัว', 'แพะ', 'จุลินทรีย์', 'เห็ด', 'แบคทีเรีย', 'คน',
  'ลูกน้ำ', 'ปลวก', 'โพรโทซัว', 'โปรโตซัว', 'กาฝาก', 'ต้นมะม่วง', 'ดอกไม้ทะเล', 'ดอกไม้',
  'พยาธิ', 'เห็บ', 'หมัด', 'รา', 'ยีสต์', 'ไส้เดือน', 'หอย', 'ปู', 'เต่า', 'ช้าง', 'ม้า', 'หมู',
  'ต้นหญ้า', 'ใบไม้', 'ผลไม้', 'เมล็ดพืช', 'ซากพืช', 'ซากสัตว์', 'แมลง', 'แมงมุม', 'ค้างคาว',
];

function parseChains(q: string): string[][] {
  const chains: string[][] = [];
  for (const segment of q.split(/และ(?=\s*[ก-๙A-Za-z][^→]{0,30}→)|;/)) {
    if (!segment.includes('→')) continue;
    const nodes = segment
      .split('→')
      .map((raw) => {
        let n = norm(raw);
        n = n.replace(/^.*?(?:โซ่อาหาร|สายใยอาหาร)[^:：]*[:：]\s*/, '');
        n = n.replace(/^(พิจารณา|ใน|จาก|คือ|ได้แก่)\s*/, '');
        n = n.split(/หาก|เมื่อ|ตามกฎ|เพราะ|ข้อใด|สิ่งมีชีวิตใด|ผลกระทบ/)[0];
        n = n.replace(/[:：,，.。\s]+$/, '').trim();
        return n;
      })
      .filter((n) => n.length >= 1 && n.length <= 26 && !/\d{2,}/.test(n));
    if (nodes.length >= 2) chains.push(nodes.slice(0, 7));
  }
  return chains;
}

/** Prose eating relations: "สาหร่ายถูกกินโดยลูกน้ำ ลูกน้ำถูกปลาเล็กกิน". */
function parseProseChain(q: string): string[] | null {
  const rels: Array<[string, string]> = [];
  const orgAlt = [...ORGANISMS].sort((a, b) => b.length - a.length).join('|');
  for (const m of q.matchAll(new RegExp(`(${orgAlt})ถูกกินโดย(${orgAlt})`, 'g'))) rels.push([m[1], m[2]]);
  for (const m of q.matchAll(new RegExp(`(${orgAlt})ถูก(${orgAlt})กิน`, 'g'))) rels.push([m[1], m[2]]);
  for (const m of q.matchAll(new RegExp(`(${orgAlt})กิน(${orgAlt})`, 'g'))) {
    if (!rels.some(([a, b]) => a === m[2] && b === m[1])) rels.push([m[2], m[1]]);
  }
  if (rels.length < 2) return null;
  const chain = [rels[0][0], rels[0][1]];
  for (const [prey, predator] of rels.slice(1)) {
    if (chain[chain.length - 1] === prey && !chain.includes(predator)) chain.push(predator);
    else if (chain[0] === predator && !chain.includes(prey)) chain.unshift(prey);
  }
  return chain.length >= 3 ? chain : null;
}

function inferFoodChain(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const mentioned = has(q, /โซ่อาหาร|สายใยอาหาร/);
  // Arrow notation alone is not a food chain (e.g. dichotomous keys): without
  // an explicit mention, require nodes that are known organisms.
  const chains = parseChains(q).filter(
    (chain) => mentioned || chain.filter((n) => ORGANISMS.some((o) => n.includes(o))).length >= 2,
  );
  const prose = chains.length === 0 ? parseProseChain(q) : null;
  if (!mentioned && chains.length === 0 && !prose) return null;
  // Definition-only stems (what a food web means) have no chain to draw.
  if (has(q, /หมายความว่า|ความหมายของ|อธิบายความหมาย/) && chains.length === 0 && !prose) return null;

  let chain: string[] | null = chains[0] ?? prose;
  if (!chain) {
    // No stated eating order: never invent one from stem order. Tabulate the
    // organisms the stem names with their role left as '?'.
    const found = termsIn(q, ORGANISMS);
    if (found.length >= 2) {
      return tableIllus(
        'ตารางสิ่งมีชีวิตในโซ่อาหารตามโจทย์',
        ['สิ่งมีชีวิตที่โจทย์กล่าวถึง', 'บทบาทในโซ่อาหาร'],
        found.slice(0, 7).map((name) => [name, '?']),
        'แสดงเฉพาะสิ่งมีชีวิตที่โจทย์กล่าวถึง ไม่เรียงลำดับการกินและไม่ระบุบทบาทที่เป็นคำตอบ',
        'must',
      );
    }
    if (found.length === 1 && has(q, /ผู้ผลิต|ผู้บริโภค|ผู้ย่อยสลาย/)) {
      return twoBox('แผนภาพบทบาทในโซ่อาหารตามโจทย์', found[0], 'สิ่งมีชีวิตที่โจทย์กล่าวถึง',
        'บทบาทในโซ่อาหาร', '?', 'ไม่ระบุบทบาทที่เป็นคำตอบ', 'must', 'ecosystem');
    }
    return null; // completing a chain from knowledge would reveal the answer
  }

  // Asking for the next organism: keep an explicit '?' slot, never complete it.
  if (has(q, /ต่อไป|ถัดไป|ลำดับถัดไป|ผู้บริโภคลำดับต่อไป/) && chain[chain.length - 1] !== '?') {
    chain = [...chain, '?'];
  }
  const removedMatch =
    q.match(/กำจัด\s*"?([ก-๙A-Za-z]{2,20})"?/) ||
    q.match(/"([ก-๙A-Za-z]{2,20})"\s*(?:ตายหมด|ลดจำนวน|หายไป)/) ||
    q.match(/([ก-๙]{2,16})(?:ในระบบนิเวศนี้)?ลดจำนวนลง/);
  const removed = removedMatch && chain.includes(removedMatch[1]) ? removedMatch[1] : undefined;

  // Renderer shows at most 5 boxes; longer stated chains go in a table.
  if (chain.length > 5) {
    return tableIllus(
      'ตารางโซ่อาหารตามโจทย์',
      ['ลำดับในโซ่ตามโจทย์', 'สิ่งมีชีวิต'],
      chain.map((name, i) => [String(i + 1), name]),
      'แสดงเฉพาะลำดับการกินที่โจทย์ให้ไว้เท่านั้น',
      'must',
    );
  }
  return make('science_experiment', 'must', {
    kind: 'food_chain',
    title: has(q, /สายใยอาหาร/) ? 'แผนภาพสายใยอาหารตามโจทย์' : 'แผนภาพโซ่อาหารตามโจทย์',
    chain,
    ...(chains.length > 1 ? { chains } : {}),
    ...(removed ? { removed } : {}),
    leftLabel: chain[0],
    rightLabel: chain[chain.length - 1],
    leftDetail: 'จุดเริ่มต้นของโซ่ตามโจทย์',
    rightDetail: chain[chain.length - 1] === '?' ? 'ช่องที่ต้องพิจารณา' : 'ปลายโซ่ตามโจทย์',
    notToScale: true,
    note: 'ลูกศรแสดงทิศทางการถ่ายทอดอาหารตามที่โจทย์ให้ไว้เท่านั้น',
    altText: `แผนภาพโซ่อาหาร ${chain.join(' ไปยัง ')}${removed ? ` โดย ${removed} เป็นสิ่งมีชีวิตที่โจทย์ระบุว่าลดจำนวนลง` : ''}`,
  });
}

/* --------------------------------------------------------------- water cycle */

function inferWaterCycle(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const explicit = has(q, /วัฏจักรน้ำ/);
  const implied = has(q, /ระเหย/) && has(q, /ควบแน่น/) && has(q, /เมฆ|ฝน/);
  if (!explicit && !implied) return null;

  const stages = ['การระเหย', 'การควบแน่น', 'หยาดน้ำฟ้า (ฝน)', 'การรวมตัวและไหลกลับสู่แหล่งน้ำ'];
  // The water_cycle renderer always draws the cycle arrows and a labelled
  // sun, so ordering / energy-source questions must not use that kind.
  if (asksOrder(q)) {
    const unordered = [...stages].sort((a, b) => a.localeCompare(b, 'th'));
    return tableIllus(
      'ตารางกระบวนการในวัฏจักรน้ำ (ไม่เรียงลำดับ)',
      ['กระบวนการ', 'ลำดับที่เกิด'],
      unordered.map((s) => [s, '?']),
      'แสดงชื่อกระบวนการโดยไม่เรียงลำดับก่อนหลัง',
      'must',
    );
  }
  if (has(q, /พลังงาน[^.]{0,30}(มาจาก|หลัก)|ขับเคลื่อน[^.]{0,30}มาจาก|แหล่งพลังงานใด/)) {
    return twoBox('แผนภาพวัฏจักรน้ำตามโจทย์', 'วัฏจักรน้ำ', 'การระเหย การควบแน่น และฝน',
      'แหล่งพลังงานที่ขับเคลื่อน', '?', 'ไม่ระบุแหล่งพลังงานที่เป็นคำตอบ', 'must');
  }
  // Renderer reads labels{...}; mask the described stage there, not in stages.
  const labels = { evaporation: 'การระเหย', condensation: 'การควบแน่น', precipitation: 'ฝนตก', collection: 'แหล่งน้ำ' };
  let note = 'ภาพเชิงแผนภาพ ไม่ตามมาตรส่วน';
  if (has(q, /กระบวนการใด|ขั้นตอนใด|เรียกว่าอะไร|คือกระบวนการใด/)) {
    if (has(q, /ไอน้ำ[^.]{0,40}(ละออง|เมฆ|อากาศเย็น)/)) labels.condensation = '?';
    else if (has(q, /(น้ำ|ของเหลว)[^.]{0,30}กลายเป็นไอน้ำ|ระเหยจาก/)) labels.evaporation = '?';
    else if (has(q, /ตกลงมา|หยดน้ำ[^.]{0,20}ฝน/)) labels.precipitation = '?';
    else { labels.evaporation = '?'; labels.condensation = '?'; labels.precipitation = '?'; }
    note = 'ช่องเครื่องหมายคำถามคือกระบวนการที่โจทย์ถาม';
  }
  return make('science_experiment', 'must', {
    kind: 'water_cycle',
    title: 'แผนภาพวัฏจักรน้ำ',
    labels,
    stages,
    leftLabel: 'แหล่งน้ำบนผิวโลก',
    rightLabel: 'เมฆและฝน',
    leftDetail: 'จุดเริ่มต้นตามโจทย์',
    rightDetail: 'พิจารณากระบวนการที่เกี่ยวข้อง',
    notToScale: true,
    note,
    altText: `แผนภาพวัฏจักรน้ำ แสดง${labels.evaporation} ${labels.condensation} ${labels.precipitation} และ${labels.collection} เป็นภาพเชิงแผนภาพไม่ตามมาตรส่วน${note.includes('เครื่องหมายคำถาม') ? ' โดยกระบวนการที่โจทย์ถามแสดงเป็นเครื่องหมายคำถาม' : ''}`,
  });
}

/* ------------------------------------------------------------ states of matter */

function inferStatesOfMatter(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (has(q, /โครงสร้างภายในโลก|ชั้นเปลือกโลก|แก่นโลก/)) return null;
  const processWords = /หลอมเหลว|แข็งตัว|ระเหิดกลับ|ระเหิด|ควบแน่น|ระเหย|เดือด|เยือกแข็ง/;
  const explicit = has(q, /เปลี่ยนสถานะ|สถานะของสสาร|สถานะของสาร|การเปลี่ยนแปลงสถานะ|3\s*สถานะ|สามสถานะ|อนุภาคของสสาร|จุดเดือด|จุดหลอมเหลว/)
    || (has(q, /สถานะ/) && has(q, /ของแข็ง|ของเหลว|แก๊ส|สสาร|สาร/));
  if (!explicit && !(has(q, processWords) && has(q, /ของแข็ง|ของเหลว|แก๊ส|ไอน้ำ|น้ำแข็ง|ความร้อน/))) return null;
  // Sound-speed-by-state stems are handled by the sound rule, not particles.
  if (has(q, /เสียง/) && has(q, /ตัวกลาง|เดินทาง/)) return null;
  if (has(q, /วัฏจักรน้ำ/)) return null; // handled by water cycle

  const states = ['ของแข็ง', 'ของเหลว', 'แก๊ส'];
  const PROCESS_MAP: Array<[RegExp, string, string, string]> = [
    [/หลอมเหลว/, 'ของแข็ง', 'ของเหลว', 'การหลอมเหลว'],
    [/แข็งตัว|เยือกแข็ง/, 'ของเหลว', 'ของแข็ง', 'การแข็งตัว'],
    [/ระเหย|เดือด/, 'ของเหลว', 'แก๊ส', 'การระเหย/การเดือด'],
    [/ควบแน่น/, 'แก๊ส', 'ของเหลว', 'การควบแน่น'],
    [/ระเหิดกลับ/, 'แก๊ส', 'ของแข็ง', 'การระเหิดกลับ'],
    [/ระเหิด(?!กลับ)/, 'ของแข็ง', 'แก๊ส', 'การระเหิด'],
  ];
  const named = PROCESS_MAP.filter(([re]) => has(q, re));
  // If the stem asks which process / heat absorbed-or-released / from-to states,
  // arrows stay unlabelled so the classification is not given away.
  const asksClassification = has(q, /กระบวนการใด|ข้อใด|ดูดความร้อน|คายความร้อน|จากสถานะใด|ไปเป็นสถานะใด|เรียกว่าอะไร/);
  const transitions = asksClassification || named.length === 0
    ? [
        { from: 'ของแข็ง', to: 'ของเหลว', label: '?' },
        { from: 'ของเหลว', to: 'แก๊ส', label: '?' },
        { from: 'แก๊ส', to: 'ของเหลว', label: '?' },
        { from: 'ของเหลว', to: 'ของแข็ง', label: '?' },
      ]
    : named.slice(0, 3).map(([, from, to, label]) => ({ from, to, label }));

  const temps = [...q.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:°C|องศาเซลเซียส)/g)].map((m) => `${m[1]}°C`);
  // Renderer labels the three particle boxes from labels[3]. When the stem
  // asks which state something is, those labels would hand over the mapping.
  const asksStateName = has(q, /สถานะใด|เป็นสถานะ|จัดเป็นสถานะ|สถานะอะไร/)
    && !has(q, /จากสถานะ|ไปเป็นสถานะ|เปลี่ยนจาก/);
  const labels = asksStateName ? ['?', '?', '?'] : states;
  return make('science_experiment', 'must', {
    kind: 'states_of_matter',
    title: 'แผนภาพอนุภาคและการเปลี่ยนสถานะของสสาร',
    labels,
    states,
    transitions,
    ...(temps.length ? { temperatures: [...new Set(temps)].slice(0, 4) } : {}),
    leftLabel: 'ของแข็ง',
    rightLabel: 'แก๊ส',
    leftDetail: 'สถานะหนึ่งของสสาร',
    rightDetail: 'อีกสถานะหนึ่งของสสาร',
    notToScale: true,
    note: asksStateName
      ? 'แสดงการจัดเรียงอนุภาคโดยไม่ระบุชื่อสถานะที่เป็นคำตอบ'
      : 'แสดงอนุภาคของสามสถานะ ไม่ระบุชื่อกระบวนการหรือการดูด/คายความร้อนที่เป็นคำตอบ',
    altText: asksStateName
      ? 'แผนภาพการจัดเรียงอนุภาคของสสารสามแบบ โดยไม่ระบุชื่อสถานะที่เป็นคำตอบ'
      : `แผนภาพอนุภาคของสสารสามสถานะ ได้แก่ ${states.join(' ')} โดยไม่ระบุชื่อกระบวนการเปลี่ยนสถานะที่เป็นคำตอบ`,
  });
}

/* ------------------------------------------------------- magnet / shadow / lever */

function inferMagnet(c: Ctx): InferredIllustration | null {
  const q = c.q;
  // Electromagnet described without naming it: coil + iron nail + battery.
  const coilSetup = has(q, /พันลวด|ขดลวด/) && has(q, /ตะปู|แกนเหล็ก/) && has(q, /ถ่าน|แบตเตอรี่|กระแสไฟฟ้า/);
  if (!has(q, /แม่เหล็ก/) && !coilSetup) return null;
  if (has(q, /เข็มทิศ/) && !has(q, /แท่งแม่เหล็ก|แม่เหล็กไฟฟ้า/) && !coilSetup) return null;
  if (has(q, /สนามแม่เหล็กโลก|โครงสร้างภายในโลก/)) return null;
  const electromagnet = has(q, /แม่เหล็กไฟฟ้า/) || coilSetup;
  const poles = [...q.matchAll(/ขั้ว(เหนือ|ใต้)/g)].map((m) => `ขั้ว${m[1]}`);
  const broken = has(q, /หักครึ่ง|ตัด.*แม่เหล็ก|แบ่งแท่งแม่เหล็ก/);
  const objects = termsIn(q, ['คลิปกระดาษ', 'ตะปูเหล็ก', 'เข็มหมุด', 'เหรียญ', 'ไม้', 'พลาสติก', 'ยางลบ', 'กระดาษ', 'อะลูมิเนียม', 'ทองแดง']);
  if (electromagnet) {
    // Horseshoe-magnet renderer would misdraw this; use the two-box setup.
    const asksName = has(q, /เรียกว่าอะไร|อุปกรณ์นี้คือ|ชื่ออุปกรณ์/);
    return twoBox(
      asksName ? 'แผนภาพอุปกรณ์ตามที่โจทย์กำหนด' : 'แผนภาพแม่เหล็กไฟฟ้าตามโจทย์',
      'ขดลวดทองแดงพันตะปูเหล็ก', 'ต่อกับถ่านไฟฉายตามโจทย์',
      objects.includes('คลิปกระดาษ') ? 'คลิปกระดาษ' : 'วัตถุที่นำมาทดสอบ',
      has(q, /ดูด.*ได้|ดูดคลิป/) ? 'ผลตามที่โจทย์ระบุ' : '?',
      asksName ? 'ไม่ระบุชื่ออุปกรณ์ที่เป็นคำตอบ' : 'แสดงเฉพาะชุดอุปกรณ์ตามโจทย์ ไม่แสดงวิธีทำให้ดูดแรงขึ้นที่เป็นคำตอบ',
      'must',
    );
  }
  if (broken) {
    // Renderer always labels N/S, which would label the halves' poles.
    return twoBox('แผนภาพแท่งแม่เหล็กที่ถูกแบ่งตามโจทย์', 'แท่งแม่เหล็กส่วนที่ 1', 'ขั้ว: ?',
      'แท่งแม่เหล็กส่วนที่ 2', 'ขั้ว: ?', 'ไม่ระบุขั้วของแต่ละส่วนที่เป็นคำตอบ', 'must', 'experiment');
  }
  // Asking which pole, with no pole named in the stem: N/S labels would answer.
  if (poles.length === 0 && has(q, /ขั้วใด|ขั้วอะไร|ปลายใดเป็นขั้ว/)) {
    return twoBox('แผนภาพแท่งแม่เหล็กตามโจทย์', 'ปลายด้านหนึ่ง', 'ขั้ว: ?',
      'ปลายอีกด้านหนึ่ง', 'ขั้ว: ?', 'ไม่ระบุขั้วที่เป็นคำตอบ', 'must', 'experiment');
  }
  return make('science_experiment', 'must', {
    kind: 'magnet',
    title: 'แผนภาพแท่งแม่เหล็กตามโจทย์',
    objects: objects.slice(0, 4),
    poles: poles.slice(0, 4),
    leftLabel: 'แท่งแม่เหล็กแท่งที่ 1',
    rightLabel: 'แท่งแม่เหล็กแท่งที่ 2',
    leftDetail: poles[0] ?? 'พิจารณาขั้วตามโจทย์',
    rightDetail: poles[1] ?? 'พิจารณาขั้วตามโจทย์',
    notToScale: true,
    note: 'แสดงเฉพาะขั้วและวัตถุที่โจทย์ระบุ ไม่แสดงผลการดูดหรือผลัก',
    altText: `แผนภาพแท่งแม่เหล็ก${poles.length ? ` ขั้วที่โจทย์ระบุคือ ${poles.join(' และ ')}` : ''}${objects.length ? ` วัตถุที่โจทย์กล่าวถึงคือ ${objects.join(' ')}` : ''} ไม่แสดงผลการดูดหรือผลัก`,
  });
}

function inferShadow(c: Ctx): InferredIllustration | null {
  const q = c.q.replace(/กระจกเงา/g, 'กระจก');
  if (!has(q, /เงา/) || has(q, /เงาะ|เงื่อนไข/)) return null;
  if (!has(q, /ฉาก|วัตถุทึบแสง|แหล่งกำเนิดแสง|ไฟฉาย|แสงอาทิตย์|ดวงอาทิตย์|ผนัง|พื้น|เวลา|เช้า|เที่ยง|เย็น|บ่าย/)) return null;
  // Eclipse shadows belong to the earth/moon/sun rule.
  if (has(q, /ดวงจันทร์|อุปราคา/)) return null;
  const movable = q.match(/เลื่อน(ฉากรับภาพ|ฉาก|วัตถุทึบแสง|ตุ๊กตา|ลูกบอล|ไฟฉาย|แหล่งกำเนิดแสง)/)?.[1]
    ?? (has(q, /วาง[^.]{0,20}ใกล้[^.]{0,20}มากขึ้น/) ? 'วัตถุทึบแสง' : undefined);
  const lightLabel = has(q, /ไฟฉาย/) ? 'ไฟฉาย' : has(q, /ดวงอาทิตย์|แสงอาทิตย์|แสงแดด/) ? 'ดวงอาทิตย์' : 'แหล่งกำเนิดแสง';
  const objectLabel = termsIn(q, ['ตุ๊กตา', 'ลูกบอล', 'วัตถุทึบแสง', 'ต้นไม้', 'เสา', 'คน'])[0] ?? 'วัตถุทึบแสง';
  const screenLabel = has(q, /ผนัง/) ? 'ผนัง' : has(q, /ฉาก/) ? 'ฉากรับภาพ' : 'พื้นผิวรับเงา';
  return make('science_experiment', 'must', {
    kind: 'shadow',
    title: 'แผนภาพการเกิดเงาตามโจทย์',
    lightLabel,
    objectLabel,
    screenLabel,
    elements: [lightLabel, objectLabel, screenLabel],
    ...(movable ? { movable: clip(movable, 24) } : {}),
    leftLabel: lightLabel,
    rightLabel: screenLabel,
    leftDetail: `${objectLabel}อยู่ระหว่างกลาง`,
    rightDetail: 'พิจารณาเงาที่ปรากฏตามโจทย์',
    notToScale: true,
    note: movable
      ? `แสดงตำแหน่งอุปกรณ์ตามโจทย์ โดย${movable}เป็นส่วนที่เลื่อน ไม่แสดงขนาดเงาที่เป็นผลลัพธ์`
      : 'แสดงเฉพาะตำแหน่งอุปกรณ์ตามโจทย์ ไม่แสดงขนาดหรือความยาวเงาที่เป็นผลลัพธ์',
    altText: `แผนภาพการเกิดเงา เรียงจาก${lightLabel} ${objectLabel} และ${screenLabel}${movable ? ` โดย${movable}เป็นส่วนที่โจทย์ระบุว่าเลื่อนตำแหน่ง` : ''} ไม่แสดงขนาดเงาที่เป็นผลลัพธ์`,
  });
}

function inferLever(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const isPulley = has(q.replace(/กระรอก/g, ''), /รอก/);
  const isLever = has(q, /จุดหมุน|คานไม้|คานสมดุล|ใช้คาน|คานอัน|แขวน[^.]{0,30}คาน/) && !has(q, /ราคา/);
  if (!isLever && !isPulley) {
    // Inclined plane (simple machine): lengths as given, effort unknown.
    if (has(q, /พื้นเอียง|ไม้กระดานพาด/)) {
      const lengths = [...q.matchAll(/(\d+(?:\.\d+)?)\s*เมตร/g)].map((m) => `${m[1]} เมตร`);
      return make('science_experiment', 'helpful', {
        kind: 'inclined_plane',
        title: 'แผนภาพพื้นเอียงตามโจทย์',
        lengths: [...new Set(lengths)].slice(0, 4),
        effort: '?',
        leftLabel: 'พื้นเอียง',
        rightLabel: 'วัตถุที่ยกขึ้น',
        leftDetail: lengths.length ? `ความยาวที่โจทย์ให้ ${[...new Set(lengths)].join(' และ ')}` : 'ลักษณะตามโจทย์',
        rightDetail: 'พิจารณาแรงที่ใช้ตามโจทย์',
        notToScale: true,
        note: 'แสดงเฉพาะความยาวที่โจทย์ให้ ไม่แสดงขนาดแรงที่เป็นคำตอบ',
        altText: `แผนภาพพื้นเอียง${lengths.length ? ` ความยาวที่โจทย์ให้คือ ${[...new Set(lengths)].join(' และ ')}` : ''} ไม่แสดงขนาดแรงที่เป็นคำตอบ`,
      });
    }
    return null;
  }

  if (isPulley && !isLever) {
    const weight = q.match(/หนัก\s*(\d+(?:\.\d+)?)\s*นิวตัน/)?.[1];
    return make('science_experiment', weight ? 'must' : 'helpful', {
      kind: 'pulley',
      title: 'แผนภาพรอกตามโจทย์',
      pulleyType: has(q, /รอกเดี่ยวเคลื่อนที่/) ? 'movable' : has(q, /รอกเดี่ยวตายตัว/) ? 'fixed' : 'unspecified',
      ...(weight ? { loadNewton: Number(weight) } : {}),
      loadLabel: weight ? `${weight} นิวตัน` : 'วัตถุที่ยก',
      pullLabel: 'แรงดึง ?',
      effort: '?',
      leftLabel: 'แรงดึงเชือก',
      rightLabel: weight ? `วัตถุหนัก ${weight} นิวตัน` : 'วัตถุที่ยก',
      leftDetail: 'ขนาดแรงที่ต้องพิจารณา',
      rightDetail: 'น้ำหนักตามที่โจทย์ให้',
      notToScale: true,
      note: 'แสดงเฉพาะน้ำหนักที่โจทย์ให้ ไม่แสดงขนาดแรงดึงที่เป็นคำตอบ',
      altText: `แผนภาพรอก${weight ? ` ยกวัตถุหนัก ${weight} นิวตัน` : ''} ไม่แสดงขนาดแรงดึงที่เป็นคำตอบ`,
    });
  }

  const side = (word: string): Record<string, unknown> => {
    const idx = q.indexOf(word);
    const window = idx >= 0 ? q.slice(Math.max(0, idx - 30), idx + 90) : '';
    const mass = window.match(/(\d+(?:\.\d+)?)\s*(กรัม|กิโลกรัม|นิวตัน)/);
    const dist = window.match(/(\d+(?:\.\d+)?)\s*(ซม\.|เซนติเมตร|เมตร)/);
    return {
      label: word === 'ซ้าย' ? 'ฝั่งซ้าย' : 'ฝั่งขวา',
      ...(mass ? { value: `${mass[1]} ${mass[2]}` } : { value: '?' }),
      ...(dist ? { distance: `${dist[1]} ${dist[2]}` } : {}),
    };
  };
  const left = side('ซ้าย');
  const right = side('ขวา');
  return make('science_experiment', 'must', {
    kind: 'lever',
    title: 'แผนภาพคานและจุดหมุนตามโจทย์',
    fulcrumLabel: has(q, /จุดหมุนอยู่ตรงกลาง|จุดหมุนกึ่งกลาง|จุดหมุนตรงกลาง/) ? 'จุดหมุนตรงกลาง' : 'จุดหมุน',
    fulcrum: has(q, /จุดหมุนอยู่ตรงกลาง|จุดหมุนกึ่งกลาง|จุดหมุนตรงกลาง/) ? 'จุดหมุนตรงกลาง' : 'จุดหมุน',
    left,
    right,
    leftLabel: `ฝั่งซ้าย ${String(left.value)}`,
    rightLabel: `ฝั่งขวา ${String(right.value)}`,
    leftDetail: left.distance ? `ห่างจากจุดหมุน ${String(left.distance)}` : 'ระยะตามโจทย์',
    rightDetail: right.distance ? `ห่างจากจุดหมุน ${String(right.distance)}` : 'ระยะตามโจทย์',
    notToScale: true,
    note: 'แสดงเฉพาะน้ำหนักและระยะที่โจทย์ให้ ค่าที่ถามไว้เป็นเครื่องหมายคำถาม',
    altText: `แผนภาพคาน มีจุดหมุน ฝั่งซ้าย ${String(left.value)}${left.distance ? ` ห่างจากจุดหมุน ${String(left.distance)}` : ''} ฝั่งขวา ${String(right.value)}${right.distance ? ` ห่างจากจุดหมุน ${String(right.distance)}` : ''}`,
  });
}

/* --------------------------------------------------------------------- force */

function inferForce(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (!has(q, /แรง/)) return null;
  // Weight/gravity-on-the-Moon and instrument stems are not force-arrow setups.
  if (has(q, /แรงโน้มถ่วง|น้ำหนัก/) && !has(q, /ผลัก|ดึง|แรงเสียดทาน|แรงลัพธ์/)) return null;
  if (has(q, /เครื่องมือใด|ใช้วัด/) && !has(q, /ผลัก|ดึง|เสียดทาน/)) return null;

  const DIRECTION_PHRASES: Array<[RegExp, string]> = [
    [/ทางขวา/g, 'right'], [/ทางซ้าย/g, 'left'],
    [/ทิศตะวันออก/g, 'east'], [/ทิศตะวันตก/g, 'west'],
    [/ทิศเหนือ/g, 'north'], [/ทิศใต้/g, 'south'],
    [/ขึ้นด้านบน|ทิศขึ้น/g, 'up'], [/ลงด้านล่าง|ทิศลง/g, 'down'],
  ];
  // Direction belonging to a value is the nearest direction phrase BEFORE it
  // (stems state "ผลักไปทางขวาด้วยแรง 25 นิวตัน"), never one from a later force.
  const directionBefore = (idx: number): string | null => {
    const start = Math.max(0, idx - 80);
    const window = q.slice(start, idx);
    let best: { pos: number; dir: string } | null = null;
    for (const [re, dir] of DIRECTION_PHRASES) {
      for (const m of window.matchAll(re)) {
        const pos = m.index ?? 0;
        if (!best || pos > best.pos) best = { pos, dir };
      }
    }
    return best?.dir ?? null;
  };
  const opposite: Record<string, string> = {
    right: 'left', left: 'right', east: 'west', west: 'east',
    north: 'south', south: 'north', up: 'down', down: 'up',
  };

  const forces: Array<Record<string, unknown>> = [];
  let prevEnd = 0;
  for (const m of q.matchAll(/(\d+(?:\.\d+)?)\s*นิวตัน/g)) {
    const idx = m.index ?? 0;
    // Actor/friction belong to the clause since the previous force value.
    const window = q.slice(Math.max(prevEnd, idx - 90), idx);
    prevEnd = idx + m[0].length;
    const isFriction = /แรงเสียดทาน[^0-9]{0,30}$/.test(window);
    const pairMatch = window.match(/(เด็กชาย|เด็กหญิง)\s*([A-Z])\s*และ\s*([A-Z])/);
    const actorMatch = window.match(/(เด็กชาย|เด็กหญิง)\s*([A-Z]|[ก-๙]{1,3}?)(?=ออกแรง|ช่วย|ดึง|ผลัก|\s|$)/);
    const actor = pairMatch
      ? `${pairMatch[1]} ${pairMatch[2]} และ ${pairMatch[3]}`
      : actorMatch ? `${actorMatch[1]} ${actorMatch[2]}` : undefined;
    forces.push({
      label: isFriction ? 'แรงเสียดทาน' : actor ? clip(actor, 18) : `แรงที่ ${forces.length + 1}`,
      valueNewton: Number(m[1]),
      direction: directionBefore(idx),
      ...(isFriction ? { friction: true } : {}),
    });
  }
  // Friction described only as opposing motion: direction = opposite of push.
  const pushDir = forces.find((f) => !f.friction && f.direction)?.direction as string | undefined;
  for (const f of forces) {
    if (f.friction && !f.direction && pushDir) f.direction = opposite[pushDir];
  }
  // Pushed object that does not move, friction asked: friction is the '?'
  // force opposing the stated push (its size is the assessed value).
  const pushValue = forces.find((f) => !f.friction);
  if (pushValue && has(q, /แรงเสียดทาน/) && has(q, /ไม่ขยับ|ยังไม่เคลื่อน|หยุดนิ่ง|ไม่เคลื่อนที่/)
      && !forces.some((f) => f.friction)) {
    forces.push({ label: 'แรงเสียดทาน ?', valueNewton: null, direction: 'left', friction: true });
    if (!pushValue.direction) pushValue.direction = 'right';
  }
  const usable = forces.filter((f) => f.direction);
  const objectLabel = q.match(/(กล่องไม้|กล่อง|ตู้ไม้|ตู้|วัตถุ|รถเข็น|เกวียน|ก้อนหิน)/)?.[1] ?? 'วัตถุ';
  const dirTh: Record<string, string> = {
    right: 'ไปทางขวา', left: 'ไปทางซ้าย', east: 'ไปทางทิศตะวันออก', west: 'ไปทางทิศตะวันตก',
    north: 'ไปทางทิศเหนือ', south: 'ไปทางทิศใต้', up: 'ขึ้นด้านบน', down: 'ลงด้านล่าง',
  };
  const forceRows = usable.map((f) => [
    String(f.label),
    f.valueNewton === null || f.valueNewton === undefined ? '?' : `${String(f.valueNewton)} นิวตัน`,
    dirTh[String(f.direction)] ?? '?',
  ]);

  if (usable.length >= 1 && (forces.length >= 2 || has(q, /แรงลัพธ์|ทิศทาง|แรงเสียดทาน/))) {
    // Renderer arrows: slot 0 pushes rightward, slot 1 pushes leftward, and
    // values are not printed. Only a rightward+leftward pair (or one
    // rightward force) is drawn faithfully; anything else goes in a table.
    const rightward = usable.filter((f) => ['right', 'east'].includes(String(f.direction)));
    const leftward = usable.filter((f) => ['left', 'west'].includes(String(f.direction)));
    const drawable = usable.length === rightward.length + leftward.length
      && rightward.length >= 1 && leftward.length <= 1 && usable.length <= 2;
    if (!drawable) {
      return tableIllus(
        'ตารางแรงที่กระทำต่อวัตถุตามโจทย์',
        ['แรง', 'ขนาด', 'ทิศทาง'],
        [...forceRows, ['แรงลัพธ์', '?', '?']],
        'แสดงเฉพาะแรงที่โจทย์ให้ ไม่แสดงแรงลัพธ์ที่เป็นคำตอบ',
        'must',
      );
    }
    const ordered = [...rightward, ...leftward];
    return make('science_experiment', 'must', {
      kind: 'force',
      title: 'แผนภาพแรงที่กระทำต่อวัตถุตามโจทย์',
      object: objectLabel,
      objectLabel,
      forces: ordered.map((f) => ({
        label: f.valueNewton === null || f.valueNewton === undefined
          ? String(f.label)
          : `${String(f.label)} ${String(f.valueNewton)} นิวตัน`,
        direction: 'push',
        valueNewton: f.valueNewton ?? null,
        statedDirection: f.direction,
      })),
      leftLabel: objectLabel,
      rightLabel: 'แรงที่โจทย์กำหนด',
      leftDetail: 'วัตถุที่ถูกกระทำ',
      rightDetail: ordered.map((f) => `${String(f.label)} ${f.valueNewton ?? '?'} นิวตัน`).join(', '),
      notToScale: true,
      note: 'แสดงเฉพาะแรงที่โจทย์ให้ ไม่แสดงแรงลัพธ์ที่เป็นคำตอบ',
      altText: `แผนภาพแรงกระทำต่อ${objectLabel} ได้แก่ ${ordered.map((f) => `${String(f.label)} ${f.valueNewton ?? '?'} นิวตัน ${dirTh[String(f.direction)]}`).join(' ')} ไม่แสดงแรงลัพธ์`,
    });
  }
  // Named surfaces under friction: tabulate them, friction size stays '?'.
  const surfaces = termsIn(q, ['พื้นไม้', 'พื้นทราย', 'พื้นกระเบื้อง', 'พื้นปูน', 'พื้นหญ้า', 'พื้นน้ำแข็ง', 'พื้นผิวขรุขระ', 'พื้นผิวเรียบ', 'กระดาษทราย', 'พื้นยาง']);
  if (has(q, /แรงเสียดทาน/) && surfaces.length >= 2) {
    const statedMax = q.match(/สูงสุดบน(พื้น[ก-๙]+)/)?.[1];
    return tableIllus(
      'ตารางพื้นผิวกับแรงเสียดทานตามโจทย์',
      ['พื้นผิวที่โจทย์กล่าวถึง', 'แรงที่อ่านได้ / แรงเสียดทาน'],
      surfaces.map((s) => [s, s === statedMax ? 'สูงสุดตามที่โจทย์ระบุ' : '?']),
      'แสดงเฉพาะพื้นผิวที่โจทย์กล่าวถึง ไม่ระบุข้อสรุปที่เป็นคำตอบ',
      'must',
    );
  }
  // Conceptual friction schematic: one push arrow, friction in the note.
  if (has(q, /แรงเสียดทาน/) && has(q, /พื้นผิว|ผิวสัมผัส|ขรุขระ|เรียบ/)) {
    return make('science_experiment', 'helpful', {
      kind: 'force',
      title: 'แผนภาพแรงเสียดทานกับพื้นผิว',
      object: objectLabel,
      objectLabel,
      forces: [{ label: 'แรงเสียดทาน ?', direction: 'push', valueNewton: null }],
      leftLabel: objectLabel,
      rightLabel: 'พื้นผิวสัมผัส',
      leftDetail: 'พิจารณาชนิดพื้นผิวตามโจทย์',
      rightDetail: 'แรงเสียดทานต้านการเคลื่อนที่',
      notToScale: true,
      note: 'แรงเสียดทานมีทิศต้านการเคลื่อนที่ ขนาดเป็นส่วนที่ต้องพิจารณา',
      altText: `แผนภาพเชิงหลักการของแรงเสียดทานระหว่าง${objectLabel}กับพื้นผิว โดยแรงเสียดทานมีทิศต้านการเคลื่อนที่`,
    });
  }
  return null;
}

/* ------------------------------------------------------------- earth/moon/sun */

function inferEarthMoonSun(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null; // วันเพ็ญ in religion stems is not astronomy
  const q = c.q;
  const eclipse = has(q, /สุริยุปราคา|จันทรุปราคา|อุปราคา/)
    || has(q, /เงา(มืด)?ของดวงจันทร์[^.]{0,30}(ตกบนโลก|บังดวงอาทิตย์)/)
    || has(q, /เงาของโลก[^.]{0,30}ตกบนดวงจันทร์/);
  const phase = has(q, /ข้างขึ้น|ข้างแรม|ขึ้น\s*\d+\s*ค่ำ|แรม\s*\d+\s*ค่ำ|วันเพ็ญ|เดือนดับ|รูปร่างของดวงจันทร์|ส่วนสว่างของดวงจันทร์|ดวงจันทร์สว่างเป็นสัดส่วน/);
  const positions = has(q, /(ดวงอาทิตย์|โลก|ดวงจันทร์)[^.]{0,60}(แนวเส้นตรงเดียวกัน|อยู่ระหว่าง|โคจรมาอยู่)/);
  const axis = has(q, /แกนโลกเอียง|แกนของโลกเอียง|แกนหมุนเอียง/) && has(q, /ฤดูกาล|กลางวัน|กลางคืน|โลก/);
  // Seasons / rotation / revolution with the cause or period asked: restate
  // the stated motion, keep the asked cause/period as '?'.
  if (!eclipse && !phase && !positions && !axis) {
    if (has(q, /ฤดูกาล/) && has(q, /โลก|ดวงอาทิตย์/)) {
      return twoBox('แผนภาพโลกกับฤดูกาลตามโจทย์', 'โลกและดวงอาทิตย์', 'พิจารณาการเคลื่อนที่ตามโจทย์',
        'สาเหตุของฤดูกาล', '?', 'ไม่ระบุสาเหตุที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
    }
    if (has(q, /โลกหมุนรอบตัวเอง|หมุนรอบตัวเองของโลก|โลกหยุดหมุน/)) {
      return twoBox('แผนภาพการหมุนรอบตัวเองของโลก', 'โลกหมุนรอบตัวเอง', 'ลักษณะตามที่โจทย์กำหนด',
        'ปรากฏการณ์ที่เกี่ยวข้อง', '?', 'ไม่ระบุปรากฏการณ์ที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
    }
    if (has(q, /โลกโคจรรอบดวงอาทิตย์|โคจรรอบดวงอาทิตย์ครบ/)) {
      return twoBox('แผนภาพการโคจรของโลก', 'โลกโคจรรอบดวงอาทิตย์', 'ครบ 1 รอบตามโจทย์',
        'เวลาที่ใช้ / หน่วยเวลา', '?', 'ไม่ระบุเวลาที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
    }
    return null;
  }
  if (has(q, /ลำดับดาวเคราะห์|เรียงลำดับดาวเคราะห์/)) return null;
  // Phase fraction asked for named nights: tabulate nights, fraction '?'.
  const nights = [...q.matchAll(/(ขึ้น|แรม)\s*(\d+)\s*ค่ำ/g)].map((m) => `${m[1]} ${m[2]} ค่ำ`);
  if (nights.length >= 1 && has(q, /สัดส่วน|ส่วนสว่าง|สว่างเท่าไร|รูปร่าง/)) {
    return tableIllus(
      'ตารางข้างขึ้นข้างแรมตามโจทย์',
      ['คืนตามโจทย์', 'ส่วนสว่างของดวงจันทร์'],
      [...new Set(nights)].map((n) => [n, '?']),
      'แสดงเฉพาะคืนที่โจทย์ระบุ ไม่แสดงสัดส่วนส่วนสว่างที่เป็นคำตอบ',
      'must',
    );
  }

  const asksArrangement = has(q, /ลำดับใด|ตำแหน่งใด|คืนใด|รูปร่างเป็นอย่างไร|เห็นดวงจันทร์มีรูปร่าง|ช่วงใดของข้าง/);
  const phenomenon = eclipse
    ? has(q, /ปรากฏการณ์ใด|เรียกว่าปรากฏการณ์ใด/) ? '?'
      : q.indexOf('สุริยุปราคา') >= 0 && (q.indexOf('จันทรุปราคา') < 0 || q.indexOf('สุริยุปราคา') < q.indexOf('จันทรุปราคา'))
        ? 'สุริยุปราคา' : has(q, /จันทรุปราคา/) ? 'จันทรุปราคา' : 'อุปราคา'
    : undefined;
  const tilt = q.match(/เอียง\s*(\d+(?:\.\d+)?)\s*องศา/)?.[1];

  return make('science_experiment', 'must', {
    kind: 'earth_moon_sun',
    title: 'แผนภาพตำแหน่งดวงอาทิตย์ โลก และดวงจันทร์',
    bodies: ['ดวงอาทิตย์', 'โลก', 'ดวงจันทร์'],
    layout: 'orbit_schematic',
    // Never draw the assessed alignment/phase: moon position stays unknown.
    moonPosition: asksArrangement || eclipse ? '?' : 'on_orbit',
    ...(phenomenon ? { phenomenon } : {}),
    ...(axis ? { axisTiltDegrees: tilt ? Number(tilt) : '?' } : {}),
    leftLabel: 'ดวงอาทิตย์',
    rightLabel: 'โลกและดวงจันทร์',
    leftDetail: 'แหล่งกำเนิดแสง',
    rightDetail: 'วงโคจรของดวงจันทร์',
    notToScale: true,
    note: 'ภาพเชิงแผนภาพ ไม่ตามมาตรส่วน และไม่แสดงตำแหน่งที่โจทย์ถาม',
    altText: 'แผนภาพเชิงหลักการแสดงดวงอาทิตย์ โลก และดวงจันทร์ในวงโคจร ไม่ตามมาตรส่วน และไม่ระบุตำแหน่งดวงจันทร์ที่เป็นคำตอบ',
  });
}

/* ---------------------------------------------------------------- human body */

const BODY_SYSTEMS: Array<{ re: RegExp; system: string; steps: string[] }> = [
  // Renderer shows at most 4 steps, so each system lists four or fewer.
  { re: /ระบบย่อยอาหาร|การย่อยอาหาร|กระเพาะอาหาร|ลำไส้เล็ก|ลำไส้ใหญ่|หลอดอาหาร|น้ำดี|ตับ/, system: 'ระบบย่อยอาหาร', steps: ['ปาก', 'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่'] },
  { re: /ระบบหายใจ|การหายใจ|ถุงลม|หลอดลม|ปอด/, system: 'ระบบหายใจ', steps: ['จมูก', 'หลอดลม', 'ปอด', 'ถุงลมปอด'] },
  { re: /ระบบหมุนเวียนเลือด|ระบบไหลเวียนเลือด|หัวใจ|หลอดเลือดแดง|หลอดเลือดดำ|การไหลเวียนเลือด|ชีพจร/, system: 'ระบบหมุนเวียนเลือด', steps: ['หัวใจ', 'หลอดเลือดแดง', 'หลอดเลือดฝอย', 'หลอดเลือดดำ'] },
  { re: /ระบบขับถ่าย|ไต|กระเพาะปัสสาวะ|ท่อไต/, system: 'ระบบขับถ่ายปัสสาวะ', steps: ['ไต', 'ท่อไต', 'กระเพาะปัสสาวะ', 'ท่อปัสสาวะ'] },
  { re: /ระบบประสาท|สมอง|ไขสันหลัง/, system: 'ระบบประสาท', steps: ['สมอง', 'ไขสันหลัง', 'เส้นประสาท'] },
  { re: /โครงกระดูก|ระบบกระดูก|กระดูกสันหลัง|ซี่โครง|กะโหลกศีรษะ/, system: 'โครงกระดูก', steps: ['กะโหลกศีรษะ', 'กระดูกสันหลัง', 'ซี่โครง', 'กระดูกแขนและขา'] },
  { re: /ระบบกล้ามเนื้อ|กล้ามเนื้อต้นแขน|กล้ามเนื้อ.*หดตัว/, system: 'ระบบกล้ามเนื้อ', steps: ['กล้ามเนื้อด้านหน้า', 'กล้ามเนื้อด้านหลัง'] },
  { re: /เลนส์ตา|จอประสาทตา|จอตา|การมองเห็น|กระจกตา/, system: 'ดวงตา', steps: ['กระจกตา', 'เลนส์ตา', 'จอประสาทตา'] },
  { re: /แก้วหู|หูชั้นใน|ใบหู|รูหู|กระดูกหู|การได้ยิน/, system: 'หู', steps: ['ใบหูและรูหู', 'แก้วหู', 'กระดูกหู', 'หูชั้นใน'] },
];

const ORGANS = [
  'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่', 'หลอดอาหาร', 'ตับ', 'น้ำดี', 'ปาก',
  'ถุงลมปอด', 'หลอดลม', 'ปอด', 'จมูก', 'หัวใจ', 'หลอดเลือดแดง', 'หลอดเลือดดำ',
  'หลอดเลือดฝอย', 'เส้นเลือดฝอย', 'ไต', 'กระเพาะปัสสาวะ', 'สมอง', 'ไขสันหลัง',
  'กะโหลกศีรษะ', 'ซี่โครง', 'กระดูกสันหลัง', 'กล้ามเนื้อต้นแขนด้านหน้า',
  'กล้ามเนื้อต้นแขนด้านหลัง', 'กระจกตา', 'เลนส์ตา', 'จอประสาทตา', 'จอตา',
  'ใบหู', 'รูหู', 'แก้วหู', 'กระดูกหู', 'หูชั้นใน', 'ผิวหนัง', 'ลิ้น',
];

function inferHumanBody(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  // Nutrition / food-test stems: nutrient table, not a digestive diagram.
  if (has(q, /สารอาหาร|อาหารตัวอย่าง|โปรตีนและไขมัน|ภูมิคุ้มกัน/) && !has(q, /ใบพืช|พืช/)) {
    const nutrients = termsIn(q, ['คาร์โบไฮเดรต', 'โปรตีน', 'ไขมัน', 'วิตามิน', 'เกลือแร่', 'น้ำ', 'แป้ง']);
    return tableIllus(
      'ตารางสารอาหารตามโจทย์',
      ['สารอาหารหรืออาหารที่โจทย์กล่าวถึง', 'หน้าที่หรือผลการทดสอบ'],
      (nutrients.length ? nutrients : ['สารอาหารตามโจทย์']).slice(0, 6).map((n) => [n, '?']),
      'แสดงเฉพาะสารอาหารที่โจทย์กล่าวถึง ไม่ระบุหน้าที่หรือผลการทดสอบที่เป็นคำตอบ',
      'helpful',
    );
  }
  const humanTopic = has(c.topic, /ร่างกาย|สารอาหาร|สุขภาพ/);
  const found = BODY_SYSTEMS.find((s) => has(q, s.re) || (humanTopic && has(c.topic + c.subtopic, s.re)));
  if (!found) return null;
  // Animal physiology stems: no human body diagram. (Bare นก/ปลา substrings
  // false-fire inside กระบวนการ/ปลาย, so require animal context words.)
  const animalContext = has(q, /สัตว์|กิ้งก่า|จระเข้|ลูกอ๊อด|เหงือก|โลมา|ค้างคาว|กบ|อึ่งอ่าง|แมงมุม|แมลง|ผีเสื้อ|ปะการัง|ดอกไม้ทะเล|วาฬ|ตุ่นปากเป็ด/);
  const humanContext = has(q, /มนุษย์|ร่างกายของเรา|ร่างกายมนุษย์/) || humanTopic;
  if (animalContext && !humanContext) return null;
  // Light/sound stems that merely mention eye/ear belong to those rules,
  // unless the organ's structure/function itself is asked.
  if ((found.system === 'หู' || found.system === 'ดวงตา')
      && has(q, /เสียง|แสง|กระจก|เลนส์|เดซิเบล|สายตา/)
      && !has(q, /อวัยวะใด|ส่วนใด|โครงสร้าง.*หู|โครงสร้าง.*ตา|หน้าที่ของ.*(หู|ตา)/)) return null;
  if (has(q, /พฤติกรรมใด|ควรปฏิบัติ|ป้องกันโรค/) && !has(q, /อวัยวะ|ระบบ/)) return null;

  const namedOrgans = termsIn(q, ORGANS);
  // Sequence assessed: unordered table of named organs, order left '?'.
  if (asksOrder(q)) {
    if (namedOrgans.length < 2) return null;
    return tableIllus(
      `ตารางอวัยวะใน${found.system}ตามโจทย์ (ไม่เรียงลำดับ)`,
      ['อวัยวะที่โจทย์กล่าวถึง', 'ลำดับ'],
      namedOrgans.slice(0, 6).map((o) => [o, '?']),
      'แสดงเฉพาะอวัยวะที่โจทย์กล่าวถึงโดยไม่เรียงลำดับก่อนหลัง',
      'must',
    );
  }
  // Organ identity asked and the target is not named in the stem: show the
  // named organs plus an unlabelled '?' step, never the target's name.
  const asksOrgan = has(q, /อวัยวะใด|ส่วนใด|โครงสร้างใด|อวัยวะอะไร|ส่วนอะไร/);
  if (asksOrgan && namedOrgans.length >= 1) {
    // A table, not step arrows: the '?' row's position must not imply order.
    return tableIllus(
      `ตารางอวัยวะใน${found.system}ตามโจทย์`,
      ['อวัยวะหรือส่วนที่โจทย์กล่าวถึง', 'หมายเหตุ'],
      [...namedOrgans.slice(0, 5).map((o) => [o, 'โจทย์กล่าวถึง']), ['?', 'ส่วนที่โจทย์ถาม']],
      'ช่องเครื่องหมายคำถามคืออวัยวะหรือส่วนที่โจทย์ถาม ไม่ระบุชื่อและไม่เรียงตำแหน่งที่เป็นคำตอบ',
      'must',
    );
  }
  if (asksOrgan) return null; // nothing named to anchor a masked diagram
  // System identity asked: do not title the diagram with the system name.
  const asksSystem = has(q, /ระบบใด|ระบบอะไร/);
  const spatialProcess = has(q, /ผ่าน|ไหลจาก|ไหลไป|เดินทางไป|ลำเลียง|สูบฉีด|เส้นทาง|ส่งมายัง|กระทบ/);
  return make('human_body', spatialProcess ? 'must' : 'helpful', {
    kind: 'human_body',
    title: asksSystem ? 'แผนภาพระบบในร่างกายตามโจทย์' : `แผนภาพ${found.system}`,
    system: asksSystem ? '?' : found.system,
    steps: found.steps,
    highlightIndex: -1, // never highlight the organ being asked about
    notToScale: true,
    note: 'แสดงชื่ออวัยวะในระบบเท่านั้น ไม่ระบุหน้าที่หรือระบบที่เป็นคำตอบ',
    altText: `แผนภาพ${asksSystem ? 'ระบบในร่างกาย' : found.system} แสดงอวัยวะ ${found.steps.join(' ')} โดยไม่เน้นอวัยวะใดเป็นพิเศษและไม่ระบุหน้าที่ที่เป็นคำตอบ`,
  });
}

/* ---------------------------------------------------------------- chart/table */

interface ParsedChart {
  kind: 'bar' | 'line' | 'pie' | 'table';
  bars?: Array<{ label: string; value: number }>;
  points?: Array<{ label: string; x: number; y: number }>;
  slices?: Array<{ label: string; value: number }>;
  headers?: string[];
  rows?: string[][];
  unit?: string;
  summary: string;
}

function parseChartData(q: string, explicitRef: boolean): ParsedChart | null {
  // Object mass/volume table: values only, never the computed density.
  const objects = [...q.matchAll(/(?:วัตถุ\s*)?([A-Z])\s*\(\s*มวล\s*(\d+(?:\.\d+)?)\s*(?:กรัม|ก\.)\s*ปริมาตร\s*(\d+(?:\.\d+)?)\s*ลบ\.ซม\.\)/g)];
  if (objects.length >= 2) {
    return {
      kind: 'table',
      headers: ['วัตถุ', 'มวล (กรัม)', 'ปริมาตร (ลบ.ซม.)'],
      rows: objects.map((m) => [m[1], m[2], m[3]]),
      summary: objects.map((m) => `วัตถุ ${m[1]} มวล ${m[2]} กรัม ปริมาตร ${m[3]} ลูกบาศก์เซนติเมตร`).join(' '),
    };
  }
  // Paired numeric series: "รด 0 มล. สูง 2 ซม." / "100 กรัม ยาว 12 ซม."
  const pairPatterns: Array<{ re: RegExp; xUnit: string; yUnit: string; xName: string; yName: string }> = [
    { re: /รด(?:น้ำ)?\s*(\d+(?:\.\d+)?)\s*มล\.\s*สูง\s*(\d+(?:\.\d+)?)\s*ซม\./g, xUnit: 'มล.', yUnit: 'ซม.', xName: 'ปริมาณน้ำ', yName: 'ความสูง' },
    { re: /(\d+(?:\.\d+)?)\s*กรัม\s*ยาว\s*(\d+(?:\.\d+)?)\s*ซม\./g, xUnit: 'กรัม', yUnit: 'ซม.', xName: 'มวลที่แขวน', yName: 'ความยาวสปริง' },
    { re: /วินาทีที่\s*(\d+(?:\.\d+)?)[^0-9]{0,20}?(\d+(?:\.\d+)?)\s*เมตร/g, xUnit: 'วินาที', yUnit: 'เมตร', xName: 'เวลา', yName: 'ระยะทาง' },
    { re: /ระยะ(?:ห่าง)?\s*(\d+(?:\.\d+)?)\s*ซม\.[^0-9]{0,30}?(\d+(?:\.\d+)?)\s*(?:ฟอง|ครั้ง)/g, xUnit: 'ซม.', yUnit: 'ฟอง', xName: 'ระยะห่าง', yName: 'จำนวนฟองแก๊ส' },
  ];
  for (const p of pairPatterns) {
    const pts = [...q.matchAll(p.re)].map((m) => ({ label: `${m[1]} ${p.xUnit}`, x: Number(m[1]), y: Number(m[2]) }));
    if (pts.length >= 3) {
      return {
        kind: 'line', points: pts, unit: p.yUnit,
        headers: [p.xName, p.yName],
        rows: pts.map((pt) => [`${pt.x} ${p.xUnit}`, `${pt.y} ${p.yUnit}`]),
        summary: pts.map((pt) => `${p.xName} ${pt.x} ${p.xUnit} ${p.yName} ${pt.y} ${p.yUnit}`).join(' '),
      };
    }
  }
  // Group results: "ชุดที่ 1 ใส่ปุ๋ยหมัก สูงเฉลี่ย 18 ซม., ชุดที่ 2 ไม่ใส่ปุ๋ย สูงเฉลี่ย 11 ซม."
  const groups = [...q.matchAll(/ชุดที่\s*(\d+)\s*([^,;:]{0,28}?)(?:สูงเฉลี่ย|สูง|ยาวเฉลี่ย)\s*(\d+(?:\.\d+)?)\s*ซม\./g)];
  if (groups.length >= 2) {
    const bars = groups.map((m) => ({ label: clip(`ชุดที่ ${m[1]} ${m[2]}`, 26), value: Number(m[3]) }));
    return { kind: 'bar', bars, unit: 'ซม.', summary: bars.map((b) => `${b.label} สูง ${b.value} เซนติเมตร`).join(' ') };
  }
  // Solubility at stated temperatures: "ที่อุณหภูมิ 60°C ละลายได้สูงสุด 50 กรัม
  // ... ที่ 20°C ละลายได้สูงสุด 20 กรัม" (per 100 g water as stated).
  const solubility = [...q.matchAll(/(?:อุณหภูมิ\s*)?(\d+(?:\.\d+)?)\s*°C[^0-9]{0,40}?ละลาย[^0-9]{0,24}?(\d+(?:\.\d+)?)\s*กรัม/g)];
  if (solubility.length >= 2) {
    const pts = solubility.map((m) => ({ label: `${m[1]}°C`, x: Number(m[1]), y: Number(m[2]) }));
    return {
      kind: 'line', points: pts, unit: 'กรัม',
      headers: ['อุณหภูมิ', 'ละลายได้สูงสุด'],
      rows: pts.map((pt) => [`${pt.x}°C`, `${pt.y} กรัม`]),
      summary: pts.map((pt) => `อุณหภูมิ ${pt.x} องศาเซลเซียส ละลายได้สูงสุด ${pt.y} กรัม`).join(' '),
    };
  }
  // Lettered samples with a measured value: "สาย W ยืด 4 ซม., สาย X ยืด 6 ซม."
  const lettered = [...q.matchAll(/(?:สาย|วัตถุ|สาร|แก้ว|ขวด|ใบ|ชุด)\s*([A-Z])\b[^,;:]{0,24}?(\d+(?:\.\d+)?)\s*(ซม\.|เซนติเมตร|กรัม|มล\.|นิวตัน|วินาที|เมตร|°C)/g)];
  if (lettered.length >= 3 && new Set(lettered.map((m) => m[3])).size === 1) {
    const bars = lettered.slice(0, 8).map((m) => ({ label: m[1], value: Number(m[2]) }));
    return { kind: 'bar', bars, unit: lettered[0][3], summary: bars.map((b) => `${b.label} ${b.value} ${lettered[0][3]}`).join(' ') };
  }
  // Surface results: "บนพื้นกระเบื้องวิ่งได้ 180 ซม., พื้นไม้ 135 ซม., ..."
  const surfaceValues = [...q.matchAll(/(พื้น[ก-๙]+)[^0-9,;:]{0,18}?(\d+(?:\.\d+)?)\s*ซม\./g)];
  if (surfaceValues.length >= 3) {
    const bars = surfaceValues.slice(0, 8).map((m) => ({ label: m[1], value: Number(m[2]) }));
    return { kind: 'bar', bars, unit: 'ซม.', summary: bars.map((b) => `${b.label} ${b.value} เซนติเมตร`).join(' ') };
  }
  // pH values printed in the stem: numbers only, no acid/base classification.
  const ph = [...q.matchAll(/สาร\s*([A-Z])\s*\(?\s*pH\s*(\d+(?:\.\d+)?)\)?/g)];
  if (ph.length >= 2) {
    const bars = ph.map((m) => ({ label: `สาร ${m[1]}`, value: Number(m[2]) }));
    return { kind: 'bar', bars, unit: 'pH', summary: bars.map((b) => `${b.label} ค่า pH ${b.value}`).join(' ') };
  }
  // Percentage shares printed in the stem.
  const shares = [...q.matchAll(/([ก-๙A-Za-z ]{2,24}?)(?:ร้อยละ|คิดเป็น)\s*(\d+(?:\.\d+)?)\s*(?:%|เปอร์เซ็นต์)?/g)]
    .map((m) => ({ label: clip(m[1].replace(/^(ค่า|รายจ่าย|สัดส่วน)/, (s) => s), 24), value: Number(m[2]) }))
    .filter((s) => s.value > 0 && s.value <= 100 && !/ดอกเบี้ย|อัตราดอกเบี้ย/.test(s.label));
  const uniqueShares = shares.filter((s, i, arr) => arr.findIndex((x) => x.label === s.label) === i);
  if (uniqueShares.length >= 3 && uniqueShares.reduce((a, s) => a + s.value, 0) <= 100.5) {
    return { kind: 'pie', slices: uniqueShares, unit: '%', summary: uniqueShares.map((s) => `${s.label} ร้อยละ ${s.value}`).join(' ') };
  }
  // Labelled values: "ภาคเหนือ 120 คน, ภาคกลาง 200 คน, ..." (>=3, same unit).
  // Only with an explicit table/chart reference, otherwise ordinary stems with
  // several numbers (e.g. inclined-plane lengths) become nonsense bar charts.
  if (!explicitRef) return null;
  const labelled = [...q.matchAll(/([ก-๙]{2,20})\s+(\d[\d,]*(?:\.\d+)?)\s*(คน|บาท|ครั้ง|กิโลกรัม|เมตร|ตัน|ล้านบาท)/g)]
    .map((m) => ({ label: m[1], value: Number(m[2].replace(/,/g, '')), unit: m[3] }))
    .filter((x) => !/จำนวน|ทั้งหมด|รวม|ประมาณ|ปี|พ\.ศ|ค\.ศ/.test(x.label));
  const byUnit = new Map<string, typeof labelled>();
  for (const item of labelled) byUnit.set(item.unit, [...(byUnit.get(item.unit) ?? []), item]);
  for (const [unit, items] of byUnit) {
    const uniq = items.filter((x, i, arr) => arr.findIndex((y) => y.label === x.label) === i);
    if (uniq.length >= 3) {
      const bars = uniq.slice(0, 8).map(({ label, value }) => ({ label, value }));
      return { kind: 'bar', bars, unit, summary: bars.map((b) => `${b.label} ${b.value} ${unit}`).join(' ') };
    }
  }
  return null;
}

function inferChartTable(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const explicitRef = has(q, /จากตาราง|ตารางแสดง|ตารางข้อมูล|จากแผนภูมิ|แผนภูมิแสดง|จากกราฟ|กราฟแสดง/);
  const parsed = parseChartData(q, explicitRef);
  // No parseable data: return null and let stem-only schematic rules try.
  // (A referenced-but-absent table must never be invented; generic rules
  // below guard explicit table/chart references themselves.)
  if (!parsed) return null;
  if (!explicitRef && parsed.kind === 'table' && !has(q, /มวล|ปริมาตร/)) return null;
  const kindTh = parsed.kind === 'line' ? 'กราฟเส้น' : parsed.kind === 'pie' ? 'แผนภูมิวงกลม' : parsed.kind === 'bar' ? 'แผนภูมิแท่ง' : 'ตารางข้อมูล';
  // Renderer reads bars[] for bar/line/pie alike (points/slices are ignored).
  const bars = parsed.bars
    ?? parsed.points?.map((p) => ({ label: p.label, value: p.y }))
    ?? parsed.slices;
  return make('chart_table', 'must', {
    kind: parsed.kind,
    title: `${kindTh}จากข้อมูลในโจทย์`,
    ...(bars ? { bars } : {}),
    ...(parsed.points ? { points: parsed.points } : {}),
    ...(parsed.slices ? { slices: parsed.slices } : {}),
    // Table fallback only when there is no chart series to draw.
    ...(!bars && parsed.headers ? { headers: parsed.headers } : {}),
    ...(!bars && parsed.rows ? { rows: parsed.rows } : {}),
    ...(parsed.unit ? { unit: parsed.unit } : {}),
    note: 'แสดงเฉพาะค่าที่โจทย์ให้ไว้ ไม่แสดงค่าที่ต้องคำนวณ',
    altText: `${kindTh}แสดงข้อมูลตามโจทย์ ได้แก่ ${parsed.summary}`,
  });
}

/* ---------------------------------------------------------------- experiment */

function inferExperiment(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const experimentContext = has(q, /ทดลอง|ตัวแปร|ชุดทดลอง|การทดลองที่ยุติธรรม|การทดลองที่เป็นธรรม|fair test/i);
  const plantContext = has(q, /ต้นถั่ว|ถั่วเขียว|ต้นหอม|เมล็ด|กระถาง|ต้นพืช|ใบพืช|สาหร่ายหางกระรอก/);
  if (!experimentContext && !(plantContext && has(q, /กระถาง|ชุด|ทดลอง|วัด|สังเกต/))) return null;
  // Hypothesis from a stated observation: observation box, hypothesis '?'.
  if (has(q, /สมมติฐาน/) && has(q, /สังเกต/)) {
    return twoBox('แผนภาพข้อสังเกตและสมมติฐานตามโจทย์', 'ข้อสังเกตตามโจทย์', scenarioOf(q, 44),
      'สมมติฐานที่ตรวจสอบได้', '?', 'ไม่ระบุสมมติฐานที่เป็นคำตอบ', 'must');
  }
  if (has(q, /สมมติฐาน/) && !has(q, /กระถาง|ชุด|แก้วที่|หลอดที่|ตัวแปร/)) return null;

  // Extract named groups and the condition printed for each, verbatim-ish.
  const groups: Array<{ label: string; detail: string }> = [];
  const groupRe = /(กระถาง\s*[ABกข]|กระถางที่\s*\d+|ชุด\s*[ABกข]|ชุดที่\s*\d+|กลุ่มที่\s*\d+|แก้วที่\s*\d+|หลอดที่\s*\d+|หลอด\s*\d+|ขวด\s*[กขคง]|จานที่\s*\d+|กระถางหนึ่ง|อีกกระถางหนึ่ง|จานหนึ่ง|อีกจานหนึ่ง)\s*((?:(?!(?:กระถาง|ชุดที่|ชุด\s*[ABกข]|กลุ่มที่|แก้วที่|หลอดที่|หลอด\s*\d|ขวด\s*[กขคง]|จานที่|ส่วน|แล้ววัด|แล้วสังเกต|ข้อใด|ตัวแปร))[^,;:]){0,44})/g;
  for (const m of q.matchAll(groupRe)) {
    const detail = clip(m[2].replace(/^(วาง|ตั้ง|ใส่|ใช้|รด|เป็น)\s*/, (s) => s).split(/แล้ววัด|แล้วสังเกต|ข้อใด|ตัวแปร/)[0], 40);
    if (!groups.some((g) => g.label === m[1])) groups.push({ label: m[1], detail: detail || 'เงื่อนไขตามโจทย์' });
    if (groups.length >= 4) break;
  }
  const twoPots = has(q, /2\s*กระถาง|สองกระถาง/);
  if (groups.length === 0 && twoPots) {
    const condA = q.match(/(?:กระถางหนึ่ง|กระถางที่\s*1|ชุดที่\s*1)[^,;]{0,40}/)?.[0];
    const condB = q.match(/(?:อีกกระถาง|กระถางที่\s*2|ชุดที่\s*2)[^,;]{0,40}/)?.[0];
    groups.push(
      { label: 'กระถางที่ 1', detail: condA ? clip(condA, 40) : 'เงื่อนไขตามโจทย์' },
      { label: 'กระถางที่ 2', detail: condB ? clip(condB, 40) : 'เงื่อนไขตามโจทย์' },
    );
  }

  const title = plantContext ? 'ตารางชุดทดลองพืชตามโจทย์' : 'ตารางชุดการทดลองตามโจทย์';

  if (groups.length >= 2) {
    // Table, not plant_growth: the renderer would invent growth heights and
    // drop every group past the second. No variable-role labels either.
    return tableIllus(
      title,
      ['ชุดทดลอง', 'เงื่อนไขตามโจทย์', 'ผลที่สังเกต'],
      groups.map((g) => [g.label, g.detail, '?']),
      'แสดงเฉพาะเงื่อนไขของแต่ละชุดตามโจทย์ ไม่ระบุบทบาทของตัวแปรและไม่แสดงผลที่เป็นคำตอบ',
      'must',
    );
  }
  // Temperature / condition series: "ที่อุณหภูมิ 20°C, 50°C และ 80°C"
  const temps = [...q.matchAll(/(\d+(?:\.\d+)?)\s*°C/g)].map((m) => `${m[1]}°C`);
  if (groups.length < 2 && temps.length >= 3 && has(q, /ทดลอง|ละลาย|อุณหภูมิ/)) {
    return tableIllus(
      'ตารางชุดทดลองที่อุณหภูมิต่างกันตามโจทย์',
      ['อุณหภูมิที่โจทย์กำหนด', 'ผลการทดลอง'],
      [...new Set(temps)].slice(0, 5).map((t) => [t, '?']),
      'แสดงเฉพาะระดับอุณหภูมิที่โจทย์ให้ ไม่แสดงผลการทดลองที่เป็นคำตอบ',
      'must',
    );
  }
  // Factor/outcome stated ("ทดลองว่า X มีผลต่อ Y หรือไม่"): tabulate the
  // stated factor and outcome, masking whichever role the stem asks for.
  const factorOutcome = q.match(/ทดลองว่า(.{2,36}?)มีผลต่อ(.{2,36}?)(?:หรือไม่|อย่างไร|ต้อง|ควร|ข้อใด)/)
    || q.match(/(.{2,36}?)มีผลต่อ(.{2,36}?)(?:หรือไม่|อย่างไร)/);
  if (factorOutcome && has(q, /ตัวแปร|ควบคุม|คงที่|ยุติธรรม|เป็นธรรม|ทดลอง/)) {
    const cleanFactor = factorOutcome[1].replace(/^.*?(?:ต้องการทดสอบว่า|ทดสอบว่า|ทดลองว่า)\s*/, '').replace(/["“”]/g, '');
    const factor = has(q, /ตัวแปรต้น/) ? '?' : clip(cleanFactor, 36);
    const outcome = has(q, /ตัวแปรตาม/) ? '?' : clip(factorOutcome[2].replace(/["“”]/g, ''), 36);
    return tableIllus(
      'ตารางการออกแบบการทดลองตามโจทย์',
      ['องค์ประกอบของการทดลอง', 'สิ่งที่โจทย์กล่าวถึง'],
      [
        ['ปัจจัยที่ศึกษา', factor],
        ['ผลที่วัดหรือสังเกต', outcome],
        ['สิ่งที่ต้องจัดให้เหมือนกัน', '?'],
      ],
      'แสดงเฉพาะปัจจัยและผลที่โจทย์กล่าวถึง ไม่ระบุตัวแปรที่เป็นคำตอบ',
      'must',
    );
  }
  // Single described setup (no comparison groups): apparatus/steps as given,
  // observed result left unknown. "Which experiment proves X" gets nothing,
  // because drawing the right setup would be the answer.
  if (groups.length < 2 && has(q, /ทดลอง|สังเกต|วัด/) && has(q, /นำ|ใส่|วาง|ต้ม|หยด|แขวน|ปล่อย|ตั้ง|คว่ำ|แช่|ลาก|ดึง|เคาะ|ดีด|ส่อง|ผ่า|เติม|คน/)
      && !has(q, /การทดลองใด|ทดลองใด|เครื่องมือใด|เหตุใดในการทดลอง|ทำการทดลองซ้ำ/)) {
    return twoBox(
      plantContext ? 'แผนภาพชุดทดลองพืชตามโจทย์' : 'แผนภาพชุดการทดลองตามโจทย์',
      plantContext ? 'ชุดทดลองพืช' : 'ชุดการทดลอง', scenarioOf(q, 44),
      'ผลที่สังเกต', '?',
      'แสดงเฉพาะวิธีจัดชุดทดลองตามโจทย์ ไม่แสดงผลที่เกิดขึ้นที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /ตัวแปร|ยุติธรรม|เป็นธรรม|fair test/i)) {
    // Setup not described: two-group comparison table, conditions unknown.
    return tableIllus(
      'ตารางเปรียบเทียบชุดทดลองตามโจทย์',
      ['ชุดทดลอง', 'เงื่อนไขที่กำหนด', 'ผลที่สังเกต'],
      [
        ['ชุดทดลอง A', '?', '?'],
        ['ชุดทดลอง B', '?', '?'],
      ],
      'ภาพเชิงหลักการของการเปรียบเทียบสองชุดทดลอง ไม่ระบุบทบาทของตัวแปรที่เป็นคำตอบ',
      'helpful',
    );
  }
  return null;
}

/* ------------------------------------------------------------ map / compass */

const DIRECTIONS = ['ทิศตะวันออกเฉียงเหนือ', 'ทิศตะวันออกเฉียงใต้', 'ทิศตะวันตกเฉียงเหนือ', 'ทิศตะวันตกเฉียงใต้', 'ทิศตะวันออก', 'ทิศตะวันตก', 'ทิศเหนือ', 'ทิศใต้'];

function inferMapCompass(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const directionMentioned = DIRECTIONS.some((d) => q.includes(d))
    || has(q, /เข็มทิศ|ดาวเหนือ|พระอาทิตย์ขึ้น|พระอาทิตย์ตก|ดวงอาทิตย์ขึ้น|ดวงอาทิตย์ตก|หันหน้าไปทาง|อยู่ทาง(เหนือ|ใต้|ตะวันออก|ตะวันตก)|ด้าน(เหนือ|ใต้|ตะวันออก|ตะวันตก)ของ/);
  const mapMentioned = has(q, /แผนที่|มาตราส่วน|ละติจูด|ลองจิจูด|พิกัดภูมิศาสตร์|เส้นศูนย์สูตร|เส้นชั้นความสูง/);
  if (!directionMentioned && !mapMentioned) return null;
  // Pure concept comparisons get no map (it would not represent the stem).
  if (has(q, /ภาพถ่ายทางอากาศ|รูปถ่ายทางอากาศ/) && has(q, /แตกต่าง|ข้อใดอธิบาย/)) return null;
  if (c.subject === 'science' && !has(q, /เข็มทิศ|ทิศ|ดาวเหนือ|มุมทิศ|พระอาทิตย์ขึ้น|พระอาทิตย์ตก/)) return null;

  // Map scale: show scale + map distance as given, real distance stays '?'.
  const scaleMatch =
    q.match(/มาตราส่วน\s*1\s*(เซนติเมตร|ซม\.)\s*(?:ต่อ|:|เท่ากับ(?:ระยะทางจริง)?)\s*([\d,]+(?:\.\d+)?)\s*(เมตร|กิโลเมตร|เซนติเมตร)/) ||
    q.match(/มาตราส่วน\s*1\s*:\s*([\d,]+)/);
  if (scaleMatch) {
    const scale = scaleMatch.length === 4
      ? `1 ${scaleMatch[1]} : ${scaleMatch[2]} ${scaleMatch[3]}`
      : `1 : ${scaleMatch[1]}`;
    const route = q.match(/จาก([ก-๙A-Za-z ]{2,20}?)ถึง([ก-๙A-Za-z ]{2,20}?)(?:ยาว|วัดได้|ระยะ)/);
    const mapDist = q.match(/(?:ระยะทางบนแผนที่|บนแผนที่|วัดได้|วัดระยะ[^0-9]{0,40}?ได้)[^0-9]{0,30}?(\d+(?:\.\d+)?)\s*(เซนติเมตร|ซม\.)/);
    const dims = q.match(/กว้าง\s*(\d+(?:\.\d+)?)\s*ซม\.\s*ยาว\s*(\d+(?:\.\d+)?)\s*ซม\./);
    // Map renderer needs places[]; a scale schematic is a table instead.
    return tableIllus(
      'ตารางมาตราส่วนแผนที่ตามโจทย์',
      ['รายการ', 'ค่าตามโจทย์'],
      [
        ['มาตราส่วน', scale],
        ...(route ? [['เส้นทาง', `${clip(route[1], 24)} ถึง ${clip(route[2], 24)}`]] : []),
        ...(mapDist ? [['ระยะบนแผนที่', `${mapDist[1]} ${mapDist[2]}`]] : []),
        ...(dims ? [['ขนาดบนแผนที่', `กว้าง ${dims[1]} ซม. ยาว ${dims[2]} ซม.`]] : []),
        ['ระยะทางจริง', '?'],
      ],
      'แสดงมาตราส่วนและระยะบนแผนที่ตามโจทย์ ระยะทางจริงเป็นค่าที่ต้องคำนวณ',
      'must',
    );
  }

  // Positions stated in the stem: "X อยู่ทางทิศเหนือของ Y" / "อยู่ทางเหนือของ Y".
  const points: Array<{ label: string; direction: string; relativeTo?: string }> = [];
  const dirAlt = [...DIRECTIONS, 'ตะวันออกเฉียงเหนือ', 'ตะวันออกเฉียงใต้', 'ตะวันตกเฉียงเหนือ', 'ตะวันตกเฉียงใต้', 'ตะวันออก', 'ตะวันตก', 'เหนือ', 'ใต้'].join('|');
  for (const m of q.matchAll(new RegExp(`([ก-๙A-Za-z]{2,24})\\s*(?:ตั้ง)?อยู่(?:ทาง|ด้าน)?\\s*(${dirAlt})(?:ของ\\s*([ก-๙A-Za-z]{2,24}))?`, 'g'))) {
    const label = clip(m[1].split(/หาก|เมื่อ|และ|บนแผนที่/).pop() ?? m[1], 24).replace(/ตั้ง$/, '');
    const relativeTo = m[3] ? clip(m[3].split(/และ|เมื่อ|หาก/)[0], 24) : undefined;
    const direction = m[2].startsWith('ทิศ') ? m[2] : `ทิศ${m[2]}`;
    if (label.length >= 2 && !/ภาค|ทิศ/.test(label)) points.push({ label, direction, ...(relativeTo ? { relativeTo } : {}) });
  }

  if (directionMentioned || points.length > 0) {
    const facing = q.match(new RegExp(`หันหน้า(?:ไป)?ทาง(${DIRECTIONS.join('|')})`))?.[1]
      ?? (has(q, /หันหน้าเข้าหาดวงอาทิตย์ขึ้น|ชมพระอาทิตย์ขึ้น|หันหน้าไปทางดวงอาทิตย์ขึ้น/) ? 'ทิศตะวันออก' : undefined);
    const rotation = q.match(/หมุนตัว(ตามเข็มนาฬิกา|ทวนเข็มนาฬิกา)[^0-9]{0,16}?(\d+)\s*องศา/);
    const azimuth = q.match(/มุมทิศ\s*(\d+)\s*องศา/);
    // Stated relative positions can be plotted schematically around the
    // reference place; coordinates encode only the stated direction.
    const ref = points.find((p) => p.relativeTo)?.relativeTo;
    if (points.length >= 1 && ref && !has(q, /ทิศใด|อยู่ทางทิศใด|ด้านใดของ/)) {
      const offset: Record<string, [number, number]> = {
        ทิศเหนือ: [50, 18], ทิศใต้: [50, 82], ทิศตะวันออก: [82, 50], ทิศตะวันตก: [18, 50],
        ทิศตะวันออกเฉียงเหนือ: [78, 22], ทิศตะวันออกเฉียงใต้: [78, 78],
        ทิศตะวันตกเฉียงเหนือ: [22, 22], ทิศตะวันตกเฉียงใต้: [22, 78],
      };
      const places = [
        { label: ref, x: 50, y: 50 },
        ...points.slice(0, 5).map((p) => {
          const [x, y] = offset[p.direction] ?? [50, 50];
          return { label: p.label, x, y };
        }),
      ];
      return make('map_timeline', 'must', {
        kind: 'map',
        title: 'แผนที่เชิงแผนภาพจากตำแหน่งที่โจทย์ระบุ',
        places,
        points: points.slice(0, 6),
        notToScale: true,
        note: 'ภาพเชิงแผนภาพ แสดงเฉพาะทิศสัมพัทธ์ที่โจทย์ระบุ ไม่ใช่แผนที่จริงและไม่ตามมาตรส่วน',
        altText: `แผนที่เชิงแผนภาพแสดง ${points.map((p) => `${p.label}อยู่${p.direction}ของ${p.relativeTo ?? ref}`).join(' ')} ไม่ใช่แผนที่จริง`,
      });
    }
    const dirCode: Record<string, string> = {
      ทิศเหนือ: 'N', ทิศตะวันออกเฉียงเหนือ: 'NE', ทิศตะวันออก: 'E', ทิศตะวันออกเฉียงใต้: 'SE',
      ทิศใต้: 'S', ทิศตะวันตกเฉียงใต้: 'SW', ทิศตะวันตก: 'W', ทิศตะวันตกเฉียงเหนือ: 'NW',
    };
    const asksDirection = has(q, /ทิศใด|อยู่ทางทิศใด|หันหน้าไปทางทิศใด|ด้านใด/);
    return make('map_timeline', 'must', {
      kind: 'compass',
      title: has(q, /ดาวเหนือ/) ? 'แผนภาพเข็มทิศสำหรับการหาทิศจากดาวเหนือ' : 'แผนภาพเข็มทิศและทิศหลัก',
      // Highlight only a direction the stem states as given, never the answer.
      ...(facing && !asksDirection ? { direction: dirCode[facing] } : {}),
      centerLabel: ref ?? (has(q, /ผู้สังเกต|ยืนอยู่/) ? 'ผู้สังเกต' : 'จุดอ้างอิง'),
      directions: ['ทิศเหนือ', 'ทิศตะวันออก', 'ทิศใต้', 'ทิศตะวันตก'],
      ...(points.length ? { points: points.slice(0, 6) } : {}),
      ...(facing ? { givenFacing: facing } : {}),
      ...(rotation ? { rotation: { sense: rotation[1], degrees: Number(rotation[2]) } } : {}),
      ...(azimuth ? { azimuthDegrees: Number(azimuth[1]) } : {}),
      notToScale: true,
      note: rotation
        ? `โจทย์กำหนดให้หมุนตัว${rotation[1]} ${rotation[2]} องศา ไม่แสดงทิศสุดท้ายที่เป็นคำตอบ`
        : azimuth
          ? `โจทย์กำหนดมุมทิศ ${azimuth[1]} องศา ไม่แสดงทิศที่เป็นคำตอบ`
          : 'แสดงทิศหลักแปดทิศ ไม่แสดงทิศที่เป็นคำตอบ',
      altText: `แผนภาพเข็มทิศแสดงทิศหลักแปดทิศ${facing ? ` โดยโจทย์กำหนดว่าเริ่มต้นหันหน้าไปทาง${facing}` : ''}${points.length ? ` ตำแหน่งที่โจทย์ระบุคือ ${points.map((p) => `${p.label}อยู่${p.direction}`).join(' ')}` : ''} โดยไม่เน้นทิศที่เป็นคำตอบ`,
    });
  }

  // Map legend / colours: swatches with unknown meanings.
  const colours = [...q.matchAll(/สี(เขียวเข้ม|เขียวอ่อน|เขียว|น้ำตาลเข้ม|น้ำตาล|เหลือง|ฟ้า|น้ำเงิน)/g)].map((m) => `สี${m[1]}`);
  if (colours.length >= 1 && has(q, /แผนที่/)) {
    return tableIllus(
      'ตารางสัญลักษณ์สีบนแผนที่ตามโจทย์',
      ['สีที่โจทย์กล่าวถึง', 'ความหมายบนแผนที่'],
      [...new Set(colours)].slice(0, 5).map((colour) => [colour, '?']),
      'แสดงเฉพาะสีที่โจทย์กล่าวถึง ความหมายของสีเป็นส่วนที่ต้องพิจารณา',
      'must',
    );
  }
  if (has(q, /เส้นชั้นความสูง/)) {
    const spacing = has(q, /ชิดกันมาก|ชิดกัน/) ? 'เส้นชั้นความสูงอยู่ชิดกัน' : has(q, /ห่างกันมาก|ห่างกัน/) ? 'เส้นชั้นความสูงอยู่ห่างกัน' : 'เส้นชั้นความสูง';
    return tableIllus(
      'ตารางเส้นชั้นความสูงบนแผนที่ภูมิประเทศ',
      ['ลักษณะเส้นที่โจทย์ระบุ', 'ลักษณะภูมิประเทศ'],
      [[spacing, '?']],
      'แสดงเฉพาะลักษณะเส้นที่โจทย์ระบุ ไม่ระบุความหมายที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (has(q, /องค์ประกอบ.*แผนที่|ส่วนประกอบของแผนที่|คำอธิบายสัญลักษณ์|สัญลักษณ์.*แผนที่/)) {
    const named = termsIn(q, ['ชื่อแผนที่', 'ทิศ', 'มาตราส่วน', 'คำอธิบายสัญลักษณ์', 'สัญลักษณ์']);
    return tableIllus(
      'ตารางองค์ประกอบของแผนที่ตามโจทย์',
      ['องค์ประกอบ', 'หน้าที่'],
      (named.length ? named : ['องค์ประกอบของแผนที่']).map((e) => [e, '?']),
      'แสดงเฉพาะองค์ประกอบที่โจทย์กล่าวถึง ไม่ระบุหน้าที่ที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  if (has(q, /พิกัดภูมิศาสตร์|เส้นละติจูด|เส้นลองจิจูด|ละติจูด\s*\d|ลองจิจูด\s*\d|เส้นศูนย์สูตร/)) {
    const lat = q.match(/ละติจูด\s*(\d+(?:\.\d+)?)\s*องศา(เหนือ|ใต้)/);
    const lon = q.match(/ลองจิจูด\s*(\d+(?:\.\d+)?)\s*องศา(ตะวันออก|ตะวันตก)/);
    return tableIllus(
      'ตารางเส้นละติจูดและลองจิจูดตามโจทย์',
      ['เส้นพิกัด', 'ค่าหรือลักษณะตามโจทย์'],
      [
        ['เส้นละติจูด', lat ? `${lat[1]} องศา${lat[2]}` : '?'],
        ['เส้นลองจิจูด', lon ? `${lon[1]} องศา${lon[2]}` : '?'],
      ],
      'ภาพเชิงหลักการ ไม่ระบุพิกัดที่เป็นคำตอบ',
      'helpful',
    );
  }
  return null;
}

/* ------------------------------------------------------------------ timeline */

const ERA_KEYWORDS = [
  'สมัยก่อนประวัติศาสตร์', 'สมัยประวัติศาสตร์', 'ทวารวดี', 'ศรีวิชัย', 'ลพบุรี', 'ล้านนา',
  'สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์', 'ลายสือไทย', 'เสียกรุง', 'สถาปนา',
  'กอบกู้เอกราช', 'สนธิสัญญา', 'เลิกทาส', 'เปลี่ยนแปลงการปกครอง', 'รัฐธรรมนูญฉบับแรก', 'สงครามโลก',
];

function inferTimeline(c: Ctx): InferredIllustration | null {
  const q = c.q;
  // Only years/eras printed in the stem. Other Thai eras (จ.ศ./ม.ศ./ร.ศ.)
  // are plotted as given; conversion targets stay '?'.
  const years = [...q.matchAll(/(พ\.ศ\.|ค\.ศ\.|จ\.ศ\.|ม\.ศ\.|ร\.ศ\.)\s*(\d{3,4})/g)].map((m) => ({
    era: m[1],
    year: Number(m[2]),
    idx: m.index ?? 0,
  }));
  const eras = termsIn(q, ERA_KEYWORDS);
  const eventLabelNear = (idx: number): string => {
    const window = q.slice(Math.max(0, idx - 70), idx + 70);
    return ERA_KEYWORDS.find((e) => window.includes(e)) ?? 'เหตุการณ์ตามโจทย์';
  };

  if (years.length >= 2) {
    const sortKey = (era: string, year: number): number =>
      era === 'พ.ศ.' ? year - 543 : era === 'ค.ศ.' ? year : year + 100000; // other eras: keep stem order last
    const events = years.slice(0, 6).map((y, i) => ({
      year: `${y.era} ${y.year}`,
      label: eventLabelNear(y.idx),
      sortKey: sortKey(y.era, y.year) + i / 1000,
    })).sort((a, b) => a.sortKey - b.sortKey)
      .map(({ year, label }) => ({ year, label }));
    return make('map_timeline', 'must', {
      kind: 'timeline',
      title: 'เส้นเวลาจากปีที่โจทย์ระบุ',
      events,
      note: 'แสดงเฉพาะปีและเหตุการณ์ที่ปรากฏในโจทย์',
      altText: `เส้นเวลาแสดง ${events.map((e) => `${e.year} ${e.label}`).join(' ')}`,
    });
  }
  if (years.length === 1) {
    const y = years[0];
    const conversion = has(q, /แปลงเป็น|ตรงกับปี|เป็นปีพุทธศักราช|เป็นปีคริสต์ศักราช|แปลงเป็นปี/);
    const asksEvent = has(q, /เหตุการณ์สำคัญใด|เหตุการณ์ใด|เกิดเหตุการณ์อะไร/);
    const label = asksEvent ? '?' : eventLabelNear(y.idx);
    return make('map_timeline', conversion ? 'helpful' : 'must', {
      kind: 'timeline',
      title: 'เส้นเวลาจากปีที่โจทย์ระบุ',
      events: conversion
        ? [{ year: `${y.era} ${y.year}`, label }, { year: '?', label: 'ปีที่แปลงแล้ว' }]
        : [{ year: `${y.era} ${y.year}`, label }],
      ...(conversion ? { convertedYear: '?' } : {}),
      note: conversion ? 'แสดงเฉพาะปีที่โจทย์ให้ ปีที่แปลงแล้วเป็นค่าที่ต้องคำนวณ' : 'แสดงเฉพาะปีที่ปรากฏในโจทย์',
      altText: `เส้นเวลาแสดงจุดปี ${y.era} ${y.year} ${label}${conversion ? ' โดยไม่แสดงปีที่แปลงแล้ว' : ''}`,
    });
  }
  // Year asked for a named event/era: timeline point with year '?'.
  if (c.subject === 'social' && eras.length >= 1 && has(q, /พ\.ศ\. ใด|ปีใด|เมื่อใด|ศักราชใด/)) {
    return make('map_timeline', 'helpful', {
      kind: 'timeline',
      title: 'เส้นเวลาของเหตุการณ์ตามโจทย์',
      events: [{ year: '?', label: eras[0] }],
      note: 'แสดงเฉพาะเหตุการณ์ที่โจทย์กล่าวถึง ปีที่เป็นคำตอบแสดงเป็นเครื่องหมายคำถาม',
      altText: `เส้นเวลาแสดงเหตุการณ์ ${eras[0]} โดยปีแสดงเป็นเครื่องหมายคำถาม`,
    });
  }
  // Era-only history stems: table in stem order (a timeline arrow would
  // assert chronological order), never when era identity is assessed.
  if (c.subject === 'social' && eras.length >= 2 && !has(q, /ยุคใด|สมัยใด|อาณาจักรใด/)) {
    return tableIllus(
      'ตารางสมัยทางประวัติศาสตร์ที่โจทย์กล่าวถึง',
      ['สมัยหรือเหตุการณ์ที่โจทย์กล่าวถึง', 'ประเด็นที่ต้องพิจารณา'],
      eras.slice(0, 6).map((e) => [e, '?']),
      'แสดงเฉพาะชื่อสมัยที่โจทย์กล่าวถึงตามลำดับในโจทย์ ไม่เรียงลำดับก่อนหลังทางประวัติศาสตร์',
      'helpful',
    );
  }
  // Single era with a stated phase comparison (ตอนต้น/ตอนปลาย).
  if (c.subject === 'social' && eras.length === 1 && has(q, /ตอนต้น|ตอนปลาย|ต้นสมัย|ปลายสมัย/)) {
    const phases = termsIn(q, ['ตอนต้น', 'ตอนปลาย', 'ต้นสมัย', 'ปลายสมัย']);
    return tableIllus(
      `ตารางสมัย${eras[0]}ตามโจทย์`,
      ['ช่วงสมัย', 'ลักษณะการปกครองหรือประเด็นตามโจทย์'],
      phases.map((p) => [`${eras[0]}${p}`, '?']),
      'แสดงเฉพาะช่วงสมัยที่โจทย์กล่าวถึง ไม่ระบุลักษณะที่เป็นคำตอบ',
      'helpful',
    );
  }
  return null;
}

/* ------------------------------------------------- helpful generic schematics */

function inferEcosystem(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const eco = has(q, /ระบบนิเวศ|ความสัมพันธ์ของสิ่งมีชีวิต|ความสัมพันธ์ระหว่าง|ภาวะพึ่งพา|ภาวะอิงอาศัย|ภาวะปรสิต|ภาวะได้ประโยชน์|ผู้ย่อยสลาย|ผู้ผลิต|ผู้บริโภค|การปรับตัวของ|สมดุลของระบบนิเวศ|ความหลากหลายทางชีวภาพ/);
  if (!eco) return null;
  // Quoted pairs: "ปลวกกับโพรโทซัวในลำไส้ปลวก" และ "ผึ้งกับดอกไม้"
  const pairs = [...q.matchAll(/["“]([^"”]{2,40}?กับ[^"”]{2,40}?)["”]/g)].map((m) => clip(m[1], 40));
  if (pairs.length >= 1) {
    return tableIllus(
      'ตารางคู่สิ่งมีชีวิตและความสัมพันธ์ตามโจทย์',
      ['คู่สิ่งมีชีวิตที่โจทย์กล่าวถึง', 'ชนิดความสัมพันธ์'],
      [...new Set(pairs)].slice(0, 5).map((p) => [p, '?']),
      'แสดงเฉพาะคู่สิ่งมีชีวิตที่โจทย์กล่าวถึง ไม่ระบุชนิดความสัมพันธ์ที่เป็นคำตอบ',
      'must',
    );
  }
  // Relationship type named with its benefit symbols stated in the stem:
  // restate the symbols, the matching pair stays '?'.
  const symbols = q.match(/\(\s*([+0-])\s*,\s*([+0-])\s*\)/);
  const relType = termsIn(q, ['ภาวะอิงอาศัย', 'ภาวะพึ่งพากัน', 'ภาวะปรสิต', 'ภาวะได้ประโยชน์ร่วมกัน', 'ภาวะเกื้อกูล'])[0];
  if (relType && (symbols || has(q, /ได้ประโยชน์|เสียประโยชน์|ไม่ได้และไม่เสีย/))) {
    return tableIllus(
      `ตาราง${relType}ตามโจทย์`,
      ['ฝ่าย', 'ผลที่ได้รับตามโจทย์'],
      [
        ['สิ่งมีชีวิตฝ่ายที่ 1', symbols ? symbols[1] : 'ตามที่โจทย์ระบุ'],
        ['สิ่งมีชีวิตฝ่ายที่ 2', symbols ? symbols[2] : 'ตามที่โจทย์ระบุ'],
        ['คู่สิ่งมีชีวิตที่เป็นตัวอย่าง', '?'],
      ],
      'แสดงเฉพาะสัญลักษณ์ผลประโยชน์ที่โจทย์ให้ ไม่ระบุคู่สิ่งมีชีวิตที่เป็นคำตอบ',
      'must',
    );
  }
  const organisms = termsIn(q, ORGANISMS);
  const roles = termsIn(q, ['ผู้ผลิต', 'ผู้บริโภค', 'ผู้ย่อยสลาย']);
  if (organisms.length >= 2) {
    return tableIllus(
      'ตารางสิ่งมีชีวิตในระบบนิเวศตามโจทย์',
      ['สิ่งมีชีวิตที่โจทย์กล่าวถึง', 'บทบาทหรือความสัมพันธ์'],
      organisms.slice(0, 6).map((o) => [o, '?']),
      'แสดงเฉพาะสิ่งมีชีวิตที่โจทย์กล่าวถึง ไม่ระบุบทบาทหรือชนิดความสัมพันธ์ที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (roles.length >= 1 && has(q, /หายไป|ขาด|ไม่มี|ผลกระทบ|หน้าที่|ทำหน้าที่/)) {
    return twoBox('แผนภาพบทบาทในระบบนิเวศตามโจทย์', roles[0], scenarioOf(q, 44),
      'ผลกระทบหรือหน้าที่ที่เกี่ยวข้อง', '?', 'ไม่ระบุผลกระทบหรือหน้าที่ที่เป็นคำตอบ', 'helpful', 'ecosystem');
  }
  if (roles.length >= 2) {
    return tableIllus(
      'ตารางบทบาทของสิ่งมีชีวิตในระบบนิเวศตามโจทย์',
      ['บทบาทที่โจทย์กล่าวถึง', 'สิ่งมีชีวิตที่ทำหน้าที่นั้น'],
      roles.map((r) => [r, '?']),
      'แสดงเฉพาะบทบาทที่โจทย์กล่าวถึง ไม่ระบุสิ่งมีชีวิตที่เป็นคำตอบ',
      'helpful',
    );
  }
  return null;
}

const MATERIALS = [
  'ทองแดง', 'อะลูมิเนียม', 'เหล็ก', 'ไม้', 'พลาสติก', 'ยาง', 'กระจกฝ้า', 'กระดาษไข', 'แก้ว',
  'กระดาษ', 'ผ้า', 'เซรามิก', 'โฟม', 'แกรไฟต์', 'ดินน้ำมัน', 'ฟองน้ำ', 'เงิน', 'ทองคำ',
  'สังกะสี', 'ตะกั่ว', 'ดินเหนียว', 'ทราย', 'หิน', 'ขนสัตว์', 'เส้นใย', 'โลหะ',
];

function inferMaterials(c: Ctx): InferredIllustration | null {
  const q = c.q;
  // Scratch-hardness relations stated in the stem; ranking stays '?'.
  const scratches = [...q.matchAll(/\b([A-D])\s*ขูด\s*([A-D])\s*เป็นรอย/g)];
  if (scratches.length >= 2) {
    return tableIllus(
      'ตารางการทดสอบความแข็งด้วยการขูดขีดตามโจทย์',
      ['คู่ที่ทดสอบ', 'ผลที่โจทย์ระบุ'],
      [...scratches.map((m) => [`${m[1]} ขูด ${m[2]}`, 'เป็นรอย']), ['ลำดับความแข็ง', '?']],
      'แสดงเฉพาะผลการขูดขีดที่โจทย์ระบุ ไม่เรียงลำดับความแข็งที่เป็นคำตอบ',
      'must',
    );
  }
  // Elasticity samples with stated outcomes.
  const samples = [...q.matchAll(/สาย\s*([A-Z])\s*([^,;:]{2,36})/g)];
  if (samples.length >= 3 && has(q, /ยืดหยุ่น|ยืด|หดกลับ/)) {
    return tableIllus(
      'ตารางการทดสอบความยืดหยุ่นตามโจทย์',
      ['สายวัสดุ', 'ผลที่โจทย์ระบุ'],
      [...samples.slice(0, 5).map((m) => [`สาย ${m[1]}`, clip(m[2], 36)]), ['วัสดุที่ยืดหยุ่นดีที่สุด', '?']],
      'แสดงเฉพาะผลของแต่ละสายตามโจทย์ ไม่ระบุวัสดุที่เป็นคำตอบ',
      'must',
    );
  }
  const propertyContext = has(q, /วัสดุ|ตัวนำความร้อน|ฉนวนความร้อน|นำไฟฟ้า|ตัวนำไฟฟ้า|ฉนวนไฟฟ้า|สมบัติทางกายภาพ|ตัวกลางโปร่งใส|ตัวกลางโปร่งแสง|วัตถุทึบแสง|ความแข็ง|ความยืดหยุ่น|การนำความร้อน/);
  if (!propertyContext) return null;
  const found = termsIn(q, MATERIALS);
  const property = has(q, /ตัวนำไฟฟ้า|ฉนวนไฟฟ้า|นำไฟฟ้า/) ? 'การนำไฟฟ้า'
    : has(q, /ตัวกลางโปร่ง|วัตถุทึบแสง|แสงผ่าน/) ? 'ประเภทตัวกลางของแสง'
    : has(q, /ความร้อน/) ? 'การนำความร้อน'
    : 'สมบัติที่ต้องพิจารณา';
  if (found.length >= 2) {
    return tableIllus(
      'ตารางวัสดุที่โจทย์กล่าวถึง',
      ['วัสดุ', property],
      found.slice(0, 7).map((m) => [m, '?']),
      'แสดงเฉพาะชื่อวัสดุในโจทย์ ไม่ระบุสมบัติหรือประเภทที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (found.length === 1) {
    return twoBox('แผนภาพสมบัติของวัสดุตามโจทย์', found[0], 'วัสดุที่โจทย์กล่าวถึง',
      property, '?', 'ไม่ระบุสมบัติหรือประเภทที่เป็นคำตอบ', 'helpful');
  }
  // Property defined in the stem, material asked (in the choices): restate
  // the stated property, material stays '?'.
  if (has(q, /ตัวนำไฟฟ้า|ฉนวนไฟฟ้า|ตัวกลางโปร่งใส|ตัวกลางโปร่งแสง|วัตถุทึบแสง/)) {
    const kind = termsIn(q, ['ตัวนำไฟฟ้า', 'ฉนวนไฟฟ้า', 'ตัวกลางโปร่งใส', 'ตัวกลางโปร่งแสง', 'วัตถุทึบแสง'])[0];
    return twoBox('แผนภาพสมบัติของวัสดุตามโจทย์', kind, scenarioOf(q, 44),
      'วัสดุที่เป็นตัวอย่าง', '?', 'ไม่ระบุวัสดุที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

function inferWeather(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (!has(q, /ลมฟ้าอากาศ|เมฆ|หมอก|พายุ|ความชื้น|ลมมรสุม|มรสุม|หยาดน้ำฟ้า|ลมบก|ลมทะเล|น้ำค้าง|ลูกเห็บ|หิมะ|แก๊สเรือนกระจก|ภาวะโลกร้อน/)) return null;
  if (has(q, /วัฏจักรน้ำ/)) return null;
  // Land/sea breeze: direction stated -> cause '?'; direction asked -> '?'.
  if (has(q, /ลมบก|ลมทะเล/)) {
    const stated = q.match(/ลม(?:ทะเล|บก)?พัดจาก(ทะเล|ฝั่ง|พื้นดิน)[^.]{0,24}?(?:เข้าสู่|ออกสู่|ไปยัง|ไปสู่)(ทะเล|ฝั่ง|พื้นดิน)/);
    if (stated && !has(q, /พัดจากทิศทางใด|พัดจากที่ใด|ทิศทางใดไปยัง/)) {
      return twoBox('แผนภาพลมบกและลมทะเลตามโจทย์', `ลมพัดจาก${stated[1]}`, `ไปยัง${stated[2]}ตามที่โจทย์ระบุ`,
        'สาเหตุของการเกิดลม', '?', 'แสดงเฉพาะทิศทางลมที่โจทย์ระบุ ไม่ระบุสาเหตุที่เป็นคำตอบ', 'must', 'weather');
    }
    return tableIllus(
      'ตารางลมบกและลมทะเลตามโจทย์',
      ['สถานที่', 'ทิศทางการพัดของลม'],
      [['ทะเล', '?'], ['ฝั่งหรือพื้นดิน', '?']],
      'แสดงเฉพาะสถานที่ที่โจทย์กล่าวถึง ไม่ระบุทิศทางลมหรือสาเหตุที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /มรสุม/)) {
    const months = q.match(/เดือน(พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|มกราคม|กุมภาพันธ์)[^.]{0,30}?เดือน(พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|มกราคม|กุมภาพันธ์)/);
    return tableIllus(
      'ตารางลมมรสุมตามโจทย์',
      ['รายการ', 'ข้อมูลตามโจทย์'],
      [
        ['ช่วงเวลาที่โจทย์ระบุ', months ? `เดือน${months[1]}ถึงเดือน${months[2]}` : 'ตามที่โจทย์ระบุ'],
        ...(has(q, /มหาสมุทรอินเดีย/) ? [['แหล่งความชื้นที่โจทย์ระบุ', 'มหาสมุทรอินเดีย']] : []),
        has(q, /มรสุมใด|ชนิดใด/)
          ? ['ชนิดของลมมรสุม', '?']
          : ['สิ่งที่ลมมรสุมพัดพามาหรือผลที่เกิดขึ้น', '?'],
      ],
      'แสดงเฉพาะช่วงเวลาและข้อมูลที่โจทย์ให้ ไม่ระบุชนิดลมมรสุมที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /แก๊สเรือนกระจก|ภาวะโลกร้อน/)) {
    return twoBox('แผนภาพภาวะเรือนกระจกตามโจทย์', 'แก๊สเรือนกระจก', scenarioOf(q, 44),
      has(q, /แก๊สใด|แก๊สชนิดใด/) ? 'แก๊สที่เป็นคำตอบ' : 'ผลต่ออุณหภูมิของโลก', '?',
      'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุแก๊สหรือผลที่เป็นคำตอบ', 'helpful', 'weather');
  }
  const elements = termsIn(q, ['น้ำค้างแข็ง', 'น้ำค้าง', 'ลูกเห็บ', 'หิมะ', 'เมฆ', 'หมอก', 'ฝน', 'พายุ', 'หยาดน้ำฟ้า', 'ความชื้นสัมพัทธ์']);
  if (elements.length >= 2) {
    // Positions/processes are usually the assessed point: keep them '?'.
    return tableIllus(
      'ตารางปรากฏการณ์ลมฟ้าอากาศตามโจทย์',
      ['ปรากฏการณ์ที่โจทย์กล่าวถึง', 'ตำแหน่งหรือกระบวนการเกิด'],
      elements.slice(0, 6).map((e) => [e, '?']),
      'แสดงเฉพาะปรากฏการณ์ที่โจทย์กล่าวถึง ไม่ระบุตำแหน่งหรือกระบวนการที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (elements.length === 1) {
    return twoBox('แผนภาพปรากฏการณ์ลมฟ้าอากาศตามโจทย์', elements[0], scenarioOf(q, 44),
      'สภาพอากาศหรือกระบวนการที่เกี่ยวข้อง', '?', 'ไม่ระบุสภาพอากาศหรือกระบวนการที่เป็นคำตอบ', 'helpful', 'weather');
  }
  return null;
}

const REGIONS = ['ภาคตะวันออกเฉียงเหนือ', 'ภาคเหนือ', 'ภาคกลาง', 'ภาคตะวันออก', 'ภาคตะวันตก', 'ภาคใต้', 'ภาคอีสาน'];

const RIVERS = [
  'แม่น้ำเจ้าพระยา', 'แม่น้ำปิง', 'แม่น้ำวัง', 'แม่น้ำยม', 'แม่น้ำน่าน', 'แม่น้ำชี', 'แม่น้ำมูล',
  'แม่น้ำโขง', 'แม่น้ำสาละวิน', 'แม่น้ำแม่กลอง', 'แม่น้ำท่าจีน', 'แม่น้ำบางปะกง', 'แม่น้ำป่าสัก',
  'แม่น้ำลพบุรี', 'แม่น้ำน้อย', 'แม่น้ำตาปี', 'แม่น้ำปัตตานี', 'แม่น้ำกก', 'แม่น้ำอิง',
];

function inferGeographyRegion(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  const regions = termsIn(q, REGIONS);
  const rivers = termsIn(q, RIVERS);
  const features = termsIn(q, ['แอ่งที่ราบสูง', 'ที่ราบลุ่ม', 'ที่ราบสูง', 'ทิวเขา', 'ภูเขา', 'ชายฝั่งทะเล', 'ชายฝั่ง', 'อ่าวไทย', 'อ่าว', 'ทะเล', 'ป่าชายเลน', 'หมู่เกาะ', 'เกาะ', 'ดินเค็ม', 'ปากแม่น้ำ']);
  // Which region: features stated, region name masked as '?' (before rivers,
  // since the feature list often names a river as a clue).
  if (has(q, /ภูมิภาคใด|ภาคใด/) && features.length >= 1) {
    return twoBox('แผนภาพลักษณะภูมิประเทศตามโจทย์', 'ลักษณะภูมิประเทศตามโจทย์', scenarioOf(q, 44),
      'ภูมิภาค', '?', 'แสดงเฉพาะลักษณะที่โจทย์ให้ ไม่ระบุภูมิภาคที่เป็นคำตอบ', 'must', 'experiment');
  }
  // Rivers named: tabulate them, course/confluence/province stays '?'
  // unless the stem itself states it as given information.
  if (rivers.length >= 2 || (rivers.length === 1 && has(q, /ไหลผ่าน|ไหลรวม|บรรจบ|พรมแดน|กั้นแม่น้ำ|จังหวัดใด|สายใด/))) {
    const asksRivers = has(q, /แม่น้ำสายใด|แม่น้ำใดบ้าง|ได้แก่ข้อใด|สายใดตามลำดับ/);
    return tableIllus(
      'ตารางแม่น้ำตามโจทย์',
      ['แม่น้ำที่โจทย์กล่าวถึง', 'เส้นทางหรือจังหวัดที่เกี่ยวข้อง'],
      [
        ...rivers.slice(0, 6).map((r) => [r, '?']),
        ...(asksRivers ? [['แม่น้ำที่เป็นคำตอบ', '?']] : []),
      ],
      'แสดงเฉพาะชื่อแม่น้ำที่โจทย์กล่าวถึง ไม่ระบุเส้นทางหรือชื่อแม่น้ำที่เป็นคำตอบ',
      'must',
    );
  }
  if (regions.length >= 2) {
    return tableIllus(
      'ตารางเปรียบเทียบภูมิภาคตามโจทย์',
      ['ภูมิภาคที่โจทย์กล่าวถึง', 'ลักษณะทางกายภาพหรือเศรษฐกิจ'],
      regions.slice(0, 6).map((r) => [r, '?']),
      'แสดงเฉพาะภูมิภาคที่โจทย์กล่าวถึง ไม่ระบุลักษณะที่เป็นคำตอบและไม่ใช่แผนที่จริง',
      'helpful',
    );
  }
  if (regions.length === 1 && (features.length >= 1 || has(q, /ภูมิประเทศ|ภูมิอากาศ|อาชีพ|พืชเศรษฐกิจ|ทรัพยากร|บ้านเรือน|ประเพณี|วัฒนธรรม/))) {
    return tableIllus(
      `ตาราง${regions[0]}ตามโจทย์`,
      ['รายการ', 'ข้อมูลตามโจทย์'],
      [
        ['ภูมิภาค', regions[0]],
        ...(features.length ? [['ลักษณะที่โจทย์กล่าวถึง', features.join(' ')]] : []),
        ['ประเด็นที่ต้องพิจารณา', '?'],
      ],
      'แสดงเฉพาะภูมิภาคและลักษณะที่โจทย์กล่าวถึง ไม่ใช่แผนที่จริงและไม่ระบุคำตอบ',
      'helpful',
    );
  }
  // Coastal/mangrove/island livelihood context without a named region.
  if (features.length >= 2 && has(q, /อาชีพ|ชุมชน|ปลูกป่า|ชายฝั่ง|หมู่เกาะ/)) {
    return twoBox('แผนภาพลักษณะพื้นที่ตามโจทย์', 'ลักษณะพื้นที่ตามโจทย์', features.join(' '),
      'อาชีพหรือผลที่เกี่ยวข้อง', '?', 'แสดงเฉพาะลักษณะพื้นที่ที่โจทย์ให้ ไม่ระบุอาชีพหรือผลที่เป็นคำตอบ', 'helpful', 'experiment');
  }
  return null;
}

const CIVICS_BODIES = [
  'สมาชิกสภาผู้แทนราษฎร', 'สภาผู้แทนราษฎร', 'วุฒิสภา', 'รัฐสภา', 'คณะรัฐมนตรี', 'นายกรัฐมนตรี',
  'ศาลรัฐธรรมนูญ', 'ศาลยุติธรรม', 'ศาลปกครอง', 'คณะกรรมการการเลือกตั้ง', 'กกต.',
  'องค์การบริหารส่วนจังหวัด', 'องค์การบริหารส่วนตำบล', 'อบจ.', 'อบต.', 'เทศบาล',
  'กรุงเทพมหานคร', 'เมืองพัทยา', 'ผู้ว่าราชการจังหวัด', 'นายกเทศมนตรี', 'นายก อบต.', 'นายก อบจ.',
  'ผู้ว่าราชการกรุงเทพมหานคร', 'องค์กรปกครองส่วนท้องถิ่น', 'รัฐธรรมนูญ',
];

function inferCivics(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  // Election eligibility first: bodies named in passing must not relabel it.
  if (has(q, /สิทธิเลือกตั้ง|ผู้มีสิทธิเลือกตั้ง/) && has(q, /อายุ|กี่ปี/)) {
    return tableIllus(
      'ตารางสิทธิเลือกตั้งตามโจทย์',
      ['รายการ', 'ข้อมูลตามโจทย์'],
      [['ผู้มีสิทธิเลือกตั้ง', 'ประชาชนชาวไทย'], ['อายุขั้นต่ำในวันเลือกตั้ง', '?']],
      'แสดงเฉพาะรายการที่โจทย์กล่าวถึง ไม่ระบุอายุที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  const powers = termsIn(q, ['อำนาจนิติบัญญัติ', 'อำนาจบริหาร', 'อำนาจตุลาการ']);
  const bodies = termsIn(q, CIVICS_BODIES);
  if (has(q, /โพสต์|ละเมิดสิทธิ/) && powers.length === 0 && bodies.length === 0) return null;
  // Powers named: institutions are never mapped to them.
  if (powers.length >= 1) {
    return tableIllus(
      'ตารางอำนาจอธิปไตยตามโจทย์',
      ['อำนาจที่โจทย์กล่าวถึง', 'องค์กรที่ใช้อำนาจนั้น'],
      powers.map((p) => [p, '?']),
      'แสดงเฉพาะอำนาจที่โจทย์กล่าวถึง ไม่ระบุองค์กรที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  if (bodies.length >= 2) {
    const aspect = has(q, /เข้าสู่ตำแหน่ง|มาจาก|เลือกตั้ง|แต่งตั้ง/) ? 'ที่มาของตำแหน่ง'
      : has(q, /แตกต่าง/) ? 'บทบาทที่แตกต่างกัน' : 'หน้าที่หลัก';
    return tableIllus(
      'ตารางโครงสร้างการปกครองตามโจทย์',
      ['สถาบันหรือองค์กรที่โจทย์กล่าวถึง', aspect],
      bodies.slice(0, 6).map((b) => [b, '?']),
      'แสดงเฉพาะสถาบันหรือองค์กรที่โจทย์กล่าวถึง ไม่ระบุหน้าที่หรือที่มาที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  if (bodies.length === 1 && has(q, /หน้าที่|อำนาจ|บทบาท|ดูแล|ได้ตำแหน่ง|มาจาก|สำคัญ|สูงสุด|กี่ใบ|อายุ/)) {
    const aspect = has(q, /ได้ตำแหน่ง|มาจาก/) ? 'ที่มาของตำแหน่ง'
      : has(q, /กฎหมายสูงสุด/) ? 'เหตุผลที่เป็นกฎหมายสูงสุด'
      : has(q, /กี่ใบ/) ? 'จำนวนบัตรและสิ่งที่เลือก'
      : 'หน้าที่หรือบทบาทหลัก';
    return tableIllus(
      'ตารางโครงสร้างการปกครองตามโจทย์',
      ['สถาบันหรือองค์กรที่โจทย์กล่าวถึง', aspect],
      [[bodies[0], '?']],
      'แสดงเฉพาะสถาบันหรือองค์กรที่โจทย์กล่าวถึง ไม่ระบุคำตอบ',
      'helpful',
      'structure',
    );
  }
  return null;
}

/* ------------------------------------------------------------- light / sound */

function inferLightSound(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  // --- light: mirror reflection, refraction, lenses, prism ---
  if (has(q, /กระจกเงาราบ|กระจกเงา|กระจก/) && has(q, /แสง|สะท้อน|ภาพ|มุม/)) {
    const angle = q.match(/มุมตกกระทบ\s*(\d+(?:\.\d+)?)\s*องศา/)?.[1]
      ?? q.match(/ทำมุม(?:ตกกระทบ)?\s*(\d+(?:\.\d+)?)\s*องศา/)?.[1];
    if (angle) {
      return tableIllus(
        'ตารางการสะท้อนของแสงบนกระจกเงาราบตามโจทย์',
        ['รายการ', 'ค่าตามโจทย์'],
        [['มุมตกกระทบกับเส้นปกติ', `${angle} องศา`], ['มุมสะท้อนกับเส้นปกติ', '?']],
        'แสดงเฉพาะมุมตกกระทบที่โจทย์ให้ ไม่แสดงมุมสะท้อนที่เป็นคำตอบ',
        'must',
      );
    }
    if (has(q, /เวลา|นาฬิกา/)) {
      const seen = q.match(/เห็นเข็มชี้เวลา\s*([\d:]+)/)?.[1];
      return tableIllus(
        'ตารางภาพในกระจกเงาราบตามโจทย์',
        ['รายการ', 'เวลาตามโจทย์'],
        [['เวลาที่เห็นในกระจก', seen ?? 'ตามที่โจทย์ระบุ'], ['เวลาจริง', '?']],
        'แสดงเฉพาะเวลาที่เห็นในกระจกตามโจทย์ ไม่แสดงเวลาจริงที่เป็นคำตอบ',
        'must',
      );
    }
    return twoBox('แผนภาพแสงกับกระจกเงาตามโจทย์', 'แสงตกกระทบกระจกเงาราบ', scenarioOf(q, 44),
      'แสงสะท้อนหรือภาพที่เห็น', '?', 'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุสมบัติหรืออุปกรณ์ที่เป็นคำตอบ', 'must');
  }
  if (has(q, /หักเห|หลอดดูด[^.]{0,30}แก้วน้ำ|ดินสอ[^.]{0,30}น้ำ|ปริซึม|สเปกตรัม|รุ้งกินน้ำ/)) {
    if (has(q, /ปริซึม|สเปกตรัม/)) {
      return tableIllus(
        'ตารางการกระจายแสงผ่านปริซึมตามโจทย์',
        ['รายการ', 'ข้อมูลตามโจทย์'],
        [['แสงที่ส่องผ่านปริซึม', 'แสงสีขาว'], ['แสงที่หักเหน้อยที่สุด', '?'], ['แสงที่หักเหมากที่สุด', '?']],
        'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุสีแสงที่เป็นคำตอบ',
        'must',
      );
    }
    return twoBox('แผนภาพแสงผ่านตัวกลางตามโจทย์', 'แสงผ่านตัวกลางตามโจทย์', scenarioOf(q, 44),
      'ปรากฏการณ์หรือสมบัติของแสง', '?', 'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุสมบัติที่เป็นคำตอบ', 'must');
  }
  if (has(q, /เลนส์นูน|เลนส์เว้า|แว่นขยาย|สายตาสั้น|สายตายาว|แว่นตา/)) {
    const lens = termsIn(q, ['เลนส์นูน', 'เลนส์เว้า'])[0];
    const eye = termsIn(q, ['สายตาสั้น', 'สายตายาว', 'แว่นขยาย'])[0];
    return twoBox('แผนภาพเลนส์ตามโจทย์', eye ?? lens ?? 'เลนส์', scenarioOf(q, 44),
      lens && eye ? 'ลักษณะภาพที่เกิด' : 'ชนิดของเลนส์หรือลักษณะภาพ', '?',
      'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุชนิดเลนส์หรือภาพที่เป็นคำตอบ', 'must');
  }
  if (has(q, /แสงเดินทาง|แสงเคลื่อนที่|ตัวกลางของแสง/) && has(q, /เส้นตรง|ทิศทาง|อย่างไร|สมบัติ/)) {
    return twoBox('แผนภาพการเดินทางของแสงตามโจทย์', 'แหล่งกำเนิดแสง', scenarioOf(q, 44),
      'ลักษณะการเดินทางของแสง', '?', 'ไม่ระบุลักษณะที่เป็นคำตอบ', 'helpful');
  }
  // --- sound: echo, pitch/loudness, medium, vibration ---
  if (!has(q, /เสียง/)) return null;
  if (has(q, /เสียงสะท้อน|สะท้อนกลับ|หน้าผา|พื้นทะเล|โซนาร์|sonar|echolocation/i)) {
    const speed = q.match(/อัตราเร็ว[^0-9]{0,24}?([\d,]+(?:\.\d+)?)\s*(?:ม\.|เมตร)/)?.[1];
    const time = q.match(/เวลา\s*(\d+(?:\.\d+)?)\s*วินาที/)?.[1];
    return tableIllus(
      'ตารางเสียงสะท้อนตามโจทย์',
      ['รายการ', 'ค่าตามโจทย์'],
      [
        ...(speed ? [['อัตราเร็วของเสียง', `${speed} เมตรต่อวินาที`]] : []),
        ...(time ? [['เวลาที่เสียงสะท้อนกลับ', `${time} วินาที`]] : []),
        ['ระยะทางถึงสิ่งกีดขวาง', '?'],
      ],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงระยะทางที่เป็นคำตอบ',
      'must',
    );
  }
  const bottles = [...q.matchAll(/(?:ใบ|แก้ว|ขวด)\s*([A-Dก-ง])\b[^,;:]{0,20}?(น้ำมากที่สุด|น้ำน้อยที่สุด|น้ำมาก|น้ำน้อย|น้ำเต็ม|แก้วเปล่า)/g)];
  if (bottles.length >= 2 || has(q, /ขวดแก้วเหมือนกัน|แก้วน้ำเหมือนกัน|เคาะแก้ว|เป่าลมข้ามปากขวด/)) {
    const rows = bottles.length >= 2
      ? bottles.slice(0, 5).map((m) => [`ใบ ${m[1]}`, m[2], '?'])
      : [['ใบที่ 1', 'ระดับน้ำตามโจทย์', '?'], ['ใบที่ 2', 'ระดับน้ำตามโจทย์', '?']];
    return tableIllus(
      'ตารางระดับน้ำกับเสียงตามโจทย์',
      ['ภาชนะ', 'ระดับน้ำตามโจทย์', 'เสียงสูงหรือต่ำ'],
      rows,
      'แสดงเฉพาะระดับน้ำที่โจทย์ระบุ ไม่ระบุเสียงที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /ความถี่|เสียงสูง|เสียงต่ำ|เสียงแหลม|เสียงทุ้ม|สายกีตาร์|ส้อมเสียง|เดซิเบล|ความดัง|เสียงดัง|เสียงค่อย/)) {
    const factors = termsIn(q, ['ความถี่สูง', 'ความถี่', 'สายเส้นเล็ก', 'ขึงตึง', 'ดีดเบา', 'ดีดแรง', 'ตีแรง', 'ตีเบา', 'ขันสายให้ตึง', 'สายที่สั่นสั้นลง']);
    return tableIllus(
      'ตารางปัจจัยของเสียงตามโจทย์',
      ['ปัจจัยที่โจทย์กล่าวถึง', 'ลักษณะเสียงที่เกิดขึ้น'],
      (factors.length ? factors : ['แหล่งกำเนิดเสียงตามโจทย์']).slice(0, 5).map((f) => [f, '?']),
      'แสดงเฉพาะปัจจัยที่โจทย์กล่าวถึง ไม่ระบุลักษณะเสียงที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /ตัวกลาง|สุญญากาศ|รางรถไฟ|ไม่มีอากาศ|โทรศัพท์ถ้วยกระดาษ|เส้นด้าย/)) {
    const media = termsIn(q, ['รางรถไฟเหล็ก', 'อากาศ', 'น้ำ', 'สุญญากาศ', 'เส้นด้าย', 'ของแข็ง', 'ของเหลว', 'แก๊ส']);
    return tableIllus(
      'ตารางตัวกลางของเสียงตามโจทย์',
      ['ตัวกลางที่โจทย์กล่าวถึง', 'การเดินทางของเสียง'],
      (media.length ? media : ['ตัวกลางตามโจทย์']).slice(0, 6).map((m) => [m, '?']),
      'แสดงเฉพาะตัวกลางที่โจทย์กล่าวถึง ไม่ระบุผลที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /สั่นสะเทือน|การสั่น|แหล่งกำเนิดเสียง/)) {
    return twoBox('แผนภาพการเกิดเสียงตามโจทย์', 'แหล่งกำเนิดเสียง', scenarioOf(q, 44),
      'ปรากฏการณ์ที่ทำให้เกิดเสียง', '?', 'ไม่ระบุปรากฏการณ์ที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

/* ---------------------------------------------- separation / matter change */

function inferSeparationMatter(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  const components = termsIn(q, [
    'ผงตะไบเหล็ก', 'ผงเหล็ก', 'ทรายละเอียด', 'ทราย', 'เกลือแกง', 'ลูกเหม็น', 'กากกะทิ', 'น้ำกะทิ',
    'ผงถ่าน', 'น้ำโคลน', 'น้ำทะเล', 'น้ำบริสุทธิ์', 'ข้าวเปลือก', 'ข้าวสาร', 'เมล็ดข้าว', 'น้ำตาล',
    'แป้ง', 'น้ำมัน', 'ตะกอน', 'ของผสม', 'สารผสม',
  ]);
  if (has(q, /แยกสาร|แยกของผสม|แยก.*ออกจาก|วิธีการแยก|วิธีแยก/)) {
    if (components.length >= 2) {
      return tableIllus(
        'ตารางส่วนประกอบของของผสมตามโจทย์',
        ['ส่วนประกอบที่โจทย์กล่าวถึง', 'วิธีแยก'],
        components.slice(0, 7).map((name) => [name, '?']),
        'แสดงเฉพาะส่วนประกอบที่โจทย์กล่าวถึง ไม่ระบุวิธีแยกหรือลำดับขั้นตอนที่เป็นคำตอบ',
        'must',
      );
    }
    return twoBox('แผนภาพการแยกสารตามโจทย์', 'ของผสมตามโจทย์', scenarioOf(q, 44),
      'วิธีแยกสารที่เหมาะสม', '?', 'ไม่ระบุวิธีแยกที่เป็นคำตอบ', 'must');
  }
  if (has(q, /สารละลายอิ่มตัว|อิ่มตัว|ตกผลึก|ละลายได้สูงสุด|สภาพละลาย/)) {
    const temps = [...q.matchAll(/(\d+(?:\.\d+)?)\s*°C/g)].map((m) => `${m[1]}°C`);
    return tableIllus(
      'ตารางสารละลายตามโจทย์',
      ['เงื่อนไขตามโจทย์', 'ผลที่เกิดขึ้น'],
      [
        ...(temps.length ? [[`อุณหภูมิที่โจทย์ระบุ`, [...new Set(temps)].join(' และ ')]] : []),
        ['ภาวะของสารละลายหรือผลึกที่เกิด', '?'],
      ],
      'แสดงเฉพาะเงื่อนไขที่โจทย์ให้ ไม่ระบุภาวะหรือปริมาณผลึกที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /เจือจาง|ความเข้มข้น/) && /\d/.test(q)) {
    const values = [...q.matchAll(/(\d+(?:\.\d+)?)\s*(%|มล\.|มิลลิลิตร|กรัม)/g)]
      .map((m) => `${m[1]} ${m[2]}`);
    return tableIllus(
      'ตารางสารละลายและความเข้มข้นตามโจทย์',
      ['ค่าที่โจทย์ให้', 'ค่าที่ต้องคำนวณ'],
      [[[...new Set(values)].slice(0, 5).join(' , ') || 'ตามที่โจทย์ระบุ', '?']],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงค่าที่ต้องคำนวณที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /การเปลี่ยนแปลงทางกายภาพ|การเปลี่ยนแปลงทางเคมี|สารเดิม|สารใหม่|สนิม|ปฏิกิริยา|ฟองแก๊ส|กรด.*โลหะ|น้ำส้มสายชู.*ตะปู/)) {
    // Pure classification with examples only in the choices: nothing to draw.
    if (has(q, /ข้อใดต่อไปนี้เป็น|เหตุการณ์ในข้อใด|การเปลี่ยนแปลงในข้อใด/) && components.length === 0) return null;
    return twoBox('แผนภาพการเปลี่ยนแปลงของสารตามโจทย์', 'สารหรือสถานการณ์ตามโจทย์', scenarioOf(q, 44),
      'ชนิดการเปลี่ยนแปลงหรือผลที่เกิดขึ้น', '?', 'ไม่ระบุชนิดการเปลี่ยนแปลงหรือผลที่เป็นคำตอบ', 'helpful');
  }
  if (has(q, /ละลาย|สารละลาย/) && components.length >= 1) {
    return twoBox('แผนภาพการละลายตามโจทย์', components[0], scenarioOf(q, 44),
      'ผลการละลายหรือภาวะของสารละลาย', '?', 'ไม่ระบุผลที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

/* ------------------------------------------- gravity / density / machines */

function inferGravityDensity(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  // Mass vs weight on Earth / Moon / another planet.
  if (has(q, /มวล|น้ำหนัก/) && has(q, /ดวงจันทร์|โลก|ดาวเคราะห์|แรงโน้มถ่วง/)) {
    const mass = q.match(/มวล\s*(\d+(?:\.\d+)?)\s*กิโลกรัม/)?.[1];
    const weight = q.match(/น้ำหนัก[^0-9]{0,24}?(\d+(?:\.\d+)?)\s*นิวตัน/)?.[1];
    const places = termsIn(q, ['โลก', 'ดวงจันทร์']);
    if (has(q, /หน่วย/) && has(q, /มวล/) && has(q, /น้ำหนัก/)) {
      return tableIllus(
        'ตารางมวลและน้ำหนักตามโจทย์',
        ['ปริมาณ', 'หน่วยมาตรฐาน'],
        [['มวล', '?'], ['น้ำหนัก', '?']],
        'แสดงเฉพาะชื่อปริมาณที่โจทย์กล่าวถึง ไม่ระบุหน่วยที่เป็นคำตอบ',
        'helpful',
      );
    }
    return tableIllus(
      'ตารางมวลและน้ำหนักตามโจทย์',
      ['สถานที่', 'มวล', 'น้ำหนัก'],
      (places.length ? places : ['โลก', 'ดวงจันทร์']).map((p) => [
        p,
        p === 'โลก' && mass ? `${mass} กิโลกรัม` : '?',
        p === 'โลก' && weight ? `${weight} นิวตัน` : '?',
      ]),
      'แสดงเฉพาะค่าบนโลกที่โจทย์ให้ ไม่แสดงมวลหรือน้ำหนักที่เป็นคำตอบ',
      'must',
    );
  }
  // Spring scale readings.
  if (has(q, /เครื่องชั่งสปริง/)) {
    const values = [...q.matchAll(/(\d+(?:\.\d+)?)\s*(กิโลกรัม|กรัม|นิวตัน|ถุง)/g)].map((m) => `${m[1]} ${m[2]}`);
    return tableIllus(
      'ตารางการอ่านค่าเครื่องชั่งสปริงตามโจทย์',
      ['ค่าที่โจทย์ให้', 'ค่าที่เครื่องชั่งควรอ่านได้'],
      [[[...new Set(values)].slice(0, 5).join(' , ') || 'ตามที่โจทย์ระบุ', '?']],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงค่าที่อ่านได้ที่เป็นคำตอบ',
      'must',
    );
  }
  // Buoyancy / float-sink with stated densities or weights.
  if (has(q, /แรงพยุง|ความหนาแน่น|ลอยน้ำ|จมน้ำ|ลอยตัว|จมมิด/)) {
    const densities = [...q.matchAll(/ความหนาแน่น\s*(\d+(?:\.\d+)?)\s*กรัม\/ลบ\.ซม\./g)].map((m) => `${m[1]} กรัม/ลบ.ซม.`);
    const massVol = q.match(/มวล\s*(\d+(?:\.\d+)?)\s*กรัม[^0-9]{0,30}?ปริมาตร\s*(\d+(?:\.\d+)?)\s*ลูกบาศก์เซนติเมตร/);
    const weights = [...q.matchAll(/(\d+(?:\.\d+)?)\s*นิวตัน/g)].map((m) => `${m[1]} นิวตัน`);
    const liquids = termsIn(q, ['น้ำบริสุทธิ์', 'น้ำทะเล', 'น้ำเกลือเข้มข้น', 'น้ำเกลือ', 'น้ำ']);
    return tableIllus(
      'ตารางการลอยจมและแรงพยุงตามโจทย์',
      ['รายการ', 'ข้อมูลตามโจทย์'],
      [
        ...(massVol ? [['มวลและปริมาตรของวัตถุ', `${massVol[1]} กรัม , ${massVol[2]} ลูกบาศก์เซนติเมตร`]] : []),
        ...(densities.length ? [['ความหนาแน่นที่โจทย์ให้', [...new Set(densities)].join(' และ ')]] : []),
        ...(liquids.length ? [['ของเหลวที่โจทย์กล่าวถึง', liquids.join(' ')]] : []),
        ...(!massVol && weights.length >= 2 ? [['น้ำหนักที่โจทย์ให้', weights.slice(0, 3).join(' และ ')]] : []),
        [has(q, /แรงพยุง/) ? 'แรงพยุงของของเหลว' : 'ผลการลอยหรือจม', '?'],
      ],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงผลการลอยจมหรือแรงพยุงที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /เรือเหล็ก|ดินน้ำมัน.*เรือ|รูปเรือ.*ลอย/)) {
    return twoBox('แผนภาพการลอยน้ำตามโจทย์', 'วัตถุตามโจทย์', scenarioOf(q, 44),
      'เหตุผลที่ลอยน้ำได้', '?', 'ไม่ระบุเหตุผลที่เป็นคำตอบ', 'helpful');
  }
  // F = ma style numbers.
  if (has(q, /แรงลัพธ์/) && has(q, /มวล/) && /\d/.test(q)) {
    const values = [...q.matchAll(/(\d+(?:\.\d+)?)\s*(นิวตัน|กิโลกรัม|วินาที|เมตรต่อวินาที)/g)].map((m) => `${m[1]} ${m[2]}`);
    return tableIllus(
      'ตารางแรง มวล และการเคลื่อนที่ตามโจทย์',
      ['ค่าที่โจทย์ให้', 'ค่าที่ต้องคำนวณ'],
      [[[...new Set(values)].slice(0, 5).join(' , '), '?']],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงค่าที่ต้องคำนวณที่เป็นคำตอบ',
      'must',
    );
  }
  // Simple machines named together.
  const machines = termsIn(q, ['พื้นเอียง', 'คาน', 'รอก', 'ลิ่ม', 'สกรู', 'ล้อและเพลา', 'เฟือง']);
  if (machines.length >= 2 && has(q, /เครื่องกล|ช่วยผ่อนแรง|แรง/)) {
    return tableIllus(
      'ตารางเครื่องกลอย่างง่ายตามโจทย์',
      ['เครื่องกลที่โจทย์กล่าวถึง', 'การช่วยผ่อนแรง'],
      machines.slice(0, 6).map((m) => [m, '?']),
      'แสดงเฉพาะเครื่องกลที่โจทย์กล่าวถึง ไม่ระบุผลที่เป็นคำตอบ',
      'helpful',
    );
  }
  // Static electricity relations between named balls/objects.
  if (has(q, /ประจุไฟฟ้า|ลูกพิท|ไฟฟ้าสถิต|ถูกับ|ขัดถู/)) {
    const rels = [...q.matchAll(/ลูก\s*([A-C])\s*(ผลัก|ดูด)\s*ลูก\s*([A-C])/g)]
      .map((m) => [`ลูก ${m[1]} กับลูก ${m[3]}`, m[2]]);
    if (rels.length >= 1) {
      return tableIllus(
        'ตารางแรงไฟฟ้าระหว่างลูกพิทตามโจทย์',
        ['คู่ที่โจทย์ทดสอบ', 'ผลที่โจทย์ระบุ'],
        [...rels, ['ชนิดประจุของลูกที่ถาม', '?']],
        'แสดงเฉพาะผลการดูดหรือผลักที่โจทย์ระบุ ไม่ระบุชนิดประจุที่เป็นคำตอบ',
        'must',
      );
    }
    return twoBox('แผนภาพไฟฟ้าสถิตตามโจทย์', 'วัตถุตามโจทย์', scenarioOf(q, 44),
      'แรงหรือประจุที่เกี่ยวข้อง', '?', 'ไม่ระบุแรงหรือชนิดประจุที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

/* --------------------------------------------------------------------- plant */

function inferPlant(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  if (has(q, /สังเคราะห์ด้วยแสง/)) {
    const inputs = termsIn(q, ['แสงแดด', 'แสง', 'น้ำ', 'คาร์บอนไดออกไซด์', 'คลอโรฟิลล์']);
    const outputs = termsIn(q, ['กลูโคส', 'น้ำตาล', 'ออกซิเจน', 'แป้ง']);
    return tableIllus(
      'ตารางการสังเคราะห์ด้วยแสงของพืชตามโจทย์',
      ['องค์ประกอบ', 'สิ่งที่โจทย์กล่าวถึง'],
      [
        ['วัตถุดิบที่พืชใช้', inputs.length && !has(q, /วัตถุดิบ/) ? inputs.join(' ') : '?'],
        ['ผลผลิตที่ได้', outputs.length && !has(q, /ผลผลิต/) ? outputs.join(' ') : '?'],
      ],
      'แสดงเฉพาะองค์ประกอบที่โจทย์กล่าวถึง ไม่ระบุวัตถุดิบหรือผลผลิตที่เป็นคำตอบ',
      'must',
    );
  }
  const flowerParts = termsIn(q, ['กลีบดอก', 'กลีบเลี้ยง', 'เกสรตัวผู้', 'เกสรตัวเมีย', 'รังไข่', 'ออวุล', 'ก้านดอก', 'ละอองเรณู', 'น้ำหวาน']);
  if (flowerParts.length >= 2 || has(q, /ถ่ายละอองเรณู|ปฏิสนธิ.*ดอก|โครงสร้างของดอก|ส่วนประกอบของดอก/)) {
    if (has(q, /พาหะ|ช่วยถ่าย/)) {
      return twoBox('แผนภาพดอกไม้ตามโจทย์', 'ลักษณะดอกตามโจทย์', scenarioOf(q, 44),
        'พาหะช่วยถ่ายละอองเรณู', '?', 'แสดงเฉพาะลักษณะดอกที่โจทย์ให้ ไม่ระบุพาหะที่เป็นคำตอบ', 'must');
    }
    return tableIllus(
      'ตารางส่วนประกอบของดอกตามโจทย์',
      ['ส่วนของดอกที่โจทย์กล่าวถึง', 'หน้าที่หรือสิ่งที่เจริญต่อไป'],
      (flowerParts.length ? flowerParts : ['ส่วนของดอก']).slice(0, 7).map((p) => [p, '?']),
      'แสดงเฉพาะส่วนของดอกที่โจทย์กล่าวถึง ไม่ระบุหน้าที่หรือสิ่งที่เจริญเป็นคำตอบ',
      'must',
    );
  }
  const traits = termsIn(q, ['รากฝอย', 'รากแก้ว', 'ข้อปล้อง', 'เส้นใบเรียงขนาน', 'เส้นใบเป็นร่างแห', 'ใบเลี้ยงเดี่ยว', 'ใบเลี้ยงคู่']);
  if (traits.length >= 2) {
    return tableIllus(
      'ตารางลักษณะของพืชตามโจทย์',
      ['ลักษณะที่โจทย์ระบุ', 'กลุ่มของพืช'],
      traits.slice(0, 6).map((t) => [t, '?']),
      'แสดงเฉพาะลักษณะที่โจทย์ระบุ ไม่ระบุกลุ่มพืชที่เป็นคำตอบ',
      'must',
    );
  }
  const parts = termsIn(q, ['รากของพืช', 'รากพืช', 'ลำต้น', 'ใบพืช', 'ปากใบ', 'ท่อลำเลียงน้ำ', 'ท่อลำเลียงอาหาร', 'เมล็ด', 'ต้นอ่อน'])
    .map((name) => (name.startsWith('ราก') ? 'ราก' : name));
  if (parts.length >= 1 && has(q, /หน้าที่|ลำเลียง|คายน้ำ|งอก|ตอบสนอง|ประโยชน์|ช่วย/)) {
    if (parts.length >= 2) {
      return tableIllus(
        'ตารางส่วนต่าง ๆ ของพืชตามโจทย์',
        ['ส่วนของพืชที่โจทย์กล่าวถึง', 'หน้าที่หรือผลที่เกี่ยวข้อง'],
        parts.slice(0, 6).map((p) => [p, '?']),
        'แสดงเฉพาะส่วนของพืชที่โจทย์กล่าวถึง ไม่ระบุหน้าที่ที่เป็นคำตอบ',
        'helpful',
      );
    }
    return twoBox('แผนภาพส่วนของพืชตามโจทย์', parts[0], scenarioOf(q, 44),
      'หน้าที่หรือผลที่เกี่ยวข้อง', '?', 'ไม่ระบุหน้าที่หรือผลที่เป็นคำตอบ', 'helpful');
  }
  if (has(q, /พืชไม่มีดอก|พืชมีดอก|พืชดอก/) && has(q, /กลุ่ม|จัดเป็น|ข้อใด/)) {
    return twoBox('แผนภาพกลุ่มพืชตามโจทย์', 'พืชตามโจทย์', scenarioOf(q, 44),
      'กลุ่มของพืช', '?', 'ไม่ระบุกลุ่มพืชที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

/* ----------------------------------------------------------------- astronomy */

const PLANETS = ['ดาวพุธ', 'ดาวศุกร์', 'โลก', 'ดาวอังคาร', 'ดาวพฤหัสบดี', 'ดาวเสาร์', 'ดาวยูเรนัส', 'ดาวเนปจูน'];

function inferAstronomy(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  const planets = termsIn(q, PLANETS).filter((p) => p !== 'โลก' || has(q, /ฝาแฝดของโลก|โลกเป็นดาวเคราะห์/));
  if (has(q, /เรียงลำดับดาวเคราะห์|ลำดับดาวเคราะห์|ใกล้ดวงอาทิตย์มากที่สุด|จากใกล้ไปไกล/)) {
    const count = q.match(/ดาวเคราะห์\s*(\d+)\s*ดวงแรก/)?.[1];
    const n = count ? Math.min(8, Number(count)) : 4;
    return tableIllus(
      'ตารางลำดับดาวเคราะห์จากดวงอาทิตย์ตามโจทย์',
      ['ลำดับจากดวงอาทิตย์', 'ดาวเคราะห์'],
      Array.from({ length: n }, (_, i) => [String(i + 1), '?']),
      'แสดงเฉพาะจำนวนลำดับที่โจทย์ถาม ไม่ระบุชื่อดาวเคราะห์ที่เป็นคำตอบ',
      'must',
    );
  }
  if (planets.length >= 2) {
    return tableIllus(
      'ตารางดาวเคราะห์ที่โจทย์กล่าวถึง',
      ['ดาวเคราะห์ที่โจทย์กล่าวถึง', 'ลักษณะหรือประเด็นที่ต้องพิจารณา'],
      planets.slice(0, 8).map((p) => [p, '?']),
      'แสดงเฉพาะดาวเคราะห์ที่โจทย์กล่าวถึงตามลำดับในโจทย์ ไม่เรียงลำดับวงโคจรและไม่ระบุคำตอบ',
      'helpful',
    );
  }
  if (has(q, /ดาวเคราะห์|ดาวฤกษ์|ระบบสุริยะ|กลุ่มดาว|แถบดาวเคราะห์น้อย/)) {
    const subject = termsIn(q, ['ดาวฤกษ์', 'ดาวเคราะห์', 'กลุ่มดาวนายพราน', 'กลุ่มดาวจักรราศี', 'กลุ่มดาว', 'แถบดาวเคราะห์น้อย', 'ระบบสุริยะ'])[0] ?? 'วัตถุท้องฟ้า';
    if (has(q, /ดวงใด|ดาวดวงใด|คู่ใด|ชื่อใด/) && planets.length === 0) {
      return twoBox('แผนภาพวัตถุท้องฟ้าตามโจทย์', 'ลักษณะตามโจทย์', scenarioOf(q, 44),
        subject, '?', 'แสดงเฉพาะลักษณะที่โจทย์ให้ ไม่ระบุชื่อที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
    }
    return twoBox('แผนภาพดาราศาสตร์ตามโจทย์', planets[0] ?? subject, scenarioOf(q, 44),
      'ลักษณะหรือเหตุผลที่เกี่ยวข้อง', '?', 'ไม่ระบุลักษณะหรือเหตุผลที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
  }
  if (has(q, /ดาวเทียม|เทคโนโลยีอวกาศ|ยานอวกาศ/)) {
    return twoBox('แผนภาพเทคโนโลยีอวกาศตามโจทย์', 'ภารกิจตามโจทย์', scenarioOf(q, 44),
      'ประเภทดาวเทียมหรือประโยชน์', '?', 'ไม่ระบุประเภทหรือประโยชน์ที่เป็นคำตอบ', 'helpful', 'earth_moon_sun');
  }
  return null;
}

/* -------------------------------------------------------------------- energy */

const ENERGY_FORMS = [
  'พลังงานแสงอาทิตย์', 'พลังงานแสง', 'พลังงานไฟฟ้า', 'พลังงานกล', 'พลังงานความร้อน',
  'พลังงานเสียง', 'พลังงานเคมี', 'พลังงานจลน์', 'พลังงานศักย์', 'พลังงานลม', 'พลังงานน้ำ',
];

function inferEnergy(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  if (!has(q, /พลังงาน|โซลาร์เซลล์|แผงโซลาร์|เครื่องใช้ไฟฟ้า|ค่าไฟฟ้า|ยูนิต|ถ่ายโอนความร้อน|นำความร้อน|พาความร้อน|แผ่รังสี/)) return null;
  // Electricity / heat calculations with stated numbers.
  if (has(q, /วัตต์|กิโลวัตต์-ชั่วโมง|ยูนิต|แคลอรี|ความจุความร้อน/) && /\d/.test(q)) {
    const values = [...q.matchAll(/([\d,]+(?:\.\d+)?)\s*(วัตต์|ชั่วโมง|วัน|กรัม|°C|แคลอรี)/g)].map((m) => `${m[1]} ${m[2]}`);
    return tableIllus(
      'ตารางพลังงานและค่าที่โจทย์ให้',
      ['ค่าที่โจทย์ให้', 'ค่าที่ต้องคำนวณ'],
      [[[...new Set(values)].slice(0, 6).join(' , ') || 'ตามที่โจทย์ระบุ', '?']],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงค่าที่ต้องคำนวณที่เป็นคำตอบ',
      'must',
    );
  }
  const heatWays = termsIn(q, ['การนำความร้อน', 'การพาความร้อน', 'การแผ่รังสีความร้อน', 'แผ่รังสี']);
  if (heatWays.length >= 2) {
    return tableIllus(
      'ตารางการถ่ายโอนความร้อนตามโจทย์',
      ['วิธีถ่ายโอนความร้อนที่โจทย์กล่าวถึง', 'ตัวอย่างหรือลักษณะ'],
      heatWays.slice(0, 4).map((w) => [w, '?']),
      'แสดงเฉพาะวิธีที่โจทย์กล่าวถึง ไม่ระบุตัวอย่างหรือลักษณะที่เป็นคำตอบ',
      'helpful',
    );
  }
  const forms = termsIn(q, ENERGY_FORMS);
  const devices = termsIn(q, ['แผงโซลาร์เซลล์', 'โซลาร์เซลล์', 'พัดลมไฟฟ้า', 'พัดลม', 'หลอดไฟ', 'ไฟฉาย', 'เขื่อน', 'รถของเล่น', 'เครื่องใช้ไฟฟ้า', 'ถ่านไฟฉาย', 'ถ่าน']);
  if (has(q, /เปลี่ยนรูป|เปลี่ยนเป็น|เปลี่ยนพลังงาน|ลำดับ/)) {
    // Device chain stated, energy forms asked: rows are the stated devices.
    if (devices.length >= 2 && has(q, /ลำดับ/)) {
      return tableIllus(
        'ตารางการเปลี่ยนรูปพลังงานตามโจทย์',
        ['อุปกรณ์หรือขั้นตอนตามโจทย์', 'รูปพลังงาน'],
        devices.slice(0, 5).map((d) => [d, '?']),
        'แสดงเฉพาะอุปกรณ์ตามลำดับในโจทย์ ไม่ระบุรูปพลังงานที่เป็นคำตอบ',
        'must',
      );
    }
    return twoBox('แผนภาพการเปลี่ยนรูปพลังงานตามโจทย์',
      forms[0] ?? devices[0] ?? 'พลังงานต้นทาง', scenarioOf(q, 44),
      'พลังงานที่เปลี่ยนไปเป็น', '?',
      'แสดงเฉพาะพลังงานต้นทางหรืออุปกรณ์ตามโจทย์ ไม่ระบุพลังงานปลายทางที่เป็นคำตอบ', 'must');
  }
  if (forms.length >= 2) {
    return tableIllus(
      'ตารางรูปพลังงานตามโจทย์',
      ['รูปพลังงานที่โจทย์กล่าวถึง', 'แหล่งหรืออุปกรณ์ที่เกี่ยวข้อง'],
      forms.slice(0, 6).map((f) => [f, '?']),
      'แสดงเฉพาะรูปพลังงานที่โจทย์กล่าวถึง ไม่ระบุแหล่งหรืออุปกรณ์ที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (has(q, /พลังงานทดแทน|เชื้อเพลิงฟอสซิล|ถ่านหิน|น้ำมัน|อนุรักษ์พลังงาน/)) {
    const sources = termsIn(q, ['พลังงานแสงอาทิตย์', 'ถ่านหิน', 'น้ำมัน', 'แก๊สธรรมชาติ', 'พลังงานลม', 'พลังงานน้ำ', 'หลอดไฟ LED', 'หลอดไส้']);
    if (sources.length >= 1) {
      return tableIllus(
        'ตารางแหล่งพลังงานตามโจทย์',
        ['แหล่งพลังงานหรืออุปกรณ์ที่โจทย์กล่าวถึง', 'ข้อดี ข้อเสีย หรือเหตุผล'],
        sources.slice(0, 5).map((s) => [s, '?']),
        'แสดงเฉพาะแหล่งพลังงานที่โจทย์กล่าวถึง ไม่ระบุข้อดีข้อเสียหรือเหตุผลที่เป็นคำตอบ',
        'helpful',
      );
    }
  }
  return null;
}

/* --------------------------------------------------------------------- ASEAN */

const ASEAN_COUNTRIES = [
  'ประเทศไทย', 'ประเทศลาว', 'ประเทศเวียดนาม', 'ประเทศมาเลเซีย', 'ประเทศสิงคโปร์',
  'ประเทศอินโดนีเซีย', 'ประเทศฟิลิปปินส์', 'ประเทศเมียนมา', 'ประเทศกัมพูชา', 'ประเทศบรูไน',
  'ประเทศติมอร์-เลสเต', 'ไทย', 'ลาว', 'เวียดนาม', 'มาเลเซีย', 'สิงคโปร์', 'อินโดนีเซีย',
  'ฟิลิปปินส์', 'เมียนมา', 'กัมพูชา', 'บรูไน',
];

function inferAsean(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  const countries = termsIn(q, ASEAN_COUNTRIES)
    .map((name) => name.replace(/^ประเทศ/, ''))
    .filter((name, i, arr) => arr.indexOf(name) === i);
  const aspect = has(q, /เมืองหลวง/) ? 'เมืองหลวง'
    : has(q, /สกุลเงิน/) ? 'สกุลเงิน'
    : has(q, /ภาษา/) ? 'ภาษา'
    : has(q, /ธงชาติ/) ? 'ลักษณะธงชาติ'
    : has(q, /หมู่เกาะ|ภูมิประเทศ|เกาะ/) ? 'ลักษณะภูมิประเทศ'
    : has(q, /ฝน|ภูมิอากาศ|ฤดู/) ? 'ภูมิอากาศ'
    : null;
  if (aspect && (countries.length >= 1 || has(q, /อาเซียน/))) {
    return tableIllus(
      `ตารางประเทศอาเซียนและ${aspect}ตามโจทย์`,
      ['ประเทศที่โจทย์กล่าวถึง', aspect],
      (countries.length ? countries : ['ประเทศสมาชิกอาเซียน']).slice(0, 8).map((name) => [name, '?']),
      `แสดงเฉพาะประเทศที่โจทย์กล่าวถึง ไม่ระบุ${aspect}ที่เป็นคำตอบ`,
      'helpful',
    );
  }
  if (has(q, /อาเซียน|ประชาคมอาเซียน/)) {
    if (has(q, /สามเสาหลัก|3\s*เสาหลัก|เสาหลัก/)) {
      return tableIllus(
        'ตารางประชาคมอาเซียนตามโจทย์',
        ['เสาหลัก', 'ชื่อเสาหลัก'],
        [['เสาหลักที่ 1', '?'], ['เสาหลักที่ 2', '?'], ['เสาหลักที่ 3', '?']],
        'แสดงเฉพาะจำนวนเสาหลักที่โจทย์ระบุ ไม่ระบุชื่อเสาหลักที่เป็นคำตอบ',
        'helpful',
        'structure',
      );
    }
    if (has(q, /ผู้ก่อตั้ง|สมาชิกทั้งหมด|กี่ประเทศ|วันอาเซียน|ก่อตั้ง/)) {
      const count = q.match(/(\d+)\s*ประเทศ/)?.[1];
      return tableIllus(
        'ตารางอาเซียนตามโจทย์',
        ['รายการ', 'ข้อมูลตามโจทย์'],
        [
          ...(count ? [['จำนวนประเทศที่โจทย์ระบุ', `${count} ประเทศ`]] : []),
          [has(q, /วันอาเซียน/) ? 'วันอาเซียน' : 'ประเทศหรือจำนวนที่เป็นคำตอบ', '?'],
        ],
        'แสดงเฉพาะข้อมูลที่โจทย์ให้ ไม่ระบุประเทศ จำนวน หรือวันที่เป็นคำตอบ',
        'helpful',
        'structure',
      );
    }
    return twoBox('แผนภาพความร่วมมืออาเซียนตามโจทย์', 'อาเซียน', scenarioOf(q, 44),
      'ด้านความร่วมมือหรือผลที่เกี่ยวข้อง', '?', 'ไม่ระบุด้านความร่วมมือที่เป็นคำตอบ', 'helpful', 'experiment');
  }
  return null;
}

/* ----------------------------------------------------------------- economics */

function inferEconomics(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  // Supply / demand / price mechanism: stated shock, price trend '?'.
  if (has(q, /อุปสงค์|อุปทาน|กลไกราคา|ผลผลิต.*ตลาด|ต้องการซื้อ|แนวโน้มราคา|ราคาขาย[^.]{0,24}เปลี่ยนแปลง|ราคา[^.]{0,24}ปริมาณความต้องการ/)) {
    const factors = termsIn(q, ['ผลผลิตออกสู่ตลาดน้อยลง', 'ผลผลิตน้อยลง', 'ผู้บริโภคยังต้องการซื้อเท่าเดิม', 'ความต้องการซื้อ', 'อุปสงค์', 'อุปทาน', 'ราคาสูงขึ้น', 'ราคาลดลง']);
    return tableIllus(
      'ตารางกลไกราคาตามโจทย์',
      ['ปัจจัยที่โจทย์ระบุ', 'แนวโน้มราคาหรือปริมาณ'],
      [
        ...(factors.length ? factors.slice(0, 4).map((f) => [f, 'ตามที่โจทย์ระบุ']) : [['สถานการณ์ในตลาดตามโจทย์', scenarioOf(q, 36)]]),
        [has(q, /ปริมาณความต้องการซื้อ|ปริมาณความต้องการขาย/) && has(q, /ราคาสูงขึ้น|ราคาลดลง/) ? 'ปริมาณความต้องการซื้อหรือขาย' : 'แนวโน้มราคาในตลาด', '?'],
      ],
      'แสดงเฉพาะปัจจัยที่โจทย์ระบุ ไม่ระบุแนวโน้มราคาที่เป็นคำตอบ',
      'must',
    );
  }
  // Circular flow: actors named in the stem, flows/roles '?'.
  const actors = termsIn(q, ['ครัวเรือน', 'ธุรกิจ', 'ธนาคาร', 'รัฐบาล', 'ชาวสวน', 'ร้านค้า', 'ผู้ผลิต', 'ผู้บริโภค', 'กลุ่มแม่บ้าน', 'โรงเคี่ยว', 'ชุมชน']);
  if (actors.length >= 3 && has(q, /หมุนเวียน|รายได้|รับซื้อ|ขายดี|เศรษฐกิจ|ตลาด/)) {
    return tableIllus(
      'ตารางการหมุนเวียนทางเศรษฐกิจตามโจทย์',
      ['ผู้เกี่ยวข้องที่โจทย์กล่าวถึง', 'บทบาทหรือการไหลเวียนของรายได้'],
      actors.slice(0, 7).map((a) => [a, '?']),
      'แสดงเฉพาะผู้เกี่ยวข้องที่โจทย์กล่าวถึง ไม่ระบุบทบาทหรือผลต่อเนื่องที่เป็นคำตอบ',
      'must',
      'structure',
    );
  }
  // Opportunity cost with options listed in the stem itself.
  const options = [...q.matchAll(/\d+\)\s*([^0-9)]{2,30}?)(?=\s*\d+\)|หาก|ถ้า|$)/g)].map((m) => clip(m[1], 30));
  if (has(q, /ค่าเสียโอกาส/) && options.length >= 2) {
    return tableIllus(
      'ตารางทางเลือกและค่าเสียโอกาสตามโจทย์',
      ['ทางเลือกที่โจทย์ระบุ', 'หมายเหตุ'],
      [...options.slice(0, 5).map((o) => [o, 'ทางเลือกตามโจทย์']), ['ค่าเสียโอกาส', '?']],
      'แสดงเฉพาะทางเลือกที่โจทย์ระบุ ไม่ระบุค่าเสียโอกาสที่เป็นคำตอบ',
      'must',
    );
  }
  // Money amounts: income/expense, VAT, profit, inflation, saving.
  if (has(q, /ภาษีมูลค่าเพิ่ม|VAT|กำไร|ต้นทุน|เงินออม|เหลือเงิน|รายรับ|รายจ่าย|เงินเฟ้อ|ดอกเบี้ย|บัญชี/) && /\d/.test(q)) {
    const values = [...q.matchAll(/([\d,]+(?:\.\d+)?)\s*(บาท|%|วัน|ปี|ชาม)/g)].map((m) => `${m[1]} ${m[2]}`);
    const asked = has(q, /ภาษี/) ? 'จำนวนเงินรวมภาษีหรือประเภทภาษี'
      : has(q, /กำไร|ผลการดำเนินงาน/) ? 'กำไรหรือผลการดำเนินงาน'
      : has(q, /เงินเฟ้อ|อำนาจซื้อ/) ? 'อำนาจซื้อที่เปลี่ยนแปลง'
      : 'จำนวนเงินที่ต้องคำนวณ';
    return tableIllus(
      'ตารางข้อมูลเศรษฐกิจตามโจทย์',
      ['ค่าที่โจทย์ให้', asked],
      [[[...new Set(values)].slice(0, 7).join(' , ') || 'ตามที่โจทย์ระบุ', '?']],
      'แสดงเฉพาะค่าที่โจทย์ให้ ไม่แสดงค่าที่ต้องคำนวณที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /ภาษี/)) {
    return twoBox('แผนภาพภาษีตามโจทย์', 'ภาษีที่โจทย์กล่าวถึง', scenarioOf(q, 44),
      'ประเภทภาษีหรือการนำไปใช้', '?', 'ไม่ระบุประเภทหรือการนำไปใช้ที่เป็นคำตอบ', 'helpful');
  }
  if (has(q, /ธนาคาร|เงินฝาก|สหกรณ์|กู้ยืม|สินเชื่อ/)) {
    const bodies = termsIn(q, ['ธนาคารพาณิชย์', 'ธนาคารของรัฐ', 'สหกรณ์ออมทรัพย์', 'สหกรณ์ร้านค้า', 'สหกรณ์', 'บริษัทเอกชน', 'เงินฝากออมทรัพย์', 'เงินฝากประจำ']);
    if (bodies.length >= 1) {
      return tableIllus(
        'ตารางสถาบันการเงินตามโจทย์',
        ['สถาบันหรือบริการที่โจทย์กล่าวถึง', 'หน้าที่หรือลักษณะ'],
        bodies.slice(0, 5).map((b) => [b, '?']),
        'แสดงเฉพาะสถาบันหรือบริการที่โจทย์กล่าวถึง ไม่ระบุหน้าที่ที่เป็นคำตอบ',
        'helpful',
        'structure',
      );
    }
    return twoBox('แผนภาพสถาบันการเงินตามโจทย์', 'ความต้องการตามโจทย์', scenarioOf(q, 44),
      'สถาบันการเงินที่เหมาะสม', '?', 'ไม่ระบุสถาบันที่เป็นคำตอบ', 'helpful');
  }
  if (has(q, /เศรษฐกิจพอเพียง/)) {
    const parts = termsIn(q, ['ความพอประมาณ', 'ความมีเหตุผล', 'การมีภูมิคุ้มกัน', 'เงื่อนไขความรู้', 'เงื่อนไขคุณธรรม']);
    const placeholders = has(q, /3\s*ห่วง/)
      ? ['ห่วงที่ 1', 'ห่วงที่ 2', 'ห่วงที่ 3']
      : has(q, /2\s*เงื่อนไข/) ? ['เงื่อนไขที่ 1', 'เงื่อนไขที่ 2'] : ['สถานการณ์ตามโจทย์'];
    return tableIllus(
      'ตารางเศรษฐกิจพอเพียงตามโจทย์',
      ['องค์ประกอบที่โจทย์กล่าวถึง', 'ความสอดคล้องกับสถานการณ์'],
      (parts.length ? parts : placeholders).slice(0, 6).map((p) => [p, '?']),
      'แสดงเฉพาะองค์ประกอบหรือสถานการณ์ที่โจทย์ให้ ไม่ระบุองค์ประกอบที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  if (has(q, /ผู้บริโภค|ฉลาก|สคบ\.|คุ้มครองผู้บริโภค/) && !has(q, /มรรค|พระพุทธศาสนา|สัมมา/)) {
    return twoBox('แผนภาพสิทธิผู้บริโภคตามโจทย์', 'สถานการณ์ผู้บริโภคตามโจทย์', scenarioOf(q, 44),
      'สิทธิ หน่วยงาน หรือหลักการที่เกี่ยวข้อง', '?', 'ไม่ระบุสิทธิหรือหน่วยงานที่เป็นคำตอบ', 'helpful');
  }
  if (has(q, /สินค้าและบริการ|ผู้ผลิต|ผู้บริโภค|ตลาด|ราคา/) && actors.length >= 2) {
    return tableIllus(
      'ตารางผู้เกี่ยวข้องทางเศรษฐกิจตามโจทย์',
      ['ผู้เกี่ยวข้องที่โจทย์กล่าวถึง', 'บทบาททางเศรษฐกิจ'],
      actors.slice(0, 6).map((a) => [a, '?']),
      'แสดงเฉพาะผู้เกี่ยวข้องที่โจทย์กล่าวถึง ไม่ระบุบทบาทที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  return null;
}

/* ------------------------------------------------------- social structure etc */

function inferSocialStructure(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  if (has(q, /จตุสดมภ์/)) {
    const depts = termsIn(q, ['กรมเวียง', 'กรมวัง', 'กรมคลัง', 'กรมนา', 'เวียง', 'วัง', 'คลัง', 'นา']);
    return tableIllus(
      'ตารางจตุสดมภ์ตามโจทย์',
      ['กรมหรือด้านงานที่โจทย์กล่าวถึง', 'หน้าที่'],
      (depts.length ? depts : ['ด้านงานที่ 1', 'ด้านงานที่ 2', 'ด้านงานที่ 3', 'ด้านงานที่ 4'])
        .slice(0, 4).map((d) => [d, '?']),
      'แสดงเฉพาะกรมหรือจำนวนด้านงานที่โจทย์ระบุ ไม่ระบุหน้าที่หรือชื่อกรมที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  if (has(q, /หลักฐานชั้นต้น|หลักฐานชั้นรอง|หลักฐานทางประวัติศาสตร์|วิธีการทางประวัติศาสตร์/)) {
    const kinds = termsIn(q, ['หลักฐานชั้นต้น', 'หลักฐานชั้นรอง', 'เอกสาร', 'ภาพถ่าย', 'ศิลาจารึก', 'โบราณวัตถุ']);
    return tableIllus(
      'ตารางหลักฐานทางประวัติศาสตร์ตามโจทย์',
      ['หลักฐานหรือขั้นตอนที่โจทย์กล่าวถึง', 'ประเภทหรือขั้นตอนถัดไป'],
      (kinds.length ? kinds : ['หลักฐานตามโจทย์']).slice(0, 6).map((k) => [k, '?']),
      'แสดงเฉพาะหลักฐานที่โจทย์กล่าวถึง ไม่ระบุประเภทหรือขั้นตอนที่เป็นคำตอบ',
      'helpful',
    );
  }
  const groups = termsIn(q, ['ไพร่', 'ทาส', 'ขุนนาง', 'ศักดินา', 'พ่อปกครองลูก', 'ธรรมราชา']);
  if (groups.length >= 2) {
    return tableIllus(
      'ตารางโครงสร้างสังคมตามโจทย์',
      ['กลุ่มหรือรูปแบบที่โจทย์กล่าวถึง', 'ลักษณะหรือความแตกต่าง'],
      groups.slice(0, 5).map((g) => [g, '?']),
      'แสดงเฉพาะกลุ่มหรือรูปแบบที่โจทย์กล่าวถึง ไม่ระบุลักษณะที่เป็นคำตอบ',
      'helpful',
      'structure',
    );
  }
  // Culture/tradition of a named region or group.
  const regions = termsIn(q, REGIONS);
  if (regions.length >= 1 && has(q, /ประเพณี|วัฒนธรรม|ภูมิปัญญา|อาหาร|บ้านเรือน/)) {
    return tableIllus(
      'ตารางวัฒนธรรมและภูมิปัญญาตามโจทย์',
      ['ภูมิภาคที่โจทย์กล่าวถึง', 'ประเพณีหรือภูมิปัญญาที่เกี่ยวข้อง'],
      regions.slice(0, 4).map((r) => [r, '?']),
      'แสดงเฉพาะภูมิภาคที่โจทย์กล่าวถึง ไม่ระบุประเพณีหรือภูมิปัญญาที่เป็นคำตอบ',
      'helpful',
    );
  }
  return null;
}

/* ---------------------------------------------------- generic safe schematic */

/**
 * Last-resort stem-only schematics for concrete scenarios: comparison of two
 * named things, classification of named items, or a stated cause/effect.
 * Pure definition/recall stems and explicit missing-table references skip.
 */
function inferGenericSchematic(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (has(q, /จากตาราง|ตารางแสดง|จากแผนภูมิ|แผนภูมิแสดง|จากกราฟ|กราฟแสดง/)) return null;
  // Religion/doctrine recall is outside the schematic scope of this engine.
  if (has(c.topic + c.subtopic, /ศาสนา|พระพุทธศาสนา|หลักธรรม|ศีลธรรม/)) return null;
  if (q.length < 42) return null;
  // Quoted comparison pair: "X" กับ "Y" แตกต่างกันอย่างไร
  const quoted = [...q.matchAll(/["“]([^"”]{2,36})["”]/g)].map((m) => clip(m[1], 36));
  if (quoted.length >= 2 && has(q, /แตกต่าง|เปรียบเทียบ|ต่างกัน|เหมือนกัน|สัมพันธ์/)) {
    return tableIllus(
      'ตารางเปรียบเทียบตามโจทย์',
      ['สิ่งที่โจทย์กล่าวถึง', 'ประเด็นเปรียบเทียบ'],
      [...new Set(quoted)].slice(0, 5).map((item) => [item, '?']),
      'แสดงเฉพาะสิ่งที่โจทย์กล่าวถึง ไม่ระบุข้อเปรียบเทียบที่เป็นคำตอบ',
      'helpful',
    );
  }
  // Concrete cause/effect or scenario -> result, both sides from the stem.
  const concrete = has(q, /\d|จังหวัด|แม่น้ำ|ทะเล|ภูเขา|ป่า|ดิน|น้ำ|อากาศ|อุณหภูมิ|พืช|สัตว์|ร่างกาย|อาหาร|ราคา|ตลาด|ชุมชน|โรงเรียน|บ้าน|ถนน|โรงงาน|เกษตรกร|ชาวบ้าน|นักเรียน/);
  if (concrete && has(q, /เพราะเหตุใด|เหตุใด|ส่งผล|ผลกระทบ|ทำให้เกิด|เกิดจากสาเหตุ|สาเหตุใด|จะเป็นอย่างไร|ผลต่อเนื่อง|ช่วย.*อย่างไร|มีประโยชน์.*อย่างไร|สำคัญอย่างไร/)) {
    return twoBox(
      c.subject === 'science' ? 'แผนภาพสถานการณ์วิทยาศาสตร์ตามโจทย์' : 'แผนภาพสถานการณ์ตามโจทย์',
      'สถานการณ์ตามโจทย์', scenarioOf(q, 44),
      'สาเหตุ ผล หรือเหตุผลที่เกี่ยวข้อง', '?',
      'แสดงเฉพาะสถานการณ์ที่โจทย์ให้ ไม่ระบุสาเหตุหรือผลที่เป็นคำตอบ',
      'helpful',
      c.subject === 'science' ? 'experiment' : 'experiment',
    );
  }
  return null;
}

/* ------------------------------------------------------------ earth / rocks */

function inferEarth(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  const layers = termsIn(q, ['เปลือกโลก', 'เนื้อโลก', 'แก่นโลกชั้นนอก', 'แก่นโลกชั้นใน', 'แก่นโลก']);
  if (layers.length >= 1 || has(q, /โครงสร้างภายในโลก|ชั้นโครงสร้าง.*โลก|สนามแม่เหล็กโลก/)) {
    return tableIllus(
      'ตารางโครงสร้างภายในโลกตามโจทย์',
      ['ชั้นที่โจทย์กล่าวถึง', 'สถานะหรือสมบัติ'],
      (layers.length ? layers : ['ชั้นโครงสร้างภายในโลก']).slice(0, 5).map((l) => [l, '?']),
      'แสดงเฉพาะชั้นที่โจทย์กล่าวถึง ไม่ระบุชั้นหรือสถานะที่เป็นคำตอบ',
      'must',
    );
  }
  const rocks = termsIn(q, ['หินอัคนีพุ', 'หินอัคนีแทรกซอน', 'หินอัคนี', 'หินตะกอน', 'หินแปร', 'หินปูน', 'หินพัมมิซ', 'ซากดึกดำบรรพ์', 'ฟอสซิล']);
  if (rocks.length >= 1 || has(q, /วัฏจักรหิน|ประเภทของหิน|ชนิดของหิน/)) {
    if (has(q, /แปรสภาพ|เปลี่ยนเป็นหิน|ได้รับความร้อนและความดัน/)) {
      return twoBox('แผนภาพการเปลี่ยนสภาพของหินตามโจทย์', rocks[0] ?? 'หินตามโจทย์', scenarioOf(q, 44),
        'หินที่แปรสภาพไปเป็น', '?', 'แสดงเฉพาะหินและเงื่อนไขตามโจทย์ ไม่ระบุหินที่เป็นคำตอบ', 'must');
    }
    return tableIllus(
      'ตารางหินและซากดึกดำบรรพ์ตามโจทย์',
      ['หินหรือซากที่โจทย์กล่าวถึง', 'การเกิดหรือลักษณะ'],
      (rocks.length ? rocks : ['หินตามโจทย์']).slice(0, 6).map((r) => [r, '?']),
      'แสดงเฉพาะหินที่โจทย์กล่าวถึง ไม่ระบุประเภทหรือการเกิดที่เป็นคำตอบ',
      'must',
    );
  }
  if (has(q, /ชั้นดิน|ฮิวมัส|หน้าดิน|ดินชนิดใด|การเกิดดิน|พังทลายของดิน/)) {
    const soils = termsIn(q, ['ดินร่วน', 'ดินเหนียว', 'ดินทราย', 'ชั้นดินบน', 'ชั้นดินล่าง', 'ฮิวมัส', 'หน้าดิน']);
    return tableIllus(
      'ตารางดินตามโจทย์',
      ['ดินหรือชั้นดินที่โจทย์กล่าวถึง', 'ลักษณะหรือชื่อชั้น'],
      (soils.length ? soils : ['ดินตามโจทย์']).slice(0, 6).map((s) => [s, '?']),
      'แสดงเฉพาะดินหรือชั้นดินที่โจทย์กล่าวถึง ไม่ระบุชื่อชั้นหรือชนิดดินที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (has(q, /น้ำใต้ดิน|น้ำบาดาล|ซึมผ่านชั้นดิน|ซึมลงไปสะสม/)) {
    return twoBox('แผนภาพน้ำใต้ดินตามโจทย์', 'น้ำฝนซึมผ่านชั้นดินและชั้นหิน', scenarioOf(q, 44),
      'แหล่งน้ำที่สะสมอยู่ใต้พื้นโลก', '?', 'แสดงเฉพาะเส้นทางน้ำตามโจทย์ ไม่ระบุชื่อแหล่งน้ำที่เป็นคำตอบ', 'must', 'weather');
  }
  if (has(q, /แผ่นดินไหว|สึนามิ|ภูเขาไฟ|ดินถล่ม|น้ำป่าไหลหลาก/)) {
    const hazard = termsIn(q, ['แผ่นดินไหว', 'สึนามิ', 'ภูเขาไฟ', 'ดินถล่ม', 'น้ำป่าไหลหลาก'])[0];
    return twoBox('แผนภาพภัยธรรมชาติทางธรณีตามโจทย์', hazard ?? 'ภัยธรรมชาติ', scenarioOf(q, 44),
      'สาเหตุหรือวิธีปฏิบัติที่ปลอดภัย', '?', 'แสดงเฉพาะสถานการณ์ตามโจทย์ ไม่ระบุสาเหตุหรือวิธีปฏิบัติที่เป็นคำตอบ', 'helpful');
  }
  return null;
}

/* ------------------------------------------------------- animals / genetics */

function inferAnimalsGenetics(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  // Dichotomous key printed in the stem: criteria rows, group '?'.
  if (has(q, /ไดโคโตมัสคีย์|เกณฑ์จำแนกสัตว์/)) {
    const criteria = [...q.matchAll(/\((\d+[กข])\)\s*([^|]{2,40}?)(?:→|\|)/g)]
      .map((m) => [m[1], clip(m[2], 40)]);
    if (criteria.length >= 2) {
      return tableIllus(
        'ตารางเกณฑ์จำแนกสัตว์ตามโจทย์',
        ['ข้อเกณฑ์', 'ลักษณะที่โจทย์ระบุ'],
        [...criteria.slice(0, 6), ['กลุ่มสัตว์ที่เป็นคำตอบ', '?']],
        'แสดงเฉพาะเกณฑ์ที่โจทย์ให้ ไม่ระบุกลุ่มสัตว์ที่เป็นคำตอบ',
        'must',
      );
    }
  }
  const animals = termsIn(q, [
    'วาฬสีน้ำเงิน', 'โลมา', 'กิ้งก่า', 'จระเข้', 'นกเพนกวิน', 'นกกระจอกเทศ', 'ตุ่นปากเป็ด',
    'แมงกะพรุน', 'ปะการัง', 'ดอกไม้ทะเล', 'แมงมุม', 'แมงป่อง', 'ผีเสื้อ', 'มด', 'กบ', 'ลูกอ๊อด',
    'สัตว์เลี้ยงลูกด้วยนม', 'สัตว์เลือดอุ่น', 'สัตว์เลือดเย็น', 'สัตว์สะเทินน้ำสะเทินบก',
    'สัตว์มีกระดูกสันหลัง', 'สัตว์ไม่มีกระดูกสันหลัง', 'ปลา', 'นก', 'สุนัข', 'เต่า', 'งู',
  ]);
  if (animals.length >= 2 && has(q, /จัดเป็น|จัดอยู่ในกลุ่ม|กลุ่มสัตว์|เลือดอุ่น|เลือดเย็น|เลี้ยงลูกด้วยนม|ปรับตัว|พรางตัว/)) {
    return tableIllus(
      'ตารางสัตว์ที่โจทย์กล่าวถึง',
      ['สัตว์หรือกลุ่มที่โจทย์กล่าวถึง', 'กลุ่มหรือลักษณะสำคัญ'],
      animals.slice(0, 7).map((a) => [a, '?']),
      'แสดงเฉพาะสัตว์ที่โจทย์กล่าวถึง ไม่ระบุกลุ่มหรือลักษณะที่เป็นคำตอบ',
      'helpful',
    );
  }
  const stages = termsIn(q, ['ไข่', 'ตัวอ่อน', 'ลูกอ๊อด', 'ดักแด้', 'ตัวเต็มวัย', 'โตเต็มวัย', 'หนอนผีเสื้อ']);
  if (has(q, /วงจรชีวิต|เปลี่ยนแปลงรูปร่าง/) && stages.length >= 1) {
    return tableIllus(
      'ตารางวงจรชีวิตสัตว์ตามโจทย์',
      ['ระยะที่โจทย์กล่าวถึง', 'ลำดับหรือลักษณะ'],
      stages.slice(0, 6).map((s) => [s, '?']),
      'แสดงเฉพาะระยะที่โจทย์กล่าวถึง ไม่เรียงลำดับและไม่ระบุชนิดวงจรชีวิตที่เป็นคำตอบ',
      'helpful',
    );
  }
  if (has(q, /พันธุกรรม|ถ่ายทอดลักษณะ|ลักษณะทางพันธุกรรม/)) {
    const people = termsIn(q, ['พ่อ', 'แม่', 'ลูกชาย', 'ลูกสาว', 'ลูก', 'คุณตา', 'คุณยาย', 'ปู่', 'ย่า']);
    if (people.length >= 2) {
      return tableIllus(
        'ตารางการถ่ายทอดลักษณะทางพันธุกรรมตามโจทย์',
        ['บุคคลที่โจทย์กล่าวถึง', 'ลักษณะที่ปรากฏ'],
        people.slice(0, 6).map((p) => [p, '?']),
        'แสดงเฉพาะบุคคลที่โจทย์กล่าวถึง ไม่ระบุลักษณะหรือคำอธิบายที่เป็นคำตอบ',
        'helpful',
      );
    }
    return twoBox('แผนภาพลักษณะทางพันธุกรรมตามโจทย์', 'ลักษณะตามโจทย์', scenarioOf(q, 44),
      'การถ่ายทอดหรือคำอธิบายทางพันธุกรรม', '?', 'ไม่ระบุคำอธิบายที่เป็นคำตอบ', 'helpful');
  }
  if (animals.length >= 1 && has(q, /ปรับตัว|พรางตัว|เรืองแสง|อาศัยอยู่|หากิน/)) {
    return twoBox('แผนภาพการปรับตัวของสัตว์ตามโจทย์', animals[0], scenarioOf(q, 44),
      'ประโยชน์ของการปรับตัว', '?', 'แสดงเฉพาะลักษณะตามโจทย์ ไม่ระบุประโยชน์ที่เป็นคำตอบ', 'helpful', 'ecosystem');
  }
  return null;
}

/* -------------------------------------------------------------------- engine */

/**
 * Infer an illustration for a science/social question, or null when no safe,
 * faithful diagram can be built from the stem alone.
 */
export function inferScienceSocialIllustration(
  q: ScienceSocialQuestionInput,
): InferredIllustration | null {
  if (!q || (q.subject !== 'science' && q.subject !== 'social')) return null;
  const c: Ctx = {
    q: norm(q.question),
    topic: norm(q.topic),
    subtopic: norm(q.subtopic),
    all: norm(`${q.topic} ${q.subtopic} ${q.question}`),
    subject: q.subject,
  };
  if (!c.q) return null;

  // Priority: most specific / data-bearing diagrams first, generic last.
  const rules: Array<(ctx: Ctx) => InferredIllustration | null> = [
    inferCircuit,
    inferFoodChain,
    inferWaterCycle,
    inferStatesOfMatter,
    inferMagnet,
    inferShadow,
    inferLever,
    inferForce,
    inferEarthMoonSun,
    inferChartTable,
    inferHumanBody,
    inferExperiment,
    inferLightSound,
    inferSeparationMatter,
    inferGravityDensity,
    inferPlant,
    inferAstronomy,
    inferEnergy,
    inferEarth,
    inferAnimalsGenetics,
    inferMapCompass,
    inferTimeline,
    inferEcosystem,
    inferMaterials,
    inferWeather,
    inferGeographyRegion,
    inferAsean,
    inferCivics,
    inferEconomics,
    inferSocialStructure,
    inferGenericSchematic,
  ];

  for (const rule of rules) {
    const result = rule(c);
    if (result) return result;
  }
  return null;
}
