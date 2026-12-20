import {
  AppDatabase,
  GRADE_LEVEL_FULL_LABELS,
  GRADE_LEVEL_LABELS,
  GRADE_LEVEL_ORDER,
  GradeLevel,
  SUBJECT_MAP,
  normalizeGradeLevel,
} from '../types/exam';
import { computePerformanceAnalytics } from './storageEngine';
import { APP_VERSION_TAG } from './appVersion';

type PerformanceAnalytics = ReturnType<typeof computePerformanceAnalytics>;

export interface GradeLevelProgressRow {
  grade: GradeLevel;
  label: string;
  fullLabel: string;
  bankTotal: number;
  attemptedQuestions: number;
  correctQuestions: number;
  accuracy: number;
  sessionsCount: number;
  coveragePct: number;
}

export interface DailyActivityPoint {
  dateKey: string; // YYYY-MM-DD in Asia/Bangkok
  shortLabel: string; // e.g. จ. 14
  dayNameTh: string;
  questionsAttempted: number;
  correctCount: number;
  accuracy: number;
  studyMinutes: number;
  sessionsCount: number;
}

export interface WeeklyActionItem {
  priority: 'เร่งด่วน' | 'เสริมความแม่น' | 'รักษาวินัย';
  title: string;
  detail: string;
}

export interface ParentWeeklySummaryData {
  rangeLabel: string;
  totalQuestionsLast7Days: number;
  accuracyLast7Days: number;
  studyMinutesLast7Days: number;
  activeDaysCount: number;
  sessionsLast7Days: number;
  gradeBreakdown: GradeLevelProgressRow[];
  dailyActivity: DailyActivityPoint[];
  actionPlan: WeeklyActionItem[];
  shareableLineSummary: string;
}

function toBangkokDateKey(dateInput: Date | string): string {
  const dt = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dt);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

