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
  RefreshCw,
} from 'lucide-react';
import {
  CHOICE_LABELS,
  GRADE_LEVEL_LABELS,
  GradeLevel,
  IllustrationType,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  ArenaBossMode,
  ArenaBossQuestion,
  ArenaBossRewardRules,
  ArenaBossRunError,
  ArenaBossRunSummary,
  ArenaBossState,
  DEFAULT_ARENA_BOSS_REWARD_RULES,
  abandonArenaBossRun,
  answerArenaBossRun,
  fiftyArenaBossRun,
  finishArenaBossRun,
  heartBoostArenaBossRun,
  hintArenaBossRun,
  nextArenaBossRun,
  startArenaBossRun,
} from '../lib/arenaBossClient';
import { warmArenaConnection } from '../lib/arenaRunClient';
import {
  ARENA_BADGES,
  ARENA_BOSSES,
  ArenaBossConfig,
  BOMB_DEFUSAL_IMAGE_SRC,
  CHEST_SPIN_COST,
  GameArenaProfile,
  MATCH_DECKS,
  MatchDeckId,
  PET_ACCESSORIES,
  PET_IMAGE_SRC,
  POWER_UP_SHOP,
  PetAccessoryId,
  PowerUpKey,
  TOWER_FORTRESS_IMAGE_SRC,
  TREASURE_CHEST_IMAGE_SRC,
  applyArenaAnswerProgress,
  applyArenaRunCompletion,
  feedOrPlayWithPet,
  getDailyChestQuota,
  getLevelInfo,
  getPetEvolution,
  loadArenaProfile,
  saveArenaProfile,
} from '../lib/gameArenaEngine';
import {
  playBossHit,
  playChestOpen,
  playCoinCollect,
  playCorrectChime,
  playPetHappy,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  playLevelUpSound,
  playMatchStartSound,
  playPlayerDamageSound,
  playStreakSound,
  playTimeoutSound,
} from '../lib/gameSoundFx';
import GameSoundToggle from '../components/game/GameSoundToggle';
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
import { GameExpansionPanel } from '../components/game/GameExpansionPanel';
import { GameModes2Panel, WeekendEventBanner } from '../components/game/GameModes2Panel';
import { GameModes3Panel } from '../components/game/GameModes3Panel';
import { GameModes4Panel } from '../components/game/GameModes4Panel';
import { GameModes5Panel } from '../components/game/GameModes5Panel';
import { getEquippedAvatar } from '../lib/gameShop';
import {
  ECONOMY_OFFLINE_MESSAGE,
  EconomyReward,
  EconomyState,
  catalogPrice,
  claimEconomyMission,
  ensureEconomyWithLegacyImport,
  equipEconomyItem,
  isEconomyOfflineError,
  loadCachedEconomy,
  openEconomyChest,
  purchaseEconomyItem,
  treatEconomyPet,
} from '../lib/economyClient';
import {
  CoinBreakdownItem,
  captureAndUploadScreenSnapshot,
  logUserActivityEvent,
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
type HubTab = 'bosses' | 'tower' | 'match' | 'bomb' | 'blitz' | 'pvp' | 'quests' | 'pet_shop' | 'game_shop' | 'history' | 'expansion' | 'modes2' | 'modes3' | 'modes4' | 'modes5';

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
  flagged?: boolean;
}

/** คำถามข้อปัจจุบันจากเซิร์ฟเวอร์ ปรับรูปให้ตรงกับที่ stage ใช้แสดงผล */
interface ArenaStageQuestion {
  id: string;
  subject: SubjectKey | null;
  subjectLabel: string;
  question: string;
  choices: string[];
  illustration_type: IllustrationType;
  illustration_data: Record<string, unknown> | null;
}

interface ArenaRunErrorState {
  kind: 'answer' | 'next' | 'finish' | 'abandon' | 'fifty';
  message: string;
  status: number | null;
}

