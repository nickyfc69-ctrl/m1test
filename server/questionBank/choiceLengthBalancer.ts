import type { SubjectKey } from '../../src/types/exam.ts';

export interface ChoiceBalanceInput {
  id: string;
  subject: SubjectKey;
  question: string;
  choices: [string, string, string, string];
  correctIndex: number;
}

export interface ChoiceLengthBiasAssessment {
  hasBias: boolean;
  giveawayParenthetical: boolean;
  severeLengthRatio: boolean;
  ratio: number;
  reason: string | null;
}

/**
 * Exempts English Error-Identification questions whose choices represent underlined
 * sentence segments like "(A) Although", "(B) the math puzzle", "(C) was very difficult,".
 */
export function isErrorIdChoiceSet(choices: readonly string[]): boolean {
  return choices.length === 4 && choices.every((c) => /^\([A-D]\)/i.test(c.trim()));
}

/**
 * Strips explanatory parenthetical glosses (>= 4 chars) while preserving chemical formulas,
 * physics/math symbols, units, and option prefixes.
 */
function stripGiveawayParenthetical(choice: string): string {
  return choice
    .replace(
      /\s*\((?!CO₂|O₂|N₂|H₂O|NaCl|CO2|O2|N2|H2O|[A-Za-z0-9.,\s°%+\-×÷/=]{1,6}\))([^()]{4,})\)/g,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Hand-curated, academically verified choice rewrites for the highest-ratio outliers
 * where simple clause trimming alone is insufficient (preserving exact correctIndex & meaning).
 */
const CURATED_BALANCED_CHOICES: Record<string, [string, string, string, string]> = {
  'q-sci-064': [
    'ใช้แม่เหล็กดูด → ระเหิดลูกเหม็น → ละลายกรองทราย → ระเหยแห้ง',
    'ละลายน้ำก่อน → กรองทราย → ใช้แม่เหล็กดูด → กลั่นลำดับส่วน',
    'ระเหยแห้งก่อน → กรองทราย → ใช้แม่เหล็กดูด → ระเหิดลูกเหม็น',
    'กรองด้วยกระดาษกรอง → ใช้กรวยแยก → ตกผลึก → ระเหิดลูกเหม็น',
  ],
  'q-eng-020': [
    "Congratulations! I'm so proud of you.",
    "Never mind, maybe you'll win next time.",
    "I'm really sorry to hear that happened.",
    'Get well soon and take plenty of rest.',
  ],
  'q-eng-034': [
    'Yes, a bowl of noodle soup and iced tea, please.',
    'Yes, I ordered a new science textbook online.',
    'No, the restaurant kitchen is very clean today.',
    'Thank you, I am a sixth-grade student here.',
  ],
  'q-tha-044': [
    'ทรงเสด็จพระราชดำเนินไปต่างจังหวัด',
    'ทรงพระกรุณาโปรดเกล้าฯ และเสด็จพระราชดำเนิน',
    'ทรงบรรทมหลับตั้งแต่หัวค่ำทุกวัน',
    'ทรงตรัสสอบถามข่าวคราวกับประชาชน',
  ],
  'q-dt-apt-026': [
    'ตักเต็มเหยือก 3 ลิตรสองครั้งแล้วเทรวมลงเหยือก 5 ลิตร จะได้น้ำ 4 ลิตรทันที',
    'ตวง 5 ลิตรเทใส่ 3 ลิตร เหลือ 2 ลิตรย้ายไปเหยือก 3 ลิตร แล้วตัก 5 ลิตรเทเติมอีก 1 ลิตร',
    'ตักน้ำครึ่งเหยือก 5 ลิตรด้วยสายตาแล้วเทเติมจากเหยือก 3 ลิตรให้ใกล้เคียง 4 ลิตร',
    'ไม่สามารถตวงน้ำให้ได้ 4 ลิตรอย่างแม่นยำจากเหยือกขนาด 5 ลิตรและ 3 ลิตรได้',
  ],
  'q-dt-apt-064': [
    'คว่ำอัน 4 นาทีสองครั้งต่อเนื่องกัน แล้วนับในใจเพิ่มอีก 1 นาทีให้ครบ 9 นาที',
    'คว่ำอัน 7 นาทีจนหมดแล้วเริ่มใหม่ โดยหยุดจับเวลาตอนทรายไหลลงไปครึ่งหนึ่ง',
    'ไม่สามารถจับเวลาต้มไข่ให้ได้พอดี 9 นาทีจากนาฬิกาทรายขนาด 4 และ 7 นาทีได้',
    'คว่ำพร้อมกัน พลิกอัน 4 นาทีตอนนาทีที่ 4 พลิกอัน 7 นาทีตอนนาทีที่ 7 และพลิกกลับตอนนาทีที่ 8',
  ],
  'q-stem-gif-080': [
    'ตวง 5 ลิตรเทใส่ 3 ลิตร ย้ายน้ำ 2 ลิตรที่เหลือลงถัง 3 ลิตร แล้วตัก 5 ลิตรเทเติมให้เต็มถัง 3 ลิตร',
    'ตักเต็มถัง 3 ลิตรแล้วเทใส่ถัง 5 ลิตร ทำซ้ำ 2 ครั้งต่อเนื่องกันจะได้น้ำ 4 ลิตรในถังใหญ่',
    'ตักน้ำครึ่งถัง 5 ลิตรผสมกับครึ่งถัง 3 ลิตรโดยกะด้วยสายตาให้ใกล้เคียง 4 ลิตรมากที่สุด',
    'ไม่สามารถตวงน้ำให้ได้ 4 ลิตรอย่างแม่นยำด้วยถังขนาด 5 ลิตรและ 3 ลิตรที่ไม่มีขีดวัดได้',
  ],
  'q-dt-eng-051': [
    'You broke the model, so I am going home right now.',
    "Don't panic. Let's reinforce the base with extra tape now.",
    "I don't really enjoy school science fairs anyway.",
    "That's wonderful news! Congratulations on winning!",
  ],
  'q-dt-eng-066': [
    'That is honestly the worst design idea I have ever heard.',
    'I refuse to work with you on this poster project anymore.',
    'Nice color, though dark navy text may be easier to read.',
    'Yes, yellow on white is invisible, so let us quit now.',
  ],
  'q-ep-eng-045': [
    "You obviously weren't listening to a single word we said earlier.",
    'Actually, banning every digital device in Thailand might be simpler.',
    'With respect, we support educational tablets and only restrict games.',
    'We retract our entire speech because tablets are too hard to debate.',
  ],
  'q-stem-gif-054': [
    'ดวงจันทร์มีขนาดหดเล็กลงกว่าปกติในช่วงฤดูร้อนของโลก',
    'ดวงจันทร์อยู่ห่างโลกมากจนกรวยเงามืดทอดไปไม่ถึงผิวโลก',
    'ชั้นบรรยากาศของโลกหักเหแสงรอบเงาไปตกบนผิวดวงจันทร์',
    'ดวงจันทร์หมุนรอบตัวเองเร็วขึ้นจึงบังดวงอาทิตย์ไม่สนิท',
  ],
  'q-stem-gif-059': [
    'น้ำทะเลสะท้อนแสงอาทิตย์ได้หมดจึงมีอุณหภูมิคงที่ตลอดวัน',
    'พื้นดินรับและคายความร้อนเร็วกว่าน้ำทะเล ทำให้อากาศถ่ายเทสลับกัน',
    'แรงดึงดูดของดวงจันทร์ดึงมวลอากาศเข้าหาฝั่งในตอนกลางวัน',
    'คลื่นในทะเลผลักดันอากาศเข้าสู่ชายฝั่งเฉพาะช่วงมีแสงแดด',
  ],
  'q-dt-soc-083': [
    'เพราะภาคกลางตอนล่างเป็นเทือกเขาหินแกรนิตสูงชันที่สุดในประเทศ',
    'เพราะภาคกลางตอนล่างไม่มีแม่น้ำไหลผ่านจึงต้องขุดคลองชลประทาน',
    'เพราะฝนตกหนักเฉพาะในเขตจังหวัดสมุทรปราการเพียงจังหวัดเดียว',
    'เพราะเป็นที่ราบลุ่มดินตะกอนอุดมสมบูรณ์และต่ำใกล้ระดับน้ำทะเล',
  ],
  'q-dt-sci-012': [
    'ดาวฤกษ์ดับและติดไฟสลับกันทุกวินาทีบนท้องฟ้า',
    'ดาวฤกษ์เห็นเป็นจุดแสงเล็กมาก แสงจึงหักเหผ่านบรรยากาศชัดกว่า',
    'ดาวเคราะห์มีแสงสว่างในตัวเองคงที่กว่าดาวฤกษ์มาก',
    'ดวงจันทร์สะท้อนแสงไปยังดาวเคราะห์ทำให้แสงดูนิ่งกว่า',
  ],
  'q-dt-sci-028': [
    'การหักเหของแสงเมื่อผ่านตัวกลางความหนาแน่นต่างกัน',
    'การสะท้อนของแสงบนผิวแก้วพลาสติกใส',
    'การดูดกลืนแสงสีแดงโดยโมเลกุลของน้ำ',
    'การกระจายแสงขาวออกเป็นสเปกตรัมสีรุ้ง 7 สี',
  ],
  'q-dt-sci-037': [
    'ผ้าขนหนูผลิตความเย็นออกมาหล่อเลี้ยงก้อนน้ำแข็งตลอดเวลา',
    'ผ้าขนหนูแห้งกักเก็บอากาศเป็นฉนวนกันความร้อนภายนอก',
    'อะลูมิเนียมฟอยล์เป็นฉนวนความร้อนที่ดีกว่าผ้าขนหนูแห้ง',
    'ผ้าขนหนูดูดซับน้ำแข็งให้คงรูปเป็นของแข็งถาวร',
  ],
  'q-dt-tha-037': [
    'ใช้คำราชาศัพท์ผิดระดับกับคำว่าสุนัขในประโยค',
    'ขาดคำสันธานเชื่อมประโยคความซ้อนให้สมบูรณ์',
    'ตีความได้ 2 แบบ ควรแก้ให้ชัดว่าใครเป็นผู้ขับรถ',
    'ไม่กำกวมเลยเพราะมีคำกริยาสำคัญเพียงตัวเดียว',
  ],
  'q-dt-tha-080': [
    'เพราะมีคำบอกเวลาว่า "เมื่อคืนนี้" อยู่ท้ายประโยค',
    'ประโยคนี้ไม่ใช่ประโยคกรรมเพราะตำรวจเป็นผู้จับกุม',
    'เพราะนำผู้ถูกกระทำเป็นประธาน แก้เป็น "ตำรวจจับกุมโจรใจร้ายเมื่อคืนนี้"',
    'เปลี่ยนเป็นกรรตุวาจกได้ว่า "โจรใจร้ายจับกุมตำรวจได้เมื่อคืนนี้"',
  ],
  'q-dt-tha-091': [
    'ใช้ย่อคำยาวให้สั้นลง เช่น กรุงเทพฯ',
    'ใช้บอกให้อ่านซ้ำคำที่อยู่ข้างหน้า',
    'ครอบคำพูดโดยตรงหรือข้อความที่ยกมาเน้น',
    'ใช้คั่นตัวเลขจำนวนมากทุกสามหลัก',
  ],
  'q-dt-soc-033': [
    'ศาลฎีกาแผนกคดีอาญา',
    'องค์การบริหารส่วนตำบลหรือเทศบาล',
    'กระทรวงการต่างประเทศ',
    'ธนาคารแห่งประเทศไทย',
  ],
  'q-p5-sci-x009': [
    'ภาวะปรสิต (+,-)',
    'ภาวะอิงอาศัย (+,0)',
    'ภาวะพึ่งพากัน (+,+)',
    'ภาวะได้ประโยชน์ร่วมกัน (+,+)',
  ],
  'q-p5-sci-x014': [
    'ผลิตแก๊สออกซิเจนแทนต้นไม้ทั้งหมดในป่า',
    'ล่าสัตว์ขนาดใหญ่ในระบบนิเวศเป็นอาหาร',
    'ป้องกันไม่ให้ใบไม้ร่วงหล่นลงสู่พื้นดิน',
    'ย่อยสลายซากสิ่งมีชีวิตคืนแร่ธาตุสู่ดิน',
  ],
  'q-p5-sci-x022': [
    'เด็กชายต้นฝึกยิ้มทุกวันจนเกิดลักยิ้มเอง',
    'ลักยิ้มเป็นโรคติดต่อที่แพร่ผ่านทางอากาศ',
    'เป็นเรื่องบังเอิญที่ไม่เกี่ยวกับพันธุกรรม',
    'ยีนลักยิ้มแฝงจากแม่ถ่ายทอดข้ามรุ่นมาได้',
  ],
  'q-p5-sci-x032': [
    'ทิศเหนือ (ตามทิศกล่อง)',
    'ทิศใต้ (ต้านทิศเคลื่อนที่)',
    'พุ่งขึ้นสู่ท้องฟ้า',
    'พุ่งลงใต้พื้นดิน',
  ],
  'q-p5-sci-x049': [
    'ให้เส้นด้ายสั่นสะเทือนส่งต่อคลื่นเสียงได้ดี',
    'ป้องกันไม่ให้กระแสไฟฟ้าไหลย้อนกลับทางเดิม',
    'เพื่อให้แสงสะท้อนเดินทางไปตามแนวเส้นด้าย',
    'เพื่อให้เส้นด้ายขาดออกเป็นสองท่อนได้ง่ายขึ้น',
  ],
  'q-p5-sci-x053': [
    'การควบแน่นของไอน้ำในอากาศรอบแก้วเย็น',
    'น้ำแข็งซึมทะลุเนื้อแก้วออกมาด้านนอก',
    'น้ำในแก้วระเหยแล้วกระโดดข้ามขอบแก้ว',
    'การหลอมเหลวของเนื้อแก้วเมื่อเย็นจัด',
  ],
  'q-p5-sci-x063': [
    'รดน้ำรั้วเหล็กเป็นประจำทุกเช้าเย็น',
    'แช่รั้วเหล็กไว้ในสารละลายน้ำเกลือ',
    'ทาสีเคลือบผิวหรือชุบสังกะสีกันความชื้น',
    'ขูดสีเดิมออกให้เห็นเนื้อเหล็กเปลือย',
  ],
  'q-p5-sci-x067': [
    'การควบแน่นของเกลือแกงในอากาศ',
    'การเผาไหม้เกลือให้กลายเป็นแก๊ส',
    'การระเหยของน้ำด้วยแสงอาทิตย์จนตกผลึก',
    'การแข็งตัวของน้ำทะเลที่อุณหภูมิ 0°C',
  ],
  'q-p5-sci-x085': [
    'เริ่มจากทิศเหนือ (0°) วัดตามเข็มนาฬิกา',
    'เริ่มจากทิศใต้ (0°) วัดทวนเข็มนาฬิกา',
    'เริ่มจากจุดเหนือศีรษะลงสู่แนวขอบฟ้า',
    'เริ่มจากทิศตะวันออก (0°) ไปทางทิศเหนือ',
  ],
  'q-p4-sci-x066': [
    'สายเคเบิลเหล็กและเชือกไนลอน',
    'กระดาษทิชชูสำหรับซับน้ำ',
    'ไส้ดินสอและแท่งชอล์กเขียนกระดาน',
    'แก้วน้ำคริสตัลเนื้อบางใส',
  ],
  'q-p4-sci-x071': [
    'ยางลบดินสอ',
    'ไม้บรรทัดพลาสติก',
    'หลอดกาแฟพลาสติก',
    'คลิปหนีบกระดาษโลหะ',
  ],
  'q-p4-mat-x092': [
    'เมื่อข้อมูลทุกค่ามีจำนวนมากและใกล้เคียงกัน',
    'เมื่อข้อมูลทุกแท่งมีค่าเป็นศูนย์ทั้งหมด',
    'เพื่อซ่อนข้อมูลที่มีค่าน้อยที่สุดออกไป',
    'เพื่อไม่ต้องเขียนชื่อกำกับแกนแผนภูมิ',
  ],
};

/**
 * Deterministically balances overly verbose correct choices & strips giveaway parentheticals
 * while preserving 100% academic accuracy, unique choices, and the original correctIndex.
 */
export function balanceQuestionChoices(input: ChoiceBalanceInput): {
  choices: [string, string, string, string];
  changed: boolean;
} {
  const curated = CURATED_BALANCED_CHOICES[input.id];
  if (curated) {
    const same = curated.every((val, i) => val === input.choices[i]);
    return { choices: [...curated] as [string, string, string, string], changed: !same };
  }

  const choices = [...input.choices] as [string, string, string, string];
  if (isErrorIdChoiceSet(choices)) {
    return { choices, changed: false };
  }

  const idx = input.correctIndex;
  if (idx < 0 || idx > 3) {
    return { choices, changed: false };
  }

  const origC = choices[idx];
  const distractors = choices.filter((_, i) => i !== idx);
  const avgD = distractors.reduce((sum, x) => sum + x.length, 0) / 3;
  const dLower = new Set(distractors.map((x) => x.trim().toLowerCase()));
  const asksPair = /(คู่ใด|2\s*(อย่าง|ชนิด|แห่ง|ข้อ|ประการ)|ทั้งสอง|สองอย่าง|สองชนิด|และ.*คือ)/.test(
    input.question
  );

  const isSafe = (candidate: string): boolean => {
    const trimmed = candidate.replace(/[,;:\-–—\s]+$/, '').trim();
    if (trimmed.length < 3) return false;
    const lower = trimmed.toLowerCase();
    if (dLower.has(lower)) return false;
    if (trimmed.length < 10 && distractors.some((x) => x.toLowerCase().includes(lower))) {
      return false;
    }
    return true;
  };

  let c = origC;

  // Pass 1: Strip giveaway parenthetical glosses ONLY present on the correct choice
  const distractorHasParenGloss = distractors.some((x) => /\([^()]{4,}\)/.test(x));
  if (!distractorHasParenGloss && /\([^()]{4,}\)/.test(c)) {
    const stripped = stripGiveawayParenthetical(c);
    if (isSafe(stripped)) {
      c = stripped;
    }
  }

  // Pass 2: Strip trailing examples (' เช่น ...', ' ได้แก่ ...', ' อาทิ ...') when distractors lack them
  if (
    c.length > 28 &&
    avgD > 0 &&
    c.length / avgD > 1.4 &&
    !distractors.some((x) => /(เช่น|ได้แก่|อาทิ)/.test(x))
  ) {
    const noEx = c.replace(/[, ]*(?:เช่น|ได้แก่|อาทิ)\s+.+$/, '').trim();
    if (noEx.length >= 12 && isSafe(noEx)) {
      c = noEx;
    }
  }

  // Pass 3: Trim space-preceded secondary explanation/consequence clause after char 12
  const spacedSecondaryRe =
    /\s+(?:ทำให้|ส่งผลให้|จึง|ส่วน|โดยที่|โดยเฉพาะ|เพื่อให้|เพื่อป้องกัน|เพื่อช่วย|เพื่อไม่ให้|เนื่องจาก|เพราะว่า|เพราะ|ซึ่งเป็น|ซึ่งช่วย|ซึ่งทำ|ซึ่งเกิด|อันเป็น|อันเกิด|อันโดดเด่น|และช่วย|และทำ|และส่งผล|และเป็น|และสามารถ|ที่ส่ง|ที่เกิด|ที่ช่วย|ที่ทำ|เมื่อเกิด|เมื่อมี|แต่|ทำหน้าที่|ควรแก้เป็น|เปลี่ยนเป็น)/;
  if (c.length > Math.max(28, avgD * 1.48) && c.length > 14) {
    const m = c.slice(12).match(spacedSecondaryRe);
    if (m && typeof m.index === 'number') {
      const cand = c.slice(0, 12 + m.index).replace(/[,;:\-–—\s]+$/, '').trim();
      if (cand.length >= 12 && cand.length < c.length - 6 && isSafe(cand)) {
        c = cand;
      }
    }
  }

  // Pass 4: Trim unspaced secondary explanation/consequence clause after char 16
  const unspacedSecondaryRe =
    /(?:ทำให้|ส่งผลให้|จึงทำให้|จึงเกิด|จึงช่วย|จึงเป็น|เพื่อป้องกัน|เพื่อช่วย|เพื่อให้|เพื่อกระตุ้น|เนื่องจาก|เพราะว่า|เพราะ|ซึ่งเป็น|ซึ่งช่วย|ซึ่งทำ|อันเป็น|อันโดดเด่น|เมื่อแสง|เมื่อเดินทาง)/;
  if (c.length > Math.max(30, avgD * 1.48) && c.length > 18) {
    const m = c.slice(16).match(unspacedSecondaryRe);
    if (m && typeof m.index === 'number') {
      const cand = c.slice(0, 16 + m.index).replace(/[,;:\-–—\s]+$/, '').trim();
      if (cand.length >= 16 && cand.length < c.length - 6 && isSafe(cand)) {
        c = cand;
      }
    }
  }

  // Pass 5: Trim non-pair trailing 'และ...' clause when still > 1.65x longer
  if (!asksPair && c.length > Math.max(34, avgD * 1.65)) {
    const idxAnd = c.indexOf('และ', 18);
    if (idxAnd >= 18 && c.length - idxAnd >= 12) {
      const cand = c.slice(0, idxAnd).replace(/[,;:\-–—\s]+$/, '').trim();
      if (cand.length >= 16 && isSafe(cand)) {
        c = cand;
      }
    }
  }

  // Pass 6: Trim verbose English secondary clause after '; ' / ', which ' / ' because '
  if (input.subject === 'english' && c.length > Math.max(34, avgD * 1.65)) {
    const m = c.slice(16).match(/(?:;\s+|,\s+which\s+|,\s+so\s+|\s+because\s+)/i);
    if (m && typeof m.index === 'number') {
      const cand = c.slice(0, 16 + m.index).trim();
      const endChar = /[.?!]$/.test(origC) ? origC.slice(-1) : '';
      const withPunct = endChar && !/[.?!]$/.test(cand) ? `${cand}${endChar}` : cand;
      if (withPunct.length >= 14 && isSafe(withPunct)) {
        c = withPunct;
      }
    }
  }

  choices[idx] = c;
  return { choices, changed: c !== origC };
}

/**
 * Psychometric Choice Length Bias detector for Academic QC.
 * Flags questions where the correct choice contains an exclusive parenthetical hint
 * or is dramatically longer than the average distractor (> 1.85x and > 28 chars).
 */
export function assessChoiceLengthBias(input: {
  choices: readonly string[];
  correctIndex: number;
}): ChoiceLengthBiasAssessment {
  if (
    !Array.isArray(input.choices) ||
    input.choices.length !== 4 ||
    input.correctIndex < 0 ||
    input.correctIndex > 3 ||
    isErrorIdChoiceSet(input.choices)
  ) {
    return {
      hasBias: false,
      giveawayParenthetical: false,
      severeLengthRatio: false,
      ratio: 1,
      reason: null,
    };
  }

  const c = input.choices[input.correctIndex] ?? '';
  const distractors = input.choices.filter((_, i) => i !== input.correctIndex);
  const avgD = distractors.reduce((sum, x) => sum + x.length, 0) / 3;
  const ratio = avgD > 0 ? Number((c.length / avgD).toFixed(2)) : 1;

  // Check exclusive explanatory parenthetical gloss ONLY on the correct choice
  const stripped = stripGiveawayParenthetical(c);
  const giveawayParenthetical =
    stripped !== c &&
    distractors.every((d) => stripGiveawayParenthetical(d) === d);

  const severeLengthRatio = c.length > 28 && avgD > 0 && c.length / avgD > 1.85;
  const hasBias = giveawayParenthetical || severeLengthRatio;

  let reason: string | null = null;
  if (giveawayParenthetical && severeLengthRatio) {
    reason = `Choice Length Bias: correct choice has exclusive parenthetical gloss and is ${ratio}x longer than distractors`;
  } else if (giveawayParenthetical) {
    reason = 'Choice Length Bias: correct choice contains an exclusive parenthetical gloss not present in distractors';
  } else if (severeLengthRatio) {
    reason = `Choice Length Bias: correct choice (${c.length} chars) is ${ratio}x longer than average distractors (${Math.round(avgD)} chars)`;
  }

  return {
    hasBias,
    giveawayParenthetical,
    severeLengthRatio,
    ratio,
    reason,
  };
}
