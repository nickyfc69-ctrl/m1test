import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Clock,
  Coins,
  Eye,
  FileSpreadsheet,
  Gamepad2,
  Maximize2,
  Monitor,
  PauseCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AuthUser } from '../types/auth';
import {
  AdminActivityOverviewResponse,
  AdminUserActivityDetailResponse,
  AdminUserActivitySummary,
  UserScreenSnapshotRecord,
  adminFetchActivityOverview,
  adminFetchUserActivityDetail,
} from '../lib/activityMonitorClient';
import { formatDateTimeTh } from '../lib/storageEngine';
import {
  isSnapshotStaleWhileOnline,
  nextMonitorPollDelayMs,
  snapshotAgeLabel,
} from '../lib/snapshotFreshness';

interface AdminActivityMonitorPanelProps {
  managedUsers: AuthUser[];
}

type StatusFilter = 'ALL' | 'LIVE' | 'PAUSED' | 'INTEGRITY' | 'HAS_SNAPSHOT';
type InspectorSubTab = 'timeline' | 'games' | 'coins' | 'exams' | 'snapshots';
type EventCategoryFilter = 'ALL' | 'GAME' | 'EXAM' | 'PAUSE' | 'INTEGRITY' | 'NAV' | 'AUTH';

const SAFE_SNAPSHOT_REGEX = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

function isSafeSnapshotUrl(url: string | undefined | null): url is string {
  if (!url || typeof url !== 'string') return false;
  return SAFE_SNAPSHOT_REGEX.test(url);
}