const THAI_WEEKDAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export function computeParentWeeklySummary(
  db: AppDatabase,
  analytics: PerformanceAnalytics,
  studentDisplayName: string
): ParentWeeklySummaryData {
  // 1. Build questionId -> gradeLevel map + bank totals per grade
  const gradeByQuestionId = new Map<string, GradeLevel>();
  const bankTotalByGrade: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };

  for (const q of db.questions) {
    if (!q.active) continue;
    const g = normalizeGradeLevel(q.gradeLevel);
    gradeByQuestionId.set(q.id, g);
    bankTotalByGrade[g] += 1;
  }

  // 2. Grade-level accuracy & session breakdown across full history
  const gradeAgg: Record<
    GradeLevel,
    { attempted: number; correct: number; sessions: Set<string>; seenIds: Set<string> }
  > = {
    P4: { attempted: 0, correct: 0, sessions: new Set(), seenIds: new Set() },
    P5: { attempted: 0, correct: 0, sessions: new Set(), seenIds: new Set() },
    P6: { attempted: 0, correct: 0, sessions: new Set(), seenIds: new Set() },
  };

  for (const sess of db.history) {
    for (const att of Object.values(sess.attempts)) {
      if (att.isCorrect === null && att.selectedIndex === null && !att.textAnswer && !att.structuredAnswer) {
        continue;
      }
      const g = gradeByQuestionId.get(att.questionId) ?? 'P6';
      gradeAgg[g].attempted += 1;
      if (att.isCorrect === true) gradeAgg[g].correct += 1;
      gradeAgg[g].sessions.add(sess.id);
      gradeAgg[g].seenIds.add(att.questionId);
    }
  }

  const gradeBreakdown: GradeLevelProgressRow[] = GRADE_LEVEL_ORDER.map((grade) => {
    const agg = gradeAgg[grade];
    const bankTotal = bankTotalByGrade[grade];
    return {
      grade,
      label: GRADE_LEVEL_LABELS[grade],
      fullLabel: GRADE_LEVEL_FULL_LABELS[grade],
      bankTotal,
      attemptedQuestions: agg.attempted,
      correctQuestions: agg.correct,
      accuracy: agg.attempted > 0 ? Math.round((agg.correct / agg.attempted) * 100) : 0,
      sessionsCount: agg.sessions.size,
      coveragePct: bankTotal > 0 ? Math.min(100, Math.round((agg.seenIds.size / bankTotal) * 100)) : 0,
    };
  });

  // 3. Build 7-day rolling window in Asia/Bangkok timezone
  const now = new Date();
  const dayBuckets: DailyActivityPoint[] = [];
  const bucketMap = new Map<string, DailyActivityPoint>();

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dt = new Date(now.getTime() - offset * 86_400_000);
    const key = toBangkokDateKey(dt);
    // Compute weekday + day number in Bangkok
    const weekdayIdx = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Bangkok',
        weekday: 'short',
      })
        .format(dt)
        .replace(/^Sun.*/i, '0')
        .replace(/^Mon.*/i, '1')
        .replace(/^Tue.*/i, '2')
        .replace(/^Wed.*/i, '3')
        .replace(/^Thu.*/i, '4')
        .replace(/^Fri.*/i, '5')
        .replace(/^Sat.*/i, '6')
    );
    const dayNum = Number(key.split('-')[2] || '1');
    const dayNameTh = THAI_WEEKDAYS[Number.isFinite(weekdayIdx) ? weekdayIdx : 0] ?? 'วัน';
    const point: DailyActivityPoint = {
      dateKey: key,
      shortLabel: `${dayNameTh} ${dayNum}`,
      dayNameTh,
      questionsAttempted: 0,
      correctCount: 0,
      accuracy: 0,
      studyMinutes: 0,
      sessionsCount: 0,
    };
    dayBuckets.push(point);
    bucketMap.set(key, point);
  }

  let totalQuestionsLast7Days = 0;
  let totalCorrectLast7Days = 0;
  let totalSecLast7Days = 0;
  let sessionsLast7Days = 0;

  for (const sess of db.history) {
    const key = toBangkokDateKey(sess.completedAt || sess.startedAt);
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.sessionsCount += 1;
    bucket.questionsAttempted += sess.totalQuestions;
    bucket.correctCount += sess.score;
    bucket.studyMinutes += Math.max(1, Math.round(sess.elapsedSec / 60));

    sessionsLast7Days += 1;
    totalQuestionsLast7Days += sess.totalQuestions;
    totalCorrectLast7Days += sess.score;
    totalSecLast7Days += sess.elapsedSec;
  }

  for (const b of dayBuckets) {
    b.accuracy =
      b.questionsAttempted > 0 ? Math.round((b.correctCount / b.questionsAttempted) * 100) : 0;
  }

  const activeDaysCount = dayBuckets.filter((b) => b.questionsAttempted > 0).length;
  const accuracyLast7Days =
    totalQuestionsLast7Days > 0
      ? Math.round((totalCorrectLast7Days / totalQuestionsLast7Days) * 100)
      : 0;
  const studyMinutesLast7Days = Math.round(totalSecLast7Days / 60);

  // 4. Generate tailored 3-step Parent Weekly Action Plan
  const actionPlan: WeeklyActionItem[] = [];
  const weakestTopic = [...analytics.topicStats]
    .filter((t) => t.attempted > 0)
    .sort((a, b) => a.accuracy - b.accuracy)[0];
  if (weakestTopic) {
    const subjName = SUBJECT_MAP[weakestTopic.subject]?.nameTh ?? weakestTopic.subject;
    actionPlan.push({
      priority: 'เร่งด่วน',
      title: `อุดช่องโหว่วิชา${subjName} — เรื่อง "${weakestTopic.topic}"`,
      detail: `ความแม่นยำปัจจุบัน ${weakestTopic.accuracy}% (${weakestTopic.correct}/${weakestTopic.attempted} ข้อ) แนะนำให้ฝึกโหมดฝึก+คำใบ้ 10–15 ข้อ สัปดาห์นี้ 2 ครั้ง`,
    });
  } else {
    actionPlan.push({
      priority: 'เร่งด่วน',
      title: 'เริ่มชุดวัดระดับพื้นฐาน (Diagnostic) ครบทุกวิชา',
      detail: 'ให้ผู้เรียนทำแบบฝึกเริ่มต้น 15–20 ข้อในวิชาคณิตศาสตร์ วิทยาศาสตร์ และภาษาอังกฤษ เพื่อให้ระบบวิเคราะห์จุดอ่อนรายบทได้แม่นยำ',
    });
  }

  const weakestSubject = [...analytics.subjectStats]
    .filter((s) => s.attempted > 0)
    .sort((a, b) => a.accuracy - b.accuracy)[0];

  if (weakestSubject && weakestSubject.accuracy < 80) {
    actionPlan.push({
      priority: 'เสริมความแม่น',
      title: `ยกระดับวิชา${SUBJECT_MAP[weakestSubject.subject].nameTh} (ปัจจุบัน ${weakestSubject.accuracy}%)`,
      detail:
        weakestSubject.subject === 'english'
          ? 'เสริมการฝึกฟังและออกเสียงใน English Listening Studio วันละ 5 นาที ควบคู่ทำข้อสอบ Reading และ Grammar'
          : `ทบทวนข้อที่เคยตอบผิดในสมุดข้อผิดพลาด (Mistake Notebook) และฝึกจับเวลาทีละ 10 ข้อเพื่อลดการสะเพร่า`,
    });
  } else {
    actionPlan.push({
      priority: 'เสริมความแม่น',
      title: 'ขยายความท้าทายสู่โจทย์ระดับสอบเข้า ม.1 และ Gifted',
      detail: 'คะแนนเฉลี่ยทุกวิชาอยู่ในเกณฑ์ดี แนะนำให้สลับทำชุดจำลองสนามสอบจับเวลา 25–50 ข้อ สัปดาห์ละ 1 ชุดเพื่อสร้างความอึด',
    });
  }

  if (activeDaysCount < 4) {
    actionPlan.push({
      priority: 'รักษาวินัย',
      title: `เพิ่มความสม่ำเสมอจาก ${activeDaysCount} วัน/สัปดาห์ เป็นอย่างน้อย 5 วัน/สัปดาห์`,
      detail: 'ตั้งเป้าหมายสั้น ๆ วันละ 15–20 นาที (10–15 ข้อ) หลังทำการบ้าน เพื่อสร้างนิสัยการทบทวนอย่างต่อเนื่องโดยไม่เครียด',
    });
  } else {
    actionPlan.push({
      priority: 'รักษาวินัย',
      title: `ชื่นชมวินัยการฝึก (${activeDaysCount}/7 วัน · ${totalQuestionsLast7Days} ข้อในสัปดาห์นี้)`,
      detail: 'รักษามาตรฐานการฝึกสม่ำเสมอ พร้อมให้ผู้เรียนพักผ่อนให้เพียงพอและทบทวนเฉพาะข้อที่ปักธงไว้ในวันหยุดสุดสัปดาห์',
    });
  }

  const firstDay = dayBuckets[0]?.shortLabel ?? '';
  const lastDay = dayBuckets[dayBuckets.length - 1]?.shortLabel ?? '';
  const rangeLabel = `${firstDay} – ${lastDay}`;

  // 5. Build clean LINE / Family Chat copyable text summary
  const gradeLines = gradeBreakdown
    .map(
      (g) =>
        `• ${g.label}: ทำแล้ว ${g.attemptedQuestions} ข้อ · แม่นยำ ${g.accuracy}% (ครอบคลุม ${g.coveragePct}% จาก ${g.bankTotal} ข้อ)`
    )
    .join('\n');

  const planLines = actionPlan
    .map((item, i) => `${i + 1}. [${item.priority}] ${item.title}`)
    .join('\n');

  const shareableLineSummary = [
    `📊 สรุปผลการฝึกประจำสัปดาห์ (${rangeLabel})`,
    `ผู้เรียน: ${studentDisplayName}`,
    `────────────────────`,
    `✅ สัปดาห์นี้ทำไปแล้ว: ${totalQuestionsLast7Days} ข้อ (${sessionsLast7Days} ชุด · ${studyMinutesLast7Days} นาที)`,
    `🎯 ความแม่นยำ 7 วันล่าสุด: ${accuracyLast7Days}% (เข้าฝึก ${activeDaysCount}/7 วัน)`,
    `📈 ความพร้อมรวมทุกวิชา: ${analytics.overallAccuracy}% (${analytics.totalAttempts} ข้อสะสม)`,
    ``,
    `📚 สรุปแยกตามระดับชั้น (ป.4 – ป.6):`,
    gradeLines,
    ``,
    `🧭 แผนโฟกัสสัปดาห์ถัดไป:`,
    planLines,
    `────────────────────`,
    `SMART M.1 EXAM MASTER ${APP_VERSION_TAG}`,
  ].join('\n');

  return {
    rangeLabel,
    totalQuestionsLast7Days,
    accuracyLast7Days,
    studyMinutesLast7Days,
    activeDaysCount,
    sessionsLast7Days,
    gradeBreakdown,
    dailyActivity: dayBuckets,
    actionPlan,
    shareableLineSummary,
  };
}
