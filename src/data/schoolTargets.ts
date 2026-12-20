import { TargetSchool } from '../types/exam';

/**
 * Validates that external URLs use safe HTTPS and blocks javascript:/data: schemes.
 */
export function isSafeHttpsUrl(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const NOW_ISO = '2026-01-01T00:00:00.000Z';

/**
 * Default Thai M.1 target schools referencing official .ac.th portals only.
 */
export const DEFAULT_TARGET_SCHOOLS: TargetSchool[] = [
  {
    id: 'school-sk-m1',
    schoolName: 'โรงเรียนสวนกุหลาบวิทยาลัย',
    program: 'ห้องเรียนปกติ / ห้องเรียนพิเศษ (Gifted / EP)',
    examSubjects: ['math', 'science', 'english', 'thai', 'social'],
    subjectWeights: {},
    admissionCriteria: 'ตรวจสอบเกณฑ์และสัดส่วนคะแนนจากประกาศรับสมัครประจำปีของโรงเรียนโดยตรง',
    applicationDates: 'ตรวจสอบจากเว็บไซต์ทางการของโรงเรียน',
    examDate: 'ตรวจสอบจากประกาศ สพฐ. / โรงเรียน',
    officialSourceUrl: 'https://www.sk.ac.th',
    verificationStatus: 'official_portal_only',
    selected: true,
    notes: 'แนะนำติดตามประกาศรับสมัครรอบห้องเรียนพิเศษและรอบห้องเรียนปกติแยกกัน',
    updatedAt: NOW_ISO,
  },
  {
    id: 'school-bordin-m1',
    schoolName: 'โรงเรียนบดินทรเดชา (สิงห์ สิงหเสนี)',
    program: 'ห้องเรียนปกติ / ห้องเรียนพิเศษวิทย์-คณิต',
    examSubjects: ['math', 'science', 'english', 'thai', 'social'],
    subjectWeights: {},
    admissionCriteria: 'ตรวจสอบเกณฑ์รับสมัครและเงื่อนไขเขตพื้นที่บริการจากเว็บไซต์ทางการ',
    applicationDates: 'ตรวจสอบจากเว็บไซต์ทางการของโรงเรียน',
    examDate: 'ตรวจสอบจากประกาศ สพฐ. / โรงเรียน',
    officialSourceUrl: 'https://www.bodin.ac.th',
    verificationStatus: 'official_portal_only',
    selected: false,
    notes: 'เน้นพื้นฐานคณิต วิทย์ และภาษาอังกฤษระดับแข่งขัน',
    updatedAt: NOW_ISO,
  },
  {
    id: 'school-samsen-m1',
    schoolName: 'โรงเรียนสามเสนวิทยาลัย',
    program: 'ห้องเรียนปกติ / MSEP / EP / Gifted',
    examSubjects: ['math', 'science', 'english', 'thai', 'social'],
    subjectWeights: {},
    admissionCriteria: 'ตรวจสอบคุณสมบัติเกรดเฉลี่ยและวิชาสอบตามแผนการเรียนจากประกาศทางการ',
    applicationDates: 'ตรวจสอบจากเว็บไซต์ทางการของโรงเรียน',
    examDate: 'ตรวจสอบจากประกาศ สพฐ. / โรงเรียน',
    officialSourceUrl: 'https://www.samsenwit.ac.th',
    verificationStatus: 'official_portal_only',
    selected: false,
    notes: 'เตรียมความพร้อมทั้งโจทย์ประยุกต์และการบริหารเวลา',
    updatedAt: NOW_ISO,
  },
  {
    id: 'school-satitpatumwan-m1',
    schoolName: 'โรงเรียนสาธิตมหาวิทยาลัยศรีนครินทรวิโรฒ ปทุมวัน',
    program: 'หลักสูตรปกติ / EPTS',
    examSubjects: ['math', 'science', 'english', 'thai', 'social', 'aptitude'],
    subjectWeights: {},
    admissionCriteria: 'ตรวจสอบประกาศรับสมัครและแนวข้อสอบความถนัดจากเว็บไซต์ทางการของโรงเรียน',
    applicationDates: 'ตรวจสอบจากเว็บไซต์ทางการของโรงเรียน',
    examDate: 'ตรวจสอบจากประกาศโรงเรียนสาธิต ปทุมวัน',
    officialSourceUrl: 'https://www.satitpatumwan.ac.th',
    verificationStatus: 'official_portal_only',
    selected: false,
    notes: 'ควรฝึกโจทย์วิเคราะห์เหตุผลและความถนัดเพิ่มเติม',
    updatedAt: NOW_ISO,
  },
  {
    id: 'school-horwang-m1',
    schoolName: 'โรงเรียนหอวัง',
    program: 'ห้องเรียนปกติ / Gifted / EP',
    examSubjects: ['math', 'science', 'english', 'thai', 'social'],
    subjectWeights: {},
    admissionCriteria: 'ตรวจสอบรายละเอียดระเบียบการรับสมัครประจำปีจากเว็บไซต์โรงเรียนหอวัง',
    applicationDates: 'ตรวจสอบจากเว็บไซต์ทางการของโรงเรียน',
    examDate: 'ตรวจสอบจากประกาศ สพฐ. / โรงเรียน',
    officialSourceUrl: 'https://www.horwang.ac.th',
    verificationStatus: 'official_portal_only',
    selected: false,
    notes: 'ทบทวนครบ 5 วิชาหลักตามหลักสูตรแกนกลาง ป.6',
    updatedAt: NOW_ISO,
  },
];
