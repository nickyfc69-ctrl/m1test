import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Swords,
  Zap,
  Heart,
  Coins,
  Trophy,
  Volume2,
  VolumeX,
  Sparkles,
  Lightbulb,
  Clock,
  Shield,
  ArrowLeft,
  ChevronRight,
  RotateCcw,
  Gift,
  Award,
  ShoppingBag,
  Check,
  Edit3,
  Flame,
  Divide,
  Castle,
  Layers,
  Star,
  Smile,
  Fish,
  PackageOpen,
  ShieldAlert,
  History,
  Users,
} from 'lucide-react';
import {
  CHOICE_LABELS,
  GRADE_LEVEL_LABELS,
  GradeLevel,
  Question,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  createSecureExamSession,
  requestPracticeLifeline5050,
  saveSecureExamAnswer,
  submitSecureExamSession,
} from '../lib/secureExamClient';
import { OFFLINE_PRACTICE_POOL } from '../data/offlinePracticePool';
import {
  ARENA_BADGES,
  ARENA_BOSSES,
  ArenaBossConfig,
  BOMB_DEFUSAL_IMAGE_SRC,
  CHEST_SPIN_COST,
  ChestRewardResult,
  GameArenaProfile,
  MATCH_DECKS,
  MAX_DAILY_CHEST_OPENS,
  MatchDeckId,
  PET_ACCESSORIES,
  PET_IMAGE_SRC,
  POWER_UP_SHOP,
  PetAccessoryId,
  PowerUpKey,
  TOWER_FORTRESS_IMAGE_SRC,
  TREASURE_CHEST_IMAGE_SRC,
  appendLocalCoinLedger,
  applyArenaAnswerProgress,
  applyArenaRunCompletion,
  feedOrPlayWithPet,
  getDailyChestQuota,
  getLevelInfo,
  getPetEvolution,
  loadArenaProfile,
  openArenaTreasureChest,
  saveArenaProfile,
} from '../lib/gameArenaEngine';
import {
  isGameSoundEnabled,
  playBossHit,
  playChestOpen,
  playCoinCollect,
  playCorrectChime,
  playPetHappy,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  setGameSoundEnabled,
} from '../lib/gameSoundFx';
import { ConfettiBurst } from '../components/ConfettiBurst';
import { ExplanationModeBox } from '../components/ExplanationModeBox';
import { QuestionIllustration } from '../components/QuestionIllustration';
import { MatchBlitzGame, MatchBlitzResult } from '../components/game/MatchBlitzGame';
import { TowerClimbMode, TowerRunSummary, TowerSubjectFilter } from '../components/game/TowerClimbMode';
import {
  BOMB_DECK_META,
  BombDeckKey,
  BombDefusalGame,
  BombDefusalResult,
} from '../components/game/BombDefusalGame';
import { GameHistoryLedgerPanel } from '../components/game/GameHistoryLedgerPanel';
import { PvpBattleMode } from '../components/game/PvpBattleMode';
import { TournamentMode } from '../components/game/TournamentMode';
import { AiBossDuel } from '../components/game/AiBossDuel';
import { ShopPanel } from '../components/game/ShopPanel';
import { getEquippedAvatar } from '../lib/gameShop';
import {
  CoinBreakdownItem,
  CoinLedgerSourceType,
  captureAndUploadScreenSnapshot,
  logUserActivityEvent,
  logUserCoinLedger,
  logUserGameRun,
} from '../lib/activityMonitorClient';

type ArenaPhase =
  | 'HUB'
  | 'BOSS_BATTLE'
  | 'SPEED_BLITZ'
  | 'TOWER_CLIMB'
  | 'MATCH_BLITZ'
  | 'BOMB_DEFUSAL'
  | 'PVP_BATTLE'
  | 'TOURNAMENT'
  | 'TEAM_2V2'
  | 'AI_BOSS_DUEL'
  | 'GAME_SHOP'
  | 'SUMMARY';
type HubTab = 'bosses' | 'tower' | 'match' | 'bomb' | 'blitz' | 'pvp' | 'quests' | 'pet_shop' | 'game_shop' | 'history';

interface GameArenaViewProps {
  userId: string;
  studentName: string;
  currentGrade: GradeLevel;
  onProfileChange?: (profile: GameArenaProfile) => void;
}

interface RevealedStepState {
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
  damageDealt?: number;
  isCrit?: boolean;
}

interface RunSummaryData {
  mode: 'boss' | 'blitz';
  titleTh: string;
  victory: boolean;
  correctCount: number;
  totalAnswered: number;
  maxCombo: number;
  earnedCoins: number;
  earnedXp: number;
  coinBreakdown?: CoinBreakdownItem[];
  bossConfig?: ArenaBossConfig;
  blitzSubject?: SubjectKey | 'all' | 'onet';
}

const MAX_HEARTS = 3;
const BLITZ_START_SECONDS = 60;

const BossArtwork: React.FC<{
  boss: ArenaBossConfig;
  shaking?: boolean;
  size?: 'sm' | 'md' | 'lg';
}> = ({ boss, shaking = false, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const dimClass =
    size === 'lg'
      ? 'h-32 w-32 sm:h-40 sm:w-40'
      : size === 'sm'
      ? 'h-16 w-16'
      : 'h-24 w-24';

  const animClass = shaking ? 'scale-95 -translate-x-1 brightness-125' : 'scale-100';

  if (boss.imageSrc && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden rounded-xl border border-slate-700/60 bg-slate-800 transition-transform duration-150 ${dimClass} ${animClass}`}
      >
        <img
          src={boss.imageSrc}
          alt={boss.nameTh}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  // Hand-crafted inline SVG character emblems for bosses beyond the generated art batch
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-slate-700/60 bg-slate-800 transition-transform duration-150 ${dimClass} ${animClass}`}
    >
      <svg viewBox="0 0 120 120" className="h-full w-full" aria-label={boss.nameTh}>
        <defs>
          <radialGradient id={`bg-${boss.id}`} cx="50%" cy="40%" r="65%">
            <stop offset="0%" stopColor={boss.accentHex} stopOpacity="0.45" />
            <stop offset="100%" stopColor="#0F172A" stopOpacity="1" />
          </radialGradient>
        </defs>
        <rect width="120" height="120" fill={`url(#bg-${boss.id})`} />
        {boss.emblemType === 'thai' && (
          <g>
            <path
              d="M60 18 L88 34 L82 76 L60 98 L38 76 L32 34 Z"
              fill="#FEF3C7"
              stroke="#B45309"
              strokeWidth="4"
            />
            <path d="M60 28 L76 40 L72 72 L60 86 L48 72 L44 40 Z" fill="#F59E0B" />
            <circle cx="60" cy="56" r="14" fill="#FFFBEB" stroke="#92400E" strokeWidth="3" />
            <text
              x="60"
              y="62"
              textAnchor="middle"
              fontSize="18"
              fontWeight="800"
              fill="#78350F"
            >
              ก
            </text>
          </g>
        )}
        {boss.emblemType === 'english' && (
          <g>
            <circle cx="60" cy="60" r="36" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="4" />
            <ellipse cx="60" cy="60" rx="18" ry="34" fill="none" stroke="#4338CA" strokeWidth="2.5" />
            <line x1="25" y1="52" x2="95" y2="52" stroke="#4338CA" strokeWidth="2.5" />
            <line x1="25" y1="68" x2="95" y2="68" stroke="#4338CA" strokeWidth="2.5" />
            <path d="M36 30 L60 16 L84 30" fill="#F59E0B" stroke="#78350F" strokeWidth="3" />
          </g>
        )}
        {boss.emblemType === 'grand' && (
          <g>
            <polygon
              points="60,14 72,44 104,44 78,64 88,96 60,76 32,96 42,64 16,44 48,44"
              fill="#EDE9FE"
              stroke="#7C3AED"
              strokeWidth="4"
            />
            <circle cx="60" cy="58" r="15" fill="#7C3AED" />
            <text
              x="60"
              y="64"
              textAnchor="middle"
              fontSize="14"
              fontWeight="800"
              fill="#FFFFFF"
            >
              ม.1
            </text>
          </g>
        )}
        {(boss.emblemType === 'owl' || boss.emblemType === 'dragon' || boss.emblemType === 'octopus') && (
          <g>
            <circle cx="60" cy="60" r="36" fill="#1E293B" stroke={boss.accentHex} strokeWidth="4" />
            <circle cx="48" cy="54" r="7" fill="#FDE68A" />
            <circle cx="72" cy="54" r="7" fill="#FDE68A" />
            <path d="M46 74 Q60 84 74 74" fill="none" stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" />
          </g>
        )}
      </svg>
    </div>
  );
};

