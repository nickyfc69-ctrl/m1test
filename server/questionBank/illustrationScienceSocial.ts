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
 * Data schema (renderer-facing)
 * -----------------------------
 * Common: { kind, title, altText (Thai), notToScale?, note? }
 * - circuit:            { kind:'circuit', mode:'series'|'parallel'|'series_parallel'|'simple'|'compare',
 *                         bulbs, batteries, voltage?, batteryConnection?, switch?, testObjectSlot?,
 *                         reversedBattery?, circuits? (for compare) }
 * - science_experiment: { kind:'plant'|'water_cycle'|'food_chain'|'force'|'magnet'|'shadow'|
 *                         'states_of_matter'|'lever'|'pulley'|'experiment'|'earth_moon_sun'|
 *                         'ecosystem'|'weather', leftLabel, rightLabel, leftDetail, rightDetail,
 *                         ...kind-specific fields (chain, stages, forces, poles, ...) }
 *                         left/right fields keep the legacy two-box renderer sane.
 * - human_body:         { kind:'human_body', system, steps[], highlightIndex:-1 }
 * - chart_table:        { kind:'bar'|'line'|'pie'|'table'|'structure', bars?/points?/slices?/
 *                         headers+rows, unit?, boxes? (structure) }
 * - map_timeline:       { kind:'compass'|'map'|'timeline', points?, scale?, route?, events?, region? }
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

/* ------------------------------------------------------------------ circuit */

function inferCircuit(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const circuitContext =
    has(q, /วงจรไฟฟ้า|วงจรเปิด|วงจรปิด|ลัดวงจร/) ||
    (has(q, /หลอดไฟ|หลอดไฟฟ้า/) && has(q, /อนุกรม|ขนาน|สวิตช์|ถ่านไฟฉาย|แบตเตอรี่|สายไฟ|ต่อหลอด|ต่อวงจร/)) ||
    (has(q, /สวิตช์/) && has(q, /หลอด|วงจร|ไฟฟ้า/)) ||
    (has(q, /ถ่านไฟฉาย|แบตเตอรี่/) && has(q, /หลอดไฟ|วงจร/));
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

  const base: Record<string, unknown> = {
    kind: 'circuit',
    title: 'แผนภาพวงจรไฟฟ้าตามที่โจทย์กำหนด',
    bulbs: Math.max(1, Math.min(6, bulbs)),
    batteries: Math.max(1, Math.min(6, batteries)),
    notToScale: true,
    note: 'แสดงเฉพาะการต่อตามที่โจทย์กำหนด ไม่แสดงผลความสว่าง',
  };
  if (voltage) base.voltage = voltage;
  if (switchPresent || testObjectSlot) {
    base.switch = { present: true, state: switchState, ...(testObjectSlot ? { label: 'ช่องว่างสำหรับทดสอบวัตถุ' } : {}) };
  }
  if (testObjectSlot) base.testObjectSlot = true;
  if (reversedBattery) base.reversedBattery = clip(reversedBattery, 20);

  // Two explicitly compared setups, e.g. "ชุด A ต่อแบบอนุกรม ชุด B ต่อแบบขนาน",
  // or a conceptual series-vs-parallel comparison. Draw both, label neither result.
  // Asking which connection type, with neither named: show both, imply neither.
  if (!series && !parallel && has(q, /แบบใด|ต่อแบบใด|นิยมต่อ.*แบบ/)) {
    const circuits = [
      { label: 'แบบอนุกรม', mode: 'series' },
      { label: 'แบบขนาน', mode: 'parallel' },
    ];
    return make('circuit', 'must', {
      ...base,
      mode: 'compare',
      circuits: circuits.map((x) => ({ ...x, bulbs: base.bulbs, batteries: base.batteries })),
      altText: `แผนภาพเปรียบเทียบวงจรไฟฟ้าแบบอนุกรมและแบบขนาน หลอดไฟ ${base.bulbs} ดวง ไม่ระบุว่าแบบใดเป็นคำตอบ`,
    });
  }
  if (series && parallel) {
    const batterySeriesOnly = has(q, /ถ่าน[^.]{0,40}แบบอนุกรม/) && !has(q, /หลอด[^.]{0,30}(อนุกรม|ขนาน)/);
    if (!batterySeriesOnly) {
      const labels = [...q.matchAll(/ชุด\s*([ABกข])[^.]{0,40}?แบบ(อนุกรม|ขนาน)/g)]
        .map((m) => ({ label: `ชุด ${m[1]}`, mode: m[2] === 'อนุกรม' ? 'series' : 'parallel' }));
      const circuits = labels.length >= 2
        ? labels.slice(0, 2)
        : [
            { label: 'แบบอนุกรม', mode: 'series' },
            { label: 'แบบขนาน', mode: 'parallel' },
          ];
      return make('circuit', 'must', {
        ...base,
        mode: 'compare',
        circuits: circuits.map((x) => ({ ...x, bulbs: base.bulbs, batteries: base.batteries })),
        altText: `แผนภาพเปรียบเทียบวงจรไฟฟ้า ${circuits.map((x) => `${x.label} ต่อแบบ${x.mode === 'series' ? 'อนุกรม' : 'ขนาน'}`).join(' และ ')} หลอดไฟ ${base.bulbs} ดวง ถ่านไฟฉาย ${base.batteries} ก้อน ไม่แสดงผลความสว่าง`,
      });
    }
  }

  const mode = parallel ? 'parallel' : series ? 'series' : 'simple';
  if (series && has(q, /ถ่าน[^.]{0,40}แบบอนุกรม/)) base.batteryConnection = 'series';
  const modeTh = mode === 'parallel' ? 'แบบขนาน' : mode === 'series' ? 'แบบอนุกรม' : 'วงจรอย่างง่าย';
  return make('circuit', 'must', {
    ...base,
    mode,
    altText: `แผนภาพวงจรไฟฟ้า${modeTh} หลอดไฟ ${base.bulbs} ดวง ถ่านไฟฉาย ${base.batteries} ก้อน${voltage ? ` ก้อนละ ${voltage}` : ''}${switchPresent ? ' มีสวิตช์' : ''} ไม่แสดงผลความสว่าง`,
  });
}

/* ---------------------------------------------------------------- food chain */

