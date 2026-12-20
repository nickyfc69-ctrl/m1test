import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Columns2,
  EyeOff,
  Keyboard,
  Lock,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Zap,
} from 'lucide-react';
import {
  ExamIntegritySummary,
  IntegrityEvidenceEvent,
  IntegrityEvidenceType,
} from '../types/exam';
import { formatDateTimeTh } from '../lib/storageEngine';

export const INTEGRITY_EVENT_LABELS: Record<IntegrityEvidenceType, string> = {
  tab_switch: 'สลับหน้าจอ / ออกจากหน้าสอบ',
  tab_return: 'กลับเข้าหน้าสอบ',
  copy_attempt: 'พยายามคัดลอกโจทย์ / คลิกขวา',
  paste_attempt: 'วางข้อความจากภายนอก (Paste)',
  shortcut_attempt: 'ปุ่มลัดต้องสงสัย (แคปจอ / DevTools / พิมพ์)',
  split_screen_resize: 'ย่อหน้าต่าง / แบ่งครึ่งหน้าจอ',
  fullscreen_exit: 'ออกจากโหมดเต็มจอ',
  switch_after_reveal_attempt: 'พยายามเปลี่ยนคำตอบหลังเฉลย',
  rapid_guess: 'ตอบเร็วผิดปกติ (≤4 วิ/ข้อ)',
  idle_lock: 'ล็อกอัตโนมัติ (นิ่งเกิน 5 นาที)',
  violation_lock: 'ล็อกอัตโนมัติ (สลับจอครบ 3 ครั้ง)',
};

function renderEventIcon(type: IntegrityEvidenceType): React.ReactNode {
  switch (type) {
    case 'tab_switch':
    case 'tab_return':
      return <EyeOff className="h-3.5 w-3.5 shrink-0" />;
    case 'copy_attempt':
      return <ClipboardCopy className="h-3.5 w-3.5 shrink-0" />;
    case 'paste_attempt':
      return <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />;
    case 'shortcut_attempt':
      return <Keyboard className="h-3.5 w-3.5 shrink-0" />;
    case 'split_screen_resize':
      return <Columns2 className="h-3.5 w-3.5 shrink-0" />;
    case 'fullscreen_exit':
      return <Maximize2 className="h-3.5 w-3.5 shrink-0" />;
    case 'switch_after_reveal_attempt':
      return <Lock className="h-3.5 w-3.5 shrink-0" />;
    case 'rapid_guess':
      return <Zap className="h-3.5 w-3.5 shrink-0" />;
    case 'idle_lock':
    case 'violation_lock':
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" />;
  }
}

export function formatBangkokTimeOnly(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return formatDateTimeTh(iso);
  }
}

export function countIntegrityEvidenceItems(integrity?: ExamIntegritySummary): number {
  if (!integrity) return 0;
  const logLen = integrity.evidenceLog?.length ?? 0;
  if (logLen > 0) return logLen;
  return (
    (integrity.tabSwitchCount ?? 0) +
    (integrity.copyAttemptCount ?? 0) +
    (integrity.pasteAttemptCount ?? 0) +
    (integrity.shortcutAttemptCount ?? 0) +
    (integrity.splitScreenCount ?? 0) +
    (integrity.switchAfterRevealAttemptCount ?? 0) +
    (integrity.fullscreenExitCount ?? 0)
  );
}

interface IntegrityEvidencePanelProps {
  integrity: ExamIntegritySummary;
  sessionTitle?: string;
  defaultExpanded?: boolean;
  compact?: boolean;
}

