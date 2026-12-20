import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Coins,
  Gamepad2,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  CoinLedgerRecord,
  MyGameLedgerResponse,
  fetchMyGameLedger,
} from '../../lib/activityMonitorClient';
import { GameArenaProfile, loadLocalCoinLedger } from '../../lib/gameArenaEngine';
import { formatDateTimeTh } from '../../lib/storageEngine';

interface GameHistoryLedgerPanelProps {
  userId: string;
  profile: GameArenaProfile;
  refreshSignal: number;
}

type SubView = 'coins' | 'runs' | 'events';
type CoinFilter = 'ALL' | 'EARN' | 'SPEND';
type ModeFilter = 'all' | 'boss_battle' | 'tower_climb' | 'match_blitz' | 'bomb_defusal' | 'speed_blitz';

const SOURCE_LABELS: Record<string, string> = {
  boss_battle: 'ดวลบอส (Boss Battle)',
  tower_climb: 'หอคอยนักปราชญ์',
  match_blitz: 'จับคู่สายฟ้า',
  bomb_defusal: 'กู้ระเบิดถูก-ผิด',
  speed_blitz: 'Speed Blitz 60 วิ',
  quest_claim: 'ภารกิจรายวัน',
  treasure_chest: 'หีบสมบัติประจำวัน',
  pet_feed: 'ขนมปลาคู่หู',
  shop_accessory: 'เครื่องแต่งกายคู่หู',
  shop_powerup: 'ซื้อไอเท็มช่วยเล่น',
  evo_bonus: 'โบนัสร่างวิวัฒนาการ',
  system_reward: 'รางวัลระบบ',
};

function formatDurationTh(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s === 0) return '0 วิ';
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m > 0) return r > 0 ? `${m} น. ${r} วิ` : `${m} นาที`;
  return `${r} วิ`;
}

