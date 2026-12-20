/**
 * Official 2570 (2027) Thai M.1 Entrance (สพฐ.) & O-NET P.6 (Academic Year 2569)
 * Exam Schedule, Paper-Pencil Timetable, and Exam-Day Readiness Checklist.
 */

export interface OfficialExamRound2570 {
  id: 'onet_p6' | 'm1_gifted' | 'm1_special_purpose' | 'm1_general';
  titleTh: string;
  subtitleTh: string;
  agencyTh: string;
  /** ISO date (YYYY-MM-DD) used for 1-click countdown target setting */
  examDateIso: string;
  examDateDisplayTh: string;
  applicationWindowTh: string;
  milestones: ReadonlyArray<{
    labelTh: string;
    dateTh: string;
  }>;
  accentTone: 'sky' | 'indigo' | 'emerald' | 'amber';
}

export const OFFICIAL_EXAM_ROUNDS_2570: readonly OfficialExamRound2570[] = [
  {
    id: 'onet_p6',
    titleTh: 'สอบ O-NET ป.6 (ปีการศึกษา 2569)',
    subtitleTh: 'จัดสอบแบบกระดาษ (Paper Pencil) 4 วิชาหลัก',
    agencyTh: 'สทศ.',
    examDateIso: '2027-01-30',
    examDateDisplayTh: 'เสาร์ที่ 30 มกราคม 2570',
    applicationWindowTh: 'ประกาศเลขที่นั่งสอบและสนามสอบ: 8 มกราคม 2570',
    milestones: [
      { labelTh: 'ประกาศเลขที่นั่งสอบ / สนามสอบ', dateTh: '8 ม.ค. 2570' },
      { labelTh: 'วันสอบ O-NET ป.6', dateTh: 'เสาร์ 30 ม.ค. 2570' },
      { labelTh: 'ประกาศผลสอบ O-NET', dateTh: '11 มี.ค. 2570' },
    ],
    accentTone: 'sky',
  },
  {
    id: 'm1_gifted',
    titleTh: '1. รอบห้องเรียนพิเศษ ม.1 (Gifted / SMTE / EP)',
    subtitleTh: 'โรงเรียนสังกัด สพฐ. ปีการศึกษา 2570',
    agencyTh: 'สพฐ.',
    examDateIso: '2027-02-27',
    examDateDisplayTh: 'เสาร์ที่ 27 กุมภาพันธ์ 2570',
    applicationWindowTh: 'รับสมัคร: 18–22 กุมภาพันธ์ 2570',
    milestones: [
      { labelTh: 'รับสมัคร', dateTh: '18–22 ก.พ. 2570' },
      { labelTh: 'สอบคัดเลือก', dateTh: 'เสาร์ 27 ก.พ. 2570' },
      { labelTh: 'ประกาศผล', dateTh: 'ภายใน 4 มี.ค. 2570' },
      { labelTh: 'รายงานตัว', dateTh: 'ภายใน 5 มี.ค. 2570' },
      { labelTh: 'มอบตัว', dateTh: '6 มี.ค. 2570' },
    ],
    accentTone: 'indigo',
  },
  {
    id: 'm1_special_purpose',
    titleTh: '3. โรงเรียนวัตถุประสงค์พิเศษ ม.1',
    subtitleTh: 'เช่น วิทยาศาสตร์จุฬาภรณราชวิทยาลัย / มหิดลวิทยานุสรณ์',
    agencyTh: 'สพฐ. / พิเศษ',
    examDateIso: '2027-03-06',
    examDateDisplayTh: 'เสาร์ที่ 6 มีนาคม 2570',
    applicationWindowTh: 'รับสมัคร: 24–28 กุมภาพันธ์ 2570',
    milestones: [
      { labelTh: 'รับสมัคร', dateTh: '24–28 ก.พ. 2570' },
      { labelTh: 'สอบคัดเลือก ม.1', dateTh: '6 มี.ค. 2570' },
      { labelTh: 'ประกาศผล รายงานตัว และมอบตัว', dateTh: 'ภายใน 13 มี.ค. 2570' },
    ],
    accentTone: 'emerald',
  },
  {
    id: 'm1_general',
    titleTh: '2. รอบห้องเรียนทั่วไป / ห้องเรียนปกติ ม.1',
    subtitleTh: 'โรงเรียนสังกัด สพฐ. ปีการศึกษา 2570 (รวมความสามารถพิเศษ)',
    agencyTh: 'สพฐ.',
    examDateIso: '2027-03-27',
    examDateDisplayTh: 'เสาร์ที่ 27 มีนาคม 2570',
    applicationWindowTh: 'รับสมัคร: 17–21 มีนาคม 2570 (ความสามารถพิเศษ 17–18 มี.ค. 2570)',
    milestones: [
      { labelTh: 'รับสมัคร (ความสามารถพิเศษ 17–18 มี.ค.)', dateTh: '17–21 มี.ค. 2570' },
      { labelTh: 'สอบคัดเลือก', dateTh: 'เสาร์ 27 มี.ค. 2570' },
      { labelTh: 'ประกาศผล', dateTh: 'ภายใน 31 มี.ค. 2570' },
      { labelTh: 'รายงานตัว', dateTh: 'ภายใน 1 เม.ย. 2570' },
      { labelTh: 'มอบตัว', dateTh: '3 เม.ย. 2570' },
    ],
    accentTone: 'amber',
  },
] as const;

export interface OnetSubjectSlot {
  subjectTh: string;
  formatTh: string;
  timeRangeTh: string;
  durationMin: number;
}

export const ONET_P6_TIMETABLE_2570: readonly OnetSubjectSlot[] = [
  { subjectTh: 'คณิตศาสตร์', formatTh: 'ปรนัย + ระบายคำตอบ', timeRangeTh: '09.00–10.00 น.', durationMin: 60 },
  { subjectTh: 'ภาษาไทย', formatTh: 'ปรนัยและอัตนัย', timeRangeTh: '10.30–12.00 น.', durationMin: 90 },
  { subjectTh: 'วิทยาศาสตร์', formatTh: 'ปรนัย', timeRangeTh: '13.30–14.30 น.', durationMin: 60 },
  { subjectTh: 'ภาษาอังกฤษ', formatTh: 'ปรนัย', timeRangeTh: '15.00–16.00 น.', durationMin: 60 },
] as const;

export const EXAM_DAY_CHECKLIST_2570: readonly { id: string; textTh: string; critical?: boolean }[] = [
  { id: 'pencil_2b', textTh: 'ดินสอดำ 2B (เหลาพร้อมใช้อย่างน้อย 2 แท่ง) + ยางลบ + กบเหลา' },
  { id: 'pen_sign', textTh: 'ปากกาสำหรับเซ็นชื่อเข้าห้องสอบ' },
  {
    id: 'id_card',
    textTh: 'บัตรประจำตัวประชาชนตัวจริง หรือบัตรราชการที่มีรูปถ่าย',
    critical: true,
  },
  {
    id: 'watch_rule',
    textTh: 'ใส่ได้เฉพาะนาฬิกาธรรมดาเท่านั้น — ห้ามสวม Smartwatch เข้าห้องสอบ',
    critical: true,
  },
  {
    id: 'late_rule',
    textTh: 'ไปถึงสนามสอบก่อนเวลา: สายเกิน 30 นาทีหมดสิทธิ์สอบวิชานั้น และต้องรอจนหมดเวลา',
    critical: true,
  },
] as const;
