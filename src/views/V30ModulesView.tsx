import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Flame,
  Bell,
  Play,
  CheckCircle2,
  AlertTriangle,
  School,
  ExternalLink,
  Plus,
  BookOpen,
  Upload,
  ShieldAlert,
  Sliders,
  Trash2,
  Edit3,
  Info,
  Clock,
  RefreshCw,
  Eye,
  X,
  Target,
  HelpCircle,
} from 'lucide-react';
import {
  AppDatabase,
  DailyPretestState,
  LearningResourceItem,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  StudyPlanState,
  SubjectKey,
  TargetSchool,
} from '../types/exam';
import {
  buildDailyPretestQuestions,
  computeReadinessAssessment,
  generateAdaptivePracticeSet,
  getLocalDateKey,
} from '../lib/adaptiveEngine';
import {
  PlannerTopicCategory,
  StudyPlanAdjustmentPreview,
  StudyPlanChecklistItem,
  StudyPlanTopicRecommendation,
  applyStudyPlanAdjustment,
  buildStudyPlanOverview,
  previewStudyPlanAdjustment,
} from '../lib/studyPlanner';
import { parseAndValidateImportedQuestions } from '../lib/expansionEngine';
import { isSafeHttpsUrl } from '../data/schoolTargets';
import { QuestionIllustration } from '../components/QuestionIllustration';
import {
  BrowserNotificationPermissionState,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
} from '../lib/reminderEngine';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { OfficialExamCalendar2570Card } from '../components/OfficialExamCalendar2570Card';

/* ==================== 1. DAILY PRETEST VIEW ==================== */
interface DailyPretestViewProps {
  db: AppDatabase;
  onUpdateDailyPretest: (next: DailyPretestState) => void;
  onStartDailyPretest: (count: number) => void;
}

