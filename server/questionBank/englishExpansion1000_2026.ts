import type { Difficulty, GradeLevel, ProtectedQuestion } from '../../src/types/exam.ts';

/**
 * EXPANSION_1000_2026_ENGLISH — 300 new original English questions
 * (P4=150, P5=140, P6=10) to rebalance the existing 700-item English bank
 * (P4=182, P5=176, P6=342) toward 1,000 items.
 * Difficulty: BASIC=60, NORMAL=105 (MEDIUM), HARD=90, EXPERT=45.
 * Correct-answer positions are assigned deterministically via SLOT_SEQUENCE:
 * A=75, B=75, C=75, D=75.
 * Status: qcStatus REVIEW_REQUIRED pending qualified human academic review.
 * NOTE: this file is not yet wired into secureQuestionStore seeding;
 * integration (import + migration) is a separate step.
 */
interface CompactEnglishItem {
  id: string;
  code: string;
  gradeLevel: GradeLevel;
  topic: string;
  subtopic: string;
  difficulty: Difficulty;
  question: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  hint: string;
  sec: number;
}

const SLOT_SEQUENCE: ReadonlyArray<0 | 1 | 2 | 3> = [
  0, 2, 0, 3, 3, 2, 1, 0, 0, 0, 0, 2, 3, 2, 1, 2, 3, 0, 3, 0,
  3, 1, 0, 2, 2, 3, 1, 2, 1, 3, 0, 3, 3, 1, 0, 3, 3, 0, 3, 1,
  1, 0, 3, 2, 3, 3, 1, 0, 3, 2, 0, 2, 3, 3, 2, 2, 3, 2, 1, 1,
  1, 0, 2, 2, 3, 2, 0, 2, 2, 0, 2, 2, 3, 2, 0, 0, 2, 2, 1, 3,
  2, 0, 0, 3, 2, 3, 3, 0, 1, 1, 2, 3, 2, 1, 3, 1, 1, 2, 1, 1,
  1, 3, 2, 2, 1, 1, 3, 3, 2, 0, 3, 1, 3, 3, 3, 2, 2, 0, 2, 0,
  0, 1, 0, 1, 1, 1, 0, 0, 1, 1, 3, 2, 1, 1, 0, 2, 0, 0, 0, 2,
  2, 2, 1, 0, 0, 3, 3, 3, 1, 0, 1, 1, 0, 3, 0, 1, 1, 0, 2, 2,
  2, 1, 0, 3, 3, 1, 3, 3, 1, 3, 0, 2, 2, 3, 0, 2, 1, 0, 1, 3,
  3, 1, 1, 0, 1, 1, 2, 1, 3, 1, 0, 0, 1, 2, 0, 0, 2, 2, 0, 2,
  0, 1, 2, 2, 3, 1, 2, 3, 0, 3, 0, 3, 3, 2, 0, 3, 1, 2, 3, 0,
  3, 1, 3, 0, 3, 2, 0, 3, 0, 1, 3, 2, 3, 0, 3, 2, 1, 2, 2, 0,
  2, 2, 3, 3, 0, 2, 1, 1, 3, 0, 3, 0, 1, 0, 0, 1, 1, 1, 1, 1,
  2, 1, 3, 1, 3, 0, 1, 3, 2, 2, 2, 1, 2, 2, 3, 2, 0, 0, 3, 0,
  1, 0, 1, 3, 0, 2, 2, 1, 0, 3, 1, 2, 1, 0, 3, 1, 0, 0, 1, 2,
];

