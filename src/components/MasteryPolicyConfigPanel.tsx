import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import {
  MasteryPolicyConfig,
  MasteryPolicyEditableFields,
  MasteryPolicyPreviewResult,
  MasteryPolicyStateResponse,
} from '../types/exam';
import {
  DEFAULT_MASTERY_POLICY,
  MASTERY_POLICY_BOUNDS,
  setActiveMasteryPolicy,
  validateMasteryPolicyInput,
} from '../lib/masteryEngine';
import {
  fetchAdminMasteryPolicyState,
  previewAdminMasteryPolicy,
  resetAdminMasteryPolicy,
  saveAdminMasteryPolicy,
} from '../lib/secureExamClient';
import { formatDateTimeTh } from '../lib/storageEngine';

interface MasteryPolicyConfigPanelProps {
  onPolicyApplied?: (policy: MasteryPolicyConfig) => void;
}

const EDITABLE_FIELD_ORDER: Array<{
  field: keyof MasteryPolicyEditableFields;
  group: 'evidence' | 'thresholds';
  helpTh: string;
}> = [
  {
    field: 'minUniqueQuestions',
    group: 'evidence',
    helpTh: 'จำนวนข้อไม่ซ้ำขั้นต่ำในบทเรียนก่อนประเมินระดับ (กันการเลื่อนขั้นจากถูกไม่กี่ข้อ)',
  },
  {
    field: 'minSessions',
    group: 'evidence',
    helpTh: 'จำนวนรอบสอบ/ฝึกที่แตกต่างกันขั้นต่ำ (ต้องยืนยันข้ามหลายรอบ)',
  },
  {
    field: 'minRecentCoverageDays',
    group: 'evidence',
    helpTh: 'กรอบเวลานับหลักฐานล่าสุด (วัน) สำหรับการเลื่อนสู่ระดับยืนยันแล้ว',
  },
  {
    field: 'minIndependentAccuracyPct',
    group: 'thresholds',
    helpTh: 'ความแม่นยำจากการทำเองโดยไม่ใช้คำใบ้ขั้นต่ำสำหรับระดับเข้าใจดี (Proficient)',
  },
  {
    field: 'demoteMasteredAccuracyPct',
    group: 'thresholds',
    helpTh: 'เพดานล่างสำหรับคงระดับยืนยันแล้ว (Hysteresis Floor — ต้องต่ำกว่าเกณฑ์เลื่อนขั้นอย่างน้อย 5%)',
  },
  {
    field: 'promoteMasteredAccuracyPct',
    group: 'thresholds',
    helpTh: 'ความแม่นยำจากการทำเองขั้นต่ำในการเลื่อนขึ้นระดับเข้าใจยืนยันแล้ว (Mastered)',
  },
];

function policyToDraftStrings(policy: MasteryPolicyConfig): Record<keyof MasteryPolicyEditableFields, string> {
  return {
    minUniqueQuestions: String(policy.minUniqueQuestions),
    minSessions: String(policy.minSessions),
    minIndependentAccuracyPct: String(policy.minIndependentAccuracyPct),
    demoteMasteredAccuracyPct: String(policy.demoteMasteredAccuracyPct),
    promoteMasteredAccuracyPct: String(policy.promoteMasteredAccuracyPct),
    minRecentCoverageDays: String(policy.minRecentCoverageDays),
  };
}

