import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Save,
  AlertTriangle,
  CheckCircle2,
  UserCheck,
  Clock,
  Flame,
  TrendingUp,
  ShieldAlert,
  Info,
  Link2,
  UserPlus,
  Unlink,
  RefreshCw,
  Calendar,
  FileDown,
  Copy,
  Check,
  Printer,
  GraduationCap,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { AppDatabase, SUBJECT_MAP, StudentProfile, TOPIC_MASTERY_LABELS } from '../types/exam';
import { CurfewParentPanel } from '../components/DailyPretestGate';
import { ParentGradeCountdownPanel } from '../components/GradeCountdownCard';
import { AuthUser, LinkedChildSummary } from '../types/auth';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatMinutesSecondsTh,
  formatSeconds,
} from '../lib/storageEngine';
import {
  computeReadinessAssessment,
  getDueReviewEntries,
} from '../lib/adaptiveEngine';
import { computeP3MasteryReport } from '../lib/masteryEngine';
import { BANGKOK_TIMEZONE, getBangkokDateKey } from '../lib/dateUtils';
import { computeTimeframeReport, summarizeSessionAttempts } from '../lib/reportMetrics';
import {
  getParentChildren,
  linkParentWithCode,
  revokeParentStudentLink,
  updateParentChildGoals,
} from '../lib/authClient';
import { downloadParentProgressPdf } from '../lib/parentReportPdf';
import { computeParentWeeklySummary } from '../lib/parentWeeklySummary';
import { APP_BRAND_NAME, APP_VERSION_TAG } from '../lib/appVersion';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  INTEGRITY_EVENT_LABELS,
  IntegrityEvidencePanel,
  countIntegrityEvidenceItems,
  formatBangkokTimeOnly,
} from '../components/IntegrityEvidencePanel';

interface ParentDashboardViewProps {
  db: AppDatabase;
  authUser: AuthUser;
  onUpdateProfile: (profile: StudentProfile) => void;
}

type TimeframeKey = 'daily' | 'weekly' | 'monthly';

