import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Clock,
  Copy,
  Check,
  Crown,
  Frown,
  Handshake,
  Loader2,
  LogOut,
  Medal,
  Play,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { firestoreDb, firebaseAuth } from '../../lib/firebaseClient';
import { CHOICE_LABELS } from '../../types/exam';
import { fetchPvpQuestions, PVP_SUBJECTS, type PvpQuestion, type PvpSubject } from '../../lib/pvpQuestions';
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
 * Tournament / Team 2v2 (เรียลไทม์ ห้องรหัส 6 หลัก)
 *
 * - tournament: ห้องใน `pvp_tournaments` ผู้เล่นสูงสุด 30 คน แข่งเดี่ยวจัดอันดับ
 * - team2v2:    ห้องใน `pvp_teams` ผู้เล่น 4 คน ทีม A/B ทีมละ 2 คน รวมคะแนนทีม
 *
 * คำถาม 10 ข้อถูก snapshot ฝังในเอกสารห้อง ทุกคนตอบชุดเดียวกันแต่เดินเกมตามจังหวะตัวเอง
 * ผู้เล่นแต่ละคนเขียนเฉพาะเอกสารของตัวเองใน subcollection `players/{uid}`
 * คะแนน/อันดับของทุกคนเห็นสดผ่าน onSnapshot (โหมด casual เฉลยฝังในห้องเช่นเดียวกับ PvP 1v1)
 */

const QUESTION_COUNT = 10;
const SECONDS_PER_QUESTION = 20;
const BASE_SCORE = 100;
const MAX_SPEED_BONUS = 50;
const EXTRA_TIME_SECONDS = 10;

type RoomStatus = 'waiting' | 'playing' | 'finished';
type TeamKey = 'A' | 'B';

interface RoomDoc {
  code: string;
  hostUid: string;
  hostName: string;
  subject: string;
  status: RoomStatus;
  questions: PvpQuestion[];
  questionSource?: 'server' | 'local';
  round: number;
  createdAt?: unknown;
  startedAt?: unknown;
  updatedAt?: unknown;
}