function makeChoices(
  correct: string,
  wrongs: [string, string, string],
  slot: number
): { choices: [string, string, string, string]; correctIndex: 0 | 1 | 2 | 3 } {
  const pos = (((slot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const arr: string[] = [];
  let wIdx = 0;
  for (let i = 0; i < 4; i += 1) {
    if (i === pos) {
      arr.push(correct);
    } else {
      arr.push(wrongs[wIdx++]);
    }
  }
  return { choices: arr as [string, string, string, string], correctIndex: pos };
}

const SECONDS_BY_DIFFICULTY: Record<Difficulty, number> = {
  BASIC: 45,
  NORMAL: 60,
  ADVANCED: 75,
  HARD: 80,
  EXPERT: 95,
};

const items: CompactEnglishItem[] = [];
let idx = 1;
const push = (
  gradeLevel: GradeLevel,
  topic: string,
  subtopic: string,
  difficulty: Difficulty,
  question: string,
  correct: string,
  wrongs: [string, string, string],
  explanation: string,
  hint: string
) => {
  const nStr = String(idx).padStart(3, '0');
  const { choices, correctIndex } = makeChoices(correct, wrongs, SLOT_SEQUENCE[idx - 1]);
  items.push({
    id: `q-x1000-eng-${nStr}`,
    code: `X1000-ENG-${nStr}`,
    gradeLevel,
    topic,
    subtopic,
    difficulty,
    question,
    choices,
    correctIndex,
    explanation,
    hint,
    sec: SECONDS_BY_DIFFICULTY[difficulty] + (topic.startsWith('Reading') ? 20 : 0),
  });
  idx += 1;
};


// ---- P4 (150 items) ----
push(
  "P4", "Vocabulary in Context", "Daily objects", "BASIC",
  "Niran puts his pencils and eraser inside his ______ before going to school.",
  "pencil case",
  ["water bottle", "school uniform", "lunch box"],
  "ดินสอและยางลบใส่ไว้ใน 'pencil case' (กล่องดินสอ) ส่วนขวดน้ำ ชุดนักเรียน และกล่องข้าวใส่ของเหล่านี้ไม่ได้ เป็นคำศัพท์ของใช้ในโรงเรียน (school supplies)",
  "นึกถึงของที่นักเรียนใช้เก็บเครื่องเขียน"
);
push(
  "P4", "Vocabulary in Context", "Weather", "BASIC",
  "The sky is dark and rain is falling heavily. Please take an ______ with you.",
  "umbrella",
  ["sandwich", "notebook", "bicycle"],
  "ฝนตกหนักจึงต้องพก 'umbrella' (ร่ม) เป็นคำศัพท์เกี่ยวกับสภาพอากาศ (weather vocabulary)",
  "ของที่ช่วยกันฝนเวลาเดินข้างนอก"
);
push(
  "P4", "Grammar: Verb to be", "Plural subject", "BASIC",
  "Look at the puppies in the garden. They ______ playing with a ball.",
  "are",
  ["is", "am", "be"],
  "ประธาน 'They' เป็นพหูพจน์ ใช้ verb to be รูปปัจจุบัน 'are' ตามด้วย V-ing เป็น Present Continuous",
  "ประธานหลายตัวในปัจจุบันใช้ verb to be ตัวใด"
);
push(
  "P4", "Grammar: Present Simple", "Third person -s", "BASIC",
  "Every Sunday, Grandma ______ fresh bread for our family.",
  "bakes",
  ["bake", "baking", "baked"],
  "กิจวัตรทุกวันอาทิตย์ใช้ Present Simple ประธานเอกพจน์ 'Grandma' กริยาต้องเติม s เป็น 'bakes'",
  "คำว่า every บอกกิจวัตร และประธานเป็นคนเดียว"
);
push(
  "P4", "Vocabulary in Context", "Animals", "BASIC",
  "A baby frog is called a ______. It lives in water and has a long tail.",
  "tadpole",
  ["kitten", "puppy", "chick"],
  "ลูกกบเรียกว่า 'tadpole' (ลูกอ๊อด) ส่วน kitten คือลูกแมว puppy ลูกสุนัข chick ลูกไก่ เป็นคำศัพท์ลูกสัตว์ (baby animals)",
  "ลูกของสัตว์ที่กระโดดและร้องอ๊บ ๆ"
);
push(
  "P4", "Grammar: Prepositions", "Place: between", "BASIC",
  "The post office is ______ the bank and the bakery on Main Street.",
  "between",
  ["under", "behind", "among"],
  "อยู่ระหว่างสถานที่สองแห่งใช้ 'between ... and ...' เป็นคำบุพบทบอกตำแหน่ง (preposition of place)",
  "มีสถานที่สองแห่งขนาบอยู่สองข้าง"
);
push(
  "P4", "Dialogue / Conversation", "Greetings", "BASIC",
  "Mali: Good morning, Teacher Anna. How are you today?\nTeacher: ______",
  "I am very well, thank you.",
  ["I am nine years old now.", "I go by bus every day.", "I like fried rice a lot."],
  "คำถาม 'How are you?' ถามสารทุกข์สุขดิบ ตอบว่า 'I am very well, thank you.' เป็นบทสนทนาทักทาย (greetings)",
  "ครูถูกถามว่าสบายดีไหม ไม่ได้ถามอายุหรืออาหาร"
);
push(
  "P4", "Vocabulary in Context", "Food", "BASIC",
  "Somchai is thirsty after football practice, so he drinks a glass of cold ______.",
  "water",
  ["rice", "bread", "noodles"],
  "กระหายน้ำจึงดื่ม 'water' (น้ำ) ส่วนข้าว ขนมปัง บะหมี่เป็นอาหารแห้ง เป็นคำศัพท์อาหารและเครื่องดื่ม",
  "สิ่งที่ดื่มจากแก้วเพื่อดับกระหาย"
);
push(
  "P4", "Grammar: Articles", "a / an", "BASIC",
  "Please pass me ______ orange from the fruit basket on the table.",
  "an",
  ["a", "many", "these"],
  "orange ขึ้นต้นด้วยเสียงสระ จึงใช้ 'an' นำหน้าคำนามเอกพจน์ เป็นกฎ articles a/an ตามเสียงต้นคำ",
  "ฟังเสียงแรกของคำผลไม้ชนิดนี้"
);
push(
  "P4", "Signs & Notices", "School sign", "BASIC",
  "A sign in the library says: “PLEASE BE QUIET.” What should students do?",
  "Speak softly or not at all.",
  ["Run around the shelves fast.", "Sing songs with their friends.", "Play ball games inside there."],
  "ป้าย 'PLEASE BE QUIET' หมายถึงกรุณาเงียบ จึงควรพูดเบา ๆ หรือไม่พูดเลย เป็นการอ่านป้ายประกาศ (signs)",
  "ป้ายในห้องสมุดขอให้ลดเสียง"
);
push(
  "P4", "Vocabulary in Context", "Opposites", "NORMAL",
  "The soup is too hot to eat now. Please wait until it becomes ______.",
  "cool",
  ["warmly", "spicy", "salty"],
  "ร้อนเกินไปต้องรอให้ 'cool' (เย็นลง) เป็นคำตรงข้าม (antonym) ของ hot ในบริบทนี้",
  "คำตรงข้ามของร้อนจัดจนกินไม่ได้"
);
push(
  "P4", "Grammar: Past Simple", "Regular verb -ed", "NORMAL",
  "Yesterday afternoon, we ______ our classroom windows before going home.",
  "cleaned",
  ["clean", "cleans", "cleaning"],
  "Yesterday บอกอดีต ใช้ Past Simple กริยาปกติ clean เติม ed เป็น 'cleaned'",
  "คำบอกเวลาเมื่อวานนี้ชี้ไปอดีต"
);
push(
  "P4", "Grammar: Comparatives", "-er than", "NORMAL",
  "My brother is ______ than me, so he can reach the top shelf easily.",
  "taller",
  ["tallest", "more tall", "tall"],
  "เปรียบเทียบคนสองคนใช้ comparative 'taller than' ไม่ใช้ tallest ซึ่งใช้กับสามคนขึ้นไป",
  "เปรียบเทียบเพียงสองคนและมีคำว่า than"
);
push(
  "P4", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “Ploy has a small garden behind her house. She waters the tomato plants every evening. On Saturdays, she picks ripe tomatoes and gives some to her neighbours.”\nWhen does Ploy water the plants?",
  "Every evening after school.",
  ["Every morning before class.", "Only on Saturday mornings.", "Only when it rains hard."],
  "ข้อความบอกว่า 'She waters the tomato plants every evening' คือรดน้ำทุกเย็น เป็นการจับรายละเอียด (detail) จากบทอ่าน",
  "หาประโยคที่พูดถึงการรดน้ำต้นไม้"
);
push(
  "P4", "Dialogue / Conversation", "Asking price", "NORMAL",
  "Customer: Excuse me, how much is this blue T-shirt?\nSeller: ______",
  "It is two hundred baht.",
  ["It is on the second floor.", "It is made of soft cotton.", "It is my favourite colour."],
  "ถามราคา 'How much...?' ต้องตอบเป็นจำนวนเงิน คือสองร้อยบาท เป็นบทสนทนาซื้อของ (shopping)",
  "คำถามถามราคา คำตอบต้องเป็นตัวเงิน"
);
push(
  "P4", "Vocabulary in Context", "School subjects", "NORMAL",
  "In ______ class, we learn about numbers, shapes, and how to add and subtract.",
  "mathematics",
  ["geography", "music", "art"],
  "ตัวเลข รูปทรง การบวกและการลบเป็นวิชา 'mathematics' (คณิตศาสตร์) เป็นคำศัพท์วิชาเรียน",
  "วิชาที่เกี่ยวกับตัวเลขและการคำนวณ"
);
push(
  "P4", "Grammar: Pronouns", "Object pronoun", "NORMAL",
  "I cannot find my keys. Have you seen ______ anywhere in the kitchen?",
  "them",
  ["they", "their", "theirs"],
  "keys เป็นพหูพจน์และทำหน้าที่กรรมของ seen จึงใช้ object pronoun 'them' ไม่ใช่ they ซึ่งเป็นประธาน",
  "คำที่แทนกุญแจหลายดอกในตำแหน่งกรรม"
);
push(
  "P4", "Spelling", "Common words", "NORMAL",
  "Which word meaning “a person you like and trust” is spelled CORRECTLY?",
  "friend",
  ["freind", "frend", "friand"],
  "คำที่สะกดถูกคือ 'friend' (เพื่อน) ต้องจำลำดับตัวอักษร ie ให้ถูกต้อง เป็นทักษะการสะกดคำ (spelling)",
  "คำว่าเพื่อนมีตัวอักษร i มาก่อน e"
);
push(
  "P4", "Grammar: Question Forms", "Where", "NORMAL",
  "______ is the nearest bus stop from our school gate?",
  "Where",
  ["When", "Who", "Whose"],
  "ถามสถานที่ตั้งของป้ายรถเมล์ใช้คำถาม 'Where' (ที่ไหน) เป็น Wh-question บอกสถานที่",
  "คำถามนี้ถามหาสถานที่"
);
push(
  "P4", "Vocabulary in Context", "Jobs", "NORMAL",
  "A ______ helps sick people in a hospital and gives them medicine.",
  "doctor",
  ["farmer", "driver", "teacher"],
  "คนที่ช่วยผู้ป่วยในโรงพยาบาลและให้ยาคือ 'doctor' (หมอ) เป็นคำศัพท์อาชีพ (jobs)",
  "อาชีพที่ทำงานกับผู้ป่วยในโรงพยาบาล"
);
push(
  "P4", "Grammar: Have / Has", "Has with singular", "BASIC",
  "Our school ______ a big playground with tall trees around it.",
  "has",
  ["have", "having", "are"],
  "ประธาน 'Our school' เป็นเอกพจน์ ใช้ 'has' ใน Present Simple เพื่อบอกว่ามีสิ่งใด",
  "โรงเรียนหนึ่งแห่งเป็นเอกพจน์"
);
push(
  "P4", "Vocabulary in Context", "Body parts", "BASIC",
  "We use our ______ to hear the teacher and listen to music.",
  "ears",
  ["eyes", "hands", "feet"],
  "ใช้ 'ears' (หู) ฟังเสียง ส่วนตาใช้มอง มือใช้จับ เท้าใช้เดิน เป็นคำศัพท์ร่างกาย",
  "อวัยวะสำหรับฟังเสียงเพลง"
);
push(
  "P4", "Dialogue / Conversation", "Thanking", "BASIC",
  "Boy: Here is your pen. You dropped it on the floor.\nGirl: ______",
  "Thank you very much indeed.",
  ["See you tomorrow morning.", "I am going home now.", "It is under the desk."],
  "เมื่อมีคนเก็บปากกาคืนให้ ควรขอบคุณว่า 'Thank you very much' เป็นมารยาทในบทสนทนา",
  "ตอบเมื่อมีคนช่วยเหลือเรา"
);
push(
  "P4", "Grammar: Present Continuous", "Now", "BASIC",
  "Listen! The birds ______ sweetly in the mango tree right now.",
  "are singing",
  ["sings", "sing yesterday", "sang"],
  "Listen! และ right now บอกเหตุการณ์กำลังเกิด ใช้ Present Continuous ประธานพหูพจน์จึงเป็น 'are singing'",
  "เสียงที่กำลังได้ยินอยู่ขณะนี้"
);
push(
  "P4", "Signs & Notices", "Safety sign", "BASIC",
  "A sign near the swimming pool says: “NO DIVING.” What must you NOT do?",
  "Jump headfirst into the pool.",
  ["Walk slowly beside the pool.", "Swim with a teacher nearby.", "Wear a swimming cap there."],
  "ป้าย 'NO DIVING' ห้ามกระโดดน้ำแบบเอาหัวลง เป็นการอ่านป้ายความปลอดภัย",
  "ป้ายห้ามกระทำอย่างหนึ่งในสระว่ายน้ำ"
);
push(
  "P4", "Vocabulary in Context", "Transport", "NORMAL",
  "We travelled to Chiang Mai by ______ because the journey was very long.",
  "train",
  ["bicycle", "boat shoe", "skateboard"],
  "เดินทางไกลไปเชียงใหม่ใช้ 'train' (รถไฟ) ได้เหมาะสม ส่วนจักรยานและสเกตบอร์ดไกลเกินไป เป็นคำศัพท์การเดินทาง",
  "พาหนะที่วิ่งบนรางไปจังหวัดไกล ๆ"
);
push(
  "P4", "Grammar: Modal can", "Ability", "NORMAL",
  "My little sister is only four, but she ______ swim across the small pool.",
  "can",
  ["cans", "is can", "to can"],
  "บอกความสามารถใช้ modal verb 'can' ตามด้วยกริยาช่อง 1 ไม่เติม s เป็นโครงสร้าง can + V1",
  "คำช่วยบอกความสามารถตามด้วยกริยาเดิม"
);
push(
  "P4", "Reading Comprehension", "Main idea", "NORMAL",
  "Read: “Ants work together in a big group. Some ants find food, some carry it home, and some look after the baby ants. Together, they keep their home safe and clean.”\nWhat is the passage mainly about?",
  "How ants help each other.",
  ["How to keep ants as pets.", "Why ants live in houses.", "Where baby ants go to school."],
  "บทอ่านเล่าว่ามดแบ่งงานและช่วยเหลือกัน จึงเป็นใจความหลัก (main idea) เรื่องการช่วยเหลือกันของมด",
  "ทุกประโยคพูดถึงการแบ่งงานกันทำ"
);
push(
  "P4", "Grammar: Possessives", "Whose", "NORMAL",
  "______ bag is this? It has a red star on the front pocket.",
  "Whose",
  ["Who", "Whom", "Who's"],
  "ถามความเป็นเจ้าของของกระเป๋าใช้ 'Whose' (ของใคร) ตามด้วยคำนาม bag",
  "คำถามถามว่าของชิ้นนี้เป็นของใคร"
);
push(
  "P4", "Vocabulary in Context", "Feelings", "NORMAL",
  "After running five kilometres, Ton felt very ______ and wanted to sit down.",
  "tired",
  ["hungry", "angry", "proud"],
  "วิ่งไกลแล้วรู้สึก 'tired' (เหนื่อย) และอยากนั่งพัก เป็นคำศัพท์ความรู้สึก (feelings)",
  "ความรู้สึกหลังออกกำลังกายหนัก"
);
push(
  "P4", "Grammar: Past Simple", "Irregular verb", "HARD",
  "Last night, our family ______ a funny film together in the living room.",
  "watched",
  ["watch", "watches", "watching"],
  "Last night เป็นอดีต ใช้ Past Simple 'watched' แม้เหตุการณ์เพิ่งผ่านมาเมื่อคืน เป็นกฎ tense ตามคำบอกเวลา",
  "คำบอกเวลาเมื่อคืนชี้ไปอดีตเสมอ"
);
push(
  "P4", "Vocabulary in Context", "Synonym in context", "HARD",
  "The box was so heavy that two boys had to lift it together. The word “heavy” means ______.",
  "not light to carry",
  ["full of bright colours", "easy to break apart", "made of soft plastic"],
  "heavy หมายถึงหนัก ยกยาก ตรงกับ 'not light to carry' เป็นการเดาความหมายจากบริบท (context clue)",
  "เด็กสองคนต้องช่วยกันยกกล่องใบนี้"
);
push(
  "P4", "Reading Comprehension", "Inference", "HARD",
  "Read: “Nok looked at the grey clouds and put on her raincoat. She also took a small towel for her dog, Momo, before they left the house.”\nWhy did Nok take a towel?",
  "Momo might get wet outside.",
  ["Momo wanted to take a bath.", "Nok planned to wash the car.", "The towel was a new gift."],
  "เมฆครึ้มและเสื้อกันฝนบอกว่าฝนอาจตก สุนัขจึงอาจเปียก ต้องอนุมาน (inference) จากเบาะแสในเรื่อง",
  "เบาะแสเรื่องเมฆและเสื้อกันฝนบอกอะไร"
);
push(
  "P4", "Dialogue / Conversation", "Offering help", "HARD",
  "Grandmother is carrying two heavy bags. What should you say?",
  "Let me help you carry them.",
  ["Please carry my bag as well.", "You should walk much faster.", "Those bags look very heavy."],
  "เมื่อเห็นคุณยายถือของหนัก ควรเสนอช่วยว่า 'Let me help you carry them.' เป็นสำนวนเสนอความช่วยเหลือ (offering help)",
  "ประโยคที่ลงมือช่วย ไม่ใช่แค่พูดถึงความหนัก"
);
push(
  "P4", "Grammar: Comparatives", "Irregular good", "HARD",
  "This mango is sweet, but that one is ______ than this one.",
  "sweeter",
  ["more sweet", "sweetest", "sweetly"],
  "คำคุณศัพท์พยางค์เดียว sweet ทำ comparative เติม er เป็น 'sweeter than' เป็นกฎ comparative adjective",
  "คำสั้นพยางค์เดียวเติมท้ายเมื่อเปรียบเทียบ"
);
push(
  "P4", "Signs & Notices", "Notice meaning", "HARD",
  "Notice: “The school library will close at 3 p.m. today for cleaning.” What does this mean?",
  "Students must leave by 3 p.m.",
  ["Students can stay until evening.", "The library opens at 3 p.m.", "Cleaning starts tomorrow morning."],
  "ประกาศบอกว่าห้องสมุดปิดบ่ายสามเพื่อทำความสะอาด นักเรียนจึงต้องออกก่อนเวลานั้น เป็นการตีความประกาศ (notice)",
  "เวลาปิดพิเศษเฉพาะวันนี้เท่านั้น"
);
push(
  "P4", "Vocabulary in Context", "Places in town", "HARD",
  "You can borrow books and read quietly at the ______.",
  "library",
  ["market", "station", "hospital"],
  "ยืมหนังสือและอ่านเงียบ ๆ ที่ 'library' (ห้องสมุด) เป็นคำศัพท์สถานที่ในเมือง",
  "สถานที่ที่มีหนังสือให้ยืมกลับบ้าน"
);
push(
  "P4", "Grammar: Prepositions of time", "at / on / in", "HARD",
  "Our English lesson starts ______ nine o'clock every Monday morning.",
  "at",
  ["on", "in", "over"],
  "เวลาเฉพาะเจาะจง nine o'clock ใช้บุพบท 'at' ส่วน on ใช้กับวัน และ in ใช้กับเดือนหรือปี",
  "เวลานาฬิกาใช้บุพบทตัวใด"
);
push(
  "P4", "Spelling", "Double letters", "HARD",
  "Which word meaning “a colourful flying insect” is spelled CORRECTLY?",
  "butterfly",
  ["buterfly", "butterflly", "butterfli"],
  "คำที่สะกดถูกคือ 'butterfly' (ผีเสื้อ) มี t สองตัวและลงท้าย y เป็นทักษะการสะกดคำ",
  "แมลงที่มีปีกสวยงามสองข้าง"
);
push(
  "P4", "Sentence Structure", "Word order", "HARD",
  "Choose the sentence with the CORRECT word order about a morning routine.",
  "She eats breakfast at seven every morning.",
  ["Eats she breakfast at seven every morning.", "Every morning eats she breakfast at seven.", "Breakfast she eats at seven every morning."],
  "ประโยคบอกเล่าเรียง ประธาน + กริยา + กรรม + เวลา เป็นโครงสร้างประโยคพื้นฐาน",
  "เริ่มด้วยประธานแล้วตามด้วยกริยา"
);
push(
  "P4", "Vocabulary in Context", "Colours and clothes", "BASIC",
  "In winter, people wear a warm ______ to keep their bodies warm outside.",
  "coat",
  ["shorts", "swimsuit", "sandals"],
  "ฤดูหนาวสวม 'coat' (เสื้อโค้ท) ให้ร่างกายอบอุ่น เป็นคำศัพท์เสื้อผ้าตามฤดูกาล",
  "เสื้อผ้าหนา ๆ สำหรับอากาศหนาว"
);
push(
  "P4", "Grammar: There is / are", "Plural", "BASIC",
  "There ______ many stars in the sky tonight.",
  "are",
  ["is", "am", "be"],
  "stars เป็นพหูพจน์ ใช้ 'There are' บอกว่ามีหลายสิ่ง เป็นโครงสร้าง there is/are",
  "ดาวหลายดวงบนท้องฟ้า"
);
push(
  "P4", "Dialogue / Conversation", "Introducing oneself", "BASIC",
  "Exchange student: Hi, I am Sofia from Spain. ______\nYou: I am Fern from Thailand. Welcome to our school.",
  "What is your name, please?",
  ["How old are you today?", "Where do you live now?", "What time is it now?"],
  "คำตอบบอกชื่อ จึงต้องถามชื่อ เป็นบทสนทนาแนะนำตัวกับเพื่อนใหม่",
  "คำตอบที่ตามมาเป็นชื่อของอีกฝ่าย"
);
push(
  "P4", "Vocabulary in Context", "Family", "BASIC",
  "My mother's sister is my ______. She often visits us on Sundays.",
  "aunt",
  ["uncle", "cousin", "nephew"],
  "พี่สาวหรือน้องสาวของแม่เรียกว่า 'aunt' (ป้า/น้า) เป็นคำศัพท์เครือญาติ",
  "ญาติผู้หญิงที่เป็นพี่น้องของแม่"
);
push(
  "P4", "Grammar: Imperatives", "Classroom instruction", "BASIC",
  "Teacher: ______ your books to page ten, please.",
  "Open",
  ["Opens", "Opened", "Opening"],
  "คำสั่งในห้องเรียนใช้กริยาช่อง 1 ขึ้นต้นประโยค คือ 'Open your books...' เป็นประโยคคำสั่ง (imperative)",
  "ประโยคสั่งให้ทำทันทีใช้กริยารูปใด"
);
push(
  "P4", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The school fair starts at nine o'clock. There will be games, food stalls, and a singing contest at eleven. Tickets cost twenty baht for students.”\nHow much is a student ticket?",
  "Twenty baht for each student.",
  ["Nine baht for each student.", "Eleven baht for each student.", "Free for every student today."],
  "ข้อความระบุ 'Tickets cost twenty baht for students' คือยี่สิบบาท เป็นการจับรายละเอียดราคา",
  "ตัวเลขที่อยู่คู่กับคำว่าราคาตั๋ว"
);
push(
  "P4", "Vocabulary in Context", "Actions", "NORMAL",
  "Please ______ the door quietly because the baby is sleeping inside.",
  "close",
  ["open loudly", "knock hard", "push fast"],
  "เด็กกำลังนอนจึงต้อง 'close' (ปิด) ประตูเบา ๆ เป็นคำกริยาในชีวิตประจำวัน",
  "การกระทำที่ทำให้ห้องเงียบลง"
);
push(
  "P4", "Grammar: Future will", "Promise", "NORMAL",
  "Do not worry about the homework. I ______ help you after dinner tonight.",
  "will",
  ["am yesterday", "did", "helps"],
  "สัญญาว่าจะช่วยในอนาคตใช้ 'will' ตามด้วยกริยาช่อง 1 เป็น Future Simple แบบ will",
  "คำสัญญาเกี่ยวกับคืนนี้ยังไม่เกิดขึ้น"
);
push(
  "P4", "Dialogue / Conversation", "Directions", "NORMAL",
  "Visitor: Excuse me, where is the science room?\nStudent: ______",
  "It is next to the library.",
  ["It starts at nine o'clock.", "It is very interesting today.", "I like science very much."],
  "ถามตำแหน่งห้องวิทยาศาสตร์ ต้องตอบสถานที่ว่า 'next to the library' เป็นบทสนทนาถามทาง",
  "คำถามถามว่าห้องอยู่ที่ไหน"
);
push(
  "P4", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “When the bell rang, Pim quickly put her pencils away. She smiled because her mother was waiting at the gate with a cold drink.”\nHow did Pim probably feel?",
  "Happy that school had ended.",
  ["Worried about her homework.", "Angry with her mother today.", "Afraid of the school bell."],
  "ยิ้มและแม่มารอพร้อมเครื่องดื่มเย็น บอกว่าเธอมีความสุขที่เลิกเรียน เป็นการอนุมานความรู้สึก (inference)",
  "สังเกตการยิ้มและคนที่มารอที่ประตู"
);
push(
  "P4", "Vocabulary in Context", "Context clue", "EXPERT",
  "The desert is very dry, so few plants can grow there. The word “dry” is closest in meaning to ______.",
  "without much water",
  ["full of tall trees", "cold and snowy", "near the sea"],
  "ทะเลทรายแห้งแล้ง พืชโตยาก dry จึงหมายถึงแทบไม่มีน้ำ เป็นการเดาความหมายจากบริบท",
  "พืชแทบโตไม่ได้เพราะขาดสิ่งใด"
);
push(
  "P4", "Grammar: Error Identification", "Subject-verb", "EXPERT",
  "Which part has a GRAMMAR ERROR?\n“(A) The children / (B) plays / (C) football / (D) every evening.”",
  "(B) plays",
  ["(A) The children", "(C) football", "(D) every evening."],
  "ประธาน The children เป็นพหูพจน์ กริยา Present Simple ต้องไม่เติม s คือ play ส่วน plays ผิด เป็นข้อสอบหาจุดผิด (error identification)",
  "ประธานหลายคนกับกริยาที่เติม s"
);
push(
  "P4", "Signs & Notices", "Instruction", "EXPERT",
  "A sign on a machine says: “PRESS THE GREEN BUTTON TO START.” What should you do first?",
  "Push the green button once.",
  ["Turn off the machine now.", "Press every button quickly.", "Wait beside the machine."],
  "ป้ายบอกให้กดปุ่มสีเขียวเพื่อเริ่ม จึงต้องกดปุ่มนั้นก่อน เป็นการอ่านคำสั่งบนป้าย",
  "ปุ่มสีใดที่ป้ายระบุให้กด"
);
push(
  "P4", "Vocabulary in Context", "Days and time", "BASIC",
  "Today is Friday. Tomorrow will be ______, and we will visit Grandpa.",
  "Saturday",
  ["Thursday", "Monday", "Wednesday"],
  "วันถัดจากวันศุกร์คือ 'Saturday' (วันเสาร์) เป็นคำศัพท์วันในสัปดาห์",
  "วันหยุดสุดสัปดาห์วันแรกหลังวันศุกร์"
);
push(
  "P4", "Grammar: Possessive adjectives", "Her", "BASIC",
  "Malee lost ______ umbrella on the bus yesterday afternoon.",
  "her",
  ["she", "hers", "him"],
  "หน้าคำนาม umbrella ใช้ possessive adjective 'her' แสดงความเป็นเจ้าของ ไม่ใช้ she ซึ่งเป็นประธาน",
  "คำแสดงเจ้าของวางหน้าสิ่งของของผู้หญิง"
);
push(
  "P4", "Dialogue / Conversation", "Asking for help", "BASIC",
  "Student: Excuse me, Teacher. I don't understand this word.\nTeacher: ______",
  "Let me explain it to you.",
  ["Please close your book now.", "It is time for lunch today.", "You can go home early."],
  "นักเรียนไม่เข้าใจคำศัพท์ ครูจึงเสนอช่วยอธิบาย 'Let me explain it to you.' เป็นบทสนทนาในห้องเรียน",
  "ครูตอบรับคำขอความช่วยเหลือเรื่องคำศัพท์"
);
push(
  "P4", "Vocabulary in Context", "Nature", "BASIC",
  "Birds build their ______ in trees to lay eggs and raise baby birds.",
  "nests",
  ["holes", "caves", "webs"],
  "นกสร้าง 'nests' (รัง) บนต้นไม้ ส่วน webs เป็นใยแมงมุม เป็นคำศัพท์ธรรมชาติ",
  "บ้านของนกบนกิ่งไม้"
);
push(
  "P4", "Grammar: Plurals", "Irregular plural", "BASIC",
  "There are three ______ playing near the pond. They have small yellow feet.",
  "ducklings",
  ["ducklinges", "duckling", "ducklingss"],
  "จำนวน three ต้องตามด้วยคำนามพหูพจน์ 'ducklings' เติม s ตามปกติ เป็นกฎ plural noun",
  "จำนวนสามตัวต้องใช้รูปพหูพจน์"
);
push(
  "P4", "Signs & Notices", "Road sign", "BASIC",
  "A sign says: “CHILDREN CROSSING.” What should drivers do?",
  "Drive slowly and carefully.",
  ["Drive faster past the school.", "Stop using the road forever.", "Park their cars on the road."],
  "ป้ายเตือนเด็กข้ามถนน ผู้ขับจึงต้องชะลอและระวัง เป็นการอ่านป้ายจราจร",
  "ป้ายเตือนให้ระวังเด็กบนถนน"
);
push(
  "P4", "Vocabulary in Context", "Home", "BASIC",
  "We cook rice and fry eggs in the ______ every morning.",
  "kitchen",
  ["bedroom", "bathroom", "garden"],
  "ทำอาหารใน 'kitchen' (ห้องครัว) เป็นคำศัพท์ห้องต่าง ๆ ในบ้าน",
  "ห้องที่ใช้หุงข้าวและทอดไข่"
);
push(
  "P4", "Grammar: Question Forms", "How many", "BASIC",
  "______ students are there in your English class this year?",
  "How many",
  ["How much", "How old", "How far"],
  "students นับได้เป็นพหูพจน์ ถามจำนวนใช้ 'How many' ส่วน How much ใช้กับนามนับไม่ได้",
  "ถามจำนวนนักเรียนที่นับเป็นคนได้"
);
push(
  "P4", "Dialogue / Conversation", "Weather talk", "BASIC",
  "A: Should we take umbrellas to the park this afternoon?\nB: ______",
  "Yes, dark clouds are coming this way.",
  ["Yes, the park opens at nine.", "No, I like playing football.", "No, umbrellas are in the shop."],
  "เมฆดำกำลังมา จึงควรพกร่มไปสวน เป็นบทสนทนาเรื่องอากาศและการตัดสินใจ",
  "สังเกตท้องฟ้าที่กำลังเปลี่ยนไป"
);
push(
  "P4", "Vocabulary in Context", "School actions", "BASIC",
  "Please ______ your hand if you know the answer to this question.",
  "raise",
  ["rise up hand", "put down", "shake off"],
  "ยกมือเพื่อตอบคำถามใช้ 'raise your hand' เป็นสำนวนในห้องเรียน ส่วน rise ไม่ใช้กับกรรมแบบนี้",
  "ท่าทางเมื่อต้องการตอบครู"
);
push(
  "P4", "Grammar: Past Simple", "Was / were", "NORMAL",
  "The children ______ very excited about the school trip last week.",
  "were",
  ["was", "is", "be"],
  "ประธานพหูพจน์ The children และเวลา last week เป็นอดีต ใช้ 'were' เป็น verb to be รูปอดีต",
  "เด็กหลายคนเมื่อสัปดาห์ที่แล้ว"
);
push(
  "P4", "Vocabulary in Context", "Opposites", "NORMAL",
  "This bag is light, but that suitcase is very ______ to carry upstairs.",
  "heavy",
  ["empty", "soft", "new"],
  "light (เบา) ตรงข้ามกับ 'heavy' (หนัก) ในบริบทการยกขึ้นบันได เป็นคำตรงข้าม",
  "คำตรงข้ามของเบาเมื่อต้องยกของ"
);
push(
  "P4", "Reading Comprehension", "Sequence", "NORMAL",
  "Read: “First, wash the mangoes. Next, peel them carefully. Then cut the fruit into small pieces. Finally, put the pieces in a bowl.”\nWhat do you do after peeling?",
  "Cut the fruit into pieces.",
  ["Wash the mangoes again.", "Put pieces in a bowl first.", "Buy mangoes at the market."],
  "ลำดับขั้นตอนบอกว่าหลังปอกเปลือก (peel) คือหั่นผลไม้ เป็นการอ่านลำดับเหตุการณ์ (sequence)",
  "ดูคำว่า then ที่ตามหลังขั้นตอนปอก"
);
push(
  "P4", "Grammar: Prepositions", "Under / on", "NORMAL",
  "The cat is hiding ______ the table because it is afraid of the dog.",
  "under",
  ["between", "onto", "among"],
  "ซ่อนอยู่ใต้โต๊ะใช้ 'under' เป็นคำบุพบทบอกตำแหน่ง",
  "ตำแหน่งด้านล่างของโต๊ะ"
);
push(
  "P4", "Dialogue / Conversation", "At a shop", "NORMAL",
  "Seller: Can I help you?\nCustomer: ______",
  "Yes, I am looking for a hat.",
  ["Yes, I am ten years old.", "No, I live near here now.", "No, it is raining outside."],
  "พนักงานถามว่าช่วยอะไรได้ไหม ลูกค้าตอบว่ากำลังหาหมวก เป็นบทสนทนาในร้านค้า",
  "ลูกค้าบอกสิ่งที่ต้องการซื้อ"
);
push(
  "P4", "Vocabulary in Context", "Health", "NORMAL",
  "If you have a toothache, you should go to see a ______ soon.",
  "dentist",
  ["baker", "pilot", "singer"],
  "ปวดฟันต้องไปหา 'dentist' (ทันตแพทย์) เป็นคำศัพท์สุขภาพและอาชีพ",
  "หมอที่ดูแลฟันโดยเฉพาะ"
);
push(
  "P4", "Grammar: Comparatives", "More ... than", "NORMAL",
  "This storybook is ______ than the one we read yesterday.",
  "more interesting",
  ["interestingest", "most interesting", "interestinger"],
  "คำคุณศัพท์ยาว interesting ใช้ 'more interesting than' ในการเปรียบเทียบสองสิ่ง เป็นกฎ comparative",
  "คำยาวใช้คำช่วยข้างหน้าเมื่อเปรียบเทียบ"
);
push(
  "P4", "Spelling", "Silent letter", "NORMAL",
  "Which word meaning “a soldier from long ago” is spelled CORRECTLY?",
  "knight",
  ["nightt", "knigth", "knihgt"],
  "คำที่สะกดถูกคือ 'knight' (อัศวิน) มี k นำหน้าแต่ไม่ออกเสียง เป็นทักษะการสะกดคำที่มีตัวอักษรเงียบ",
  "นักรบโบราณที่มีตัวอักษรเงียบนำหน้า"
);
push(
  "P4", "Grammar: Pronouns", "Subject pronoun", "NORMAL",
  "My sister and I are twins. ______ go to the same school together.",
  "We",
  ["Us", "Our", "Ours"],
  "ประธานของประโยคที่แทน 'My sister and I' คือ 'We' เป็น subject pronoun ส่วน us เป็นกรรม",
  "คำแทนตัวผู้พูดกับพี่สาวในตำแหน่งประธาน"
);
push(
  "P4", "Vocabulary in Context", "Seasons", "NORMAL",
  "In ______, leaves fall from trees and the weather becomes cooler.",
  "autumn",
  ["summer", "spring", "winter"],
  "ใบไม้ร่วงและอากาศเย็นลงเป็นฤดู 'autumn' (ใบไม้ร่วง) เป็นคำศัพท์ฤดูกาล",
  "ฤดูที่ใบไม้เปลี่ยนสีและร่วงหล่น"
);
push(
  "P4", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The zoo opens at eight thirty. Visitors can see elephants, giraffes, and pandas. Feeding time for the pandas is at two o'clock in the afternoon.”\nWhen can visitors watch the pandas eat?",
  "At two o'clock in the afternoon.",
  ["At eight thirty in the morning.", "At noon every single day.", "Only on Sunday afternoons."],
  "ข้อความระบุเวลาให้อาหารแพนด้าคือบ่ายสองโมง เป็นการจับรายละเอียดเวลา",
  "เวลาที่อยู่คู่กับการให้อาหารแพนด้า"
);
push(
  "P4", "Grammar: Future going to", "Plan", "NORMAL",
  "The wind is strong and the sky is turning grey. It ______ rain before we reach home.",
  "is going to",
  ["goes yesterday", "go", "went"],
  "สัญญาณอากาศปัจจุบันบอกว่าฝนกำลังจะตก ใช้ 'is going to' บอกอนาคตอันใกล้จากหลักฐานปัจจุบัน",
  "เห็นท้องฟ้าเปลี่ยนสีแล้วคาดว่าจะเกิดอะไร"
);
push(
  "P4", "Dialogue / Conversation", "Apologising", "NORMAL",
  "Boy: I am sorry I broke your ruler.\nGirl: ______",
  "That's all right. Don't worry.",
  ["You are welcome very much.", "See you later this evening.", "It is under your desk."],
  "เมื่อเพื่อนขอโทษ ตอบว่าไม่เป็นไร 'That's all right.' เป็นบทสนทนาการขอโทษ",
  "ตอบรับคำขอโทษอย่างสุภาพ"
);
push(
  "P4", "Vocabulary in Context", "Materials", "NORMAL",
  "This table is made of ______. It came from a tall tree in the forest.",
  "wood",
  ["glass", "plastic", "paper"],
  "โต๊ะที่ทำจากต้นไม้คือ 'wood' (ไม้) เป็นคำศัพท์วัสดุ",
  "วัสดุที่ได้จากลำต้นของต้นไม้"
);
push(
  "P4", "Grammar: Adverbs of frequency", "Always position", "NORMAL",
  "Nida ______ brushes her teeth before she goes to bed at night.",
  "always",
  ["always is", "is always brush", "brush always"],
  "adverb of frequency 'always' วางหน้ากริยาแท้ brushes เป็นตำแหน่งของคำวิเศษณ์บอกความถี่",
  "คำว่าสม่ำเสมอวางหน้ากริยาแท้"
);
push(
  "P4", "Signs & Notices", "Opening hours", "NORMAL",
  "A shop sign says: “OPEN MONDAY TO SATURDAY, 9 A.M. – 6 P.M.” When is the shop closed?",
  "On Sundays all day long.",
  ["On Mondays in the morning.", "At noon on Saturdays.", "Every evening after nine."],
  "ร้านเปิดจันทร์ถึงเสาร์ จึงปิดวันอาทิตย์ เป็นการอ่านป้ายเวลาเปิดร้าน",
  "วันที่ไม่ได้อยู่ในช่วงเปิดร้าน"
);
push(
  "P4", "Vocabulary in Context", "Emotions", "NORMAL",
  "When she won the singing contest, Araya felt very ______ of herself.",
  "proud",
  ["afraid", "tired", "hungry"],
  "ชนะการประกวดแล้วรู้สึก 'proud' (ภูมิใจ) ในตัวเอง เป็นคำศัพท์อารมณ์",
  "ความรู้สึกเมื่อทำสำเร็จและชนะรางวัล"
);
push(
  "P4", "Grammar: Question Forms", "Why", "NORMAL",
  "______ are you wearing a jacket today? Because the classroom is cold.",
  "Why",
  ["What", "Where", "When"],
  "คำตอบขึ้นต้น Because บอกเหตุผล คำถามจึงใช้ 'Why' (ทำไม) เป็น Wh-question ถามเหตุผล",
  "คำตอบให้เหตุผล คำถามต้องถามสาเหตุ"
);
push(
  "P4", "Reading Comprehension", "Vocabulary in passage", "NORMAL",
  "Read: “The little boat moved slowly across the calm lake. There were no waves, and the water looked like a mirror.”\nThe word “calm” means the lake was ______.",
  "quiet and still",
  ["full of big waves", "very deep and dark", "busy with many boats"],
  "ไม่มีคลื่นและน้ำเหมือนกระจก แสดงว่า calm คือสงบนิ่ง เป็นการเดาความหมายจากบริบท",
  "น้ำที่ไม่มีคลื่นเลยเป็นอย่างไร"
);
push(
  "P4", "Sentence Structure", "Correct sentence", "NORMAL",
  "Choose the CORRECT sentence about a dog in the past.",
  "The dog barked at the stranger.",
  ["The dog bark at the stranger yesterday.", "Barked the dog at the stranger.", "The dog barking at the stranger yesterday."],
  "ประโยคอดีตที่สมบูรณ์คือประธาน + กริยาช่อง 2 'barked' เป็นโครงสร้างประโยค Past Simple",
  "ประโยคเล่าเรื่องในอดีตต้องมีกริยาช่องสอง"
);
push(
  "P4", "Grammar: Past Simple", "Irregular go", "HARD",
  "Last Saturday, our class ______ to the science museum by bus.",
  "went",
  ["goed", "goes", "going"],
  "go เป็นกริยาผิดปกติ รูปอดีตคือ 'went' ใช้กับ last Saturday เป็น Past Simple",
  "กริยาไปในอดีตเปลี่ยนรูปทั้งคำ"
);
push(
  "P4", "Vocabulary in Context", "Context clue", "HARD",
  "Please speak quietly in the hospital so the patients can rest. “Quietly” means ______.",
  "in a soft, low voice",
  ["in a loud, clear voice", "very quickly and fast", "with a happy smile"],
  "พูดเบา ๆ เพื่อให้ผู้ป่วยพัก quietly จึงหมายถึงเสียงเบา เป็นการเดาความหมายจากบริบท",
  "เสียงที่รบกวนผู้ป่วยน้อยที่สุด"
);
push(
  "P4", "Reading Comprehension", "Inference", "HARD",
  "Read: “Chai put on his helmet, checked his bicycle tyres, and filled his water bottle. Then he waved goodbye and rode towards the park.”\nWhat was Chai going to do?",
  "Ride his bicycle to the park.",
  ["Fix his father's motorcycle.", "Swim in the park lake.", "Buy a new bicycle helmet."],
  "หมวกกันน็อก การตรวจยางจักรยาน และการขี่ไปสวนบอกว่าเขาจะปั่นจักรยาน เป็นการอนุมานจากเบาะแส",
  "อุปกรณ์ทุกชิ้นเกี่ยวข้องกับการปั่น"
);
push(
  "P4", "Dialogue / Conversation", "Making a request", "HARD",
  "You want your friend to pass the salt at lunch. What do you say?",
  "Could you pass the salt, please?",
  ["You must pass the salt now.", "Passing the salt is very easy.", "The salt is on the table."],
  "ขอร้องอย่างสุภาพใช้ 'Could you ... please?' เป็นสำนวนการขอร้อง (request)",
  "ประโยคขอร้องที่สุภาพและชัดเจน"
);
push(
  "P4", "Grammar: Superlatives", "The -est", "HARD",
  "The Mekong is ______ river in Southeast Asia, flowing through six countries.",
  "the longest",
  ["longer", "long", "more long"],
  "เปรียบเทียบที่สุดในภูมิภาคใช้ superlative 'the longest' เป็นกฎขั้นสุดของคำคุณศัพท์",
  "ที่สุดเพียงหนึ่งเดียวต้องมีคำนำหน้าเฉพาะ"
);
push(
  "P4", "Vocabulary in Context", "Word choice", "HARD",
  "The firefighter used water to ______ the fire in the old building.",
  "put out",
  ["put on", "put up with", "put down"],
  "ดับไฟใช้ phrasal verb 'put out' ส่วน put on คือสวมใส่ เป็นคำกริยาวลีที่ต้องจำตามบริบท",
  "กริยาวลีที่หมายถึงทำให้ไฟดับ"
);
push(
  "P4", "Grammar: Prepositions", "Next to / opposite", "HARD",
  "The bakery is ______ the pharmacy, across the road from it.",
  "opposite",
  ["inside", "underneath", "between"],
  "อยู่คนละฝั่งถนนตรงข้ามกันใช้ 'opposite' เป็นคำบุพบทบอกตำแหน่ง",
  "ตำแหน่งฝั่งตรงข้ามของถนน"
);
push(
  "P4", "Spelling", "Plural spelling", "HARD",
  "Which plural form is spelled CORRECTLY?",
  "babies",
  ["babys", "babyes", "babiees"],
  "คำลงท้ายพยัญชนะ + y เปลี่ยน y เป็น i แล้วเติม es เป็น 'babies' เป็นกฎการสะกดพหูพจน์",
  "คำลงท้ายด้วย y หลังพยัญชนะเปลี่ยนอย่างไร"
);
push(
  "P4", "Reading Comprehension", "Main idea", "HARD",
  "Read: “Trees give us shade on hot days. Their roots hold the soil, and their leaves clean the air. Many animals also make their homes in trees.”\nWhat is the best title?",
  "Why Trees Are Important",
  ["How to Cut Down Trees", "Animals That Live in Rivers", "The Hottest Days of Summer"],
  "บทอ่านบอกประโยชน์หลายอย่างของต้นไม้ ชื่อเรื่องที่ดีที่สุดคือเหตุผลที่ต้นไม้สำคัญ เป็นใจความหลัก",
  "ทุกประโยคบอกประโยชน์ของต้นไม้"
);
push(
  "P4", "Grammar: Modal must", "Rule", "HARD",
  "You ______ wear a seat belt when you travel in a car.",
  "must",
  ["musts", "must to", "are must"],
  "กฎความปลอดภัยใช้ modal 'must' ตามด้วยกริยาช่อง 1 ไม่เติม s และไม่มี to เป็นโครงสร้าง must + V1",
  "คำช่วยบอกกฎตามด้วยกริยาเดิม"
);
push(
  "P4", "Dialogue / Conversation", "Invitation", "HARD",
  "Friend: Would you like to play badminton after school?\nYou: ______",
  "Yes, I'd love to play.",
  ["Yes, I played yesterday.", "No, I am a student here.", "It is four o'clock now."],
  "คำเชิญชวนตอบรับว่า 'Yes, I'd love to' เป็นบทสนทนาการเชิญ",
  "ตอบรับคำชวนไปเล่นกีฬา"
);
push(
  "P4", "Vocabulary in Context", "Antonym", "HARD",
  "The road to the village is narrow, not ______. Cars must go slowly.",
  "wide",
  ["long", "quiet", "clean"],
  "narrow (แคบ) ตรงข้ามกับ 'wide' (กว้าง) เป็นคำตรงข้ามในบริบทถนน",
  "คำตรงข้ามของแคบ"
);
push(
  "P4", "Grammar: Error Identification", "Past tense", "HARD",
  "Which part has a GRAMMAR ERROR?\n“(A) Yesterday / (B) we / (C) go / (D) to the beach.”",
  "(C) go",
  ["(A) Yesterday", "(B) we", "(D) to the beach."],
  "Yesterday เป็นอดีต กริยา go ต้องเป็น went ส่วน go ในประโยคนี้ผิด เป็นข้อสอบหาจุดผิดเรื่อง tense",
  "คำบอกเวลาเมื่อวานกับกริยาปัจจุบัน"
);
push(
  "P4", "Signs & Notices", "Warning", "HARD",
  "A sign says: “WET FLOOR.” Why is this sign put there?",
  "To warn people not to slip.",
  ["To tell people to wash floors.", "To show where to buy shoes.", "To invite people to dance."],
  "ป้ายพื้นเปียกเตือนให้ระวังลื่น เป็นการตีความป้ายเตือนภัย",
  "อันตรายจากพื้นที่มีน้ำ"
);
push(
  "P4", "Sentence Structure", "Combining ideas", "HARD",
  "Choose the best sentence: “It was raining. We stayed at home.”",
  "We stayed at home because it was raining.",
  ["We stayed at home but it was raining hard.", "Because we stayed at home, it was raining.", "It was raining so we went out to play."],
  "ฝนตกเป็นเหตุให้อยู่บ้าน ใช้ because เชื่อมเหตุและผลได้ถูกต้อง เป็นโครงสร้างประโยคเหตุผล",
  "เหตุคือฝน ผลคืออยู่บ้าน"
);
push(
  "P4", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “Dao counted her money twice before buying the notebook. She had exactly enough, so she smiled and walked to the counter.”\nWhy did Dao count twice?",
  "She wanted to be sure she could pay.",
  ["She liked counting money for fun.", "She was teaching maths to a friend.", "She had lost her notebook earlier."],
  "นับเงินสองครั้งเพราะต้องการแน่ใจว่าพอจ่าย เป็นการอนุมานเหตุผลจากบริบท",
  "เธอกำลังจะซื้อของและเงินพอดี"
);
push(
  "P4", "Vocabulary in Context", "Figurative context", "EXPERT",
  "After the long race, the runners were out of breath. This means they ______.",
  "had difficulty breathing",
  ["were breathing very slowly", "did not want to breathe", "were holding their breath"],
  "out of breath เป็นสำนวนหมายถึงหายใจไม่ทันหลังออกกำลังกาย เป็นการเข้าใจสำนวนจากบริบท",
  "อาการหลังวิ่งระยะไกล"
);
push(
  "P4", "Grammar: Comparatives", "As ... as", "EXPERT",
  "My bag is as heavy as yours. This means our bags ______.",
  "weigh the same amount",
  ["weigh very different amounts", "are both completely empty", "are heavier than before"],
  "โครงสร้าง as ... as แสดงความเท่ากัน กระเป๋าทั้งสองจึงหนักเท่ากัน เป็น comparative แบบเท่ากัน",
  "โครงสร้างเปรียบเทียบความเท่ากัน"
);
push(
  "P4", "Dialogue / Conversation", "Polite refusal", "EXPERT",
  "Friend: Would you like some more cake?\nYou: ______",
  "No, thank you. I am full.",
  ["No, I don't like you.", "Yes, give me all of it.", "Cake is made with flour."],
  "ปฏิเสธอย่างสุภาพว่า 'No, thank you. I am full.' เป็นบทสนทนามารยาทบนโต๊ะอาหาร",
  "ปฏิเสธอาหารเพิ่มเพราะอิ่มแล้ว"
);
push(
  "P4", "Grammar: Question Forms", "Tag-like choice", "EXPERT",
  "Choose the correct question for the answer: “I get up at six o'clock.”",
  "What time do you get up?",
  ["What time does he get up?", "When did you get up yesterday?", "How do you get up early?"],
  "คำตอบบอกเวลาตื่นนอนเป็นกิจวัตร คำถามจึงถามเวลาด้วย Present Simple 'What time do you get up?' เป็นการจับคู่คำถามกับคำตอบ",
  "คำตอบเป็นเวลาของกิจวัตรประจำวัน"
);
push(
  "P4", "Vocabulary in Context", "Numbers in words", "BASIC",
  "There are ______ days in a week, from Monday to Sunday.",
  "seven",
  ["five", "six", "eight"],
  "หนึ่งสัปดาห์มีเจ็ดวัน คือ 'seven' เป็นคำศัพท์จำนวน",
  "นับวันจันทร์ถึงอาทิตย์"
);
push(
  "P4", "Grammar: Verb to be", "I am", "BASIC",
  "Hello, ______ a new student in this class. My name is Ton.",
  "I am",
  ["I is", "I are", "Me am"],
  "ประธาน I ใช้ verb to be 'am' เสมอในปัจจุบัน เป็นพื้นฐาน verb to be",
  "ประธานตัวผู้พูดคนเดียวใช้คู่กับคำใด"
);
push(
  "P4", "Dialogue / Conversation", "Asking departure time", "BASIC",
  "A: Excuse me, when does the next bus to the market leave?\nB: ______",
  "It leaves at ten fifteen this morning.",
  ["It is a big blue bus today.", "It goes to the market daily.", "It costs twenty baht each."],
  "ถามเวลาออกของรถเมล์ ต้องตอบเป็นเวลา เป็นบทสนทนาถามตารางเวลา",
  "คำถามถามว่าเมื่อไร คำตอบเป็นเวลา"
);
push(
  "P4", "Vocabulary in Context", "Fruits", "BASIC",
  "Monkeys love to eat ______ because they are sweet and yellow.",
  "bananas",
  ["carrots", "potatoes", "onions"],
  "ผลไม้สีเหลืองหวานที่ลิงชอบคือ 'bananas' (กล้วย) เป็นคำศัพท์ผลไม้",
  "ผลไม้สีเหลืองเป็นหวี"
);
push(
  "P4", "Signs & Notices", "Exit sign", "BASIC",
  "A green sign above a door says “EXIT”. What does it show?",
  "The way out of the building.",
  ["The way into the kitchen.", "A place to buy tickets.", "A room for playing games."],
  "ป้าย EXIT แสดงทางออกของอาคาร เป็นป้ายความปลอดภัยพื้นฐาน",
  "ประตูสำหรับออกจากอาคาร"
);
push(
  "P4", "Grammar: Prepositions", "In the morning", "BASIC",
  "We have assembly ______ the morning before lessons begin.",
  "in",
  ["at", "on", "to"],
  "ช่วงเวลา the morning ใช้บุพบท 'in' เป็นสำนวนบอกเวลา in the morning",
  "สำนวนบอกช่วงเช้าใช้บุพบทตัวใด"
);
push(
  "P4", "Vocabulary in Context", "Clothes", "BASIC",
  "It is cold today, so wear your ______ on your hands.",
  "gloves",
  ["socks", "shoes", "hats"],
  "สวมที่มือกันหนาวคือ 'gloves' (ถุงมือ) เป็นคำศัพท์เสื้อผ้า",
  "เครื่องแต่งกายสำหรับมือ"
);
push(
  "P4", "Dialogue / Conversation", "Introducing family", "BASIC",
  "A: Who is that woman?\nB: ______",
  "She is my mother, Mrs. Mali.",
  ["She is in the kitchen now.", "She goes to work by bus.", "She likes cooking very much."],
  "ถามว่าใคร ตอบความสัมพันธ์ว่าเป็นแม่ เป็นบทสนทนาแนะนำบุคคล",
  "คำถามถามตัวบุคคล ไม่ใช่สถานที่"
);
push(
  "P4", "Grammar: Present Simple", "Negative", "NORMAL",
  "My father ______ drink coffee. He prefers hot tea in the morning.",
  "doesn't",
  ["don't", "isn't", "aren't"],
  "ประธานเอกพจน์ My father และกริยาแท้ drink ใช้กริยาช่วยปฏิเสธ 'doesn't' ใน Present Simple",
  "ประธานคนเดียวกับกริยาแท้ดื่ม"
);
push(
  "P4", "Vocabulary in Context", "School places", "NORMAL",
  "Students do experiments with test tubes in the science ______.",
  "laboratory",
  ["canteen", "playground", "office"],
  "ทดลองวิทยาศาสตร์ใน 'laboratory' (ห้องปฏิบัติการ) เป็นคำศัพท์สถานที่ในโรงเรียน",
  "ห้องที่มีหลอดทดลองและอุปกรณ์วิทยาศาสตร์"
);
push(
  "P4", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The train to Ayutthaya leaves at 7.15 a.m. from platform two. Passengers should arrive fifteen minutes early to buy tickets.”\nFrom which platform does the train leave?",
  "Platform two at the station.",
  ["Platform fifteen at the station.", "Platform seven at the station.", "Platform one at the station."],
  "ข้อความบอกว่ารถไฟออกจากชานชาลาสอง เป็นการจับรายละเอียดตัวเลข",
  "ตัวเลขที่ตามหลังคำว่าชานชาลา"
);
push(
  "P4", "Grammar: Possessives", "Their", "NORMAL",
  "The students put ______ bags under their desks before the lesson.",
  "their",
  ["they", "them", "theirs"],
  "หน้าคำนาม bags ใช้ possessive adjective 'their' แสดงเจ้าของพหูพจน์",
  "คำแสดงเจ้าของของนักเรียนหลายคนวางหน้าสิ่งของ"
);
push(
  "P4", "Dialogue / Conversation", "At the doctor", "NORMAL",
  "Doctor: What is the matter with you?\nPatient: ______",
  "I have a bad headache today.",
  ["I am a student at school.", "I live near the hospital.", "I like playing football."],
  "หมอถามอาการ ตอบว่าปวดหัว เป็นบทสนทนาที่โรงพยาบาล",
  "คำถามถามอาการป่วย"
);
push(
  "P4", "Vocabulary in Context", "Actions", "NORMAL",
  "The baby is crying because she is hungry. Please ______ her some milk.",
  "give",
  ["take away", "throw", "hide"],
  "เด็กหิวจึงต้อง 'give' (ให้) นม เป็นคำกริยาพื้นฐานตามบริบท",
  "การกระทำที่ทำให้เด็กได้ดื่มนม"
);
push(
  "P4", "Grammar: Question Forms", "How old", "NORMAL",
  "______ is your younger brother? He is eight years old.",
  "How old",
  ["How many", "How much", "How long"],
  "คำตอบบอกอายุ คำถามใช้ 'How old' เป็น Wh-question ถามอายุ",
  "คำตอบเป็นจำนวนปีของอายุ"
);
push(
  "P4", "Spelling", "Commonly confused", "NORMAL",
  "Which word meaning “more than one baby” is spelled CORRECTLY?",
  "because",
  ["becouse", "becaus", "becuase"],
  "คำที่สะกดถูกคือ 'because' (เพราะว่า) เป็นคำเชื่อมที่พบบ่อยและสะกดผิดง่าย",
  "คำเชื่อมบอกเหตุผลที่ขึ้นต้นด้วย be"
);
push(
  "P4", "Vocabulary in Context", "Weather words", "NORMAL",
  "After the rain, we saw a beautiful ______ in the sky with many colours.",
  "rainbow",
  ["thunder", "lightning", "snowfall"],
  "หลังฝนตกเห็น 'rainbow' (รุ้งกินน้ำ) หลายสีบนท้องฟ้า เป็นคำศัพท์สภาพอากาศ",
  "แถบสีโค้งบนท้องฟ้าหลังฝน"
);
push(
  "P4", "Grammar: Modal can", "Negative ability", "NORMAL",
  "The box is too heavy. I ______ lift it by myself.",
  "cannot",
  ["can to", "cans not", "am can"],
  "บอกว่าไม่สามารถทำได้ใช้ 'cannot' ตามด้วยกริยาช่อง 1 เป็นรูปปฏิเสธของ can",
  "ยกคนเดียวไม่ไหวเพราะหนักเกินไป"
);
push(
  "P4", "Reading Comprehension", "Sequence", "NORMAL",
  "Read: “Suda woke up at six. She brushed her teeth, ate breakfast, and then caught the school bus at seven.”\nWhat did Suda do just before catching the bus?",
  "She ate her breakfast.",
  ["She brushed her teeth first.", "She woke up at six o'clock.", "She went back to sleep."],
  "ลำดับเหตุการณ์คือแปรงฟัน กินอาหารเช้า แล้วขึ้นรถ ดังนั้นก่อนขึ้นรถคือกินอาหารเช้า เป็นการอ่านลำดับ",
  "เหตุการณ์สุดท้ายก่อนขึ้นรถโรงเรียน"
);
push(
  "P4", "Dialogue / Conversation", "Telephone", "NORMAL",
  "A: Hello, may I speak to Nok, please?\nB: ______",
  "Just a moment, please. I'll call her.",
  ["She is my best friend here.", "I speak English very well.", "The phone is on the table."],
  "ขอพูดกับนกทางโทรศัพท์ ตอบให้รอสักครู่จะไปตามให้ เป็นบทสนทนาทางโทรศัพท์",
  "ผู้รับสายต้องไปตามคนที่ถูกขอสาย"
);
push(
  "P4", "Grammar: Comparatives", "Young-er", "NORMAL",
  "My sister is ______ than me. She is ten and I am twelve.",
  "younger",
  ["youngest", "more young", "youngly"],
  "เปรียบเทียบอายุสองคนใช้ 'younger than' เป็น comparative ของ young",
  "อายุน้อยกว่าเมื่อเทียบกันสองคน"
);
push(
  "P4", "Vocabulary in Context", "Jobs in school", "NORMAL",
  "The ______ teaches us English and checks our homework every day.",
  "teacher",
  ["guard", "cook", "driver"],
  "คนที่สอนภาษาอังกฤษและตรวจการบ้านคือ 'teacher' (ครู) เป็นคำศัพท์อาชีพในโรงเรียน",
  "อาชีพที่สอนหนังสือในห้องเรียน"
);
push(
  "P4", "Signs & Notices", "Library notice", "NORMAL",
  "Notice: “Please return books within two weeks.” What must borrowers do?",
  "Bring books back in fourteen days.",
  ["Keep books for a whole year.", "Buy new books every two weeks.", "Read books inside the library only."],
  "ประกาศให้คืนหนังสือภายในสองสัปดาห์ คือสิบสี่วัน เป็นการตีความประกาศห้องสมุด",
  "สองสัปดาห์เท่ากับกี่วัน"
);
push(
  "P4", "Grammar: Past Simple", "Did question", "NORMAL",
  "______ you enjoy the school concert last night?",
  "Did",
  ["Do yesterday", "Does", "Are"],
  "คำถามอดีต last night ใช้กริยาช่วย 'Did' นำหน้าและกริยาแท้รูปเดิม เป็น Past Simple question",
  "คำถามเกี่ยวกับเมื่อคืนใช้กริยาช่วยตัวใด"
);
push(
  "P4", "Vocabulary in Context", "Feelings", "NORMAL",
  "I was ______ when I heard a loud noise in the dark room.",
  "scared",
  ["excited happy", "proud", "relaxed calm"],
  "ได้ยินเสียงดังในห้องมืดรู้สึก 'scared' (กลัว) เป็นคำศัพท์ความรู้สึก",
  "ความรู้สึกเมื่อตกใจเสียงดังในที่มืด"
);
push(
  "P4", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “Our class planted twenty trees near the school gate last month. Each group of students waters five trees every week.”\nHow many trees did the class plant?",
  "Twenty trees near the gate.",
  ["Five trees near the gate.", "Twelve trees near the gate.", "Fifty trees near the gate."],
  "ข้อความบอกว่าปลูกต้นไม้ยี่สิบต้น เป็นการจับรายละเอียดจำนวน",
  "ตัวเลขที่อยู่หน้าคำว่าต้นไม้ในประโยคแรก"
);
push(
  "P4", "Sentence Structure", "Question order", "NORMAL",
  "Choose the CORRECT question.",
  "Where does she live now?",
  ["Where she does live now?", "Where does live she now?", "Does where she live now?"],
  "คำถาม Wh- เรียง Wh + does + ประธาน + กริยาเดิม คือ 'Where does she live now?' เป็นโครงสร้างคำถาม",
  "เริ่มด้วยคำถามสถานที่แล้วตามด้วยกริยาช่วย"
);
push(
  "P4", "Grammar: Past Continuous intro", "While", "HARD",
  "While I ______ to school this morning, I saw an accident.",
  "was walking",
  ["walk yesterday", "walks", "am walk"],
  "เหตุการณ์กำลังดำเนินในอดีตขณะเห็นอุบัติเหตุ ใช้ Past Continuous 'was walking' กับ while เป็น tense เล่าเรื่อง",
  "เหตุการณ์ยาวในอดีตที่ถูกแทรกด้วยเหตุการณ์สั้น"
);
push(
  "P4", "Vocabulary in Context", "Synonym", "HARD",
  "The teacher asked us to be silent during the test. “Silent” means ______.",
  "making no noise at all",
  ["talking very softly together", "writing answers quickly", "sitting in straight rows"],
  "silent หมายถึงเงียบ ไม่ส่งเสียงเลย เป็นคำพ้องความหมายในบริบทห้องสอบ",
  "สภาพห้องที่ไม่มีเสียงพูด"
);
push(
  "P4", "Reading Comprehension", "Inference", "HARD",
  "Read: “The ground was wet and there were puddles everywhere. Leaves and small branches covered the road after the night.”\nWhat probably happened last night?",
  "There was a heavy rainstorm.",
  ["It snowed all night long.", "A parade passed through town.", "Workers cleaned the road."],
  "พื้นเปียก แอ่งน้ำ และกิ่งไม้ร่วงบอกว่าฝนตกหนักเมื่อคืน เป็นการอนุมานจากเบาะแส",
  "เบาะแสบนพื้นถนนหลังค่ำคืน"
);
push(
  "P4", "Dialogue / Conversation", "Giving advice", "HARD",
  "Friend: I have a stomachache.\nYou: ______",
  "You should see a doctor soon.",
  ["You should eat more spicy food.", "You should run very fast now.", "You should stay up all night."],
  "เพื่อนปวดท้อง ควรแนะนำให้ไปหาหมอ ใช้ should ให้คำแนะนำ เป็นบทสนทนาให้คำแนะนำ",
  "คำแนะนำที่ปลอดภัยเมื่อไม่สบาย"
);
push(
  "P4", "Grammar: Superlatives", "Irregular good", "HARD",
  "She is ______ student in our class. She always gets top marks.",
  "the best",
  ["the goodest", "better", "more good"],
  "good ขั้นสุดเปลี่ยนรูปเป็น 'the best' เป็น superlative ผิดปกติที่ต้องจำ",
  "ที่สุดของคำว่าดีเปลี่ยนรูปทั้งคำ"
);
push(
  "P4", "Vocabulary in Context", "Phrasal verb", "HARD",
  "Please ______ your shoes before entering the temple hall.",
  "take off",
  ["put on", "turn on", "look after"],
  "ถอดรองเท้าใช้ phrasal verb 'take off' ส่วน put on คือสวมใส่ เป็นกริยาวลีในชีวิตประจำวัน",
  "การกระทำก่อนเข้าศาลาวัด"
);
push(
  "P4", "Grammar: Prepositions", "For duration", "HARD",
  "We waited for the bus ______ twenty minutes this morning.",
  "for",
  ["since", "at", "from"],
  "ระยะเวลา twenty minutes ใช้บุพบท 'for' ส่วน since ใช้กับจุดเริ่มต้น เป็น preposition of time",
  "ช่วงระยะเวลา ไม่ใช่จุดเริ่มต้น"
);
push(
  "P4", "Spelling", "Suffix -ful", "HARD",
  "Which word meaning “pretty to look at” is spelled CORRECTLY?",
  "beautiful",
  ["beautifull", "beutiful", "beautyful"],
  "คำที่สะกดถูกคือ 'beautiful' เปลี่ยน y เป็น i แล้วเติม ful ตัว l เดียว เป็นกฎการเติม suffix",
  "คำว่าสวยงามลงท้ายด้วยเสียงฟูล"
);
push(
  "P4", "Reading Comprehension", "Main idea", "HARD",
  "Read: “Drinking enough water keeps our bodies healthy. It helps our skin, our brains, and our muscles work well every day.”\nWhat is the main idea?",
  "Water is good for our health.",
  ["Water is only for athletes.", "Skin needs expensive cream.", "Brains work only at night."],
  "บทอ่านบอกประโยชน์ของน้ำต่อร่างกายหลายด้าน ใจความหลักคือน้ำดีต่อสุขภาพ",
  "ทุกประโยคพูดถึงประโยชน์ของน้ำ"
);
push(
  "P4", "Grammar: Modal should", "Advice", "HARD",
  "You look tired. You ______ go to bed earlier tonight.",
  "should",
  ["shoulds", "should to", "are should"],
  "ให้คำแนะนำใช้ modal 'should' ตามด้วยกริยาช่อง 1 เป็นโครงสร้าง should + V1",
  "คำช่วยแนะนำตามด้วยกริยาเดิม"
);
push(
  "P4", "Dialogue / Conversation", "Asking permission", "HARD",
  "Student: ______ I go to the toilet, please?\nTeacher: Yes, you may.",
  "May",
  ["Must to", "Am", "Does"],
  "ขออนุญาตอย่างสุภาพใช้ 'May I ...?' เป็นสำนวนขออนุญาตในห้องเรียน",
  "คำขึ้นต้นประโยคขออนุญาตอย่างสุภาพ"
);
push(
  "P4", "Vocabulary in Context", "Antonym", "HARD",
  "The test was easy for me, but it was ______ for my friend.",
  "difficult",
  ["simple", "short", "fun"],
  "easy (ง่าย) ตรงข้ามกับ 'difficult' (ยาก) เป็นคำตรงข้ามในบริบทข้อสอบ",
  "คำตรงข้ามของง่าย"
);
push(
  "P4", "Signs & Notices", "Prohibition", "HARD",
  "A sign in the museum says: “DO NOT TOUCH THE PAINTINGS.” What must visitors do?",
  "Look at paintings without touching.",
  ["Touch paintings very gently.", "Take paintings home with them.", "Clean paintings every morning."],
  "ป้ายห้ามจับภาพวาด ผู้ชมจึงดูได้อย่างเดียวโดยไม่สัมผัส เป็นการอ่านป้ายห้าม",
  "การกระทำที่ป้ายห้ามทำกับภาพ"
);
push(
  "P4", "Grammar: Error Identification", "Comparative", "HARD",
  "Which part has a GRAMMAR ERROR?\n“(A) This book / (B) is / (C) more better / (D) than that one.”",
  "(C) more better",
  ["(A) This book", "(B) is", "(D) than that one."],
  "better เป็น comparative อยู่แล้ว ใช้ more better ซ้ำซ้อนและผิด เป็นข้อสอบหาจุดผิดเรื่อง comparative",
  "คำเปรียบเทียบที่ซ้ำสองชั้น"
);
push(
  "P4", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “Krit practised the piano every day for a month. At the school concert, he played without looking at the music and everyone clapped loudly.”\nWhy did everyone clap?",
  "Krit played very well at the concert.",
  ["Krit stopped playing very early.", "The concert ended at that moment.", "Krit brought a new piano along."],
  "ฝึกทุกวันและเล่นโดยไม่ดูโน้ต แสดงว่าเล่นได้ดีมาก คนจึงปรบมือ เป็นการอนุมาน",
  "ผลของการฝึกซ้อมทุกวัน"
);
push(
  "P4", "Vocabulary in Context", "Context clue", "EXPERT",
  "The ancient temple was built hundreds of years ago. “Ancient” means ______.",
  "very old indeed",
  ["newly built recently", "tall and beautiful", "open to visitors"],
  "สร้างมาหลายร้อยปีแล้ว ancient จึงหมายถึงเก่าแก่มาก เป็นการเดาความหมายจากบริบท",
  "อายุหลายร้อยปีบอกความหมายของคำ"
);
push(
  "P4", "Grammar: Sentence Structure", "Because clause", "EXPERT",
  "Choose the sentence that is CORRECT and makes sense.",
  "Because it was late, we took a taxi home.",
  ["Because it was late, so we took a taxi.", "It was late because we took a taxi home.", "We took a taxi because home was late."],
  "because นำเหตุและประโยคหลักบอกผล ไม่ใช้ so ซ้ำ เป็นโครงสร้างประโยคเหตุผลที่ถูกต้อง",
  "เหตุและผลต้องไม่สลับกันและไม่ใช้คำเชื่อมซ้ำ"
);
push(
  "P4", "Dialogue / Conversation", "Responding to news", "EXPERT",
  "Friend: I passed the English test with full marks!\nYou: ______",
  "Congratulations! Well done, friend.",
  ["I am sorry to hear that.", "Never mind, try again later.", "That is too bad for you."],
  "เพื่อนสอบได้คะแนนเต็ม ควรแสดงความยินดี เป็นบทสนทนาตอบข่าวดี",
  "ปฏิกิริยาเมื่อเพื่อนประสบความสำเร็จ"
);
push(
  "P4", "Grammar: Pronouns", "Reflexive intro", "EXPERT",
  "Be careful with that knife. You might cut ______ while cooking.",
  "yourself",
  ["you", "your", "yours"],
  "ประธานและกรรมเป็นคนเดียวกัน (you) ใช้ reflexive pronoun 'yourself' เป็นสรรพนามสะท้อน",
  "ผู้กระทำและผู้ได้รับผลเป็นคนเดียวกัน"
);
push(
  "P4", "Vocabulary in Context", "Word meaning", "EXPERT",
  "A “journey” is a long trip from one place to another. Which sentence uses it correctly?",
  "Our journey to the mountains took six hours.",
  ["I journey my homework every evening.", "The journey is on the table now.", "She journeys very happy today."],
  "journey เป็นคำนามหมายถึงการเดินทางไกล ใช้ในประโยคแรกถูกต้อง เป็นการใช้คำตามชนิดคำ",
  "คำนี้เป็นคำนาม ไม่ใช่กริยาหรือคุณศัพท์"
);

// ---- P5 (140 items) ----
push(
  "P5", "Grammar: Quantifiers", "Some / any", "BASIC",
  "There is ______ milk in the fridge. Would you like a glass?",
  "some",
  ["any", "many", "few"],
  "ประโยคบอกเล่ามีน้ำนมอยู่ ใช้ 'some' กับคำนามนับไม่ได้ milk เป็น quantifier พื้นฐาน",
  "ประโยคบอกเล่าเกี่ยวกับของที่มีอยู่"
);
push(
  "P5", "Vocabulary in Context", "Environment", "BASIC",
  "We should plant more trees to keep the air clean and ______.",
  "fresh",
  ["dirty", "noisy", "empty"],
  "ต้นไม้ทำให้อากาศสะอาดและ 'fresh' (สดชื่น) เป็นคำศัพท์สิ่งแวดล้อม",
  "อากาศที่ดีเมื่อมีต้นไม้มาก"
);
push(
  "P5", "Grammar: Past Simple", "Irregular eat", "BASIC",
  "We ______ grilled fish and rice for dinner last night.",
  "ate",
  ["eated", "eats", "eating"],
  "eat รูปอดีตผิดปกติคือ 'ate' ใช้กับ last night เป็น Past Simple",
  "กริยากินในอดีตเปลี่ยนรูป"
);
push(
  "P5", "Dialogue / Conversation", "Asking opinion", "BASIC",
  "A: What do you think of this film?\nB: ______",
  "I think it is very exciting.",
  ["I watched it last Sunday.", "It starts at seven tonight.", "The cinema is near school."],
  "ถามความคิดเห็น ตอบว่า 'I think it is...' เป็นบทสนทนาแสดงความคิดเห็น",
  "คำถามถามความเห็น ไม่ใช่เวลา"
);
push(
  "P5", "Vocabulary in Context", "Travel", "BASIC",
  "Before travelling abroad, you need a ______ to show at the airport.",
  "passport",
  ["ticket stub", "suitcase", "camera"],
  "เดินทางต่างประเทศต้องมี 'passport' (หนังสือเดินทาง) แสดงที่สนามบิน เป็นคำศัพท์การเดินทาง",
  "เอกสารสำคัญเมื่อออกนอกประเทศ"
);
push(
  "P5", "Grammar: Comparatives", "Big-ger", "BASIC",
  "Bangkok is ______ than Chiang Mai in population and size.",
  "bigger",
  ["biggest", "more big", "bigly"],
  "เปรียบเทียบสองเมืองใช้ comparative 'bigger than' และซ้ำตัว g เป็นกฎคำพยางค์เดียวสระสั้น",
  "เปรียบเทียบสองเมืองและคำลงท้ายตัวเดียวหลังสระสั้น"
);
push(
  "P5", "Signs & Notices", "Traffic sign", "BASIC",
  "A sign says: “SPEED LIMIT 60”. What does it tell drivers?",
  "Do not drive faster than 60.",
  ["Drive at exactly 60 always.", "Stop after driving 60 metres.", "Park here for 60 minutes."],
  "ป้ายจำกัดความเร็วบอกว่าห้ามขับเกิน 60 เป็นการอ่านป้ายจราจร",
  "ตัวเลขบนป้ายคือความเร็วสูงสุด"
);
push(
  "P5", "Vocabulary in Context", "Health habits", "BASIC",
  "Brushing your teeth twice a day helps prevent tooth ______.",
  "decay",
  ["growth", "colour", "strength"],
  "แปรงฟันป้องกันฟันผุ คือ tooth 'decay' เป็นคำศัพท์สุขภาพช่องปาก",
  "ปัญหาฟันที่เกิดจากไม่แปรงฟัน"
);
push(
  "P5", "Grammar: Future will", "Prediction", "BASIC",
  "I think our team ______ win the match tomorrow afternoon.",
  "will",
  ["wins yesterday", "won", "winning"],
  "คาดการณ์อนาคต tomorrow ใช้ 'will' ตามด้วยกริยาช่อง 1 เป็น Future Simple",
  "การคาดเดาเหตุการณ์พรุ่งนี้"
);
push(
  "P5", "Dialogue / Conversation", "Ordering food", "BASIC",
  "Server: Are you ready to order your lunch now?\nCustomer: ______",
  "I'd like chicken rice, please.",
  ["I ordered food yesterday.", "The restaurant is very clean.", "I usually eat at home."],
  "บริกรถามว่าจะสั่งอะไร ตอบชื่ออาหารอย่างสุภาพ เป็นบทสนทนาสั่งอาหาร",
  "ลูกค้าบอกเมนูที่ต้องการ"
);
push(
  "P5", "Grammar: Quantifiers", "Much / many", "NORMAL",
  "How ______ water do you drink every day to stay healthy?",
  "much",
  ["many", "few", "several"],
  "water นับไม่ได้ ถามปริมาณใช้ 'How much' เป็น quantifier กับนามนับไม่ได้",
  "น้ำนับเป็นแก้วหรือลิตร ไม่นับเป็นชิ้น"
);
push(
  "P5", "Vocabulary in Context", "Science words", "NORMAL",
  "Plants need sunlight and water to ______ and make their own food.",
  "grow",
  ["melt", "freeze", "float"],
  "พืชต้องการแสงและน้ำเพื่อ 'grow' (เจริญเติบโต) เป็นคำศัพท์วิทยาศาสตร์พื้นฐาน",
  "สิ่งที่พืชทำเมื่อได้รับแสงและน้ำ"
);
push(
  "P5", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The museum is open from Tuesday to Sunday. Admission is free for children under twelve, but adults pay fifty baht.”\nWho must pay to enter?",
  "Adults visiting the museum.",
  ["Children under twelve years.", "Students on school trips only.", "Everyone on Sunday mornings."],
  "เด็กต่ำกว่าสิบสองเข้าฟรี ผู้ใหญ่จ่ายห้าสิบบาท เป็นการจับรายละเอียดเงื่อนไข",
  "กลุ่มที่ไม่ได้ระบุว่าเข้าฟรี"
);
push(
  "P5", "Grammar: Past Continuous", "Interrupted action", "NORMAL",
  "I ______ a shower when the phone rang in the living room.",
  "was taking",
  ["take yesterday", "takes", "am take"],
  "กำลังอาบน้ำอยู่เมื่อโทรศัพท์ดัง ใช้ Past Continuous 'was taking' เป็นเหตุการณ์ยาวในอดีตถูกแทรก",
  "เหตุการณ์ที่กำลังดำเนินเมื่อโทรศัพท์ดัง"
);
push(
  "P5", "Dialogue / Conversation", "Making plans", "NORMAL",
  "A: Shall we go cycling this Saturday?\nB: ______",
  "That sounds like a great idea.",
  ["I went cycling last week.", "Cycling is good exercise daily.", "My bicycle is blue and new."],
  "ชวนไปปั่นจักรยาน ตอบรับว่า 'That sounds like a great idea.' เป็นบทสนทนาวางแผน",
  "ตอบรับข้อเสนอทำกิจกรรมร่วมกัน"
);
push(
  "P5", "Vocabulary in Context", "Opposites", "NORMAL",
  "The opposite of “brave” is ______. He is afraid of everything.",
  "cowardly",
  ["strong", "kind", "honest"],
  "brave (กล้าหาญ) ตรงข้ามกับ 'cowardly' (ขี้ขลาด) เป็นคำตรงข้าม",
  "คนที่กลัวทุกอย่างมีลักษณะตรงข้ามกับกล้าหาญ"
);
push(
  "P5", "Grammar: Adverbs", "Manner -ly", "NORMAL",
  "Please drive ______ on this narrow road because children are playing.",
  "carefully",
  ["careful", "care", "caring"],
  "ขยายกริยา drive ต้องใช้ adverb 'carefully' เป็นคำวิเศษณ์บอกอาการ",
  "คำขยายกริยาขับรถอย่างระมัดระวัง"
);
push(
  "P5", "Spelling", "Suffix -tion", "NORMAL",
  "Which word meaning “facts and details” is spelled CORRECTLY?",
  "information",
  ["informasion", "infomation", "informattion"],
  "คำที่สะกดถูกคือ 'information' (ข้อมูล) ลงท้าย tion เป็นทักษะการสะกดคำยาว",
  "คำว่าข้อมูลลงท้ายด้วยเสียงชั่น"
);
push(
  "P5", "Grammar: Pronouns", "Mine / yours", "NORMAL",
  "This umbrella is not mine. It must be ______, because you left it here.",
  "yours",
  ["your", "you", "yourself"],
  "สรรพนามแสดงเจ้าของที่ยืนเดี่ยวแทน your umbrella คือ 'yours' เป็น possessive pronoun",
  "คำแทนสิ่งของของคู่สนทนาโดยไม่มีคำนามตามหลัง"
);
push(
  "P5", "Vocabulary in Context", "Places", "NORMAL",
  "Ships arrive and leave from a ______ near the sea.",
  "port",
  ["desert", "valley", "forest"],
  "เรือเข้าและออกจาก 'port' (ท่าเรือ) ริมทะเล เป็นคำศัพท์สถานที่",
  "สถานที่ที่เรือเทียบท่า"
);
push(
  "P5", "Reading Comprehension", "Sequence", "NORMAL",
  "Read: “To make lemonade, first squeeze the lemons. Then add water and sugar. Stir well, and finally add ice before serving.”\nWhat is the last step?",
  "Add ice before serving it.",
  ["Squeeze the lemons first.", "Add water and sugar then.", "Stir the mixture very well."],
  "ขั้นตอนสุดท้ายคือเติมน้ำแข็งก่อนเสิร์ฟ สังเกตคำว่า finally เป็นการอ่านลำดับขั้นตอน",
  "คำบอกขั้นตอนสุดท้ายในบทอ่าน"
);
push(
  "P5", "Grammar: Modal could", "Past ability", "NORMAL",
  "When I was five, I ______ ride a bicycle without help.",
  "could",
  ["can yesterday", "cans", "am can"],
  "ความสามารถในอดีตใช้ 'could' เป็นรูปอดีตของ can",
  "ความสามารถเมื่ออายุห้าขวบในอดีต"
);
push(
  "P5", "Dialogue / Conversation", "Asking directions", "NORMAL",
  "Tourist: How can I get to the Grand Palace?\nYou: ______",
  "You can take a boat along the river.",
  ["The palace is very beautiful indeed.", "I visited it last year with family.", "It opens early in the morning."],
  "ถามวิธีเดินทาง ต้องบอกพาหนะและเส้นทาง เป็นบทสนทนาบอกทาง",
  "คำถามถามวิธีไป ไม่ใช่เวลเปิด"
);
push(
  "P5", "Vocabulary in Context", "Feelings", "NORMAL",
  "She felt ______ when she lost her favourite toy at the park.",
  "upset",
  ["delighted", "relaxed", "confident"],
  "ทำของเล่นชิ้นโปรดหายรู้สึก 'upset' (เสียใจ/ไม่สบายใจ) เป็นคำศัพท์อารมณ์",
  "ความรู้สึกเมื่อของรักหายไป"
);
push(
  "P5", "Grammar: Articles", "The unique", "NORMAL",
  "______ sun rises in the east and sets in the west.",
  "The",
  ["A", "An", "Some"],
  "สิ่งที่มีเพียงหนึ่งเดียวอย่างดวงอาทิตย์ใช้ 'the' นำหน้า เป็นกฎ article กับสิ่งเฉพาะหนึ่งเดียว",
  "สิ่งเดียวในโลกที่ขึ้นทางทิศตะวันออก"
);
push(
  "P5", "Signs & Notices", "Notice", "NORMAL",
  "Notice: “All students must wear school uniforms on Monday.” What is required?",
  "Uniforms must be worn on Mondays.",
  ["Uniforms are sold on Mondays.", "Students may wear any clothes.", "Monday is a school holiday."],
  "ประกาศกำหนดให้ใส่ชุดนักเรียนวันจันทร์ เป็นการตีความข้อกำหนด",
  "คำว่า must บอกข้อบังคับ"
);
push(
  "P5", "Vocabulary in Context", "Technology", "NORMAL",
  "We use a ______ to type documents and search for information online.",
  "computer",
  ["television", "refrigerator", "washing machine"],
  "พิมพ์เอกสารและค้นข้อมูลออนไลน์ใช้ 'computer' เป็นคำศัพท์เทคโนโลยี",
  "อุปกรณ์สำหรับพิมพ์งานและค้นอินเทอร์เน็ต"
);
push(
  "P5", "Grammar: Question Forms", "How far", "NORMAL",
  "______ is it from your house to the school? About two kilometres.",
  "How far",
  ["How long time", "How many", "How old"],
  "คำตอบบอกระยะทาง คำถามใช้ 'How far' เป็น Wh-question ถามระยะทาง",
  "คำตอบเป็นกิโลเมตร"
);
push(
  "P5", "Reading Comprehension", "Inference", "HARD",
  "Read: “The farmer looked at the dry fields and shook his head. His rice plants were yellow, and the canal had almost no water left.”\nWhat problem does the farmer face?",
  "There is not enough water for rice.",
  ["His rice is ready to harvest now.", "The canal is too full of water.", "He has too many workers helping."],
  "นาแห้ง ต้นข้าวเหลือง คลองแทบไม่มีน้ำ บอกว่าขาดน้ำ เป็นการอนุมานปัญหา",
  "เบาะแสเรื่องนาแห้งและคลองไม่มีน้ำ"
);
push(
  "P5", "Grammar: Present Perfect intro", "Ever experience", "HARD",
  "Have you ______ visited the zoo in Chiang Mai before?",
  "ever",
  ["yesterday", "last week", "ago"],
  "ถามประสบการณ์ในชีวิตใช้ Present Perfect กับ 'ever' ไม่ใช้คำบอกเวลาอดีตเฉพาะ เป็นโครงสร้าง have you ever + V3",
  "คำถามประสบการณ์เคยหรือไม่เคย"
);
push(
  "P5", "Vocabulary in Context", "Context clue", "HARD",
  "The instructions were so confusing that nobody understood them. “Confusing” means ______.",
  "hard to understand clearly",
  ["easy to follow step by step", "written in big letters", "given by a kind teacher"],
  "ไม่มีใครเข้าใจคำสั่ง confusing จึงหมายถึงเข้าใจยาก เป็นการเดาความหมายจากบริบท",
  "ผลที่เกิดกับทุกคนคือไม่เข้าใจ"
);
push(
  "P5", "Dialogue / Conversation", "Complaint politely", "HARD",
  "At a restaurant, your soup is cold. What do you say politely?",
  "Excuse me, my soup is cold.",
  ["This soup is terrible, hurry up!", "You are a very bad cook.", "I will never eat here again."],
  "ร้องเรียนอย่างสุภาพเริ่มด้วย Excuse me และบอกปัญหา เป็นบทสนทนาสถานการณ์จริง",
  "บอกปัญหาอย่างสุภาพโดยไม่ตำหนิบุคคล"
);
push(
  "P5", "Grammar: Superlatives", "Most careful", "HARD",
  "Of all the drivers, Uncle Som is ______ one on the road.",
  "the most careful",
  ["more careful", "carefulest", "most careful than"],
  "เปรียบเทียบที่สุดในกลุ่มใช้ 'the most careful' กับคำคุณศัพท์ยาว เป็น superlative",
  "ที่สุดในกลุ่มทั้งหมดต้องมีคำนำหน้าเฉพาะ"
);
push(
  "P5", "Vocabulary in Context", "Phrasal verb", "HARD",
  "Please ______ the lights when you leave the classroom.",
  "turn off",
  ["turn up loud", "look for", "get up"],
  "ปิดไฟใช้ phrasal verb 'turn off' เป็นกริยาวลีในชีวิตประจำวัน",
  "การกระทำกับสวิตช์ไฟเมื่อออกจากห้อง"
);
push(
  "P5", "Grammar: Prepositions", "Since / for", "HARD",
  "We have lived in this town ______ 2020, for six years now.",
  "since",
  ["for", "at", "by"],
  "จุดเริ่มต้นปี 2020 ใช้ 'since' ส่วนระยะเวลาใช้ for เป็น preposition กับ Present Perfect",
  "ปีที่เป็นจุดเริ่มต้นใช้บุพบทตัวใด"
);
push(
  "P5", "Spelling", "Homophone choice", "HARD",
  "Choose the correct word: “I can ______ the birds singing in the trees.”",
  "hear",
  ["here", "heir", "herd"],
  "ได้ยินเสียงนกใช้ 'hear' ส่วน here คือที่นี่ เป็นคำพ้องเสียง (homophone) ที่ต้องเลือกตามความหมาย",
  "กริยาที่เกี่ยวกับเสียงร้องของนก"
);
push(
  "P5", "Reading Comprehension", "Main idea", "HARD",
  "Read: “Exercise makes our hearts stronger. It also helps us sleep better and feel happier. Doctors say children should play actively every day.”\nWhat is the main idea?",
  "Exercise is good for children.",
  ["Doctors work in hospitals daily.", "Sleeping late makes us happy.", "Hearts are inside our bodies."],
  "บทอ่านบอกประโยชน์ของการออกกำลังกายหลายด้าน ใจความหลักคือการออกกำลังกายดีต่อเด็ก",
  "ทุกประโยคสนับสนุนประโยชน์ของกิจกรรม"
);
push(
  "P5", "Grammar: Modal mustn't", "Prohibition", "HARD",
  "You ______ play with matches. It is very dangerous.",
  "mustn't",
  ["don't must", "mustn't to", "aren't must"],
  "ห้ามทำสิ่งอันตรายใช้ 'mustn't' ตามด้วยกริยาช่อง 1 เป็น modal บอกข้อห้าม",
  "คำช่วยห้ามตามด้วยกริยาเดิม"
);
push(
  "P5", "Dialogue / Conversation", "Agreeing", "HARD",
  "A: I think reading every day helps us learn new words.\nB: ______",
  "I agree with you completely.",
  ["I disagree with that idea.", "Reading is only for teachers.", "New words are very difficult."],
  "เห็นด้วยกับความคิดเห็นใช้ 'I agree with you' เป็นบทสนทนาแสดงความเห็นพ้อง",
  "ตอบเมื่อคิดเหมือนคู่สนทนา"
);
push(
  "P5", "Vocabulary in Context", "Antonym", "HARD",
  "The opposite of “ancient” is ______. This building was finished last year.",
  "modern",
  ["old", "historic", "traditional"],
  "ancient (โบราณ) ตรงข้ามกับ 'modern' (ทันสมัย) เป็นคำตรงข้าม",
  "อาคารเพิ่งสร้างเสร็จปีที่แล้วเป็นแบบใด"
);
push(
  "P5", "Grammar: Error Identification", "Quantifier", "HARD",
  "Which part has a GRAMMAR ERROR?\n“(A) There are / (B) much / (C) students / (D) in the hall.”",
  "(B) much",
  ["(A) There are", "(C) students", "(D) in the hall."],
  "students นับได้พหูพจน์ต้องใช้ many ไม่ใช่ much เป็นข้อสอบหาจุดผิดเรื่อง quantifier",
  "นามนับได้หลายคนใช้คำบอกปริมาณตัวใด"
);
push(
  "P5", "Signs & Notices", "Warning sign", "HARD",
  "A sign says: “DANGER: DEEP WATER.” What should children do?",
  "Stay away from the deep water.",
  ["Swim alone in the deep water.", "Dive into the water quickly.", "Play games beside the edge."],
  "ป้ายเตือนน้ำลึกอันตราย เด็กควรอยู่ห่าง เป็นการอ่านป้ายเตือนภัย",
  "คำเตือนอันตรายเกี่ยวกับน้ำลึก"
);
push(
  "P5", "Sentence Structure", "Although", "HARD",
  "Which sentence correctly uses “although” to show contrast?",
  "Although it was hot, we played outside.",
  ["Although it was hot, but we played outside.", "It was hot although we played outside happily.", "Although hot, we played but outside."],
  "although เชื่อมความขัดแย้งและไม่ใช้ but ซ้ำ เป็นโครงสร้างประโยคซับซ้อน",
  "คำเชื่อมขัดแย้งไม่ใช้คู่กับคำว่าแต่"
);
push(
  "P5", "Grammar: Tag questions intro", "Positive statement", "HARD",
  "You like mangoes, ______?",
  "don't you",
  ["do you", "doesn't you", "aren't you"],
  "ประโยคบอกเล่า Present Simple กับประธาน you ใช้ tag ปฏิเสธ 'don't you' เป็น question tag พื้นฐาน",
  "ประโยคบอกเล่าใช้ส่วนท้ายปฏิเสธ"
);
push(
  "P5", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “When the teacher asked for volunteers, everyone looked down at their desks. Only Mali raised her hand slowly and smiled.”\nWhat can we infer about Mali?",
  "She was brave enough to volunteer.",
  ["She did not hear the teacher.", "She wanted to leave the classroom.", "She was looking for her pencil."],
  "ทุกคนก้มหน้าแต่มะลิยกมือ แสดงว่าเธอกล้าอาสา เป็นการอนุมานลักษณะตัวละคร",
  "เธอทำต่างจากเพื่อนทุกคนอย่างไร"
);
push(
  "P5", "Vocabulary in Context", "Figurative", "EXPERT",
  "The news was a ray of sunshine after a difficult week. This means the news ______.",
  "made people feel hopeful",
  ["was about sunny weather", "came from the sun itself", "arrived early in the morning"],
  "สำนวน a ray of sunshine หมายถึงสิ่งที่ทำให้มีความหวัง เป็นภาษาภาพพจน์",
  "ข่าวที่ทำให้สัปดาห์ยาก ๆ รู้สึกดีขึ้น"
);
push(
  "P5", "Grammar: Comparatives", "Less ... than", "EXPERT",
  "This bag is less expensive than that one, so it costs ______.",
  "a smaller amount of money",
  ["a larger amount of money", "exactly the same money", "no money at all today"],
  "less expensive หมายถึงราคาถูกกว่า จึงจ่ายเงินน้อยกว่า เป็น comparative แบบ less ... than",
  "คำว่า less บอกปริมาณที่น้อยกว่า"
);
push(
  "P5", "Dialogue / Conversation", "Indirect request", "EXPERT",
  "You want the window opened because it is hot. What is the most polite way?",
  "Would you mind opening the window?",
  ["Open the window right now please.", "Why is the window still closed?", "The window must be opened by you."],
  "ขอร้องสุภาพที่สุดใช้ 'Would you mind + V-ing?' เป็นสำนวนขอร้องระดับสูง",
  "รูปแบบขอร้องที่สุภาพที่สุดในตัวเลือก"
);
push(
  "P5", "Grammar: Pronouns", "Each other", "EXPERT",
  "The two friends help ______ with homework every afternoon.",
  "each other",
  ["themselves alone", "himself", "itself"],
  "เพื่อนสองคนช่วยกันและกันใช้ reciprocal pronoun 'each other' เป็นสรรพนามตอบแทน",
  "การช่วยเหลือซึ่งกันและกันระหว่างสองคน"
);
push(
  "P5", "Vocabulary in Context", "Word formation", "EXPERT",
  "The noun form of the verb “decide” is ______.",
  "decision",
  ["decidingly", "deciderness", "decideful"],
  "คำนามของ decide คือ 'decision' (การตัดสินใจ) เป็นการสร้างคำ (word formation)",
  "รูปคำนามที่ลงท้ายด้วยเสียงชั่น"
);
push(
  "P5", "Vocabulary in Context", "Weather", "BASIC",
  "It is ______ today, so wear a hat and drink plenty of water.",
  "sunny",
  ["snowy", "foggy", "stormy"],
  "แดดจัดต้องใส่หมวกและดื่มน้ำมาก คือ 'sunny' เป็นคำศัพท์อากาศ",
  "อากาศที่มีแสงแดดแรง"
);
push(
  "P5", "Grammar: Present Simple", "Plural verb", "BASIC",
  "Birds ______ south in winter to find warmer weather.",
  "fly",
  ["flies", "flying", "flew yesterday"],
  "ประธานพหูพจน์ Birds ใน Present Simple ใช้กริยาไม่เติม s คือ 'fly'",
  "นกหลายตัวในกิจวัตรตามฤดูกาล"
);
push(
  "P5", "Dialogue / Conversation", "At the library", "BASIC",
  "Student: Can I borrow this book, please?\nLibrarian: ______",
  "Yes, for two weeks only.",
  ["Yes, it is a storybook.", "No, I read it yesterday.", "No, books are on shelves."],
  "ขอยืมหนังสือ บรรณารักษ์ตอบอนุญาตและบอกระยะเวลา เป็นบทสนทนาห้องสมุด",
  "คำตอบอนุญาตพร้อมเงื่อนไขเวลา"
);
push(
  "P5", "Vocabulary in Context", "Animals", "BASIC",
  "An ______ is the largest land animal and has a long trunk.",
  "elephant",
  ["giraffe", "hippopotamus", "rhinoceros"],
  "สัตว์บกใหญ่ที่สุดและมีงวงคือ 'elephant' (ช้าง) เป็นคำศัพท์สัตว์",
  "สัตว์ที่มีงวงยาวและตัวใหญ่ที่สุดบนบก"
);
push(
  "P5", "Grammar: Prepositions", "On foot", "BASIC",
  "We go to school ______ foot because it is near our house.",
  "on",
  ["by", "with", "in"],
  "สำนวนเดินไปใช้ 'on foot' ไม่ใช้ by foot เป็นสำนวนบุพบทการเดินทาง",
  "สำนวนการเดินทางด้วยการเดิน"
);
push(
  "P5", "Signs & Notices", "School notice", "BASIC",
  "Notice: “Sports Day is postponed to next Friday because of rain.” What happened?",
  "Sports Day moved to next Friday.",
  ["Sports Day was cancelled forever.", "Sports Day starts in the rain.", "Students must bring umbrellas."],
  "ประกาศเลื่อนวันกีฬาไปศุกร์หน้าเพราะฝน เป็นการตีความประกาศ",
  "คำว่า postponed หมายถึงเลื่อนออกไป"
);
push(
  "P5", "Vocabulary in Context", "Food groups", "BASIC",
  "Carrots and spinach are ______ that are good for our eyes.",
  "vegetables",
  ["fruits", "desserts", "drinks"],
  "แครอทและผักโขมเป็น 'vegetables' (ผัก) เป็นคำศัพท์อาหาร",
  "พืชที่กินเป็นกับข้าวและดีต่อสายตา"
);
push(
  "P5", "Grammar: Question Forms", "Whose", "BASIC",
  "______ notebook is on the teacher's desk? It has no name on it.",
  "Whose",
  ["Who's", "Whom", "Who"],
  "ถามเจ้าของสมุดใช้ 'Whose' ตามด้วยคำนาม เป็น Wh-question แสดงความเป็นเจ้าของ",
  "ถามว่าสมุดเป็นของใคร"
);
push(
  "P5", "Grammar: Quantifiers", "A few", "NORMAL",
  "I have ______ close friends at school, about three or four.",
  "a few",
  ["a little", "much", "many"],
  "friends นับได้พหูพจน์และมีจำนวนน้อยแต่พอใช้ 'a few' ส่วน a little ใช้กับนามนับไม่ได้",
  "เพื่อนจำนวนน้อยที่นับเป็นคนได้"
);
push(
  "P5", "Vocabulary in Context", "Environment", "NORMAL",
  "Throwing rubbish into rivers causes water ______, which harms fish.",
  "pollution",
  ["protection", "celebration", "decoration"],
  "ทิ้งขยะลงแม่น้ำทำให้เกิด 'pollution' (มลพิษ) เป็นคำศัพท์สิ่งแวดล้อม",
  "สิ่งที่ทำให้น้ำสกปรกและเป็นอันตรายต่อปลา"
);
push(
  "P5", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The cooking club meets every Wednesday after school in Room 12. Members learn to make salads, soups, and healthy snacks.”\nWhere does the club meet?",
  "In Room 12 after school.",
  ["In the school canteen daily.", "In Room 20 on Wednesdays.", "At the market every week."],
  "ข้อความระบุสถานที่ประชุมคือห้อง 12 เป็นการจับรายละเอียดสถานที่",
  "ตัวเลขห้องที่ระบุในบทอ่าน"
);
push(
  "P5", "Grammar: Past Continuous", "Were playing", "NORMAL",
  "At four o'clock yesterday, the boys ______ football in the field.",
  "were playing",
  ["was playing", "plays", "play yesterday"],
  "เวลาเฉพาะในอดีตและประธานพหูพจน์ใช้ Past Continuous 'were playing'",
  "เด็กหลายคนกำลังเล่น ณ เวลานั้นเมื่อวาน"
);
push(
  "P5", "Dialogue / Conversation", "Asking for repetition", "NORMAL",
  "A: The meeting starts at half past eight.\nB: Sorry, ______?",
  "could you say that again",
  ["where is the meeting room", "who is coming to meet", "why do we meet today"],
  "ฟังไม่ทันขอให้พูดซ้ำอย่างสุภาพว่า 'could you say that again?' เป็นบทสนทนาการสื่อสาร",
  "ขอให้คู่สนทนาทวนสิ่งที่พูด"
);
push(
  "P5", "Vocabulary in Context", "Synonym", "NORMAL",
  "“Rapid” means very fast. Which sentence uses a synonym correctly?",
  "The rapid river flowed quickly downhill.",
  ["The rapid turtle walked slowly home.", "She rapid her homework yesterday.", "A rapid is a kind of boat."],
  "rapid เป็นคุณศัพท์หมายถึงรวดเร็ว ใช้ขยายแม่น้ำที่ไหลเร็วได้ถูกต้อง เป็นคำพ้องความหมาย",
  "คำนี้ขยายสิ่งที่เคลื่อนที่เร็ว"
);
push(
  "P5", "Grammar: Adverbs", "Well", "NORMAL",
  "She sings very ______. Everyone enjoys listening to her voice.",
  "well",
  ["good", "betterly", "goodly"],
  "ขยายกริยา sings ใช้ adverb 'well' ส่วน good เป็นคุณศัพท์ เป็นกฎ good/well",
  "คำขยายกริยาร้องเพลงได้ไพเราะ"
);
push(
  "P5", "Spelling", "Double consonant", "NORMAL",
  "Which word meaning “in a happy way” is spelled CORRECTLY?",
  "happily",
  ["happilly", "hapily", "happylie"],
  "happy เปลี่ยน y เป็น i แล้วเติม ly เป็น 'happily' เป็นกฎการสะกด adverb",
  "คำว่าอย่างมีความสุขลงท้ายด้วยเสียงลี่"
);
push(
  "P5", "Grammar: Pronouns", "Object pronoun", "NORMAL",
  "I saw Nok at the market yesterday and waved at ______ warmly.",
  "her",
  ["she", "hers", "herself alone"],
  "กรรมของบุพบท at ที่แทน Nok คือ object pronoun 'her'",
  "คำแทนผู้หญิงในตำแหน่งหลังบุพบท"
);
push(
  "P5", "Vocabulary in Context", "Transport", "NORMAL",
  "A ______ carries many passengers along fixed routes in the city.",
  "bus",
  ["bicycle", "motorcycle", "taxi boat"],
  "รถที่บรรทุกผู้โดยสารจำนวนมากตามเส้นทางประจำคือ 'bus' เป็นคำศัพท์การเดินทาง",
  "พาหนะสาธารณะคันใหญ่ในเมือง"
);
push(
  "P5", "Reading Comprehension", "Vocabulary", "NORMAL",
  "Read: “The hikers reached the summit before noon. From the top of the mountain, they could see the whole valley below.”\n“Summit” means ______.",
  "the top of a mountain",
  ["the bottom of a valley", "a path through forest", "a camp near a river"],
  "ประโยคถัดไปบอกว่า from the top of the mountain จึงอนุมานว่า summit คือยอดเขา เป็นคำศัพท์ในบทอ่าน",
  "ตำแหน่งสูงสุดที่มองเห็นหุบเขาด้านล่าง"
);
push(
  "P5", "Grammar: Modal might", "Possibility", "NORMAL",
  "Take an umbrella. It ______ rain later this afternoon.",
  "might",
  ["mights", "might to", "is might"],
  "ความเป็นไปได้ในอนาคตใช้ modal 'might' ตามด้วยกริยาช่อง 1",
  "ฝนอาจตกหรือไม่ตกก็ได้ในบ่ายนี้"
);
push(
  "P5", "Dialogue / Conversation", "At a hotel", "NORMAL",
  "Guest: I have a reservation under the name Mali.\nReceptionist: ______",
  "Welcome. Your room is on floor three.",
  ["The hotel is near the beach.", "Breakfast starts at seven o'clock.", "Please enjoy your stay here."],
  "แขกแจ้งการจอง พนักงานต้อนรับทักทายและบอกห้อง เป็นบทสนทนาโรงแรม",
  "พนักงานตอบรับการเช็กอิน"
);
push(
  "P5", "Vocabulary in Context", "School life", "NORMAL",
  "Students must hand in their ______ on Friday morning before class.",
  "homework",
  ["uniforms", "lunches", "shoes"],
  "ส่งงานที่ครูมอบหมายวันศุกร์คือ 'homework' (การบ้าน) เป็นคำศัพท์โรงเรียน",
  "งานที่ทำที่บ้านแล้วนำมาส่งครู"
);
push(
  "P5", "Grammar: Articles", "A profession", "NORMAL",
  "My uncle is ______ engineer. He designs bridges and roads.",
  "an",
  ["a", "some", "any"],
  "engineer ขึ้นต้นเสียงสระและบอกอาชีพเอกพจน์ใช้ 'an' เป็น article กับอาชีพ",
  "เสียงแรกของชื่ออาชีพนี้เป็นสระ"
);
push(
  "P5", "Signs & Notices", "Instruction sign", "NORMAL",
  "A sign at the aquarium says: “DO NOT TAP ON THE GLASS.” Why?",
  "Tapping frightens the fish inside the tank.",
  ["Fish cannot hear any sounds at all.", "Visitors must clean the glass daily.", "The glass is made of thin paper."],
  "ห้ามเคาะกระจกเพราะทำให้ปลาตกใจ เป็นการตีความเหตุผลของป้าย",
  "ผลของการเคาะต่อสัตว์ในตู้"
);
push(
  "P5", "Reading Comprehension", "Inference", "HARD",
  "Read: “After the flood, villagers worked together to clean the temple grounds. They brought brooms, buckets, and drinking water for everyone.”\nWhat does this show about the villagers?",
  "They cooperate to help their community.",
  ["They want to close the temple.", "They dislike working with others.", "They caused the flood themselves."],
  "ชาวบ้านร่วมกันทำความสะอาดวัดหลังน้ำท่วม แสดงความร่วมมือช่วยเหลือชุมชน เป็นการอนุมาน",
  "การทำงานร่วมกันหลังภัยธรรมชาติ"
);
push(
  "P5", "Grammar: Present Perfect", "Just", "HARD",
  "I have ______ finished my homework, so I can play now.",
  "just",
  ["yesterday", "last night", "ago"],
  "เพิ่งทำเสร็จใช้ Present Perfect กับ 'just' วางระหว่าง have และกริยาช่อง 3",
  "เหตุการณ์เพิ่งเสร็จและผลยังอยู่ปัจจุบัน"
);
push(
  "P5", "Vocabulary in Context", "Context clue", "HARD",
  "The medicine should relieve your headache within an hour. “Relieve” means ______.",
  "make pain less severe",
  ["make pain much worse", "cause a new headache", "hide the medicine bottle"],
  "ยาช่วยบรรเทาปวดหัว relieve จึงหมายถึงทำให้ปวดน้อยลง เป็นการเดาความหมายจากบริบท",
  "ผลของยาต่ออาการปวด"
);
push(
  "P5", "Dialogue / Conversation", "Giving directions", "HARD",
  "Visitor: Is the post office far from here?\nYou: ______",
  "No, it is five minutes' walk.",
  ["Yes, I posted a letter yesterday.", "The post office sells stamps.", "I go there every Monday."],
  "ถามระยะทาง ตอบว่าเดินห้านาที เป็นบทสนทนาบอกทาง",
  "คำตอบบอกระยะทางด้วยการเดิน"
);
push(
  "P5", "Grammar: Comparatives", "Farther", "HARD",
  "Chiang Mai is ______ from Bangkok than Ayutthaya is.",
  "farther",
  ["farest", "more far", "farly"],
  "เปรียบเทียบระยะทางสองแห่งใช้ comparative ของ far คือ 'farther than'",
  "ระยะทางไกลกว่าเมื่อเทียบสองเมือง"
);
push(
  "P5", "Vocabulary in Context", "Phrasal verb", "HARD",
  "We need to ______ a solution to this problem together.",
  "find out",
  ["give up quickly", "run away from", "throw away now"],
  "หาทางออกของปัญหาใช้ phrasal verb 'find out' หมายถึงค้นพบหรือหาคำตอบ",
  "กริยาวลีหมายถึงค้นหาคำตอบ"
);
push(
  "P5", "Grammar: Prepositions", "Interested in", "HARD",
  "She is interested ______ learning Japanese songs and culture.",
  "in",
  ["on", "at", "for"],
  "สำนวน interested ต้องตามด้วยบุพบท 'in' และ V-ing เป็น collocation ที่ต้องจำ",
  "คำคุณศัพท์สนใจจับคู่กับบุพบทตัวใด"
);
push(
  "P5", "Spelling", "Homophone", "HARD",
  "Choose the correct word: “Their house is bigger than ______ house.”",
  "our",
  ["are", "hour", "or"],
  "หน้าคำนาม house ใช้ possessive adjective 'our' ส่วน are เป็นกริยา hour คือชั่วโมง เป็นคำพ้องเสียง",
  "คำแสดงเจ้าของของผู้พูดหลายคน"
);
push(
  "P5", "Reading Comprehension", "Main idea", "HARD",
  "Read: “Saving electricity helps families spend less money. Turning off lights and fans when leaving a room also protects the environment.”\nWhat is the main idea?",
  "Saving electricity has many benefits.",
  ["Fans are expensive to buy today.", "Families should never use lights.", "Rooms must always stay dark."],
  "บทอ่านบอกประโยชน์การประหยัดไฟทั้งเงินและสิ่งแวดล้อม ใจความหลักคือมีประโยชน์หลายด้าน",
  "ประโยชน์สองด้านที่บทอ่านกล่าวถึง"
);
push(
  "P5", "Grammar: Modal ought to", "Advice", "HARD",
  "You ______ to apologise to your friend for being late.",
  "ought",
  ["oughts", "oughting", "are ought"],
  "ให้คำแนะนำใช้ 'ought to' ตามด้วยกริยาช่อง 1 เป็น modal แสดงสิ่งที่ควรทำ",
  "คำช่วยควรทำที่ต้องมีคำว่า to ตามหลัง"
);
push(
  "P5", "Dialogue / Conversation", "Disagreeing politely", "HARD",
  "A: I think cats make better pets than dogs.\nB: ______",
  "I see your point, but I prefer dogs.",
  ["You are completely wrong about that.", "Cats and dogs are both animals.", "My neighbour has a big dog."],
  "ไม่เห็นด้วยอย่างสุภาพใช้ 'I see your point, but...' เป็นบทสนทนาแสดงความคิดเห็น",
  "ยอมรับมุมมองก่อนบอกความชอบของตน"
);
push(
  "P5", "Vocabulary in Context", "Antonym", "HARD",
  "The opposite of “generous” is ______. He never shares anything with others.",
  "selfish",
  ["kind", "helpful", "friendly"],
  "generous (ใจกว้าง) ตรงข้ามกับ 'selfish' (เห็นแก่ตัว) เป็นคำตรงข้าม",
  "คนที่ไม่เคยแบ่งปันสิ่งใดให้ผู้อื่น"
);
push(
  "P5", "Grammar: Error Identification", "Past continuous", "HARD",
  "Which part has a GRAMMAR ERROR?\n“(A) While she / (B) was cook / (C) dinner, / (D) the phone rang.”",
  "(B) was cook",
  ["(A) While she", "(C) dinner,", "(D) the phone rang."],
  "Past Continuous ต้องเป็น was cooking ไม่ใช่ was cook เป็นข้อสอบหาจุดผิดเรื่อง tense",
  "กริยาหลัง was ต้องอยู่ในรูปใด"
);
push(
  "P5", "Signs & Notices", "Notice meaning", "HARD",
  "Notice: “Lost: a black wallet near the canteen. Please return it to the office.” What should the finder do?",
  "Take the wallet to the office.",
  ["Keep the wallet for themselves.", "Buy a new black wallet today.", "Search the canteen at lunch."],
  "ประกาศของหายขอให้นำกระเป๋าไปคืนที่สำนักงาน เป็นการอ่านประกาศ",
  "สถานที่ที่ประกาศระบุให้นำของไปคืน"
);
push(
  "P5", "Sentence Structure", "So that", "HARD",
  "Choose the CORRECT sentence using “so that”.",
  "She studied hard so that she could pass.",
  ["She studied hard so that pass could she.", "So that she studied, she could pass hard.", "She could pass so that studied hard."],
  "so that นำประโยคบอกจุดประสงค์และตามด้วยประธาน + could + กริยา เป็นโครงสร้างจุดประสงค์",
  "จุดประสงค์ของการเรียนหนักคือสอบผ่าน"
);
push(
  "P5", "Grammar: Tag questions", "Negative statement", "HARD",
  "They haven't finished yet, ______?",
  "have they",
  ["haven't they", "do they", "did they"],
  "ประโยคปฏิเสธ Present Perfect ใช้ tag บอกเล่า 'have they' เป็น question tag",
  "ประโยคหลักปฏิเสธ ส่วนท้ายต้องบอกเล่า"
);
push(
  "P5", "Vocabulary in Context", "Word choice", "HARD",
  "The committee will ______ a decision after discussing all the ideas.",
  "make",
  ["do a decision", "say a decision", "tell a decision"],
  "สำนวนที่ถูกต้องคือ 'make a decision' เป็น collocation ของคำว่า decision",
  "กริยาที่จับคู่กับการตัดสินใจในภาษาอังกฤษ"
);
push(
  "P5", "Reading Comprehension", "Detail with negation", "HARD",
  "Read: “The art contest is open to students in Grades 4 to 6. Each student may enter one painting, but photographs are not accepted.”\nWhich entry is NOT accepted?",
  "A photograph taken by a student.",
  ["A painting by a Grade 5 student.", "A painting by a Grade 6 student.", "One painting from each student."],
  "ข้อความบอกว่าไม่รับภาพถ่าย เป็นการจับรายละเอียดเชิงปฏิเสธ",
  "สิ่งที่บทอ่านระบุว่าไม่รับเข้าประกวด"
);
push(
  "P5", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “The old lighthouse keeper climbed the stairs every evening, even in storms, to light the lamp. Ships depended on that light to avoid the rocks.”\nWhy was his job important?",
  "It helped ships travel safely at night.",
  ["It made storms stop quickly.", "It cleaned rocks from the sea.", "It guided planes over the island."],
  "แสงประภาคารช่วยเรือหลีกเลี่ยงโขดหิน งานจึงสำคัญต่อความปลอดภัย เป็นการอนุมาน",
  "ประโยชน์ของแสงไฟต่อเรือในทะเล"
);
push(
  "P5", "Vocabulary in Context", "Figurative", "EXPERT",
  "Time flies when we are having fun with friends. This means time ______.",
  "seems to pass very quickly",
  ["moves through the air fast", "stops completely for a while", "is measured by aeroplanes"],
  "สำนวน time flies หมายถึงเวลาผ่านไปเร็วเมื่อสนุก เป็นภาษาภาพพจน์",
  "ความรู้สึกต่อเวลาเมื่ออยู่กับเพื่อนอย่างสนุก"
);
push(
  "P5", "Grammar: Comparatives", "The more", "EXPERT",
  "The more you practise English, ______ you will become at speaking.",
  "the better",
  ["better than", "the best", "more better"],
  "โครงสร้าง The more ..., the better ... แสดงยิ่งทำมากยิ่งดีขึ้น เป็น comparative แบบขนาน",
  "ยิ่งฝึกมาก ผลลัพธ์ยิ่งดีตามโครงสร้างคู่"
);
push(
  "P5", "Dialogue / Conversation", "Expressing sympathy", "EXPERT",
  "Friend: My grandmother is in hospital.\nYou: ______",
  "I'm sorry to hear that. I hope she recovers soon.",
  ["Congratulations on the good news.", "That sounds like great fun indeed.", "Never mind, hospitals are nice places."],
  "เพื่อนบอกข่าวร้าย ควรแสดงความเห็นใจและอวยพรให้หายเร็ว เป็นบทสนทนาแสดงความเห็นใจ",
  "ปฏิกิริยาต่อข่าวการเจ็บป่วยของญาติเพื่อน"
);
push(
  "P5", "Grammar: Pronouns", "Whose relative", "EXPERT",
  "The girl ______ won the spelling contest is my cousin.",
  "who",
  ["which", "whom", "whose"],
  "สรรพนามสัมพันธ์แทนบุคคลและทำหน้าที่ประธานของ won ใช้ 'who' เป็น relative pronoun",
  "คำเชื่อมแทนเด็กผู้หญิงผู้ชนะ"
);
push(
  "P5", "Vocabulary in Context", "Word formation", "EXPERT",
  "The adjective form of the noun “danger” is ______.",
  "dangerous",
  ["dangerly", "dangerness", "dangerful"],
  "คำคุณศัพท์ของ danger คือ 'dangerous' (อันตราย) เป็นการสร้างคำด้วย suffix -ous",
  "รูปคุณศัพท์ที่ลงท้ายด้วยเสียงอัส"
);
push(
  "P5", "Grammar: Sentence Structure", "Not only", "EXPERT",
  "Choose the CORRECT sentence using “not only”.",
  "Not only is she kind, but she is also helpful.",
  ["Not only she is kind, but also helpful is she.", "She not only kind, but helpful also is.", "Not only kind she is, but helpful she also."],
  "โครงสร้าง Not only + กริยาช่วย + ประธาน ... but also เป็นการเน้นแบบ inversion",
  "โครงสร้างเน้นสองคุณสมบัติพร้อมกัน"
);
push(
  "P5", "Reading Comprehension", "Author purpose", "EXPERT",
  "Read: “Join the Green Club! We plant trees, recycle bottles, and clean the school garden every Friday. New members are welcome.”\nWhat is the writer's purpose?",
  "To invite students to join a club.",
  ["To explain how bottles are made.", "To complain about a dirty garden.", "To announce a Friday holiday."],
  "ข้อความชวนเข้าร่วมชมรมและบอกกิจกรรม จุดประสงค์คือเชิญชวน เป็นการวิเคราะห์จุดประสงค์ผู้เขียน",
  "ข้อความขึ้นต้นด้วยการชวนเข้าร่วม"
);
push(
  "P5", "Vocabulary in Context", "Daily routine", "BASIC",
  "Please ______ your teeth after every meal to keep them healthy.",
  "brush",
  ["comb", "paint", "dry"],
  "แปรงฟันใช้สำนวน 'brush my teeth' เป็นคำศัพท์กิจวัตรประจำวัน",
  "กริยาที่ใช้กับแปรงสีฟัน"
);
push(
  "P5", "Grammar: There is / are", "Singular", "BASIC",
  "There ______ a new student in our class today.",
  "is",
  ["are", "am", "be"],
  "a new student เป็นเอกพจน์ ใช้ 'There is' บอกว่ามีหนึ่งคน",
  "นักเรียนใหม่เพียงหนึ่งคน"
);
push(
  "P5", "Dialogue / Conversation", "Asking about health", "BASIC",
  "A: How do you feel today?\nB: ______",
  "I feel much better, thanks.",
  ["I feel like eating noodles.", "I feel the table is smooth.", "I feel it is Monday today."],
  "ถามความรู้สึกหรืออาการ ตอบว่ารู้สึกดีขึ้นมาก เป็นบทสนทนาถามอาการ",
  "คำตอบบอกอาการที่ดีขึ้น"
);
push(
  "P5", "Signs & Notices", "Instruction", "BASIC",
  "A sign says: “PLEASE QUEUE HERE.” What should people do?",
  "Stand in line at this place.",
  ["Run to the front quickly.", "Sit on the floor here now.", "Leave this place immediately."],
  "ป้ายขอให้เข้าคิวตรงนี้ จึงต้องยืนต่อแถว เป็นการอ่านป้ายคำสั่ง",
  "การยืนรอตามลำดับก่อนหลัง"
);
push(
  "P5", "Grammar: Quantifiers", "A little", "NORMAL",
  "There is ______ sugar left, enough for one cup of tea.",
  "a little",
  ["a few", "many", "several"],
  "sugar นับไม่ได้และมีน้อยแต่พอใช้ 'a little' เป็น quantifier กับนามนับไม่ได้",
  "น้ำตาลปริมาณน้อยที่นับเป็นชิ้นไม่ได้"
);
push(
  "P5", "Vocabulary in Context", "Geography", "NORMAL",
  "Thailand is in Southeast ______, between Myanmar and Laos.",
  "Asia",
  ["Europe", "Africa", "Australia"],
  "ประเทศไทยอยู่ในเอเชียตะวันออกเฉียงใต้ คือ Southeast 'Asia' เป็นคำศัพท์ภูมิศาสตร์",
  "ทวีปที่ประเทศไทยตั้งอยู่"
);
push(
  "P5", "Reading Comprehension", "Detail", "NORMAL",
  "Read: “The school bus leaves at 6.45 a.m. Students who miss it must ask their parents to take them to school.”\nWhat time does the bus leave?",
  "At a quarter to seven.",
  ["At a quarter past seven.", "At half past six exactly.", "At seven forty-five sharp."],
  "6.45 คืออีกสิบห้านาทีถึงเจ็ดโมง หรือ a quarter to seven เป็นการอ่านเวลา",
  "เวลาหกโมงสี่สิบห้านาทีพูดอีกแบบอย่างไร"
);
push(
  "P5", "Grammar: Past Simple", "Negative didn't", "NORMAL",
  "We ______ go to the beach yesterday because it rained all day.",
  "didn't",
  ["don't yesterday", "doesn't", "weren't go"],
  "ปฏิเสธอดีตใช้ didn't ตามด้วยกริยาช่อง 1 go เป็น Past Simple negative",
  "กริยาช่วยปฏิเสธในอดีตตามด้วยกริยาเดิม"
);
push(
  "P5", "Dialogue / Conversation", "Borrowing", "NORMAL",
  "A: Can I borrow your dictionary for a moment?\nB: ______",
  "Sure, here you are.",
  ["Sorry, I am reading now.", "Yes, dictionaries are useful.", "No, it is on the shelf."],
  "ขอยืมพจนานุกรม ตอบอนุญาตและส่งให้ว่า 'Sure, here you are.' เป็นบทสนทนาการยืมของ",
  "ตอบอนุญาตพร้อมยื่นของให้"
);
push(
  "P5", "Vocabulary in Context", "Opposites", "NORMAL",
  "Please turn the volume down. The music is too ______ for the baby.",
  "loud",
  ["quiet", "soft", "gentle"],
  "เสียงดังเกินไปสำหรับเด็กคือ 'loud' ต้องลดเสียงลง เป็นคำศัพท์เสียง",
  "ลักษณะเสียงที่ต้องหรี่ลง"
);
push(
  "P5", "Grammar: Adverbs", "Frequency never", "NORMAL",
  "He ______ eats meat because he is a vegetarian.",
  "never",
  ["always", "often", "usually"],
  "มังสวิรัติไม่กินเนื้อเลย ใช้ adverb 'never' วางหน้ากริยา eats",
  "ความถี่ศูนย์ครั้งในการกินเนื้อ"
);
push(
  "P5", "Spelling", "Suffix -ous", "NORMAL",
  "Which word meaning “well known by many people” is spelled CORRECTLY?",
  "famous",
  ["famouse", "famus", "famouss"],
  "คำที่สะกดถูกคือ 'famous' (มีชื่อเสียง) ลงท้าย ous เป็นทักษะการสะกดคำ",
  "คำว่ามีชื่อเสียงลงท้ายด้วยเสียงอัส"
);
push(
  "P5", "Grammar: Pronouns", "Theirs", "NORMAL",
  "Our classroom is on the second floor. ______ is on the third floor.",
  "Theirs",
  ["Their", "Them", "They"],
  "สรรพนามเจ้าของยืนเดี่ยวแทน their classroom คือ 'Theirs' เป็น possessive pronoun",
  "คำแทนห้องเรียนของพวกเขาโดยไม่มีคำนามตามหลัง"
);
push(
  "P5", "Vocabulary in Context", "Work", "NORMAL",
  "A ______ writes news stories for newspapers and websites.",
  "journalist",
  ["architect", "electrician", "mechanic"],
  "คนที่เขียนข่าวให้หนังสือพิมพ์คือ 'journalist' (นักข่าว) เป็นคำศัพท์อาชีพ",
  "อาชีพที่รายงานข่าวให้สื่อ"
);
push(
  "P5", "Reading Comprehension", "Sequence", "NORMAL",
  "Read: “Before the performance, the dancers warmed up backstage. During the show, the audience clapped after each song. Afterwards, the dancers thanked everyone.”\nWhat happened during the show?",
  "The audience clapped after songs.",
  ["Dancers warmed up backstage.", "Dancers thanked everyone warmly.", "The hall lights were turned off."],
  "ระหว่างการแสดงผู้ชมปรบมือหลังแต่ละเพลง เป็นการอ่านลำดับเวลา",
  "เหตุการณ์ที่อยู่ระหว่างก่อนและหลังการแสดง"
);
push(
  "P5", "Grammar: Modal should", "Obligation", "NORMAL",
  "Students ______ return library books on time to avoid fines.",
  "should",
  ["shoulds", "should to", "are should"],
  "สิ่งที่ควรทำใช้ 'should' ตามด้วยกริยาช่อง 1 เป็น modal แสดงหน้าที่",
  "คำช่วยควรทำตามด้วยกริยาเดิม"
);
push(
  "P5", "Dialogue / Conversation", "Weather forecast", "NORMAL",
  "A: Will it rain tomorrow?\nB: ______",
  "The forecast says it will be sunny.",
  ["It rained heavily yesterday evening.", "I like rainy days very much.", "Rain helps plants grow well."],
  "ถามอากาศพรุ่งนี้ ตอบตามพยากรณ์ว่าจะแดดออก เป็นบทสนทนาพยากรณ์อากาศ",
  "คำตอบอ้างอิงการพยากรณ์วันพรุ่งนี้"
);
push(
  "P5", "Reading Comprehension", "Inference", "HARD",
  "Read: “The shopkeeper put a “SALE” sign in the window and lowered prices on shoes. By noon, many customers had come into the shop.”\nWhy did customers come?",
  "They wanted to buy cheaper shoes.",
  ["They wanted to sell their shoes.", "They needed jobs at the shop.", "They were looking for the owner."],
  "ป้ายลดราคาและราคาที่ลดลงดึงลูกค้าเข้ามาซื้อรองเท้าถูก เป็นการอนุมานเหตุผล",
  "ผลของการลดราคาต่อลูกค้า"
);
push(
  "P5", "Grammar: Present Perfect", "Already", "HARD",
  "She has ______ done her homework, so she is free now.",
  "already",
  ["yet", "yesterday", "last week"],
  "ทำเสร็จแล้วใช้ Present Perfect กับ 'already' เป็นคำบอกเวลาในประโยคบอกเล่า",
  "เหตุการณ์เสร็จเรียบร้อยก่อนเวลาที่คาด"
);
push(
  "P5", "Vocabulary in Context", "Context clue", "HARD",
  "The fragile vase broke when it fell off the table. “Fragile” means ______.",
  "easily broken by falling",
  ["very heavy to lift", "made of strong metal", "painted in bright colours"],
  "แจกันตกแล้วแตก fragile จึงหมายถึงแตกง่าย เป็นการเดาความหมายจากบริบท",
  "คุณสมบัติของของที่ตกแล้วแตกทันที"
);
push(
  "P5", "Dialogue / Conversation", "Making an appointment", "HARD",
  "A: Can we meet at three o'clock?\nB: ______",
  "Sorry, I have a class then. How about four?",
  ["Yes, three o'clock was yesterday.", "Meetings are usually very long.", "I met my friend last week."],
  "นัดเวลาแต่ติดเรียน จึงขอโทษและเสนอเวลาใหม่ เป็นบทสนทนานัดหมาย",
  "ปฏิเสธเวลาที่เสนอและเสนอเวลาแทน"
);
push(
  "P5", "Grammar: Superlatives", "Least", "HARD",
  "This is ______ expensive bag in the shop, so I can afford it.",
  "the least",
  ["less than", "least of than", "more least"],
  "ถูกที่สุดในร้านใช้ superlative 'the least expensive' เป็นขั้นสุดแบบน้อยที่สุด",
  "ราคาต่ำที่สุดเพียงใบเดียวในร้าน"
);
push(
  "P5", "Vocabulary in Context", "Phrasal verb", "HARD",
  "Please ______ your homework before you watch television tonight.",
  "finish up",
  ["give away now", "look down on", "run into quickly"],
  "ทำการบ้านให้เสร็จก่อนดูทีวีใช้ 'finish up' หมายถึงทำจนเสร็จ เป็นกริยาวลี",
  "กริยาวลีหมายถึงทำจนเรียบร้อย"
);
push(
  "P5", "Grammar: Prepositions", "Good at", "HARD",
  "My brother is good ______ mathematics and science at school.",
  "at",
  ["in", "on", "for"],
  "สำนวน good ต้องตามด้วย 'at' เมื่อบอกว่าเก่งด้านใด เป็น collocation",
  "คำว่าเก่งจับคู่กับบุพบทตัวใด"
);
push(
  "P5", "Spelling", "Homophone", "HARD",
  "Choose the correct word: “The ______ of the mountain was covered with snow.”",
  "peak",
  ["peek", "pique", "peke"],
  "ยอดเขาใช้ 'peak' ส่วน peek คือแอบมอง เป็นคำพ้องเสียงที่เลือกตามความหมาย",
  "จุดสูงสุดของภูเขาที่มีหิมะปกคลุม"
);
push(
  "P5", "Reading Comprehension", "Main idea", "HARD",
  "Read: “Washing hands with soap removes germs. It stops illnesses from spreading at school and at home, keeping everyone healthier.”\nWhat is the main idea?",
  "Hand washing prevents illness spreading.",
  ["Soap is sold in many shops.", "Germs live only at school buildings.", "Illnesses spread during holidays."],
  "บทอ่านบอกว่าการล้างมือกำจัดเชื้อและหยุดการแพร่โรค ใจความหลักคือป้องกันการแพร่เชื้อ",
  "ประโยชน์หลักของการล้างมือด้วยสบู่"
);
push(
  "P5", "Grammar: Modal must", "Deduction intro", "HARD",
  "He has been running for an hour. He ______ be very tired now.",
  "must",
  ["musts", "must to", "is must"],
  "สรุปจากหลักฐานว่าเหนื่อยแน่ใช้ 'must' แสดงการอนุมานอย่างมั่นใจ เป็น modal deduction",
  "ข้อสรุปที่มั่นใจจากหลักฐานการวิ่งนาน"
);
push(
  "P5", "Dialogue / Conversation", "Asking clarification", "HARD",
  "Teacher: The project is due next Friday.\nStudent: ______",
  "Do you mean Friday the tenth, Teacher?",
  ["I like projects very much indeed.", "Friday is my favourite day here.", "The project looks very interesting."],
  "นักเรียนถามยืนยันวันที่ให้ชัด เป็นบทสนทนาขอความชัดเจน",
  "ถามทวนวันกำหนดส่งให้แน่นอน"
);
push(
  "P5", "Grammar: Error Identification", "Superlative", "HARD",
  "Which part has a GRAMMAR ERROR?\n“(A) He is by far / (B) the most tallest / (C) boy in our class / (D) this school year.”",
  "(B) the most tallest",
  ["(A) He is by far", "(C) boy in our class", "(D) this school year."],
  "tallest เป็นขั้นสุดอยู่แล้ว ใช้ most tallest ซ้ำซ้อนและผิด เป็นข้อสอบหาจุดผิด superlative",
  "ขั้นสุดที่ซ้ำสองชั้น"
);
push(
  "P5", "Reading Comprehension", "Inference", "EXPERT",
  "Read: “The library was silent except for the sound of turning pages. Even the librarian whispered when she spoke to a student.”\nWhy did the librarian whisper?",
  "She did not want to disturb readers.",
  ["She had lost her voice completely.", "She was telling a secret story.", "She was afraid of the students."],
  "ห้องสมุดเงียบและทุกคนอ่านหนังสือ บรรณารักษ์จึงกระซิบเพื่อไม่รบกวน เป็นการอนุมาน",
  "เหตุผลของการพูดเบาในสถานที่อ่านหนังสือ"
);
push(
  "P5", "Vocabulary in Context", "Figurative", "EXPERT",
  "She has a heart of gold and always helps neighbours in need. This means she is ______.",
  "very kind and generous",
  ["rich and owns much gold", "strong and never gets ill", "quiet and rarely speaks"],
  "สำนวน heart of gold หมายถึงใจดีและเอื้อเฟื้อ เป็นภาษาภาพพจน์",
  "ลักษณะนิสัยของผู้ที่ช่วยเหลือเพื่อนบ้านเสมอ"
);
push(
  "P5", "Grammar: Comparatives", "Twice as", "EXPERT",
  "This rope is twice as long as that one. If that one is 3 metres, this one is ______.",
  "6 metres in length",
  ["1.5 metres in length", "3 metres in length", "9 metres in length"],
  "twice as long หมายถึงยาวเป็นสองเท่า สามเมตรจึงเป็นหกเมตร เป็น comparative แบบคูณเท่า",
  "ความยาวสองเท่าของสามเมตร"
);
push(
  "P5", "Dialogue / Conversation", "Diplomatic refusal", "EXPERT",
  "Friend: Can you lend me your new bicycle for a week?\nYou: ______",
  "I'm afraid I need it every day, but you can borrow it on Sunday.",
  ["No way. Never ask me again, please, not ever.", "Bicycles are very expensive these days, you know.", "I bought it last month at the market near school."],
  "ปฏิเสธอย่างนุ่มนวลและเสนอทางเลือก เป็นบทสนทนาปฏิเสธอย่างสุภาพ",
  "ปฏิเสธพร้อมเสนอวันที่ให้ยืมได้"
);
push(
  "P5", "Grammar: Relative clauses", "Which", "EXPERT",
  "The book ______ I borrowed yesterday is very interesting.",
  "which",
  ["who", "whose", "whom"],
  "สรรพนามสัมพันธ์แทนสิ่งของ book และเป็นกรรมของ borrowed ใช้ 'which' เป็น relative pronoun",
  "คำเชื่อมแทนหนังสือซึ่งเป็นสิ่งของ"
);
push(
  "P5", "Vocabulary in Context", "Word formation", "EXPERT",
  "The verb form of the noun “success” is ______.",
  "succeed",
  ["successful", "successfully", "successness"],
  "กริยาของ success คือ 'succeed' (ประสบความสำเร็จ) ส่วน successful เป็นคุณศัพท์ เป็นการสร้างคำ",
  "รูปกริยาที่หมายถึงทำสำเร็จ"
);
push(
  "P5", "Grammar: Sentence Structure", "Unless", "EXPERT",
  "Which sentence correctly uses “unless” for a condition?",
  "Unless you hurry, you will miss the bus.",
  ["Unless you hurry, you will catch the bus easily.", "You will miss the bus unless you are late.", "Unless hurry you, miss bus you will."],
  "unless หมายถึงถ้าไม่ ดังนั้นถ้าไม่รีบจะพลาดรถ เป็นโครงสร้างเงื่อนไข unless",
  "เงื่อนไขเชิงปฏิเสธที่ทำให้พลาดรถ"
);
push(
  "P5", "Reading Comprehension", "Author purpose", "EXPERT",
  "Read: “Plastic bags harm sea turtles that mistake them for food. Please bring a cloth bag when you shop and help protect ocean animals.”\nWhat does the writer want readers to do?",
  "Use cloth bags instead of plastic.",
  ["Feed sea turtles at the beach.", "Buy more plastic bags weekly.", "Avoid shopping near the ocean."],
  "ผู้เขียนชวนใช้ถุงผ้าแทนถุงพลาสติกเพื่อปกป้องสัตว์ทะเล เป็นจุดประสงค์เชิงชักชวน",
  "การกระทำที่ผู้เขียนขอให้ผู้อ่านทำ"
);
push(
  "P5", "Grammar: Passive intro", "Is made", "EXPERT",
  "This cheese ______ from cow's milk in a small factory.",
  "is made",
  ["makes", "is make", "making"],
  "ประธาน cheese ถูกผลิตจากนม ใช้ passive voice 'is made from' เป็นโครงสร้างถูกกระทำ",
  "สิ่งของถูกทำขึ้นจากวัตถุดิบ"
);
push(
  "P5", "Vocabulary in Context", "Register", "EXPERT",
  "Which sentence is the most formal way to ask for help?",
  "Could you possibly assist me with this task?",
  ["Hey, help me with this thing now.", "Give me a hand, will you mate?", "I need help, hurry up please."],
  "รูปแบบสุภาพเป็นทางการที่สุดคือ 'Could you possibly assist me...?' เป็นการเลือกระดับภาษา (register)",
  "ประโยคขอความช่วยเหลือที่สุภาพที่สุด"
);
push(
  "P5", "Reading Comprehension", "Critical detail", "EXPERT",
  "Read: “Tickets are 100 baht for adults and 50 baht for children. A family of two adults and two children visits the aquarium.”\nHow much do they pay in total?",
  "300 baht for the family.",
  ["200 baht for the family.", "250 baht for the family.", "400 baht for the family."],
  "ผู้ใหญ่สองคน 200 บาท เด็กสองคน 100 บาท รวม 300 บาท เป็นการอ่านและคำนวณจากรายละเอียด",
  "รวมราคาผู้ใหญ่และเด็กอย่างละสองคน"
);

// ---- P6 (10 items) ----
push(
  "P6", "Grammar: Present Perfect", "For / since", "HARD",
  "I have known my best friend ______ we were in Grade 1.",
  "since",
  ["for", "during", "at"],
  "จุดเริ่มต้นเวลา we were in Grade 1 ใช้ 'since' กับ Present Perfect ส่วน for ใช้กับระยะเวลา",
  "จุดเริ่มต้นของมิตรภาพในอดีต"
);
push(
  "P6", "Grammar: Passive Voice", "Was built", "HARD",
  "This bridge ______ in 1990 by engineers from Thailand and Japan.",
  "was built",
  ["builds", "is build", "building"],
  "สะพานถูกสร้างในปี 1990 ใช้ passive อดีต 'was built' เป็นโครงสร้างถูกกระทำในอดีต",
  "สิ่งก่อสร้างถูกสร้างเสร็จในอดีต"
);
push(
  "P6", "Reading Comprehension", "Inference", "HARD",
  "Read: “Although the new road shortened travel time, some villagers worried that speeding cars would endanger children walking to school.”\nWhat is the villagers' concern?",
  "Faster traffic may harm children.",
  ["The road took too long to build.", "Children refuse to walk to school.", "Travel time became much longer."],
  "ชาวบ้านกังวลรถเร็วจะเป็นอันตรายต่อเด็ก เป็นการจับประเด็นความกังวลในบทอ่านเชิงวิเคราะห์",
  "ข้อเสียของถนนใหม่ที่ชาวบ้านพูดถึง"
);
push(
  "P6", "Vocabulary in Context", "Academic word", "HARD",
  "The results ______ that regular reading improves vocabulary over time.",
  "indicate",
  ["decorate", "celebrate", "imitate"],
  "ผลการศึกษาบ่งชี้ว่า... ใช้กริยาเชิงวิชาการ 'indicate' เป็นคำศัพท์ระดับสูง",
  "กริยาที่ใช้รายงานผลการศึกษา"
);
push(
  "P6", "Dialogue / Conversation", "Formal request", "HARD",
  "You are writing to your principal. Which opening is most appropriate?",
  "Dear Principal, I am writing to request permission for our class trip.",
  ["Hi there, Principal! We really want a class trip, okay?", "Hey Principal, please give our whole class a trip now.", "Yo, Principal, our class really needs a trip this term."],
  "จดหมายถึงผู้อำนวยการต้องใช้ภาษาทางการและระบุจุดประสงค์ เป็นระดับภาษาที่เหมาะสม",
  "รูปแบบจดหมายทางการถึงผู้บริหารโรงเรียน"
);
push(
  "P6", "Grammar: Present Perfect", "Yet", "EXPERT",
  "Have you finished your science project ______? The deadline is tomorrow.",
  "yet",
  ["already", "yesterday", "last week"],
  "คำถาม Present Perfect ถามว่าทำเสร็จหรือยังใช้ 'yet' ท้ายประโยค เป็นคำบอกเวลาในคำถาม",
  "คำลงท้ายคำถามว่าทำเสร็จหรือยัง"
);
push(
  "P6", "Grammar: Passive Voice", "Modal passive", "EXPERT",
  "This form ______ by a parent before Friday.",
  "must be signed",
  ["must sign", "must be sign", "must signing"],
  "แบบฟอร์มต้องถูกเซ็นโดยผู้ปกครอง ใช้ modal passive 'must be signed' เป็นโครงสร้างถูกกระทำกับ modal",
  "เอกสารเป็นผู้ถูกกระทำ ไม่ใช่ผู้เซ็น"
);
push(
  "P6", "Reading Comprehension", "Main idea", "EXPERT",
  "Read: “Cities that plant trees along streets are cooler in summer. Trees also absorb rainwater, reducing floods after heavy storms.”\nWhat is the main idea?",
  "Street trees benefit cities in several ways.",
  ["Floods only happen in big cities.", "Summer is hotter than other seasons.", "Rainwater should be stored in streets."],
  "บทอ่านบอกประโยชน์ต้นไม้ริมถนนทั้งความเย็นและลดน้ำท่วม ใจความหลักคือประโยชน์หลายด้าน",
  "ประโยชน์สองด้านของต้นไม้ในเมือง"
);
push(
  "P6", "Vocabulary in Context", "Context clue", "EXPERT",
  "The scientist's theory was controversial; some experts supported it while others strongly disagreed. “Controversial” means ______.",
  "causing much disagreement",
  ["accepted by everyone quickly", "written in simple language", "proven true long ago"],
  "ผู้เชี่ยวชาญเห็นต่างกันมาก controversial จึงหมายถึงก่อให้เกิดความเห็นแย้ง เป็นการเดาจากบริบท",
  "ปฏิกิริยาที่แตกต่างกันของผู้เชี่ยวชาญ"
);
push(
  "P6", "Grammar: Sentence Structure", "Conditional", "EXPERT",
  "If I ______ more time, I would read the whole novel tonight.",
  "had",
  ["have yesterday", "has", "having"],
  "เงื่อนไขสมมติปัจจุบันใช้ If + Past Simple และ would + V1 จึงใช้ 'had' เป็น conditional type 2",
  "เงื่อนไขที่ไม่จริงในปัจจุบันใช้กริยารูปใด"
);

export const ENGLISH_EXPANSION_1000_2026: ProtectedQuestion[] = items.map((item) => ({
  id: item.id,
  code: item.code,
  subject: 'english',
  topic: item.topic,
  subtopic: item.subtopic,
  difficulty: item.difficulty,
  gradeLevel: item.gradeLevel,
  pool: 'SECURE_EXAM',
  questionType: 'mcq',
  question: item.question,
  choices: item.choices,
  correctIndex: item.correctIndex,
  explanation: item.explanation,
  hint: item.hint,
  recommendedSeconds: item.sec,
  active: true,
  illustration_type: 'none',
  reviewStatus: 'pending_review',
  qcStatus: 'REVIEW_REQUIRED',
  sourceTag: 'EXPANSION_1000_2026_ENGLISH',
}));
