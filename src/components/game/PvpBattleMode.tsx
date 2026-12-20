import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Swords,
  Users,
  Trophy,
  Clock,
  Copy,
  Check,
  LogOut,
  RotateCcw,
  Play,
  Loader2,
  Crown,
  Handshake,
  Frown,
  Volume2,
  VolumeX,
  Zap,
  Medal,
} from 'lucide-react';
import { firestoreDb, firebaseAuth } from '../../lib/firebaseClient';
import { CHOICE_LABELS } from '../../types/exam';
import {
  PVP_SUBJECTS,
  fetchPvpLeaderboard,
  fetchPvpQuestions,
  pvpSubjectLabel,
  recordPvpStats,
} from '../../lib/pvpQuestions';
import type {
  PvpLeaderboardEntry,
  PvpQuestion,
  PvpQuestionSource,
  PvpSubject,
} from '../../lib/pvpQuestions';
import { consumePowerup, loadShopState, recordDailyProgress } from '../../lib/gameShop';
import {
  isGameSoundEnabled,
  playClickSound,
  playCorrectChime,
  playLoseSound,
  playVictoryFanfare,
  playWrongBuzz,
  setGameSoundEnabled,
} from '../../lib/gameSoundFx';

/**
 * PvP Battle (เรียลไทม์ 1v1 ห้องรหัส 6 หลัก)
 *
 * ห้องเก็บใน Firestore collection `pvp_rooms` โดย doc id = รหัสห้อง 6 หลัก
 * คำถาม 10 ข้อถูก snapshot ฝังในเอกสารห้อง ทั้งสองฝ่ายตอบชุดเดียวกัน
 * แต่ละฝ่ายอัปเดตเฉพาะ progress ของตัวเอง คะแนนคู่แข่งเห็นสดผ่าน onSnapshot
 *
 * คำถามหลักมาจากคลังข้อสอบหลักบนเซิร์ฟเวอร์ (POST /api/pvp/questions)
 * เจ้าของห้องเลือกวิชาก่อนสร้างห้อง ถ้าเรียกเซิร์ฟเวอร์ไม่สำเร็จจะ fallback
 * ไปคลังเกมฝั่ง client เดิม (ดู src/lib/pvpQuestions.ts) โหมดนี้เป็นโหมด casual
 * เฉลยจึงฝังอยู่ในเอกสารห้อง ไม่เหมาะกับการแข่งที่มีรางวัลจริงจัง
 * ผลแข่งบันทึกสะสมที่ pvp_stats/{uid} สำหรับกระดานอันดับ
 */

const QUESTION_COUNT = 10;
const SECONDS_PER_QUESTION = 20;
const BASE_SCORE = 100;
const MAX_SPEED_BONUS = 50;

/** คำถามในเอกสารห้อง: PvpQuestion + ป้ายวิชาภาษาไทย (ห้องเก่ามีแค่ subjectLabel) */
type PvpRoomQuestion = PvpQuestion & { subjectLabel?: string };

interface PvpProgress {
  score: number;
  currentIndex: number;
  correctCount: number;
  finished: boolean;
  left: boolean;
}

type PvpRoomStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

interface PvpRoom {
  code: string;
  status: PvpRoomStatus;
  hostUid: string;
  hostName: string;
  guestUid: string | null;
  guestName: string | null;
  subject?: PvpSubject;
  source?: PvpQuestionSource;
  questions: PvpRoomQuestion[];
  hostProgress: PvpProgress;
  guestProgress: PvpProgress;
  round: number;
}

const emptyProgress = (): PvpProgress => ({
  score: 0,
  currentIndex: 0,
  correctCount: 0,
  finished: false,
  left: false,
});

function toRoomQuestions(questions: PvpQuestion[]): PvpRoomQuestion[] {
  return questions.map((q) => ({ ...q, subjectLabel: pvpSubjectLabel(q.subject) }));
}

function randomRoomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

interface PvpBattleModeProps {
  studentName: string;
  onExit: () => void;
}

