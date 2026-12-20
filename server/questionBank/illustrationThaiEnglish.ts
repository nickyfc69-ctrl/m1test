/**
 * Illustration inference for Thai + English questions (700 + 700).
 *
 * Pure, stem-only inference: this module NEVER receives correctIndex or the
 * explanation, and `choices` is used only as a leakage guard for generated
 * (helpful) content. It returns null whenever a safe, faithful illustration
 * cannot be derived from the question text itself — in particular it never
 * invents a passage / notice / chart that the stem merely references
 * (those live in the stored illustration_data, not in the stem).
 *
 * Categories:
 *  - 'must':    the stem embeds material the student must read as a
 *               structured artefact — reading passage, sign / notice /
 *               label / invitation, menu / price list, timetable / table,
 *               dialogue scene, or given directions. The card/table is a
 *               faithful re-presentation of stem text only: no highlighting,
 *               no added translation, no filled-in blank.
 *  - 'helpful': optional support that cannot reveal the answer — a generic
 *               vocabulary scene (keyword context, target concept removed),
 *               Thai verse / proverb structure, or an unlabelled sentence
 *               diagram (tokens only, no role labels, no highlight).
 *
 * Renderer contract (src/components/QuestionIllustration.tsx):
 *  - thai_reading : { title, passage, note }
 *  - english_scene: { title, lines[], footer }
 *  - chart_table  : { title, headers[], rows[][] } or { title, bars[] }
 *  - map_timeline : { title, events[{year,label}] } (max 4 rendered)
 * Extra fields (variant, scene, elements, steps, tokens, altText, …) are
 * additive metadata for a richer renderer; the fields above always suffice
 * to render something correct today.
 *
 * Known integration caveat: academicQcValidator currently allows only
 * english_scene/chart_table for English and thai_reading/chart_table for
 * Thai, so map_timeline directions for English need that registry extended
 * before these results are persisted for English questions.
 */

export type ThaiEnglishIllustrationType =
  | 'thai_reading'
  | 'english_scene'
  | 'chart_table'
  | 'map_timeline';

export interface ThaiEnglishIllustrationInput {
  id: string;
  subject: string;
  topic: string;
  subtopic: string;
  question: string;
  choices: string[];
}

export interface ThaiEnglishIllustration {
  type: ThaiEnglishIllustrationType;
  data: Record<string, unknown>;
  category: 'must' | 'helpful';
}

/* ============================== small helpers ============================== */

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const hasThai = (s: string): boolean => /[฀-๿]/.test(s);

/** Double-quoted blocks (“…” or "…"), longest first. Single quotes are
 *  ignored on purpose: English apostrophes make them unreliable. */
function quotedBlocks(text: string): string[] {
  const out: string[] = [];
  const re = /[“"]([^“”"]{4,})[”"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push(clean(m[1]));
  return out.sort((a, b) => b.length - a.length);
}

