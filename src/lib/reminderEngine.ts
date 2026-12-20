import { AppDatabase } from '../types/exam';
import { getLocalDateKey } from './adaptiveEngine';
import { getBangkokTimeMinutes } from './dateUtils';
import { buildStudyPlanOverview } from './studyPlanner';

export type BrowserNotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export interface ActiveExamReminder {
  id: string;
  kind: 'daily_pretest' | 'exam_countdown';
  severity: 'urgent' | 'info';
  title: string;
  body: string;
  ctaLabel: string;
  targetModule: 'daily_pretest' | 'study_planner';
}

const NOTIFIED_DAILY_PREFIX = 'smart_m1_push_daily_';
const NOTIFIED_EXAM_PREFIX = 'smart_m1_push_exam_';
const DISMISSED_KEY_PREFIX = 'smart_m1_reminder_dismissed_';

const EXAM_MILESTONE_DAYS = new Set<number>([90, 60, 45, 30, 21, 14, 7, 5, 3, 2, 1, 0]);

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserNotificationPermissionState;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as BrowserNotificationPermissionState;
  } catch {
    return getBrowserNotificationPermission();
  }
}

export function sendBrowserNotification(title: string, body: string, tag?: string): boolean {
  if (getBrowserNotificationPermission() !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      tag: tag || 'smart-m1-exam-reminder',
      silent: false,
    });
    return true;
  } catch {
    return false;
  }
}

function parseTimeMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return 18 * 60;
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return h * 60 + m;
}

export function isReminderDismissedToday(reminderId: string): boolean {
  try {
    const today = getLocalDateKey();
    return localStorage.getItem(`${DISMISSED_KEY_PREFIX}${reminderId}_${today}`) === '1';
  } catch {
    return false;
  }
}

export function dismissReminderToday(reminderId: string): void {
  try {
    const today = getLocalDateKey();
    localStorage.setItem(`${DISMISSED_KEY_PREFIX}${reminderId}_${today}`, '1');
  } catch {
    // ignore storage quota errors
  }
}

export function evaluateExamReminders(
  db: AppDatabase,
  now: Date = new Date()
): {
  reminders: ActiveExamReminder[];
  daysRemaining: number;
  dailyCompletedToday: boolean;
  isDailyDueNow: boolean;
} {
  const today = getLocalDateKey(now);
  const dp = db.dailyPretest;
  const dailyCompletedToday = dp.lastCompletedDate === today;

  const currentMinutes = getBangkokTimeMinutes(now);
  const targetMinutes = parseTimeMinutes(dp.reminderTime || '18:00');
  const minutesDiff = currentMinutes - targetMinutes;
  // Trigger reminder from 15 minutes before scheduled time onward until completed
  const isDailyDueNow = Boolean(dp.reminderEnabled) && !dailyCompletedToday && minutesDiff >= -15;

  const overview = buildStudyPlanOverview(db, today);
  const daysRemaining = overview.daysRemaining;
  const reminders: ActiveExamReminder[] = [];

  if (isDailyDueNow) {
    const isPastTime = minutesDiff >= 0;
    reminders.push({
      id: `daily_${today}`,
      kind: 'daily_pretest',
      severity: isPastTime ? 'urgent' : 'info',
      title: isPastTime
        ? `ถึงเวลาทำ Daily Pretest ประจำวันแล้ว (${dp.reminderTime} น.)`
        : `อีกไม่กี่นาทีจะถึงเวลา Daily Pretest (${dp.reminderTime} น.)`,
      body: `ทำชุดอุ่นเครื่อง ${dp.defaultCount || 6} ข้อ ครบ 6 วิชา เพื่อรักษา Streak ${dp.currentStreak} วันของคุณ`,
      ctaLabel: 'เริ่ม Daily Pretest',
      targetModule: 'daily_pretest',
    });
  }

  if (daysRemaining >= 0 && (EXAM_MILESTONE_DAYS.has(daysRemaining) || daysRemaining <= 7)) {
    const urgencyLabel =
      daysRemaining === 0
        ? 'วันนี้คือวันสอบเข้า ม.1 ตามปฏิทิน 90-Day Planner!'
        : daysRemaining <= 7
          ? `โค้งสุดท้าย! เหลืออีกเพียง ${daysRemaining} วันถึงวันสอบจริง (${db.studyPlan.examDate})`
          : `นับถอยหลังวันสอบเข้า ม.1 — เหลืออีก ${daysRemaining} วัน (${db.studyPlan.examDate})`;
    reminders.push({
      id: `exam_countdown_${daysRemaining}_${today}`,
      kind: 'exam_countdown',
      severity: daysRemaining <= 7 ? 'urgent' : 'info',
      title: urgencyLabel,
      body: `แผน 90 วันอยู่ใน ${overview.activePhase.titleTh} · เป้าหมายวันนี้ ${overview.todayCompletedQuestions}/${overview.todayRecommendedQuestions} ข้อ`,
      ctaLabel: 'เปิดแผน 90 วัน',
      targetModule: 'study_planner',
    });
  }

  return {
    reminders,
    daysRemaining,
    dailyCompletedToday,
    isDailyDueNow,
  };
}

/**
 * Triggers real Browser Push Notifications once per day/milestone when permission is granted.
 */
export function dispatchScheduledBrowserNotifications(
  reminders: ActiveExamReminder[],
  now: Date = new Date()
): void {
  if (getBrowserNotificationPermission() !== 'granted') return;
  const today = getLocalDateKey(now);

  for (const rem of reminders) {
    const storageKey =
      rem.kind === 'daily_pretest'
        ? `${NOTIFIED_DAILY_PREFIX}${today}`
        : `${NOTIFIED_EXAM_PREFIX}${rem.id}`;
    try {
      if (localStorage.getItem(storageKey) === '1') continue;
      const sent = sendBrowserNotification(
        `SMART M.1 EXAM MASTER — ${rem.title}`,
        rem.body,
        rem.id
      );
      if (sent) {
        localStorage.setItem(storageKey, '1');
      }
    } catch {
      // ignore storage errors
    }
  }
}