const PetPortrait: React.FC<{
  petName: string;
  accessory: PetAccessoryId | null;
  imageSrc?: string;
  stage?: 1 | 2 | 3;
  size?: 'sm' | 'md' | 'lg';
}> = ({ petName, accessory, imageSrc, stage = 1, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const srcToUse = imageSrc || PET_IMAGE_SRC;

  useEffect(() => {
    setImgFailed(false);
  }, [srcToUse]);

  const dimClass =
    size === 'lg' ? 'h-28 w-28 sm:h-32 sm:w-32' : size === 'sm' ? 'h-14 w-14' : 'h-20 w-20';
  const equippedMeta = PET_ACCESSORIES.find((a) => a.id === accessory);
  const borderClass =
    stage === 3
      ? 'border-indigo-400 ring-2 ring-amber-300/60'
      : stage === 2
      ? 'border-sky-400'
      : 'border-amber-300';

  return (
    <div className="relative inline-flex shrink-0 flex-col items-center">
      <div
        className={`relative overflow-hidden rounded-2xl border-2 bg-amber-50 ${borderClass} ${dimClass}`}
      >
        {!imgFailed ? (
          <img
            src={srcToUse}
            alt={petName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-amber-100 text-2xl font-bold text-amber-800">
            CAT
          </div>
        )}
        {equippedMeta && (
          <div className="absolute inset-x-0 bottom-0 bg-slate-900/80 px-1.5 py-0.5 text-center text-[10px] font-semibold text-amber-200 truncate">
            {equippedMeta.visualTag}
          </div>
        )}
      </div>
    </div>
  );
};

export const GameArenaView: React.FC<GameArenaViewProps> = ({
  userId,
  studentName,
  currentGrade,
  onProfileChange,
}) => {
  const [profile, setProfile] = useState<GameArenaProfile>(() => loadArenaProfile(userId));
  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());
  const [phase, setPhase] = useState<ArenaPhase>('HUB');
  const [hubTab, setHubTab] = useState<HubTab>('bosses');
  const [confettiKey, setConfettiKey] = useState<number>(0);

  // Pet rename UI
  const [editingPetName, setEditingPetName] = useState(false);
  const [petNameDraft, setPetNameDraft] = useState(profile.petName);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Active battle / blitz state
  const [loadingRun, setLoadingRun] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeBoss, setActiveBoss] = useState<ArenaBossConfig | null>(null);
  const [blitzSubject, setBlitzSubject] = useState<SubjectKey | 'all' | 'onet'>('onet');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isOfflineRun, setIsOfflineRun] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [bossHp, setBossHp] = useState(100);
  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [runCoins, setRunCoins] = useState(0);
  const [runXp, setRunXp] = useState(0);
  const [blitzTimeLeft, setBlitzTimeLeft] = useState(BLITZ_START_SECONDS);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [revealed, setRevealed] = useState<RevealedStepState | null>(null);
  const [eliminatedIndices, setEliminatedIndices] = useState<number[]>([]);
  const [hintRevealed, setHintRevealed] = useState(false);
  const [bossShaking, setBossShaking] = useState(false);
  const [floatingCallout, setFloatingCallout] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<RunSummaryData | null>(null);

  // New game modes & chest state
  const [towerSubject, setTowerSubject] = useState<TowerSubjectFilter>('onet');
  const [matchDeckId, setMatchDeckId] = useState<MatchDeckId>('english_onet');
  const [bombDeckKey, setBombDeckKey] = useState<BombDeckKey>('all');
  const [lastChestReward, setLastChestReward] = useState<ChestRewardResult | null>(null);
  const [chestImgFailed, setChestImgFailed] = useState(false);
  const [towerBannerFailed, setTowerBannerFailed] = useState(false);
  const [bombBannerFailed, setBombBannerFailed] = useState(false);
  const [ledgerRefreshKey, setLedgerRefreshKey] = useState(0);

  const blitzTimerRef = useRef<number | null>(null);
  const runStartMsRef = useRef<number>(Date.now());
  const sideGameStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const runCoinsRef = useRef(0);
  const runXpRef = useRef(0);
  const correctRef = useRef(0);
  const answeredRef = useRef(0);
  const maxComboRef = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const buildCompactProfileSnapshot = useCallback((p: GameArenaProfile) => ({
    xp: p.xp,
    level: getLevelInfo(p.xp).level,
    coins: p.coins,
    petName: p.petName,
    petAffection: p.petAffection,
    bestTowerFloor: p.bestTowerFloor,
    bestMatchScore: p.bestMatchScore,
    bestBombScore: p.bestBombScore,
    bestBlitzScore: p.bestBlitzScore,
    bestCombo: p.bestCombo,
    totalBossDefeats: Object.values(p.bossDefeats).reduce((sum, n) => sum + n, 0),
    totalCorrect: p.totalArenaCorrect,
    totalAnswered: p.totalArenaAnswered,
  }), []);

  const recordCoinTransaction = useCallback(
    (entry: {
      direction: 'EARN' | 'SPEND';
      sourceType: CoinLedgerSourceType;
      sourceLabel: string;
      deltaCoins: number;
      deltaXp?: number;
      balanceAfter: number;
      detail?: string;
      breakdown?: CoinBreakdownItem[];
    }) => {
      appendLocalCoinLedger(userId, {
        sourceType: entry.sourceType,
        sourceLabel: entry.sourceLabel,
        deltaCoins: entry.deltaCoins,
        deltaXp: entry.deltaXp ?? 0,
        balanceAfter: entry.balanceAfter,
        detail: entry.detail ?? '',
        breakdown: entry.breakdown ?? null,
      });
      void logUserCoinLedger(entry);
      setLedgerRefreshKey((k) => k + 1);
    },
    [userId]
  );

  runCoinsRef.current = runCoins;
  runXpRef.current = runXp;
  correctRef.current = correctCount;
  answeredRef.current = answeredCount;
  maxComboRef.current = maxCombo;

  useEffect(() => {
    const loaded = loadArenaProfile(userId);
    setProfile(loaded);
    setPetNameDraft(loaded.petName);
  }, [userId]);

  const commitProfile = useCallback(
    (updater: (prev: GameArenaProfile) => GameArenaProfile) => {
      setProfile((prev) => {
        const next = saveArenaProfile(userId, updater(prev));
        onProfileChange?.(next);
        return next;
      });
    },
    [userId, onProfileChange]
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const triggerConfetti = useCallback(() => {
    setConfettiKey((k) => k + 1);
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
    if (next) playCoinCollect();
  };

  const levelInfo = useMemo(() => getLevelInfo(profile.xp), [profile.xp]);
  const petEvo = useMemo(() => getPetEvolution(profile.xp), [profile.xp]);
  const chestQuota = useMemo(() => getDailyChestQuota(profile), [profile]);
  const freeDailyChestReady = chestQuota.freeAvailable;
  const unclaimedQuestCount = useMemo(
    () => profile.dailyQuests.filter((q) => !q.claimed && q.progress >= q.target).length,
    [profile.dailyQuests]
  );

  const currentQuestion = questions[qIndex] ?? null;

  const stopBlitzTimer = useCallback(() => {
    if (blitzTimerRef.current !== null) {
      window.clearInterval(blitzTimerRef.current);
      blitzTimerRef.current = null;
    }
  }, []);

  const finishSpeedBlitz = useCallback(() => {
    stopBlitzTimer();
    const finalCorrect = correctRef.current;
    const finalAnswered = answeredRef.current;
    const finalCombo = maxComboRef.current;
    const bonusCoins = finalCorrect >= 5 ? 45 : 20;
    const bonusXp = finalCorrect >= 5 ? 60 : 25;

    if (finalCorrect >= 5) {
      playVictoryFanfare();
      triggerConfetti();
    } else {
      playCoinCollect();
    }

    const activeSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
    const prevEvo = getPetEvolution(profileRef.current.xp);
    const evoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
    const totalCoins = runCoinsRef.current + bonusCoins + evoCoinBonus;
    const totalXp = runXpRef.current + bonusXp;
    const accuracy = finalAnswered > 0 ? Math.round((finalCorrect / finalAnswered) * 100) : 0;

    const coinBreakdown: CoinBreakdownItem[] = [];
    if (runCoinsRef.current > 0) {
      coinBreakdown.push({ label: `ตอบถูกระหว่าง 60 วิ (${finalCorrect} ข้อ)`, coins: runCoinsRef.current });
    }
    if (bonusCoins > 0) {
      coinBreakdown.push({
        label: finalCorrect >= 5 ? 'โบนัสผ่านเกณฑ์ Speed Blitz' : 'โบนัสจบรอบ Speed Blitz',
        coins: bonusCoins,
      });
    }
    if (evoCoinBonus > 0) {
      coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
    }

    let updatedProfileSnap: GameArenaProfile | null = null;
    commitProfile((prev) => {
      const next = applyArenaRunCompletion(prev, {
        kind: 'blitz_finish',
        bonusCoins,
        bonusXp,
        blitzScore: finalCorrect,
      });
      updatedProfileSnap = next;
      return next;
    });

    const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + bonusCoins + evoCoinBonus;
    appendLocalCoinLedger(userId, {
      sourceType: 'speed_blitz',
      sourceLabel: 'Speed Blitz 60 วินาที',
      deltaCoins: totalCoins,
      deltaXp: totalXp,
      balanceAfter: finalBalance,
      detail: `ตอบถูก ${finalCorrect}/${finalAnswered} ข้อ · คอมโบสูงสุด x${finalCombo}`,
      breakdown: coinBreakdown,
    });
    setLedgerRefreshKey((k) => k + 1);

    if (sessionId && !isOfflineRun) {
      submitSecureExamSession(sessionId, { elapsedSec: activeSec }).catch(() => {});
    }

    void logUserGameRun({
      gameMode: 'speed_blitz',
      title: 'Speed Blitz 60 วินาที',
      subjectFilter: blitzSubject,
      victory: finalCorrect >= 5,
      score: finalCorrect,
      totalItems: Math.max(finalAnswered, finalCorrect),
      accuracy,
      maxCombo: finalCombo,
      activeSec,
      coinsEarned: totalCoins,
      xpEarned: totalXp,
      coinBreakdown,
      balanceAfter: finalBalance,
      gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
    });
    window.setTimeout(() => {
      void captureAndUploadScreenSnapshot({
        moduleKey: 'game_arena',
        screenLabel: 'สรุปผล Speed Blitz 60 วินาที',
        activityState: 'IN_GAME',
        triggerReason: 'game_complete',
      });
    }, 600);

    setSummaryData({
      mode: 'blitz',
      titleTh: 'Speed Blitz 60 วินาที',
      victory: finalCorrect >= 5,
      correctCount: finalCorrect,
      totalAnswered: finalAnswered,
      maxCombo: finalCombo,
      earnedCoins: totalCoins,
      earnedXp: totalXp,
      coinBreakdown,
      blitzSubject,
    });
    setPhase('SUMMARY');
  }, [blitzSubject, buildCompactProfileSnapshot, commitProfile, isOfflineRun, sessionId, stopBlitzTimer, triggerConfetti, userId]);

  // Speed Blitz countdown loop
  useEffect(() => {
    if (phase !== 'SPEED_BLITZ') {
      stopBlitzTimer();
      return;
    }
    blitzTimerRef.current = window.setInterval(() => {
      setBlitzTimeLeft((prev) => {
        if (prev <= 1) {
          window.setTimeout(() => finishSpeedBlitz(), 0);
          return 0;
        }
        if (prev <= 11) {
          playTickUrgent();
        }
        return prev - 1;
      });
    }, 1000);

    return () => stopBlitzTimer();
  }, [phase, stopBlitzTimer, finishSpeedBlitz]);

  const buildOfflineFallbackQuestions = useCallback(
    (subject: SubjectKey | 'all', count: number): Question[] => {
      const filtered =
        subject === 'all'
          ? OFFLINE_PRACTICE_POOL
          : OFFLINE_PRACTICE_POOL.filter((q) => q.subject === subject);
      const pool = filtered.length >= 4 ? filtered : OFFLINE_PRACTICE_POOL;
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      return shuffled.slice(0, Math.min(count, shuffled.length));
    },
    []
  );

  const startBossBattle = useCallback(
    async (boss: ArenaBossConfig) => {
      setLoadingRun(true);
      setLoadError(null);
      setRevealed(null);
      setEliminatedIndices([]);
      setHintRevealed(false);
      setFloatingCallout(null);
      setActiveBoss(boss);
      setBossHp(boss.maxHp);
      setHearts(MAX_HEARTS);
      setCombo(0);
      setMaxCombo(0);
      setCorrectCount(0);
      setAnsweredCount(0);
      setRunCoins(0);
      setRunXp(0);
      setQIndex(0);
      runStartMsRef.current = Date.now();
      questionStartMsRef.current = Date.now();

      try {
        const res = await createSecureExamSession({
          mode: 'practice',
          title: `Boss Battle: ${boss.nameTh}`,
          subject: boss.subject,
          subjects: boss.subjects,
          gradeLevel: boss.gradeLevel ?? currentGrade,
          sourceTag: boss.sourceTag,
          count: boss.questionCount,
          shortfallResolution: 'include_review_repeats',
        });
        const mcqOnly = res.questions.filter(
          (q) => Array.isArray(q.choices) && q.choices.length === 4
        );
        if (mcqOnly.length === 0) {
          throw new Error('ไม่พบข้อสอบปรนัยในชุดนี้');
        }
        setSessionId(res.session.id);
        setIsOfflineRun(false);
        setQuestions(mcqOnly);
        playPowerUpSound();
        setPhase('BOSS_BATTLE');
      } catch {
        const fallback = buildOfflineFallbackQuestions(boss.subject, boss.questionCount);
        setSessionId(null);
        setIsOfflineRun(true);
        setQuestions(fallback);
        playPowerUpSound();
        setPhase('BOSS_BATTLE');
      } finally {
        setLoadingRun(false);
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Boss Battle: ${boss.nameTh}`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่นดวลบอส: ${boss.nameTh}`,
          detail: `วิชา ${boss.subject} · เป้าหมาย ${boss.questionCount} ข้อ`,
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Boss Battle: ${boss.nameTh}`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      }
    },
    [buildOfflineFallbackQuestions, currentGrade]
  );

  const startSpeedBlitz = useCallback(
    async (target: SubjectKey | 'all' | 'onet') => {
      setLoadingRun(true);
      setLoadError(null);
      setRevealed(null);
      setEliminatedIndices([]);
      setHintRevealed(false);
      setFloatingCallout(null);
      setBlitzSubject(target);
      setBlitzTimeLeft(BLITZ_START_SECONDS);
      setCombo(0);
      setMaxCombo(0);
      setCorrectCount(0);
      setAnsweredCount(0);
      setRunCoins(0);
      setRunXp(0);
      setQIndex(0);
      runStartMsRef.current = Date.now();
      questionStartMsRef.current = Date.now();

      try {
        const isOnet = target === 'onet';
        const res = await createSecureExamSession({
          mode: 'practice',
          title: isOnet ? 'Speed Blitz: O-NET ป.6' : `Speed Blitz: ${target}`,
          subject: isOnet ? 'all' : target,
          subjects: isOnet ? ['math', 'thai', 'science', 'english'] : undefined,
          gradeLevel: isOnet ? 'P6' : currentGrade,
          sourceTag: isOnet ? 'ONET_P6_BLUEPRINT_80' : undefined,
          count: 25,
          shortfallResolution: 'include_review_repeats',
        });
        const mcqOnly = res.questions.filter(
          (q) => Array.isArray(q.choices) && q.choices.length === 4
        );
        if (mcqOnly.length === 0) {
          throw new Error('ไม่พบข้อสอบสำหรับโหมดสายฟ้า');
        }
        setSessionId(res.session.id);
        setIsOfflineRun(false);
        setQuestions(mcqOnly);
        playPowerUpSound();
        setPhase('SPEED_BLITZ');
      } catch {
        const fallback = buildOfflineFallbackQuestions(target === 'onet' ? 'all' : target, 20);
        setSessionId(null);
        setIsOfflineRun(true);
        setQuestions(fallback);
        playPowerUpSound();
        setPhase('SPEED_BLITZ');
      } finally {
        setLoadingRun(false);
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Speed Blitz (${target})`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่น Speed Blitz 60 วิ (${target})`,
          detail: 'เริ่มโหมดตอบไวจับเวลา 60 วินาที',
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Speed Blitz (${target})`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      }
    },
    [buildOfflineFallbackQuestions, currentGrade]
  );

  const concludeBossRun = useCallback(
    (victory: boolean, boss: ArenaBossConfig) => {
      const bonusCoins = victory ? boss.rewardCoins : Math.round(boss.rewardCoins * 0.25);
      const bonusXp = victory ? boss.rewardXp : Math.round(boss.rewardXp * 0.35);
      const starsEarned: 1 | 2 | 3 = hearts >= 3 ? 3 : hearts === 2 ? 2 : 1;

      if (victory) {
        playVictoryFanfare();
        triggerConfetti();
      } else {
        playWrongBuzz();
      }

      const realElapsedSec = Math.max(5, Math.round((Date.now() - runStartMsRef.current) / 1000));
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const evoCoinBonus = victory ? (prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0) : 0;
      const totalCoins = runCoinsRef.current + bonusCoins + evoCoinBonus;
      const totalXp = runXpRef.current + bonusXp;
      const finalCorrect = correctRef.current;
      const finalAnswered = answeredRef.current;
      const accuracy = finalAnswered > 0 ? Math.round((finalCorrect / finalAnswered) * 100) : 0;

      const coinBreakdown: CoinBreakdownItem[] = [];
      if (runCoinsRef.current > 0) {
        coinBreakdown.push({ label: `โจมตีตอบถูก (${finalCorrect} ข้อ)`, coins: runCoinsRef.current });
      }
      if (bonusCoins > 0) {
        coinBreakdown.push({
          label: victory ? `โบนัสพิชิตบอส ${boss.nameTh}` : 'โบนัสปลอบใจนักสู้',
          coins: bonusCoins,
        });
      }
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: victory ? 'boss_victory' : 'boss_defeat',
          bossId: boss.id,
          bossStarsEarned: victory ? starsEarned : undefined,
          bonusCoins,
          bonusXp,
        });
        updatedProfileSnap = next;
        return next;
      });

      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + bonusCoins + evoCoinBonus;
      appendLocalCoinLedger(userId, {
        sourceType: 'boss_battle',
        sourceLabel: `ดวลบอส: ${boss.nameTh}`,
        deltaCoins: totalCoins,
        deltaXp: totalXp,
        balanceAfter: finalBalance,
        detail: `${victory ? `ชนะ ${starsEarned} ดาว` : 'จบรอบ'} · ถูก ${finalCorrect}/${finalAnswered} ข้อ`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      if (sessionId && !isOfflineRun) {
        submitSecureExamSession(sessionId, { elapsedSec: realElapsedSec }).catch(() => {});
      }

      void logUserGameRun({
        gameMode: 'boss_battle',
        title: boss.nameTh,
        subjectFilter: boss.subject,
        victory,
        score: finalCorrect,
        totalItems: Math.max(finalAnswered, finalCorrect),
        accuracy,
        maxCombo: maxComboRef.current,
        starsEarned: victory ? starsEarned : 0,
        activeSec: realElapsedSec,
        coinsEarned: totalCoins,
        xpEarned: totalXp,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { bossId: boss.id, heartsRemaining: hearts },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลดวลบอส: ${boss.nameTh}`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);

      setSummaryData({
        mode: 'boss',
        titleTh: boss.nameTh,
        victory,
        correctCount: finalCorrect,
        totalAnswered: finalAnswered,
        maxCombo: maxComboRef.current,
        earnedCoins: totalCoins,
        earnedXp: totalXp,
        coinBreakdown,
        bossConfig: boss,
      });
      setPhase('SUMMARY');
    },
    [buildCompactProfileSnapshot, commitProfile, hearts, isOfflineRun, sessionId, triggerConfetti, userId]
  );

  const handleSelectChoice = useCallback(
    async (choiceIdx: number) => {
      if (!currentQuestion || submittingAnswer || revealed) return;
      if (eliminatedIndices.includes(choiceIdx)) return;

      setSubmittingAnswer(true);
      try {
        let isCorrect = false;
        let correctIndex = 0;
        let explanation = currentQuestion.explanation ?? '';

        const qElapsedSec = Math.max(1, Math.round((Date.now() - questionStartMsRef.current) / 1000));
        const totalElapsedSec = Math.max(1, Math.round((Date.now() - runStartMsRef.current) / 1000));

        if (sessionId && !isOfflineRun) {
          const resp = await saveSecureExamAnswer(sessionId, {
            questionId: currentQuestion.id,
            selectedIndex: choiceIdx,
            timeSpentSec: qElapsedSec,
            elapsedSec: totalElapsedSec,
            currentIndex: qIndex,
            reveal: true,
          });
          isCorrect = Boolean(resp.revealed?.isCorrect);
          correctIndex = resp.revealed?.correctIndex ?? choiceIdx;
          explanation = resp.revealed?.explanation ?? explanation;
        } else {
          correctIndex = typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
          isCorrect = choiceIdx === correctIndex;
        }

        const nextCombo = isCorrect ? combo + 1 : 0;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        const speedCrit = isCorrect && qElapsedSec <= 10;
        const isCrit = isCorrect && (nextCombo >= 3 || speedCrit);
        const gainCoins = isCorrect ? (nextCombo >= 3 ? 12 : 8) + (speedCrit ? 4 : 0) : 0;
        const gainXp = isCorrect ? (nextCombo >= 3 ? 18 : 12) + (speedCrit ? 4 : 0) : 2;

        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        setAnsweredCount((c) => c + 1);
        if (isCorrect) setCorrectCount((c) => c + 1);
        setRunCoins((c) => c + gainCoins);
        setRunXp((x) => x + gainXp);

        commitProfile((prev) =>
          applyArenaAnswerProgress(prev, { isCorrect, currentCombo: nextCombo, speedCrit })
        );

        if (phase === 'BOSS_BATTLE' && activeBoss) {
          const dmg = isCorrect
            ? (nextCombo >= 3 ? 28 : 16) + (speedCrit ? 6 : 0)
            : 0;
          if (isCorrect) {
            playBossHit(isCrit);
            setBossShaking(true);
            window.setTimeout(() => setBossShaking(false), 260);
            setFloatingCallout(
              nextCombo >= 3
                ? `ท่าไม้ตาย COMBO x${nextCombo}! -${dmg} HP`
                : speedCrit
                ? `ตอบไวสายฟ้า (${qElapsedSec} วิ)! คริติคอล -${dmg} HP`
                : `โจมตีสำเร็จ! -${dmg} HP`
            );
            setBossHp((hp) => Math.max(0, hp - dmg));
          } else {
            playWrongBuzz();
            setFloatingCallout('บอสสวนกลับ! เสียหัวใจ 1 ดวง — อ่านเฉลยด้านล่างได้เลย');
            setHearts((h) => Math.max(0, h - 1));
          }

          setRevealed({
            selectedIndex: choiceIdx,
            correctIndex,
            isCorrect,
            explanation,
            damageDealt: dmg,
            isCrit,
          });
        } else if (phase === 'SPEED_BLITZ') {
          if (isCorrect) {
            playCorrectChime(nextCombo);
            if (nextCombo > 0 && nextCombo % 3 === 0) {
              setBlitzTimeLeft((t) => t + 5);
              setFloatingCallout(`COMBO x${nextCombo}! โบนัสเวลา +5 วินาที`);
            } else {
              setFloatingCallout(`ถูก! +${gainCoins} เหรียญ`);
            }
          } else {
            playWrongBuzz();
            setFloatingCallout('ยังไม่ถูก ลุยข้อต่อไปเลย!');
          }

          setRevealed({
            selectedIndex: choiceIdx,
            correctIndex,
            isCorrect,
            explanation,
          });

          // In Speed Blitz, auto-advance smoothly after a brief flash so pace stays thrilling
          window.setTimeout(() => {
            setRevealed(null);
            setEliminatedIndices([]);
            setHintRevealed(false);
            setQIndex((idx) => {
              if (idx + 1 >= questions.length) {
                finishSpeedBlitz();
                return idx;
              }
              return idx + 1;
            });
          }, isCorrect ? 420 : 950);
        }
      } catch {
        setLoadError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองอีกครั้ง');
      } finally {
        setSubmittingAnswer(false);
      }
    },
    [
      activeBoss,
      answeredCount,
      combo,
      commitProfile,
      currentQuestion,
      eliminatedIndices,
      finishSpeedBlitz,
      isOfflineRun,
      maxCombo,
      phase,
      qIndex,
      questions.length,
      revealed,
      sessionId,
      submittingAnswer,
    ]
  );

  const handleNextBossQuestion = useCallback(() => {
    if (!activeBoss) return;
    if (bossHp <= 0) {
      concludeBossRun(true, activeBoss);
      return;
    }
    if (hearts <= 0) {
      concludeBossRun(false, activeBoss);
      return;
    }
    if (qIndex + 1 >= questions.length) {
      // Ran out of questions — victory if dealt >= 65% HP damage
      concludeBossRun(bossHp <= activeBoss.maxHp * 0.35, activeBoss);
      return;
    }
    setRevealed(null);
    setEliminatedIndices([]);
    setHintRevealed(false);
    setFloatingCallout(null);
    questionStartMsRef.current = Date.now();
    setQIndex((i) => i + 1);
  }, [activeBoss, bossHp, concludeBossRun, hearts, qIndex, questions.length]);

  // Keyboard shortcuts (1-4 to pick choice, Enter for next in Boss Battle)
  useEffect(() => {
    if (phase !== 'BOSS_BATTLE' && phase !== 'SPEED_BLITZ') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleSelectChoice(Number(e.key) - 1);
      } else if (phase === 'BOSS_BATTLE' && revealed && e.key === 'Enter') {
        e.preventDefault();
        handleNextBossQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, revealed, handleSelectChoice, handleNextBossQuestion]);

  const handleUsePowerUp = async (key: PowerUpKey) => {
    if (!currentQuestion || revealed) return;
    if ((profile.powerUps[key] ?? 0) <= 0) {
      showToast('ไอเท็มหมดแล้ว ซื้อเติมได้ในร้านค้าคู่หูด้วยเหรียญครับ');
      return;
    }

    if (key === 'fiftyFifty') {
      if (eliminatedIndices.length > 0) return;
      try {
        let eliminated: number[] = [];
        if (sessionId && !isOfflineRun) {
          const res = await requestPracticeLifeline5050(sessionId, currentQuestion.id);
          eliminated = res.eliminatedIndices;
        } else {
          const correctIdx =
            typeof currentQuestion.correctIndex === 'number' ? currentQuestion.correctIndex : 0;
          const wrongs = [0, 1, 2, 3].filter((i) => i !== correctIdx);
          eliminated = wrongs.slice(0, 2);
        }
        setEliminatedIndices(eliminated);
        commitProfile((prev) => ({
          ...prev,
          powerUps: { ...prev.powerUps, fiftyFifty: Math.max(0, prev.powerUps.fiftyFifty - 1) },
        }));
        playPowerUpSound();
        setFloatingCallout('ใช้ 50:50 สำเร็จ! ตัดตัวเลือกที่ผิดออก 2 ข้อแล้ว');
      } catch {
        showToast('ไม่สามารถใช้ 50:50 กับข้อนี้ได้');
      }
      return;
    }

    if (key === 'heartTimeBoost') {
      if (phase === 'BOSS_BATTLE') {
        if (hearts >= MAX_HEARTS) {
          showToast('หัวใจเต็มอยู่แล้ว เก็บไว้ใช้ตอนหัวใจลดดีกว่าครับ');
          return;
        }
        setHearts((h) => Math.min(MAX_HEARTS, h + 1));
        setFloatingCallout('ฟื้นพลังหัวใจ +1 ดวง!');
      } else if (phase === 'SPEED_BLITZ') {
        setBlitzTimeLeft((t) => t + 15);
        setFloatingCallout('เพิ่มเวลา +15 วินาที!');
      }
      commitProfile((prev) => ({
        ...prev,
        powerUps: {
          ...prev.powerUps,
          heartTimeBoost: Math.max(0, prev.powerUps.heartTimeBoost - 1),
        },
      }));
      playPowerUpSound();
      return;
    }

    if (key === 'hintRadar') {
      if (hintRevealed) return;
      setHintRevealed(true);
      commitProfile((prev) => ({
        ...prev,
        powerUps: { ...prev.powerUps, hintRadar: Math.max(0, prev.powerUps.hintRadar - 1) },
      }));
      playPowerUpSound();
      setFloatingCallout('เปิดเรดาร์คำใบ้เรียบร้อย!');
    }
  };

  const handleClaimQuest = (questId: string) => {
    const target = profile.dailyQuests.find((q) => q.id === questId);
    if (!target || target.claimed || target.progress < target.target) return;
    playVictoryFanfare();
    triggerConfetti();
    const nextCoins = profile.coins + target.rewardCoins;
    commitProfile((prev) => ({
      ...prev,
      coins: prev.coins + target.rewardCoins,
      xp: prev.xp + target.rewardXp,
      dailyQuests: prev.dailyQuests.map((q) => (q.id === questId ? { ...q, claimed: true } : q)),
    }));
    recordCoinTransaction({
      direction: 'EARN',
      sourceType: 'quest_claim',
      sourceLabel: `รางวัลภารกิจ: ${target.titleTh}`,
      deltaCoins: target.rewardCoins,
      deltaXp: target.rewardXp,
      balanceAfter: nextCoins,
      detail: `ทำครบ ${target.target}/${target.target}`,
      breakdown: [{ label: `สำเร็จภารกิจ ${target.titleTh}`, coins: target.rewardCoins }],
    });
    showToast(`รับกล่องรางวัล +${target.rewardCoins} เหรียญ และ +${target.rewardXp} XP แล้ว!`);
  };

  const handleBuyOrEquipAccessory = (accId: PetAccessoryId, costCoins: number) => {
    const owned = profile.ownedAccessories.includes(accId);
    if (owned) {
      playCoinCollect();
      commitProfile((prev) => ({
        ...prev,
        equippedAccessory: prev.equippedAccessory === accId ? null : accId,
      }));
      return;
    }
    if (profile.coins < costCoins) {
      showToast(`เหรียญยังไม่พอ (ขาดอีก ${costCoins - profile.coins} เหรียญ) ลุยปราบบอสสะสมเพิ่มเลย!`);
      return;
    }
    playVictoryFanfare();
    triggerConfetti();
    const accMeta = PET_ACCESSORIES.find((a) => a.id === accId);
    const nextCoins = profile.coins - costCoins;
    commitProfile((prev) => ({
      ...prev,
      coins: prev.coins - costCoins,
      ownedAccessories: [...prev.ownedAccessories, accId],
      equippedAccessory: accId,
      petMood: 'proud',
    }));
    recordCoinTransaction({
      direction: 'SPEND',
      sourceType: 'shop_accessory',
      sourceLabel: `ซื้อเครื่องแต่งกาย: ${accMeta?.nameTh ?? accId}`,
      deltaCoins: -costCoins,
      deltaXp: 0,
      balanceAfter: nextCoins,
      detail: 'ปลดล็อกและสวมใส่ให้คู่หู',
      breakdown: [{ label: `ราคา ${accMeta?.nameTh ?? accId}`, coins: -costCoins }],
    });
    showToast('ซื้อและสวมใส่ไอเท็มให้คู่หูเรียบร้อยแล้ว!');
  };

  const handleBuyPowerUp = (key: PowerUpKey, costCoins: number, label: string) => {
    if (profile.coins < costCoins) {
      showToast(`เหรียญยังไม่พอสำหรับ ${label}`);
      return;
    }
    playCoinCollect();
    const nextCoins = profile.coins - costCoins;
    commitProfile((prev) => ({
      ...prev,
      coins: prev.coins - costCoins,
      powerUps: { ...prev.powerUps, [key]: (prev.powerUps[key] ?? 0) + 1 },
    }));
    recordCoinTransaction({
      direction: 'SPEND',
      sourceType: 'shop_powerup',
      sourceLabel: `ซื้อตัวช่วย: ${label}`,
      deltaCoins: -costCoins,
      deltaXp: 0,
      balanceAfter: nextCoins,
      detail: 'เพิ่มตัวช่วยในกระเป๋า +1 ชิ้น',
      breakdown: [{ label: `${label} ×1`, coins: -costCoins }],
    });
    showToast(`ซื้อ ${label} +1 ชิ้นเรียบร้อย!`);
  };

  const handleSavePetName = () => {
    const trimmed = petNameDraft.trim().slice(0, 24);
    if (!trimmed) return;
    commitProfile((prev) => ({ ...prev, petName: trimmed }));
    setEditingPetName(false);
    playCoinCollect();
  };

  const handlePetAction = (action: 'pet' | 'feed') => {
    const res = feedOrPlayWithPet(profile, action);
    if (!res.ok) {
      showToast(res.reason || 'เหรียญยังไม่พอครับ');
      return;
    }
    playPetHappy();
    commitProfile(() => res.nextProfile);
    if (action === 'feed') {
      recordCoinTransaction({
        direction: 'SPEND',
        sourceType: 'pet_feed',
        sourceLabel: `ให้ขนมปลาคู่หู (${profile.petName})`,
        deltaCoins: -25,
        deltaXp: 15,
        balanceAfter: res.nextProfile.coins,
        detail: 'รับบัฟ +25% XP รอบถัดไป + ความผูกพัน +30',
        breakdown: [{ label: 'ค่าขนมปลาคู่หู', coins: -25 }],
      });
    }
    void logUserActivityEvent({
      category: 'GAME',
      eventType: action === 'feed' ? 'PET_FEED' : 'PET_PLAY',
      moduleKey: 'game_arena',
      screenLabel: 'ดูแลคู่หูสัตว์เลี้ยง',
      activityState: 'IN_GAME',
      title: action === 'feed' ? `ให้ขนมปลา ${profile.petName}` : `ลูบหัวเล่นกับ ${profile.petName}`,
      detail: `ความผูกพัน ${res.nextProfile.petAffection}/100 · คงเหลือ ${res.nextProfile.coins} เหรียญ`,
    });
    if (action === 'feed') {
      showToast(`ให้ขนมปลา ${profile.petName} แล้ว! รับบัฟ +25% XP รอบถัดไป +15 XP`);
    } else {
      showToast(`${profile.petName} ดีใจมาก! ความผูกพันเพิ่มเป็น ${res.nextProfile.petAffection}/100`);
    }
  };

  const handleOpenTreasureChest = () => {
    const res = openArenaTreasureChest(profile);
    if (!res.ok || !res.reward) {
      showToast(res.reason || 'ไม่สามารถเปิดหีบสมบัติได้ในขณะนี้');
      return;
    }
    playChestOpen();
    if (res.reward.rarity !== 'common') {
      triggerConfetti();
    }
    commitProfile(() => res.nextProfile);
    setLastChestReward(res.reward);
    showToast(res.reward.titleTh);

    const paidCost = res.costPaid ?? 0;
    if (!res.usedFreeDaily && paidCost > 0) {
      recordCoinTransaction({
        direction: 'SPEND',
        sourceType: 'treasure_chest',
        sourceLabel: `เปิดหีบสมบัติเพิ่ม (ครั้งที่ ${res.nextProfile.dailyChestOpensToday}/${MAX_DAILY_CHEST_OPENS} วันนี้)`,
        deltaCoins: -paidCost,
        deltaXp: 0,
        balanceAfter: profile.coins - paidCost,
        detail: 'ใช้เหรียญเปิดหีบเพิ่มเติมในโควตาประจำวัน',
        breakdown: [{ label: 'ค่าเปิดหีบสมบัติเพิ่ม', coins: -paidCost }],
      });
    }
    if (res.reward.coinsAwarded > 0 || res.reward.xpAwarded > 0) {
      recordCoinTransaction({
        direction: 'EARN',
        sourceType: 'treasure_chest',
        sourceLabel: `รางวัลหีบสมบัติ: ${res.reward.titleTh}`,
        deltaCoins: res.reward.coinsAwarded,
        deltaXp: res.reward.xpAwarded,
        balanceAfter: res.nextProfile.coins,
        detail: `${res.usedFreeDaily ? 'หีบฟรีประจำวัน' : 'หีบเปิดเพิ่ม'} · ${res.reward.detailTh}`,
        breakdown:
          res.reward.coinsAwarded > 0
            ? [{ label: res.reward.titleTh, coins: res.reward.coinsAwarded }]
            : [],
      });
    }

    void logUserActivityEvent({
      category: 'GAME',
      eventType: 'TREASURE_CHEST_OPEN',
      moduleKey: 'game_arena',
      screenLabel: 'เปิดหีบสมบัติประจำวัน',
      activityState: 'IN_GAME',
      title: `เปิดหีบสมบัติได้: ${res.reward.titleTh}`,
      detail: `${res.usedFreeDaily ? 'ฟรีประจำวัน' : `จ่าย ${paidCost} เหรียญ`} · ครั้งที่ ${res.nextProfile.dailyChestOpensToday}/${MAX_DAILY_CHEST_OPENS} · คงเหลือ ${res.nextProfile.coins} เหรียญ`,
    });
  };

  const handleConsumePowerUpForTower = useCallback(
    (key: PowerUpKey): boolean => {
      if ((profile.powerUps[key] ?? 0) <= 0) {
        showToast('ไอเท็มหมดแล้ว ซื้อเติมได้ในร้านค้าคู่หูครับ');
        return false;
      }
      commitProfile((prev) => ({
        ...prev,
        powerUps: { ...prev.powerUps, [key]: Math.max(0, (prev.powerUps[key] ?? 0) - 1) },
      }));
      return true;
    },
    [commitProfile, profile.powerUps, showToast]
  );

  const handleTowerAnswerProgress = useCallback(
    (params: { isCorrect: boolean; currentCombo: number; speedCrit: boolean }) => {
      commitProfile((prev) => applyArenaAnswerProgress(prev, params));
    },
    [commitProfile]
  );

  const handleTowerFinish = useCallback(
    (summary: TowerRunSummary) => {
      if (summary.cashedOut || summary.floorsCleared >= 5) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const evoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const totalCoins = summary.coinsEarned + evoCoinBonus;
      const coinBreakdown: CoinBreakdownItem[] = [
        {
          label: `รางวัลหอคอย (ถึงชั้น ${summary.floorsCleared}${summary.cashedOut ? ' · ถอนปลอดภัย' : ''})`,
          coins: summary.coinsEarned,
        },
      ];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'tower_finish',
          bonusCoins: summary.coinsEarned,
          bonusXp: summary.xpEarned,
          towerFloor: summary.floorsCleared,
          maxComboInRun: summary.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'tower_climb',
        sourceLabel: `หอคอยนักปราชญ์ (${summary.subjectFilter})`,
        deltaCoins: totalCoins,
        deltaXp: summary.xpEarned,
        balanceAfter: finalBalance,
        detail: `พิชิตชั้นที่ ${summary.floorsCleared} · คอมโบสูงสุด x${summary.maxCombo}`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      const activeSec = Math.max(5, Math.round((Date.now() - sideGameStartMsRef.current) / 1000));
      const accuracy =
        summary.totalAnswered > 0 ? Math.round((summary.floorsCleared / summary.totalAnswered) * 100) : 0;
      void logUserGameRun({
        gameMode: 'tower_climb',
        title: `หอคอยเอาตัวรอด (${summary.subjectFilter})`,
        subjectFilter: summary.subjectFilter,
        victory: summary.cashedOut || summary.floorsCleared >= 5,
        score: summary.floorsCleared,
        totalItems: Math.max(summary.totalAnswered, summary.floorsCleared),
        accuracy,
        maxCombo: summary.maxCombo,
        floorsCleared: summary.floorsCleared,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: summary.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { cashedOut: summary.cashedOut },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลหอคอยเอาตัวรอด ชั้น ${summary.floorsCleared}`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleMatchBlitzComplete = useCallback(
    (res: MatchBlitzResult) => {
      if (res.pairsMatched >= 6) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const evoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const totalCoins = res.coinsEarned + evoCoinBonus;
      const coinBreakdown: CoinBreakdownItem[] = [
        { label: `จับคู่สำเร็จ ${res.pairsMatched} คู่ (${res.wavesCleared} เวฟ)`, coins: res.coinsEarned },
      ];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'match_finish',
          bonusCoins: res.coinsEarned,
          bonusXp: res.xpEarned,
          matchScore: res.score,
          correctDelta: res.pairsMatched,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      appendLocalCoinLedger(userId, {
        sourceType: 'match_blitz',
        sourceLabel: `จับคู่สายฟ้า: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `${res.score} แต้ม · ${res.pairsMatched} คู่ · คอมโบสูงสุด x${res.maxCombo}`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      const activeSec = Math.max(5, Math.round((Date.now() - sideGameStartMsRef.current) / 1000));
      void logUserGameRun({
        gameMode: 'match_blitz',
        title: `จับคู่สายฟ้า: ${res.deckTitleTh}`,
        subjectFilter: res.deckId,
        victory: res.pairsMatched >= 6,
        score: res.score,
        totalItems: res.pairsMatched,
        accuracy: res.pairsMatched > 0 ? 100 : 0,
        maxCombo: res.maxCombo,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { wavesCleared: res.wavesCleared },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลจับคู่สายฟ้า (${res.score} คะแนน)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const handleBombDefusalComplete = useCallback(
    (res: BombDefusalResult) => {
      if (res.defusedCount >= 8) {
        triggerConfetti();
      }
      const prevEvo = getPetEvolution(profileRef.current.xp);
      const evoCoinBonus = prevEvo.stage === 3 ? 12 : prevEvo.stage === 2 ? 5 : 0;
      const totalCoins = res.coinsEarned + evoCoinBonus;
      const coinBreakdown: CoinBreakdownItem[] = [...res.coinBreakdown];
      if (evoCoinBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคู่หู (${prevEvo.titleTh})`, coins: evoCoinBonus });
      }

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'bomb_finish',
          bonusCoins: res.coinsEarned,
          bonusXp: res.xpEarned,
          bombScore: res.defusedCount,
          correctDelta: res.defusedCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = (updatedProfileSnap as GameArenaProfile | null)?.coins ?? profileRef.current.coins + totalCoins;
      const bombAccuracy =
        res.totalAttempted > 0 ? Math.round((res.defusedCount / res.totalAttempted) * 100) : 0;
      appendLocalCoinLedger(userId, {
        sourceType: 'bomb_defusal',
        sourceLabel: `กู้ระเบิดถูก-ผิด: ${res.deckTitleTh}`,
        deltaCoins: totalCoins,
        deltaXp: res.xpEarned,
        balanceAfter: finalBalance,
        detail: `กู้สำเร็จ ${res.defusedCount}/${res.totalAttempted} ลูก · แม่นยำ ${bombAccuracy}% · ผ่าน ${res.wavesCleared} เวฟ`,
        breakdown: coinBreakdown,
      });
      setLedgerRefreshKey((k) => k + 1);

      void logUserGameRun({
        gameMode: 'bomb_defusal',
        title: `กู้ระเบิดถูก-ผิด: ${res.deckTitleTh}`,
        subjectFilter: res.deckKey,
        victory: res.defusedCount >= 8,
        score: res.defusedCount,
        totalItems: res.totalAttempted,
        accuracy: bombAccuracy,
        maxCombo: res.maxCombo,
        activeSec: res.activeSec,
        coinsEarned: totalCoins,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { wavesCleared: res.wavesCleared },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel: `สรุปผลกู้ระเบิดความรู้ (${res.defusedCount} ลูก)`,
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);
    },
    [buildCompactProfileSnapshot, commitProfile, triggerConfetti, userId]
  );

  const petReactionLine = useMemo(() => {
    if (phase === 'BOSS_BATTLE' || phase === 'SPEED_BLITZ') {
      if (combo >= 5) return `${profile.petName}: สุดยอดไปเลย! คอมโบ x${combo} บอสสั่นแล้ว!`;
      if (combo >= 3) return `${profile.petName}: ไฟลุกแล้ว! ตอบถูกอีกข้อตีคริติคอลแรงขึ้นอีก!`;
      if (revealed && !revealed.isCorrect)
        return `${profile.petName}: ไม่เป็นไรนะ! อ่านเฉลยทีละสเต็ปแล้วลุยข้อต่อไปกัน`;
      return `${profile.petName}: สู้ๆ นะ ${studentName || 'ผู้กล้า'} เราเชียร์อยู่ข้างๆ!`;
    }
    return `${profile.petName}: วันนี้พร้อมปราบบอส ปีนหอคอย กู้ระเบิด หรือดวลจับคู่สายฟ้ากันไหม?`;
  }, [combo, phase, profile.petName, revealed, studentName]);

  /* ==================== NEW MODE: TOWER CLIMB ==================== */
  if (phase === 'TOWER_CLIMB') {
    return (
      <>
        <ConfettiBurst triggerKey={confettiKey} />
        <TowerClimbMode
          currentGrade={currentGrade}
          subjectFilter={towerSubject}
          bestTowerFloor={profile.bestTowerFloor}
          powerUps={profile.powerUps}
          onConsumePowerUp={handleConsumePowerUpForTower}
          onAnswerProgress={handleTowerAnswerProgress}
          onFinish={handleTowerFinish}
          onExit={() => setPhase('HUB')}
        />
      </>
    );
  }

  /* ==================== NEW MODE: MATCH-PAIR BLITZ ==================== */
  if (phase === 'MATCH_BLITZ') {
    return (
      <>
        <ConfettiBurst triggerKey={confettiKey} />
        <MatchBlitzGame
          initialDeckId={matchDeckId}
          bestMatchScore={profile.bestMatchScore}
          onComplete={handleMatchBlitzComplete}
          onExit={() => setPhase('HUB')}
        />
      </>
    );
  }

  /* ==================== NEW MODE: BOMB DEFUSAL TRUE/FALSE ==================== */
  if (phase === 'BOMB_DEFUSAL') {
    return (
      <>
        <ConfettiBurst triggerKey={confettiKey} />
        <BombDefusalGame
          initialDeck={bombDeckKey}
          bestBombScore={profile.bestBombScore}
          onComplete={handleBombDefusalComplete}
          onExit={() => setPhase('HUB')}
        />
      </>
    );
  }

  /* ==================== PVP BATTLE (REALTIME 1v1) ==================== */
  if (phase === 'PVP_BATTLE') {
    return (
      <PvpBattleMode studentName={studentName} onExit={() => setPhase('HUB')} />
    );
  }

  if (phase === 'TOURNAMENT') {
    return (
      <TournamentMode studentName={studentName} mode="tournament" onExit={() => setPhase('HUB')} />
    );
  }

  if (phase === 'TEAM_2V2') {
    return (
      <TournamentMode studentName={studentName} mode="team2v2" onExit={() => setPhase('HUB')} />
    );
  }

  if (phase === 'AI_BOSS_DUEL') {
    return <AiBossDuel studentName={studentName} onExit={() => setPhase('HUB')} />;
  }

  if (phase === 'GAME_SHOP') {
    return <ShopPanel studentName={studentName} onExit={() => setPhase('HUB')} />;
  }

  /* ==================== ACTIVE GAME STAGE (BOSS BATTLE / SPEED BLITZ) ==================== */
  if (phase === 'BOSS_BATTLE' || phase === 'SPEED_BLITZ') {
    const isBoss = phase === 'BOSS_BATTLE' && activeBoss !== null;
    const hpPct = isBoss ? Math.max(0, Math.round((bossHp / activeBoss.maxHp) * 100)) : 0;
    const subjMeta = currentQuestion ? SUBJECT_MAP[currentQuestion.subject] : null;

    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <ConfettiBurst triggerKey={confettiKey} />

        {/* Unobtrusive Top Arena HUD */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                stopBlitzTimer();
                setPhase('HUB');
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับลานเกม
            </button>

            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-300 tabular-nums">
              <span>
                ข้อ {Math.min(qIndex + 1, questions.length)}/{questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                <Coins className="h-3.5 w-3.5" />+{runCoins}
              </span>
              {combo >= 2 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-bold text-orange-300">
                    <Flame className="h-3.5 w-3.5" />
                    Combo x{combo}
                  </span>
                </>
              )}
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundOn ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Boss vs Player Stage OR Speed Blitz Timer */}
          {isBoss && activeBoss ? (
            <div className="mt-4 grid grid-cols-1 items-center gap-4 border-t border-slate-800 pt-4 sm:grid-cols-[auto_1fr_auto]">
              <div className="flex items-center gap-3">
                <BossArtwork boss={activeBoss} shaking={bossShaking} size="md" />
                <div>
                  <div className="text-xs text-amber-300">{activeBoss.titleTh}</div>
                  <h2 className="text-base font-bold text-white sm:text-lg">{activeBoss.nameTh}</h2>
                  <div className="mt-2 w-48 sm:w-56">
                    <div className="mb-1 flex items-center justify-between text-xs font-semibold tabular-nums">
                      <span className="text-rose-300">HP บอส</span>
                      <span className="text-white">
                        {bossHp} / {activeBoss.maxHp}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-rose-500 transition-all duration-300"
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="hidden text-center sm:block">
                {floatingCallout ? (
                  <p className="text-sm font-bold text-amber-300">{floatingCallout}</p>
                ) : (
                  <p className="text-xs text-slate-400">
                    ตอบถูกต่อเนื่อง x3 ปล่อยท่าไม้ตายตีแรง 28 HP
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-right">
                  <div className="text-xs text-slate-400">พลังชีวิตผู้กล้า</div>
                  <div className="mt-1 flex items-center gap-1" aria-label={`หัวใจคงเหลือ ${hearts} จาก ${MAX_HEARTS}`}>
                    {Array.from({ length: MAX_HEARTS }).map((_, idx) => (
                      <Heart
                        key={idx}
                        className={`h-5 w-5 transition-transform duration-200 ${
                          idx < hearts
                            ? 'fill-rose-500 text-rose-500 scale-100'
                            : 'fill-slate-800 text-slate-700 scale-90'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                    {hearts}/{MAX_HEARTS} หัวใจ
                  </div>
                </div>
                <PetPortrait
                  petName={profile.petName}
                  accessory={profile.equippedAccessory}
                  imageSrc={petEvo.imageSrc}
                  stage={petEvo.stage}
                  size="sm"
                />
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
              <div className="flex items-center gap-3">
                <PetPortrait
                  petName={profile.petName}
                  accessory={profile.equippedAccessory}
                  imageSrc={petEvo.imageSrc}
                  stage={petEvo.stage}
                  size="sm"
                />
                <div>
                  <div className="text-xs text-sky-300">Speed Blitz · โหมดสายฟ้า</div>
                  <div className="text-base font-bold text-white tabular-nums">
                    ตอบถูกแล้ว {correctCount} ข้อ · สูงสุดเคยทำ {profile.bestBlitzScore} ข้อ
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className={`flex items-center gap-2 rounded-xl border px-4 py-2 font-mono text-2xl font-bold tabular-nums ${
                    blitzTimeLeft <= 10
                      ? 'border-rose-500 bg-rose-950/60 text-rose-300'
                      : 'border-slate-700 bg-slate-800 text-amber-300'
                  }`}
                >
                  <Clock className="h-5 w-5" />
                  {blitzTimeLeft}s
                </div>
              </div>
            </div>
          )}

          {floatingCallout && (
            <div className="mt-3 border-t border-slate-800 pt-2.5 text-center text-xs font-semibold text-amber-300 sm:hidden">
              {floatingCallout}
            </div>
          )}
        </div>

        {/* Game-Show Power-Up Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-600">{petReactionLine}</div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(revealed) || eliminatedIndices.length > 0 || profile.powerUps.fiftyFifty <= 0}
              onClick={() => handleUsePowerUp('fiftyFifty')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Divide className="h-3.5 w-3.5" />
              50:50 ({profile.powerUps.fiftyFifty})
            </button>
            <button
              type="button"
              disabled={Boolean(revealed) || profile.powerUps.heartTimeBoost <= 0}
              onClick={() => handleUsePowerUp('heartTimeBoost')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {isBoss ? <Heart className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              {isBoss ? 'หัวใจ +1' : 'เวลา +15 วิ'} ({profile.powerUps.heartTimeBoost})
            </button>
            <button
              type="button"
              disabled={Boolean(revealed) || hintRevealed || profile.powerUps.hintRadar <= 0}
              onClick={() => handleUsePowerUp('hintRadar')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              คำใบ้ฟรี ({profile.powerUps.hintRadar})
            </button>
          </div>
        </div>

        {/* Question Card */}
        {currentQuestion && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-800">
                {subjMeta?.nameTh ?? currentQuestion.subject}
              </span>
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.topic}</span>
              {currentQuestion.gradeLevel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>ระดับ {GRADE_LEVEL_LABELS[currentQuestion.gradeLevel]}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono">{currentQuestion.code}</span>
            </div>

            <div className="mt-3 whitespace-pre-line text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
              {currentQuestion.question}
            </div>

            {currentQuestion.illustration_type && currentQuestion.illustration_type !== 'none' && (
              <div className="mt-4">
                <QuestionIllustration
                  type={currentQuestion.illustration_type}
                  data={currentQuestion.illustration_data}
                  compact
                />
              </div>
            )}

            {hintRevealed && currentQuestion.hint && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
                <span className="font-bold">คำใบ้เรดาร์:</span> {currentQuestion.hint}
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {currentQuestion.choices.map((choiceText, idx) => {
                const isEliminated = eliminatedIndices.includes(idx);
                const isSelected = revealed?.selectedIndex === idx;
                const isCorrectChoice = revealed?.correctIndex === idx;

                let btnStyle =
                  'border-slate-200 bg-white text-slate-800 hover:border-sky-400 hover:bg-sky-50/50';
                if (isEliminated) {
                  btnStyle = 'border-slate-100 bg-slate-50 text-slate-300 line-through opacity-45';
                } else if (revealed) {
                  if (isCorrectChoice) {
                    btnStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950';
                  } else if (isSelected && !revealed.isCorrect) {
                    btnStyle = 'border-rose-400 bg-rose-50 text-rose-950';
                  } else {
                    btnStyle = 'border-slate-200 bg-slate-50/60 text-slate-500';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={submittingAnswer || Boolean(revealed) || isEliminated}
                    onClick={() => handleSelectChoice(idx)}
                    className={`flex min-h-[56px] items-start gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-all duration-150 ${btnStyle}`}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20 bg-white/80 font-mono text-xs font-bold">
                      {CHOICE_LABELS[idx]}
                    </span>
                    <span className="leading-snug">{choiceText}</span>
                  </button>
                );
              })}
            </div>

            {loadError && (
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {loadError}
              </div>
            )}

            {/* Boss Battle Instant Feedback + 3-Mode Thai Step Explanation */}
            {phase === 'BOSS_BATTLE' && revealed && (
              <div className="mt-5 space-y-4 border-t border-slate-200 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div
                      className={`text-sm font-bold ${
                        revealed.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {revealed.isCorrect
                        ? revealed.isCrit
                          ? `เยี่ยมมาก! ตีคริติคอลลดเลือดบอส -${revealed.damageDealt} HP`
                          : `ตอบถูกต้อง! โจมตีบอส -${revealed.damageDealt} HP`
                        : `ยังไม่ถูก (คำตอบที่ถูกคือข้อ ${CHOICE_LABELS[revealed.correctIndex]})`}
                    </div>
                    <p className="text-xs text-slate-500">
                      ดูเฉลยแบบทีละสเต็ป / ละเอียด / แบบเด็ก ป.1 พร้อมแปลภาษาไทยได้ทันที
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextBossQuestion}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {bossHp <= 0
                      ? 'รับรางวัลพิชิตบอส'
                      : hearts <= 0
                      ? 'สรุปผลการต่อสู้'
                      : qIndex + 1 >= questions.length
                      ? 'ดูผลสรุปรอบนี้'
                      : 'ลุยข้อถัดไป'}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {revealed.explanation && (
                  <ExplanationModeBox
                    explanation={revealed.explanation}
                    question={currentQuestion.question}
                    subject={currentQuestion.subject}
                    topic={currentQuestion.topic}
                    subtopic={currentQuestion.subtopic}
                    hint={currentQuestion.hint}
                    choices={currentQuestion.choices}
                    correctIndex={revealed.correctIndex}
                    questionKey={`arena-${currentQuestion.id}`}
                    compact
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ==================== VICTORY / ROUND SUMMARY ==================== */
  if (phase === 'SUMMARY' && summaryData) {
    const accuracy =
      summaryData.totalAnswered > 0
        ? Math.round((summaryData.correctCount / summaryData.totalAnswered) * 100)
        : 0;

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <ConfettiBurst triggerKey={confettiKey} />

        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex justify-center">
            {summaryData.bossConfig ? (
              <BossArtwork boss={summaryData.bossConfig} size="md" />
            ) : (
              <PetPortrait
                petName={profile.petName}
                accessory={profile.equippedAccessory}
                imageSrc={petEvo.imageSrc}
                stage={petEvo.stage}
                size="md"
              />
            )}
          </div>

          <p className="mt-4 text-xs font-semibold text-amber-700">
            {summaryData.mode === 'boss' ? 'สรุปศึกปราบบอส' : 'สรุปรอบ Speed Blitz 60 วินาที'}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {summaryData.victory
              ? `ชนะแล้ว! พิชิต ${summaryData.titleTh} สำเร็จ`
              : `เก่งมากที่สู้เต็มที่กับ ${summaryData.titleTh}`}
          </h2>
          {summaryData.bossConfig && (
            <p className="mt-2 text-sm text-slate-600">
              “{summaryData.victory ? summaryData.bossConfig.tauntVictory : 'ฝึกเพิ่มอีกนิดแล้วกลับมาท้าข้าใหม่ได้เลย!'}”
            </p>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ตอบถูก</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {summaryData.correctCount}/{summaryData.totalAnswered}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{summaryData.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">รางวัลรอบนี้</div>
              <div className="mt-1 font-mono text-sm font-bold text-amber-700 tabular-nums">
                +{summaryData.earnedCoins} เหรียญ · +{summaryData.earnedXp} XP
              </div>
            </div>
          </div>

          {summaryData.coinBreakdown && summaryData.coinBreakdown.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>ใบเสร็จเหรียญรอบนี้ (บันทึกเข้าบัญชีเหรียญแล้ว)</span>
                <span className="font-mono tabular-nums">รวม +{summaryData.earnedCoins} เหรียญ</span>
              </div>
              <div className="mt-2 space-y-1 text-xs text-slate-700">
                {summaryData.coinBreakdown.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span>{item.label}</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      +{item.coins} เหรียญ
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (summaryData.mode === 'boss' && summaryData.bossConfig) {
                  startBossBattle(summaryData.bossConfig);
                } else {
                  startSpeedBlitz(summaryData.blitzSubject ?? 'onet');
                }
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นอีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => {
                setHubTab('history');
                setPhase('HUB');
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-5 py-2.5 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <Coins className="h-4 w-4" />
              ดูบัญชีเหรียญละเอียด
            </button>
            <button
              type="button"
              onClick={() => setPhase('HUB')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              กลับหน้าลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== MAIN ARENA HUB ==================== */
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ConfettiBurst triggerKey={confettiKey} />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold text-amber-200 shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {/* Hero Companion & Status Strip (Single focal anchor) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <PetPortrait
              petName={profile.petName}
              accessory={profile.equippedAccessory}
              imageSrc={petEvo.imageSrc}
              stage={petEvo.stage}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-sky-700">ลานเกมติวสอบ · Game Arena</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-700">{petEvo.titleTh}</span>
                <span aria-hidden="true">·</span>
                <span>ระดับ {GRADE_LEVEL_LABELS[currentGrade]}</span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2">
                {editingPetName ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={petNameDraft}
                      onChange={(e) => setPetNameDraft(e.target.value)}
                      maxLength={24}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-bold text-slate-900 focus:border-sky-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSavePetName}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> บันทึก
                    </button>
                  </div>
                ) : (
                  <>
                    <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                      {profile.petName}
                    </h1>
                    <button
                      type="button"
                      onClick={() => {
                        setPetNameDraft(profile.petName);
                        setEditingPetName(true);
                      }}
                      aria-label="เปลี่ยนชื่อคู่หู"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>

              <p className="mt-1 text-xs text-slate-600">{petReactionLine}</p>

              {/* Level XP & Evolution Progress */}
              <div className="mt-3 max-w-md">
                <div className="mb-1 flex items-center justify-between text-xs tabular-nums">
                  <span className="font-semibold text-slate-800">
                    Lv.{levelInfo.level} · {levelInfo.titleTh}
                  </span>
                  <span className="text-slate-500">
                    {levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP
                    {petEvo.nextStageLevel ? ` · ร่างถัดไป Lv.${petEvo.nextStageLevel}` : ' · ร่างสูงสุด'}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-sky-600 transition-all duration-300"
                    style={{ width: `${levelInfo.progressPct}%` }}
                  />
                </div>
              </div>

              {/* Interactive Pet Care Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePetAction('pet')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <Smile className="h-3.5 w-3.5 text-amber-600" />
                  ลูบหัว (ผูกพัน {profile.petAffection}/100)
                </button>
                <button
                  type="button"
                  onClick={() => handlePetAction('feed')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap"
                >
                  <Fish className="h-3.5 w-3.5 text-amber-700" />
                  ให้ขนมปลา (25 เหรียญ · +25% XP)
                </button>
                {profile.petXpBoostRuns > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                    บัฟ XP +25% เหลือ {profile.petXpBoostRuns} รอบ
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Key Stats & Sound Control */}
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 lg:border-t-0 lg:pt-0">
            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-left sm:grid-cols-4 sm:text-right">
              <div>
                <div className="text-xs text-slate-500">เหรียญสะสม</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-base font-bold text-amber-700 tabular-nums sm:justify-end">
                  <Coins className="h-4 w-4" />
                  {profile.coins}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">หอคอยสูงสุด</div>
                <div className="mt-0.5 font-mono text-base font-bold text-indigo-700 tabular-nums">
                  ชั้น {profile.bestTowerFloor}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">จับคู่สูงสุด</div>
                <div className="mt-0.5 font-mono text-base font-bold text-sky-700 tabular-nums">
                  {profile.bestMatchScore} แต้ม
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">บอสที่ชนะ</div>
                <div className="mt-0.5 font-mono text-base font-bold text-emerald-700 tabular-nums">
                  {Object.values(profile.bossDefeats).reduce((a, b) => a + b, 0)} ครั้ง
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              {soundOn ? <Volume2 className="h-4 w-4 text-sky-600" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
              {soundOn ? 'เปิดเสียงเกม' : 'ปิดเสียงเกม'}
            </button>
          </div>
        </div>
      </div>

      {/* Segmented Interactive Tab Bar */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
        {(
          [
            { key: 'bosses', label: 'ปราบบอส (6 ตัว)', icon: Swords },
            { key: 'tower', label: 'หอคอยนักปราชญ์', icon: Castle },
            { key: 'match', label: 'จับคู่สายฟ้า', icon: Layers },
            { key: 'bomb', label: 'กู้ระเบิดถูก-ผิด', icon: ShieldAlert },
            { key: 'blitz', label: 'Speed Blitz 60 วิ', icon: Zap },
            { key: 'pvp', label: 'PvP & ทัวร์นาเมนต์', icon: Users },
            {
              key: 'quests',
              label:
                freeDailyChestReady || unclaimedQuestCount > 0
                  ? `หีบสมบัติ & ภารกิจ (${(freeDailyChestReady ? 1 : 0) + unclaimedQuestCount})`
                  : 'หีบสมบัติ & ภารกิจ',
              icon: Gift,
            },
            { key: 'pet_shop', label: 'ร้านค้าคู่หู', icon: ShoppingBag },
            { key: 'game_shop', label: 'ร้านค้า & ภารกิจรายวัน', icon: Gift },
            { key: 'history', label: 'ประวัติ & บัญชีเหรียญ', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = hubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setHubTab(tab.key)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BOSS BATTLES WITH 1-3 STAR MASTERY */}
      {hubTab === 'bosses' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ARENA_BOSSES.map((boss) => {
            const defeats = profile.bossDefeats[boss.id] ?? 0;
            const stars = profile.bossStars[boss.id] ?? 0;
            return (
              <div
                key={boss.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    <BossArtwork boss={boss} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-semibold ${boss.badgeColorClass}`}>
                        {boss.titleTh}
                      </div>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900 leading-snug">
                        {boss.nameTh}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">{boss.subtitleTh}</p>
                      <div className="mt-2 flex items-center gap-1" aria-label={`ดาวความเชี่ยวชาญ ${stars} จาก 3`}>
                        {[1, 2, 3].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-200'
                            }`}
                          />
                        ))}
                        <span className="ml-1 text-[11px] font-medium text-slate-500 tabular-nums">
                          {stars > 0 ? `${stars}/3 ดาว` : 'ยังไม่พิชิต'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-xs italic text-slate-600">“{boss.tauntIntro}”</p>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
                    <span>HP {boss.maxHp}</span>
                    <span aria-hidden="true">·</span>
                    <span>{boss.questionCount} ข้อ</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-700">+{boss.rewardCoins} เหรียญ</span>
                    {defeats > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700">ชนะแล้ว {defeats} ครั้ง</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loadingRun}
                  onClick={() => startBossBattle(boss)}
                  className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Swords className="h-4 w-4" />
                  {loadingRun ? 'กำลังจัดเตรียมด่าน...' : 'เริ่มสู้บอส'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: ENDLESS SURVIVAL TOWER */}
      {hubTab === 'tower' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!towerBannerFailed && (
              <img
                src={TOWER_FORTRESS_IMAGE_SRC}
                alt="หอคอยนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setTowerBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300">
                โหมดผจญภัยไร้ขีดจำกัด · สถิติสูงสุดของคุณคือ ชั้นที่ {profile.bestTowerFloor}
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                หอคอยนักปราชญ์ (Endless Survival Tower)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ไต่ชั้นหอคอยไปเรื่อยๆ ด้วยหัวใจ 3 ดวง ทุกชั้นที่ 5 คือด่านมินิบอสรับเหรียญ 2 เท่า!
                เมื่อผ่านด่านมินิบอส เลือกได้ว่าจะ “รับสมบัติลงหอปลอดภัย” หรือ “เสี่ยงลุยชั้นถัดไป” เพื่อคูณรางวัลเพิ่ม!
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  { key: 'onet', title: 'หอคอย O-NET ป.6 (4 วิชา)', desc: 'คัดจากคลัง O-NET 400 ข้อ ไต่ชั้นล่ารางวัลใหญ่' },
                  { key: 'math', title: 'หอคอยคณิตศาสตร์', desc: 'ลับสมองคิดเลข เรขาคณิต โจทย์ปัญหาไต่ระดับ' },
                  { key: 'science', title: 'หอคอยวิทยาศาสตร์', desc: 'การทดลอง วงจรไฟฟ้า ดาราศาสตร์ ระบบนิเวศ' },
                  { key: 'english', title: 'หอคอยภาษาอังกฤษ', desc: 'Dialogue, Grammar, Vocabulary และ Reading' },
                  { key: 'thai', title: 'หอคอยภาษาไทย', desc: 'หลักภาษา สำนวนสุภาษิต วรรณคดี และจับใจความ' },
                  { key: 'all', title: 'หอคอยรวมทุกวิชา ม.1', desc: 'ท้าทายครบทุกวิชาเหมือนสนามสอบเข้าจริง' },
                ] as const
              ).map((entry) => (
                <div
                  key={entry.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{entry.title}</h3>
                    <p className="mt-1 text-xs text-slate-600">{entry.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sideGameStartMsRef.current = Date.now();
                      setTowerSubject(entry.key);
                      setPhase('TOWER_CLIMB');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `หอคอยเอาตัวรอด: ${entry.title}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มปีนหอคอยเอาตัวรอด (${entry.title})`,
                        detail: entry.desc,
                      });
                      window.setTimeout(() => {
                        void captureAndUploadScreenSnapshot({
                          moduleKey: 'game_arena',
                          screenLabel: `หอคอยเอาตัวรอด: ${entry.title}`,
                          activityState: 'IN_GAME',
                          triggerReason: 'game_start',
                        });
                      }, 900);
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Castle className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มปีนหอคอย
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SPEED MATCH-PAIR BLITZ */}
      {hubTab === 'match' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-indigo-700">
              มินิเกม 2D เล่นเพลิน 45 วินาที · จำศัพท์และสูตรแม่นขึ้นทันที
            </div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              จับคู่สายฟ้า (Vocab & Formula Match Blitz)
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              แตะจับคู่การ์ดโจทย์กับคำตอบให้ไวที่สุด เคลียร์ครบ 6 คู่รับเวลาเพิ่มทันที +8 วินาที
              พร้อมสะสมคอมโบ เหรียญ และ XP! สถิติสูงสุดตอนนี้:{' '}
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {profile.bestMatchScore} คะแนน
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {MATCH_DECKS.map((deck) => (
              <div
                key={deck.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                <div>
                  <div className={`text-xs font-semibold ${deck.badgeColorClass}`}>
                    {deck.pairs.length} คู่ในสำรับ
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{deck.titleTh}</h3>
                  <p className="mt-1.5 text-xs text-slate-600">{deck.subtitleTh}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sideGameStartMsRef.current = Date.now();
                    setMatchDeckId(deck.id);
                    setPhase('MATCH_BLITZ');
                    void logUserActivityEvent({
                      category: 'GAME',
                      eventType: 'GAME_STARTED',
                      moduleKey: 'game_arena',
                      screenLabel: `จับคู่สายฟ้า: ${deck.titleTh}`,
                      activityState: 'IN_GAME',
                      title: `เริ่มจับคู่สายฟ้า (${deck.titleTh})`,
                      detail: deck.subtitleTh,
                    });
                    window.setTimeout(() => {
                      void captureAndUploadScreenSnapshot({
                        moduleKey: 'game_arena',
                        screenLabel: `จับคู่สายฟ้า: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        triggerReason: 'game_start',
                      });
                    }, 900);
                  }}
                  className="mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
                >
                  <Layers className="h-4 w-4" />
                  เริ่มจับคู่สายฟ้า
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: SPEED BLITZ 60 SECONDS */}
      {hubTab === 'blitz' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-sky-700">โหมดเล่นสั้น 1 นาที · ไม่น่าเบื่อ</div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              Speed Blitz 60 วินาที — ตอบไวรับเวลาเพิ่ม
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              แข่งกับเวลา 60 วินาที ตอบถูกติดกันครบทุก 3 ข้อ (Combo x3, x6, x9) รับโบนัสเวลาเพิ่มทันที +5 วินาที
              พร้อมเหรียญและ XP คูณเพิ่ม! สถิติสูงสุดของคุณตอนนี้คือ{' '}
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {profile.bestBlitzScore} ข้อ
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                { key: 'onet', title: 'O-NET ป.6 รวม 4 วิชา', desc: 'สุ่มจากคลัง O-NET 400 ข้อ' },
                { key: 'math', title: 'คณิตศาสตร์สายฟ้า', desc: 'คิดเลขไว เศษส่วน ร้อยละ เรขาคณิต' },
                { key: 'science', title: 'วิทยาศาสตร์สายฟ้า', desc: 'ไฟฟ้า การแยกสาร แสง ดาราศาสตร์' },
                { key: 'english', title: 'ภาษาอังกฤษสายฟ้า', desc: 'Dialogue, Grammar, Vocabulary' },
                { key: 'thai', title: 'ภาษาไทยสายฟ้า', desc: 'หลักภาษา สำนวน คำราชาศัพท์' },
                { key: 'all', title: 'รวมทุกวิชา ม.1 (6 วิชา)', desc: 'สุ่มครบทุกหมวดท้าทายความไว' },
              ] as const
            ).map((card) => (
              <div
                key={card.key}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{card.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={loadingRun}
                  onClick={() => startSpeedBlitz(card.key)}
                  className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Zap className="h-3.5 w-3.5" />
                  เริ่ม Speed Blitz 60 วิ
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: TREASURE CHEST, DAILY QUESTS & BADGES */}
      {hubTab === 'pvp' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-6">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-rose-600 text-white">
                <Users className="h-8 w-8" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-slate-900">PvP ดวลเรียลไทม์ 1v1 กับเพื่อน</h3>
                <p className="mt-1 text-sm text-slate-600">
                  สร้างห้องรับรหัส 6 หลัก เลือกวิชาได้ คำถามจากคลังข้อสอบหลัก ตอบชุดเดียวกัน 10 ข้อ
                  ข้อละ 20 วินาที ถูกได้ 100 แต้ม + โบนัสความเร็ว มีตารางจัดอันดับผู้ชนะสะสม
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhase('PVP_BATTLE')}
                className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-rose-700"
              >
                <Swords className="h-5 w-5" /> เข้าโหมด PvP 1v1
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">🏆 ทัวร์นาเมนต์ห้องเรียน</h3>
                <p className="mt-1 text-sm text-slate-600">
                  ครูหรือหัวห้องสร้างรหัสห้อง นักเรียนสูงสุด 30 คนเข้าร่วม แข่งพร้อมกันทั้งห้อง
                  ตารางคะแนนสดและแท่นรางวัลผู้ชนะ 3 อันดับ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhase('TOURNAMENT')}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-indigo-700"
              >
                <Users className="h-4 w-4" /> เปิดทัวร์นาเมนต์
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">👥 ทีม 2v2</h3>
                <p className="mt-1 text-sm text-slate-600">
                  จับคู่เพื่อนร่วมทีม ดวลทีมตรงข้าม 2 ต่อ 2 คะแนนทีมรวมกัน
                  ช่วยกันตอบให้ไวและแม่นที่สุด
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhase('TEAM_2V2')}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-sky-700"
              >
                <Users className="h-4 w-4" /> ดวลทีม 2v2
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">🤖 ดวลบอส AI</h3>
                <p className="mt-1 text-sm text-slate-600">
                  ไม่มีเพื่อนออนไลน์ก็ดวลได้ เลือกระดับบอส ง่ายถึงผู้เชี่ยวชาญ
                  ชนะรับเหรียญรางวัลตามระดับความยาก
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhase('AI_BOSS_DUEL')}
                className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-amber-700"
              >
                <Swords className="h-4 w-4" /> ดวลบอส AI
              </button>
            </div>
          </div>
        </div>
      )}

      {hubTab === 'game_shop' && (
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-6">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div
              className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-3xl ${getEquippedAvatar(userId).frameClass}`}
              aria-label={getEquippedAvatar(userId).label}
            >
              <span className={`flex h-full w-full items-center justify-center rounded-full ${getEquippedAvatar(userId).gradientClass}`}>
                {getEquippedAvatar(userId).emoji}
              </span>
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-slate-900">ร้านค้า & ภารกิจรายวัน</h3>
              <p className="mt-1 text-sm text-slate-600">
                ใช้เหรียญจากเกมแลกสกินตัวละคร กรอบรูป และไอเทมช่วย 50:50 / +10 วินาที
                ทำภารกิจรายวันรับเหรียญเพิ่มทุกวัน
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPhase('GAME_SHOP')}
              className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
            >
              <ShoppingBag className="h-5 w-5" /> เปิดร้านค้า
            </button>
          </div>
        </div>
      )}

      {hubTab === 'quests' && (
        <div className="space-y-6">
          {/* Daily Treasure Chest Gacha */}
          <div className="rounded-2xl border border-amber-300 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 p-5 text-white sm:p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-amber-400/50 bg-slate-800">
                  {!chestImgFailed ? (
                    <img
                      src={TREASURE_CHEST_IMAGE_SRC}
                      alt="หีบสมบัติลานเกม"
                      referrerPolicy="no-referrer"
                      onError={() => setChestImgFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-amber-300">
                      <PackageOpen className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-xs font-semibold text-amber-300 tabular-nums">
                    หีบสมบัติประจำวัน · โควตาวันนี้ {chestQuota.usedToday}/{chestQuota.maxPerDay} ครั้ง (เปิดสะสม {profile.chestsOpened} ครั้ง)
                  </div>
                  <h2 className="mt-0.5 text-lg font-bold sm:text-xl">
                    ลุ้นชุดตัวช่วย บัฟ XP และของแต่งตัวคู่หูหายาก!
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    เปิดฟรีวันละ 1 ครั้ง + ใช้ {CHEST_SPIN_COST} เหรียญเปิดเพิ่มได้สูงสุด 2 ครั้ง/วัน (จำกัดรวม {MAX_DAILY_CHEST_OPENS} ครั้ง/วัน เพื่อความสมดุล)
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={chestQuota.remainingToday <= 0}
                onClick={handleOpenTreasureChest}
                className={`inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-300 ${
                  freeDailyChestReady
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-white text-slate-900 hover:bg-slate-100'
                }`}
              >
                <PackageOpen className="h-4 w-4" />
                {chestQuota.remainingToday <= 0
                  ? `ครบโควตาวันนี้แล้ว (${chestQuota.usedToday}/${chestQuota.maxPerDay})`
                  : freeDailyChestReady
                  ? 'เปิดหีบฟรีประจำวัน!'
                  : `เปิดหีบเพิ่ม (${CHEST_SPIN_COST} เหรียญ · เหลือ ${chestQuota.remainingToday} ครั้ง)`}
              </button>
            </div>

            {lastChestReward && (
              <div className="mt-4 rounded-xl border border-amber-400/40 bg-white/10 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-amber-200">
                    {lastChestReward.titleTh}
                  </div>
                  <span className="font-mono text-xs font-semibold text-amber-300">
                    {lastChestReward.rarity === 'epic'
                      ? 'ระดับตำนาน'
                      : lastChestReward.rarity === 'rare'
                      ? 'ระดับหายาก'
                      : 'รางวัลพิเศษ'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-200">{lastChestReward.detailTh}</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">ภารกิจประจำวัน (Daily Quests)</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    รีเซ็ตใหม่ทุกวัน ทำครบแล้วกดเปิดกล่องสมบัติรับเหรียญและ XP
                  </p>
                </div>
                <Gift className="h-5 w-5 text-amber-600" />
              </div>

              <div className="mt-4 space-y-3">
                {profile.dailyQuests.map((q) => {
                  const done = q.progress >= q.target;
                  const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">{q.titleTh}</div>
                          <div className="mt-1 text-xs text-slate-500 tabular-nums">
                            ความคืบหน้า {q.progress}/{q.target} · รางวัล +{q.rewardCoins} เหรียญ / +
                            {q.rewardXp} XP
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!done || q.claimed}
                          onClick={() => handleClaimQuest(q.id)}
                          className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                            q.claimed
                              ? 'bg-emerald-50 text-emerald-700'
                              : done
                              ? 'bg-amber-500 text-white hover:bg-amber-600'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {q.claimed ? 'รับแล้ว' : done ? 'เปิดกล่องรางวัล' : 'กำลังทำ'}
                        </button>
                      </div>
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            done ? 'bg-emerald-500' : 'bg-sky-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">เหรียญตราความสำเร็จ (Badges)</h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    ปลดล็อกแล้ว {profile.unlockedBadges.length}/{ARENA_BADGES.length} เหรียญตรา
                  </p>
                </div>
                <Award className="h-5 w-5 text-indigo-600" />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ARENA_BADGES.map((badge) => {
                  const unlocked = profile.unlockedBadges.includes(badge.id);
                  return (
                    <div
                      key={badge.id}
                      className={`rounded-xl border p-3.5 ${
                        unlocked
                          ? 'border-amber-300 bg-amber-50/50'
                          : 'border-slate-200 bg-slate-50/40 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Trophy
                          className={`h-4 w-4 shrink-0 ${
                            unlocked ? 'text-amber-600' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-bold text-slate-900">{badge.titleTh}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{badge.descTh}</p>
                      <div className="mt-2 text-[11px] font-semibold text-slate-500">
                        {unlocked ? 'ปลดล็อกแล้ว' : 'ยังไม่ปลดล็อก'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PET ACCESSORY & POWER-UP SHOP */}
      {hubTab === 'pet_shop' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  ร้านไอเท็มตัวช่วยในเกม (Power-Ups)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  ใช้เหรียญที่สะสมจากการตอบข้อสอบมาเติมตัวช่วยไว้ใช้ตอนสู้บอสหรือ Speed Blitz
                </p>
              </div>
              <div className="font-mono text-sm font-bold text-amber-700 tabular-nums">
                เหรียญคงเหลือ: {profile.coins} เหรียญ
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {POWER_UP_SHOP.map((item) => {
                const count = profile.powerUps[item.key] ?? 0;
                return (
                  <div
                    key={item.key}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                        <span className="font-semibold text-slate-900">{item.nameTh}</span>
                        <span>มีอยู่ {count} ชิ้น</span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600">{item.shortDescTh}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyPowerUp(item.key, item.costCoins, item.nameTh)}
                      className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Coins className="h-3.5 w-3.5 text-amber-300" />
                      ซื้อเพิ่ม ({item.costCoins} เหรียญ)
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  ตู้เสื้อผ้าคู่หู “{profile.petName}”
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  สะสมเหรียญปลดล็อกเครื่องแต่งกายและฉายาให้คู่หูติวสอบของคุณ
                </p>
              </div>
              <Sparkles className="h-5 w-5 text-amber-600" />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PET_ACCESSORIES.map((acc) => {
                const owned = profile.ownedAccessories.includes(acc.id);
                const equipped = profile.equippedAccessory === acc.id;
                return (
                  <div
                    key={acc.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      equipped
                        ? 'border-amber-400 bg-amber-50/50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{acc.nameTh}</h3>
                        <Shield className="h-4 w-4 shrink-0 text-amber-600" />
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{acc.descriptionTh}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBuyOrEquipAccessory(acc.id, acc.costCoins)}
                      className={`mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        equipped
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : owned
                          ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          : 'bg-amber-500 text-white hover:bg-amber-600'
                      }`}
                    >
                      {equipped
                        ? 'กำลังสวมใส่ (กดเพื่อถอด)'
                        : owned
                        ? 'สวมใส่ให้คู่หู'
                        : `ปลดล็อก (${acc.costCoins} เหรียญ)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: BOMB DEFUSAL TRUE/FALSE */}
      {hubTab === 'bomb' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-48 w-full bg-slate-900 sm:h-56">
            {!bombBannerFailed && (
              <img
                src={BOMB_DEFUSAL_IMAGE_SRC}
                alt="โหมดกู้ระเบิดความรู้ ถูก-ผิด"
                referrerPolicy="no-referrer"
                onError={() => setBombBannerFailed(true)}
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                โหมดใหม่ล่าสุด · สถิติสูงสุดของคุณคือ กู้สำเร็จ {profile.bestBombScore} ลูก
              </div>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">
                กู้ระเบิดความรู้ ถูก-ผิด (Knowledge Bomb Defusal)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200 sm:text-sm">
                อ่านข้อความความรู้ O-NET ป.6 และสอบเข้า ม.1 แล้วตัดสินใจตัดสาย “จริง” หรือ “เท็จ” ให้ทันก่อนชนวนหมด!
                ตอบไวรับโบนัสเหรียญเพิ่ม ทุกครบ 5 ลูกผ่านเวฟรับแจ็คพอต +30 เหรียญและฟื้นโล่ป้องกันทันที
              </p>
            </div>
          </div>

          <div className="p-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {BOMB_DECK_META.map((deck) => (
                <div
                  key={deck.key}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{deck.titleTh}</div>
                    <p className="mt-1 text-xs text-slate-600">{deck.subtitleTh}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBombDeckKey(deck.key);
                      sideGameStartMsRef.current = Date.now();
                      playPowerUpSound();
                      setPhase('BOMB_DEFUSAL');
                      void logUserActivityEvent({
                        category: 'GAME',
                        eventType: 'GAME_STARTED',
                        moduleKey: 'game_arena',
                        screenLabel: `กู้ระเบิดความรู้: ${deck.titleTh}`,
                        activityState: 'IN_GAME',
                        title: `เริ่มเล่นกู้ระเบิดความรู้: ${deck.titleTh}`,
                        detail: deck.subtitleTh,
                      });
                    }}
                    className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                    เริ่มภารกิจกู้ระเบิด
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: FULL GAME HISTORY & DETAILED COIN LEDGER */}
      {hubTab === 'history' && (
        <GameHistoryLedgerPanel
          userId={userId}
          profile={profile}
          refreshSignal={ledgerRefreshKey}
        />
      )}
    </div>
  );
};
