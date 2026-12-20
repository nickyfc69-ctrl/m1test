import { CHOICE_LABELS, SubjectKey } from '../types/exam';

export interface GlossaryPair {
  term: string;
  meaningTh: string;
}

export interface StepTranslation {
  /** Plain Thai translation / meaning for this exact step */
  plainThai: string;
  /** Key English phrases, grammar terms, or academic terms translated for this step */
  vocabPairs: GlossaryPair[];
  /** Whether the original step contained English text */
  hasEnglish: boolean;
}

export interface ChoiceTranslationItem {
  label: string;
  original: string;
  translationTh: string;
  isCorrect: boolean;
}

export interface QuestionTranslationPack {
  hasEnglishContent: boolean;
  questionTranslationTh: string | null;
  questionVocabPairs: GlossaryPair[];
  choiceTranslations: ChoiceTranslationItem[];
}

/**
 * Multi-word English phrases & common O-NET / M.1 entrance expressions (longest-first matching).
 */
const ENGLISH_PHRASE_DICT: ReadonlyArray<readonly [string, string]> = [
  // Exam prompts & stems
  ['what does this sign mean', 'ป้ายนี้หมายความว่าอย่างไร'],
  ['what does the sign mean', 'ป้ายนี้หมายความว่าอย่างไร'],
  ['where would you see this sign', 'คุณจะพบป้ายนี้ได้ที่ไหน'],
  ['what should students do', 'นักเรียนควรปฏิบัติอย่างไร'],
  ['what should you do', 'คุณควรทำอย่างไร'],
  ['which sentence is grammatically correct', 'ประโยคในข้อใดถูกต้องตามหลักไวยากรณ์'],
  ['which sentence is correct', 'ประโยคในข้อใดถูกต้อง'],
  ['choose the best answer', 'เลือกคำตอบที่เหมาะสมที่สุด'],
  ['complete the sentence', 'เติมคำลงในประโยคให้สมบูรณ์'],
  ['complete the dialogue', 'เติมบทสนทนาให้สมบูรณ์'],
  ['complete the conversation', 'เติมบทสนทนาให้สมบูรณ์'],
  ['read the passage and answer', 'อ่านบทความแล้วตอบคำถาม'],
  ['read the notice and answer', 'อ่านประกาศแล้วตอบคำถาม'],
  ['according to the passage', 'ตามเนื้อเรื่องในบทความ'],
  ['according to the text', 'ตามข้อความที่อ่าน'],
  ['what is the main idea', 'ใจความสำคัญของเรื่องคืออะไร'],
  ['closest in meaning to', 'มีความหมายใกล้เคียงที่สุดกับ'],
  ['opposite in meaning to', 'มีความหมายตรงกันข้ามกับ'],
  ['best completes the blank', 'เติมลงในช่องว่างได้ดีที่สุด'],
  ['which of the following is true', 'ข้อใดต่อไปนี้เป็นความจริง'],
  ['which of the following is not true', 'ข้อใดต่อไปนี้ไม่เป็นความจริง'],
  ['which of the following', 'ข้อใดต่อไปนี้'],
  ['in the blank', 'ในช่องว่าง'],

  // Public signs & notices
  ['no flash photography', 'ห้ามใช้แฟลชในการถ่ายภาพ (ถ่ายรูปได้แต่ต้องปิดแฟลช)'],
  ['no photography', 'ห้ามถ่ายภาพ'],
  ['caution: wet floor', 'ระวังพื้นเปียก'],
  ['wet floor', 'พื้นเปียก'],
  ['keep off the grass', 'ห้ามเดินลัดสนามหญ้า'],
  ['no food or drinks', 'ห้ามนำอาหารและเครื่องดื่มเข้ามา'],
  ['no smoking', 'ห้ามสูบบุหรี่'],
  ['out of order', 'ชำรุด / ใช้งานไม่ได้'],
  ['please queue here', 'กรุณาเข้าแถวที่นี่'],
  ['mind your step', 'ระวังสะดุด / ระวังก้าวพลาด'],
  ['watch your step', 'ระวังก้าวพลาด'],
  ['do not touch', 'ห้ามจับต้อง'],
  ['do not feed the animals', 'ห้ามให้อาหารสัตว์'],
  ['emergency exit', 'ทางออกฉุกเฉิน'],
  ['fasten your seatbelt', 'กรุณาคาดเข็มขัดนิรภัย'],
  ['silence please', 'กรุณางดใช้เสียง'],
  ['keep quiet', 'กรุณาเงียบ / งดใช้เสียง'],
  ['staff only', 'เฉพาะเจ้าหน้าที่เท่านั้น'],
  ['no parking', 'ห้ามจอดรถ'],
  ['no entry', 'ห้ามเข้า'],
  ['pull', 'ดึง'],
  ['push', 'ผลัก'],

  // Everyday dialogues & polite expressions
  ['excuse me', 'ขอโทษนะครับ/คะ (ใช้เรียกหรือขอทางอย่างสุภาพ)'],
  ['go straight ahead', 'เดินตรงไปข้างหน้า'],
  ['go straight', 'ตรงไป'],
  ['turn left', 'เลี้ยวซ้าย'],
  ['turn right', 'เลี้ยวขวา'],
  ['next to', 'ถัดจาก / ติดกับ'],
  ['across from', 'ตรงข้ามกับ'],
  ['in front of', 'ด้านหน้าของ'],
  ['behind', 'ด้านหลังของ'],
  ['between', 'ระหว่าง'],
  ['on the corner', 'ตรงหัวมุม'],
  ['for two blocks', 'ไปอีกสองช่วงตึก'],
  ['post office', 'ที่ทำการไปรษณีย์'],
  ['public library', 'ห้องสมุดสาธารณะ'],
  ['city museum', 'พิพิธภัณฑ์ประจำเมือง'],
  ['national park', 'อุทยานแห่งชาติ'],
  ['shopping mall', 'ห้างสรรพสินค้า'],
  ['train station', 'สถานีรถไฟ'],
  ['bus stop', 'ป้ายรถประจำทาง'],
  ['how can i get to', 'ฉันจะเดินทางไป...ได้อย่างไร'],
  ['could you please', 'คุณช่วยกรุณา...ได้ไหม'],
  ['would you mind', 'คุณจะรังเกียจไหมถ้า...'],
  ['certainly, i would be happy to', 'ได้เลยครับ/ค่ะ ยินดีอย่างยิ่ง'],
  ['i would be happy to', 'ฉันยินดีอย่างยิ่งที่จะทำ'],
  ['right away', 'ทันทีเลย'],
  ['you are very welcome', 'ด้วยความยินดีอย่างยิ่ง'],
  ['you are welcome', 'ด้วยความยินดี / ไม่เป็นไร'],
  ['no problem', 'ไม่มีปัญหา'],
  ['how much are', 'ราคาเท่าไร (สำหรับหลายชิ้น)'],
  ['how much is', 'ราคาเท่าไร (สำหรับชิ้นเดียว)'],
  ['how much', 'ราคาเท่าไร / ปริมาณเท่าไร'],
  ['how many', 'จำนวนกี่... (ใช้กับนามนับได้)'],
  ['how often', 'บ่อยแค่ไหน'],
  ['how long', 'นานแค่ไหน / ยาวแค่ไหน'],
  ['what time does', 'กี่โมงที่...'],
  ['what time', 'เวลาใด / กี่โมง'],
  ['in total', 'รวมทั้งหมด'],
  ['altogether', 'รวมทั้งหมด'],
  ['here is', 'นี่คือ...'],
  ['i am really sorry to hear that', 'ฉันเสียใจจริงๆ ที่ได้ยินเรื่องนั้น'],
  ['sorry to hear that', 'เสียใจที่ได้ยินเรื่องนั้น'],
  ['i hope you feel much better soon', 'หวังว่าคุณจะหายดีเร็วๆ นะ'],
  ['feel better soon', 'หายดีเร็วๆ นะ'],
  ['get well soon', 'หายป่วยเร็วๆ นะ'],
  ['congratulations on', 'ขอแสดงความยินดีกับ...'],
  ['thank you very much for', 'ขอบคุณมากสำหรับ...'],
  ['that sounds like', 'ฟังดูเหมือน...'],
  ['take care', 'ดูแลตัวเองด้วยนะ'],
  ['see you later', 'แล้วเจอกันใหม่นะ'],
  ['nice to meet you', 'ยินดีที่ได้รู้จัก'],
  ['what happened', 'เกิดอะไรขึ้น'],
  ['what is the matter', 'เป็นอะไรไปหรือ'],
  ['what is wrong', 'มีอะไรผิดปกติหรือ'],
  ['have a bad fever', 'มีไข้สูง'],
  ['had a bad fever', 'มีไข้สูง (ในอดีต)'],
  ['have a headache', 'ปวดศีรษะ'],
  ['have a stomachache', 'ปวดท้อง'],
  ['sports day', 'วันกีฬาสี'],
  ['last weekend', 'สุดสัปดาห์ที่แล้ว'],
  ['last week', 'สัปดาห์ที่แล้ว'],
  ['last night', 'เมื่อคืนนี้'],
  ['last year', 'ปีที่แล้ว'],
  ['next week', 'สัปดาห์หน้า'],
  ['next month', 'เดือนหน้า'],
  ['every day', 'ทุกวัน'],
  ['every morning', 'ทุกเช้า'],
  ['right now', 'ในขณะนี้เลย'],
  ['at the moment', 'ในเวลานี้'],
  ['for three years', 'เป็นเวลา 3 ปี'],
  ['for two hours', 'เป็นเวลา 2 ชั่วโมง'],
  ['since 2020', 'ตั้งแต่ปี 2020'],
  ['turn off', 'ปิด (เครื่องใช้ไฟฟ้า/แฟลช)'],
  ['turn on', 'เปิด (เครื่องใช้ไฟฟ้า/ไฟ)'],
  ['take photos', 'ถ่ายรูป'],
  ['take pictures', 'ถ่ายรูป'],
  ['pay a fee', 'จ่ายค่าธรรมเนียม'],
  ['sit down', 'นั่งลง'],
  ['stand up', 'ยืนขึ้น'],
  ['look after', 'ดูแล'],
  ['look for', 'มองหา / ค้นหา'],
  ['give up', 'ยอมแพ้'],
  ['put on', 'สวมใส่'],
  ['take off', 'ถอดออก / (เครื่องบิน) ขึ้นบิน'],
  ['wake up', 'ตื่นนอน'],
  ['get up', 'ลุกจากที่นอน'],
  ['throw away', 'ทิ้งไป'],
  ['find out', 'ค้นพบ / หาคำตอบให้รู้'],
  ['run out of', 'หมด / ขาดแคลน'],
  ['used to', 'เคย (ทำเป็นประจำในอดีต)'],
  ['be going to', 'กำลังจะ / วางแผนว่าจะ'],
  ['as well as', 'รวมทั้ง / เช่นเดียวกับ'],
  ['in order to', 'เพื่อที่จะ'],
  ['because of', 'เนื่องจาก / เพราะว่า'],
  ['instead of', 'แทนที่จะ'],
  ['at least', 'อย่างน้อย'],
  ['a lot of', 'จำนวนมาก'],
  ['too much', 'มากเกินไป (นามนับไม่ได้)'],
  ['too many', 'มากเกินไป (นามนับได้)'],

  // Grammar & linguistic terms
  ['present simple tense', 'กาลปัจจุบันธรรมดา (ใช้กับกิจวัตรหรือความจริงทั่วไป)'],
  ['present simple', 'กาลปัจจุบันธรรมดา (ทำเป็นประจำ/ความจริงทั่วไป)'],
  ['present continuous tense', 'กาลปัจจุบันกำลังกระทำ (กำลังเกิดขึ้นตอนนี้)'],
  ['present continuous', 'กาลปัจจุบันกำลังกระทำ (is/am/are + V.ing)'],
  ['past simple tense', 'กาลอดีตธรรมดา (เหตุการณ์ที่จบไปแล้วในอดีต)'],
  ['past simple', 'กาลอดีตธรรมดา (กริยาช่องที่ 2)'],
  ['past continuous', 'กาลอดีตกำลังกระทำ (was/were + V.ing)'],
  ['present perfect tense', 'กาลปัจจุบันสมบูรณ์ (have/has + V.3 ทำตั้งแต่อดีตถึงปัจจุบัน)'],
  ['present perfect', 'กาลปัจจุบันสมบูรณ์ (have/has + V.3)'],
  ['future simple', 'กาลอนาคตธรรมดา (will + กริยาช่อง 1)'],
  ['passive voice', 'ประโยคกรรมวาจก (ประธานเป็นผู้ “ถูกกระทำ”)'],
  ['active voice', 'ประโยคกรรตุวาจก (ประธานเป็นผู้กระทำเอง)'],
  ['conditional sentence', 'ประโยคเงื่อนไข (If-Clause)'],
  ['if-clause', 'ประโยคเงื่อนไข (ถ้า...แล้ว...)'],
  ['question tag', 'คำถามสั้นๆ ท้ายประโยคเพื่อขอการยืนยัน'],
  ['relative pronoun', 'สรรพนามเชื่อมประโยค (who, which, that, where)'],
  ['comparative', 'การเปรียบเทียบขั้นกว่า (-er / more ... than)'],
  ['superlative', 'การเปรียบเทียบขั้นสูงสุด (the -est / the most ...)'],
  ['modal verb', 'กริยาช่วยแสดงความสามารถ/หน้าที่ (can, must, should, may)'],
  ['uncountable noun', 'คำนามนับไม่ได้ (เช่น water, rice, advice, information)'],
  ['countable noun', 'คำนามนับได้'],
  ['singular subject', 'ประธานเอกพจน์ (1 คน/1 สิ่ง)'],
  ['plural subject', 'ประธานพหูพจน์ (ตั้งแต่ 2 ขึ้นไป)'],
  ['subject-verb agreement', 'ความสอดคล้องระหว่างประธานกับกริยา'],
  ['preposition of time', 'บุพบทบอกเวลา (in, on, at)'],
  ['preposition of place', 'บุพบทบอกสถานที่ (in, on, at, under, next to)'],
  ['preposition', 'คำบุพบท (บอกเวลา/สถานที่ เช่น in, on, at)'],
  ['conjunction', 'คำสันธาน (คำเชื่อม เช่น and, but, because, although)'],
  ['adverb of frequency', 'กริยาวิเศษณ์บอกความถี่ (always, usually, often, never)'],
  ['adverb', 'คำกริยาวิเศษณ์ (ขยายกริยาว่าทำอย่างไร/บ่อยแค่ไหน)'],
  ['adjective', 'คำคุณศัพท์ (ขยายลักษณะของคำนาม)'],
  ['pronoun', 'คำสรรพนาม (คำแทนชื่อคน/สิ่งของ)'],
  ['gerund', 'คำกริยาเติม -ing ที่ทำหน้าที่เป็นคำนาม'],
  ['infinitive', 'คำกริยารูปเดิมไม่ผัน (V.1)'],
  ['verb 1', 'กริยาช่องที่ 1 (รูปปกติ)'],
  ['verb 2', 'กริยาช่องที่ 2 (รูปอดีต)'],
  ['verb 3', 'กริยาช่องที่ 3 (รูปอดีตกาลสมบูรณ์/ถูกกระทำ)'],
  ['v.ing', 'กริยาเติม -ing'],
  ['v.1', 'กริยาช่องที่ 1'],
  ['v.2', 'กริยาช่องที่ 2'],
  ['v.3', 'กริยาช่องที่ 3'],
];

