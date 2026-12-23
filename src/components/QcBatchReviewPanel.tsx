import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  downloadQcCsv, fetchQcBatch, fetchQcGuidedSample, fetchQcStats, qcApproveRest, qcBatchReview,
} from '../lib/adminOverviewClient';

const SUBJECT_LABELS: Record<string, string> = {
  math: 'คณิตศาสตร์', science: 'วิทยาศาสตร์', english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย', social: 'สังคมศึกษา', aptitude: 'ความถนัด',
};
const CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง'];
const card = 'rounded-xl border border-slate-200 bg-white p-4';
const btn = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const primary = 'min-h-[38px] rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50';
const approveBtn = 'min-h-[38px] rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50';
const rejectBtn = 'min-h-[38px] rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50';
const input = 'min-h-[38px] rounded-lg border border-slate-300 px-2 py-1.5 text-sm';

type Decision = 'approve' | 'reject';

export const QcBatchReviewPanel: React.FC = () => {
  const [stats, setStats] = useState<any>(null);
  const [reviewer, setReviewer] = useState<{ id: string; name: string }>({ id: '', name: '' });
  const [subject, setSubject] = useState('math');
  const [size, setSize] = useState(20);
  const [mode, setMode] = useState<'random' | 'sequential'>('random');
  const [aiQcFilter, setAiQcFilter] = useState('');
  const [questions, setQuestions] = useState<any[]>([]);
  const [batchSubject, setBatchSubject] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [attestation, setAttestation] = useState(false);
  const [reviewedSampleIds, setReviewedSampleIds] = useState<string[]>([]);
  const [guidedMode, setGuidedMode] = useState(false);
  const [guidedAttestation, setGuidedAttestation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    const d = await fetchQcStats();
    setStats(d.stats);
    setReviewer(d.reviewer ?? { id: '', name: '' });
  }, []);

  useEffect(() => {
    loadStats().catch((e) => setErr(e instanceof Error ? e.message : 'โหลดสถิติ QC ไม่สำเร็จ'));
  }, [loadStats]);

  const loadBatch = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const d = await fetchQcBatch({ subject, size: String(size), mode, ...(aiQcFilter ? { aiQc: aiQcFilter } : {}) });
      setQuestions(d.questions ?? []);
      setGuidedMode(false);
      setBatchSubject(subject);
      setDecisions({});
      setNotes({});
      setAttestation(false);
      if (!d.questions?.length) setMsg('วิชานี้ไม่มีข้อ REVIEW_REQUIRED เหลือแล้ว');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'โหลดชุดข้อสอบไม่สำเร็จ');
    } finally { setBusy(false); }
  };

  const loadGuided = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const d = await fetchQcGuidedSample();
      setQuestions(d.questions ?? []);
      setGuidedMode(true);
      setBatchSubject(null);
      setDecisions({});
      setNotes({});
      setAttestation(false);
      await loadStats();
      if (!d.questions?.length) {
        setMsg('ตรวจตัวอย่างครบทุกวิชาแล้ว — กดอนุมัติที่เหลือรายวิชาในตารางด้านบนได้เลย');
      } else {
        setMsg(`ชุดตัวอย่างที่ยังรอตรวจ ${d.questions.length} ข้อ (วิชาละ 10 ข้อ ไม่รวมข้อ AI น่าสงสัย)`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'โหลดชุดตัวอย่างไม่สำเร็จ');
    } finally { setBusy(false); }
  };

  const decidedIds = useMemo(
    () => questions.filter((q) => decisions[q.id]).map((q) => q.id),
    [questions, decisions]
  );
  const approveIds = decidedIds.filter((id) => decisions[id] === 'approve');
  const rejectIds = decidedIds.filter((id) => decisions[id] === 'reject');
  const undecided = questions.filter((q) => !decisions[q.id]);

  const setAllRemaining = (decision: Decision) => {
    setDecisions((prev) => {
      const next = { ...prev };
      for (const q of questions) if (!next[q.id]) next[q.id] = decision;
      return next;
    });
  };

  const submitDecisions = async () => {
    if (!decidedIds.length) return;
    if (!attestation) { setErr('กรุณาติ๊กยืนยันว่าตรวจทานด้วยตนเองก่อนบันทึกผล'); return; }
    const ok = window.confirm(
      `ยืนยันบันทึกผล Human QC ชุดนี้?\nอนุมัติ ${approveIds.length} ข้อ · ปฏิเสธ ${rejectIds.length} ข้อ\n` +
      `ผู้ตรวจ: ${reviewer.name || reviewer.id}`
    );
    if (!ok) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      let changed = 0;
      let skipped = 0;
      const noteMap = Object.fromEntries(
        decidedIds.filter((id) => notes[id]?.trim()).map((id) => [id, notes[id].trim()])
      );
      if (approveIds.length) {
        const r = await qcBatchReview({
          action: 'approve', ids: approveIds, attestation: true,
          subject: batchSubject ?? undefined, notes: noteMap,
          mode: guidedMode ? 'guided_sample' : 'batch',
        });
        changed += r.changed; skipped += r.skipped;
        setReviewedSampleIds((prev) => [...new Set([...prev, ...approveIds])]);
      }
      if (rejectIds.length) {
        const r = await qcBatchReview({
          action: 'reject', ids: rejectIds, attestation: true,
          subject: batchSubject ?? undefined, notes: noteMap,
          mode: guidedMode ? 'guided_sample' : 'batch',
        });
        changed += r.changed; skipped += r.skipped;
      }
      setDecisions({});
      setAttestation(false);
      if (guidedMode) {
        // Reload tops up rejected sample questions until 10/subject approved.
        const d = await fetchQcGuidedSample();
        setQuestions(d.questions ?? []);
        setMsg(
          `บันทึกผลตัวอย่างแล้ว ${changed} ข้อ${skipped ? ` · ข้าม ${skipped} ข้อ` : ''}` +
          (d.questions?.length
            ? ` · ตัวอย่างที่ยังรอตรวจ ${d.questions.length} ข้อ`
            : ' · ตัวอย่างครบทุกวิชาแล้ว กดอนุมัติที่เหลือรายวิชาในตารางด้านบนได้เลย')
        );
      } else {
        setMsg(`บันทึกผลแล้ว ${changed} ข้อ${skipped ? ` · ข้าม ${skipped} ข้อ (ถูกตรวจไปก่อนแล้ว)` : ''}`);
        setQuestions((prev) => prev.filter((q) => !decisions[q.id]));
      }
      await loadStats();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'บันทึกผลไม่สำเร็จ');
    } finally { setBusy(false); }
  };

  const approveRest = async (subjectKey?: string, sampleIds?: string[]) => {
    const target = subjectKey ?? batchSubject;
    if (!target) return;
    if (!attestation && !guidedAttestation) {
      setErr('กรุณาติ๊กยืนยันว่าตรวจทานด้วยตนเองก่อนอนุมัติส่วนที่เหลือ');
      return;
    }
    setBusy(true); setErr(null); setMsg(null);
    try {
      // Refresh first so the confirm dialog shows exact current counts.
      const fresh = await fetchQcStats();
      setStats(fresh.stats);
      const row = fresh.stats?.bySubject?.[target] ?? {};
      const willApprove = row.willApprove ?? row.remaining ?? 0;
      const suspect = row.suspectRemaining ?? 0;
      if (!willApprove) {
        setMsg(`วิชา${SUBJECT_LABELS[target]}ไม่มีข้อที่อนุมัติเป็นชุดเหลือแล้ว` +
          (suspect ? ` (เหลือข้อ AI น่าสงสัย ${suspect} ข้อ รอตัดสินรายข้อ)` : ''));
        return;
      }
      const ok = window.confirm(
        `อนุมัติข้อที่เหลือของวิชา${SUBJECT_LABELS[target]} จำนวน ${willApprove.toLocaleString()} ข้อ?\n` +
        `ตัดข้อ AI น่าสงสัยออก ${suspect.toLocaleString()} ข้อ (ยังค้าง REVIEW_REQUIRED รอตัดสินรายข้อ ไม่ถูกอนุมัติ)\n` +
        `ตัวอย่างที่ตรวจอนุมัติแล้ว ${row.sampleApproved ?? 0}/10 ข้อ · ผู้ตรวจ: ${reviewer.name || reviewer.id}`
      );
      if (!ok) return;
      const r = await qcApproveRest({
        subject: target,
        sampleIds: sampleIds ?? reviewedSampleIds,
        attestation: true, confirm: true,
      });
      setMsg(
        `อนุมัติที่เหลือของวิชา${SUBJECT_LABELS[target]}แล้ว ${r.changed.toLocaleString()} ข้อ` +
        (r.suspectExcluded ? ` · ข้อ AI น่าสงสัย ${r.suspectExcluded} ข้อแยกไว้รอตัดสินรายข้อ` : '')
      );
      if (guidedMode) {
        const d = await fetchQcGuidedSample();
        setQuestions(d.questions ?? []);
      } else {
        setQuestions([]);
      }
      setDecisions({});
      setAttestation(false);
      setGuidedAttestation(false);
      await loadStats();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'อนุมัติส่วนที่เหลือไม่สำเร็จ');
    } finally { setBusy(false); }
  };

  const flagBadges = (q: any) => {
    const badges: Array<{ text: string; cls: string }> = [];
    if (q.flags?.lengthBias === 'severe') badges.push({ text: 'ตัวเลือกถูกยาวผิดปกติมาก', cls: 'bg-red-100 text-red-800' });
    else if (q.flags?.lengthBias === 'mild') badges.push({ text: 'ตัวเลือกถูกยาวกว่าตัวลวง', cls: 'bg-amber-100 text-amber-800' });
    if (q.flags?.hintContainsAnswer) badges.push({ text: 'คำใบ้มีเฉลย', cls: 'bg-red-100 text-red-800' });
    if (q.flags?.nearDuplicate) badges.push({ text: 'โจทย์ใกล้ซ้ำข้ออื่น', cls: 'bg-amber-100 text-amber-800' });
    if (q.aiQc?.status === 'AI_QC_SUSPECT') badges.push({ text: 'AI QC: น่าสงสัย รอคนตัดสิน', cls: 'bg-violet-200 text-violet-900' });
    else if (q.aiQc?.status === 'AI_QC_FIXED') badges.push({ text: 'AI QC: แก้ข้อผิดแล้ว', cls: 'bg-violet-100 text-violet-800' });
    else if (q.aiQc?.status === 'AI_QC_PASSED') badges.push({ text: 'AI QC: ตรวจผ่าน', cls: 'bg-slate-100 text-slate-600' });
    return badges;
  };

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">ตรวจ QC เป็นชุด (Human QC)</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              โหลดชุดตัวอย่างแบบกระจายชั้น/ความยาก อ่านโจทย์–เฉลยครบทุกข้อ แล้วอนุมัติ/ปฏิเสธเป็นชุด
              ผู้ตรวจ: <span className="font-semibold">{reviewer.name || reviewer.id || '-'}</span>
            </p>
          </div>
          <button type="button" className={btn} disabled={busy}
            onClick={() => downloadQcCsv().catch((e) => setErr(e instanceof Error ? e.message : 'ดาวน์โหลดไม่สำเร็จ'))}>
            ดาวน์โหลดความคืบหน้า CSV
          </button>
        </div>

        {stats && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-2xl font-bold tabular-nums">{stats.remaining.toLocaleString()}</div>
                <div className="text-xs text-slate-600">รอตรวจ REVIEW_REQUIRED</div>
              </div>
              <div className="rounded-lg bg-emerald-50 p-3">
                <div className="text-2xl font-bold tabular-nums text-emerald-800">{stats.approved.toLocaleString()}</div>
                <div className="text-xs text-slate-600">อนุมัติแล้ว</div>
              </div>
              <div className="rounded-lg bg-red-50 p-3">
                <div className="text-2xl font-bold tabular-nums text-red-800">{stats.rejected.toLocaleString()}</div>
                <div className="text-xs text-slate-600">ปฏิเสธแล้ว (ไม่ถูกนำไปใช้)</div>
              </div>
              <div className="rounded-lg bg-indigo-50 p-3">
                <div className="text-2xl font-bold tabular-nums text-indigo-800">{stats.percentReviewed}%</div>
                <div className="text-xs text-slate-600">ตรวจแล้วจากทั้งหมด {stats.total.toLocaleString()} ข้อ</div>
              </div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-emerald-600" style={{ width: `${Math.min(100, stats.percentReviewed)}%` }} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {Object.entries(SUBJECT_LABELS).map(([key, label]) => (
                <span key={key} className="rounded-full border border-slate-200 bg-white px-2.5 py-1">
                  {label}: รอตรวจ <b className="tabular-nums">{(stats.bySubject?.[key]?.remaining ?? 0).toLocaleString()}</b>
                </span>
              ))}
              {stats.aiQc && stats.aiQc.total > 0 && (
                <span className="rounded-full border border-violet-300 bg-violet-50 px-2.5 py-1 font-semibold text-violet-900">
                  AI QC ตรวจซ้ำแล้ว {stats.aiQc.total.toLocaleString()} ข้อ · ผ่าน {stats.aiQc.passed.toLocaleString()} ·
                  แก้ {stats.aiQc.fixed.toLocaleString()} · น่าสงสัยรอคนตัดสิน {stats.aiQc.suspect.toLocaleString()}
                  {' '}(ยังไม่ใช่ Human QC)
                </span>
              )}
              {Object.entries(stats.byGrade ?? {}).map(([grade, n]: any) => (
                <span key={grade} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1">
                  {grade.replace('P', 'ป.')}: <b className="tabular-nums">{Number(n).toLocaleString()}</b>
                </span>
              ))}
              {Object.entries(stats.byDifficulty ?? {}).map(([diff, n]: any) => (
                <span key={diff} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1">
                  {diff}: <b className="tabular-nums">{Number(n).toLocaleString()}</b>
                </span>
              ))}
            </div>
          </>
        )}


        <div className="mt-4 rounded-xl border-2 border-[#0F4C81] bg-blue-50/60 p-4">
          <h3 className="text-sm font-bold text-slate-900">ทางลัดเคลียร์คิว: ตรวจตัวอย่าง 60 ข้อ แล้วอนุมัติที่เหลือเป็นชุด</h3>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-slate-700">
            <li>กดโหลดชุดตัวอย่าง — วิชาละ 10 ข้อ รวม 60 ข้อ กระจายชั้น/ความยาก รวมข้อที่ AI แก้แล้ว ไม่รวมข้อ AI น่าสงสัย</li>
            <li>อ่านโจทย์–เฉลย–คำอธิบายทุกข้อ อนุมัติ/ปฏิเสธรายข้อ ติ๊กยืนยัน แล้วบันทึก (ปฏิเสธข้อไหน ระบบเติมข้อตัวอย่างใหม่ให้ครบ)</li>
            <li>วิชาไหนตัวอย่างอนุมัติครบ 10 ข้อ กดอนุมัติที่เหลือของวิชานั้นในตารางนี้ — ข้อ AI น่าสงสัยถูกตัดออกเสมอ รอตัดสินรายข้อ</li>
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={primary} disabled={busy} onClick={loadGuided}>
              โหลดชุดตัวอย่าง 60 ข้อ (วิชาละ 10)
            </button>
            <label className="flex items-start gap-2 text-xs text-slate-800">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={guidedAttestation}
                onChange={(e) => setGuidedAttestation(e.target.checked)} />
              <span>ข้าพเจ้า <b>{reviewer.name || reviewer.id}</b> ตรวจตัวอย่างด้วยตนเองแล้ว ยืนยันการอนุมัติที่เหลือเป็นชุด</span>
            </label>
          </div>
          {stats && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-600">
                    <th className="py-1.5 pr-2">วิชา</th>
                    <th className="py-1.5 pr-2">ตัวอย่างอนุมัติ</th>
                    <th className="py-1.5 pr-2">รอตรวจทั้งหมด</th>
                    <th className="py-1.5 pr-2">อนุมัติเป็นชุดได้</th>
                    <th className="py-1.5 pr-2">AI น่าสงสัย (แยกไว้)</th>
                    <th className="py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(SUBJECT_LABELS).map(([key, label]) => {
                    const row = stats.bySubject?.[key] ?? {};
                    return (
                      <tr key={key} className="border-b border-slate-200">
                        <td className="py-1.5 pr-2 font-semibold">{label}</td>
                        <td className="py-1.5 pr-2 tabular-nums">
                          {row.sampleApproved ?? 0}/10 {row.sampleDone ? '✓ ครบ' : row.samplePending ? `(รอตรวจ ${row.samplePending})` : ''}
                        </td>
                        <td className="py-1.5 pr-2 tabular-nums">{(row.remaining ?? 0).toLocaleString()}</td>
                        <td className="py-1.5 pr-2 tabular-nums">{(row.willApprove ?? 0).toLocaleString()}</td>
                        <td className="py-1.5 pr-2 tabular-nums">{(row.suspectRemaining ?? 0).toLocaleString()}</td>
                        <td className="py-1.5 text-right">
                          <button type="button" className={approveBtn}
                            disabled={busy || !row.sampleDone || !(row.willApprove > 0) || !guidedAttestation}
                            onClick={() => approveRest(key, [])}>
                            อนุมัติที่เหลือ {(row.willApprove ?? 0).toLocaleString()} ข้อ
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-slate-500">
                ปุ่มอนุมัติที่เหลือเปิดเมื่อตัวอย่างวิชานั้นอนุมัติครบ 10 ข้อและติ๊กยืนยันแล้ว ·
                ข้อ AI น่าสงสัยรวม {(stats.aiQc?.suspect ?? 0).toLocaleString()} ข้อจะไม่ถูกอนุมัติเป็นชุด ใช้ตัวกรองผล AI QC ด้านล่างตัดสินรายข้อ
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">วิชา
            <select className={`${input} ml-1`} value={subject} onChange={(e) => setSubject(e.target.value)}>
              {Object.entries(SUBJECT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600">ขนาดชุด
            <select className={`${input} ml-1`} value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {[20, 50, 100].map((n) => <option key={n} value={n}>{n} ข้อ</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">วิธีสุ่ม
            <select className={`${input} ml-1`} value={mode} onChange={(e) => setMode(e.target.value as 'random' | 'sequential')}>
              <option value="random">สุ่มกระจายชั้น/ความยาก</option>
              <option value="sequential">เรียงตามรหัสข้อ</option>
            </select>
          </label>
          <label className="text-xs text-slate-600">ผล AI QC
            <select className={`${input} ml-1`} value={aiQcFilter} onChange={(e) => setAiQcFilter(e.target.value)}>
              <option value="">ทั้งหมด</option>
              <option value="suspect">เฉพาะน่าสงสัย (AI QC)</option>
              <option value="fixed">เฉพาะที่ AI แก้แล้ว</option>
              <option value="passed">เฉพาะที่ AI ตรวจผ่าน</option>
            </select>
          </label>
          <button type="button" className={primary} disabled={busy} onClick={loadBatch}>
            โหลดชุดตรวจ
          </button>
        </div>
      </div>

      {err && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{err}</div>}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">{msg}</div>}

      {questions.length > 0 && (
        <>
          <div className={`${card} sticky top-2 z-10 shadow-sm`}>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold">
                {guidedMode ? 'ชุดตัวอย่าง 60 ข้อ (วิชาละ 10)' : `ชุดวิชา${batchSubject ? SUBJECT_LABELS[batchSubject] : ''}`}
                {' '}· ตัดสินใจแล้ว {decidedIds.length}/{questions.length} ข้อ
                (อนุมัติ {approveIds.length} · ปฏิเสธ {rejectIds.length} · ยังไม่ตัดสินใจ {undecided.length})
              </span>
              <button type="button" className={btn} disabled={busy || !undecided.length} onClick={() => setAllRemaining('approve')}>
                เลือกอนุมัติที่เหลือทั้งหมด
              </button>
              <button type="button" className={btn} disabled={busy || !undecided.length} onClick={() => setAllRemaining('reject')}>
                เลือกปฏิเสธที่เหลือทั้งหมด
              </button>
            </div>
            <label className="mt-3 flex items-start gap-2 text-xs text-slate-800">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={attestation}
                onChange={(e) => setAttestation(e.target.checked)} />
              <span>
                ข้าพเจ้า <b>{reviewer.name || reviewer.id}</b> ยืนยันว่าตรวจทานโจทย์ ตัวเลือก เฉลย และคำอธิบายของชุดนี้ด้วยตนเองแล้ว
              </span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={approveBtn} disabled={busy || !decidedIds.length || !attestation}
                onClick={submitDecisions}>
                บันทึกผลชุดนี้ ({decidedIds.length} ข้อ)
              </button>
              {batchSubject && reviewedSampleIds.length >= 10 && (
                <button type="button" className={btn} disabled={busy || !attestation} onClick={() => approveRest()}>
                  อนุมัติที่เหลือของวิชานี้ {(stats?.bySubject?.[batchSubject]?.willApprove ?? 0).toLocaleString()} ข้อ
                  (ตัด AI น่าสงสัย {(stats?.bySubject?.[batchSubject]?.suspectRemaining ?? 0).toLocaleString()} ข้อ)
                </button>
              )}
            </div>
            {batchSubject && reviewedSampleIds.length > 0 && reviewedSampleIds.length < 10 && (
              <p className="mt-2 text-xs text-slate-500">
                ตรวจตัวอย่างที่อนุมัติแล้ว {reviewedSampleIds.length} ข้อ — ครบ 10 ข้อจึงจะอนุมัติส่วนที่เหลือของวิชาได้
              </p>
            )}
          </div>

          <div className="space-y-3">
            {questions.map((q, idx) => (
              <div key={q.id} className={`${card} ${decisions[q.id] === 'approve' ? 'border-emerald-400' : decisions[q.id] === 'reject' ? 'border-red-400' : ''}`}>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span className="font-bold text-slate-700">ข้อ {idx + 1}</span>
                  <span>{q.code}</span>
                  <span>{SUBJECT_LABELS[q.subject] ?? q.subject}</span>
                  <span>{String(q.gradeLevel).replace('P', 'ป.')}</span>
                  <span>{q.difficulty}</span>
                  <span>{q.topic}{q.subtopic ? ` / ${q.subtopic}` : ''}</span>
                  {flagBadges(q).map((b) => (
                    <span key={b.text} className={`rounded-full px-2 py-0.5 font-semibold ${b.cls}`}>{b.text}</span>
                  ))}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm font-medium text-slate-900">{q.stem}</p>
                <ol className="mt-2 space-y-1 text-sm">
                  {(q.choices ?? []).map((choice: string, i: number) => (
                    <li key={i} className={i === q.correctIndex
                      ? 'rounded-lg bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-900'
                      : 'rounded-lg px-3 py-1.5 text-slate-700'}>
                      {CHOICE_LABELS[i] ?? i + 1}. {choice}
                      {i === q.correctIndex && <span className="ml-2 text-xs">✓ เฉลย</span>}
                    </li>
                  ))}
                </ol>
                <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <div><b>คำอธิบาย:</b> {q.explanation || '-'}</div>
                  <div className="mt-1"><b>คำใบ้:</b> {q.hint || '-'}</div>
                  {q.aiQc?.note && (
                    <div className="mt-1 text-violet-900"><b>หมายเหตุ AI QC:</b> {q.aiQc.note}</div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy}
                    className={decisions[q.id] === 'approve' ? approveBtn : btn}
                    onClick={() => setDecisions((p) => ({ ...p, [q.id]: 'approve' }))}>
                    ✓ อนุมัติข้อนี้
                  </button>
                  <button type="button" disabled={busy}
                    className={decisions[q.id] === 'reject' ? rejectBtn : btn}
                    onClick={() => setDecisions((p) => ({ ...p, [q.id]: 'reject' }))}>
                    ✗ ปฏิเสธข้อนี้
                  </button>
                  <input className={`${input} min-w-[220px] flex-1`} placeholder="หมายเหตุผู้ตรวจ (ถ้ามี)"
                    value={notes[q.id] ?? ''}
                    onChange={(e) => setNotes((p) => ({ ...p, [q.id]: e.target.value }))} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