export const DailyPretestView: React.FC<DailyPretestViewProps> = ({
  db,
  onUpdateDailyPretest,
  onStartDailyPretest,
}) => {
  const today = getLocalDateKey();
  const dp = db.dailyPretest;
  const [selectedCount, setSelectedCount] = useState<number>(dp.defaultCount || 6);
  const [notifPerm, setNotifPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    action: () => void;
  } | null>(null);
  const completedToday = dp.lastCompletedDate === today;

  const previewQuestions = useMemo(
    () => buildDailyPretestQuestions(db, selectedCount),
    [db, selectedCount]
  );

  const perSubjectPreview = useMemo(() => {
    const map: Record<SubjectKey, number> = {
      math: 0,
      science: 0,
      english: 0,
      thai: 0,
      social: 0,
      aptitude: 0,
    };
    for (const q of previewQuestions) map[q.subject] += 1;
    return map;
  }, [previewQuestions]);

  const presets = [6, 12, 18, 24, 30, 60, 100];

  const handleSavePrefs = (patch: Partial<DailyPretestState>) => {
    onUpdateDailyPretest({ ...dp, ...patch });
  };

  const requestConfirmDailyCountChange = (nextCount: number) => {
    if (nextCount === dp.defaultCount) {
      setSelectedCount(nextCount);
      return;
    }
    const dir = nextCount > dp.defaultCount ? 'เพิ่ม' : 'ลด';
    setPendingConfirm({
      title: `ยืนยันการ${dir}จำนวนข้อ Daily Pretest`,
      description: `คุณต้องการเปลี่ยนจำนวนข้อค่าเริ่มต้นของ Daily Pretest จาก ${dp.defaultCount} ข้อ เป็น ${nextCount} ข้อใช่หรือไม่?`,
      details: [
        `ค่าเดิม: ${dp.defaultCount} ข้อ`,
        `ค่าใหม่: ${nextCount} ข้อ (กระจายครบ 6 วิชา)`,
      ],
      confirmLabel: `ยืนยัน${dir}เป็น ${nextCount} ข้อ`,
      action: () => {
        setSelectedCount(nextCount);
        handleSavePrefs({ defaultCount: nextCount });
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Daily Pretest ประจำวัน (ครบ 6 วิชา)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            อุ่นเครื่องทุกวัน ค่าเริ่มต้น 6 ข้อ (วิชาละ 1 ข้อ ครบทั้ง 6 วิชา) ปรับเพิ่มได้ตั้งแต่ 6–100 ข้อ พร้อมสะสม Streak รายวัน
          </p>
        </div>

        <button
          type="button"
          onClick={() => onStartDailyPretest(selectedCount)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
        >
          <Play className="h-4 w-4" />
          {completedToday
            ? `ทำ Daily Pretest รอบเสริม (${selectedCount} ข้อ)`
            : `เริ่ม Daily Pretest วันนี้ (${selectedCount} ข้อ)`}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">สถานะวันนี้ ({today})</div>
          <div className="mt-1 flex items-center gap-1.5 text-base font-bold">
            {completedToday ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" /> ทำครบแล้ววันนี้
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-700">
                <Bell className="h-5 w-5" /> ยังไม่ได้ทำวันนี้
              </span>
            )}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">สถิติต่อเนื่อง (Current Streak)</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-bold text-orange-600 tabular-nums">
            <Flame className="h-5 w-5" />
            {dp.currentStreak} วัน
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">สถิติสูงสุด (Longest Streak)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {dp.longestStreak} วัน
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">ทำสำเร็จสะสม</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {dp.records.length} ครั้ง
          </div>
        </div>
      </div>

      {/* Configuration + Subject Balance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              ตั้งค่าจำนวนข้อ Daily Pretest (6–100 ข้อ)
            </h2>
            <span className="font-mono text-lg font-bold text-[#0F4C81] tabular-nums">
              {selectedCount} ข้อ
            </span>
          </div>

          <input
            type="range"
            min={6}
            max={100}
            step={1}
            value={selectedCount}
            onChange={(e) => setSelectedCount(Number(e.target.value))}
            aria-label="จำนวนข้อ Daily Pretest"
            className="w-full accent-[#0F4C81]"
          />

          <div className="flex flex-wrap gap-2">
            {presets.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => requestConfirmDailyCountChange(n)}
                className={`min-h-[38px] rounded-lg border px-3.5 py-1.5 font-mono text-xs font-semibold ${
                  selectedCount === n
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {n} ข้อ{n === 6 ? ' (เริ่มต้น)' : ''}
              </button>
            ))}
            {selectedCount !== dp.defaultCount && (
              <button
                type="button"
                onClick={() => requestConfirmDailyCountChange(selectedCount)}
                className="min-h-[38px] rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                บันทึกค่าเริ่มต้น ({selectedCount} ข้อ)
              </button>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="text-xs font-semibold text-slate-700">
              สัดส่วนการกระจายข้อสอบครบ 6 วิชา (ดึงข้อครบกำหนดทบทวนและข้อที่ยังไม่เคยทำก่อน)
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {SUBJECTS.map((s) => (
                <div key={s.key} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                  <div className="text-xs font-medium text-slate-700">{s.nameTh}</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {perSubjectPreview[s.key]} ข้อ
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Reminder Settings & Recent Records */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">การแจ้งเตือนประจำวัน</h2>
            </div>
            <div className="mt-4 space-y-3 text-sm">
              <label className="flex items-center justify-between gap-3">
                <span className="text-slate-700">แสดงแถบเตือนบน Dashboard เมื่อยังไม่ทำวันนี้</span>
                <input
                  type="checkbox"
                  checked={dp.reminderEnabled}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    setPendingConfirm({
                      title: nextVal ? 'ยืนยันเปิดการแจ้งเตือนประจำวัน' : 'ยืนยันปิดการแจ้งเตือนประจำวัน',
                      description: nextVal
                        ? 'ระบบจะแสดงแถบเตือนและแจ้งเตือนเมื่อถึงเวลาทำ Daily Pretest'
                        : 'ระบบจะหยุดแสดงแถบแจ้งเตือน Daily Pretest ประจำวัน',
                      confirmLabel: nextVal ? 'ยืนยันเปิดแจ้งเตือน' : 'ยืนยันปิดแจ้งเตือน',
                      action: () => handleSavePrefs({ reminderEnabled: nextVal }),
                    });
                  }}
                  className="h-4 w-4 accent-[#0F4C81]"
                />
              </label>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-700">เวลาฝึกเป้าหมายประจำวัน</span>
                <input
                  type="time"
                  value={dp.reminderTime}
                  onChange={(e) => {
                    const nextTime = e.target.value;
                    if (!nextTime || nextTime === dp.reminderTime) return;
                    setPendingConfirm({
                      title: 'ยืนยันเปลี่ยนเวลาแจ้งเตือน Daily Pretest',
                      description: `คุณต้องการเปลี่ยนเวลาฝึกเป้าหมายประจำวันจาก ${dp.reminderTime} น. เป็น ${nextTime} น. ใช่หรือไม่?`,
                      confirmLabel: 'ยืนยันเปลี่ยนเวลา',
                      action: () => handleSavePrefs({ reminderTime: nextTime }),
                    });
                  }}
                  className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-1 font-mono text-xs"
                />
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700">
                    การแจ้งเตือนผ่านเบราว์เซอร์ (Push Notification)
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-semibold ${
                      notifPerm === 'granted'
                        ? 'bg-emerald-50 text-emerald-700'
                        : notifPerm === 'denied'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {notifPerm === 'granted'
                      ? 'เปิดใช้งานแล้ว'
                      : notifPerm === 'denied'
                        ? 'ถูกบล็อกในเบราว์เซอร์'
                        : notifPerm === 'unsupported'
                          ? 'ไม่รองรับบนอุปกรณ์นี้'
                          : 'ยังไม่เปิดใช้งาน'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await requestBrowserNotificationPermission();
                        setNotifPerm(res);
                        setNotifFeedback(
                          res === 'granted'
                            ? 'เปิดรับการแจ้งเตือนสำเร็จ! ระบบจะแจ้งเตือนตามเวลา Daily Pretest และนับถอยหลังวันสอบ'
                            : 'ไม่สามารถเปิดสิทธิ์แจ้งเตือนได้ (หากเคยกดปฏิเสธ กรุณาเปิดสิทธิ์ที่ไอคอนกุญแจบนแถบ URL)'
                        );
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      เปิดรับแจ้งเตือนบนอุปกรณ์นี้
                    </button>
                  )}
                  {notifPerm === 'granted' && (
                    <button
                      type="button"
                      onClick={() => {
                        const ok = sendBrowserNotification(
                          'SMART M.1 EXAM MASTER — ทดสอบการแจ้งเตือน',
                          `ตั้งเตือน Daily Pretest เวลา ${dp.reminderTime} น. (${selectedCount} ข้อ ครบ 6 วิชา) เรียบร้อยแล้ว`,
                          'smart-m1-test-notif'
                        );
                        setNotifFeedback(
                          ok
                            ? 'ส่งการแจ้งเตือนทดสอบไปยังเบราว์เซอร์เรียบร้อยแล้ว'
                            : 'ระบบปฏิบัติการอาจปิดการแจ้งเตือนของเบราว์เซอร์อยู่'
                        );
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Bell className="h-3.5 w-3.5 text-[#0F4C81]" />
                      ทดสอบส่งแจ้งเตือน
                    </button>
                  )}
                </div>
                {notifFeedback && (
                  <p className="text-[11px] text-slate-600">{notifFeedback}</p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">ประวัติ Daily Pretest ล่าสุด</h2>
            {dp.records.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                ยังไม่มีประวัติ Daily Pretest — กดปุ่มด้านบนเพื่อเริ่มวันแรกและสร้าง Streak
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {dp.records.slice(0, 7).map((r) => (
                  <div key={`${r.date}-${r.sessionId}`} className="flex items-center justify-between py-2.5 text-xs">
                    <span className="font-mono text-slate-700">{r.date}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {r.score}/{r.questionCount} ({r.accuracy}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        confirmLabel={pendingConfirm?.confirmLabel}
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

/* ==================== 2. 90-DAY STUDY PLANNER & READINESS VIEW ==================== */
interface StudyPlanner90ViewProps {
  db: AppDatabase;
  onUpdateStudyPlan: (next: StudyPlanState) => void;
  onStartDailyPretest: (count: number) => void;
  onStartTargetedIds: (mode: 'adaptive' | 'wrong_book' | 'exam', title: string, ids: string[]) => void;
}

export const StudyPlanner90View: React.FC<StudyPlanner90ViewProps> = ({
  db,
  onUpdateStudyPlan,
  onStartDailyPretest,
  onStartTargetedIds,
}) => {
  const overview = useMemo(() => buildStudyPlanOverview(db), [db]);
  const [plannerNotifPerm, setPlannerNotifPerm] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [examDateDraft, setExamDateDraft] = useState(db.studyPlan.examDate);
  const [baseDailyDraft, setBaseDailyDraft] = useState(db.studyPlan.baseDailyQuestions);
  const [autoAdjustDraft, setAutoAdjustDraft] = useState(db.studyPlan.autoAdjustWorkload);
  const [pendingPreview, setPendingPreview] = useState<StudyPlanAdjustmentPreview | null>(null);
  const [activeFocusTab, setActiveFocusTab] = useState<PlannerTopicCategory>(() =>
    overview.weakTopics.length > 0 ? 'weak_topic' : 'insufficient_evidence'
  );

  React.useEffect(() => {
    setExamDateDraft(db.studyPlan.examDate);
    setBaseDailyDraft(db.studyPlan.baseDailyQuestions);
    setAutoAdjustDraft(db.studyPlan.autoAdjustWorkload);
  }, [db.studyPlan.examDate, db.studyPlan.baseDailyQuestions, db.studyPlan.autoAdjustWorkload]);

  const hasPlanChanges =
    examDateDraft !== db.studyPlan.examDate ||
    baseDailyDraft !== db.studyPlan.baseDailyQuestions ||
    autoAdjustDraft !== db.studyPlan.autoAdjustWorkload;

  const primarySchool = db.targetSchools.find((s) => s.selected) ?? null;
  const readiness = useMemo(
    () => computeReadinessAssessment(db, primarySchool),
    [db, primarySchool]
  );

  const openPlanPreview = (syncP3FocusTopics = true) => {
    const clamped = Math.max(6, Math.min(60, Math.round(baseDailyDraft) || 20));
    const preview = previewStudyPlanAdjustment(db, {
      examDate: examDateDraft,
      baseDailyQuestions: clamped,
      autoAdjustWorkload: autoAdjustDraft,
      syncP3FocusTopics,
    });
    setPendingPreview(preview);
  };

  const handleConfirmPreview = () => {
    if (!pendingPreview) return;
    const nextPlan = applyStudyPlanAdjustment(db.studyPlan, pendingPreview);
    setPendingPreview(null);
    onUpdateStudyPlan(nextPlan);
  };

  const handleCancelPreview = () => {
    setPendingPreview(null);
  };

  const handleLaunchChecklist = (item: StudyPlanChecklistItem) => {
    if (item.actionType === 'daily_pretest') {
      onStartDailyPretest(item.questionCount);
      return;
    }
    if (item.actionType === 'spaced_review') {
      const dueIds = (item.recommendedQuestionIds ?? overview.activeDueWrongBookIds).slice(0, 20);
      if (dueIds.length > 0) {
        onStartTargetedIds('wrong_book', `ทบทวน Spaced Repetition (${dueIds.length} ข้อ)`, dueIds);
      }
      return;
    }
    if (item.actionType === 'mock_exam') {
      const set = generateAdaptivePracticeSet(db, {
        count: item.questionCount,
        includeDueReview: false,
      });
      onStartTargetedIds('exam', `Mock Exam ตามแผน 90 วัน (${set.questionIds.length} ข้อ)`, set.questionIds);
      return;
    }
    if (item.recommendedQuestionIds && item.recommendedQuestionIds.length > 0) {
      onStartTargetedIds(
        'adaptive',
        `ชุดฝึก P3 ตามแผน (${item.recommendedQuestionIds.length} ข้อใหม่)`,
        item.recommendedQuestionIds
      );
      return;
    }
    const adaptive = generateAdaptivePracticeSet(db, { count: item.questionCount });
    onStartTargetedIds('adaptive', adaptive.summary, adaptive.questionIds);
  };

  const handleLaunchTopicRecommendation = (
    rec: StudyPlanTopicRecommendation,
    useReviewFallback = false
  ) => {
    if (!useReviewFallback && rec.selectedQuestionIds.length > 0) {
      onStartTargetedIds(
        'adaptive',
        `แผน P3: ${rec.subjectNameTh} — ${rec.topic} (${rec.selectedQuestionIds.length} ข้อใหม่)`,
        rec.selectedQuestionIds
      );
      return;
    }
    if (rec.reviewFallbackQuestionIds.length > 0) {
      onStartTargetedIds(
        'wrong_book',
        `ทบทวนข้อเดิม: ${rec.subjectNameTh} — ${rec.topic} (${rec.reviewFallbackQuestionIds.length} ข้อ)`,
        rec.reviewFallbackQuestionIds
      );
    }
  };

  const tierLabelTh = (tier: StudyPlanTopicRecommendation['masteryTier']): string => {
    if (tier === 'developing') return 'กำลังพัฒนา (จุดอ่อน)';
    if (tier === 'insufficient') return 'หลักฐานยังไม่พอ';
    if (tier === 'proficient') return 'เข้าใจดี';
    return 'ยืนยันแล้ว (Mastered)';
  };

  const visibleTopicList =
    activeFocusTab === 'weak_topic'
      ? overview.weakTopics
      : activeFocusTab === 'insufficient_evidence'
        ? overview.insufficientEvidenceTopics
        : overview.verifyConsolidateTopics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            แผนการเรียน 90 วัน & การประเมินความพร้อม (Smart P3 Planner)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            จัดลำดับการฝึกตามผล P3 Mastery, ความมั่นใจ, First Attempt และสมุดข้อผิด โดยแยกจุดอ่อนออกจากบทที่หลักฐานยังไม่พอ
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="font-mono">
              นโยบาย Mastery: <strong className="text-slate-700">v{overview.p3PolicyVersion}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#0F4C81]" />
              เวลาฝึกประมาณวันนี้: <strong className="font-mono text-slate-700">~{overview.estimatedTotalMinutes} นาที</strong>
            </span>
            {db.studyPlan.lastSyncedPolicyVersion && (
              <span className="font-mono">
                ซิงก์แผนล่าสุด: v{db.studyPlan.lastSyncedPolicyVersion}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openPlanPreview(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            ปรับแผนตามผล P3 ล่าสุด (Preview)
          </button>

          {plannerNotifPerm === 'granted' ? (
            <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <Bell className="h-3.5 w-3.5" />
              เปิดแจ้งเตือนวันสอบจริงแล้ว
            </span>
          ) : plannerNotifPerm !== 'unsupported' ? (
            <button
              type="button"
              onClick={async () => {
                const res = await requestBrowserNotificationPermission();
                setPlannerNotifPerm(res);
                if (res === 'granted') {
                  sendBrowserNotification(
                    'SMART M.1 EXAM MASTER — เปิดแจ้งเตือนปฏิทิน 90 วันแล้ว',
                    `เหลืออีก ${overview.daysRemaining} วันถึงวันสอบจริง (${db.studyPlan.examDate})`,
                    'smart-m1-planner-enabled'
                  );
                }
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
            >
              <Bell className="h-3.5 w-3.5" />
              เปิดแจ้งเตือนนับถอยหลังวันสอบ
            </button>
          ) : null}
        </div>
      </div>

      {/* Config + Countdown Strip */}
      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="text-xs text-slate-500">นับถอยหลังวันสอบ</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0F4C81] tabular-nums">
            เหลือ {overview.daysRemaining} วัน
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            วันที่ {overview.currentDay}/{overview.totalPlanDays} ({overview.progressPercent}%)
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">เป้าหมายวันนี้ (ปรับตาม P3)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {overview.todayCompletedQuestions} / {overview.todayRecommendedQuestions} ข้อ
          </div>
          <div className="mt-0.5 text-xs text-slate-500 line-clamp-2">
            {overview.workloadAdjustmentReason}
          </div>
        </div>
        <div>
          <label className="text-xs font-medium text-slate-700">กำหนดวันสอบเป้าหมาย</label>
          <input
            type="date"
            value={examDateDraft}
            onChange={(e) => {
              if (!e.target.value) return;
              setExamDateDraft(e.target.value);
            }}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 py-1 font-mono text-xs"
          />
        </div>
        <div className="space-y-2">
          <label className="text-xs font-medium text-slate-700">
            ปริมาณงานฐาน/วัน ({baseDailyDraft} ข้อ)
          </label>
          <input
            type="number"
            min={6}
            max={60}
            value={baseDailyDraft}
            onChange={(e) =>
              setBaseDailyDraft(Math.max(6, Math.min(60, Number(e.target.value) || 20)))
            }
            className="min-h-[44px] w-full rounded-lg border border-slate-200 px-3 py-1 font-mono text-xs"
          />
          <label className="flex min-h-[32px] items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={autoAdjustDraft}
              onChange={(e) => setAutoAdjustDraft(e.target.checked)}
              className="h-4 w-4 accent-[#0F4C81]"
            />
            ปรับภาระงานรายวันอัตโนมัติ
          </label>
          {hasPlanChanges && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => openPlanPreview(true)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                <Eye className="h-3.5 w-3.5" />
                ดูตัวอย่างก่อนปรับแผน
              </button>
              <button
                type="button"
                onClick={() => {
                  setExamDateDraft(db.studyPlan.examDate);
                  setBaseDailyDraft(db.studyPlan.baseDailyQuestions);
                  setAutoAdjustDraft(db.studyPlan.autoAdjustWorkload);
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Official 2570 M.1 Entrance & O-NET P.6 Exam Calendar with 1-Click Countdown Presets */}
      <OfficialExamCalendar2570Card
        currentTargetExamDate={examDateDraft}
        onSelectExamDate={(isoDate) => {
          setExamDateDraft(isoDate);
          onUpdateStudyPlan({
            ...db.studyPlan,
            examDate: isoDate,
            baseDailyQuestions: baseDailyDraft,
            autoAdjustWorkload: autoAdjustDraft,
          });
        }}
      />

      {/* WP-06: P3 Personalized Topic Priority Section (Strictly Separating Weak vs Insufficient Evidence) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">
                ลำดับหัวข้อฝึกส่วนตัวตามหลักฐาน P3 Mastery
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              แยกชัดเจนระหว่าง <strong>จุดอ่อนที่มีหลักฐานยืนยัน</strong> กับ{' '}
              <strong>บทที่ยังมีหลักฐานไม่พอ</strong> (ต้องทำอย่างน้อย {overview.p3Policy.minUniqueQuestions}{' '}
              ข้อไม่ซ้ำใน {overview.p3Policy.minSessions} รอบก่อนสรุป)
            </p>
          </div>
          {overview.excludedWithdrawnCount > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              คัดกรองข้อสอบที่ถูกถอน/ไม่ผ่านเกณฑ์ออก{' '}
              <strong className="font-mono text-slate-800">{overview.excludedWithdrawnCount}</strong> ข้อแล้ว
              (ไม่นำมาคิดเป็นจุดอ่อน)
            </div>
          )}
        </div>

        {/* Category Tabs */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setActiveFocusTab('weak_topic')}
            className={`min-h-[44px] rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
              activeFocusTab === 'weak_topic'
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div>จุดอ่อนที่ควรแก้ก่อน ({overview.weakTopics.length})</div>
            <div className="mt-0.5 text-[11px] font-normal opacity-80">
              มีหลักฐานยืนยันความเข้าใจต่ำกว่าเกณฑ์/ผิดซ้ำ
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveFocusTab('insufficient_evidence')}
            className={`min-h-[44px] rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
              activeFocusTab === 'insufficient_evidence'
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div>หลักฐานยังไม่พอ — รอประเมิน ({overview.insufficientEvidenceTopics.length})</div>
            <div className="mt-0.5 text-[11px] font-normal opacity-80">
              ยังไม่สรุปว่าเป็นจุดอ่อน แนะนำฝึกเก็บหลักฐานเพิ่ม
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveFocusTab('verify_consolidate')}
            className={`min-h-[44px] rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
              activeFocusTab === 'verify_consolidate'
                ? 'border-sky-300 bg-sky-50 text-[#0F4C81]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div>ทบทวน / ยืนยันความเข้าใจ ({overview.verifyConsolidateTopics.length})</div>
            <div className="mt-0.5 text-[11px] font-normal opacity-80">
              ต่อยอดเป็น Mastered หรือคงความแม่นยำตามรอบเวลา
            </div>
          </button>
        </div>

        {/* Recommendations List */}
        {visibleTopicList.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-start gap-2">
            <HelpCircle className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
            <span>
              {activeFocusTab === 'weak_topic'
                ? 'ยังไม่พบหัวข้อจุดอ่อนที่มีหลักฐานยืนยันตามเกณฑ์ปัจจุบัน — ลองดูแท็บ "หลักฐานยังไม่พอ" เพื่อเก็บข้อมูลให้ครบทุกบท'
                : activeFocusTab === 'insufficient_evidence'
                  ? 'ทุกบทในคลังมีหลักฐานเพียงพอตามนโยบาย Mastery แล้ว'
                  : 'ยังไม่มีหัวข้อที่ต้องทบทวนหรือยืนยันเพิ่มเติมในขณะนี้'}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleTopicList.slice(0, 6).map((rec) => (
              <div
                key={rec.id}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2.5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#0F4C81]">
                        {rec.subjectNameTh}
                      </span>
                      <span className="text-sm font-bold text-slate-900">{rec.topic}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          rec.category === 'weak_topic'
                            ? 'bg-rose-100 text-rose-800'
                            : rec.category === 'insufficient_evidence'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-sky-100 text-[#0F4C81]'
                        }`}
                      >
                        {tierLabelTh(rec.masteryTier)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">{rec.reasonTh}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 font-mono">
                      <span>แนะนำ: {rec.recommendedQuestions} ข้อ</span>
                      <span>ข้อใหม่พร้อมฝึก: {rec.unseenAvailable} ข้อ</span>
                      <span>เวลาประมาณ: ~{rec.estimatedMinutes} นาที</span>
                      {rec.signals.dueWrongBookCount > 0 && (
                        <span className="text-rose-700">
                          สมุดข้อผิดครบกำหนด: {rec.signals.dueWrongBookCount} ข้อ
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center shrink-0">
                    {rec.selectedQuestionIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleLaunchTopicRecommendation(rec, false)}
                        className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" />
                        ฝึกข้อใหม่ ({rec.selectedQuestionIds.length} ข้อ)
                      </button>
                    )}
                    {rec.unseenShortfall && rec.reviewFallbackQuestionIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleLaunchTopicRecommendation(rec, true)}
                        className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        ทบทวนข้อเดิม ({rec.reviewFallbackQuestionIds.length} ข้อ)
                      </button>
                    )}
                  </div>
                </div>

                {rec.unseenShortfall && rec.unseenShortfallNoteTh && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>{rec.unseenShortfallNoteTh}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Today's Checklist + Transparent Readiness Assessment */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#0F4C81]" />
              <h2 className="text-base font-semibold text-slate-900">
                ภารกิจประจำวันนี้ — {overview.activePhase.titleTh}
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500">
              รวม ~{overview.estimatedTotalMinutes} นาที
            </span>
          </div>

          <div className="space-y-3">
            {overview.dailyChecklist.map((task) => (
              <div
                key={task.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    {task.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Sliders className="h-4 w-4 shrink-0 text-[#0F4C81]" />
                    )}
                    <span>{task.label}</span>
                  </div>
                  <p className="text-xs text-slate-600">{task.detail}</p>
                  <div className="font-mono text-[11px] text-slate-500">
                    เวลาประมาณ ~{task.estimatedMinutes} นาที
                  </div>
                  {task.unseenShortfall && task.unseenShortfallNoteTh && (
                    <div className="text-[11px] text-amber-800">{task.unseenShortfallNoteTh}</div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={task.actionType === 'spaced_review' && overview.dueReviewCount === 0}
                  onClick={() => handleLaunchChecklist(task)}
                  className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  เริ่มทำ
                </button>
              </div>
            ))}
          </div>

          {/* 6-Phase 90-Day Roadmap */}
          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold text-slate-900">โครงสร้างแผนเตรียมสอบ 6 ระยะ</h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {overview.phases.map((p) => (
                <div
                  key={p.key}
                  className={`rounded-lg border p-3 text-xs ${
                    p.status === 'current'
                      ? 'border-[#0F4C81] bg-sky-50/70'
                      : p.status === 'completed'
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{p.titleTh}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">
                      {p.subtitle}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{p.focusDescription}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Transparent Readiness Assessment */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            การประเมินความพร้อมอย่างโปร่งใส (Readiness Assessment)
          </h2>

          {!readiness.hasSufficientData ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {readiness.statusLabel}
              </div>
              <p className="text-xs leading-relaxed text-amber-900/90">
                ระบบจะไม่แสดงคะแนนความพร้อมที่ไม่มีข้อมูลรองรับ กรุณาทำข้อสอบที่ส่งผลสมบูรณ์อย่างน้อย{' '}
                <span className="font-mono font-semibold">{readiness.minimumAttemptsRequired} ข้อ</span>{' '}
                ครอบคลุมอย่างน้อย{' '}
                <span className="font-mono font-semibold">{readiness.minimumSubjectsRequired} วิชา</span>
              </p>
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex justify-between font-mono">
                  <span>ข้อที่ทำแล้ว</span>
                  <span>
                    {readiness.currentAttempts} / {readiness.minimumAttemptsRequired} ข้อ
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-amber-200/70">
                  <div
                    className="h-full bg-amber-600"
                    style={{
                      width: `${Math.min(100, (readiness.currentAttempts / readiness.minimumAttemptsRequired) * 100)}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between font-mono pt-1">
                  <span>วิชาที่มีข้อมูล (≥3 ข้อ/วิชา)</span>
                  <span>
                    {readiness.coveredSubjectsCount} / {readiness.minimumSubjectsRequired} วิชา
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
                <div className="text-xs text-slate-600">
                  ดัชนีความพร้อมรวม {primarySchool ? `(${primarySchool.schoolName})` : ''}
                </div>
                <div className="mt-1 font-mono text-3xl font-bold text-[#0F4C81] tabular-nums">
                  {readiness.overallScore} / 100
                </div>
                <div className="mt-0.5 text-xs font-semibold text-slate-800">
                  {readiness.statusLabel}
                </div>
              </div>

              {readiness.components && (
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">1. ความแม่นยำถ่วงน้ำหนัก (55%)</span>
                    <span className="font-mono font-semibold">{readiness.components.accuracyScore}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">2. ความเชี่ยวชาญโจทย์ขั้นสูง/แข่งขัน (20%)</span>
                    <span className="font-mono font-semibold">{readiness.components.difficultyMasteryScore}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">3. ประสิทธิภาพการบริหารเวลา (15%)</span>
                    <span className="font-mono font-semibold">{readiness.components.speedEfficiencyScore}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">4. ความสม่ำเสมอและการซ่อมข้อผิด (10%)</span>
                    <span className="font-mono font-semibold">{readiness.components.consistencyRecoveryScore}%</span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="border-t border-slate-100 pt-3">
            <div className="text-xs font-semibold text-slate-700">ข้อมูลรายวิชาทั้ง 6 วิชา</div>
            <div className="mt-2 space-y-1.5 text-xs">
              {readiness.subjectBreakdown.map((s) => (
                <div key={s.subject} className="flex items-center justify-between">
                  <span className="text-slate-700">{s.nameTh}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {s.attempted > 0 ? `${s.accuracy}% (${s.attempted} ข้อ)` : 'ยังไม่มีข้อมูล'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>{readiness.disclaimer}</span>
          </div>
        </div>
      </div>

      {/* WP-06: Preview / Confirm / Cancel Modal */}
      {pendingPreview && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="study-plan-preview-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="study-plan-preview-title" className="text-base font-bold text-slate-900">
                  ตัวอย่างการปรับแผนการเรียน (Plan Adjustment Preview)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  คำนวณจากนโยบาย P3 Mastery <strong className="font-mono">v{pendingPreview.policyVersion}</strong> — ตรวจสอบรายละเอียดก่อนกดยืนยัน
                </p>
              </div>
              <button
                type="button"
                onClick={handleCancelPreview}
                aria-label="ปิดหน้าต่างตัวอย่างแผน"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Diff Table */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-800">สรุปสิ่งที่เปลี่ยนแปลง</div>
              {pendingPreview.changes.length === 0 ? (
                <p className="text-xs text-slate-600">
                  ค่าตั้งต้นและลำดับหัวข้อตรงกับแผนล่าสุดแล้ว (กดยืนยันเพื่ออัปเดตเวลาซิงก์ล่าสุด หรือกดยกเลิกเพื่อปิด)
                </p>
              ) : (
                <div className="space-y-2">
                  {pendingPreview.changes.map((c) => (
                    <div
                      key={c.field}
                      className="flex flex-col gap-0.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="font-medium text-slate-700">{c.labelTh}</span>
                      <span className="font-mono text-slate-900">
                        <span className="text-slate-400 line-through">{c.before}</span> →{' '}
                        <strong className="text-[#0F4C81]">{c.after}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Preview Impact Summary */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-slate-500">โควตาวันนี้หลังปรับแผน</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F4C81]">
                  {pendingPreview.previewOverview.todayRecommendedQuestions} ข้อ
                </div>
                <div className="text-[11px] text-slate-500">
                  เวลาประมาณ ~{pendingPreview.previewOverview.estimatedTotalMinutes} นาที
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-slate-500">หัวข้อจุดอ่อนยืนยันแล้ว</div>
                <div className="mt-1 font-mono text-lg font-bold text-rose-700">
                  {pendingPreview.previewOverview.weakTopics.length} บท
                </div>
                <div className="text-[11px] text-slate-500">
                  หลักฐานยังไม่พอ: {pendingPreview.previewOverview.insufficientEvidenceTopics.length} บท
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="text-slate-500">งานเดิมที่เก็บรักษาไว้</div>
                <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
                  {pendingPreview.preservedTodayCompletedQuestions} ข้อวันนี้
                </div>
                <div className="text-[11px] text-slate-500">
                  Milestone เดิม: {pendingPreview.preservedCompletedMilestonesCount} รายการ
                </div>
              </div>
            </div>

            {/* Top P3 Focus Preview */}
            {pendingPreview.proposedPlan.pinnedFocusTopics &&
              pendingPreview.proposedPlan.pinnedFocusTopics.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-800">
                    หัวข้อโฟกัสที่แผนจะจัดลำดับก่อน
                  </div>
                  <div className="space-y-1.5">
                    {pendingPreview.proposedPlan.pinnedFocusTopics.map((t, idx) => (
                      <div
                        key={`${t.subject}-${t.topic}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <span>
                          <strong className="text-[#0F4C81]">{SUBJECT_MAP[t.subject]?.nameTh ?? t.subject}</strong> — {t.topic}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {t.category === 'weak_topic'
                            ? 'จุดอ่อนยืนยันแล้ว'
                            : 'เก็บหลักฐานเพิ่ม'}{' '}
                          · {t.recommendedQuestions} ข้อ
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {pendingPreview.unseenShortfallCount > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  พบ {pendingPreview.unseenShortfallCount} บทที่มีข้อสอบใหม่น้อยกว่าจำนวนที่แนะนำ — ระบบจะไม่ผสมข้อสอบซ้ำโดยไม่แจ้ง และเปิดให้เลือกทบทวนข้อเดิมได้เอง
                </span>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{pendingPreview.guaranteeTh}</span>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={handleCancelPreview}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก (ไม่เปลี่ยนแปลงแผน)
              </button>
              <button
                type="button"
                onClick={handleConfirmPreview}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                <CheckCircle2 className="h-4 w-4" />
                ยืนยันปรับแผนการเรียน
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== 3. SCHOOL TARGET DATABASE VIEW ==================== */
interface SchoolTargetsViewProps {
  db: AppDatabase;
  onUpdateTargetSchools: (next: TargetSchool[]) => void;
}

export const SchoolTargetsView: React.FC<SchoolTargetsViewProps> = ({
  db,
  onUpdateTargetSchools,
}) => {
  const [editing, setEditing] = useState<TargetSchool | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [pendingSchoolConfirm, setPendingSchoolConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);

  const selectedCount = db.targetSchools.filter((s) => s.selected).length;

  const openNewSchool = () => {
    setUrlError(null);
    setEditing({
      id: `school-custom-${Date.now()}`,
      schoolName: '',
      program: '',
      examSubjects: ['math', 'science', 'english', 'thai', 'social'],
      subjectWeights: {},
      admissionCriteria: '',
      applicationDates: '',
      examDate: '',
      officialSourceUrl: 'https://',
      verificationStatus: 'user_verified',
      selected: true,
      notes: '',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.schoolName.trim()) {
      setUrlError('กรุณาระบุชื่อโรงเรียน');
      return;
    }
    if (!isSafeHttpsUrl(editing.officialSourceUrl)) {
      setUrlError('URL แหล่งอ้างอิงทางการต้องเริ่มต้นด้วย https:// และเป็นลิงก์ที่ถูกต้อง');
      return;
    }
    const updated: TargetSchool = {
      ...editing,
      updatedAt: new Date().toISOString(),
    };
    const exists = db.targetSchools.some((s) => s.id === updated.id);
    const next = exists
      ? db.targetSchools.map((s) => (s.id === updated.id ? updated : s))
      : [updated, ...db.targetSchools];

    setPendingSchoolConfirm({
      title: exists ? 'ยืนยันการแก้ไขข้อมูลโรงเรียนเป้าหมาย' : 'ยืนยันการเพิ่มโรงเรียนเป้าหมายใหม่',
      description: exists
        ? `คุณต้องการบันทึกการเปลี่ยนแปลงข้อมูลของ "${updated.schoolName}" ใช่หรือไม่?`
        : `คุณต้องการเพิ่ม "${updated.schoolName}" เข้าสู่รายการโรงเรียนเป้าหมายใช่หรือไม่?`,
      details: [
        `โรงเรียน: ${updated.schoolName}`,
        `แผน/โครงการ: ${updated.program || '-'}`,
        `วันสอบ: ${updated.examDate || '-'}`,
      ],
      confirmLabel: exists ? 'ยืนยันบันทึกการแก้ไข' : 'ยืนยันเพิ่มโรงเรียน',
      action: () => {
        onUpdateTargetSchools(next);
        setEditing(null);
      },
    });
  };

  const toggleSelect = (id: string) => {
    const target = db.targetSchools.find((s) => s.id === id);
    if (!target) return;
    const willSelect = !target.selected;
    setPendingSchoolConfirm({
      title: willSelect ? 'ยืนยันเลือกเป็นโรงเรียนเป้าหมาย' : 'ยืนยันเอาออกจากรายการเป้าหมาย',
      description: willSelect
        ? `คุณต้องการเพิ่ม "${target.schoolName}" เข้าในรายชื่อโรงเรียนเป้าหมายหลักใช่หรือไม่?`
        : `คุณต้องการนำ "${target.schoolName}" ออกจากรายชื่อโรงเรียนเป้าหมายหลักใช่หรือไม่?`,
      confirmLabel: willSelect ? 'ยืนยันเพิ่มเป้าหมาย' : 'ยืนยันเอาออก',
      danger: !willSelect,
      action: () =>
        onUpdateTargetSchools(
          db.targetSchools.map((s) => (s.id === id ? { ...s, selected: willSelect } : s))
        ),
    });
  };

  const deleteSchool = (id: string) => {
    const target = db.targetSchools.find((s) => s.id === id);
    if (!target) return;
    setPendingSchoolConfirm({
      title: 'ยืนยันการลบโรงเรียนเป้าหมาย',
      description: `คุณต้องการลบ "${target.schoolName}" ออกจากฐานข้อมูลโรงเรียนเป้าหมายของคุณอย่างถาวรใช่หรือไม่?`,
      details: [`โรงเรียน: ${target.schoolName}`, `โครงการ: ${target.program || '-'}`],
      confirmLabel: 'ยืนยันลบโรงเรียนนี้',
      danger: true,
      action: () => onUpdateTargetSchools(db.targetSchools.filter((s) => s.id !== id)),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            ฐานข้อมูลโรงเรียนเป้าหมาย (School Target Database)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            บันทึกเป้าหมายได้หลายโรงเรียนพร้อมกัน โดยไม่อุปโลกน์วันสอบหรือเกณฑ์รับสมัคร — อ้างอิงจากเว็บไซต์ทางการเท่านั้น (เลือกอยู่ {selectedCount} โรงเรียน)
          </p>
        </div>
        <button
          type="button"
          onClick={openNewSchool}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          เพิ่มโรงเรียนเป้าหมาย
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-xs text-sky-950">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C81]" />
        <span>
          <strong>นโยบายข้อมูลจริง (Zero Fabricated Admission Data):</strong> รายการตั้งต้นเชื่อมโยงไปยังโดเมนทางการของโรงเรียนเท่านั้น ผู้ปกครองหรือนักเรียนสามารถกด "แก้ไข/ยืนยันเกณฑ์" เพื่อกรอกวันรับสมัคร วันสอบ และค่าน้ำหนักรายวิชาจากประกาศรับสมัครฉบับจริงของปีการศึกษานั้นได้ทันที
        </span>
      </div>

      <OfficialExamCalendar2570Card defaultCollapsedDetails />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {db.targetSchools.map((school) => {
          const readiness = computeReadinessAssessment(db, school);
          return (
            <div
              key={school.id}
              className={`rounded-xl border bg-white p-5 space-y-3 ${
                school.selected ? 'border-[#0F4C81] ring-1 ring-[#0F4C81]/20' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <School className="h-4 w-4 shrink-0 text-[#0F4C81]" />
                    <h2 className="font-semibold text-slate-900">{school.schoolName}</h2>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">{school.program}</div>
                </div>
                <label className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={school.selected}
                    onChange={() => toggleSelect(school.id)}
                    className="h-4 w-4 accent-[#0F4C81]"
                  />
                  เป้าหมาย
                </label>
              </div>

              <div className="space-y-1.5 text-xs text-slate-700 border-t border-slate-100 pt-3">
                <div>
                  <span className="font-semibold text-slate-900">สถานะข้อมูล: </span>
                  {school.verificationStatus === 'user_verified' ? (
                    <span className="font-semibold text-emerald-700">ยืนยันจากประกาศทางการแล้ว</span>
                  ) : (
                    <span className="font-medium text-amber-700">
                      ลิงก์ทางการเท่านั้น (รอตรวจสอบประกาศปีล่าสุด)
                    </span>
                  )}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">วิชาสอบ: </span>
                  {school.examSubjects.map((k) => {
                    const w = school.subjectWeights[k];
                    return `${SUBJECT_MAP[k].nameTh}${w ? ` (${w}%)` : ''}`;
                  }).join(', ')}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">เกณฑ์รับสมัคร: </span>
                  {school.admissionCriteria}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">วันรับสมัคร: </span>
                  {school.applicationDates} ·{' '}
                  <span className="font-semibold text-slate-900">วันสอบ: </span>
                  {school.examDate}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">ความพร้อมตามเกณฑ์วิชานี้: </span>
                  <span className="font-mono font-semibold text-[#0F4C81]">
                    {readiness.hasSufficientData ? `${readiness.overallScore}/100` : 'ข้อมูลยังไม่เพียงพอ (ต้องทำ ≥30 ข้อ)'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                <a
                  href={isSafeHttpsUrl(school.officialSourceUrl) ? school.officialSourceUrl : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#0F4C81] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  เว็บไซต์ทางการ
                </a>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUrlError(null);
                      setEditing({ ...school });
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    แก้ไข/ยืนยันเกณฑ์
                  </button>
                  {db.targetSchools.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteSchool(school.id)}
                      className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label="ลบโรงเรียนเป้าหมาย"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add/Edit Target School Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSaveSchool}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              บันทึกข้อมูลโรงเรียนเป้าหมาย (อ้างอิงประกาศทางการ)
            </h2>
            {urlError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {urlError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-slate-700">ชื่อโรงเรียน</label>
                <input
                  required
                  value={editing.schoolName}
                  onChange={(e) => setEditing({ ...editing, schoolName: e.target.value })}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">แผนการเรียน / โครงการ</label>
                <input
                  value={editing.program}
                  onChange={(e) => setEditing({ ...editing, program: e.target.value })}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">วันรับสมัคร (จากประกาศจริง)</label>
                <input
                  value={editing.applicationDates}
                  onChange={(e) => setEditing({ ...editing, applicationDates: e.target.value })}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">วันสอบคัดเลือก (จากประกาศจริง)</label>
                <input
                  value={editing.examDate}
                  onChange={(e) => setEditing({ ...editing, examDate: e.target.value })}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700">URL แหล่งประกาศทางการ (https://)</label>
              <input
                type="url"
                required
                value={editing.officialSourceUrl}
                onChange={(e) => setEditing({ ...editing, officialSourceUrl: e.target.value })}
                className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700">เกณฑ์การคัดเลือกอย่างเป็นทางการ</label>
              <textarea
                rows={2}
                value={editing.admissionCriteria}
                onChange={(e) => setEditing({ ...editing, admissionCriteria: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"
              />
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700">วิชาสอบและน้ำหนักคะแนน (% ถ้ามีในประกาศ)</div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SUBJECTS.map((s) => {
                  const checked = editing.examSubjects.includes(s.key);
                  return (
                    <div key={s.key} className="rounded-lg border border-slate-200 p-2 text-xs space-y-1">
                      <label className="flex items-center gap-1.5 font-medium text-slate-800">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const nextSubjs = checked
                              ? editing.examSubjects.filter((x) => x !== s.key)
                              : [...editing.examSubjects, s.key];
                            setEditing({ ...editing, examSubjects: nextSubjs });
                          }}
                          className="accent-[#0F4C81]"
                        />
                        {s.nameTh}
                      </label>
                      {checked && (
                        <input
                          type="number"
                          min={0}
                          max={100}
                          placeholder="น้ำหนัก %"
                          value={editing.subjectWeights[s.key] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : undefined;
                            setEditing({
                              ...editing,
                              subjectWeights: { ...editing.subjectWeights, [s.key]: val },
                            });
                          }}
                          className="w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={editing.verificationStatus === 'user_verified'}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    verificationStatus: e.target.checked ? 'user_verified' : 'official_portal_only',
                  })
                }
                className="accent-[#0F4C81]"
              />
              ยืนยันว่ากรอกข้อมูลจากประกาศรับสมัครอย่างเป็นทางการของโรงเรียนแล้ว
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#0F4C81] px-4 text-xs font-semibold text-white hover:bg-[#0B3A63]"
              >
                บันทึกข้อมูล
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingSchoolConfirm)}
        title={pendingSchoolConfirm?.title ?? ''}
        description={pendingSchoolConfirm?.description ?? ''}
        details={pendingSchoolConfirm?.details}
        confirmLabel={pendingSchoolConfirm?.confirmLabel}
        danger={pendingSchoolConfirm?.danger}
        onConfirm={() => {
          const fn = pendingSchoolConfirm?.action;
          setPendingSchoolConfirm(null);
          if (fn) fn();
        }}
        onCancel={() => setPendingSchoolConfirm(null)}
      />
    </div>
  );
};

/* ==================== 4. LEARNING RESOURCE CENTER VIEW ==================== */
interface LearningResourcesViewProps {
  db: AppDatabase;
  onImportQuestionsToReview: (questions: Question[], resourceRecord: LearningResourceItem) => void;
}

export const LearningResourcesView: React.FC<LearningResourcesViewProps> = ({
  db,
  onImportQuestionsToReview,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<SubjectKey | 'all'>('all');
  const [importSource, setImportSource] = useState('ข้อสอบ O-NET ป.6 (นำเข้าโดยผู้ใช้จาก สทศ.)');
  const [importJson, setImportJson] = useState('');
  const [legalAttested, setLegalAttested] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    questions: Question[];
    resourceRec: LearningResourceItem;
    rejectedCount: number;
  } | null>(null);

  const visibleResources = db.learningResources.filter(
    (r) => subjectFilter === 'all' || r.subject === 'all' || r.subject === subjectFilter
  );

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!legalAttested) {
      setImportFeedback({
        ok: false,
        msg: 'กรุณายืนยันว่าเอกสาร/ข้อสอบที่นำเข้าได้รับมาอย่างถูกต้องตามกฎหมาย (เช่น ข้อสอบ O-NET เผยแพร่สาธารณะจาก สทศ.)',
      });
      return;
    }
    const res = parseAndValidateImportedQuestions(
      importJson,
      importSource.trim() || 'User Legal Import',
      db.questions,
      db.expansion.pendingQuestions
    );
    if (res.imported.length === 0) {
      setImportFeedback({
        ok: false,
        msg: res.errors[0] || 'ไม่พบข้อสอบที่ผ่านเกณฑ์ความถูกต้อง (ต้องมี subject, question, choices 4 ข้อ, correctIndex 0-3, explanation)',
      });
      return;
    }
    const resourceRec: LearningResourceItem = {
      id: `res-imp-${Date.now()}`,
      title: importSource.trim() || 'ชุดข้อสอบนำเข้าโดยผู้ใช้',
      subject: 'all',
      category: 'imported_material',
      summary: `นำเข้าข้อสอบที่ตรวจสอบโครงสร้างแล้ว ${res.imported.length} ข้อเข้าสู่คิวตรวจสอบ (Review Queue) ใน Question Bank`,
      sourceLabel: importSource.trim() || 'User Legal Import',
      importedQuestionCount: res.imported.length,
      createdAt: new Date().toISOString(),
    };
    setPendingImport({
      questions: res.imported,
      resourceRec,
      rejectedCount: res.rejectedCount,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          ศูนย์การเรียนรู้และคลังสรุป (Learning Resource Center)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          สรุปบทเรียน สูตรสำคัญ แผนภาพต้นฉบับ ลิงก์แหล่งเรียนรู้สาธารณะที่เชื่อถือได้ และระบบนำเข้าข้อสอบ O-NET / ข้อสอบเก่าที่ได้รับอย่างถูกต้องตามกฎหมาย
        </p>
      </div>

      {/* Subject filter */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSubjectFilter('all')}
          className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
            subjectFilter === 'all'
              ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          ทุกวิชา
        </button>
        {SUBJECTS.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSubjectFilter(s.key)}
            className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
              subjectFilter === s.key
                ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {s.nameTh}
          </button>
        ))}
      </div>

      {/* Resource Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {visibleResources.map((res) => (
          <div key={res.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-medium text-slate-500">
                  {res.subject === 'all' ? 'รวมทุกวิชา' : SUBJECT_MAP[res.subject].nameTh} · {res.sourceLabel}
                </div>
                <h2 className="mt-0.5 text-base font-semibold text-slate-900">{res.title}</h2>
              </div>
              <BookOpen className="h-4 w-4 shrink-0 text-[#0F4C81]" />
            </div>

            <p className="text-xs leading-relaxed text-slate-600">{res.summary}</p>

            {res.content && (
              <div className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">
                {res.content}
              </div>
            )}

            {res.formulaList && res.formulaList.length > 0 && (
              <ul className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-800">
                {res.formulaList.map((f, idx) => (
                  <li key={idx} className="font-mono text-[11.5px]">
                    • {f}
                  </li>
                ))}
              </ul>
            )}

            {res.illustration_type && res.illustration_type !== 'none' && res.illustration_data && (
              <QuestionIllustration type={res.illustration_type} data={res.illustration_data} compact />
            )}

            {res.externalUrl && isSafeHttpsUrl(res.externalUrl) && (
              <a
                href={res.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                เปิดแหล่งเรียนรู้ทางการ ({res.externalUrl})
              </a>
            )}
          </div>
        ))}
      </div>

      {/* Legal Past Exam / O-NET Importer */}
      <form
        onSubmit={handleImportSubmit}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-[#0F4C81]" />
          <h2 className="text-base font-semibold text-slate-900">
            นำเข้าข้อสอบ O-NET หรือข้อสอบเก่าที่ได้รับอย่างถูกต้องตามกฎหมาย (JSON)
          </h2>
        </div>
        <p className="text-xs text-slate-600">
          ระบบไม่มีการคัดลอกคลังข้อสอบที่มีลิขสิทธิ์ไว้ล่วงหน้า คุณสามารถนำเข้าไฟล์ JSON ข้อสอบที่ได้รับสิทธิ์หรือเผยแพร่สาธารณะ (เช่น O-NET จาก สทศ.) โดยทุกข้อจะผ่านการตรวจโครงสร้าง กันซ้ำ และเข้าสู่คิว Review Queue ก่อนเปิดใช้งาน
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-slate-700">ชื่อชุดเอกสาร / แหล่งที่มา</label>
            <input
              value={importSource}
              onChange={(e) => setImportSource(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-700">
            วางข้อมูล JSON (Array ของ object ที่มี subject, topic, difficulty, question, choices[4], correctIndex, explanation)
          </label>
          <textarea
            rows={4}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            placeholder='[{"subject":"math","topic":"O-NET ป.6","difficulty":"NORMAL","question":"...","choices":["ก","ข","ค","ง"],"correctIndex":0,"explanation":"..."}]'
            className="mt-1 w-full rounded-lg border border-slate-200 p-3 font-mono text-xs"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={legalAttested}
            onChange={(e) => setLegalAttested(e.target.checked)}
            className="h-4 w-4 accent-[#0F4C81]"
          />
          ขอยืนยันว่าเนื้อหาที่นำเข้าเป็นข้อสอบที่ได้รับมาอย่างถูกต้องตามกฎหมายหรือเป็นเอกสารเผยแพร่สาธารณะ
        </label>

        {importFeedback && (
          <div
            className={`rounded-lg border p-3 text-xs ${
              importFeedback.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {importFeedback.msg}
          </div>
        )}

        <button
          type="submit"
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
        >
          <Upload className="h-4 w-4" />
          ตรวจสอบและนำเข้าสู่คิว Review Queue
        </button>
      </form>

      <ConfirmDialog
        open={Boolean(pendingImport)}
        title="ยืนยันการนำเข้าชุดข้อสอบเข้าสู่ระบบ"
        description="ตรวจสอบจำนวนข้อสอบที่ผ่านเกณฑ์ก่อนเพิ่มเข้าสู่คิวตรวจสอบ (Review Queue)"
        details={
          pendingImport
            ? [
                `แหล่งที่มา: ${pendingImport.resourceRec.title}`,
                `จำนวนที่ผ่านเกณฑ์: ${pendingImport.questions.length} ข้อ`,
                `ตัดรายการซ้ำ/ไม่สมบูรณ์ออก: ${pendingImport.rejectedCount} ข้อ`,
              ]
            : undefined
        }
        confirmLabel="ยืนยันนำเข้าข้อสอบ"
        onConfirm={() => {
          if (pendingImport) {
            onImportQuestionsToReview(pendingImport.questions, pendingImport.resourceRec);
            setImportJson('');
            setImportFeedback({
              ok: true,
              msg: `นำเข้าสำเร็จ ${pendingImport.questions.length} ข้อ (ตัดรายการซ้ำ/ไม่สมบูรณ์ออก ${pendingImport.rejectedCount} ข้อ) — ส่งเข้าคิวตรวจสอบใน Question Bank แล้ว`,
            });
          }
          setPendingImport(null);
        }}
        onCancel={() => setPendingImport(null)}
      />
    </div>
  );
};