/**
 * Single-word English -> Thai dictionary covering core P.4–P.6 O-NET & M.1 entrance vocabulary.
 */
const ENGLISH_WORD_DICT: Readonly<Record<string, string>> = {
  // Pronouns & determiners
  i: 'ฉัน',
  you: 'คุณ',
  he: 'เขา (ผู้ชาย)',
  she: 'เธอ (ผู้หญิง)',
  it: 'มัน',
  we: 'พวกเรา',
  they: 'พวกเขา',
  my: 'ของฉัน',
  your: 'ของคุณ',
  his: 'ของเขา',
  her: 'ของเธอ',
  our: 'ของพวกเรา',
  their: 'ของพวกเขา',
  this: 'นี้',
  that: 'นั้น',
  these: 'เหล่านี้',
  those: 'เหล่านั้น',
  some: 'บ้าง/จำนวนหนึ่ง',
  any: 'ใดๆ/บ้าง',
  many: 'มาก (นับได้)',
  much: 'มาก (นับไม่ได้)',
  few: 'น้อย (นับได้)',
  little: 'น้อย (นับไม่ได้)',
  every: 'ทุกๆ',
  each: 'แต่ละ',
  both: 'ทั้งสอง',
  neither: 'ไม่ทั้งสองอย่าง',
  either: 'อย่างใดอย่างหนึ่ง',
  none: 'ไม่มีเลย',
  all: 'ทั้งหมด',
  other: 'อื่น',
  another: 'อีกอันหนึ่ง',

  // Question words & connectors
  what: 'อะไร',
  where: 'ที่ไหน',
  when: 'เมื่อไร',
  why: 'ทำไม',
  who: 'ใคร',
  whom: 'ใคร (กรรม)',
  whose: 'ของใคร',
  which: 'อันไหน/ข้อใด',
  how: 'อย่างไร',
  because: 'เพราะว่า',
  although: 'ถึงแม้ว่า',
  though: 'แม้ว่า',
  however: 'อย่างไรก็ตาม',
  therefore: 'ดังนั้น',
  unless: 'เว้นเสียแต่ว่า',
  while: 'ในขณะที่',
  during: 'ระหว่างช่วง',
  before: 'ก่อน',
  after: 'หลัง',
  until: 'จนกระทั่ง',
  since: 'ตั้งแต่ / เนื่องจาก',
  if: 'ถ้า',
  so: 'ดังนั้น',
  but: 'แต่',
  and: 'และ',
  or: 'หรือ',

  // Auxiliaries & modals
  can: 'สามารถ',
  could: 'สามารถ (สุภาพ/อดีต)',
  will: 'จะ',
  would: 'จะ (สุภาพ/สมมติ)',
  should: 'ควรจะ',
  must: 'ต้อง',
  may: 'อาจจะ/ขออนุญาต',
  might: 'อาจจะ',
  have: 'มี/ได้ทำ',
  has: 'มี/ได้ทำ (เอกพจน์)',
  had: 'มี (อดีต)',
  do: 'ทำ',
  does: 'ทำ (เอกพจน์)',
  did: 'ทำ (อดีต)',

  // Common verbs & irregular past/participle forms
  go: 'ไป',
  goes: 'ไป',
  went: 'ไป (อดีต)',
  gone: 'ไปแล้ว',
  going: 'กำลังไป',
  come: 'มา',
  came: 'มา (อดีต)',
  see: 'เห็น',
  saw: 'เห็น (อดีต)',
  seen: 'เห็นแล้ว',
  watch: 'ดู/เฝ้ามอง',
  look: 'มอง',
  read: 'อ่าน',
  write: 'เขียน',
  wrote: 'เขียน (อดีต)',
  written: 'เขียนแล้ว',
  speak: 'พูด',
  spoke: 'พูด (อดีต)',
  spoken: 'พูดแล้ว',
  say: 'พูดว่า',
  said: 'พูดว่า (อดีต)',
  tell: 'บอก',
  told: 'บอก (อดีต)',
  ask: 'ถาม/ขอร้อง',
  answer: 'ตอบ',
  listen: 'ฟัง',
  hear: 'ได้ยิน',
  heard: 'ได้ยิน (อดีต)',
  eat: 'กิน',
  ate: 'กิน (อดีต)',
  eaten: 'กินแล้ว',
  drink: 'ดื่ม',
  drank: 'ดื่ม (อดีต)',
  buy: 'ซื้อ',
  bought: 'ซื้อ (อดีต)',
  sell: 'ขาย',
  sold: 'ขาย (อดีต)',
  pay: 'จ่ายเงิน',
  paid: 'จ่ายเงินแล้ว',
  give: 'ให้',
  gave: 'ให้ (อดีต)',
  given: 'ให้แล้ว',
  take: 'นำ/พา/ใช้เวลา',
  took: 'นำไป (อดีต)',
  taken: 'นำไปแล้ว',
  make: 'ทำ/สร้าง',
  made: 'ทำแล้ว',
  build: 'สร้าง',
  built: 'สร้างแล้ว',
  drive: 'ขับรถ',
  drives: 'ขับรถ',
  drove: 'ขับรถ (อดีต)',
  driving: 'กำลังขับรถ',
  walk: 'เดิน',
  run: 'วิ่ง',
  ran: 'วิ่ง (อดีต)',
  swim: 'ว่ายน้ำ',
  swam: 'ว่ายน้ำ (อดีต)',
  fly: 'บิน',
  flew: 'บิน (อดีต)',
  play: 'เล่น',
  study: 'เรียน',
  studied: 'เรียนแล้ว',
  learn: 'เรียนรู้',
  teach: 'สอน',
  taught: 'สอน (อดีต)',
  help: 'ช่วย',
  carry: 'ถือ/แบก/ขน',
  bring: 'นำมา',
  brought: 'นำมา (อดีต)',
  leave: 'ออกจาก/วางทิ้งไว้',
  left: 'ซ้าย/ออกจาก (อดีต)',
  stay: 'พักอยู่',
  live: 'อาศัยอยู่',
  lived: 'อาศัยอยู่ (อดีต)',
  work: 'ทำงาน',
  open: 'เปิด',
  close: 'ปิด',
  closed: 'ปิดแล้ว',
  enter: 'เข้าสู่',
  entering: 'กำลังเข้าสู่',
  exit: 'ออก',
  join: 'เข้าร่วม',
  finish: 'เสร็จสิ้น',
  finished: 'ทำเสร็จแล้ว',
  start: 'เริ่มต้น',
  begin: 'เริ่ม',
  began: 'เริ่ม (อดีต)',
  stop: 'หยุด',
  wait: 'รอคอย',
  sleep: 'นอนหลับ',
  slept: 'นอนหลับ (อดีต)',
  feel: 'รู้สึก',
  felt: 'รู้สึก (อดีต)',
  hope: 'หวังว่า',
  think: 'คิด',
  thought: 'คิด (อดีต)',
  know: 'รู้/รู้จัก',
  knew: 'รู้ (อดีต)',
  known: 'เป็นที่รู้จัก',
  understand: 'เข้าใจ',
  remember: 'จำได้',
  forget: 'ลืม',
  forgot: 'ลืม (อดีต)',
  find: 'ค้นพบ/หาเจอ',
  found: 'พบ (อดีต)',
  keep: 'เก็บ/รักษา',
  kept: 'เก็บไว้ (อดีต)',
  put: 'วาง',
  puts: 'วาง',
  pour: 'เท/ริน',
  slip: 'ลื่น',
  fall: 'ล้ม/ตก',
  fell: 'ล้ม/ตก (อดีต)',
  win: 'ชนะ',
  won: 'ชนะ (อดีต)',
  lose: 'แพ้/ทำหาย',
  lost: 'หาย/แพ้ (อดีต)',
  return: 'ส่งคืน/กลับ',
  invite: 'เชิญชวน',
  inviting: 'การเชิญชวน',
  protect: 'ปกป้อง',
  recycle: 'รีไซเคิล/นำกลับมาใช้ใหม่',
  reuse: 'นำกลับมาใช้ซ้ำ',
  reduce: 'ลดลง',
  save: 'ประหยัด/ช่วยชีวิต',
  clean: 'ทำความสะอาด/สะอาด',
  cook: 'ทำอาหาร',
  wash: 'ล้าง/ซัก',
  wear: 'สวมใส่',
  wore: 'สวมใส่ (อดีต)',
  travel: 'เดินทางท่องเที่ยว',
  visit: 'ไปเยี่ยมชม',
  spend: 'ใช้เวลา/ใช้เงิน',
  spent: 'ใช้เวลา/ใช้เงิน (อดีต)',
  send: 'ส่ง',
  sent: 'ส่งแล้ว',
  meet: 'พบเจอ',
  met: 'พบเจอ (อดีต)',
  arrive: 'มาถึง',
  depart: 'ออกเดินทาง',
  borrow: 'ยืม',
  lend: 'ให้ยืม',
  prefer: 'ชอบมากกว่า',
  agree: 'เห็นด้วย',
  disagree: 'ไม่เห็นด้วย',
  suggest: 'แนะนำ',
  recommend: 'แนะนำ',
  explain: 'อธิบาย',
  describe: 'บรรยาย',
  compare: 'เปรียบเทียบ',
  prevent: 'ป้องกัน',
  cause: 'ก่อให้เกิด/สาเหตุ',
  allow: 'อนุญาต',
  forbid: 'ห้าม',

  // Nouns — School, daily life, travel, health, nature
  student: 'นักเรียน',
  students: 'นักเรียนหลายคน',
  teacher: 'คุณครู',
  school: 'โรงเรียน',
  classroom: 'ห้องเรียน',
  class: 'ชั้นเรียน',
  hallway: 'โถงทางเดิน',
  library: 'ห้องสมุด',
  lab: 'ห้องปฏิบัติการ/ห้องแล็บ',
  laboratory: 'ห้องปฏิบัติการ',
  museum: 'พิพิธภัณฑ์',
  hospital: 'โรงพยาบาล',
  airport: 'สนามบิน',
  market: 'ตลาด',
  restaurant: 'ร้านอาหาร',
  park: 'สวนสาธารณะ',
  zoo: 'สวนสัตว์',
  beach: 'ชายหาด',
  mountain: 'ภูเขา',
  river: 'แม่น้ำ',
  forest: 'ป่าไม้',
  island: 'เกาะ',
  village: 'หมู่บ้าน',
  city: 'เมือง',
  country: 'ประเทศ',
  weather: 'สภาพอากาศ',
  season: 'ฤดูกาล',
  temperature: 'อุณหภูมิ',
  environment: 'สิ่งแวดล้อม',
  pollution: 'มลพิษ',
  energy: 'พลังงาน',
  electricity: 'ไฟฟ้า',
  water: 'น้ำ',
  food: 'อาหาร',
  fruit: 'ผลไม้',
  vegetable: 'ผัก',
  breakfast: 'อาหารเช้า',
  lunch: 'อาหารกลางวัน',
  dinner: 'อาหารเย็น',
  camera: 'กล้องถ่ายรูป',
  flash: 'แสงแฟลช',
  photography: 'การถ่ายภาพ',
  photo: 'รูปถ่าย',
  photos: 'รูปถ่ายหลายรูป',
  sign: 'ป้ายสัญลักษณ์',
  notice: 'ประกาศ',
  rule: 'กฎระเบียบ',
  rules: 'กฎระเบียบ',
  fee: 'ค่าธรรมเนียม',
  ticket: 'ตั๋ว/บัตรเข้าชม',
  price: 'ราคา',
  money: 'เงิน',
  baht: 'บาท',
  note: 'ธนบัตร/บันทึก',
  notebook: 'สมุดบันทึก',
  notebooks: 'สมุดบันทึกหลายเล่ม',
  book: 'หนังสือ',
  books: 'หนังสือหลายเล่ม',
  guidebook: 'หนังสือคู่มือท่องเที่ยว',
  shelf: 'ชั้นวางของ',
  window: 'หน้าต่าง',
  floor: 'พื้น',
  tiles: 'กระเบื้องปูพื้น',
  room: 'ห้อง',
  janitor: 'ภารโรง/ผู้ดูแลอาคาร',
  tourist: 'นักท่องเที่ยว',
  customer: 'ลูกค้า',
  shopkeeper: 'เจ้าของร้าน/คนขาย',
  family: 'ครอบครัว',
  friend: 'เพื่อน',
  friends: 'เพื่อนๆ',
  parents: 'ผู้ปกครอง/พ่อแม่',
  doctor: 'คุณหมอ',
  dentist: 'ทันตแพทย์',
  nurse: 'พยาบาล',
  farmer: 'ชาวนา/เกษตรกร',
  scientist: 'นักวิทยาศาสตร์',
  engineer: 'วิศวกร',
  fever: 'ไข้',
  medicine: 'ยา',
  health: 'สุขภาพ',
  exercise: 'การออกกำลังกาย',
  medal: 'เหรียญรางวัล',
  gold: 'ทอง',
  trip: 'การเดินทาง/ทริป',
  holiday: 'วันหยุด',
  vacation: 'วันหยุดพักผ่อน',
  weekend: 'วันหยุดสุดสัปดาห์',
  yesterday: 'เมื่อวานนี้',
  today: 'วันนี้',
  tomorrow: 'พรุ่งนี้',
  morning: 'ตอนเช้า',
  afternoon: 'ตอนบ่าย',
  evening: 'ตอนเย็น',
  night: 'กลางคืน',
  elephant: 'ช้าง',
  elephants: 'ช้างหลายตัว',
  animal: 'สัตว์',
  animals: 'สัตว์หลายชนิด',
  plant: 'พืช',
  plants: 'พืชต่างๆ',
  science: 'วิทยาศาสตร์',
  math: 'คณิตศาสตร์',
  mathematics: 'คณิตศาสตร์',
  english: 'ภาษาอังกฤษ',
  history: 'ประวัติศาสตร์',
  geography: 'ภูมิศาสตร์',
  homework: 'การบ้าน',
  exam: 'การสอบ',
  test: 'แบบทดสอบ',
  score: 'คะแนน',
  question: 'คำถาม',
  sentence: 'ประโยค',
  word: 'คำศัพท์',
  meaning: 'ความหมาย',
  passage: 'บทความ',
  story: 'เรื่องราว',
  message: 'ข้อความ',
  letter: 'จดหมาย/ตัวอักษร',
  cover: 'ปก',
  covers: 'ปกหลายเล่ม',

  // Adjectives & adverbs
  good: 'ดี',
  better: 'ดีกว่า',
  best: 'ดีที่สุด',
  bad: 'แย่/รุนแรง',
  worse: 'แย่กว่า',
  worst: 'แย่ที่สุด',
  big: 'ใหญ่',
  small: 'เล็ก',
  tall: 'สูง',
  short: 'สั้น/เตี้ย',
  long: 'ยาว/นาน',
  fast: 'เร็ว',
  quick: 'รวดเร็ว',
  quickly: 'อย่างรวดเร็ว',
  slow: 'ช้า',
  slowly: 'อย่างช้าๆ',
  careful: 'ระมัดระวัง',
  carefully: 'อย่างระมัดระวัง',
  dangerous: 'อันตราย',
  safe: 'ปลอดภัย',
  wet: 'เปียก',
  dry: 'แห้ง',
  hot: 'ร้อน',
  cold: 'เย็น/หนาว',
  warm: 'อบอุ่น',
  bright: 'สว่างจ้า',
  dark: 'มืด',
  heavy: 'หนัก',
  light: 'เบา/แสง',
  expensive: 'แพง',
  cheap: 'ราคาถูก',
  delicious: 'อร่อย',
  healthy: 'ดีต่อสุขภาพ',
  unhealthy: 'ไม่ดีต่อสุขภาพ',
  important: 'สำคัญ',
  necessary: 'จำเป็น',
  useful: 'มีประโยชน์',
  helpful: 'ชอบช่วยเหลือ/มีประโยชน์',
  polite: 'สุภาพ',
  rude: 'หยาบคาย',
  kind: 'ใจดี',
  friendly: 'เป็นมิตร',
  happy: 'มีความสุข',
  sad: 'เศร้า',
  angry: 'โกรธ',
  excited: 'ตื่นเต้น',
  tired: 'เหนื่อย',
  bored: 'เบื่อ',
  interested: 'สนใจ',
  interesting: 'น่าสนใจ',
  wonderful: 'ยอดเยี่ยม/วิเศษ',
  amazing: 'น่าทึ่ง',
  popular: 'เป็นที่นิยม',
  famous: 'มีชื่อเสียง',
  wild: 'ป่า/ตามธรรมชาติ',
  public: 'สาธารณะ',
  private: 'ส่วนตัว',
  free: 'ฟรี/อิสระ',
  busy: 'ยุ่ง',
  empty: 'ว่างเปล่า',
  full: 'เต็ม',
  new: 'ใหม่',
  old: 'เก่า/แก่',
  young: 'อายุน้อย',
  easy: 'ง่าย',
  difficult: 'ยาก',
  hard: 'ยาก/หนัก',
  true: 'จริง/ถูกต้อง',
  false: 'เท็จ/ไม่ถูกต้อง',
  correct: 'ถูกต้อง',
  wrong: 'ผิด',
  always: 'เสมอ',
  usually: 'โดยปกติ',
  often: 'บ่อยครั้ง',
  sometimes: 'บางครั้ง',
  rarely: 'นานๆ ครั้ง',
  seldom: 'แทบจะไม่เคย',
  never: 'ไม่เคย',
  already: 'เรียบร้อยแล้ว',
  yet: 'ยัง (ไม่)',
  just: 'เพิ่งจะ',
  soon: 'ในไม่ช้า',
  outside: 'ด้านนอก',
  inside: 'ด้านใน',
  within: 'ภายในเวลา',
  near: 'ใกล้',
  far: 'ไกล',
  top: 'ด้านบนสุด',
  bottom: 'ด้านล่างสุด',
  yellow: 'สีเหลือง',
  blue: 'สีน้ำเงิน/ฟ้า',
  green: 'สีเขียว',
  red: 'สีแดง',
  white: 'สีขาว',
  black: 'สีดำ',
  caution: 'คำเตือน/ระมัดระวัง',
  certainly: 'อย่างแน่นอน',
  really: 'จริงๆ',
  very: 'มาก',
  only: 'เท่านั้น',
  more: 'มากกว่า',
  most: 'มากที่สุด',
  seventy: 'เจ็ดสิบ',
  five: 'ห้า',
  seven: 'เจ็ด',
  hundred: 'หนึ่งร้อย',
  two: 'สอง',
  three: 'สาม',
  four: 'สี่',
  six: 'หก',
  eight: 'แปด',
  nine: 'เก้า',
  ten: 'สิบ',

  // Scientific / Math English terms that occasionally appear in bilingual/STEM questions
  photosynthesis: 'การสังเคราะห์ด้วยแสง (การสร้างอาหารของพืช)',
  chlorophyll: 'คลอโรฟิลล์ (สารสีเขียวในพืช)',
  oxygen: 'แก๊สออกซิเจน',
  carbon: 'คาร์บอน',
  dioxide: 'ไดออกไซด์',
  gravity: 'แรงโน้มถ่วงของโลก',
  friction: 'แรงเสียดทาน',
  evaporation: 'การระเหย',
  condensation: 'การควบแน่น',
  precipitation: 'หยาดน้ำฟ้า (ฝน/ลูกเห็บ/หิมะ)',
  conductor: 'ตัวนำ (ความร้อน/ไฟฟ้า)',
  insulator: 'ฉนวน (ไม่นำความร้อน/ไฟฟ้า)',
  circuit: 'วงจรไฟฟ้า',
  series: 'แบบอนุกรม',
  parallel: 'แบบขนาน',
  magnet: 'แม่เหล็ก',
  eclipse: 'อุปราคา (สุริยุปราคา/จันทรุปราคา)',
  orbit: 'วงโคจร',
  ecosystem: 'ระบบนิเวศ',
  producer: 'ผู้ผลิต (พืช)',
  consumer: 'ผู้บริโภค',
  decomposer: 'ผู้ย่อยสลาย',
  ratio: 'อัตราส่วน',
  percentage: 'ร้อยละ / เปอร์เซ็นต์',
  fraction: 'เศษส่วน',
  decimal: 'ทศนิยม',
  perimeter: 'ความยาวรอบรูป',
  area: 'พื้นที่',
  volume: 'ปริมาตร',
  average: 'ค่าเฉลี่ย',
  mean: 'ค่าเฉลี่ยเลขคณิต',
  median: 'มัธยฐาน (ค่ากึ่งกลาง)',
  mode: 'ฐานนิยม (ค่าที่ซ้ำมากที่สุด)',
  probability: 'ความน่าจะเป็น',
  lcm: 'ค.ร.น. (ตัวคูณร่วมน้อย)',
  gcd: 'ห.ร.ม. (ตัวหารร่วมมาก)',
  hcf: 'ห.ร.ม. (ตัวหารร่วมมาก)',
  prism: 'ปริซึม',
  pyramid: 'พีระมิด',
  cylinder: 'ทรงกระบอก',
  cone: 'กรวย',
  sphere: 'ทรงกลม',
  triangle: 'รูปสามเหลี่ยม',
  rectangle: 'รูปสี่เหลี่ยมผืนผ้า',
  square: 'รูปสี่เหลี่ยมจัตุรัส',
  circle: 'รูปวงกลม',
  diameter: 'เส้นผ่านศูนย์กลาง',
  radius: 'รัศมี',
};