function formatDurationTh(totalSec: number): string {
  const s = Math.max(0, Math.round(Number(totalSec) || 0));
  if (s === 0) return '0 วิ';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs} ชม. ${mins} น.`;
  if (mins > 0) return secs > 0 ? `${mins} น. ${secs} วิ` : `${mins} นาที`;
  return `${secs} วิ`;
}

function liveStatusMeta(status: AdminUserActivitySummary['liveStatus']): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'IN_EXAM':
      return {
        label: 'กำลังทำข้อสอบ',
        badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
      };
    case 'IN_GAME':
      return {
        label: 'กำลังเล่นเกม',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    case 'PAUSED':
      return {
        label: 'กำลังพัก / สลับหน้าจอ',
        badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
      };
    case 'ONLINE':
      return {
        label: 'ออนไลน์',
        badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
      };
    default:
      return {
        label: 'ออฟไลน์',
        badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
      };
  }
}

function triggerReasonLabel(reason: string): string {
  switch (reason) {
    case 'navigation':
      return 'เปลี่ยนหน้าเมนู';
    case 'periodic':
      return 'บันทึกอัตโนมัติ';
    case 'exam_pause':
      return 'กดหยุดพักข้อสอบ';
    case 'exam_resume':
      return 'กลับมาทำข้อสอบต่อ';
    case 'exam_save_exit':
      return 'บันทึกพักออกกลางคัน';
    case 'integrity_alert':
      return 'แจ้งเตือนความซื่อสัตย์';
    case 'tab_return':
      return 'กลับเข้าหน้าจอ';
    case 'game_start':
      return 'เริ่มเล่นเกม';
    case 'game_complete':
      return 'จบเกมสรุปคะแนน';
    default:
      return reason || 'บันทึกภาพหน้าจอ';
  }
}

function categoryMeta(category: string): { label: string; className: string } {
  switch (category) {
    case 'GAME':
      return { label: 'เล่นเกม', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' };
    case 'EXAM':
      return { label: 'ทำข้อสอบ', className: 'border-indigo-200 bg-indigo-50 text-indigo-800' };
    case 'PAUSE':
      return { label: 'พัก / หยุดชั่วคราว', className: 'border-amber-200 bg-amber-50 text-amber-800' };
    case 'INTEGRITY':
      return { label: 'ทุจริต / สลับจอ', className: 'border-red-200 bg-red-50 text-red-800' };
    case 'AUTH':
      return { label: 'เข้า-ออกระบบ', className: 'border-slate-200 bg-slate-100 text-slate-700' };
    default:
      return { label: 'เปลี่ยนหน้า', className: 'border-sky-200 bg-sky-50 text-sky-800' };
  }
}

function gameModeLabel(mode: string): string {
  switch (mode) {
    case 'boss_battle':
      return 'ดวลบอส (Boss Battle)';
    case 'tower_climb':
      return 'หอคอยเอาตัวรอด';
    case 'match_blitz':
      return 'จับคู่สายฟ้า';
    case 'bomb_defusal':
      return 'กู้ระเบิดถูก-ผิด';
    case 'speed_blitz':
      return 'Speed Blitz 60 วิ';
    default:
      return mode;
  }
}

function coinSourceLabel(sourceType: string): string {
  const map: Record<string, string> = {
    boss_battle: 'ดวลบอส',
    tower_climb: 'หอคอยนักปราชญ์',
    match_blitz: 'จับคู่สายฟ้า',
    bomb_defusal: 'กู้ระเบิดถูก-ผิด',
    speed_blitz: 'Speed Blitz 60 วิ',
    quest_claim: 'ภารกิจรายวัน',
    treasure_chest: 'หีบสมบัติประจำวัน',
    pet_feed: 'ขนมปลาคู่หู',
    shop_accessory: 'เครื่องแต่งกายคู่หู',
    shop_powerup: 'ซื้อตัวช่วย',
    evo_bonus: 'โบนัสร่างคู่หู',
    system_reward: 'รางวัลระบบ',
  };
  return map[sourceType] ?? sourceType;
}

export const AdminActivityMonitorPanel: React.FC<AdminActivityMonitorPanelProps> = ({
  managedUsers,
}) => {
  const [overview, setOverview] = useState<AdminActivityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // Deep-dive inspector modal state
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedUserFallback, setSelectedUserFallback] = useState<AdminUserActivitySummary | null>(null);
  const [detail, setDetail] = useState<AdminUserActivityDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorSubTab>('timeline');
  const [eventCatFilter, setEventCatFilter] = useState<EventCategoryFilter>('ALL');
  const [activeSnapshotIdx, setActiveSnapshotIdx] = useState(0);
  const [lightboxSnapshot, setLightboxSnapshot] = useState<UserScreenSnapshotRecord | null>(null);

  const pollFailuresRef = useRef(0);
  const [pollDelaySec, setPollDelaySec] = useState(60);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadOverview = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    try {
      const data = await adminFetchActivityOverview();
      setOverview(data);
      pollFailuresRef.current = 0;
      setPollDelaySec(60);
      return true;
    } catch (err) {
      pollFailuresRef.current += 1;
      setPollDelaySec(Math.round(nextMonitorPollDelayMs(pollFailuresRef.current) / 1000));
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลติดตามผู้ใช้งานได้');
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadUserDetail = useCallback(async (uid: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await adminFetchUserActivityDetail(uid);
      setDetail(data);
      setActiveSnapshotIdx(0);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'ไม่สามารถโหลดประวัติรายบุคคลได้');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  // Lightened polling for the 512MB server: overview only every 60s
  // (user detail/snapshots load on open + manual refresh, not per poll),
  // exponential backoff to 300s on failures, paused while tab hidden.
  useEffect(() => {
    if (!autoRefresh) return;
    let cancelled = false;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (document.visibilityState === 'hidden') {
          schedule();
          return;
        }
        void loadOverview(true).then(() => {
          if (!cancelled) schedule();
        });
      }, nextMonitorPollDelayMs(pollFailuresRef.current));
    };
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoRefresh, loadOverview]);

  // Tick so snapshot age labels stay honest between polls.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const openInspector = useCallback(
    (summary: AdminUserActivitySummary, initialTab: InspectorSubTab = 'timeline') => {
      setSelectedUserId(summary.userId);
      setSelectedUserFallback(summary);
      setInspectorTab(initialTab);
      setEventCatFilter('ALL');
      setDetail(null);
      setActiveSnapshotIdx(0);
      void loadUserDetail(summary.userId);
    },
    [loadUserDetail]
  );

  // Merge Firestore managedUsers with Express SQLite activity telemetry so EVERY user is visible
  const mergedUsers = useMemo<AdminUserActivitySummary[]>(() => {
    const byId = new Map<string, AdminUserActivitySummary>();
    for (const u of overview?.users ?? []) {
      byId.set(u.userId, u);
    }
    for (const mu of managedUsers) {
      const existing = byId.get(mu.id);
      if (existing) {
        byId.set(mu.id, {
          ...existing,
          displayName: mu.displayName || existing.displayName,
          email: mu.email || existing.email,
          role: mu.role || existing.role,
        });
      } else {
        byId.set(mu.id, {
          userId: mu.id,
          displayName: mu.displayName,
          email: mu.email,
          role: mu.role,
          liveStatus: 'OFFLINE',
          activityState: 'IDLE',
          currentModule: '',
          currentLabel: 'ยังไม่มีประวัติการใช้งาน',
          lastSeenAt: mu.lastLoginAt ?? null,
          totalActiveSec: 0,
          totalPausedSec: 0,
          totalPauseEvents: 0,
          totalExams: 0,
          completedExams: 0,
          inProgressExams: 0,
          totalGameRuns: 0,
          totalEvents: 0,
          integrityAlerts: 0,
          gameProfile: null,
          latestSnapshot: null,
        });
      }
    }

    const rank = (s: AdminUserActivitySummary['liveStatus']) => {
      if (s === 'IN_EXAM') return 0;
      if (s === 'IN_GAME') return 1;
      if (s === 'PAUSED') return 2;
      if (s === 'ONLINE') return 3;
      return 4;
    };

    return Array.from(byId.values()).sort((a, b) => {
      const rDiff = rank(a.liveStatus) - rank(b.liveStatus);
      if (rDiff !== 0) return rDiff;
      const tA = a.lastSeenAt ? Date.parse(a.lastSeenAt) : 0;
      const tB = b.lastSeenAt ? Date.parse(b.lastSeenAt) : 0;
      return tB - tA;
    });
  }, [managedUsers, overview]);

  const filteredUsers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return mergedUsers.filter((u) => {
      if (statusFilter === 'LIVE' && u.liveStatus === 'OFFLINE') return false;
      if (statusFilter === 'PAUSED' && u.liveStatus !== 'PAUSED' && u.totalPausedSec === 0) return false;
      if (statusFilter === 'INTEGRITY' && u.integrityAlerts <= 0) return false;
      if (statusFilter === 'HAS_SNAPSHOT' && !u.latestSnapshot) return false;
      if (q) {
        const hay = `${u.displayName} ${u.email} ${u.currentLabel} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mergedUsers, searchText, statusFilter]);

  const kpis = useMemo(() => {
    const total = mergedUsers.length;
    const onlineCount = mergedUsers.filter(
      (u) => u.liveStatus === 'ONLINE' || u.liveStatus === 'IN_EXAM' || u.liveStatus === 'IN_GAME'
    ).length;
    const pausedCount = mergedUsers.filter((u) => u.liveStatus === 'PAUSED').length;
    const snapshotCount = mergedUsers.filter((u) => Boolean(u.latestSnapshot)).length;
    const alertUsers = mergedUsers.filter((u) => u.integrityAlerts > 0).length;
    return { total, onlineCount, pausedCount, snapshotCount, alertUsers };
  }, [mergedUsers]);

  const filteredInspectorEvents = useMemo(() => {
    const list = detail?.events ?? [];
    if (eventCatFilter === 'ALL') return list;
    return list.filter((e) => e.category === eventCatFilter);
  }, [detail, eventCatFilter]);

  const activeSnapshot = detail?.snapshots?.[activeSnapshotIdx] ?? detail?.snapshots?.[0] ?? null;
  const inspectorProfile = (detail?.presence?.gameProfile ?? selectedUserFallback?.gameProfile ?? null) as
    | Record<string, unknown>
    | null;

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-[#0F4C81]">
            <Monitor className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              ติดตามผู้ใช้งานแบบเรียลไทม์ ประวัติการเล่น-การพัก และภาพหน้าจอล่าสุด
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              บันทึกครบทุกการเปลี่ยนหน้า การเล่นเกม การทำข้อสอบ การกดหยุดพัก/สลับแท็บ หลักฐานความซื่อสัตย์ และภาพหน้าจอล่าสุดของแต่ละบัญชี
              {overview?.generatedAt && (
                <span className="ml-2 text-slate-500">
                  · อัปเดตล่าสุด {formatDateTimeTh(overview.generatedAt)}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              autoRefresh
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            {autoRefresh
              ? `อัปเดตอัตโนมัติทุก ${pollDelaySec} วิ: เปิด`
              : 'อัปเดตอัตโนมัติ: ปิด'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'กำลังโหลด...' : 'รีเฟรชตอนนี้'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ผู้ใช้งานทั้งหมด</span>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{kpis.total}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">รวมทุกบัญชีในระบบ</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>กำลังใช้งาน / สอบ / เล่นเกม</span>
            <Activity className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">{kpis.onlineCount}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">เคลื่อนไหวภายใน 90 วินาที</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>กำลังพัก / แจ้งเตือนทุจริต</span>
            <PauseCircle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
            {kpis.pausedCount}
            <span className="ml-2 text-xs font-semibold text-red-600">
              · แจ้งเตือน {kpis.alertUsers} คน
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">หยุดพักข้อสอบหรือสลับหน้าจอ</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>มีภาพหน้าจอล่าสุดแล้ว</span>
            <Camera className="h-4 w-4 text-[#0F4C81]" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#0F4C81] tabular-nums">{kpis.snapshotCount}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">เก็บย้อนหลังสูงสุด 8 ภาพ/คน</div>
        </div>
      </div>

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[220px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="ค้นหาชื่อ อีเมล หรือหน้าจอที่กำลังเปิด..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: `ทั้งหมด (${mergedUsers.length})` },
              { key: 'LIVE', label: 'ออนไลน์ / กำลังเล่น' },
              { key: 'PAUSED', label: 'มีเวลาพัก' },
              { key: 'INTEGRITY', label: 'มีแจ้งเตือนทุจริต' },
              { key: 'HAS_SNAPSHOT', label: 'มีภาพหน้าจอ' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                statusFilter === f.key
                  ? 'bg-[#0F4C81] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* User Cards Grid with Latest Screen Snapshot */}
      {filteredUsers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          ไม่พบผู้ใช้งานตามเงื่อนไขที่เลือก
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredUsers.map((u) => {
            const st = liveStatusMeta(u.liveStatus);
            const hasValidSnap = isSafeSnapshotUrl(u.latestSnapshot?.imageDataUrl);
            return (
              <div
                key={u.userId}
                className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
              >
                <div>
                  {/* Card Top Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 p-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-bold text-slate-900">
                          {u.displayName || 'ไม่ระบุชื่อ'}
                        </h3>
                        <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {u.role}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">{u.email || u.userId}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${st.badgeClass}`}
                    >
                      {st.label}
                    </span>
                  </div>

                  {/* Latest Screen Snapshot Thumbnail */}
                  <div className="p-3.5 pb-2">
                    <div
                      onClick={() => openInspector(u, 'snapshots')}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') openInspector(u, 'snapshots');
                      }}
                      className="group relative aspect-video w-full cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                    >
                      {hasValidSnap && u.latestSnapshot ? (
                        <>
                          <img
                            src={u.latestSnapshot.imageDataUrl}
                            alt={`ภาพหน้าจอล่าสุดของ ${u.displayName}`}
                            className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-slate-900/75 px-2.5 py-1 text-[10px] text-white">
                            <span className="truncate">
                              {triggerReasonLabel(u.latestSnapshot.triggerReason)} · {u.latestSnapshot.screenLabel}
                            </span>
                            <span
                              className="ml-2 shrink-0 tabular-nums text-slate-200"
                              title={formatDateTimeTh(u.latestSnapshot.capturedAt)}
                            >
                              {snapshotAgeLabel(u.latestSnapshot.capturedAt, nowMs)}
                            </span>
                          </div>
                          {isSnapshotStaleWhileOnline(
                            u.liveStatus,
                            u.latestSnapshot.capturedAt,
                            nowMs
                          ) && (
                            <span className="absolute left-2 top-2 rounded-md bg-amber-500/90 px-2 py-0.5 text-[10px] font-bold text-white">
                              ออนไลน์ · ภาพไม่อัปเดต
                            </span>
                          )}
                          <div className="absolute right-2 top-2 rounded-md bg-slate-900/70 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                            <Maximize2 className="h-3.5 w-3.5" />
                          </div>
                        </>
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-400">
                          <Camera className="h-6 w-6" />
                          <span className="text-[11px]">
                            {isSnapshotStaleWhileOnline(u.liveStatus, null, nowMs)
                              ? 'ออนไลน์ · ยังไม่มีภาพหน้าจอ'
                              : 'ยังไม่มีภาพหน้าจอล่าสุด'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Current Screen & Last Seen */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-slate-700">
                        หน้าจอล่าสุด: <span className="text-slate-900">{u.currentLabel || '-'}</span>
                      </span>
                      <span className="shrink-0 text-slate-500 tabular-nums">
                        {u.lastSeenAt ? formatDateTimeTh(u.lastSeenAt) : 'ยังไม่เคยออนไลน์'}
                      </span>
                    </div>

                    {/* Play vs Pause & Activity Metrics */}
                    <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                        <div className="text-slate-500">เวลาใช้งาน / เล่นรวม</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          {formatDurationTh(u.totalActiveSec)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-amber-100 bg-amber-50/50 px-2.5 py-1.5">
                        <div className="text-amber-800">เวลาพักรวม ({u.totalPauseEvents} ครั้ง)</div>
                        <div className="mt-0.5 font-bold text-amber-900 tabular-nums">
                          {formatDurationTh(u.totalPausedSec)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                        <div className="text-slate-500">ประวัติเกม / ข้อสอบ</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          {u.totalGameRuns} เกม · {u.totalExams} สอบ
                        </div>
                      </div>
                      <div
                        className={`rounded-lg border px-2.5 py-1.5 ${
                          u.integrityAlerts > 0
                            ? 'border-red-200 bg-red-50'
                            : 'border-slate-100 bg-slate-50'
                        }`}
                      >
                        <div className={u.integrityAlerts > 0 ? 'text-red-700' : 'text-slate-500'}>
                          หลักฐานสลับจอ/ทุจริต
                        </div>
                        <div
                          className={`mt-0.5 font-bold tabular-nums ${
                            u.integrityAlerts > 0 ? 'text-red-800' : 'text-slate-900'
                          }`}
                        >
                          {u.integrityAlerts > 0 ? `${u.integrityAlerts} รายการ` : 'ปกติ (0)'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Footer CTA */}
                <div className="border-t border-slate-100 bg-slate-50/70 p-3">
                  <button
                    type="button"
                    onClick={() => openInspector(u, 'timeline')}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    ดูประวัติทุกอย่าง & ภาพหน้าจอ ({u.totalEvents} เหตุการณ์)
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Global Recent Activity Feed */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              ฟีดความเคลื่อนไหวล่าสุดรวมทุกผู้ใช้งาน (50 รายการล่าสุด)
            </h3>
            <p className="text-xs text-slate-500">
              คลิกชื่อผู้ใช้งานเพื่อเปิดดูรายละเอียด ภาพหน้าจอล่าสุด ประวัติเกม การสอบ และเวลาพักทั้งหมด
            </p>
          </div>
        </div>
        {!overview?.recentEvents?.length ? (
          <div className="py-8 text-center text-xs text-slate-500">
            ยังไม่มีบันทึกความเคลื่อนไหวในระบบ (ระบบจะบันทึกอัตโนมัติทันทีที่มีผู้ใช้งานเข้าหน้าต่าง ๆ)
          </div>
        ) : (
          <div className="mt-3 max-h-[360px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2 whitespace-nowrap">วัน-เวลา</th>
                  <th className="px-3 py-2 whitespace-nowrap">ผู้ใช้งาน</th>
                  <th className="px-3 py-2 whitespace-nowrap">หมวดหมู่</th>
                  <th className="px-3 py-2">กิจกรรม / รายละเอียด</th>
                  <th className="px-3 py-2 text-right whitespace-nowrap">เวลาเล่น / พัก</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.recentEvents.map((ev) => {
                  const cm = categoryMeta(ev.category);
                  const matchedUser = mergedUsers.find((m) => m.userId === ev.userId);
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeTh(ev.createdAt)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (matchedUser) openInspector(matchedUser, 'timeline');
                          }}
                          className="font-semibold text-[#0F4C81] hover:underline"
                        >
                          {ev.displayName || matchedUser?.displayName || ev.userId}
                        </button>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${cm.className}`}>
                          {cm.label}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{ev.title}</div>
                        {ev.detail && <div className="text-[11px] text-slate-500">{ev.detail}</div>}
                      </td>
                      <td className="px-3 py-2 text-right text-[11px] tabular-nums whitespace-nowrap">
                        {ev.durationSec > 0 && (
                          <span className="mr-1.5 text-emerald-700">เล่น {formatDurationTh(ev.durationSec)}</span>
                        )}
                        {ev.pausedSec > 0 && (
                          <span className="text-amber-700">พัก {formatDurationTh(ev.pausedSec)}</span>
                        )}
                        {ev.durationSec === 0 && ev.pausedSec === 0 && <span className="text-slate-400">-</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ==================== DEEP-DIVE USER INSPECTOR MODAL ==================== */}
      {selectedUserId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {detail?.presence?.displayName || selectedUserFallback?.displayName || selectedUserId}
                  </h3>
                  <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    {detail?.presence?.role || selectedUserFallback?.role || 'STUDENT'}
                  </span>
                  {selectedUserFallback && (
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        liveStatusMeta(selectedUserFallback.liveStatus).badgeClass
                      }`}
                    >
                      {liveStatusMeta(selectedUserFallback.liveStatus).label}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {detail?.presence?.email || selectedUserFallback?.email || '-'} · หน้าจอล่าสุด:{' '}
                  <span className="font-medium text-slate-800">
                    {detail?.presence?.currentLabel || selectedUserFallback?.currentLabel || '-'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={detailLoading}
                  onClick={() => void loadUserDetail(selectedUserId)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${detailLoading ? 'animate-spin' : ''}`} />
                  รีเฟรชข้อมูลคนนี้
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserId(null);
                    setDetail(null);
                    setLightboxSnapshot(null);
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  aria-label="ปิดหน้าต่าง"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {detailError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  {detailError}
                </div>
              )}

              {/* Summary KPI Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">เวลาใช้งาน/เล่นรวม</div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {formatDurationTh(
                      detail?.presence?.totalActiveSec ?? selectedUserFallback?.totalActiveSec ?? 0
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                  <div className="text-[11px] text-amber-800">เวลาพักรวม</div>
                  <div className="mt-1 text-base font-bold text-amber-900 tabular-nums">
                    {formatDurationTh(
                      detail?.presence?.totalPausedSec ?? selectedUserFallback?.totalPausedSec ?? 0
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">จำนวนครั้งที่พัก</div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {detail?.presence?.totalPauseEvents ?? selectedUserFallback?.totalPauseEvents ?? 0} ครั้ง
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                  <div className="text-[11px] text-emerald-800">รอบเล่นเกมทั้งหมด</div>
                  <div className="mt-1 text-base font-bold text-emerald-900 tabular-nums">
                    {detail?.gameRuns?.length ?? selectedUserFallback?.totalGameRuns ?? 0} รอบ
                  </div>
                </div>
                <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3">
                  <div className="text-[11px] text-indigo-800">ชุดข้อสอบทั้งหมด</div>
                  <div className="mt-1 text-base font-bold text-indigo-900 tabular-nums">
                    {detail?.examSessions?.length ?? selectedUserFallback?.totalExams ?? 0} ชุด
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">โปรไฟล์เกม Arena</div>
                  <div className="mt-1 text-xs font-bold text-slate-900 tabular-nums">
                    {inspectorProfile
                      ? `Lv.${Math.floor(Math.max(0, Number(inspectorProfile.xp ?? 0)) / 150) + 1} · ${Number(inspectorProfile.coins ?? 0)} เหรียญ`
                      : 'ยังไม่ได้เล่นเกม'}
                  </div>
                  {inspectorProfile && (
                    <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                      หอคอยชั้น {Number(inspectorProfile.bestTowerFloor ?? 0)} · จับคู่{' '}
                      {Number(inspectorProfile.bestMatchScore ?? 0)}
                    </div>
                  )}
                </div>
              </div>

              {/* Latest Screen Snapshot Viewer + Filmstrip */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Camera className="h-4 w-4 text-[#0F4C81]" />
                    ภาพหน้าจอล่าสุด ({detail?.snapshots?.length ?? 0} ภาพที่บันทึกไว้)
                  </div>
                  {activeSnapshot && isSafeSnapshotUrl(activeSnapshot.imageDataUrl) && (
                    <button
                      type="button"
                      onClick={() => setLightboxSnapshot(activeSnapshot)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      ขยายเต็มจอ
                    </button>
                  )}
                </div>

                {detailLoading && !detail ? (
                  <div className="mt-3 flex h-56 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs text-slate-500">
                    กำลังโหลดภาพหน้าจอและประวัติทั้งหมด...
                  </div>
                ) : activeSnapshot && isSafeSnapshotUrl(activeSnapshot.imageDataUrl) ? (
                  <div className="mt-3 space-y-3">
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                      <img
                        src={activeSnapshot.imageDataUrl}
                        alt={`ภาพหน้าจอ ${activeSnapshot.screenLabel}`}
                        onClick={() => setLightboxSnapshot(activeSnapshot)}
                        className="mx-auto max-h-[380px] w-full cursor-zoom-in object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <div>
                        <span className="font-semibold text-slate-900">{activeSnapshot.screenLabel}</span>
                        <span className="ml-2 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px]">
                          {triggerReasonLabel(activeSnapshot.triggerReason)}
                        </span>
                      </div>
                      <div className="tabular-nums text-slate-500">
                        {snapshotAgeLabel(activeSnapshot.capturedAt, nowMs)} · บันทึกเมื่อ{' '}
                        {formatDateTimeTh(activeSnapshot.capturedAt)} · ขนาดจอ{' '}
                        {activeSnapshot.viewportWidth}×{activeSnapshot.viewportHeight}
                      </div>
                    </div>

                    {/* Filmstrip of recent snapshots */}
                    {(detail?.snapshots?.length ?? 0) > 1 && (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {detail!.snapshots.map((snap, idx) => (
                          <button
                            key={snap.id}
                            type="button"
                            onClick={() => setActiveSnapshotIdx(idx)}
                            className={`relative w-32 shrink-0 overflow-hidden rounded-md border-2 text-left ${
                              idx === activeSnapshotIdx
                                ? 'border-[#0F4C81] ring-2 ring-[#0F4C81]/20'
                                : 'border-slate-200 opacity-80 hover:opacity-100'
                            }`}
                          >
                            {isSafeSnapshotUrl(snap.imageDataUrl) && (
                              <img
                                src={snap.imageDataUrl}
                                alt={snap.screenLabel}
                                className="aspect-video w-full object-cover object-top"
                              />
                            )}
                            <div className="truncate bg-slate-900/80 px-1.5 py-0.5 text-[10px] text-white tabular-nums">
                              #{idx + 1} · {formatDateTimeTh(snap.capturedAt).slice(-8)}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 flex h-36 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-500">
                    <Camera className="h-5 w-5 text-slate-400" />
                    ยังไม่มีภาพหน้าจอสำหรับบัญชีนี้ (จะบันทึกอัตโนมัติเมื่อผู้ใช้งานเปิดหน้าต่าง ๆ)
                  </div>
                )}
              </div>

              {/* Inspector Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
                {(
                  [
                    { key: 'timeline', label: `ไทม์ไลน์ทุกกิจกรรม (${detail?.events?.length ?? 0})`, icon: Clock },
                    { key: 'games', label: `ประวัติการเล่นเกม (${detail?.gameRuns?.length ?? 0})`, icon: Gamepad2 },
                    { key: 'coins', label: `บัญชีเหรียญละเอียด (${detail?.coinLedger?.length ?? 0})`, icon: Coins },
                    { key: 'exams', label: `ประวัติการสอบ & เวลาพัก (${detail?.examSessions?.length ?? 0})`, icon: FileSpreadsheet },
                    { key: 'snapshots', label: `แกลเลอรีภาพหน้าจอ (${detail?.snapshots?.length ?? 0})`, icon: Camera },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setInspectorTab(t.key)}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                        inspectorTab === t.key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Sub-tab 1: Complete Activity Timeline */}
              {inspectorTab === 'timeline' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: 'ALL', label: 'ทั้งหมด' },
                        { key: 'GAME', label: 'เล่นเกม' },
                        { key: 'EXAM', label: 'ทำข้อสอบ' },
                        { key: 'PAUSE', label: 'พัก / หยุดชั่วคราว' },
                        { key: 'INTEGRITY', label: 'ทุจริต / สลับจอ' },
                        { key: 'NAV', label: 'เปลี่ยนหน้า' },
                        { key: 'AUTH', label: 'เข้า-ออกระบบ' },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => setEventCatFilter(cat.key)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                          eventCatFilter === cat.key
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {filteredInspectorEvents.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                      ยังไม่มีเหตุการณ์ในหมวดหมู่นี้
                    </div>
                  ) : (
                    <div className="max-h-[380px] overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">วัน-เวลา</th>
                            <th className="px-3 py-2 whitespace-nowrap">หมวดหมู่</th>
                            <th className="px-3 py-2">รายละเอียดกิจกรรม</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">เวลาใช้งาน / เวลาพัก</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredInspectorEvents.map((ev) => {
                            const cm = categoryMeta(ev.category);
                            return (
                              <tr key={ev.id} className="hover:bg-slate-50">
                                <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                  {formatDateTimeTh(ev.createdAt)}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span
                                    className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${cm.className}`}
                                  >
                                    {cm.label}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="font-medium text-slate-900">{ev.title}</div>
                                  {ev.detail && (
                                    <div className="text-[11px] text-slate-500">{ev.detail}</div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right text-[11px] tabular-nums whitespace-nowrap">
                                  {ev.durationSec > 0 && (
                                    <span className="mr-1.5 font-medium text-emerald-700">
                                      เล่น {formatDurationTh(ev.durationSec)}
                                    </span>
                                  )}
                                  {ev.pausedSec > 0 && (
                                    <span className="font-medium text-amber-700">
                                      พัก {formatDurationTh(ev.pausedSec)}
                                    </span>
                                  )}
                                  {ev.durationSec === 0 && ev.pausedSec === 0 && (
                                    <span className="text-slate-400">-</span>
                                  )}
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

              {/* Sub-tab 2: Game Arena Run History */}
              {inspectorTab === 'games' && (
                <div>
                  {!detail?.gameRuns?.length ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                      ยังไม่มีประวัติการเล่นเกมใน Game Arena
                    </div>
                  ) : (
                    <div className="max-h-[380px] overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">เวลาจบเกม</th>
                            <th className="px-3 py-2 whitespace-nowrap">โหมดเกม</th>
                            <th className="px-3 py-2">ด่าน / ชื่อเกม</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">คะแนน / แม่นยำ</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">คอมโบ / ชั้น / ดาว</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">เวลาเล่น</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">รางวัล</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.gameRuns.map((run) => (
                            <tr key={run.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                {formatDateTimeTh(run.completedAt)}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  <Trophy className="h-3 w-3" />
                                  {gameModeLabel(run.gameMode)}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-900">
                                {run.title}
                                <span
                                  className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    run.victory
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {run.victory ? 'ผ่าน/ชนะ' : 'จบรอบ'}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-slate-900">{run.score}</span>
                                {run.totalItems > 0 && (
                                  <span className="text-slate-500"> / {run.totalItems}</span>
                                )}
                                <span className="ml-1.5 text-indigo-700">({run.accuracy}%)</span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-slate-700">
                                Combo x{run.maxCombo}
                                {run.floorsCleared > 0 && ` · ชั้น ${run.floorsCleared}`}
                                {run.starsEarned > 0 && ` · ${run.starsEarned}★`}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-slate-700">
                                {formatDurationTh(run.activeSec)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-amber-800">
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

              {/* Sub-tab 2B: Detailed Coin Ledger for Admin Audit */}
              {inspectorTab === 'coins' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                      <div className="text-[11px] font-medium text-emerald-800">เหรียญที่ได้รับรวมทั้งหมด</div>
                      <div className="mt-1 font-mono text-lg font-bold text-emerald-900 tabular-nums">
                        +{detail?.coinSummary?.totalEarned ?? 0} เหรียญ
                      </div>
                    </div>
                    <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
                      <div className="text-[11px] font-medium text-rose-800">เหรียญที่ใช้จ่ายรวม</div>
                      <div className="mt-1 font-mono text-lg font-bold text-rose-900 tabular-nums">
                        -{detail?.coinSummary?.totalSpent ?? 0} เหรียญ
                      </div>
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                      <div className="text-[11px] font-medium text-amber-900">ยอดสุทธิจากบัญชี (Net)</div>
                      <div className="mt-1 font-mono text-lg font-bold text-amber-950 tabular-nums">
                        {(detail?.coinSummary?.netCoins ?? 0) >= 0 ? '+' : ''}
                        {detail?.coinSummary?.netCoins ?? 0} เหรียญ
                      </div>
                    </div>
                  </div>

                  {detail?.coinSummary?.earnedBySource &&
                    Object.keys(detail.coinSummary.earnedBySource).length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                        <div className="text-xs font-bold text-slate-800">
                          สรุปเหรียญที่ได้รับแยกตามแหล่งที่มา
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {Object.entries(detail.coinSummary.earnedBySource)
                            .sort((a, b) => b[1] - a[1])
                            .map(([src, coins]) => (
                              <div
                                key={src}
                                className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="font-medium text-slate-700">
                                  {coinSourceLabel(src)}
                                </span>
                                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                                  +{coins} เหรียญ
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}

                  {!detail?.coinLedger?.length ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                      ยังไม่มีรายการเดินบัญชีเหรียญสำหรับผู้ใช้งานนี้
                    </div>
                  ) : (
                    <div className="max-h-[380px] overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">วัน-เวลา</th>
                            <th className="px-3 py-2">รายการ / แหล่งที่มา</th>
                            <th className="px-3 py-2">รายละเอียดเหรียญย่อย</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">เหรียญ</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">XP</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">คงเหลือ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.coinLedger.map((entry) => {
                            const isEarn = entry.direction === 'EARN';
                            return (
                              <tr key={entry.id} className="hover:bg-slate-50">
                                <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap align-top">
                                  {formatDateTimeTh(entry.createdAt)}
                                </td>
                                <td className="px-3 py-2 align-top">
                                  <div className="flex items-center gap-1.5 font-medium text-slate-900">
                                    {isEarn ? (
                                      <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                    ) : (
                                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                                    )}
                                    <span>{entry.sourceLabel}</span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500">
                                    {coinSourceLabel(entry.sourceType)}
                                    {entry.detail ? ` · ${entry.detail}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-2 align-top">
                                  {entry.breakdown && entry.breakdown.length > 0 ? (
                                    <div className="space-y-0.5 text-[11px] text-slate-600">
                                      {entry.breakdown.map((b, i) => (
                                        <div key={i} className="flex items-center justify-between gap-2">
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
                                    <span className="text-[11px] text-slate-400">-</span>
                                  )}
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap align-top ${
                                    isEarn ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {entry.deltaCoins > 0 ? `+${entry.deltaCoins}` : entry.deltaCoins}
                                </td>
                                <td className="px-3 py-2 text-right font-mono text-[11px] text-indigo-700 tabular-nums whitespace-nowrap align-top">
                                  {entry.deltaXp > 0 ? `+${entry.deltaXp}` : '-'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap align-top">
                                  {entry.balanceAfter}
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

              {/* Sub-tab 3: Exam Sessions with Play Time, Pause Time & Integrity */}
              {inspectorTab === 'exams' && (
                <div>
                  {!detail?.examSessions?.length ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                      ยังไม่มีประวัติการทำข้อสอบในระบบ
                    </div>
                  ) : (
                    <div className="max-h-[380px] overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2 whitespace-nowrap">เริ่มสอบ / อัปเดต</th>
                            <th className="px-3 py-2">ชุดข้อสอบ</th>
                            <th className="px-3 py-2 whitespace-nowrap">สถานะ</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">คะแนน</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">เวลาทำข้อสอบ</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">เวลาพักเบรก</th>
                            <th className="px-3 py-2 text-right whitespace-nowrap">ความซื่อสัตย์</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.examSessions.map((ex) => (
                            <tr key={ex.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                {formatDateTimeTh(ex.completedAt || ex.updatedAt || ex.startedAt)}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-medium text-slate-900">{ex.title}</div>
                                <div className="text-[11px] text-slate-500">
                                  โหมด {ex.mode} · ทำแล้ว {ex.answeredCount}/{ex.totalQuestions} ข้อ
                                </div>
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    ex.status === 'completed'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : ex.isPaused
                                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                                      : 'border-indigo-200 bg-indigo-50 text-indigo-800'
                                  }`}
                                >
                                  {ex.status === 'completed'
                                    ? 'ส่งข้อสอบแล้ว'
                                    : ex.isPaused
                                    ? 'กำลังพักชั่วคราว'
                                    : 'กำลังทำข้อสอบ'}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                <span className="font-bold text-slate-900">
                                  {ex.score}/{ex.totalQuestions}
                                </span>
                                <span className="ml-1 text-indigo-700">({ex.accuracy}%)</span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-slate-800">
                                {formatDurationTh(ex.elapsedSec)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-amber-800">
                                {formatDurationTh(ex.pausedDurationSec)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                {ex.integrityAlertCount > 0 ? (
                                  <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                                    <ShieldAlert className="h-3 w-3" />
                                    พบ {ex.integrityAlertCount} จุด
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-emerald-700">ปกติ</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tab 4: Full Snapshot Gallery */}
              {inspectorTab === 'snapshots' && (
                <div>
                  {!detail?.snapshots?.length ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
                      ยังไม่มีภาพหน้าจอที่บันทึกไว้สำหรับบัญชีนี้
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {detail.snapshots.map((snap, idx) => (
                        <div
                          key={snap.id}
                          className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                        >
                          {isSafeSnapshotUrl(snap.imageDataUrl) && (
                            <img
                              src={snap.imageDataUrl}
                              alt={snap.screenLabel}
                              onClick={() => setLightboxSnapshot(snap)}
                              className="aspect-video w-full cursor-zoom-in object-cover object-top"
                            />
                          )}
                          <div className="flex items-center justify-between gap-2 border-t border-slate-100 p-2.5 text-xs">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                #{idx + 1} · {snap.screenLabel}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {triggerReasonLabel(snap.triggerReason)} ·{' '}
                                {formatDateTimeTh(snap.capturedAt)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setLightboxSnapshot(snap)}
                              className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              ขยายดู
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox for Screen Snapshot */}
      {lightboxSnapshot && isSafeSnapshotUrl(lightboxSnapshot.imageDataUrl) && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-950/90 p-4"
          onClick={() => setLightboxSnapshot(null)}
        >
          <div
            className="flex w-full max-w-6xl items-center justify-between pb-3 text-xs text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <span className="font-bold">{lightboxSnapshot.screenLabel}</span>
              <span className="ml-2 text-slate-300">
                ({triggerReasonLabel(lightboxSnapshot.triggerReason)}) · บันทึกเมื่อ{' '}
                {formatDateTimeTh(lightboxSnapshot.capturedAt)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLightboxSnapshot(null)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 font-medium text-white hover:bg-white/25"
            >
              <X className="h-4 w-4" />
              ปิดภาพขยาย
            </button>
          </div>
          <img
            src={lightboxSnapshot.imageDataUrl}
            alt={lightboxSnapshot.screenLabel}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-lg border border-white/20 object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