interface PlayerDoc {
  uid: string;
  name: string;
  team?: TeamKey;
  score: number;
  currentIndex: number;
  correctCount: number;
  finished: boolean;
  left: boolean;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

function randomRoomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** แปลง joinedAt (Firestore Timestamp / ตัวเลข / pending=null) เป็นมิลลิวินาทีเพื่อเรียงลำดับ */
function joinedMillis(player: PlayerDoc): number {
  const value = player.joinedAt as { toMillis?: () => number } | number | null | undefined;
  if (typeof value === 'number') return value;
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return Number.MAX_SAFE_INTEGER;
}

function subjectLabel(key: string | undefined): string {
  if (!key) return '';
  return PVP_SUBJECTS.find((s) => s.key === key)?.label ?? key;
}

export function TournamentMode({
  studentName,
  mode,
  onExit,
}: {
  studentName: string;
  mode: 'tournament' | 'team2v2';
  onExit: () => void;
}) {
  const isTeam = mode === 'team2v2';
  const collectionName = isTeam ? 'pvp_teams' : 'pvp_tournaments';
  const maxPlayers = isTeam ? 4 : 30;

  const [authUser, setAuthUser] = useState<User | null>(firebaseAuth.currentUser);
  const [authLoading, setAuthLoading] = useState(!firebaseAuth.currentUser);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomDoc | null>(null);
  const [players, setPlayers] = useState<PlayerDoc[]>([]);
  const [joinInput, setJoinInput] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<PvpSubject>(PVP_SUBJECTS[0]?.key ?? 'all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());
  const [powerups, setPowerups] = useState<{ fifty: number; extraTime: number }>({
    fifty: 0,
    extraTime: 0,
  });

  // สถานะการเล่นของตัวเอง (local) — เขียนลงเอกสารผู้เล่นของตัวเองทุกข้อที่ตอบ
  const [localIndex, setLocalIndex] = useState(0);
  const [localScore, setLocalScore] = useState(0);
  const [localCorrect, setLocalCorrect] = useState(0);
  const [timeLeft, setTimeLeft] = useState(SECONDS_PER_QUESTION);
  const [revealed, setRevealed] = useState<{ selected: number | null; gained: number } | null>(
    null
  );
  const [hiddenChoices, setHiddenChoices] = useState<number[]>([]);
  const advanceTimerRef = useRef<number | null>(null);
  const questionStartRef = useRef<number>(Date.now());
  const questionDurationRef = useRef<number>(SECONDS_PER_QUESTION);
  const initializedRoomRef = useRef<string | null>(null);
  const recordedRef = useRef(false);
  const resultSoundRef = useRef(false);
  const finishWriteRef = useRef(false);

  useEffect(
    () =>
      onAuthStateChanged(firebaseAuth, (u) => {
        setAuthUser(u);
        setAuthLoading(false);
      }),
    []
  );

  const myUid = authUser?.uid ?? null;
  const myName =
    studentName?.trim() ||
    authUser?.displayName ||
    authUser?.email?.split('@')[0] ||
    'ผู้เล่น';
  const isHost = Boolean(room && myUid && room.hostUid === myUid);
  const me = useMemo(
    () => (myUid ? players.find((p) => p.uid === myUid) ?? null : null),
    [players, myUid]
  );
  const activePlayers = useMemo(() => players.filter((p) => !p.left), [players]);
  const rankedPlayers = useMemo(
    () =>
      [...players].sort(
        (a, b) =>
          b.score - a.score ||
          b.correctCount - a.correctCount ||
          b.currentIndex - a.currentIndex ||
          joinedMillis(a) - joinedMillis(b) ||
          a.uid.localeCompare(b.uid)
      ),
    [players]
  );
  const teamTotals = useMemo(() => {
    const totals: Record<TeamKey, number> = { A: 0, B: 0 };
    for (const p of players) {
      if (p.team === 'A' || p.team === 'B') totals[p.team] += p.score;
    }
    return totals;
  }, [players]);
  const allDone = Boolean(
    room &&
      room.status !== 'waiting' &&
      players.length > 0 &&
      players.every((p) => p.finished || p.left)
  );
  const showResult = Boolean(room && (room.status === 'finished' || allDone));

  // โหลดจำนวนไอเทมช่วยเหลือของตัวเอง
  useEffect(() => {
    if (!myUid) return;
    let cancelled = false;
    void Promise.resolve(loadShopState(myUid))
      .then((state) => {
        if (!cancelled && state?.powerups) {
          setPowerups({
            fifty: state.powerups.fifty ?? 0,
            extraTime: state.powerups.extraTime ?? 0,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [myUid]);

  // ฟังเอกสารห้อง + รายชื่อผู้เล่นแบบเรียลไทม์
  useEffect(() => {
    if (!roomCode) return;
    const unsubRoom = onSnapshot(
      doc(firestoreDb, collectionName, roomCode),
      (snap) => {
        if (!snap.exists()) {
          setRoomCode(null);
          setRoom(null);
          setPlayers([]);
          setError('ห้องนี้ถูกปิดแล้ว (เจ้าของห้องออกจากห้อง)');
          return;
        }
        setRoom(snap.data() as RoomDoc);
      },
      () => setError('เชื่อมต่อห้องไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่')
    );
    const unsubPlayers = onSnapshot(
      collection(firestoreDb, collectionName, roomCode, 'players'),
      (snap) => setPlayers(snap.docs.map((d) => d.data() as PlayerDoc)),
      () => setError('โหลดรายชื่อผู้เล่นไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่')
    );
    return () => {
      unsubRoom();
      unsubPlayers();
    };
  }, [roomCode, collectionName]);

  // เริ่มเล่นครั้งแรก (หรือกลับเข้าห้องกลางเกม) ให้ตั้งสถานะ local จากเอกสารผู้เล่นของตัวเอง
  useEffect(() => {
    if (!room || !roomCode || room.status === 'waiting' || !me) return;
    const key = `${collectionName}/${roomCode}/${room.round}`;
    if (initializedRoomRef.current === key) return;
    initializedRoomRef.current = key;
    setLocalIndex(Math.min(me.currentIndex, QUESTION_COUNT));
    setLocalScore(me.score);
    setLocalCorrect(me.correctCount);
    setRevealed(null);
    setHiddenChoices([]);
    setTimeLeft(SECONDS_PER_QUESTION);
    questionDurationRef.current = SECONDS_PER_QUESTION;
    questionStartRef.current = Date.now();
    // ถ้าเคยตอบจบไปแล้ว ถือว่าบันทึกความคืบหน้ารายวันไปแล้ว ไม่บันทึกซ้ำ
    if (me.finished) recordedRef.current = true;
  }, [room, roomCode, me, collectionName]);

  const writeMyProgress = useCallback(
    async (progress: {
      score: number;
      currentIndex: number;
      correctCount: number;
      finished: boolean;
    }) => {
      if (!roomCode || !myUid) return;
      try {
        await updateDoc(doc(firestoreDb, collectionName, roomCode, 'players', myUid), {
          ...progress,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // เขียนไม่สำเร็จ (เน็ตหลุดชั่วคราว) — ข้อถัดไปจะเขียนทับด้วยค่าล่าสุด
      }
    },
    [roomCode, myUid, collectionName]
  );

  const advanceQuestion = useCallback(
    (nextIndex: number, score: number, correct: number) => {
      const finished = nextIndex >= QUESTION_COUNT;
      setLocalIndex(nextIndex);
      setRevealed(null);
      setHiddenChoices([]);
      setTimeLeft(SECONDS_PER_QUESTION);
      questionDurationRef.current = SECONDS_PER_QUESTION;
      questionStartRef.current = Date.now();
      void writeMyProgress({
        score,
        currentIndex: Math.min(nextIndex, QUESTION_COUNT),
        correctCount: correct,
        finished,
      });
      if (finished && myUid && !recordedRef.current) {
        recordedRef.current = true;
        void Promise.resolve(
          recordDailyProgress(myUid, { matches: 1, correct })
        ).catch(() => undefined);
      }
    },
    [writeMyProgress, myUid]
  );

  const answerQuestion = useCallback(
    (selected: number | null) => {
      if (!room || room.status !== 'playing' || revealed) return;
      const question = room.questions[localIndex];
      if (!question) return;
      const isCorrect = selected !== null && selected === question.correctIndex;
      const elapsedSec = (Date.now() - questionStartRef.current) / 1000;
      // โบนัสความเร็วคิดจากกรอบเวลาเดิม 20 วินาทีเสมอ ไอเทม +10 วิ ไม่เพิ่มโบนัส
      const speedBonus = isCorrect
        ? Math.round(
            MAX_SPEED_BONUS *
              Math.max(0, (SECONDS_PER_QUESTION - elapsedSec) / SECONDS_PER_QUESTION)
          )
        : 0;
      const gained = isCorrect ? BASE_SCORE + speedBonus : 0;
      const nextScore = localScore + gained;
      const nextCorrect = localCorrect + (isCorrect ? 1 : 0);
      setLocalScore(nextScore);
      setLocalCorrect(nextCorrect);
      setRevealed({ selected, gained });
      if (isCorrect) playCorrectChime();
      else playWrongBuzz();
      // อัปเดตคะแนนให้เพื่อนเห็นทันที แล้วค่อยเลื่อนข้อหลังโชว์เฉลย
      void writeMyProgress({
        score: nextScore,
        currentIndex: localIndex,
        correctCount: nextCorrect,
        finished: false,
      });
      advanceTimerRef.current = window.setTimeout(() => {
        advanceQuestion(localIndex + 1, nextScore, nextCorrect);
      }, 1200);
    },
    [room, revealed, localIndex, localScore, localCorrect, writeMyProgress, advanceQuestion]
  );

  // ตัวจับเวลาแต่ละข้อ หมดเวลา = ข้ามข้ออัตโนมัติ (เวลาเสริมจากไอเทมบวกใน questionDurationRef)
  useEffect(() => {
    if (!room || room.status !== 'playing' || revealed) return;
    if (localIndex >= QUESTION_COUNT) return;
    const timer = window.setInterval(() => {
      const left =
        questionDurationRef.current - (Date.now() - questionStartRef.current) / 1000;
      setTimeLeft(Math.max(0, Math.ceil(left)));
      if (left <= 0) {
        window.clearInterval(timer);
        answerQuestion(null);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [room, revealed, localIndex, answerQuestion]);

  useEffect(
    () => () => {
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    },
    []
  );

  // ทุกคนจบหรือออกแล้ว -> ผู้รับผิดชอบคนเดียวปิดสถานะห้องเป็น finished
  // (เจ้าของห้องก่อน ถ้าเจ้าของออกแล้วให้ผู้เล่นที่ยังอยู่และเข้าห้องเร็วที่สุดเป็นคนเขียน)
  useEffect(() => {
    if (!room || !roomCode || !myUid || room.status !== 'playing' || !allDone) return;
    if (finishWriteRef.current) return;
    const hostPlayer = players.find((p) => p.uid === room.hostUid);
    const remaining = players
      .filter((p) => !p.left)
      .sort((a, b) => joinedMillis(a) - joinedMillis(b) || a.uid.localeCompare(b.uid));
    const writerUid =
      hostPlayer && !hostPlayer.left ? room.hostUid : remaining[0]?.uid ?? null;
    if (writerUid !== myUid) return;
    finishWriteRef.current = true;
    updateDoc(doc(firestoreDb, collectionName, roomCode), {
      status: 'finished',
      updatedAt: serverTimestamp(),
    }).catch(() => {
      finishWriteRef.current = false;
    });
  }, [room, roomCode, myUid, allDone, players, collectionName]);

  // เสียงผลการแข่งขัน เล่นครั้งเดียวเมื่อเห็นผล
  useEffect(() => {
    if (!showResult || resultSoundRef.current || !me) return;
    resultSoundRef.current = true;
    if (isTeam) {
      const myTeam = me.team;
      if (!myTeam || teamTotals.A === teamTotals.B) playClickSound();
      else if (teamTotals[myTeam] > teamTotals[myTeam === 'A' ? 'B' : 'A'])
        playVictoryFanfare();
      else playLoseSound();
    } else if (rankedPlayers[0]?.uid === myUid) {
      playVictoryFanfare();
    } else {
      playLoseSound();
    }
  }, [showResult, me, isTeam, teamTotals, rankedPlayers, myUid]);

  const freshPlayerDoc = (team?: TeamKey): Record<string, unknown> => ({
    uid: myUid,
    name: myName,
    ...(isTeam ? { team: team ?? 'A' } : {}),
    score: 0,
    currentIndex: 0,
    correctCount: 0,
    finished: false,
    left: false,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const createRoom = async () => {
    if (!myUid) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      const subject: PvpSubject = isTeam ? PVP_SUBJECTS[0]?.key ?? 'all' : selectedSubject;
      const { questions, source } = await fetchPvpQuestions(subject, QUESTION_COUNT);
      if (!questions || questions.length < QUESTION_COUNT) {
        setError('โหลดคำถามไม่ครบ กรุณาลองสร้างห้องอีกครั้ง');
        return;
      }
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomRoomCode();
        const roomRef = doc(firestoreDb, collectionName, code);
        const playerRef = doc(firestoreDb, collectionName, code, 'players', myUid);
        try {
          // transaction กันรหัสชนกันแล้วเขียนทับห้องของคนอื่น
          await runTransaction(firestoreDb, async (tx) => {
            const existing = await tx.get(roomRef);
            if (existing.exists()) throw new Error('ROOM_CODE_TAKEN');
            tx.set(roomRef, {
              code,
              hostUid: myUid,
              hostName: myName,
              subject,
              status: 'waiting',
              questions: questions.slice(0, QUESTION_COUNT),
              questionSource: source,
              round: 1,
              createdAt: serverTimestamp(),
              startedAt: null,
              updatedAt: serverTimestamp(),
            });
            tx.set(playerRef, freshPlayerDoc('A'));
          });
        } catch (err) {
          if (err instanceof Error && err.message === 'ROOM_CODE_TAKEN') continue;
          throw err;
        }
        initializedRoomRef.current = null;
        recordedRef.current = false;
        resultSoundRef.current = false;
        finishWriteRef.current = false;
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
    const code = joinInput.trim();
    if (!/^\d{6}$/.test(code)) {
      setError('กรุณากรอกรหัสห้อง 6 หลักให้ถูกต้อง');
      return;
    }
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      const roomRef = doc(firestoreDb, collectionName, code);
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        setError('ไม่พบห้องรหัสนี้ กรุณาตรวจสอบรหัสอีกครั้ง');
        return;
      }
      const data = snap.data() as RoomDoc;
      const playersSnap = await getDocs(collection(firestoreDb, collectionName, code, 'players'));
      const existingPlayers = playersSnap.docs.map((d) => d.data() as PlayerDoc);
      const mine = existingPlayers.find((p) => p.uid === myUid);

      // เคยอยู่ในห้องนี้แล้วและยังไม่ออก -> กลับเข้าห้องเดิมได้เลย (รวมกลางเกม)
      if (mine && !mine.left) {
        initializedRoomRef.current = null;
        resultSoundRef.current = data.status === 'finished';
        finishWriteRef.current = false;
        setRoomCode(code);
        return;
      }
      if (data.status !== 'waiting') {
        setError(
          data.status === 'finished'
            ? 'ห้องนี้แข่งจบไปแล้ว ไม่สามารถเข้าร่วมได้'
            : 'ห้องนี้เริ่มแข่งไปแล้ว ไม่สามารถเข้าร่วมได้'
        );
        return;
      }
      const active = existingPlayers.filter((p) => !p.left && p.uid !== myUid);
      if (active.length >= maxPlayers) {
        setError(
          isTeam
            ? 'ห้องนี้เต็มแล้ว (ผู้เล่นครบ 4 คน)'
            : `ห้องนี้เต็มแล้ว (ผู้เล่นครบ ${maxPlayers} คน)`
        );
        return;
      }
      let team: TeamKey | undefined;
      if (isTeam) {
        const countA = active.filter((p) => p.team === 'A').length;
        const countB = active.filter((p) => p.team === 'B').length;
        if (countA >= 2 && countB >= 2) {
          setError('ห้องนี้เต็มแล้ว (ทั้งสองทีมครบทีมละ 2 คน)');
          return;
        }
        team = countA <= countB ? 'A' : 'B';
      }
      await setDoc(
        doc(firestoreDb, collectionName, code, 'players', myUid),
        freshPlayerDoc(team)
      );
      initializedRoomRef.current = null;
      recordedRef.current = false;
      resultSoundRef.current = false;
      finishWriteRef.current = false;
      setRoomCode(code);
    } catch {
      setError('เข้าร่วมห้องไม่สำเร็จ ห้องอาจเต็มหรือถูกปิดไปแล้ว');
    } finally {
      setBusy(false);
    }
  };

  const canStart = isTeam
    ? activePlayers.length === 4 &&
      activePlayers.filter((p) => p.team === 'A').length === 2 &&
      activePlayers.filter((p) => p.team === 'B').length === 2
    : activePlayers.length >= 2;

  const startMatch = async () => {
    if (!roomCode || !room || !isHost || !canStart) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      await updateDoc(doc(firestoreDb, collectionName, roomCode), {
        status: 'playing',
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      setError('เริ่มเกมไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    const code = roomCode;
    const currentRoom = room;
    const wasHost = isHost;
    // เคลียร์สถานะฝั่งหน้าจอก่อน กันข้อความ "ห้องถูกปิด" โผล่ใส่ตัวเองตอนเจ้าของลบห้อง
    setRoomCode(null);
    setRoom(null);
    setPlayers([]);
    try {
      if (code && currentRoom && myUid) {
        const roomRef = doc(firestoreDb, collectionName, code);
        const myPlayerRef = doc(firestoreDb, collectionName, code, 'players', myUid);
        if (wasHost && currentRoom.status === 'waiting') {
          await deleteDoc(myPlayerRef).catch(() => undefined);
          await deleteDoc(roomRef);
        } else if (currentRoom.status === 'waiting') {
          await deleteDoc(myPlayerRef);
        } else if (currentRoom.status === 'playing') {
          await updateDoc(myPlayerRef, {
            finished: true,
            left: true,
            updatedAt: serverTimestamp(),
          });
        }
        // แข่งจบแล้ว ออกได้เลยโดยไม่แตะอันดับที่สรุปไว้
      }
    } catch {
      // ออกจากห้องฝั่งหน้าจอเสมอ แม้เขียนสถานะไม่สำเร็จ
    }
    onExit();
  };

  const copyCode = async () => {
    if (!roomCode) return;
    playClickSound();
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
    if (next) playClickSound();
  };

  const useFifty = async () => {
    if (!myUid || !room || revealed || hiddenChoices.length > 0 || powerups.fifty <= 0) return;
    const question = room.questions[localIndex];
    if (!question) return;
    const ok = await Promise.resolve(consumePowerup(myUid, 'fifty')).catch(() => false);
    if (!ok) {
      setError('ใช้ไอเทม 50:50 ไม่สำเร็จ ไอเทมอาจหมดแล้ว');
      return;
    }
    playClickSound();
    setPowerups((prev) => ({ ...prev, fifty: Math.max(0, prev.fifty - 1) }));
    const wrongIndexes = question.choices
      .map((_, idx) => idx)
      .filter((idx) => idx !== question.correctIndex);
    setHiddenChoices(shuffle(wrongIndexes).slice(0, 2));
  };

  const useExtraTime = async () => {
    if (!myUid || !room || revealed || powerups.extraTime <= 0) return;
    if (localIndex >= QUESTION_COUNT) return;
    const ok = await Promise.resolve(consumePowerup(myUid, 'extraTime')).catch(() => false);
    if (!ok) {
      setError('ใช้ไอเทม +10 วินาทีไม่สำเร็จ ไอเทมอาจหมดแล้ว');
      return;
    }
    playClickSound();
    setPowerups((prev) => ({ ...prev, extraTime: Math.max(0, prev.extraTime - 1) }));
    questionDurationRef.current += EXTRA_TIME_SECONDS;
    setTimeLeft((prev) => prev + EXTRA_TIME_SECONDS);
  };

  const shell = (children: React.ReactNode) => (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                isTeam ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {isTeam ? <Users className="h-6 w-6" /> : <Trophy className="h-6 w-6" />}
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">
                {isTeam ? 'ทีมดวล 2v2' : 'ทัวร์นาเมนต์ห้องเรียน'}
              </h2>
              <p className="text-xs text-slate-400">
                {isTeam
                  ? 'ทีมละ 2 คน รวมคะแนนทีม'
                  : `แข่งเดี่ยวสูงสุด ${maxPlayers} คน จัดอันดับสด`}{' '}
                · คำถามชุดเดียวกัน {QUESTION_COUNT} ข้อ ข้อละ {SECONDS_PER_QUESTION} วินาที
                ตอบถูกได้ {BASE_SCORE} แต้ม + โบนัสความเร็วสูงสุด {MAX_SPEED_BONUS} แต้ม
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? 'ปิดเสียงเกม' : 'เปิดเสียงเกม'}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {soundOn ? 'เสียงเปิด' : 'เสียงปิด'}
            </button>
            <button
              type="button"
              onClick={() => void leaveRoom()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              <LogOut className="h-4 w-4" /> ออกจากโหมดนี้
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

  if (authLoading) {
    return shell(
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-10 text-sm font-medium text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" /> กำลังตรวจสอบการเข้าสู่ระบบ…
      </div>
    );
  }

  if (!authUser) {
    return shell(
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <Users className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-3 font-semibold text-slate-800">
          โหมด{isTeam ? 'ทีมดวล 2v2' : 'ทัวร์นาเมนต์'}ต้องเข้าสู่ระบบก่อน
        </p>
        <p className="mt-1 text-sm text-slate-500">
          กรุณาเข้าสู่ระบบด้วยบัญชีนักเรียน แล้วกลับมาแข่งกับเพื่อนได้เลย
        </p>
      </div>
    );
  }

  // หน้ารอสร้าง / เข้าร่วมห้อง
  if (!roomCode || !room) {
    return shell(
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-bold text-slate-900">
            {isTeam ? 'สร้างห้องทีม 2v2' : 'สร้างห้องทัวร์นาเมนต์'}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {isTeam
              ? 'คุณอยู่ทีม A เพื่อนอีก 3 คนกรอกรหัสเข้าร่วม ระบบจัดทีมให้อัตโนมัติ ทีมละ 2 คน'
              : `สร้างห้องแล้วส่งรหัส 6 หลักให้เพื่อนทั้งห้องกรอกเข้าร่วม (สูงสุด ${maxPlayers} คน) คุณเป็นคนกดเริ่มเกม`}
          </p>
          {!isTeam && PVP_SUBJECTS.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-semibold text-slate-500">เลือกวิชาของคำถาม</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {PVP_SUBJECTS.map((subject) => (
                  <button
                    key={subject.key}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setSelectedSubject(subject.key);
                    }}
                    className={`min-h-[40px] rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${
                      selectedSubject === subject.key
                        ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F4C81] hover:bg-sky-50'
                    }`}
                  >
                    {subject.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void createRoom()}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0d406c] disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isTeam ? (
              <Users className="h-4 w-4" />
            ) : (
              <Trophy className="h-4 w-4" />
            )}
            สร้างห้องใหม่
          </button>
        </div>
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-bold text-slate-900">เข้าร่วมห้องเพื่อน</h3>
          <p className="mt-1 text-sm text-slate-500">กรอกรหัสห้อง 6 หลักที่เพื่อนส่งมา</p>
          <input
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && joinInput.length === 6 && !busy) void joinRoom();
            }}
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
    );
  }

  const playerStatusText = (player: PlayerDoc): string => {
    if (player.left) return 'ออกจากห้องแล้ว';
    if (player.finished) return `จบแล้ว · ถูก ${player.correctCount}/${QUESTION_COUNT} ข้อ`;
    if (room.status === 'waiting') return 'พร้อมแข่ง';
    return `ข้อ ${Math.min(player.currentIndex + 1, QUESTION_COUNT)}/${QUESTION_COUNT} · ถูก ${player.correctCount} ข้อ`;
  };

  const leaderboard = (
    <aside className="rounded-2xl border border-slate-200 bg-white p-4">
      {isTeam ? (
        <>
          <h3 className="flex items-center gap-2 font-bold text-slate-900">
            <Users className="h-4 w-4 text-[#0F4C81]" /> คะแนนทีมสด
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(['A', 'B'] as TeamKey[]).map((team) => (
              <div
                key={team}
                className={`rounded-xl border p-3 text-center ${
                  team === 'A'
                    ? 'border-sky-300 bg-sky-50'
                    : 'border-rose-200 bg-rose-50'
                } ${me?.team === team ? 'ring-2 ring-[#0F4C81]/40' : ''}`}
              >
                <p
                  className={`text-xs font-bold ${
                    team === 'A' ? 'text-sky-700' : 'text-rose-700'
                  }`}
                >
                  ทีม {team}
                  {me?.team === team ? ' (ทีมคุณ)' : ''}
                </p>
                <p className="font-mono text-2xl font-black tabular-nums text-slate-900">
                  {teamTotals[team]}
                </p>
                <p className="text-[11px] text-slate-500">แต้มรวม</p>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-3">
            {(['A', 'B'] as TeamKey[]).map((team) => (
              <div key={team}>
                <p
                  className={`text-xs font-bold ${
                    team === 'A' ? 'text-sky-700' : 'text-rose-700'
                  }`}
                >
                  สมาชิกทีม {team}
                </p>
                <ul className="mt-1 space-y-1">
                  {players
                    .filter((p) => p.team === team)
                    .sort((a, b) => b.score - a.score)
                    .map((player) => (
                      <li
                        key={player.uid}
                        className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm ${
                          player.uid === myUid ? 'bg-sky-50 font-bold' : 'bg-slate-50'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-slate-800">
                            {player.name}
                            {player.uid === myUid && (
                              <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>
                            )}
                          </span>
                          <span className="block text-[11px] font-normal text-slate-500">
                            {playerStatusText(player)}
                          </span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-slate-900">
                          {player.score}
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <h3 className="flex items-center gap-2 font-bold text-slate-900">
            <Trophy className="h-4 w-4 text-amber-500" /> อันดับสด
            <span className="text-xs font-medium text-slate-500">
              ({activePlayers.length}/{maxPlayers} คน)
            </span>
          </h3>
          <ol className="mt-3 space-y-1">
            {rankedPlayers.map((player, idx) => (
              <li
                key={player.uid}
                className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm ${
                  player.uid === myUid
                    ? 'bg-sky-50 font-bold ring-1 ring-sky-200'
                    : idx === 0 && room.status !== 'waiting'
                      ? 'bg-amber-50'
                      : 'bg-slate-50'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white font-mono text-xs font-black text-slate-700">
                    {idx + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-slate-800">
                      {player.name}
                      {player.uid === room.hostUid && (
                        <Crown className="ml-1 inline h-3.5 w-3.5 text-amber-500" />
                      )}
                      {player.uid === myUid && (
                        <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>
                      )}
                    </span>
                    <span className="block text-[11px] font-normal text-slate-500">
                      {playerStatusText(player)}
                    </span>
                  </span>
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {player.score}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );

  // ห้องรอ (lobby)
  if (room.status === 'waiting') {
    const teamColumn = (team: TeamKey) => {
      const members = activePlayers.filter((p) => p.team === team);
      return (
        <div
          className={`rounded-2xl border p-4 ${
            team === 'A' ? 'border-sky-300 bg-sky-50' : 'border-rose-200 bg-rose-50'
          }`}
        >
          <h3
            className={`font-bold ${team === 'A' ? 'text-sky-800' : 'text-rose-800'}`}
          >
            ทีม {team} ({members.length}/2)
            {me?.team === team && <span className="ml-1 text-xs">(ทีมคุณ)</span>}
          </h3>
          <ul className="mt-2 space-y-1.5">
            {members.map((player) => (
              <li
                key={player.uid}
                className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-800"
              >
                <span className="truncate">{player.name}</span>
                {player.uid === room.hostUid && (
                  <Crown className="h-4 w-4 shrink-0 text-amber-500" />
                )}
                {player.uid === myUid && (
                  <span className="text-xs font-semibold text-sky-700">(คุณ)</span>
                )}
              </li>
            ))}
            {Array.from({ length: Math.max(0, 2 - members.length) }).map((_, i) => (
              <li
                key={`empty-${i}`}
                className="rounded-lg border border-dashed border-slate-300 bg-white/60 px-3 py-2 text-sm text-slate-400"
              >
                รอผู้เล่น…
              </li>
            ))}
          </ul>
        </div>
      );
    };

    return shell(
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-sm font-medium text-slate-500">
            รหัสห้องของคุณ
            {room.subject && (
              <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                วิชา{subjectLabel(room.subject)}
              </span>
            )}
          </p>
          <div className="mt-1 flex items-center justify-center gap-3">
            <span className="font-mono text-5xl font-black tracking-[0.2em] text-[#0F4C81]">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => void copyCode()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copied ? 'คัดลอกแล้ว' : 'คัดลอกรหัส'}
            </button>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            ส่งรหัสนี้ให้เพื่อน แล้วให้เพื่อนเข้า Game Arena &gt;{' '}
            {isTeam ? 'ทีมดวล 2v2' : 'ทัวร์นาเมนต์'} &gt; เข้าร่วมห้อง
          </p>
        </div>

        {isTeam ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {teamColumn('A')}
            <div className="relative">
              <div className="absolute -left-1 top-1/2 z-10 hidden -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-900 px-2 py-1 text-xs font-black text-white sm:block">
                VS
              </div>
              {teamColumn('B')}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="flex items-center gap-2 font-bold text-slate-900">
              <Users className="h-4 w-4 text-[#0F4C81]" /> ผู้เล่นในห้อง (
              {activePlayers.length}/{maxPlayers} คน)
            </h3>
            <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {[...activePlayers]
                .sort(
                  (a, b) =>
                    joinedMillis(a) - joinedMillis(b) || a.uid.localeCompare(b.uid)
                )
                .map((player) => (
                  <li
                    key={player.uid}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 ${
                      player.uid === myUid ? 'bg-sky-50 ring-1 ring-sky-200' : 'bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{player.name}</span>
                    {player.uid === room.hostUid && (
                      <Crown className="h-4 w-4 shrink-0 text-amber-500" />
                    )}
                    {player.uid === myUid && (
                      <span className="text-xs font-semibold text-sky-700">(คุณ)</span>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        )}

        {isHost ? (
          <button
            type="button"
            disabled={busy || !canStart}
            onClick={() => void startMatch()}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {canStart
              ? isTeam
                ? 'ครบ 4 คนแล้ว เริ่มดวลเลย!'
                : `เริ่มทัวร์นาเมนต์เลย! (${activePlayers.length} คน)`
              : isTeam
                ? `รอผู้เล่นครบ 4 คนก่อน… (ตอนนี้ ${activePlayers.length}/4)`
                : 'รอเพื่อนเข้าร่วมห้องอย่างน้อย 2 คนก่อน…'}
          </button>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" />
            เข้าห้องสำเร็จ{isTeam && me?.team ? ` คุณอยู่ทีม ${me.team}` : ''}{' '}
            รอเจ้าของห้องกดเริ่มเกม…
          </div>
        )}
      </div>
    );
  }

  // ผลการแข่งขัน
  if (showResult) {
    const myRank = rankedPlayers.findIndex((p) => p.uid === myUid) + 1;
    const winningTeam: TeamKey | null =
      teamTotals.A === teamTotals.B ? null : teamTotals.A > teamTotals.B ? 'A' : 'B';
    const podium = rankedPlayers.slice(0, 3);
    const podiumOrder = [podium[1], podium[0], podium[2]].filter(Boolean) as PlayerDoc[];
    const podiumHeights = ['h-16', 'h-24', 'h-12'];
    const podiumColors = ['bg-slate-300', 'bg-amber-400', 'bg-amber-700'];

    return shell(
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <div aria-hidden className="game-confetti pointer-events-none absolute inset-0" />
          <div className="relative">
            {isTeam ? (
              winningTeam === null ? (
                <>
                  <Handshake className="mx-auto h-14 w-14 text-sky-500" />
                  <h3 className="mt-2 text-2xl font-black text-slate-900">เสมอกัน!</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    ทั้งสองทีมทำได้ {teamTotals.A} แต้มเท่ากัน
                  </p>
                </>
              ) : (
                <>
                  <Trophy
                    className={`mx-auto h-14 w-14 ${
                      winningTeam === 'A' ? 'text-sky-500' : 'text-rose-500'
                    }`}
                  />
                  <h3 className="mt-2 text-2xl font-black text-slate-900">
                    ทีม {winningTeam} ชนะ! 🎉
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    คะแนนรวม ทีม A {teamTotals.A} ต่อ ทีม B {teamTotals.B} แต้ม
                    {me?.team
                      ? me.team === winningTeam
                        ? ' · ทีมของคุณชนะ เก่งมาก!'
                        : ' · รอบหน้าเอาใหม่นะ'
                      : ''}
                  </p>
                </>
              )
            ) : myRank === 1 ? (
              <>
                <Crown className="mx-auto h-14 w-14 text-amber-500" />
                <h3 className="mt-2 text-2xl font-black text-slate-900">
                  แชมป์ทัวร์นาเมนต์! 🎉
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  คุณทำได้ {me?.score ?? localScore} แต้ม ชนะผู้เล่นอีก{' '}
                  {Math.max(0, players.length - 1)} คน
                </p>
              </>
            ) : (
              <>
                {myRank > 0 && myRank <= 3 ? (
                  <Medal className="mx-auto h-14 w-14 text-amber-500" />
                ) : (
                  <Frown className="mx-auto h-14 w-14 text-slate-400" />
                )}
                <h3 className="mt-2 text-2xl font-black text-slate-900">
                  จบอันดับที่ {myRank > 0 ? myRank : '-'} จาก {players.length} คน
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  คุณทำได้ {me?.score ?? localScore} แต้ม · แชมป์คือ {rankedPlayers[0]?.name}{' '}
                  {rankedPlayers[0]?.score} แต้ม
                </p>
              </>
            )}
          </div>
        </div>

        {!isTeam && podium.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="text-center font-bold text-slate-900">แท่นรางวัล Top 3</h3>
            <div className="mt-4 flex items-end justify-center gap-3">
              {podiumOrder.map((player) => {
                const rank = rankedPlayers.findIndex((p) => p.uid === player.uid);
                return (
                  <div key={player.uid} className="flex w-28 flex-col items-center">
                    {rank === 0 && <Crown className="mb-1 h-6 w-6 text-amber-500" />}
                    <p
                      className={`w-full truncate text-center text-sm font-bold ${
                        player.uid === myUid ? 'text-sky-700' : 'text-slate-800'
                      }`}
                    >
                      {player.name}
                      {player.uid === myUid ? ' (คุณ)' : ''}
                    </p>
                    <p className="font-mono text-sm font-bold tabular-nums text-slate-600">
                      {player.score} แต้ม
                    </p>
                    <div
                      className={`mt-2 flex w-full items-start justify-center rounded-t-xl pt-2 font-mono text-2xl font-black text-white ${
                        podiumHeights[rank] ?? 'h-12'
                      } ${podiumColors[rank] ?? 'bg-slate-300'}`}
                    >
                      {rank + 1}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="font-bold text-slate-900">อันดับทั้งหมด</h3>
            <ol className="mt-3 space-y-1">
              {rankedPlayers.map((player, idx) => (
                <li
                  key={player.uid}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${
                    player.uid === myUid
                      ? 'bg-sky-50 font-bold ring-1 ring-sky-200'
                      : idx === 0
                        ? 'bg-amber-50'
                        : 'bg-slate-50'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white font-mono text-xs font-black text-slate-700">
                      {idx + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-slate-800">
                        {player.name}
                        {isTeam && player.team && (
                          <span
                            className={`ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              player.team === 'A'
                                ? 'bg-sky-100 text-sky-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            ทีม {player.team}
                          </span>
                        )}
                        {player.uid === myUid && (
                          <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>
                        )}
                      </span>
                      <span className="block text-[11px] font-normal text-slate-500">
                        {player.left
                          ? 'ออกจากห้องก่อนจบ'
                          : `ตอบถูก ${player.correctCount}/${QUESTION_COUNT} ข้อ`}
                      </span>
                    </span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {player.score} แต้ม
                  </span>
                </li>
              ))}
            </ol>
          </div>
          {leaderboard}
        </div>

        <button
          type="button"
          onClick={() => void leaveRoom()}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-3 text-base font-bold text-white transition-colors hover:bg-[#0d406c]"
        >
          <LogOut className="h-5 w-5" /> ออกจากห้อง
        </button>
      </div>
    );
  }

  // กำลังแข่ง
  const question = room.questions[localIndex];
  const iFinished = localIndex >= QUESTION_COUNT;
  const duration = questionDurationRef.current;
  return shell(
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        {iFinished ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm font-medium text-slate-600">
            <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
            <p>
              คุณตอบครบ {QUESTION_COUNT} ข้อแล้ว ({localScore} แต้ม · ถูก {localCorrect} ข้อ)
            </p>
            <p className="text-xs text-slate-500">
              รอผู้เล่นคนอื่นตอบให้จบ ดูอันดับสดด้านข้างได้เลย
            </p>
          </div>
        ) : question ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                ข้อ {localIndex + 1}/{QUESTION_COUNT}
                {question.subject ? ` · ${subjectLabel(question.subject)}` : ''}
              </span>
              <span className="rounded-full bg-sky-50 px-3 py-1 font-mono text-xs font-bold tabular-nums text-sky-700">
                คะแนนของคุณ {localScore} แต้ม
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
                style={{
                  width: `${Math.min(100, (timeLeft / Math.max(duration, 1)) * 100)}%`,
                }}
              />
            </div>
            <p className="mt-4 text-lg font-bold leading-relaxed text-slate-900">
              {question.question}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {question.choices.map((choice, idx) => {
                const isHidden = hiddenChoices.includes(idx);
                const isCorrectChoice = idx === question.correctIndex;
                const isSelected = revealed?.selected === idx;
                const stateClass = revealed
                  ? isCorrectChoice
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : isSelected
                      ? 'border-rose-500 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-500'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50';
                const animClass = revealed
                  ? isCorrectChoice
                    ? 'game-pop'
                    : isSelected
                      ? 'game-shake'
                      : ''
                  : '';
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={Boolean(revealed) || isHidden}
                    onClick={() => answerQuestion(idx)}
                    className={`flex min-h-[52px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors ${stateClass} ${animClass} ${
                      isHidden ? 'opacity-30' : ''
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">
                      {CHOICE_LABELS[idx]}
                    </span>
                    {isHidden ? 'ตัดออกด้วย 50:50' : choice}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(revealed) || hiddenChoices.length > 0 || powerups.fifty <= 0}
                onClick={() => void useFifty()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2 text-sm font-bold text-violet-700 transition-colors hover:bg-violet-100 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" /> 50:50 ตัด 2 ข้อผิด (เหลือ {powerups.fifty})
              </button>
              <button
                type="button"
                disabled={Boolean(revealed) || powerups.extraTime <= 0}
                onClick={() => void useExtraTime()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-sm font-bold text-teal-700 transition-colors hover:bg-teal-100 disabled:opacity-40"
              >
                <Timer className="h-4 w-4" /> +{EXTRA_TIME_SECONDS} วินาที (เหลือ{' '}
                {powerups.extraTime})
              </button>
            </div>

            {revealed && (
              <div
                className={`mt-4 text-center ${revealed.gained > 0 ? 'game-pop' : 'game-shake'}`}
              >
                <p
                  className={`text-sm font-bold ${
                    revealed.gained > 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {revealed.selected === null
                    ? 'หมดเวลา! ข้อนี้ไม่ได้แต้ม'
                    : revealed.gained > 0
                      ? `ถูกต้อง! +${revealed.gained} แต้ม`
                      : 'ยังไม่ถูก ข้อนี้ไม่ได้แต้ม'}
                </p>
                {question.explanation && (
                  <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-500">
                    {question.explanation}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>
      {leaderboard}
    </div>
  );
}