/**
 * Thai academic / subject jargon glossary so every step in Math, Science, Thai, Social, and Aptitude
 * also displays a clear plain-Thai meaning/translation of any technical terms used in that step!
 */
const THAI_ACADEMIC_TERM_GLOSSARY: ReadonlyArray<readonly [string, string]> = [
  ['ค.ร.น.', 'ตัวคูณร่วมน้อย (เลขน้อยสุดที่ทุกตัวหารลงตัวพร้อมกัน)'],
  ['ห.ร.ม.', 'ตัวหารร่วมมาก (เลขมากสุดที่หารทุกตัวลงตัวพร้อมกัน)'],
  ['บัญญัติไตรยางศ์', 'การเทียบสัดส่วน 3 จำนวนเพื่อหาค่าที่ต้องการ'],
  ['ร้อยละ', 'จำนวนส่วนจากทั้งหมด 100 ส่วน (%)'],
  ['อัตราส่วน', 'การเปรียบเทียบปริมาณตั้งแต่ 2 อย่างขึ้นไป'],
  ['ปริมาตร', 'ขนาดของพื้นที่ว่างด้านในรูปทรง 3 มิติ'],
  ['เส้นรอบวง', 'ความยาวรอบขอบนอกของรูปวงกลม (= 2πr)'],
  ['เส้นผ่านศูนย์กลาง', 'เส้นตรงที่ลากผ่านจุดศูนย์กลางจากขอบหนึ่งไปอีกขอบ (= 2 เท่าของรัศมี)'],
  ['มุมภายใน', 'มุมที่อยู่ด้านในของรูปเรขาคณิต (สามเหลี่ยมรวมได้ 180°, สี่เหลี่ยมรวมได้ 360°)'],
  ['ตัวแปรต้น', 'สิ่งที่ผู้ทดลองตั้งใจจัดให้แตกต่างกันเพื่อทดสอบผล'],
  ['ตัวแปรตาม', 'ผลลัพธ์ที่ติดตามสังเกตหรือวัดได้จากการทดลอง'],
  ['ตัวแปรควบคุม', 'สิ่งที่ต้องจัดให้เหมือนกันทุกชุดเพื่อให้การทดลองยุติธรรม'],
  ['แรงลัพธ์', 'ผลรวมของแรงทั้งหมดที่กระทำต่อวัตถุ (ทิศเดียวกันนำมาบวก ทิศตรงข้ามนำมาลบ)'],
  ['แรงเสียดทาน', 'แรงต้านการเคลื่อนที่ที่เกิดขึ้นระหว่างผิวสัมผัสของวัตถุ'],
  ['แรงโน้มถ่วง', 'แรงดึงดูดของโลกที่ดึงวัตถุเข้าหาศูนย์กลางโลก'],
  ['การสังเคราะห์ด้วยแสง', 'กระบวนการสร้างอาหารของพืชโดยใช้แสง น้ำ และแก๊สคาร์บอนไดออกไซด์'],
  ['คลอโรฟิลล์', 'สารสีเขียวในใบพืชที่ทำหน้าที่ดูดรับพลังงานแสง'],
  ['การเปลี่ยนแปลงทางเคมี', 'การเปลี่ยนที่เกิด “สารใหม่” และทำให้กลับเป็นสารเดิมได้ยาก เช่น การเผาไหม้ สนิม'],
  ['การเปลี่ยนแปลงทางกายภาพ', 'การเปลี่ยนแค่รูปร่างหรือสถานะ แต่ไม่เกิดสารใหม่ เช่น น้ำแข็งละลาย'],
  ['วงจรไฟฟ้าแบบขนาน', 'การต่อเครื่องใช้ไฟฟ้าแยกสาย ทำให้ปิดหรือเสีย 1 ดวง ดวงอื่นยังติดอยู่'],
  ['วงจรไฟฟ้าแบบอนุกรม', 'การต่อเรียงต่อกันสายเดียว หากหลอดหนึ่งขาด ทั้งวงจรจะดับหมด'],
  ['โซ่อาหาร', 'ลำดับการกินต่อกันเป็นทอดๆ จากผู้ผลิต (พืช) ไปสู่ผู้บริโภค'],
  ['สุริยุปราคา', 'ดวงจันทร์บังดวงอาทิตย์ (ดวงอาทิตย์–ดวงจันทร์–โลก เรียงตรงกันในเวลากลางวัน)'],
  ['จันทรุปราคา', 'โลกบังแสงอาทิตย์ที่จะส่องไปดวงจันทร์ (ดวงอาทิตย์–โลก–ดวงจันทร์ เรียงตรงกัน)'],
  ['คำควบกล้ำแท้', 'พยัญชนะ 2 ตัวควบ ร ล ว ที่ออกเสียงพร้อมกันจริง เช่น กราบ ปลา กวาง'],
  ['คำควบกล้ำไม่แท้', 'พยัญชนะควบ ร ที่ไม่ออกเสียง ร หรือออกเสียงเป็น ซ เช่น จริง ทราย'],
  ['คำพ้องรูป', 'เขียนเหมือนกัน แต่อ่านออกเสียงและความหมายต่างกัน เช่น เพลา สระ'],
  ['คำพ้องเสียง', 'อ่านออกเสียงเหมือนกัน แต่เขียนและความหมายต่างกัน เช่น การ–กาล'],
  ['คำทับศัพท์', 'คำที่ยืมมาจากภาษาต่างประเทศแล้วเขียนด้วยอักษรไทยตามเสียงอ่าน'],
  ['ภาษาทางการ', 'ภาษาที่สุภาพ ถูกต้องตามหลักไวยากรณ์ เหมาะกับรายงานและเอกสารราชการ'],
  ['ภาษาพูด', 'ภาษาที่เป็นกันเอง ใช้สนทนาทั่วไป ไม่ใช้ในรายงานวิชาการ'],
  ['คำราชาศัพท์', 'คำสุภาพเฉพาะที่ใช้กับพระมหากษัตริย์และพระบรมวงศานุวงศ์'],
  ['สำนวน', 'ถ้อยคำเชิงเปรียบเทียบที่มีความหมายแฝง ไม่ได้แปลตรงตามตัวอักษร'],
  ['คำสมาส', 'คำที่สร้างจากคำบาลี–สันสกฤตนำมาต่อกัน โดยแปลความหมายจากหลังไปหน้า'],
  ['คำสนธิ', 'การเชื่อมคำบาลี–สันสกฤตโดยกลมกลืนเสียงสระหรือพยัญชนะเข้าด้วยกัน'],
  ['ระบอบประชาธิปไตย', 'การปกครองที่อำนาจอธิปไตยเป็นของประชาชน ตัดสินใจด้วยเสียงข้างมากเคารพเสียงข้างน้อย'],
  ['เศรษฐกิจพอเพียง', 'หลักการดำรงชีวิตบนทางสายกลาง พอประมาณ มีเหตุผล มีภูมิคุ้มกัน'],
  ['อนุกรม', 'ชุดตัวเลขหรือรูปภาพที่เรียงต่อกันอย่างมีกฎเกณฑ์คงที่'],
  ['อุปมาอุปไมย', 'การจับคู่ความสัมพันธ์เปรียบเทียบให้เหมือนกันระหว่างสองคู่'],
];