const adaptArenaQuestion = (q: ArenaBossQuestion): ArenaStageQuestion => ({
  id: q.id,
  subject: (Object.keys(SUBJECT_MAP) as SubjectKey[]).includes(q.subject as SubjectKey)
    ? (q.subject as SubjectKey)
    : null,
  subjectLabel: q.subjectLabel,
  question: q.questionText,
  choices: q.choices,
  illustration_type: q.illustration_type,
  illustration_data: q.illustration_data,
});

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
  rewardNoteTh?: string;
  coinsRequested?: number;
  xpRequested?: number;
  eligible?: boolean;
  durationSec?: number;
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
  // รอบปราบบอส / Speed Blitz ตัดสินบนเซิร์ฟเวอร์ (arena runs)
  const [currentQuestion, setCurrentQuestion] = useState<ArenaStageQuestion | null>(null);
  const [bossHp, setBossHp] = useState(100);
  const [bossMaxHp, setBossMaxHp] = useState(100);
  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [blitzTimeLeft, setBlitzTimeLeft] = useState(BLITZ_START_SECONDS);
  const [blitzDeadlineAt, setBlitzDeadlineAt] = useState<number | null>(null);
  const [rewardRules, setRewardRules] = useState<ArenaBossRewardRules>(
    DEFAULT_ARENA_BOSS_REWARD_RULES.boss
  );
  const [runError, setRunError] = useState<ArenaRunErrorState | null>(null);
  const [fiftyUnsupported, setFiftyUnsupported] = useState(false);
  const [fiftyBusy, setFiftyBusy] = useState(false);
  // Hint radar / heart-time boost (once per run, server-consumed):
  // counts are snapshotted at run start and decremented only on success,
  // so a mid-run economy resync cannot double-decrement the display.
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintUsed, setHintUsed] = useState(false);
  const [heartUsed, setHeartUsed] = useState(false);
  const [powerUpBusy, setPowerUpBusy] = useState<'hint' | 'heart' | null>(null);
  const [powerUpError, setPowerUpError] = useState<string | null>(null);
  const [powerUpBaseCounts, setPowerUpBaseCounts] = useState({ heartTimeBoost: 0, hintRadar: 0 });
  const [advancingQuestion, setAdvancingQuestion] = useState(false);
  const [finishingRun, setFinishingRun] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [runEnded, setRunEnded] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [revealed, setRevealed] = useState<RevealedStepState | null>(null);
  const [eliminatedIndices, setEliminatedIndices] = useState<number[]>([]);
  const [bossShaking, setBossShaking] = useState(false);
  const [floatingCallout, setFloatingCallout] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<RunSummaryData | null>(null);

  // New game modes & chest state
  const [towerSubject, setTowerSubject] = useState<TowerSubjectFilter>('onet');
  const [matchDeckId, setMatchDeckId] = useState<MatchDeckId>('english_onet');
  const [bombDeckKey, setBombDeckKey] = useState<BombDeckKey>('all');
  const [lastChestReward, setLastChestReward] = useState<EconomyReward | null>(null);
  const [chestImgFailed, setChestImgFailed] = useState(false);
  const [towerBannerFailed, setTowerBannerFailed] = useState(false);
  const [bombBannerFailed, setBombBannerFailed] = useState(false);
  const [ledgerRefreshKey] = useState(0);

  // Server-authoritative economy (เหรียญ/XP/ไอเทม/ภารกิจ/หีบ จากเซิร์ฟเวอร์เท่านั้น)
  const [economy, setEconomy] = useState<EconomyState | null>(() => loadCachedEconomy(userId));
  const [economyOffline, setEconomyOffline] = useState(false);
  const [economyBusy, setEconomyBusy] = useState<string | null>(null);
  const [economyNotice, setEconomyNotice] = useState<string | null>(null);
  const economySeqRef = useRef(0);

  const blitzTimerRef = useRef<number | null>(null);
  const blitzAutoAdvanceRef = useRef<number | null>(null);
  const arenaRunIdRef = useRef<string | null>(null);
  const arenaRunModeRef = useRef<ArenaBossMode>('boss');
  const activeBossRef = useRef<ArenaBossConfig | null>(null);
  const blitzSubjectRef = useRef<SubjectKey | 'all' | 'onet'>('onet');
  const currentQuestionRef = useRef<ArenaStageQuestion | null>(null);
  const pendingNextQuestionRef = useRef<ArenaStageQuestion | null>(null);
  const pendingSummaryRef = useRef<ArenaBossRunSummary | null>(null);
  const pendingGameOverRef = useRef(false);
  const pendingAnswerChoiceRef = useRef<number | null>(null);
  const blitzDeadlineAtRef = useRef<number | null>(null);
  const heartsRef = useRef(MAX_HEARTS);
  const runBusyRef = useRef(false);
  const finishingRunRef = useRef(false);
  const summaryAppliedRunIdRef = useRef<string | null>(null);
  const lastBlitzTickSecRef = useRef<number | null>(null);
  const lastFinishFailMsRef = useRef(0);
  const runStartMsRef = useRef<number>(Date.now());
  const sideGameStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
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

  /** ดึงยอดจริงจากเซิร์ฟเวอร์ (+ นำเข้าข้อมูลเดิมครั้งเดียว) แล้ว sync เข้าโปรไฟล์แสดงผล */
  const refreshEconomy = useCallback(async () => {
    const seq = ++economySeqRef.current;
    try {
      const result = await ensureEconomyWithLegacyImport(userId);
      if (seq !== economySeqRef.current) return;
      setEconomy(result.state);
      setEconomyOffline(false);
      const synced = loadArenaProfile(userId);
      setProfile(synced);
      onProfileChange?.(synced);
      if (result.importedLegacy) {
        setEconomyNotice(
          'นำเข้าข้อมูลเดิมในเครื่องเข้าเซิร์ฟเวอร์แล้ว (เหรียญนำเข้าสูงสุด 500 เหรียญตามกติกาเซิร์ฟเวอร์)'
        );
      } else if (result.importError) {
        setEconomyNotice(result.importError);
      }
    } catch {
      if (seq !== economySeqRef.current) return;
      setEconomyOffline(true);
      setEconomy(loadCachedEconomy(userId));
    }
  }, [userId, onProfileChange]);

  // โหลดยอดเซิร์ฟเวอร์เมื่อเข้าลานเกม / เปลี่ยนผู้ใช้
  useEffect(() => {
    void refreshEconomy();
  }, [refreshEconomy]);

  // กลับมาที่หน้าต่างหรือกลับลานเกมหลังแมตช์เซิร์ฟเวอร์/ร้านค้า ให้รีเฟรชยอด
  useEffect(() => {
    const onFocus = () => void refreshEconomy();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshEconomy]);

  const prevPhaseRef = useRef<ArenaPhase>('HUB');
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === 'HUB' && prev !== 'HUB') void refreshEconomy();
  }, [phase, refreshEconomy]);

  /** ทำรายการ economy ผ่านเซิร์ฟเวอร์ อัปเดตจอจาก response เท่านั้น */
  const runEconomyAction = useCallback(
    async (
      busyKey: string,
      action: () => Promise<EconomyState>,
      successText: string
    ): Promise<boolean> => {
      if (economyOffline) {
        showToast(ECONOMY_OFFLINE_MESSAGE);
        return false;
      }
      setEconomyBusy(busyKey);
      try {
        const state = await action();
        setEconomy(state);
        setEconomyOffline(false);
        const synced = loadArenaProfile(userId);
        setProfile(synced);
        onProfileChange?.(synced);
        showToast(successText);
        return true;
      } catch (err) {
        if (isEconomyOfflineError(err)) setEconomyOffline(true);
        showToast(err instanceof Error ? err.message : 'ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง');
        return false;
      } finally {
        setEconomyBusy(null);
      }
    },
    [economyOffline, onProfileChange, showToast, userId]
  );

  const triggerConfetti = useCallback(() => {
    setConfettiKey((k) => k + 1);
  }, []);

  // เสียงเลเวลอัปเมื่อเลเวลจากเซิร์ฟเวอร์เพิ่มขึ้น
  const prevLevelRef = useRef<number | null>(null);
  useEffect(() => {
    const lv = economy?.wallet.level;
    if (typeof lv !== 'number') return;
    if (prevLevelRef.current !== null && lv > prevLevelRef.current) playLevelUpSound();
    prevLevelRef.current = lv;
  }, [economy?.wallet.level]);

  const levelInfo = useMemo(() => {
    if (economy) {
      const w = economy.wallet;
      const derived = getLevelInfo(w.xp); // เลเวลจาก XP เซิร์ฟเวอร์เสมอ
      return {
        level: derived.level,
        titleTh: w.levelTitleTh || derived.titleTh,
        currentLevelXp: derived.currentLevelXp,
        nextLevelXp: derived.nextLevelXp,
        progressPct: derived.progressPct,
      };
    }
    return getLevelInfo(profile.xp);
  }, [economy, profile.xp]);
  const petEvo = useMemo(
    () => getPetEvolution(economy ? economy.wallet.xp : profile.xp),
    [economy, profile.xp]
  );
  const chestQuota = useMemo(() => {
    if (economy) {
      return {
        usedToday: economy.chest.opensToday,
        maxPerDay: economy.chest.maxOpens,
        remainingToday: Math.max(0, economy.chest.maxOpens - economy.chest.opensToday),
        freeAvailable: economy.chest.freeAvailable,
        nextCost: economy.chest.nextCost,
      };
    }
    return { ...getDailyChestQuota(profile), nextCost: CHEST_SPIN_COST };
  }, [economy, profile]);
  const freeDailyChestReady = chestQuota.freeAvailable;
  const unclaimedQuestCount = useMemo(
    () => (economy ? economy.missions.filter((m) => m.claimable).length : 0),
    [economy]
  );

  const stopBlitzTimer = useCallback(() => {
    if (blitzTimerRef.current !== null) {
      window.clearInterval(blitzTimerRef.current);
      blitzTimerRef.current = null;
    }
  }, []);

  const clearBlitzAutoAdvance = useCallback(() => {
    if (blitzAutoAdvanceRef.current !== null) {
      window.clearTimeout(blitzAutoAdvanceRef.current);
      blitzAutoAdvanceRef.current = null;
    }
  }, []);

  /** อัปเดตจอจาก state ที่เซิร์ฟเวอร์ส่งมาเท่านั้น (HP/หัวใจ/คอมโบ/เวลา) */
  const applyServerState = useCallback((state: ArenaBossState, mode: ArenaBossMode) => {
    setCombo(state.combo);
    setMaxCombo(state.maxCombo);
    setCorrectCount(state.correct);
    setAnsweredCount(state.answered);
    if (state.bossHp !== null) setBossHp(Math.max(0, state.bossHp));
    if (state.maxHp !== null && state.maxHp > 0) setBossMaxHp(state.maxHp);
    if (state.hearts !== null) {
      heartsRef.current = Math.max(0, state.hearts);
      setHearts(Math.max(0, state.hearts));
    }
    if (mode === 'blitz' && state.deadlineAt !== null) {
      blitzDeadlineAtRef.current = state.deadlineAt;
      setBlitzDeadlineAt(state.deadlineAt);
      setBlitzTimeLeft(Math.max(0, Math.ceil((state.deadlineAt - Date.now()) / 1000)));
    }
  }, []);

  const resetArenaRunUi = useCallback(() => {
    clearBlitzAutoAdvance();
    stopBlitzTimer();
    pendingNextQuestionRef.current = null;
    pendingSummaryRef.current = null;
    pendingGameOverRef.current = false;
    pendingAnswerChoiceRef.current = null;
    blitzDeadlineAtRef.current = null;
    runBusyRef.current = false;
    finishingRunRef.current = false;
    lastBlitzTickSecRef.current = null;
    setRunError(null);
    setFiftyUnsupported(false);
    setFiftyBusy(false);
    setHintText(null);
    setHintUsed(false);
    setHeartUsed(false);
    setPowerUpBusy(null);
    setPowerUpError(null);
    setPowerUpBaseCounts({
      heartTimeBoost: profileRef.current.powerUps.heartTimeBoost ?? 0,
      hintRadar: profileRef.current.powerUps.hintRadar ?? 0,
    });
    setAdvancingQuestion(false);
    setFinishingRun(false);
    setShowExitConfirm(false);
    setRunEnded(false);
    setRevealed(null);
    setEliminatedIndices([]);
    setFloatingCallout(null);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setBlitzDeadlineAt(null);
    setBlitzTimeLeft(BLITZ_START_SECONDS);
    setSubmittingAnswer(false);
    runStartMsRef.current = Date.now();
    questionStartMsRef.current = Date.now();
  }, [clearBlitzAutoAdvance, stopBlitzTimer]);

  const clearArenaRunLocal = useCallback(() => {
    clearBlitzAutoAdvance();
    stopBlitzTimer();
    arenaRunIdRef.current = null;
    currentQuestionRef.current = null;
    setCurrentQuestion(null);
    pendingNextQuestionRef.current = null;
    pendingSummaryRef.current = null;
    pendingGameOverRef.current = false;
    pendingAnswerChoiceRef.current = null;
    blitzDeadlineAtRef.current = null;
    runBusyRef.current = false;
    finishingRunRef.current = false;
    setBlitzDeadlineAt(null);
    setRunError(null);
    setShowExitConfirm(false);
    setRunEnded(false);
    setRevealed(null);
    setEliminatedIndices([]);
    setAdvancingQuestion(false);
    setFinishingRun(false);
    setSubmittingAnswer(false);
  }, [clearBlitzAutoAdvance, stopBlitzTimer]);

  /**
   * แสดงสรุปจากเซิร์ฟเวอร์: เหรียญ/XP คือยอดที่เซิร์ฟเวอร์ให้จริงหลังเพดานรางวัล
   * โปรไฟล์ในเครื่องบันทึกเฉพาะสถิติ (bonusCoins/bonusXp = 0 เสมอ
   * ยอดกระเป๋าจริงรีเฟรชจากเซิร์ฟเวอร์เมื่อกลับ HUB)
   */
  const applyArenaSummary = useCallback(
    (summary: ArenaBossRunSummary) => {
      const runKey = summary.runId || arenaRunIdRef.current;
      if (runKey && summaryAppliedRunIdRef.current === runKey) return;
      if (runKey) summaryAppliedRunIdRef.current = runKey;

      const mode = summary.mode;
      const boss = mode === 'boss' ? activeBossRef.current : null;
      const victory = summary.victory;
      const starsEarned: 1 | 2 | 3 =
        heartsRef.current >= 3 ? 3 : heartsRef.current === 2 ? 2 : 1;

      if (victory) {
        playVictoryFanfare();
        triggerConfetti();
      } else if (mode === 'boss') {
        playWrongBuzz();
      } else {
        playCoinCollect();
      }

      const activeSec = Math.max(
        1,
        summary.durationSec > 0
          ? Math.round(summary.durationSec)
          : Math.round((Date.now() - runStartMsRef.current) / 1000)
      );
      const accuracy =
        summary.answered > 0
          ? Math.round((summary.correct / summary.answered) * 100)
          : summary.accuracy;
      const coinBreakdown: CoinBreakdownItem[] =
        summary.coinsGranted > 0
          ? [
              {
                label:
                  mode === 'boss'
                    ? 'รางวัลปราบบอสจากเซิร์ฟเวอร์'
                    : 'รางวัล Speed Blitz จากเซิร์ฟเวอร์',
                coins: summary.coinsGranted,
              },
            ]
          : [];

      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: mode === 'boss' ? (victory ? 'boss_victory' : 'boss_defeat') : 'blitz_finish',
          bossId: boss?.id,
          bossStarsEarned: mode === 'boss' && victory ? starsEarned : undefined,
          bonusCoins: 0,
          bonusXp: 0,
          blitzScore: mode === 'blitz' ? summary.correct : undefined,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance =
        typeof summary.wallet?.coins === 'number'
          ? summary.wallet.coins
          : profileRef.current.coins;

      void logUserGameRun({
        gameMode: mode === 'boss' ? 'boss_battle' : 'speed_blitz',
        title: mode === 'boss' ? (boss?.nameTh ?? 'Boss Battle') : 'Speed Blitz 60 วินาที',
        subjectFilter: mode === 'boss' ? boss?.subject : blitzSubjectRef.current,
        victory,
        score: summary.correct,
        totalItems: Math.max(summary.answered, summary.correct),
        accuracy,
        maxCombo: summary.maxCombo,
        starsEarned: mode === 'boss' && victory ? starsEarned : 0,
        activeSec,
        coinsEarned: summary.coinsGranted,
        xpEarned: summary.xpGranted,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          bossId: boss?.id ?? null,
          heartsRemaining: mode === 'boss' ? heartsRef.current : null,
          arenaRunId: runKey,
          rewardEligible: summary.eligible,
          rewardNoteTh: summary.rewardNoteTh || null,
          coinsRequested: summary.coinsRequested,
          xpRequested: summary.xpRequested,
          durationSec: summary.durationSec,
        },
        gameProfile: buildCompactProfileSnapshot(updatedProfileSnap ?? profileRef.current),
      });
      window.setTimeout(() => {
        void captureAndUploadScreenSnapshot({
          moduleKey: 'game_arena',
          screenLabel:
            mode === 'boss'
              ? `สรุปผลดวลบอส: ${boss?.nameTh ?? 'Boss Battle'}`
              : 'สรุปผล Speed Blitz 60 วินาที',
          activityState: 'IN_GAME',
          triggerReason: 'game_complete',
        });
      }, 600);

      setSummaryData({
        mode,
        titleTh: mode === 'boss' ? (boss?.nameTh ?? 'Boss Battle') : 'Speed Blitz 60 วินาที',
        victory,
        correctCount: summary.correct,
        totalAnswered: summary.answered,
        maxCombo: summary.maxCombo,
        earnedCoins: summary.coinsGranted,
        earnedXp: summary.xpGranted,
        coinBreakdown,
        bossConfig: boss ?? undefined,
        blitzSubject: mode === 'blitz' ? blitzSubjectRef.current : undefined,
        rewardNoteTh: summary.rewardNoteTh || undefined,
        coinsRequested: summary.coinsRequested,
        xpRequested: summary.xpRequested,
        eligible: summary.eligible,
        durationSec: summary.durationSec,
      });
      clearArenaRunLocal();
      setPhase('SUMMARY');
    },
    [buildCompactProfileSnapshot, clearArenaRunLocal, commitProfile, triggerConfetti]
  );

  /**
   * จบรอบผ่านเซิร์ฟเวอร์เพื่อรับสรุป/รางวัลจริง
   * ถ้าเซิร์ฟเวอร์ส่งสรุปมากับคำตอบสุดท้ายแล้ว ใช้สรุปนั้นเลยไม่เรียกซ้ำ
   * คืน false เมื่อยังจบไม่ได้ (กำลังส่งคำตอบ/เปลี่ยนข้อ หรือเรียกเซิร์ฟเวอร์ไม่สำเร็จ)
   * โดยรอบยังอยู่ครบ กดลองอีกครั้งได้
   */
  const finishArenaRun = useCallback(
    async (fromExpiry = false): Promise<boolean> => {
      if (pendingSummaryRef.current) {
        applyArenaSummary(pendingSummaryRef.current);
        return true;
      }
      const runId = arenaRunIdRef.current;
      if (!runId || finishingRunRef.current || runBusyRef.current) return false;
      // หมดเวลาแล้วจบไม่สำเร็จ: เว้นช่วงก่อนลองอัตโนมัติรอบถัดไป ไม่ยิงเซิร์ฟเวอร์รัว
      if (fromExpiry && Date.now() - lastFinishFailMsRef.current < 3000) return false;
      finishingRunRef.current = true;
      setFinishingRun(true);
      clearBlitzAutoAdvance();
      try {
        const res = await finishArenaBossRun(runId, arenaRunModeRef.current);
        applyArenaSummary(res.summary);
        return true;
      } catch (err) {
        lastFinishFailMsRef.current = Date.now();
        finishingRunRef.current = false;
        setFinishingRun(false);
        setRunError({
          kind: 'finish',
          message:
            err instanceof Error ? err.message : 'จบรอบไม่สำเร็จ กรุณาลองอีกครั้ง',
          status: err instanceof ArenaBossRunError ? err.status : null,
        });
        return false;
      }
    },
    [applyArenaSummary, clearBlitzAutoAdvance]
  );

  /** Speed Blitz หมดเวลา: ให้เซิร์ฟเวอร์สรุปผล (ลองซ้ำทุก tick ถ้ายังติดงานค้าง) */
  const finishSpeedBlitz = useCallback(() => {
    void finishArenaRun(true);
  }, [finishArenaRun]);

  /** ทิ้งรอบโดยไม่รับรางวัล แล้วกลับลานเกม */
  const abandonArenaRunAndExit = useCallback(async () => {
    if (pendingSummaryRef.current) {
      applyArenaSummary(pendingSummaryRef.current);
      return;
    }
    const runId = arenaRunIdRef.current;
    if (!runId) {
      clearArenaRunLocal();
      setPhase('HUB');
      return;
    }
    if (finishingRunRef.current || runBusyRef.current) return;
    finishingRunRef.current = true;
    setFinishingRun(true);
    clearBlitzAutoAdvance();
    try {
      await abandonArenaBossRun(runId);
      clearArenaRunLocal();
      setPhase('HUB');
      showToast('ออกจากรอบแล้ว รอบนี้ไม่ได้รับเหรียญ/XP');
    } catch (err) {
      const status = err instanceof ArenaBossRunError ? err.status : null;
      if (status === 404) {
        // รอบไม่มีบนเซิร์ฟเวอร์แล้ว ออกในเครื่องได้เลย
        clearArenaRunLocal();
        setPhase('HUB');
        showToast('รอบนี้หมดอายุบนเซิร์ฟเวอร์แล้ว กลับลานเกมให้เรียบร้อย');
        return;
      }
      finishingRunRef.current = false;
      setFinishingRun(false);
      setRunError({
        kind: 'abandon',
        message:
          err instanceof Error ? err.message : 'ออกจากรอบไม่สำเร็จ กรุณาลองอีกครั้ง',
        status,
      });
    }
  }, [applyArenaSummary, clearArenaRunLocal, clearBlitzAutoAdvance, showToast]);

  // Speed Blitz countdown: แสดงเวลาจาก deadline ของเซิร์ฟเวอร์เท่านั้น
  useEffect(() => {
    if (phase !== 'SPEED_BLITZ' || blitzDeadlineAt === null) {
      stopBlitzTimer();
      return;
    }
    const tick = () => {
      const remainingMs = blitzDeadlineAt - Date.now();
      const sec = Math.max(0, Math.ceil(remainingMs / 1000));
      setBlitzTimeLeft(sec);
      if (sec <= 10 && sec > 0 && lastBlitzTickSecRef.current !== sec) {
        lastBlitzTickSecRef.current = sec;
        playTickUrgent();
      }
      if (remainingMs <= 0) {
        if (lastBlitzTickSecRef.current !== 0) {
          lastBlitzTickSecRef.current = 0;
          playTimeoutSound();
        }
        finishSpeedBlitz();
      }
    };
    tick();
    blitzTimerRef.current = window.setInterval(tick, 200);
    return () => stopBlitzTimer();
  }, [phase, blitzDeadlineAt, finishSpeedBlitz, stopBlitzTimer]);

  const startBossBattle = useCallback(
    async (boss: ArenaBossConfig) => {
      if (loadingRun) return;
      setLoadingRun(true);
      setLoadError(null);
      resetArenaRunUi();
      arenaRunModeRef.current = 'boss';
      activeBossRef.current = boss;
      setActiveBoss(boss);
      setBossHp(boss.maxHp);
      setBossMaxHp(boss.maxHp);
      heartsRef.current = MAX_HEARTS;
      setHearts(MAX_HEARTS);
      setRewardRules(DEFAULT_ARENA_BOSS_REWARD_RULES.boss);

      try {
        const res = await startArenaBossRun({ mode: 'boss', bossId: boss.id });
        arenaRunIdRef.current = res.runId;
        const question = adaptArenaQuestion(res.question);
        currentQuestionRef.current = question;
        setCurrentQuestion(question);
        applyServerState(res.state, 'boss');
        setRewardRules(res.rewardRules);
        if (res.cycleReset) {
          setFloatingCallout('เล่นครบทุกข้อในคลังของบอสตัวนี้แล้ว เริ่มรอบคำถามใหม่ให้เลย!');
        }
        runStartMsRef.current = Date.now();
        questionStartMsRef.current = Date.now();
        playPowerUpSound();
        playMatchStartSound();
        setPhase('BOSS_BATTLE');
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Boss Battle: ${boss.nameTh}`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่นดวลบอส: ${boss.nameTh}`,
          detail: `วิชา ${boss.subject} · รางวัลเซิร์ฟเวอร์สูงสุด ${res.rewardRules.maxCoinsPerRun} เหรียญ/${res.rewardRules.maxXpPerRun} XP ต่อรอบ`,
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Boss Battle: ${boss.nameTh}`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      } catch (err) {
        arenaRunIdRef.current = null;
        currentQuestionRef.current = null;
        setCurrentQuestion(null);
        setLoadError(
          err instanceof Error
            ? `เริ่มรอบปราบบอสไม่สำเร็จ: ${err.message}`
            : 'เริ่มรอบปราบบอสไม่สำเร็จ กรุณาลองใหม่'
        );
      } finally {
        setLoadingRun(false);
      }
    },
    [applyServerState, loadingRun, resetArenaRunUi]
  );

  const startSpeedBlitz = useCallback(
    async (target: SubjectKey | 'all' | 'onet') => {
      if (loadingRun) return;
      setLoadingRun(true);
      setLoadError(null);
      resetArenaRunUi();
      arenaRunModeRef.current = 'blitz';
      blitzSubjectRef.current = target;
      setBlitzSubject(target);
      setRewardRules(DEFAULT_ARENA_BOSS_REWARD_RULES.blitz);

      try {
        const res = await startArenaBossRun({ mode: 'blitz', subject: target });
        arenaRunIdRef.current = res.runId;
        const question = adaptArenaQuestion(res.question);
        currentQuestionRef.current = question;
        setCurrentQuestion(question);
        applyServerState(res.state, 'blitz');
        setRewardRules(res.rewardRules);
        if (res.cycleReset) {
          setFloatingCallout('เล่นครบทุกข้อในคลังชุดนี้แล้ว เริ่มรอบคำถามใหม่ให้เลย!');
        }
        runStartMsRef.current = Date.now();
        questionStartMsRef.current = Date.now();
        playPowerUpSound();
        playMatchStartSound();
        setPhase('SPEED_BLITZ');
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'GAME_STARTED',
          moduleKey: 'game_arena',
          screenLabel: `Speed Blitz (${target})`,
          activityState: 'IN_GAME',
          title: `เริ่มเล่น Speed Blitz 60 วิ (${target})`,
          detail: `แข่งกับเวลาเซิร์ฟเวอร์ 60 วินาที · รางวัลสูงสุด ${res.rewardRules.maxCoinsPerRun} เหรียญ/${res.rewardRules.maxXpPerRun} XP ต่อรอบ`,
        });
        window.setTimeout(() => {
          void captureAndUploadScreenSnapshot({
            moduleKey: 'game_arena',
            screenLabel: `Speed Blitz (${target})`,
            activityState: 'IN_GAME',
            triggerReason: 'game_start',
          });
        }, 900);
      } catch (err) {
        arenaRunIdRef.current = null;
        currentQuestionRef.current = null;
        setCurrentQuestion(null);
        setLoadError(
          err instanceof Error
            ? `เริ่มรอบ Speed Blitz ไม่สำเร็จ: ${err.message}`
            : 'เริ่มรอบ Speed Blitz ไม่สำเร็จ กรุณาลองใหม่'
        );
      } finally {
        setLoadingRun(false);
      }
    },
    [applyServerState, loadingRun, resetArenaRunUi]
  );

  /**
   * ไปข้อถัดไป: แจ้งเซิร์ฟเวอร์ผ่าน /next ก่อนสลับข้อที่เซิร์ฟเวอร์ส่งมาแล้ว
   * ถ้ารอบจบแล้วแสดงสรุป ถ้าไม่มีข้อถัดไปและยังไม่มีสรุปให้เซิร์ฟเวอร์จบรอบ
   * ถ้าเรียกไม่สำเร็จ รอบยังอยู่ครบ กดลองอีกครั้งได้
   */
  const advanceToNextQuestion = useCallback(async () => {
    if (!arenaRunIdRef.current || runBusyRef.current || finishingRunRef.current) return;
    if (pendingSummaryRef.current) {
      applyArenaSummary(pendingSummaryRef.current);
      return;
    }
    if (
      arenaRunModeRef.current === 'blitz' &&
      blitzDeadlineAtRef.current !== null &&
      Date.now() >= blitzDeadlineAtRef.current
    ) {
      await finishArenaRun();
      return;
    }
    const nextQuestion = pendingNextQuestionRef.current;
    const answeredQuestion = currentQuestionRef.current;
    if (!nextQuestion || !answeredQuestion) {
      await finishArenaRun();
      return;
    }
    runBusyRef.current = true;
    setAdvancingQuestion(true);
    try {
      const res = await nextArenaBossRun(arenaRunIdRef.current, answeredQuestion.id);
      if (res.state) applyServerState(res.state, arenaRunModeRef.current);
      const question = res.nextQuestion ? adaptArenaQuestion(res.nextQuestion) : nextQuestion;
      pendingNextQuestionRef.current = null;
      pendingAnswerChoiceRef.current = null;
      currentQuestionRef.current = question;
      setCurrentQuestion(question);
      setRevealed(null);
      setEliminatedIndices([]);
      setHintText(null);
      setPowerUpError(null);
        setFloatingCallout(null);
      setRunError(null);
      questionStartMsRef.current = Date.now();
    } catch (err) {
      setRunError({
        kind: 'next',
        message:
          err instanceof Error ? err.message : 'ไปข้อถัดไปไม่สำเร็จ กรุณาลองอีกครั้ง',
        status: err instanceof ArenaBossRunError ? err.status : null,
      });
    } finally {
      runBusyRef.current = false;
      setAdvancingQuestion(false);
    }
  }, [applyArenaSummary, applyServerState, finishArenaRun]);

  const handleSelectChoice = useCallback(
    async (choiceIdx: number) => {
      const question = currentQuestionRef.current;
      const runId = arenaRunIdRef.current;
      if (!question || !runId || submittingAnswer || revealed) return;
      if (runBusyRef.current || finishingRunRef.current || showExitConfirm) return;
      if (eliminatedIndices.includes(choiceIdx)) return;
      const mode = arenaRunModeRef.current;
      if (
        mode === 'blitz' &&
        blitzDeadlineAtRef.current !== null &&
        Date.now() >= blitzDeadlineAtRef.current
      ) {
        void finishArenaRun();
        return;
      }

      const prevDeadlineAt = blitzDeadlineAtRef.current;
      pendingAnswerChoiceRef.current = choiceIdx;
      runBusyRef.current = true;
      setSubmittingAnswer(true);
      setRunError((cur) => (cur?.kind === 'answer' ? null : cur));
      try {
        const resp = await answerArenaBossRun(runId, mode, question.id, choiceIdx);
        applyServerState(resp.state, mode);
        pendingNextQuestionRef.current = resp.nextQuestion
          ? adaptArenaQuestion(resp.nextQuestion)
          : null;
        pendingSummaryRef.current = resp.summary;
        pendingGameOverRef.current = resp.gameOver || resp.summary !== null;
        setRunEnded(pendingGameOverRef.current);
        setRunError(null);

        commitProfile((prev) =>
          applyArenaAnswerProgress(prev, {
            isCorrect: resp.correct,
            currentCombo: resp.state.combo,
            speedCrit: resp.speedCrit,
          })
        );

        const isCrit = resp.correct && (resp.speedCrit || resp.state.combo >= 3);
        if (mode === 'boss') {
          if (resp.correct) {
            playBossHit(isCrit);
            setBossShaking(true);
            window.setTimeout(() => setBossShaking(false), 260);
            setFloatingCallout(
              resp.state.combo >= 3
                ? `ท่าไม้ตาย COMBO x${resp.state.combo}!${resp.damage > 0 ? ` -${resp.damage} HP` : ''}`
                : resp.speedCrit
                  ? `ตอบไวสายฟ้า! คริติคอล${resp.damage > 0 ? ` -${resp.damage} HP` : ''}`
                  : `โจมตีสำเร็จ!${resp.damage > 0 ? ` -${resp.damage} HP` : ''}`
            );
          } else {
            playPlayerDamageSound();
            setFloatingCallout('บอสสวนกลับ! อ่านเฉลยด้านล่างแล้วลุยข้อต่อไปเลย');
          }
        } else if (resp.correct) {
          playCorrectChime(resp.state.combo);
          if (resp.state.combo >= 3) playStreakSound(resp.state.combo);
          const deadlineExtended =
            prevDeadlineAt !== null &&
            resp.state.deadlineAt !== null &&
            resp.state.deadlineAt - prevDeadlineAt >= 4000;
          setFloatingCallout(
            deadlineExtended
              ? `COMBO x${resp.state.combo}! เซิร์ฟเวอร์เพิ่มเวลา +5 วินาที`
              : 'ถูก! เก่งมาก'
          );
        } else {
          playWrongBuzz();
          setFloatingCallout('ยังไม่ถูก ลุยข้อต่อไปเลย!');
        }

        setRevealed({
          selectedIndex: choiceIdx,
          correctIndex: resp.correctIndex,
          isCorrect: resp.correct,
          explanation: resp.explanationTh,
          damageDealt: resp.damage,
          isCrit,
          flagged: resp.flagged,
        });

        if (mode === 'blitz') {
          // เลื่อนข้ออัตโนมัติหลังเห็นผลแวบหนึ่ง เพื่อคงจังหวะสายฟ้า
          clearBlitzAutoAdvance();
          const flashMs = pendingGameOverRef.current ? 1400 : resp.correct ? 420 : 950;
          blitzAutoAdvanceRef.current = window.setTimeout(() => {
            blitzAutoAdvanceRef.current = null;
            void advanceToNextQuestion();
          }, flashMs);
        }
      } catch (err) {
        // รอบยังอยู่ครบ คำตอบเดิมเก็บไว้ให้กดส่งซ้ำได้
        setRunError({
          kind: 'answer',
          message:
            err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ กรุณาลองอีกครั้ง',
          status: err instanceof ArenaBossRunError ? err.status : null,
        });
      } finally {
        runBusyRef.current = false;
        setSubmittingAnswer(false);
      }
    },
    [
      advanceToNextQuestion,
      applyServerState,
      clearBlitzAutoAdvance,
      commitProfile,
      eliminatedIndices,
      finishArenaRun,
      revealed,
      showExitConfirm,
      submittingAnswer,
    ]
  );

  const retryPendingAnswer = useCallback(() => {
    const choice = pendingAnswerChoiceRef.current;
    if (choice === null) return;
    void handleSelectChoice(choice);
  }, [handleSelectChoice]);

  const handleNextBossQuestion = useCallback(() => {
    void advanceToNextQuestion();
  }, [advanceToNextQuestion]);

  // Keyboard shortcuts (1-4 to pick choice, Enter for next in Boss Battle)
  useEffect(() => {
    if (phase !== 'BOSS_BATTLE' && phase !== 'SPEED_BLITZ') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void handleSelectChoice(Number(e.key) - 1);
      } else if (phase === 'BOSS_BATTLE' && revealed && e.key === 'Enter') {
        e.preventDefault();
        handleNextBossQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, revealed, handleSelectChoice, handleNextBossQuestion]);

  /**
  /**
   * ไอเทมช่วยในโหมดรางวัลเซิร์ฟเวอร์: 50:50 / คำใบ้ / หัวใจ-เวลาเพิ่ม
   * ใช้ผ่านเซิร์ฟเวอร์ทั้งหมด ชนิดละครั้งเดียวต่อรอบ หักไอเทมเมื่อสำเร็จเท่านั้น
   */
  const handleUsePowerUp = async (key: PowerUpKey) => {
    const question = currentQuestionRef.current;
    const runId = arenaRunIdRef.current;
    if (!runId || runBusyRef.current || finishingRunRef.current) return;
    if (
      arenaRunModeRef.current === 'blitz' &&
      blitzDeadlineAtRef.current !== null &&
      Date.now() >= blitzDeadlineAtRef.current
    ) {
      return;
    }

    if (key === 'fiftyFifty') {
      if (!question || revealed || fiftyBusy || fiftyUnsupported) return;
      if (eliminatedIndices.length > 0) return;
      setFiftyBusy(true);
      try {
        const res = await fiftyArenaBossRun(runId, question.id);
        if (res.eliminatedIndices.length === 0) {
          setFiftyUnsupported(true);
          setFloatingCallout('เซิร์ฟเวอร์ไม่รองรับ 50:50 ในรอบนี้');
          return;
        }
        setEliminatedIndices(res.eliminatedIndices);
        setRunError((cur) => (cur?.kind === 'fifty' ? null : cur));
        playPowerUpSound();
        setFloatingCallout('ใช้ 50:50 ผ่านเซิร์ฟเวอร์สำเร็จ!');
      } catch (err) {
        const status = err instanceof ArenaBossRunError ? err.status : null;
        if (status === 400) {
          setFiftyUnsupported(true);
          setFloatingCallout('เซิร์ฟเวอร์ไม่รองรับ 50:50 ในรอบนี้');
          showToast('โหมดนี้ยังใช้ 50:50 ไม่ได้ในรอบนี้ เล่นต่อได้ตามปกติ');
        } else {
          setRunError({
            kind: 'fifty',
            message:
              err instanceof Error ? err.message : 'ใช้ 50:50 ไม่สำเร็จ กรุณาลองอีกครั้ง',
            status,
          });
        }
      } finally {
        setFiftyBusy(false);
      }
      return;
    }

    // Hint radar / heart-time boost: once per run, consumed server-side
    // only on success. A 409 (no hint on this question / no item / already
    // used) consumes nothing — surface its Thai reason in the banner and
    // keep the button usable, unless it was already used this run.
    // runBusyRef blocks answering/finishing while the call is in flight
    // (important in blitz, where the deadline may pass mid-call).
    if (key === 'hintRadar') {
      if (!question || revealed || hintUsed || powerUpBusy) return;
      setPowerUpBusy('hint');
      setPowerUpError(null);
      runBusyRef.current = true;
      try {
        const res = await hintArenaBossRun(runId, question.id);
        setHintUsed(true);
        setHintText(res.hint);
        playPowerUpSound();
        setFloatingCallout('เรดาร์คำใบ้ทำงานแล้ว! อ่านคำใบ้ด้านล่างได้เลย');
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'ใช้เรดาร์คำใบ้ไม่สำเร็จ กรุณาลองอีกครั้ง';
        if (err instanceof ArenaBossRunError && err.status === 409 && message.includes('ไปแล้ว')) {
          setHintUsed(true);
        }
        setPowerUpError(message);
      } finally {
        runBusyRef.current = false;
        setPowerUpBusy(null);
      }
      return;
    }

    // heartTimeBoost: boss hearts +1 (no cap), blitz deadline +15s.
    // Hearts/deadline always come from the server state in the response.
    // In blitz the revealed verdict auto-advances on a timer; starting a
    // boost then could swallow that advance, so wait for the next question.
    if (heartUsed || powerUpBusy || runEnded) return;
    if (arenaRunModeRef.current === 'blitz' && revealed) return;
    setPowerUpBusy('heart');
    setPowerUpError(null);
    runBusyRef.current = true;
    try {
      const res = await heartBoostArenaBossRun(runId);
      applyServerState(res.state, arenaRunModeRef.current);
      setHeartUsed(true);
      playPowerUpSound();
      setFloatingCallout(
        arenaRunModeRef.current === 'blitz'
          ? 'เพิ่มเวลา +15 วินาทีแล้ว! ลุยต่อเลย'
          : `ฟื้นหัวใจ +1 แล้ว! ตอนนี้มีหัวใจ ${res.state.hearts ?? heartsRef.current} ดวง`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'ใช้ไอเทมหัวใจ/เวลาเพิ่มไม่สำเร็จ กรุณาลองอีกครั้ง';
      if (err instanceof ArenaBossRunError && err.status === 409 && message.includes('ไปแล้ว')) {
        setHeartUsed(true);
      }
      setPowerUpError(message);
    } finally {
      runBusyRef.current = false;
      setPowerUpBusy(null);
    }
  };

  /** รับรางวัลภารกิจรายวันจากเซิร์ฟเวอร์เท่านั้น */
  const handleClaimMission = (missionId: string, reward: number) => {
    void (async () => {
      const ok = await runEconomyAction(
        `mission-${missionId}`,
        async () => (await claimEconomyMission(userId, missionId)).state,
        `รับรางวัลภารกิจ +${reward} เหรียญเรียบร้อยแล้ว!`
      );
      if (ok) {
        playVictoryFanfare();
        triggerConfetti();
      }
    })();
  };

  const handleBuyOrEquipAccessory = (accId: PetAccessoryId, _costCoins: number) => {
    const owned = profile.ownedAccessories.includes(accId);
    const accMeta = PET_ACCESSORIES.find((a) => a.id === accId);
    if (owned) {
      const unequip = profile.equippedAccessory === accId;
      void runEconomyAction(
        `accessory-${accId}`,
        () => equipEconomyItem(userId, 'accessory', unequip ? null : accId),
        unequip ? 'ถอดเครื่องแต่งกายให้คู่หูแล้ว' : 'สวมใส่ไอเท็มให้คู่หูเรียบร้อยแล้ว!'
      ).then((ok) => {
        if (ok) playCoinCollect();
      });
      return;
    }
    void runEconomyAction(
      `accessory-${accId}`,
      () => purchaseEconomyItem(userId, 'accessory', accId),
      `ซื้อ “${accMeta?.nameTh ?? accId}” เรียบร้อยแล้ว! กดสวมใส่ให้คู่หูได้เลย`
    ).then((ok) => {
      if (ok) {
        playVictoryFanfare();
        triggerConfetti();
      }
    });
  };

  const handleBuyPowerUp = (key: PowerUpKey, _costCoins: number, label: string) => {
    void runEconomyAction(
      `arenaPowerup-${key}`,
      () => purchaseEconomyItem(userId, 'arenaPowerup', key),
      `ซื้อ ${label} +1 ชิ้นเรียบร้อย! ใช้ในโหมดเซิร์ฟเวอร์จะหักไอเทมจริง`
    ).then((ok) => {
      if (ok) playCoinCollect();
    });
  };

  const handleSavePetName = () => {
    const trimmed = petNameDraft.trim().slice(0, 24);
    if (!trimmed) return;
    commitProfile((prev) => ({ ...prev, petName: trimmed }));
    setEditingPetName(false);
    playCoinCollect();
  };

  const handlePetAction = (action: 'pet' | 'feed') => {
    if (action === 'pet') {
      const res = feedOrPlayWithPet(profile, 'pet');
      playPetHappy();
      commitProfile(() => res.nextProfile);
      showToast(`${profile.petName} ดีใจมาก! ความผูกพันเพิ่มเป็น ${res.nextProfile.petAffection}/100`);
      return;
    }
    // ให้ขนม: หักเหรียญ/ให้ XP บนเซิร์ฟเวอร์เท่านั้น ความผูกพันเป็นค่าตกแต่งในเครื่อง
    void (async () => {
      const ok = await runEconomyAction(
        'pet-treat',
        async () => (await treatEconomyPet(userId)).state,
        `ให้ขนมปลา ${profile.petName} แล้ว! เซิร์ฟเวอร์อัปเดตยอดให้เรียบร้อย`
      );
      if (ok) {
        playPetHappy();
        commitProfile((prev) => ({
          ...prev,
          petAffection: Math.min(100, prev.petAffection + 30),
          petMood: 'excited',
        }));
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'PET_FEED',
          moduleKey: 'game_arena',
          screenLabel: 'ดูแลคู่หูสัตว์เลี้ยง',
          activityState: 'IN_GAME',
          title: `ให้ขนมปลา ${profile.petName}`,
          detail: 'ทำรายการผ่านเซิร์ฟเวอร์',
        });
      }
    })();
  };

  const handleOpenTreasureChest = () => {
    if (economyOffline) {
      showToast(ECONOMY_OFFLINE_MESSAGE);
      return;
    }
    void (async () => {
      setEconomyBusy('chest');
      try {
        const { state, reward } = await openEconomyChest(userId);
        setEconomy(state);
        setEconomyOffline(false);
        const synced = loadArenaProfile(userId);
        setProfile(synced);
        onProfileChange?.(synced);
        playChestOpen();
        if (reward.rarity !== 'common') triggerConfetti();
        setLastChestReward(reward);
        showToast(reward.titleTh);
        void logUserActivityEvent({
          category: 'GAME',
          eventType: 'TREASURE_CHEST_OPEN',
          moduleKey: 'game_arena',
          screenLabel: 'เปิดหีบสมบัติประจำวัน',
          activityState: 'IN_GAME',
          title: `เปิดหีบสมบัติได้: ${reward.titleTh}`,
          detail: `${reward.usedFreeDaily ? 'ฟรีประจำวัน' : `จ่าย ${reward.costPaid} เหรียญ`} · คงเหลือ ${state.wallet.coins} เหรียญ`,
        });
      } catch (err) {
        if (isEconomyOfflineError(err)) setEconomyOffline(true);
        showToast(err instanceof Error ? err.message : 'เปิดหีบสมบัติไม่สำเร็จ กรุณาลองอีกครั้ง');
      } finally {
        setEconomyBusy(null);
      }
    })();
  };

  // หอคอยตัดสินบนเซิร์ฟเวอร์: ไอเทมหักจากคลังเซิร์ฟเวอร์ตอนใช้สำเร็จเท่านั้น
  // (callback นี้เหลือไว้เพื่อ compatibility ของ props ไม่หักไอเทมฝั่ง client)
  const handleConsumePowerUpForTower = useCallback((_key: PowerUpKey): boolean => true, []);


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
      // หอคอยตัดสินบนเซิร์ฟเวอร์: coinsEarned/xpEarned คือยอดที่เซิร์ฟเวอร์ให้จริงหลังเพดาน
      const coinBreakdown: CoinBreakdownItem[] =
        summary.coinsEarned > 0
          ? [{ label: summary.rewardNoteTh ?? 'รางวัลหอคอยจากเซิร์ฟเวอร์', coins: summary.coinsEarned }]
          : [];
      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'tower_finish',
          bonusCoins: 0,
          bonusXp: 0,
          towerFloor: summary.floorsCleared,
          maxComboInRun: summary.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = profileRef.current.coins;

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
        coinsEarned: summary.coinsEarned,
        xpEarned: summary.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { cashedOut: summary.cashedOut, rewardNoteTh: summary.rewardNoteTh },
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
      // จับคู่ตัดสินบนเซิร์ฟเวอร์: coinsEarned/xpEarned คือยอดที่เซิร์ฟเวอร์ให้จริงหลังเพดาน
      const coinBreakdown: CoinBreakdownItem[] =
        res.coinsEarned > 0
          ? [{ label: res.rewardNoteTh ?? 'รางวัลจับคู่สายฟ้าจากเซิร์ฟเวอร์', coins: res.coinsEarned }]
          : [];
      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'match_finish',
          bonusCoins: 0,
          bonusXp: 0,
          matchScore: res.score,
          correctDelta: res.pairsMatched,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = profileRef.current.coins;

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
        coinsEarned: res.coinsEarned,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: { wavesCleared: res.wavesCleared, rewardNoteTh: res.rewardNoteTh },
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
      // กู้ระเบิดตัดสินบนเซิร์ฟเวอร์: เหรียญ/XP คือยอดที่เซิร์ฟเวอร์ให้จริงหลังเพดานรางวัล
      // (activity ledger ฝั่งเซิร์ฟเวอร์ไม่เชื่อยอดจาก client อยู่แล้ว บันทึกไว้เพื่อแสดงประวัติ)
      const coinBreakdown: CoinBreakdownItem[] = res.coinBreakdown;
      let updatedProfileSnap: GameArenaProfile | null = null;
      commitProfile((prev) => {
        const next = applyArenaRunCompletion(prev, {
          kind: 'bomb_finish',
          bonusCoins: 0,
          bonusXp: 0,
          bombScore: res.defusedCount,
          correctDelta: res.defusedCount,
          maxComboInRun: res.maxCombo,
        });
        updatedProfileSnap = next;
        return next;
      });
      const finalBalance = res.walletCoins ?? profileRef.current.coins;
      const bombAccuracy =
        res.totalAttempted > 0 ? Math.round((res.defusedCount / res.totalAttempted) * 100) : 0;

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
        coinsEarned: res.coinsEarned,
        xpEarned: res.xpEarned,
        coinBreakdown,
        balanceAfter: finalBalance,
        meta: {
          wavesCleared: res.wavesCleared,
          speedDefuses: res.speedDefuses,
          bombRunId: res.runId ?? null,
          rewardEligible: res.eligible ?? null,
          rewardNoteTh: res.rewardNoteTh ?? null,
          coinsRequested: res.coinsRequested ?? null,
          xpRequested: res.xpRequested ?? null,
        },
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
          powerUps={{
            fiftyFifty: profile.powerUps.fiftyFifty,
            heartTimeBoost: profile.powerUps.heartTimeBoost,
            hintRadar: profile.powerUps.hintRadar,
          }}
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
    const hpPct = Math.max(0, Math.round((bossHp / Math.max(1, bossMaxHp)) * 100));
    const subjMeta =
      currentQuestion?.subject ? SUBJECT_MAP[currentQuestion.subject] : null;
    const exitEligible = isBoss ? answeredCount >= 5 : correctCount >= 3;
    const runBusyUi =
      submittingAnswer || advancingQuestion || finishingRun || fiftyBusy || Boolean(powerUpBusy);
    const blitzExpired = phase === 'SPEED_BLITZ' && blitzTimeLeft <= 0;

    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <ConfettiBurst triggerKey={confettiKey} />

        {/* Unobtrusive Top Arena HUD */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={runBusyUi}
              onClick={() => setShowExitConfirm(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              ออกจากรอบ
            </button>

            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-300 tabular-nums">
              <span>
                ตอบแล้ว {answeredCount} ข้อ · ถูก {correctCount} ข้อ
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                <Coins className="h-3.5 w-3.5" />
                รางวัลเซิร์ฟเวอร์ สูงสุด {rewardRules.maxCoinsPerRun} เหรียญ/
                {rewardRules.maxXpPerRun} XP ต่อรอบ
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
              <GameSoundToggle dark showVolume={false} />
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
                        {bossHp} / {bossMaxHp}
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
                    ตอบถูกต่อเนื่อง x3 ปล่อยท่าไม้ตายตีแรงขึ้น เซิร์ฟเวอร์ตัดสินดาเมจและหัวใจ
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-right">
                  <div className="text-xs text-slate-400">พลังชีวิตผู้กล้า</div>
                  <div className="mt-1 flex items-center gap-1" aria-label={`หัวใจคงเหลือ ${hearts} จาก ${Math.max(MAX_HEARTS, hearts)}`}>
                    {Array.from({ length: Math.max(MAX_HEARTS, hearts) }).map((_, idx) => (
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
                    {hearts}/{Math.max(MAX_HEARTS, hearts)} หัวใจ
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
            <div
              className={`mt-3 border-t border-slate-800 pt-2.5 text-center text-xs font-semibold text-amber-300 ${
                isBoss ? 'sm:hidden' : ''
              }`}
            >
              {floatingCallout}
            </div>
          )}
        </div>

        {/* Game-Show Power-Up Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs font-medium text-slate-600">
            {petReactionLine}
            <span className="mt-0.5 block text-[11px] font-semibold text-sky-700">
              ไอเทมทุกชนิดใช้ผ่านเซิร์ฟเวอร์ ชนิดละครั้งเดียวต่อรอบ หักไอเทมเมื่อใช้สำเร็จเท่านั้น
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={
                Boolean(revealed) ||
                eliminatedIndices.length > 0 ||
                fiftyUnsupported ||
                runBusyUi ||
                blitzExpired
              }
              onClick={() => void handleUsePowerUp('fiftyFifty')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Divide className="h-3.5 w-3.5" />
              {fiftyBusy
                ? 'กำลังใช้ 50:50…'
                : fiftyUnsupported
                  ? '50:50 (รอบนี้ใช้ไม่ได้)'
                  : '50:50'}
            </button>
            <button
              type="button"
              disabled={
                runBusyUi ||
                heartUsed ||
                runEnded ||
                blitzExpired ||
                (phase === 'SPEED_BLITZ' && Boolean(revealed))
              }
              onClick={() => void handleUsePowerUp('heartTimeBoost')}
              title={
                heartUsed
                  ? 'ใช้ไอเทมหัวใจ/เวลาเพิ่มในรอบนี้ไปแล้ว'
                  : isBoss
                    ? 'ฟื้นหัวใจ +1 (ใช้ได้ครั้งเดียวต่อรอบ)'
                    : 'เพิ่มเวลา +15 วินาที (ใช้ได้ครั้งเดียวต่อรอบ)'
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {isBoss ? <Heart className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              {powerUpBusy === 'heart'
                ? isBoss
                  ? 'กำลังฟื้นหัวใจ…'
                  : 'กำลังเพิ่มเวลา…'
                : heartUsed
                  ? `${isBoss ? 'หัวใจ +1' : 'เวลา +15 วิ'} (ใช้แล้ว · เหลือ ${Math.max(0, powerUpBaseCounts.heartTimeBoost - 1)})`
                  : `${isBoss ? 'หัวใจ +1' : 'เวลา +15 วิ'} (${powerUpBaseCounts.heartTimeBoost})`}
            </button>
            <button
              type="button"
              disabled={runBusyUi || Boolean(revealed) || hintUsed || blitzExpired}
              onClick={() => void handleUsePowerUp('hintRadar')}
              title={hintUsed ? 'ใช้เรดาร์คำใบ้ในรอบนี้ไปแล้ว' : 'เปิดคำใบ้ของข้อนี้ (ใช้ได้ครั้งเดียวต่อรอบ)'}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              {powerUpBusy === 'hint'
                ? 'กำลังเปิดคำใบ้…'
                : hintUsed
                  ? `คำใบ้ (ใช้แล้ว · เหลือ ${Math.max(0, powerUpBaseCounts.hintRadar - 1)})`
                  : `คำใบ้ (${powerUpBaseCounts.hintRadar})`}
            </button>
          </div>
        </div>

        {powerUpError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            {powerUpError}
          </div>
        )}

        {hintText && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900"
          >
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <span className="font-bold">คำใบ้: </span>
              {hintText}
            </span>
          </div>
        )}

        {/* Question Card */}
        {currentQuestion && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-800">
                {currentQuestion.subjectLabel || subjMeta?.nameTh || 'คำถามจากคลังข้อสอบหลัก'}
              </span>
              <span aria-hidden="true">·</span>
              <span>เซิร์ฟเวอร์สุ่มข้อถัดไปให้ทีละข้อ ไม่ซ้ำจนกว่าจะครบคลัง</span>
            </div>

            <div className="mt-3 whitespace-pre-line text-base font-semibold leading-relaxed text-slate-900 sm:text-lg">
              {currentQuestion.question}
            </div>

            {currentQuestion.illustration_type && currentQuestion.illustration_type !== 'none' && (
              <div className="mt-4">
                <QuestionIllustration
                  type={currentQuestion.illustration_type}
                  data={currentQuestion.illustration_data ?? undefined}
                  compact
                />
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
                    disabled={
                      runBusyUi || Boolean(revealed) || isEliminated || blitzExpired
                    }
                    onClick={() => void handleSelectChoice(idx)}
                    className={`flex min-h-[56px] items-start gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-all duration-150 ${btnStyle}`}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20 bg-white/80 font-mono text-xs font-bold">
                      {CHOICE_LABELS[idx] ?? idx + 1}
                    </span>
                    <span className="leading-snug">{choiceText}</span>
                  </button>
                );
              })}
            </div>

            {runError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
              >
                <p className="font-semibold">{runError.message}</p>
                <p className="mt-0.5 text-rose-700">
                  รอบของคุณยังอยู่ครบ ไม่ต้องเริ่มใหม่
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {runError.kind === 'answer' && runError.status !== 404 && (
                    <button
                      type="button"
                      disabled={runBusyUi}
                      onClick={retryPendingAnswer}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      ลองส่งคำตอบเดิมอีกครั้ง
                    </button>
                  )}
                  {runError.kind === 'next' && runError.status !== 404 && (
                    <button
                      type="button"
                      disabled={runBusyUi}
                      onClick={handleNextBossQuestion}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      ลองไปข้อถัดไปอีกครั้ง
                    </button>
                  )}
                  {runError.kind === 'fifty' && (
                    <button
                      type="button"
                      disabled={runBusyUi}
                      onClick={() => void handleUsePowerUp('fiftyFifty')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 font-bold text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      ลองใช้ 50:50 อีกครั้ง
                    </button>
                  )}
                  {runError.status === 404 ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearArenaRunLocal();
                        setPhase('HUB');
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white transition-colors hover:bg-slate-800"
                    >
                      กลับลานเกม
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={runBusyUi}
                      onClick={() => void finishArenaRun()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {finishingRun ? 'กำลังจบรอบ…' : 'จบรอบและซิงก์สรุปผลจากเซิร์ฟเวอร์'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Speed Blitz instant verdict strip */}
            {phase === 'SPEED_BLITZ' && revealed && (
              <div
                className={`mt-4 rounded-xl border px-4 py-3 text-sm font-bold ${
                  revealed.isCorrect
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {revealed.isCorrect
                  ? 'ตอบถูกต้อง!'
                  : `ยังไม่ถูก (คำตอบที่ถูกคือข้อ ${CHOICE_LABELS[revealed.correctIndex] ?? revealed.correctIndex + 1})`}
                <span className="ml-2 text-xs font-semibold opacity-80">
                  {runEnded
                    ? 'กำลังสรุปผลจากเซิร์ฟเวอร์…'
                    : advancingQuestion
                      ? 'กำลังโหลดข้อถัดไป…'
                      : 'กำลังไปข้อต่อไป…'}
                </span>
                {revealed.flagged && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-800">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    เซิร์ฟเวอร์ทำเครื่องหมายคำตอบนี้ว่าตอบเร็วผิดปกติ
                    ผลและรางวัลเป็นไปตามการตัดสินของเซิร์ฟเวอร์
                  </p>
                )}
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
                    {revealed.flagged && (
                      <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-700">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        เซิร์ฟเวอร์ทำเครื่องหมายคำตอบนี้ว่าตอบเร็วผิดปกติ
                        ผลและรางวัลเป็นไปตามการตัดสินของเซิร์ฟเวอร์
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={advancingQuestion || finishingRun}
                    onClick={handleNextBossQuestion}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {advancingQuestion
                      ? 'กำลังโหลดข้อถัดไป…'
                      : finishingRun
                        ? 'กำลังสรุปผล…'
                        : runError?.kind === 'next'
                          ? 'ลองไปข้อถัดไปอีกครั้ง'
                          : bossHp <= 0
                            ? 'สรุปผลพิชิตบอส'
                            : hearts <= 0 || runEnded
                              ? 'สรุปผลการต่อสู้'
                              : 'ลุยข้อถัดไป'}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {revealed.explanation && (
                  <ExplanationModeBox
                    explanation={revealed.explanation}
                    question={currentQuestion.question}
                    subject={currentQuestion.subject ?? undefined}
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

        {!currentQuestion && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            <p className="font-bold">ไม่พบคำถามของรอบนี้</p>
            <p className="mt-1 text-xs">
              {runError?.message ??
                'กดจบรอบเพื่อซิงก์สรุปผลจากเซิร์ฟเวอร์ หรือทิ้งรอบแล้วกลับลานเกม'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={finishingRun}
                onClick={() => void finishArenaRun()}
                className="inline-flex min-h-[40px] items-center rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {finishingRun ? 'กำลังจบรอบ…' : 'จบรอบและซิงก์สรุปผล'}
              </button>
              <button
                type="button"
                disabled={finishingRun}
                onClick={() => void abandonArenaRunAndExit()}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                ทิ้งรอบ กลับลานเกม
              </button>
            </div>
          </div>
        )}

        {/* Exit mid-run: finish for rewards vs abandon */}
        {showExitConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 px-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="ออกจากรอบเกม"
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            >
              <h3 className="text-base font-bold text-slate-900">
                {runEnded ? 'รอบนี้จบแล้ว' : 'ออกจากรอบนี้ไหม?'}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {runEnded
                  ? 'เซิร์ฟเวอร์ตัดสินผลรอบนี้เรียบร้อยแล้ว กดดูสรุปผลและรางวัลได้เลย'
                  : exitEligible
                    ? isBoss
                      ? `ตอบไปแล้ว ${answeredCount} ข้อ ครบเกณฑ์ขั้นต่ำแล้ว จบรอบตอนนี้เพื่อรับเหรียญ/XP ตามผลจากเซิร์ฟเวอร์ หรือทิ้งรอบโดยไม่รับรางวัลก็ได้`
                      : `ตอบถูกแล้ว ${correctCount} ข้อ ครบเกณฑ์ขั้นต่ำแล้ว จบรอบตอนนี้เพื่อรับเหรียญ/XP ตามผลจากเซิร์ฟเวอร์ หรือทิ้งรอบโดยไม่รับรางวัลก็ได้`
                    : isBoss
                      ? `ตอบไปแล้ว ${answeredCount} ข้อ ยังไม่ครบเกณฑ์ขั้นต่ำ 5 ข้อสำหรับจบรอบรับรางวัล ถ้าออกตอนนี้รอบจะถูกทิ้งและไม่ได้เหรียญ/XP`
                      : `ตอบถูกแล้ว ${correctCount} ข้อ ยังไม่ครบเกณฑ์ขั้นต่ำ 3 ข้อสำหรับจบรอบรับรางวัล ถ้าออกตอนนี้รอบจะถูกทิ้งและไม่ได้เหรียญ/XP`}
              </p>
              {runError &&
                (runError.kind === 'finish' || runError.kind === 'abandon') && (
                  <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    {runError.message} รอบยังอยู่ครบ ลองอีกครั้งได้
                  </p>
                )}
              <div className="mt-5 flex flex-col gap-2">
                {(exitEligible || runEnded) && (
                  <button
                    type="button"
                    disabled={runBusyUi}
                    onClick={() => void finishArenaRun()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Coins className="h-4 w-4 text-amber-300" />
                    {finishingRun
                      ? 'กำลังจบรอบ…'
                      : runEnded
                        ? 'ดูสรุปผลและรางวัล'
                        : 'จบรอบและรับรางวัลตามผล'}
                  </button>
                )}
                {!runEnded && (
                  <button
                    type="button"
                    disabled={runBusyUi}
                    onClick={() => void abandonArenaRunAndExit()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-bold text-rose-800 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {finishingRun ? 'กำลังออกจากรอบ…' : 'ทิ้งรอบ ไม่รับรางวัล'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={finishingRun}
                  onClick={() => setShowExitConfirm(false)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {runEnded ? 'ปิด' : 'เล่นต่อ'}
                </button>
              </div>
            </div>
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
              <div className="text-xs text-slate-500">รางวัลที่ได้รับจริง</div>
              <div className="mt-1 font-mono text-base font-bold text-amber-700 tabular-nums">
                +{summaryData.earnedCoins} เหรียญ · +{summaryData.earnedXp} XP
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                เซิร์ฟเวอร์ตัดสินและเข้ากระเป๋าแล้ว
                {typeof summaryData.durationSec === 'number' &&
                summaryData.durationSec > 0
                  ? ` · ใช้เวลา ${Math.round(summaryData.durationSec)} วินาที`
                  : ''}
              </div>
            </div>
          </div>

          {(summaryData.rewardNoteTh ||
            (typeof summaryData.coinsRequested === 'number' &&
              summaryData.coinsRequested > summaryData.earnedCoins) ||
            (typeof summaryData.xpRequested === 'number' &&
              summaryData.xpRequested > summaryData.earnedXp)) && (
            <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-left text-xs leading-relaxed text-sky-900">
              {summaryData.rewardNoteTh && <p className="font-semibold">{summaryData.rewardNoteTh}</p>}
              {typeof summaryData.coinsRequested === 'number' &&
                typeof summaryData.xpRequested === 'number' &&
                (summaryData.coinsRequested > summaryData.earnedCoins ||
                  summaryData.xpRequested > summaryData.earnedXp) && (
                  <p className="mt-0.5 tabular-nums">
                    ผลรอบนี้คำนวณได้ {summaryData.coinsRequested} เหรียญ/
                    {summaryData.xpRequested} XP แต่ได้รับจริง {summaryData.earnedCoins}{' '}
                    เหรียญ/{summaryData.earnedXp} XP ตามเพดานรางวัลของเซิร์ฟเวอร์
                  </p>
                )}
            </div>
          )}

          {summaryData.coinBreakdown && summaryData.coinBreakdown.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>ใบเสร็จเหรียญรอบนี้ (เซิร์ฟเวอร์เข้ากระเป๋าแล้ว)</span>
                <span className="font-mono tabular-nums">
                  +{summaryData.earnedCoins} เหรียญ · +{summaryData.earnedXp} XP
                </span>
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

          {loadError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs font-semibold text-rose-800"
            >
              {loadError} — กดเล่นอีกครั้งเพื่อลองเริ่มรอบใหม่
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={loadingRun}
              onClick={() => {
                if (summaryData.mode === 'boss' && summaryData.bossConfig) {
                  void startBossBattle(summaryData.bossConfig);
                } else {
                  void startSpeedBlitz(summaryData.blitzSubject ?? 'onet');
                }
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              {loadingRun ? 'กำลังเริ่มรอบใหม่…' : 'เล่นอีกครั้ง'}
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
              ดูประวัติเกม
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

      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          {loadError} — กดเริ่มโหมดนั้นอีกครั้งเพื่อลองใหม่
        </div>
      )}
      {economyOffline && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          {ECONOMY_OFFLINE_MESSAGE}
        </div>
      )}
      {economyNotice && !economyOffline && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
          {economyNotice}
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
                  disabled={economyOffline || economyBusy !== null}
                  onClick={() => handlePetAction('feed')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Fish className="h-3.5 w-3.5 text-amber-700" />
                  ให้ขนมปลา ({catalogPrice(economy, ['petTreat', 'treat', 'pet'], 'petTreat') ?? catalogPrice(economy, ['pet'], 'treat') ?? 25} เหรียญ · ผ่านเซิร์ฟเวอร์)
                </button>
              </div>
            </div>
          </div>

          {/* Key Stats & Sound Control */}
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 lg:border-t-0 lg:pt-0">
            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-left sm:grid-cols-4 sm:text-right">
              <div>
                <div className="text-xs text-slate-500">เหรียญสะสม (เซิร์ฟเวอร์)</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-base font-bold text-amber-700 tabular-nums sm:justify-end">
                  <Coins className="h-4 w-4" />
                  {economy ? economy.wallet.coins : profile.coins}
                </div>
                {economy && (
                  <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    เหรียญวันนี้ {economy.caps.coinsEarnedToday}/{economy.caps.coinDailyCap} · XP{' '}
                    {economy.caps.xpEarnedToday}/{economy.caps.xpDailyCap}
                  </div>
                )}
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
              onClick={() => void refreshEconomy()}
              aria-label="รีเฟรชยอดจากเซิร์ฟเวอร์"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
              รีเฟรชยอด
            </button>
            <GameSoundToggle />
          </div>
        </div>
      </div>

      <WeekendEventBanner />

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
            { key: 'expansion', label: 'ภารกิจ & ท้าทายเพื่อน', icon: Trophy },
            { key: 'modes2', label: 'โหมดใหม่ & ลีกห้องเรียน', icon: Sparkles },
            { key: 'modes3', label: 'แผนที่ไทย & คู่หู & ฤดูกาล', icon: Trophy },
            { key: 'modes4', label: 'ห้องทดลอง & ฟังเสียง & กิลด์', icon: Sparkles },
            { key: 'modes5', label: 'อ่าน & เศษส่วน & เควสต์', icon: Trophy },
            { key: 'history', label: 'ประวัติเกม', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = hubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => { if (tab.key === 'match') warmArenaConnection(); setHubTab(tab.key); }}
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
                    <span className="font-semibold text-amber-700">
                      รางวัลเซิร์ฟเวอร์ สูงสุด 50 เหรียญ/75 XP ต่อรอบ
                    </span>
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
                  onClick={() => void startBossBattle(boss)}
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
                ไต่ชั้นหอคอยไปเรื่อยๆ ด้วยหัวใจ 3 ดวง ทุกชั้นที่ 5 คือด่านมินิบอส!
                รางวัลเซิร์ฟเวอร์สูงสุด 60 เหรียญ/90 XP ต่อรอบ (เพดานหอคอยวันละ 180 เหรียญ อยู่ในเพดานรวม 600 เหรียญ/วัน) ไอเทมช่วยหักจากคลังจริง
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
              พร้อมสะสมคอมโบและสถิติ รางวัลเซิร์ฟเวอร์สูงสุด 40 เหรียญ/60 XP ต่อรอบ (เพดานโหมดนี้วันละ 120 เหรียญ) สถิติสูงสุดตอนนี้:{' '}
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {profile.bestMatchScore} คะแนน
              </span>
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {MATCH_DECKS.map((deck) => (
              <div
                key={deck.id}
                onMouseEnter={() => warmArenaConnection()}
                onTouchStart={() => warmArenaConnection()}
                onFocus={() => warmArenaConnection()}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-5"
              >
                <div>
                  <div className={`text-xs font-semibold ${deck.badgeColorClass}`}>
                    {deck.poolSize} คู่ในคลัง · ไม่ซ้ำจนกว่าจะครบ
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
              แข่งกับเวลาเซิร์ฟเวอร์ 60 วินาที ตอบถูกติดกันครบทุก 3 ข้อ (Combo x3, x6, x9)
              เซิร์ฟเวอร์เพิ่มเวลาให้ทันที +5 วินาที รางวัลเซิร์ฟเวอร์สูงสุด 40 เหรียญ/60 XP
              ต่อรอบ (เพดานโหมดนี้วันละ 120 เหรียญ) สถิติสูงสุดของคุณตอนนี้คือ{' '}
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
                  onClick={() => void startSpeedBlitz(card.key)}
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
                  แมตช์บนเซิร์ฟเวอร์ รางวัลเหรียญ/XP เซิร์ฟเวอร์เป็นผู้ให้ตามกติกาและเพดานรายวัน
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
                ใช้เหรียญบนเซิร์ฟเวอร์แลกสกินตัวละคร กรอบรูป และไอเทมช่วย 50:50 / +10 วินาที
                ทำภารกิจรายวันรับเหรียญเพิ่มทุกวัน (ทุกโหมดเกมตัดสินบนเซิร์ฟเวอร์ รางวัลรวมสูงสุด 600 เหรียญ/900 XP ต่อวัน)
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
                    หีบสมบัติประจำวัน (เซิร์ฟเวอร์) · โควตาวันนี้ {chestQuota.usedToday}/{chestQuota.maxPerDay} ครั้ง
                  </div>
                  <h2 className="mt-0.5 text-lg font-bold sm:text-xl">
                    ลุ้นรางวัลจากเซิร์ฟเวอร์ ทั้งเหรียญ XP ไอเทม และของแต่งตัวคู่หู!
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    {freeDailyChestReady
                      ? 'วันนี้มีหีบฟรีรออยู่ เปิดได้เลย'
                      : `เปิดเพิ่มครั้งถัดไปใช้ ${chestQuota.nextCost} เหรียญ`} · จำกัดรวม {chestQuota.maxPerDay} ครั้ง/วัน เซิร์ฟเวอร์เป็นผู้สุ่มและให้รางวัล
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={economyOffline || economyBusy !== null || chestQuota.remainingToday <= 0}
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
                  : `เปิดหีบเพิ่ม (${chestQuota.nextCost} เหรียญ · เหลือ ${chestQuota.remainingToday} ครั้ง)`}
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
                <p className="mt-1 text-xs text-slate-200">
                  {lastChestReward.detailTh}
                  {lastChestReward.coinsAwarded > 0 ? ` · +${lastChestReward.coinsAwarded} เหรียญ` : ''}
                  {lastChestReward.xpAwarded > 0 ? ` · +${lastChestReward.xpAwarded} XP` : ''}
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">ภารกิจประจำวัน (เซิร์ฟเวอร์)</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    ความคืบหน้าจากแมตช์บนเซิร์ฟเวอร์ รีเซ็ตทุกวันเวลาไทย ทำครบแล้วกดรับรางวัล
                    {economy
                      ? ` · เหรียญวันนี้ ${economy.caps.coinsEarnedToday}/${economy.caps.coinDailyCap} · XP ${economy.caps.xpEarnedToday}/${economy.caps.xpDailyCap}`
                      : ''}
                  </p>
                </div>
                <Gift className="h-5 w-5 text-amber-600" />
              </div>

              <div className="mt-4 space-y-3">
                {economy && economy.missions.length > 0 ? (
                  economy.missions.map((m) => {
                    const progress = Math.min(m.progress, m.target);
                    const pct = Math.min(100, Math.round((progress / m.target) * 100));
                    return (
                      <div key={m.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                            <div className="mt-1 text-xs text-slate-500 tabular-nums">
                              ความคืบหน้า {progress}/{m.target} · รางวัล +{m.reward} เหรียญ
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={economyOffline || economyBusy !== null || !m.claimable}
                            onClick={() => handleClaimMission(m.id, m.reward)}
                            className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed ${
                              m.claimed
                                ? 'bg-emerald-50 text-emerald-700'
                                : m.claimable
                                ? 'bg-amber-500 text-white hover:bg-amber-600'
                                : 'bg-slate-200 text-slate-500'
                            }`}
                          >
                            {m.claimed ? 'รับแล้ว' : m.claimable ? 'รับรางวัล' : 'กำลังทำ'}
                          </button>
                        </div>
                        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              progress >= m.target ? 'bg-emerald-500' : 'bg-sky-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                    {economyOffline
                      ? ECONOMY_OFFLINE_MESSAGE
                      : 'กำลังโหลดภารกิจจากเซิร์ฟเวอร์…'}
                  </p>
                )}
                <p className="text-[11px] text-slate-400">
                  เป้าหมายฝึกซ้อมในเครื่อง (เชิงตกแต่ง ไม่มีรางวัล):{' '}
                  {profile.dailyQuests.map((q) => `${q.titleTh} ${Math.min(q.progress, q.target)}/${q.target}`).join(' · ')}
                </p>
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
                  ซื้อเก็บสะสมผ่านเซิร์ฟเวอร์ · ใช้ในโหมดเซิร์ฟเวอร์หักไอเทมจริงจากคลัง
                </p>
              </div>
              <div className="font-mono text-sm font-bold text-amber-700 tabular-nums">
                เหรียญคงเหลือ: {economy ? economy.wallet.coins : profile.coins} เหรียญ
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {POWER_UP_SHOP.map((item) => {
                const count = profile.powerUps[item.key] ?? 0;
                const price = catalogPrice(economy, ['arenaPowerups', 'arenaPowerup'], item.key) ?? item.costCoins;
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
                      disabled={economyOffline || economyBusy !== null}
                      onClick={() => handleBuyPowerUp(item.key, price, item.nameTh)}
                      className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Coins className="h-3.5 w-3.5 text-amber-300" />
                      ซื้อเพิ่ม ({price} เหรียญ)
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
                const price = catalogPrice(economy, ['accessories', 'accessory'], acc.id) ?? acc.costCoins;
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
                      disabled={economyOffline || economyBusy !== null}
                      onClick={() => handleBuyOrEquipAccessory(acc.id, price)}
                      className={`mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${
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
                        : `ปลดล็อก (${price} เหรียญ)`}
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
                ตอบไวให้ทันชนวน ทุกครบ 5 ลูกผ่านเวฟและฟื้นโล่ป้องกันทันที เซิร์ฟเวอร์ตัดสินและให้รางวัลจริง สูงสุด 60 เหรียญ และ 90 XP ต่อรอบ (เหรียญโหมดนี้สูงสุด 180 เหรียญต่อวัน กู้สำเร็จอย่างน้อย 5 ลูกจึงได้รางวัล)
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

      {/* TAB: GAME EXPANSION — missions / badges / weekly / friend challenges */}
      {hubTab === 'expansion' && (
        <GameExpansionPanel
          userId={userId}
          studentName={studentName}
          onCoinsChanged={() => void refreshEconomy()}
        />
      )}

      {/* TAB: NEW GAME MODES + CLASSROOM LEAGUE */}
      {hubTab === 'modes2' && (
        <GameModes2Panel
          userId={userId}
          studentName={studentName}
          onCoinsChanged={() => void refreshEconomy()}
        />
      )}

      {/* TAB: THAI MAP / SENTENCE / PET / SEASON */}
      {hubTab === 'modes3' && (
        <GameModes3Panel
          userId={userId}
          studentName={studentName}
          onCoinsChanged={() => void refreshEconomy()}
        />
      )}

      {/* TAB: SCIENCE LAB / LISTENING / SPOT THE CHANGE / GUILD */}
      {hubTab === 'modes4' && (
        <GameModes4Panel
          userId={userId}
          studentName={studentName}
          onCoinsChanged={() => void refreshEconomy()}
        />
      )}

      {hubTab === 'modes5' && (
        <GameModes5Panel userId={userId} studentName={studentName} onCoinsChanged={() => void refreshEconomy()} />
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