export const PvpBattleMode: React.FC<PvpBattleModeProps> = ({ studentName, onExit }) => {
  const [authUser, setAuthUser] = useState<User | null>(firebaseAuth.currentUser);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<PvpRoom | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState<PvpSubject>('all');
  const [leaderboard, setLeaderboard] = useState<PvpLeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isGameSoundEnabled());
  const [powerups, setPowerups] = useState<{ fifty: number; extraTime: number }>({
    fifty: 0,
    extraTime: 0,
  });
  const [hiddenChoices, setHiddenChoices] = useState<number[]>([]);
  const [usedFifty, setUsedFifty] = useState(false);
  const [usedExtraTime, setUsedExtraTime] = useState(false);
  const [questionTimeLimit, setQuestionTimeLimit] = useState(SECONDS_PER_QUESTION);
  const recordedMatchRef = useRef<string | null>(null);

  // สถานะการเล่นของตัวเอง (local) — เขียนลง Firestore ทุกข้อที่ตอบ
  const [localIndex, setLocalIndex] = useState(0);
  const [localScore, setLocalScore] = useState(0);
  const [localCorrect, setLocalCorrect] = useState(0);
  const [timeLeft, setTimeLeft] = useState(SECONDS_PER_QUESTION);
  const [revealed, setRevealed] = useState<{ selected: number | null; gained: number } | null>(
    null
  );
  const [activeRound, setActiveRound] = useState(0);
  const advanceTimerRef = useRef<number | null>(null);
  const questionStartRef = useRef<number>(Date.now());

  useEffect(() => onAuthStateChanged(firebaseAuth, (u) => setAuthUser(u)), []);

  const myUid = authUser?.uid ?? null;
  const myName =
    studentName?.trim() ||
    authUser?.displayName ||
    authUser?.email?.split('@')[0] ||
    'ผู้เล่น';
  const isHost = Boolean(room && myUid && room.hostUid === myUid);
  const myProgress: PvpProgress | null = room
    ? isHost
      ? room.hostProgress
      : room.guestProgress
    : null;
  const opponentProgress: PvpProgress | null = room
    ? isHost
      ? room.guestProgress
      : room.hostProgress
    : null;
  const opponentName = room ? (isHost ? room.guestName : room.hostName) : null;
  const userId = myUid ?? 'guest';

  const refreshPowerups = useCallback(async () => {
    try {
      const state = await loadShopState(userId);
      if (state?.powerups) {
        setPowerups({
          fifty: Math.max(0, state.powerups.fifty ?? 0),
          extraTime: Math.max(0, state.powerups.extraTime ?? 0),
        });
      }
    } catch {
      // ร้านค้า/ไอเท็มโหลดไม่ได้ — ปุ่ม power-up จะแสดงจำนวนเดิม (0 = กดไม่ได้)
    }
  }, [userId]);

  useEffect(() => {
    void refreshPowerups();
  }, [refreshPowerups]);

  // กระดานอันดับบนหน้าแรก PvP
  useEffect(() => {
    if (roomCode || !authUser) return;
    let cancelled = false;
    setLeaderboardLoading(true);
    fetchPvpLeaderboard(20)
      .then((entries) => {
        if (!cancelled) setLeaderboard(entries);
      })
      .catch(() => {
        if (!cancelled) setLeaderboard([]);
      })
      .finally(() => {
        if (!cancelled) setLeaderboardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode, authUser]);

  // ฟังเอกสารห้องแบบเรียลไทม์
  useEffect(() => {
    if (!roomCode) return;
    const unsub = onSnapshot(
      doc(firestoreDb, 'pvp_rooms', roomCode),
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setError('ห้องนี้ถูกปิดแล้ว (เจ้าของห้องออกจากห้อง)');
          return;
        }
        setRoom(snap.data() as PvpRoom);
      },
      () => setError('เชื่อมต่อห้องไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่')
    );
    return unsub;
  }, [roomCode]);

  // เริ่มรอบใหม่ (เริ่มเกมครั้งแรก / แข่งซ้ำ) ให้รีเซ็ตสถานะ local
  useEffect(() => {
    if (room && room.status === 'playing' && room.round !== activeRound) {
      setActiveRound(room.round);
      setLocalIndex(0);
      setLocalScore(0);
      setLocalCorrect(0);
      setRevealed(null);
      setTimeLeft(SECONDS_PER_QUESTION);
      setQuestionTimeLimit(SECONDS_PER_QUESTION);
      setHiddenChoices([]);
      setUsedFifty(false);
      setUsedExtraTime(false);
      questionStartRef.current = Date.now();
      void refreshPowerups();
    }
  }, [room, activeRound, refreshPowerups]);

  const writeMyProgress = useCallback(
    async (progress: PvpProgress) => {
      if (!roomCode || !room || !myUid) return;
      const field = room.hostUid === myUid ? 'hostProgress' : 'guestProgress';
      try {
        await updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), {
          [field]: progress,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // เขียนไม่สำเร็จ (เน็ตหลุดชั่วคราว) — ข้อถัดไปจะเขียนทับด้วยค่าล่าสุด
      }
    },
    [roomCode, room, myUid]
  );

  const advanceQuestion = useCallback(
    (nextIndex: number, score: number, correct: number) => {
      const finished = nextIndex >= QUESTION_COUNT;
      setLocalIndex(nextIndex);
      setRevealed(null);
      setTimeLeft(SECONDS_PER_QUESTION);
      setQuestionTimeLimit(SECONDS_PER_QUESTION);
      setHiddenChoices([]);
      setUsedFifty(false);
      setUsedExtraTime(false);
      questionStartRef.current = Date.now();
      void writeMyProgress({
        score,
        currentIndex: Math.min(nextIndex, QUESTION_COUNT),
        correctCount: correct,
        finished,
        left: false,
      });
    },
    [writeMyProgress]
  );

  const answerQuestion = useCallback(
    (selected: number | null) => {
      if (!room || room.status !== 'playing' || revealed) return;
      const question = room.questions[localIndex];
      if (!question) return;
      const isCorrect = selected !== null && selected === question.correctIndex;
      const elapsedSec = (Date.now() - questionStartRef.current) / 1000;
      const speedBonus = isCorrect
        ? Math.round(
            MAX_SPEED_BONUS * Math.max(0, (questionTimeLimit - elapsedSec) / questionTimeLimit)
          )
        : 0;
      const gained = isCorrect ? BASE_SCORE + speedBonus : 0;
      const nextScore = localScore + gained;
      const nextCorrect = localCorrect + (isCorrect ? 1 : 0);
      setLocalScore(nextScore);
      setLocalCorrect(nextCorrect);
      setRevealed({ selected, gained });
      if (isCorrect) {
        playCorrectChime(nextCorrect);
      } else {
        playWrongBuzz();
      }
      advanceTimerRef.current = window.setTimeout(() => {
        advanceQuestion(localIndex + 1, nextScore, nextCorrect);
      }, 1100);
    },
    [room, revealed, localIndex, localScore, localCorrect, advanceQuestion, questionTimeLimit]
  );

  // ตัวจับเวลาแต่ละข้อ หมดเวลา = ข้ามข้ออัตโนมัติ
  useEffect(() => {
    if (!room || room.status !== 'playing' || revealed) return;
    if (localIndex >= QUESTION_COUNT) return;
    const timer = window.setInterval(() => {
      const left = questionTimeLimit - (Date.now() - questionStartRef.current) / 1000;
      setTimeLeft(Math.max(0, Math.ceil(left)));
      if (left <= 0) {
        window.clearInterval(timer);
        answerQuestion(null);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [room, revealed, localIndex, answerQuestion, questionTimeLimit]);

  useEffect(
    () => () => {
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    },
    []
  );

  // ทั้งสองฝ่ายจบแล้ว -> ปิดสถานะห้องเป็น finished
  useEffect(() => {
    if (
      room &&
      roomCode &&
      room.status === 'playing' &&
      room.hostProgress.finished &&
      room.guestProgress.finished
    ) {
      updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), {
        status: 'finished',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }, [room, roomCode]);

  const createRoom = async () => {
    if (!myUid) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      const fetched = await fetchPvpQuestions(selectedSubject, QUESTION_COUNT);
      if (fetched.questions.length < QUESTION_COUNT) {
        setError('โหลดคำถามไม่ครบ กรุณาลองอีกครั้ง');
        return;
      }
      const questions = toRoomQuestions(fetched.questions);
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomRoomCode();
        const ref = doc(firestoreDb, 'pvp_rooms', code);
        const existing = await getDoc(ref);
        if (existing.exists()) continue;
        await setDoc(ref, {
          code,
          status: 'waiting',
          hostUid: myUid,
          hostName: myName,
          guestUid: null,
          guestName: null,
          subject: selectedSubject,
          source: fetched.source,
          questions,
          hostProgress: emptyProgress(),
          guestProgress: emptyProgress(),
          round: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          startedAt: null,
        });
        setRoomCode(code);
        return;
      }
      setError('สร้างห้องไม่สำเร็จ กรุณาลองอีกครั้ง');
    } catch {
      setError('สร้างห้องไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่');
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async () => {
    if (!myUid) return;
    playClickSound();
    const code = joinInput.trim();
    if (!/^\d{6}$/.test(code)) {
      setError('กรุณากรอกรหัสห้อง 6 หลักให้ถูกต้อง');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ref = doc(firestoreDb, 'pvp_rooms', code);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        setError('ไม่พบห้องรหัสนี้ กรุณาตรวจสอบรหัสอีกครั้ง');
        return;
      }
      const data = snap.data() as PvpRoom;
      if (data.hostUid === myUid) {
        setRoomCode(code);
        return;
      }
      if (data.status !== 'waiting') {
        setError('ห้องนี้เริ่มแข่งไปแล้ว ไม่สามารถเข้าร่วมได้');
        return;
      }
      if (data.guestUid && data.guestUid !== myUid) {
        setError('ห้องนี้เต็มแล้ว (มีผู้เล่นครบ 2 คน)');
        return;
      }
      if (data.guestUid !== myUid) {
        await updateDoc(ref, {
          guestUid: myUid,
          guestName: myName,
          guestProgress: emptyProgress(),
          updatedAt: serverTimestamp(),
        });
      }
      setRoomCode(code);
    } catch {
      setError('เข้าร่วมห้องไม่สำเร็จ ห้องอาจเต็มหรือถูกปิดไปแล้ว');
    } finally {
      setBusy(false);
    }
  };

  const startMatch = async (rematch: boolean) => {
    if (!roomCode || !room || !isHost) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      // รอบแรกใช้คำถามที่ snapshot ไว้ตอนสร้างห้อง (subject/source ตรงชุดคำถาม)
      // แข่งซ้ำจึงสุ่มชุดใหม่ตามวิชาเดิมของห้อง
      // หมายเหตุ rules: host update จำกัด affectedKeys ไว้ ไม่มี subject/source
      // จึงไม่เขียนสองฟิลด์นี้ตอน update (source อาจไม่ตรงถ้า rematch แล้ว fallback)
      const updates: Record<string, unknown> = {
        status: 'playing',
        hostProgress: emptyProgress(),
        guestProgress: emptyProgress(),
        round: rematch ? room.round + 1 : room.round,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (rematch) {
        const fetched = await fetchPvpQuestions(room.subject ?? selectedSubject, QUESTION_COUNT);
        if (fetched.questions.length < QUESTION_COUNT) {
          setError('โหลดคำถามชุดใหม่ไม่ครบ กรุณาลองอีกครั้ง');
          return;
        }
        updates.questions = toRoomQuestions(fetched.questions);
        updates.subject = room.subject ?? selectedSubject;
        updates.source = fetched.source;
      }
      await updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), updates);
    } catch {
      setError('เริ่มเกมไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    try {
      if (roomCode && room && myUid) {
        const ref = doc(firestoreDb, 'pvp_rooms', roomCode);
        if (isHost && room.status === 'waiting') {
          await deleteDoc(ref);
        } else if (!isHost && room.status === 'waiting') {
          await updateDoc(ref, {
            guestUid: null,
            guestName: null,
            guestProgress: emptyProgress(),
            updatedAt: serverTimestamp(),
          });
        } else if (myProgress) {
          await writeMyProgress({ ...myProgress, finished: true, left: true });
        }
      }
    } catch {
      // ออกจากห้องฝั่งหน้าจอเสมอ แม้เขียนสถานะไม่สำเร็จ
    }
    setRoomCode(null);
    setRoom(null);
    setActiveRound(0);
    onExit();
  };

  const copyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const bothFinished = Boolean(
    room && room.hostProgress.finished && room.guestProgress.finished
  );
  const showResult = Boolean(room && (room.status === 'finished' || bothFinished));

  const result = useMemo(() => {
    if (!room || !myProgress || !opponentProgress) return null;
    if (myProgress.left && opponentProgress.left) return 'draw' as const;
    if (opponentProgress.left) return 'win' as const;
    if (myProgress.left) return 'lose' as const;
    if (myProgress.score > opponentProgress.score) return 'win' as const;
    if (myProgress.score < opponentProgress.score) return 'lose' as const;
    return 'draw' as const;
  }, [room, myProgress, opponentProgress]);

  // จบแมตช์: บันทึกสถิติ + ภารกิจรายวัน ครั้งเดียวต่อห้อง/รอบ และเล่นเสียงผลแข่ง
  useEffect(() => {
    if (!showResult || !result || !room || !roomCode || !myProgress) return;
    const matchKey = `${roomCode}:${room.round}`;
    if (recordedMatchRef.current === matchKey) return;
    recordedMatchRef.current = matchKey;
    if (result === 'win') {
      playVictoryFanfare();
    } else if (result === 'lose') {
      playLoseSound();
    }
    const statsResult = result === 'lose' ? 'loss' : result;
    void recordPvpStats(statsResult, myProgress.score, myName).catch(() => undefined);
    void (async () => {
      try {
        await recordDailyProgress(userId, {
          matches: 1,
          correct: myProgress.correctCount,
        });
      } catch {
        // ภารกิจรายวันบันทึกไม่ได้ ไม่กระทบผลแข่ง
      }
    })();
  }, [showResult, result, room, roomCode, myProgress, myName, userId]);

  const toggleSound = () => {
    const next = !soundEnabled;
    setGameSoundEnabled(next);
    setSoundEnabled(next);
    if (next) playClickSound();
  };

  const useFiftyPowerup = () => {
    if (!room || revealed || usedFifty || powerups.fifty <= 0) return;
    const question = room.questions[localIndex];
    if (!question) return;
    if (!consumePowerup(userId, 'fifty')) {
      void refreshPowerups();
      return;
    }
    playClickSound();
    const wrong = question.choices
      .map((_, idx) => idx)
      .filter((idx) => idx !== question.correctIndex)
      .sort(() => Math.random() - 0.5)
      .slice(0, 2);
    setHiddenChoices(wrong);
    setUsedFifty(true);
    void refreshPowerups();
  };

  const useExtraTimePowerup = () => {
    if (!room || revealed || usedExtraTime || powerups.extraTime <= 0) return;
    if (!consumePowerup(userId, 'extraTime')) {
      void refreshPowerups();
      return;
    }
    playClickSound();
    setQuestionTimeLimit((prev) => prev + 10);
    setTimeLeft((prev) => prev + 10);
    setUsedExtraTime(true);
    void refreshPowerups();
  };

  const leaderboardPanel = (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2">
        <Medal className="h-5 w-5 text-amber-500" />
        <h3 className="font-bold text-slate-900">กระดานอันดับ PvP</h3>
        <span className="text-xs text-slate-400">แต้มรวมสูงสุด 20 อันดับแรก</span>
      </div>
      {leaderboardLoading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดอันดับ…
        </div>
      ) : leaderboard.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          ยังไม่มีข้อมูลอันดับ เล่นดวลจบแมตช์แรกเพื่อขึ้นกระดานได้เลย
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs text-slate-400">
                <th className="py-2 pr-2 font-semibold">อันดับ</th>
                <th className="py-2 pr-2 font-semibold">ผู้เล่น</th>
                <th className="py-2 pr-2 text-center font-semibold">ชนะ/แพ้/เสมอ</th>
                <th className="py-2 text-right font-semibold">แต้มรวม</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((entry, idx) => {
                const isMe = entry.uid === myUid;
                return (
                  <tr
                    key={entry.uid}
                    className={`border-b border-slate-50 ${
                      isMe ? 'bg-sky-50 font-bold text-sky-900' : 'text-slate-700'
                    }`}
                  >
                    <td className="py-2 pr-2 font-mono tabular-nums">{idx + 1}</td>
                    <td className="max-w-[180px] truncate py-2 pr-2">
                      {entry.displayName}
                      {isMe && <span className="ml-1 text-xs text-sky-600">(คุณ)</span>}
                    </td>
                    <td className="py-2 pr-2 text-center font-mono tabular-nums">
                      {entry.wins}/{entry.losses}/{entry.draws}
                    </td>
                    <td className="py-2 text-right font-mono font-bold tabular-nums">
                      {entry.points.toLocaleString('th-TH')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const shell = (children: React.ReactNode) => (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
              <Swords className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">PvP ดวลเรียลไทม์ 1v1</h2>
              <p className="text-xs text-slate-400">
                ตอบข้อสอบชุดเดียวกัน {QUESTION_COUNT} ข้อ ข้อละ {SECONDS_PER_QUESTION} วินาที
                ตอบถูกได้ {BASE_SCORE} แต้ม + โบนัสความเร็วสูงสุด {MAX_SPEED_BONUS} แต้ม
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundEnabled ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม'}
              title={soundEnabled ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม'}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-2 py-2 text-slate-200 transition-colors hover:bg-slate-700"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void leaveRoom()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
          >
              <LogOut className="h-4 w-4" /> ออกจากโหมด PvP
            </button>
          </div>
        </div>
      </div>
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}
      {children}
    </div>
  );

  if (!authUser) {
    return shell(
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <Users className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-3 font-semibold text-slate-800">โหมด PvP ต้องเข้าสู่ระบบก่อน</p>
        <p className="mt-1 text-sm text-slate-500">
          กรุณาเข้าสู่ระบบด้วยบัญชีนักเรียน แล้วกลับมาเล่นดวลกับเพื่อนได้เลย
        </p>
      </div>
    );
  }

  // หน้ารอสร้าง / เข้าร่วมห้อง
  if (!roomCode || !room) {
    return shell(
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-bold text-slate-900">สร้างห้องดวล</h3>
          <p className="mt-1 text-sm text-slate-500">
            เลือกวิชาที่จะดวล สร้างห้องแล้วส่งรหัส 6 หลักให้เพื่อนกรอกเข้าร่วม คุณเป็นคนกดเริ่มเกม
          </p>
          <div className="mt-3 flex flex-1 flex-wrap content-start gap-1.5">
            {PVP_SUBJECTS.map((subject) => (
              <button
                key={subject.key}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSelectedSubject(subject.key);
                }}
                className={`min-h-[36px] rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                  selectedSubject === subject.key
                    ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-[#0F4C81] hover:text-[#0F4C81]'
                }`}
              >
                {subject.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void createRoom()}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0d406c] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
            สร้างห้องใหม่
          </button>
        </div>
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-bold text-slate-900">เข้าร่วมห้องเพื่อน</h3>
          <p className="mt-1 text-sm text-slate-500">กรอกรหัสห้อง 6 หลักที่เพื่อนส่งมา</p>
          <input
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            placeholder="เช่น 123456"
            className="mt-3 min-h-[44px] rounded-xl border border-slate-300 px-4 py-2.5 text-center font-mono text-lg font-bold tracking-[0.3em] text-slate-900 outline-none focus:border-[#0F4C81]"
          />
          <button
            type="button"
            disabled={busy || joinInput.length !== 6}
            onClick={() => void joinRoom()}
            className="mt-3 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
            เข้าร่วมห้อง
          </button>
          </div>
        </div>
        {leaderboardPanel}
      </div>
    );
  }

  const playerCard = (
    name: string | null,
    progress: PvpProgress,
    isMe: boolean,
    waiting: boolean
  ) => (
    <div
      className={`flex-1 rounded-2xl border p-4 ${
        isMe ? 'border-sky-300 bg-sky-50' : 'border-rose-200 bg-rose-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-bold text-slate-900">
          {waiting ? 'รอผู้เล่น…' : name || 'ผู้เล่น'}
          {isMe && <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>}
        </span>
        <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
          {progress.score} แต้ม
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
        <div
          className={`h-full rounded-full transition-all ${isMe ? 'bg-sky-500' : 'bg-rose-500'}`}
          style={{
            width: `${Math.min(100, (progress.currentIndex / QUESTION_COUNT) * 100)}%`,
          }}
        />
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {waiting
          ? 'ยังไม่มีผู้เล่นเข้าร่วม'
          : progress.left
            ? 'ออกจากห้องแล้ว'
            : progress.finished
              ? `จบแล้ว · ตอบถูก ${progress.correctCount}/${QUESTION_COUNT} ข้อ`
              : `กำลังตอบข้อ ${Math.min(progress.currentIndex + 1, QUESTION_COUNT)}/${QUESTION_COUNT} · ถูก ${progress.correctCount} ข้อ`}
      </p>
    </div>
  );

  const scoreboard = (
    <div className="flex flex-col gap-3 sm:flex-row">
      {playerCard(myName, myProgress ?? emptyProgress(), true, false)}
      <div className="flex items-center justify-center font-black text-slate-400">VS</div>
      {playerCard(
        opponentName,
        opponentProgress ?? emptyProgress(),
        false,
        !room.guestUid && !isHost ? false : !opponentName
      )}
    </div>
  );

  // ห้องรอ (lobby)
  if (room.status === 'waiting') {
    return shell(
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-sm font-medium text-slate-500">รหัสห้องของคุณ</p>
          <div className="mt-1 flex items-center justify-center gap-3">
            <span className="font-mono text-5xl font-black tracking-[0.2em] text-[#0F4C81]">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => void copyCode()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? 'คัดลอกแล้ว' : 'คัดลอกรหัส'}
            </button>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            ส่งรหัสนี้ให้เพื่อน แล้วให้เพื่อนเข้า Game Arena &gt; PvP &gt; เข้าร่วมห้อง
          </p>
          <p className="mt-3">
            <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-700">
              วิชา: {pvpSubjectLabel(room.subject)}
            </span>
            <span className="ml-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
              {room.source === 'local' ? 'คำถามชุดสำรองในเครื่อง' : 'คำถามจากคลังข้อสอบหลัก'}
            </span>
          </p>
        </div>
        {scoreboard}
        {isHost ? (
          <button
            type="button"
            disabled={busy || !room.guestUid}
            onClick={() => void startMatch(false)}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {room.guestUid ? 'เริ่มดวลเลย!' : 'รอเพื่อนเข้าร่วมห้องก่อน…'}
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" />
            เข้าห้องสำเร็จ รอเจ้าของห้องกดเริ่มเกม…
          </div>
        )}
      </div>
    );
  }

  // ผลการแข่งขัน
  if (showResult) {
    return shell(
      <div className="space-y-4">
        <div
          className={`rounded-2xl border border-slate-200 bg-white p-6 text-center ${
            result === 'win' ? 'game-confetti game-pop' : result === 'lose' ? 'game-shake' : ''
          }`}
        >
          {result === 'win' ? (
            <>
              <Crown className="mx-auto h-14 w-14 text-amber-500" />
              <h3 className="mt-2 text-2xl font-black text-slate-900">ชนะแล้ว! 🎉</h3>
              <p className="mt-1 text-sm text-slate-500">
                {opponentProgress?.left
                  ? 'คู่แข่งออกจากห้อง คุณจึงชนะบาย'
                  : `คุณทำได้ ${myProgress?.score} แต้ม ชนะ ${opponentName ?? 'คู่แข่ง'} ${opponentProgress?.score} แต้ม`}
              </p>
            </>
          ) : result === 'lose' ? (
            <>
              <Frown className="mx-auto h-14 w-14 text-slate-400" />
              <h3 className="mt-2 text-2xl font-black text-slate-900">แพ้รอบนี้ ไม่เป็นไร!</h3>
              <p className="mt-1 text-sm text-slate-500">
                {myProgress?.score} ต่อ {opponentProgress?.score} แต้ม ลองแข่งซ้ำแก้มือได้เลย
              </p>
            </>
          ) : (
            <>
              <Handshake className="mx-auto h-14 w-14 text-sky-500" />
              <h3 className="mt-2 text-2xl font-black text-slate-900">เสมอกัน!</h3>
              <p className="mt-1 text-sm text-slate-500">
                ทั้งคู่ทำได้ {myProgress?.score} แต้มเท่ากัน
              </p>
            </>
          )}
        </div>
        {scoreboard}
        {isHost ? (
          <button
            type="button"
            disabled={busy || Boolean(opponentProgress?.left)}
            onClick={() => void startMatch(true)}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <RotateCcw className="h-5 w-5" />
            )}
            {opponentProgress?.left ? 'คู่แข่งออกจากห้องแล้ว แข่งซ้ำไม่ได้' : 'แข่งซ้ำ (คำถามชุดใหม่)'}
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600">
            <Trophy className="h-4 w-4 text-amber-500" />
            รอเจ้าของห้องกดแข่งซ้ำ หรือกดออกจากโหมด PvP ได้เลย
          </div>
        )}
      </div>
    );
  }

  // กำลังแข่ง
  const question = room.questions[localIndex];
  const iFinished = localIndex >= QUESTION_COUNT;
  return shell(
    <div className="space-y-4">
      {scoreboard}
      {opponentProgress?.left && !iFinished && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          คู่แข่งออกจากห้องแล้ว ตอบให้จบเพื่อรับชัยชนะ หรือกดออกจากโหมด PvP ได้เลย
        </div>
      )}
      {iFinished ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-8 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin" />
          คุณตอบครบ {QUESTION_COUNT} ข้อแล้ว ({localScore} แต้ม) รอคู่แข่งตอบให้จบ…
        </div>
      ) : question ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              ข้อ {localIndex + 1}/{QUESTION_COUNT} ·{' '}
              {question.subjectLabel ?? pvpSubjectLabel(question.subject)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-sm font-bold tabular-nums ${
                timeLeft <= 5 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Clock className="h-4 w-4" /> {timeLeft} วิ
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                timeLeft <= 5 ? 'bg-rose-500' : 'bg-[#0F4C81]'
              }`}
              style={{ width: `${Math.min(100, (timeLeft / questionTimeLimit) * 100)}%` }}
            />
          </div>
          <p className="mt-4 text-lg font-bold leading-relaxed text-slate-900">
            {question.question}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(revealed) || usedFifty || powerups.fifty <= 0}
              onClick={useFiftyPowerup}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-700 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Zap className="h-4 w-4" /> 50:50 ตัดตัวเลือกผิด 2 ข้อ (เหลือ {powerups.fifty})
            </button>
            <button
              type="button"
              disabled={Boolean(revealed) || usedExtraTime || powerups.extraTime <= 0}
              onClick={useExtraTimePowerup}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Clock className="h-4 w-4" /> +10 วินาที (เหลือ {powerups.extraTime})
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {question.choices.map((choice, idx) => {
              const isCorrectChoice = idx === question.correctIndex;
              const isSelected = revealed?.selected === idx;
              const isHidden = hiddenChoices.includes(idx) && !revealed;
              const stateClass = revealed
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
                  disabled={Boolean(revealed) || isHidden}
                  onClick={() => answerQuestion(idx)}
                  className={`flex min-h-[52px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors ${stateClass} ${
                    isHidden ? 'invisible pointer-events-none' : ''
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">
                    {CHOICE_LABELS[idx]}
                  </span>
                  {choice}
                </button>
              );
            })}
          </div>
          {revealed && (
            <p
              className={`mt-4 text-center text-sm font-bold ${
                revealed.gained > 0 ? 'game-pop text-emerald-600' : 'game-shake text-rose-600'
              }`}
            >
              {revealed.selected === null
                ? 'หมดเวลา! ข้อนี้ไม่ได้แต้ม'
                : revealed.gained > 0
                  ? `ถูกต้อง! +${revealed.gained} แต้ม`
                  : 'ยังไม่ถูก ข้อนี้ไม่ได้แต้ม'}
            </p>
          )}
          {revealed && question.explanation && (
            <p className="mt-2 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600">
              <span className="font-bold text-slate-800">เฉลย: </span>
              {question.explanation}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
};
