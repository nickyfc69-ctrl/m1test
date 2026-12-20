import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Medal,
} from 'lucide-react';
import { firestoreDb, firebaseAuth } from '../../lib/firebaseClient';
import {
  PVP_SUBJECTS,
  createMatch,
  fetchPvpLeaderboard,
  joinMatch,
  leaveMatch,
  pvpSubjectLabel,
  startMatch as startServerMatch,
} from '../../lib/pvpQuestions';
import type {
  PvpLeaderboardEntry,
  PvpMatchPlayer,
  PvpMatchState,
  PvpSubject,
} from '../../lib/pvpQuestions';
import { recordDailyProgress } from '../../lib/gameShop';
import { ServerMatchPlay } from './ServerMatchPlay';
import {
  isGameSoundEnabled,
  playClickSound,
  playLoseSound,
  playVictoryFanfare,
  setGameSoundEnabled,
} from '../../lib/gameSoundFx';

/**
 * PvP Battle (เรียลไทม์ 1v1 ห้องรหัส 6 หลัก) — server-authoritative
 *
 * Firestore `pvp_rooms` เป็นเพียง lobby: เก็บ hostUid/guestUid ชื่อ วิชา
 * สถานะห้อง matchId และ round เท่านั้น questions เป็น [] เสมอ
 * ไม่มีคำถาม เฉลย หรือคะแนนความคืบหน้าในเอกสารห้องอีกต่อไป
 *
 * แมตช์จริงอยู่บนเซิร์ฟเวอร์: เจ้าของห้องสร้างแมตช์ก่อนสร้างเอกสารห้อง
 * (ถ้าเซิร์ฟเวอร์ล่มจะไม่สร้างห้องและไม่มี fallback ในเครื่อง)
 * แขก join แมตช์บนเซิร์ฟเวอร์ เจ้าของห้องกด start บนเซิร์ฟเวอร์
 * การเล่น/คะแนน/ผล/สถิติ/กระดานอันดับมาจากเซิร์ฟเวอร์ทั้งหมด
 */

const QUESTION_COUNT = 10;
const SECONDS_PER_QUESTION = 20;
const BASE_SCORE = 100;
const MAX_SPEED_BONUS = 50;

type PvpRoomStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';

interface PvpRoom {
  code: string;
  status: PvpRoomStatus;
  hostUid: string;
  hostName: string;
  guestUid: string | null;
  guestName: string | null;
  subject?: PvpSubject;
  matchId: string | null;
  round: number;
  questions: never[];
  questionSource: 'server';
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
  /** matchId ที่แขก join บนเซิร์ฟเวอร์สำเร็จแล้ว */
  const [joinedMatchId, setJoinedMatchId] = useState<string | null>(null);
  const [joiningMatch, setJoiningMatch] = useState(false);
  const joinAttemptRef = useRef<string | null>(null);
  const settledMatchRef = useRef<string | null>(null);

  useEffect(() => onAuthStateChanged(firebaseAuth, (u) => setAuthUser(u)), []);

  const myUid = authUser?.uid ?? null;
  const myName =
    studentName?.trim() ||
    authUser?.displayName ||
    authUser?.email?.split('@')[0] ||
    'ผู้เล่น';
  const isHost = Boolean(room && myUid && room.hostUid === myUid);
  const opponentName = room ? (isHost ? room.guestName : room.hostName) : null;
  const userId = myUid ?? 'guest';

  // กระดานอันดับจากเซิร์ฟเวอร์บนหน้าแรก PvP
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

  // ฟังเอกสารห้อง (lobby) แบบเรียลไทม์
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

  // แขก: join แมตช์บนเซิร์ฟเวอร์อัตโนมัติเมื่อเห็น matchId (รวมรอบแข่งซ้ำ)
  const guestJoinMatch = useCallback(
    async (matchId: string) => {
      if (joinAttemptRef.current === matchId) return;
      joinAttemptRef.current = matchId;
      setJoiningMatch(true);
      try {
        await joinMatch(matchId, myName);
        setJoinedMatchId(matchId);
        setError(null);
      } catch (err) {
        joinAttemptRef.current = null;
        setError(
          err instanceof Error
            ? err.message
            : 'เข้าร่วมแมตช์บนเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองอีกครั้ง'
        );
      } finally {
        setJoiningMatch(false);
      }
    },
    [myName]
  );

  useEffect(() => {
    if (!room || !myUid || isHost) return;
    if (room.guestUid !== myUid || !room.matchId) return;
    if (joinedMatchId === room.matchId) return;
    void guestJoinMatch(room.matchId);
  }, [room, myUid, isHost, joinedMatchId, guestJoinMatch]);

