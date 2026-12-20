import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Coins,
  Flame,
  Layers,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react';
import { MATCH_DECKS, MatchDeckConfig, MatchDeckId, MatchPairCard } from '../../lib/gameArenaEngine';
import {
  playCardFlip,
  playMatchCombo,
  playTickUrgent,
  playVictoryFanfare,
  playMatchStartSound,
  playStreakSound,
  playTimeoutSound,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

interface BoardCard {
  uid: string;
  pairId: string;
  side: 'left' | 'right';
  text: string;
  categoryTag: string;
  matched: boolean;
}

export interface MatchBlitzResult {
  deckId: MatchDeckId;
  deckTitleTh: string;
  score: number;
  pairsMatched: number;
  wavesCleared: number;
  maxCombo: number;
  coinsEarned: number;
  xpEarned: number;
}

interface MatchBlitzGameProps {
  initialDeckId: MatchDeckId;
  bestMatchScore: number;
  onComplete: (result: MatchBlitzResult) => void;
  onExit: () => void;
}

const INITIAL_TIME_SEC = 45;
const PAIRS_PER_WAVE = 6;
const WAVE_CLEAR_BONUS_SEC = 8;

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const MATCH_SEEN_KEY = 'smart-m1-match-seen-v1';

function loadSeenPairIds(deckId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(MATCH_SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    return new Set(Array.isArray(parsed[deckId]) ? parsed[deckId] : []);
  } catch {
    return new Set();
  }
}

function saveSeenPairIds(deckId: string, ids: Set<string>): void {
  try {
    const raw = window.localStorage.getItem(MATCH_SEEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    parsed[deckId] = Array.from(ids);
    window.localStorage.setItem(MATCH_SEEN_KEY, JSON.stringify(parsed));
  } catch {
    // storage unavailable: in-run no-repeat still applies
  }
}

function dealWaveCards(deck: MatchDeckConfig, usedIds: Set<string>): { cards: BoardCard[]; nextUsed: Set<string>; cycleReset: boolean } {
  let pool = deck.pairs.filter((p) => !usedIds.has(p.id));
  let nextUsed = new Set(usedIds);
  let cycleReset = false;
  if (pool.length < PAIRS_PER_WAVE) {
    // Deck exhausted (across games too): new cycle, but keep the most
    // recent wave excluded so pairs do not repeat immediately.
    cycleReset = usedIds.size > 0;
    const recent = Array.from(usedIds).slice(-PAIRS_PER_WAVE);
    pool = deck.pairs.filter((p) => !recent.includes(p.id));
    if (pool.length < PAIRS_PER_WAVE) pool = [...deck.pairs];
    nextUsed = new Set<string>(recent);
  }
  const chosen: MatchPairCard[] = shuffleArray(pool).slice(0, PAIRS_PER_WAVE);
  chosen.forEach((p) => nextUsed.add(p.id));

  const leftCards: BoardCard[] = chosen.map((pair) => ({
    uid: `${pair.id}-L-${Math.random().toString(36).slice(2, 6)}`,
    pairId: pair.id,
    side: 'left',
    text: pair.leftText,
    categoryTag: pair.categoryTag,
    matched: false,
  }));

  const rightCards: BoardCard[] = chosen.map((pair) => ({
    uid: `${pair.id}-R-${Math.random().toString(36).slice(2, 6)}`,
    pairId: pair.id,
    side: 'right',
    text: pair.rightText,
    categoryTag: pair.categoryTag,
    matched: false,
  }));

  return {
    cards: shuffleArray([...leftCards, ...rightCards]),
    nextUsed,
    cycleReset,
  };
}

export const MatchBlitzGame: React.FC<MatchBlitzGameProps> = ({
  initialDeckId,
  bestMatchScore,
  onComplete,
  onExit,
}) => {
  const [deckId, setDeckId] = useState<MatchDeckId>(initialDeckId);
  const deck = useMemo(
    () => MATCH_DECKS.find((d) => d.id === deckId) ?? MATCH_DECKS[0],
    [deckId]
  );

  const [gameState, setGameState] = useState<'PLAYING' | 'SUMMARY'>('PLAYING');
  const [cards, setCards] = useState<BoardCard[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [wrongPairUids, setWrongPairUids] = useState<string[]>([]);
  const [flashSuccessUids, setFlashSuccessUids] = useState<string[]>([]);
  const [timeLeft, setTimeLeft] = useState<number>(INITIAL_TIME_SEC);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [pairsMatched, setPairsMatched] = useState<number>(0);
  const [wavesCleared, setWavesCleared] = useState<number>(0);
  const [bannerNote, setBannerNote] = useState<string>('แตะการ์ดโจทย์ 1 ใบ แล้วแตะการ์ดคำตอบที่คู่กันให้ไวที่สุด!');
  const [finalResult, setFinalResult] = useState<MatchBlitzResult | null>(null);

  const usedPairIdsRef = useRef<Set<string>>(new Set());
  const finishedRef = useRef<boolean>(false);
  const wrongTimerRef = useRef<number | null>(null);
  const waveTimerRef = useRef<number | null>(null);

  // Refs for latest metrics when timer hits 0
  const metricsRef = useRef({ score: 0, pairsMatched: 0, wavesCleared: 0, maxCombo: 0 });
  useEffect(() => {
    metricsRef.current = { score, pairsMatched, wavesCleared, maxCombo };
  }, [score, pairsMatched, wavesCleared, maxCombo]);

  const clearTimers = useCallback(() => {
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
    if (waveTimerRef.current !== null) {
      window.clearTimeout(waveTimerRef.current);
      waveTimerRef.current = null;
    }
  }, []);

  const startFreshRun = useCallback(
    (targetDeck: MatchDeckConfig) => {
      clearTimers();
      finishedRef.current = false;
      usedPairIdsRef.current = loadSeenPairIds(targetDeck.id);
      const firstWave = dealWaveCards(targetDeck, usedPairIdsRef.current);
      usedPairIdsRef.current = firstWave.nextUsed;
      saveSeenPairIds(targetDeck.id, firstWave.nextUsed);
      setCards(firstWave.cards);
      setSelectedUid(null);
      setWrongPairUids([]);
      setFlashSuccessUids([]);
      setTimeLeft(INITIAL_TIME_SEC);
      setScore(0);
      setCombo(0);
      setMaxCombo(0);
      setPairsMatched(0);
      setWavesCleared(0);
      setBannerNote('แตะการ์ดโจทย์ 1 ใบ แล้วแตะการ์ดคำตอบที่คู่กันให้ไวที่สุด!');
      setFinalResult(null);
      playMatchStartSound();
      setGameState('PLAYING');
    },
    [clearTimers]
  );

  // Initialize on mount or deck change
  useEffect(() => {
    startFreshRun(deck);
    return () => clearTimers();
  }, [deck, startFreshRun, clearTimers]);

  const finishGame = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    clearTimers();
    const { score: finalScore, pairsMatched: finalPairs, wavesCleared: finalWaves, maxCombo: finalMaxCombo } =
      metricsRef.current;

    const coinsEarned = 0; // โหมดฝึกซ้อม
    const xpEarned = 0;

    if (finalPairs >= 4) {
      playVictoryFanfare();
    }

    const res: MatchBlitzResult = {
      deckId: deck.id,
      deckTitleTh: deck.titleTh,
      score: finalScore,
      pairsMatched: finalPairs,
      wavesCleared: finalWaves,
      maxCombo: finalMaxCombo,
      coinsEarned,
      xpEarned,
    };
    setFinalResult(res);
    setGameState('SUMMARY');
    onComplete(res);
  }, [clearTimers, deck.id, deck.titleTh, onComplete]);

  // Countdown clock
  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const interval = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          playTimeoutSound();
          window.clearInterval(interval);
          window.setTimeout(() => finishGame(), 0);
          return 0;
        }
        if (prev <= 6) {
          playTickUrgent();
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [gameState, finishGame]);

  const handleCardTap = (card: BoardCard) => {
    if (gameState !== 'PLAYING' || card.matched || wrongPairUids.length > 0) return;

    // Deselect same card
    if (selectedUid === card.uid) {
      setSelectedUid(null);
      return;
    }

    playCardFlip();

    if (!selectedUid) {
      setSelectedUid(card.uid);
      return;
    }

    const firstCard = cards.find((c) => c.uid === selectedUid);
    if (!firstCard || firstCard.matched) {
      setSelectedUid(card.uid);
      return;
    }

    // If tapped another card of same side, smoothly switch selection
    if (firstCard.side === card.side) {
      setSelectedUid(card.uid);
      return;
    }

    // Check pair match!
    if (firstCard.pairId === card.pairId) {
      const nextCombo = combo + 1;
      const pointsGain = 20 + Math.min(nextCombo, 10) * 5;
      playMatchCombo(nextCombo);
      if (nextCombo >= 3) playStreakSound(nextCombo);

      setSelectedUid(null);
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      setScore((prev) => prev + pointsGain);
      setPairsMatched((prev) => prev + 1);
      setFlashSuccessUids([firstCard.uid, card.uid]);
      setBannerNote(
        nextCombo >= 3
          ? `คอมโบสายฟ้า x${nextCombo}! +${pointsGain} คะแนน`
          : `จับคู่ถูกต้อง! +${pointsGain} คะแนน`
      );

      const updatedCards = cards.map((c) =>
        c.uid === firstCard.uid || c.uid === card.uid ? { ...c, matched: true } : c
      );
      setCards(updatedCards);

      const remaining = updatedCards.filter((c) => !c.matched).length;
      if (remaining === 0) {
        // Wave cleared! Deal next wave after quick 320ms celebration
        setWavesCleared((prev) => prev + 1);
        setTimeLeft((prev) => prev + WAVE_CLEAR_BONUS_SEC);
        setBannerNote(`เคลียร์กระดานสำเร็จ! โบนัสเวลา +${WAVE_CLEAR_BONUS_SEC} วินาที — แจกไพ่ชุดใหม่!`);
        playVictoryFanfare();

        waveTimerRef.current = window.setTimeout(() => {
          const nextWave = dealWaveCards(deck, usedPairIdsRef.current);
          usedPairIdsRef.current = nextWave.nextUsed;
          saveSeenPairIds(deck.id, nextWave.nextUsed);
          if (nextWave.cycleReset) {
            setBannerNote('เล่นครบทุกคู่ในเด็คนี้แล้ว! เริ่มรอบใหม่โดยเว้นคู่ที่เพิ่งเล่น');
          }
          setCards(nextWave.cards);
          setFlashSuccessUids([]);
        }, 340);
      } else {
        window.setTimeout(() => {
          setFlashSuccessUids([]);
        }, 220);
      }
    } else {
      // Mismatch
      playWrongBuzz();
      setSelectedUid(null);
      setCombo(0);
      setWrongPairUids([firstCard.uid, card.uid]);
      setTimeLeft((prev) => Math.max(1, prev - 2));
      setBannerNote('ยังไม่ตรงคู่นะ! ลองอ่านคำอีกครั้ง (-2 วินาที)');

      wrongTimerRef.current = window.setTimeout(() => {
        setWrongPairUids([]);
      }, 320);
    }
  };

  if (gameState === 'SUMMARY' && finalResult) {
    const isNewRecord = finalResult.score > bestMatchScore && finalResult.score > 0;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Trophy className="h-8 w-8" />
          </div>
          <p className="mt-4 text-xs font-semibold text-indigo-700">
            สรุปผลจับคู่สายฟ้า · {finalResult.deckTitleTh}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {isNewRecord ? 'ทำลายสถิติใหม่สำเร็จ!' : 'ฝึกความไวสมองได้ยอดเยี่ยมมาก!'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            จับคู่ได้ทั้งหมด {finalResult.pairsMatched} คู่ (เคลียร์ครบ {finalResult.wavesCleared} กระดาน)
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">คะแนนรวม</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {finalResult.score}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">จับคู่ถูก</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {finalResult.pairsMatched} คู่
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{finalResult.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลรอบนี้</div>
              <div className="mt-1 font-mono text-sm font-bold text-amber-700 tabular-nums">
                โหมดฝึกซ้อม · ไม่ได้เหรียญ/XP
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {MATCH_DECKS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  if (d.id === deckId) {
                    startFreshRun(d);
                  } else {
                    setDeckId(d.id);
                  }
                }}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  d.id === deckId
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {d.titleTh}
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => startFreshRun(deck)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  const remainingPairs = Math.ceil(cards.filter((c) => !c.matched).length / 2);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Top Unobtrusive HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            ออก
          </button>
          <div className="min-w-0">
            <div className={`text-xs font-semibold ${deck.badgeColorClass}`}>
              จับคู่สายฟ้า · กระดานที่ {wavesCleared + 1}
            </div>
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {deck.titleTh}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm tabular-nums">
          <div
            className={`flex items-center gap-1.5 font-mono text-base font-bold ${
              timeLeft <= 10 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            <Timer className="h-4 w-4" />
            {timeLeft} วิ
          </div>
          <div className="flex items-center gap-1 font-mono font-bold text-indigo-700">
            <Sparkles className="h-4 w-4" />
            {score} คะแนน
          </div>
          <div className="flex items-center gap-1 font-mono font-bold text-orange-600">
            <Flame className="h-4 w-4" />
            x{combo}
          </div>
          <div className="hidden items-center gap-1 font-mono text-xs font-semibold text-slate-600 sm:flex">
            <Layers className="h-3.5 w-3.5" />
            เหลือ {remainingPairs}/{PAIRS_PER_WAVE} คู่
          </div>
        </div>
      </div>

      {/* Felt Academy Card Table (60-30-10 color budget: deep velvet navy surface + crisp white cards) */}
      <div className="rounded-2xl border border-slate-800 bg-[#0F2744] p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-100">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-300" />
            <span>{bannerNote}</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-sky-200/90 tabular-nums">
            <Coins className="h-3.5 w-3.5 text-amber-300" />
            เคลียร์กระดานรับ +{WAVE_CLEAR_BONUS_SEC} วิ
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {cards.map((card) => {
            const isSelected = selectedUid === card.uid;
            const isWrong = wrongPairUids.includes(card.uid);
            const isSuccessFlash = flashSuccessUids.includes(card.uid);

            if (card.matched && !isSuccessFlash) {
              return (
                <div
                  key={card.uid}
                  aria-hidden="true"
                  className="min-h-[88px] rounded-xl border border-dashed border-sky-800/60 bg-[#0B1E36]/40"
                />
              );
            }

            return (
              <button
                key={card.uid}
                type="button"
                disabled={card.matched}
                aria-pressed={isSelected}
                onClick={() => handleCardTap(card)}
                className={`group relative flex min-h-[88px] flex-col justify-between rounded-xl border-2 p-3 text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-amber-300 ${
                  isSuccessFlash
                    ? 'scale-95 border-emerald-400 bg-emerald-50 text-emerald-950'
                    : isWrong
                    ? 'border-rose-500 bg-rose-50 text-rose-950'
                    : isSelected
                    ? '-translate-y-0.5 border-amber-400 bg-amber-50 text-slate-950 shadow-md'
                    : 'border-slate-200 bg-white text-slate-900 hover:-translate-y-0.5 hover:border-sky-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                  <span
                    className={
                      card.side === 'left' ? 'text-indigo-700' : 'text-emerald-700'
                    }
                  >
                    {card.side === 'left' ? 'A · คำถาม/ศัพท์' : 'B · คำตอบ/ความหมาย'}
                  </span>
                  <span className="text-slate-400">{card.categoryTag}</span>
                </div>
                <div className="mt-2 text-sm font-bold leading-snug text-slate-900 sm:text-[15px]">
                  {card.text}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