export const IntegrityEvidencePanel: React.FC<IntegrityEvidencePanelProps> = ({
  integrity,
  sessionTitle,
  defaultExpanded = false,
  compact = false,
}) => {
  const events: IntegrityEvidenceEvent[] = Array.isArray(integrity.evidenceLog)
    ? integrity.evidenceLog
    : [];
  const [expanded, setExpanded] = useState<boolean>(
    defaultExpanded || (events.length > 0 && integrity.integrityLevel === 'WARNING')
  );

  const pasteCount = integrity.pasteAttemptCount ?? 0;
  const shortcutCount = integrity.shortcutAttemptCount ?? 0;
  const splitScreenCount = integrity.splitScreenCount ?? 0;
  const switchAfterRevealCount = integrity.switchAfterRevealAttemptCount ?? 0;
  const awayTotalSec = integrity.awayTotalSec ?? 0;

  const containerTone =
    integrity.integrityLevel === 'WARNING'
      ? 'border-red-200 bg-red-50/60'
      : integrity.integrityLevel === 'NOTICE'
        ? 'border-amber-200 bg-amber-50/60'
        : 'border-emerald-200 bg-emerald-50/50';

  const statusTextClass =
    integrity.integrityLevel === 'WARNING'
      ? 'text-red-700'
      : integrity.integrityLevel === 'NOTICE'
        ? 'text-amber-800'
        : 'text-emerald-800';

  return (
    <div className={`rounded-xl border ${containerTone} ${compact ? 'p-3.5' : 'p-4'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          {integrity.integrityLevel === 'CLEAN' ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
          ) : (
            <ShieldAlert
              className={`h-4 w-4 shrink-0 ${
                integrity.integrityLevel === 'WARNING' ? 'text-red-600' : 'text-amber-700'
              }`}
            />
          )}
          <span>
            รายงานความโปร่งใสและหลักฐานระหว่างสอบ
            {sessionTitle ? ` · ${sessionTitle}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className={`font-mono font-bold ${statusTextClass}`}>
            {integrity.integrityLevel === 'CLEAN'
              ? 'ปกติ (CLEAN)'
              : integrity.integrityLevel === 'NOTICE'
                ? 'ควรตรวจสอบ (NOTICE)'
                : 'พบความเสี่ยง (WARNING)'}
          </span>
          {events.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
            >
              <span>
                {expanded
                  ? `ซ่อนบันทึกหลักฐาน (${events.length})`
                  : `ดูบันทึกหลักฐาน (${events.length} เหตุการณ์)`}
              </span>
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Crisp Key-Value Counter Summary */}
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-700">
        <span>
          สลับหน้าจอ:{' '}
          <strong
            className={`font-mono tabular-nums ${
              integrity.tabSwitchCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {integrity.tabSwitchCount} ครั้ง
          </strong>
          {awayTotalSec > 0 && (
            <span className="ml-1 font-mono text-[11px] text-red-700 tabular-nums">
              (หายไปรวม {awayTotalSec} วิ)
            </span>
          )}
        </span>
        <span>
          คัดลอก/คลิกขวา:{' '}
          <strong
            className={`font-mono tabular-nums ${
              integrity.copyAttemptCount > 0 ? 'text-amber-800' : 'text-slate-900'
            }`}
          >
            {integrity.copyAttemptCount} ครั้ง
          </strong>
        </span>
        {pasteCount > 0 && (
          <span>
            วางข้อความ (Paste):{' '}
            <strong className="font-mono text-red-700 tabular-nums">{pasteCount} ครั้ง</strong>
          </span>
        )}
        {shortcutCount > 0 && (
          <span>
            ปุ่มลัด/แคปจอ/DevTools:{' '}
            <strong className="font-mono text-red-700 tabular-nums">{shortcutCount} ครั้ง</strong>
          </span>
        )}
        {splitScreenCount > 0 && (
          <span>
            แบ่งครึ่งจอ (Split-Screen):{' '}
            <strong className="font-mono text-red-700 tabular-nums">{splitScreenCount} ครั้ง</strong>
          </span>
        )}
        {switchAfterRevealCount > 0 && (
          <span>
            พยายามเปลี่ยนคำตอบหลังเฉลย:{' '}
            <strong className="font-mono text-red-700 tabular-nums">
              {switchAfterRevealCount} ครั้ง
            </strong>
          </span>
        )}
        {integrity.fullscreenExitCount > 0 && (
          <span>
            ออกจากเต็มจอ:{' '}
            <strong className="font-mono text-amber-800 tabular-nums">
              {integrity.fullscreenExitCount} ครั้ง
            </strong>
          </span>
        )}
        <span>
          ตอบเร็วผิดปกติ (≤4 วิ):{' '}
          <strong className="font-mono tabular-nums">{integrity.rapidGuessCount} ข้อ</strong>
        </span>
      </div>

      {(integrity.idleLocked || integrity.violationLocked) && (
        <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold text-red-700">
          {integrity.idleLocked && (
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" />
              ล็อกอัตโนมัติ (ไม่มีกิจกรรมครบ 5 นาที)
            </span>
          )}
          {integrity.violationLocked && (
            <span className="inline-flex items-center gap-1">
              <ShieldAlert className="h-3.5 w-3.5" />
              ล็อกอัตโนมัติ (สลับจอ/ออกเต็มจอครบ 3 ครั้ง)
            </span>
          )}
        </div>
      )}

      {integrity.notes && integrity.notes.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
          {integrity.notes.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      )}

      {/* Timestamped Forensic Evidence Log */}
      {expanded && events.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700">
            <span>บันทึกหลักฐานเหตุการณ์ตามเวลาจริง (เวลาประเทศไทย GMT+7)</span>
            <span className="font-mono text-slate-500 tabular-nums">ทั้งหมด {events.length} รายการ</span>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {events.map((ev) => {
              const rowTone =
                ev.severity === 'high'
                  ? 'text-red-700'
                  : ev.severity === 'warning'
                    ? 'text-amber-800'
                    : 'text-slate-700';
              return (
                <div
                  key={ev.id}
                  className="grid grid-cols-1 gap-1 px-3 py-2 text-xs sm:grid-cols-12 sm:items-center sm:gap-2"
                >
                  <div className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums sm:col-span-2">
                    {formatBangkokTimeOnly(ev.at)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-700 tabular-nums sm:col-span-2">
                    {ev.questionIndex ? `ข้อ ${ev.questionIndex}` : 'ทั้งชุด'}
                    {ev.questionCode ? ` · ${ev.questionCode}` : ''}
                  </div>
                  <div className={`flex items-center gap-1.5 font-semibold sm:col-span-3 ${rowTone}`}>
                    {renderEventIcon(ev.type)}
                    <span className="truncate">{INTEGRITY_EVENT_LABELS[ev.type]}</span>
                  </div>
                  <div className="text-[11px] leading-relaxed text-slate-700 sm:col-span-5">
                    <span>{ev.detail}</span>
                    {typeof ev.durationAwaySec === 'number' && ev.durationAwaySec > 0 && (
                      <span className="ml-2 inline-flex items-center gap-0.5 font-mono font-bold text-red-700 tabular-nums">
                        <Timer className="h-3 w-3" />
                        {ev.durationAwaySec} วิ
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-start gap-1.5 border-t border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              หลักฐานถูกบันทึกเวลาบนเซิร์ฟเวอร์อัตโนมัติ (ไม่สามารถลบย้อนหลังได้) เพื่อใช้ประกอบการทบทวนกับนักเรียนและผู้ปกครองอย่างเป็นธรรม
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
