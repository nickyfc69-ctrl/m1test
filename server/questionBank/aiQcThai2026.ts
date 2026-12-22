/**
 * AI QC re-review of Thai REVIEW_REQUIRED questions (2026-12-22).
 * Paul approved AI review only — this does NOT constitute Human QC.
 * qcStatus must stay REVIEW_REQUIRED for every question below.
 * Fixes preserve answer-position balance: choice text is edited/swapped
 * in place rather than moving correctIndex wherever possible.
 */

export interface AiQcThaiFix {
  questionText?: string;
  choices?: [string, string, string, string];
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
  hint?: string;
  note: string;
}

export const AI_QC_THAI_REVIEWED_COUNT = 602;

export const AI_QC_THAI_FIXES: Record<string, AiQcThaiFix> = {
  'q-tha-002': {
    hint: 'อักษรต่ำ คำเป็น: รูปเอกกับรูปโทออกเสียงไม่ตรงรูป ลองผัน คา ค่า ค้า',
    note: 'Hint contained the correct choice text (เสียงตรี) verbatim; rewritten as a rule prompt.',
  },
  'q-tha-012': {
    choices: ['คำพ้องเสียงเท่านั้น', 'คำพ้องทั้งรูปและเสียง', 'คำพ้องรูปเท่านั้น', 'คำไวพจน์'],
    explanation: 'สระ ใน สระผม อ่านว่า สะ ส่วน สระ ใน สระน้ำ อ่านว่า สะ-หระ เขียนรูปเหมือนกันแต่อ่านออกเสียงต่างกัน จึงเป็นคำพ้องรูปเท่านั้น',
    hint: 'ลองออกเสียง สระผม กับ สระน้ำ ว่าเหมือนกันหรือต่างกัน',
    note: 'Answer key wrong: สระน้ำอ่าน สะ-หระ ไม่ใช่ สะ จึงไม่ใช่คำพ้องทั้งรูปและเสียง. Swapped choice texts B/C to keep correctIndex=2.',
  },
  'q-tha-017': {
    explanation: 'ขลุ่ย ใช้ลักษณนามว่า เลา ส่วนช้างป่าใช้ ตัว (ช้างบ้านใช้ เชือก)',
    note: 'Removed unverified parenthetical claim about royal-elephant classifier from explanation; answer unchanged.',
  },
  'q-tha-019': {
    explanation: 'ในตัวเลือกที่ถูกต้อง คำว่า แต่ เชื่อมประโยคสองประโยคที่มีใจความขัดแย้งกันเข้าด้วยกัน จึงเป็นคำสันธาน',
    note: 'Explanation referred to ข้อ ข. while choices are unlettered in the UI; made position-neutral.',
  },
  'q-tha-025': {
    questionText: 'อ่านข้อความ: "การดื่มน้ำสะอาดวันละ 6–8 แก้ว ช่วยให้สมองทำงานดี ระบบขับถ่ายเป็นปกติ และผิวพรรณสดใส ร่างกายจึงควรได้รับน้ำอย่างเพียงพอทุกวัน" ข้อใดคือใจความสำคัญของเรื่อง',
    note: 'Stem referred to a passage that was missing; passage restored to match choices/explanation.',
  },
  'q-tha-041': {
    hint: 'สังเกตคำเชื่อมการเปรียบเทียบว่าเป็นแบบ เหมือน/ดุจ หรือแบบ เป็น/คือ',
    note: 'Hint contained the correct choice text (อุปลักษณ์) verbatim; rewritten.',
  },
  'q-tha-044': {
    choices: ['ทรงพระกรุณาโปรดเกล้าฯ และเสด็จพระราชดำเนิน', 'ทรงเสด็จพระราชดำเนินไปต่างจังหวัด', 'ทรงบรรทมหลับตั้งแต่หัวค่ำทุกวัน', 'ทรงตรัสสอบถามข่าวคราวกับประชาชน'],
    explanation: 'ห้ามใช้ ทรง นำหน้าคำกริยาราชาศัพท์อยู่แล้ว เช่น เสด็จ บรรทม ตรัส เสวย โปรด ยกเว้นคำว่า ทรงผนวช และ ทรงพระกรุณาโปรดเกล้าฯ จึงใช้ได้เฉพาะตัวเลือกแรก',
    note: 'Answer key wrong: ทรงเสด็จ is incorrect by the item\'s own explanation; ทรงพระกรุณาโปรดเกล้าฯ is the stated exception. Swapped choice texts A/B to keep correctIndex=0.',
  },
  'q-tha-045': {
    explanation: 'คำสุภาพมาตรฐาน: ปลาช่อน = ปลาหาง, ขนมขี้หนู = ขนมทราย, ผักบุ้ง = ผักทอดยอด (หมู = สุกร, วัว = โค, ควาย = กระบือ)',
    note: 'Removed unverified ปลาร้า claim from explanation; answer unchanged.',
  },
  'q-tha-046': {
    questionText: 'อ่านข้อความ: "ป่าชายเลนเป็นแหล่งอนุบาลสัตว์น้ำวัยอ่อน และรากโกงกางช่วยชะลอคลื่น ลดการกัดเซาะชายฝั่ง ป่าชายเลนจึงมีคุณค่าต่อระบบนิเวศชายฝั่งอย่างมาก" ผู้เขียนมีจุดประสงค์หลักอย่างไร',
    note: 'Stem referred to a missing passage; passage restored to match choices/explanation.',
  },
  'q-tha-053': {
    questionText: 'อ่านบทกลอนสุนทรภู่: "รู้อะไรไม่สู้รู้วิชา รู้รักษาตัวรอดเป็นยอดดี" ข้อคิดสำคัญที่กวีต้องการสอนคือข้อใด',
    note: 'Stem referred to a missing poem excerpt; excerpt restored from explanation.',
  },
  'q-tha-059': {
    explanation: 'แยกพยางค์ได้ 5 พยางค์: ปรา (เปิด) / สาท (ปิด แม่กด) / ราด (ปิด แม่กด) / ชะ (เปิด) / วัง (ปิด แม่กง) รวมพยางค์ปิด 3 พยางค์ ได้แก่ สาท ราด วัง',
    note: 'Explanation contained leftover thinking-aloud self-correction; rewritten cleanly. Answer unchanged.',
  },
  'q-tha-063': {
    choices: ['คนร้ายถูกตำรวจจับกุมตัวได้ที่สถานีขนส่ง', 'เขาถูกดีใจมากเมื่อรู้ว่าสอบผ่าน', 'เขานำหนังสือมาวางไว้บนโต๊ะ', 'พายุพัดต้นไม้ใหญ่ล้มระเนระนาด'],
    explanation: 'ประโยคกรรมใช้ ถูก กับเหตุการณ์ที่ไม่พึงประสงค์ เช่น คนร้ายถูกตำรวจจับกุม ส่วนเรื่องดีหรือความรู้สึกไม่ใช้ ถูก นำหน้า เช่น ไม่พูดว่า ถูกดีใจ',
    note: 'Original choice B (ถูกรางวัล/ถูกเชิญ) is also acceptable Thai, giving two defensible answers; replaced with a clearly wrong ถูก usage.',
  },
  'q-tha-067': {
    questionText: 'อ่านข้อความ: "สมาร์ตโฟนช่วยให้ติดต่อสื่อสารและค้นคว้าได้สะดวก อย่างไรก็ตาม การใช้มากเกินไปทำให้สมาชิกในครอบครัวคุยกันน้อยลง เราจึงควรแบ่งเวลาใช้เทคโนโลยีให้สมดุล" น้ำเสียง (Tone) ของผู้เขียนเป็นลักษณะใด',
    note: 'Stem referred to a missing passage; passage restored to match choices/explanation/hint.',
  },
  'q-tha-073': {
    questionText: 'อ่านข้อความ: "ผึ้งเป็นผู้ผสมเกสรหลักให้แก่พืชอาหารหลายชนิด เมื่อผึ้งตอมดอกไม้ เกสรจะติดไปผสมกับดอกอื่น ทำให้พืชติดผลได้ดี" หากจำนวนประชากรผึ้งลดลงอย่างรุนแรง ผลกระทบโดยตรงข้อใดจะเกิดขึ้นเป็นลำดับแรก',
    explanation: 'ผึ้งเป็นผู้ผสมเกสรหลักให้แก่พืชอาหารหลายชนิด หากผึ้งลดลง พืชดอกและผลไม้จะผสมเกสรและติดผลได้น้อยลงโดยตรง',
    note: 'Stem/explanation referred to a missing passage and an unsupported 70% figure; passage restored and figure removed.',
  },
  'q-tha-090': {
    questionText: 'อ่านบทสนทนา: "ก: เมื่อวานฉันเห็นเด็ก 2 คนเล่นเกมในร้านอาหาร ข: เห็นไหม เด็กยุคใหม่ทุกคนไม่ชอบอ่านหนังสือแล้ว" ข้อสรุปของผู้พูดมีจุดบกพร่องด้านเหตุผลอย่างไร',
    note: 'Stem referred to a missing dialogue; dialogue restored from explanation/hint.',
  },
  'q-tha-093': {
    choices: ['หนังสือที่วางอยู่บนโต๊ะเป็นของฉัน', 'เขายืนรอรถเมล์อยู่ที่ป้ายหน้าโรงเรียน', 'ข้าวผัดจานนี้แบ่งได้หนึ่งที่พอดี', 'ฉันดีใจที่เธอสอบได้คะแนนเต็ม'],
    explanation: 'ใน "หนึ่งที่" คำว่า ที่ ทำหน้าที่เป็นคำลักษณนามบอกจำนวนอาหาร ส่วนข้ออื่นเป็นประพันธสรรพนาม (ที่วาง), บุพบทบอกสถานที่ (ที่ป้าย), และคำเชื่อม (ดีใจที่...)',
    note: 'Original correct choice (ที่ดินสองแปลง) did not match its own explanation (หนึ่งที่); choice text replaced to match.',
  },
  'q-tha-096': {
    questionText: 'อ่านนิทานย่อ: "ต้นโอ๊กแข็งกร้าวไม่ยอมเอนตามลมจึงถูกพายุโค่นล้ม ส่วนต้นไผ่ลู่ลมปรับตัวตามแรงพายุ จึงยืนอยู่ได้หลังพายุผ่านไป" ข้อใดคือสาระสำคัญที่ผู้เขียนต้องการสื่อ',
    note: 'Stem referred to a missing passage; fable summary restored to match choices/explanation.',
  },
  'q-tha-100': {
    questionText: 'อ่านประกาศรับสมัครทุนการศึกษา: "รับสมัครนักเรียนชั้น ป.6 เกรดเฉลี่ยสะสมไม่ต่ำกว่า 3.50 ส่งใบสมัครพร้อมเอกสารภายในวันที่ 20 กุมภาพันธ์ คัดเลือกจากผลการเรียนและการสอบสัมภาษณ์" ข้อใดกล่าวไม่ถูกต้อง',
    note: 'Stem referred to a missing announcement; announcement restored to match choices/explanation.',
  },
  'q-x1000-tha-051': {
    choices: ['น้ำน้อยย่อมแพ้ไฟที่ลุกโชน', 'รวมกันเราอยู่ แยกกันเราตาย', 'ปลาใหญ่ย่อมกินปลาเล็ก', 'เสือสองตัวอยู่ถ้ำเดียวกันไม่ได้'],
    explanation: 'รวมกันเราอยู่ แยกกันเราตาย สื่อว่าการรวมพลังสามัคคีกันทำให้อยู่รอดและสำเร็จ ส่วนข้ออื่นสื่อการแข่งขันหรือการแบ่งแยก',
    hint: 'มองหาสำนวนที่พูดถึงการรวมพลังกันอยู่รอด',
    note: 'ไม้ซีกงัดไม้ซุง means a weaker party challenging a stronger one, not unity; no original choice clearly meant unity. Correct choice text replaced in place.',
  },
  'q-x1000-tha-067': {
    choices: ['น้ำในแก้วเย็นจัดจนเป็นน้ำแข็งแล้ว', 'เขาวิ่งเป็นทางยาวรอบสนาม', 'พี่ชายของฉันเป็นหมอ', 'เธอพูดเป็นภาษาอังกฤษได้ดี'],
    note: 'Original choice A (น้ำเป็นน้ำแข็ง) also uses เป็น as วิกตรรถกริยา, giving two correct answers; A rewritten without เป็น.',
  },
  'q-x1000-tha-073': {
    explanation: 'อนุญาต สะกดด้วย ญ และตัวสะกด ต ออกเสียงท้ายว่า ยาด เป็นรูปที่ถูกต้องตามพจนานุกรม',
    note: 'Explanation wrongly called final ต a silent การันต์; ต is the pronounced final consonant.',
  },
  'q-x1000-tha-075': {
    hint: 'คำนี้เกี่ยวกับอวัยวะที่ใช้หยิบจับและเขียนหนังสือ',
    note: 'Hint contained the correct choice text inside พระหัตถเลขา; rewritten.',
  },
  'q-x1000-tha-111': {
    explanation: 'ตัวเลือกที่ถูกต้องใช้ภาษาสุภาพเป็นทางการ เหมาะกับจดหมายถึงครู ส่วนข้ออื่นเป็นภาษาพูดไม่เป็นทางการ',
    note: 'Explanation said ประโยคแรก but correct choice is second; made position-neutral.',
  },
  'q-x1000-tha-153': {
    explanation: 'เพลา ในบริบทเวลาอ่านว่า เพ-ลา หมายถึงเวลา ส่วน เพลา ที่เป็นแกนล้ออ่านว่า พะ-เลา',
    note: 'Explanation gave wrong reading for axle เพลา (พะ-เลา, not เพลา).',
  },
  'q-x1000-tha-181': {
    explanation: 'ธนาคารเกิดจาก ธน รวมกับ อาคาร เชื่อมเสียงสระกันเป็นสนธิ ส่วนประชาชน ราชการ เป็นสมาสไม่มีสนธิ',
    note: 'Explanation wrongly called ธรรมดา a คำมูล; claim removed.',
  },
  'q-x1000-tha-182': {
    choices: ['สาวก', 'สามเณร', 'สังฆะ', 'ศึกษา'],
    explanation: 'ศึกษาเป็นคำสันสกฤตใช้ ศ ส่วนสาวก สามเณร สังฆะ เป็นคำบาลีที่ใช้ ส เป็นหลัก',
    note: 'ศาสนา is spelled with ศ (Sanskrit śāsana), so original choice A also satisfied the stem criterion; replaced with a Pali word.',
  },
  'q-x1000-tha-188': {
    choices: ['เขา มัน พวกเขา', 'ฉัน เรา ผม', 'คุณ ท่าน เธอ', 'ใคร อะไร ไหน'],
    explanation: 'เขา มัน พวกเขา ใช้แทนผู้ถูกกล่าวถึง จึงเป็นบุรุษที่ 3 ส่วนฉัน เรา ผม เป็นบุรุษที่ 1 และคุณ ท่าน เป็นบุรุษที่ 2',
    note: 'เธอ can be 2nd or 3rd person and appeared in two choices, blurring the key; correct set rewritten with unambiguous 3rd-person pronouns.',
  },
  'q-x1000-tha-189': {
    choices: ['ทราย ทรง ทราบ', 'ทราย อินทรี ทรง', 'ทราบ ทรุด โทรม', 'ทรง โทรม ทราย'],
    explanation: 'ทราย ทรง ทราบ ออกเสียง ซาย ซง ซาบ เป็นควบไม่แท้ ส่วนอินทรี ออกเสียง ทร ควบแท้ และทรุด โทรม ออกเสียง ซุด โซม',
    note: 'ทรุด/โทรม are pronounced ซุด/โซม, so original choice B also had ทร=ซ in every word (two correct answers); B rewritten and explanation corrected.',
  },
  'q-x1000-tha-196': {
    choices: ['พระบรมราชชนนี', 'พระราชโอรส', 'พระราชธิดา', 'พระบรมราชชนก'],
    explanation: 'พระบรมราชชนกเป็นคำราชาศัพท์หมายถึงพระราชบิดา (พ่อ) ของพระมหากษัตริย์',
    note: 'พระบรมชนกนาถ is a specific royal title, not the generic royal word for a king\'s father; corrected to พระบรมราชชนก.',
  },
  'q-x1000-tha-200': {
    choices: ['คอมพิวเตอร์', 'คณิตกรณ์', 'เครื่องคิดเลข', 'เครื่องพิมพ์ดีด'],
    explanation: 'คณิตกรณ์เป็นศัพท์บัญญัติของราชบัณฑิตยสภาแทน computer ส่วนคอมพิวเตอร์เป็นคำทับศัพท์ที่ใช้กันทั่วไป และเครื่องคำนวณ/เครื่องคิดเลขหมายถึง calculator',
    note: 'เครื่องคำนวณ means calculator, not the coined term for computer (คณิตกรณ์); correct choice text replaced in place.',
  },
  'q-x1000-tha-209': {
    choices: ['คนร้ายถูกตำรวจจับกุมตัวได้เมื่อคืนนี้', 'ตำรวจจับกุมคนร้ายได้เมื่อคืนนี้', 'หนังสือเล่มนี้มีเนื้อหาสนุกและน่าติดตามมาก', 'ครูแนะนำหนังสือเล่มนี้ให้นักเรียนทุกคนอ่าน'],
    explanation: 'คนร้ายถูกตำรวจจับกุม แสดงว่าประธานคนร้ายเป็นผู้ถูกกระทำ จึงเป็นประโยคกรรม',
    note: 'Original หนังสือถูกอ่าน is unnatural passive (ถูก normally marks undesirable events, as taught elsewhere in this bank); replaced with a natural passive example.',
  },
  'q-x1000-tha-213': {
    questionText: 'ประโยค "เขาบอกเพื่อนว่าจะไปพบผู้อำนวยการ" กำกวมอย่างไร',
    explanation: 'ประโยคกำกวมว่าใครจะไปพบผู้อำนวยการ อาจหมายถึงเขาเองหรือเพื่อนของเขาก็ได้ จึงต้องเขียนให้ชัดเจนว่าใครเป็นผู้ไปพบ',
    note: 'Original sentence was not genuinely ambiguous (the student clearly must go); replaced with a classic ambiguous reported-speech sentence, keeping choice B correct.',
  },
  'q-x26-tha-028': {
    explanation: 'โอกาส พิเศษ ประเทศ สะกดด้วย ศ ส่วน เกษตร สะกดด้วย ร ที่ไม่ออกเสียง ทั้งสี่คำจึงถูกต้อง',
    hint: 'สามคำลงท้ายด้วยเสียง ศ แต่สะกดด้วย ศ และอีกคำลงท้ายด้วย ร ที่ไม่ออกเสียง',
    note: 'Final ร in เกษตร carries no ทัณฑฆาต, so calling it ร การันต์ is inaccurate; wording corrected.',
  },
  'q-x26-tha-030': {
    explanation: 'สระ ที่หมายถึงอักษรสระในภาษาไทยและสระที่หมายถึงแอ่งน้ำอ่านว่า สะ-หระ ส่วน สระผม อ่านว่า สะ จึงเป็นคำพ้องรูป',
    note: 'Explanation wrongly said สระ (แอ่งน้ำ) reads สะ; it reads สะ-หระ like the vowel sense.',
  },
  'q-x26-tha-057': {
    choices: ['พระอภัยมณีกับนางสุวรรณมาลี', 'ศรีสุวรรณกับนางเกษรา', 'อุศเรนกับนางสุวรรณมาลี', 'พระอภัยมณีกับนางผีเสื้อสมุทร'],
    explanation: 'สินสมุทรเป็นบุตรของพระอภัยมณีกับนางผีเสื้อสมุทร มีพละกำลังมากและว่ายน้ำเก่ง ส่วนสุดสาครเป็นบุตรกับนางเงือก',
    hint: 'มารดาของสินสมุทรเป็นนางยักษ์ที่ลักพาพระอภัยมณีไปอยู่บนเกาะ',
    note: 'Factually wrong key: สินสมุทร\'s mother is นางผีเสื้อสมุทร, not นางเงือก (that is สุดสาคร). Correct choice text fixed in place.',
  },
  'q-x26-tha-059': {
    explanation: 'พระสังข์สวมรูปเงาะที่ได้จากนางพันธุรัตผู้เลี้ยงดู เพื่อปิดบังตัว ชาวเมืองเห็นเป็นเงาะป่าจึงเรียกว่าเจ้าเงาะ',
    note: 'Explanation wrongly credited พระอินทร์ with giving the รูปเงาะ; it came from นางพันธุรัต.',
  },
  'q-x26-tha-060': {
    choices: ['การชมความงามของเรือพระที่นั่ง', 'การเล่าเรื่องการรบในสมัยอยุธยา', 'การสอนวิธีทำอาหารให้ชาวต่างชาติ', 'การชมรสชาติและลักษณะของอาหารคาวและอาหารหวาน'],
    note: 'Correct choice omitted อาหารหวาน although the title is กาพย์เห่ชมเครื่องคาวหวาน; completed.',
  },
  'q-x26-tha-086': {
    explanation: 'ศรี ศาสตร์ ฤๅษี ทรัพย์ เป็นคำสันสกฤต สังเกตอักษร ศ ษ ฤ และการควบกล้ำ ส่วน เมตตา กรุณา เป็นคำบาลี',
    note: 'Explanation listed ศาสนา as Pali; ศาสนา spelling with ศ reflects Sanskrit. Claim removed (answer set unchanged).',
  },
  'q-x26-tha-137': {
    choices: ['ต้นไม้ต้องการน้ำมากกว่าสิ่งมีชีวิตอื่น', 'แก๊สคาร์บอนไดออกไซด์เป็นอันตรายต่อต้นไม้', 'สิ่งมีชีวิตทุกชนิดสร้างอาหารเองได้', 'การสังเคราะห์ด้วยแสงของต้นไม้สร้างอาหารและปล่อยออกซิเจน'],
    explanation: 'ข้อความอธิบายกระบวนการสังเคราะห์ด้วยแสงและผลที่ได้ทั้งอาหารของพืชและออกซิเจน จึงสรุปใจความสำคัญได้ครอบคลุมทั้งสองประเด็น',
    note: 'Correct choice omitted the oxygen point and explanation referred to ข้อแรก while key is last; both fixed.',
  },
  'q-x26-tha-143': {
    choices: ['เสี่ยงทายโยนพวงมาลัยเลือกคู่', 'หนีออกจากเมืองไปอยู่กับยักษ์', 'แปลงกายเป็นเงาะป่าไปจับปลา', 'ถอดรูปเงาะและตีคลีชนะพระอินทร์'],
    explanation: 'พระสังข์ถอดรูปเงาะเผยร่างทองและตีคลีชนะพระอินทร์ที่แปลงกายลงมา ท้าวสามลจึงยอมรับและยกเมืองให้ครอง',
    hint: 'เหตุการณ์สำคัญตอนท้ายเรื่องเกี่ยวกับการแข่งขันกีฬาชนิดหนึ่งกับเทพเจ้าที่แปลงกายลงมา',
    note: 'พระสังข์ตีคลีชนะพระอินทร์, not หกเขย; correct choice/explanation/hint fixed.',
  },
  'q-x26-tha-159': {
    choices: [
      'ศาสนา–สันสกฤต, ศรี–บาลี, บันได–จีน, เต้าหู้–เขมร, แท็กซี่–อังกฤษ',
      'ศาสนา–บาลี, ศรี–สันสกฤต, บันได–อังกฤษ, เต้าหู้–จีน, แท็กซี่–เขมร',
      'ศาสนา–สันสกฤต, ศรี–สันสกฤต, บันได–เขมร, เต้าหู้–จีน, แท็กซี่–อังกฤษ',
      'ศาสนา–เขมร, ศรี–สันสกฤต, บันได–บาลี, เต้าหู้–จีน, แท็กซี่–อังกฤษ',
    ],
    explanation: 'ศาสนา และ ศรี มาจากสันสกฤต (สังเกตอักษร ศ) บันได มาจากเขมร เต้าหู้ มาจากจีน และแท็กซี่ มาจากอังกฤษ',
    note: 'ศาสนา (ศ) is Sanskrit śāsana, not Pali; as written no choice was fully correct. Correct choice text fixed in place.',
  },
  'q-x26-tha-163': {
    choices: ['ฝนที่ตกหนักเมื่อคืน', 'ฝนที่ตกหนักเมื่อคืนทำให้น้ำท่วมถนน', 'น้ำที่ท่วมถนนหน้าหมู่บ้านเมื่อคืนนี้', 'ถนนหน้าหมู่บ้านที่น้ำท่วม'],
    note: 'Original choice C (น้ำท่วมถนนหน้าหมู่บ้านเมื่อคืนนี้) is itself a complete sentence, giving two correct answers; rewritten as a fragment.',
  },
};

