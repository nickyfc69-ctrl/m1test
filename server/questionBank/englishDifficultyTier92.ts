import type { Difficulty, GradeLevel, ProtectedQuestion } from '../../src/types/exam.ts';

type EngSeed = [
  GradeLevel,
  Difficulty,
  string,
  string,
  string,
  string,
  [string, string, string],
  string,
  string
];

const SEEDS: EngSeed[] = [
  // ==================== P4 ADVANCED (12 items) ====================
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Present Simple vs Present Continuous',
    'My uncle usually ____ to work by train, but today he ____ his new bicycle.',
    'goes / is riding', ['is going / rides', 'go / riding', 'went / rides'],
    'usually ใช้ Present Simple (My uncle goes) ส่วน today เน้นเหตุการณ์กำลังเกิดเฉพาะวันนี้ใช้ Present Continuous (is riding)',
    'สังเกตคำบอกเวลา usually (ประจำ) กับ today (เฉพาะวันนี้)'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Past Simple Irregular Verbs',
    'Last Sunday, our science club ____ to the aquarium and ____ a giant sea turtle.',
    'went / saw', ['go / see', 'goed / seed', 'goes / seen'],
    'Last Sunday เป็นอดีต จึงใช้กริยาช่อง 2 ของ go → went และ see → saw',
    'Last Sunday ต้องใช้กริยาช่อง 2 แบบเปลี่ยนรูป (Irregular verbs)'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Countable & Uncountable Quantifiers',
    'There isn’t ____ sugar left in the jar, so let’s buy ____ bags at the market.',
    'much / a few', ['many / a little', 'a few / much', 'some / an'],
    'sugar เป็นนามนับไม่ได้ในประโยคปฏิเสธจึงใช้ much ส่วน bags เป็นนามนับได้พหูพจน์ใช้ a few',
    'แยกนามนับไม่ได้ (sugar) กับนามนับได้พหูพจน์ (bags)'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Comparatives & Superlatives',
    'Among all the rivers in Thailand, the Chao Phraya is ____ than the Ping, and the Nile is ____ river in the world.',
    'wider / the longest', ['widest / longer', 'more wide / most long', 'wide / longest'],
    'เปรียบเทียบขั้นกว่าคู่กับ than ใช้ wider ส่วนเปรียบเทียบขั้นสุดในโลกใช้ the longest',
    'มี than ให้ใช้ขั้นกว่า ส่วนขั้นสุดต้องมี the นำหน้าเสมอ'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Prepositions of Time',
    'The school music festival starts ____ 9:00 a.m. ____ Saturday morning ____ November.',
    'at / on / in', ['on / at / in', 'in / on / at', 'at / in / on'],
    'ใช้ at กับเวลา (9:00 a.m.), on กับวัน/เช้าวันเสาร์ (Saturday morning), และ in กับเดือน (November)',
    'จำหลัก at + เวลา, on + วัน, in + เดือน/ปี'
  ],
  [
    'P4', 'ADVANCED', 'Vocabulary P4 Advanced', 'Context Clues',
    'Because the mountain road was covered in thick fog, the driver had to drive very slowly and ____.',
    'carefully', ['carelessly', 'loudly', 'angrily'],
    'ถนนมีหมอกหนาต้องขับช้า ๆ และอย่างระมัดระวัง (carefully)',
    'ดูบริบท thick fog (หมอกหนา) และ slowly (อย่างช้า ๆ)'
  ],
  [
    'P4', 'ADVANCED', 'Conversation P4 Advanced', 'Polite Requests',
    'Tourist: Excuse me, could you tell me where the nearest pharmacy is?\nStudent: ____',
    'Of course! Walk two blocks and turn right.',
    ['No, I am nine years old.', 'Yesterday I bought some medicine.', 'Thank you very much, goodbye.'],
    'เมื่อมีคนขอความช่วยเหลือถามทางอย่างสุภาพ การตอบรับพร้อมบอกทาง "Of course! Walk two blocks and turn right." เหมาะสมที่สุด',
    'ผู้ถามต้องการทราบเส้นทางไปร้านขายยาที่ใกล้ที่สุด'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Conjunctions (so / because / but)',
    'Ploy wanted to join the swimming race, ____ she had a fever, ____ she stayed home to rest.',
    'but / so', ['so / because', 'and / because', 'because / but'],
    'ส่วนแรกขัดแย้งกันใช้ but (อยากแข่งแต่เป็นไข้) ส่วนหลังเป็นผลลัพธ์ใช้ so (ดังนั้นจึงพักอยู่บ้าน)',
    'ดูความสัมพันธ์: ขัดแย้งใช้ but และผลที่ตามมาใช้ so'
  ],
  [
    'P4', 'ADVANCED', 'Reading P4 Advanced', 'Short Notice Inference',
    'Sign at the Botanical Garden: "FREE GUIDED TOURS AT 10:00 A.M. AND 2:00 P.M. MEET AT THE LOTUS POND." If Mali arrives at 10:25 a.m., when is the next guided tour?',
    'At 2:00 p.m.', ['At 10:00 a.m.', 'At 11:00 a.m.', 'Tomorrow morning only'],
    'มาถึงเวลา 10:25 น. พลาดรอบ 10:00 น. ไปแล้ว รอบถัดไปคือ 2:00 p.m. (14:00 น.)',
    'เปรียบเทียบเวลาที่มาถึง (10:25 a.m.) กับตารางรอบทัวร์ทั้งสองรอบ'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Possessive Pronouns',
    'Is that blue umbrella ____? No, ____ has a yellow handle.',
    'yours / mine', ['your / my', 'you / me', 'yours / my'],
    'ท้ายประโยคและตำแหน่งประธานที่ไม่มีคำนามตามหลังต้องใช้ Possessive Pronouns คือ yours และ mine',
    'ถ้าไม่มีคำนามตามหลังให้ใช้ mine, yours, hers, his'
  ],
  [
    'P4', 'ADVANCED', 'Vocabulary P4 Advanced', 'Word Families',
    'A person who designs bridges, roads, and safe buildings is called an ____.',
    'engineer', ['astronomer', 'librarian', 'veterinarian'],
    'engineer (วิศวกร) ทำหน้าที่ออกแบบสะพาน ถนน และอาคาร ส่วน astronomer = นักดาราศาสตร์, librarian = บรรณารักษ์, veterinarian = สัตวแพทย์',
    'จับคู่คำศัพท์อาชีพกับหน้าที่ออกแบบสะพานและอาคาร'
  ],
  [
    'P4', 'ADVANCED', 'Grammar P4 Advanced', 'Question Formation (How long / How often)',
    'A: ____ do you practice playing the violin?\nB: Four times a week.',
    'How often', ['How much', 'How long', 'How far'],
    'คำตอบระบุความถี่ "Four times a week" (สัปดาห์ละ 4 ครั้ง) จึงต้องถามด้วย How often',
    'Four times a week เป็นการบอกความถี่'
  ],

  // ==================== P4 HARD (17 items) ====================
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Error Identification — Subject-Verb Agreement',
    'Choose the sentence that follows Subject-Verb Agreement rules CORRECTLY.',
    'Neither my brother nor my cousins enjoy watching scary movies.',
    [
      'Every students in our class have a library card.',
      'The basket of fresh oranges are on the kitchen table.',
      'She don’t know where the science lab is located.',
    ],
    'Neither A nor B ผันกริยาตามประธานตัวใกล้ (my cousins → enjoy) ส่วนข้ออื่นผิด: Every student + has, The basket + is, She doesn’t',
    'ตรวจสอบความสอดคล้องของประธานและกริยาในแต่ละประโยค'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Past Continuous + Past Simple',
    'While my father ____ dinner in the kitchen, the lights suddenly ____ out.',
    'was cooking / went', ['cooked / were going', 'is cooking / goes', 'cooks / went'],
    'เหตุการณ์ที่กำลังดำเนินอยู่หลัง While ใช้ Past Continuous (was cooking) และเหตุการณ์ที่แทรกเข้ามาฉับพลันใช้ Past Simple (went)',
    'While + กำลังทำ (was/were + V-ing) แล้วมีเหตุการณ์สั้น ๆ มาแทรก (V2)'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Modal Verbs of Obligation',
    'You ____ bring your own helmet for the cycling camp because the school provides one for every student.',
    'don’t have to', ['mustn’t', 'can’t', 'shouldn’t'],
    'don’t have to แปลว่า "ไม่จำเป็นต้อง" (เพราะโรงเรียนเตรียมไว้ให้แล้ว) ต่างจาก mustn’t ที่แปลว่า "ห้ามทำ"',
    'แยกความหมายระหว่าง "ไม่จำเป็นต้องทำ" (don’t have to) กับ "ห้ามทำ" (mustn’t)'
  ],
  [
    'P4', 'HARD', 'Reading P4 Hard (Gifted)', 'Inference from Short Passage',
    'Read: "Bamboo is not actually a tree; it is the tallest member of the grass family. Some species can grow nearly one meter in a single day! Because its hollow stems are both lightweight and strong, people use bamboo for bridges, flutes, and furniture." Which statement is TRUE?',
    'Bamboo belongs to the grass family and has strong hollow stems.',
    [
      'Bamboo is a slow-growing hardwood tree.',
      'Bamboo stems are too heavy to make furniture.',
      'All bamboo species grow only one centimeter a week.',
    ],
    'บทอ่านระบุชัดว่า "it is the tallest member of the grass family" และ "its hollow stems are both lightweight and strong"',
    'เทียบข้อมูลแต่ละตัวเลือกกับประโยคในบทอ่านโดยตรง'
  ],
  [
    'P4', 'HARD', 'Vocabulary P4 Hard (Gifted)', 'Antonyms in Context',
    'The old wooden bridge looked very "fragile", so the park ranger replaced it with a ____ steel one.',
    'sturdy', ['tiny', 'noisy', 'empty'],
    'fragile แปลว่า เปราะบาง/แตกหักง่าย คำตรงข้ามที่เหมาะกับสะพานเหล็กแข็งแรงคือ sturdy (แข็งแรงทนทาน)',
    'หาคำที่มีความหมายตรงข้ามกับ fragile (เปราะบาง)'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Zero Conditional (Scientific Facts)',
    'If you ____ ice in the warm sun, it ____ into liquid water.',
    'leave / melts', ['left / will melt', 'leaving / melted', 'leaves / melting'],
    'ข้อเท็จจริงทางวิทยาศาสตร์ใช้ Zero Conditional: If + Present Simple (leave), Present Simple (melts)',
    'ความจริงทางธรรมชาติใช้ Present Simple ทั้งสองส่วนของประโยค'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Tag Questions',
    'Your sister can speak Japanese very well, ____?',
    'can’t she', ['doesn’t she', 'isn’t she', 'can she'],
    'ประโยคหลักบอกเล่าใช้กริยาช่วย can ประธาน Your sister (she) ดังนั้น Question Tag จึงเป็นปฏิเสธ can’t she',
    'ประโยคหน้าบอกเล่ามี can → หางคำถามต้องเป็นรูปปฏิเสธของ can'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Gerunds After Verbs',
    'Nong Mind enjoys ____ watercolor landscapes, and she avoids ____ too much time on video games.',
    'painting / spending', ['to paint / to spend', 'paint / spend', 'painted / spent'],
    'กริยา enjoy และ avoid ต้องตามด้วย Gerund (V-ing) เสมอ คือ painting และ spending',
    'จำกลุ่มกริยาที่ตามด้วย V-ing: enjoy, avoid, finish, mind'
  ],
  [
    'P4', 'HARD', 'Conversation P4 Hard (Gifted)', 'Handling Apologies Politely',
    'Boy: I’m really sorry I accidentally knocked over your pencil box.\nGirl: ____ Let’s pick them up together.',
    'Never mind, it was an accident.',
    ['You’re welcome, enjoy your meal.', 'Congratulations on winning!', 'Yes, I agree with your plan.'],
    'การตอบรับคำขอโทษอย่างสุภาพเมื่อเกิดอุบัติเหตุเล็กน้อยคือ "Never mind, it was an accident." (ไม่เป็นไร มันเป็นอุบัติเหตุ)',
    'เลือกประโยคที่แสดงการให้อภัยและตอบรับคำขอโทษ'
  ],
  [
    'P4', 'HARD', 'Vocabulary P4 Hard (Gifted)', 'Phrasal Verbs in Daily Life',
    'Please ____ your shoes before stepping onto the clean library carpet, and ____ the lights when you leave.',
    'take off / turn off', ['put on / turn on', 'look for / wake up', 'give up / get on'],
    'take off = ถอดออก (รองเท้า), turn off = ปิด (ไฟ) สอดคล้องกับมารยาทห้องสมุด',
    'จับคู่กริยาวลี "ถอดรองเท้า" และ "ปิดไฟ"'
  ],
  [
    'P4', 'HARD', 'Reading P4 Hard (Gifted)', 'Main Idea Identification',
    'Read: "Before refrigerators existed, families kept food fresh by drying fish in the sun, salting pork, or storing milk in cool underground cellars. Today, electric fridges keep groceries cold at the push of a button." What is the best title for this paragraph?',
    'How Food Preservation Changed Over Time',
    ['How to Catch Fish in the Ocean', 'Why Underground Cellars Are Dangerous', 'The Best Recipes for Salted Pork'],
    'ย่อหน้าเปรียบเทียบวิธีถนอมอาหารในอดีตกับตู้เย็นในปัจจุบัน หัวข้อ "How Food Preservation Changed Over Time" ครอบคลุมใจความสำคัญที่สุด',
    'มองหาหัวข้อที่ครอบคลุมทั้งอดีตและปัจจุบัน ไม่แคบเกินไป'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Relative Pronouns (who / which / where)',
    'That is the museum ____ we saw the dinosaur skeleton ____ was discovered in Khon Kaen.',
    'where / which', ['which / who', 'who / where', 'where / who'],
    'the museum เป็นสถานที่ที่มีเหตุการณ์เกิดขึ้นใช้ where ส่วน the dinosaur skeleton เป็นสิ่งของ/โครงกระดูกใช้ which',
    'สถานที่ที่มีกริยาเกิดขึ้นข้างในใช้ where ส่วนสิ่งของใช้ which'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Adjective Order',
    'My grandfather gave me a ____ wooden compass from his travels.',
    'small round antique', ['antique small round', 'round antique small', 'wooden antique small'],
    'ลำดับคำคุณศัพท์มาตรฐาน (OSASCOMP): Size (small) → Shape (round) → Age (antique) → Material (wooden)',
    'เรียงลำดับคำคุณศัพท์: ขนาด → รูปร่าง → อายุ → วัสดุ'
  ],
  [
    'P4', 'HARD', 'Vocabulary P4 Hard (Gifted)', 'Homophones Distinction',
    'The strong wind ____ the leaves across the yard while the sky turned bright ____.',
    'blew / blue', ['blue / blew', 'blow / blue', 'blew / blow'],
    'blew เป็นอดีตของ blow (พัด) ส่วน blue แปลว่า สีฟ้า (ออกเสียงเหมือนกันแต่สะกดและความหมายต่างกัน)',
    'ช่องแรกต้องเป็นกริยา "พัด" (อดีต) ช่องสองเป็นสีของท้องฟ้า'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Too vs Enough',
    'The science textbook is ____ heavy for my little sister to carry, because she isn’t strong ____ yet.',
    'too / enough', ['enough / too', 'very / too', 'too / very'],
    'โครงสร้าง too + adj + to V (หนักเกินกว่าที่จะถือ) และ adj + enough (แข็งแรงพอ)',
    'too วางหน้าคำคุณศัพท์ ส่วน enough วางหลังคำคุณศัพท์'
  ],
  [
    'P4', 'HARD', 'Reading P4 Hard (Gifted)', 'Schedule Logic Problem',
    'Read: "Swimming class lasts 45 minutes. Art club begins 15 minutes after swimming ends. If swimming starts at 3:10 p.m., when does Art club begin?"',
    'At 4:10 p.m.', ['At 3:55 p.m.', 'At 4:00 p.m.', 'At 4:15 p.m.'],
    'ว่ายน้ำเริ่ม 3:10 + 45 นาที = จบ 3:55 p.m. ศิลปะเริ่มหลังจบ 15 นาที = 3:55 + 15 นาที = 4:10 p.m.',
    'บวก 45 นาทีกับ 15 นาทีรวมเป็น 60 นาที (1 ชั่วโมงเต็ม)'
  ],
  [
    'P4', 'HARD', 'Grammar P4 Hard (Gifted)', 'Pronoun Reference Precision',
    'The teacher asked Pim and ____ to organize the science posters by ____.',
    'me / ourselves', ['I / myself', 'me / themselves', 'I / ourselves'],
    'หลังกริยา asked ต้องใช้รูปกรรม (Pim and me) และเมื่อ Pim กับฉันทำด้วยตนเองต้องใช้ Reflexive Pronoun พหูพจน์บุรุษที่ 1 คือ ourselves',
    'ลองตัด "Pim and" ออก: The teacher asked me (ไม่ใช่ asked I)'
  ],

  // ==================== P4 EXPERT (17 items) ====================
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'First Conditional Nuance',
    'Unless we ____ water carefully during the dry season, the village reservoir ____ dry.',
    'save / will run', ['don’t save / runs', 'saved / would run', 'saving / will run'],
    'Unless = If ... not จึงใช้กริยาบอกเล่า save ในประโยคเงื่อนไข และ will + V1 (will run) ในประโยคผลลัพธ์',
    'Unless มีความหมายปฏิเสธในตัวอยู่แล้ว ห้ามใช้ don’t ซ้ำ'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Present Perfect Continuous vs Past Simple',
    'Our neighbor ____ antique wooden clocks ever since he retired in 2018, and last month he ____ his fiftieth restoration project.',
    'has been restoring / completed', ['was restoring / has completed', 'restored / has completed', 'has restored / was completing'],
    'เหตุการณ์ที่เริ่มตั้งแต่ปี 2018 และยังทำต่อเนื่องมาจนปัจจุบัน (ever since he retired in 2018) ใช้ Present Perfect Continuous (has been restoring) ส่วน last month ระบุอดีตชัดเจนใช้ Past Simple (completed)',
    'แยกเวลาต่อเนื่องจากอดีตถึงปัจจุบัน (ever since...) ออกจากอดีตที่จบแล้ว (last month)'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Passive Voice Introduction',
    'Every year, millions of tons of jasmine rice ____ in Thailand and ____ to countries around the world.',
    'are grown / exported', ['grow / exporting', 'is grown / exports', 'were growing / export'],
    'ประธาน "millions of tons of jasmine rice" (พหูพจน์เพราะนับตาม tons) ถูกปลูกและถูกส่งออกเป็นประจำทุกปี ใช้ Present Simple Passive: are grown / (are) exported',
    'ข้าวไม่ได้ปลูกตัวเองแต่ "ถูกปลูก" จึงต้องใช้โครงสร้าง be + V3'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Reading Inference & Vocabulary in Context',
    'Read: "Unlike frogs, which lay soft eggs in ponds, sea turtles crawl onto sandy beaches at night to bury their eggs. Weeks later, the tiny hatchlings dig upward and dash toward the brightest horizon—the moonlit ocean." What does the word "dash" most likely mean?',
    'sprint urgently', ['drift passively', 'wade cautiously', 'pause briefly'],
    'ลูกเต่าต้องรีบวิ่งลงทะเลให้เร็วที่สุดเพื่อหนีผู้ล่า dash จึงหมายถึงวิ่งหรือพุ่งตัวไปอย่างรวดเร็วเร่งด่วน (sprint urgently)',
    'เดาความหมายจากสถานการณ์ที่ลูกเต่าเพิ่งฟักต้องรีบลงทะเลให้พ้นอันตราย'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Prepositional Contrast (Despite vs Although)',
    '____ the robotics team’s limited two-week preparation, their autonomous rover outperformed veteran squads from twelve provinces.',
    'Despite', ['Although', 'Even though', 'Whereas'],
    'หลังช่องว่างเป็นนามวลี ("the robotics team’s limited two-week preparation") ไม่มีกริยาแท้ จึงต้องใช้บุพบท "Despite" (ส่วน Although/Even though/Whereas ต้องตามด้วยประธาน+กริยา)',
    'ตรวจสอบว่าหลังช่องว่างเป็น "นามวลี" หรือ "อนุประโยคที่มีประธาน+กริยา"'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Error Spotting (Zero-Hint Advanced)',
    'Identify the grammatically INCORRECT part: "Each of the (A) young musicians (B) have practiced (C) their concert pieces (D) since early morning."',
    '(B) have practiced',
    [
      '(A) young musicians',
      '(C) their concert pieces',
      '(D) since early morning',
    ],
    'Each of + นามพหูพจน์ ใช้กริยาเอกพจน์เสมอ ดังนั้น (B) have practiced ผิด ต้องแก้เป็น has practiced',
    'ประธานแท้จริงของประโยคคือคำว่า Each (เอกพจน์)'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Idioms in Context (EP Rigor)',
    'Before the regional math finals, Tonkla "burned the midnight oil" every evening to master combinatorics and number theory. What does the idiom mean?',
    'Studied or worked diligently late into the night', ['Wasted electricity by leaving lamps switched on', 'Felt nervous and gave up before the exam', 'Memorized formulas quickly in five minutes'],
    'สำนวน "burn the midnight oil" หมายถึง อ่านหนังสือหรือทำงานอย่างขยันขันแข็งจนดึกดื่น',
    'จินตนาการถึงการจุดตะเกียงน้ำมันทำงานตอนเที่ยงคืน'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Double Comparative (The more..., the more...)',
    '____ thoroughly marine biologists monitor coral reefs, ____ accurately they can forecast seasonal bleaching events.',
    'The more / the more', ['More / more', 'The most / the most', 'As much / as much'],
    'โครงสร้างเปรียบเทียบแปรผันตรง "ยิ่ง...ก็ยิ่ง..." ใช้ "The more + adv ..., the more + adv ..." ทั้งสองฝั่ง',
    'ต้องมี The นำหน้าขั้นกว่าทั้งสองส่วนของประโยค'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Causative Verbs (have something done)',
    'Because the school telescope’s mirror was slightly misaligned, the astronomy teacher had it ____ by a specialist before the eclipse.',
    'recalibrated', ['recalibrate', 'recalibrating', 'to recalibrate'],
    'โครงสร้าง Causative Passive: "have + สิ่งของ (it) + V3 (recalibrated)" แปลว่าให้ผู้เชี่ยวชาญช่วยปรับเทียบให้',
    'กระจกกล้องโทรทรรศน์เป็นสิ่งของที่ "ถูกปรับเทียบ" หลัง have + object ใช้กริยาช่อง 3'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Sentence Ordering / Coherence',
    'Arrange the sentences into the most logical story: (1) Soon, green sprouts pushed through the damp soil. (2) First, Mali filled a clay pot with rich compost. (3) Then she watered the seeds gently every morning. (4) Next, she planted five sunflower seeds inside.',
    '2 → 4 → 3 → 1', ['2 → 3 → 4 → 1', '4 → 2 → 3 → 1', '2 → 1 → 4 → 3'],
    'ลำดับตามตัวเชื่อมเวลา: First (2 เตรียมดิน) → Next (4 ปลูกเมล็ด) → Then (3 รดน้ำทุกเช้า) → Soon (1 ต้นอ่อนงอก)',
    'สังเกตคำเชื่อมลำดับขั้นตอน First → Next → Then → Soon'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Reading Comprehension — Cause & Effect',
    'Read: "When city streetlights shine brightly near nesting beaches, baby sea turtles often get confused and crawl inland instead of heading to the sea. Therefore, coastal towns now install low amber lamps during nesting season." Why do coastal towns use low amber lamps?',
    'To prevent baby sea turtles from crawling the wrong way inland',
    [
      'To reduce nighttime electricity bills across beachfront resorts',
      'To warn fishing trawlers away from protected coastal reefs',
      'To keep sand temperatures warmer while eggs are incubating',
    ],
    'ไฟถนนสว่างทำให้ลูกเต่าสับสนคลานเข้าหาฝั่งแทนที่จะลงทะเล เมืองชายฝั่งจึงเปลี่ยนมาใช้ไฟสีอำพันระดับต่ำเพื่อป้องกันลูกเต่าหลงทิศ',
    'ดูความสัมพันธ์เหตุ–ผลตรงคำว่า Therefore'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Participial Adjectives (-ed vs -ing)',
    'The astronomy documentary was so ____ that even the ____ students stayed wide awake until the end.',
    'fascinating / exhausted', ['fascinated / exhausting', 'fascinating / exhausting', 'fascinated / exhausted'],
    'สารคดีน่าทึ่ง (ก่อความรู้สึก) ใช้ -ing (fascinating) ส่วนนักเรียนที่เหนื่อยล้า (ผู้รู้สึก) ใช้ -ed (exhausted)',
    '-ing บอกลักษณะสิ่งที่ก่อความรู้สึก, -ed บอกความรู้สึกของคน'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Indirect Question Word Order',
    'Do you know what time ____?',
    'the science museum opens', ['does the science museum open', 'opens the science museum', 'is opening the science museum'],
    'ในประโยคคำถามซ้อน (Do you know + wh-word...) ต้องเรียงแบบประโยคบอกเล่าคือ ประธาน + กริยา (the science museum opens)',
    'หลัง Do you know what time ... ห้ามใช้ does มาวางหน้าประธาน'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Academic Prefix & Meaning Analysis',
    'Because the student ____ the lab instructions, she added twice as much vinegar as the experiment required.',
    'misinterpreted', ['overestimated', 'reconstructed', 'disapproved'],
    'อุปสรรค mis- แปลว่า "ผิดพลาด" ดังนั้น misinterpreted = ตีความคำสั่งผิด จึงเติมน้ำส้มสายชูมากเกินไปเป็นสองเท่า',
    'ดูความหมายของ prefix: mis- (ผิดพลาด) + interpret (ตีความ)'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Modal Deduction (must / can’t)',
    'The grass outside is soaking wet and puddles cover the road. It ____ have rained heavily overnight.',
    'must', ['can’t', 'shouldn’t', 'needn’t'],
    'หลักฐานชัดเจน (หญ้าเปียกชุ่มและมีน้ำขังทั่วถนน) แสดงความมั่นใจสูงจึงใช้ must have + V3 (ต้องฝนตกหนักแน่ ๆ)',
    'เมื่อมีหลักฐานชัดเจนว่าบางอย่างเกิดขึ้นแน่นอน ใช้กริยาช่วยใด'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Pronoun & Quantifier Agreement',
    'Both of the twins love chess, but ____ of them has ever played in an international tournament.',
    'neither', ['either', 'all', 'every'],
    'พูดถึงคน 2 คน (twins) ด้วยความหมายปฏิเสธ (but) และกริยาเอกพจน์ (has) จึงใช้ neither (ไม่มีใครเลยในสองคน)',
    'สังเกตคำว่า twins (2 คน), but (ขัดแย้ง) และกริยาเอกพจน์ has'
  ],
  [
    'P4', 'EXPERT', 'English Olympiad P4 (EP/Gifted)', 'Functional Reading — Museum Policy',
    'Notice: "VISITORS UNDER 12 ENTER FREE WHEN ACCOMPANIED BY A PAYING ADULT. FLASH PHOTOGRAPHY IS STRICTLY PROHIBITED." Which visitor is following all the rules?',
    'A 10-year-old visiting with her mother and taking photos with the flash turned off',
    [
      'A 10-year-old entering alone without buying a ticket',
      'An adult using a bright camera flash to photograph ancient paintings',
      'A 15-year-old requesting a free under-12 ticket',
    ],
    'เด็กอายุ 10 ปีมากับผู้ใหญ่ที่ซื้อตั๋วเข้าฟรีได้ และปิดแฟลชขณะถ่ายภาพซึ่งตรงตามกฎ "FLASH PHOTOGRAPHY IS STRICTLY PROHIBITED"',
    'ตรวจสอบทั้ง 2 เงื่อนไข: อายุกับผู้ปกครอง และข้อห้ามใช้แฟลช'
  ],

  // ==================== P5 ADVANCED (6 items) ====================
  [
    'P5', 'ADVANCED', 'Grammar P5 Advanced', 'Present Perfect vs Past Simple',
    'I ____ three science books this month, and I ____ the most exciting one yesterday evening.',
    'have read / finished', ['read / have finished', 'am reading / finish', 'have read / have finished'],
    'this month (ช่วงเวลายังไม่จบ) ใช้ Present Perfect (have read) ส่วน yesterday evening (อดีตระบุเวลาชัด) ใช้ Past Simple (finished)',
    'yesterday ระบุเวลาในอดีตชัดเจนต้องใช้ Past Simple เสมอ'
  ],
  [
    'P5', 'ADVANCED', 'Grammar P5 Advanced', 'Second Conditional (Imaginary Situations)',
    'If I ____ a time machine, I ____ back to witness the Sukhothai era.',
    'had / would travel', ['have / will travel', 'had / traveled', 'has / would travel'],
    'เหตุการณ์สมมติที่ไม่จริงในปัจจุบันใช้ Second Conditional: If + Past Simple (had), would + V1 (would travel)',
    'เรื่องสมมติที่เป็นไปไม่ได้ตอนนี้ใช้ If + V2, would + V1'
  ],
  [
    'P5', 'ADVANCED', 'Grammar P5 Advanced', 'Passive Voice (Past Simple)',
    'The first Thai alphabet ____ by King Ramkhamhaeng the Great in 1283.',
    'was invented', ['invented', 'is inventing', 'were invented'],
    'อักษรไทย (เอกพจน์) ถูกประดิษฐ์ขึ้นในปี ค.ศ. 1283 (อดีต) จึงใช้ Past Simple Passive: was invented',
    'สังเกตคำว่า by ... และปีอดีต 1283'
  ],
  [
    'P5', 'ADVANCED', 'Vocabulary P5 Advanced', 'Academic Words in Context',
    'To ____ plastic waste in our school canteen, students are encouraged to bring reusable tumblers.',
    'reduce', ['increase', 'celebrate', 'invent'],
    'การพกแก้วน้ำใช้ซ้ำมีเป้าหมายเพื่อลด (reduce) ขยะพลาสติกในโรงอาหาร',
    'reusable tumblers ช่วยทำอะไรกับขยะพลาสติก'
  ],
  [
    'P5', 'ADVANCED', 'Conversation P5 Advanced', 'Making Polite Suggestions',
    'Classmate: Our science model broke right before the presentation! What should we do?\nYou: ____',
    'Don’t panic. Why don’t we reinforce the base with extra tape right now?',
    ['You broke it, so I am going home.', 'I don’t like science fairs anyway.', 'That’s great news! Congratulations!'],
    'การให้กำลังใจพร้อมเสนอทางออกด้วย "Why don’t we + V1..." เหมาะสมและสร้างสรรค์ที่สุด',
    'เลือกคำตอบที่ให้กำลังใจและเสนอวิธีแก้ปัญหาทันที'
  ],
  [
    'P5', 'ADVANCED', 'Grammar P5 Advanced', 'Reported Speech (Statements)',
    'Teacher: "We are visiting the planetarium tomorrow."\nThe teacher told us that we ____ the planetarium the next day.',
    'were visiting', ['are visiting', 'will visit', 'visit'],
    'ใน Reported Speech เมื่อกริยานำเป็นอดีต (told) รูป Present Continuous (are visiting) จะถอยเป็น Past Continuous (were visiting)',
    'กริยานำ told เป็นอดีต ต้องถอย tense จาก are visiting เป็นรูปอดีต'
  ],

  // ==================== P5 HARD (17 items) ====================
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Past Perfect + Past Simple',
    'By the time the rescue team ____ at the valley, the hikers ____ already ____ a safe shelter.',
    'arrived / had / built', ['had arrived / built / have', 'arrives / has / built', 'arrived / were / building'],
    'เหตุการณ์ที่เกิดเสร็จก่อนในอดีตใช้ Past Perfect (had already built) และเหตุการณ์ที่เกิดทีหลังใช้ Past Simple (arrived)',
    'เหตุการณ์ไหนเกิดก่อนให้ใช้ had + V3 เหตุการณ์เกิดทีหลังใช้ V2'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Defining Relative Clauses (whose)',
    'The student ____ solar-car design won the national medal will represent Thailand in Japan.',
    'whose', ['who', 'which', 'whom'],
    'whose แสดงความเป็นเจ้าของเชื่อมระหว่าง The student กับ solar-car design (นักเรียนซึ่งแบบรถพลังงานแสงอาทิตย์ของเขาชนะรางวัล)',
    'เมื่อคำนามหลังช่องว่างเป็นของคำนามข้างหน้า ให้ใช้คำสรรพนามสัมพันธ์ที่แสดงความเป็นเจ้าของ'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Gerund vs Infinitive (stop / remember)',
    'On our way to Khao Yai, we stopped ____ some fresh corn, and my brother promised to stop ____ candy before bedtime.',
    'to buy / eating', ['buying / to eat', 'to buy / to eat', 'buying / eating'],
    'stop + to V = หยุดเพื่อทำอีกอย่าง (แวะซื้อข้าวโพด), stop + V-ing = เลิกทำสิ่งนั้น (เลิกกินลูกอมก่อนนอน)',
    'แยกความหมายระหว่าง "หยุดแวะเพื่อทำ" (stop to V) กับ "เลิกทำ" (stop V-ing)'
  ],
  [
    'P5', 'HARD', 'Reading P5 Hard (Gifted)', 'Inference — Environmental Science Text',
    'Read: "Mangrove forests act like natural shields along tropical coastlines. Their tangled underwater roots trap sediment, calm strong storm waves, and provide safe nurseries for young crabs and fish." What would most likely happen if a town cleared all of its mangrove forests?',
    'Coastal erosion would worsen and young marine life would lose safe habitats.',
    [
      'Storm waves would become completely calm all year.',
      'Young crabs and fish would multiply twice as fast.',
      'The ocean water would turn into fresh drinking water.',
    ],
    'เมื่อไม่มีป่าชายเลนช่วยลดแรงคลื่นและเป็นที่อนุบาลสัตว์น้ำ ชายฝั่งจะถูกกัดเซาะรุนแรงขึ้นและสัตว์น้ำวัยอ่อนจะสูญเสียแหล่งอาศัย',
    'คิดกลับด้านจากประโยชน์ 3 ข้อของป่าชายเลนที่บทอ่านกล่าวถึง'
  ],
  [
    'P5', 'HARD', 'Vocabulary P5 Hard (Gifted)', 'Synonyms in Academic Context',
    'Scientists had to "verify" the temperature data three times before publishing their final report. Which word is closest in meaning to "verify"?',
    'confirm', ['ignore', 'destroy', 'guess'],
    'verify แปลว่า ตรวจสอบยืนยันความถูกต้อง ซึ่งใกล้เคียงกับ confirm มากที่สุด',
    'นักวิทยาศาสตร์ต้องทำอะไรกับข้อมูล 3 ครั้งก่อนตีพิมพ์รายงาน'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Despite vs Although',
    '____ the heavy downpour, the marathon runners completed the race ____ many paths were slippery.',
    'Despite / although', ['Although / despite', 'Despite / because of', 'Because / despite'],
    'Despite ตามด้วยคำนาม/นามวลี (the heavy downpour) ส่วน although ตามด้วยประโยค (many paths were slippery)',
    'เช็กว่าหลังช่องว่างเป็น "นามวลี" (ใช้ Despite) หรือ "ประโยคที่มีประธาน+กริยา" (ใช้ although)'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Error Identification — Parallelism',
    'Which sentence shows CORRECT parallel structure?',
    'The camp teaches students to pitch a tent, read a compass, and cook safely outdoors.',
    [
      'The camp teaches students to pitch a tent, reading a compass, and cooked outdoors.',
      'She likes swimming, to hike in the forest, and painted landscapes.',
      'Good leaders are honest, patient, and have generosity.',
    ],
    'โครงสร้างคู่ขนานต้องใช้รูปไวยากรณ์ชนิดเดียวกันทั้งหมด: (to) pitch, read, and cook',
    'สังเกตรูปกริยาหรือคำคุณศัพท์ที่เชื่อมด้วย and ว่าอยู่ในรูปแบบเดียวกันทั้งหมดหรือไม่'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Used to vs Be used to',
    'When we moved to Nan, I wasn’t used to ____ early in cold weather, though I used to ____ late in Bangkok.',
    'waking up / sleep', ['wake up / sleeping', 'waking up / sleeping', 'wake up / sleep'],
    'be used to + V-ing = เคยชินกับการ... (waking up) ส่วน used to + V1 = เคยทำในอดีตแต่เลิกแล้ว (sleep)',
    'ถ้ามี verb to be นำหน้า used to ต้องตามด้วย V-ing'
  ],
  [
    'P5', 'HARD', 'Vocabulary P5 Hard (Gifted)', 'Collocations',
    'If you want to ____ progress in English speaking, try not to be afraid to ____ mistakes.',
    'make / make', ['do / do', 'do / make', 'take / do'],
    'สำนวนคำคู่ (Collocation) ที่ถูกต้องคือ make progress (พัฒนาความก้าวหน้า) และ make mistakes (ทำผิดพลาด)',
    'ทั้ง progress และ mistakes ใช้กริยาคู่ตัวเดียวกันคือ make'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Subject-Verb Agreement with Prepositional Phrases',
    'The collection of ancient maps, along with two rare globes, ____ displayed in the central hall.',
    'is', ['are', 'were', 'have been'],
    'ประธานหลักคือ The collection (เอกพจน์) วลี along with two rare globes เป็นส่วนขยายไม่เปลี่ยนพจน์ของประธาน จึงใช้กริยาเอกพจน์ is',
    'ตัดส่วนขยาย of ... และ along with ... ออกเพื่อหาประธานตัวจริง'
  ],
  [
    'P5', 'HARD', 'Reading P5 Hard (Gifted)', 'Author’s Purpose',
    'Read: "Every minute you leave a tap running while brushing your teeth wastes nearly six liters of clean water. Turn off the faucet while lathering, and you could save over 2,000 liters a year!" What is the writer’s main purpose?',
    'To persuade readers to adopt a simple water-saving habit',
    [
      'To advertise a new brand of electric toothbrush',
      'To explain how city water pipes are constructed',
      'To complain about the taste of tap water',
    ],
    'ผู้เขียนนำเสนอตัวเลขการสูญเสียน้ำแล้วชักชวนให้ปิดก๊อกขณะแปรงฟัน (Turn off the faucet...) จึงมีเจตนาโน้มน้าว (persuade) ให้ประหยัดน้ำ',
    'สังเกตประโยคชักชวนและประโยชน์ที่ผู้อ่านจะช่วยประหยัดได้'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Causative Verb (have something done)',
    'My bicycle brakes felt loose, so my dad ____ them ____ at the repair shop this morning.',
    'had / fixed', ['had / fix', 'made / fixing', 'got / fix'],
    'โครงสร้างให้ช่างทำให้: have/get + object (them) + V3 (fixed)',
    'เบรกถูกซ่อมโดยช่าง จึงใช้ have + สิ่งของ + กริยาช่อง 3'
  ],
  [
    'P5', 'HARD', 'Vocabulary P5 Hard (Gifted)', 'Prefixes (im- / ir- / il- / in-)',
    'Which pair of words uses the CORRECT negative prefixes?',
    'impatient / irresponsible', ['inpatient / unresponsible', 'ilpatient / imresponsible', 'dispatient / inresponsible'],
    'คำขึ้นต้นด้วย p ใช้ im- (impatient) และคำขึ้นต้นด้วย r ใช้ ir- (irresponsible)',
    'จำกฎ prefix ปฏิเสธ: im- + m/p, ir- + r, il- + l'
  ],
  [
    'P5', 'HARD', 'Conversation P5 Hard (Gifted)', 'Disagreeing Politely in Group Work',
    'Teammate: Let’s write our whole science poster in tiny yellow text on a white background!\nYou: ____',
    'That’s an interesting color, but dark navy text might be easier for the judges to read from far away.',
    [
      'That is the worst idea I have ever heard.',
      'I refuse to work with you on this project.',
      'Yes, yellow on white is invisible, so let’s quit.',
    ],
    'การแย้งอย่างสุภาพในงานกลุ่มควรยอมรับความคิดเพื่อนก่อนแล้วเสนอเหตุผลเชิงสร้างสรรค์',
    'เลือกคำตอบที่รักษาน้ำใจและให้เหตุผลเรื่องความคมชัดในการอ่าน'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Reported Questions',
    'The librarian asked me ____ I had finished reading the astronomy book.',
    'whether', ['that', 'what', 'which'],
    'การรายงานคำถามแบบ Yes/No ใช้ if หรือ whether เชื่อมประโยค',
    'คำถามเดิมคือ "Have you finished...?" (Yes/No question) ต้องใช้คำเชื่อมใด'
  ],
  [
    'P5', 'HARD', 'Grammar P5 Hard (Gifted)', 'Correlative Conjunctions',
    'Not only ____ clear diagrams, but the textbook also ____ step-by-step practice exercises.',
    'does it include / offers', ['it includes / offer', 'did it included / offered', 'it does include / offering'],
    'เมื่อขึ้นต้นประโยคด้วย Not only ต้องเกิดการกลับรูปคำถาม (Inversion): Not only does it include ... และภาคหลังใช้กริยาเอกพจน์ offers ตามประธาน the textbook',
    'จำโครงสร้าง Inversion หลัง Not only ที่ต้นประโยค: Not only + กริยาช่วย + ประธาน + V1'
  ],
  [
    'P5', 'HARD', 'Reading P5 Hard (Gifted)', 'Fact vs Opinion',
    'Which sentence from a book review is a FACT rather than an OPINION?',
    'The novel has 240 pages and was first published in 2019.',
    [
      'The main character is the funniest detective ever created.',
      'Every fifth-grader should read this thrilling adventure.',
      'The ending felt slightly rushed compared to the opening chapter.',
    ],
    'จำนวนหน้า (240 pages) และปีที่พิมพ์ (2019) สามารถพิสูจน์ตรวจสอบได้จริงเป็นข้อเท็จจริง (Fact) ส่วนข้ออื่นเป็นความคิดเห็นส่วนบุคคล',
    'Fact คือข้อมูลที่พิสูจน์วัดผลได้จริง ไม่มีคำแสดงอารมณ์หรือการตัดสิน'
  ],

  // ==================== P5 EXPERT (17 items) ====================
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Third Conditional (Past Regrets)',
    'If the explorers ____ a detailed map before entering the cave, they ____ lost for three hours.',
    'had brought / wouldn’t have gotten',
    ['brought / wouldn’t get', 'have brought / won’t get', 'had brought / won’t have gotten'],
    'เงื่อนไขสมมติตรงข้ามความจริงในอดีตใช้ Third Conditional: If + had + V3 (had brought), would(n’t) have + V3 (wouldn’t have gotten)',
    'เรื่องในอดีตที่เกิดขึ้นไปแล้ว (เสียดายทีหลัง) ใช้ If + had V3, would have V3'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Participle Clauses',
    '____ by the sudden thunderclap, the flock of pigeons rose into the sky at once.',
    'Startled', ['Startling', 'Startle', 'Having startle'],
    'ฝูงนกพิราบ "ถูกทำให้ตกใจ" (Passive meaning) จึงลดรูปประโยคด้วย Past Participle คือ Startled',
    'ดูว่าประธาน (the flock of pigeons) เป็นผู้กระทำหรือผู้ถูกกระทำ'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Reading Comprehension — Critical Tone',
    'Read: "While smartphones connect families across continents in seconds, researchers warn that checking bright screens right before sleep tricks the brain into staying alert, quietly stealing precious hours of deep rest." What is the author’s attitude toward smartphones?',
    'Balanced — recognizing their benefits while warning about a health drawback',
    [
      'Completely against all modern technology',
      'Unaware of any negative effects on sleep',
      'Sarcastic and humorous about family communication',
    ],
    'ผู้เขียนขึ้นต้นด้วย While ยอมรับข้อดี (connect families) แต่เตือนถึงข้อเสียเรื่องการนอนหลับ จึงมีน้ำเสียงสมดุล (Balanced)',
    'สังเกตว่าผู้เขียนกล่าวถึงทั้งข้อดีและข้อควรระวังในย่อหน้าเดียวกัน'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Vocabulary — Precise Academic Verbs',
    'Engineers redesigned the bridge pillars so they could ____ the force of seasonal river floods without cracking.',
    'withstand', ['surrender', 'postpone', 'vanish'],
    'withstand แปลว่า ทนทานต่อ/ต้านทานแรงได้ดี เหมาะกับบริบทเสาสะพานที่ต้องรับแรงน้ำหลาก',
    'เสาสะพานต้องสามารถ "ต้านทาน/ทนทาน" แรงน้ำหลากได้'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Subjunctive Mood (suggest / insist)',
    'The school doctor strongly recommended that every student ____ at least eight glasses of water during sports day.',
    'drink', ['drinks', 'drank', 'drinking'],
    'หลังกริยา recommend / suggest / insist + that ใช้ Subjunctive คือ V1 ไม่ผัน (drink) แม้ประธานจะเป็นเอกพจน์ (every student)',
    'โครงสร้าง recommend that + ประธาน + V1 (ไม่เติม s)'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Error Identification (Number of vs A number of)',
    'Choose the sentence with NO grammatical error.',
    'A large number of students are volunteering, while the number of plastic bottles has dropped sharply.',
    [
      'A large number of students is volunteering, while the number of plastic bottles have dropped.',
      'The number of volunteers are growing rapidly every semester.',
      'A number of rare birds was spotted near the northern lake.',
    ],
    'A number of + นามพหูพจน์ ใช้กริยาพหูพจน์ (are) ส่วน The number of + นามพหูพจน์ ใช้กริยาเอกพจน์ (has)',
    'จำกฎทอง: A number of = พหูพจน์, The number of = เอกพจน์'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Cloze — Logical Transitions',
    'Wind turbines produce clean energy without burning coal; ____, they require wide open spaces with reliable wind speeds.',
    'however', ['therefore', 'for instance', 'in addition'],
    'ประโยคหน้ากล่าวถึงข้อดี (พลังงานสะอาด) ประโยคหลังกล่าวถึงข้อจำกัด (ต้องใช้พื้นที่กว้างและลมสม่ำเสมอ) จึงใช้ however (อย่างไรก็ตาม)',
    'ความสัมพันธ์ระหว่างข้อดีกับข้อจำกัดต้องใช้คำเชื่อมขัดแย้ง'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Phrasal Verbs Mastery',
    'Because of the sudden rainstorm, the outdoor telescope night had to be ____ until next Friday.',
    'put off', ['put out', 'carried out', 'broken down'],
    'put off = เลื่อนออกไป (postpone) ส่วน put out = ดับไฟ, carry out = ดำเนินการ, break down = เครื่องเสีย',
    'คำว่า until next Friday บอกว่ากิจกรรมถูก "เลื่อนออกไป"'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Inversion with Never / Seldom',
    'Seldom ____ such a clear view of the Milky Way from the mountains.',
    'have we seen', ['we have seen', 'did we saw', 'we saw'],
    'เมื่อขึ้นต้นประโยคด้วยคำเชิงปฏิเสธ/น้อยครั้ง (Seldom, Never, Rarely) ต้องกลับรูปกริยาช่วยไว้หน้าประธาน: Seldom have we seen',
    'หลัง Seldom ที่ต้นประโยคให้เรียงแบบประโยคคำถาม: กริยาช่วย + ประธาน + กริยาแท้'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Reading Inference — Historical Innovation',
    'Read: "In the 1440s, Johannes Gutenberg combined metal movable type with a wooden screw press. Before his invention, copying a single book by hand could take a monk an entire year. Within decades, thousands of affordable books spread new ideas across Europe." What can be inferred from the passage?',
    'Gutenberg’s printing press dramatically accelerated the spread of knowledge.',
    [
      'Monks refused to read any printed books after 1440.',
      'Printed books were much more expensive than handwritten ones.',
      'Gutenberg invented the first paper made from bamboo.',
    ],
    'จากการลดเวลาผลิตจาก 1 ปีเหลือหนังสือราคาเข้าถึงได้หลายพันเล่ม สรุปความได้ว่าแท่นพิมพ์เร่งการแพร่กระจายความรู้อย่างมหาศาล',
    'เปรียบเทียบก่อน (คัดลายมือ 1 ปี) กับหลัง (หลายพันเล่มราคาเข้าถึงได้)'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Confusing Pairs (affect vs effect)',
    'Lack of sleep can seriously ____ your concentration, and its negative ____ often appears during morning exams.',
    'affect / effect', ['effect / affect', 'affect / affect', 'effect / effect'],
    'affect เป็นกริยา (ส่งผลกระทบต่อ) วางหลัง can ส่วน effect เป็นคำนาม (ผลกระทบ) วางหลัง its negative',
    'affect = กริยา (Verb), effect = คำนาม (Noun)'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Wish + Past Simple / Past Perfect',
    'Nong Fah failed to bring her raincoat today. She says, "I wish I ____ my raincoat before leaving home!"',
    'had packed', ['pack', 'will pack', 'am packing'],
    'ความปรารถนาเสียดายเรื่องที่ผ่านไปแล้วในอดีตใช้ wish + Past Perfect (had + V3)',
    'ลืมหยิบเสื้อกันฝนมาแล้วตอนออกจากบ้าน (อดีต) จึงใช้ wish + had V3'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Vocabulary — Idiomatic Expressions',
    'When the team’s first prototype failed, the coach told them, "Don’t worry—let’s go back to the drawing board." What does the coach mean?',
    'Start planning a fresh design from the beginning',
    ['Buy a larger whiteboard for the classroom', 'Cancel the competition permanently', 'Submit the broken prototype anyway'],
    'สำนวน "go back to the drawing board" แปลว่า กลับไปเริ่มต้นออกแบบวางแผนใหม่ตั้งแต่ต้น',
    'drawing board คือกระดานเขียนแบบของวิศวกร/นักออกแบบ'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Double Comparatives',
    '____ you practice solving word problems, ____ you become at spotting hidden clues.',
    'The more / the faster', ['More / faster', 'The most / the fastest', 'The more / faster'],
    'โครงสร้าง "ยิ่ง...ก็ยิ่ง..." ใช้ The + ขั้นกว่า ..., the + ขั้นกว่า ... (The more ..., the faster ...)',
    'ต้องมีคำว่า The นำหน้าขั้นกว่าทั้งสองข้างของประโยค'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Word Form Precision (Noun / Adj / Adv)',
    'The ____ of coral reefs depends heavily on keeping ocean temperatures stable.',
    'survival', ['survive', 'surviving', 'survived'],
    'ตำแหน่งหลัง The ... of ต้องใช้คำนาม (Noun) ซึ่งรูปนามของ survive คือ survival (การอยู่รอด)',
    'สังเกตโครงสร้าง The + [คำนาม] + of ...'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Reading — Pronoun Reference',
    'Read: "Owls have specially fringed wing feathers that break up air turbulence. These allow them to glide silently toward their prey in the dark." What does the word "These" refer to?',
    'The specially fringed wing feathers',
    ['The prey in the dark', 'The owls’ sharp eyes', 'The night winds'],
    'ประโยคก่อนหน้ากล่าวถึงขนปีกที่มีขอบหยักพิเศษ (specially fringed wing feathers) ซึ่งเป็นพหูพจน์และช่วยให้บินได้เงียบ These จึงอ้างถึงสิ่งนี้',
    'ย้อนกลับไปดูนามพหูพจน์ในประโยคก่อนหน้าที่ทำหน้าที่ช่วยให้บินเงียบ'
  ],
  [
    'P5', 'EXPERT', 'English Olympiad P5 (Gifted/EP)', 'Modal Passive (must be + V3)',
    'All laboratory goggles ____ before students leave the chemistry table.',
    'must be sanitized', ['must sanitize', 'must sanitizing', 'have sanitized'],
    'แว่นตานิรภัยต้อง "ถูกทำความสะอาดฆ่าเชื้อ" จึงใช้โครงสร้าง Modal Passive: must be + V3 (must be sanitized)',
    'ประธานเป็นสิ่งของ (goggles) ทำความสะอาดตัวเองไม่ได้ ต้องใช้ be + V3'
  ],

  // ==================== P6 BASIC (6 items) ====================
  [
    'P6', 'BASIC', 'Grammar P6 Core', 'Present Simple Routine',
    'My older sister ____ her English vocabulary flashcards every night before bed.',
    'reviews', ['review', 'reviewing', 'reviewed'],
    'every night เป็นกิจวัตรประจำวัน และประธาน My older sister เป็นเอกพจน์ จึงเติม -s เป็น reviews',
    'ประธานเอกพจน์ + every night → กริยาเติม s/es'
  ],
  [
    'P6', 'BASIC', 'Grammar P6 Core', 'Future with going to',
    'Look at those dark gray clouds! It ____ rain very soon.',
    'is going to', ['was going to', 'goes to', 'will be'],
    'การคาดการณ์อนาคตอันใกล้ที่มีหลักฐานเห็นชัดตรงหน้า (เมฆดำมืด) ใช้ be going to + V1',
    'มีหลักฐานให้เห็นชัดตรงหน้า (Look at those clouds!) ใช้ be going to'
  ],
  [
    'P6', 'BASIC', 'Vocabulary P6 Core', 'School & Study Words',
    'Students use a ____ to look up the meanings and pronunciations of unfamiliar English words.',
    'dictionary', ['calendar', 'thermometer', 'compass'],
    'dictionary (พจนานุกรม) ใช้ค้นหาความหมายและการออกเสียงของคำศัพท์',
    'อุปกรณ์ที่ใช้เปิดหาความหมายของคำศัพท์ภาษาอังกฤษ'
  ],
  [
    'P6', 'BASIC', 'Conversation P6 Core', 'Asking for Clarification',
    'Teacher: Please turn to page forty-two.\nStudent (who didn’t hear clearly): ____',
    'Pardon me, could you repeat the page number, please?',
    ['Yes, I like page forty-two very much.', 'Goodbye, see you next Monday.', 'I am fine, thank you, and you?'],
    'เมื่อฟังไม่ชัดเจน การขอให้พูดซ้ำอย่างสุภาพคือ "Pardon me, could you repeat..., please?"',
    'เลือกประโยคสุภาพที่ใช้ขอให้คุณครูทวนเลขหน้าอีกครั้ง'
  ],
  [
    'P6', 'BASIC', 'Grammar P6 Core', 'Comparative Adjectives',
    'A cheetah runs much ____ than a domestic cat.',
    'faster', ['fast', 'fastest', 'more fast'],
    'เปรียบเทียบระหว่างสองสิ่งและมีคำว่า than ใช้ขั้นกว่าของ fast คือ faster',
    'คำพยางค์เดียว fast เติม -er เป็นขั้นกว่า'
  ],
  [
    'P6', 'BASIC', 'Grammar P6 Core', 'Wh-Questions',
    '____ did you spend your school holiday? — We visited my grandparents in Phitsanulok.',
    'Where', ['Who', 'When', 'Why'],
    'คำตอบระบุสถานที่ (Phitsanulok) จึงต้องถามด้วย Where',
    'คำตอบบอกสถานที่จังหวัดพิษณุโลก ต้องใช้คำถามสถานที่'
  ],
];