export const ParentDashboardView: React.FC<ParentDashboardViewProps> = ({
  db,
  authUser,
  onUpdateProfile,
}) => {
  const isParentRole = authUser.role === 'PARENT';
  const [linkedChildren, setLinkedChildren] = useState<LinkedChildSummary[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [loadingChildren, setLoadingChildren] = useState<boolean>(isParentRole);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [linkStatusMsg, setLinkStatusMsg] = useState<string | null>(null);
  const [linkErrorMsg, setLinkErrorMsg] = useState<string | null>(null);
  const [linkingBusy, setLinkingBusy] = useState(false);

  const [timeframe, setTimeframe] = useState<TimeframeKey>('weekly');
  const [profileForm, setProfileForm] = useState<StudentProfile>(db.profile);
  const [examDateInput, setExamDateInput] = useState<string>(db.studyPlan.examDate);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const [copiedLineSummary, setCopiedLineSummary] = useState<boolean>(false);
  const [expandedEvidenceSessionId, setExpandedEvidenceSessionId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    action: () => void | Promise<void>;
  } | null>(null);

  const refreshChildren = useCallback(async () => {
    if (!isParentRole) return;
    setLoadingChildren(true);
    setLinkErrorMsg(null);
    try {
      const res = await getParentChildren();
      setLinkedChildren(res.children);
      setSelectedStudentId((prev) => {
        if (prev && res.children.some((c) => c.studentId === prev)) return prev;
        return res.children[0]?.studentId ?? null;
      });
    } catch (err) {
      setLinkErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลบุตรหลานได้');
    } finally {
      setLoadingChildren(false);
    }
  }, [isParentRole]);

  useEffect(() => {
    void refreshChildren();
  }, [refreshChildren]);

  const selectedChild = useMemo(
    () => linkedChildren.find((c) => c.studentId === selectedStudentId) ?? null,
    [linkedChildren, selectedStudentId]
  );

  // Build isolated analytics view strictly scoped to the selected linked child when role === PARENT
  const viewDb: AppDatabase = useMemo(() => {
    if (!isParentRole || !selectedChild) return db;
    return {
      ...db,
      profile: {
        ...db.profile,
        ...(selectedChild.profile ?? {}),
        name: selectedChild.profile?.name || selectedChild.displayName,
      },
      history: Array.isArray(selectedChild.history) ? selectedChild.history : [],
      historyScope: selectedChild.historyScope,
      activeSessions: Array.isArray(selectedChild.activeSessions)
        ? selectedChild.activeSessions.filter((s) => s && s.status !== 'completed')
        : [],
      wrongBook: selectedChild.wrongBook ?? {},
      dailyPretest: {
        ...db.dailyPretest,
        ...(selectedChild.dailyPretest ?? {}),
        records: Array.isArray(selectedChild.dailyPretest?.records)
          ? selectedChild.dailyPretest.records
          : [],
      },
      studyPlan: {
        ...db.studyPlan,
        ...(selectedChild.studyPlan ?? {}),
      },
    };
  }, [db, isParentRole, selectedChild]);

  useEffect(() => {
    setProfileForm(viewDb.profile);
    setExamDateInput(viewDb.studyPlan.examDate || db.studyPlan.examDate);
  }, [viewDb.profile, viewDb.studyPlan.examDate, db.studyPlan.examDate]);

  const analytics = useMemo(() => computePerformanceAnalytics(viewDb), [viewDb]);
  const readiness = useMemo(() => computeReadinessAssessment(viewDb), [viewDb]);
  const p3Report = useMemo(() => computeP3MasteryReport(viewDb), [viewDb]);

  const weakTopics = analytics.topicStats.filter((t) => t.status === 'weak');
  const strongSubjects = analytics.subjectStats.filter(
    (s) => s.attempted >= 3 && s.accuracy >= 75
  );
  const totalStudySec = viewDb.history.reduce((acc, h) => acc + h.elapsedSec, 0);
  const unmasteredWrong = Object.values(viewDb.wrongBook).filter((w) => !w.mastered).length;
  const dueReviewCount = useMemo(
    () => getDueReviewEntries(viewDb.wrongBook).length,
    [viewDb.wrongBook]
  );

  const timeframeMetrics = useMemo(
    () => computeTimeframeReport(viewDb.history, timeframe),
    [viewDb.history, timeframe]
  );

  const subjectChartData = analytics.subjectStats.map((s) => ({
    วิชา: s.nameTh,
    ความแม่นยำ: s.accuracy,
    เวลาเฉลี่ย: s.avgTimeSec,
  }));

  const executeLinkChild = async (cleaned: string) => {
    setLinkingBusy(true);
    setLinkErrorMsg(null);
    setLinkStatusMsg(null);
    try {
      const res = await linkParentWithCode(cleaned);
      setInviteCodeInput('');
      setLinkStatusMsg(
        `เชื่อมต่อกับบัญชีนักเรียน ${res.student?.displayName ?? ''} เรียบร้อยแล้ว`
      );
      await refreshChildren();
      if (res.student?.id) setSelectedStudentId(res.student.id);
    } catch (err) {
      setLinkErrorMsg(err instanceof Error ? err.message : 'รหัสเชิญไม่ถูกต้องหรือหมดอายุแล้ว');
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleLinkChild = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    setPendingConfirm({
      title: 'ยืนยันการเพิ่มและเชื่อมต่อบัญชีบุตรหลาน',
      description: 'คุณต้องการใช้รหัสเชิญนี้เพื่อเพิ่มบัญชีนักเรียนเข้าสู่แดชบอร์ดผู้ปกครองใช่หรือไม่?',
      details: [`รหัสเชิญที่ใช้: ${cleaned}`],
      confirmLabel: 'ยืนยันเชื่อมต่อนักเรียน',
      action: () => executeLinkChild(cleaned),
    });
  };

  const executeRevokeChild = async (child: LinkedChildSummary) => {
    setLinkingBusy(true);
    setLinkErrorMsg(null);
    setLinkStatusMsg(null);
    try {
      await revokeParentStudentLink(child.linkId);
      setLinkStatusMsg(`ยกเลิกการเชื่อมต่อกับ ${child.displayName} แล้ว`);
      await refreshChildren();
    } catch (err) {
      setLinkErrorMsg(err instanceof Error ? err.message : 'ยกเลิกการเชื่อมต่อไม่สำเร็จ');
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleRevokeChild = (child: LinkedChildSummary) => {
    setPendingConfirm({
      title: 'ยืนยันการยกเลิกเชื่อมต่อบุตรหลาน',
      description:
        'หากยกเลิกการเชื่อมต่อ บัญชีผู้ปกครองนี้จะไม่สามารถดูรายงานหรือแก้ไขเป้าหมายของนักเรียนคนนี้ได้อีกจนกว่าจะเชื่อมรหัสเชิญใหม่',
      details: [
        `ชื่อนักเรียน: ${child.displayName} (@${child.username})`,
        `จำนวนชุดที่สอบแล้ว: ${child.history.length} ชุด`,
      ],
      confirmLabel: 'ยืนยันยกเลิกการเชื่อมต่อ',
      danger: true,
      action: () => executeRevokeChild(child),
    });
  };

  const executeSaveProfile = async () => {
    if (isParentRole && selectedChild) {
      setLinkingBusy(true);
      setLinkErrorMsg(null);
      try {
        await updateParentChildGoals(selectedChild.studentId, {
          targetSchool: profileForm.targetSchool,
          dailyGoalQuestions: profileForm.dailyGoalQuestions,
          examDate: examDateInput || undefined,
        });
        setSavedNotice('บันทึกเป้าหมายและตารางสอบของนักเรียนลงเซิร์ฟเวอร์แล้ว');
        await refreshChildren();
        window.setTimeout(() => setSavedNotice(null), 2500);
      } catch (err) {
        setLinkErrorMsg(err instanceof Error ? err.message : 'บันทึกเป้าหมายไม่สำเร็จ');
      } finally {
        setLinkingBusy(false);
      }
      return;
    }

    const effectiveFrom = getBangkokDateKey();
    const prevHistory = Array.isArray(viewDb.profile.goalHistory) ? viewDb.profile.goalHistory : [];
    const nextProfile: StudentProfile = {
      ...profileForm,
      dailyGoalQuestions: Math.max(6, Math.min(100, Math.round(profileForm.dailyGoalQuestions) || 20)),
      ...(profileForm.dailyGoalQuestions !== viewDb.profile.dailyGoalQuestions
        ? {
            dailyGoalEffectiveFrom: effectiveFrom,
            goalHistory: [
              ...prevHistory.slice(-19),
              {
                type: 'daily',
                previousTarget: viewDb.profile.dailyGoalQuestions,
                nextTarget: Math.max(
                  6,
                  Math.min(100, Math.round(profileForm.dailyGoalQuestions) || 20)
                ),
                effectiveFrom,
                updatedAt: new Date().toISOString(),
                updatedBy: 'parent',
              },
            ],
          }
        : {}),
    };
    onUpdateProfile(nextProfile);
    setSavedNotice('บันทึกข้อมูลเรียบร้อยแล้ว');
    window.setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const oldSchool = viewDb.profile.targetSchool || '-';
    const newSchool = profileForm.targetSchool || '-';
    const oldDaily = viewDb.profile.dailyGoalQuestions;
    const newDaily = Math.max(6, Math.min(100, Math.round(profileForm.dailyGoalQuestions) || 20));
    const oldExamDate = viewDb.studyPlan.examDate || '-';
    const newExamDate = examDateInput || viewDb.studyPlan.examDate || '-';
    const effectiveFrom = getBangkokDateKey();

    const schoolSummary =
      oldSchool !== newSchool ? `${oldSchool} → ${newSchool}` : `${newSchool} (ไม่เปลี่ยนแปลง)`;
    const goalDirection =
      newDaily > oldDaily
        ? `เพิ่มขึ้น (${oldDaily} → ${newDaily} ข้อ/วัน)`
        : newDaily < oldDaily
          ? `ลดลง (${oldDaily} → ${newDaily} ข้อ/วัน)`
          : `${newDaily} ข้อ/วัน (เท่าเดิม)`;
    const examDateSummary =
      oldExamDate !== newExamDate
        ? `${oldExamDate} → ${newExamDate}`
        : `${newExamDate} (ไม่เปลี่ยนแปลง)`;

    setPendingConfirm({
      title: 'ยืนยันการบันทึก/ปรับเป้าหมายการเรียน',
      description: `ตรวจสอบรายละเอียดก่อน–หลังของ ${viewDb.profile.name} ก่อนยืนยันบันทึก`,
      details: [
        `โรงเรียนเป้าหมาย: ${schoolSummary}`,
        `เป้าหมายรายวัน: ${goalDirection}`,
        `กำหนดวันสอบเข้า ม.1: ${examDateSummary}`,
        `เริ่มมีผลตั้งแต่: ${effectiveFrom} (ไม่เขียนทับสถิติช่วงที่จบแล้ว)`,
      ],
      confirmLabel: 'ยืนยันบันทึกเป้าหมาย',
      action: () => executeSaveProfile(),
    });
  };

  const handleDownloadParentReport = () => {
    const lines = [
      `รายงานความก้าวหน้าการเตรียมสอบเข้า ม.1 — ${APP_BRAND_NAME} (6 วิชา)`,
      `วันที่ออกรายงาน: ${new Date().toLocaleString('th-TH', { timeZone: BANGKOK_TIMEZONE })}`,
      `ผู้ปกครอง: ${authUser.displayName} (${authUser.email})`,
      `นักเรียน: ${viewDb.profile.name} (${viewDb.profile.grade})`,
      `โรงเรียนเป้าหมาย: ${viewDb.profile.targetSchool}`,
      `กำหนดวันสอบ: ${viewDb.studyPlan.examDate}`,
      `------------------------------------------------------------`,
      `การประเมินความพร้อมแบบโปร่งใส: ${
        readiness.hasSufficientData && readiness.overallScore !== null
          ? `${readiness.overallScore}/100 (${readiness.statusLabel})`
          : `ข้อมูลยังไม่เพียงพอ (ทำแล้ว ${readiness.currentAttempts}/${readiness.minimumAttemptsRequired} ข้อ, ครอบคลุม ${readiness.coveredSubjectsCount}/${readiness.minimumSubjectsRequired} วิชา)`
      }`,
      `หมายเหตุความโปร่งใส: ${readiness.disclaimer}`,
      `Daily Pretest Streak: ${viewDb.dailyPretest.currentStreak} วัน (สูงสุด ${viewDb.dailyPretest.longestStreak} วัน)`,
      `จำนวนครั้งที่สอบ${viewDb.historyScope?.hasMore ? ` (ขอบเขต ${viewDb.history.length} ชุดที่โหลด มีประวัติเก่าเพิ่มเติม)` : 'ทั้งหมด'}: ${viewDb.history.length} ครั้ง`,
      `จำนวนข้อที่ฝึกทำรวม: ${analytics.totalAttempts} ข้อ`,
      `ความแม่นยำเฉลี่ยรวม: ${analytics.totalAttempts > 0 ? `${analytics.overallAccuracy}%` : 'ไม่มีข้อมูล'}`,
      `เวลาฝึกสะสมรวม: ${formatSeconds(totalStudySec)}`,
      `ข้อที่ผิดรอทบทวน: ${unmasteredWrong} ข้อ (ครบกำหนดทบทวนวันนี้ ${dueReviewCount} ข้อ)`,
      ``,
      `คะแนนแยกรายวิชา (ครบ 6 วิชา):`,
      ...analytics.subjectStats.map(
        (s) =>
          `- ${s.nameTh}: ความแม่นยำ ${s.attempted > 0 ? `${s.accuracy}%` : '-'} (ทำแล้ว ${s.attempted} ข้อ, เฉลี่ย ${s.attempted > 0 ? `${s.avgTimeSec} วินาที/ข้อ` : '-'})`
      ),
      ``,
      `บทเรียนจุดอ่อนที่ควรเร่งทบทวน:`,
      ...(weakTopics.length > 0
        ? weakTopics.map(
            (w) =>
              `- [${SUBJECT_MAP[w.subject].nameTh}] ${w.topic}: ความแม่นยำ ${w.accuracy}% (เฉลี่ย ${w.avgTimeSec}s / เกณฑ์ ${w.recommendedSec}s)`
          )
        : ['- ยังไม่พบจุดอ่อนวิกฤต หรือยังต้องทำข้อสอบเพิ่มเติมเพื่อประเมิน']),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Parent_Report_${viewDb.profile.name.replace(/\s+/g, '_')}_${getBangkokDateKey()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdfReport = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const timeframeLabel =
        timeframe === 'daily'
          ? 'รายวัน (วันนี้)'
          : timeframe === 'weekly'
            ? 'รายสัปดาห์ (7 วันล่าสุด)'
            : 'รายเดือน (30 วันล่าสุด)';
      await downloadParentProgressPdf({
        viewDb,
        authUser,
        timeframeLabel,
        timeframeSummary: {
          attempts: timeframeMetrics.attempts,
          sessionCount: timeframeMetrics.sessionCount,
          accuracy: timeframeMetrics.accuracy,
          avgTimeSec: timeframeMetrics.avgTimeSec,
          totalSec: timeframeMetrics.totalSec,
          activeDays: timeframeMetrics.activeDays,
          windowDays: timeframeMetrics.windowDays,
          consistencyPct: timeframeMetrics.consistencyPct,
        },
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {isParentRole && <ParentGradeCountdownPanel />}
      {isParentRole && <CurfewParentPanel />}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            แดชบอร์ดผู้ปกครอง (Parent Dashboard {APP_VERSION_TAG})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            เชื่อมต่อและติดตามผลบุตรหลานได้หลายคนแบบแยกบัญชีอิสระ รายงานรายวัน รายสัปดาห์ รายเดือน ครบทั้ง 6 วิชา และตั้งเป้าหมายการเรียน
          </p>
        </div>

        {(!isParentRole || selectedChild) && (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleDownloadPdfReport()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
            >
              <FileDown className="h-4 w-4" />
              {exportingPdf ? 'กำลังสร้าง PDF 2 หน้า...' : 'ส่งออกรายงาน PDF (2 หน้า)'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              พิมพ์รายงาน
            </button>
            <button
              type="button"
              onClick={handleDownloadParentReport}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              รายงาน (.txt)
            </button>
          </div>
        )}
      </div>

      {/* Verified Multi-Child Parent Linking & Switcher Bar */}
      {isParentRole && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-[#0F4C81]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  จัดการบัญชีบุตรหลานที่เชื่อมต่อแล้ว ({linkedChildren.length} คน)
                </h2>
                <p className="text-xs text-slate-500">
                  ผู้ปกครองสามารถดูข้อมูลเฉพาะนักเรียนที่ยืนยันรหัสเชิญแบบใช้ครั้งเดียวเท่านั้น (Server-Verified Isolation)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void refreshChildren()}
              disabled={loadingChildren}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingChildren ? 'animate-spin' : ''}`} />
              รีเฟรชข้อมูล
            </button>
          </div>

          <form onSubmit={handleLinkChild} className="flex flex-wrap items-center gap-2">
            <input
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value)}
              placeholder="กรอกรหัสเชิญจากนักเรียน เช่น AB12-CD34"
              className="min-h-[40px] flex-1 min-w-[220px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-sm uppercase tracking-wider outline-none focus:border-[#0F4C81] focus:bg-white"
            />
            <button
              type="submit"
              disabled={linkingBusy || !inviteCodeInput.trim()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50 whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              เชื่อมต่อนักเรียนด้วยรหัสเชิญ
            </button>
          </form>

          {linkErrorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {linkErrorMsg}
            </div>
          )}
          {linkStatusMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              {linkStatusMsg}
            </div>
          )}

          {linkedChildren.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {linkedChildren.map((child) => {
                const active = child.studentId === selectedStudentId;
                return (
                  <div
                    key={child.studentId}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                      active
                        ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStudentId(child.studentId)}
                      className="text-left"
                    >
                      <div className="font-semibold">{child.displayName}</div>
                      <div className="font-mono text-[11px] opacity-80">
                        @{child.username} · สอบแล้ว {child.history.length} ชุด
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={linkingBusy}
                      onClick={() => void handleRevokeChild(child)}
                      title="ยกเลิกการเชื่อมต่อนักเรียนคนนี้"
                      className="ml-1 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Empty State for Parent with no linked children yet */}
      {isParentRole && !loadingChildren && linkedChildren.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Link2 className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            ยังไม่มีบัญชีนักเรียนที่เชื่อมต่อกับบัญชีผู้ปกครองนี้
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-xs text-slate-600">
            ให้นักเรียนเข้าสู่ระบบบัญชีของตนเอง ไปที่เมนู <span className="font-semibold">Account & Privacy</span> แล้วกด{' '}
            <span className="font-semibold">สร้างรหัสเชิญผู้ปกครอง (15 นาที)</span> จากนั้นนำรหัส 8 หลักมากรอกในช่องด้านบนเพื่อเริ่มติดตามผลการเรียนอย่างปลอดภัย
          </p>
        </div>
      ) : (
        <>
          {/* Timeframe Switcher (Daily / Weekly / Monthly) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { key: 'daily', label: 'รายวัน (วันนี้)' },
                  { key: 'weekly', label: 'รายสัปดาห์ (7 วัน)' },
                  { key: 'monthly', label: 'รายเดือน (30 วัน)' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTimeframe(t.key)}
                  className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    timeframe === t.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                <Flame className="h-3.5 w-3.5" />
                Streak:{' '}
                <span className="font-mono font-bold tabular-nums">
                  {viewDb.dailyPretest.currentStreak}
                </span>{' '}
                วัน (สูงสุด {viewDb.dailyPretest.longestStreak})
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <TrendingUp className="h-3.5 w-3.5 text-[#0F4C81]" />
                พัฒนาการ:{' '}
                <span
                  className={`font-mono font-bold tabular-nums ${
                    timeframeMetrics.improvementDelta === null
                      ? 'text-slate-500'
                      : timeframeMetrics.improvementDelta >= 0
                        ? 'text-emerald-700'
                        : 'text-red-600'
                  }`}
                >
                  {timeframeMetrics.improvementDelta === null
                    ? 'รอผล ≥ 2 ชุด'
                    : `${timeframeMetrics.improvementDelta >= 0 ? '+' : ''}${timeframeMetrics.improvementDelta}%`}
                </span>
              </span>
            </div>
          </div>

          {/* Weekly Executive Summary & Grade-Level Breakdown (ป.4 · ป.5 · ป.6) */}
          {(() => {
            const weeklySummary = computeParentWeeklySummary(
              viewDb,
              analytics,
              viewDb.profile.name || authUser.displayName || 'นักเรียน'
            );
            const maxDayQ = Math.max(
              10,
              ...weeklySummary.dailyActivity.map((d) => d.questionsAttempted)
            );
            const handleCopyLineSummary = async () => {
              try {
                await navigator.clipboard.writeText(weeklySummary.shareableLineSummary);
                setCopiedLineSummary(true);
                window.setTimeout(() => setCopiedLineSummary(false), 2500);
              } catch {
                // fallback textarea copy
                const ta = document.createElement('textarea');
                ta.value = weeklySummary.shareableLineSummary;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
                setCopiedLineSummary(true);
                window.setTimeout(() => setCopiedLineSummary(false), 2500);
              }
            };

            return (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                      <GraduationCap className="h-5 w-5 text-[#0F4C81]" />
                      สรุปรายสัปดาห์สำหรับผู้ปกครอง &amp; พัฒนาการแยกระดับชั้น (ป.4 – ป.6)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      ช่วงวันที่ {weeklySummary.rangeLabel} · เข้าฝึก{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {weeklySummary.activeDaysCount}/7 วัน
                      </span>{' '}
                      · ทำไปแล้ว{' '}
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {weeklySummary.totalQuestionsLast7Days} ข้อ
                      </span>{' '}
                      ({weeklySummary.studyMinutesLast7Days} นาที · แม่นยำ{' '}
                      <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                        {weeklySummary.accuracyLast7Days}%
                      </span>
                      )
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyLineSummary()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap print:hidden"
                  >
                    {copiedLineSummary ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-600" />
                        คัดลอกสรุปส่ง LINE แล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#0F4C81]" />
                        คัดลอกสรุปรายสัปดาห์ส่ง LINE
                      </>
                    )}
                  </button>
                </div>

                {/* Grade-Level Breakdown (ป.4 / ป.5 / ป.6) */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {weeklySummary.gradeBreakdown.map((g) => (
                    <div
                      key={g.grade}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{g.fullLabel}</span>
                        <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                          คลัง {g.bankTotal} ข้อ
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-slate-500">ความแม่นยำ</div>
                          <div
                            className={`font-mono text-xl font-bold tabular-nums ${
                              g.attemptedQuestions === 0
                                ? 'text-slate-400'
                                : g.accuracy >= 75
                                  ? 'text-emerald-700'
                                  : g.accuracy >= 50
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                            }`}
                          >
                            {g.attemptedQuestions > 0 ? `${g.accuracy}%` : 'ยังไม่เริ่ม'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500">ทำแล้ว / ชุดสอบ</div>
                          <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {g.attemptedQuestions} ข้อ · {g.sessionsCount} ชุด
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>ความครอบคลุมคลังข้อสอบ</span>
                          <span className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                            {g.coveragePct}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-[#0F4C81] transition-all"
                            style={{ width: `${Math.max(g.coveragePct, g.attemptedQuestions > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 7-Day Activity Strip + 3-Step Parent Action Plan */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
                    <div className="text-xs font-bold text-slate-900">
                      จังหวะการฝึก 7 วันล่าสุด (จำนวนข้อ/วัน)
                    </div>
                    <div className="mt-4 grid grid-cols-7 items-end gap-2 h-32">
                      {weeklySummary.dailyActivity.map((day) => {
                        const heightPct =
                          day.questionsAttempted > 0
                            ? Math.max(14, Math.round((day.questionsAttempted / maxDayQ) * 100))
                            : 6;
                        return (
                          <div
                            key={day.dateKey}
                            className="flex h-full flex-col items-center justify-end gap-1"
                          >
                            <span className="font-mono text-[10px] font-bold text-slate-700 tabular-nums">
                              {day.questionsAttempted > 0 ? day.questionsAttempted : '-'}
                            </span>
                            <div
                              className={`w-full max-w-[30px] rounded-t-md transition-all ${
                                day.questionsAttempted === 0
                                  ? 'bg-slate-200'
                                  : day.accuracy >= 75
                                    ? 'bg-[#0F4C81]'
                                    : 'bg-amber-500'
                              }`}
                              style={{ height: `${heightPct}%` }}
                              title={`${day.shortLabel}: ${day.questionsAttempted} ข้อ · แม่นยำ ${day.accuracy}% · ${day.studyMinutes} นาที`}
                            />
                            <span className="font-mono text-[10px] text-slate-600 whitespace-nowrap">
                              {day.dayNameTh}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5 lg:col-span-7">
                    <div className="text-xs font-bold text-slate-900">
                      แผนโฟกัสแนะนำสำหรับผู้ปกครองสัปดาห์ถัดไป (3 ขั้นตอน)
                    </div>
                    <div className="space-y-2">
                      {weeklySummary.actionPlan.map((step, idx) => (
                        <div
                          key={step.title}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
                            <span
                              className={`font-mono text-[11px] ${
                                step.priority === 'เร่งด่วน'
                                  ? 'text-rose-700'
                                  : step.priority === 'เสริมความแม่น'
                                    ? 'text-[#0F4C81]'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {idx + 1}. [{step.priority}]
                            </span>
                            <span>{step.title}</span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {step.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Timeframe KPI Strip */}
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">ความพร้อมสอบเข้า ม.1</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#0F4C81] tabular-nums sm:text-2xl">
                {readiness.hasSufficientData && readiness.overallScore !== null
                  ? `${readiness.overallScore}/100`
                  : 'ข้อมูลไม่พอ'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{readiness.statusLabel}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">
                ข้อที่ทำ ({timeframe === 'daily' ? 'วันนี้' : timeframe === 'weekly' ? '7 วัน' : '30 วัน'})
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {timeframeMetrics.attempts} ข้อ
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {timeframeMetrics.sessionCount} ชุด · {formatSeconds(timeframeMetrics.totalSec)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำช่วงนี้</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {timeframeMetrics.accuracy !== null ? `${timeframeMetrics.accuracy}%` : '-'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {viewDb.historyScope?.hasMore
                  ? `จาก ${viewDb.history.length} ชุดที่โหลด ${analytics.totalAttempts > 0 ? `${analytics.overallAccuracy}%` : '-'}`
                  : `สะสมรวม ${analytics.totalAttempts > 0 ? `${analytics.overallAccuracy}%` : '-'}`}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">เวลาเฉลี่ย / ความสม่ำเสมอ</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {timeframeMetrics.avgTimeSec !== null
                  ? `${timeframeMetrics.avgTimeSec}s`
                  : analytics.totalAttempts > 0
                    ? `${analytics.avgTimeSec}s`
                    : '-'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                ฝึก {timeframeMetrics.activeDays}/{timeframeMetrics.windowDays} วัน (
                {timeframeMetrics.consistencyPct}%)
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">จุดอ่อน & ทบทวน SR</div>
              <div className="mt-1 font-mono text-2xl font-bold text-red-600 tabular-nums">
                {weakTopics.length} บท
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                ครบกำหนดวันนี้ {dueReviewCount} / ค้าง {unmasteredWrong} ข้อ
              </div>
            </div>
          </div>

          {/* Active / Unsubmitted Exam Notice for Parents */}
          {viewDb.activeSessions.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                  <Clock className="h-4 w-4 text-amber-600" />
                  <span>
                    ชุดข้อสอบที่กำลังทำ / ยังไม่กดส่ง ({viewDb.activeSessions.length} ชุด)
                  </span>
                </div>
                <span className="text-xs text-amber-800">
                  คะแนนจะถูกคำนวณเข้าสถิติเมื่อนักเรียนกดส่งข้อสอบ
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {viewDb.activeSessions.slice(0, 4).map((sess) => {
                  const answeredCount = summarizeSessionAttempts(sess).attemptedCount;
                  return (
                    <div
                      key={sess.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-amber-200/80 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900">{sess.title}</div>
                        <div className="text-[11px] text-slate-500">
                          อัปเดตล่าสุด {formatDateTimeTh(sess.updatedAt)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="font-bold text-amber-700">
                          ทำแล้ว {answeredCount}/{sess.totalQuestions} ข้อ
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatSeconds(sess.elapsedSec)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Transparent Readiness Assessment Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  การประเมินความพร้อมแบบโปร่งใส (Transparent Readiness Assessment)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  คำนวณจากข้อมูลผลการสอบจริงเท่านั้น (เกณฑ์ขั้นต่ำ ≥{' '}
                  {readiness.minimumAttemptsRequired} ข้อ และครอบคลุม ≥{' '}
                  {readiness.minimumSubjectsRequired} วิชา)
                </p>
              </div>
              {readiness.hasSufficientData && readiness.overallScore !== null ? (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-right">
                  <div className="text-xs text-sky-800">ดัชนีความพร้อมรวม</div>
                  <div className="font-mono text-xl font-bold text-[#0F4C81] tabular-nums">
                    {readiness.overallScore} / 100
                  </div>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                  <ShieldAlert className="h-4 w-4" /> ข้อมูลยังไม่เพียงพอ (Insufficient Data)
                </span>
              )}
            </div>

            {!readiness.hasSufficientData || !readiness.components ? (
              <div className="mt-4 rounded-lg border border-dashed border-amber-200 bg-amber-50/50 p-4 text-xs text-amber-900">
                <div className="font-semibold">
                  ยังจำเป็นต้องเก็บผลการสอบจริงเพิ่มเติมก่อนคำนวณคะแนนความพร้อม:
                </div>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="flex justify-between font-mono">
                      <span>จำนวนข้อที่ทำแล้ว</span>
                      <span>
                        {readiness.currentAttempts}/{readiness.minimumAttemptsRequired} ข้อ
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-amber-100">
                      <div
                        className="h-full bg-amber-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (readiness.currentAttempts / readiness.minimumAttemptsRequired) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between font-mono">
                      <span>ความครอบคลุมรายวิชา (≥3 ข้อ/วิชา)</span>
                      <span>
                        {readiness.coveredSubjectsCount}/{readiness.minimumSubjectsRequired} วิชา
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-amber-100">
                      <div
                        className="h-full bg-amber-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (readiness.coveredSubjectsCount /
                                readiness.minimumSubjectsRequired) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">ความแม่นยำ (น้ำหนัก 55%)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {readiness.components.accuracyScore}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">ข้อสอบระดับยาก (20%)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {readiness.components.difficultyMasteryScore}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">การบริหารเวลา (15%)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {readiness.components.speedEfficiencyScore}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">วินัย & แก้ข้อผิด (10%)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {readiness.components.consistencyRecoveryScore}/100
                  </div>
                </div>
              </div>
            )}

            <div className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <div className="space-y-1">
                <div>{readiness.disclaimer}</div>
                <div className="text-[11px] text-slate-500">
                  สูตรประเมิน {readiness.formulaVersion} · ยังไม่ทดสอบ {readiness.missingTopics.length} บทเรียน
                </div>
              </div>
            </div>
          </div>

          {/* P3-METRICS & P3-LEARNING: Evidence Breakdown + Topic Mastery + Home Guidance */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  หลักฐานความเข้าใจจริง (ทำเอง / คำใบ้ / ไม่รู้)
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  ยืนยันแล้ว {p3Report.masteredTopicCount} บท · กำลังปูพื้นฐาน {p3Report.developingTopicCount} บท
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">ทำเองถูก (ไม่ใช้คำใบ้)</div>
                  <div className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                    {p3Report.evidence.independentCorrect} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">ถูกหลังคำใบ้/เฉลย</div>
                  <div className="mt-1 font-mono text-lg font-bold text-amber-700 tabular-nums">
                    {p3Report.evidence.assistedCorrect} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">กด “ไม่รู้”</div>
                  <div className="mt-1 font-mono text-lg font-bold text-sky-700 tabular-nums">
                    {p3Report.evidence.unknownSelfReported} ข้อ
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-xs text-slate-500">ข้าม/ยังไม่ตอบ</div>
                  <div className="mt-1 font-mono text-lg font-bold text-slate-700 tabular-nums">
                    {p3Report.evidence.skippedCount} ข้อ
                  </div>
                </div>
              </div>

              <div className="mt-3 text-xs text-slate-600 font-mono tabular-nums">
                คะแนนทั้งชุด {p3Report.evidence.setScorePct !== null ? `${p3Report.evidence.setScorePct}%` : '-'}
                {' · '}แม่นยำเฉพาะข้อที่ตอบ{' '}
                {p3Report.evidence.answeredAccuracyPct !== null
                  ? `${p3Report.evidence.answeredAccuracyPct}%`
                  : '-'}
                {p3Report.evidence.legacyUntrackedCorrect > 0
                  ? ` · ข้อมูลเก่าก่อน P2 (ไม่ระบุตัวช่วย) ${p3Report.evidence.legacyUntrackedCorrect} ข้อ`
                  : ''}
              </div>

              {p3Report.topicMasteries.filter((t) => t.totalAttempts > 0).length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="text-xs font-semibold text-slate-700">
                    ระดับความเข้าใจรายบทเรียนล่าสุด
                  </div>
                  <div className="mt-2 divide-y divide-slate-100">
                    {p3Report.topicMasteries
                      .filter((t) => t.totalAttempts > 0)
                      .slice(0, 5)
                      .map((tm) => (
                        <div
                          key={`${tm.subject}-${tm.topic}`}
                          className="flex items-center justify-between gap-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900">{tm.topic}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-500">{tm.subjectNameTh}</span>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="font-semibold text-[#0F4C81]">
                              {TOPIC_MASTERY_LABELS[tm.tier]}
                            </span>
                            <span className="ml-2 font-mono text-slate-500 tabular-nums">
                              (ทำเอง {tm.independentCorrect}/{tm.trackedAttempts || tm.totalAttempts})
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <h2 className="text-base font-semibold text-slate-900">
                คำแนะนำสำหรับผู้ปกครองช่วยเสริมที่บ้าน
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                สรุปจากหลักฐานการฝึกจริง (แยกทำเอง การใช้คำใบ้ และบทที่ยังไม่ครอบคลุม)
              </p>
              <div className="mt-3 space-y-3">
                {p3Report.parentGuidance.map((g, idx) => (
                  <div
                    key={`${g.titleTh}-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                  >
                    <div className="font-semibold text-slate-900">{g.titleTh}</div>
                    <p className="mt-1 leading-relaxed text-slate-600">{g.detailTh}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Charts + Weak Alert Split */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-semibold text-slate-900">
                  เปรียบเทียบความแม่นยำทั้ง 6 วิชา (%)
                </h2>
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={subjectChartData}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="วิชา" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} unit="%" />
                      <Tooltip />
                      <Bar dataKey="ความแม่นยำ" fill="#0284C7" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-4">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="py-1.5">วิชา</th>
                        <th className="py-1.5 text-right">ทำแล้ว</th>
                        <th className="py-1.5 text-right">ความแม่นยำ</th>
                        <th className="py-1.5 text-right">เวลาเฉลี่ย/ข้อ</th>
                        <th className="py-1.5 text-right">สถานะ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.subjectStats.map((s) => (
                        <tr key={s.subject}>
                          <td className="py-2 font-medium text-slate-900">{s.nameTh}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{s.attempted}</td>
                          <td className="py-2 text-right font-mono font-semibold tabular-nums">
                            {s.attempted > 0 ? `${s.accuracy}%` : '-'}
                          </td>
                          <td className="py-2 text-right font-mono text-slate-600 tabular-nums">
                            {s.attempted > 0 ? `${s.avgTimeSec}s` : '-'}
                          </td>
                          <td className="py-2 text-right">
                            {s.attempted < 3 ? (
                              <span className="text-slate-400">รอข้อมูลเพิ่ม</span>
                            ) : s.accuracy >= 75 ? (
                              <span className="font-semibold text-emerald-700">จุดแข็ง</span>
                            ) : s.accuracy < 65 ? (
                              <span className="font-semibold text-red-600">ต้องเสริม</span>
                            ) : (
                              <span className="font-medium text-amber-700">ปานกลาง</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    แนวโน้มความแม่นยำและเวลาต่อข้อ
                  </h2>
                  <span className="text-xs text-slate-500">
                    {timeframe === 'daily'
                      ? 'ข้อมูลวันนี้'
                      : timeframe === 'weekly'
                        ? 'รอบ 7 วันล่าสุด'
                        : 'รอบ 30 วันล่าสุด'}
                  </span>
                </div>
                {timeframeMetrics.trendPoints.length < 2 ? (
                  <div className="mt-4 rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                    ต้องมีผลการสอบอย่างน้อย 2 ชุดเพื่อแสดงกราฟแนวโน้มพัฒนาการ
                  </div>
                ) : (
                  <div className="mt-4 h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={timeframeMetrics.trendPoints}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="ความแม่นยำ"
                          stroke="#0F4C81"
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: '#0F4C81' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Recent Completed Exam History Table */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      ประวัติการสอบล่าสุดของบุตรหลาน ({viewDb.history.length} ชุด
                      {viewDb.historyScope?.hasMore ? '+' : ''})
                    </h2>
                    {(viewDb.history.length > 12 || viewDb.historyScope?.hasMore) && (
                      <p className="text-[11px] text-slate-500">
                        แสดง {Math.min(12, viewDb.history.length)} ชุดล่าสุด จากที่โหลด{' '}
                        {viewDb.history.length} ชุด
                        {viewDb.historyScope?.hasMore
                          ? ` (มีประวัติเก่าเพิ่มเติมเกิน ${viewDb.historyScope.maxLoadedCap} ชุด)`
                          : ''}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-slate-500">อัปเดตจากผลสอบจริงบนคลาวด์</span>
                </div>
                {viewDb.history.length === 0 ? (
                  <div className="mt-4 rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
                    ยังไม่มีรายการสอบที่กดส่งเรียบร้อยแล้ว
                  </div>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500">
                          <th className="py-2 pr-3">ชุดข้อสอบ</th>
                          <th className="py-2 pr-3">วันเวลาที่ส่ง</th>
                          <th className="py-2 pr-3 text-right">คะแนน</th>
                          <th className="py-2 pr-3 text-right">เวลา</th>
                          <th className="py-2 text-right">ความโปร่งใส</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewDb.history.slice(0, 12).map((h) => {
                          const evCount = countIntegrityEvidenceItems(h.integrity);
                          const hasInspectableEvidence = Boolean(
                            h.integrity &&
                              (evCount > 0 ||
                                h.integrity.integrityLevel !== 'CLEAN' ||
                                (h.integrity.notes && h.integrity.notes.length > 0))
                          );
                          const isExpanded = expandedEvidenceSessionId === h.id;
                          return (
                            <React.Fragment key={h.id}>
                              <tr>
                                <td className="py-2.5 pr-3 font-medium text-slate-900">{h.title}</td>
                                <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500">
                                  {formatDateTimeTh(h.completedAt ?? h.updatedAt)}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums">
                                  <span
                                    className={
                                      h.accuracy >= 75
                                        ? 'text-emerald-700'
                                        : h.accuracy >= 50
                                          ? 'text-amber-700'
                                          : 'text-red-600'
                                    }
                                  >
                                    {h.score}/{h.totalQuestions} ({h.accuracy}%)
                                  </span>
                                  {h.regradeHistory && h.regradeHistory.length > 0 && (
                                    <div className="mt-0.5 font-sans text-[10px] font-medium text-amber-700">
                                      ปรับคะแนนแล้ว (เดิม {h.regradeHistory[0].originalScore}/
                                      {h.regradeHistory[0].originalTotalQuestions})
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                  <div>{formatMinutesSecondsTh(h.elapsedSec)}</div>
                                  {(h.pausedDurationSec ?? 0) > 0 && (
                                    <div className="text-[10px] font-medium text-amber-800">
                                      พัก {formatMinutesSecondsTh(h.pausedDurationSec ?? 0)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    {h.integrity?.violationLocked ? (
                                      <span className="font-semibold text-red-700">
                                        ล็อก(สลับจอ 3x)
                                      </span>
                                    ) : h.integrity?.idleLocked ? (
                                      <span className="font-semibold text-red-700">
                                        ล็อก(นิ่ง 5 น.)
                                      </span>
                                    ) : h.integrity?.integrityLevel === 'WARNING' ? (
                                      <span className="font-semibold text-red-700">
                                        พบความเสี่ยง
                                      </span>
                                    ) : h.integrity?.integrityLevel === 'NOTICE' ? (
                                      <span className="font-semibold text-amber-800">
                                        ควรตรวจสอบ
                                      </span>
                                    ) : (
                                      <span className="font-medium text-emerald-700">ปกติ</span>
                                    )}
                                    {hasInspectableEvidence && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedEvidenceSessionId((prev) =>
                                            prev === h.id ? null : h.id
                                          )
                                        }
                                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                      >
                                        {isExpanded
                                          ? 'ซ่อนหลักฐาน'
                                          : evCount > 0
                                            ? `ดูหลักฐาน (${evCount})`
                                            : 'ดูรายละเอียด'}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isExpanded && h.integrity && (
                                <tr>
                                  <td colSpan={5} className="bg-slate-50/70 px-2 py-3">
                                    <IntegrityEvidencePanel
                                      integrity={h.integrity}
                                      sessionTitle={h.title}
                                      defaultExpanded
                                      compact
                                    />
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-6 lg:col-span-5">
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <h2 className="text-base font-semibold text-slate-900">
                  จุดแข็ง & จุดที่ผู้ปกครองควรช่วยติดตาม
                </h2>

                {strongSubjects.length > 0 && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-900">
                    <div className="font-semibold">วิชาจุดแข็ง (≥ 75%):</div>
                    <div className="mt-1">
                      {strongSubjects.map((s) => `${s.nameTh} (${s.accuracy}%)`).join(' · ')}
                    </div>
                  </div>
                )}

                {weakTopics.length === 0 ? (
                  <div className="mt-4 flex items-start gap-2.5 text-sm text-slate-600">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    <span>
                      ยังไม่พบจุดอ่อนวิกฤต — แนะนำให้นักเรียนทำ Daily Pretest หรือจำลองสอบอย่างน้อย 30 ข้อเพื่อให้ระบบวิเคราะห์ครบทั้ง 6 วิชา
                    </span>
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-slate-100">
                    {weakTopics.slice(0, 6).map((w) => (
                      <div
                        key={`${w.subject}-${w.topic}`}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                            {w.topic}
                          </div>
                          <div className="text-slate-500">{SUBJECT_MAP[w.subject].nameTh}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-semibold text-red-600">{w.accuracy}%</div>
                          <div className="text-slate-500">{w.avgTimeSec}s/ข้อ</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {viewDb.history.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5" />
                      <span>สอบครั้งล่าสุดเมื่อ {formatDateTimeTh(viewDb.history[0].completedAt)}</span>
                    </div>
                    {(() => {
                      const recentWithIntegrity = viewDb.history
                        .slice(0, 10)
                        .filter((h) => Boolean(h.integrity));
                      if (recentWithIntegrity.length === 0) return null;
                      const totalTabSwitches = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.tabSwitchCount ?? 0),
                        0
                      );
                      const totalAwaySec = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.awayTotalSec ?? 0),
                        0
                      );
                      const totalCopyAttempts = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.copyAttemptCount ?? 0),
                        0
                      );
                      const totalPasteAttempts = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.pasteAttemptCount ?? 0),
                        0
                      );
                      const totalShortcutAttempts = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.shortcutAttemptCount ?? 0),
                        0
                      );
                      const totalSplitScreens = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.splitScreenCount ?? 0),
                        0
                      );
                      const totalSwitchAfterReveal = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.switchAfterRevealAttemptCount ?? 0),
                        0
                      );
                      const totalRapidGuesses = recentWithIntegrity.reduce(
                        (acc, h) => acc + (h.integrity?.rapidGuessCount ?? 0),
                        0
                      );
                      const totalIdleLocks = recentWithIntegrity.filter(
                        (h) => h.integrity?.idleLocked
                      ).length;
                      const totalViolationLocks = recentWithIntegrity.filter(
                        (h) => h.integrity?.violationLocked
                      ).length;
                      const hasWarning = recentWithIntegrity.some(
                        (h) => h.integrity?.integrityLevel === 'WARNING'
                      );

                      const recentEvidenceItems = recentWithIntegrity
                        .flatMap((h) =>
                          (h.integrity?.evidenceLog ?? []).map((ev) => ({
                            ...ev,
                            sessionTitle: h.title,
                            sessionId: h.id,
                          }))
                        )
                        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
                        .slice(0, 8);

                      return (
                        <div
                          className={`rounded-lg border p-3.5 text-xs ${
                            hasWarning
                              ? 'border-red-200 bg-red-50/70 text-red-950'
                              : totalTabSwitches > 0 || totalRapidGuesses >= 3
                                ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                                : 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <ShieldAlert className="h-4 w-4 shrink-0" />
                              หลักฐานความโปร่งใสในการสอบ ({recentWithIntegrity.length} ชุดล่าสุด)
                            </span>
                            {recentEvidenceItems.length > 0 && (
                              <span className="font-mono text-[11px] tabular-nums">
                                {recentEvidenceItems.length} เหตุการณ์ล่าสุด
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                            <span>
                              สลับหน้าจอ: {totalTabSwitches} ครั้ง
                              {totalAwaySec > 0 ? ` (หายไปรวม ${totalAwaySec} วิ)` : ''}
                            </span>
                            <span>คัดลอก/คลิกขวา: {totalCopyAttempts} ครั้ง</span>
                            {totalPasteAttempts > 0 && (
                              <span className="font-bold text-red-700">
                                วางคำตอบ (Paste): {totalPasteAttempts} ครั้ง
                              </span>
                            )}
                            {totalShortcutAttempts > 0 && (
                              <span className="font-bold text-red-700">
                                ปุ่มลัด/แคปจอ/DevTools: {totalShortcutAttempts} ครั้ง
                              </span>
                            )}
                            {totalSplitScreens > 0 && (
                              <span className="font-bold text-red-700">
                                แบ่งครึ่งจอ: {totalSplitScreens} ครั้ง
                              </span>
                            )}
                            {totalSwitchAfterReveal > 0 && (
                              <span className="font-bold text-red-700">
                                พยายามเปลี่ยนคำตอบหลังเฉลย: {totalSwitchAfterReveal} ครั้ง
                              </span>
                            )}
                            <span>ตอบเร็ว ≤4 วิ: {totalRapidGuesses} ข้อ</span>
                            {totalIdleLocks > 0 && (
                              <span className="font-bold text-red-700">
                                ล็อกอัตโนมัติ (นิ่งเกิน 5 นาที): {totalIdleLocks} ครั้ง
                              </span>
                            )}
                            {totalViolationLocks > 0 && (
                              <span className="font-bold text-red-700">
                                ล็อกอัตโนมัติ (สลับจอครบ 3 ครั้ง): {totalViolationLocks} ครั้ง
                              </span>
                            )}
                          </div>

                          {recentEvidenceItems.length > 0 && (
                            <div className="mt-2.5 overflow-hidden rounded-md border border-slate-200/80 bg-white">
                              <div className="border-b border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                                บันทึกเหตุการณ์ต้องสงสัยล่าสุด (เวลาจริง)
                              </div>
                              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
                                {recentEvidenceItems.map((ev) => (
                                  <div
                                    key={`${ev.sessionId}-${ev.id}`}
                                    className="px-2.5 py-1.5 text-[11px] text-slate-700"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-1">
                                      <span className="font-semibold text-red-700">
                                        {INTEGRITY_EVENT_LABELS[ev.type]}
                                        {ev.questionIndex ? ` · ข้อ ${ev.questionIndex}` : ''}
                                      </span>
                                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                        {formatBangkokTimeOnly(ev.at)}
                                        {ev.durationAwaySec ? ` · หายไป ${ev.durationAwaySec} วิ` : ''}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 text-[10px] text-slate-500">
                                      {ev.sessionTitle} — {ev.detail}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Study Goals & Schedule Settings */}
              <form
                onSubmit={handleSaveProfile}
                className="rounded-xl border border-slate-200 bg-white p-6"
              >
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[#0F4C81]" />
                  <h2 className="text-base font-semibold text-slate-900">
                    เป้าหมายการเรียนและกำหนดวันสอบ
                  </h2>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="text-xs font-medium text-slate-700">ชื่อนักเรียน</label>
                    <input
                      value={profileForm.name}
                      disabled={isParentRole}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700">โรงเรียนเป้าหมาย</label>
                    <input
                      value={profileForm.targetSchool}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, targetSchool: e.target.value })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-700">
                      เป้าหมายการฝึกต่อวัน (ข้อ/วัน)
                    </label>
                    <input
                      type="number"
                      min={6}
                      max={100}
                      value={profileForm.dailyGoalQuestions}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          dailyGoalQuestions: Number(e.target.value) || 20,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                    />
                    {viewDb.profile.dailyGoalEffectiveFrom && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        มีผลตั้งแต่ {viewDb.profile.dailyGoalEffectiveFrom} (แยกจากเป้าหมายรายสัปดาห์และไม่ทับสถิติย้อนหลัง)
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <Calendar className="h-3.5 w-3.5 text-slate-500" />
                      กำหนดวันสอบเข้า ม.1 (ตารางแผน 90 วัน)
                    </label>
                    <input
                      type="date"
                      value={examDateInput}
                      onChange={(e) => setExamDateInput(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  <span className="text-xs text-emerald-700">{savedNotice ?? ''}</span>
                  <button
                    type="submit"
                    disabled={linkingBusy}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    บันทึกเป้าหมาย
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      )}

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
          if (fn) void fn();
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};