const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'by', 'for', 'from', 'with', 'as', 'into', 'onto',
  'about', 'up', 'down', 'out', 'off', 'over', 'under', 'it', 'its', 'that', 'this',
  'there', 'here', 'not', 'no', 'yes', 'very', 'too', 'so', 'and', 'or', 'but',
]);

export function hasSignificantEnglish(text: string): boolean {
  const matches = text.match(/[A-Za-z]{2,}/g);
  return Boolean(matches && matches.length >= 2);
}

/**
 * Extracts English phrases & words (and Thai academic jargon) present in a text segment
 * and returns deduplicated GlossaryPairs with accurate Thai meanings.
 */
export function extractGlossaryPairs(text: string, maxPairs = 6): GlossaryPair[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  const found: GlossaryPair[] = [];
  const seenKeys = new Set<string>();
  const coveredSpans: string[] = [];

  // 1) Longest English phrases first
  for (const [phrase, meaningTh] of ENGLISH_PHRASE_DICT) {
    if (found.length >= maxPairs) break;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
    if (regex.test(lower)) {
      if (!seenKeys.has(phrase)) {
        seenKeys.add(phrase);
        coveredSpans.push(phrase);
        found.push({ term: phrase, meaningTh });
      }
    }
  }

  // 2) Individual English words not already covered by a matched phrase
  const rawWords = text.match(/[A-Za-z][A-Za-z'-]{1,}/g) ?? [];
  for (const raw of rawWords) {
    if (found.length >= maxPairs) break;
    const w = raw.toLowerCase().replace(/^['-]+|['-]+$/g, '');
    if (!w || w.length < 2 || ENGLISH_STOPWORDS.has(w)) continue;
    if (seenKeys.has(w)) continue;
    if (coveredSpans.some((span) => span.includes(w))) continue;

    const direct = ENGLISH_WORD_DICT[w];
    if (direct) {
      seenKeys.add(w);
      found.push({ term: raw, meaningTh: direct });
      continue;
    }

    // Try basic morphological stems (-s, -es, -ed, -ing)
    const stems = [
      w.endsWith('ies') ? `${w.slice(0, -3)}y` : '',
      w.endsWith('es') ? w.slice(0, -2) : '',
      w.endsWith('s') ? w.slice(0, -1) : '',
      w.endsWith('ied') ? `${w.slice(0, -3)}y` : '',
      w.endsWith('ed') ? w.slice(0, -2) : '',
      w.endsWith('ed') ? w.slice(0, -1) : '',
      w.endsWith('ing') ? w.slice(0, -3) : '',
      w.endsWith('ing') ? `${w.slice(0, -3)}e` : '',
    ].filter((s) => s.length >= 2);

    for (const stem of stems) {
      const stemMeaning = ENGLISH_WORD_DICT[stem];
      if (stemMeaning) {
        seenKeys.add(w);
        const suffixHint = w.endsWith('ed')
          ? ' (รูปอดีต)'
          : w.endsWith('ing')
            ? ' (กำลังทำ)'
            : '';
        found.push({ term: raw, meaningTh: `${stemMeaning}${suffixHint}` });
        break;
      }
    }
  }

  // 3) Thai academic terms (for Math, Science, Thai, Social, Aptitude)
  for (const [term, meaningTh] of THAI_ACADEMIC_TERM_GLOSSARY) {
    if (found.length >= maxPairs) break;
    if (text.includes(term) && !seenKeys.has(term)) {
      seenKeys.add(term);
      found.push({ term, meaningTh });
    }
  }

  return found;
}

/**
 * Translates an English sentence / choice / sign into readable Thai
 * using phrase-first substitution plus clean word glossing where needed.
 */
export function translateEnglishLineToThai(rawText: string): string {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  // Direct high-confidence full-sentence templates for common O-NET / M.1 patterns
  const lower = cleaned.toLowerCase();

  // Handle dialogue speaker tags cleanly (e.g., Tourist: "...", Mali: "...")
  if (/^[A-Za-z][A-Za-z\s]{1,18}:\s*/.test(cleaned) && cleaned.includes('\n')) {
    return rawText
      .split(/\n+/)
      .map((line) => translateEnglishLineToThai(line))
      .filter(Boolean)
      .join(' | ');
  }

  let working = cleaned;

  // Replace known English phrases first (longest match)
  for (const [phrase, meaningTh] of ENGLISH_PHRASE_DICT) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, 'gi');
    if (re.test(working)) {
      working = working.replace(re, ` ${meaningTh} `);
    }
  }

  // Translate remaining single English words into Thai meanings
  working = working.replace(/[A-Za-z][A-Za-z'-]{1,}/g, (token) => {
    const key = token.toLowerCase().replace(/^['-]+|['-]+$/g, '');
    if (ENGLISH_WORD_DICT[key]) return ENGLISH_WORD_DICT[key];
    // Handle common filler words cleanly when surrounded by Thai translations
    if (key === 'the' || key === 'a' || key === 'an') return '';
    if (key === 'is' || key === 'am' || key === 'are') return 'คือ/อยู่';
    if (key === 'was' || key === 'were') return 'เคยเป็น/อยู่';
    if (key === 'to') return 'ไปยัง/เพื่อ';
    if (key === 'of') return 'ของ';
    if (key === 'in') return 'ใน';
    if (key === 'on') return 'บน';
    if (key === 'at') return 'ที่';
    if (key === 'for') return 'สำหรับ/เป็นเวลา';
    if (key === 'from') return 'จาก';
    if (key === 'with') return 'ด้วย/กับ';
    if (key === 'by') return 'โดย';
    if (key === 'about') return 'เกี่ยวกับ';
    if (key === 'not') return 'ไม่';
    if (key === 'no') return 'ไม่/ห้าม';
    if (key === 'yes') return 'ใช่';
    if (key === 'there') return 'มี/ที่นั่น';
    if (key === 'into') return 'เข้าไปใน';
    if (key === 'onto') return 'ลงบน';
    if (key === 'across') return 'ข้าม';
    if (key === 'through') return 'ผ่าน';
    if (key === 'under') return 'ใต้';
    if (key === 'over') return 'เหนือ/ข้าม';
    // Try morphological stems
    const stems = [
      key.endsWith('ies') ? `${key.slice(0, -3)}y` : '',
      key.endsWith('es') ? key.slice(0, -2) : '',
      key.endsWith('s') ? key.slice(0, -1) : '',
      key.endsWith('ied') ? `${key.slice(0, -3)}y` : '',
      key.endsWith('ed') ? key.slice(0, -2) : '',
      key.endsWith('ed') ? key.slice(0, -1) : '',
      key.endsWith('ing') ? key.slice(0, -3) : '',
      key.endsWith('ing') ? `${key.slice(0, -3)}e` : '',
    ].filter((s) => s.length >= 2);
    for (const s of stems) {
      if (ENGLISH_WORD_DICT[s]) return ENGLISH_WORD_DICT[s];
    }
    // Proper nouns (names like Mali, Ploy, Khao Yai) stay intact
    return token;
  });

  // Polish spacing & blank markers
  working = working
    .replace(/_{2,}/g, ' [___ช่องว่าง___] ')
    .replace(/\s+([,.:;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // If still almost identical to lower original, return glossary hint instead
  if (working.toLowerCase() === lower) {
    const pairs = extractGlossaryPairs(cleaned, 4);
    if (pairs.length > 0) {
      return pairs.map((p) => `${p.term} = ${p.meaningTh}`).join(' · ');
    }
  }

  return working;
}

/**
 * Translates mathematical expressions & symbols inside a Thai/Math explanation into spoken Thai
 * so every calculation step is crystal-clear for young learners.
 */
function verbalizeMathSymbolsToThai(text: string): string {
  let out = text;
  // Convert fractions like 3/4 (not dates/codes) into spoken Thai "เศษ 3 ส่วน 4"
  out = out.replace(/(?<![A-Za-z0-9/])(\d{1,3})\/(\d{1,3})(?![A-Za-z0-9/])/g, 'เศษ $1 ส่วน $2');
  // Convert operators cleanly
  out = out.replace(/\s*×\s*/g, ' คูณ ');
  out = out.replace(/\s*÷\s*/g, ' หารด้วย ');
  out = out.replace(/\s*=\s*/g, ' เท่ากับ ');
  out = out.replace(/\s*\+\s*/g, ' บวก ');
  out = out.replace(/\s*[−–]\s*/g, ' ลบ ');
  out = out.replace(/(\d)\s*-\s*(\d)/g, '$1 ลบ $2');
  out = out.replace(/°/g, ' องศา');
  out = out.replace(/%/g, ' เปอร์เซ็นต์');
  out = out.replace(/²/g, ' ยกกำลังสอง');
  out = out.replace(/³/g, ' ยกกำลังสาม');
  out = out.replace(/π/g, ' พาย (≈ 22/7 หรือ 3.14)');
  out = out.replace(/\s*≥\s*/g, ' มากกว่าหรือเท่ากับ ');
  out = out.replace(/\s*≤\s*/g, ' น้อยกว่าหรือเท่ากับ ');
  out = out.replace(/\s*>\s*/g, ' มากกว่า ');
  out = out.replace(/\s*<\s*/g, ' น้อยกว่า ');
  out = out.replace(/ลบ\.ซม\./g, 'ลูกบาศก์เซนติเมตร');
  out = out.replace(/ตร\.ซม\./g, 'ตารางเซนติเมตร');
  out = out.replace(/ตร\.ม\./g, 'ตารางเมตร');
  out = out.replace(/ซม\./g, 'เซนติเมตร');
  out = out.replace(/กม\./g, 'กิโลเมตร');
  out = out.replace(/กก\./g, 'กิโลกรัม');
  out = out.replace(/\s{2,}/g, ' ').trim();
  return out;
}

const STEP_ROLE_THAI_INTROS: Record<SubjectKey, readonly string[]> = {
  math: [
    'แปลโจทย์ขั้นนี้เป็นวิธีคิด: ',
    'แปลสมการและตัวเลขเป็นคำพูด: ',
    'แปลผลลัพธ์ที่ได้ให้เข้าใจง่าย: ',
    'สรุปความหมายคำตอบขั้นสุดท้าย: ',
  ],
  science: [
    'แปลหลักวิทยาศาสตร์ขั้นนี้: ',
    'แปลเหตุและผลที่เกิดขึ้น: ',
    'แปลข้อสรุปจากการสังเกต: ',
    'สรุปความหมายคำตอบที่ถูกต้อง: ',
  ],
  english: [
    'แปลความหมายภาษาอังกฤษในขั้นนี้: ',
    'แปลหลักไวยากรณ์/สำนวนที่ใช้: ',
    'แปลเพื่อเทียบความหมายกับโจทย์: ',
    'สรุปคำแปลของคำตอบที่ถูกต้อง: ',
  ],
  thai: [
    'แปลความหมายและหลักภาษาขั้นนี้: ',
    'แปลการวิเคราะห์คำ/ประโยค: ',
    'แปลเหตุผลที่ตัดตัวเลือกอื่นออก: ',
    'สรุปความหมายคำตอบที่ถูกต้อง: ',
  ],
  social: [
    'แปลสาระสำคัญในขั้นนี้: ',
    'แปลความเชื่อมโยงกับเหตุการณ์/กติกา: ',
    'แปลข้อสรุปให้เข้าใจง่าย: ',
    'สรุปคำตอบที่ถูกต้อง: ',
  ],
  aptitude: [
    'แปลกติกา/รูปแบบของโจทย์ขั้นนี้: ',
    'แปลความสัมพันธ์ทีละขั้น: ',
    'แปลการตรวจคำตอบให้ตรงเงื่อนไข: ',
    'สรุปความหมายคำตอบที่ถูกต้อง: ',
  ],
};

/**
 * Generates a guaranteed, helpful Thai translation / plain-language reading for EVERY single step.
 */
export function translateStepToThai(params: {
  stepText: string;
  stepIndex: number;
  subject?: SubjectKey;
  isFinalStep?: boolean;
}): StepTranslation {
  const { stepText, stepIndex, subject, isFinalStep } = params;
  const raw = stepText.trim();
  const hasEnglish = /[A-Za-z]{2,}/.test(raw);
  const vocabPairs = extractGlossaryPairs(raw, 5);

  const intros = subject
    ? STEP_ROLE_THAI_INTROS[subject]
    : [
        'แปลความหมายขั้นนี้: ',
        'แปลวิธีคิดให้เข้าใจง่าย: ',
        'แปลผลลัพธ์ที่ได้: ',
        'สรุปความหมายคำตอบ: ',
      ];
  const prefix = isFinalStep
    ? intros[intros.length - 1]
    : intros[Math.min(stepIndex, intros.length - 1)];

  // 1) If the step contains quoted English text (e.g., "Go straight ahead..."), translate the English inline!
  let translatedBody = raw;
  if (hasEnglish) {
    // Translate quoted English phrases inline with "(แปลว่า: ...)"
    translatedBody = translatedBody.replace(/"([^"]*[A-Za-z]{2,}[^"]*)"/g, (_match, inner: string) => {
      const th = translateEnglishLineToThai(inner);
      return th && th.toLowerCase() !== inner.toLowerCase() ? `“${inner}” (แปลว่า: ${th})` : `“${inner}”`;
    });

    // If the entire step is predominantly English (>45% Latin letters), translate the whole line cleanly
    const latinChars = (raw.match(/[A-Za-z]/g) ?? []).length;
    const thaiChars = (raw.match(/[ก-๛]/g) ?? []).length;
    if (latinChars > thaiChars) {
      translatedBody = translateEnglishLineToThai(raw);
    } else if (translatedBody === raw) {
      // Inline-translate standalone English grammar/vocab expressions
      for (const pair of vocabPairs) {
        if (/^[A-Za-z]/.test(pair.term)) {
          const escaped = pair.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, 'i');
          if (re.test(translatedBody) && !translatedBody.includes(pair.meaningTh)) {
            translatedBody = translatedBody.replace(re, `${pair.term} (${pair.meaningTh})`);
          }
        }
      }
    }
  }

  // 2) Verbalize math expressions / scientific symbols into plain Thai words
  const hasMathSymbols = /[×÷=°%²³π≤≥<>−]|(\d\/\d)|ลบ\.ซม\.|ตร\.ซม\.|ซม\.|กม\./.test(translatedBody);
  if (hasMathSymbols) {
    translatedBody = verbalizeMathSymbolsToThai(translatedBody);
  }

  // 3) Expand Thai academic terms inline if not already expanded
  if (translatedBody === raw) {
    for (const pair of vocabPairs) {
      if (!/^[A-Za-z]/.test(pair.term) && translatedBody.includes(pair.term)) {
        translatedBody = translatedBody.replace(pair.term, `${pair.term} [${pair.meaningTh}]`);
        break;
      }
    }
  }

  // 4) Gently soften formal Thai connectors so the translation reads like a friendly tutor translating each step
  if (translatedBody === raw) {
    translatedBody = raw
      .replace(/ดังนั้น/g, 'หมายความว่าสรุปได้คือ')
      .replace(/เพราะฉะนั้น/g, 'จึงแปลผลได้ว่า')
      .replace(/เนื่องจาก/g, 'เป็นเพราะว่า')
      .replace(/สอดคล้องกับ/g, 'ตรงกันกับ')
      .replace(/พิจารณา/g, 'ให้ลองดูที่');
  }

  const plainThai = `${prefix}${translatedBody}`;

  return {
    plainThai,
    vocabPairs,
    hasEnglish,
  };
}

/**
 * Builds a complete Thai translation pack for the question stem and choices (especially for English questions).
 */
export function buildQuestionTranslationPack(params: {
  question?: string;
  choices?: readonly string[];
  correctIndex?: number | null;
  subject?: SubjectKey;
}): QuestionTranslationPack {
  const { question, choices, correctIndex, subject } = params;
  const qText = (question ?? '').trim();
  const questionHasEnglish = hasSignificantEnglish(qText);
  const choicesHaveEnglish = Boolean(
    choices && choices.some((c) => hasSignificantEnglish(c))
  );
  const hasEnglishContent = subject === 'english' || questionHasEnglish || choicesHaveEnglish;

  let questionTranslationTh: string | null = null;
  if (qText && (subject === 'english' || questionHasEnglish)) {
    const lines = qText
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const translatedLines = lines.map((line) => {
      const latinChars = (line.match(/[A-Za-z]/g) ?? []).length;
      const thaiChars = (line.match(/[ก-๛]/g) ?? []).length;
      if (latinChars >= thaiChars) {
        return translateEnglishLineToThai(line);
      }
      // Mixed Thai + English line: translate English phrases inline
      return line.replace(/"([^"]*[A-Za-z]{2,}[^"]*)"/g, (_m, inner: string) => {
        const th = translateEnglishLineToThai(inner);
        return th ? `“${inner}” (แปลว่า: ${th})` : `“${inner}”`;
      });
    });
    questionTranslationTh = translatedLines.join('\n');
  }

  const questionVocabPairs = qText ? extractGlossaryPairs(qText, 6) : [];

  const choiceTranslations: ChoiceTranslationItem[] = [];
  if (choices && choices.length > 0 && (subject === 'english' || choicesHaveEnglish)) {
    choices.forEach((choice, idx) => {
      const trimmed = choice.trim();
      if (!trimmed) return;
      const label = CHOICE_LABELS[idx] ?? String(idx + 1);
      const translated = hasSignificantEnglish(trimmed) || /[A-Za-z]{2,}/.test(trimmed)
        ? translateEnglishLineToThai(trimmed)
        : trimmed;
      choiceTranslations.push({
        label,
        original: trimmed,
        translationTh: translated || trimmed,
        isCorrect: typeof correctIndex === 'number' && idx === correctIndex,
      });
    });
  }

  return {
    hasEnglishContent,
    questionTranslationTh,
    questionVocabPairs,
    choiceTranslations,
  };
}
