import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, GraduationCap, Loader2, Target } from 'lucide-react';
import {
  GradeLevel,
  GradePlanStatus,
  fetchAdminGradeOverview,
  fetchChildrenGradePlans,
  fetchGradePlan,
  saveAdminP6ExamDate,
  readPendingGrade,
  setMyGrade,
  thaiDateLabel,
} from '../lib/gradePlanClient';

const GRADE_OPTIONS: { key: GradeLevel; label: string; hint: string }[] = [
  { key: 'P4', label: 'ป.4', hint: 'ปูพื้นฐานล่วงหน้า' },
  { key: 'P5', label: 'ป.5', hint: 'เตรียมตัวก่อนปีสอบ' },
  { key: 'P6', label: 'ป.6', hint: 'ปีสอบเข้า ม.1' },
];

/** Grade picker buttons (registration + first-login modal). */
export const GradePicker: React.FC<{
  value: GradeLevel | null;
  onChange: (g: GradeLevel) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="เลือกระดับชั้น">
    {GRADE_OPTIONS.map((g) => (
      <button
        key={g.key}
        type="button"
        role="radio"
        aria-checked={value === g.key}
        disabled={disabled}
        onClick={() => onChange(g.key)}
        className={`min-h-[56px] rounded-xl border px-2 py-2 text-center ${
          value === g.key
            ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] ring-2 ring-sky-200'
            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
        }`}
      >
        <div className="text-base font-extrabold">{g.label}</div>
        <div className="text-[11px] text-slate-500">{g.hint}</div>
      </button>
    ))}
  </div>
);

/** Poll grade plan (students). Auto-applies pending registration grade. */
export function useGradePlan(enabled: boolean): {
  plan: GradePlanStatus | null;
  refresh: () => void;
  setPlan: (p: GradePlanStatus) => void;
} {
  const [plan, setPlan] = useState<GradePlanStatus | null>(null);
  const refresh = useCallback(() => {
    if (!enabled) return;
    fetchGradePlan()
      .then(async (p) => {
        if (p.needsGrade) {
          const pending = readPendingGrade();
          if (pending) {
            try {
              setPlan(await setMyGrade(pending));
              return;
            } catch {
              /* fall through to modal */
            }
          }
        }
        setPlan(p);
      })
      .catch(() => undefined);
  }, [enabled]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { plan, refresh, setPlan };
}

/** Blocking modal: existing students must pick a grade before continuing. */
export const GradeSelectModal: React.FC<{
  plan: GradePlanStatus | null;
  onDone: (p: GradePlanStatus) => void;
}> = ({ plan, onDone }) => {
  const [grade, setGrade] = useState<GradeLevel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!plan?.needsGrade) return null;
  const submit = async () => {
    if (!grade) {
      setError('กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6 ก่อน');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await setMyGrade(grade));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <GraduationCap className="h-8 w-8 text-[#0F4C81]" />
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">ตอนนี้อยู่ชั้นไหนครับ?</h2>
            <p className="text-sm text-slate-600">
              เลือกระดับชั้นเพื่อคำนวณวันนับถอยหลังสอบเข้า ม.1 และแผนฝึกประจำวันให้ตรงชั้น
            </p>
          </div>
        </div>
        <div className="mt-4">
          <GradePicker value={grade} onChange={setGrade} disabled={busy} />
        </div>
        {error && <p className="mt-3 text-sm font-semibold text-rose-600">{error}</p>}
        <button
          type="button"
          disabled={busy || !grade}
          onClick={() => void submit()}
          className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-3 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          ยืนยันระดับชั้นและเริ่มใช้งาน
        </button>
        <p className="mt-2 text-center text-[11px] text-slate-500">
          ระบบจะเลื่อนชั้นให้อัตโนมัติทุกวันที่ 1 พฤษภาคม หากเลือกผิดติดต่อแอดมินเพื่อแก้ไข
        </p>
      </div>
    </div>
  );
};

