import React, { useMemo, useState } from 'react';
import {
  Play,
  Clock,
  Zap,
  BookOpen,
  Trash2,
  CheckSquare,
  Target,
  GraduationCap,
  Flame,
  ShieldCheck,
  WifiOff,
  Award,
  Activity,
  Compass,
} from 'lucide-react';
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
  SUBJECTS,
  SubjectKey,
  isSecureExamMode,
  normalizeGradeLevel,
} from '../types/exam';
import {
  computePerformanceAnalytics,
  formatDateTimeTh,
  formatSeconds,
} from '../lib/storageEngine';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import { APP_VERSION_TAG } from '../lib/appVersion';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EnglishListeningStudio } from '../components/EnglishListeningStudio';

interface ExamCenterViewProps {
  db: AppDatabase;
  defaultMode?: ExamModeType;
  onStartConfiguredExam: (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    sourceTag?: string;
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
    targetPassPct?: number;
    targetBlueprintLabel?: string;
  }) => void;
  onStartOfflinePractice?: () => void;
  onStartRemedialExam?: (title: string, questionIds: string[]) => void;
  onResumeSession: (session: ExamSession) => void;
  onDeleteActiveSession: (sessionId: string) => void;
}

type PrimaryCenterMode =
  | 'practice'
  | 'learning'
  | 'speed'
  | 'daily_pretest'
  | 'exam'
  | 'full_mock'
  | 'adaptive';