const ORGANISMS = [
  'แพลงก์ตอนพืช', 'แพลงก์ตอนสัตว์', 'ต้นข้าว', 'ข้าว', 'หญ้า', 'สาหร่าย', 'พืชน้ำ', 'ต้นไม้',
  'ตั๊กแตน', 'หนอน', 'ผีเสื้อ', 'ผึ้ง', 'กระต่าย', 'กบ', 'งู', 'เหยี่ยว', 'นกกระยาง', 'นก',
  'กุ้งฝอย', 'กุ้ง', 'ปลาเล็ก', 'ปลาทูน่า', 'ปลาช่อน', 'ปลา', 'สุนัขจิ้งจอก', 'เสือ', 'สิงโต',
  'กวาง', 'หนู', 'แมว', 'ไก่', 'เป็ด', 'วัว', 'แพะ', 'จุลินทรีย์', 'เห็ด', 'แบคทีเรีย', 'คน',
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

function inferFoodChain(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const mentioned = has(q, /โซ่อาหาร|สายใยอาหาร/);
  // Arrow notation alone is not a food chain (e.g. dichotomous keys): without
  // an explicit mention, require nodes that are known organisms.
  const chains = parseChains(q).filter(
    (chain) => mentioned || chain.filter((n) => ORGANISMS.some((o) => n.includes(o))).length >= 2,
  );
  if (!mentioned && chains.length === 0) return null;

  let chain: string[] | null = chains[0] ?? null;
  if (!chain) {
    // No chain printed: only use organisms the stem itself names, in stem order.
    const found = ORGANISMS
      .map((name) => ({ name, idx: q.indexOf(name) }))
      .filter((x) => x.idx >= 0)
      .sort((a, b) => a.idx - b.idx)
      .map((x) => x.name)
      .filter((name, i, arr) => arr.indexOf(name) === i)
      // drop a short name contained in an earlier longer one (ข้าว in ต้นข้าว)
      .filter((name, i, arr) => !arr.slice(0, i).some((prev) => prev.includes(name)));
    if (found.length >= 2 && !asksOrder(q)) chain = found.slice(0, 6);
    else if (found.length >= 1) chain = [...found.slice(0, 5), '?'];
    else return null; // completing a chain from knowledge would reveal the answer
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

  let stages = ['การระเหย', 'การควบแน่น', 'หยาดน้ำฟ้า (ฝน)', 'การรวมตัวและไหลกลับสู่แหล่งน้ำ'];
  const data: Record<string, unknown> = {
    kind: 'water_cycle',
    title: 'แผนภาพวัฏจักรน้ำ',
    leftLabel: 'แหล่งน้ำบนผิวโลก',
    rightLabel: 'เมฆและฝน',
    leftDetail: 'จุดเริ่มต้นตามโจทย์',
    rightDetail: 'พิจารณากระบวนการที่เกี่ยวข้อง',
    notToScale: true,
  };

  if (asksOrder(q)) {
    // Ordering is the assessed skill: show the stage names with no arrows/order.
    stages = [...stages].sort((a, b) => a.localeCompare(b, 'th'));
    data.unordered = true;
    data.showArrows = false;
    data.note = 'แสดงชื่อกระบวนการโดยไม่เรียงลำดับและไม่มีลูกศรบอกทิศทาง';
  } else if (has(q, /กระบวนการใด|ขั้นตอนใด|เรียกว่าอะไร|คือกระบวนการใด/)) {
    // Mask the stage the stem describes so the label is not handed over.
    const maskIdx = has(q, /ไอน้ำ[^.]{0,40}(ละออง|เมฆ|อากาศเย็น)/) ? 1
      : has(q, /(น้ำ|ของเหลว)[^.]{0,30}กลายเป็นไอน้ำ/) ? 0
      : has(q, /ตกลงมา|หยดน้ำ[^.]{0,20}ฝน/) ? 2 : -1;
    if (maskIdx >= 0) stages = stages.map((s, i) => (i === maskIdx ? '?' : s));
    else stages = stages.map(() => '?');
    data.maskLabels = true;
    data.note = 'ช่องเครื่องหมายคำถามคือกระบวนการที่โจทย์ถาม';
  }
  if (has(q, /พลังงาน[^.]{0,30}(มาจาก|หลัก)|ขับเคลื่อน[^.]{0,30}มาจาก/)) {
    data.energySource = '?'; // do not label the sun as the driver
  }
  data.stages = stages;
  data.altText = `แผนภาพวัฏจักรน้ำ แสดงกระบวนการ ${stages.join(' ')}${data.unordered ? ' โดยไม่เรียงลำดับ' : ''} เป็นภาพเชิงแผนภาพไม่ตามมาตรส่วน`;
  return make('science_experiment', 'must', data);
}

/* ------------------------------------------------------------ states of matter */

function inferStatesOfMatter(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (has(q, /โครงสร้างภายในโลก|ชั้นเปลือกโลก|แก่นโลก/)) return null;
  const processWords = /หลอมเหลว|แข็งตัว|ระเหิดกลับ|ระเหิด|ควบแน่น|ระเหย|เดือด|เยือกแข็ง/;
  const explicit = has(q, /เปลี่ยนสถานะ|สถานะของสสาร|สถานะของสาร|การเปลี่ยนแปลงสถานะ/);
  if (!explicit && !(has(q, processWords) && has(q, /ของแข็ง|ของเหลว|แก๊ส|ไอน้ำ|น้ำแข็ง|ความร้อน/))) return null;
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
  return make('science_experiment', 'must', {
    kind: 'states_of_matter',
    title: 'แผนภาพการเปลี่ยนสถานะของสสาร',
    states,
    transitions,
    ...(temps.length ? { temperatures: [...new Set(temps)].slice(0, 4) } : {}),
    leftLabel: 'ของแข็ง',
    rightLabel: 'แก๊ส',
    leftDetail: 'สถานะหนึ่งของสสาร',
    rightDetail: 'อีกสถานะหนึ่งของสสาร',
    notToScale: true,
    note: 'ลูกศรที่ไม่มีชื่อกระบวนการคือส่วนที่ต้องพิจารณาจากโจทย์',
    altText: `แผนภาพสามสถานะของสสาร ได้แก่ ${states.join(' ')} พร้อมลูกศรการเปลี่ยนสถานะ${asksClassification ? 'โดยไม่ระบุชื่อกระบวนการ' : ''}`,
  });
}

/* ------------------------------------------------------- magnet / shadow / lever */

function inferMagnet(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (!has(q, /แม่เหล็ก/)) return null;
  if (has(q, /เข็มทิศ/) && !has(q, /แท่งแม่เหล็ก|แม่เหล็กไฟฟ้า/)) return null;
  if (has(q, /สนามแม่เหล็กโลก|โครงสร้างภายในโลก/)) return null;
  const electromagnet = has(q, /แม่เหล็กไฟฟ้า/);
  const poles = [...q.matchAll(/ขั้ว(เหนือ|ใต้)/g)].map((m) => `ขั้ว${m[1]}`);
  const broken = has(q, /หักครึ่ง|ตัด.*แม่เหล็ก|แบ่งแท่งแม่เหล็ก/);
  return make('science_experiment', electromagnet ? 'helpful' : 'must', {
    kind: 'magnet',
    title: electromagnet ? 'แผนภาพแม่เหล็กไฟฟ้าตามโจทย์' : 'แผนภาพแท่งแม่เหล็กตามโจทย์',
    electromagnet,
    // Broken-magnet stems ask what poles the halves have: keep them unknown.
    poles: broken ? ['?', '?'] : poles.slice(0, 4),
    ...(broken ? { broken: true } : {}),
    leftLabel: electromagnet ? 'ขดลวดทองแดง' : 'แท่งแม่เหล็กแท่งที่ 1',
    rightLabel: electromagnet ? 'ตะปูเหล็ก' : 'แท่งแม่เหล็กแท่งที่ 2',
    leftDetail: electromagnet ? 'พันรอบแกนเหล็กตามโจทย์' : poles[0] ?? 'พิจารณาขั้วตามโจทย์',
    rightDetail: electromagnet ? 'พิจารณาผลตามโจทย์' : poles[1] ?? 'พิจารณาขั้วตามโจทย์',
    notToScale: true,
    note: 'แสดงเฉพาะขั้วที่โจทย์ระบุ ไม่แสดงผลการดูดหรือผลัก',
    altText: electromagnet
      ? 'แผนภาพแม่เหล็กไฟฟ้า ขดลวดทองแดงพันรอบตะปูเหล็กตามที่โจทย์กำหนด'
      : `แผนภาพแท่งแม่เหล็ก${poles.length ? ` ขั้วที่โจทย์ระบุคือ ${poles.join(' และ ')}` : ''} ไม่แสดงผลการดูดหรือผลัก`,
  });
}

function inferShadow(c: Ctx): InferredIllustration | null {
  const q = c.q.replace(/กระจกเงา/g, 'กระจก');
  if (!has(q, /เงา/)) return null;
  if (!has(q, /ฉาก|วัตถุทึบแสง|แหล่งกำเนิดแสง|ไฟฉาย|แสงอาทิตย์|ผนัง/)) return null;
  const movable = q.match(/เลื่อน(ฉากรับภาพ|ฉาก|วัตถุทึบแสง|ตุ๊กตา|ลูกบอล|ไฟฉาย|แหล่งกำเนิดแสง)/)?.[1]
    ?? (has(q, /วาง[^.]{0,20}ใกล้[^.]{0,20}มากขึ้น/) ? 'วัตถุทึบแสง' : undefined);
  return make('science_experiment', 'must', {
    kind: 'shadow',
    title: 'แผนภาพการเกิดเงาตามโจทย์',
    elements: ['แหล่งกำเนิดแสง', 'วัตถุทึบแสง', 'ฉากรับภาพ'],
    ...(movable ? { movable: clip(movable, 24) } : {}),
    leftLabel: 'แหล่งกำเนิดแสง',
    rightLabel: 'ฉากรับภาพ',
    leftDetail: 'วัตถุทึบแสงอยู่ระหว่างกลาง',
    rightDetail: 'พิจารณาเงาที่ปรากฏตามโจทย์',
    notToScale: true,
    note: 'แสดงเฉพาะตำแหน่งอุปกรณ์ตามโจทย์ ไม่แสดงขนาดเงาที่เป็นผลลัพธ์',
    altText: `แผนภาพการเกิดเงา เรียงจากแหล่งกำเนิดแสง วัตถุทึบแสง และฉากรับภาพ${movable ? ` โดย${movable}เป็นส่วนที่โจทย์ระบุว่าเลื่อนตำแหน่ง` : ''} ไม่แสดงขนาดเงาที่เป็นผลลัพธ์`,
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
  const usable = forces.filter((f) => f.direction);
  const objectLabel = q.match(/(กล่อง|ตู้ไม้|ตู้|วัตถุ|รถเข็น|เกวียน)/)?.[1] ?? 'วัตถุ';

  if (usable.length >= 1 && (forces.length >= 2 || has(q, /แรงลัพธ์|ทิศทาง/))) {
    return make('science_experiment', 'must', {
      kind: 'force',
      title: 'แผนภาพแรงที่กระทำต่อวัตถุตามโจทย์',
      object: objectLabel,
      forces: usable.slice(0, 6),
      leftLabel: objectLabel,
      rightLabel: 'แรงที่โจทย์กำหนด',
      leftDetail: 'วัตถุที่ถูกกระทำ',
      rightDetail: usable.map((f) => `${String(f.label)} ${String(f.valueNewton)} นิวตัน`).join(', '),
      notToScale: true,
      note: 'แสดงเฉพาะแรงที่โจทย์ให้ ไม่แสดงแรงลัพธ์ที่เป็นคำตอบ',
      altText: `แผนภาพแรงกระทำต่อ${objectLabel} ได้แก่ ${usable.map((f) => `${String(f.label)} ${String(f.valueNewton)} นิวตัน`).join(' ')} ไม่แสดงแรงลัพธ์`,
    });
  }
  // Conceptual friction comparison with named surfaces: generic schematic only.
  if (has(q, /แรงเสียดทาน/) && has(q, /พื้นผิว|ผิวสัมผัส|ขรุขระ|เรียบ/)) {
    return make('science_experiment', 'helpful', {
      kind: 'force',
      title: 'แผนภาพแรงเสียดทานกับพื้นผิว',
      object: objectLabel,
      forces: [{ label: 'แรงเสียดทาน', valueNewton: null, direction: 'opposite_motion', friction: true }],
      leftLabel: objectLabel,
      rightLabel: 'พื้นผิวสัมผัส',
      leftDetail: 'พิจารณาชนิดพื้นผิวตามโจทย์',
      rightDetail: 'แรงเสียดทานต้านการเคลื่อนที่',
      notToScale: true,
      altText: `แผนภาพเชิงหลักการของแรงเสียดทานระหว่าง${objectLabel}กับพื้นผิว โดยแรงเสียดทานมีทิศต้านการเคลื่อนที่`,
    });
  }
  return null;
}

/* ------------------------------------------------------------- earth/moon/sun */

function inferEarthMoonSun(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null; // วันเพ็ญ in religion stems is not astronomy
  const q = c.q;
  const eclipse = has(q, /สุริยุปราคา|จันทรุปราคา|อุปราคา/);
  const phase = has(q, /ข้างขึ้น|ข้างแรม|ขึ้น\s*15\s*ค่ำ|แรม\s*15\s*ค่ำ|วันเพ็ญ|เดือนดับ|รูปร่างของดวงจันทร์|ส่วนสว่างของดวงจันทร์/);
  const positions = has(q, /(ดวงอาทิตย์|โลก|ดวงจันทร์)[^.]{0,60}(แนวเส้นตรงเดียวกัน|อยู่ระหว่าง|โคจรมาอยู่)/);
  const axis = has(q, /แกนโลกเอียง|แกนของโลกเอียง/) && has(q, /ฤดูกาล|กลางวัน|กลางคืน/);
  if (!eclipse && !phase && !positions && !axis) return null;
  if (has(q, /ลำดับดาวเคราะห์|เรียงลำดับดาวเคราะห์/)) return null;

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
  { re: /ระบบย่อยอาหาร|การย่อยอาหาร|กระเพาะอาหาร|ลำไส้เล็ก|ลำไส้ใหญ่|หลอดอาหาร/, system: 'ระบบย่อยอาหาร', steps: ['ปาก', 'หลอดอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่'] },
  { re: /ระบบหายใจ|การหายใจของมนุษย์|ถุงลมปอด|หลอดลม/, system: 'ระบบหายใจ', steps: ['จมูก', 'หลอดลม', 'ปอด', 'ถุงลมปอด'] },
  { re: /ระบบหมุนเวียนเลือด|หัวใจมนุษย์|หลอดเลือดแดง|หลอดเลือดดำ|การไหลเวียนเลือด/, system: 'ระบบหมุนเวียนเลือด', steps: ['หัวใจ', 'หลอดเลือดแดง', 'หลอดเลือดฝอย', 'หลอดเลือดดำ'] },
  { re: /ระบบขับถ่าย|ไตของมนุษย์|กระเพาะปัสสาวะ|ท่อไต/, system: 'ระบบขับถ่ายปัสสาวะ', steps: ['ไต', 'ท่อไต', 'กระเพาะปัสสาวะ', 'ท่อปัสสาวะ'] },
  { re: /ระบบประสาท|สมองและไขสันหลัง|ไขสันหลัง/, system: 'ระบบประสาท', steps: ['สมอง', 'ไขสันหลัง', 'เส้นประสาท'] },
  { re: /โครงกระดูกของมนุษย์|ระบบกระดูก|กระดูกสันหลังของมนุษย์|ซี่โครงของมนุษย์/, system: 'โครงกระดูก', steps: ['กะโหลกศีรษะ', 'กระดูกสันหลัง', 'ซี่โครง', 'กระดูกแขนและขา'] },
  { re: /เลนส์ตา|จอประสาทตา|การมองเห็นของตา/, system: 'ดวงตา', steps: ['กระจกตา', 'เลนส์ตา', 'จอประสาทตา'] },
  { re: /แก้วหู|หูชั้นใน|การได้ยินของหู/, system: 'หู', steps: ['หูชั้นนอก', 'แก้วหู', 'หูชั้นใน'] },
];

function inferHumanBody(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'science') return null;
  const q = c.q;
  const found = BODY_SYSTEMS.find((s) => has(q, s.re) || has(c.topic + c.subtopic, s.re));
  if (!found) return null;
  // Animal physiology / nutrition / health-behaviour stems: no body diagram.
  if (has(q, /กิ้งก่า|จระเข้|สัตว์เลือดเย็น|ปลา|นก|แมลง|แมง|สัตว์ไม่มีกระดูกสันหลัง|สัตว์มีกระดูกสันหลัง/) && !has(q, /มนุษย์|ร่างกายของเรา/)) return null;
  if (has(q, /พฤติกรรมใด|ควรปฏิบัติ|ป้องกันโรค/) && !has(q, /อวัยวะ|ระบบ/)) return null;
  // Sequence of organs is the assessed skill: an ordered step diagram reveals it.
  if (asksOrder(q)) return null;

  const spatialProcess = has(q, /ผ่าน|ไหลจาก|ไหลไป|เดินทางไป|ลำเลียง|สูบฉีด|เส้นทาง/);
  return make('human_body', spatialProcess ? 'must' : 'helpful', {
    kind: 'human_body',
    title: `แผนภาพ${found.system}`,
    system: found.system,
    steps: found.steps,
    highlightIndex: -1, // never highlight the organ being asked about
    notToScale: true,
    note: 'แสดงชื่ออวัยวะในระบบเท่านั้น ไม่ระบุหน้าที่ที่เป็นคำตอบ',
    altText: `แผนภาพ${found.system} แสดงอวัยวะ ${found.steps.join(' ')} โดยไม่เน้นอวัยวะใดเป็นพิเศษ`,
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
  if (!parsed) {
    // Stem points at a table/chart whose data is not in the text: any diagram
    // would have to invent data. Signal "blocked" via a sentinel the caller
    // treats as null-without-fallback when the reference is explicit.
    return explicitRef ? BLOCKED : null;
  }
  if (!explicitRef && parsed.kind === 'table' && !has(q, /มวล|ปริมาตร/)) return null;
  const kindTh = parsed.kind === 'line' ? 'กราฟเส้น' : parsed.kind === 'pie' ? 'แผนภูมิวงกลม' : parsed.kind === 'bar' ? 'แผนภูมิแท่ง' : 'ตารางข้อมูล';
  return make('chart_table', 'must', {
    kind: parsed.kind,
    title: `${kindTh}จากข้อมูลในโจทย์`,
    ...(parsed.bars ? { bars: parsed.bars } : {}),
    ...(parsed.points ? { points: parsed.points } : {}),
    ...(parsed.slices ? { slices: parsed.slices } : {}),
    ...(parsed.headers ? { headers: parsed.headers } : {}),
    ...(parsed.rows ? { rows: parsed.rows } : {}),
    ...(parsed.unit ? { unit: parsed.unit } : {}),
    note: 'แสดงเฉพาะค่าที่โจทย์ให้ไว้ ไม่แสดงค่าที่ต้องคำนวณ',
    altText: `${kindTh}แสดงข้อมูลตามโจทย์ ได้แก่ ${parsed.summary}`,
  });
}

/** Sentinel: explicit data reference with no parseable data -> return null overall. */
const BLOCKED: InferredIllustration = { type: 'none', category: 'must', data: { blocked: true } };

/* ---------------------------------------------------------------- experiment */

function inferExperiment(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const experimentContext = has(q, /ทดลอง|ตัวแปร|ชุดทดลอง|การทดลองที่ยุติธรรม|fair test/i);
  const plantContext = has(q, /ต้นถั่ว|ถั่วเขียว|ต้นหอม|เมล็ด|กระถาง|ต้นพืช|ใบพืช|สังเคราะห์ด้วยแสง|สาหร่ายหางกระรอก/);
  if (!experimentContext && !(plantContext && has(q, /แสง|น้ำ|ปุ๋ย|ดิน/))) return null;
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

  const kind = plantContext ? 'plant' : 'experiment';
  const title = kind === 'plant' ? 'แผนภาพชุดทดลองพืชตามโจทย์' : 'แผนภาพชุดการทดลองตามโจทย์';

  if (groups.length >= 2) {
    return make('science_experiment', 'must', {
      kind,
      title,
      groups,
      variablesMentioned: has(q, /ตัวแปร/),
      // Deliberately no variable-role labels: identifying them is the task.
      leftLabel: groups[0].label,
      rightLabel: groups[1].label,
      leftDetail: groups[0].detail,
      rightDetail: groups[1].detail,
      notToScale: true,
      note: 'แสดงเฉพาะเงื่อนไขของแต่ละชุดตามโจทย์ ไม่ระบุบทบาทของตัวแปร',
      altText: `แผนภาพชุดทดลอง ${groups.map((g) => `${g.label} ${g.detail}`).join(' ')} โดยไม่ระบุว่าสิ่งใดเป็นตัวแปรต้น ตัวแปรตาม หรือตัวแปรควบคุม`,
    });
  }
  // Temperature / condition series: "ที่อุณหภูมิ 20°C, 50°C และ 80°C"
  const temps = [...q.matchAll(/(\d+(?:\.\d+)?)\s*°C/g)].map((m) => `${m[1]}°C`);
  if (groups.length < 2 && temps.length >= 3 && has(q, /ทดลอง|ละลาย|อุณหภูมิ/)) {
    const tGroups = [...new Set(temps)].slice(0, 4).map((t) => ({ label: `อุณหภูมิ ${t}`, detail: 'เงื่อนไขอื่นจัดให้เหมือนกันตามโจทย์' }));
    return make('science_experiment', 'must', {
      kind, title, groups: tGroups, variablesMentioned: has(q, /ตัวแปร/),
      leftLabel: tGroups[0].label, rightLabel: tGroups[tGroups.length - 1].label,
      leftDetail: tGroups[0].detail, rightDetail: tGroups[tGroups.length - 1].detail,
      notToScale: true,
      note: 'แสดงเฉพาะระดับอุณหภูมิที่โจทย์ให้ ไม่แสดงผลการทดลอง',
      altText: `แผนภาพชุดทดลองที่อุณหภูมิต่างกัน ได้แก่ ${tGroups.map((g) => g.label).join(' ')} โดยไม่แสดงผลการทดลอง`,
    });
  }
  // Single described setup (no comparison groups): apparatus/steps as given,
  // observed result left unknown. "Which experiment proves X" gets nothing,
  // because drawing the right setup would be the answer.
  if (groups.length < 2 && has(q, /ทดลอง|สังเกต|วัด/) && has(q, /นำ|ใส่|วาง|ต้ม|หยด|แขวน|ปล่อย|ตั้ง|คว่ำ/)
      && !has(q, /การทดลองใด|ทดลองใด|เครื่องมือใด|เหตุใดในการทดลอง|ทำการทดลองซ้ำ/)) {
    const setup = clip(q.split(/เหตุใด|ข้อใด|จะเป็นอย่างไร|เปลี่ยนแปลงอย่างไร|เพราะเหตุใด/)[0], 90);
    return make('science_experiment', 'must', {
      kind, title,
      setup,
      result: '?',
      leftLabel: kind === 'plant' ? 'ชุดทดลองพืช' : 'ชุดการทดลอง',
      rightLabel: 'ผลที่สังเกต',
      leftDetail: setup,
      rightDetail: 'ผลที่ต้องพิจารณาจากโจทย์',
      notToScale: true,
      note: 'แสดงเฉพาะวิธีจัดชุดทดลองตามโจทย์ ไม่แสดงผลที่เกิดขึ้น',
      altText: `แผนภาพชุดทดลองตามโจทย์ ${setup} โดยไม่แสดงผลที่เกิดขึ้น`,
    });
  }
  if (has(q, /ตัวแปร|ยุติธรรม|fair test/i)) {
    // Setup not described: generic two-group schematic with unknown conditions.
    return make('science_experiment', 'helpful', {
      kind,
      title,
      groups: [
        { label: 'ชุดทดลอง A', detail: 'เงื่อนไขที่กำหนด: ?' },
        { label: 'ชุดทดลอง B', detail: 'เงื่อนไขที่กำหนด: ?' },
      ],
      variablesMentioned: true,
      leftLabel: 'ชุดทดลอง A',
      rightLabel: 'ชุดทดลอง B',
      leftDetail: 'เงื่อนไขที่กำหนด: ?',
      rightDetail: 'เงื่อนไขที่กำหนด: ?',
      notToScale: true,
      note: 'ภาพเชิงหลักการของการเปรียบเทียบสองชุดทดลอง',
      altText: 'แผนภาพเชิงหลักการเปรียบเทียบชุดทดลองสองชุด โดยเงื่อนไขของแต่ละชุดเป็นเครื่องหมายคำถามตามที่ต้องพิจารณาจากโจทย์',
    });
  }
  return null;
}

/* ------------------------------------------------------------ map / compass */

const DIRECTIONS = ['ทิศตะวันออกเฉียงเหนือ', 'ทิศตะวันออกเฉียงใต้', 'ทิศตะวันตกเฉียงเหนือ', 'ทิศตะวันตกเฉียงใต้', 'ทิศตะวันออก', 'ทิศตะวันตก', 'ทิศเหนือ', 'ทิศใต้'];

function inferMapCompass(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const directionMentioned = DIRECTIONS.some((d) => q.includes(d)) || has(q, /เข็มทิศ/);
  const mapMentioned = has(q, /แผนที่|มาตราส่วน|ละติจูด|ลองจิจูด|พิกัดภูมิศาสตร์|เส้นศูนย์สูตร/);
  if (!directionMentioned && !mapMentioned) return null;
  // Pure concept comparisons get no map (it would not represent the stem).
  if (has(q, /ภาพถ่ายทางอากาศ/) && has(q, /แตกต่าง|ข้อใดอธิบาย/)) return null;
  if (c.subject === 'science' && !has(q, /เข็มทิศ|ทิศเหนือ|ทิศใต้|ทิศตะวันออก|ทิศตะวันตก|ดาวเหนือ|มุมทิศ/)) return null;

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
    return make('map_timeline', 'must', {
      kind: 'map',
      title: 'แผนภาพแผนที่และมาตราส่วนตามโจทย์',
      scale,
      ...(route ? { route: { from: clip(route[1], 24), to: clip(route[2], 24) } } : {}),
      ...(mapDist ? { mapDistance: `${mapDist[1]} ${mapDist[2]}` } : {}),
      ...(dims ? { mapWidthCm: Number(dims[1]), mapLengthCm: Number(dims[2]) } : {}),
      realDistance: '?',
      notToScale: true,
      note: 'แสดงมาตราส่วนและระยะบนแผนที่ตามโจทย์ ระยะทางจริงเป็นค่าที่ต้องคำนวณ',
      altText: `แผนภาพแผนที่ใช้มาตราส่วน ${scale}${mapDist ? ` ระยะบนแผนที่ ${mapDist[1]} ${mapDist[2]}` : ''} โดยไม่แสดงระยะทางจริงที่เป็นคำตอบ`,
    });
  }

  // Positions stated in the stem: "X อยู่ทางทิศเหนือของ Y".
  const points: Array<{ label: string; direction: string; relativeTo?: string }> = [];
  const dirAlt = DIRECTIONS.join('|');
  for (const m of q.matchAll(new RegExp(`([ก-๙A-Za-z]{2,24})\\s*(?:ตั้ง)?อยู่(?:ทาง|ด้าน)?\\s*(${dirAlt})(?:ของ\\s*([ก-๙A-Za-z]{2,24}))?`, 'g'))) {
    const label = clip(m[1].split(/หาก|เมื่อ|และ|บนแผนที่/).pop() ?? m[1], 24).replace(/ตั้ง$/, '');
    const relativeTo = m[3] ? clip(m[3].split(/และ|เมื่อ|หาก/)[0], 24) : undefined;
    if (label.length >= 2) points.push({ label, direction: m[2], ...(relativeTo ? { relativeTo } : {}) });
  }

  if (directionMentioned || points.length > 0) {
    const facing = q.match(new RegExp(`หันหน้า(?:ไป)?ทาง(${DIRECTIONS.join('|')})`))?.[1]
      ?? (has(q, /หันหน้าเข้าหาดวงอาทิตย์ขึ้น|ชมพระอาทิตย์ขึ้น/) ? 'ทิศตะวันออก' : undefined);
    const rotation = q.match(/หมุนตัว(ตามเข็มนาฬิกา|ทวนเข็มนาฬิกา)[^0-9]{0,16}?(\d+)\s*องศา/);
    const azimuth = q.match(/มุมทิศ\s*(\d+)\s*องศา/);
    return make('map_timeline', 'must', {
      kind: 'compass',
      title: 'แผนภาพเข็มทิศและทิศหลัก',
      directions: ['ทิศเหนือ', 'ทิศตะวันออก', 'ทิศใต้', 'ทิศตะวันตก'],
      ...(points.length ? { points: points.slice(0, 6) } : {}),
      ...(facing ? { givenFacing: facing } : {}),
      ...(rotation ? { rotation: { sense: rotation[1], degrees: Number(rotation[2]) } } : {}),
      ...(azimuth ? { azimuthDegrees: Number(azimuth[1]) } : {}),
      notToScale: true,
      note: 'แสดงเฉพาะทิศและตำแหน่งที่โจทย์ระบุ ไม่แสดงทิศที่เป็นคำตอบ',
      altText: `แผนภาพเข็มทิศแสดงทิศหลักสี่ทิศ${facing ? ` โดยโจทย์กำหนดว่าเริ่มต้นหันหน้าไปทาง${facing}` : ''}${points.length ? ` ตำแหน่งที่โจทย์ระบุคือ ${points.map((p) => `${p.label}อยู่${p.direction}`).join(' ')}` : ''}`,
    });
  }

  // Map legend / colours: swatches with unknown meanings.
  const colours = [...q.matchAll(/สี(เขียวเข้ม|เขียวอ่อน|เขียว|น้ำตาลเข้ม|น้ำตาล|เหลือง|ฟ้า|น้ำเงิน)/g)].map((m) => `สี${m[1]}`);
  if (colours.length >= 1 && has(q, /แผนที่/)) {
    const legend = [...new Set(colours)].slice(0, 5).map((colour) => ({ colour, meaning: '?' }));
    return make('map_timeline', 'must', {
      kind: 'map',
      title: 'แผนภาพสัญลักษณ์สีบนแผนที่ตามโจทย์',
      legend,
      notToScale: true,
      note: 'แสดงเฉพาะสีที่โจทย์กล่าวถึง ความหมายของสีเป็นส่วนที่ต้องพิจารณา',
      altText: `แผนภาพแผนที่แสดงแถบสี ${legend.map((l) => l.colour).join(' ')} โดยไม่ระบุความหมายของแต่ละสี`,
    });
  }
  if (has(q, /เส้นชั้นความสูง/)) {
    const spacing = has(q, /ชิดกันมาก|ชิดกัน/) ? 'เส้นชั้นความสูงอยู่ชิดกัน' : has(q, /ห่างกันมาก|ห่างกัน/) ? 'เส้นชั้นความสูงอยู่ห่างกัน' : 'เส้นชั้นความสูง';
    return make('map_timeline', 'helpful', {
      kind: 'map',
      title: 'แผนภาพเส้นชั้นความสูงบนแผนที่ภูมิประเทศ',
      contour: { spacing, meaning: '?' },
      notToScale: true,
      note: 'แสดงเฉพาะลักษณะเส้นที่โจทย์ระบุ ไม่ระบุความหมายที่เป็นคำตอบ',
      altText: `แผนภาพแผนที่ภูมิประเทศแสดง${spacing} โดยไม่ระบุลักษณะภูมิประเทศที่เป็นคำตอบ`,
    });
  }
  if (has(q, /องค์ประกอบ.*แผนที่|ส่วนประกอบของแผนที่|คำอธิบายสัญลักษณ์|สัญลักษณ์.*แผนที่/)) {
    return make('map_timeline', 'helpful', {
      kind: 'map',
      title: 'แผนภาพองค์ประกอบของแผนที่',
      elements: ['ชื่อแผนที่', 'ทิศ', 'มาตราส่วน', 'คำอธิบายสัญลักษณ์'],
      notToScale: true,
      altText: 'แผนภาพองค์ประกอบพื้นฐานของแผนที่ ได้แก่ ชื่อแผนที่ ทิศ มาตราส่วน และคำอธิบายสัญลักษณ์',
    });
  }
  if (has(q, /พิกัดภูมิศาสตร์|เส้นละติจูด|เส้นลองจิจูด|ละติจูด\s*\d|ลองจิจูด\s*\d|เส้นศูนย์สูตร/)) {
    const lat = q.match(/ละติจูด\s*(\d+(?:\.\d+)?)\s*องศา(เหนือ|ใต้)/);
    const lon = q.match(/ลองจิจูด\s*(\d+(?:\.\d+)?)\s*องศา(ตะวันออก|ตะวันตก)/);
    return make('map_timeline', 'helpful', {
      kind: 'map',
      title: 'แผนภาพเส้นละติจูดและลองจิจูด',
      grid: { latitude: 'เส้นละติจูด (แนวนอน)', longitude: 'เส้นลองจิจูด (แนวตั้ง)' },
      ...(lat || lon ? { coordinates: { ...(lat ? { latitude: `${lat[1]} องศา${lat[2]}` } : {}), ...(lon ? { longitude: `${lon[1]} องศา${lon[2]}` } : {}) } } : {}),
      notToScale: true,
      note: 'ภาพเชิงหลักการ ไม่ระบุพิกัดที่เป็นคำตอบ',
      altText: 'แผนภาพเชิงหลักการของเส้นละติจูดในแนวนอนและเส้นลองจิจูดในแนวตั้งบนแผนที่โลก',
    });
  }
  return null;
}

/* ------------------------------------------------------------------ timeline */

const ERA_KEYWORDS = ['สุโขทัย', 'อยุธยา', 'ธนบุรี', 'รัตนโกสินทร์', 'ลายสือไทย', 'เสียกรุง', 'สถาปนา', 'กอบกู้เอกราช', 'สนธิสัญญา', 'เลิกทาส', 'เปลี่ยนแปลงการปกครอง', 'รัฐธรรมนูญฉบับแรก', 'สงครามโลก'];

function inferTimeline(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const years = [...q.matchAll(/(พ\.ศ\.|ค\.ศ\.)\s*(\d{3,4})/g)].map((m) => ({
    era: m[1],
    year: Number(m[2]),
    idx: m.index ?? 0,
  }));
  const eras = ERA_KEYWORDS.filter((e) => q.includes(e));

  if (years.length >= 2) {
    const events = years.slice(0, 6).map((y) => {
      const window = q.slice(Math.max(0, y.idx - 70), y.idx + 70);
      const label = ERA_KEYWORDS.find((e) => window.includes(e)) ?? 'เหตุการณ์ตามโจทย์';
      return { year: `${y.era} ${y.year}`, label, sortKey: y.era === 'พ.ศ.' ? y.year - 543 : y.year };
    }).sort((a, b) => a.sortKey - b.sortKey)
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
    const label = ERA_KEYWORDS
      .map((e) => ({ e, dist: Math.abs(q.indexOf(e) - y.idx) }))
      .filter((x) => q.includes(x.e))
      .sort((a, b) => a.dist - b.dist)[0]?.e ?? 'เหตุการณ์ตามโจทย์';
    const conversion = has(q, /แปลงเป็น|ตรงกับปี|เป็นปีพุทธศักราช|เป็นปีคริสต์ศักราช/);
    return make('map_timeline', conversion ? 'helpful' : 'must', {
      kind: 'timeline',
      title: 'เส้นเวลาจากปีที่โจทย์ระบุ',
      events: [{ year: `${y.era} ${y.year}`, label }],
      ...(conversion ? { convertedYear: '?' } : {}),
      note: conversion ? 'แสดงเฉพาะปีที่โจทย์ให้ ปีที่แปลงแล้วเป็นค่าที่ต้องคำนวณ' : 'แสดงเฉพาะปีที่ปรากฏในโจทย์',
      altText: `เส้นเวลาแสดงจุดปี ${y.era} ${y.year} ${label}${conversion ? ' โดยไม่แสดงปีที่แปลงแล้ว' : ''}`,
    });
  }
  // Era-only history stems: helpful schematic, but never when order is assessed.
  if (c.subject === 'social' && eras.length >= 2 && has(c.topic + c.subtopic, /ประวัติศาสตร์/) && !asksOrder(q) && !has(q, /ยุคใด|สมัยใด|อาณาจักรใด/)) {
    const events = eras.slice(0, 4).map((e) => ({ year: '', label: e }));
    return make('map_timeline', 'helpful', {
      kind: 'timeline',
      title: 'แผนภาพสมัยทางประวัติศาสตร์ที่โจทย์กล่าวถึง',
      events,
      unordered: true,
      notToScale: true,
      note: 'แสดงเฉพาะชื่อสมัยที่โจทย์กล่าวถึงโดยไม่เรียงลำดับก่อนหลัง',
      altText: `แผนภาพแสดงชื่อสมัยทางประวัติศาสตร์ที่โจทย์กล่าวถึง ได้แก่ ${eras.slice(0, 4).join(' ')} โดยไม่เรียงลำดับก่อนหลัง`,
    });
  }
  return null;
}

/* ------------------------------------------------- helpful generic schematics */

function inferEcosystem(c: Ctx): InferredIllustration | null {
  const q = c.q;
  const eco = has(q, /ระบบนิเวศ|ความสัมพันธ์ของสิ่งมีชีวิต|ภาวะพึ่งพา|ภาวะอิงอาศัย|ภาวะปรสิต|ภาวะได้ประโยชน์|ผู้ย่อยสลาย|การปรับตัวของ/);
  if (!eco) return null;
  const organisms = ORGANISMS.filter((name) => q.includes(name)).slice(0, 5);
  const roles = ['ผู้ผลิต', 'ผู้บริโภค', 'ผู้ย่อยสลาย'].filter((r) => q.includes(r));
  const boxes = organisms.length >= 2 ? organisms : roles.length >= 2 ? roles : null;
  if (!boxes) return null;
  return make('science_experiment', 'helpful', {
    kind: 'ecosystem',
    title: 'แผนภาพความสัมพันธ์ในระบบนิเวศตามโจทย์',
    boxes,
    relationship: '?', // type of relationship is usually the assessed point
    leftLabel: boxes[0],
    rightLabel: boxes[boxes.length - 1],
    leftDetail: 'สิ่งมีชีวิตที่โจทย์กล่าวถึง',
    rightDetail: 'พิจารณาความสัมพันธ์ตามโจทย์',
    notToScale: true,
    note: 'แสดงเฉพาะสิ่งมีชีวิตที่โจทย์กล่าวถึง ไม่ระบุชนิดความสัมพันธ์',
    altText: `แผนภาพระบบนิเวศแสดง ${boxes.join(' ')} โดยไม่ระบุชนิดความสัมพันธ์ที่เป็นคำตอบ`,
  });
}

const MATERIALS = ['ทองแดง', 'อะลูมิเนียม', 'เหล็ก', 'ไม้', 'พลาสติก', 'ยาง', 'แก้ว', 'กระดาษ', 'ผ้า', 'เซรามิก', 'โฟม', 'แกรไฟต์', 'ดินน้ำมัน', 'ฟองน้ำ'];

function inferMaterials(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (!has(q, /วัสดุ|ตัวนำความร้อน|ฉนวนความร้อน|นำไฟฟ้า|สมบัติทางกายภาพ/)) return null;
  const found = MATERIALS.filter((m) => q.includes(m)).slice(0, 6);
  if (found.length < 2) return null;
  return make('chart_table', 'helpful', {
    kind: 'table',
    title: 'ตารางวัสดุที่โจทย์กล่าวถึง',
    headers: ['วัสดุ', 'สมบัติที่ต้องพิจารณา'],
    rows: found.map((m) => [m, '?']),
    note: 'แสดงเฉพาะชื่อวัสดุในโจทย์ ไม่ระบุสมบัติที่เป็นคำตอบ',
    altText: `ตารางแสดงวัสดุที่โจทย์กล่าวถึง ได้แก่ ${found.join(' ')} โดยช่องสมบัติเป็นเครื่องหมายคำถาม`,
  });
}

function inferWeather(c: Ctx): InferredIllustration | null {
  const q = c.q;
  if (!has(q, /ลมฟ้าอากาศ|เมฆ|หมอก|พายุ|ความชื้นสัมพัทธ์|ลมมรสุม|หยาดน้ำฟ้า/)) return null;
  if (has(q, /วัฏจักรน้ำ/)) return null;
  const elements = ['ดวงอาทิตย์', 'เมฆ', 'หมอก', 'ฝน', 'ลม', 'พื้นดิน', 'แหล่งน้ำ'].filter((e) => q.includes(e)).slice(0, 5);
  if (elements.length < 2) return null;
  const compare = has(q, /แตกต่าง|ต่างกันอย่างไร|เปรียบเทียบ/);
  return make('science_experiment', 'helpful', {
    kind: 'weather',
    title: 'แผนภาพปรากฏการณ์ลมฟ้าอากาศตามโจทย์',
    elements,
    // Cloud-vs-fog style comparisons: positions are the answer, keep unknown.
    ...(compare ? { positions: '?' } : {}),
    leftLabel: elements[0],
    rightLabel: elements[elements.length - 1],
    leftDetail: 'องค์ประกอบที่โจทย์กล่าวถึง',
    rightDetail: 'พิจารณาปรากฏการณ์ตามโจทย์',
    notToScale: true,
    note: 'ภาพเชิงแผนภาพ แสดงเฉพาะองค์ประกอบที่โจทย์กล่าวถึง',
    altText: `แผนภาพลมฟ้าอากาศแสดง ${elements.join(' ')} เป็นภาพเชิงแผนภาพไม่ตามมาตรส่วน`,
  });
}

const REGIONS = ['ภาคตะวันออกเฉียงเหนือ', 'ภาคเหนือ', 'ภาคกลาง', 'ภาคตะวันออก', 'ภาคตะวันตก', 'ภาคใต้', 'ภาคอีสาน'];

function inferGeographyRegion(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  const region = REGIONS
    .map((r) => ({ r, idx: q.indexOf(r) }))
    .filter((x) => x.idx >= 0)
    .sort((a, b) => a.idx - b.idx || b.r.length - a.r.length)[0]?.r;
  if (!region) return null;
  // Asking which region: a labelled region schematic would point at the answer.
  if (has(q, /ภูมิภาคใด|ภาคใด|อยู่ในภาค/)) return null;
  if (!has(q, /ภูมิประเทศ|แม่น้ำ|ภูเขา|ชายฝั่ง|ทะเล|ภูมิอากาศ|อาชีพ|ที่ราบ|ทิวเขา|อ่าว/)) return null;
  const features = ['ทิวเขา', 'ภูเขา', 'แม่น้ำ', 'ที่ราบ', 'ชายฝั่งทะเล', 'อ่าว', 'ทะเล', 'ป่าชายเลน'].filter((f) => q.includes(f)).slice(0, 5);
  return make('map_timeline', 'helpful', {
    kind: 'map',
    title: `แผนภาพเชิงหลักการของ${region}`,
    region,
    ...(features.length ? { features } : {}),
    notToScale: true,
    note: 'ภาพเชิงแผนภาพ ไม่ใช่แผนที่จริงและไม่ตามมาตรส่วน',
    altText: `แผนภาพเชิงหลักการของ${region}${features.length ? ` แสดงลักษณะที่โจทย์กล่าวถึง ได้แก่ ${features.join(' ')}` : ''} ไม่ใช่แผนที่จริง`,
  });
}

function inferCivics(c: Ctx): InferredIllustration | null {
  if (c.subject !== 'social') return null;
  const q = c.q;
  const powers = has(q, /อำนาจนิติบัญญัติ|อำนาจบริหาร|อำนาจตุลาการ|นิติบัญญัติ|ตุลาการ/);
  const localGov = ['องค์การบริหารส่วนจังหวัด', 'องค์การบริหารส่วนตำบล', 'เทศบาล', 'กรุงเทพมหานคร', 'เมืองพัทยา'].filter((x) => q.includes(x));
  const structure = has(q, /รัฐสภา|ศาลยุติธรรม|การปกครองส่วนท้องถิ่น|องค์กรปกครองส่วนท้องถิ่น|โครงสร้างการปกครอง|ระบอบประชาธิปไตย/);
  if (!powers && localGov.length < 2 && !structure) return null;
  if (has(q, /โพสต์|เสรีภาพ|ละเมิดสิทธิ|สิทธิเด็ก|หน้าที่ของนักเรียน/) && !powers) return null;

  // Generic labelled boxes only: powers are named, institutions are not mapped
  // to them, so "which body holds legislative power" is not answered.
  const boxes = powers
    ? ['อำนาจนิติบัญญัติ', 'อำนาจบริหาร', 'อำนาจตุลาการ']
    : localGov.length >= 2
      ? localGov.slice(0, 4)
      : ['ประชาชน', 'ผู้แทนที่มาจากการเลือกตั้ง', 'หน่วยงานของรัฐ'];
  return make('chart_table', 'helpful', {
    kind: 'structure',
    title: 'แผนภาพโครงสร้างการปกครองเชิงหลักการ',
    boxes,
    headers: ['องค์ประกอบ'],
    rows: boxes.map((b) => [b]),
    notToScale: true,
    note: 'แสดงเฉพาะชื่อองค์ประกอบเชิงหลักการ ไม่ระบุหน่วยงานที่เป็นคำตอบ',
    altText: `แผนภาพโครงสร้างการปกครองแสดงองค์ประกอบ ${boxes.join(' ')} โดยไม่ระบุว่าหน่วยงานใดทำหน้าที่ใด`,
  });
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

  // Priority: most specific / data-bearing diagrams first.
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
    inferChartTable, // may return BLOCKED for missing table/chart data
    inferHumanBody,
    inferExperiment,
    inferMapCompass,
    inferTimeline,
    inferEcosystem,
    inferMaterials,
    inferWeather,
    inferGeographyRegion,
    inferCivics,
  ];

  for (const rule of rules) {
    const result = rule(c);
    if (!result) continue;
    if (result.data.blocked) return null; // referenced data absent from stem
    return result;
  }
  return null;
}
