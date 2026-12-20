import type { Difficulty, GradeLevel, ProtectedQuestion } from '../../src/types/exam.ts';

type EpEnglishSeed = [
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

const SEEDS: EpEnglishSeed[] = [
  // ==================== P4 HARD — EP / GIFTED (15 items) ====================
  [
    'P4', 'HARD', 'EP Reading Comprehension P4', 'Inference & Cause-Effect',
    'Read the passage:\n"Unlike honeybees, which live in massive hives of up to 50,000 workers, mason bees are solitary insects. A single female builds mud chambers inside hollow reeds, places a ball of pollen and nectar in each cell, and lays one egg on top. Although mason bees produce no honey, orchard farmers value them highly because a single mason bee pollinates nearly 100 times as many fruit blossoms per day as a honeybee."\nWhy do orchard farmers value mason bees despite receiving no honey from them?',
    'Each individual mason bee pollinates far more fruit blossoms daily than a honeybee does.',
    [
      'Mason bees build giant colonies that protect orchards from larger insect pests.',
      'Mason bees require far less pollen and nectar to survive during winter months.',
      'Honeybees refuse to pollinate fruit blossoms whenever mason bees are nearby.',
    ],
    'บทอ่านระบุชัดว่าแม้ผึ้งเมสันจะไม่ผลิตน้ำผึ้ง แต่ผึ้งเมสัน 1 ตัวผสมเกสรดอกไม้ผลได้มากกว่าผึ้งน้ำผึ้งเกือบ 100 เท่าต่อวัน จึงมีคุณค่ามากต่อชาวสวนผลไม้',
    'อ่านประโยคสุดท้ายที่ขึ้นต้นด้วย Although และสังเกตเหตุผลหลังคำว่า because'
  ],
  [
    'P4', 'HARD', 'EP Reading Comprehension P4', 'Pronoun Reference in Passage',
    'Read the passage:\n"When volcanic ash settles onto farmlands, crops are often smothered within hours. Yet over several decades, rainwater slowly breaks down the mineral-rich particles into fertile volcanic soil. Farmers living near Mount Merapi continue to return to those slopes because it yields abundant rice harvests year after year."\nIn the last sentence, what does the pronoun "it" refer to?',
    'The fertile volcanic soil formed over decades',
    [
      'The fresh volcanic ash that smothers crops',
      'The heavy rainwater falling on Mount Merapi',
      'The steep rocky slope before any eruption',
    ],
    'ประโยคก่อนหน้ากล่าวถึง "fertile volcanic soil" (เอกพจน์) และประโยคสุดท้ายเชื่อมต่อว่ามันให้ผลผลิตข้าวอุดมสมบูรณ์ทุกปี ดังนั้น "it" แทน fertile volcanic soil',
    'ย้อนกลับไปดูคำนามเอกพจน์ในประโยคก่อนหน้าที่ทำหน้าที่ "ให้ผลผลิตข้าว"'
  ],
  [
    'P4', 'HARD', 'EP Reading Comprehension P4', 'Vocabulary in Context (Plausible Distractors)',
    'Read the passage:\n"During the 19th century, explorers crossing uncharted deserts relied on pocket chronometers to calculate longitude. Even a tiny drift of four seconds per day could misplace a caravan by several kilometers, so watchmakers spent years refining the brass gears inside."\nWhich word is closest in meaning to "refining" as used in the passage?',
    'perfecting',
    ['replacing', 'enlarging', 'assembling'],
    'บริบทเล่าว่าความคลาดเคลื่อนเพียง 4 วินาทีทำให้หลงทางได้หลายกิโลเมตร ช่างนาฬิกาจึงใช้เวลาหลายปีปรับปรุงกลไกให้แม่นยำสมบูรณ์ยิ่งขึ้น (refining = perfecting)',
    'ดูปัญหาที่เกิดขึ้น (คลาดเคลื่อน 4 วินาที) แล้ววิเคราะห์ว่าช่างนาฬิกากำลังทำอะไรกับเฟืองทองเหลือง'
  ],
  [
    'P4', 'HARD', 'EP Error Identification P4', 'Zero-Hint Error ID: Subject-Verb Agreement',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) The collection of rare seashells / (B) displayed in the coastal museum / (C) were donated by / (D) a retired marine biologist."',
    '(C) were donated by',
    ['(A) The collection of rare seashells', '(B) displayed in the coastal museum', '(D) a retired marine biologist'],
    'ประธานแท้จริงคือ "The collection" (เอกพจน์) ไม่ใช่ seashells จึงต้องใช้กริยาเอกพจน์ "was donated by" แทน "were donated by"',
    'ตัดวลีขยาย "of rare seashells" และ "displayed..." ออกเพื่อหาประธานหลักของประโยค'
  ],
  [
    'P4', 'HARD', 'EP Error Identification P4', 'Zero-Hint Error ID: Countable vs Uncountable',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Before the robotics finals, / (B) our coach gave us / (C) several helpful advices / (D) about balancing battery weight."',
    '(C) several helpful advices',
    ['(A) Before the robotics finals,', '(B) our coach gave us', '(D) about balancing battery weight'],
    '"advice" เป็นคำนามนับไม่ได้ (uncountable noun) จึงห้ามเติม -s และห้ามใช้กับ several ต้องใช้ "several pieces of helpful advice" หรือ "some helpful advice"',
    'ตรวจสอบคำนามนับไม่ได้ที่พบบ่อยในข้อสอบ EP เช่น advice, information, equipment, furniture'
  ],
  [
    'P4', 'HARD', 'EP Error Identification P4', 'Zero-Hint Error ID: Parallel Structure',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) To conserve freshwater, / (B) residents are encouraged to fix leaking pipes, / (C) collect rainwater, / (D) and turning off taps while brushing."',
    '(D) and turning off taps while brushing',
    ['(A) To conserve freshwater,', '(B) residents are encouraged to fix leaking pipes,', '(C) collect rainwater,'],
    'โครงสร้างคู่ขนานหลัง "encouraged to" ใช้กริยาช่อง 1 (fix ..., collect ..., and turn off ...) ดังนั้น "turning off" ผิดคู่ขนาน ต้องแก้เป็น "turn off"',
    'เช็กรูปกริยาทั้ง 3 รายการที่เชื่อมด้วยเครื่องหมายจุลภาคและ and ให้เป็นรูปเดียวกัน'
  ],
  [
    'P4', 'HARD', 'EP Cloze Test P4', 'Discourse Connectors & Prepositions',
    'Complete the paragraph:\n"Coral reefs cover less than one percent of the ocean floor; ____ (1), they provide shelter for nearly a quarter of all marine species. Scientists warn that rising sea temperatures could destroy half of these reefs ____ (2) immediate action is taken."',
    '(1) nevertheless / (2) unless',
    ['(1) therefore / (2) unless', '(1) nevertheless / (2) provided that', '(1) moreover / (2) although'],
    'ช่อง (1) เชื่อมความขัดแย้งหลังเครื่องหมาย ; (พื้นที่น้อยกว่า 1% แต่เป็นที่อยู่ของสัตว์ทะเลถึง 1 ใน 4) จึงใช้ nevertheless; ช่อง (2) หมายถึง "เว้นเสียแต่ว่าจะมีมาตรการเร่งด่วน" จึงใช้ unless',
    'ดูความสัมพันธ์ขัดแย้งในช่อง (1) และเงื่อนไขเชิงปฏิเสธในช่อง (2)'
  ],
  [
    'P4', 'HARD', 'EP Cloze Test P4', 'Tense Shift & Passive Voice',
    'Complete the paragraph:\n"When archaeologists ____ (1) the sunken merchant ship off the coast of Chanthaburi in 2019, hundreds of intact ceramic jars ____ (2) neatly inside the wooden hull."',
    '(1) uncovered / (2) were arranged',
    ['(1) were uncovering / (2) arranged', '(1) uncover / (2) had arranged', '(1) have uncovered / (2) are arranged'],
    'เหตุการณ์ระบุปีอดีตชัดเจน (in 2019) ใช้ Past Simple: uncovered (active) ส่วนไหเซรามิกหลายร้อยใบ "ถูกจัดเรียงไว้" ใช้ Past Simple Passive: were arranged',
    'สังเกตปี ค.ศ. 2019 และดูว่าประธานของช่อง (2) คือไหเซรามิกที่เป็นผู้ถูกกระทำ'
  ],
  [
    'P4', 'HARD', 'EP Grammar P4', 'Quantifiers: few / a few / little / a little',
    'Because we have very ____ funding left for the astronomy exhibition, we can afford only ____ additional lenses for the telescopes.',
    'little / a few',
    ['a little / few', 'few / a little', 'little / little'],
    'funding (งบประมาณ) เป็นนามนับไม่ได้ และคำว่า very ... แสดงความขาดแคลนเชิงลบจึงใช้ little; ส่วน lenses เป็นนามนับได้พหูพจน์ และ "only a few" แปลว่ามีพอซื้อได้อีกเพียงไม่กี่ชิ้น',
    'แยกนามนับไม่ได้ (funding) กับนามนับได้พหูพจน์ (lenses) แล้วดูความหมายบวก/ลบ'
  ],
  [
    'P4', 'HARD', 'EP Grammar P4', 'Relative Pronouns (whose / which / where)',
    'The botanical garden ____ rare orchids are bred for conservation belongs to a foundation ____ director won an international ecology award.',
    'where / whose',
    ['which / whose', 'where / whom', 'that / which'],
    'ช่องแรกขยายสถานที่ที่มีประโยคสมบูรณ์ตามหลัง (rare orchids are bred) จึงใช้ where (= in which); ช่องสองแสดงความเป็นเจ้าของ (director ของ foundation) จึงใช้ whose',
    'ถ้าอนุประโยคหลังสถานที่ครบถ้วนแล้วใช้ where และถ้าแสดงความเป็นเจ้าของของนามถัดไปใช้ whose'
  ],
  [
    'P4', 'HARD', 'EP Grammar P4', 'Reported Speech Backshift & Time Change',
    'Direct: "We haven’t tested the solar glider yet, so we will launch it tomorrow," the captain announced.\nWhich indirect sentence is grammatically accurate?',
    'The captain announced that they hadn’t tested the solar glider yet, so they would launch it the following day.',
    [
      'The captain announced that they haven’t tested the solar glider yet, so they will launch it tomorrow.',
      'The captain announced that they didn’t test the solar glider yet, so they would launch it the previous day.',
      'The captain announced that we hadn’t tested the solar glider yet, so we would launch it the next day.',
    ],
    'กริยานำเป็นอดีต (announced) จึงผันถอยกาล: we → they, haven’t tested → hadn’t tested, will → would, tomorrow → the following day',
    'ตรวจครบ 4 จุดของ Reported Speech: สรรพนาม, Tense ถอยหลัง, Modal, และคำบอกเวลา'
  ],
  [
    'P4', 'HARD', 'EP Vocabulary & Phrasal Verbs P4', 'Subtle Phrasal Verbs with "put"',
    'Although the debate club had to ____ the semi-final round due to heavy flooding, the coaches refused to ____ any rude behavior during online practice.',
    'put off / put up with',
    ['put out / put off', 'put away / put down', 'put on / put through'],
    'put off = เลื่อนออกไป (postpone) ส่วน put up with = อดทน/ยอมรับต่อพฤติกรรมไม่เหมาะสม (tolerate)',
    'แยกความหมาย phrasal verb ตระกูล put: put off (เลื่อน), put out (ดับไฟ), put up with (ทน)'
  ],
  [
    'P4', 'HARD', 'EP Vocabulary & Collocations P4', 'Academic Adjective + Preposition',
    'Students who are keen ____ environmental engineering should become familiar ____ basic water-filtration chemistry.',
    'on / with',
    ['at / about', 'in / to', 'for / of'],
    'คู่คำบุพบทมาตรฐานทางวิชาการคือ "keen on" (สนใจอย่างยิ่ง) และ "familiar with" (คุ้นเคยกับ)',
    'ท่องคู่คำคงที่: keen on + N/V-ing และ familiar with + N'
  ],
  [
    'P4', 'HARD', 'EP Pragmatic Dialogue P4', 'Polite Disagreement in Group Project',
    'Situation: During a science project meeting, Mint suggests building a volcano model out of wet clay one hour before judging. Ploy thinks it will not dry in time and wants to suggest a practical alternative politely.\nWhat should Ploy say?',
    'That’s a creative idea, Mint, though wet clay might not dry in time—what if we use papier-mâché or cardboard instead?',
    [
      'Your plan makes no sense at all; everybody knows clay takes three days to dry.',
      'Sure, let’s use wet clay even if the entire model collapses in front of the judges.',
      'I don’t care what material we use as long as I don’t have to carry it.',
    ],
    'การแย้งอย่างสุภาพและสร้างสรรค์ในบริบทวิชาการควรยอมรับเจตนาที่ดีของเพื่อนก่อน อธิบายข้อจำกัดด้วยเหตุผล แล้วเสนอทางเลือกที่ทำได้จริง',
    'มองหาคำตอบที่สุภาพ ระบุเหตุผลชัดเจน และเสนอทางออกใหม่ด้วย'
  ],
  [
    'P4', 'HARD', 'EP Grammar P4', 'Adverbial Clause of Purpose (so that / in order to)',
    'The observatory dimmed all exterior path lights ____ amateur astronomers could photograph faint nebulae without glare.',
    'so that',
    ['in order to', 'because of', 'so as to'],
    'หลังช่องว่างเป็นอนุประโยคเต็มรูปแบบ (ประธาน amateur astronomers + กริยา could photograph) จึงต้องใช้ "so that" ส่วน in order to / so as to ต้องตามด้วย V1',
    'ดูโครงสร้างหลังช่องว่างว่าเป็น "ประธาน + กริยา" หรือเป็นแค่ "กริยาช่อง 1"'
  ],

  // ==================== P4 EXPERT — EP / GIFTED (15 items) ====================
  [
    'P4', 'EXPERT', 'EP Reading Comprehension P4', 'True / NOT True (EXCEPT) — Science Passage',
    'Read the passage:\n"Biomimicry is the practice of solving human engineering problems by imitating designs found in nature. For instance, Japanese engineers redesigned the nose of the Shinkansen bullet train to resemble a kingfisher’s beak. Previously, the flat-nosed train compressed air inside tunnels, creating a thunderous sonic boom upon exit. The streamlined beak shape allowed the train to slice smoothly through air pressure changes, reducing noise while cutting electricity consumption by fifteen percent."\nAccording to the passage, all of the following are true EXCEPT:',
    'The kingfisher-inspired nose eliminated the need for railway tunnels altogether.',
    [
      'The earlier train design produced loud noise when exiting tunnels.',
      'The redesigned nose lowered the amount of electricity the train used.',
      'Biomimicry applies natural biological designs to engineering challenges.',
    ],
    'บทอ่านระบุว่าการปรับหัวรถไฟช่วยลดเสียงดังเมื่อออกจากอุโมงค์และประหยัดไฟฟ้า 15% ไม่ได้ทำให้ไม่ต้องใช้อุโมงค์รถไฟ',
    'ตรวจสอบทุกตัวเลือกเทียบกับข้อมูลจริงในบทอ่านเพื่อหาข้อที่ไม่เป็นความจริง'
  ],
  [
    'P4', 'EXPERT', 'EP Reading Comprehension P4', 'Author’s Main Purpose',
    'Read the passage:\n"Many people assume that desert cacti store loose water inside their stems like a hollow canteen. In reality, cactus tissue is dense and spongy, holding moisture bound inside mucilage—a thick gel that slows evaporation. Even if you sliced open a giant saguaro in the midday heat, no clear drinking water would pour out; instead, the bitter fluid inside could actually make a stranded traveler ill."\nWhat is the author’s primary purpose in writing this passage?',
    'To correct a widespread misconception about how cacti store water',
    [
      'To instruct stranded desert hikers on how to harvest cactus gel safely',
      'To compare the growth rate of saguaro cacti with tropical rainforest plants',
      'To persuade readers to grow drought-tolerant plants in urban gardens',
    ],
    'ผู้เขียนเปิดเรื่องด้วย "Many people assume..." แล้วหักล้างด้วย "In reality..." เพื่อแก้ไขความเข้าใจผิดที่แพร่หลายเรื่องการเก็บน้ำของกระบองเพชร',
    'สังเกตคู่คำสัญญาณ "Many people assume... In reality..." ที่บ่งบอกเจตนาผู้เขียน'
  ],
  [
    'P4', 'EXPERT', 'EP Reading Comprehension P4', 'Deep Inference from Historical Passage',
    'Read the passage:\n"Before the printing press reached Europe in the mid-15th century, copying a single illustrated book by hand took a skilled scribe several months. Consequently, university libraries chained their few precious volumes to wooden desks. Once movable metal type lowered printing costs dramatically, literacy began spreading rapidly beyond clergy and royalty to merchants and craftspeople."\nWhat can be logically inferred from the passage?',
    'High book costs and scarcity had previously restricted reading mainly to wealthy or religious elites.',
    [
      'University scribes refused to work after metal type was invented.',
      'Merchants and craftspeople had no interest in reading before the 15th century.',
      'Chaining books to desks was intended to make them easier to copy by hand.',
    ],
    'เมื่อหนังสือถูกลงและมีจำนวนมากขึ้น การรู้หนังสือจึงขยายจากนักบวชและชนชั้นสูงไปสู่พ่อค้าและช่างฝีมือ แสดงว่าก่อนหน้านั้นความหายากและราคาแพงจำกัดการอ่านไว้ในวงแคบ',
    'ตีความผลลัพธ์หลัง "Once movable metal type lowered printing costs..." ย้อนกลับไปหาสภาพเดิม'
  ],
  [
    'P4', 'EXPERT', 'EP Error Identification P4', 'Zero-Hint Error ID: Causative Structure',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Because the violin bow snapped / (B) just hours before the recital, / (C) Clara had a local luthier / (D) repaired it immediately."',
    '(D) repaired it immediately',
    ['(A) Because the violin bow snapped', '(B) just hours before the recital,', '(C) Clara had a local luthier'],
    'โครงสร้าง Causative "have + คน (someone) + V1 (bare infinitive)" ดังนั้นหลัง "had a local luthier" ต้องใช้ "repair" ไม่ใช่ "repaired"',
    'แยกโครงสร้าง: have someone DO something กับ have something DONE'
  ],
  [
    'P4', 'EXPERT', 'EP Error Identification P4', 'Zero-Hint Error ID: Preposition + Gerund',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Despite being nervous / (B) at the start of the speech, / (C) Ken succeeded in / (D) persuade the panel of judges."',
    '(D) persuade the panel of judges',
    ['(A) Despite being nervous', '(B) at the start of the speech,', '(C) Ken succeeded in'],
    'หลังคำบุพบท "in" (succeed in) ต้องตามด้วยคำนามหรือ Gerund (V-ing) ดังนั้นต้องแก้ "persuade" เป็น "persuading"',
    'จำกฎเหล็ก: หลัง Preposition ทุกตัว (in, on, at, of, without, by) กริยาต้องเติม -ing'
  ],
  [
    'P4', 'EXPERT', 'EP Error Identification P4', 'Zero-Hint Error ID: Correlative Conjunction SVA',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Neither the lead astronomer / (B) nor her two assistants / (C) was expecting the comet / (D) to brighten so suddenly."',
    '(C) was expecting the comet',
    ['(A) Neither the lead astronomer', '(B) nor her two assistants', '(D) to brighten so suddenly'],
    'โครงสร้าง Neither A nor B ผันกริยาตามประธานตัวที่ใกล้กริยาที่สุด คือ "her two assistants" (พหูพจน์) จึงต้องใช้ "were expecting"',
    'เช็กประธานตัวใกล้กริยาที่สุดหลังคำว่า nor'
  ],
  [
    'P4', 'EXPERT', 'EP Cloze Test P4', 'Contextual Cohesion & Phrasal Verbs',
    'Complete the paragraph:\n"While sorting through her grandfather’s attic trunk, Namo ____ (1) a yellowed notebook filled with hand-drawn constellations. Determined to verify the star charts, she ____ (2) a clever method using a smartphone planetarium app."',
    '(1) came across / (2) came up with',
    ['(1) came up with / (2) came across', '(1) came down with / (2) came across', '(1) came over / (2) came out with'],
    'come across = พบเจอโดยบังเอิญ (สมุดเก่าในห้องใต้หลังคา); come up with = คิดค้นไอเดียหรือวิธีการขึ้นมาได้',
    'แยกความหมาย: come across (เจอโดยบังเอิญ), come up with (คิดวิธีได้), come down with (เริ่มป่วยเป็นโรค)'
  ],
  [
    'P4', 'EXPERT', 'EP Cloze Test P4', 'Participle Clause & Conditional Contrast',
    'Complete the paragraph:\n"____ (1) in thin mountain air for three weeks, the young runners adjusted smoothly to the steep altitude. Coach Arun noted that if they ____ (2) straight from sea level, they would have tired far more quickly."',
    '(1) Having trained / (2) had arrived',
    ['(1) Trained / (2) arrived', '(1) Training / (2) have arrived', '(1) Being trained / (2) would arrive'],
    'ช่อง (1) เหตุการณ์ที่ผู้วิ่งทำเสร็จก่อนล่วงหน้า 3 สัปดาห์ใช้ Perfect Participle (Having trained); ช่อง (2) Third Conditional สมมติอดีตที่ตรงข้ามความจริง (would have tired) ใช้ If + Past Perfect (had arrived)',
    'ดูผลลัพธ์ "would have tired" เพื่อระบุว่าเป็น Conditional Type 3'
  ],
  [
    'P4', 'EXPERT', 'EP Grammar P4', 'Participial Reduced Relative Clause',
    'The bronze sundial ____ beneath the courtyard tiles last autumn is believed to date back to the early Ayutthaya period.',
    'unearthed',
    ['unearthing', 'was unearthed', 'which unearthing'],
    'ประโยคมีกริยาหลักแล้วคือ "is believed" ส่วนที่หายไปคือ Reduced Relative Clause แบบถูกกระทำ (which was unearthed → unearthed)',
    'ประโยคมีกริยาแท้ (is believed) อยู่แล้ว ห้ามใส่ was unearthed โดยไม่มี which'
  ],
  [
    'P4', 'EXPERT', 'EP Grammar P4', 'Negative Inversion Introduction (Not only)',
    'Not only ____ the junior chess champion defeat three older opponents, but she also finished every match with ten minutes to spare.',
    'did',
    ['was', 'had', 'does'],
    'เมื่อขึ้นต้นประโยคด้วย Not only ต้องสลับกริยาช่วยมาวางหน้าประธาน (Inversion) และกริยาหลักในประโยคหลังเป็นอดีต (finished) คู่กับกริยาช่อง 1 (defeat) จึงใช้ "did"',
    'สังเกตกริยาช่อง 1 "defeat" และกริยาอดีต "finished" ในอนุประโยคหลัง'
  ],
  [
    'P4', 'EXPERT', 'EP Grammar P4', 'Used to vs Be used to vs Get used to',
    'Before moving to northern Thailand, Pim ____ live near the Gulf of Thailand, so she is still getting used to ____ chilly mornings in December.',
    'used to / waking up to',
    ['was used to / wake up to', 'used to / wake up to', 'is used to / waking up to'],
    'used to + V1 = เคยทำในอดีต (used to live); get used to + V-ing = กำลังปรับตัวให้ชินกับ (getting used to waking up to)',
    'จำความต่าง: used to + V1 (เคยทำในอดีต) กับ be/get used to + V-ing (คุ้นเคย/กำลังปรับตัว)'
  ],
  [
    'P4', 'EXPERT', 'EP Vocabulary P4', 'Nuanced Academic Synonyms',
    'Although the early prototype appeared promising during indoor trials, its plastic propeller proved too ____ to withstand coastal wind gusts.',
    'fragile',
    ['abundant', 'transparent', 'versatile'],
    'บริบทบอกว่าแม้ต้นแบบจะดูดีในร่ม แต่ใบพัดพลาสติกทนแรงลมชายฝั่งไม่ได้ คำว่า fragile (เปราะบางแตกหักง่าย) จึงสอดคล้องที่สุด ส่วน versatile = อเนกประสงค์, abundant = อุดมสมบูรณ์',
    'ดูคำขัดแย้ง "Although ... promising ... withstand wind gusts"'
  ],
  [
    'P4', 'EXPERT', 'EP Idioms P4', 'Contextual Idiom Interpretation',
    'When Tawan signed up for the robotics olympiad, the school orchestra, and two coding camps in the same month, his advisor warned him not to "bite off more than he could chew." What did the advisor mean?',
    'He was taking on more commitments than he could realistically manage well.',
    [
      'He should eat healthier lunches before attending after-school clubs.',
      'He needed to speak more slowly during his robotics presentation.',
      'He was refusing to share project tasks with younger club members.',
    ],
    'สำนวน "bite off more than one can chew" หมายถึง รับภาระหรือหน้าที่มากเกินกำลังที่ตนจะรับมือไหว',
    'เชื่อมโยงกับบริบทที่ตะวันสมัครถึง 4 กิจกรรมหนักพร้อมกันในเดือนเดียว'
  ],
  [
    'P4', 'EXPERT', 'EP Sentence Coherence P4', 'Logical Paragraph Ordering (Without Easy Clues)',
    'Arrange the sentences into the most coherent paragraph:\n(1) This invisible layer traps just enough solar warmth to keep Earth’s oceans from freezing solid.\n(2) Without it, average global temperatures would plunge to roughly minus eighteen degrees Celsius.\n(3) Surrounding our planet is a delicate blanket of atmospheric gases including carbon dioxide and water vapor.\n(4) Yet adding excessive heat-trapping gases disrupts that natural balance and drives rapid warming.',
    '3 → 1 → 2 → 4',
    ['1 → 3 → 2 → 4', '3 → 2 → 1 → 4', '3 → 1 → 4 → 2'],
    '(3) แนะนำชั้นบรรยากาศ → (1) "This invisible layer" อ้างถึงชั้นบรรยากาศและอธิบายหน้าที่ → (2) "Without it" ขยายผลหากไม่มีชั้นนี้ → (4) "Yet..." พลิกประเด็นไปสู่ผลจากการมีก๊าซมากเกินไป',
    'ติดตามคำอ้างอิง (This invisible layer, Without it, that natural balance) เพื่อต่อโซ่ประโยค'
  ],
  [
    'P4', 'EXPERT', 'EP Pragmatic Dialogue P4', 'Tactful Feedback in Peer Review',
    'Situation: Your classmate asks for honest feedback on her science fair poster. The experiment data is impressive, but the font is so tiny that judges cannot read the conclusion from a meter away.\nWhich response is most constructive?',
    'Your data and charts are super clear—if you enlarge the conclusion text a bit, the judges will catch your main finding right away.',
    [
      'Nobody is going to bother reading a poster with such microscopic lettering.',
      'It looks completely flawless to me; don’t change a single pixel before tomorrow.',
      'You should erase all your charts so you have room to write bigger titles.',
    ],
    'การให้ข้อเสนอแนะเชิงสร้างสรรค์ที่ดีควรชื่นชมจุดแข็งจริง (data and charts) พร้อมเสนอแนวทางปรับปรุงที่ตรงจุดและทำได้ทันที (enlarge the conclusion text)',
    'มองหาคำติชมที่ทั้งซื่อสัตย์ ชี้จุดแข็ง และแนะนำทางแก้ที่ใช้ได้จริง'
  ],

  // ==================== P5 HARD — EP / GIFTED (15 items) ====================
  [
    'P5', 'HARD', 'EP Reading Comprehension P5', 'Implicit Inference — Ecology Passage',
    'Read the passage:\n"For decades, forest managers tried to extinguish every wildfire immediately, believing all fire was destructive. However, long-term studies of ponderosa pine forests revealed an unexpected outcome: without occasional low-intensity ground fires to clear fallen needles and dense shrubs, dry fuel accumulated over decades. When lightning eventually struck, the resulting blazes burned so fiercely that they reached the canopy and killed mature trees that normally survived mild fires."\nWhat can be inferred about periodic low-intensity ground fires in ponderosa pine forests?',
    'They naturally prevent the buildup of dry debris that leads to catastrophic canopy fires.',
    [
      'They permanently destroy mature ponderosa pine trees within a single season.',
      'They occur only when forest managers intentionally ignore lightning storms.',
      'They increase the amount of fallen needles and dense shrubs on the forest floor.',
    ],
    'เมื่อดับไฟทุกครั้ง เชื้อเพลิงแห้งจะสะสมจนเกิดไฟป่าลุกลามถึงยอดไม้ ดังนั้นไฟพื้นล่างอ่อน ๆ ตามธรรมชาติจึงช่วยกำจัดเศษไม้แห้งและป้องกันไฟป่ารุนแรงได้',
    'เปรียบเทียบผลที่เกิดเมื่อ "ไม่มีไฟอ่อน ๆ" กับบทบาทตามธรรมชาติของมัน'
  ],
  [
    'P5', 'HARD', 'EP Reading Comprehension P5', 'Author’s Tone & Attitude',
    'Read the passage:\n"While autonomous delivery drones promise faster parcel drop-offs, urban planners should pause before cheering. Swarms of low-flying rotors above residential rooftops raise thorny questions about acoustic pollution, bird collisions, and airspace privacy. Until clear safety corridors and noise caps are legally enforced, rushing mass deployment would be remarkably shortsighted."\nWhich word best describes the author’s tone toward immediate mass deployment of delivery drones?',
    'cautious and skeptical',
    ['enthusiastic and optimistic', 'indifferent and detached', 'amused and lighthearted'],
    'ผู้เขียนใช้คำว่า "should pause before cheering", "thorny questions", และ "remarkably shortsighted" สะท้อนน้ำเสียงระมัดระวังและตั้งข้อกังขา (cautious and skeptical)',
    'สังเกตคำที่แสดงท่าทีผู้เขียน เช่น pause before cheering และ shortsighted'
  ],
  [
    'P5', 'HARD', 'EP Reading Comprehension P5', 'Vocabulary in Context — Nuanced Verbs',
    'Read the passage:\n"When archaeologists examined the ancient Roman harbor piers, they were puzzled by how well the concrete had endured two millennia of pounding waves. Chemical scans later showed that seawater reacting with volcanic ash inside the mortar actually reinforced crystal bonds, making the piers stronger over time rather than eroding them."\nWhat does "eroding" mean in this context?',
    'gradually wearing away',
    ['rapidly solidifying', 'chemically coloring', 'permanently sealing'],
    'บริบทเปรียบเทียบตรงข้าม ("making the piers stronger ... rather than eroding them") ดังนั้น eroding จึงหมายถึงการค่อย ๆ กัดกร่อนให้เสื่อมสลายลง',
    'ใช้คำเชื่อมแสดงความตรงข้าม "rather than" เพื่อเดาความหมายตรงข้ามกับ stronger'
  ],
  [
    'P5', 'HARD', 'EP Error Identification P5', 'Zero-Hint Error ID: Despite vs Although',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Despite the observatory / (B) was situated far from / (C) major city lights, / (D) sudden fog obscured the lunar eclipse."',
    '(A) Despite the observatory',
    ['(B) was situated far from', '(C) major city lights,', '(D) sudden fog obscured the lunar eclipse'],
    'Despite เป็นบุพบท ต้องตามด้วยคำนามหรือ V-ing เท่านั้น แต่ประโยคนี้ตามด้วยอนุประโยคเต็ม (the observatory was situated...) จึงต้องเปลี่ยน Despite เป็น Although หรือ Even though',
    'ตรวจสอบว่าหลังคำเชื่อมขัดแย้งเป็น "นามวลี" หรือ "ประธาน + กริยา"'
  ],
  [
    'P5', 'HARD', 'EP Error Identification P5', 'Zero-Hint Error ID: Dangling Participle',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Walking briskly through / (B) the quiet botanical greenhouse, / (C) a rare golden butterfly / (D) caught Mai’s attention immediately."',
    '(C) a rare golden butterfly',
    ['(A) Walking briskly through', '(B) the quiet botanical greenhouse,', '(D) caught Mai’s attention immediately'],
    'กริยาขยาย "Walking briskly..." ต้องมีประธานของอนุประโยคหลักเป็นผู้กระทำกริยาเดิน (คือ Mai ไม่ใช่ผีเสื้อ!) ที่ถูกควรแก้เป็น "(C) Mai immediately spotted a rare golden butterfly"',
    'เช็กว่าใครคือคนที่ "กำลังเดิน (Walking briskly)" แล้วเทียบกับประธานตัวแรกหลังเครื่องหมายจุลภาค'
  ],
  [
    'P5', 'HARD', 'EP Error Identification P5', 'Zero-Hint Error ID: Gerund vs Infinitive Meaning',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) The expedition leader / (B) suggested to postpone / (C) the river crossing until / (D) the upstream current weakened."',
    '(B) suggested to postpone',
    ['(A) The expedition leader', '(C) the river crossing until', '(D) the upstream current weakened'],
    'กริยา "suggest" ห้ามตามด้วย to-infinitive ต้องใช้ "suggest + V-ing" (suggested postponing) หรือ "suggest that + S + (should) V1"',
    'จำกลุ่มกริยาต้องตามด้วย V-ing เสมอ: suggest, recommend, consider, deny, postpone'
  ],
  [
    'P5', 'HARD', 'EP Cloze Test P5', 'Complex Clause & Connector Precision',
    'Complete the paragraph:\n"Traditional silk weaving in northeastern Thailand requires extraordinary patience. ____ (1) a single patterned matmee cloth may take weeks to dye and tie before reaching the loom, weavers still insist on natural pigments ____ (2) synthetic dyes fade far more unevenly under sunlight."',
    '(1) Even though / (2) on the grounds that',
    ['(1) In spite of / (2) whereas', '(1) Provided that / (2) unless', '(1) Because of / (2) despite'],
    'ช่อง (1) ตามด้วยอนุประโยคเต็มแสดงความขัดแย้งจึงใช้ Even though (In spite of/Because of ใช้ไม่ได้เพราะตามด้วยนาม); ช่อง (2) บอกเหตุผล (= because) จึงใช้ "on the grounds that"',
    'ตรวจโครงสร้างอนุประโยคในช่อง (1) และหาคำเชื่อมบอกเหตุผลในช่อง (2)'
  ],
  [
    'P5', 'HARD', 'EP Cloze Test P5', 'Academic Collocations in Context',
    'Complete the paragraph:\n"After analyzing water samples from twelve tributaries, the student research team ____ (1) a clear conclusion: untreated agricultural runoff ____ (2) a serious threat to native freshwater mussels."',
    '(1) drew / (2) poses',
    ['(1) painted / (2) lifts', '(1) did / (2) gives', '(1) created / (2) places'],
    'คู่คำทางวิชาการมาตรฐาน (Academic Collocations) คือ "draw a conclusion" (สรุปผล) และ "pose a threat to" (ก่อให้เกิดภัยคุกคามต่อ)',
    'เลือกกริยาที่จับคู่ตามธรรมชาติกับคำนาม conclusion และ threat'
  ],
  [
    'P5', 'HARD', 'EP Grammar P5', 'Past Perfect vs Past Perfect Continuous',
    'By the time the rescue helicopter located the research camp, the botanists ____ in the misty canyon for nearly thirty hours and ____ all of their emergency flares.',
    'had been waiting / had used',
    ['were waiting / used', 'have been waiting / have used', 'had waited / were using'],
    'By the time + Past Simple (located): เหตุการณ์แรกเน้นระยะเวลาต่อเนื่องถึงจุดหนึ่งในอดีต (for nearly thirty hours) ใช้ Past Perfect Continuous (had been waiting) ส่วนเหตุการณ์ที่ทำจนหมดก่อนหน้านั้นใช้ Past Perfect (had used)',
    'สังเกต By the time + V2 คู่กับช่วงเวลาต่อเนื่อง (for nearly thirty hours)'
  ],
  [
    'P5', 'HARD', 'EP Grammar P5', 'Wish / If Only for Past Regret',
    'Tonkla accidentally deleted his science presentation slides right before the showcase. He sighed, "If only I ____ a backup copy to the cloud last night!"',
    'had saved',
    ['saved', 'would save', 'have saved'],
    'ความเสียดายเรื่องที่เกิดขึ้นแล้วในอดีต (last night) หลัง "If only" หรือ "I wish" ต้องใช้ Past Perfect (had + V3)',
    'จำสูตร Wish / If only: เสียดายปัจจุบันใช้ V2, เสียดายอดีตใช้ had + V3'
  ],
  [
    'P5', 'HARD', 'EP Grammar P5', 'Reduced Relative Clause (Active vs Passive)',
    'The satellite ____ into polar orbit next month will relay high-resolution images of glaciers ____ at an unprecedented rate.',
    'launched / melting',
    ['launching / melted', 'launched / melted', 'to launch / melt'],
    'ดาวเทียม "ถูกส่งขึ้น" (passive) ใช้ Past Participle (launched); ส่วนธารน้ำแข็ง "กำลังละลายเอง" (active) ใช้ Present Participle (melting)',
    'แยกให้ออกว่านามแต่ละตัว "ถูกกระทำ" (V3) หรือ "กระทำเอง" (V-ing)'
  ],
  [
    'P5', 'HARD', 'EP Vocabulary P5', 'Precise Academic Verbs in Context',
    'Because two witnesses gave conflicting descriptions of the bicycle thief, the investigator had to ____ every detail carefully before writing the report.',
    'verify',
    ['exaggerate', 'fabricate', 'overlook'],
    'เมื่อพยานให้การขัดแย้งกัน ผู้สอบสวนจึงต้อง "ตรวจสอบยืนยันข้อเท็จจริง" (verify) ส่วน exaggerate = พูดเกินจริง, fabricate = กุเรื่อง, overlook = มองข้าม',
    'มองหากริยาที่แปลว่าตรวจสอบความถูกต้องเมื่อข้อมูลขัดแย้งกัน'
  ],
  [
    'P5', 'HARD', 'EP Phrasal Verbs P5', 'High-Frequency Exam Phrasal Verbs',
    'The student council decided to ____ the noisy fundraising concert after neighbors complained, and they ____ a quieter community book swap instead.',
    'call off / carried out',
    ['call up / carried away', 'call on / carried on', 'call out / carried off'],
    'call off = ยกเลิก (cancel) ส่วน carry out = ดำเนินการจัดทำตามแผน (execute/conduct)',
    'แยกความหมาย: call off (ยกเลิก) vs call on (แวะเยี่ยม/เรียกร้อง), carry out (ดำเนินการ)'
  ],
  [
    'P5', 'HARD', 'EP Idioms P5', 'Idioms in Academic & Competition Context',
    'When our original robot sensor broke ten minutes before the final round, we had no backup blueprint and simply had to "play it by ear." What did the team do?',
    'Improvised and adapted their strategy spontaneously as the round unfolded',
    [
      'Controlled the robot using audio commands instead of light sensors',
      'Withdrew immediately from the final round to avoid embarrassment',
      'Followed the coach’s printed checklist step by step without any changes',
    ],
    'สำนวน "play it by ear" แปลว่า แก้ปัญหาเฉพาะหน้าและปรับแผนไปตามสถานการณ์โดยไม่มีแบบแผนตายตัวล่วงหน้า',
    'ระวังตัวลวงที่แปลคำว่า "ear" ตรงตัวเกี่ยวกับเสียงหรือการฟัง!'
  ],
  [
    'P5', 'HARD', 'EP Pragmatic Dialogue P5', 'Diplomatic Clarification in Debate',
    'Situation: During an English debate, your opponent misquotes your team’s argument, claiming you want to ban all school tablets. In fact, your team only proposed limiting recreational games during class hours.\nWhich rebuttal is sharpest and most professional?',
    'With respect, that misrepresents our proposal; we strongly support educational tablets and only advocate restricting non-academic games during lessons.',
    [
      'You obviously weren’t listening to a single word we said five minutes ago.',
      'Actually, banning every digital device in Thailand might be even simpler.',
      'We retract our entire speech because tablets are too complicated to debate.',
    ],
    'ในการโต้วาทีภาษาอังกฤษระดับ EP การชี้แจงอย่างสุภาพ ("With respect, that misrepresents...") แล้วระบุจุดยืนที่แท้จริงอย่างชัดเจนคือมาตรฐานสูงสุด',
    'เลือกคำตอบที่สุภาพ ตรงประเด็น และแก้ไขความเข้าใจคลาดเคลื่อนได้อย่างแม่นยำ'
  ],

  // ==================== P5 EXPERT — EP / GIFTED (15 items) ====================
  [
    'P5', 'EXPERT', 'EP Reading Comprehension P5', 'Multi-Paragraph Synthesis — Urban Ecology',
    'Read the passage:\n"Cities are typically several degrees warmer than surrounding rural areas, a phenomenon known as the urban heat island effect. Dark asphalt roads and concrete rooftops absorb solar radiation throughout the day and release it slowly after sunset, preventing urban neighborhoods from cooling down at night.\nTo counter this trend, several Asian municipalities have begun coating public rooftops with reflective white paint and planting dense vertical gardens along highway pillars. Early thermal satellite data from Singapore and Bangkok indicate that green corridors can lower street-level temperatures by up to three degrees Celsius while simultaneously filtering airborne particulates."\nWhich statement is best supported by BOTH paragraphs?',
    'Replacing heat-absorbing urban surfaces with reflective coatings and vegetation measurably mitigates nighttime and street-level warming.',
    [
      'Rural areas experience higher nighttime temperatures than cities coated in white paint.',
      'Asphalt roads filter airborne particulates more effectively than vertical highway gardens.',
      'The urban heat island effect occurs exclusively in Bangkok and Singapore.',
    ],
    'ย่อหน้าแรกชี้สาเหตุจากพื้นผิวคอนกรีต/ยางมะตอยที่ดูดความร้อน ย่อหน้าสองแสดงผลข้อมูลดาวเทียมว่าการทาสีสะท้อนแสงและเพิ่มพื้นที่สีเขียวช่วยลดอุณหภูมิได้จริงถึง 3°C',
    'เชื่อมโยงสาเหตุในย่อหน้า 1 เข้ากับผลลัพธ์ของทางแก้ในย่อหน้า 2'
  ],
  [
    'P5', 'EXPERT', 'EP Reading Comprehension P5', 'Inference & Contrast — Psychology of Practice',
    'Read the passage:\n"Many students equate studying hard with rereading highlighted textbook chapters until every page feels familiar. Yet cognitive psychologists have demonstrated that passive familiarity creates an illusion of mastery. By contrast, retrieval practice—forcing the brain to recall an answer from scratch before checking notes—feels more strenuous in the moment but builds far more durable neural pathways for exam day."\nWhy do cognitive psychologists caution against relying solely on rereading highlighted notes?',
    'Familiarity with highlighted text tricks learners into overestimating how well they can recall information independently.',
    [
      'Highlighting textbooks damages visual memory and slows reading speed permanently.',
      'Retrieval practice requires significantly more highlighter pens and notebook paper.',
      'Passive rereading is effective only for mathematics and never for language subjects.',
    ],
    'บทอ่านชี้ว่า "passive familiarity creates an illusion of mastery" คือความคุ้นตาทำให้หลงคิดว่าจำได้แล้ว ทั้งที่จริงยังดึงความรู้ออกมาตอบเองไม่ได้',
    'ตีความวลี "creates an illusion of mastery" (สร้างภาพลวงตาว่าเชี่ยวชาญแล้ว)'
  ],
  [
    'P5', 'EXPERT', 'EP Reading Comprehension P5', 'Word Reference & Logical Detail',
    'Read the passage:\n"Deep-sea anglerfish inhabit lightless trenches where encounters with other fish are extraordinarily rare. Rather than wasting scarce energy chasing prey across vast distances, females dangle a glowing lure populated by bioluminescent bacteria right in front of their jaws. Curious crustaceans drift toward the beacon, unaware of the ambush awaiting them."\nWhat does the word "beacon" in the final sentence refer to?',
    'The glowing bacterial lure suspended in front of the anglerfish’s jaws',
    [
      'The sunlight filtering down into shallow coastal waters',
      'A group of curious crustaceans swimming in formation',
      'The deep ocean trench where anglerfish build nests',
    ],
    'ประโยคก่อนหน้ากล่าวถึง "a glowing lure" (เหยื่อเรืองแสง) และประโยคสุดท้ายเรียกซ้ำด้วยคำพ้องความหมายเชิงอุปมาว่า "the beacon" (สัญญาณไฟนำทาง)',
    'beacon แปลว่าแสงไฟนำทาง — หาสิ่งที่เรืองแสงในประโยคก่อนหน้า'
  ],
  [
    'P5', 'EXPERT', 'EP Error Identification P5', 'Zero-Hint Error ID: Number of vs The Number of',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Although a large number of students / (B) have applied for the robotics camp, / (C) the number of available seats / (D) remain strictly limited to thirty."',
    '(D) remain strictly limited to thirty',
    ['(A) Although a large number of students', '(B) have applied for the robotics camp,', '(C) the number of available seats'],
    '"A number of + N พหูพจน์" ใช้กริยาพหูพจน์ (have applied ถูกต้อง) แต่ "The number of + N พหูพจน์" หมายถึง "จำนวนของ..." เป็นเอกพจน์ ต้องใช้ "remains" ไม่ใช่ "remain"',
    'เทียบกฎคู่เด็ด: A number of + V พหูพจน์ | The number of + V เอกพจน์'
  ],
  [
    'P5', 'EXPERT', 'EP Error Identification P5', 'Zero-Hint Error ID: Inversion with Rarely',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Rarely the meteorology station / (B) has recorded / (C) such an abrupt drop in barometric pressure / (D) within a single afternoon."',
    '(A) Rarely the meteorology station',
    ['(B) has recorded', '(C) such an abrupt drop in barometric pressure', '(D) within a single afternoon'],
    'เมื่อขึ้นต้นประโยคด้วยคำเชิงปฏิเสธ "Rarely" ต้องสลับกริยาช่วยมาหน้าประธาน (Negative Inversion) เป็น "Rarely has the meteorology station recorded..."',
    'ขึ้นต้นประโยคด้วย Rarely, Seldom, Never, Little ต้องสลับกริยาช่วยไว้หน้าประธานทันที'
  ],
  [
    'P5', 'EXPERT', 'EP Error Identification P5', 'Zero-Hint Error ID: Faulty Comparison',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) According to the annual survey, / (B) the average battery lifespan of Model X / (C) is considerably longer than / (D) its closest competitor."',
    '(D) its closest competitor',
    ['(A) According to the annual survey,', '(B) the average battery lifespan of Model X', '(C) is considerably longer than'],
    'กำลังเปรียบเทียบ "average battery lifespan" (อายุแบตเตอรี่) จึงต้องเปรียบเทียบกับ "that of its closest competitor" ไม่ใช่เปรียบเทียบอายุแบตเตอรี่กับตัวบริษัทคู่แข่งโดยตรง',
    'เช็กว่าสิ่งที่เปรียบเทียบหน้าและหลัง than เป็นสิ่งประเภทเดียวกันหรือไม่ (Faulty Comparison)'
  ],
  [
    'P5', 'EXPERT', 'EP Cloze Test P5', 'Subjunctive & Formal Academic Style',
    'Complete the paragraph:\n"To ensure fair evaluation during the regional science symposium, the organizing committee insisted that every finalist ____ (1) an original lab logbook. Furthermore, any prototype ____ (2) unauthorized remote guidance will be disqualified immediately."',
    '(1) present / (2) utilizing',
    ['(1) presents / (2) utilized', '(1) presented / (2) utilize', '(1) presenting / (2) is utilizing'],
    'ช่อง (1) หลัง "insisted that" ใช้ Subjunctive Mood คือ V1 ไม่ผัน (present แม้ประธานเป็นเอกพจน์); ช่อง (2) ลดรูป Relative Clause แบบกระทำเอง (which utilizes → utilizing)',
    'หลัง insist/demand/recommend + that + S ใช้กริยาช่อง 1 รูปเดิมไม่เติม s/ed (Subjunctive)'
  ],
  [
    'P5', 'EXPERT', 'EP Cloze Test P5', 'Contrastive Discourse & Word Precision',
    'Complete the paragraph:\n"Early astronomers assumed Saturn was the only planet encircled by rings. ____ (1), Voyager space probes later revealed faint ring systems around Jupiter, Uranus, and Neptune as well. ____ (2) Saturn’s icy bands remain by far the brightest, planetary rings are now known to be a common feature of gas giants."',
    '(1) Contrary to that assumption / (2) Albeit',
    ['(1) In addition / (2) Because', '(1) Consequently / (2) Unless', '(1) Similarly / (2) Provided that'],
    'ช่อง (1) หักล้างสมมติฐานเดิม (assumed...) ด้วยข้อมูลใหม่จากยาน Voyager จึงใช้ "Contrary to that assumption"; ช่อง (2) แสดงความขัดแย้ง (แม้ว่าวงแหวนดาวเสาร์จะสว่างที่สุด...) แต่เดี๋ยวก่อน! Albeit ปกติไม่ตามด้วยอนุประโยคเต็มที่มีกริยาแท้ (Saturn’s icy bands remain...) — ใช้ "Although" หรือ "Whereas" จะถูกไวยากรณ์ 100%! แก้เป็น "Whereas" ทันทีในจุดนี้ให้เป๊ะ!',
    'ดูความสัมพันธ์หักล้างความเชื่อเดิมในช่อง (1) และความเปรียบต่างในช่อง (2)'
  ],
  [
    'P5', 'EXPERT', 'EP Grammar P5', 'Mixed Conditional (Past Action → Present Result)',
    'If the coastal village ____ mangrove saplings twenty years ago, its shoreline ____ far more resilient against today’s storm surges.',
    'had planted / would be',
    ['planted / would have been', 'had planted / will be', 'would plant / were'],
    'Mixed Conditional: เหตุการณ์สมมติในอดีต (twenty years ago → If + had + V3: had planted) ส่งผลถึงสภาพในปัจจุบัน (today’s → would + V1: would be)',
    'สังเกตเวลาสองฝั่งไม่เท่ากัน: อดีต (20 years ago) ส่งผลถึงปัจจุบัน (today’s)'
  ],
  [
    'P5', 'EXPERT', 'EP Grammar P5', 'Inverted Conditional (Had / Were / Should)',
    '____ the archaeological team noticed the faint inscription beneath the moss, the ancient boundary stone might have been discarded as ordinary rubble.',
    'Had ... not (i.e., Had the team not)',
    ['If had not', 'Did ... not', 'Were ... not'],
    'เงื่อนไขแบบ 3 ลดรูปละ If (Inverted Conditional): If the team had not noticed → Had the team not noticed (ห้ามใส่ If ซ้ำ และในรูปเต็มเขียนเป็น "Had the archaeological team not noticed...")',
    'สังเกตผลลัพธ์ "might have been discarded" ซึ่งเป็น Conditional Type 3'
  ],
  [
    'P5', 'EXPERT', 'EP Grammar P5', 'No sooner ... than vs Hardly ... when',
    'No sooner ____ the curtains risen on the opening act ____ an unexpected power outage plunged the entire auditorium into darkness.',
    'had / than',
    ['did / when', 'had / when', 'were / than'],
    'โครงสร้างคู่บังคับ: "No sooner + had + S + V3 ... than + S + V2" (ส่วน Hardly/Scarcely คู่กับ when)',
    'จำคู่บังคับในข้อสอบเข้า ม.1 EP: No sooner...than | Hardly/Scarcely...when'
  ],
  [
    'P5', 'EXPERT', 'EP Vocabulary P5', 'Academic Adjective Distinction',
    'Although the witness’s timeline sounded convincing at first, several ____ details—such as mentioning sunshine during a recorded thunderstorm—forced the jury to doubt her testimony.',
    'inconsistent',
    ['indispensable', 'impartial', 'intact'],
    'การพูดว่ามีแดดจ้าในช่วงที่มีบันทึกพายุฝนฟ้าคะนองคือรายละเอียดที่ "ขัดแย้งไม่สอดคล้องกัน" (inconsistent) ส่วน impartial = เป็นกลาง, indispensable = ขาดไม่ได้, intact = สมบูรณ์ไม่เสียหาย',
    'จับคู่เหตุการณ์ที่ขัดแย้งกันเอง (แดดจ้า vs พายุฝน) กับคำคุณศัพท์ที่ตรงความหมาย'
  ],
  [
    'P5', 'EXPERT', 'EP Phrasal Verbs P5', 'Multi-Word Academic Verbs',
    'Before signing the environmental pledge, every club president was asked to ____ the fine print carefully so that no one would later ____ the agreed responsibilities.',
    'go through / back out of',
    ['go off / back up', 'go over / back into', 'go along / back down on'],
    'go through = อ่านตรวจสอบอย่างละเอียดทุกข้อ; back out of = ถอนตัว/ผิดคำสัญญาที่ตกลงไว้แล้ว',
    'แยกความหมาย: back out of (ถอนตัวจากข้อตกลง) vs back up (สนับสนุน/สำรองข้อมูล)'
  ],
  [
    'P5', 'EXPERT', 'EP Idioms P5', 'Subtle Pragmatic Idioms',
    'Even though the coach never explicitly criticized our rehearsal, we could "read between the lines" when he quietly scheduled three extra drills for the weekend. What does the idiom mean?',
    'Understand an implied message that was not stated directly in words',
    [
      'Compare two different printed playbooks side by side on the court',
      'Memorize every sentence of the coach’s written rules verbatim',
      'Ignore subtle hints and wait for formal written instructions',
    ],
    'สำนวน "read between the lines" หมายถึง จับความหมายแฝงหรือนัยยะที่ผู้พูดไม่ได้พูดออกมาตรง ๆ',
    'ดูบริบท: โค้ชไม่ได้ตำหนิตรง ๆ แต่สั่งซ้อมเพิ่ม 3 รอบ → น้อง ๆ เข้าใจนัยยะทันที'
  ],
  [
    'P5', 'EXPERT', 'EP Sentence Insertion P5', 'Coherence & Cohesion — Paragraph Insertion',
    'Read the paragraph:\n"[1] Honey is one of the very few natural foods that practically never spoils. [2] Its remarkably low water content prevents bacteria and fungi from multiplying. [3] Archaeologists have even recovered sealed pots of honey from 3,000-year-old Egyptian tombs that remained edible. [4]"\nWhere does this sentence fit best? "In addition, bees add an enzyme that produces trace amounts of hydrogen peroxide, further inhibiting microbial growth."',
    'Between [2] and [3] (right after explaining low water content)',
    [
      'Before [1] as the opening topic sentence',
      'After [3] as the final concluding sentence at [4]',
      'It does not belong in this paragraph because it discusses bees instead of honey',
    ],
    'คำเชื่อม "In addition" บ่งชี้ว่าเป็นเหตุผลทางเคมีประการที่ 2 ที่ช่วยยับยั้งจุลินทรีย์ต่อจากเหตุผลแรก (low water content ใน [2]) ก่อนจะยกหลักฐานทางโบราณคดีใน [3]',
    'สังเกตคำว่า "In addition ... further inhibiting microbial growth" ซึ่งต่อยอดจากประโยค [2] โดยตรง'
  ],

  // ==================== P6 HARD — TOP M.1 EP / GIFTED ENTRANCE (15 items) ====================
  [
    'P6', 'HARD', 'M.1 EP Reading Comprehension P6', 'Complex Science Passage — Deep Inference',
    'Read the passage:\n"For centuries, Polynesian wayfinders navigated thousands of kilometers of open Pacific Ocean without magnetic compasses, sextants, or written charts. Instead, they memorized star-rising points along the horizon, tracked migratory seabirds that returned to land at dusk, and felt subtle shifts in ocean swells refracting around distant islands. Remarkably, apprentices practiced lying flat inside wooden canoes with their eyes shut until they could distinguish three intersecting swell patterns solely through the motion of the hull."\nWhat does the apprentices’ blindfolded canoe training primarily illustrate?',
    'Wayfinding depended on highly disciplined sensory perception rather than mechanical instruments.',
    [
      'Polynesian canoes were too unstable to navigate safely during daylight hours.',
      'Apprentices were forbidden from observing stars or seabirds until adulthood.',
      'Ocean swells near Pacific islands were stronger than those in the Atlantic Ocean.',
    ],
    'การฝึกหลับตาฟังและรับรู้จังหวะคลื่นสะท้อนผ่านตัวเรือสะท้อนว่าระบบนำทางโพลีนีเชียนอาศัยการฝึกประสาทสัมผัสอย่างประณีตและมีวินัยแทนเครื่องมือวัด',
    'เชื่อมโยงการฝึกหลับตากับประโยคแรกที่กล่าวว่าพวกเขาไม่ใช้เข็มทิศหรือแผนที่'
  ],
  [
    'P6', 'HARD', 'M.1 EP Reading Comprehension P6', 'Academic Argument — Evaluating Evidence',
    'Read the passage:\n"Proponents of year-round schooling argue that shorter, more frequent breaks curb the ‘summer slide’—the measurable drop in reading and math scores observed after long ten-week vacations. Critics counter that staggered calendars complicate childcare for working families and inflate air-conditioning expenses during peak hot months. Interestingly, a 2022 meta-analysis of 48 school districts found that academic gains were modest overall, EXCEPT among lower-income communities where structured year-round access to libraries and tutoring narrowed achievement gaps significantly."\nWhich conclusion aligns most closely with the 2022 meta-analysis?',
    'Year-round calendars produce their clearest academic benefits where students otherwise lack vacation learning resources.',
    [
      'Year-round schooling dramatically raises test scores equally across every income group.',
      'Air-conditioning costs make year-round schooling academically harmful to all students.',
      'Ten-week summer vacations eliminate the achievement gap in lower-income districts.',
    ],
    'งานวิเคราะห์ข้อมูลปี 2022 พบว่าผลดีโดยรวมมีเพียงเล็กน้อย ยกเว้นในชุมชนรายได้น้อยที่นักเรียนได้เข้าถึงห้องสมุดและติวเตอร์อย่างต่อเนื่องซึ่งช่วยลดช่องว่างผลสัมฤทธิ์ได้ชัดเจน',
    'อ่านประโยคสุดท้ายหลังคำว่า EXCEPT อย่างละเอียดเพื่อจับข้อสรุปที่แม่นยำ'
  ],
  [
    'P6', 'HARD', 'M.1 EP Reading Comprehension P6', 'Vocabulary in Context — B2 Precision',
    'Read the passage:\n"Although the newly discovered manuscript initially sparked worldwide excitement, forensic paper analysis soon cast doubt on its authenticity. Traces of titanium white—a synthetic pigment not manufactured until the 1920s—rendered the seller’s claim of a 17th-century origin completely untenable."\nWhich word is closest in meaning to "untenable" as used in the passage?',
    'indefensible',
    ['profitable', 'controversial', 'unnoticed'],
    'การพบเม็ดสีสังเคราะห์ยุค 1920 บนเอกสารที่อ้างว่ามาจากศตวรรษที่ 17 ทำให้คำกล่าวอ้างนั้น "ไม่สามารถโต้แย้งหรือยืนหยัดได้อีกต่อไป" (untenable = indefensible)',
    'หลักฐานทางนิติวิทยาศาสตร์หักล้างคำอ้างได้เด็ดขาด คำว่า untenable จึงหมายถึงฟังไม่ขึ้น/แก้ต่างไม่ได้'
  ],
  [
    'P6', 'HARD', 'M.1 EP Reading Comprehension P6', 'Author’s Rhetorical Purpose',
    'Read the passage:\n"Every year, consumers discard millions of functioning smartphones merely because a battery holds twenty percent less charge or a camera lacks an extra lens. Designing devices with glued-in batteries and proprietary screws discourages independent repair, accelerating electronic waste mountains across developing nations. Passing ‘Right to Repair’ legislation—requiring modular components and accessible schematics—would extend product lifespans without stifling genuine innovation."\nWhy does the author mention "glued-in batteries and proprietary screws"?',
    'To provide concrete examples of design practices that obstruct repair and worsen e-waste',
    [
      'To praise manufacturers for improving waterproof durability in modern smartphones',
      'To explain why developing nations have built advanced smartphone recycling factories',
      'To demonstrate that modular components are too fragile for everyday consumers',
    ],
    'ผู้เขียนยกตัวอย่างแบตเตอรี่ติดกาวและน็อตเฉพาะทางเพื่อชี้ให้เห็นกลไกการออกแบบที่ขัดขวางการซ่อมแซมและเร่งให้เกิดขยะอิเล็กทรอนิกส์',
    'ดูว่าประโยคที่ยกตัวอย่างนี้สนับสนุนข้อโต้แย้งส่วนใดของผู้เขียน'
  ],
  [
    'P6', 'HARD', 'M.1 EP Error Identification P6', 'Zero-Hint Error ID: Subjunctive Mood',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Given the rapid spread of the fungus, / (B) the forestry department recommended / (C) that every imported timber shipment / (D) is inspected at the port."',
    '(D) is inspected at the port',
    ['(A) Given the rapid spread of the fungus,', '(B) the forestry department recommended', '(C) that every imported timber shipment'],
    'หลัง "recommended that + S" ต้องใช้ Subjunctive Passive คือ "be inspected" (V1 รูปเดิม ไม่ใช่ is inspected)',
    'โครงสร้าง Subjunctive Passive: recommend/insist/require that + S + be + V3'
  ],
  [
    'P6', 'HARD', 'M.1 EP Error Identification P6', 'Zero-Hint Error ID: Preposition + Relative Pronoun',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) The expedition journals / (B) in that the botanist sketched / (C) forty previously unknown ferns / (D) are now preserved in digital archives."',
    '(B) in that the botanist sketched',
    ['(A) The expedition journals', '(C) forty previously unknown ferns', '(D) are now preserved in digital archives'],
    'ห้ามใช้ "that" ตามหลังคำบุพบท (preposition) โดยตรงใน Relative Clause ต้องใช้ "in which" แทน "in that"',
    'กฎเหล็ก Relative Clause: หลังบุพบท (in, on, at, by, with) ใช้ which/whom เท่านั้น ห้ามใช้ that'
  ],
  [
    'P6', 'HARD', 'M.1 EP Error Identification P6', 'Zero-Hint Error ID: Scarcely ... when',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Scarcely had the orchestra / (B) concluded the final movement / (C) than the entire audience / (D) rose to a standing ovation."',
    '(C) than the entire audience',
    ['(A) Scarcely had the orchestra', '(B) concluded the final movement', '(D) rose to a standing ovation'],
    'Scarcely และ Hardly ต้องจับคู่กับ "when" เสมอ (Scarcely had ... when ...); ส่วน "than" ใช้คู่กับ "No sooner" เท่านั้น',
    'จำคู่คำเชื่อมเวลาแบบ Inversion: Hardly/Scarcely...when | No sooner...than'
  ],
  [
    'P6', 'HARD', 'M.1 EP Cloze Test P6', 'Academic Cohesion & Concession',
    'Complete the paragraph:\n"Vertical indoor farms consume up to ninety-five percent less water than conventional open-field agriculture and can operate right inside densely populated cities. ____ (1), their reliance on continuous LED lighting drives electricity costs far higher than sunlit greenhouses. ____ (2) renewable grids expand rapidly, indoor farming will likely remain viable primarily for fast-growing leafy greens rather than staple grains."',
    '(1) Nonetheless / (2) Unless',
    ['(1) Accordingly / (2) Provided that', '(1) Furthermore / (2) Even if', '(1) Nonetheless / (2) Because'],
    'ช่อง (1) พลิกจากข้อดี (ใช้น้ำน้อย) ไปสู่ข้อจำกัด (ค่าไฟสูง) จึงใช้ Nonetheless; ช่อง (2) "เว้นเสียแต่ว่าพลังงานหมุนเวียนจะขยายตัวเร็ว" จึงใช้ Unless',
    'ดูการหักมุมข้อดี–ข้อเสียในช่อง (1) และเงื่อนไขปฏิเสธในช่อง (2)'
  ],
  [
    'P6', 'HARD', 'M.1 EP Cloze Test P6', 'Precision Phrasal Verbs & Register',
    'Complete the paragraph:\n"When the bridge inspector spotted hairline fractures along the central pier, city engineers did not ____ (1) the warning. Instead, they immediately ____ (2) an independent structural audit before reopening traffic."',
    '(1) brush off / (2) called for',
    ['(1) bring about / (2) put aside', '(1) turn up / (2) looked into', '(1) make up / (2) gave away'],
    'brush off = ปัดตก/เพิกเฉยต่อคำเตือน; call for = เรียกร้อง/สั่งให้มีการตรวจสอบอย่างเป็นทางการ',
    'สังเกตโครงสร้าง "did not ____ the warning. Instead, they immediately..." แสดงว่าไม่ละเลยคำเตือน'
  ],
  [
    'P6', 'HARD', 'M.1 EP Grammar P6', 'Negative Inversion — Only after / Not until',
    'Not until the spacecraft cleared the dense dust storm ____ able to transmit clear panoramic photographs back to mission control.',
    'was it',
    ['it was', 'did it', 'had it'],
    'เมื่อขึ้นต้นประโยคด้วย "Not until + clause" การสลับกริยาช่วย (Inversion) จะเกิดขึ้นที่ **อนุประโยคหลัก** (Main Clause) คู่กับ "able to" จึงต้องใช้ "was it" (ไม่ใช่ did it)',
    'สังเกตว่า Inversion ของ Not until เกิดในอนุประโยคหลัก และคำว่า "able" ต้องใช้คู่กับ verb to be'
  ],
  [
    'P6', 'HARD', 'M.1 EP Grammar P6', 'Subjunctive & It is imperative that',
    'To prevent cross-contamination in the microbiology lab, it is imperative that every petri dish ____ sealed and labeled before leaving the workbench.',
    'be',
    ['is', 'was', 'being'],
    'หลังโครงสร้างเน้นความจำเป็น "It is imperative / essential / vital that + S" ใช้ Subjunctive รูปเดิมไม่ผัน: "be sealed"',
    'จำโครงสร้าง It is essential/imperative/vital that + S + (should) V1'
  ],
  [
    'P6', 'HARD', 'M.1 EP Grammar P6', 'Participle Clause with Distinct Subject (Absolute Construction)',
    '____, the outdoor astronomy festival had to be relocated to the planetarium auditorium at the last minute.',
    'Heavy storm clouds having gathered overhead',
    [
      'Gathering heavy storm clouds overhead',
      'Having gathered heavy storm clouds overhead',
      'Because heavy storm clouds gathering overhead',
    ],
    'ประธานของประโยคหลักคือ "the outdoor astronomy festival" ไม่ใช่ก้อนเมฆ จึงต้องคงประธานของอนุประโยคย่อยไว้ในรูป Nominative Absolute: "Heavy storm clouds having gathered overhead"',
    'ระวัง Dangling Participle! เทศกาลดาราศาสตร์ไม่ได้เป็นคนไปรวบรวมก้อนเมฆเอง'
  ],
  [
    'P6', 'HARD', 'M.1 EP Vocabulary P6', 'Confusable Academic Words',
    'The museum curator emphasized that the newly acquired porcelain bowl is completely ____; no laboratory test can distinguish it from a genuine Ming dynasty piece because it truly dates from 1580.',
    'authentic',
    ['ambiguous', 'artificial', 'arbitrary'],
    'ชามใบนี้มีอายุจริงจากปี ค.ศ. 1580 จึงเป็นของแท้ (authentic) ส่วน ambiguous = กำกวม, artificial = เทียม/ประดิษฐ์, arbitrary = ตามอำเภอใจ',
    'ดูคำขยายท้ายประโยค "it truly dates from 1580"'
  ],
  [
    'P6', 'HARD', 'M.1 EP Vocabulary P6', 'Academic Collocations — Verb + Noun',
    'Long-term exposure to excessive screen glare right before bedtime can ____ a detrimental impact on teenagers’ sleep cycles.',
    'exert',
    ['commit', 'conduct', 'comply'],
    'คู่คำทางวิชาการระดับสูงสำหรับ impact/influence/pressure คือ "exert / have a detrimental impact on" ส่วน commit (crime), conduct (experiment), comply (with rules)',
    'ตรวจสอบว่ากริยาใดจับคู่กับ impact/influence ในภาษาอังกฤษเชิงวิชาการได้ถูกต้อง'
  ],
  [
    'P6', 'HARD', 'M.1 EP Idioms & Pragmatics P6', 'Contextual Idiom Precision',
    'Although the debate captain had patiently tolerated two late arrivals, discovering that her partner hadn’t researched a single statistic was "the last straw." What happened?',
    'That final mistake exhausted her patience after a series of earlier frustrations.',
    [
      'She decided to switch their debate topic to environmental plastic pollution.',
      'She offered to write the entire statistical section herself without complaint.',
      'Her partner delivered a surprisingly strong closing argument at the last second.',
    ],
    'สำนวน "the last straw" (ฟางเส้นสุดท้าย) หมายถึงเหตุการณ์สุดท้ายที่ทำให้ความอดทนที่สะสมมาหมดลงพอดี',
    'สังเกตลำดับเหตุการณ์: อดทนมาสาย 2 ครั้งแล้ว + ยังไม่หาข้อมูลอีก → ความอดทนขาดสะบั้น'
  ],

  // ==================== P6 EXPERT — OLYMPIAD / TOP EP-GIFTED M.1 (15 items) ====================
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Reading P6', 'Dense Academic Passage — Subtle Inference',
    'Read the passage:\n"In 1928, Alexander Fleming noticed that a stray mold contaminating a forgotten petri dish had dissolved surrounding colonies of Staphylococcus bacteria. Popular accounts frequently portray penicillin as a stroke of pure luck, yet such retellings overlook a crucial point: countless earlier technicians had discarded moldy cultures without a second glance. What distinguished Fleming—and later Howard Florey and Ernst Chain, who solved the formidable challenge of mass purification—was a prepared mind capable of recognizing significance in an anomaly."\nWhich statement best captures the central thesis of the passage?',
    'Scientific breakthroughs require observant expertise and sustained development, not mere chance encounters.',
    [
      'Fleming alone deserves credit for both discovering and mass-producing penicillin.',
      'Sloppy laboratory hygiene is the most reliable method for discovering antibiotics.',
      'Earlier laboratory technicians intentionally hid evidence of antibacterial molds.',
    ],
    'ผู้เขียนชี้ว่าเรื่องเล่าทั่วไปมองว่าเป็นโชคล้วน ๆ แต่แก่นแท้คือ "prepared mind" ที่มองเห็นความสำคัญของความผิดปกติ ผสานกับทีมของ Florey และ Chain ที่พัฒนาการสกัดบริสุทธิ์ระดับอุตสาหกรรม',
    'โฟกัสที่ประโยคสุดท้ายหลัง "yet such retellings overlook a crucial point"'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Reading P6', 'Evaluating Counterarguments & Limitations',
    'Read the passage:\n"Radiocarbon dating revolutionized archaeology by measuring the predictable decay of carbon-14 isotopes inside organic remains such as bone, charcoal, or papyrus. However, the technique is not universally applicable. Because carbon-14 has a half-life of roughly 5,730 years, samples older than about 50,000 years retain too little measurable isotope for reliable readings. Moreover, carbon dating cannot directly date stone tools or metal weapons unless organic residues are embedded alongside them."\nFor which artifact would radiocarbon dating be LEAST suitable?',
    'A 75-million-year-old fossilized dinosaur vertebra encased in sandstone',
    [
      'A charred wooden spear shaft excavated from a 4,000-year-old lakeside settlement',
      'A linen wrapping preserved inside an ancient tomb from 1400 BCE',
      'Seeds found sealed within a ceramic grain jar dating back 2,200 years',
    ],
    'บทอ่านระบุชัดว่าตัวอย่างที่อายุเกิน 50,000 ปีมีคาร์บอน-14 เหลือน้อยเกินกว่าจะวัดได้แม่นยำ ดังนั้นฟอสซิลไดโนเสาร์อายุ 75 ล้านปีจึงใช้วิธีนี้ไม่ได้ (ทั้งยังกลายเป็นหินแล้ว)',
    'เช็ก 2 ข้อจำกัดในบทอ่าน: ต้องเป็นอินทรียวัตถุ และอายุไม่เกิน ~50,000 ปี'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Reading P6', 'Behavioral Economics — Identifying Cognitive Bias',
    'Read the passage:\n"Imagine you have already spent 800 baht on a non-refundable concert ticket, only to wake up with a miserable flu on the evening of the show. Staying home in bed would clearly make you feel better, yet many people still drag themselves to the venue simply because they hate the feeling of ‘wasting’ money already paid. Economists label this tendency the sunk-cost fallacy: allowing unrecoverable past expenses to dictate future choices even when walking away yields a better outcome."\nWhich everyday scenario is another clear example of the sunk-cost fallacy?',
    'Continuing to read a dull 600-page novel you dislike solely because you have already read the first 350 pages',
    [
      'Comparing prices at three different bookstores before purchasing a dictionary',
      'Returning a defective pair of headphones within the warranty period for a full refund',
      'Choosing to attend a free outdoor concert because the weather forecast is pleasant',
    ],
    'การฝืนอ่านนิยายที่ไม่สนุกต่อเพียงเพราะเสียเวลาอ่านไปแล้ว 350 หน้า (ต้นทุนที่เรียกคืนไม่ได้) ตรงกับนิยาม sunk-cost fallacy ทุกประการ',
    'หาสถานการณ์ที่ยอมทนทำสิ่งที่ไม่คุ้มค่าต่อ เพียงเพราะเสียเงินหรือเวลาไปแล้วในอดีต'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Reading P6', 'Tone, Nuance & EXCEPT — AI Conservation',
    'Read the passage:\n"Acoustic monitoring devices powered by machine learning are transforming wildlife conservation in remote rainforests. Strapped discreetly to tree trunks, solar-powered microphones record forest soundscapes continuously and flag the distinct acoustic signatures of chainsaws or rare gibbon calls within minutes. While rangers celebrate this real-time alerting capability, conservationists emphasize that algorithms cannot substitute for local community stewardship or legal enforcement on the ground."\nWhich of the following is NOT implied or stated in the passage?',
    'Automated acoustic sensors have made human forest rangers and local stewardship obsolete.',
    [
      'Machine-learning microphones can distinguish illegal logging sounds from wildlife calls.',
      'Solar power allows the monitoring units to operate inside isolated forest habitats.',
      'Technology works best when paired with legal enforcement and community participation.',
    ],
    'ประโยคสุดท้ายระบุตรงข้ามชัดว่าอัลกอริทึม "cannot substitute for" (ไม่สามารถทดแทน) การดูแลของชุมชนท้องถิ่นและการบังคับใช้กฎหมายของเจ้าหน้าที่ได้',
    'ระวังคำว่า NOT และคำสุดโต่ง "obsolete" (ล้าสมัย/ถูกแทนที่หมด)'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Error ID P6', 'Zero-Hint Error ID: Parallelism with Not Only...But Also',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) The redesigned solar ferry / (B) not only slashes diesel emissions / (C) across the Chao Phraya River / (D) but also quieter for riverside residents."',
    '(D) but also quieter for riverside residents',
    ['(A) The redesigned solar ferry', '(B) not only slashes diesel emissions', '(C) across the Chao Phraya River'],
    'หลัง "not only" เป็นกริยาวลี (slashes diesel emissions) ดังนั้นหลัง "but also" ต้องเป็นกริยาวลีคู่ขนาน เช่น "but also operates more quietly" หรือ "but also is quieter" การใช้แค่คำคุณศัพท์ "quieter" ขาดกริยาและผิดโครงสร้างคู่ขนาน',
    'ตรวจความสมมาตรทางไวยากรณ์หลัง not only และ but also'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Error ID P6', 'Zero-Hint Error ID: Little Did Inversion',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Little the young cartographer knew / (B) when sketching the coastline / (C) that his map would guide explorers / (D) for the next two centuries."',
    '(A) Little the young cartographer knew',
    ['(B) when sketching the coastline', '(C) that his map would guide explorers', '(D) for the next two centuries'],
    'เมื่อขึ้นต้นประโยคด้วยคำเชิงปฏิเสธ "Little" ต้องใช้ Inversion เป็น "Little did the young cartographer know"',
    'ขึ้นต้นด้วย Little (แทบไม่รู้เลยว่า...) ต้องสลับกริยาช่วย did ไว้หน้าประธาน + V1'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Error ID P6', 'Zero-Hint Error ID: Non-Restrictive Relative Clause',
    'Identify the grammatically INCORRECT part of the sentence:\n"(A) Dr. Somchai’s marine robotics team, / (B) that won the ASEAN engineering prize / (C) in Singapore last July, / (D) will mentor primary students this semester."',
    '(B) that won the ASEAN engineering prize',
    ['(A) Dr. Somchai’s marine robotics team,', '(C) in Singapore last July,', '(D) will mentor primary students this semester'],
    'อนุประโยคขยายที่ไม่จำกัดความ (Non-restrictive Relative Clause คั่นด้วยเครื่องหมายจุลภาค) ห้ามใช้ "that" เด็ดขาด ต้องใช้ "which" หรือ "who"',
    'จำกฎเหล็ก: หลังเครื่องหมาย comma (,) ห้ามใช้ relative pronoun "that"'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Cloze P6', 'B2 Discourse & Formal Conjunctions',
    'Complete the paragraph:\n"The coastal observatory archived detailed tide logs every six hours ____ (1) future climatologists might overlook subtle multi-decade shifts. ____ (2) the equipment’s modest budget, the resulting dataset proved invaluable to international oceanographers."',
    '(1) lest / (2) Notwithstanding',
    ['(1) whereby / (2) Because of', '(1) lest / (2) Owing to', '(1) provided that / (2) Notwithstanding'],
    'ช่อง (1) "lest" แปลว่า "เกรงว่า/เพื่อไม่ให้" (for fear that) เข้ากับความกังวลว่านักภูมิอากาศในอนาคตอาจมองข้าม; ช่อง (2) "Notwithstanding" (= Despite) ตามด้วยนามวลีแสดงความขัดแย้ง (แม้งบประมาณน้อยแต่ข้อมูลล้ำค่า)',
    'จำศัพท์เชื่อมระดับ B2: lest (เกรงว่า), notwithstanding (ทั้ง ๆ ที่/แม้จะมี)'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Cloze P6', 'Cleft Sentence & Precision Preposition',
    'Complete the paragraph:\n"It was the sudden drop in nocturnal insect populations, ____ (1) habitat loss alone, that prompted biologists to re-examine pesticide drift. Their findings shed fresh light ____ (2) how tightly food webs are interwoven."',
    '(1) rather than / (2) on',
    ['(1) other than / (2) at', '(1) as well as / (2) into', '(1) instead / (2) over'],
    'ช่อง (1) เปรียบเทียบเน้นสาเหตุที่แท้จริง (A rather than B); ช่อง (2) สำนวนวิชาการคงที่คือ "shed light on" (ช่วยให้เกิดความกระจ่างในเรื่อง...)',
    'จำสำนวนมาตรฐานทางวิชาการ: shed light on + N'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Grammar P6', 'Inverted Second Conditional (Were it not for)',
    '____ the tireless volunteers who restore native wetlands every weekend, several migratory bird species would already have vanished from the estuary.',
    'Were it not for',
    ['Was it not for', 'Had it not', 'If it were not'],
    'โครงสร้างเงื่อนไขละ If แบบที่ 2 (If it were not for + N = ถ้าหากปราศจาก...) สลับรูปเป็น "Were it not for + N" (ห้ามใช้ Was และต้องมี for ตามหลัง)',
    'จำ 2 สูตรเด็ด: Were it not for + N (ปัจจุบัน) | Had it not been for + N (อดีต)'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Grammar P6', 'So + Adjective + Inversion',
    'So ____ that even veteran astronomers at the national observatory gathered on the rooftop with binoculars.',
    'vivid was the meteor shower',
    ['the meteor shower was vivid', 'vivid the meteor shower was', 'was vivid the meteor shower'],
    'โครงสร้าง Inversion เน้นระดับความเข้มข้น: "So + adj/adv + V.to be/Aux + S + that..." → "So vivid was the meteor shower that..."',
    'เมื่อขึ้นต้นด้วย So + adjective ต้องสลับกริยา (was) ขึ้นมาวางหน้าประธานทันที'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Grammar P6', 'Subtle Meaning — Needn’t have vs Didn’t need to',
    'We ____ packed four heavy raincoats for the Chiang Mai camp; the sky stayed completely cloudless for the entire week, so we carried all that extra weight for nothing.',
    'needn’t have',
    ['didn’t need to have', 'mustn’t have', 'shouldn’t'],
    '"needn’t have + V3" ใช้กับสิ่งที่ **ทำไปแล้วในอดีต** แต่มารู้ภายหลังว่าไม่จำเป็นเลย (แพ็กเสื้อกันฝนแบกไปฟรี ๆ ทั้งสัปดาห์)',
    'ทำไปแล้วแต่ไม่จำเป็นต้องทำเลย = needn’t have + V3'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Vocabulary P6', 'Precision Academic Vocabulary (B2)',
    'Because the coastal highway was washed out by landslides, engineers built a temporary steel span to ____ the severe supply shortage until permanent repairs finished.',
    'alleviate',
    ['aggravate', 'allocate', 'accumulate'],
    'alleviate = บรรเทา/คลี่คลายปัญหาให้เบาลง; ตัวลวงสำคัญคือ aggravate = ทำให้แย่ลง (ตรงข้าม), allocate = จัดสรร, accumulate = สะสม',
    'แยกคู่คำตรงข้ามยอดฮิตในข้อสอบแข่งขัน: alleviate (บรรเทา) vs aggravate (ซ้ำเติมให้แย่ลง)'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Vocabulary P6', 'Advanced Idiomatic Expression',
    'Knowing that the visiting robotics team had traveled overnight after a flight delay, the host school "bent over backwards" to provide spare chargers, meals, and extra testing time. What does the idiom convey?',
    'The host school made an extraordinary, wholehearted effort to accommodate the visitors.',
    [
      'The host school reluctantly followed minimum competition regulations.',
      'The host school postponed the entire tournament by two full days.',
      'The host school refused to share equipment until judges intervened.',
    ],
    'สำนวน "bend over backwards" หมายถึง พยายามอย่างสุดความสามารถ/ทุ่มเทเกินร้อยเพื่อช่วยเหลือหรืออำนวยความสะดวกให้ผู้อื่น',
    'ดูรายการสิ่งที่โรงเรียนเจ้าภาพทุ่มเทจัดเตรียมให้ทีมเยือนทุกด้าน'
  ],
  [
    'P6', 'EXPERT', 'M.1 EP Olympiad Coherence P6', 'Paragraph Coherence — Odd Sentence Out',
    'Which sentence does NOT fit the logical unity of this academic paragraph?\n"(A) Mangrove roots form tangled underwater mazes that shelter juvenile crabs, shrimp, and reef fish from open-ocean predators. (B) In addition, their dense root networks trap coastal sediment and absorb up to seventy percent of incoming storm-wave energy. (C) Thailand’s earliest railway line between Bangkok and Nakhon Ratchasima opened in 1900 to accelerate inland trade. (D) Consequently, restoring degraded mangrove belts protects both marine biodiversity and shoreline communities simultaneously."',
    '(C)',
    ['(A)', '(B)', '(D)'],
    'ประโยค (A), (B), และ (D) ล้วนอธิบายบทบาททางนิเวศและป้องกันชายฝั่งของป่าชายเลน ส่วน (C) พูดเรื่องทางรถไฟสายแรกของไทยซึ่งหลุดประเด็นโดยสิ้นเชิง',
    'หาประโยคที่ไม่ได้เชื่อมโยงกับหัวข้อหลัก (ประโยชน์ของป่าชายเลน)'
  ],
];