/** Prominent countdown + today's plan card (student dashboard). */
export const GradeCountdownCard: React.FC<{ plan: GradePlanStatus | null }> = ({ plan }) => {
  if (!plan || plan.needsGrade || plan.exempt) return null;
  if (plan.graduated) {
    return (
      <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <span className="font-bold">จบ ป.6 แล้ว 🎓</span> ขอให้สนุกกับชีวิต ม.1 นะครับ
      </div>
    );
  }
  const days = plan.daysRemaining;
  const urgent = plan.grade === 'P6' && days !== null && days <= 90 && days >= 0;
  return (
    <div
      className={`mb-4 rounded-2xl border px-4 py-4 ${
        urgent ? 'border-amber-300 bg-amber-50' : 'border-sky-200 bg-sky-50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CalendarClock className={`h-9 w-9 ${urgent ? 'text-amber-600' : 'text-[#0F4C81]'}`} />
          <div>
            <div className="text-sm font-bold text-slate-900">
              นับถอยหลังสอบเข้า ม.1 · ตอนนี้อยู่ {plan.gradeLabel}
            </div>
            <div className="text-xs text-slate-600">
              วันสอบ {thaiDateLabel(plan.examDate)} · {plan.phaseLabel}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className={`text-3xl font-extrabold ${urgent ? 'text-amber-700' : 'text-[#0F4C81]'}`}>
            {days !== null && days >= 0 ? days : 0}
          </div>
          <div className="text-[11px] font-semibold text-slate-600">วันสุดท้ายที่เหลือ</div>
        </div>
      </div>
      {plan.tasks.length > 0 && (
        <div className="mt-3 rounded-xl bg-white/70 px-3 py-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Target className="h-3.5 w-3.5" /> แผนวันนี้
          </div>
          <ul className="mt-1 space-y-1 text-sm text-slate-700">
            {plan.tasks.map((t) => (
              <li key={t.key} className="flex flex-wrap justify-between gap-2">
                <span>{t.label}</span>
                <span className="text-xs font-semibold text-slate-500">{t.target}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

/** Parent dashboard: each linked child's countdown + plan. */
export const ParentGradeCountdownPanel: React.FC = () => {
  const [children, setChildren] = useState<(GradePlanStatus & { studentId: string })[] | null>(
    null
  );
  useEffect(() => {
    fetchChildrenGradePlans()
      .then(setChildren)
      .catch(() => setChildren([]));
  }, []);
  if (!children || children.length === 0) return null;
  return (
    <div className="space-y-3">
      {children.map((c) => (
        <div key={c.studentId}>
          {c.needsGrade ? (
            <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              ลูกยังไม่ได้เลือกระดับชั้น (ป.4/ป.5/ป.6) ในระบบ กรุณาให้ลูกเข้าสู่ระบบและเลือกก่อน
            </div>
          ) : (
            <GradeCountdownCard plan={c} />
          )}
        </div>
      ))}
    </div>
  );
};

/** Admin Center: P6 exam date + student counts by grade. */
export const AdminGradePlanSettings: React.FC = () => {
  const [date, setDate] = useState('');
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetchAdminGradeOverview()
      .then((o) => {
        setDate(o.p6ExamDate);
        setCounts(o.counts);
      })
      .catch(() => undefined);
  }, []);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const saved = await saveAdminP6ExamDate(date);
      setMsg(`บันทึกวันสอบ ป.6 เป็น ${thaiDateLabel(saved.p6ExamDate)} แล้ว (ป.5/ป.4 บวก 1/2 ปีอัตโนมัติ)`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">
        นับถอยหลังสอบเข้า ม.1 / ระดับชั้นนักเรียน
      </h2>
      <p className="mt-1 text-xs text-slate-600">
        วันสอบของ ป.6 รุ่นปัจจุบัน (ป.5 = +1 ปี ป.4 = +2 ปี) ระบบเลื่อนชั้นอัตโนมัติทุก 1 พฤษภาคม
        นักเรียนที่ยังไม่เลือกระดับชั้นจะเริ่มเกม/ข้อสอบไม่ได้จนกว่าจะเลือก
      </p>
      {counts && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {(['P4', 'P5', 'P6', 'graduated'] as const).map((k) => (
            <span key={k} className="rounded-lg bg-sky-50 px-3 py-1.5 font-semibold text-[#0F4C81]">
              {k === 'graduated' ? 'จบ ป.6' : k.replace('P', 'ป.')} : {counts[k] ?? 0} คน
            </span>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-slate-700">
          วันสอบเข้า ม.1 (ป.6)
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="mt-1 block min-h-[42px] rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </label>
        <button
          type="button"
          disabled={busy || !date}
          onClick={() => void save()}
          className="min-h-[42px] rounded-lg bg-[#0F4C81] px-5 py-2 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
        >
          บันทึกวันสอบ
        </button>
      </div>
      {msg && <p className="mt-2 text-sm font-semibold text-slate-700">{msg}</p>}
    </div>
  );
};
