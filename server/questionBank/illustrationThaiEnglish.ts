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
 *               a concrete setting scene for a grammar-form blank
 *               (preposition / comparative / time / weather / place: the
 *               scene shows the setting named in the stem, never the
 *               missing word or the relation/degree being asked), a Thai
 *               idiom-scenario / literature / royal-vocabulary context card
 *               (generic scene only, target concept never depicted), an
 *               unlabelled Thai word-structure diagram, Thai verse /
 *               proverb structure, or an unlabelled sentence diagram
 *               (tokens only, no role labels, no highlight).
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
 *  ignored on purpose: English apostrophes make them unreliable. Curly
 *  quotes may nest one level (a passage quoting a sign: “ … “SALE” … ”),
 *  so the outer block is captured whole instead of as two fragments. */
function quotedBlocks(text: string): string[] {
  const out: string[] = [];
  let m: RegExpExecArray | null;
  const curly = /“((?:[^“”]|“[^”]*”){2,})”/g;
  while ((m = curly.exec(text)) !== null) out.push(clean(m[1]));
  const straight = /"([^"]{2,})"/g;
  while ((m = straight.exec(text)) !== null) out.push(clean(m[1]));
  return [...new Set(out.filter(Boolean))].sort((a, b) => b.length - a.length);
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
  if (rows.length < 3) {
    // Label-first form: "Math at 09:00, English at 10:00, …" /
    // "คณิตศาสตร์ เวลา 09.00, …". Only stem pairs are used, never invented.
    const labelFirst =
      /([A-Za-z฀-๿][A-Za-z฀-๿ ]{1,28}?)\s+(?:at|เวลา)\s*(\d{1,2}[:.]\d{2}(?:\s*[ap]\.?m\.?)?)/gi;
    const alt: string[][] = [];
    while ((m = labelFirst.exec(q.question)) !== null) {
      const label = clean(m[1]).replace(/^.*[:：]\s*/, '');
      if (label.length >= 2 && !/^(read|look|class|school)$/i.test(label)) {
        alt.push([clean(m[2]), label]);
      }
    }
    if (alt.length >= 3) rows.push(...alt);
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
  const re =
    /([A-Z][A-Za-z ]{2,30}?|[฀-๿ ]{3,30}?)\s+(?:(\d+(?:\.\d+)?)\s*(baht|บาท|dollars?)|\$\s*(\d+(?:\.\d+)?))/g;
  const rows: string[][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    const item = clean(m[1]).replace(/^.*[:：]\s*/, '');
    if (item.length >= 3) rows.push([item, m[4] ? `$${m[4]}` : `${m[2]} ${m[3]}`]);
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

/**
 * Survey counts stated in the stem, e.g. Thai
 * "อ่านน้อยกว่า 30 นาที มี 42 คน, อ่าน 30–60 นาที มี 38 คน, …".
 * Bars use only those stated numbers; nothing is estimated or completed.
 */
function parseSurveyBars(
  q: ThaiEnglishIllustrationInput
): { title: string; bars: Array<{ label: string; value: number }> } | null {
  if (!/สำรวจ|แผนภูมิ|survey|chart|graph/i.test(q.topic + ' ' + q.subtopic + ' ' + q.question))
    return null;
  const re = /([^,;]{2,48}?)\s*มี\s*(\d+(?:\.\d+)?)\s*คน/g;
  const bars: Array<{ label: string; value: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(q.question)) !== null) {
    const label = clean(m[1])
      .replace(/^.*(?:พบว่า|ดังนี้|คือ)\s*/, '')
      .replace(/^(?:และ|ส่วน)\s*/, '');
    const value = Number(m[2]);
    if (label.length >= 2 && label.length <= 34 && Number.isFinite(value) && !/[?？]/.test(label)) {
      bars.push({ label, value });
    }
  }
  const unique = bars.filter((b, i) => bars.findIndex((x) => x.label === b.label) === i);
  if (unique.length < 3 || unique.length > 8) return null;
  return { title: leadTitle(q.question, 'ผลการสำรวจ'), bars: unique };
}

/* ================================ dialogue ================================ */

interface Turn {
  speaker: string;
  text: string;
}

const NON_SPEAKER_START =
  /^(complete|fill|choose|read|look|note|situation|title|date|time|place|open|closed|price|menu|what|which|how|why|when|where|who|identify|arrange|select|pick|write|answer|question|example|passage|story|dialogue|conversation|in|on|at|the|a|an|if|it|this|that)$/i;
const ROLE_SPEAKER =
  /^(caller|friend|you|teacher|student|mother|father|mom|dad|grandmother|grandfather|doctor|nurse|waiter|waitress|shopkeeper|librarian|principal|boy|girl|man|woman)$/i;

function isSpeakerLabel(label: string): boolean {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 7) return false;
  if (/[?？_[\]]/.test(label)) return false;
  if (words.length === 1 && /^[A-Z]$/.test(label)) return true;
  if (NON_SPEAKER_START.test(words[0])) return false;
  if (words.length === 1) {
    return /^[A-Z]$/.test(label) || ROLE_SPEAKER.test(label) || /^[A-Z][a-z]{1,14}$/.test(label);
  }
  // "Ploy's mom", "B agrees and says", "You are full and refuse politely":
  // descriptive turn labels are stem text and are kept verbatim.
  return (
    /^[A-Z][a-z]+(?:['’][a-z]+)?\s+(?:mom|dad|mother|father|sister|brother|friend)$/.test(label) ||
    /^[A-Z]\s+(?:agrees|refuses|replies|answers|says)\b/.test(label) ||
    /^You\s+(?:are|refuse|agree|reply|answer|say)\b/.test(label) ||
    words.every((w) => /^[A-Z][a-z]+$/.test(w))
  );
}

function parseDialogue(text: string): Turn[] {
  const normalized = text.replace(/\s+\/\s+/g, '\n');

  // Segment form: turns separated by newlines or pipes, each "Label: body".
  const segments = normalized.split(/\n|\|/).map((seg) => seg.trim()).filter(Boolean);
  const segTurns: Turn[] = [];
  for (const seg of segments) {
    const m = seg.replace(/^[“"]/, '').match(/^([^:：]{1,48})[:：]\s*(.+)$/s);
    if (!m) continue;
    const speaker = clean(m[1]);
    const body = clean(m[2].replace(/[“”"]/g, ''));
    if (isSpeakerLabel(speaker) && body.length >= 2) segTurns.push({ speaker, text: body });
  }
  if (segTurns.length >= 2) return segTurns.slice(0, 6);

  // Inline form: 'Complete the dialogue: "A: …? B: Yes, ______."'
  // A speaker may follow a quote, slash or pipe, not only whitespace.
  const re =
    /(?:^|[\n|/“"']\s*)([A-Z]|[A-Z][a-z]+(?:['’][a-z]+)?(?:\s+(?:mom|dad|mother|father|sister|brother|friend))?|Caller|Friend|You)\s*:\s*/g;
  const marks: Array<{ speaker: string; start: number; contentStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(normalized)) !== null) {
    if (!isSpeakerLabel(m[1])) continue;
    marks.push({ speaker: m[1], start: m.index, contentStart: m.index + m[0].length });
  }
  if (marks.length < 2) return [];
  const turns: Turn[] = [];
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : normalized.length;
    const body = clean(normalized.slice(marks[i].contentStart, end).replace(/[“”"]/g, ''));
    if (body.length >= 2) turns.push({ speaker: marks[i].speaker, text: body });
  }
  return turns.length >= 2 ? turns.slice(0, 6) : [];
}

/* ================================ directions ================================ */

const ROUTE_VERB_RE =
  /\bgo (?:straight|along|past|down)\b|\bturn (?:left|right|at)\b|\bwalk (?:straight|past|along|two|three|\d)|\btake the (?:first|second|third)\b|\bcross the\b|เดินตรง|เดินผ่าน|เดินไปตาม|เลี้ยว(?:ซ้าย|ขวา)/i;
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

/* ============================ setting scenes ============================ */
/**
 * Concrete settings named in the stem, mapped to SceneBanner keywords the
 * renderer already supports (school/library/home/hospital/market/canteen/
 * temple/zoo/beach/park/garden/bus/clock/weather/party/book/nature/farm).
 * A setting scene shows where the stem happens; it never arranges objects
 * to depict a preposition relation, a comparison direction, or the word
 * whose meaning is asked (emoji concepts are filtered against the target).
 */
interface Setting {
  key: string;
  banner: string;
  title: string;
  keywords: RegExp;
  emoji: string[];
  emojiConcepts: string[][];
}

const SETTINGS: Setting[] = [
  { key: 'library', banner: 'library', title: 'At the Library / ที่ห้องสมุด',
    keywords: /\b(library|bookshelf|storybook|dictionary)\b|ห้องสมุด|หนังสือ/i,
    emoji: ['📚', '📖', '🔖'], emojiConcepts: [['book', 'library'], ['book', 'reading'], ['bookmark']] },
  { key: 'hospital', banner: 'hospital', title: 'At the Hospital / ที่โรงพยาบาล',
    keywords: /\b(hospital|clinic|doctor|nurse|dentist|patient|fever|headache)\b|โรงพยาบาล|หมอ|ไข้/i,
    emoji: ['🏥', '🩺', '💊'], emojiConcepts: [['hospital'], ['doctor'], ['medicine']] },
  { key: 'canteen', banner: 'canteen', title: 'At the Canteen / ที่โรงอาหาร',
    keywords: /\b(canteen|restaurant|cafeteria|breakfast|lunch|dinner|noodle|menu)\b|โรงอาหาร|ร้านอาหาร/i,
    emoji: ['🍽️', '🍜', '🥤'], emojiConcepts: [['plate', 'food'], ['noodle', 'soup'], ['drink', 'juice']] },
  { key: 'market', banner: 'market', title: 'At the Market / ที่ตลาด',
    keywords: /\b(market|shop|shopkeeper|store|bookstore|stall|bakery|pharmacy|shopping)\b|ตลาด|ร้านค้า|ซื้อของ/i,
    emoji: ['🧺', '🍎', '🛍️'], emojiConcepts: [['basket', 'market'], ['apple', 'fruit'], ['shop', 'bag']] },
  { key: 'beach', banner: 'beach', title: 'At the Beach / ที่ชายหาด',
    keywords: /\b(beach|sea|ocean|island|sand|wave|boat|ferry|swim)\b|ชายหาด|ทะเล|เกาะ|เรือ|ฝั่ง/i,
    emoji: ['🏖️', '🌊', '⛵'], emojiConcepts: [['beach', 'sand'], ['wave', 'sea', 'ocean'], ['boat', 'sail']] },
  { key: 'zoo', banner: 'zoo', title: 'At the Zoo / ที่สวนสัตว์',
    keywords: /\b(zoo|elephant|monkey|giraffe|tiger|animal)\b|สวนสัตว์|ช้าง|เสือ|สัตว์/i,
    emoji: ['🐘', '🦒', '🦜'], emojiConcepts: [['elephant'], ['giraffe'], ['bird', 'parrot']] },
  { key: 'temple', banner: 'temple', title: 'At the Temple / ที่วัด',
    keywords: /\b(temple|monk|pagoda)\b|วัด|พระสงฆ์|ทำบุญ/i,
    emoji: ['🛕', '🪷', '🔔'], emojiConcepts: [['temple'], ['lotus'], ['bell']] },
  { key: 'transport', banner: 'bus', title: 'Travel / การเดินทาง',
    keywords: /\b(station|train|bus|airport|flight|ticket|bicycle|tunnel|traffic|road)\b|สถานี|รถไฟ|รถบัส|ถนน/i,
    emoji: ['🚌', '🚆', '🎫'], emojiConcepts: [['bus'], ['train'], ['ticket']] },
  { key: 'park', banner: 'garden', title: 'In the Park / ในสวน',
    keywords: /\b(park|garden|playground|tree|flower|grass)\b|สวนสาธารณะ|สวน|ต้นไม้|ดอกไม้/i,
    emoji: ['🌳', '🌸', '🛝'], emojiConcepts: [['tree', 'park'], ['flower', 'garden'], ['slide', 'playground']] },
  { key: 'farm', banner: 'farm', title: 'On the Farm / ที่ไร่นา',
    keywords: /\b(farm|orchard|rice field|farmer)\b|ไร่|สวนผลไม้|ชาวนา/i,
    emoji: ['🌾', '🚜', '🍊'], emojiConcepts: [['rice', 'field'], ['tractor', 'farm'], ['orange', 'fruit']] },
  { key: 'party', banner: 'party', title: 'A Celebration / งานฉลอง',
    keywords: /\b(birthday|cake|party|celebrat\w*|festival|songkran)\b|วันเกิด|เค้ก|งานเลี้ยง|สงกรานต์/i,
    emoji: ['🎂', '🎉', '🎈'], emojiConcepts: [['cake', 'birthday'], ['party'], ['balloon']] },
  { key: 'town', banner: 'bus', title: 'Around Town / ในเมือง',
    keywords: /\b(bank|post office|museum|cinema|stadium|street|corner|bridge|city|town|building|office)\b|ธนาคาร|พิพิธภัณฑ์|สะพาน|เมือง/i,
    emoji: ['🏙️', '🏛️', '🌉'], emojiConcepts: [['city', 'town', 'building'], ['museum', 'bank'], ['bridge']] },
  { key: 'nature', banner: 'nature', title: 'Nature / ธรรมชาติ',
    keywords: /\b(mountain|forest|river|lake|waterfall|leaf|leaves|nature)\b|ภูเขา|ป่า|แม่น้ำ|น้ำตก|ใบไม้/i,
    emoji: ['⛰️', '🌲', '🏞️'], emojiConcepts: [['mountain'], ['forest', 'tree'], ['river', 'lake']] },
  { key: 'home', banner: 'home', title: 'At Home / ที่บ้าน',
    keywords: /\b(home|house|kitchen|bedroom|living room|sofa|grandmother|grandfather|dad|mom|mother|father|family)\b|บ้าน|ครัว|ห้องนอน|พ่อแม่|ครอบครัว/i,
    emoji: ['🏠', '🛋️', '🍳'], emojiConcepts: [['house', 'home'], ['sofa', 'room'], ['kitchen', 'cook']] },
  { key: 'school', banner: 'school', title: 'At School / ที่โรงเรียน',
    keywords: /\b(school|classroom|teacher|student|lesson|homework|exam|principal|assembly|classmate)\b|โรงเรียน|ห้องเรียน|ครู|นักเรียน|สอบ|ประชุม/i,
    emoji: ['🏫', '🎒', '✏️'], emojiConcepts: [['school'], ['bag'], ['pencil']] },
  { key: 'weather', banner: 'weather', title: 'Weather / สภาพอากาศ',
    keywords: /\b(weather|rain|raining|rainy|sunny|cloud|cloudy|storm|windy|foggy|snow|thunder|umbrella|season)\b|ฝน|เมฆ|ลม|อากาศ|ฤดู/i,
    // Mixed conditions on purpose: the set never depicts one answer word.
    emoji: ['☀️', '☁️', '🌧️'], emojiConcepts: [['sun', 'sunny', 'hot'], ['cloud', 'cloudy'], ['rain', 'rainy', 'storm']] },
  { key: 'clock', banner: 'clock', title: 'Time and Calendar / เวลาและปฏิทิน',
    keywords: /\b(clock|calendar|timetable|schedule|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{1,2}[:.]\d{2}|เวลา|ปฏิทิน|ตารางเวลา/i,
    emoji: ['🕐', '📅', '🗓️'], emojiConcepts: [['clock', 'time'], ['calendar', 'date'], ['calendar', 'month']] },
];

function settingFor(text: string): Setting | null {
  return SETTINGS.find((s) => s.keywords.test(text)) ?? null;
}

/** Emoji for a setting with any target-concept depiction removed. */
function settingEmoji(setting: Setting, target: string): string[] {
  const banned = new Set(target ? target.split(' ') : []);
  return setting.emoji.filter((_, i) => !setting.emojiConcepts[i].some((c) => banned.has(c)));
}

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
  const bars = parseSurveyBars(q) ?? parseNumericBars(q);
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
        // Renderer: map_timeline kind 'timeline' renders events in order;
        // variant alone ('directions') would render only a compass rose.
        kind: 'timeline',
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
    const dialogueSetting = settingFor(lines.join(' '));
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
        data: { ...baseData(meta), ...(dialogueSetting ? { scene: dialogueSetting.banner } : {}), passage: lines.join('\n'), turns, note: 'พิจารณาบทสนทนาและบริบทของผู้พูด' },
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
      data: { ...baseData(meta), ...(dialogueSetting ? { scene: dialogueSetting.banner } : {}), lines, turns, footer: 'Read the dialogue and consider the situation.' },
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

  /* Conversation scenario without speaker turns: the setting is given in
   * the stem and the answer is the spoken response, which is not shown. */
  if (!isThai) {
    const conversationTopic = /conversation|dialogue|speaking|greeting|polite|request|apolog/i.test(topicText);
    const responseAsk =
      /what should you say|what do you say|polite way to ask|most polite response|how (?:do|should) you (?:respond|reply|answer)|which opening is most appropriate/i.test(text);
    if (conversationTopic || responseAsk) {
      const scenario = clean(
        text
          .replace(/\b(?:what should you say|what do you say|what is the most polite response|what is the polite way to ask[^?]*|which opening is most appropriate)\b[^?]*\?/gi, '')
          .replace(/^(?:complete the dialogue|choose the best answer)\s*[:：]\s*/i, '')
      );
      const idiomMeaning = /idiom|what does .{0,40}mean|closest in meaning/i.test(text + ' ' + topicText);
      if (!idiomMeaning && scenario.length >= 25 && !/_{2,}/.test(scenario)) {
        const setting = settingFor(scenario);
        const emoji = setting ? settingEmoji(setting, target) : [];
        const meta: Meta = {
          variant: 'conversation_scenario',
          title: setting ? setting.title : 'Conversation / บทสนทนา',
          altTh: 'การ์ดสถานการณ์บทสนทนาจากโจทย์ โดยไม่แสดงคำตอบที่ต้องพูด',
          altEn: 'Conversation situation card from the question, without showing the response to choose',
        };
        return {
          type: 'english_scene',
          category: 'must',
          data: {
            ...baseData(meta),
            ...(setting ? { scene: setting.banner } : {}),
            lines: [...toLines(scenario, 4), ...(emoji.length ? [emoji.join('   ')] : ['💬'])],
            footer: 'Consider who is speaking and the situation before choosing a response.',
          },
        };
      }
    }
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
      (artefactLead && longestQuote.length >= 2 && !quoteHasBlank) ||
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
      const passageSetting = settingFor(longestQuote);
      return {
        type: 'thai_reading',
        category: 'must',
        data: {
          ...baseData(meta),
          ...(passageSetting ? { scene: passageSetting.banner } : {}),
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
    const passageSetting = settingFor(longestQuote);
    return {
      type: 'english_scene',
      category: 'must',
      data: {
        ...baseData(meta),
        ...(passageSetting ? { scene: passageSetting.banner } : {}),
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

  /* ---- 5d. Helpful: English setting scene for a grammar-form blank ----
   * The missing word is a form/function word (preposition, comparative
   * form, tense/modal/pronoun/conjunction form …), so a scene of the
   * concrete setting named in the stem cannot depict the answer.
   * Vocabulary-meaning, idiom, phrasal-verb, spelling and error-ID stems
   * are excluded: there the pictured concept could be the answer word.
   * Relations and degrees are never drawn (no between/under arrangement,
   * no longer/shorter bar): only the place/time/weather context is shown. */
  if (!isThai) {
    const excludedTopic =
      /vocabulary|synonym|antonym|idiom|phrasal|spelling|error|cloze|ordering|reported speech|word formation|olympiad|ep grammar|m\.1 ep/i.test(
        topicText
      );
    const meaningAsk = /what does .{0,40}mean|closest in meaning|opposite (?:of|meaning)/i.test(text);
    const grammarFormTopic =
      /grammar|tense|preposition|comparative|superlative|comparison|pronoun|modal|passive|conditional|conjunction|verb|adjective|adverb|future|present|past|perfect|continuous|gerund|infinitive|relative clause|subject.{0,4}verb|question word|quantifier|article/i.test(
        topicText
      );
    const hasBlank = /_{2,}/.test(text);
    if (!excludedTopic && !meaningAsk && grammarFormTopic && hasBlank) {
      const isComparison = /comparative|superlative|comparison/i.test(topicText);
      const isPreposition = /preposition/i.test(topicText);
      // Time/weather must be central to the stem, not an incidental
      // mention: a clock time, a day/month next to the blank, a time
      // topic, or a weather condition driving the sentence.
      const isTime =
        /\d{1,2}[:.]\d{2}/.test(text) ||
        /prepositions? of time|time conjunction|calendar|timetable|schedule/i.test(topicText) ||
        /_{2,}\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(text) ||
        /\b(?:last|next|every)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(text);
      const isWeather =
        /\b(?:rain|raining|rainy|sunny|clouds|cloudy|storm|weather|season|windy|foggy|snow|thunder|lightning|forecast)\b/i.test(
          text
        ) &&
        /conjunction|conditional|future|tense|past|present|perfect|continuous|modal|grammar|weather|season/i.test(
          topicText
        );
      // Place must be an explicit location phrase, not an object or
      // person merely associated with a place (homework, exam, family).
      const placePhrase = text.match(
        /\b(?:at|in|to|from|near|inside|outside|into|across|through|along|under|behind|beside)\s+(?:the\s+|a\s+|an\s+)?(school|classroom|library|hospital|clinic|market|shop|store|bookstore|temple|zoo|beach|park|garden|station|museum|bank|post office|kitchen|bedroom|living room|restaurant|canteen|airport|cinema|stadium|office|home|house|farm|orchard|mountain|forest|river|street|corner|bridge|bakery|pharmacy|tunnel)\b/i
      );
      const placeSetting = placePhrase ? settingFor(placePhrase[1]) : null;
      const placeKeys = [
        'library', 'hospital', 'canteen', 'market', 'beach', 'zoo', 'temple',
        'transport', 'park', 'farm', 'party', 'town', 'nature', 'home', 'school',
      ];
      const hasPlace = placeSetting !== null && placeKeys.includes(placeSetting.key);
      // Article/quantifier/noun blanks can be content words: only the
      // generic time/weather/comparison/preposition contexts apply there.
      const contentWordTopic = /article|quantifier|singular|plural|countable|uncountable/i.test(topicText);
      const category = isComparison
        ? 'comparison_scene'
        : isPreposition
          ? 'preposition_scene'
          : isWeather
            ? 'weather_scene'
            : isTime
              ? 'time_scene'
              : hasPlace && !contentWordTopic
                ? 'place_scene'
                : '';
      if (category) {
        const fallback =
          category === 'weather_scene'
            ? SETTINGS.find((s) => s.key === 'weather')!
            : category === 'time_scene'
              ? SETTINGS.find((s) => s.key === 'clock')!
              : category === 'comparison_scene'
                ? {
                    key: 'comparison',
                    banner: 'nature',
                    title: 'Comparing / การเปรียบเทียบ',
                    keywords: /$^/,
                    emoji: ['⚖️', '📏'],
                    emojiConcepts: [['scale', 'compare'], ['ruler', 'measure']],
                  }
                : null;
        const setting =
          hasPlace && category !== 'weather_scene' && category !== 'time_scene'
            ? placeSetting
            : category === 'comparison_scene' || category === 'preposition_scene'
              ? (settingFor(text) ?? fallback)
              : fallback;
        if (setting) {
          const emoji =
            category === 'comparison_scene' && setting.key !== 'comparison'
              ? ['⚖️', ...settingEmoji(setting, target).slice(0, 2)]
              : settingEmoji(setting, target);
          if (emoji.length >= 1) {
            const titles: Record<string, string> = {
              comparison_scene: 'Comparing / การเปรียบเทียบ',
              preposition_scene: setting.title,
              weather_scene: 'Weather / สภาพอากาศ',
              time_scene: 'Time and Calendar / เวลาและปฏิทิน',
              place_scene: setting.title,
            };
            const footers: Record<string, string> = {
              comparison_scene:
                'Think about how the things in the sentence compare. The picture does not show which is more.',
              preposition_scene:
                'Picture the place and time in the sentence. The picture does not show the missing word.',
              weather_scene: 'Picture the weather situation in the sentence.',
              time_scene: 'Think about the day and time in the sentence.',
              place_scene: 'Picture the situation in the sentence.',
            };
            const meta: Meta = {
              variant: category,
              title: titles[category],
              altTh: `ภาพฉากประกอบบริบทจากโจทย์: ${titles[category]} โดยไม่แสดงคำตอบหรือความสัมพันธ์ที่ถาม`,
              altEn: `Context scene from the question: ${titles[category]}, without showing the answer or the relation asked`,
            };
            return {
              type: 'english_scene',
              category: 'helpful',
              data: {
                ...baseData(meta),
                scene: setting.banner,
                setting: setting.key,
                lines: [emoji.join('   ')],
                footer: footers[category],
              },
            };
          }
        }
      }
    }
  }

  /* ---- 5e. Helpful: Thai context cards and diagrams ---- */
  if (isThai) {
    const countingOrFormAsk =
      /กี่คำ|กี่พยางค์|กี่เสียง|จำนวนคำ|จำนวนพยางค์|สะกด|อ่านออกเสียง|วรรณยุกต์|อักษรนำ|มาตราตัวสะกด|เรียงลำดับ/.test(
        text + ' ' + topicText
      );

    /* Idiom scenario: the situation is given and the idiom itself is the
     * answer, so only the scenario (stem text) and its generic setting
     * are shown — never a literal picture of the idiom, whose wording is
     * not taken from the topic/subtopic either. */
    if (
      /สำนวน|สุภาษิต|คำพังเพย/.test(topicText) &&
      /ตรงกับสำนวน|สอดคล้องกับสำนวน|สำนวนใด|สุภาษิตใด|พฤติกรรมนี้|การกระทำนี้|เลือกใช้สำนวน/.test(text) &&
      text.length >= 45 &&
      longestQuote.length < 8
    ) {
      const scenario = clean(
        text.split(
          /(?:การกระทำนี้|พฤติกรรมนี้|พฤติกรรมของ|สอดคล้องกับสำนวน|ตรงกับสำนวน|ควรเลือกใช้สำนวน|สุภาษิตใด|สำนวนใด)/
        )[0]
      );
      if (scenario.length >= 28) {
        const setting = settingFor(scenario);
        const meta: Meta = {
          variant: 'idiom_scenario',
          title: 'สถานการณ์ในโจทย์',
          altTh: 'การ์ดสถานการณ์จากโจทย์สำหรับเชื่อมโยงกับสำนวน โดยไม่แปลความหมายของสำนวน',
          altEn: 'Scenario card from the question for linking to an idiom, without explaining the idiom',
        };
        return {
          type: 'thai_reading',
          category: 'helpful',
          data: {
            ...baseData(meta),
            scene: setting ? setting.banner : 'book',
            passage: scenario,
            note: 'พิจารณาสถานการณ์แล้วเชื่อมโยงกับสำนวน โดยภาพไม่แปลความหมายของสำนวน',
          },
        };
      }
    }

    /* Literature: generic scene only. Verse-form counting/rhyme and
     * figurative-language classification are excluded (a structure
     * diagram there could state the answer). */
    if (
      /วรรณคดี|วรรณกรรม/.test(topicText) &&
      !/ฉันทลักษณ์|กลอน|กาพย์|โคลง|ฉันท์|สัมผัส|วรรค|จำนวนคำ|ภาพพจน์|โวหาร/.test(topicText) &&
      !countingOrFormAsk
    ) {
      const storyMatch =
        text.match(/เรื่อง([^\s(]+(?:\sตอน[^\s(]+)?)/) ??
        text.match(/(รามเกียรติ์|สังข์ทอง|พระอภัยมณี|ขุนช้างขุนแผน|พระมหาชนก|เงาะป่า|อิเหนา)(?:\sตอน[^\s]+)?/);
      const storyTitle = storyMatch
        ? clean(storyMatch[0].replace(/(?:คือข้อใด|ให้ข้อคิด.*|สะท้อน.*|เป็นบท.*|เป็นผลงาน.*|มีลักษณะ.*|ที่นักเรียน.*|เหตุการณ์สำคัญ.*)$/, ''))
        : '';
      const passage = storyTitle
        ? storyTitle.startsWith('เรื่อง')
          ? storyTitle
          : `เรื่อง${storyTitle}`
        : longestQuote.length >= 10
          ? longestQuote
          : '';
      if (passage.length >= 6) {
        const meta: Meta = {
          variant: 'literature_scene',
          title: 'วรรณคดีไทย',
          altTh: 'ภาพฉากวรรณคดีไทยทั่วไปประกอบโจทย์ โดยไม่แสดงคำตอบ',
          altEn: 'Generic Thai literature scene for the question, without showing the answer',
        };
        return {
          type: 'thai_reading',
          category: 'helpful',
          data: {
            ...baseData(meta),
            scene: 'temple',
            passage,
            note: 'พิจารณาเนื้อเรื่อง ตัวละคร และคุณค่าจากบทเรียน โดยภาพเป็นฉากทั่วไปเท่านั้น',
          },
        };
      }
    }

    /* Royal / polite vocabulary: generic palace-temple context only.
     * The body part or object whose royal word is asked is never drawn;
     * quoted stem terms are listed verbatim without meanings. */
    if (/ราชาศัพท์|คำสุภาพ/.test(topicText) && !/สะกด/.test(topicText)) {
      const terms = quoted
        .filter(
          (b) =>
            b.length >= 2 &&
            b.length <= 34 &&
            !/^(?:คำสุภาพ|คำราชาศัพท์|ภาษาเขมร)/.test(b)
        )
        .sort((a, b) => text.indexOf(a) - text.indexOf(b))
        .slice(0, 4);
      if (terms.length >= 2 || (terms.length === 1 && terms[0].length >= 4)) {
        const meta: Meta = {
          variant: 'royal_vocabulary',
          title: 'คำราชาศัพท์ / คำสุภาพ',
          altTh: 'การ์ดคำราชาศัพท์จากโจทย์ในฉากทั่วไป โดยไม่แสดงความหมายของคำที่ถาม',
          altEn: 'Royal vocabulary card from the question in a generic scene, without showing the meaning asked',
        };
        return {
          type: 'thai_reading',
          category: 'helpful',
          data: {
            ...baseData(meta),
            scene: 'temple',
            passage: terms.join('  ·  '),
            note: 'พิจารณาหมวดคำ ระดับภาษา และความเหมาะสม โดยภาพไม่แสดงความหมายของคำที่ถาม',
          },
        };
      }
    }

    /* Word-structure diagram (compound / synonym-compound / reduplication
     * / samasa / root word): unlabelled boxes only. A stem example word
     * is shown verbatim; its components are never split by guesswork,
     * and no choice word is diagrammed. */
    if (
      /คำประสม|คำซ้อน|คำซ้ำ|การสร้างคำ|คำมูล|คำสมาส/.test(topicText) &&
      !/สะกด|เขียนผิด|อ่าน/.test(topicText)
    ) {
      const typeName = ['คำประสม', 'คำซ้อน', 'คำซ้ำ', 'คำสมาส', 'คำมูล'].find(
        (t) => topicText.includes(t) || text.includes(t)
      );
      const example = quoted
        .filter(
          (b) =>
            b.length >= 2 &&
            b.length <= 24 &&
            !/_{2,}/.test(b) &&
            !/คำประสม|คำซ้อน|คำซ้ำ|คำสมาส|คำมูล/.test(b) &&
            (b.includes('ๆ') ||
              text.includes(`คำว่า "${b}"`) ||
              text.includes(`คำว่า “${b}”`))
        )
        .sort((a, b) => a.length - b.length)[0];
      let passage: string;
      if (example && example.includes('ๆ')) {
        // Reduplication mark is visible in the stem example itself.
        passage = `${example.replace(/\s*ๆ/g, '')} + ๆ  →  ${example}`;
      } else if (typeName === 'คำมูล') {
        passage = example ? `▢\n${example}` : '▢';
      } else {
        const namedInStem = typeName !== undefined && text.includes(typeName);
        passage = `▢  +  ▢  →  ${namedInStem ? typeName : '▢'}${example ? `\n${example}` : ''}`;
      }
      const meta: Meta = {
        variant: 'word_structure',
        title: 'ผังโครงสร้างคำ',
        altTh: 'ผังโครงสร้างคำแบบกล่องไม่ระบุส่วนประกอบ โดยไม่แยกคำในตัวเลือกให้',
        altEn: 'Unlabelled word-structure box diagram, without splitting any choice word',
      };
      return {
        type: 'thai_reading',
        category: 'helpful',
        data: {
          ...baseData(meta),
          scene: 'book',
          passage,
          note: 'พิจารณาส่วนประกอบและการเกิดความหมายของคำด้วยตนเอง',
        },
      };
    }

    /* Story summary / sign description given in the stem. */
    if (
      /นิทาน/.test(topicText + ' ' + text) &&
      /เล่าว่า|นิทานเรื่อง/.test(text) &&
      !/การเขียน|ย่อความ/.test(topicText) &&
      text.length >= 70 &&
      !countingOrFormAsk
    ) {
      const scenario = clean(text.split(/(?:นิทานเรื่องนี้|เรื่องนี้ให้ข้อคิด|ให้ข้อคิดสำคัญ|ข้อคิดสำคัญเรื่องใด)/)[0]);
      if (scenario.length >= 45) {
        const setting = settingFor(scenario);
        const meta: Meta = {
          variant: 'story_scene',
          title: 'นิทานในโจทย์',
          altTh: 'การ์ดเรื่องย่อนิทานจากโจทย์ โดยไม่สรุปข้อคิดแทนผู้เรียน',
          altEn: 'Story summary card from the question, without stating the moral',
        };
        return {
          type: 'thai_reading',
          category: 'must',
          data: {
            ...baseData(meta),
            scene: setting ? setting.banner : 'garden',
            passage: scenario,
            note: 'พิจารณาเหตุการณ์และการกระทำของตัวละครในเรื่อง',
          },
        };
      }
    }
    if (/ป้าย|สัญลักษณ์เตือน|ฉลาก/.test(text) && text.length >= 35 && !countingOrFormAsk) {
      const signEmoji = /เปลวไฟ|ไฟ/.test(text) ? '🔥  ⚠️' : '🪧';
      const meta: Meta = {
        variant: 'sign_description',
        title: 'ป้าย / สัญลักษณ์',
        altTh: 'การ์ดป้ายหรือสัญลักษณ์ตามคำบรรยายในโจทย์ โดยไม่ระบุสถานที่ที่เป็นคำตอบ',
        altEn: 'Sign or symbol card as described in the question, without naming the answer place',
      };
      return {
        type: 'thai_reading',
        category: 'must',
        data: {
          ...baseData(meta),
          passage: `${signEmoji}\n${clean(text.split(/[?？]/)[0])}`,
          note: 'พิจารณารูปสัญลักษณ์และข้อความเตือนในโจทย์',
        },
      };
    }

    /* Example sentence for figurative language / sentence type / word
     * class / homographs: the quoted stem sentence as a reading card
     * with its setting scene, no highlighting and no role labels.
     * (Thai sentences often have no spaces, so a token diagram cannot
     * be derived safely; the card itself is the faithful artefact.) */
    if (
      longestQuote.length >= 26 &&
      !/_{2,}/.test(longestQuote) &&
      !/^(?:คำสันธาน|คำบุพบท|คำสรรพนาม|คำวิเศษณ์|คำนาม|คำกริยา|ชนิดของ)/.test(longestQuote) &&
      /ภาพพจน์|โวหาร|ประโยค|ชนิดของคำ|คำพ้อง|วลี|อุปมา|อุปลักษณ์|สัทพจน์|สัญลักษณ์|บุคลาธิษฐาน/.test(
        topicText
      ) &&
      !countingOrFormAsk
    ) {
      const setting = settingFor(longestQuote + ' ' + text);
      const meta: Meta = {
        variant: 'example_sentence',
        title: 'ข้อความตัวอย่าง',
        altTh: 'การ์ดข้อความตัวอย่างจากโจทย์ โดยไม่เน้นคำหรือระบุคำตอบ',
        altEn: 'Example sentence card from the question, without highlighting or naming the answer',
      };
      return {
        type: 'thai_reading',
        category: 'helpful',
        data: {
          ...baseData(meta),
          ...(setting ? { scene: setting.banner } : {}),
          passage: longestQuote,
          note: 'พิจารณาข้อความตัวอย่างและบริบทโดยรวมด้วยตนเอง',
        },
      };
    }
  }

  return null;
}
