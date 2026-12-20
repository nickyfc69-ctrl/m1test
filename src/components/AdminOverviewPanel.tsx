import React, { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../types/auth';
import {
  adminCurfewUnlock, adminEconomyAdjust, adminPretestReset, adminReviewQuestion,
  adminSearchQuestions, adminUserWallet, fetchAdminOverview, saveAnnouncement,
} from '../lib/adminOverviewClient';
import { adminSetStudentGrade } from '../lib/gradePlanClient';
import { AdminHistoryPanel } from './AdminHistoryPanel';

const card = 'rounded-xl border border-slate-200 bg-white p-4';
const btn = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const primary = 'min-h-[38px] rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50';
const input = 'min-h-[38px] rounded-lg border border-slate-300 px-2 py-1.5 text-sm';

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className={card}>
      <div className="text-2xl font-bold tabular-nums text-slate-900">{value ?? '-'}</div>
      <div className="mt-1 text-xs text-slate-600">{label}</div>
    </div>
  );
}

export const AdminOverviewPanel: React.FC<{ managedUsers: AuthUser[] }> = ({ managedUsers }) => {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedUid, setSelectedUid] = useState('');
  const [wallet, setWallet] = useState<any>(null);
  const [adjCoins, setAdjCoins] = useState(0);
  const [adjXp, setAdjXp] = useState(0);
  const [adjReason, setAdjReason] = useState('');
  const [announce, setAnnounce] = useState('');
  const [announceOn, setAnnounceOn] = useState(false);
  const [qSearch, setQSearch] = useState('');
  const [qStatus, setQStatus] = useState('REVIEW_REQUIRED');
  const [questions, setQuestions] = useState<any[]>([]);

  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try {
      const d = await fetchAdminOverview();
      setData(d);
      const a = d?.settings?.announcement;
      if (a) { setAnnounce(a.text ?? ''); setAnnounceOn(Boolean(a.enabled)); }
    } catch (e) { setErr(e instanceof Error ? e.message : 'โหลดภาพรวมไม่สำเร็จ'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await fn(); setMsg(ok); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'ดำเนินการไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const students = managedUsers.filter((u) => u.role === 'STUDENT');
  const byRole = (r: string) => managedUsers.filter((u) => u.role === r).length;
  const pending = managedUsers.filter((u) => u.status === 'PENDING_APPROVAL').length;
  const pre = data?.pretestToday ?? {};
  const qs = data?.questions ?? {};
  const eco = data?.economy ?? {};
  const health = data?.health ?? {};

  const searchQuestions = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await adminSearchQuestions({ search: qSearch, status: qStatus, limit: '30' });
      setQuestions(r.questions ?? r.items ?? []);
    } catch (e) { setErr(e instanceof Error ? e.message : 'ค้นหาข้อสอบไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">ภาพรวมระบบ (Admin Overview)</h2>
        <button type="button" className={btn} disabled={busy} onClick={() => void load()}>รีเฟรช</button>
      </div>
      {err && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{err}</div>}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">{msg}</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="ผู้ใช้ทั้งหมด" value={managedUsers.length} />
        <Stat label="นักเรียน / ผู้ปกครอง / แอดมิน" value={`${byRole('STUDENT')} / ${byRole('PARENT')} / ${byRole('ADMIN') + byRole('SUPER_ADMIN')}`} />
        <Stat label="รออนุมัติ" value={pending} />
        <Stat label="ชั้น ป.4 / ป.5 / ป.6" value={data ? `${data.grades?.P4 ?? 0} / ${data.grades?.P5 ?? 0} / ${data.grades?.P6 ?? 0}` : '-'} />
        <Stat label="Pretest วันนี้ ผ่าน / ไม่ผ่าน / ยังไม่ทำ" value={`${pre.passed ?? 0} / ${pre.failed ?? 0} / ${pre.notDone ?? 0}`} />
        <Stat label="ปลดล็อกเคอร์ฟิววันนี้" value={data?.curfewUnlocksToday ?? 0} />
        <Stat label="คลังข้อสอบทั้งหมด" value={qs.total ?? '-'} />
        <Stat label="รอตรวจ REVIEW_REQUIRED" value={qs.byStatus?.REVIEW_REQUIRED ?? '-'} />
        <Stat label="เหรียญรวมในระบบ" value={eco.totalCoins ?? '-'} />
        <Stat label="XP รวม" value={eco.totalXp ?? '-'} />
        <Stat label="เวอร์ชัน / commit" value={`${health.version ?? '-'} ${health.commit ? String(health.commit).slice(0, 7) : ''}`} />
        <Stat label="Gemini / ฐานข้อมูล" value={`${health.geminiConfigured ? 'ตั้งค่าแล้ว' : 'ยังไม่ตั้งค่า'} / ${health.dbOk ? 'ปกติ' : 'ตรวจไม่ได้'}`} />
      </div>

      {qs.bySubject && (
        <div className={card}>
          <h3 className="text-sm font-bold">ข้อสอบแยกวิชา</h3>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {Object.entries(qs.bySubject).map(([k, v]: any) => (
              <span key={k} className="rounded bg-slate-100 px-2 py-1">{k}: {String(v)}</span>
            ))}
          </div>
        </div>
      )}

      <div className={card}>
        <h3 className="text-sm font-bold">เครื่องมือรายนักเรียน</h3>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold">นักเรียน
            <select className={`${input} mt-1 block min-w-[220px]`} value={selectedUid} onChange={(e) => setSelectedUid(e.target.value)}>
              <option value="">— เลือกนักเรียน —</option>
              {students.map((u) => <option key={u.id} value={u.id}>{u.displayName} (@{u.username})</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">เปลี่ยนชั้น
            <select className={`${input} mt-1 block`} defaultValue="" disabled={!selectedUid || busy}
              onChange={(e) => { if (e.target.value) void act(() => adminSetStudentGrade(selectedUid, e.target.value as any), 'เปลี่ยนชั้นแล้ว'); e.target.value = ''; }}>
              <option value="">เลือกชั้น</option><option value="P4">ป.4</option><option value="P5">ป.5</option><option value="P6">ป.6</option>
            </select>
          </label>
          <button type="button" className={btn} disabled={!selectedUid || busy}
            onClick={() => void act(() => adminCurfewUnlock(selectedUid), 'ปลดล็อกเคอร์ฟิวคืนนี้แล้ว')}>ปลดล็อกเคอร์ฟิวคืนนี้</button>
          <button type="button" className={btn} disabled={!selectedUid || busy}
            onClick={() => { if (window.confirm('รีเซ็ต Daily Pretest วันนี้ของนักเรียนคนนี้?')) void act(() => adminPretestReset(selectedUid), 'รีเซ็ต Pretest วันนี้แล้ว'); }}>รีเซ็ต Pretest วันนี้</button>
          <button type="button" className={btn} disabled={!selectedUid || busy}
            onClick={() => void act(async () => setWallet(await adminUserWallet(selectedUid)), 'โหลดกระเป๋าแล้ว')}>ดูกระเป๋า/บัญชีเหรียญ</button>
        </div>
        {wallet && (
          <div className="mt-3 text-xs text-slate-700">
            <div>เหรียญ {wallet.wallet?.coins ?? wallet.coins ?? '-'} · XP {wallet.wallet?.xp ?? wallet.xp ?? '-'} · เลเวล {wallet.wallet?.level ?? wallet.level ?? '-'}</div>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto">
              {(wallet.ledger ?? []).slice(0, 20).map((l: any, i: number) => (
                <li key={i} className="rounded bg-slate-50 px-2 py-1">{l.createdAt ?? l.created_at ?? ''} {l.reason ?? l.type ?? ''} เหรียญ {l.coinsDelta ?? l.coins_delta ?? l.coins ?? 0} XP {l.xpDelta ?? l.xp_delta ?? l.xp ?? 0}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold">ปรับเหรียญ (+/- สูงสุด 1,000)<input type="number" className={`${input} mt-1 block w-28`} value={adjCoins} onChange={(e) => setAdjCoins(Number(e.target.value))} /></label>
          <label className="text-xs font-semibold">ปรับ XP (+/- สูงสุด 1,500)<input type="number" className={`${input} mt-1 block w-28`} value={adjXp} onChange={(e) => setAdjXp(Number(e.target.value))} /></label>
          <label className="text-xs font-semibold">เหตุผล (บังคับ)<input className={`${input} mt-1 block min-w-[220px]`} value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="เช่น รางวัลกิจกรรมห้องเรียน" /></label>
          <button type="button" className={primary} disabled={!selectedUid || busy || !adjReason.trim()}
            onClick={() => { if (window.confirm(`ปรับเหรียญ ${adjCoins} XP ${adjXp} ให้ ${selectedUid}?`)) void act(() => adminEconomyAdjust(selectedUid, adjCoins, adjXp, adjReason.trim()), 'ปรับยอดแล้ว บันทึกในบัญชีและ audit แล้ว'); }}>ปรับยอด</button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className={card}>
          <h3 className="text-sm font-bold">ตารางอันดับเหรียญ/XP</h3>
          <ol className="mt-2 space-y-1 text-xs">
            {(eco.topLeaderboard ?? []).map((r: any, i: number) => (
              <li key={i}>{i + 1}. {r.displayName ?? r.name ?? r.userId ?? r.uid} — {r.coins ?? 0} เหรียญ · {r.xp ?? 0} XP</li>
            ))}
            {!(eco.topLeaderboard?.length) && <li className="text-slate-500">ยังไม่มีข้อมูล</li>}
          </ol>
        </div>
        <div className={card}>
          <h3 className="text-sm font-bold">แมตช์ล่าสุด / ตอบเร็วผิดปกติ (flagged)</h3>
          <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-xs">
            {(data?.recentMatches ?? []).slice(0, 10).map((m: any, i: number) => (
              <li key={`m${i}`}>{m.mode ?? m.type ?? 'match'} · {m.status ?? ''} · {m.createdAt ?? m.created_at ?? ''}</li>
            ))}
            {(data?.flaggedAnswers ?? []).slice(0, 10).map((f: any, i: number) => (
              <li key={`f${i}`} className="text-red-700">⚠ {f.userId ?? f.uid ?? ''} {f.reason ?? f.detail ?? ''} {f.createdAt ?? f.created_at ?? ''}</li>
            ))}
            {!data?.recentMatches?.length && !data?.flaggedAnswers?.length && <li className="text-slate-500">ยังไม่มีข้อมูล</li>}
          </ul>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-sm font-bold">คลังข้อสอบ: ค้นหาและตรวจ REVIEW_REQUIRED</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${input} min-w-[220px] flex-1`} placeholder="ค้นหาโจทย์..." value={qSearch} onChange={(e) => setQSearch(e.target.value)} />
          <select className={input} value={qStatus} onChange={(e) => setQStatus(e.target.value)}>
            <option value="REVIEW_REQUIRED">รอตรวจ</option><option value="APPROVED">อนุมัติแล้ว</option>
            <option value="REJECTED">ปฏิเสธ</option><option value="">ทั้งหมด</option>
          </select>
          <button type="button" className={primary} disabled={busy} onClick={() => void searchQuestions()}>ค้นหา</button>
        </div>
        <ul className="mt-3 space-y-2">
          {questions.map((q: any) => (
            <li key={q.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="font-semibold">{q.subject} · {q.grade ?? q.gradeLevel ?? ''} · {q.qcStatus ?? q.status ?? ''}</div>
              <div className="mt-1">{q.stem ?? q.question ?? q.prompt}</div>
              <div className="mt-1 text-slate-600">{(q.choices ?? q.options ?? []).map((c: any, i: number) => `${'กขคง'[i]}. ${typeof c === 'string' ? c : c.text}`).join('  ')}</div>
              <div className="mt-2 flex gap-2">
                <button type="button" className={btn} disabled={busy} onClick={() => void act(async () => { await adminReviewQuestion(q.id, 'approve'); await searchQuestions(); }, 'อนุมัติข้อสอบแล้ว')}>อนุมัติ</button>
                <button type="button" className={btn} disabled={busy} onClick={() => { if (window.confirm('ปฏิเสธข้อสอบข้อนี้?')) void act(async () => { await adminReviewQuestion(q.id, 'reject'); await searchQuestions(); }, 'ปฏิเสธข้อสอบแล้ว'); }}>ปฏิเสธ</button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className={card}>
        <h3 className="text-sm font-bold">ประกาศถึงนักเรียน (แบนเนอร์)</h3>
        <textarea className={`${input} mt-2 w-full`} rows={2} value={announce} onChange={(e) => setAnnounce(e.target.value)} placeholder="ข้อความประกาศ เช่น พรุ่งนี้สอบจำลอง 09:00 น." />
        <div className="mt-2 flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={announceOn} onChange={(e) => setAnnounceOn(e.target.checked)} /> แสดงประกาศ
          </label>
          <button type="button" className={primary} disabled={busy}
            onClick={() => void act(() => saveAnnouncement(announce.trim(), announceOn), 'บันทึกประกาศแล้ว')}>บันทึกประกาศ</button>
        </div>
        <p className="mt-2 text-xs text-slate-500">เพดานเศรษฐกิจ: เหรียญ 600/วัน · XP 900/วัน (บังคับฝั่งเซิร์ฟเวอร์) · การตั้งค่า Pretest/เคอร์ฟิว/วันสอบอยู่ในแท็บ Backup & Logs ด้านล่าง</p>
      </div>
      <AdminHistoryPanel managedUsers={managedUsers} />
    </div>
  );
};
