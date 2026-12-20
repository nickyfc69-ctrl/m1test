import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Loader2, Sparkles, Timer } from 'lucide-react';
import { CHOICE_LABELS } from '../../types/exam';
import type { IllustrationType } from '../../types/exam';
import { QuestionIllustration } from '../QuestionIllustration';
import {
  fetchMatchState,
  pvpSubjectLabel,
  serverTimeToMillis,
  submitAnswer,
  usePowerup,
} from '../../lib/pvpQuestions';
import type {
  PvpCurrentQuestion,
  PvpMatchState,
  PvpPowerupType,
  SubmitAnswerResult,
} from '../../lib/pvpQuestions';
import { loadShopState } from '../../lib/gameShop';
import { ensureEconomyWithLegacyImport, loadCachedEconomy } from '../../lib/economyClient';
import {
  playClickSound,
  playCorrectChime,
  playPowerUpSound,
  playTickUrgent,
  playWrongBuzz,
  playMatchStartSound,
  playRoundChangeSound,
  playStreakSound,
  playTimeoutSound,
} from '../../lib/gameSoundFx';

/**
 * Gameplay ร่วมของทุกโหมดแข่งแบบ server-authoritative
 *
 * - ดึง state จากเซิร์ฟเวอร์ทุก ~1.5 วินาที (poll) คำถามปัจจุบันมาจาก
 *   state.currentQuestion เท่านั้น ไม่มีเฉลยฝั่ง client
 * - นับถอยหลังจาก me.deadlineAt โดยชดเชยเวลาด้วย serverNow offset
 * - ตอบผ่าน submitAnswer เซิร์ฟเวอร์ตรวจ/ให้คะแนน แล้วจึงโชว์เฉลยจาก response
 * - หมดเวลา ส่ง choiceIndex -1 ครั้งเดียวต่อข้อ กันกดซ้ำด้วย ref guard
 * - power-up เซิร์ฟเวอร์หักไอเทมใน inventory จริงเอง client ไม่หักในเครื่อง
 *   จำนวนคงเหลือแสดงจาก economy /me (cache ล่าสุดระหว่างรอ)
 * - หลุดการเชื่อมต่อ/รีเฟรช: state ล่าสุดจากเซิร์ฟเวอร์กู้ข้อปัจจุบันให้เอง
 */

const POLL_MS = 1500;
const REVEAL_MS = 1600;

/** Server payload for the current question, including its illustration. */
type PvpQuestionWithIllustration = PvpCurrentQuestion & {
  illustration_type?: IllustrationType;
  illustration_data?: Record<string, unknown> | null;
};

interface Reveal {
  question: PvpCurrentQuestion;
  selected: number;
  result: SubmitAnswerResult;
}

export interface ServerMatchPlayProps {
  matchId: string;
  /** uid ของผู้เล่น สำหรับแสดงจำนวนไอเทมจากเซิร์ฟเวอร์ */
  userId: string;
  /** state ตั้งต้นจาก create/join ถ้ามี ลดการกระพริบรอโหลด */
  initialState?: PvpMatchState | null;
  /** ส่วนแสดงเหนือคำถาม เช่น สกอร์บอร์ด/อันดับสด รับ state ล่าสุด */
  extras?: (state: PvpMatchState) => React.ReactNode;
  /** หน้าผลการแข่งขันเมื่อ status = finished (ไม่ส่งมาใช้ตารางอันดับเริ่มต้น) */
  renderResult?: (state: PvpMatchState) => React.ReactNode;
  /** แจ้ง parent ทุกครั้งที่ state เปลี่ยน (เช่น บันทึกภารกิจรายวัน/เหรียญรางวัล) */
  onState?: (state: PvpMatchState) => void;
  waitingText?: string;
}