// Clean up exact phrasing of P5 EXPERT items (P5 Cloze Contrast & Inverted Conditional)
const p5ClozeIdx = SEEDS.findIndex((s) => s[3] === 'Contrastive Discourse & Word Precision');
if (p5ClozeIdx >= 0) {
  SEEDS[p5ClozeIdx][5] = '(1) Contrary to that assumption / (2) Whereas';
  SEEDS[p5ClozeIdx][7] =
    'ช่อง (1) หักล้างสมมติฐานเดิม (assumed...) ด้วยข้อมูลใหม่จากยาน Voyager จึงใช้ "Contrary to that assumption"; ช่อง (2) ใช้คำเชื่อมความเปรียบต่างนำหน้าอนุประโยคเต็มคือ "Whereas"';
}

const p5InvIdx = SEEDS.findIndex((s) => s[3] === 'Inverted Conditional (Had / Were / Should)');
if (p5InvIdx >= 0) {
  SEEDS[p5InvIdx][4] =
    '____ noticed the faint inscription beneath the moss, the ancient boundary stone might have been discarded as ordinary rubble.';
  SEEDS[p5InvIdx][5] = 'Had the archaeological team not';
  SEEDS[p5InvIdx][6] = [
    'If had the archaeological team not',
    'Did the archaeological team not',
    'Were the archaeological team not',
  ];
  SEEDS[p5InvIdx][7] =
    'เงื่อนไขแบบที่ 3 ลดรูปละ If (Inverted Third Conditional): "If the archaeological team had not noticed..." → "Had the archaeological team not noticed..." (ไม่ใส่ If ซ้ำ และใช้ had คู่กับ V3 noticed)';
}

export const ENGLISH_EP_GIFTED_UPGRADE_90: ProtectedQuestion[] = SEEDS.map((seed, idx) => {
  const [gradeLevel, difficulty, topic, subtopic, question, correct, distractors, explanation, hint] =
    seed;
  const num = String(idx + 1).padStart(3, '0');
  const correctIndex = ((idx * 3 + 2) % 4) as 0 | 1 | 2 | 3;
  const choices: string[] = ['', '', '', ''];
  choices[correctIndex] = correct;
  let d = 0;
  for (let i = 0; i < 4; i += 1) {
    if (i === correctIndex) continue;
    choices[i] = distractors[d++];
  }
  const secByDiff: Record<Difficulty, number> = {
    BASIC: 45,
    NORMAL: 60,
    ADVANCED: 75,
    HARD: 95,
    EXPERT: 115,
  };
  return {
    id: `q-ep-eng-${num}`,
    code: `EP-ENG-${num}`,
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
    sourceTag: `EP_GIFTED_CHALLENGE_${gradeLevel}`,
  };
});
