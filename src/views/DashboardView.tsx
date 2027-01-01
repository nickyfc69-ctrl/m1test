import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  BookOpen,
  Zap,
  AlertCircle,
  Clock,
  CheckCircle2,
  ArrowRight,
  Cloud,
  Flame,
  Calendar,
  Send,
  SlidersHorizontal,
  Trophy,
  Target,
  Bell,
  Award,
  BookMarked,
  Edit3,
  Check,
  TrendingUp,
  Gamepad2,
  Coins,
  Swords,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  AppDatabase,
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  Difficulty,
  ExamModeType,
  ExamSession,
  GRADE_LEVEL_FULL_LABELS,
  GRADE_LEVEL_LABELS,
  GRADE_LEVEL_ORDER,
  GradeLevel,
  ModuleKey,
  SUBJECTS,
  SUBJECT_MAP,
  StudentProfile,
  SubjectKey,
  normalizeGradeLevel,
} from '../types/exam';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatSeconds,
} from '../lib/storageEngine';
import {
  computeReadinessAssessment,
  getDueReviewEntries,
} from '../lib/adaptiveEngine';
import { computeP3MasteryReport } from '../lib/masteryEngine';
import { buildStudyPlanOverview } from '../lib/studyPlanner';
import { getBangkokDateKey, getBangkokWeekBounds } from '../lib/dateUtils';
import { summarizeSessionAttempts } from '../lib/reportMetrics';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  PET_IMAGE_SRC,
  getLevelInfo,
  loadArenaProfile,
} from '../lib/gameArenaEngine';
import { fetchEconomyMe, loadCachedEconomy } from '../lib/economyClient';
import { useDailyPretestStatus } from '../components/DailyPretestGate';

interface DashboardViewProps {
  db: AppDatabase;
  userId?: string;
  isAdminRole?: boolean;
  onNavigate: (mod: ModuleKey) => void;
  onStartQuickExam: (
    mode: 'exam' | 'practice' | 'speed',
    subject: SubjectKey | 'all',
    count: number
  ) => void;
  onStartFilteredExam?: (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    difficulty: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
  }) => void;
  onStartTargetedDrill?: (title: string, questionIds: string[]) => void;
  onResumeSession: (session: ExamSession) => void;
  onSubmitInterruptedSession?: (session: ExamSession) => void;
  onUpdateProfile?: (profile: StudentProfile) => void;
}

const WEEKLY_PRESETS = [35, 70, 100, 150] as const;

const SUBJECT_ACCENT_STYLES: Record<SubjectKey, { dot: string; softBg: string; text: string }> = {
  math: { dot: 'bg-sky-500', softBg: 'bg-sky-50/70', text: 'text-sky-800' },
  science: { dot: 'bg-emerald-500', softBg: 'bg-emerald-50/70', text: 'text-emerald-800' },
  english: { dot: 'bg-indigo-500', softBg: 'bg-indigo-50/70', text: 'text-indigo-800' },
  thai: { dot: 'bg-amber-500', softBg: 'bg-amber-50/70', text: 'text-amber-800' },
  social: { dot: 'bg-rose-500', softBg: 'bg-rose-50/70', text: 'text-rose-800' },
  aptitude: { dot: 'bg-teal-500', softBg: 'bg-teal-50/70', text: 'text-teal-800' },
};

function getDateKeyFromIso(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return getBangkokDateKey(d);
}