export const ServerMatchPlay: React.FC<ServerMatchPlayProps> = ({
  matchId,
  userId,
  initialState,
  extras,
  renderResult,
  onState,
  waitingText,
}) => {
  const [state, setState] = useState<PvpMatchState | null>(initialState ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [powerupBusy, setPowerupBusy] = useState<PvpPowerupType | null>(null);
  const [hiddenChoices, setHiddenChoices] = useState<number[]>([]);
  const [inventory, setInventory] = useState<{ fifty: number; extraTime: number }>({
    fifty: 0,
    extraTime: 0,
  });
  const [timeLeft, setTimeLeft] = useState<number | null>(null);

  /** serverNow - Date.now() ณ ตอนรับ state ใช้ชดเชยนาฬิกาเครื่องผู้เล่น */
  const serverOffsetRef = useRef(0);
  const stateRef = useRef<PvpMatchState | null>(initialState ?? null);
  const revealRef = useRef<Reveal | null>(null);
  const submittingRef = useRef(false);
  /** ข้อที่ส่งคำตอบไปแล้ว (matchId:index) กันส่งซ้ำ/หมดเวลาซ้ำ */
  const answeredRef = useRef<Set<string>>(new Set());
  const revealTimerRef = useRef<number | null>(null);
  const hiddenForIndexRef = useRef<number | null>(null);
  const lastTickSecondRef = useRef<number | null>(null);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  const applyState = useCallback((next: PvpMatchState) => {
    const serverNow = serverTimeToMillis(next.serverNow);
    if (serverNow !== null) serverOffsetRef.current = serverNow - Date.now();
    stateRef.current = next;
    setState(next);
    setLoadError(null);
    // เปลี่ยนข้อแล้ว ล้างตัวเลือกที่ 50:50 ตัดไว้ของข้อก่อน
    const currentIndex = next.currentQuestion?.index ?? next.me.currentIndex;
    if (hiddenForIndexRef.current !== null && hiddenForIndexRef.current !== currentIndex) {
      hiddenForIndexRef.current = null;
      setHiddenChoices([]);
    }
    onStateRef.current?.(next);
  }, []);

  const applyInventoryCounts = useCallback((fifty: number, extraTime: number) => {
    setInventory({ fifty: Math.max(0, fifty), extraTime: Math.max(0, extraTime) });
  }, []);

  /** แสดงจำนวนจาก cache ก่อน แล้วดึงยอดจริงจากเซิร์ฟเวอร์ (economy /me) */
  const refreshInventory = useCallback(async () => {
    const cached = loadCachedEconomy(userId);
    if (cached) {
      applyInventoryCounts(cached.inventory.powerups.fifty, cached.inventory.powerups.extraTime);
    } else {
      try {
        const shop = loadShopState(userId);
        applyInventoryCounts(shop.powerups.fifty ?? 0, shop.powerups.extraTime ?? 0);
      } catch {
        // แสดงจำนวนเดิมระหว่างรอเซิร์ฟเวอร์
      }
    }
    try {
      const { state: economy } = await ensureEconomyWithLegacyImport(userId);
      applyInventoryCounts(
        economy.inventory.powerups.fifty,
        economy.inventory.powerups.extraTime
      );
    } catch {
      // ออฟไลน์: ใช้ cache ล่าสุดจากเซิร์ฟเวอร์แสดงต่อไป
    }
  }, [userId, applyInventoryCounts]);

  useEffect(() => {
    void refreshInventory();
  }, [refreshInventory]);

  // แมตช์จบ: sync กระเป๋าเหรียญ/XP จากเซิร์ฟเวอร์ (รางวัลแมตช์เซิร์ฟเวอร์ให้เอง)
  const economySyncedOnFinishRef = useRef(false);
  useEffect(() => {
    if (state?.status !== 'finished' || economySyncedOnFinishRef.current) return;
    economySyncedOnFinishRef.current = true;
    void refreshInventory();
  }, [state?.status, refreshInventory]);

  // แจ้ง parent ด้วย state ตั้งต้นทันที (อันดับสด/สกอร์บอร์ดไม่ต้องรอ poll แรก)
  const initialAppliedRef = useRef(false);
  useEffect(() => {
    if (initialAppliedRef.current || !initialState) return;
    initialAppliedRef.current = true;
    applyState(initialState);
  }, [initialState, applyState]);

  // poll state จากเซิร์ฟเวอร์ (รวมครั้งแรก) จนกว่าจะจบแมตช์
  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;
    const poll = async () => {
      try {
        const next = await fetchMatchState(matchId);
        if (cancelled) return;
        applyState(next);
        if (next.status === 'finished') return; // จบแล้วหยุด poll
      } catch (err) {
        if (cancelled) return;
        if (!stateRef.current) {
          setLoadError(
            err instanceof Error ? err.message : 'โหลดสถานะแมตช์ไม่สำเร็จ กำลังลองใหม่…'
          );
        }
        // มี state เดิมอยู่แล้ว เงียบไว้แล้ว poll รอบถัดไปกู้เอง
      }
      if (!cancelled) timer = window.setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [matchId, applyState]);

  useEffect(
    () => () => {
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    },
    []
  );

  const startedSoundRef = useRef(false);
  const lastQuestionIndexRef = useRef<number | null>(null);
  useEffect(() => {
    if (state?.status === 'playing' && !startedSoundRef.current) {
      startedSoundRef.current = true;
      playMatchStartSound();
    }
    const idx = state?.currentQuestion?.index;
    if (typeof idx === 'number') {
      if (lastQuestionIndexRef.current !== null && idx !== lastQuestionIndexRef.current) playRoundChangeSound();
      lastQuestionIndexRef.current = idx;
    }
  }, [state?.status, state?.currentQuestion?.index]);

  const answer = useCallback(
    async (choiceIndex: number) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || current.me.finished) return;
      const question = current.currentQuestion;
      if (!question || revealRef.current || submittingRef.current) return;
      const guardKey = `${matchId}:${question.index}`;
      if (answeredRef.current.has(guardKey)) return;
      answeredRef.current.add(guardKey);
      submittingRef.current = true;
      setSubmitting(true);
      setActionError(null);
      try {
        const result = await submitAnswer(matchId, question.index, choiceIndex);
        const nextReveal: Reveal = { question, selected: choiceIndex, result };
        revealRef.current = nextReveal;
        setReveal(nextReveal);
        applyState(result.state);
        if (choiceIndex === -1) {
          playTimeoutSound();
        } else if (result.correct) {
          playCorrectChime(Math.min(6, result.state.me.correctCount));
          if (result.state.me.correctCount >= 3) playStreakSound(result.state.me.correctCount);
        } else {
          playWrongBuzz();
        }
        if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = window.setTimeout(() => {
          revealRef.current = null;
          setReveal(null);
        }, REVEAL_MS);
      } catch (err) {
        // ส่งไม่สำเร็จ: เช็ก state จริงก่อน ถ้าเซิร์ฟเวอร์บันทึกไปแล้วจะไม่ส่งซ้ำ
        try {
          const fresh = await fetchMatchState(matchId);
          applyState(fresh);
          if (fresh.me.currentIndex > question.index || fresh.me.finished) {
            return;
          }
        } catch {
          // เช็กไม่ได้ ปล่อยให้ผู้เล่นกดตอบใหม่ (poll จะกู้ state ให้)
        }
        answeredRef.current.delete(guardKey);
        setActionError(
          err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง'
        );
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [matchId, applyState]
  );

  // นับถอยหลังจาก deadline ของเซิร์ฟเวอร์ หมดเวลา = ส่ง -1 ครั้งเดียว
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || current.me.finished) {
        setTimeLeft(null);
        return;
      }
      const deadline = serverTimeToMillis(current.me.deadlineAt);
      if (deadline === null || !current.currentQuestion) {
        setTimeLeft(null);
        return;
      }
      const remainMs = deadline - (Date.now() + serverOffsetRef.current);
      const remainSec = Math.max(0, remainMs / 1000);
      setTimeLeft(remainSec);
      const wholeSec = Math.ceil(remainSec);
      if (
        remainSec > 0 &&
        remainSec <= 5 &&
        !revealRef.current &&
        lastTickSecondRef.current !== wholeSec
      ) {
        lastTickSecondRef.current = wholeSec;
        playTickUrgent();
      }
      if (remainMs <= 0 && !revealRef.current && !submittingRef.current) {
        void answer(-1);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [answer]);

  const handlePowerup = useCallback(
    async (type: PvpPowerupType) => {
      const current = stateRef.current;
      if (!current || current.status !== 'playing' || current.me.finished) return;
      if (!current.currentQuestion || revealRef.current || submittingRef.current) return;
      if (powerupBusy) return;
      if ((type === 'fifty' ? inventory.fifty : inventory.extraTime) <= 0) {
        setActionError(
          'ไอเทมช่วยชิ้นนี้หมดแล้ว ซื้อเพิ่มได้ที่ร้านค้าเกม (แท็บไอเทมช่วย) แล้วกลับมาใช้ในแมตช์ถัดไป'
        );
        return;
      }
      setPowerupBusy(type);
      setActionError(null);
      try {
        // เซิร์ฟเวอร์ตรวจและหักไอเทมจริงเอง client ไม่หักในเครื่อง
        const result = await usePowerup(matchId, type);
        // อัปเดตจำนวนแสดงผลจากเซิร์ฟเวอร์ (ระหว่างรอ ลดตัวเลขแสดงผลลง 1)
        setInventory((prev) => ({
          fifty: type === 'fifty' ? Math.max(0, prev.fifty - 1) : prev.fifty,
          extraTime: type === 'time' ? Math.max(0, prev.extraTime - 1) : prev.extraTime,
        }));
        void refreshInventory();
        playPowerUpSound();
        if (type === 'fifty' && Array.isArray(result.eliminated)) {
          hiddenForIndexRef.current = current.currentQuestion.index;
          setHiddenChoices(result.eliminated);
        }
        applyState(result.state);
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (/NO_POWERUP|ไม่มีไอเทม|ไอเทม.*หมด|หมดแล้ว/.test(message)) {
          setActionError(
            'ไอเทมช่วยชิ้นนี้หมดแล้ว ซื้อเพิ่มได้ที่ร้านค้าเกม (แท็บไอเทมช่วย) แล้วกลับมาใช้ในแมตช์ถัดไป'
          );
          void refreshInventory();
        } else {
          setActionError(message || 'ใช้ไอเทมช่วยไม่สำเร็จ กรุณาลองอีกครั้ง');
        }
      } finally {
        setPowerupBusy(null);
      }
    },
    [matchId, inventory, powerupBusy, applyState, refreshInventory]
  );

  if (!state) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-10 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin" />
          {loadError ?? 'กำลังเชื่อมต่อแมตช์บนเซิร์ฟเวอร์…'}
        </div>
      </div>
    );
  }

  const extrasNode = extras ? extras(state) : null;

  if (state.status === 'finished') {
    return (
      <div className="space-y-4">
        {extrasNode}
        {renderResult ? (
          renderResult(state)
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="font-bold text-slate-900">ผลการแข่งขัน</h3>
            <ol className="mt-3 space-y-1">
              {(state.result?.rankings ?? []).map((entry) => (
                <li
                  key={entry.uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${
                    entry.uid === state.me.uid
                      ? 'bg-sky-50 font-bold ring-1 ring-sky-200'
                      : 'bg-slate-50'
                  }`}
                >
                  <span className="truncate text-slate-800">
                    {entry.rank}. {entry.displayName}
                    {entry.uid === state.me.uid && (
                      <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>
                    )}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {entry.score} แต้ม
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    );
  }

  if (state.status === 'waiting') {
    return (
      <div className="space-y-4">
        {extrasNode}
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-10 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin" />
          {waitingText ?? 'รอเริ่มเกม…'}
        </div>
      </div>
    );
  }

  // กำลังแข่ง: ระหว่างโชว์เฉลยใช้ snapshot คำถามที่เพิ่งตอบ
  const question = (reveal?.question ?? state.currentQuestion) as
    | PvpQuestionWithIllustration
    | null;
  const iFinished = state.me.finished || (!question && !reveal);
  const perQuestionSec = Math.max(1, state.perQuestionSec || 20);
  const barDenominator = perQuestionSec + (state.me.timeUsed ? 10 : 0);
  const timePct =
    timeLeft === null ? 100 : Math.min(100, (timeLeft / barDenominator) * 100);
  const fiftyDisabled =
    Boolean(reveal) ||
    submitting ||
    powerupBusy !== null ||
    state.me.fiftyUsed ||
    hiddenChoices.length > 0;
  const timeDisabled =
    Boolean(reveal) ||
    submitting ||
    powerupBusy !== null ||
    state.me.timeUsed;

  return (
    <div className="space-y-4">
      {extrasNode}
      {actionError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {actionError}
        </div>
      )}
      {iFinished ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm font-medium text-slate-600">
          <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
          <p>
            คุณตอบครบ {state.questionCount} ข้อแล้ว ({state.me.score} แต้ม · ถูก{' '}
            {state.me.correctCount} ข้อ)
          </p>
          <p className="text-xs text-slate-500">รอผู้เล่นคนอื่นตอบให้จบ ผลจะสรุปให้อัตโนมัติ</p>
        </div>
      ) : question ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              ข้อ {question.index + 1}/{state.questionCount} ·{' '}
              {pvpSubjectLabel(question.subject)}
            </span>
            <span className="rounded-full bg-sky-50 px-3 py-1 font-mono text-xs font-bold tabular-nums text-sky-700">
              คะแนนของคุณ {state.me.score} แต้ม
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-sm font-bold tabular-nums ${
                timeLeft !== null && timeLeft <= 5 && !reveal
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Clock className="h-4 w-4" />{' '}
              {reveal ? '—' : timeLeft === null ? '…' : `${Math.ceil(timeLeft)} วิ`}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                timeLeft !== null && timeLeft <= 5 && !reveal
                  ? 'bg-rose-500'
                  : 'bg-[#0F4C81]'
              }`}
              style={{ width: `${reveal ? 100 : timePct}%` }}
            />
          </div>
          <p className="mt-4 text-lg font-bold leading-relaxed text-slate-900">
            {question.question}
          </p>

          {question.illustration_type &&
            question.illustration_type !== 'none' &&
            question.illustration_data && (
              <div className="mt-3 w-full min-w-0 overflow-x-auto">
                <QuestionIllustration
                  type={question.illustration_type}
                  data={question.illustration_data}
                  compact
                />
              </div>
            )}

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {question.choices.map((choice, idx) => {
              const isHidden = hiddenChoices.includes(idx) && !reveal;
              // เฉลยมาจาก response ของเซิร์ฟเวอร์หลังตอบแล้วเท่านั้น
              const isCorrectChoice = reveal !== null && idx === reveal.result.correctIndex;
              const isSelected = reveal?.selected === idx;
              const stateClass = reveal
                ? isCorrectChoice
                  ? 'game-pop border-emerald-500 bg-emerald-50 text-emerald-800'
                  : isSelected
                    ? 'game-shake border-rose-500 bg-rose-50 text-rose-800'
                    : 'border-slate-200 bg-white text-slate-500'
                : 'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50';
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={Boolean(reveal) || submitting || isHidden}
                  onClick={() => {
                    playClickSound();
                    void answer(idx);
                  }}
                  className={`flex min-h-[52px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors ${stateClass} ${
                    isHidden ? 'pointer-events-none opacity-30' : ''
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">
                    {CHOICE_LABELS[idx] ?? idx + 1}
                  </span>
                  {isHidden ? 'ตัดออกด้วย 50:50' : choice}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={fiftyDisabled}
              onClick={() => void handlePowerup('fifty')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2 text-sm font-bold text-violet-700 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {powerupBusy === 'fifty' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}{' '}
              50:50 ตัด 2 ข้อผิด (เหลือ {inventory.fifty})
            </button>
            <button
              type="button"
              disabled={timeDisabled}
              onClick={() => void handlePowerup('time')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-sm font-bold text-teal-700 transition-colors hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {powerupBusy === 'time' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Timer className="h-4 w-4" />
              )}{' '}
              +10 วินาที (เหลือ {inventory.extraTime})
            </button>
            {submitting && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> กำลังส่งคำตอบให้เซิร์ฟเวอร์ตรวจ…
              </span>
            )}
          </div>

          {reveal && (
            <div
              className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                reveal.result.correct
                  ? 'game-pop border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'game-shake border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <p className="font-bold">
                {reveal.result.timedOut || reveal.selected === -1
                  ? 'หมดเวลา! ข้อนี้ไม่ได้แต้ม'
                  : reveal.result.correct
                    ? `ถูกต้อง! +${reveal.result.pointsAwarded} แต้ม`
                    : 'ยังไม่ถูก ข้อนี้ไม่ได้แต้ม'}
              </p>
              {reveal.result.explanation && (
                <p className="mt-1 leading-relaxed text-slate-600">
                  <span className="font-bold text-slate-800">เฉลย: </span>
                  {reveal.result.explanation}
                </p>
              )}
              {reveal.result.flagged && (
                <p className="mt-1 text-xs font-semibold text-amber-700">
                  ระบบตรวจพบการตอบที่ผิดปกติในข้อนี้ คะแนนอาจถูกตรวจสอบย้อนหลัง
                </p>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