  const createRoom = async () => {
    if (!myUid) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomRoomCode();
        const ref = doc(firestoreDb, 'pvp_rooms', code);
        const existing = await getDoc(ref);
        if (existing.exists()) continue;
        // สร้างแมตช์บนเซิร์ฟเวอร์ก่อน ถ้าล้มเหลวจะไม่สร้างห้อง ไม่มี fallback
        const { matchId } = await createMatch({
          mode: '1v1',
          roomCode: code,
          subject: selectedSubject,
          displayName: myName,
        });
        await setDoc(ref, {
          code,
          status: 'waiting',
          hostUid: myUid,
          hostName: myName,
          guestUid: null,
          guestName: null,
          subject: selectedSubject,
          matchId,
          round: 1,
          questions: [],
          questionSource: 'server',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          startedAt: null,
        });
        setJoinedMatchId(matchId);
        setRoomCode(code);
        return;
      }
      setError('สร้างห้องไม่สำเร็จ กรุณาลองอีกครั้ง');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'สร้างห้องไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่'
      );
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
        setJoinedMatchId(data.matchId);
        setRoomCode(code);
        return;
      }
      if (data.guestUid && data.guestUid !== myUid) {
        setError('ห้องนี้เต็มแล้ว (มีผู้เล่นครบ 2 คน)');
        return;
      }
      if (data.guestUid !== myUid) {
        if (data.status !== 'waiting') {
          setError('ห้องนี้เริ่มแข่งไปแล้ว ไม่สามารถเข้าร่วมได้');
          return;
        }
        await updateDoc(ref, {
          guestUid: myUid,
          guestName: myName,
          updatedAt: serverTimestamp(),
        });
      }
      // เข้าห้อง lobby แล้ว effect จะ join แมตช์บนเซิร์ฟเวอร์ให้อัตโนมัติ
      // (ถ้าเคยเป็นแขกอยู่แล้วและเกมกำลังเล่น จะกลับเข้าแมตช์เดิมได้)
      setRoomCode(code);
    } catch {
      setError('เข้าร่วมห้องไม่สำเร็จ ห้องอาจเต็มหรือถูกปิดไปแล้ว');
    } finally {
      setBusy(false);
    }
  };

  /** เจ้าของห้องกดเริ่ม: start บนเซิร์ฟเวอร์ก่อน แล้วจึงอัปเดตสถานะห้อง */
  const startMatch = async () => {
    if (!roomCode || !room || !isHost || !room.matchId) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      await startServerMatch(room.matchId);
      await updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), {
        status: 'playing',
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'เริ่มเกมไม่สำเร็จ กรุณาลองอีกครั้ง'
      );
    } finally {
      setBusy(false);
    }
  };

  /**
   * แข่งซ้ำ: เจ้าของห้องสร้างแมตช์ใหม่บนเซิร์ฟเวอร์ อัปเดตห้องเป็น
   * matchId ใหม่ round+1 สถานะ waiting แขกจะ join แมตช์ใหม่อัตโนมัติ
   * แล้วเจ้าของห้องกดเริ่มอีกครั้ง (waiting -> playing)
   */
  const rematch = async () => {
    if (!roomCode || !room || !isHost) return;
    playClickSound();
    setBusy(true);
    setError(null);
    try {
      const { matchId } = await createMatch({
        mode: '1v1',
        roomCode,
        subject: room.subject ?? selectedSubject,
        displayName: myName,
      });
      await updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), {
        matchId,
        round: room.round + 1,
        status: 'waiting',
        questions: [],
        questionSource: 'server',
        startedAt: null,
        updatedAt: serverTimestamp(),
      });
      setJoinedMatchId(matchId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'สร้างแมตช์แข่งซ้ำไม่สำเร็จ กรุณาลองอีกครั้ง'
      );
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    const code = roomCode;
    const currentRoom = room;
    const wasHost = isHost;
    try {
      if (currentRoom?.matchId) {
        await leaveMatch(currentRoom.matchId).catch(() => undefined);
      }
      if (code && currentRoom && myUid) {
        const ref = doc(firestoreDb, 'pvp_rooms', code);
        if (wasHost && currentRoom.status === 'waiting') {
          await deleteDoc(ref);
        } else if (!wasHost && currentRoom.status === 'waiting') {
          await updateDoc(ref, {
            guestUid: null,
            guestName: null,
            updatedAt: serverTimestamp(),
          });
        }
        // กำลังแข่ง/จบแล้ว: เซิร์ฟเวอร์บันทึกการออกให้ ไม่เขียน progress ลงห้อง
      }
    } catch {
      // ออกจากห้องฝั่งหน้าจอเสมอ แม้เขียนสถานะไม่สำเร็จ
    }
    setRoomCode(null);
    setRoom(null);
    setJoinedMatchId(null);
    joinAttemptRef.current = null;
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

  /**
   * จบแมตช์ (จาก state เซิร์ฟเวอร์): เสียงผลแข่ง + ภารกิจรายวันในเครื่อง
   * สถิติ PvP เซิร์ฟเวอร์บันทึกเอง client ไม่บันทึก
   */
  const handleMatchState = useCallback(
    (matchState: PvpMatchState) => {
      if (matchState.status !== 'finished') return;
      if (settledMatchRef.current === matchState.matchId) return;
      settledMatchRef.current = matchState.matchId;
      const won = matchState.result?.winnerUids.includes(matchState.me.uid) ?? false;
      const draw = (matchState.result?.winnerUids.length ?? 0) > 1;
      if (won && !draw) playVictoryFanfare();
      else if (!won) playLoseSound();
      try {
        recordDailyProgress(userId, {
          matches: 1,
          correct: matchState.me.correctCount,
        });
      } catch {
        // ภารกิจรายวันบันทึกไม่ได้ ไม่กระทบผลแข่ง
      }
      // อัปเดตสถานะห้องเป็น finished ให้ lobby ตรงกับเซิร์ฟเวอร์ (เจ้าของห้องเขียน)
      if (roomCode && room?.hostUid === myUid && room.status === 'playing') {
        updateDoc(doc(firestoreDb, 'pvp_rooms', roomCode), {
          status: 'finished',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    },
    [roomCode, room, myUid, userId]
  );

  const toggleSound = () => {
    const next = !soundEnabled;
    setGameSoundEnabled(next);
    setSoundEnabled(next);
    if (next) playClickSound();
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
    name: string,
    player: PvpMatchPlayer | null,
    isMe: boolean,
    waiting: boolean,
    questionCount: number
  ) => (
    <div
      className={`flex-1 rounded-2xl border p-4 ${
        isMe ? 'border-sky-300 bg-sky-50' : 'border-rose-200 bg-rose-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-bold text-slate-900">
          {waiting ? 'รอผู้เล่น…' : name}
          {isMe && <span className="ml-1 text-xs font-semibold text-sky-700">(คุณ)</span>}
        </span>
        <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
          {player?.score ?? 0} แต้ม
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
        <div
          className={`h-full rounded-full transition-all ${isMe ? 'bg-sky-500' : 'bg-rose-500'}`}
          style={{
            width: `${Math.min(
              100,
              ((player?.currentIndex ?? 0) / Math.max(1, questionCount)) * 100
            )}%`,
          }}
        />
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        {waiting || !player
          ? 'ยังไม่มีผู้เล่นเข้าร่วม'
          : player.left
            ? 'ออกจากห้องแล้ว'
            : player.finished
              ? `จบแล้ว · ตอบถูก ${player.correctCount}/${questionCount} ข้อ`
              : `กำลังตอบข้อ ${Math.min(player.currentIndex + 1, questionCount)}/${questionCount} · ถูก ${player.correctCount} ข้อ`}
      </p>
    </div>
  );

  const lobbyScoreboard = (
    <div className="flex flex-col gap-3 sm:flex-row">
      {playerCard(myName, null, true, false, QUESTION_COUNT)}
      <div className="flex items-center justify-center font-black text-slate-400">VS</div>
      {playerCard(opponentName ?? 'ผู้เล่น', null, false, !opponentName, QUESTION_COUNT)}
    </div>
  );

  // ห้องรอ (lobby)
  if (room.status === 'waiting') {
    const guestReady = Boolean(room.guestUid);
    return shell(
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-sm font-medium text-slate-500">
            {room.round > 1 ? `แข่งซ้ำรอบที่ ${room.round} · รหัสห้องของคุณ` : 'รหัสห้องของคุณ'}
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
              คำถามจากคลังข้อสอบหลักบนเซิร์ฟเวอร์
            </span>
          </p>
        </div>
        {lobbyScoreboard}
        {isHost ? (
          <button
            type="button"
            disabled={busy || !guestReady}
            onClick={() => void startMatch()}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
            {guestReady ? 'เริ่มดวลเลย!' : 'รอเพื่อนเข้าร่วมห้องก่อน…'}
          </button>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin" />
              {joiningMatch
                ? 'กำลังเข้าร่วมแมตช์บนเซิร์ฟเวอร์…'
                : room.round > 1
                  ? 'เจ้าของห้องเตรียมแข่งซ้ำ รอเจ้าของห้องกดเริ่มเกม…'
                  : 'เข้าห้องสำเร็จ รอเจ้าของห้องกดเริ่มเกม…'}
            </div>
            {room.matchId && joinedMatchId !== room.matchId && !joiningMatch && (
              <button
                type="button"
                onClick={() => room.matchId && void guestJoinMatch(room.matchId)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" /> ลองเข้าร่วมแมตช์อีกครั้ง
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // กำลังแข่ง / จบแล้ว: gameplay และผลจากเซิร์ฟเวอร์
  if (!room.matchId) {
    return shell(
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm font-medium text-slate-600">
        ห้องนี้ไม่มีแมตช์บนเซิร์ฟเวอร์ (อาจเป็นห้องเก่า) กรุณาออกจากห้องแล้วสร้างห้องใหม่
      </div>
    );
  }

  const matchId = room.matchId;
  return shell(
    <div className="space-y-4">
      {!isHost && joinedMatchId !== matchId && !joiningMatch && (
        <button
          type="button"
          onClick={() => void guestJoinMatch(matchId)}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-4 w-4" /> ลองเข้าร่วมแมตช์บนเซิร์ฟเวอร์อีกครั้ง
        </button>
      )}
      <ServerMatchPlay
      key={matchId}
      matchId={matchId}
      userId={userId}
      onState={handleMatchState}
      waitingText="รอเจ้าของห้องกดเริ่มเกม…"
      extras={(matchState) => {
        const me = matchState.players.find((p) => p.uid === matchState.me.uid) ?? null;
        const opponent =
          matchState.players.find((p) => p.uid !== matchState.me.uid) ?? null;
        return (
          <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              {playerCard(myName, me, true, false, matchState.questionCount)}
              <div className="flex items-center justify-center font-black text-slate-400">
                VS
              </div>
              {playerCard(
                opponent?.displayName ?? opponentName ?? 'ผู้เล่น',
                opponent,
                false,
                !opponent,
                matchState.questionCount
              )}
            </div>
            {opponent?.left && matchState.status === 'playing' && !matchState.me.finished && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
                คู่แข่งออกจากห้องแล้ว ตอบให้จบเพื่อรับชัยชนะ หรือกดออกจากโหมด PvP ได้เลย
              </div>
            )}
          </div>
        );
      }}
      renderResult={(matchState) => {
        const winnerUids = matchState.result?.winnerUids ?? [];
        const iWon = winnerUids.includes(matchState.me.uid);
        const draw = winnerUids.length > 1 || winnerUids.length === 0;
        const opponent =
          matchState.players.find((p) => p.uid !== matchState.me.uid) ?? null;
        const resultKind = draw ? 'draw' : iWon ? 'win' : 'lose';
        return (
          <div className="space-y-4">
            <div
              className={`rounded-2xl border border-slate-200 bg-white p-6 text-center ${
                resultKind === 'win'
                  ? 'game-confetti game-pop'
                  : resultKind === 'lose'
                    ? 'game-shake'
                    : ''
              }`}
            >
              {resultKind === 'win' ? (
                <>
                  <Crown className="mx-auto h-14 w-14 text-amber-500" />
                  <h3 className="mt-2 text-2xl font-black text-slate-900">ชนะแล้ว! 🎉</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {opponent?.left
                      ? 'คู่แข่งออกจากห้อง คุณจึงชนะบาย'
                      : `คุณทำได้ ${matchState.me.score} แต้ม ชนะ ${opponent?.displayName ?? 'คู่แข่ง'} ${opponent?.score ?? 0} แต้ม`}
                  </p>
                </>
              ) : resultKind === 'lose' ? (
                <>
                  <Frown className="mx-auto h-14 w-14 text-slate-400" />
                  <h3 className="mt-2 text-2xl font-black text-slate-900">
                    แพ้รอบนี้ ไม่เป็นไร!
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {matchState.me.score} ต่อ {opponent?.score ?? 0} แต้ม
                    ลองแข่งซ้ำแก้มือได้เลย
                  </p>
                </>
              ) : (
                <>
                  <Handshake className="mx-auto h-14 w-14 text-sky-500" />
                  <h3 className="mt-2 text-2xl font-black text-slate-900">เสมอกัน!</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    ทั้งคู่ทำได้ {matchState.me.score} แต้มเท่ากัน
                  </p>
                </>
              )}
            </div>
            {isHost ? (
              <button
                type="button"
                disabled={busy || Boolean(opponent?.left) || !room.guestUid}
                onClick={() => void rematch()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-base font-bold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <RotateCcw className="h-5 w-5" />
                )}
                {opponent?.left || !room.guestUid
                  ? 'คู่แข่งออกจากห้องแล้ว แข่งซ้ำไม่ได้'
                  : 'แข่งซ้ำ (คำถามชุดใหม่)'}
              </button>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600">
                <Trophy className="h-4 w-4 text-amber-500" />
                รอเจ้าของห้องกดแข่งซ้ำ หรือกดออกจากโหมด PvP ได้เลย
              </div>
            )}
          </div>
        );
      }}
      />
    </div>
  );
};