export const ENGLISH_DIFFICULTY_TIER_92: ProtectedQuestion[] = SEEDS.map((seed, idx) => {
  const [gradeLevel, difficulty, topic, subtopic, question, correct, distractors, explanation, hint] =
    seed;
  const num = String(idx + 1).padStart(3, '0');
  const correctIndex = ((idx * 3 + 3) % 4) as 0 | 1 | 2 | 3;
  const choices: string[] = ['', '', '', ''];
  choices[correctIndex] = correct;
  let d = 0;
  for (let i = 0; i < 4; i += 1) {
    if (i === correctIndex) continue;
    choices[i] = distractors[d++];
  }
  const secByDiff: Record<Difficulty, number> = {
    BASIC: 45,
    NORMAL: 55,
    ADVANCED: 65,
    HARD: 80,
    EXPERT: 95,
  };
  return {
    id: `q-dt-eng-${num}`,
    code: `DT-ENG-${num}`,
    subject: 'english',
    gradeLevel,
    topic,
    subtopic,
    difficulty,
    pool: 'SECURE_EXAM',
    questionType: 'mcq',
    question,
    choices: choices as [string, string, string, string],
    correctIndex,
    explanation,
    hint,
    recommendedSeconds: secByDiff[difficulty],
    active: true,
    illustration_type: 'none',
    reviewStatus: 'approved',
    qcStatus: 'APPROVED',
    sourceTag: `DIFFICULTY_TIER_${gradeLevel}_ENGLISH`,
  };
});