export const MasteryPolicyConfigPanel: React.FC<MasteryPolicyConfigPanelProps> = ({
  onPolicyApplied,
}) => {
  const [state, setState] = useState<MasteryPolicyStateResponse | null>(null);
  const [draft, setDraft] = useState<Record<keyof MasteryPolicyEditableFields, string>>(() =>
    policyToDraftStrings(DEFAULT_MASTERY_POLICY)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Preview & Confirm Modal state
  const [previewModalMode, setPreviewModalMode] = useState<'update' | 'reset_default' | null>(null);
  const [previewData, setPreviewData] = useState<MasteryPolicyPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminMasteryPolicyState(30);
      setState(res);
      setDraft(policyToDraftStrings(res.activePolicy));
      setActiveMasteryPolicy(res.activePolicy);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดนโยบาย Mastery ได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Client-side validation using the exact same validator as server (single source of truth)
  const clientValidation = useMemo(() => {
    const parsed: Record<string, unknown> = {};
    for (const item of EDITABLE_FIELD_ORDER) {
      const raw = draft[item.field].trim();
      parsed[item.field] = raw === '' ? '' : Number(raw);
    }
    return validateMasteryPolicyInput(parsed);
  }, [draft]);

  const activePolicy = state?.activePolicy ?? DEFAULT_MASTERY_POLICY;

  const hasUnsavedDiff = useMemo(() => {
    if (!clientValidation.valid || !clientValidation.normalized) return true;
    const n = clientValidation.normalized;
    return (
      n.minUniqueQuestions !== activePolicy.minUniqueQuestions ||
      n.minSessions !== activePolicy.minSessions ||
      n.minIndependentAccuracyPct !== activePolicy.minIndependentAccuracyPct ||
      n.demoteMasteredAccuracyPct !== activePolicy.demoteMasteredAccuracyPct ||
      n.promoteMasteredAccuracyPct !== activePolicy.promoteMasteredAccuracyPct ||
      n.minRecentCoverageDays !== activePolicy.minRecentCoverageDays
    );
  }, [clientValidation, activePolicy]);

  const handleOpenPreview = async (mode: 'update' | 'reset_default') => {
    setError(null);
    setNotice(null);
    setModalError(null);
    setConfirmReason('');
    setConfirmed(false);
    setPreviewData(null);

    if (mode === 'update' && (!clientValidation.valid || !clientValidation.normalized)) {
      setError(clientValidation.errors[0]?.message || 'กรุณาตรวจสอบค่าที่กรอกให้ถูกต้องก่อนดูตัวอย่าง');
      return;
    }

    const candidate: MasteryPolicyEditableFields =
      mode === 'reset_default'
        ? {
            minUniqueQuestions: DEFAULT_MASTERY_POLICY.minUniqueQuestions,
            minSessions: DEFAULT_MASTERY_POLICY.minSessions,
            minIndependentAccuracyPct: DEFAULT_MASTERY_POLICY.minIndependentAccuracyPct,
            demoteMasteredAccuracyPct: DEFAULT_MASTERY_POLICY.demoteMasteredAccuracyPct,
            promoteMasteredAccuracyPct: DEFAULT_MASTERY_POLICY.promoteMasteredAccuracyPct,
            minRecentCoverageDays: DEFAULT_MASTERY_POLICY.minRecentCoverageDays,
          }
        : clientValidation.normalized!;

    setPreviewModalMode(mode);
    setPreviewLoading(true);
    try {
      const res = await previewAdminMasteryPolicy(candidate);
      setPreviewData(res.preview);
      if (!res.preview.valid) {
        setModalError(res.preview.errors[0]?.message || 'ค่าไม่ผ่านการตรวจสอบฝั่งเซิร์ฟเวอร์');
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'ไม่สามารถโหลดตัวอย่างการเปลี่ยนแปลงได้');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCloseModal = () => {
    setPreviewModalMode(null);
    setPreviewData(null);
    setConfirmReason('');
    setConfirmed(false);
    setModalError(null);
  };

  const handleConfirmSave = async () => {
    if (!previewModalMode || !previewData || !previewData.valid || !previewData.hasChanges) return;
    if (confirmReason.trim().length < 5) {
      setModalError('กรุณาระบุเหตุผลการปรับนโยบายอย่างน้อย 5 ตัวอักษร');
      return;
    }
    if (!confirmed) {
      setModalError('กรุณาติ๊กยืนยันก่อนบันทึกนโยบายเวอร์ชันใหม่');
      return;
    }

    setSaving(true);
    setModalError(null);
    try {
      const result =
        previewModalMode === 'reset_default'
          ? await resetAdminMasteryPolicy({
              reason: confirmReason.trim(),
              confirmed: true,
            })
          : await saveAdminMasteryPolicy({
              policy: {
                minUniqueQuestions: previewData.proposedPolicy!.minUniqueQuestions,
                minSessions: previewData.proposedPolicy!.minSessions,
                minIndependentAccuracyPct: previewData.proposedPolicy!.minIndependentAccuracyPct,
                demoteMasteredAccuracyPct: previewData.proposedPolicy!.demoteMasteredAccuracyPct,
                promoteMasteredAccuracyPct: previewData.proposedPolicy!.promoteMasteredAccuracyPct,
                minRecentCoverageDays: previewData.proposedPolicy!.minRecentCoverageDays,
              },
              reason: confirmReason.trim(),
              confirmed: true,
            });

      setActiveMasteryPolicy(result.activePolicy);
      onPolicyApplied?.(result.activePolicy);
      setNotice(
        `${
          result.action === 'reset_default'
            ? 'คืนค่าเกณฑ์ Mastery เป็นค่าเริ่มต้นสำเร็จ'
            : 'บันทึกนโยบาย Mastery เวอร์ชันใหม่สำเร็จ'
        } (Version: ${result.version} · Audit ID: ${result.auditId})`
      );
      handleCloseModal();
      await loadState();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกนโยบาย Mastery ได้');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[#0F4C81]">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  ตั้งค่านโยบาย P3 Mastery &amp; Hysteresis (Versioned)
                </h2>
                <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0F4C81]">
                  {activePolicy.version}
                </span>
                {state?.isDefault && (
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    ค่าเริ่มต้นระบบ
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                ใช้ร่วมกับ Mastery Engine เดิม (ไม่สร้างสูตรซ้ำ) · เกณฑ์วางแผนการฝึกของผลิตภัณฑ์ ไม่ใช่มาตรฐานรับรอง และ
                <strong>ไม่เปลี่ยนแปลงคะแนนสอบเดิมของนักเรียนย้อนหลังโดยอัตโนมัติ</strong>
              </p>
              {state?.lastUpdatedAt && (
                <p className="mt-1 text-[11px] text-slate-500">
                  แก้ไขล่าสุด: {formatDateTimeTh(state.lastUpdatedAt)} โดย{' '}
                  <span className="font-mono">{state.lastUpdatedBy}</span> ({state.lastUpdatedRole})
                  {state.lastReason ? ` · เหตุผล: ${state.lastReason}` : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadState()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Threshold Ordering & Policy Form */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {EDITABLE_FIELD_ORDER.map((item) => {
            const meta = MASTERY_POLICY_BOUNDS[item.field];
            const fieldErr = clientValidation.errors.find((e) => e.field === item.field);
            return (
              <div
                key={item.field}
                className={`rounded-xl border p-4 ${
                  fieldErr ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`mp-${item.field}`}
                    className="text-xs font-semibold text-slate-800"
                  >
                    {meta.labelTh}
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    ค่าเริ่มต้น: {DEFAULT_MASTERY_POLICY[item.field]} {meta.unitTh}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{item.helpTh}</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    id={`mp-${item.field}`}
                    type="number"
                    inputMode="numeric"
                    min={meta.min}
                    max={meta.max}
                    step={1}
                    value={draft[item.field]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        [item.field]: e.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-semibold text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                  />
                  <span className="shrink-0 text-xs font-medium text-slate-600">
                    {meta.unitTh}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  ช่วงที่อนุญาต: {meta.min}–{meta.max} {meta.unitTh}
                </div>
                {fieldErr && (
                  <div className="mt-1.5 text-[11px] font-medium text-red-700">
                    {fieldErr.message}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Threshold Order / Hysteresis Warnings */}
        {clientValidation.errors.some((e) => e.field === 'thresholdOrder') && (
          <div className="mt-4 space-y-1 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              ลำดับเกณฑ์ไม่ถูกต้อง (Threshold Order / Hysteresis Error)
            </div>
            {clientValidation.errors
              .filter((e) => e.field === 'thresholdOrder')
              .map((errItem) => (
                <div key={errItem.code}>• {errItem.message}</div>
              ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasUnsavedDiff}
              onClick={() => setDraft(policyToDraftStrings(activePolicy))}
              className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ยกเลิกค่าที่แก้ค้างไว้
            </button>
            <button
              type="button"
              disabled={state?.isDefault}
              onClick={() => void handleOpenPreview('reset_default')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
              คืนค่าเริ่มต้น (Preview)
            </button>
          </div>

          <button
            type="button"
            disabled={!clientValidation.valid || !hasUnsavedDiff}
            onClick={() => void handleOpenPreview('update')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
          >
            <Eye className="h-4 w-4" />
            ดูตัวอย่างก่อนบันทึก (Preview)
          </button>
        </div>
      </div>

      {/* Immutable Policy Version History & Audit Trail */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#0F4C81]" />
          <h3 className="text-sm font-bold text-slate-900">
            ประวัตินโยบายและ Audit Trail ({state?.history.length ?? 0} เวอร์ชันที่บันทึกไว้)
          </h3>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          บันทึกทุกการเปลี่ยนแปลงแบบ append-only (Policy Version, ผู้แก้ไข, วันเวลา, เหตุผล และค่าก่อน→หลัง)
        </p>

        {!state || state.history.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
            กำลังใช้งานนโยบายค่าเริ่มต้นระบบ ({DEFAULT_MASTERY_POLICY.version}) — ยังไม่มีการแก้ไขจากผู้ดูแลระบบ
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Policy Version</th>
                  <th className="px-3 py-2.5">วันเวลา</th>
                  <th className="px-3 py-2.5">ผู้แก้ไข</th>
                  <th className="px-3 py-2.5">เหตุผล</th>
                  <th className="px-3 py-2.5">ค่าก่อน → หลัง</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.history.map((rec) => (
                  <tr key={rec.auditId}>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-mono font-semibold text-[#0F4C81]">{rec.version}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {rec.action === 'reset_default' ? 'คืนค่าเริ่มต้น' : 'ปรับเกณฑ์'} ·{' '}
                        <span className="font-mono">{rec.auditId}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top whitespace-nowrap text-slate-600">
                      {formatDateTimeTh(rec.timestamp)}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-mono text-[11px] text-slate-800">{rec.actorUserId}</div>
                      <div className="text-[10px] text-slate-500">{rec.actorRole}</div>
                    </td>
                    <td className="px-3 py-2.5 align-top text-slate-700">{rec.reason}</td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="space-y-0.5">
                        {rec.changes.map((c) => (
                          <div key={c.field} className="text-[11px] text-slate-700">
                            <span className="font-medium">{c.labelTh}:</span>{' '}
                            <span className="font-mono text-slate-500">
                              {c.before}
                              {c.unitTh}
                            </span>{' '}
                            →{' '}
                            <span className="font-mono font-semibold text-emerald-700">
                              {c.after}
                              {c.unitTh}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview & Confirm Modal */}
      {previewModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {previewModalMode === 'reset_default'
                    ? 'ยืนยันคืนค่านโยบาย Mastery เป็นค่าเริ่มต้น (Preview)'
                    : 'ตรวจสอบตัวอย่างนโยบาย Mastery ก่อนบันทึก (Preview)'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  โหมด Preview ไม่แก้ไขข้อมูลจริงจนกว่าจะระบุเหตุผลและกดยืนยัน
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modalError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {previewLoading && (
              <div className="py-10 text-center text-sm text-slate-500">
                กำลังตรวจสอบค่าและจำลอง Policy Version ฝั่งเซิร์ฟเวอร์...
              </div>
            )}

            {!previewLoading && previewData && (
              <div className="mt-4 space-y-4">
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      เวอร์ชันปัจจุบัน:{' '}
                      <strong className="font-mono">{previewData.currentPolicy.version}</strong>
                    </span>
                    {previewData.nextVersion && (
                      <span>
                        เวอร์ชันใหม่:{' '}
                        <strong className="font-mono text-[#0F4C81]">
                          {previewData.nextVersion}
                        </strong>
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-600">{previewData.noticeTh}</p>
                </div>

                {previewData.changes.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] text-slate-600">
                        <tr>
                          <th className="px-3 py-2">พารามิเตอร์</th>
                          <th className="px-3 py-2 text-right">ค่าเดิม</th>
                          <th className="px-3 py-2 text-right">ค่าใหม่</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {previewData.changes.map((ch) => (
                          <tr key={ch.field}>
                            <td className="px-3 py-2 font-medium text-slate-800">{ch.labelTh}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-500 tabular-nums">
                              {ch.before} {ch.unitTh}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                              {ch.after} {ch.unitTh}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                    ไม่มีค่าที่เปลี่ยนแปลงจากนโยบายปัจจุบัน
                  </div>
                )}

                {previewData.valid && previewData.hasChanges && (
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        เหตุผลการปรับเกณฑ์ (บังคับระบุอย่างน้อย 5 ตัวอักษรเพื่อบันทึก Audit Trail)
                      </label>
                      <textarea
                        rows={2}
                        value={confirmReason}
                        onChange={(e) => setConfirmReason(e.target.value)}
                        placeholder="เช่น ปรับเกณฑ์ข้อใหม่ขั้นต่ำเป็น 4 ข้อเพื่อให้หลักฐานแม่นยำขึ้นก่อนเปิดภาคเรียน..."
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                      />
                    </div>

                    <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(e) => setConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                      />
                      <span>
                        ยืนยันการบันทึกนโยบายเวอร์ชัน{' '}
                        <strong className="font-mono">{previewData.nextVersion}</strong>{' '}
                        โดยรักษาประวัตินโยบายเดิมและไม่แก้ผลสอบย้อนหลังของนักเรียน
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="min-h-[42px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    ยกเลิก (ไม่เปลี่ยนแปลงข้อมูล)
                  </button>
                  {previewData.valid && previewData.hasChanges && (
                    <button
                      type="button"
                      disabled={saving || !confirmed || confirmReason.trim().length < 5}
                      onClick={() => void handleConfirmSave()}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {saving ? 'กำลังบันทึก...' : 'ยืนยันและบันทึกเวอร์ชันใหม่'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