function countAnsweredInSession(session: ExamSession): number {
  return summarizeSessionAttempts(session).attemptedCount;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  userId = 'guest',
  isAdminRole = false,
  onNavigate,
  onStartQuickExam,
  onStartFilteredExam,
  onStartTargetedDrill,
  onResumeSession,
  onSubmitInterruptedSession,
  onUpdateProfile,
}) => {
  const arenaProfile = useMemo(() => loadArenaProfile(userId), [userId]);
  // เลเวล/เหรียญจากกระเป๋าเซิร์ฟเวอร์เท่านั้น (แคชล่าสุดก่อน แล้วดึงสดทับ)
  const [serverWallet, setServerWallet] = useState(() => loadCachedEconomy(userId)?.wallet ?? null);
  useEffect(() => {
    let alive = true;
    fetchEconomyMe(userId)
      .then((s) => { if (alive) setServerWallet(s.wallet); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);
  const arenaLevel = useMemo(
    () => getLevelInfo(serverWallet ? serverWallet.xp : arenaProfile.xp),
    [serverWallet, arenaProfile.xp]
  );
  const arenaCoins = serverWallet ? serverWallet.coins : arenaProfile.coins;
  const unclaimedQuests = useMemo(
    () => arenaProfile.dailyQuests.filter((q) => !q.claimed && q.progress >= q.target).length,
    [arenaProfile.dailyQuests]
  );
  const [petThumbFailed, setPetThumbFailed] = useState(false);
  const analytics = computePerformanceAnalytics(db);
  const readiness = computeReadinessAssessment(db);
  const p3Report = useMemo(() => computeP3MasteryReport(db), [db]);
  const planOverview = buildStudyPlanOverview(db);
  const today = getBangkokDateKey();
  // Server status is authoritative: once today's Daily Pretest is passed,
  // never invite a redo from a stale local record.
  const { status: dailyPretestStatus } = useDailyPretestStatus(!isAdminRole);
  const dailyDoneToday =
    db.dailyPretest.lastCompletedDate === today || Boolean(dailyPretestStatus?.passed);
  const dueReviewCount = getDueReviewEntries(db.wrongBook).length;
  const unmasteredWrongCount = Object.values(db.wrongBook).filter((w) => !w.mastered).length;
  const weakTopics = analytics.topicStats.filter((t) => t.status === 'weak');

  const currentGrade = normalizeGradeLevel(db.profile.grade);

  // Quick Subject, Grade & Difficulty Filter state
  const [filterGrade, setFilterGrade] = useState<GradeLevel | 'all'>(currentGrade);
  const [filterSubject, setFilterSubject] = useState<SubjectKey | 'all'>('all');
  const [filterDifficulty, setFilterDifficulty] = useState<Difficulty | 'all'>('all');
  const [filterMode, setFilterMode] = useState<'practice' | 'exam' | 'speed'>('practice');
  const [filterCount, setFilterCount] = useState<number>(10);

  useEffect(() => {
    setFilterGrade(currentGrade);
  }, [currentGrade]);

  // Weekly Exam Goal editing state
  const dailyGoalTarget = Math.max(5, Number(db.profile.dailyGoalQuestions) || 15);
  const weeklyGoalTarget = Math.max(
    15,
    Number(db.profile.weeklyGoalQuestions) || Math.max(70, dailyGoalTarget * 5)
  );
  const [editingWeeklyGoal, setEditingWeeklyGoal] = useState(false);
  const [weeklyGoalDraft, setWeeklyGoalDraft] = useState<number>(weeklyGoalTarget);
  const [weeklyGoalSavedMsg, setWeeklyGoalSavedMsg] = useState(false);

  useEffect(() => {
    setWeeklyGoalDraft(weeklyGoalTarget);
  }, [weeklyGoalTarget]);

  // Smooth mount animation for the daily goal SVG ring
  const [ringReady, setRingReady] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setRingReady(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  // Compute today's & this week's answered questions (completed + active sessions)
  const { todayAnsweredCount, weeklyAnsweredCount, weekDaysRemaining } = useMemo(() => {
    const { startMs, endMs, daysRemaining } = getBangkokWeekBounds();
    let todayTotal = 0;
    let weekTotal = 0;

    for (const h of db.history) {
      const iso = h.completedAt ?? h.updatedAt;
      const ans = countAnsweredInSession(h);
      if (getDateKeyFromIso(iso) === today) {
        todayTotal += ans;
      }
      const ts = new Date(iso).getTime();
      if (!Number.isNaN(ts) && ts >= startMs && ts <= endMs) {
        weekTotal += ans;
      }
    }

    for (const active of db.activeSessions) {
      const iso = active.updatedAt;
      const ans = countAnsweredInSession(active);
      if (getDateKeyFromIso(iso) === today) {
        todayTotal += ans;
      }
      const ts = new Date(iso).getTime();
      if (!Number.isNaN(ts) && ts >= startMs && ts <= endMs) {
        weekTotal += ans;
      }
    }

    return {
      todayAnsweredCount: todayTotal,
      weeklyAnsweredCount: weekTotal,
      weekDaysRemaining: daysRemaining,
    };
  }, [db.history, db.activeSessions, today]);

  const dailyGoalPct = Math.min(100, Math.round((todayAnsweredCount / dailyGoalTarget) * 100));
  const dailyGoalReached = todayAnsweredCount >= dailyGoalTarget;
  const remainingForDailyGoal = Math.max(0, dailyGoalTarget - todayAnsweredCount);

  const weeklyGoalPct = Math.min(100, Math.round((weeklyAnsweredCount / weeklyGoalTarget) * 100));
  const weeklyGoalReached = weeklyAnsweredCount >= weeklyGoalTarget;
  const remainingForWeeklyGoal = Math.max(0, weeklyGoalTarget - weeklyAnsweredCount);
  const weeklyNearGoal = !weeklyGoalReached && weeklyGoalPct >= 75;
  const recommendedDailyPace = Math.ceil(remainingForWeeklyGoal / Math.max(1, weekDaysRemaining));

  // Best-performing subject & subject needing review
  const { bestSubjectStat, reviewSubjectStat, reviewSubjectWeakTopics } = useMemo(() => {
    const practiced = analytics.subjectStats.filter((s) => s.attempted > 0);
    if (practiced.length === 0) {
      return {
        bestSubjectStat: null,
        reviewSubjectStat: null,
        reviewSubjectWeakTopics: [] as string[],
      };
    }
    const sortedBest = [...practiced].sort((a, b) => {
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      return b.attempted - a.attempted;
    });
    const best = sortedBest[0];

    const candidatesForReview =
      practiced.length > 1 ? practiced.filter((s) => s.subject !== best.subject) : practiced;
    const sortedReview = [...candidatesForReview].sort((a, b) => {
      if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
      return b.attempted - a.attempted;
    });
    const review = sortedReview[0];
    const topicsForReview = analytics.topicStats
      .filter((t) => t.subject === review.subject && (t.status === 'weak' || t.accuracy < 75))
      .slice(0, 2)
      .map((t) => t.topic);

    return {
      bestSubjectStat: best,
      reviewSubjectStat: review,
      reviewSubjectWeakTopics: topicsForReview,
    };
  }, [analytics.subjectStats, analytics.topicStats]);

  // SVG ring geometry
  const ringSize = 114;
  const ringStroke = 9;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringReady
    ? ringCircumference - (dailyGoalPct / 100) * ringCircumference
    : ringCircumference;

  // Count matching questions in the active bank for the selected grade + subject + difficulty filter
  const matchingQuestionCount = useMemo(() => {
    return db.questions.filter((q) => {
      if (!q.active) return false;
      if (filterGrade !== 'all' && normalizeGradeLevel(q.gradeLevel) !== filterGrade) return false;
      if (filterSubject !== 'all' && q.subject !== filterSubject) return false;
      if (filterDifficulty !== 'all' && q.difficulty !== filterDifficulty) return false;
      return true;
    }).length;
  }, [db.questions, filterGrade, filterSubject, filterDifficulty]);

  const gradeBankCounts = useMemo(() => {
    const counts: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
    for (const q of db.questions) {
      if (!q.active) continue;
      counts[normalizeGradeLevel(q.gradeLevel)] += 1;
    }
    return counts;
  }, [db.questions]);

  const handleRequestGradeSwitch = (nextGrade: GradeLevel) => {
    if (!onUpdateProfile || nextGrade === currentGrade) return;
    const prevLabel = GRADE_LEVEL_LABELS[currentGrade];
    const nextLabel = GRADE_LEVEL_LABELS[nextGrade];
    setPendingConfirm({
      title: `ยืนยันการเปลี่ยนระดับชั้นเป็น ${GRADE_LEVEL_FULL_LABELS[nextGrade]}`,
      description: `ระบบจะปรับระดับชั้นเริ่มต้นของคลังข้อสอบและปุ่มเริ่มทำด่วนจาก ${prevLabel} เป็น ${nextLabel} (ประวัติการสอบเดิมทั้งหมดยังอยู่ครบถ้วน)`,
      details: [
        `ระดับชั้นเดิม: ${GRADE_LEVEL_FULL_LABELS[currentGrade]}`,
        `ระดับชั้นใหม่: ${GRADE_LEVEL_FULL_LABELS[nextGrade]} (${gradeBankCounts[nextGrade]} ข้อพร้อมใช้งาน)`,
      ],
      confirmLabel: `ยืนยันเปลี่ยนเป็น ${nextLabel}`,
      action: () => {
        onUpdateProfile({
          ...db.profile,
          grade: nextLabel,
        });
      },
    });
  };

  const effectiveLaunchCount = Math.min(filterCount, Math.max(1, matchingQuestionCount));

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);

  const commitWeeklyGoal = (clamped: number) => {
    setWeeklyGoalDraft(clamped);
    if (onUpdateProfile) {
      const effectiveFrom = getBangkokDateKey();
      const prevHistory = Array.isArray(db.profile.goalHistory) ? db.profile.goalHistory : [];
      onUpdateProfile({
        ...db.profile,
        weeklyGoalQuestions: clamped,
        weeklyGoalEffectiveFrom: effectiveFrom,
        goalHistory: [
          ...prevHistory.slice(-19),
          {
            type: 'weekly',
            previousTarget: weeklyGoalTarget,
            nextTarget: clamped,
            effectiveFrom,
            updatedAt: new Date().toISOString(),
            updatedBy: 'student',
          },
        ],
      });
    }
    setEditingWeeklyGoal(false);
    setWeeklyGoalSavedMsg(true);
    window.setTimeout(() => setWeeklyGoalSavedMsg(false), 2200);
  };

  const handleSaveWeeklyGoal = (nextGoalValue: number) => {
    const clamped = Math.max(15, Math.min(500, Math.round(nextGoalValue) || 70));
    if (clamped === weeklyGoalTarget) {
      setEditingWeeklyGoal(false);
      return;
    }
    const direction = clamped > weeklyGoalTarget ? 'เพิ่มเป้าหมาย' : 'ลดเป้าหมาย';
    const effectiveFrom = getBangkokDateKey();
    setPendingConfirm({
      title: `ยืนยันการ${direction}รายสัปดาห์`,
      description: `คุณต้องการปรับเป้าหมายการทำข้อสอบรายสัปดาห์จาก ${weeklyGoalTarget} ข้อ เป็น ${clamped} ข้อใช่หรือไม่?`,
      details: [
        `เป้าหมายเดิม: ${weeklyGoalTarget} ข้อ/สัปดาห์`,
        `เป้าหมายใหม่: ${clamped} ข้อ/สัปดาห์`,
        `เริ่มมีผลตั้งแต่: ${effectiveFrom} (ไม่เขียนทับสถิติสัปดาห์ที่จบแล้ว)`,
      ],
      confirmLabel: `ยืนยัน${direction}`,
      action: () => commitWeeklyGoal(clamped),
    });
  };

  const handleLaunchFiltered = () => {
    if (matchingQuestionCount === 0) return;
    const gradeLabel = filterGrade === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[filterGrade];
    const subjLabel =
      filterSubject === 'all' ? 'รวม 6 วิชา' : SUBJECT_MAP[filterSubject].nameTh;
    const diffLabel =
      filterDifficulty === 'all' ? 'ทุกระดับ' : DIFFICULTY_LABELS[filterDifficulty];
    const modeLabel =
      filterMode === 'exam'
        ? 'จำลองสอบ'
        : filterMode === 'speed'
          ? 'ฝึกความเร็ว'
          : 'ฝึกทำพร้อมเฉลย';

    if (onStartFilteredExam) {
      onStartFilteredExam({
        mode: filterMode,
        subject: filterSubject,
        difficulty: filterDifficulty,
        gradeLevel: filterGrade,
        count: effectiveLaunchCount,
        timeLimitSec:
          filterMode === 'exam'
            ? effectiveLaunchCount * 72
            : filterMode === 'speed'
              ? effectiveLaunchCount * 30
              : null,
        perQuestionTargetSec: filterMode === 'speed' ? 30 : null,
        title: `${modeLabel} [${gradeLabel}] · ${subjLabel} (${diffLabel} · ${effectiveLaunchCount} ข้อ)`,
      });
      return;
    }
    onStartQuickExam(filterMode, filterSubject, effectiveLaunchCount);
  };

  const chartData = analytics.subjectStats.map((s) => ({
    name: s.nameTh,
    ความแม่นยำ: s.accuracy,
    จำนวนที่ทำ: s.attempted,
  }));

  return (
    <div className="space-y-6">
      {/* Game Arena & Study Pet Companion Quick-Launch Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 px-5 py-4 text-slate-100">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-amber-300/70 bg-slate-800">
            {!petThumbFailed ? (
              <img
                src={PET_IMAGE_SRC}
                alt={arenaProfile.petName}
                referrerPolicy="no-referrer"
                onError={() => setPetThumbFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-amber-300">
                <Gamepad2 className="h-6 w-6" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-300">
              <span className="font-semibold">ลานเกมติวสอบ · Game Arena</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Lv.{arenaLevel.level} ({arenaLevel.titleTh})
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums">
                <Coins className="h-3.5 w-3.5" />
                {arenaCoins} เหรียญ
              </span>
            </div>
            <div className="mt-0.5 text-sm font-bold text-white">
              ปราบบอส O-NET ป.6 / 6 วิชา · Speed Blitz 60 วิ · แต่งตัวคู่หู “{arenaProfile.petName}”
            </div>
            {unclaimedQuests > 0 && (
              <div className="mt-0.5 text-xs font-semibold text-emerald-300">
                มีกล่องรางวัลภารกิจรายวันรอเปิดอยู่ {unclaimedQuests} กล่อง!
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('game_arena')}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
        >
          <Swords className="h-4 w-4" />
          เข้าลานเกมติวสอบ
        </button>
      </div>

      {/* Cheerful Daily Pretest Reminder Banner */}
      {db.dailyPretest.reminderEnabled && !dailyDoneToday && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 via-amber-50/70 to-orange-50/40 px-5 py-4 transition-colors duration-200">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Flame className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-amber-900">
                ภารกิจอุ่นเครื่องประจำวัน ({db.dailyPretest.reminderTime} น.) · ต่อเนื่อง{' '}
                <span className="font-mono tabular-nums">{db.dailyPretest.currentStreak}</span> วัน
              </div>
              <div className="mt-0.5 text-sm font-semibold text-slate-900">
                มาทำ Daily Pretest วันนี้ {db.dailyPretest.defaultCount} ข้อ (ครบทั้ง 6 วิชา)
                {dueReviewCount > 0 ? ` · มีข้อผิดรอทบทวน ${dueReviewCount} ข้อ` : ''}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('daily_pretest')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-[#0B3A63] active:scale-[0.99] whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              ลุย Daily Pretest
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study_planner')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 transition-colors duration-150 hover:bg-amber-50 whitespace-nowrap"
            >
              <Calendar className="h-3.5 w-3.5" />
              แผน 90 วัน ({planOverview.activePhase.titleTh})
            </button>
          </div>
        </div>
      )}

      {/* Interrupted / In-Progress Exams Banner (Shows ALL cloud-saved active sessions) */}
      {db.activeSessions.length > 0 && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-5 transition-all duration-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-sky-900">
                พบข้อสอบที่ทำค้างไว้ / บันทึกอัตโนมัติ ({db.activeSessions.length} ชุด)
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                คำตอบถูกบันทึกบนคลาวด์ไว้ให้แล้ว กดทำต่อจากข้อเดิมหรือส่งตรวจเท่าที่ทำได้เลย
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
            >
              ดูทั้งหมดในประวัติ
            </button>
          </div>

          <div className="mt-3 divide-y divide-sky-200/70 rounded-xl border border-sky-200/80 bg-white">
            {db.activeSessions.slice(0, 3).map((sess) => {
              const answeredCount = countAnsweredInSession(sess);
              const pct =
                sess.totalQuestions > 0
                  ? Math.round((answeredCount / sess.totalQuestions) * 100)
                  : 0;
              return (
                <div
                  key={sess.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {sess.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                        ตอบแล้ว {answeredCount}/{sess.totalQuestions} ข้อ ({pct}%)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        ใช้เวลาแล้ว {formatSeconds(sess.elapsedSec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>อัปเดตล่าสุด {formatDateTimeTh(sess.updatedAt)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResumeSession(sess)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0B3A63] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      ทำต่อจากเดิม
                    </button>
                    {onSubmitInterruptedSession && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: 'ยืนยันการส่งตรวจข้อสอบที่ทำค้างไว้',
                            description:
                              'ข้อที่ยังไม่ได้ตอบจะถูกนับเป็นไม่ได้คะแนน และชุดข้อสอบนี้จะถูกย้ายไปยังประวัติการสอบทันที',
                            details: [
                              `ชุดข้อสอบ: ${sess.title}`,
                              `ตอบไปแล้ว: ${answeredCount}/${sess.totalQuestions} ข้อ (${pct}%)`,
                            ],
                            confirmLabel: 'ยืนยันส่งตรวจเท่าที่ทำ',
                            danger: answeredCount < sess.totalQuestions,
                            action: () => onSubmitInterruptedSession(sess),
                          })
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        ส่งตรวจเท่าที่ทำ
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Kid-Friendly Bright Hero + Animated Daily Goal Progress Ring */}
      <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-sky-50/80 via-white to-emerald-50/40 p-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-sky-800">
              <span>
                {db.profile.name} · {GRADE_LEVEL_LABELS[currentGrade]} · เป้าหมาย: {db.profile.targetSchool}
              </span>
              {onUpdateProfile && (
                <div
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white/90 p-0.5"
                  role="group"
                  aria-label="เลือกระดับชั้นของนักเรียน"
                >
                  {GRADE_LEVEL_ORDER.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => handleRequestGradeSwitch(g)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        currentGrade === g
                          ? 'bg-[#0F4C81] text-white'
                          : 'text-slate-600 hover:bg-sky-50 hover:text-slate-900'
                      }`}
                    >
                      {GRADE_LEVEL_LABELS[g]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {currentGrade === 'P6'
                ? `สวัสดี ${db.profile.name}! พร้อมลุยเตรียมสอบเข้า ม.1 กันไหม?`
                : `สวัสดี ${db.profile.name}! พร้อมปูพื้นฐาน ${GRADE_LEVEL_FULL_LABELS[currentGrade]} กันไหม?`}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              {currentGrade === 'P6' ? (
                <>
                  ฝึกฝนครบ 6 วิชาหลักแบบสนุกและเห็นผลจริง เหลือเวลาเตรียมตัวอีก{' '}
                  <span className="font-mono font-bold text-[#0F4C81] tabular-nums">
                    {planOverview.daysRemaining}
                  </span>{' '}
                  วัน เก็บทีละนิดทุกวันก็พร้อมสอบแน่นอน
                </>
              ) : (
                <>
                  ปูพื้นฐานครบ 6 วิชาหลักระดับ {GRADE_LEVEL_LABELS[currentGrade]} ({gradeBankCounts[currentGrade]} ข้อพร้อมใช้งาน) ฝึกเก็บความรู้ทีละบทเพื่อเตรียมความพร้อมล่วงหน้าสู่ระดับ ป.6 และสนามสอบเข้า ม.1
                </>
              )}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  onStartQuickExam('exam', 'all', currentGrade === 'P6' ? 25 : Math.min(18, Math.max(6, gradeBankCounts[currentGrade])))
                }
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#0B3A63] active:scale-[0.99] whitespace-nowrap"
              >
                <Play className="h-4 w-4" />
                {currentGrade === 'P6'
                  ? 'จำลองสอบ 25 ข้อ'
                  : `จำลองสอบ ${GRADE_LEVEL_LABELS[currentGrade]} (${Math.min(18, Math.max(6, gradeBankCounts[currentGrade]))} ข้อ)`}
              </button>
              <button
                type="button"
                onClick={() => onStartQuickExam('practice', 'all', 10)}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-sky-200 bg-white px-4 py-2.5 text-sm font-semibold text-sky-900 transition-all duration-150 hover:border-sky-300 hover:bg-sky-50/70 active:scale-[0.99] whitespace-nowrap"
              >
                <BookOpen className="h-4 w-4 text-sky-600" />
                ฝึกทำพร้อมเฉลย {GRADE_LEVEL_LABELS[currentGrade]} 10 ข้อ
              </button>
              <button
                type="button"
                onClick={() => onStartQuickExam('speed', 'all', 10)}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-amber-200 bg-white px-4 py-2.5 text-sm font-semibold text-amber-900 transition-all duration-150 hover:border-amber-300 hover:bg-amber-50/70 active:scale-[0.99] whitespace-nowrap"
              >
                <Zap className="h-4 w-4 text-amber-500" />
                ฝึกความเร็ว 30 วิ/ข้อ
              </button>
            </div>
          </div>

          {/* Animated Daily Goal Progress Ring */}
          <div
            className={`flex items-center gap-4 rounded-2xl border p-4 transition-colors duration-300 lg:col-span-4 ${
              dailyGoalReached
                ? 'border-emerald-200 bg-emerald-50/90'
                : 'border-sky-200/80 bg-white/95'
            }`}
          >
            <div className="relative h-[114px] w-[114px] shrink-0">
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="-rotate-90"
                role="img"
                aria-label={`ความคืบหน้าเป้าหมายรายวัน ${dailyGoalPct}% (${todayAnsweredCount} จาก ${dailyGoalTarget} ข้อ)`}
              >
                {dailyGoalReached && (
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius + 3}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.5"
                    className="animate-goal-ring-halo"
                  />
                )}
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke={dailyGoalReached ? '#D1FAE5' : '#E0F2FE'}
                  strokeWidth={ringStroke}
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={ringRadius}
                  fill="none"
                  stroke={dailyGoalReached ? '#059669' : '#0284C7'}
                  strokeWidth={ringStroke}
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="goal-ring-track"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                {dailyGoalReached ? (
                  <div className="animate-goal-check-pop flex flex-col items-center">
                    <Trophy className="h-5 w-5 text-emerald-700" />
                    <span className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                      100%
                    </span>
                  </div>
                ) : (
                  <>
                    <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                      {dailyGoalPct}%
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {todayAnsweredCount}/{dailyGoalTarget} ข้อ
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-slate-500">เป้าหมายวันนี้</div>
              <div
                className={`mt-0.5 text-sm font-bold transition-colors duration-200 ${
                  dailyGoalReached ? 'text-emerald-800' : 'text-slate-900'
                }`}
              >
                {dailyGoalReached ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    เก่งมาก! ครบเป้าวันนี้แล้ว
                  </span>
                ) : (
                  `อีก ${remainingForDailyGoal} ข้อจะครบเป้า`
                )}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                วันนี้ทำแล้ว{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {todayAnsweredCount}
                </span>{' '}
                / <span className="font-mono tabular-nums">{dailyGoalTarget}</span> ข้อ
                {' · '}Streak{' '}
                <span className="font-mono font-semibold text-amber-700 tabular-nums">
                  {db.dailyPretest.currentStreak}
                </span>{' '}
                วัน
              </div>
            </div>
          </div>
        </div>

        {/* 4-Column Friendly KPI Strip */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-sky-100 pt-5 lg:grid-cols-4">
          <div className="rounded-xl bg-white/80 p-3.5 border border-slate-200/70">
            <div className="text-xs text-slate-500">ความพร้อมสอบเข้า ม.1</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0F4C81] tabular-nums sm:text-2xl">
              {readiness.hasSufficientData && readiness.overallScore !== null
                ? `${readiness.overallScore}/100`
                : 'กำลังเก็บข้อมูล'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              ทำแล้ว {analytics.totalAttempts} ข้อ (เกณฑ์ ≥{readiness.minimumAttemptsRequired})
            </div>
          </div>
          <div className="rounded-xl bg-white/80 p-3.5 border border-slate-200/70">
            <div className="text-xs text-slate-500">ความแม่นยำเฉลี่ย</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {analytics.totalAttempts > 0 ? `${analytics.overallAccuracy}%` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {db.historyScope?.hasMore
                ? `จาก ${db.history.length} ชุดที่โหลด (มีประวัติเก่าเพิ่มเติม)`
                : `จากทั้งหมด ${db.history.length} ครั้งที่ส่งตรวจ`}
            </div>
          </div>
          <div className="rounded-xl bg-white/80 p-3.5 border border-slate-200/70">
            <div className="text-xs text-slate-500">เวลาเฉลี่ยต่อข้อ</div>
            <div className="mt-1 font-mono text-2xl font-bold text-sky-700 tabular-nums">
              {analytics.totalAttempts > 0 ? `${analytics.avgTimeSec}s` : '-'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">เกณฑ์แนะนำ 50–75 วินาที</div>
          </div>
          <div className="rounded-xl bg-white/80 p-3.5 border border-slate-200/70">
            <div className="text-xs text-slate-500">สมุดข้อที่เคยผิด</div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
              {unmasteredWrongCount} ข้อ
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {weakTopics.length > 0 ? `มีบทควรทบทวน ${weakTopics.length} บท` : 'พร้อมเก็บคะแนนเพิ่ม'}
            </div>
          </div>
        </div>
      </div>

      {/* P3-METRICS & P3-LEARNING: Separated Evidence Breakdown + Single Recommended Next Action */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              หลักฐานความเข้าใจจริง (แยก 3 มิติ)
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              เกณฑ์ {p3Report.policyVersion}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3 border-b border-slate-100 pb-4">
            <div>
              <div className="text-xs text-slate-500">1. คะแนนทั้งชุด / เฉพาะข้อที่ตอบ</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {p3Report.evidence.setScorePct !== null ? `${p3Report.evidence.setScorePct}%` : '-'}
                <span className="mx-1.5 text-slate-300">/</span>
                <span className="text-emerald-700">
                  {p3Report.evidence.answeredAccuracyPct !== null
                    ? `${p3Report.evidence.answeredAccuracyPct}%`
                    : '-'}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                ข้าม/ยังไม่ตอบ {p3Report.evidence.skippedCount} ข้อ
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">2. ความเข้าใจยืนยันแล้ว (ทำเอง)</div>
              <div className="mt-1 font-mono text-lg font-bold text-[#0F4C81] tabular-nums">
                {p3Report.evidence.verifiedIndependentPct !== null
                  ? `${p3Report.evidence.verifiedIndependentPct}%`
                  : 'รอข้อมูล P2'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                ทำเอง {p3Report.evidence.independentCorrect} · คำใบ้ {p3Report.evidence.assistedCorrect} · ไม่รู้{' '}
                {p3Report.evidence.unknownSelfReported}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500">3. ความคล่องข้อถูกทำเอง</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {p3Report.evidence.independentMcqAvgSec !== null
                  ? `${p3Report.evidence.independentMcqAvgSec}s/ข้อ`
                  : '-'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {p3Report.evidence.independentTextAvgSec !== null
                  ? `เติมคำเฉลี่ย ${p3Report.evidence.independentTextAvgSec}s/ข้อ`
                  : `ยืนยันแล้ว ${p3Report.masteredTopicCount} บท`}
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1 text-xs leading-relaxed text-slate-600">
            <div>
              ครอบคลุม {readiness.coveredSubjectsCount}/6 วิชา
              <span className="mx-1.5" aria-hidden="true">·</span>
              ยังไม่ทดสอบ {readiness.missingTopics.length} บท
              {p3Report.evidence.legacyUntrackedCorrect > 0 && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  ข้อมูลเก่าก่อน P2 (ไม่ระบุตัวช่วย) {p3Report.evidence.legacyUntrackedCorrect} ข้อ
                </>
              )}
              {p3Report.evidence.needsVerificationCount > 0 && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  ตอบเร็ว ≤4 วิ (ต้องยืนยันความเข้าใจ) {p3Report.evidence.needsVerificationCount} ข้อ
                </>
              )}
            </div>
            <p className="text-[11px] text-slate-500">{p3Report.policyDisclaimer}</p>
          </div>
        </div>

        {/* Single Recommended Next Action */}
        <div className="flex flex-col justify-between rounded-2xl border border-sky-200/80 bg-sky-50/40 p-6 lg:col-span-5">
          <div>
            <div className="text-xs font-semibold text-[#0F4C81]">ก้าวถัดไปที่แนะนำ</div>
            <h3 className="mt-1 text-base font-bold text-slate-900">
              {p3Report.nextAction.titleTh}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
              {p3Report.nextAction.detailTh}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const act = p3Report.nextAction;
                if (act.questionIds && act.questionIds.length > 0 && onStartTargetedDrill) {
                  onStartTargetedDrill(act.titleTh, act.questionIds);
                } else if (act.kind === 'challenge') {
                  onStartQuickExam('exam', 'all', 25);
                } else if (act.kind === 'verify_rapid' || act.kind === 'daily_pretest') {
                  onStartQuickExam('practice', 'all', 10);
                } else {
                  onNavigate(act.targetModule);
                }
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              {p3Report.nextAction.ctaLabelTh}
            </button>
            <button
              type="button"
              onClick={() => onNavigate(p3Report.nextAction.targetModule)}
              className="inline-flex min-h-[42px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ดูรายละเอียดทั้งหมด
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Weekly Exam Goals Module + Strongest & Needs-Review Subject Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Weekly Exam Goals Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0F4C81]">
                  <Target className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    เป้าหมายการทำข้อสอบรายสัปดาห์
                  </h2>
                  <p className="text-xs text-slate-500">
                    จันทร์–อาทิตย์นี้ · เหลืออีก {weekDaysRemaining} วัน
                    {db.profile.weeklyGoalEffectiveFrom
                      ? ` · มีผลตั้งแต่ ${db.profile.weeklyGoalEffectiveFrom}`
                      : ''}
                    {weeklyGoalSavedMsg ? ' · บันทึกเป้าหมายใหม่แล้ว' : ''}
                  </p>
                </div>
              </div>
              {onUpdateProfile && (
                <button
                  type="button"
                  onClick={() => setEditingWeeklyGoal((prev) => !prev)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  {editingWeeklyGoal ? 'ปิดการตั้งค่า' : 'ปรับเป้าหมาย'}
                </button>
              )}
            </div>

            {/* Near-Goal or Goal-Reached Notification Alert */}
            {weeklyNearGoal && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
                <div className="flex items-start gap-2.5">
                  <Bell className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <div className="font-bold">ใกล้ถึงเป้าหมายสัปดาห์นี้แล้ว! ({weeklyGoalPct}%)</div>
                    <div className="mt-0.5 text-amber-900">
                      เหลืออีกเพียง{' '}
                      <strong className="font-mono tabular-nums">{remainingForWeeklyGoal} ข้อ</strong>{' '}
                      เท่านั้น มาลุยต่ออีกนิดให้ครบเป้ากันเถอะ
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onStartQuickExam('practice', 'all', Math.min(25, Math.max(5, remainingForWeeklyGoal)))
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  ทำอีก {Math.min(25, Math.max(5, remainingForWeeklyGoal))} ข้อ
                </button>
              </div>
            )}

            {weeklyGoalReached && (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-950">
                <Trophy className="h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <span className="font-bold">ยอดเยี่ยมมาก! ทำครบเป้าหมายสัปดาห์นี้แล้ว </span>
                  <span>
                    (สะสมแล้ว <strong className="font-mono tabular-nums">{weeklyAnsweredCount}</strong> /{' '}
                    <span className="font-mono tabular-nums">{weeklyGoalTarget}</span> ข้อ)
                  </span>
                </div>
              </div>
            )}

            {/* Progress Bar & Metrics */}
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {weeklyAnsweredCount}{' '}
                  <span className="text-sm font-medium text-slate-500">
                    / {weeklyGoalTarget} ข้อ
                  </span>
                </div>
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    weeklyGoalReached
                      ? 'text-emerald-700'
                      : weeklyNearGoal
                        ? 'text-amber-700'
                        : 'text-[#0F4C81]'
                  }`}
                >
                  {weeklyGoalPct}%
                </div>
              </div>

              <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-700 ease-out ${
                    weeklyGoalReached
                      ? 'bg-emerald-500'
                      : weeklyNearGoal
                        ? 'bg-amber-500'
                        : 'bg-sky-600'
                  }`}
                  style={{ width: `${ringReady ? weeklyGoalPct : 0}%` }}
                />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  {weeklyGoalReached
                    ? 'ครบเป้าหมายแล้ว ลองเพิ่มเป้าสัปดาห์หน้าได้เลย!'
                    : `เหลืออีก ${remainingForWeeklyGoal} ข้อ · แนะนำวันละ ~${recommendedDailyPace} ข้อ`}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  วันนี้ +{todayAnsweredCount} ข้อ
                </span>
              </div>
            </div>

            {/* Interactive Weekly Goal Editor */}
            {editingWeeklyGoal && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="text-xs font-semibold text-slate-800">
                  เลือกจำนวนข้อเป้าหมายต่อสัปดาห์
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {WEEKLY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleSaveWeeklyGoal(preset)}
                      className={`min-h-[38px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                        weeklyGoalTarget === preset
                          ? 'bg-[#0F4C81] text-white'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset} ข้อ/สัปดาห์
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-600" htmlFor="custom-weekly-goal">
                    กำหนดเอง:
                  </label>
                  <input
                    id="custom-weekly-goal"
                    type="number"
                    min={15}
                    max={500}
                    step={5}
                    value={weeklyGoalDraft}
                    onChange={(e) => setWeeklyGoalDraft(Number(e.target.value))}
                    className="min-h-[38px] w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900"
                  />
                  <span className="text-xs text-slate-500">ข้อ/สัปดาห์</span>
                  <button
                    type="button"
                    onClick={() => handleSaveWeeklyGoal(weeklyGoalDraft)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    บันทึก
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Best-Performing & Needs-Review Subject Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-6">
          {/* Strongest Subject Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/90 bg-gradient-to-b from-emerald-50/70 to-white p-5 transition-all duration-200">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-emerald-800">
                    วิชาที่ทำคะแนนได้ดีที่สุด
                  </div>
                  <div className="text-[11px] text-slate-500">จุดแข็งที่ควรรักษาไว้</div>
                </div>
              </div>

              {bestSubjectStat ? (
                <div className="mt-4">
                  <div className="text-xl font-bold text-slate-900">{bestSubjectStat.nameTh}</div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold text-emerald-700 tabular-nums">
                      {bestSubjectStat.accuracy}%
                    </span>
                    <span className="text-xs text-slate-500">ความแม่นยำ</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-600">
                    ทำไปแล้ว{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {bestSubjectStat.attempted} ข้อ
                    </span>{' '}
                    · เฉลี่ย{' '}
                    <span className="font-mono tabular-nums">{bestSubjectStat.avgTimeSec}s</span>/ข้อ
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-emerald-900/90">
                    ทำได้ดีมาก! ลองฝึกโจทย์ระดับเข้มข้น (HARD) เพื่อเก็บคะแนนเต็มในสนามจริง
                  </p>
                </div>
              ) : (
                <div className="mt-4">
                  <div className="text-sm font-semibold text-slate-800">ยังไม่พบข้อมูลรายวิชา</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    ลองทำแบบฝึกหัดชุดแรก 6 วิชา ระบบจะวิเคราะห์ทันทีว่าน้องเก่งวิชาไหนที่สุด
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (bestSubjectStat && onStartFilteredExam) {
                  onStartFilteredExam({
                    mode: 'practice',
                    subject: bestSubjectStat.subject,
                    difficulty: 'HARD',
                    count: 10,
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    title: `ท้าทายระดับสูง · ${bestSubjectStat.nameTh} (10 ข้อ)`,
                  });
                } else {
                  onStartQuickExam('practice', 'all', 6);
                }
              }}
              className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-emerald-700 whitespace-nowrap"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              {bestSubjectStat ? `ท้าทาย ${bestSubjectStat.nameTh} ระดับสูง` : 'เริ่มทดสอบ 6 วิชา (6 ข้อ)'}
            </button>
          </div>

          {/* Needs-Review Subject Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-amber-200/90 bg-gradient-to-b from-amber-50/70 to-white p-5 transition-all duration-200">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <BookMarked className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-amber-900">
                    วิชาที่ควรทบทวนเพิ่มเติม
                  </div>
                  <div className="text-[11px] text-slate-500">โฟกัสจุดนี้จะดันคะแนนไวที่สุด</div>
                </div>
              </div>

              {reviewSubjectStat ? (
                <div className="mt-4">
                  <div className="text-xl font-bold text-slate-900">{reviewSubjectStat.nameTh}</div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-bold text-amber-700 tabular-nums">
                      {reviewSubjectStat.accuracy}%
                    </span>
                    <span className="text-xs text-slate-500">ความแม่นยำ</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-600">
                    ทำไปแล้ว{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {reviewSubjectStat.attempted} ข้อ
                    </span>
                    {reviewSubjectWeakTopics.length > 0 && (
                      <span> · บทที่ควรเน้น: {reviewSubjectWeakTopics.join(', ')}</span>
                    )}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-amber-950/90">
                    มาทบทวนแบบฝึกพร้อมเฉลยทีละข้อ จะช่วยอุดช่องโหว่และเพิ่มคะแนนได้เร็วมาก
                  </p>
                </div>
              ) : (
                <div className="mt-4">
                  <div className="text-sm font-semibold text-slate-800">รอผลวิเคราะห์จุดอ่อน</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    เมื่อส่งข้อสอบแล้ว ระบบจะชี้เป้าวิชาและบทเรียนที่น้องควรอ่านเพิ่มให้ตรงจุดทันที
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                onStartQuickExam('practice', reviewSubjectStat ? reviewSubjectStat.subject : 'math', 10)
              }
              className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-amber-700 whitespace-nowrap"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {reviewSubjectStat
                ? `ติวเสริม ${reviewSubjectStat.nameTh} 10 ข้อ`
                : 'เริ่มฝึกคณิตศาสตร์ 10 ข้อ'}
            </button>
          </div>
        </div>
      </div>

      {/* Quick Subject & Difficulty Filter Studio */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0F4C81]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                เลือกฝึกเฉพาะวิชาและระดับความยาก
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                เลือกวิชา ระดับความยาก และจำนวนข้อที่อยากฝึก แล้วกดเริ่มทำได้ทันที
              </p>
            </div>
          </div>
          <div className="font-mono text-xs text-slate-600 tabular-nums">
            พร้อมให้ฝึก{' '}
            <strong className="text-[#0F4C81]">{matchingQuestionCount} ข้อ</strong>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {/* Grade Level Filter Row */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-700">ระดับชั้น</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterGrade('all')}
                className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  filterGrade === 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/50'
                }`}
              >
                ทุกระดับชั้น ป.4–ป.6 ({gradeBankCounts.P4 + gradeBankCounts.P5 + gradeBankCounts.P6})
              </button>
              {GRADE_LEVEL_ORDER.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setFilterGrade(g)}
                  className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                    filterGrade === g
                      ? 'bg-[#0F4C81] text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/50'
                  }`}
                >
                  {GRADE_LEVEL_LABELS[g]} ({gradeBankCounts[g]})
                </button>
              ))}
            </div>
          </div>

          {/* Subject Filter Row */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-700">1. เลือกวิชา</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterSubject('all')}
                className={`min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  filterSubject === 'all'
                    ? 'bg-[#0F4C81] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/50'
                }`}
              >
                ทุกวิชา (6 วิชา)
              </button>
              {SUBJECTS.map((subj) => {
                const accent = SUBJECT_ACCENT_STYLES[subj.key];
                const active = filterSubject === subj.key;
                return (
                  <button
                    key={subj.key}
                    type="button"
                    onClick={() => setFilterSubject(subj.key)}
                    className={`min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                      active
                        ? 'bg-[#0F4C81] text-white'
                        : `border border-slate-200 ${accent.softBg} ${accent.text} hover:border-sky-300`
                    }`}
                  >
                    {subj.nameTh}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Difficulty + Mode + Count Row */}
          <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-12 md:items-end">
            <div className="md:col-span-5">
              <div className="mb-2 text-xs font-semibold text-slate-700">2. ระดับความยาก</div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterDifficulty('all')}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                    filterDifficulty === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  ทุกระดับ
                </button>
                {DIFFICULTY_ORDER.map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setFilterDifficulty(diff)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                      filterDifficulty === diff
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {DIFFICULTY_LABELS[diff]}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4">
              <div className="mb-2 text-xs font-semibold text-slate-700">3. โหมดและจำนวนข้อ</div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      { key: 'practice', label: 'ฝึกเฉลย' },
                      { key: 'exam', label: 'สอบจริง' },
                      { key: 'speed', label: 'ความเร็ว' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setFilterMode(m.key)}
                      className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                        filterMode === m.key
                          ? 'bg-white text-[#0F4C81] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="เลือกจำนวนข้อ"
                  value={filterCount}
                  onChange={(e) => setFilterCount(Number(e.target.value))}
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1 font-mono text-xs font-semibold text-slate-800"
                >
                  {[5, 10, 15, 25].map((n) => (
                    <option key={n} value={n}>
                      {n} ข้อ
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="md:col-span-3 md:text-right">
              <button
                type="button"
                disabled={matchingQuestionCount === 0}
                onClick={handleLaunchFiltered}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-[#0B3A63] active:scale-[0.99] disabled:opacity-40 md:w-auto whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                เริ่มทำ {matchingQuestionCount > 0 ? `${effectiveLaunchCount} ข้อ` : '0 ข้อ'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Subject Performance Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                ความแม่นยำแยกรายวิชา (6 วิชาหลัก)
              </h2>
              <p className="text-xs text-slate-500">
                อัปเดตอัตโนมัติทุกครั้งที่ส่งข้อสอบในทุกโหมด
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weak_point')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline whitespace-nowrap"
            >
              วิเคราะห์จุดอ่อน <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                <Tooltip
                  formatter={(value: unknown) => [`${value}%`, 'ความแม่นยำ']}
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: '#E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="ความแม่นยำ" fill="#0284C7" radius={[8, 8, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3 lg:grid-cols-6">
            {SUBJECTS.map((subj) => {
              const st = analytics.subjectStats.find((s) => s.subject === subj.key);
              const accent = SUBJECT_ACCENT_STYLES[subj.key];
              return (
                <button
                  key={subj.key}
                  type="button"
                  onClick={() => onStartQuickExam('practice', subj.key, 10)}
                  className={`rounded-xl border border-slate-200 p-2.5 text-left transition-all duration-150 hover:border-sky-300 hover:shadow-xs ${accent.softBg}`}
                >
                  <div className={`text-xs font-bold ${accent.text}`}>{subj.nameTh}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                    {st?.attempted ?? 0} ข้อ · {st && st.attempted > 0 ? `${st.accuracy}%` : '-'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Recent History (& Admin-only Cloud Status) */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">ประวัติการสอบล่าสุด</h2>
                {db.history.length > 5 && (
                  <p className="text-[11px] text-slate-500">
                    แสดง 5 ชุดล่าสุด จากทั้งหมด {db.history.length} ชุด
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-semibold text-[#0F4C81] hover:underline"
              >
                ดูทั้งหมด ({db.history.length})
              </button>
            </div>

            {db.history.length === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 p-6 text-center">
                <Clock className="mx-auto h-6 w-6 text-sky-600" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  {db.activeSessions.length > 0
                    ? `มีข้อสอบทำค้างไว้ ${db.activeSessions.length} ชุด (ยังไม่ได้ส่งตรวจ)`
                    : 'ยังไม่มีประวัติการสอบที่ส่งตรวจแล้ว'}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {db.activeSessions.length > 0
                    ? 'กดทำต่อหรือส่งตรวจจากแถบด้านบนเพื่อบันทึกคะแนนและดูตารางวิเคราะห์ 5 คอลัมน์'
                    : 'เริ่มทำแบบฝึกหัดชุดแรก 5 ข้อเพื่อเก็บคะแนนและปลดล็อกกราฟวิเคราะห์'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    db.activeSessions[0]
                      ? onResumeSession(db.activeSessions[0])
                      : onStartQuickExam('practice', 'all', 5)
                  }
                  className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#0B3A63]"
                >
                  {db.activeSessions[0] ? 'ทำชุดที่ค้างไว้ต่อ' : 'ลองทำชุดทดสอบ 5 ข้อ'}
                </button>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {db.history.slice(0, 5).map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {formatDateTimeTh(item.completedAt)} · {formatSeconds(item.elapsedSec)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {item.score}/{item.totalQuestions}
                      </div>
                      <div
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          item.accuracy >= 70 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {item.accuracy}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cloud & Automation Summary (Strictly Admin/Super Admin ONLY) */}
          {isAdminRole && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-[#0F4C81]" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    สถานะฐานข้อมูลคลาวด์ & ระบบอัตโนมัติ
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="text-xs font-medium text-[#0F4C81] hover:underline"
                >
                  ไปที่ Admin Center
                </button>
              </div>

              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Google Drive & Sheets</span>
                  {db.cloud.spreadsheetUrl ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> เชื่อมต่อแล้ว
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                      <AlertCircle className="h-3.5 w-3.5" /> ยังไม่ได้ติดตั้งคลาวด์
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">จำนวนจุดสำรองข้อมูล (Backup)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {db.backups.length} ชุด
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">ซิงก์ล่าสุด</span>
                  <span className="font-mono text-slate-700">
                    {formatDateTimeTh(db.cloud.lastSyncedAt)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        confirmLabel={pendingConfirm?.confirmLabel}
        danger={pendingConfirm?.danger}
        onConfirm={() => {
          const fn = pendingConfirm?.action;
          setPendingConfirm(null);
          if (fn) fn();
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};