export const AI_QC_THAI_SUSPECTS: Record<string, string> = {
  'q-tha-037': 'ธันวาคมสนธิ: ธนุ + อาคม answer is standard, but the อุ→ว derivation in the explanation is simplified; verify against a grammar reference before teaching the process.',
  'q-tha-039': 'จน-clause classification (ประโยคความซ้อน/วิเศษณานุประโยคบอกผล vs ประโยคความรวม) is treated differently across Thai grammar textbooks; confirm the curriculum convention.',
  'q-x1000-tha-120': 'Forest-cover statistic (ประมาณหนึ่งในสามของประเทศ) is time-varying; needs a dated source check, though it is clearly the only factual choice.',
  'q-x1000-tha-165': 'หัวมังกุท้ายมังกร nuance: dictionaries emphasise ไม่เข้ากัน/ไม่เป็นแนวเดียวกัน; the keyed gloss ไม่จริงจังไม่เป็นชิ้นเป็นอัน should be verified.',
  'q-x1000-tha-174': 'แต่ in ยกเว้นแต่สมชาย classified as บุพบท; some grammars treat เว้นแต่ as a conjunction. Confirm curriculum convention.',
  'q-x1000-tha-291': 'รางวัลนี้มอบให้นักเรียนที่เรียนดีเด่น is subjectless and slightly unnatural as the model of object-fronting; acceptable but worth a human rewrite.',
  'q-x26-tha-085': 'บันได listed as Khmer loanword by บัน- prefix pattern; etymology should be verified (pattern alone is not proof of origin). Same concern applies to q-x1000-tha-183 and q-x26-tha-159.',
};
