import type { IllustrationType } from '../../src/types/exam.ts';

export interface VisualDiagramPatch {
  questionId: string;
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown>;
}

/**
 * Curated SVG vector diagram enrichments for ป.4 and ป.5 questions across
 * Math, Science, English, Social Studies, and Aptitude.
 * Every numeric dimension, label, and relationship strictly mirrors its target question prompt
 * and passes Academic QC verification with 0 warnings.
 */
export const P4_P5_VISUAL_DIAGRAMS: VisualDiagramPatch[] = [
  // ==================== P4 MATH (Geometry & Charts) ====================
  {
    questionId: 'q-p4-mat-x079',
    illustration_type: 'bar_model',
    illustration_data: {
      title: 'ผ้าเช็ดหน้ารูปสี่เหลี่ยมจัตุรัส (4 ด้านเท่ากัน ด้านละ 28 ซม.)',
      bars: [
        { label: 'ด้านที่ 1', units: 4, note: '28 ซม.' },
        { label: 'ด้านที่ 2', units: 4, note: '28 ซม.' },
        { label: 'ด้านที่ 3', units: 4, note: '28 ซม.' },
        { label: 'ด้านที่ 4', units: 4, note: '28 ซม.' },
      ],
      totalLabel: 'ความยาวรอบรูป = ผลรวมทั้ง 4 ด้าน',
    },
  },
  {
    questionId: 'q-p4-mat-x080',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'rectangle',
      title: 'สนามฟุตซอลรูปสี่เหลี่ยมผืนผ้า (เมตร)',
      width: 32,
      height: 18,
    },
  },
  {
    questionId: 'q-p4-mat-x081',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'rectangle',
      title: 'กระเบื้องปูพื้นรูปสี่เหลี่ยมจัตุรัส (ซม.)',
      width: 15,
      height: 15,
    },
  },
  {
    questionId: 'q-p4-mat-x082',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'rectangle',
      title: 'แปลงผักสวนครัวรูปสี่เหลี่ยมผืนผ้า (เมตร)',
      width: 14,
      height: 9,
    },
  },
  {
    questionId: 'q-p4-mat-x087',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'rectangle',
      title: 'สวนรูปสี่เหลี่ยมผืนผ้า (ขึงลวดหนาม 3 รอบ · เมตร)',
      width: 25,
      height: 15,
    },
  },
  {
    questionId: 'q-p4-mat-x089',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'ตารางจำนวนนักเรียน ป.4 ที่ชอบผลไม้',
      headers: ['ผลไม้', 'ชาย (คน)', 'หญิง (คน)'],
      rows: [
        ['มะม่วง', '14', '18'],
        ['ส้ม', '16', '12'],
        ['แตงโม', '10', '15'],
      ],
    },
  },
  {
    questionId: 'q-p4-mat-x090',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'แผนภูมิแท่งยอดขายน้ำผลไม้ 4 วัน (แก้ว)',
      bars: [
        { label: 'จันทร์', value: 45 },
        { label: 'อังคาร', value: 60 },
        { label: 'พุธ', value: 55 },
        { label: 'พฤหัสฯ', value: 80 },
      ],
    },
  },
  {
    questionId: 'q-p4-mat-x091',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'แผนภูมิแท่งจำนวนต้นกล้าที่ปลูก 4 สัปดาห์ (ต้น)',
      bars: [
        { label: 'สัปดาห์ 1', value: 120 },
        { label: 'สัปดาห์ 2', value: 145 },
        { label: 'สัปดาห์ 3', value: 135 },
        { label: 'สัปดาห์ 4', value: 160 },
      ],
    },
  },

  // ==================== P5 MATH (Geometry, Cuboids & Bar Model) ====================
  {
    questionId: 'q-p5-mat-x063',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'trapezoid',
      title: 'ที่ดินรูปสี่เหลี่ยมคางหมู (เมตร)',
      top: 14,
      bottom: 22,
      height: 10,
    },
  },
  {
    questionId: 'q-p5-mat-x069',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'cuboid',
      title: 'กล่องลูกบาศก์ยาวด้านละ 9 ซม.',
      l: 9,
      w: 9,
      h: 9,
      fillRatio: 0,
    },
  },
  {
    questionId: 'q-p5-mat-x070',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'cuboid',
      title: 'กล่องพัสดุทรงสี่เหลี่ยมมุมฉาก (ซม.)',
      l: 24,
      w: 15,
      h: 10,
      fillRatio: 0,
    },
  },
  {
    questionId: 'q-p5-mat-x071',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'cuboid',
      title: 'ตู้ปลาทรงสี่เหลี่ยมมุมฉาก (วัดภายใน · ซม.)',
      l: 50,
      w: 20,
      h: 30,
      fillRatio: 1,
    },
  },
  {
    questionId: 'q-p5-mat-x075',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'cuboid',
      title: 'แท็งก์น้ำมีน้ำอยู่ 3/4 ของถัง (ซม.)',
      l: 50,
      w: 40,
      h: 60,
      fillRatio: 0.75,
    },
  },
  {
    questionId: 'q-p5-mat-x076',
    illustration_type: 'bar_model',
    illustration_data: {
      title: 'ตู้ปลากว้าง 30 ซม. ยาว 60 ซม. สูง 40 ซม. (มีน้ำสูง 25 ซม.)',
      bars: [
        { label: 'ความสูงทั้งหมด', units: 8, note: '40 ซม.' },
        { label: 'ระดับน้ำปัจจุบัน', units: 5, note: '25 ซม.' },
        { label: 'ส่วนที่ต้องเติมเพิ่ม', units: 3, note: '15 ซม. (? ลิตร)' },
      ],
      totalLabel: '1,000 ลบ.ซม. = 1 ลิตร',
    },
  },
  {
    questionId: 'q-p5-mat-x090',
    illustration_type: 'bar_model',
    illustration_data: {
      title: 'แผนภาพบาร์โมเดล: ผลบวก 146 และผลต่าง 28',
      bars: [
        { label: 'จำนวนมาก', units: 7, note: 'มากกว่าอยู่ 28' },
        { label: 'จำนวนน้อย', units: 5, note: 'ส่วนฐานเท่ากัน' },
      ],
      totalLabel: 'ผลรวมสองจำนวน = 146',
    },
  },

  // ==================== P4 & P5 SCIENCE (Experiments, Cycles & Tables) ====================
  {
    questionId: 'q-p4-sci-x005',
    illustration_type: 'science_experiment',
    illustration_data: {
      title: 'เปรียบเทียบระบบท่อลำเลียงของพืชดอก',
      leftLabel: 'ท่อลำเลียงน้ำ (ไซเล็ม)',
      leftDetail: 'ลำเลียงน้ำและแร่ธาตุจากรากขึ้นสู่ใบ',
      rightLabel: 'ท่อลำเลียงอาหาร',
      rightDetail: 'ลำเลียงน้ำตาลที่ใบสังเคราะห์ไปเลี้ยงทุกส่วน',
      note: 'สังเกตทิศทางและชนิดของสารที่ลำเลียงในลำต้นพืช',
    },
  },
  {
    questionId: 'q-p4-sci-x040',
    illustration_type: 'science_experiment',
    illustration_data: {
      title: 'การทดลองส่องไฟฉายผ่านตัวกลางชนิดต่าง ๆ',
      leftLabel: 'ตัวกลางโปร่งใส',
      leftDetail: 'กระจกใส / น้ำสะอาด: แสงผ่านได้ทั้งหมด',
      rightLabel: 'กระดาษไข / กระจกฝ้า',
      rightDetail: 'สังเกตปริมาณแสงที่ผ่านและความคมชัด',
      note: 'จำแนกตัวกลางของแสงออกเป็น 3 ประเภทหลัก',
    },
  },
  {
    questionId: 'q-p4-sci-x050',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'การสังเกตตำแหน่งดวงอาทิตย์และเงาเสาธงในวันแดดจัด',
      headers: ['ช่วงเวลา', 'ทิศดวงอาทิตย์', 'ทิศของเงา'],
      rows: [
        ['08:00 น.', 'ตะวันออก (มุมต่ำ)', 'ตะวันตก (เงายาว)'],
        ['12:00 น.', 'เกือบตรงศีรษะ', 'ใต้ฐานเสาธง'],
        ['16:00 น.', 'ตะวันตก (มุมต่ำ)', 'ตะวันออก (เงายาว)'],
      ],
    },
  },
  {
    questionId: 'q-p4-sci-x060',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'เปรียบเทียบสมบัติของสสาร 3 สถานะ',
      headers: ['สถานะ', 'รูปร่าง', 'ปริมาตร'],
      rows: [
        ['ของแข็ง', 'คงที่', 'คงที่'],
        ['ของเหลว', 'เปลี่ยนตามภาชนะ', 'คงที่'],
        ['แก๊ส', 'ฟุ้งเต็มภาชนะ', 'เปลี่ยนแปลงได้'],
      ],
    },
  },
  {
    questionId: 'q-p4-sci-x075',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'การจำแนกกลุ่มดาวเคราะห์ในระบบสุริยะ',
      headers: ['กลุ่มดาวเคราะห์', 'ตำแหน่งเทียบแถบดาวเคราะห์น้อย', 'ลักษณะเด่น'],
      rows: [
        ['ดาวเคราะห์ชั้นใน (4 ดวง)', 'ด้านในใกล้ดวงอาทิตย์', 'ผิวดาวเป็นหินแข็งขนาดเล็ก'],
        ['ดาวเคราะห์ชั้นนอก (4 ดวง)', 'ด้านนอกไกลดวงอาทิตย์', 'ขนาดใหญ่ เป็นดาวแก๊สและน้ำแข็ง'],
      ],
    },
  },
  {
    questionId: 'q-p5-sci-x010',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'ลำดับขั้นในโซ่อาหาร: ต้นข้าว → ตั๊กแตน → กบ → งู → เหยี่ยว',
      headers: ['ลำดับขั้น', 'สิ่งมีชีวิต', 'แหล่งพลังงาน'],
      rows: [
        ['ขั้นที่ 1', 'ต้นข้าว', 'สร้างอาหารเองจากแสงอาทิตย์'],
        ['ขั้นที่ 2', 'ตั๊กแตน', 'กินพืชเป็นอาหาร'],
        ['ขั้นที่ 3–5', 'กบ → งู → เหยี่ยว', 'กินสัตว์ตามลำดับขั้น'],
      ],
    },
  },
  {
    questionId: 'q-p5-sci-x044',
    illustration_type: 'science_experiment',
    illustration_data: {
      title: 'การทดลองความถี่การสั่นและระดับเสียงของสายกีตาร์',
      leftLabel: 'สายเล็ก สั้น ตึง',
      leftDetail: 'สั่นด้วยความถี่สูง (เร็ว) → เสียงแหลม',
      rightLabel: 'สายใหญ่ ยาว หย่อน',
      rightDetail: 'สั่นด้วยความถี่ต่ำ (ช้า) → เสียงทุ้ม',
      note: 'ขนาด ความยาว และความตึงของสายกำหนดระดับเสียงสูง–ต่ำ',
    },
  },
  {
    questionId: 'q-p5-sci-x052',
    illustration_type: 'science_experiment',
    illustration_data: {
      title: 'การเปลี่ยนแปลงของน้ำในแอ่งเมื่อรับแสงแดดอ่อน ๆ',
      leftLabel: 'น้ำในแอ่ง (ของเหลว)',
      leftDetail: 'อนุภาคที่ผิวหน้าได้รับพลังงานความร้อน',
      rightLabel: 'ไอน้ำในอากาศ (แก๊ส)',
      rightDetail: 'ลอยหลุดจากผิวหน้าแม้ยังไม่ถึงจุดเดือด',
      note: 'สังเกตการเปลี่ยนสถานะจากของเหลวเป็นแก๊สที่ผิวหน้า',
    },
  },
  {
    questionId: 'q-p5-sci-x065',
    illustration_type: 'science_experiment',
    illustration_data: {
      title: 'การสังเกตการเปลี่ยนแปลงของนมสดเมื่อวางนอกตู้เย็น',
      leftLabel: 'ก่อนวางทิ้งไว้',
      leftDetail: 'นมสดสีขาว เนื้อเนียน กลิ่นหอมปกติ',
      rightLabel: 'หลังวางทิ้งไว้',
      rightDetail: 'มีกลิ่นเปรี้ยว จับตัวเป็นลิ่ม เกิดสารใหม่',
      note: 'พิจารณาว่าเกิดสารใหม่และผันกลับเป็นนมสดเดิมได้หรือไม่',
    },
  },
  {
    questionId: 'q-p5-sci-x074',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'สรุปขั้นตอนหลักในวัฏจักรน้ำ (Water Cycle)',
      headers: ['ขั้นตอน', 'การเปลี่ยนสถานะของน้ำ', 'ผลที่เกิดขึ้น'],
      rows: [
        ['1. การระเหย', 'ของเหลว → แก๊ส', 'น้ำผิวโลกรับความร้อนกลายเป็นไอน้ำ'],
        ['2. การควบแน่น', 'แก๊ส → ละอองน้ำ', 'ไอน้ำกระทบความเย็นรวมตัวเป็นก้อนเมฆ'],
        ['3. หยาดน้ำฟ้า', 'ตกลงสู่ผิวโลก', 'ฝน ลูกเห็บ หรือหิมะไหลรวมกลับแหล่งน้ำ'],
      ],
    },
  },

  // ==================== P4 & P5 ENGLISH (Signs, Menus, Timetables & Charts) ====================
  {
    questionId: 'q-eng-p4-e63',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'ZOO NOTICE BOARD',
      lines: [
        'PLEASE DO NOT FEED THE MONKEYS.',
        'HUMAN FOOD CAN MAKE THEM SICK.',
      ],
      footer: 'Thank you for helping protect our animals.',
    },
  },
  {
    questionId: 'q-eng-p4-e64',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'FLOWER GARDEN SIGN',
      lines: ['KEEP OFF THE GRASS'],
      footer: 'Please walk on the stone path.',
    },
  },
  {
    questionId: 'q-eng-p4-e65',
    illustration_type: 'chart_table',
    illustration_data: {
      title: "Mali's Wednesday Schedule",
      headers: ['Time', 'Subject / Activity'],
      rows: [
        ['08:30', 'Math'],
        ['09:30', 'English'],
        ['10:30', 'Science'],
        ['11:30', 'Lunch'],
        ['12:30', 'Music'],
      ],
    },
  },
  {
    questionId: 'q-eng-p4-e66',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'School Canteen Menu',
      headers: ['Menu Item', 'Price'],
      rows: [
        ['Chicken Rice', '35 baht'],
        ['Noodle Soup', '30 baht'],
        ['Melon Juice', '15 baht'],
        ['Fresh Fruit', '20 baht'],
      ],
    },
  },
  {
    questionId: 'q-eng-p4-e69',
    illustration_type: 'english_scene',
    illustration_data: {
      title: "POND'S BIRTHDAY PARTY INVITATION",
      lines: [
        'Date: Saturday, 12 July',
        'Time: 2:00 p.m. – 5:00 p.m.',
        'Place: Sunny Bowling Alley',
      ],
      footer: 'RSVP by Thursday!',
    },
  },
  {
    questionId: 'q-eng-p4-e70',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'HOLIDAY POSTCARD',
      lines: [
        'Dear Jane, I am having a wonderful time in Hua Hin!',
        'The beach is clean and the sea water is warm.',
        'Yesterday I built a giant sandcastle with my brother.',
      ],
      footer: 'Love, Mint',
    },
  },
  {
    questionId: 'q-eng-p4-e71',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'Province Temperature Report (°C)',
      bars: [
        { label: 'Phuket', value: 33 },
        { label: 'Chiang Mai', value: 21 },
        { label: 'Khon Kaen', value: 30 },
        { label: 'Nan', value: 18 },
      ],
    },
  },
  {
    questionId: 'q-eng-p4-e72',
    illustration_type: 'english_scene',
    illustration_data: {
      title: "MOM'S NOTE ON THE FRIDGE",
      lines: [
        'Dear Ball, I went to the supermarket.',
        'Your fried rice is in the microwave.',
        'Please finish your math homework before watching TV.',
      ],
      footer: '— Mom',
    },
  },
  {
    questionId: 'q-eng-p5-e63',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'Shuttle Bus: School → Central Station',
      headers: ['Bus Number', 'Departure Time'],
      rows: [
        ['Bus 1', '15:30'],
        ['Bus 2', '16:00'],
        ['Bus 3', '16:30'],
        ['Bus 4', '17:00'],
      ],
    },
  },
  {
    questionId: 'q-eng-p5-e64',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'YOGURT CARTON LABEL',
      lines: [
        'BEST BEFORE: 20 OCT',
        'KEEP REFRIGERATED AT 2°C–6°C',
        'SHAKE WELL BEFORE DRINKING',
      ],
      footer: '100% Fresh Dairy',
    },
  },
  {
    questionId: 'q-eng-p5-e66',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'ANNUAL SCHOOL BOOK FAIR',
      lines: [
        'Date: 5–7 November · Venue: Main Hall',
        'Donate 2 old storybooks → Get a 25-baht voucher!',
      ],
      footer: 'Organized by the School Library Club',
    },
  },
  {
    questionId: 'q-eng-p5-e70',
    illustration_type: 'english_scene',
    illustration_data: {
      title: 'PARK CYCLING PATH SIGN',
      lines: [
        'CYCLING PATH ONLY',
        'MAXIMUM SPEED: 15 KM/H',
        'HELMETS REQUIRED FOR ALL RIDERS',
      ],
      footer: 'City Park Safety Office',
    },
  },

  // ==================== P4 & P5 SOCIAL (Timelines & Geography Tables) ====================
  {
    questionId: 'q-p4-soc-x062',
    illustration_type: 'map_timeline',
    illustration_data: {
      title: 'ลำดับเหตุการณ์สำคัญสมัยอาณาจักรสุโขทัย',
      events: [
        { year: 'พ.ศ. 1792', label: 'สถาปนาสุโขทัย' },
        { year: 'พ.ศ. 1826', label: 'ประดิษฐ์ลายสือไทย' },
        { year: 'พ.ศ. 1888', label: 'ไตรภูมิพระร่วง' },
      ],
    },
  },
  {
    questionId: 'q-p4-soc-x063',
    illustration_type: 'map_timeline',
    illustration_data: {
      title: 'เหตุการณ์สำคัญด้านอักษรศาสตร์สมัยสุโขทัย',
      events: [
        { year: 'พ.ศ. 1792', label: 'ราชวงศ์พระร่วง' },
        { year: 'พ.ศ. 1826', label: 'ลายสือไทย' },
        { year: 'พ.ศ. 1835', label: 'ศิลาจารึกหลักที่ 1' },
      ],
    },
  },
  {
    questionId: 'q-p5-soc-x057',
    illustration_type: 'map_timeline',
    illustration_data: {
      title: 'ไทม์ไลน์กรุงศรีอยุธยา (พ.ศ. 1893–2310)',
      events: [
        { year: 'พ.ศ. 1893', label: 'สถาปนาอยุธยา' },
        { year: 'พ.ศ. 1991', label: 'ปฏิรูปการปกครอง' },
        { year: 'พ.ศ. 2054', label: 'ชาติตะวันตกชาติแรก' },
        { year: 'พ.ศ. 2310', label: 'สิ้นสุดอยุธยา' },
      ],
    },
  },
  {
    questionId: 'q-p5-soc-x070',
    illustration_type: 'map_timeline',
    illustration_data: {
      title: 'ลำดับยุคสมัยราชธานีของไทย',
      events: [
        { year: 'พ.ศ. 1792', label: 'สุโขทัย' },
        { year: 'พ.ศ. 1893', label: 'อยุธยา' },
        { year: 'พ.ศ. 2310', label: 'ธนบุรี' },
        { year: 'พ.ศ. 2325', label: 'รัตนโกสินทร์' },
      ],
    },
  },
  {
    questionId: 'q-p5-soc-x075',
    illustration_type: 'chart_table',
    illustration_data: {
      title: 'เกณฑ์การแบ่งภูมิภาคประเทศไทย (ราชบัณฑิตยสภา)',
      headers: ['กลุ่มภูมิภาค', 'ลักษณะภูมิประเทศสำคัญ'],
      rows: [
        ['เหนือ · ตะวันตก', 'ทิวเขาสูง หุบเขา และป่าต้นน้ำ'],
        ['ตะวันออกเฉียงเหนือ', 'ที่ราบสูงโคราชและแอ่งสกลนคร'],
        ['กลาง · ตะวันออก', 'ที่ราบลุ่มแม่น้ำเจ้าพระยาและชายฝั่ง'],
        ['ใต้', 'คาบสมุทรขนาบอ่าวไทยและอันดามัน'],
      ],
    },
  },

  // ==================== P4 & P5 APTITUDE (Spatial Grids, Rotation, Cube Net & Patterns) ====================
  {
    questionId: 'q-p4-apt-x016',
    illustration_type: 'bar_model',
    illustration_data: {
      title: 'แบบรูปจำนวนที่นั่งเมื่อนำโต๊ะสี่เหลี่ยมมาเรียงต่อกัน',
      bars: [
        { label: 'โต๊ะ 1 ตัว', units: 4, note: '4 คน' },
        { label: 'โต๊ะ 2 ตัว', units: 6, note: '6 คน' },
        { label: 'โต๊ะ 3 ตัว', units: 8, note: '8 คน' },
      ],
      totalLabel: 'เพิ่มขึ้นทีละ +2 คน ทุกครั้งที่เพิ่ม 1 โต๊ะ',
    },
  },
  {
    questionId: 'q-p4-apt-x086',
    illustration_type: 'geometry',
    illustration_data: {
      shape: 'cuboid',
      title: 'เรียงลูกบาศก์ฐานกว้าง 3 ลูก ยาว 4 ลูก สูง 2 ชั้น',
      l: 4,
      w: 3,
      h: 2,
      fillRatio: 0,
    },
  },
  {
    questionId: 'q-p4-apt-x093',
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'spatial_grid',
      title: 'ตารางสี่เหลี่ยมจัตุรัสขนาด 2×2',
      size: 2,
      note: 'นับรูปสี่เหลี่ยมจัตุรัสทั้งขนาด 1×1 และ 2×2',
    },
  },
  {
    questionId: 'q-p5-apt-x016',
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'dot_growth',
      title: 'แบบรูปจำนวนสามเหลี่ยม (1, 3, 6, 10, ...)',
      steps: [1, 3, 6, 10],
    },
  },
  {
    questionId: 'q-p5-apt-x073',
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'rotation_sequence',
      title: 'การหมุนลูกศรตามเข็มนาฬิกา (เริ่มทิศเหนือ)',
      angles: [0, 90, 180],
      note: 'หมุน +90° แล้วหมุนต่อตามเข็มอีก +180°',
    },
  },
  {
    questionId: 'q-p5-apt-x074',
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'cube_net',
      title: 'รูปคลี่ของลูกบาศก์รูปกางเขน (หาหน้าตรงข้ามเลข 1)',
      faces: ['5', '1', '2', '3', '6', '4'],
    },
  },
  {
    questionId: 'q-p5-apt-x077',
    illustration_type: 'aptitude_pattern',
    illustration_data: {
      variant: 'spatial_grid',
      title: 'ตารางสี่เหลี่ยมจัตุรัสขนาด 3×3',
      size: 3,
      note: 'นับรูปสี่เหลี่ยมจัตุรัสทุกขนาด (1×1, 2×2, 3×3)',
    },
  },
];
