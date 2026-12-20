import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Power,
  X,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  AcademicQcStatus,
  AppDatabase,
  CHOICE_LABELS,
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  Difficulty,
  GRADE_LEVEL_LABELS,
  GRADE_LEVEL_ORDER,
  GradeLevel,
  Question,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
  normalizeGradeLevel,
} from '../types/exam';
import { QuestionIllustration } from '../components/QuestionIllustration';
import { QuestionExpansionPanel } from '../components/QuestionExpansionPanel';
import { QuestionImportModal } from '../components/QuestionImportModal';
import {
  AcademicQcSummaryReport,
  QuestionBankAggregateStats,
  fetchAdminQcReport,
  fetchAdminQuestionList,
  fetchAuthorizedQuestionReview,
  fetchQuestionCatalog,
  saveAdminQuestion,
  toggleAdminQuestionActive,
  updateAdminQuestionQcStatus,
} from '../lib/secureExamClient';

interface QuestionBankViewProps {
  db: AppDatabase;
  canManageQuestions?: boolean;
  canSyncCloud?: boolean;
  onSaveQuestion: (question: Question, isNew: boolean) => void;
  onToggleActive: (questionId: string) => void;
  onQueueGeneratedBatch?: (batch: Question[]) => void;
  onApprovePending?: (questionId: string) => void;
  onRejectPending?: (questionId: string) => void;
  onApproveAllPending?: () => void;
  onIncrementalSheetsSync?: () => Promise<void>;
}

const QC_STATUS_LIST: AcademicQcStatus[] = [
  'DRAFT',
  'AUTO_VALIDATED',
  'REVIEW_REQUIRED',
  'APPROVED',
  'REJECTED',
  'PUBLISHED',
];

const QC_STATUS_BADGE: Record<AcademicQcStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  AUTO_VALIDATED: 'bg-sky-50 text-[#0F4C81]',
  REVIEW_REQUIRED: 'bg-amber-50 text-amber-800',
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-red-50 text-red-700',
  PUBLISHED: 'bg-indigo-50 text-indigo-700',
};

