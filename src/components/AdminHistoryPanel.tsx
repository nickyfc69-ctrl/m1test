import React, { useState } from 'react';
import type { AuthUser } from '../types/auth';
import {
  adminLoadHistory, bangkokDateKey, EVENT_RETENTION_DAYS, SCREENSHOT_RETENTION_DAYS,
  type DailySummary, type HistoryEvent, type HistoryScreenshot,
} from '../lib/activityHistory';

const fmtMin = (sec: number) => `${Math.floor((sec ?? 0) / 60)} นาที`;
const fmtTime = (ms: number) => new Date(ms).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });

export const AdminHistoryPanel: React.FC<{ managedUsers: AuthUser[] }> = ({ managedUsers }) => {
  const today = bangkokDateKey();
  const weekAgo = bangkokDateKey(Date.now() - 6 * 86400_000);
  const [uid, setUid] = useState('');
  const [from, setFrom] = useState(weekAgo);
  const [to, setTo] = useState(today);
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [shots, setShots] = useState<HistoryScreenshot[]>([]);
  const [daily, setDaily] = useState<DailySummary[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    if (!uid) return;
    setBusy(true); setErr(null);
    try {
      const r = await adminLoadHistory(uid, from, to);
      setEvents(r.events); setShots(r.screenshots); setDaily(r.daily); setLoaded(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'โหลดประวัติไม่สำเร็จ (ต้องเผยแพร่ Firestore rules ชุดใหม่ก่อน)');
    } finally { setBusy(false); }
  };

  const exportCsv = () => {
    const rows = [['เวลา', 'หมวด', 'เหตุการณ์', 'รายละเอียด', 'ระยะเวลา(วิ)', 'พัก(วิ)'],
      ...events.map((e) => [fmtTime(e.createdAtMs), e.category, e.title, e.detail, e.durationSec, e.pausedSec])];
    const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `activity-history-${uid}-${from}-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-bold">ประวัติการใช้งานย้อนหลัง (เก็บถาวรใน Firestore)</h3>
      <p className="mt-1 text-xs text-slate-600">
        เฉพาะแอดมินเห็นข้อมูลนี้ · เก็บเหตุการณ์ {EVENT_RETENTION_DAYS} วัน · ภาพหน้าจอ {SCREENSHOT_RETENTION_DAYS} วัน (ล่าสุด 20 ภาพ/คน) แล้วลบอัตโนมัติ ·
        ประวัติจะไม่หายเมื่อ deploy อีก (เดิมเก็บในเซิร์ฟเวอร์ชั่วคราว จึงหายหลัง deploy)
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold">ผู้ใช้
          <select className="mt-1 block min-h-[38px] min-w-[220px] rounded-lg border border-slate-300 px-2 text-sm"
            value={uid} onChange={(e) => setUid(e.target.value)}>
            <option value="">— เลือกผู้ใช้ —</option>
            {managedUsers.map((u) => <option key={u.id} value={u.id}>{u.displayName} (@{u.username})</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">ตั้งแต่<input type="date" className="mt-1 block min-h-[38px] rounded-lg border border-slate-300 px-2 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs font-semibold">ถึง<input type="date" className="mt-1 block min-h-[38px] rounded-lg border border-slate-300 px-2 text-sm" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button type="button" disabled={!uid || busy} onClick={() => void load()}
          className="min-h-[38px] rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">ดูประวัติ</button>
        <button type="button" disabled={!events.length} onClick={exportCsv}
          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-50">ส่งออก CSV</button>
      </div>
      {err && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{err}</div>}
      {loaded && (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead><tr className="border-b bg-slate-50"><th className="px-2 py-2">วันที่</th><th className="px-2 py-2">เวลาเล่น</th><th className="px-2 py-2">เวลาพัก/หยุด</th><th className="px-2 py-2">สอบ</th><th className="px-2 py-2">เกม</th></tr></thead>
              <tbody>
                {daily.map((d) => (
                  <tr key={d.dateKey} className="border-b"><td className="px-2 py-2">{d.dateKey}</td>
                    <td className="px-2 py-2">{fmtMin(d.playSec)}</td><td className="px-2 py-2">{fmtMin(d.restSec)}</td>
                    <td className="px-2 py-2">{fmtMin(d.examSec)}</td><td className="px-2 py-2">{fmtMin(d.gameSec)}</td></tr>
                ))}
                {!daily.length && <tr><td colSpan={5} className="px-2 py-2 text-slate-500">ยังไม่มีสรุปรายวันในช่วงนี้ (เริ่มเก็บหลัง deploy ชุดนี้)</td></tr>}
              </tbody>
            </table>
          </div>
          <h4 className="mt-4 text-xs font-bold">ไทม์ไลน์เหตุการณ์ ({events.length})</h4>
          <ul className="mt-2 max-h-72 space-y-1 overflow-auto text-xs">
            {events.map((e) => (
              <li key={e.id} className="rounded bg-slate-50 px-2 py-1.5">
                <span className="font-mono text-slate-500">{fmtTime(e.createdAtMs)}</span> · [{e.category}] {e.title}
                {e.detail ? <span className="text-slate-600"> — {e.detail}</span> : null}
                {e.durationSec ? <span> · {fmtMin(e.durationSec)}</span> : null}
              </li>
            ))}
            {!events.length && <li className="text-slate-500">ไม่มีเหตุการณ์ในช่วงนี้</li>}
          </ul>
          <h4 className="mt-4 text-xs font-bold">แกลเลอรีภาพหน้าจอ ({shots.length})</h4>
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
            {shots.map((s) => (
              <figure key={s.id} className="rounded-lg border border-slate-200 p-2">
                <img src={s.imageDataUrl} alt={s.screenLabel} className="w-full rounded" loading="lazy" />
                <figcaption className="mt-1 text-[11px] text-slate-600">{s.screenLabel}<br />{fmtTime(s.createdAtMs)}</figcaption>
              </figure>
            ))}
            {!shots.length && <p className="text-xs text-slate-500">ไม่มีภาพในช่วงนี้</p>}
          </div>
        </>
      )}
    </div>
  );
};