/** Split prose into display lines (sentences), capped for card rendering. */
function toLines(text: string, maxLines = 8): string[] {
  const byNewline = text
    .split(/\n+/)
    .map(clean)
    .filter(Boolean);
  const source = (byNewline.length > 1 ? byNewline : [clean(text)]).flatMap((c) =>
    c.split('|').map(clean).filter(Boolean)
  );
  const lines: string[] = [];
  for (const chunk of source) {
    const protectedChunk = chunk.replace(/\b([ap])\.m\./gi, '$1\u0001m\u0001');
    const sentences = (protectedChunk.match(/[^.!?。]+[.!?。]+["”']?|[^.!?。]+$/g) ?? [protectedChunk]).map(
      (x) => x.replace(/\u0001/g, '.')
    );
    for (const s of sentences) {
      const line = clean(s);
      if (line) lines.push(line);
    }
  }
  return lines.slice(0, maxLines);
}

interface Meta {
  variant: string;
  title: string;
  altTh: string;
  altEn: string;
}

function baseData(meta: Meta): Record<string, unknown> {
  return {
    variant: meta.variant,
    title: meta.title,
    altText: meta.altTh,
    altTextEn: meta.altEn,
    caption: meta.altTh,
    source: 'question_stem',
  };
}

/**
 * The word/phrase whose meaning is being asked, if any. Generated content
 * must neither translate nor depict it. Returns normalized text or ''.
 */
function targetPhrase(q: ThaiEnglishIllustrationInput): string {
  const text = q.question;
  const meaningAsk =
    /what does .{0,40}mean|closest in meaning|most closely mean|synonym|antonym|opposite (?:of|meaning)|meaning of|หมายความว่า|มีความหมาย|ความหมายใกล้เคียง|คำที่มีความหมาย|ไวพจน์/i.test(
      text + ' ' + q.topic + ' ' + q.subtopic
    );
  if (!meaningAsk) return '';
  const quoted = quotedBlocks(text).filter((b) => b.length <= 40);
  // Prefer a short quoted phrase that is not a whole example sentence.
  const candidate = quoted.find((b) => b.split(/\s+/).length <= 5);
  return candidate ? norm(candidate) : '';
}

/** True if generated text leaks a full choice or the target phrase. */
function leaksGenerated(
  generated: string,
  q: ThaiEnglishIllustrationInput,
  target: string
): boolean {
  const g = ` ${norm(generated)} `;
  if (target && target.length >= 3 && g.includes(` ${target} `)) return true;
  for (const choice of q.choices ?? []) {
    const c = norm(choice ?? '');
    // Short choices (a word or two) are exactly what a scene must not print.
    if (c.length >= 3 && c.split(' ').length <= 4 && g.includes(` ${c} `)) return true;
  }
  return false;
}

/* ============================ table / list parsing ============================ */

interface ParsedTable {
  title: string;
  headers: string[];
  rows: string[][];
  variant: string;
}

function tableKind(text: string): { variant: string; headers: [string, string] } {
  const t = text.toLowerCase();
  if (/menu|price|baht|ราคา|เมนู|บาท/.test(t))
    return { variant: 'price_list', headers: hasThai(text) ? ['รายการ', 'ราคา'] : ['Item', 'Price'] };
  if (/schedule|timetable|ตาราง|กำหนดการ|เวลา/.test(t))
    return { variant: 'timetable', headers: hasThai(text) ? ['รายการ', 'เวลา'] : ['Item', 'Time'] };
  return { variant: 'table', headers: hasThai(text) ? ['รายการ', 'รายละเอียด'] : ['Item', 'Detail'] };
}

function leadTitle(text: string, fallback: string): string {
  const firstLine = (text.split(/\n/)[0] ?? '').split(/[:：]/)[0] ?? '';
  const lead = clean(firstLine.replace(/[:：]\s*$/, ''));
  // A lead-in such as "Read the school canteen menu" is stem text: safe.
  if (lead.length >= 4 && lead.length <= 70 && !/[?？]/.test(lead)) {
    return lead.replace(/^read (the|this)\s+/i, '').replace(/^อ่าน/, '').trim() || fallback;
  }
  return fallback;
}

/** Pipe-separated key:value segments, e.g. a menu or bus timetable. */
function parsePipeTable(q: ThaiEnglishIllustrationInput): ParsedTable | null {
  const text = q.question;
  if (!text.includes('|')) return null;
  const segments = text.split('|').filter((seg) => clean(seg));
  const rows: string[][] = [];
  for (const rawSeg of segments) {
    // Strip lead-in / trailing question glued to the first/last segment:
    // keep only the line that carries the key:value pair.
    const lines = rawSeg.split(/\n/).map(clean).filter(Boolean);
    const kvLines = lines.filter((l) => /[:：]\s*\S/.test(l) && !/\?/.test(l));
    const seg = (kvLines[kvLines.length - 1] ?? lines[0] ?? '')
      .replace(/[“”"]/g, '');
    const kv = seg.match(/^([^:：?]{1,40}?)\s*[:：]\s*([^?]{1,60})$/);
    if (kv && !/^(read|อ่าน)\b/i.test(kv[1])) rows.push([clean(kv[1]), clean(kv[2])]);
  }
  if (rows.length < 2) return null;
  const kind = tableKind(text + ' ' + q.topic + ' ' + q.subtopic);
  // "Bus 1: 15:30" style: first column is the item, second is the time.
  const headers =
    kind.variant === 'timetable' && rows.every((r) => /^\d{1,2}[:.]\d{2}/.test(r[1]))
      ? [rows[0][0].replace(/\s*\d+$/, '') || kind.headers[0], 'Time']
      : kind.headers;
  return {
    title: leadTitle(text, kind.variant === 'price_list' ? 'Price List' : 'Schedule'),
    headers,
    rows: rows.slice(0, 10),
    variant: kind.variant,
  };
}

/** Newline / semicolon key:value list with at least three entries. */
function parseKeyValueList(q: ThaiEnglishIllustrationInput): ParsedTable | null {
  const lines = q.question
    .split(/\n|;/)
    .map(clean)
    .filter(Boolean);
  const rows: string[][] = [];
  for (const line of lines) {
    const kv = line.match(/^[-•*]?\s*([^:：?]{2,40}?)\s*[:：]\s*([^?]{1,70})$/);
    if (kv && !/^(read|อ่าน|ข้อใด|which|what|how)/i.test(kv[1])) {
      rows.push([clean(kv[1]), clean(kv[2].replace(/[“”"]/g, ''))]);
    }
  }
  if (rows.length < 3) return null;
  const kind = tableKind(q.question + ' ' + q.topic);
  return { title: leadTitle(q.question, 'ตารางข้อมูล'), headers: kind.headers, rows: rows.slice(0, 10), variant: kind.variant };
}

/** Inline time pairs: "08:30 Math, 09:30 English, 10:30 Science …". */
function parseTimePairs(q: ThaiEnglishIllustrationInput): ParsedTable | null {
  const re = /(\d{1,2}[:.]\d{2}(?:\s*[ap]\.?m\.?)?)\s*[-–—]?\s*([A-Za-z฀-๿][A-Za-z฀-๿ ]{1,28}?)(?=,|;|\band\b|\bthen\b|$|\?)/gi;
  const rows: string[][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    const label = clean(m[2]);
    if (label && !/^(am|pm)$/i.test(label)) rows.push([clean(m[1]), label]);
  }
  if (rows.length < 3) return null;
  return {
    title: leadTitle(q.question, 'Timetable / ตารางเวลา'),
    headers: hasThai(q.question) ? ['เวลา', 'รายการ'] : ['Time', 'Activity'],
    rows: rows.slice(0, 10),
    variant: 'timetable',
  };
}

/** Inline price pairs: "Cheese Sandwich 45 baht, Chicken Wrap 55 baht, …". */
function parsePricePairs(q: ThaiEnglishIllustrationInput): ParsedTable | null {
  if (!/menu|price|baht|เมนู|ราคา|บาท/i.test(q.question + ' ' + q.topic)) return null;
  const re = /([A-Z][A-Za-z ]{2,30}?|[฀-๿ ]{3,30}?)\s+(\d+(?:\.\d+)?)\s*(baht|บาท)/g;
  const rows: string[][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    const item = clean(m[1]).replace(/^.*[:：]\s*/, '');
    if (item.length >= 3) rows.push([item, `${m[2]} ${m[3]}`]);
  }
  if (rows.length < 3) return null;
  return {
    title: leadTitle(q.question, 'Menu / เมนู'),
    headers: hasThai(q.question) ? ['รายการ', 'ราคา'] : ['Item', 'Price'],
    rows: rows.slice(0, 10),
    variant: 'price_list',
  };
}

/** Shuttle schedule sentences: "Bus A leaves X at 07:00 and arrives at Y at 07:25." */
function parseBusSchedule(q: ThaiEnglishIllustrationInput): ParsedTable | null {
  const re =
    /\b(Bus [A-Z0-9]+)\s+leaves\s+(?:(.+?)\s+)?at\s+(\d{1,2}[:.]\d{2})\s+and arrives\s+(?:at\s+(?!\d{1,2}[:.]\d{2})(.+?)\s+)?at\s+(\d{1,2}[:.]\d{2})/gi;
  const rows: string[][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    rows.push([
      clean(m[1]),
      clean(`${m[2] ?? ''} ${m[3]}`),
      clean(`${m[4] ?? ''} ${m[5]}`),
    ]);
  }
  if (rows.length < 2) return null;
  return {
    title: leadTitle(q.question, 'Bus Schedule / ตารางรถ'),
    headers: ['Bus', 'Leaves', 'Arrives'],
    rows: rows.slice(0, 10),
    variant: 'timetable',
  };
}

/** Numeric pairs for a bar chart, only when the stem really carries data. */
function parseNumericBars(
  q: ThaiEnglishIllustrationInput
): { title: string; bars: Array<{ label: string; value: number }> } | null {
  if (!/chart|graph|table|survey|temperature|weather|แผนภูมิ|ตาราง|สำรวจ|อุณหภูมิ/i.test(q.topic + ' ' + q.subtopic + ' ' + q.question))
    return null;
  const re = /([A-Z][A-Za-z ]{1,24}?|[฀-๿]{2,20})\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:°c|degrees|students|people|%|คน|องศา)?(?=[,;|.]|$|\?|\band\b)/gi;
  const bars: Array<{ label: string; value: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    const label = clean(m[1]).replace(/^(in|at|the)\s+/i, '');
    const value = Number(m[2]);
    if (label.length >= 2 && Number.isFinite(value) && !/^(grade|class|bus|train|room)$/i.test(label)) {
      bars.push({ label, value });
    }
  }
  const unique = bars.filter((b, i) => bars.findIndex((x) => x.label === b.label) === i);
  if (unique.length < 3 || unique.length > 8) return null;
  return { title: leadTitle(q.question, 'Chart / แผนภูมิ'), bars: unique };
}

/* ================================ dialogue ================================ */

interface Turn {
  speaker: string;
  text: string;
}

function parseDialogue(text: string): Turn[] {
  const re = /(?:^|\n|\s)([A-Z][a-z]{1,14}|[A-Z])\s*:\s*/g;
  const marks: Array<{ speaker: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    // Avoid clock times / labels such as "Title:" inside a reading card.
    if (/^(title|date|time|place|open|closed|note|read|situation)$/i.test(m[1])) continue;
    marks.push({ speaker: m[1], start: m.index, contentStart: m.index + m[0].length });
  }
  if (marks.length < 2) return [];
  const turns: Turn[] = [];
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : text.length;
    const body = clean(text.slice(marks[i].contentStart, end).replace(/[“”"]/g, ''));
    if (body) turns.push({ speaker: marks[i].speaker, text: body });
  }
  return turns.length >= 2 ? turns.slice(0, 6) : [];
}

/* ================================ directions ================================ */

const ROUTE_VERB_RE =
  /\bgo straight\b|\bturn (?:left|right)\b|\bwalk (?:straight|two|three|\d)|\btake the (?:first|second|third)\b|\bcross the\b|เดินตรง|เลี้ยว(?:ซ้าย|ขวา)/i;
const ROUTE_PLACE_RE =
  /\bon your (?:left|right)\b|\bnext to the\b|\bopposite the\b|\bat the corner\b|อยู่ข้าง|ตรงข้ามกับ/i;

function routeSteps(turns: Turn[], text: string): string[] {
  const pool = turns.length ? turns.map((t) => t.text) : toLines(text, 6);
  const steps: string[] = [];
  for (const chunk of pool) {
    for (const sentence of toLines(chunk, 4)) {
      // A blank is the missing answer: never present it as a route step.
      if (/_{2,}/.test(sentence)) continue;
      // Place relations only count inside a dialogue answer, never from a
      // comprehension question sentence ("difference between the …").
      if (ROUTE_VERB_RE.test(sentence) || (turns.length > 0 && ROUTE_PLACE_RE.test(sentence))) {
        steps.push(sentence);
      }
    }
  }
  return steps.slice(0, 4);
}

/* ============================ generic scene data ============================ */

interface SceneElement {
  label: string;
  icon: string;
  concepts: string[];
}
interface Scene {
  key: string;
  title: string;
  keywords: RegExp;
  emoji: string[];
  emojiConcepts: string[][];
  elements: SceneElement[];
}

const el = (label: string, icon: string, concepts: string[]): SceneElement => ({ label, icon, concepts });

const SCENES: Scene[] = [
  {
    key: 'school', title: 'At School / ที่โรงเรียน',
    keywords: /\b(school|classroom|teacher|student|lesson|homework|exam|library|book|pencil|desk)\b/i,
    emoji: ['🏫', '📚', '✏️', '🎒'], emojiConcepts: [['school'], ['book', 'library'], ['pencil'], ['bag']],
    elements: [el('school building', 'school', ['school']), el('classroom', 'classroom', ['classroom']), el('books', 'book', ['book', 'library']), el('teacher and students', 'people', ['teacher', 'student'])],
  },
  {
    key: 'market', title: 'At the Market / ที่ตลาด',
    keywords: /\b(market|shop|store|buy|sell|price|baht|fruit|vegetable|stall)\b/i,
    emoji: ['🧺', '🍎', '🥕', '🛍️'], emojiConcepts: [['basket', 'market'], ['apple', 'fruit'], ['carrot', 'vegetable'], ['shop', 'bag']],
    elements: [el('market stalls', 'stall', ['market', 'stall']), el('fruit', 'fruit', ['fruit', 'apple']), el('vegetables', 'vegetable', ['vegetable', 'carrot']), el('shopping basket', 'basket', ['basket', 'shop'])],
  },
  {
    key: 'restaurant', title: 'At a Restaurant / ที่ร้านอาหาร',
    keywords: /\b(restaurant|menu|order|waiter|food|hungry|breakfast|lunch|dinner|noodle|rice|soup)\b/i,
    emoji: ['🍽️', '🍜', '🥤', '🪑'], emojiConcepts: [['plate', 'food'], ['noodle', 'soup'], ['drink', 'juice'], ['chair', 'table']],
    elements: [el('dining table', 'table', ['table', 'chair']), el('menu board', 'menu', ['menu']), el('bowls of food', 'food', ['food', 'noodle', 'soup', 'rice']), el('drinks', 'drink', ['drink', 'juice'])],
  },
  {
    key: 'weather', title: 'Weather / สภาพอากาศ',
    keywords: /\b(weather|rain|rainy|sunny|cloud|cloudy|wind|storm|hot|cold|umbrella|forecast)\b/i,
    emoji: ['☀️', '☁️', '🌧️', '🌡️'], emojiConcepts: [['sun', 'sunny', 'hot'], ['cloud', 'cloudy'], ['rain', 'rainy', 'storm'], ['temperature']],
    elements: [el('sun', 'sun', ['sun', 'sunny']), el('clouds', 'cloud', ['cloud', 'cloudy']), el('rain', 'rain', ['rain', 'rainy', 'storm']), el('thermometer', 'thermometer', ['temperature', 'hot', 'cold'])],
  },
  {
    key: 'animals', title: 'Animals / สัตว์',
    keywords: /\b(animal|zoo|dog|cat|elephant|monkey|bird|fish|farm|pet|horse|rabbit)\b/i,
    emoji: ['🐘', '🐒', '🦜', '🐠'], emojiConcepts: [['elephant'], ['monkey'], ['bird', 'parrot'], ['fish']],
    elements: [el('elephant', 'elephant', ['elephant']), el('monkey', 'monkey', ['monkey']), el('bird', 'bird', ['bird']), el('fish', 'fish', ['fish'])],
  },
  {
    key: 'hospital', title: 'At the Hospital / ที่โรงพยาบาล',
    keywords: /\b(hospital|doctor|nurse|sick|ill|medicine|headache|fever|patient|clinic)\b/i,
    emoji: ['🏥', '🩺', '💊', '🛏️'], emojiConcepts: [['hospital'], ['doctor'], ['medicine'], ['bed']],
    elements: [el('hospital building', 'hospital', ['hospital', 'clinic']), el('doctor', 'doctor', ['doctor', 'nurse']), el('medicine', 'medicine', ['medicine']), el('patient bed', 'bed', ['bed', 'patient'])],
  },
  {
    key: 'travel', title: 'Travel / การเดินทาง',
    keywords: /\b(airport|train|bus|station|ticket|travel|trip|flight|boat|bicycle|car)\b/i,
    emoji: ['✈️', '🚆', '🚌', '🎫'], emojiConcepts: [['plane', 'airport', 'flight'], ['train'], ['bus'], ['ticket']],
    elements: [el('airplane', 'plane', ['plane', 'airport', 'flight']), el('train', 'train', ['train', 'station']), el('bus', 'bus', ['bus']), el('ticket', 'ticket', ['ticket'])],
  },
  {
    key: 'beach', title: 'At the Beach / ที่ชายหาด',
    keywords: /\b(beach|sea|ocean|sand|swim|island|wave|boat)\b/i,
    emoji: ['🏖️', '🌊', '🐚', '⛵'], emojiConcepts: [['beach', 'sand'], ['wave', 'sea', 'ocean'], ['shell'], ['boat', 'sail']],
    elements: [el('sandy beach', 'beach', ['beach', 'sand']), el('waves', 'wave', ['wave', 'sea', 'ocean']), el('seashells', 'shell', ['shell']), el('sailboat', 'boat', ['boat'])],
  },
  {
    key: 'home', title: 'At Home / ที่บ้าน',
    keywords: /\b(home|house|family|mother|father|kitchen|bedroom|garden|room)\b/i,
    emoji: ['🏠', '🛋️', '🍳', '🌳'], emojiConcepts: [['house', 'home'], ['sofa', 'room'], ['kitchen', 'cook'], ['tree', 'garden']],
    elements: [el('house', 'house', ['house', 'home']), el('living room', 'sofa', ['room']), el('kitchen', 'kitchen', ['kitchen']), el('garden tree', 'tree', ['garden', 'tree'])],
  },
  {
    key: 'sports', title: 'Sports / กีฬา',
    keywords: /\b(sport|football|soccer|basketball|swim|run|race|ball|team|player|exercise)\b/i,
    emoji: ['⚽', '🏀', '🏃', '🏆'], emojiConcepts: [['football', 'soccer', 'ball'], ['basketball'], ['run', 'race'], ['trophy', 'win']],
    elements: [el('football', 'football', ['football', 'soccer', 'ball']), el('basketball', 'basketball', ['basketball']), el('runner', 'runner', ['run', 'race']), el('trophy', 'trophy', ['trophy'])],
  },
  {
    key: 'town', title: 'Around Town / ในเมือง',
    keywords: /\b(town|city|street|road|park|bank|post office|museum|bridge|building)\b/i,
    emoji: ['🏙️', '🌳', '🏛️', '🌉'], emojiConcepts: [['city', 'town', 'building'], ['park', 'tree'], ['museum', 'bank'], ['bridge']],
    elements: [el('city buildings', 'building', ['building', 'city', 'town']), el('park', 'park', ['park']), el('museum', 'museum', ['museum', 'bank']), el('bridge', 'bridge', ['bridge'])],
  },
  {
    key: 'nature', title: 'Nature / ธรรมชาติ',
    keywords: /\b(tree|flower|garden|forest|mountain|river|leaf|plant|nature)\b/i,
    emoji: ['🌳', '🌸', '⛰️', '🏞️'], emojiConcepts: [['tree'], ['flower'], ['mountain'], ['river']],
    elements: [el('tree', 'tree', ['tree', 'forest']), el('flowers', 'flower', ['flower', 'garden']), el('mountain', 'mountain', ['mountain']), el('river', 'river', ['river'])],
  },
  {
    key: 'clothes', title: 'Clothes / เสื้อผ้า',
    keywords: /\b(clothes|shirt|dress|shoes|hat|wear|jacket|skirt|trousers)\b/i,
    emoji: ['👕', '👗', '👟', '🧢'], emojiConcepts: [['shirt'], ['dress', 'skirt'], ['shoes'], ['hat', 'cap']],
    elements: [el('shirt', 'shirt', ['shirt', 'jacket']), el('dress', 'dress', ['dress', 'skirt']), el('shoes', 'shoes', ['shoes']), el('cap', 'cap', ['hat', 'cap'])],
  },
  {
    key: 'body', title: 'Health and Body / สุขภาพและร่างกาย',
    keywords: /\b(body|head|hand|eye|ear|tooth|teeth|healthy|exercise|sleep)\b/i,
    emoji: ['🧠', '👀', '🦷', '💪'], emojiConcepts: [['brain', 'head'], ['eye'], ['tooth', 'teeth'], ['arm', 'muscle']],
    elements: [el('head', 'head', ['head', 'brain']), el('eyes', 'eye', ['eye']), el('teeth', 'tooth', ['tooth', 'teeth']), el('arm', 'arm', ['arm', 'hand'])],
  },
];

/* ================================ main entry ================================ */

export function inferThaiEnglishIllustration(
  q: ThaiEnglishIllustrationInput
): ThaiEnglishIllustration | null {
  if (!q || (q.subject !== 'thai' && q.subject !== 'english')) return null;
  const text = clean(q.question ?? '');
  if (!text) return null;
  const isThai = q.subject === 'thai';
  const topicText = `${q.topic ?? ''} ${q.subtopic ?? ''}`;
  const target = targetPhrase(q);
  const quoted = quotedBlocks(q.question);
  const longestQuote = quoted[0] ?? '';

  /* ---- 1. Embedded table / price list / timetable / chart data (must) ---- */
  const table =
    parsePipeTable(q) ?? parseBusSchedule(q) ?? parsePricePairs(q) ?? parseKeyValueList(q) ?? parseTimePairs(q);
  if (table) {
    const meta: Meta = {
      variant: table.variant,
      title: table.title,
      altTh: `ตารางข้อมูลจากโจทย์: ${table.title}`,
      altEn: `Data table from the question: ${table.title}`,
    };
    return {
      type: 'chart_table',
      category: 'must',
      data: { ...baseData(meta), headers: table.headers, rows: table.rows },
    };
  }
  const bars = parseNumericBars(q);
  if (bars) {
    const meta: Meta = {
      variant: 'bar_chart',
      title: bars.title,
      altTh: `แผนภูมิแท่งจากข้อมูลในโจทย์: ${bars.title}`,
      altEn: `Bar chart from data in the question: ${bars.title}`,
    };
    return { type: 'chart_table', category: 'must', data: { ...baseData(meta), bars: bars.bars } };
  }

  /* ---- 2. Dialogue turns + given directions ---- */
  const turns = parseDialogue(q.question);
  const steps = routeSteps(turns, q.question);
  const asksDirections =
    /how to get|directions?|where is the|nearest|บอกทาง|ถามทาง/i.test(text + ' ' + topicText) ||
    steps.length > 0;

  if (!isThai && steps.length > 0) {
    // Route is given in the stem: show it as ordered steps. Nothing is
    // added beyond the stem, and a blank turn is never a step.
    const meta: Meta = {
      variant: 'directions',
      title: 'Directions / แผนที่เส้นทาง',
      altTh: 'แผนภาพเส้นทางตามคำบอกทางในโจทย์ เรียงตามลำดับขั้นตอน',
      altEn: 'Route diagram following the directions given in the question, in order',
    };
    return {
      type: 'map_timeline',
      category: 'must',
      data: {
        ...baseData(meta),
        steps,
        events: steps.map((s, i) => ({
          year: `Step ${i + 1}`,
          label: s.length > 42 ? `${s.slice(0, 42)}…` : s,
        })),
      },
    };
  }

  if (turns.length >= 2) {
    const lines = turns.map((t) => `${t.speaker}: ${t.text}`);
    if (isThai) {
      const meta: Meta = {
        variant: 'dialogue',
        title: 'บทสนทนา',
        altTh: 'การ์ดบทสนทนาจากโจทย์ แสดงบทพูดของผู้พูดแต่ละคน',
        altEn: 'Dialogue card from the question showing each speaker turn',
      };
      return {
        type: 'thai_reading',
        category: 'must',
        data: { ...baseData(meta), passage: lines.join('\n'), turns, note: 'พิจารณาบทสนทนาและบริบทของผู้พูด' },
      };
    }
    const meta: Meta = {
      variant: 'dialogue',
      title: 'Dialogue / บทสนทนา',
      altTh: 'การ์ดบทสนทนาภาษาอังกฤษจากโจทย์ แสดงบทพูดของผู้พูดแต่ละคน',
      altEn: 'English dialogue card from the question showing each speaker turn',
    };
    return {
      type: 'english_scene',
      category: 'must',
      data: { ...baseData(meta), lines, turns, footer: 'Read the dialogue and consider the situation.' },
    };
  }

  /* Situation stem (pragmatic dialogue without speaker turns). */
  const situation = q.question.match(/Situation:\s*([^\n]+(?:\n(?![A-Z][a-z]+:)[^\n]+)*)/i);
  if (!isThai && situation && clean(situation[1]).length >= 40) {
    const body = clean(situation[1]);
    const meta: Meta = {
      variant: 'situation',
      title: 'Situation / สถานการณ์',
      altTh: 'การ์ดสถานการณ์จากโจทย์สำหรับพิจารณาบทสนทนา',
      altEn: 'Situation card from the question for considering the dialogue',
    };
    return {
      type: 'english_scene',
      category: 'must',
      data: { ...baseData(meta), lines: toLines(body, 5), footer: 'Consider the situation before choosing a response.' },
    };
  }

  /* ---- 3. Embedded passage / sign / notice / label / verse (must) ---- */
  const readingTopic =
    /reading|passage|notice|sign|poster|label|menu|invitation|postcard|advertisement|อ่าน|จับใจความ|ตีความ|บทความ|นิทาน|ประกาศ|ฉลาก|โฆษณา|ป้าย/i.test(
      topicText
    );
  const leadZone = text.split(/[“"]/)[0].slice(0, 90);
  const artefactLead =
    /\b(notice|sign|poster|label|invitation|postcard|advertisement|announcement|recipe|ticket)\b\s*(?:at|on|in|:|from)?\s*$/i.test(leadZone.trim()) ||
    /^(?:read|look at)\b[^:]{0,60}\b(notice|sign|poster|label|invitation|postcard|advertisement|announcement|recipe|ticket)\b/i.test(leadZone) ||
    /\b(sign|notice|poster)\b[^“"]{0,70}(?:says|saying|reads|:)\s*$/i.test(leadZone.trim()) ||
    /(?:ประกาศ|ฉลาก|ข้อความโฆษณา|ป้าย|บัตรเชิญ)[^:：]{0,30}[:：]\s*$/.test(leadZone.trim()) ||
    /(?:ประกาศ|ฉลากยา|โฆษณา)[^“"]{0,20}(?:ระบุว่า|กล่าวว่า|เขียนว่า)\s*[:：]?\s*$/.test(leadZone.trim());
  const verseTopic = /กลอน|โคลง|กาพย์|ฉันท์|ร้อยกรอง|บทประพันธ์|วรรณคดี|สุภาษิต|สำนวน|คำพังเพย/.test(topicText + ' ' + text.slice(0, 60));
  const longQuote = longestQuote.length >= (isThai ? 45 : 70);
  const mediumQuote = longestQuote.length >= (isThai ? 28 : 45);

  const isClozePassage =
    /cloze|complete the paragraph/i.test(topicText + ' ' + leadZone) && longestQuote.length >= 120;
  const quoteHasBlank = /_{2,}/.test(longestQuote);
  const quoteSentences = (longestQuote.match(/[.!?。]/g) ?? []).length;
  const comprehensionAsk =
    /\b(what|which|why|how|who|where|when)\b|ใจความ|จุดประสงค์|ข้อใด|เหตุใด|อย่างไร/i.test(text);
  const errorIdAsk = /error identification|identify the (?:incorrect|wrong)/i.test(text + ' ' + topicText);
  const passageEligible =
    !errorIdAsk &&
    longestQuote &&
    (isClozePassage ||
      (artefactLead && longestQuote.length >= 8) ||
      (mediumQuote && (readingTopic || verseTopic)) ||
      (longQuote && !quoteHasBlank && quoteSentences >= 2 && comprehensionAsk));
  if (passageEligible) {
    if (isThai) {
      const kind = verseTopic
        ? 'verse'
        : /ประกาศ/.test(text.slice(0, 60))
          ? 'notice'
          : /ฉลาก/.test(text.slice(0, 60))
            ? 'label'
            : /โฆษณา/.test(text.slice(0, 60))
              ? 'advertisement'
              : 'passage';
      const titles: Record<string, string> = {
        verse: 'บทประพันธ์',
        notice: 'ประกาศ',
        label: 'ฉลาก / คำแนะนำ',
        advertisement: 'ข้อความโฆษณา',
        passage: 'บทอ่าน',
      };
      // Verse: keep the phrase breaks as reading lines; never annotate
      // rhyme, syllable counts or meaning (that may be the question).
      const passage =
        kind === 'verse'
          ? longestQuote.split(/\s+/).reduce<string[]>((acc, word) => {
              const last = acc[acc.length - 1];
              if (!last || last.length + word.length > 34) acc.push(word);
              else acc[acc.length - 1] = `${last} ${word}`;
              return acc;
            }, []).join('\n')
          : longestQuote;
      const meta: Meta = {
        variant: kind,
        title: titles[kind],
        altTh: `การ์ด${titles[kind]}จากข้อความในโจทย์`,
        altEn: `Thai ${kind} card taken from the text in the question`,
      };
      return {
        type: 'thai_reading',
        category: 'must',
        data: {
          ...baseData(meta),
          passage,
          note:
            kind === 'verse'
              ? 'อ่านบทประพันธ์ตามวรรคและพิจารณาความหมายจากบริบท'
              : 'พิจารณาข้อความและรายละเอียดสำคัญในบทอ่าน',
        },
      };
    }
    const kind = artefactLead
      ? (leadZone.match(/\b(notice|sign|poster|label|invitation|postcard|advertisement|announcement|recipe|ticket)\b/i)?.[1].toLowerCase() ?? 'notice')
      : isClozePassage
        ? 'cloze_passage'
        : 'passage';
    const title =
      kind === 'passage' || kind === 'cloze_passage'
        ? 'Reading Passage / บทอ่าน'
        : `${kind[0].toUpperCase()}${kind.slice(1)} / ป้ายประกาศ`;
    const meta: Meta = {
      variant: kind,
      title,
      altTh: `การ์ดข้อความภาษาอังกฤษจากโจทย์ (${kind})`,
      altEn: `English ${kind} card taken from the text in the question`,
    };
    return {
      type: 'english_scene',
      category: 'must',
      data: {
        ...baseData(meta),
        lines: toLines(longestQuote, 8),
        footer: 'Use only the information in the text above.',
      },
    };
  }

  /* ---- 4. Referenced but NOT embedded artefact: never invent it ---- */
  const referencesMissingArtefact =
    /\b(look at|study|based on|from) the (notice|sign|poster|chart|table|schedule|label|picture|announcement)\b/i.test(text) ||
    /จากบทอ่านต่อไปนี้|จากบทกลอน|ตามตาราง|ตามแผนภูมิ|จากประกาศต่อไปนี้/.test(text);
  if (referencesMissingArtefact) return null;

  /* ---- Unsafe for any generated illustration ---- */
  const unsafeGenerated =
    /error identification|identify the (?:incorrect|wrong)|เรียงลำดับ|put (?:the|these) .* in (?:the )?(?:correct )?order|sentence ordering|ข้อใดสะกด|สะกดคำ.*ถูกต้อง|spelling/i.test(
      text + ' ' + topicText
    );
  if (unsafeGenerated) return null;

  /* ---- 5a. Helpful: Thai proverb / verse structure (short quote) ---- */
  if (isThai && verseTopic && longestQuote.length >= 8) {
    const meta: Meta = {
      variant: 'proverb_structure',
      title: 'สำนวน / บทประพันธ์',
      altTh: 'การ์ดแสดงโครงสร้างสำนวนหรือบทประพันธ์จากโจทย์ โดยไม่แปลความหมาย',
      altEn: 'Structure card for the Thai proverb or verse in the question, without explaining its meaning',
    };
    return {
      type: 'thai_reading',
      category: 'helpful',
      data: {
        ...baseData(meta),
        passage: longestQuote,
        phrases: longestQuote.split(/\s+/).filter(Boolean),
        note: 'พิจารณาบริบทและการนำไปใช้ในสถานการณ์ โดยยังไม่สรุปความหมาย',
      },
    };
  }

  /* ---- 5b. Helpful: unlabelled sentence diagram ---- */
  const sentenceTopic = isThai
    ? /ชนิดของคำ|ประโยค|โครงสร้างประโยค|คำบุพบท|คำสันธาน/.test(topicText)
    : /sentence structure|parts of speech|subject.{0,12}verb|clause|grammar & structure/i.test(topicText);
  const countingAsk = /กี่คำ|กี่พยางค์|จำนวนคำ|how many words/i.test(text);
  const exampleSentence = countingAsk
    ? undefined
    : quoted.find(
        (b) =>
          b.length >= (isThai ? 18 : 20) &&
          !/_{2,}/.test(b) &&
          !/\s\/\s|\s—\s/.test(b) &&
          b !== target
      );
  if (sentenceTopic && exampleSentence) {
    const tokens = isThai
      ? exampleSentence.split(/\s+/).filter(Boolean)
      : exampleSentence.replace(/[.!?]+$/, '').split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      if (isThai) {
        const meta: Meta = {
          variant: 'sentence_diagram',
          title: 'ผังโครงสร้างประโยค',
          altTh: 'ผังประโยคตัวอย่างจากโจทย์ แยกเป็นช่วงคำโดยไม่ระบุหน้าที่ของคำ',
          altEn: 'Sentence diagram of the example sentence, split into phrases without labelling word roles',
        };
        return {
          type: 'thai_reading',
          category: 'helpful',
          data: {
            ...baseData(meta),
            passage: exampleSentence,
            tokens,
            note: 'พิจารณาหน้าที่ของคำแต่ละช่วงในประโยคด้วยตนเอง',
          },
        };
      }
      const meta: Meta = {
        variant: 'sentence_diagram',
        title: 'Sentence Diagram / ผังประโยค',
        altTh: 'ผังประโยคตัวอย่างภาษาอังกฤษจากโจทย์ แยกเป็นคำโดยไม่ระบุหน้าที่ของคำ',
        altEn: 'Sentence diagram of the English example sentence, split into words without labelling their roles',
      };
      return {
        type: 'english_scene',
        category: 'helpful',
        data: {
          ...baseData(meta),
          lines: [exampleSentence],
          tokens,
          footer: 'Consider how each word works in the sentence.',
        },
      };
    }
  }

  /* ---- 5c. Helpful: English vocabulary / daily-life scene ---- */
  if (!isThai) {
    // Idiom meaning: a literal scene would mislead or reveal. Compass help
    // for a directions blank is the one safe exception below.
    const idiomAsk = /idiom|สำนวน/i.test(text + ' ' + topicText);
    const sceneEligibleTopic =
      /vocabulary|culture|conversation|dialogue|daily|everyday|signs|festival|picture/i.test(topicText);
    const abstractTopic =
      /conditional|passive|reported|inversion|subjunctive|cloze|error|olympiad|ep grammar|ep vocabulary|phrasal/i.test(topicText);

    if (asksDirections && !idiomAsk) {
      // The route itself is the blank answer: show only a compass rose.
      const meta: Meta = {
        variant: 'compass',
        title: 'Compass / ทิศทาง',
        altTh: 'แผนภาพเข็มทิศแสดงทิศเหนือ ใต้ ตะวันออก ตะวันตก โดยไม่แสดงเส้นทางคำตอบ',
        altEn: 'Compass rose showing north, south, east and west, without showing the answer route',
      };
      return {
        type: 'english_scene',
        category: 'helpful',
        data: {
          ...baseData(meta),
          scene: 'compass',
          elements: [
            { label: 'north', icon: 'compass-n' },
            { label: 'east', icon: 'compass-e' },
            { label: 'south', icon: 'compass-s' },
            { label: 'west', icon: 'compass-w' },
          ],
          lines: ['        N ↑', 'W ←  ✦  → E', '        S ↓'],
          footer: 'Use the compass directions to think about the route.',
        },
      };
    }

    if (!idiomAsk && sceneEligibleTopic && !abstractTopic) {
      const haystack = `${topicText} ${text}`;
      const scene = SCENES.find((s) => s.keywords.test(haystack));
      if (scene) {
        // Remove anything that depicts/prints the target or a choice.
        const banned = new Set<string>();
        if (target) target.split(' ').forEach((w) => banned.add(w));
        const elements = scene.elements.filter(
          (e) =>
            !e.concepts.some((c) => banned.has(c)) &&
            !leaksGenerated(e.label, q, target)
        );
        const emoji = scene.emoji.filter(
          (_, i) => !scene.emojiConcepts[i].some((c) => banned.has(c))
        );
        if (elements.length >= 2 && emoji.length >= 2 && !leaksGenerated(scene.title, q, target)) {
          const meta: Meta = {
            variant: 'scene',
            title: scene.title,
            altTh: `ภาพฉากประกอบบริบทคำศัพท์: ${scene.title} โดยไม่แสดงคำตอบ`,
            altEn: `Context scene illustration: ${scene.title}, without showing the answer`,
          };
          return {
            type: 'english_scene',
            category: 'helpful',
            data: {
              ...baseData(meta),
              scene: scene.key,
              elements: elements.map(({ label, icon }) => ({ label, icon })),
              lines: [emoji.join('   ')],
              footer: 'Picture the situation in the question.',
            },
          };
        }
      }
    }
  }

  return null;
}