const EMPTY_FORM: Omit<Question, 'id'> = {
  code: '',
  subject: 'math',
  topic: '',
  subtopic: '',
  difficulty: 'NORMAL',
  gradeLevel: 'P6',
  question: '',
  choices: ['', '', '', ''],
  correctIndex: 0,
  explanation: '',
  hint: '',
  recommendedSeconds: 60,
  active: true,
  illustration_type: 'none',
  qcStatus: 'DRAFT',
};

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  db,
  canManageQuestions = false,
  canSyncCloud = false,
  onSaveQuestion,
  onToggleActive,
  onQueueGeneratedBatch,
  onApprovePending,
  onRejectPending,
  onApproveAllPending,
  onIncrementalSheetsSync,
}) => {
  const [activeTab, setActiveTab] = useState<'bank' | 'qc' | 'expansion'>('bank');
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<GradeLevel | 'all'>('all');
  const [subjectFilter, setSubjectFilter] = useState<SubjectKey | 'all'>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<Difficulty | 'all'>('all');
  const [qcFilter, setQcFilter] = useState<AcademicQcStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);

  const [items, setItems] = useState<Question[]>([]);
  const [total, setTotal] = useState(db.questions.length);
  const [totalPages, setTotalPages] = useState(1);
  const [stats, setStats] = useState<QuestionBankAggregateStats | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reviewCache, setReviewCache] = useState<
    Record<
      string,
      {
        status: 'loading' | 'unlocked' | 'locked';
        message?: string;
        correctIndex?: 0 | 1 | 2 | 3;
        explanation?: string;
        explanation_illustration_data?: Record<string, unknown>;
      }
    >
  >({});

  const [editing, setEditing] = useState<{ isNew: boolean; data: Question } | null>(null);
  const [qcReport, setQcReport] = useState<AcademicQcSummaryReport | null>(null);
  const [qcLoading, setQcLoading] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const pendingCount = db.expansion?.pendingQuestions.length ?? 0;

  const loadCatalogPage = useCallback(async () => {
    setLoadingPage(true);
    setLoadError(null);
    try {
      const res = canManageQuestions
        ? await fetchAdminQuestionList({
            page,
            limit: pageSize,
            gradeLevel: gradeFilter,
            subject: subjectFilter,
            difficulty: difficultyFilter,
            qcStatus: qcFilter,
            search,
          })
        : await fetchQuestionCatalog({
            page,
            limit: pageSize,
            gradeLevel: gradeFilter,
            subject: subjectFilter,
            difficulty: difficultyFilter,
            search,
          });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(1, res.totalPages));
      setStats(res.stats);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'ไม่สามารถโหลดคลังข้อสอบจากเซิร์ฟเวอร์ได้');
    } finally {
      setLoadingPage(false);
    }
  }, [canManageQuestions, page, pageSize, gradeFilter, subjectFilter, difficultyFilter, qcFilter, search]);

  useEffect(() => {
    if (activeTab === 'bank') {
      void loadCatalogPage();
    }
  }, [activeTab, loadCatalogPage]);

  const loadQcReport = useCallback(
    async (refresh = false) => {
      if (!canManageQuestions) return;
      setQcLoading(true);
      try {
        const res = await fetchAdminQcReport(refresh);
        setQcReport(res.report);
      } catch {
        // handled silently
      } finally {
        setQcLoading(false);
      }
    },
    [canManageQuestions]
  );

  useEffect(() => {
    if (activeTab === 'qc' && canManageQuestions && !qcReport) {
      void loadQcReport(false);
    }
  }, [activeTab, canManageQuestions, qcReport, loadQcReport]);

  const handleToggleExpand = async (q: Question) => {
    if (expandedId === q.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(q.id);

    if (canManageQuestions || reviewCache[q.id]?.status === 'unlocked') {
      return;
    }

    // Request authorized review from server (returns 403 if unsubmitted or in active exam!)
    setReviewCache((prev) => ({ ...prev, [q.id]: { status: 'loading' } }));
    try {
      const rev = await fetchAuthorizedQuestionReview(q.id);
      setReviewCache((prev) => ({
        ...prev,
        [q.id]: {
          status: 'unlocked',
          correctIndex: rev.correctIndex,
          explanation: rev.explanation,
          explanation_illustration_data: rev.explanation_illustration_data,
        },
      }));
    } catch (err) {
      setReviewCache((prev) => ({
        ...prev,
        [q.id]: {
          status: 'locked',
          message:
            err instanceof Error
              ? err.message
              : 'ซ่อนเฉลยก่อนทำข้อสอบ — เฉลยจะปลดล็อกหลังจากทำและส่งข้อสอบข้อนี้เสร็จสิ้นแล้ว',
        },
      }));
    }
  };

  const handleOpenNew = () => {
    const nextNum = String((stats?.total ?? db.questions.length) + 1).padStart(3, '0');
    setEditing({
      isNew: true,
      data: {
        ...EMPTY_FORM,
        id: `q-custom-${Date.now()}`,
        code: `M1-CUS-${nextNum}`,
      },
    });
  };

  const handleExportAdminJson = async () => {
    if (!canManageQuestions) return;
    try {
      const allItems: Question[] = [];
      let p = 1;
      let pages = 1;
      while (p <= pages && p <= 50) {
        const res = await fetchAdminQuestionList({ page: p, limit: 100 });
        allItems.push(...res.items);
        pages = res.totalPages;
        p += 1;
      }
      const blob = new Blob([JSON.stringify(allItems, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SMART_M1_Protected_Question_Bank_${allItems.length}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const d = editing.data;
    if (!d.code.trim() || !d.question.trim() || d.choices.some((c) => !c.trim())) return;
    try {
      await saveAdminQuestion(d);
    } catch {
      // fallback to callback
    }
    onSaveQuestion(d, editing.isNew);
    setEditing(null);
    void loadCatalogPage();
  };

  const handleToggleActiveRow = async (questionId: string) => {
    if (!canManageQuestions) return;
    try {
      await toggleAdminQuestionActive(questionId);
    } catch {
      // fallback
    }
    onToggleActive(questionId);
    void loadCatalogPage();
  };

  const handleChangeQcStatus = async (questionId: string, nextStatus: AcademicQcStatus) => {
    if (!canManageQuestions) return;
    try {
      await updateAdminQuestionQcStatus(questionId, nextStatus);
      setItems((prev) =>
        prev.map((item) => (item.id === questionId ? { ...item, qcStatus: nextStatus } : item))
      );
      setQcReport(null);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            คลังข้อสอบเข้า ม.1 ฝั่งเซิร์ฟเวอร์ (Protected Question Bank)
          </h1>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">
            ทั้งหมด{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {stats?.total ?? db.questions.length}
            </span>{' '}
            ข้อ · เปิดใช้งาน{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {stats?.activeCount ?? db.questions.filter((q) => q.active).length}
            </span>{' '}
            ข้อ · Retired (ปิดใช้งาน){' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {stats ? Math.max(0, stats.total - stats.activeCount) : db.questions.filter((q) => !q.active).length}
            </span>{' '}
            ข้อ · Published{' '}
            <span className="font-mono font-semibold text-indigo-700 tabular-nums">
              {stats?.byQcStatus?.PUBLISHED ?? 0}
            </span>{' '}
            · Draft{' '}
            <span className="font-mono font-semibold text-slate-700 tabular-nums">
              {stats?.byQcStatus?.DRAFT ?? 0}
            </span>{' '}
            · มีแผนภาพ SVG{' '}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {stats?.illustratedCount ?? 0}
            </span>{' '}
            ข้อ ·{' '}
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              จัดเก็บเฉลยบนเซิร์ฟเวอร์เท่านั้น (แบ่งหน้าสำหรับคลังสูงสุด 50,000 ข้อ)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageQuestions && (
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              นำเข้า CSV / PDF / รูปภาพ
            </button>
          )}
          {canManageQuestions && (
            <button
              type="button"
              onClick={() => void handleExportAdminJson()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              ส่งออก JSON (Admin)
            </button>
          )}
          {canManageQuestions && (
            <button
              type="button"
              onClick={handleOpenNew}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              เพิ่มข้อสอบใหม่
            </button>
          )}
        </div>
      </div>

      {/* Sub-Tabs for Admin / Super Admin */}
      {canManageQuestions && (
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('bank')}
            className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'bank'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            คลังข้อสอบหลัก ({stats?.total ?? db.questions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('qc')}
            className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'qc'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ตรวจสอบคุณภาพวิชาการ (Academic QC)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('expansion')}
            className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeTab === 'expansion'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ระบบขยายคลังข้อสอบ SVG (รองรับ 50,000 ข้อ)
            {pendingCount > 0 ? ` · รอตรวจ ${pendingCount}` : ''}
          </button>
        </div>
      )}

      {/* Phase 5: Academic QC Audit Tab (Admin Only) */}
      {canManageQuestions && activeTab === 'qc' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  รายงานตรวจสอบคุณภาพวิชาการอัตโนมัติ (Deterministic Academic QC)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  แยกการตรวจโครงสร้าง (Structural Validation) ออกจากการตรวจวิชาการชัดเจน: ข้อสอบที่ไม่ได้ตรวจคำนวณอัตโนมัติจะถูกกำหนดเป็น REVIEW_REQUIRED เพื่อรอผู้เชี่ยวชาญตรวจสอบ
                </p>
              </div>
              <button
                type="button"
                disabled={qcLoading}
                onClick={() => void loadQcReport(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${qcLoading ? 'animate-spin' : ''}`} />
                รันตรวจ QC ใหม่
              </button>
            </div>

            {qcLoading && !qcReport ? (
              <div className="py-8 text-center text-sm text-slate-500">กำลังรันระบบตรวจ QC...</div>
            ) : qcReport ? (
              <div className="mt-5 space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {QC_STATUS_LIST.map((st) => (
                    <div key={st} className="rounded-lg border border-slate-200 p-3">
                      <div className="text-[11px] font-semibold text-slate-500">{st}</div>
                      <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                        {qcReport.byStatus[st] ?? 0}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">ข้อผิดพลาดโครงสร้าง</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900">
                      {qcReport.structuralErrors}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">ตรวจคำนวณ/อนุกรมผ่านอัตโนมัติ</div>
                    <div className="mt-1 font-mono text-base font-bold text-[#0F4C81]">
                      {qcReport.deterministicMathVerified + qcReport.deterministicSequenceVerified}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">แผนภาพไม่สอดคล้อง/รั่วเฉลย</div>
                    <div className="mt-1 font-mono text-base font-bold text-emerald-700">
                      {qcReport.diagramMismatchFlags}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">ข้อที่มีข้อสังเกตให้ SME ตรวจ</div>
                    <div className="mt-1 font-mono text-base font-bold text-amber-700">
                      {qcReport.flaggedItems.length}
                    </div>
                  </div>
                </div>

                {qcReport.flaggedItems.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      รายการที่ถูกตั้งธงให้ผู้เชี่ยวชาญตรวจสอบ ({qcReport.flaggedItems.length} ข้อ)
                    </h3>
                    <div className="mt-2 max-h-[360px] overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {qcReport.flaggedItems.map((fi) => (
                        <div key={fi.questionId} className="flex flex-wrap items-start justify-between gap-2 p-3 text-xs">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">{fi.code}</span>
                              <span className="text-slate-500">{SUBJECT_MAP[fi.subject].nameTh}</span>
                              <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${QC_STATUS_BADGE[fi.status]}`}>
                                {fi.status}
                              </span>
                            </div>
                            <ul className="mt-1 space-y-0.5 text-amber-800">
                              {fi.flags.map((f, i) => (
                                <li key={i} className="flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  <span>{f}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {canManageQuestions &&
        activeTab === 'expansion' &&
        onQueueGeneratedBatch &&
        onApprovePending &&
        onRejectPending &&
        onApproveAllPending && (
          <QuestionExpansionPanel
            db={db}
            canSyncCloud={canSyncCloud}
            onQueueGeneratedBatch={onQueueGeneratedBatch}
            onApprovePending={onApprovePending}
            onRejectPending={onRejectPending}
            onApproveAllPending={onApproveAllPending}
            onIncrementalSheetsSync={onIncrementalSheetsSync}
          />
        )}

      {/* Paginated Server Catalog */}
      {activeTab === 'bank' && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="ค้นหารหัสข้อสอบ หัวข้อ หรือคำสำคัญ..."
                  className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:bg-white"
                />
              </div>

              <select
                value={gradeFilter}
                onChange={(e) => {
                  setGradeFilter(e.target.value as GradeLevel | 'all');
                  setPage(1);
                }}
                aria-label="กรองตามระดับชั้น"
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#0F4C81]"
              >
                <option value="all">ทุกระดับชั้น (ป.4–ป.6)</option>
                {GRADE_LEVEL_ORDER.map((g) => (
                  <option key={g} value={g}>
                    {GRADE_LEVEL_LABELS[g]} ({stats?.byGradeLevel?.[g] ?? 0})
                  </option>
                ))}
              </select>

              <select
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value as SubjectKey | 'all');
                  setPage(1);
                }}
                aria-label="กรองตามวิชา"
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#0F4C81]"
              >
                <option value="all">ทุกวิชา ({stats?.total ?? db.questions.length})</option>
                {SUBJECTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.nameTh} ({stats?.bySubject[s.key] ?? 0})
                  </option>
                ))}
              </select>

              <select
                value={difficultyFilter}
                onChange={(e) => {
                  setDifficultyFilter(e.target.value as Difficulty | 'all');
                  setPage(1);
                }}
                aria-label="กรองตามระดับความยาก"
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#0F4C81]"
              >
                <option value="all">ทุกระดับความยาก</option>
                {DIFFICULTY_ORDER.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]} ({stats?.byDifficulty[d] ?? 0})
                  </option>
                ))}
              </select>

              {canManageQuestions && (
                <select
                  value={qcFilter}
                  onChange={(e) => {
                    setQcFilter(e.target.value as AcademicQcStatus | 'all');
                    setPage(1);
                  }}
                  aria-label="กรองตามสถานะ QC"
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#0F4C81]"
                >
                  <option value="all">ทุกสถานะ QC</option>
                  {QC_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st} ({stats?.byQcStatus?.[st] ?? 0})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
              <span>
                ตรงตามตัวกรองปัจจุบัน:{' '}
                <strong className="font-mono text-slate-900 tabular-nums">{total}</strong> ข้อ
                จากคลังทั้งหมด{' '}
                <strong className="font-mono text-slate-900 tabular-nums">
                  {stats?.total ?? db.questions.length}
                </strong>{' '}
                ข้อ (หน้า {page}/{totalPages})
              </span>
              {(gradeFilter !== 'all' ||
                subjectFilter !== 'all' ||
                difficultyFilter !== 'all' ||
                qcFilter !== 'all' ||
                search.trim().length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setGradeFilter('all');
                    setSubjectFilter('all');
                    setDifficultyFilter('all');
                    setQcFilter('all');
                    setPage(1);
                  }}
                  className="text-xs font-medium text-[#0F4C81] hover:underline"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              )}
            </div>
          </div>

          {loadError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {loadError}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="w-[120px] px-4 py-3">รหัส</th>
                  <th className="px-4 py-3">วิชา / บทเรียน / คำถาม</th>
                  <th className="w-[120px] px-4 py-3">ระดับ / เวลา</th>
                  <th className="w-[140px] px-4 py-3">{canManageQuestions ? 'QC / สถานะ' : 'สถานะ'}</th>
                  <th className="w-[130px] px-4 py-3 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingPage ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      กำลังโหลดคลังข้อสอบหน้า {page}...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                      ไม่พบข้อสอบที่ตรงกับเงื่อนไข
                    </td>
                  </tr>
                ) : (
                  items.map((q) => {
                    const isExpanded = expandedId === q.id;
                    const revState = reviewCache[q.id];
                    const qcStatus: AcademicQcStatus = q.qcStatus ?? 'REVIEW_REQUIRED';

                    return (
                      <React.Fragment key={q.id}>
                        <tr className={`transition-colors hover:bg-slate-50 ${!q.active ? 'opacity-55' : ''}`}>
                          <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-slate-900">
                            {q.code}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  normalizeGradeLevel(q.gradeLevel) === 'P4'
                                    ? 'bg-teal-50 text-teal-800'
                                    : normalizeGradeLevel(q.gradeLevel) === 'P5'
                                      ? 'bg-amber-50 text-amber-800'
                                      : 'bg-sky-50 text-[#0F4C81]'
                                }`}
                              >
                                {GRADE_LEVEL_LABELS[normalizeGradeLevel(q.gradeLevel)]}
                              </span>
                              <span className="font-medium text-slate-700">
                                {SUBJECT_MAP[q.subject].nameTh}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{q.topic}</span>
                              {q.subtopic && q.subtopic !== q.topic && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{q.subtopic}</span>
                                </>
                              )}
                              {q.illustration_type && q.illustration_type !== 'none' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#0F4C81]">มีแผนภาพ</span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleToggleExpand(q)}
                              className="mt-1 text-left text-sm font-medium text-slate-900 hover:text-[#0F4C81]"
                            >
                              {q.question}
                            </button>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-slate-600">
                            <div>{DIFFICULTY_LABELS[q.difficulty]}</div>
                            <div className="font-mono text-slate-500 tabular-nums">
                              {q.recommendedSeconds}s
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs font-medium space-y-1">
                            {canManageQuestions && (
                              <select
                                value={qcStatus}
                                onChange={(e) =>
                                  void handleChangeQcStatus(q.id, e.target.value as AcademicQcStatus)
                                }
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold outline-none ${QC_STATUS_BADGE[qcStatus]}`}
                              >
                                {QC_STATUS_LIST.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            )}
                            <div>
                              {q.active ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> ใช้งาน
                                </span>
                              ) : (
                                <span className="text-slate-400">ปิดไว้</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right align-top">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleExpand(q)}
                                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                title="ดูรายละเอียด"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </button>
                              {canManageQuestions && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditing({
                                        isNew: false,
                                        data: {
                                          ...q,
                                          choices: [...q.choices] as [string, string, string, string],
                                        },
                                      })
                                    }
                                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    title="แก้ไขข้อสอบ"
                                  >
                                    <Edit3 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleActiveRow(q.id)}
                                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    title={q.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                                  >
                                    <Power className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={5} className="px-6 py-4">
                              {q.illustration_type &&
                                q.illustration_type !== 'none' &&
                                q.illustration_data && (
                                  <div className="mb-3">
                                    <QuestionIllustration
                                      type={q.illustration_type}
                                      data={q.illustration_data}
                                      compact
                                    />
                                  </div>
                                )}
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {q.choices.map((ch, idx) => {
                                  const revealedCorrectIdx = canManageQuestions
                                    ? q.correctIndex
                                    : revState?.status === 'unlocked'
                                      ? revState.correctIndex
                                      : undefined;
                                  return (
                                    <div
                                      key={idx}
                                      className={`rounded-lg border px-3 py-2 text-xs ${
                                        typeof revealedCorrectIdx === 'number' &&
                                        idx === revealedCorrectIdx
                                          ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                          : 'border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      {CHOICE_LABELS[idx]}. {ch}
                                    </div>
                                  );
                                })}
                              </div>
                              {canManageQuestions ? (
                                <p className="mt-3 text-xs leading-relaxed text-slate-700">
                                  <span className="font-semibold text-slate-900">เฉลยละเอียด: </span>
                                  {q.explanation}
                                </p>
                              ) : revState?.status === 'loading' ? (
                                <p className="mt-3 text-xs text-slate-500">
                                  กำลังตรวจสอบสิทธิ์การเข้าถึงเฉลยจากเซิร์ฟเวอร์...
                                </p>
                              ) : revState?.status === 'unlocked' ? (
                                <p className="mt-3 text-xs leading-relaxed text-slate-700">
                                  <span className="font-semibold text-slate-900">เฉลยละเอียด: </span>
                                  {revState.explanation}
                                </p>
                              ) : (
                                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  {revState?.message ||
                                    'ซ่อนเฉลยก่อนทำข้อสอบ — เฉลยละเอียดจะปลดล็อกหลังจากทำและส่งข้อสอบข้อนี้เสร็จสิ้นแล้ว'}
                                </p>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Bar (Prepared for 50,000 questions) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <div>
              แสดงหน้า <span className="font-mono font-semibold text-slate-900">{page}</span> /{' '}
              <span className="font-mono font-semibold text-slate-900">{totalPages}</span> ·
              พบทั้งหมด <span className="font-mono font-semibold text-slate-900">{total}</span> ข้อ
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loadingPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                ก่อนหน้า
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loadingPage}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                ถัดไป
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Add / Edit Modal (Admin Only) */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitForm(e)}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editing.isNew ? 'เพิ่มข้อสอบใหม่เข้าคลัง' : `แก้ไขข้อสอบ ${editing.data.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="text-xs font-semibold text-slate-700">รหัสข้อสอบ</label>
                <input
                  required
                  value={editing.data.code}
                  onChange={(e) =>
                    setEditing({ ...editing, data: { ...editing.data, code: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">ระดับชั้น</label>
                <select
                  value={normalizeGradeLevel(editing.data.gradeLevel)}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      data: { ...editing.data, gradeLevel: e.target.value as GradeLevel },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {GRADE_LEVEL_ORDER.map((g) => (
                    <option key={g} value={g}>
                      {GRADE_LEVEL_LABELS[g]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">วิชา</label>
                <select
                  value={editing.data.subject}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      data: { ...editing.data, subject: e.target.value as SubjectKey },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.nameTh}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">ระดับความยาก</label>
                <select
                  value={editing.data.difficulty}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      data: { ...editing.data, difficulty: e.target.value as Difficulty },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {DIFFICULTY_ORDER.map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY_LABELS[d]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700">บทเรียน / หัวข้อ</label>
                <input
                  required
                  value={editing.data.topic}
                  onChange={(e) =>
                    setEditing({ ...editing, data: { ...editing.data, topic: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">เวลาแนะนำ (วินาที)</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={editing.data.recommendedSeconds}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      data: { ...editing.data, recommendedSeconds: Number(e.target.value) || 60 },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="text-xs font-semibold text-slate-700">คำถาม</label>
              <textarea
                required
                rows={3}
                value={editing.data.question}
                onChange={(e) =>
                  setEditing({ ...editing, data: { ...editing.data, question: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {editing.data.choices.map((ch, idx) => (
                <div key={idx}>
                  <label className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>ตัวเลือก {CHOICE_LABELS[idx]}</span>
                    <label className="inline-flex cursor-pointer items-center gap-1 font-normal text-emerald-700">
                      <input
                        type="radio"
                        name="correctIndex"
                        checked={(editing.data.correctIndex ?? 0) === idx}
                        onChange={() =>
                          setEditing({
                            ...editing,
                            data: { ...editing.data, correctIndex: idx as 0 | 1 | 2 | 3 },
                          })
                        }
                      />
                      คำตอบที่ถูก
                    </label>
                  </label>
                  <input
                    required
                    value={ch}
                    onChange={(e) => {
                      const nextChoices = [...editing.data.choices] as [
                        string,
                        string,
                        string,
                        string,
                      ];
                      nextChoices[idx] = e.target.value;
                      setEditing({
                        ...editing,
                        data: { ...editing.data, choices: nextChoices },
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="mt-4">
              <label className="text-xs font-semibold text-slate-700">เฉลยละเอียด</label>
              <textarea
                required
                rows={2}
                value={editing.data.explanation ?? ''}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    data: { ...editing.data, explanation: e.target.value },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[42px] rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
              >
                บันทึกข้อสอบ
              </button>
            </div>
          </form>
        </div>
      )}

      {canManageQuestions && (
        <QuestionImportModal
          open={importModalOpen}
          onClose={() => setImportModalOpen(false)}
          onImported={() => {
            setQcReport(null);
            setPage(1);
            void loadCatalogPage();
          }}
        />
      )}
    </div>
  );
};
