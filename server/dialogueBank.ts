// คลังข้อสอบบทสนทนาภาษาอังกฤษ (Dialogue Completion): 96 ข้อ (ป.4/ป.5/ป.6 ชั้นละ 32 ข้อ)
// แต่ละข้อมีสถานการณ์ภาษาไทย บทสนทนาภาษาอังกฤษที่มีช่องว่าง ____ และตัวเลือกภาษาอังกฤษ 4 ข้อ
// ครอบคลุมการทักทาย การขอร้อง การถามทาง การซื้อของ โรงเรียน สุขภาพ อากาศ การเชิญชวน
// การแสดงความคิดเห็น และการโทรศัพท์ ตำแหน่งคำตอบกระจายเท่ากันทุกตำแหน่ง
// (รวมตำแหน่งละ 24 ข้อ ชั้นละ 8 ข้อ) ตัวเลือกในแต่ละข้อไม่ซ้ำกัน

export interface DialogueQuestion {
  id: string;
  grade: 'P4' | 'P5' | 'P6';
  situationTh: string;
  dialogueEn: string;
  questionTh: string;
  choices: [string, string, string, string];
  correctIndex: number;
  explanationTh: string;
}

export const DIALOGUE_QUESTIONS: DialogueQuestion[] = [
  {
    "id": "dlg-p4-01",
    "grade": "P4",
    "situationTh": "ทักทายเพื่อนใหม่ที่โรงเรียน",
    "dialogueEn": "A: Hello! My name is Nok. What is your name?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "My name is Beam. Nice to meet you.",
      "I am ten years old.",
      "I live in Bangkok.",
      "Thank you very much."
    ],
    "correctIndex": 0,
    "explanationTh": "ถามชื่อต้องตอบชื่อของตน ใช้ My name is ... และทักทายกลับว่า Nice to meet you"
  },
  {
    "id": "dlg-p4-02",
    "grade": "P4",
    "situationTh": "ถามสารทุกข์สุกดิบตอนเช้า",
    "dialogueEn": "A: Good morning. How are you today?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am a student.",
      "I am fine, thank you.",
      "It is Monday.",
      "I go to school by bus."
    ],
    "correctIndex": 1,
    "explanationTh": "How are you? ถามความเป็นอยู่ ตอบ I am fine, thank you. ใช้ประธาน I กับกริยา am"
  },
  {
    "id": "dlg-p4-03",
    "grade": "P4",
    "situationTh": "ถามอายุ",
    "dialogueEn": "A: How old are you?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am fine.",
      "I am from Thailand.",
      "I am ten years old.",
      "I am in Grade 4."
    ],
    "correctIndex": 2,
    "explanationTh": "How old ถามอายุ ตอบ I am + ตัวเลข + years old"
  },
  {
    "id": "dlg-p4-04",
    "grade": "P4",
    "situationTh": "ขอบคุณครูที่ช่วยสอนการบ้าน",
    "dialogueEn": "A: Thank you for your help, teacher.\nB: ____",
    "questionTh": "ครูควรตอบว่าอย่างไร",
    "choices": [
      "Goodbye.",
      "I am sorry.",
      "See you tomorrow.",
      "You are welcome."
    ],
    "correctIndex": 3,
    "explanationTh": "เมื่อมีคนขอบคุณ ตอบรับอย่างสุภาพว่า You are welcome. (ไม่เป็นไร/ยินดี)"
  },
  {
    "id": "dlg-p4-05",
    "grade": "P4",
    "situationTh": "ขอโทษที่มาช้า",
    "dialogueEn": "A: I am sorry I am late.\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "That is all right. Please sit down.",
      "Thank you.",
      "How are you?",
      "Good night."
    ],
    "correctIndex": 0,
    "explanationTh": "เมื่อมีคนขอโทษ ตอบว่า That is all right. แปลว่าไม่เป็นไร"
  },
  {
    "id": "dlg-p4-06",
    "grade": "P4",
    "situationTh": "ขออนุญาตเข้าห้องเรียน",
    "dialogueEn": "A: ____\nB: Yes, come in, please.",
    "questionTh": "นักเรียนควรพูดว่าอย่างไร",
    "choices": [
      "Can you help me?",
      "May I come in, please?",
      "Where is the library?",
      "How much is it?"
    ],
    "correctIndex": 1,
    "explanationTh": "ขออนุญาตใช้ May I + กริยาช่องที่ 1 เช่น May I come in, please?"
  },
  {
    "id": "dlg-p4-07",
    "grade": "P4",
    "situationTh": "ขอยืมดินสอจากเพื่อน",
    "dialogueEn": "A: ____\nB: Sure. Here you are.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Do you like pencils?",
      "Is this your pencil?",
      "May I borrow your pencil, please?",
      "Where is my pencil?"
    ],
    "correctIndex": 2,
    "explanationTh": "ขอยืมของใช้ May I borrow ...? เป็นการขออนุญาตอย่างสุภาพ"
  },
  {
    "id": "dlg-p4-08",
    "grade": "P4",
    "situationTh": "ถามทางไปห้องสมุดในโรงเรียน",
    "dialogueEn": "A: Excuse me. Where is the library?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is very big.",
      "I like reading books.",
      "It opens at eight.",
      "It is next to the canteen."
    ],
    "correctIndex": 3,
    "explanationTh": "Where is ...? ถามสถานที่ ตอบตำแหน่งด้วย next to (อยู่ข้าง)"
  },
  {
    "id": "dlg-p4-09",
    "grade": "P4",
    "situationTh": "ถามราคาสมุดในร้านเครื่องเขียน",
    "dialogueEn": "A: How much is this notebook?\nB: ____",
    "questionTh": "คนขายควรตอบว่าอย่างไร",
    "choices": [
      "It is twenty baht.",
      "It is blue.",
      "There are twenty notebooks.",
      "I want two notebooks."
    ],
    "correctIndex": 0,
    "explanationTh": "How much ถามราคา ตอบ It is + จำนวนเงิน + baht"
  },
  {
    "id": "dlg-p4-10",
    "grade": "P4",
    "situationTh": "ซื้อของในร้านค้า",
    "dialogueEn": "A: Can I help you?\nB: ____",
    "questionTh": "ลูกค้าควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I am fine.",
      "Yes, I would like a bottle of water, please.",
      "No, I am a student.",
      "Yes, it is sunny."
    ],
    "correctIndex": 1,
    "explanationTh": "I would like ... ใช้บอกสิ่งที่ต้องการอย่างสุภาพ แปลว่าฉันอยากได้..."
  },
  {
    "id": "dlg-p4-11",
    "grade": "P4",
    "situationTh": "พูดถึงอากาศวันนี้",
    "dialogueEn": "A: What is the weather like today?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is Monday.",
      "I like summer.",
      "It is sunny and hot.",
      "It is seven o'clock."
    ],
    "correctIndex": 2,
    "explanationTh": "ถามอากาศใช้ What is the weather like? ตอบ It is + คำคุณศัพท์ เช่น sunny, hot"
  },
  {
    "id": "dlg-p4-12",
    "grade": "P4",
    "situationTh": "บอกครูว่าไม่สบาย",
    "dialogueEn": "A: What is the matter?\nB: ____",
    "questionTh": "นักเรียนควรตอบว่าอย่างไร",
    "choices": [
      "I have a new bag.",
      "I am ten years old.",
      "I have two brothers.",
      "I have a headache."
    ],
    "correctIndex": 3,
    "explanationTh": "บอกอาการป่วยใช้ I have a + อาการ เช่น a headache (ปวดหัว), a fever (มีไข้)"
  },
  {
    "id": "dlg-p4-13",
    "grade": "P4",
    "situationTh": "ชวนเพื่อนไปเล่นฟุตบอล",
    "dialogueEn": "A: Let us play football after school.\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "Good idea! Let us go.",
      "I am sorry.",
      "How much is it?",
      "It is next to the park."
    ],
    "correctIndex": 0,
    "explanationTh": "ตอบรับคำชวนด้วย Good idea! ส่วน Let us + กริยาช่องที่ 1 ใช้ชวนทำสิ่งต่าง ๆ"
  },
  {
    "id": "dlg-p4-14",
    "grade": "P4",
    "situationTh": "รับโทรศัพท์ที่บ้าน",
    "dialogueEn": "A: Hello. May I speak to Nok, please?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am Nok's friend.",
      "Speaking. Who is calling, please?",
      "Goodbye.",
      "See you later."
    ],
    "correctIndex": 1,
    "explanationTh": "เมื่อผู้รับสายคือคนที่ถูกขอสาย ตอบ Speaking. และถามว่าใครโทรมา Who is calling?"
  },
  {
    "id": "dlg-p4-15",
    "grade": "P4",
    "situationTh": "ถามความชอบเรื่องอาหาร",
    "dialogueEn": "A: Do you like mangoes?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I am.",
      "Yes, it is.",
      "Yes, I do. They are sweet.",
      "Yes, I can."
    ],
    "correctIndex": 2,
    "explanationTh": "คำถาม Do you like ...? ตอบ Yes, I do. / No, I do not. ให้ตรงกับกริยาช่วย do"
  },
  {
    "id": "dlg-p4-16",
    "grade": "P4",
    "situationTh": "ถามเวลา",
    "dialogueEn": "A: What time is it?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is sunny.",
      "It is on Monday.",
      "It is my watch.",
      "It is half past seven."
    ],
    "correctIndex": 3,
    "explanationTh": "ถามเวลาใช้ What time is it? ตอบ It is + เวลา เช่น half past seven คือเจ็ดโมงครึ่ง"
  },
  {
    "id": "dlg-p4-17",
    "grade": "P4",
    "situationTh": "แนะนำสมาชิกในครอบครัว",
    "dialogueEn": "A: Who is she?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "She is my mother.",
      "She is a teacher.",
      "She is kind.",
      "She is at home."
    ],
    "correctIndex": 0,
    "explanationTh": "Who is she? ถามว่าเธอคือใคร ตอบ She is my mother. ใช้ she คู่กับ is"
  },
  {
    "id": "dlg-p4-18",
    "grade": "P4",
    "situationTh": "บอกความสามารถว่ายน้ำ",
    "dialogueEn": "A: Can you swim?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I do.",
      "Yes, I can. I swim every week.",
      "Yes, I am.",
      "Yes, it can."
    ],
    "correctIndex": 1,
    "explanationTh": "คำถาม Can you ...? ตอบ Yes, I can. / No, I cannot. ตามกริยาช่วย can"
  },
  {
    "id": "dlg-p4-19",
    "grade": "P4",
    "situationTh": "ถามว่าสิ่งของอยู่ที่ไหน",
    "dialogueEn": "A: Where is my bag?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is red.",
      "It is very heavy.",
      "It is under the chair.",
      "It is mine."
    ],
    "correctIndex": 2,
    "explanationTh": "Where is ...? ถามตำแหน่ง ตอบด้วยคำบุพบทบอกตำแหน่ง เช่น under (ใต้), on (บน)"
  },
  {
    "id": "dlg-p4-20",
    "grade": "P4",
    "situationTh": "ขอให้เพื่อนช่วยยกกล่อง",
    "dialogueEn": "A: This box is heavy. ____\nB: Sure, I will help you.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Do you like boxes?",
      "Where is the box?",
      "How old are you?",
      "Can you help me, please?"
    ],
    "correctIndex": 3,
    "explanationTh": "ขอความช่วยเหลือใช้ Can you help me, please? เป็นคำขอร้องสุภาพ"
  },
  {
    "id": "dlg-p4-21",
    "grade": "P4",
    "situationTh": "ถามวันในสัปดาห์",
    "dialogueEn": "A: What day is it today?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is Wednesday.",
      "It is sunny.",
      "It is May.",
      "It is half past eight."
    ],
    "correctIndex": 0,
    "explanationTh": "What day is it today? ถามวัน ตอบ It is + ชื่อวัน เช่น Wednesday"
  },
  {
    "id": "dlg-p4-22",
    "grade": "P4",
    "situationTh": "บอกลาก่อนกลับบ้าน",
    "dialogueEn": "A: It is time to go home. Goodbye!\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Good morning.",
      "Goodbye. See you tomorrow.",
      "How are you?",
      "Thank you for the book."
    ],
    "correctIndex": 1,
    "explanationTh": "บอกลาใช้ Goodbye. See you tomorrow. แปลว่าแล้วเจอกันพรุ่งนี้"
  },
  {
    "id": "dlg-p4-23",
    "grade": "P4",
    "situationTh": "ถามว่าชอบวิชาอะไร",
    "dialogueEn": "A: What is your favourite subject?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I study at school.",
      "English is difficult.",
      "My favourite subject is English.",
      "I have English on Monday."
    ],
    "correctIndex": 2,
    "explanationTh": "What is your favourite subject? ถามวิชาที่ชอบที่สุด ตอบชื่อวิชา"
  },
  {
    "id": "dlg-p4-24",
    "grade": "P4",
    "situationTh": "สั่งอาหารที่โรงอาหาร",
    "dialogueEn": "A: What would you like to eat?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I like fried rice yesterday.",
      "I am hungry tomorrow.",
      "I would likes fried rice.",
      "I would like fried rice, please."
    ],
    "correctIndex": 3,
    "explanationTh": "สั่งอาหารใช้ I would like + อาหาร, please. หลัง would ใช้กริยาช่องที่ 1 ไม่เติม s"
  },
  {
    "id": "dlg-p4-25",
    "grade": "P4",
    "situationTh": "ถามว่ามีพี่น้องกี่คน",
    "dialogueEn": "A: How many brothers do you have?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I have one brother.",
      "I have a brother yesterday.",
      "He is my brother.",
      "My brother is tall."
    ],
    "correctIndex": 0,
    "explanationTh": "How many ถามจำนวน ตอบ I have + จำนวน + คำนามพหูพจน์หรือเอกพจน์ตามจำนวน"
  },
  {
    "id": "dlg-p4-26",
    "grade": "P4",
    "situationTh": "บอกว่าฝนกำลังตก",
    "dialogueEn": "A: Look outside! ____\nB: Let us take an umbrella.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "It rains yesterday.",
      "It is raining now.",
      "It is rain now.",
      "It rainy now."
    ],
    "correctIndex": 1,
    "explanationTh": "เหตุการณ์กำลังเกิดใช้ Present Continuous: It is raining. คือ is + กริยาเติม -ing"
  },
  {
    "id": "dlg-p4-27",
    "grade": "P4",
    "situationTh": "ถามว่าเพื่อนมาจากไหน",
    "dialogueEn": "A: Where are you from?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am in Thailand yesterday.",
      "I go from Thailand.",
      "I am from Thailand.",
      "I from Thailand am."
    ],
    "correctIndex": 2,
    "explanationTh": "Where are you from? ถามถิ่นกำเนิด ตอบ I am from + ประเทศ"
  },
  {
    "id": "dlg-p4-28",
    "grade": "P4",
    "situationTh": "ขออนุญาตไปห้องน้ำ",
    "dialogueEn": "A: Teacher, ____\nB: Yes, you may.",
    "questionTh": "นักเรียนควรพูดว่าอย่างไร",
    "choices": [
      "can I goes to the toilet?",
      "do I go to the toilet?",
      "am I go to the toilet?",
      "may I go to the toilet, please?"
    ],
    "correctIndex": 3,
    "explanationTh": "ขออนุญาตใช้ May I + กริยาช่องที่ 1 เช่น may I go ...?"
  },
  {
    "id": "dlg-p4-29",
    "grade": "P4",
    "situationTh": "ถามสีที่ชอบ",
    "dialogueEn": "A: What colour do you like?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I like blue.",
      "I am blue.",
      "Blue is a colour.",
      "I like colours yesterday."
    ],
    "correctIndex": 0,
    "explanationTh": "What colour do you like? ตอบ I like + สี ใช้ like ตามด้วยคำนาม"
  },
  {
    "id": "dlg-p4-30",
    "grade": "P4",
    "situationTh": "ชวนเพื่อนกินข้าวเที่ยงด้วยกัน",
    "dialogueEn": "A: Would you like to have lunch with me?\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I do lunch.",
      "Yes, I would love to.",
      "No, I am lunch.",
      "Yes, it would."
    ],
    "correctIndex": 1,
    "explanationTh": "ตอบรับคำเชิญ Would you like to ...? ด้วย Yes, I would love to. อย่างสุภาพ"
  },
  {
    "id": "dlg-p4-31",
    "grade": "P4",
    "situationTh": "บอกว่าเมื่อวานไปสวนสัตว์",
    "dialogueEn": "A: Where did you go yesterday?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I go to the zoo.",
      "I am going to the zoo yesterday.",
      "I went to the zoo.",
      "I goes to the zoo."
    ],
    "correctIndex": 2,
    "explanationTh": "yesterday เป็นอดีต ใช้ Past Simple กริยาช่องที่ 2 went (go → went)"
  },
  {
    "id": "dlg-p4-32",
    "grade": "P4",
    "situationTh": "ถามว่าเพื่อนกำลังทำอะไร",
    "dialogueEn": "A: What are you doing?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I read a book yesterday.",
      "I reads a book.",
      "I am read a book.",
      "I am reading a book."
    ],
    "correctIndex": 3,
    "explanationTh": "What are you doing? ถามสิ่งที่กำลังทำ ตอบ I am + กริยาเติม -ing เช่น reading"
  },
  {
    "id": "dlg-p5-01",
    "grade": "P5",
    "situationTh": "ขอให้เพื่อนช่วยอธิบายการบ้านอย่างสุภาพ",
    "dialogueEn": "A: ____\nB: Of course. Which question is difficult?",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Could you help me with my homework, please?",
      "You help me homework now.",
      "Do you homework help me?",
      "Are you help my homework?"
    ],
    "correctIndex": 0,
    "explanationTh": "ขอร้องอย่างสุภาพใช้ Could you + กริยาช่องที่ 1 ... , please? สุภาพกว่า Can you"
  },
  {
    "id": "dlg-p5-02",
    "grade": "P5",
    "situationTh": "ถามทางไปสถานีรถไฟ",
    "dialogueEn": "A: Excuse me. How can I get to the train station?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is a big station.",
      "Go straight and turn left at the bank.",
      "Trains are fast.",
      "I go by train every day."
    ],
    "correctIndex": 1,
    "explanationTh": "บอกทางใช้คำสั่ง Go straight (ตรงไป) และ turn left (เลี้ยวซ้าย)"
  },
  {
    "id": "dlg-p5-03",
    "grade": "P5",
    "situationTh": "ซื้อเสื้อและถามขนาด",
    "dialogueEn": "A: Do you have this shirt in a medium size?\nB: ____",
    "questionTh": "คนขายควรตอบว่าอย่างไร",
    "choices": [
      "Yes, it is a shirt.",
      "No, I do not like shirts.",
      "Yes, here you are. The fitting room is over there.",
      "It is medium yesterday."
    ],
    "correctIndex": 2,
    "explanationTh": "ถามขนาดสินค้าใช้ Do you have this ... in a medium size?"
  },
  {
    "id": "dlg-p5-04",
    "grade": "P5",
    "situationTh": "บอกอาการป่วยที่คลินิก",
    "dialogueEn": "A: What is wrong with you?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am a doctor.",
      "I go to the clinic by bus.",
      "I have two medicines.",
      "I have a sore throat and a fever."
    ],
    "correctIndex": 3,
    "explanationTh": "บอกอาการใช้ I have a sore throat (เจ็บคอ) and a fever (มีไข้)"
  },
  {
    "id": "dlg-p5-05",
    "grade": "P5",
    "situationTh": "หมอให้คำแนะนำเมื่อเป็นหวัด",
    "dialogueEn": "A: You have a cold.\nB: What should I do?\nA: ____",
    "questionTh": "หมอควรตอบว่าอย่างไร",
    "choices": [
      "You should rest and drink a lot of water.",
      "You should swimming every day.",
      "You should to rest now.",
      "You should rests at home."
    ],
    "correctIndex": 0,
    "explanationTh": "ให้คำแนะนำใช้ should + กริยาช่องที่ 1 ไม่เติม to หรือ s เช่น You should rest."
  },
  {
    "id": "dlg-p5-06",
    "grade": "P5",
    "situationTh": "ชวนเพื่อนไปงานวันเกิดแต่เพื่อนติดธุระ",
    "dialogueEn": "A: Would you like to come to my birthday party on Saturday?\nB: ____",
    "questionTh": "เพื่อนควรตอบอย่างสุภาพว่าอย่างไร",
    "choices": [
      "No, I hate parties.",
      "I would love to, but I have to visit my grandmother.",
      "Yes, I would not.",
      "I come yesterday."
    ],
    "correctIndex": 1,
    "explanationTh": "ปฏิเสธคำเชิญอย่างสุภาพใช้ I would love to, but ... แล้วบอกเหตุผล"
  },
  {
    "id": "dlg-p5-07",
    "grade": "P5",
    "situationTh": "ฝากข้อความทางโทรศัพท์",
    "dialogueEn": "A: Hello. Is Mali there?\nB: She is not here now. ____",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Can I take a photo?",
      "Do you like messages?",
      "Can I take a message?",
      "Is Mali a message?"
    ],
    "correctIndex": 2,
    "explanationTh": "เมื่อคนที่ขอสายไม่อยู่ เสนอรับฝากข้อความว่า Can I take a message?"
  },
  {
    "id": "dlg-p5-08",
    "grade": "P5",
    "situationTh": "แสดงความคิดเห็นเรื่องหนังสือ",
    "dialogueEn": "A: What do you think of this book?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I think book yesterday.",
      "It thinks interesting.",
      "I am think it good.",
      "I think it is interesting because the story is exciting."
    ],
    "correctIndex": 3,
    "explanationTh": "แสดงความคิดเห็นใช้ I think it is + คำคุณศัพท์ และให้เหตุผลด้วย because"
  },
  {
    "id": "dlg-p5-09",
    "grade": "P5",
    "situationTh": "ถามว่าเรียนวิชาอะไรบ่อยแค่ไหน",
    "dialogueEn": "A: How often do you have science lessons?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Twice a week.",
      "At nine o'clock.",
      "In the science room.",
      "With my friends."
    ],
    "correctIndex": 0,
    "explanationTh": "How often ถามความถี่ ตอบ Twice a week (สัปดาห์ละสองครั้ง)"
  },
  {
    "id": "dlg-p5-10",
    "grade": "P5",
    "situationTh": "ขอยืมหนังสือจากห้องสมุด",
    "dialogueEn": "A: ____\nB: Yes. You can keep it for seven days.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Can I buy this library?",
      "Can I borrow this book, please?",
      "Do you borrow me?",
      "Is this book borrow?"
    ],
    "correctIndex": 1,
    "explanationTh": "ขอยืมหนังสือใช้ Can I borrow this book, please? borrow แปลว่าขอยืม"
  },
  {
    "id": "dlg-p5-11",
    "grade": "P5",
    "situationTh": "เสนอช่วยครูถือของ",
    "dialogueEn": "A: These books are heavy.\nB: ____",
    "questionTh": "นักเรียนควรพูดว่าอย่างไร",
    "choices": [
      "Let me helps you.",
      "I help you yesterday.",
      "Let me help you carry them.",
      "You carry them me."
    ],
    "correctIndex": 2,
    "explanationTh": "เสนอช่วยใช้ Let me + กริยาช่องที่ 1 เช่น Let me help you."
  },
  {
    "id": "dlg-p5-12",
    "grade": "P5",
    "situationTh": "เปรียบเทียบสัตว์สองชนิด",
    "dialogueEn": "A: Which is bigger, an elephant or a horse?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "An elephant is big than a horse.",
      "An elephant is more bigger.",
      "An elephant bigger horse.",
      "An elephant is bigger than a horse."
    ],
    "correctIndex": 3,
    "explanationTh": "เปรียบเทียบขั้นกว่าใช้คำคุณศัพท์เติม -er + than เช่น bigger than"
  },
  {
    "id": "dlg-p5-13",
    "grade": "P5",
    "situationTh": "บอกแผนสุดสัปดาห์นี้",
    "dialogueEn": "A: What are you going to do this weekend?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am going to visit my cousins.",
      "I visit my cousins yesterday.",
      "I am go to visit cousins.",
      "I visits my cousins."
    ],
    "correctIndex": 0,
    "explanationTh": "บอกแผนอนาคตใช้ be going to + กริยาช่องที่ 1 เช่น I am going to visit ..."
  },
  {
    "id": "dlg-p5-14",
    "grade": "P5",
    "situationTh": "ถามราคาสินค้าหลายชิ้น",
    "dialogueEn": "A: How much are these oranges?\nB: ____",
    "questionTh": "คนขายควรตอบว่าอย่างไร",
    "choices": [
      "It is sixty baht.",
      "They are sixty baht a kilo.",
      "They is sixty baht.",
      "There are oranges."
    ],
    "correctIndex": 1,
    "explanationTh": "these oranges เป็นพหูพจน์ ใช้ They are ... ต่างจากเอกพจน์ It is ..."
  },
  {
    "id": "dlg-p5-15",
    "grade": "P5",
    "situationTh": "พูดถึงอากาศและแผนปิกนิก",
    "dialogueEn": "A: It looks cloudy. ____\nB: Good idea. We can stay at home.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "It rains yesterday afternoon.",
      "It is rain tomorrow.",
      "It might rain this afternoon.",
      "It might rains soon."
    ],
    "correctIndex": 2,
    "explanationTh": "คาดการณ์สิ่งอาจเกิดใช้ might + กริยาช่องที่ 1 เช่น It might rain."
  },
  {
    "id": "dlg-p5-16",
    "grade": "P5",
    "situationTh": "ถามว่าเพื่อนเคยไปทะเลไหม",
    "dialogueEn": "A: Have you ever been to the sea?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I do.",
      "Yes, I am been.",
      "Yes, I have go.",
      "Yes, I have. I went there last year."
    ],
    "correctIndex": 3,
    "explanationTh": "ถามประสบการณ์ใช้ Have you ever ...? ตอบ Yes, I have. ใช้ Present Perfect"
  },
  {
    "id": "dlg-p5-17",
    "grade": "P5",
    "situationTh": "ขออนุญาตใช้โทรศัพท์ของครู",
    "dialogueEn": "A: Teacher, my mother is late. ____\nB: Yes, you may.",
    "questionTh": "นักเรียนควรพูดว่าอย่างไร",
    "choices": [
      "May I use your phone, please?",
      "May I uses your phone?",
      "Do I use your phone yesterday?",
      "Am I use your phone?"
    ],
    "correctIndex": 0,
    "explanationTh": "ขออนุญาตอย่างสุภาพใช้ May I + กริยาช่องที่ 1 เช่น May I use ...?"
  },
  {
    "id": "dlg-p5-18",
    "grade": "P5",
    "situationTh": "ถามว่าใช้เวลาเดินทางนานเท่าไร",
    "dialogueEn": "A: How long does it take to get to school?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is twenty kilometres.",
      "It takes about twenty minutes.",
      "I go by bus.",
      "School starts at eight."
    ],
    "correctIndex": 1,
    "explanationTh": "How long does it take ...? ถามระยะเวลาเดินทาง ตอบ It takes + เวลา"
  },
  {
    "id": "dlg-p5-19",
    "grade": "P5",
    "situationTh": "สั่งเครื่องดื่มในร้านกาแฟ",
    "dialogueEn": "A: What would you like to drink?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I would like drink orange.",
      "I likes orange juice.",
      "I would like a glass of orange juice, please.",
      "I am drink orange juice."
    ],
    "correctIndex": 2,
    "explanationTh": "สั่งเครื่องดื่มใช้ I would like + เครื่องดื่ม, please. เป็นสำนวนสุภาพ"
  },
  {
    "id": "dlg-p5-20",
    "grade": "P5",
    "situationTh": "บอกว่าไม่เห็นด้วยอย่างสุภาพ",
    "dialogueEn": "A: I think Maths is the easiest subject.\nB: ____",
    "questionTh": "ควรตอบอย่างสุภาพว่าอย่างไร",
    "choices": [
      "You are wrong and silly.",
      "Maths is easy yesterday.",
      "I am not think so never.",
      "I see your point, but I think English is easier."
    ],
    "correctIndex": 3,
    "explanationTh": "ไม่เห็นด้วยอย่างสุภาพใช้ I see your point, but I think ..."
  },
  {
    "id": "dlg-p5-21",
    "grade": "P5",
    "situationTh": "ถามทางในห้างสรรพสินค้า",
    "dialogueEn": "A: Excuse me. Where is the bookshop?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It is on the second floor, next to the cinema.",
      "It sells many books.",
      "I like bookshops.",
      "It opens at ten."
    ],
    "correctIndex": 0,
    "explanationTh": "บอกชั้นของอาคารใช้ on the second floor (ชั้นสอง)"
  },
  {
    "id": "dlg-p5-22",
    "grade": "P5",
    "situationTh": "บอกว่าต้องทำการบ้านให้เสร็จ",
    "dialogueEn": "A: Can you play with us now?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Sorry, I have finish homework.",
      "Sorry, I have to finish my homework first.",
      "I have to finishes homework.",
      "I am have to homework."
    ],
    "correctIndex": 1,
    "explanationTh": "บอกความจำเป็นต้องทำใช้ have to + กริยาช่องที่ 1 เช่น I have to finish ..."
  },
  {
    "id": "dlg-p5-23",
    "grade": "P5",
    "situationTh": "ถามว่าเพื่อนชอบอะไรมากกว่ากัน",
    "dialogueEn": "A: Which do you prefer, cats or dogs?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I prefer dogs than cats are.",
      "I am prefer dogs.",
      "I prefer dogs because they are friendly.",
      "Dogs prefer me yesterday."
    ],
    "correctIndex": 2,
    "explanationTh": "prefer แปลว่าชอบมากกว่า ตอบ I prefer + สิ่งที่ชอบ + because เหตุผล"
  },
  {
    "id": "dlg-p5-24",
    "grade": "P5",
    "situationTh": "นัดเวลาเจอกัน",
    "dialogueEn": "A: Shall we meet at the park at four?\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "I meet yesterday at four.",
      "Shall we meets at four?",
      "The park is big.",
      "That sounds good. See you at four."
    ],
    "correctIndex": 3,
    "explanationTh": "ตอบรับการนัดใช้ That sounds good. ส่วน Shall we ...? ใช้เสนอแนะหรือนัดหมาย"
  },
  {
    "id": "dlg-p5-25",
    "grade": "P5",
    "situationTh": "ถามว่าเกิดอะไรขึ้นเมื่อวาน",
    "dialogueEn": "A: Why were you absent yesterday?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Because I was sick.",
      "Because I am sick yesterday.",
      "I was absent tomorrow.",
      "Yes, I was."
    ],
    "correctIndex": 0,
    "explanationTh": "คำถาม Why ตอบด้วย Because ... และเหตุการณ์เมื่อวานใช้ was (อดีตของ is)"
  },
  {
    "id": "dlg-p5-26",
    "grade": "P5",
    "situationTh": "ขอให้พูดช้าลงเพราะฟังไม่ทัน",
    "dialogueEn": "A: The train leaves at platform nine at half past ten.\nB: Sorry, ____",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "could you speaks slowly?",
      "could you speak more slowly, please?",
      "do you speak slow yesterday?",
      "are you speak slowly?"
    ],
    "correctIndex": 1,
    "explanationTh": "ขอให้พูดช้าลงใช้ Could you speak more slowly, please? slowly เป็นคำกริยาวิเศษณ์"
  },
  {
    "id": "dlg-p5-27",
    "grade": "P5",
    "situationTh": "บอกว่ากำลังจะฝนตกจึงควรพกร่ม",
    "dialogueEn": "A: The sky is very dark.\nB: ____",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "We should takes an umbrella.",
      "We should to take umbrella.",
      "We should take an umbrella.",
      "We should took an umbrella."
    ],
    "correctIndex": 2,
    "explanationTh": "ให้คำแนะนำใช้ should + กริยาช่องที่ 1 เช่น We should take ..."
  },
  {
    "id": "dlg-p5-28",
    "grade": "P5",
    "situationTh": "ถามจำนวนนักเรียนในห้อง",
    "dialogueEn": "A: How many students are there in your class?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "There is thirty-five students.",
      "They are in the classroom.",
      "My class is big.",
      "There are thirty-five students."
    ],
    "correctIndex": 3,
    "explanationTh": "ถามจำนวนใช้ How many ... are there? ตอบ There are + จำนวน + คำนามพหูพจน์"
  },
  {
    "id": "dlg-p5-29",
    "grade": "P5",
    "situationTh": "ขอบคุณเพื่อนที่ให้ของขวัญ",
    "dialogueEn": "A: Happy birthday! This present is for you.\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Thank you so much. I love it!",
      "You are welcome.",
      "I am sorry.",
      "Good luck!"
    ],
    "correctIndex": 0,
    "explanationTh": "เมื่อได้รับของขวัญ ขอบคุณด้วย Thank you so much. และบอกว่าชอบ I love it!"
  },
  {
    "id": "dlg-p5-30",
    "grade": "P5",
    "situationTh": "ถามว่าเพื่อนจะทำอะไรถ้าฝนตก",
    "dialogueEn": "A: What will you do if it rains tomorrow?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I stay at home yesterday.",
      "I will stay at home and read.",
      "I will stays at home.",
      "I am stay home if rain."
    ],
    "correctIndex": 1,
    "explanationTh": "ประโยคเงื่อนไขอนาคต: If + Present Simple, will + กริยาช่องที่ 1"
  },
  {
    "id": "dlg-p5-31",
    "grade": "P5",
    "situationTh": "บอกวิธีทำแซนด์วิชอย่างง่าย",
    "dialogueEn": "A: How do you make a sandwich?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yesterday I make sandwich.",
      "Sandwiches are delicious.",
      "First, put some cheese on the bread. Then, add tomato.",
      "I like cheese sandwiches."
    ],
    "correctIndex": 2,
    "explanationTh": "บอกขั้นตอนใช้ First, ... Then, ... และกริยาคำสั่งช่องที่ 1 เช่น put, add"
  },
  {
    "id": "dlg-p5-32",
    "grade": "P5",
    "situationTh": "โทรศัพท์ถามว่าเพื่อนอยู่บ้านไหม",
    "dialogueEn": "A: Hello, this is Ton. Is Nida at home?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yes, she does.",
      "Yes, I am Nida home.",
      "She at home is.",
      "Yes, she is. Just a moment, please."
    ],
    "correctIndex": 3,
    "explanationTh": "ตอบโทรศัพท์เมื่อคนอยู่บ้าน: Yes, she is. Just a moment, please. (รอสักครู่)"
  },
  {
    "id": "dlg-p6-01",
    "grade": "P6",
    "situationTh": "ขอเปลี่ยนสินค้าที่ซื้อผิดขนาด",
    "dialogueEn": "A: Excuse me. This shirt is too small. ____\nB: Of course. Do you have the receipt?",
    "questionTh": "ลูกค้าควรพูดว่าอย่างไร",
    "choices": [
      "Can I exchange it for a larger size?",
      "Can I exchanges it larger?",
      "Do I exchange yesterday?",
      "Is it exchange me?"
    ],
    "correctIndex": 0,
    "explanationTh": "ขอเปลี่ยนสินค้าใช้ Can I exchange it for ...? exchange แปลว่าแลกเปลี่ยน/เปลี่ยน"
  },
  {
    "id": "dlg-p6-02",
    "grade": "P6",
    "situationTh": "เสนอแนะวิธีประหยัดน้ำที่โรงเรียน",
    "dialogueEn": "A: We use too much water at school.\nB: ____",
    "questionTh": "ควรเสนอแนะว่าอย่างไร",
    "choices": [
      "Why do we not turns off tap?",
      "Why do we not turn off the tap while brushing our teeth?",
      "We turn off tap yesterday.",
      "Why we not turn tap?"
    ],
    "correctIndex": 1,
    "explanationTh": "เสนอแนะใช้ Why do we not + กริยาช่องที่ 1 ...? แปลว่าทำไมเราไม่...ล่ะ"
  },
  {
    "id": "dlg-p6-03",
    "grade": "P6",
    "situationTh": "แสดงความเห็นด้วยกับเพื่อน",
    "dialogueEn": "A: I think reading every day helps us learn new words.\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I agree you yesterday.",
      "I am agree with you.",
      "I agree with you. It also makes reading easier.",
      "Agreement is good."
    ],
    "correctIndex": 2,
    "explanationTh": "เห็นด้วยใช้ I agree with you. agree เป็นกริยา ไม่ใช้ am agree"
  },
  {
    "id": "dlg-p6-04",
    "grade": "P6",
    "situationTh": "โทรศัพท์อย่างเป็นทางการถึงสำนักงาน",
    "dialogueEn": "A: Good afternoon. ____\nB: Yes, speaking. How can I help you?",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Give me Mr. Chai now.",
      "Is Mr. Chai speak?",
      "I want Chai phone.",
      "May I speak to Mr. Chai, please?"
    ],
    "correctIndex": 3,
    "explanationTh": "โทรศัพท์อย่างสุภาพใช้ May I speak to ... , please?"
  },
  {
    "id": "dlg-p6-05",
    "grade": "P6",
    "situationTh": "ให้คำแนะนำเพื่อนที่ปวดฟัน",
    "dialogueEn": "A: I have a toothache.\nB: ____",
    "questionTh": "ควรแนะนำว่าอย่างไร",
    "choices": [
      "You should see a dentist as soon as possible.",
      "You should sees a dentist.",
      "You should to see dentist.",
      "You should saw a dentist."
    ],
    "correctIndex": 0,
    "explanationTh": "คำแนะนำใช้ should + กริยาช่องที่ 1 และ as soon as possible แปลว่าเร็วที่สุดเท่าที่ทำได้"
  },
  {
    "id": "dlg-p6-06",
    "grade": "P6",
    "situationTh": "ชวนเพื่อนไปทัศนศึกษาแต่เพื่อนไม่แน่ใจ",
    "dialogueEn": "A: Would you like to join the field trip?\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "I would loves to join.",
      "I would love to, but I need to ask my parents first.",
      "Yes, I join yesterday.",
      "No, field trips are join."
    ],
    "correctIndex": 1,
    "explanationTh": "ตอบรับแบบมีเงื่อนไขใช้ I would love to, but I need to ... first."
  },
  {
    "id": "dlg-p6-07",
    "grade": "P6",
    "situationTh": "ขอโทษที่ทำหนังสือเพื่อนหาย",
    "dialogueEn": "A: I am really sorry. I lost your book.\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "You are welcome.",
      "Thank you very much.",
      "Never mind. We can look for it together.",
      "Congratulations!"
    ],
    "correctIndex": 2,
    "explanationTh": "เมื่อเพื่อนขอโทษ ตอบปลอบใจว่า Never mind. แปลว่าไม่เป็นไร ช่างเถอะ"
  },
  {
    "id": "dlg-p6-08",
    "grade": "P6",
    "situationTh": "แสดงความยินดีที่เพื่อนชนะการแข่งขัน",
    "dialogueEn": "A: I won first prize in the speech contest!\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Good luck next year only.",
      "I am sorry to hear that.",
      "Never mind.",
      "Congratulations! You did a great job."
    ],
    "correctIndex": 3,
    "explanationTh": "แสดงความยินดีใช้ Congratulations! และชมว่า You did a great job."
  },
  {
    "id": "dlg-p6-09",
    "grade": "P6",
    "situationTh": "แสดงความเสียใจเมื่อเพื่อนไม่สบายหนัก",
    "dialogueEn": "A: My grandfather is in hospital.\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I am sorry to hear that. I hope he gets better soon.",
      "Congratulations to him.",
      "That is great news.",
      "You are welcome."
    ],
    "correctIndex": 0,
    "explanationTh": "แสดงความเห็นใจใช้ I am sorry to hear that. I hope he gets better soon."
  },
  {
    "id": "dlg-p6-10",
    "grade": "P6",
    "situationTh": "ถามความชอบระหว่างสองกิจกรรม",
    "dialogueEn": "A: Would you rather read a book or watch a film?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I would rather reads a book.",
      "I would rather read a book.",
      "I rather book than film yesterday.",
      "I am rather read."
    ],
    "correctIndex": 1,
    "explanationTh": "would rather + กริยาช่องที่ 1 ใช้บอกว่าอยากทำสิ่งหนึ่งมากกว่าอีกสิ่ง"
  },
  {
    "id": "dlg-p6-11",
    "grade": "P6",
    "situationTh": "ถามประสบการณ์เดินทางต่างประเทศ",
    "dialogueEn": "A: Have you ever travelled abroad?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "No, I do not ever travel abroad yesterday.",
      "No, I have never travel abroad.",
      "No, I have never travelled abroad.",
      "No, I am never abroad."
    ],
    "correctIndex": 2,
    "explanationTh": "ประสบการณ์ใช้ Present Perfect: have never + กริยาช่องที่ 3 เช่น travelled"
  },
  {
    "id": "dlg-p6-12",
    "grade": "P6",
    "situationTh": "ถามทางไปป้ายรถเมล์",
    "dialogueEn": "A: Excuse me. Where is the nearest bus stop?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Buses stop here yesterday.",
      "I take the bus to school.",
      "The bus is coming.",
      "It is across the road, in front of the market."
    ],
    "correctIndex": 3,
    "explanationTh": "บอกตำแหน่งใช้ across the road (ข้ามถนนไป) และ in front of (ด้านหน้า)"
  },
  {
    "id": "dlg-p6-13",
    "grade": "P6",
    "situationTh": "ถามค่าโดยสารรถแท็กซี่",
    "dialogueEn": "A: How much is the fare to the airport?\nB: ____",
    "questionTh": "คนขับควรตอบว่าอย่างไร",
    "choices": [
      "It is about three hundred baht.",
      "It is thirty kilometres.",
      "The airport is far.",
      "You can take a taxi."
    ],
    "correctIndex": 0,
    "explanationTh": "fare คือค่าโดยสาร ถาม How much is the fare to ...? ตอบจำนวนเงิน"
  },
  {
    "id": "dlg-p6-14",
    "grade": "P6",
    "situationTh": "บอกว่าเพิ่งทำการบ้านเสร็จ",
    "dialogueEn": "A: Have you finished your homework?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Yes, I have just finish it.",
      "Yes, I have just finished it.",
      "Yes, I just finishes it.",
      "Yes, I am just finished yesterday."
    ],
    "correctIndex": 1,
    "explanationTh": "เพิ่งทำเสร็จใช้ have just + กริยาช่องที่ 3 เช่น have just finished"
  },
  {
    "id": "dlg-p6-15",
    "grade": "P6",
    "situationTh": "ขอให้เพื่อนช่วยตรวจงานก่อนส่ง",
    "dialogueEn": "A: ____\nB: Sure. Let me read it now.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "Would you mind to check my work?",
      "Do you mind checks my work?",
      "Would you mind checking my work before I hand it in?",
      "Are you mind check work?"
    ],
    "correctIndex": 2,
    "explanationTh": "Would you mind + กริยาเติม -ing ใช้ขอร้องอย่างสุภาพ เช่น mind checking"
  },
  {
    "id": "dlg-p6-16",
    "grade": "P6",
    "situationTh": "แสดงความคิดเห็นเรื่องการบ้านมากเกินไป",
    "dialogueEn": "A: What do you think about homework?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "In my opinion homework yesterday.",
      "Opinion is homework useful.",
      "I think homework is think.",
      "In my opinion, a little homework is useful, but too much makes us tired."
    ],
    "correctIndex": 3,
    "explanationTh": "แสดงความคิดเห็นใช้ In my opinion, ... แล้วตามด้วยประโยคสมบูรณ์"
  },
  {
    "id": "dlg-p6-17",
    "grade": "P6",
    "situationTh": "ถามว่าเพื่อนเรียนภาษาอังกฤษมานานแค่ไหน",
    "dialogueEn": "A: How long have you studied English?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I have studied English for five years.",
      "I study English yesterday five years.",
      "I have study English since five years.",
      "I am studying English five years ago."
    ],
    "correctIndex": 0,
    "explanationTh": "ระยะเวลาถึงปัจจุบันใช้ have + กริยาช่องที่ 3 + for + ระยะเวลา เช่น for five years"
  },
  {
    "id": "dlg-p6-18",
    "grade": "P6",
    "situationTh": "บอกแผนถ้าสอบผ่าน",
    "dialogueEn": "A: What will you do if you pass the entrance exam?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I celebrate yesterday.",
      "I will celebrate with my family.",
      "I will celebrates with family.",
      "If I pass, I celebrates."
    ],
    "correctIndex": 1,
    "explanationTh": "เงื่อนไขอนาคต: If + Present Simple, will + กริยาช่องที่ 1"
  },
  {
    "id": "dlg-p6-19",
    "grade": "P6",
    "situationTh": "ขออนุญาตออกจากห้องประชุมก่อนเวลา",
    "dialogueEn": "A: Excuse me. ____\nB: Yes, of course.",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "May I leaves early?",
      "Do I leave early yesterday?",
      "May I leave early today, please?",
      "Am I leave early please?"
    ],
    "correctIndex": 2,
    "explanationTh": "ขออนุญาตใช้ May I + กริยาช่องที่ 1 เช่น May I leave early ...?"
  },
  {
    "id": "dlg-p6-20",
    "grade": "P6",
    "situationTh": "ถามว่าใครเป็นผู้ชนะการแข่งขันเมื่อวาน",
    "dialogueEn": "A: Who won the football match yesterday?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Our team wins yesterday.",
      "Our team is win two one.",
      "Winning is our team.",
      "Our school team won two to one."
    ],
    "correctIndex": 3,
    "explanationTh": "เหตุการณ์เมื่อวานใช้ Past Simple won (win → won)"
  },
  {
    "id": "dlg-p6-21",
    "grade": "P6",
    "situationTh": "เปรียบเทียบขั้นสุดของภูเขา",
    "dialogueEn": "A: Which is the highest mountain in Thailand?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "Doi Inthanon is the highest mountain in Thailand.",
      "Doi Inthanon is higher mountain Thailand.",
      "Doi Inthanon is most high mountain.",
      "Doi Inthanon highest than all."
    ],
    "correctIndex": 0,
    "explanationTh": "เปรียบเทียบขั้นสุดใช้ the + คำคุณศัพท์เติม -est เช่น the highest"
  },
  {
    "id": "dlg-p6-22",
    "grade": "P6",
    "situationTh": "บอกว่าหนังสือเล่มนี้เขียนโดยใคร",
    "dialogueEn": "A: Who wrote this story?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It written by writer yesterday.",
      "It was written by a famous Thai writer.",
      "It is write by a writer.",
      "A writer was wrote it."
    ],
    "correctIndex": 1,
    "explanationTh": "ประโยคถูกกระทำอดีตใช้ was + กริยาช่องที่ 3 เช่น was written by ..."
  },
  {
    "id": "dlg-p6-23",
    "grade": "P6",
    "situationTh": "ถามว่าเพื่อนกำลังจะทำอะไรหลังเลิกเรียน",
    "dialogueEn": "A: What are you doing after school today?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I meet friends yesterday after school.",
      "I am meet friends library.",
      "I am meeting my friends at the library.",
      "I meets friends after school today ago."
    ],
    "correctIndex": 2,
    "explanationTh": "แผนที่จัดไว้แล้วใช้ Present Continuous เช่น I am meeting ..."
  },
  {
    "id": "dlg-p6-24",
    "grade": "P6",
    "situationTh": "ปฏิเสธอาหารอย่างสุภาพเพราะอิ่มแล้ว",
    "dialogueEn": "A: Would you like some more rice?\nB: ____",
    "questionTh": "ควรตอบอย่างสุภาพว่าอย่างไร",
    "choices": [
      "No, I hate rice.",
      "Yes, I am full rice.",
      "No, thank you full is me.",
      "No, thank you. I am full."
    ],
    "correctIndex": 3,
    "explanationTh": "ปฏิเสธอย่างสุภาพใช้ No, thank you. I am full. (อิ่มแล้ว)"
  },
  {
    "id": "dlg-p6-25",
    "grade": "P6",
    "situationTh": "ถามว่าสินค้าลดราคาไหม",
    "dialogueEn": "A: Is this bag on sale?\nB: ____",
    "questionTh": "คนขายควรตอบว่าอย่างไร",
    "choices": [
      "Yes, it is twenty percent off today.",
      "Yes, it sells bags.",
      "No, the bag is blue.",
      "It is on the shelf yesterday."
    ],
    "correctIndex": 0,
    "explanationTh": "on sale แปลว่าลดราคา percent off คือลดร้อยละ เช่น twenty percent off"
  },
  {
    "id": "dlg-p6-26",
    "grade": "P6",
    "situationTh": "บอกว่าไม่ควรทิ้งขยะในแม่น้ำ",
    "dialogueEn": "A: Some people throw rubbish into the river.\nB: ____",
    "questionTh": "ควรพูดว่าอย่างไร",
    "choices": [
      "We must not to do that.",
      "We must not do that. It harms fish and other animals.",
      "We must not does that.",
      "We must not did that yesterday."
    ],
    "correctIndex": 1,
    "explanationTh": "ข้อห้ามใช้ must not + กริยาช่องที่ 1 เช่น We must not do that."
  },
  {
    "id": "dlg-p6-27",
    "grade": "P6",
    "situationTh": "ถามว่าเพื่อนอยากเป็นอะไรในอนาคต",
    "dialogueEn": "A: What do you want to be in the future?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I want be doctor help people yesterday.",
      "I am want to doctor.",
      "I want to be a doctor so that I can help sick people.",
      "Doctor is want me."
    ],
    "correctIndex": 2,
    "explanationTh": "want to be + อาชีพ และ so that ใช้บอกจุดประสงค์ แปลว่าเพื่อที่จะ"
  },
  {
    "id": "dlg-p6-28",
    "grade": "P6",
    "situationTh": "นัดหมายเปลี่ยนเวลาเรียนพิเศษ",
    "dialogueEn": "A: Can we change our lesson to Sunday morning?\nB: ____",
    "questionTh": "ครูควรตอบว่าอย่างไร",
    "choices": [
      "Yes, Sunday is a day.",
      "No, lessons are useful.",
      "I change yesterday Sunday.",
      "Yes, that works for me."
    ],
    "correctIndex": 3,
    "explanationTh": "ตอบรับการเปลี่ยนนัดใช้ That works for me. แปลว่าเวลานั้นสะดวกสำหรับฉัน"
  },
  {
    "id": "dlg-p6-29",
    "grade": "P6",
    "situationTh": "ถามว่าอากาศพรุ่งนี้จะเป็นอย่างไร",
    "dialogueEn": "A: What will the weather be like tomorrow?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "It will be cloudy with some rain in the afternoon.",
      "It is cloudy yesterday.",
      "Weather will cloudy rain.",
      "It will be cloud and rainy yesterday."
    ],
    "correctIndex": 0,
    "explanationTh": "พยากรณ์อากาศอนาคตใช้ It will be + คำคุณศัพท์ เช่น cloudy"
  },
  {
    "id": "dlg-p6-30",
    "grade": "P6",
    "situationTh": "บอกว่าเคยไปเชียงใหม่สองครั้ง",
    "dialogueEn": "A: How many times have you been to Chiang Mai?\nB: ____",
    "questionTh": "ควรตอบว่าอย่างไร",
    "choices": [
      "I have been there two time yesterday.",
      "I have been there twice.",
      "I go there twice ago.",
      "I am been there twice."
    ],
    "correctIndex": 1,
    "explanationTh": "ประสบการณ์จำนวนครั้งใช้ have been ... twice (สองครั้ง) เป็น Present Perfect"
  },
  {
    "id": "dlg-p6-31",
    "grade": "P6",
    "situationTh": "ขอคำแนะนำเรื่องการเตรียมสอบ",
    "dialogueEn": "A: How can I prepare for the entrance exam?\nB: ____",
    "questionTh": "ควรแนะนำว่าอย่างไร",
    "choices": [
      "You should makes a plan.",
      "You should to practise every day.",
      "You should make a study plan and practise a little every day.",
      "You should practised yesterday."
    ],
    "correctIndex": 2,
    "explanationTh": "คำแนะนำใช้ should + กริยาช่องที่ 1 สองกริยาเชื่อมด้วย and"
  },
  {
    "id": "dlg-p6-32",
    "grade": "P6",
    "situationTh": "ขอบคุณเพื่อนที่ช่วยติวหนังสือ",
    "dialogueEn": "A: Thanks for helping me revise for the test.\nB: ____",
    "questionTh": "เพื่อนควรตอบว่าอย่างไร",
    "choices": [
      "You are welcome yesterday.",
      "I am sorry for the test.",
      "Congratulations for revising.",
      "Any time. Good luck with your test!"
    ],
    "correctIndex": 3,
    "explanationTh": "ตอบรับคำขอบคุณอย่างเป็นกันเองใช้ Any time. และอวยพร Good luck!"
  }
];

/**
 * คลังข้อสอบตามระดับชั้นแบบสะสม: ป.4 ใช้เฉพาะข้อ ป.4,
 * ป.5 ใช้ข้อ ป.4 + ป.5 และ ป.6 ใช้ทุกข้อ
 */
export function dialoguePoolForGrade(grade: 'P4' | 'P5' | 'P6'): DialogueQuestion[] {
  if (grade === 'P4') return DIALOGUE_QUESTIONS.filter((q) => q.grade === 'P4');
  if (grade === 'P5') return DIALOGUE_QUESTIONS.filter((q) => q.grade === 'P4' || q.grade === 'P5');
  return [...DIALOGUE_QUESTIONS];
}