export const ExamCenterView: React.FC<ExamCenterViewProps> = ({
  db,
  defaultMode = 'exam',
  onStartConfiguredExam,
  onStartOfflinePractice,
  onStartRemedialExam,
  onResumeSession,
  onDeleteActiveSession,
}) => {
  const initialMode: PrimaryCenterMode =
    defaultMode === 'practice' ||
    defaultMode === 'learning' ||
    defaultMode === 'speed' ||
    defaultMode === 'daily_pretest' ||
    defaultMode === 'full_mock' ||
    defaultMode === 'adaptive'
      ? defaultMode
      : 'exam';

  const [mode, setMode] = useState<PrimaryCenterMode>(initialMode);
  const [gradeLevel, setGradeLevel] = useState<GradeLevel | 'all'>(() =>
    normalizeGradeLevel(db.profile.grade)
  );
  const [subject, setSubject] = useState<SubjectKey | 'all'>('all');
  const [difficulty, setDifficulty] = useState<Difficulty | 'all'>('all');
  const [examTrack, setExamTrack] = useState<'all' | 'gifted'>('all');
  const [count, setCount] = useState<number>(
    initialMode === 'full_mock'
      ? 100
      : initialMode === 'daily_pretest'
        ? 6
        : initialMode === 'exam'
          ? 25
          : 10
  );
  const [speedSec, setSpeedSec] = useState<number>(30);
  const [examMinutes, setExamMinutes] = useState<number>(initialMode === 'full_mock' ? 120 : 30);
  const [sessionToDelete, setSessionToDelete] = useState<ExamSession | null>(null);

  const gradeCounts = useMemo(() => {
    const counts: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
    for (const q of db.questions) {
      if (!q.active) continue;
      counts[normalizeGradeLevel(q.gradeLevel)] += 1;
    }
    return counts;
  }, [db.questions]);

  const englishGradeCounts = useMemo(() => {
    const counts: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
    for (const q of db.questions) {
      if (!q.active || q.subject !== 'english') continue;
      counts[normalizeGradeLevel(q.gradeLevel)] += 1;
    }
    return counts;
  }, [db.questions]);

  const englishHardExpertCounts = useMemo(() => {
    const counts: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
    for (const q of db.questions) {
      if (!q.active || q.subject !== 'english') continue;
      if (q.difficulty !== 'HARD' && q.difficulty !== 'EXPERT') continue;
      counts[normalizeGradeLevel(q.gradeLevel)] += 1;
    }
    return counts;
  }, [db.questions]);

  const gradeMatchedQuestions = db.questions.filter(
    (q) => q.active && (gradeLevel === 'all' || normalizeGradeLevel(q.gradeLevel) === gradeLevel)
  );
  const subjectMatchedQuestions = gradeMatchedQuestions.filter(
    (q) => mode === 'full_mock' || mode === 'daily_pretest' || subject === 'all' || q.subject === subject
  );
  const availableQuestions = subjectMatchedQuestions.filter((q) => {
    if (examTrack === 'gifted') {
      return q.difficulty === 'HARD' || q.difficulty === 'EXPERT';
    }
    return difficulty === 'all' || q.difficulty === difficulty;
  });
  const effectiveCount =
    mode === 'full_mock'
      ? Math.min(100, availableQuestions.length)
      : Math.min(count, availableQuestions.length);

  const remedialIds = useMemo(() => {
    const analytics = computePerformanceAnalytics(db);
    const weakTopicIds = analytics.topicStats
      .filter((t) => t.status === 'weak')
      .flatMap((t) => t.questionIds);
    const unmasteredWrongIds = Object.values(db.wrongBook)
      .filter((w) => !w.mastered)
      .map((w) => w.questionId);
    const merged = Array.from(new Set([...unmasteredWrongIds, ...weakTopicIds]));
    if (merged.length > 0) return merged.slice(0, 20);
    return db.questions
      .filter((q) => q.active && (q.difficulty === 'HARD' || q.difficulty === 'EXPERT'))
      .slice(0, 20)
      .map((q) => q.id);
  }, [db]);

  const handleLaunch = () => {
    if (effectiveCount <= 0) return;
    const subjLabel =
      mode === 'full_mock' || mode === 'daily_pretest' || subject === 'all'
        ? 'รวม 6 วิชา'
        : SUBJECTS.find((s) => s.key === subject)?.nameTh ?? '';

    const gradeTag = gradeLevel === 'all' ? ' [ป.4–ป.6]' : ` [${GRADE_LEVEL_LABELS[gradeLevel]}]`;
    const diffTag =
      examTrack === 'gifted'
        ? ' [สายแข็ง EP/Gifted]'
        : difficulty === 'all'
          ? ''
          : ` [${DIFFICULTY_LABELS[difficulty]}]`;
    const modeTitle =
      mode === 'full_mock'
        ? `จำลองสอบใหญ่${gradeTag}${diffTag} ครบชุด (${effectiveCount} ข้อ / 120 นาที)`
        : mode === 'adaptive'
          ? `Adaptive Exam ปรับความยากอัตโนมัติ${gradeTag} (${subjLabel}${diffTag} ${effectiveCount} ข้อ)`
          : mode === 'exam'
            ? `จำลองสอบจริง Secure Exam${gradeTag} (${subjLabel}${diffTag} ${effectiveCount} ข้อ)`
            : mode === 'daily_pretest'
              ? `Daily Pretest ประจำวัน${gradeTag}${diffTag} (${effectiveCount} ข้อ · ครบ 6 วิชา)`
              : mode === 'learning'
                ? `โหมดเรียนรู้พร้อมคำใบ้และเฉลย${gradeTag} (${subjLabel}${diffTag} ${effectiveCount} ข้อ)`
                : mode === 'practice'
                  ? `ฝึกทำพร้อมเฉลย${gradeTag} (${subjLabel}${diffTag} ${effectiveCount} ข้อ)`
                  : `ฝึกความเร็ว ${speedSec} วิ/ข้อ${gradeTag} (${subjLabel}${diffTag} ${effectiveCount} ข้อ)`;

    onStartConfiguredExam({
      mode,
      subject: mode === 'full_mock' || mode === 'daily_pretest' ? 'all' : subject,
      difficulty: examTrack === 'gifted' ? 'all' : difficulty,
      examTrack,
      gradeLevel,
      count: effectiveCount,
      timeLimitSec:
        mode === 'full_mock'
          ? 120 * 60
          : mode === 'exam'
            ? examMinutes * 60
            : mode === 'speed'
              ? effectiveCount * speedSec
              : mode === 'daily_pretest'
                ? effectiveCount * 75
                : null,
      perQuestionTargetSec: mode === 'speed' ? speedSec : null,
      title: modeTitle,
    });
  };

  const modeCards: Array<{
    key: PrimaryCenterMode;
    title: string;
    desc: string;
    badge: string;
    secure: boolean;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'practice',
      title: '1. Practice Mode (ฝึกทำพร้อมเฉลย)',
      desc: 'ตรวจคำตอบทันทีทีละข้อหลังส่งคำตอบ ไม่จำกัดเวลารวม เหมาะสำหรับฝึกฝนรายบท',
      badge: 'เฉลยหลังตอบ',
      secure: false,
      icon: BookOpen,
    },
    {
      key: 'learning',
      title: '2. Learning Mode (โหมดเรียนรู้)',
      desc: 'เปิดคำใบ้และเฉลยละเอียดพร้อมแผนภาพประกอบทีละขั้นหลังเลือกคำตอบ',
      badge: 'มีคำใบ้+เฉลย',
      secure: false,
      icon: GraduationCap,
    },
    {
      key: 'speed',
      title: '3. Speed Test (ฝึกความเร็ว)',
      desc: 'ตั้งเป้าเวลาต่อข้อ (20–60 วิ) เลื่อนข้ออัตโนมัติ ซ่อนเฉลยจนกว่าจะส่งข้อสอบ',
      badge: 'โหมดสอบปลอดภัย',
      secure: true,
      icon: Zap,
    },
    {
      key: 'daily_pretest',
      title: '4. Daily Pretest (สอบประจำวัน)',
      desc: 'สุ่มครบ 6 วิชา (ค่าเริ่มต้น 6 ข้อ ปรับได้ถึง 100 ข้อ) สะสมสถิติต่อเนื่อง',
      badge: 'โหมดสอบปลอดภัย',
      secure: true,
      icon: Flame,
    },
    {
      key: 'exam',
      title: '5. Secure Exam Mode (สอบจำลอง)',
      desc: 'จับเวลาถอยหลัง ซ่อนคำใบ้และเฉลย 100% ตรวจคะแนนฝั่งเซิร์ฟเวอร์เมื่อส่งข้อสอบ',
      badge: 'โหมดสอบปลอดภัย',
      secure: true,
      icon: CheckSquare,
    },
    {
      key: 'full_mock',
      title: '6. Full Mock Exam (สอบใหญ่ 100 ข้อ)',
      desc: 'จำลองสนามสอบแข่งขันเข้า ม.1 เต็มรูปแบบ 100 ข้อ 120 นาที ครบ 6 วิชา',
      badge: 'โหมดสอบปลอดภัย',
      secure: true,
      icon: Award,
    },
    {
      key: 'adaptive',
      title: '7. Adaptive Exam (ปรับความยากอัตโนมัติ)',
      desc: 'ตอบถูกติดกัน 2 ข้อเลื่อนระดับความยากขึ้น (สู่ยาก/โอลิมปิก) ตอบผิดติดกัน 2 ข้อปรับลงเพื่อเสริมฐาน',
      badge: 'ปรับระดับอัตโนมัติ',
      secure: false,
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            ศูนย์สอบมาตรฐาน 7 โหมด (Secure Exam Center {APP_VERSION_TAG})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            ข้อสอบและเฉลยทั้งหมดจัดเก็บบนเซิร์ฟเวอร์เท่านั้น · โหมดสอบปลอดภัยจะไม่เปิดเผยเฉลยก่อนส่งข้อสอบเด็ดขาด
          </p>
        </div>

        {onStartOfflinePractice && (
          <button
            type="button"
            onClick={onStartOfflinePractice}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <WifiOff className="h-4 w-4 text-slate-500" />
            ชุดฝึกออฟไลน์แยกคลัง ({OFFLINE_PRACTICE_POOL.length} ข้อ)
          </button>
        )}
      </div>

      {/* Grade-Level Primary Foundation Sets (ป.4 & ป.5) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ชุดข้อสอบปูพื้นฐานระดับประถมศึกษาตอนปลาย (ป.4 · ป.5)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              ข้อสอบแต่งใหม่ตามหลักสูตรแกนกลางครบทั้ง 6 วิชา เพื่อปูพื้นฐานให้แน่นก่อนก้าวสู่ ป.6 และสนามสอบเข้า ม.1
            </p>
          </div>
          <span className="rounded-md bg-teal-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-teal-800">
            ป.4 ({gradeCounts.P4} ข้อ) · ป.5 ({gradeCounts.P5} ข้อ) · ป.6 ({gradeCounts.P6} ข้อ)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Grade 4 Set */}
          <div className="flex flex-col justify-between rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-teal-950">
                  ระดับชั้นประถมศึกษาปีที่ 4 (ป.4)
                </span>
                <span className="rounded bg-teal-100 px-2 py-0.5 font-mono text-[10px] font-bold text-teal-800">
                  ครบ 6 วิชา · {gradeCounts.P4} ข้อ
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                ครอบคลุมการคูณหารหลายหลัก เศษส่วน มุม-รูปสี่เหลี่ยม แรงโน้มถ่วง-สถานะของสาร ไวยากรณ์อังกฤษพื้นฐาน หลักภาษาไทย และตรรกะเบื้องต้น
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'practice',
                    subject: 'all',
                    difficulty: 'all',
                    gradeLevel: 'P4',
                    count: Math.min(12, Math.max(6, gradeCounts.P4)),
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    title: 'ฝึกทำพร้อมเฉลย ป.4 (12 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5" />
                ฝึกพร้อมเฉลย 12 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    gradeLevel: 'P4',
                    count: Math.min(36, Math.max(6, gradeCounts.P4)),
                    timeLimitSec: 45 * 60,
                    perQuestionTargetSec: null,
                    title: `จำลองสอบ ป.4 ครบชุด (${Math.min(36, gradeCounts.P4)} ข้อ · ครบ 6 วิชา)`,
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-50 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                สอบจับเวลา {Math.min(36, gradeCounts.P4)} ข้อ
              </button>
              {gradeCounts.P4 >= 100 && (
                <button
                  type="button"
                  onClick={() =>
                    onStartConfiguredExam({
                      mode: 'full_mock',
                      subject: 'all',
                      difficulty: 'all',
                      gradeLevel: 'P4',
                      count: 100,
                      timeLimitSec: 120 * 60,
                      perQuestionTargetSec: null,
                      title: 'สอบใหญ่จำลองสนามจริง ป.4 (100 ข้อ · ครบ 6 วิชา)',
                    })
                  }
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-teal-400 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
                >
                  <Award className="h-3.5 w-3.5" />
                  สอบใหญ่ 100 ข้อ
                </button>
              )}
            </div>
          </div>

          {/* Grade 5 Set */}
          <div className="flex flex-col justify-between rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-amber-950">
                  ระดับชั้นประถมศึกษาปีที่ 5 (ป.5)
                </span>
                <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                  ครบ 6 วิชา · {gradeCounts.P5} ข้อ
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                ครอบคลุมร้อยละ บัญญัติไตรยางศ์ ปริมาตรทรงสี่เหลี่ยม แรงเสียดทาน-เสียง-เมฆ Past Simple คำราชาศัพท์ สหกรณ์ และอนุกรมตัวเลข
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'practice',
                    subject: 'all',
                    difficulty: 'all',
                    gradeLevel: 'P5',
                    count: Math.min(12, Math.max(6, gradeCounts.P5)),
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    title: 'ฝึกทำพร้อมเฉลย ป.5 (12 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5" />
                ฝึกพร้อมเฉลย 12 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    gradeLevel: 'P5',
                    count: Math.min(36, Math.max(6, gradeCounts.P5)),
                    timeLimitSec: 45 * 60,
                    perQuestionTargetSec: null,
                    title: `จำลองสอบ ป.5 ครบชุด (${Math.min(36, gradeCounts.P5)} ข้อ · ครบ 6 วิชา)`,
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                สอบจับเวลา {Math.min(36, gradeCounts.P5)} ข้อ
              </button>
              {gradeCounts.P5 >= 100 && (
                <button
                  type="button"
                  onClick={() =>
                    onStartConfiguredExam({
                      mode: 'full_mock',
                      subject: 'all',
                      difficulty: 'all',
                      gradeLevel: 'P5',
                      count: 100,
                      timeLimitSec: 120 * 60,
                      perQuestionTargetSec: null,
                      title: 'สอบใหญ่จำลองสนามจริง ป.5 (100 ข้อ · ครบ 6 วิชา)',
                    })
                  }
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
                >
                  <Award className="h-3.5 w-3.5" />
                  สอบใหญ่ 100 ข้อ
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated English Practice & Exam Studio (ป.4–ป.6) */}
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/50 via-white to-sky-50/40 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ศูนย์แบบฝึกและข้อสอบภาษาอังกฤษ ป.4–ป.6 (English Practice Studio)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              ครบทั้ง 5 ทักษะสำคัญ: Grammar (ไวยากรณ์) · Vocabulary (คำศัพท์) · Conversation (บทสนทนา) · Reading Comprehension (การอ่านจับใจความ) · Error Check (หาจุดผิด)
            </p>
          </div>
          <span className="rounded-md bg-indigo-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-900">
            อังกฤษทั้งหมด {englishGradeCounts.P4 + englishGradeCounts.P5 + englishGradeCounts.P6} ข้อ (ป.4: {englishGradeCounts.P4} · ป.5: {englishGradeCounts.P5} · ป.6: {englishGradeCounts.P6})
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(
            [
              {
                grade: 'P4' as GradeLevel,
                title: 'แบบฝึกอังกฤษ ป.4 (Foundation)',
                focus: 'Verb to be, Present Simple/Continuous, in/on/at, some/any, บทสนทนาในห้องเรียน และการอ่านป้ายประกาศ',
                border: 'border-teal-200 bg-white',
                badge: 'bg-teal-50 text-teal-800',
                primaryBtn: 'bg-teal-700 hover:bg-teal-800 text-white',
                secondaryBtn: 'border-teal-300 text-teal-900 hover:bg-teal-50',
                examCount: Math.min(20, Math.max(6, englishGradeCounts.P4)),
              },
              {
                grade: 'P5' as GradeLevel,
                title: 'แบบฝึกอังกฤษ ป.5 (Intermediate)',
                focus: 'Past Simple, Future (going to), เปรียบเทียบขั้นกว่า/สูงสุด, should/must, ถามทาง-อาการป่วย และอ่านเนื้อเรื่องสั้น',
                border: 'border-amber-200 bg-white',
                badge: 'bg-amber-50 text-amber-900',
                primaryBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
                secondaryBtn: 'border-amber-300 text-amber-950 hover:bg-amber-50',
                examCount: Math.min(20, Math.max(6, englishGradeCounts.P5)),
              },
              {
                grade: 'P6' as GradeLevel,
                title: 'แบบฝึกอังกฤษ ป.6 (M.1 & EP Ready)',
                focus: 'Present Perfect, Past Cont., If-Clause, Passive Voice, Question Tags, Phrasal Verbs, Reading ตีความ และ Error Check',
                border: 'border-indigo-200 bg-white',
                badge: 'bg-indigo-50 text-indigo-800',
                primaryBtn: 'bg-indigo-700 hover:bg-indigo-800 text-white',
                secondaryBtn: 'border-indigo-300 text-indigo-900 hover:bg-indigo-50',
                examCount: Math.min(20, Math.max(6, englishGradeCounts.P6)),
              },
            ] as const
          ).map((card) => {
            const avail = englishGradeCounts[card.grade];
            const epHardAvail = englishHardExpertCounts[card.grade];
            const epChallengeCount = Math.min(30, epHardAvail);
            const practiceCount = Math.min(10, Math.max(5, avail));
            const fullExamCount = Math.min(100, avail);
            return (
              <div
                key={card.grade}
                className={`flex flex-col justify-between rounded-xl border p-4 space-y-3 ${card.border}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{card.title}</span>
                    <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${card.badge}`}>
                      {avail} ข้อ
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{card.focus}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={epHardAvail === 0}
                    onClick={() =>
                      onStartConfiguredExam({
                        mode: 'exam',
                        subject: 'english',
                        difficulty: 'all',
                        examTrack: 'gifted',
                        gradeLevel: card.grade,
                        count: epChallengeCount,
                        timeLimitSec: epChallengeCount * 90,
                        perQuestionTargetSec: null,
                        title: `สายแข็ง EP/Gifted อังกฤษ ${GRADE_LEVEL_LABELS[card.grade]} (ยาก+โอลิมปิก ${epChallengeCount} ข้อ)`,
                      })
                    }
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Award className="h-3.5 w-3.5 text-amber-300" />
                    สายแข็ง EP/Gifted {epChallengeCount} ข้อ (เฉพาะ ยาก+โอลิมปิก · คลัง {epHardAvail} ข้อ)
                  </button>
                  <button
                    type="button"
                    disabled={avail === 0}
                    onClick={() =>
                      onStartConfiguredExam({
                        mode: 'learning',
                        subject: 'english',
                        difficulty: 'all',
                        gradeLevel: card.grade,
                        count: practiceCount,
                        timeLimitSec: null,
                        perQuestionTargetSec: null,
                        title: `แบบฝึกอังกฤษ ${GRADE_LEVEL_LABELS[card.grade]} พร้อมคำใบ้และเฉลย (${practiceCount} ข้อ)`,
                      })
                    }
                    className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${card.primaryBtn}`}
                  >
                    <GraduationCap className="h-3.5 w-3.5" />
                    ฝึก+คำใบ้ {practiceCount} ข้อ
                  </button>
                  <button
                    type="button"
                    disabled={avail === 0}
                    onClick={() =>
                      onStartConfiguredExam({
                        mode: 'exam',
                        subject: 'english',
                        difficulty: 'all',
                        gradeLevel: card.grade,
                        count: card.examCount,
                        timeLimitSec: card.examCount * 60,
                        perQuestionTargetSec: null,
                        title: `สอบจำลองภาษาอังกฤษ ${GRADE_LEVEL_LABELS[card.grade]} (${card.examCount} ข้อ)`,
                      })
                    }
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${card.secondaryBtn}`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    สอบ {card.examCount} ข้อ
                  </button>
                  {avail >= 50 && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartConfiguredExam({
                          mode: 'exam',
                          subject: 'english',
                          difficulty: 'all',
                          gradeLevel: card.grade,
                          count: fullExamCount,
                          timeLimitSec: fullExamCount * 60,
                          perQuestionTargetSec: null,
                          title: `สอบจำลองภาษาอังกฤษชุดใหญ่ ${GRADE_LEVEL_LABELS[card.grade]} (${fullExamCount} ข้อ)`,
                        })
                      }
                      className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${card.secondaryBtn}`}
                    >
                      <Play className="h-3.5 w-3.5" />
                      สอบเต็ม {fullExamCount} ข้อ (จับเวลา {fullExamCount} นาที)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive English Listening & Pronunciation Studio (ป.4–ป.6) */}
        <div className="pt-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              เลือกระดับชั้นสำหรับโหมดฝึกฟังและออกเสียง:
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {GRADE_LEVEL_ORDER.map((g) => {
                const activeGrade: GradeLevel = gradeLevel === 'all' ? 'P6' : gradeLevel;
                const isSelected = activeGrade === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradeLevel(g)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#0F4C81] text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {GRADE_LEVEL_LABELS[g]}
                  </button>
                );
              })}
            </div>
          </div>
          <EnglishListeningStudio
            gradeLevel={gradeLevel === 'all' ? 'P6' : gradeLevel}
          />
        </div>
      </div>

      {/* Categorized Mock Exam Tracks (Pre-Test / General / Gifted — Original Questions) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ชุดข้อสอบจำลองแยกสนามสอบ ป.6 เข้า ม.1 (Pre-Test · รอบทั่วไป · ห้องเรียนพิเศษ Gifted)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              คลังโจทย์แต่งใหม่ 100% ครบทั้ง 6 วิชา เทียบเท่าระดับสนามสอบเข้า ม.1 จริง (ไม่คัดลอกข้อสอบลิขสิทธิ์และป้องกันการค้นเฉลยจากอินเทอร์เน็ต)
            </p>
          </div>
          <span className="rounded-md bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81]">
            โหมดสอบปลอดภัย · ตรวจคะแนนฝั่งเซิร์ฟเวอร์
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Track 1: Pre-Test */}
          <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-emerald-950">
                  1. แนว Pre-Test ประเมินพื้นฐาน
                </span>
                <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                  BASIC – NORMAL
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                วัดพื้นฐานครบทั้ง 6 วิชา (คณิต วิทย์ อังกฤษ ไทย สังคม ความถนัด) เหมาะสำหรับทดสอบความพร้อมก่อนลงสนามจริง
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'pretest',
                    count: 12,
                    timeLimitSec: 18 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลอง Pre-Test ม.1 (โจทย์แต่งใหม่ 12 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                ชุดแต่งใหม่ 12 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'pretest',
                    count: 24,
                    timeLimitSec: 35 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลอง Pre-Test ม.1 ฉบับขยาย (24 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 whitespace-nowrap"
              >
                24 ข้อ
              </button>
            </div>
          </div>

          {/* Track 2: General Admission */}
          <div className="flex flex-col justify-between rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">
                  2. แนวข้อสอบรอบทั่วไป ม.1
                </span>
                <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F4C81]">
                  NORMAL – ADVANCED
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                เทียบมาตรฐานสนามสอบรอบทั่วไปโรงเรียนแข่งขันสูง เน้นโจทย์วิเคราะห์ประยุกต์และการบริหารเวลา
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'general',
                    count: 12,
                    timeLimitSec: 20 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลองสอบรอบทั่วไป ม.1 (โจทย์แต่งใหม่ 12 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                ชุดแต่งใหม่ 12 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'general',
                    count: 30,
                    timeLimitSec: 45 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลองสอบรอบทั่วไป ม.1 ฉบับเข้มข้น (30 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
              >
                30 ข้อ
              </button>
            </div>
          </div>

          {/* Track 3: Gifted / Special Program */}
          <div className="flex flex-col justify-between rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-indigo-950">
                  3. แนวห้องเรียนพิเศษ Gifted
                </span>
                <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-800">
                  HARD – EXPERT
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                โจทย์วิเคราะห์หลายขั้นตอน ตรรกะเชิงลึก การทดลองวิทยาศาสตร์ และโจทย์แข่งขันระดับห้องเรียนพิเศษ Gifted / EP
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'gifted',
                    count: 12,
                    timeLimitSec: 25 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลองห้องเรียนพิเศษ Gifted (โจทย์แต่งใหม่ 12 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                ชุดแต่งใหม่ 12 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'gifted',
                    count: 25,
                    timeLimitSec: 50 * 60,
                    perQuestionTargetSec: null,
                    title: 'ชุดจำลองห้องเรียนพิเศษ Gifted ฉบับเต็ม (25 ข้อ · ครบ 6 วิชา)',
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 whitespace-nowrap"
              >
                25 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'full_mock',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 100,
                    timeLimitSec: 120 * 60,
                    perQuestionTargetSec: null,
                    title: `สอบใหญ่สายแข็ง Gifted/EP ${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]} (100 ข้อ · ยาก+โอลิมปิก)`,
                  })
                }
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-400 bg-indigo-100/70 px-3 py-1.5 text-xs font-semibold text-indigo-950 hover:bg-indigo-100 whitespace-nowrap"
              >
                <Award className="h-3.5 w-3.5" />
                สอบใหญ่สายแข็ง 100 ข้อ (เฉพาะ ยาก+โอลิมปิก)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Target School Admission Track Simulator (v3.3.0) */}
      <div className="rounded-xl border border-indigo-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-indigo-700" />
              <h2 className="text-base font-bold text-slate-900">
                จำลองสอบตามสายโรงเรียนเป้าหมาย (Target School Admission Simulator)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              คัดเฉพาะกลุ่มวิชาและระดับความยากตรงตามโครงสร้างสนามสอบจริง พร้อมประเมินผลเทียบเกณฑ์ผ่านเป้าหมายหลังส่งข้อสอบ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['P4', 'P5', 'P6', 'all'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGradeLevel(g)}
                className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  gradeLevel === g
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {g === 'all' ? 'รวม ป.4–ป.6' : GRADE_LEVEL_LABELS[g]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Blueprint 1: Gifted STEM */}
          <div className="flex flex-col justify-between rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-indigo-950">
                  สาย Gifted คณิต–วิทย์–เชาวน์ (สสวท.)
                </span>
                <span className="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-800">
                  เกณฑ์ 75%+
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                คัดเฉพาะ 3 วิชาหลัก (คณิตศาสตร์ · วิทยาศาสตร์ · ความถนัด) ระดับยาก–โอลิมปิก รวมโจทย์สสวท. และการทดลองเชิงวิเคราะห์
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    subjects: ['math', 'science', 'aptitude'],
                    difficulty: 'all',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 30,
                    timeLimitSec: 45 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'สาย Gifted คณิต–วิทย์–เชาวน์ (สสวท.)',
                    title: `จำลองสอบสาย Gifted คณิต-วิทย์-เชาวน์ [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (30 ข้อ · ยาก+โอลิมปิก)`,
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                30 ข้อ (45 นาที)
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    subjects: ['math', 'science', 'aptitude'],
                    difficulty: 'all',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 60,
                    timeLimitSec: 90 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'สาย Gifted คณิต–วิทย์–เชาวน์ (สสวท.)',
                    title: `จำลองสอบสาย Gifted เต็มชุด [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (60 ข้อ · ยาก+โอลิมปิก)`,
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50 whitespace-nowrap"
              >
                60 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'adaptive',
                    subject: 'all',
                    subjects: ['math', 'science', 'aptitude'],
                    difficulty: 'HARD',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 15,
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'Adaptive สาย Gifted คณิต–วิทย์–เชาวน์',
                    title: `Adaptive สาย Gifted คณิต-วิทย์-เชาวน์ [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (15 ข้อ)`,
                  })
                }
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-100/70 px-3 py-1.5 text-xs font-semibold text-indigo-950 hover:bg-indigo-100 whitespace-nowrap"
              >
                <Activity className="h-3.5 w-3.5" />
                ฝึก Adaptive ปรับความยากอัตโนมัติ (15 ข้อ)
              </button>
            </div>
          </div>

          {/* Blueprint 2: EP / MEP */}
          <div className="flex flex-col justify-between rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">
                  สาย EP / MEP อังกฤษ–คณิต–วิทย์
                </span>
                <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F4C81]">
                  เกณฑ์ 75%+
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                คัดเฉพาะ 3 วิชาหลักสาย English Program (อังกฤษระดับ B1–B2 Reading/Cloze/Error ID · คณิต · วิทย์) ระดับยาก–โอลิมปิก
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    subjects: ['english', 'math', 'science'],
                    difficulty: 'all',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 30,
                    timeLimitSec: 45 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'สาย EP / MEP อังกฤษ–คณิต–วิทย์',
                    title: `จำลองสอบสาย EP/MEP อังกฤษ-คณิต-วิทย์ [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (30 ข้อ · ยาก+โอลิมปิก)`,
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                30 ข้อ (45 นาที)
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    subjects: ['english', 'math', 'science'],
                    difficulty: 'all',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 60,
                    timeLimitSec: 90 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'สาย EP / MEP อังกฤษ–คณิต–วิทย์',
                    title: `จำลองสอบสาย EP/MEP เต็มชุด [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (60 ข้อ · ยาก+โอลิมปิก)`,
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
              >
                60 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'adaptive',
                    subject: 'all',
                    subjects: ['english', 'math', 'science'],
                    difficulty: 'HARD',
                    examTrack: 'gifted',
                    gradeLevel,
                    count: 15,
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    targetPassPct: 75,
                    targetBlueprintLabel: 'Adaptive สาย EP / MEP อังกฤษ–คณิต–วิทย์',
                    title: `Adaptive สาย EP/MEP อังกฤษ-คณิต-วิทย์ [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (15 ข้อ)`,
                  })
                }
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-100/70 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
              >
                <Activity className="h-3.5 w-3.5" />
                ฝึก Adaptive สาย EP ปรับระดับอัตโนมัติ (15 ข้อ)
              </button>
            </div>
          </div>

          {/* Blueprint 3: General Competitive 6 Subjects */}
          <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-emerald-950">
                  สายห้องเรียนทั่วไปแข่งขันสูง (6 วิชา)
                </span>
                <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                  เกณฑ์ 70%+
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                จำลองสนามสอบรอบทั่วไปโรงเรียนดังครบทั้ง 6 วิชาอย่างสมดุล เน้นความแม่นยำและบริหารเวลาให้ทันทุกพาร์ต
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'exam',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'general',
                    gradeLevel,
                    count: 60,
                    timeLimitSec: 75 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 70,
                    targetBlueprintLabel: 'สายห้องเรียนทั่วไปโรงเรียนแข่งขันสูง (6 วิชา)',
                    title: `จำลองสอบรอบทั่วไปแข่งขันสูง [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (60 ข้อ · ครบ 6 วิชา)`,
                  })
                }
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                60 ข้อ (75 นาที)
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'full_mock',
                    subject: 'all',
                    difficulty: 'all',
                    examTrack: 'general',
                    gradeLevel,
                    count: 100,
                    timeLimitSec: 120 * 60,
                    perQuestionTargetSec: null,
                    targetPassPct: 70,
                    targetBlueprintLabel: 'สายห้องเรียนทั่วไปโรงเรียนแข่งขันสูง (สอบใหญ่ 100 ข้อ)',
                    title: `สอบใหญ่รอบทั่วไปแข่งขันสูง [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (100 ข้อ · 120 นาที)`,
                  })
                }
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 whitespace-nowrap"
              >
                100 ข้อ
              </button>
              <button
                type="button"
                onClick={() =>
                  onStartConfiguredExam({
                    mode: 'adaptive',
                    subject: 'all',
                    difficulty: 'NORMAL',
                    examTrack: 'all',
                    gradeLevel,
                    count: 20,
                    timeLimitSec: null,
                    perQuestionTargetSec: null,
                    targetPassPct: 70,
                    targetBlueprintLabel: 'Adaptive ครบ 6 วิชา (ปรับระดับอัตโนมัติ)',
                    title: `Adaptive ครบ 6 วิชา [${gradeLevel === 'all' ? 'ป.4–ป.6' : GRADE_LEVEL_LABELS[gradeLevel]}] (20 ข้อ)`,
                  })
                }
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-100/70 px-3 py-1.5 text-xs font-semibold text-emerald-950 hover:bg-emerald-100 whitespace-nowrap"
              >
                <Activity className="h-3.5 w-3.5" />
                ฝึก Adaptive ครบ 6 วิชา (20 ข้อ)
              </button>
            </div>
          </div>
        </div>

        {/* Dedicated O-NET P.6 Simulator Card (NIETS 4-Subject Blueprint, 400 Dedicated Questions: 100/subject) */}
        <div className="rounded-xl border border-amber-300/90 bg-amber-50/50 p-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-amber-950">
                  จำลองสอบ O-NET ป.6 ตามผังข้อสอบ สทศ. (4 วิชาหลัก · วิชาละ 100 ข้อ · รวม 400 ข้อ)
                </span>
                <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                  สอบจริง 30 ม.ค. 2570 · เกณฑ์เป้าหมาย 70%+
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                ข้อสอบต้นฉบับตามผัง สทศ. ครบ 4 วิชา (คณิตศาสตร์ 100 ข้อ · ภาษาไทย 100 ข้อ · วิทยาศาสตร์ 100 ข้อ · ภาษาอังกฤษ 100 ข้อ) เลือกสอบรวม 4 วิชา หรือแยกฝึกทีละวิชาแบบมาตรฐาน 20 ข้อ และชุดใหญ่ครบ 100 ข้อ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onStartConfiguredExam({
                  mode: 'exam',
                  subject: 'all',
                  subjects: ['math', 'thai', 'science', 'english'],
                  difficulty: 'all',
                  gradeLevel: 'P6',
                  sourceTag: 'ONET_P6_BLUEPRINT_80',
                  count: 40,
                  timeLimitSec: 90 * 60,
                  perQuestionTargetSec: null,
                  targetPassPct: 70,
                  targetBlueprintLabel: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา (ผัง สทศ.)',
                  title: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา (40 ข้อ · 90 นาที)',
                })
              }
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              สอบรวม 4 วิชา 40 ข้อ (90 นาที)
            </button>
            <button
              type="button"
              onClick={() =>
                onStartConfiguredExam({
                  mode: 'exam',
                  subject: 'all',
                  subjects: ['math', 'thai', 'science', 'english'],
                  difficulty: 'all',
                  gradeLevel: 'P6',
                  sourceTag: 'ONET_P6_BLUEPRINT_80',
                  count: 100,
                  timeLimitSec: 180 * 60,
                  perQuestionTargetSec: null,
                  targetPassPct: 70,
                  targetBlueprintLabel: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา ชุดใหญ่ 100 ข้อ',
                  title: 'จำลองสอบ O-NET ป.6 รวม 4 วิชา ชุดใหญ่ (100 ข้อ · 180 นาที)',
                })
              }
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap"
            >
              สอบรวม 100 ข้อ (4 วิชา)
            </button>
            <button
              type="button"
              onClick={() =>
                onStartConfiguredExam({
                  mode: 'practice',
                  subject: 'all',
                  subjects: ['math', 'thai', 'science', 'english'],
                  difficulty: 'all',
                  gradeLevel: 'P6',
                  sourceTag: 'ONET_P6_BLUEPRINT_80',
                  count: 20,
                  timeLimitSec: null,
                  perQuestionTargetSec: null,
                  targetPassPct: 70,
                  targetBlueprintLabel: 'ฝึกทำ O-NET ป.6 พร้อมเฉลยและคำแปลทีละขั้น',
                  title: 'ฝึกทำ O-NET ป.6 รวม 4 วิชา พร้อมเฉลยทันที (20 ข้อ)',
                })
              }
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-amber-300 bg-amber-100/70 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
            >
              ฝึกทำพร้อมเฉลยทันที (20 ข้อ)
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                {
                  subject: 'math' as SubjectKey,
                  label: 'คณิต O-NET (100 ข้อ)',
                  sub: 'ตารางสอบ 09.00–10.00 น.',
                  minutes: 60,
                },
                {
                  subject: 'thai' as SubjectKey,
                  label: 'ไทย O-NET (100 ข้อ)',
                  sub: 'ตารางสอบ 10.30–12.00 น.',
                  minutes: 90,
                },
                {
                  subject: 'science' as SubjectKey,
                  label: 'วิทย์ O-NET (100 ข้อ)',
                  sub: 'ตารางสอบ 13.30–14.30 น.',
                  minutes: 60,
                },
                {
                  subject: 'english' as SubjectKey,
                  label: 'อังกฤษ O-NET (100 ข้อ)',
                  sub: 'ตารางสอบ 15.00–16.00 น.',
                  minutes: 60,
                },
              ] as const
            ).map((item) => (
              <div
                key={item.subject}
                className="flex flex-col justify-between gap-2 rounded-lg border border-amber-200 bg-white p-2.5"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{item.label}</div>
                  <div className="mt-0.5 text-[10px] text-slate-600">{item.sub}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onStartConfiguredExam({
                        mode: 'exam',
                        subject: item.subject,
                        difficulty: 'all',
                        gradeLevel: 'P6',
                        sourceTag: 'ONET_P6_BLUEPRINT_80',
                        count: 20,
                        timeLimitSec: item.minutes * 60,
                        perQuestionTargetSec: null,
                        targetPassPct: 70,
                        targetBlueprintLabel: `จำลองสอบ ${item.label} ป.6 (20 ข้อ)`,
                        title: `จำลองสอบ ${item.label} (20 ข้อ · ${item.minutes} นาที)`,
                      })
                    }
                    className="flex-1 rounded-md bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
                  >
                    20 ข้อ ({item.minutes} น.)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onStartConfiguredExam({
                        mode: 'practice',
                        subject: item.subject,
                        difficulty: 'all',
                        gradeLevel: 'P6',
                        sourceTag: 'ONET_P6_BLUEPRINT_80',
                        count: 100,
                        timeLimitSec: null,
                        perQuestionTargetSec: null,
                        targetPassPct: 70,
                        targetBlueprintLabel: `ตะลุยโจทย์ ${item.label} ครบ 100 ข้อ`,
                        title: `ตะลุยโจทย์ ${item.label} ครบชุด 100 ข้อ (พร้อมเฉลยและคำแปล)`,
                      })
                    }
                    className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
                  >
                    ครบ 100 ข้อ
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7 Examination Modes Selector */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        {modeCards.map((card) => {
          const Icon = card.icon;
          const active = mode === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setMode(card.key);
                if (card.key === 'full_mock') {
                  setSubject('all');
                  setDifficulty('all');
                  setCount(100);
                  setExamMinutes(120);
                } else if (card.key === 'daily_pretest') {
                  setSubject('all');
                  setCount(db.dailyPretest.defaultCount || 6);
                } else if (card.key === 'adaptive') {
                  setCount(15);
                } else if (card.key === 'exam') {
                  setCount(25);
                  setExamMinutes(30);
                } else if (card.key === 'speed') {
                  setCount(15);
                } else {
                  setCount(10);
                }
              }}
              className={`rounded-xl border p-4 text-left transition-colors ${
                active
                  ? 'border-[#0F4C81] bg-sky-50/50'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#0F4C81]' : 'text-slate-500'}`} />
                  <span className="text-sm font-semibold text-slate-900">{card.title}</span>
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    card.secure
                      ? 'bg-sky-100 text-[#0F4C81]'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {card.badge}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{card.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Configuration Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">ตั้งค่าชุดข้อสอบ</h2>
          {isSecureExamMode(mode) && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81]">
              <ShieldCheck className="h-4 w-4" />
              โหมดสอบปลอดภัย: ซ่อนเฉลยจนกว่าจะส่งและตรวจคะแนนฝั่งเซิร์ฟเวอร์
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">เลือกระดับชั้น</label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setGradeLevel('all')}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    gradeLevel === 'all'
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  ทุกระดับ ป.4–ป.6 ({gradeCounts.P4 + gradeCounts.P5 + gradeCounts.P6})
                </button>
                {GRADE_LEVEL_ORDER.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradeLevel(g)}
                    className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      gradeLevel === g
                        ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {GRADE_LEVEL_LABELS[g]} ({gradeCounts[g]})
                  </button>
                ))}
              </div>
              {gradeLevel !== 'all' && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  กำลังเลือกคลังข้อสอบระดับ {GRADE_LEVEL_FULL_LABELS[gradeLevel]}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">เลือกวิชา</label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSubject('all')}
                  className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subject === 'all' || mode === 'full_mock' || mode === 'daily_pretest'
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  รวม 6 วิชา ({gradeMatchedQuestions.length} ข้อ)
                </button>
                {mode !== 'full_mock' &&
                  mode !== 'daily_pretest' &&
                  SUBJECTS.map((s) => {
                    const subjCount = gradeMatchedQuestions.filter((q) => q.subject === s.key).length;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setSubject(s.key)}
                        className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          subject === s.key
                            ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {s.nameTh} ({subjCount})
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {mode !== 'full_mock' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  จำนวนข้อสอบ (พร้อมใช้งานสูงสุด {availableQuestions.length} ข้อ)
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(mode === 'daily_pretest' ? [6, 12, 18, 24, 30, 60] : [10, 20, 25, 30, 50, 100]).map((n) => {
                    const disabled = n > availableQuestions.length;
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setCount(n);
                          setExamMinutes(Math.max(10, Math.round(n * 1.2)));
                        }}
                        className={`min-h-[40px] min-w-[56px] rounded-lg border px-3 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                          effectiveCount === n
                            ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35'
                        }`}
                      >
                        {n} ข้อ
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                ระดับความยาก (5 ระดับมาตรฐานสอบเข้า ม.1 · เลือกสายแข็ง EP/Gifted ได้แม้โหมดสอบใหญ่ 100 ข้อ)
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setExamTrack('all');
                    setDifficulty('all');
                  }}
                  className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    examTrack === 'all' && difficulty === 'all'
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  ทุกระดับ ({subjectMatchedQuestions.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExamTrack('gifted');
                    setDifficulty('all');
                  }}
                  className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    examTrack === 'gifted'
                      ? 'border-indigo-700 bg-indigo-700 text-white'
                      : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
                  }`}
                >
                  สายแข็ง EP/Gifted (ยาก+โอลิมปิก ·{' '}
                  {
                    subjectMatchedQuestions.filter(
                      (q) => q.difficulty === 'HARD' || q.difficulty === 'EXPERT'
                    ).length
                  }
                  )
                </button>
                {DIFFICULTY_ORDER.map((d) => {
                  const diffCount = subjectMatchedQuestions.filter((q) => q.difficulty === d).length;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setExamTrack('all');
                        setDifficulty(d);
                      }}
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        examTrack === 'all' && difficulty === d
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {DIFFICULTY_LABELS[d]} ({diffCount})
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === 'exam' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  เวลาทำข้อสอบรวม (นาที)
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    type="range"
                    min={5}
                    max={120}
                    step={5}
                    value={examMinutes}
                    onChange={(e) => setExamMinutes(Number(e.target.value))}
                    className="w-full accent-[#0F4C81]"
                  />
                  <span className="w-20 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {examMinutes} นาที
                  </span>
                </div>
              </div>
            )}

            {mode === 'speed' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  เป้าหมายความเร็วต่อข้อ
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[20, 30, 45, 60].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSpeedSec(sec)}
                      className={`min-h-[40px] rounded-lg border px-3 py-1.5 font-mono text-xs font-medium tabular-nums ${
                        speedSec === sec
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {sec} วินาที/ข้อ
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action Row */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
          <div className="text-xs text-slate-600">
            ชุดที่จะเริ่ม:{' '}
            <span className="font-semibold text-slate-900">
              {effectiveCount} ข้อ ·{' '}
              {mode === 'full_mock'
                ? 'จับเวลา 120 นาที (สอบใหญ่ครบ 6 วิชา)'
                : mode === 'exam'
                  ? `จับเวลา ${examMinutes} นาที`
                  : mode === 'daily_pretest'
                    ? `จับเวลา ${formatSeconds(effectiveCount * 75)}`
                    : mode === 'speed'
                      ? `เป้า ${speedSec} วินาที/ข้อ (รวม ${formatSeconds(effectiveCount * speedSec)})`
                      : 'ไม่จำกัดเวลารวม (จับเวลารายข้อ)'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onStartRemedialExam && (
              <button
                type="button"
                onClick={() =>
                  onStartRemedialExam(
                    `ชุดสอบซ่อมจุดอ่อนอัตโนมัติ (${remedialIds.length} ข้อ)`,
                    remedialIds
                  )
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-amber-300 bg-amber-50/70 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100/70 whitespace-nowrap"
              >
                <Target className="h-4 w-4 text-amber-700" />
                สอบซ่อมจุดอ่อน ({remedialIds.length} ข้อ)
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onStartConfiguredExam({
                  mode: 'full_mock',
                  subject: 'all',
                  difficulty: 'all',
                  count: Math.min(100, db.questions.filter((q) => q.active).length),
                  timeLimitSec: 120 * 60,
                  perQuestionTargetSec: null,
                  title: 'จำลองสอบใหญ่เข้า ม.1 ครบชุด (100 ข้อ / 120 นาที)',
                })
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Clock className="h-4 w-4 text-slate-500" />
              สอบเต็มรูปแบบ 100 ข้อ
            </button>

            <button
              type="button"
              disabled={effectiveCount <= 0}
              onClick={handleLaunch}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              เริ่มทำข้อสอบทันที
            </button>
          </div>
        </div>
      </div>

      {/* Saved / Paused Sessions List (Server-Persisted Resume) */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              ชุดข้อสอบที่บันทึกอัตโนมัติ (กลับมาทำต่อได้)
            </h2>
            <p className="text-xs text-slate-500">
              ระบบบันทึกความคืบหน้าและเวลารายข้อไว้บนเซิร์ฟเวอร์อัตโนมัติ สามารถกลับมาทำต่อได้ทุกเมื่อ
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {db.activeSessions.length} รายการ
          </span>
        </div>

        {db.activeSessions.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
            ยังไม่มีชุดข้อสอบที่พักค้างไว้
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {db.activeSessions.map((ses) => {
              const answered = ses.questionIds.filter(
                (id) =>
                  ses.attempts[id]?.selectedIndex !== null ||
                  Boolean(ses.attempts[id]?.textAnswer)
              ).length;
              return (
                <div
                  key={ses.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{ses.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">
                        ตอบแล้ว {answered}/{ses.totalQuestions} ข้อ
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        เวลาที่ใช้ {formatSeconds(ses.elapsedSec)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>บันทึกล่าสุด {formatDateTimeTh(ses.updatedAt)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onResumeSession(ses)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      ทำต่อ
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionToDelete(ses)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label="ลบชุดข้อสอบค้างไว้"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(sessionToDelete)}
        title="ยืนยันการลบชุดข้อสอบที่พักค้างไว้"
        description="ข้อมูลคำตอบและเวลาของชุดข้อสอบที่พักค้างไว้นี้จะถูกลบออกถาวรและไม่สามารถกู้คืนได้"
        details={
          sessionToDelete
            ? [
                `ชุดข้อสอบ: ${sessionToDelete.title}`,
                `จำนวนข้อทั้งหมด: ${sessionToDelete.totalQuestions} ข้อ`,
              ]
            : undefined
        }
        confirmLabel="ยืนยันลบชุดค้างไว้"
        danger
        onConfirm={() => {
          if (sessionToDelete) {
            onDeleteActiveSession(sessionToDelete.id);
          }
          setSessionToDelete(null);
        }}
        onCancel={() => setSessionToDelete(null)}
      />
    </div>
  );
};
