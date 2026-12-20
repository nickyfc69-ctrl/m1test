import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Target,
  ChevronDown,
  ChevronUp,
  ClipboardList,
} from 'lucide-react';
import {
  EXAM_DAY_CHECKLIST_2570,
  OFFICIAL_EXAM_ROUNDS_2570,
  ONET_P6_TIMETABLE_2570,
} from '../data/examCalendar2570';
import { getBangkokDateKey } from '../lib/dateUtils';

interface OfficialExamCalendar2570CardProps {
  /** Currently selected target exam date in YYYY-MM-DD (if shown inside Study Planner) */
  currentTargetExamDate?: string;
  /** Optional 1-click callback to apply an official exam date directly to the 90-Day Study Planner */
  onSelectExamDate?: (isoDate: string, label: string) => void;
  /** Start with O-NET timetable & checklist collapsed (useful in Target Schools view) */
  defaultCollapsedDetails?: boolean;
}

const CHECKLIST_STORAGE_KEY = 'smartm1_exam_day_checklist_2570_v1';

function loadCheckedIds(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveCheckedIds(map: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function diffDaysFromTodayBangkok(targetIso: string, todayIso: string): number {
  const t1 = Date.parse(`${todayIso}T00:00:00Z`);
  const t2 = Date.parse(`${targetIso}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.round((t2 - t1) / 86_400_000);
}

const ACCENT_BORDER: Record<'sky' | 'indigo' | 'emerald' | 'amber', string> = {
  sky: 'border-sky-200 bg-sky-50/40',
  indigo: 'border-indigo-200 bg-indigo-50/40',
  emerald: 'border-emerald-200 bg-emerald-50/40',
  amber: 'border-amber-200 bg-amber-50/40',
};

const ACCENT_TAG: Record<'sky' | 'indigo' | 'emerald' | 'amber', string> = {
  sky: 'bg-sky-100 text-sky-900',
  indigo: 'bg-indigo-100 text-indigo-900',
  emerald: 'bg-emerald-100 text-emerald-900',
  amber: 'bg-amber-100 text-amber-900',
};

export const OfficialExamCalendar2570Card: React.FC<OfficialExamCalendar2570CardProps> = ({
  currentTargetExamDate,
  onSelectExamDate,
  defaultCollapsedDetails = false,
}) => {
  const todayIso = useMemo(() => getBangkokDateKey(), []);
  const [showOnetDetails, setShowOnetDetails] = useState(!defaultCollapsedDetails);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => loadCheckedIds());

  const toggleChecklist = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCheckedIds(next);
      return next;
    });
  };

  const checkedCount = EXAM_DAY_CHECKLIST_2570.filter((item) => checkedMap[item.id]).length;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#0F4C81]" />
            <h2 className="text-base font-bold text-slate-900">
              ปฏิทินสอบ O-NET ป.6 และสอบเข้า ม.1 ปีการศึกษา 2570 (สพฐ. / สทศ.)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            ปฏิทินกลางรอบห้องเรียนพิเศษ ห้องเรียนทั่วไป โรงเรียนวัตถุประสงค์พิเศษ และ O-NET ป.6 (ปีการศึกษา 2569)
            {onSelectExamDate && ' — กดตั้งเป็นวันสอบเป้าหมายเพื่อนับถอยหลังและคำนวณแผนติวอัตโนมัติได้ทันที'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowOnetDetails((v) => !v)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
        >
          <ClipboardList className="h-3.5 w-3.5 text-[#0F4C81]" />
          {showOnetDetails ? 'ซ่อนตารางสอบ O-NET & เช็กลิสต์' : 'ดูตารางสอบ O-NET & เช็กลิสต์'}
          {showOnetDetails ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* 4 Official Exam Round Cards */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {OFFICIAL_EXAM_ROUNDS_2570.map((round) => {
          const daysLeft = diffDaysFromTodayBangkok(round.examDateIso, todayIso);
          const isSelectedTarget = currentTargetExamDate === round.examDateIso;

          return (
            <div
              key={round.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                isSelectedTarget
                  ? 'border-[#0F4C81] bg-sky-50/50 ring-1 ring-[#0F4C81]/20'
                  : ACCENT_BORDER[round.accentTone]
              }`}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900">{round.titleTh}</div>
                    <div className="text-[11px] text-slate-600">{round.subtitleTh}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      daysLeft > 0
                        ? ACCENT_TAG[round.accentTone]
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {daysLeft > 0 ? `อีก ${daysLeft} วัน` : daysLeft === 0 ? 'วันสอบวันนี้!' : 'ผ่านไปแล้ว'}
                  </span>
                </div>

                <div className="rounded-lg border border-white/80 bg-white px-3 py-2 text-xs space-y-1">
                  {round.milestones.map((m, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">{m.labelTh}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {m.dateTh}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {onSelectExamDate && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[11px] text-slate-500">
                    วันสอบ: {round.examDateDisplayTh}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectExamDate(round.examDateIso, round.titleTh)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelectedTarget
                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                    }`}
                  >
                    {isSelectedTarget ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        ตั้งเป็นเป้าหมายแล้ว
                      </>
                    ) : (
                      <>
                        <Target className="h-3.5 w-3.5" />
                        ตั้งเป็นวันสอบเป้าหมาย
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Expandable O-NET Timetable & Exam-Day Rules Checklist */}
      {showOnetDetails && (
        <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-2">
          {/* O-NET P.6 Timetable */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Clock className="h-4 w-4 text-[#0F4C81]" />
                ตารางสอบ O-NET ป.6 (เสาร์ที่ 30 มกราคม 2570)
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#0F4C81]">Paper Pencil</span>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">รายวิชา</th>
                    <th className="px-3 py-2">รูปแบบ</th>
                    <th className="px-3 py-2 text-right">เวลาสอบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ONET_P6_TIMETABLE_2570.map((slot) => (
                    <tr key={slot.subjectTh}>
                      <td className="px-3 py-2 font-semibold text-slate-900">{slot.subjectTh}</td>
                      <td className="px-3 py-2 text-slate-600">{slot.formatTh}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {slot.timeRangeTh}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>
                ประกาศเลขที่นั่งสอบ: <strong className="text-slate-900">8 ม.ค. 2570</strong>
              </span>
              <span>
                ประกาศผล O-NET: <strong className="text-slate-900">11 มี.ค. 2570</strong>
              </span>
            </div>
          </div>

          {/* Exam-Day Readiness Checklist & Warnings */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                เช็กลิสต์เตรียมตัว &amp; กฎเหล็กวันสอบจริง
              </div>
              <span className="font-mono text-[11px] font-semibold text-amber-900 tabular-nums">
                พร้อมแล้ว {checkedCount}/{EXAM_DAY_CHECKLIST_2570.length}
              </span>
            </div>

            <ul className="space-y-2">
              {EXAM_DAY_CHECKLIST_2570.map((item) => {
                const checked = Boolean(checkedMap[item.id]);
                return (
                  <li key={item.id}>
                    <label
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                        checked
                          ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 line-through'
                          : item.critical
                            ? 'border-amber-200 bg-white text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChecklist(item.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#0F4C81]"
                      />
                      <span>{item.textTh}</span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <p className="text-[11px] text-slate-600">
              หมายเหตุ: โปรดตรวจสอบประกาศแก้ไขล่าสุดจาก สทศ. และประกาศรับสมัครฉบับจริงของโรงเรียนเป้าหมายอีกครั้ง
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