export const GameHistoryLedgerPanel: React.FC<GameHistoryLedgerPanelProps> = ({
  userId,
  profile,
  refreshSignal,
}) => {
  const [data, setData] = useState<MyGameLedgerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [subView, setSubView] = useState<SubView>('coins');
  const [coinFilter, setCoinFilter] = useState<CoinFilter>('ALL');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchMyGameLedger();
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถโหลดประวัติจากเซิร์ฟเวอร์ได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger, refreshSignal]);

  // Combine server coin ledger with any local offline entries (deduplicated by timestamp/label proximity)
  const combinedLedger = useMemo<CoinLedgerRecord[]>(() => {
    const serverRows = data?.coinLedger ?? [];
    if (serverRows.length > 0) return serverRows;
    return loadLocalCoinLedger(userId).map((l) => ({
      id: l.id,
      userId,
      displayName: '',
      direction: l.direction,
      sourceType: l.sourceType,
      sourceLabel: l.sourceLabel,
      deltaCoins: l.deltaCoins,
      deltaXp: l.deltaXp,
      balanceAfter: l.balanceAfter,
      detail: l.detail,
      breakdown: l.breakdown,
      relatedRunId: null,
      createdAt: l.createdAt,
    }));
  }, [data, userId]);

  const summary = useMemo(() => {
    if (data?.coinSummary && data.coinLedger.length > 0) {
      return data.coinSummary;
    }
    let totalEarned = 0;
    let totalSpent = 0;
    const earnedBySource: Record<string, number> = {};
    for (const row of combinedLedger) {
      if (row.deltaCoins > 0) {
        totalEarned += row.deltaCoins;
        earnedBySource[row.sourceType] = (earnedBySource[row.sourceType] ?? 0) + row.deltaCoins;
      } else if (row.deltaCoins < 0) {
        totalSpent += Math.abs(row.deltaCoins);
      }
    }
    return {
      totalEarned,
      totalSpent,
      netCoins: totalEarned - totalSpent,
      transactionCount: combinedLedger.length,
      earnedBySource,
    };
  }, [combinedLedger, data]);

  const earnedSourceBars = useMemo(() => {
    const entries = Object.entries(summary.earnedBySource)
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1]);
    const maxVal = entries[0]?.[1] ?? 1;
    return entries.map(([key, amount]) => ({
      key,
      label: SOURCE_LABELS[key] ?? key,
      amount,
      pct: Math.max(6, Math.round((amount / maxVal) * 100)),
    }));
  }, [summary.earnedBySource]);

  const filteredLedger = useMemo(() => {
    if (coinFilter === 'ALL') return combinedLedger;
    return combinedLedger.filter((r) => r.direction === coinFilter);
  }, [coinFilter, combinedLedger]);

  const gameRuns = data?.gameRuns ?? [];
  const filteredRuns = useMemo(() => {
    if (modeFilter === 'all') return gameRuns;
    return gameRuns.filter((r) => r.gameMode === modeFilter);
  }, [gameRuns, modeFilter]);

  const winRate = useMemo(() => {
    if (gameRuns.length === 0) return 0;
    const wins = gameRuns.filter((r) => r.victory).length;
    return Math.round((wins / gameRuns.length) * 100);
  }, [gameRuns]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <div className="text-xs font-semibold text-[#0F4C81]">
            สมุดบัญชีเหรียญ & ประวัติการเล่นทั้งหมด
          </div>
          <h2 className="mt-0.5 text-lg font-bold text-slate-900">
            ตรวจสอบที่มาของเหรียญทุกรายการ ประวัติเกมทุกโหมด และบันทึกการพัก
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            แสดงรายการรับเหรียญจากตอบถูก คอมโบ โบนัสชนะ ภารกิจ หีบสมบัติ และรายการใช้เหรียญในร้านค้าอย่างละเอียด
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadLedger()}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'กำลังอัปเดต...' : 'รีเฟรชประวัติ'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          {errorMsg} (กำลังแสดงรายการล่าสุดที่เก็บไว้ในเครื่องชั่วคราว)
        </div>
      )}

      {/* Economy KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">เหรียญคงเหลือปัจจุบัน</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            <Coins className="h-5 w-5" />
            {profile.coins}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">พร้อมใช้ซื้อไอเท็มและหีบสมบัติ</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">เหรียญที่ได้รับสะสม</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            +{summary.totalEarned}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            จาก {summary.transactionCount} รายการในสมุดบัญชี
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">เหรียญที่ใช้ไปทั้งหมด</div>
          <div className="mt-1 font-mono text-2xl font-bold text-rose-700 tabular-nums">
            -{summary.totalSpent}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            ขนมคู่หู · ร้านค้า · เปิดหีบสมบัติเพิ่ม
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">ประวัติการเล่นเกมทั้งหมด</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {gameRuns.length} รอบ
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            อัตราผ่าน/ชนะ {winRate}% · ตอบถูกสะสม {profile.totalArenaCorrect} ข้อ
          </div>
        </div>
      </div>

      {/* Earned Coins by Source Breakdown */}
      {earnedSourceBars.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">สรุปแหล่งที่มาของการได้รับเหรียญ</h3>
            <span className="text-xs text-slate-500 tabular-nums">
              รวมได้รับ +{summary.totalEarned} เหรียญ
            </span>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {earnedSourceBars.map((bar) => (
              <div key={bar.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{bar.label}</span>
                  <span className="font-mono font-bold text-amber-800 tabular-nums">
                    +{bar.amount} เหรียญ
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-amber-500"
                    style={{ width: `${bar.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 w-fit">
        {(
          [
            { key: 'coins', label: `บัญชีเหรียญละเอียด (${combinedLedger.length})`, icon: Coins },
            { key: 'runs', label: `ประวัติการเล่นทุกโหมด (${gameRuns.length})`, icon: Gamepad2 },
            { key: 'events', label: `ไทม์ไลน์กิจกรรม & การพัก (${data?.events?.length ?? 0})`, icon: Clock },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubView(tab.key)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subView === tab.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* VIEW 1: DETAILED COIN LEDGER */}
      {subView === 'coins' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <h3 className="text-sm font-bold text-slate-900">รายการเคลื่อนไหวเหรียญแบบละเอียด</h3>
            <div className="flex items-center gap-1">
              {(
                [
                  { key: 'ALL', label: 'ทั้งหมด' },
                  { key: 'EARN', label: 'ได้รับ (+)' },
                  { key: 'SPEND', label: 'ใช้จ่าย (-)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setCoinFilter(f.key)}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    coinFilter === f.key
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLedger.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              ยังไม่มีรายการเหรียญในหมวดนี้ — ลองเล่นเกม ปราบบอส กู้ระเบิด หรือเปิดหีบสมบัติ แล้วรายการละเอียดจะบันทึกที่นี่ทันที
            </div>
          ) : (
            <div className="max-h-[460px] overflow-auto border-t border-slate-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">วัน-เวลา</th>
                    <th className="px-3 py-2.5">รายการ & แหล่งที่มา</th>
                    <th className="px-3 py-2.5">รายละเอียดเหรียญย่อย</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">เหรียญ</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">XP</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">คงเหลือ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLedger.map((row) => {
                    const isEarn = row.deltaCoins >= 0;
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3 text-[11px] text-slate-500 tabular-nums whitespace-nowrap align-top">
                          {formatDateTimeTh(row.createdAt)}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            {isEarn ? (
                              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                            )}
                            <span>{row.sourceLabel}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {SOURCE_LABELS[row.sourceType] ?? row.sourceType}
                            {row.detail ? ` · ${row.detail}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3 align-top">
                          {row.breakdown && row.breakdown.length > 0 ? (
                            <div className="space-y-0.5 text-[11px] text-slate-600">
                              {row.breakdown.map((b, i) => (
                                <div key={i} className="flex items-center justify-between gap-3">
                                  <span>{b.label}</span>
                                  <span
                                    className={`font-mono font-semibold tabular-nums ${
                                      b.coins >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {b.coins >= 0 ? `+${b.coins}` : b.coins}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">รายการเดี่ยว</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top ${
                            isEarn ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.deltaCoins > 0 ? `+${row.deltaCoins}` : row.deltaCoins}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] text-indigo-700 tabular-nums whitespace-nowrap align-top">
                          {row.deltaXp > 0 ? `+${row.deltaXp}` : '-'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap align-top">
                          {row.balanceAfter}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: ALL GAME RUNS HISTORY */}
      {subView === 'runs' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <h3 className="text-sm font-bold text-slate-900">ประวัติการเล่นเกมทุกรอบ</h3>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { key: 'all', label: 'ทุกโหมด' },
                  { key: 'boss_battle', label: 'ปราบบอส' },
                  { key: 'tower_climb', label: 'หอคอย' },
                  { key: 'match_blitz', label: 'จับคู่สายฟ้า' },
                  { key: 'bomb_defusal', label: 'กู้ระเบิด' },
                  { key: 'speed_blitz', label: 'Speed Blitz' },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setModeFilter(m.key)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                    modeFilter === m.key
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {filteredRuns.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              ยังไม่มีประวัติการเล่นในโหมดนี้
            </div>
          ) : (
            <div className="max-h-[460px] overflow-auto border-t border-slate-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">เวลาจบเกม</th>
                    <th className="px-3 py-2.5">โหมด & ด่านที่เล่น</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">คะแนน / แม่นยำ</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">คอมโบ / สถิติ</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">เวลาเล่น</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">รางวัลที่ได้</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRuns.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeTh(run.completedAt)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{run.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {SOURCE_LABELS[run.gameMode] ?? run.gameMode} ·{' '}
                          <span className={run.victory ? 'font-semibold text-emerald-700' : 'text-slate-600'}>
                            {run.victory ? 'ชนะ/ผ่านภารกิจ' : 'จบรอบ'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-bold text-slate-900">{run.score}</span>
                        {run.totalItems > 0 && <span className="text-slate-400">/{run.totalItems}</span>}
                        <span className="ml-1.5 text-indigo-700">({run.accuracy}%)</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                        x{run.maxCombo}
                        {run.floorsCleared > 0 && ` · ชั้น ${run.floorsCleared}`}
                        {run.starsEarned > 0 && ` · ${run.starsEarned}★`}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                        {formatDurationTh(run.activeSec)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-800 tabular-nums whitespace-nowrap">
                        +{run.coinsEarned} เหรียญ · +{run.xpEarned} XP
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: ACTIVITY & PAUSE TIMELINE */}
      {subView === 'events' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between pb-3">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <History className="h-4 w-4 text-[#0F4C81]" />
              บันทึกกิจกรรมทั้งหมด การเล่น และการพักล่าสุด
            </h3>
          </div>
          {!data?.events?.length ? (
            <div className="py-10 text-center text-xs text-slate-500">
              ยังไม่มีบันทึกกิจกรรม
            </div>
          ) : (
            <div className="max-h-[440px] overflow-auto border-t border-slate-100">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2 whitespace-nowrap">วัน-เวลา</th>
                    <th className="px-3 py-2 whitespace-nowrap">หมวด</th>
                    <th className="px-3 py-2">รายละเอียด</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">เวลาเล่น / พัก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeTh(ev.createdAt)}
                      </td>
                      <td className="px-3 py-2 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                        {ev.category}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{ev.title}</div>
                        {ev.detail && <div className="text-[11px] text-slate-500">{ev.detail}</div>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                        {ev.durationSec > 0 && (
                          <span className="mr-2 text-emerald-700">เล่น {formatDurationTh(ev.durationSec)}</span>
                        )}
                        {ev.pausedSec > 0 && (
                          <span className="text-amber-700">พัก {formatDurationTh(ev.pausedSec)}</span>
                        )}
                        {ev.durationSec === 0 && ev.pausedSec === 0 && <span className="text-slate-400">-</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
