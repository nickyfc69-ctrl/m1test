import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  answerModes3,
  abandonModes3Run,
  claimSeasonReward,
  equipPetAccessory,
  fetchModes3Me,
  finishModes3Run,
  hintSentence,
  petCareAction,
  renamePet,
  startModes3Run,
  GameModes3Error,
  type Modes3Me,
  type Modes3Mode,
  type Modes3Prompt,
  type Modes3Summary,
} from '../../lib/gameModes3Client';
import {
  playClickSound,
  playCoinCollect,
  playCorrectChime,
  playMatchStartSound,
  playPetHappy,
  playPowerUpSound,
  playTimeoutSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import GameSoundToggle from './GameSoundToggle';

/**
 * แผนที่ประเทศไทย / เรียงประโยค / สัตว์เลี้ยงคู่หู / ลีกฤดูกาลรายเดือน
 * ทุกอย่างตัดสินฝั่งเซิร์ฟเวอร์ หน้าจอนี้ส่งเฉพาะคำตอบที่เลือก/เรียง
 */

interface Props {
  userId: string;
  studentName: string;
  onCoinsChanged?: () => void;
}

const REGION_BOXES: Array<{ region: string; x: number; y: number; w: number; h: number; label: string }> = [
  { region: 'ภาคเหนือ', x: 30, y: 4, w: 34, h: 26, label: 'เหนือ' },
  { region: 'ภาคตะวันออกเฉียงเหนือ', x: 66, y: 14, w: 32, h: 30, label: 'อีสาน' },
  { region: 'ภาคตะวันตก', x: 14, y: 34, w: 20, h: 30, label: 'ตะวันตก' },
  { region: 'ภาคกลาง', x: 36, y: 34, w: 28, h: 26, label: 'กลาง' },
  { region: 'ภาคตะวันออก', x: 66, y: 48, w: 30, h: 18, label: 'ตะวันออก' },
  { region: 'ภาคใต้', x: 34, y: 64, w: 22, h: 34, label: 'ใต้' },
];

function RegionMap({ highlight }: { highlight: string | null }) {
  return (
    <svg viewBox="0 0 100 100" className="mx-auto h-44 w-44" role="img" aria-label="แผนที่ประเทศไทยแบบแผนผัง 6 ภาค">
      {REGION_BOXES.map((b) => {
        const active = highlight === b.region;
        return (
          <g key={b.region}>
            <rect
              x={b.x} y={b.y} width={b.w} height={b.h} rx={3}
              fill={active ? '#f59e0b' : '#1e3a5f'}
              stroke={active ? '#fbbf24' : '#3b82f6'}
              strokeWidth={active ? 1.4 : 0.7}
            />
            <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 1.6} textAnchor="middle" fontSize={4.6}
              fill={active ? '#1c1005' : '#bfdbfe'} fontWeight={active ? 700 : 400}>
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const GameModes3Panel: React.FC<Props> = ({ onCoinsChanged }) => {
  const [me, setMe] = useState<Modes3Me | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [mode, setMode] = useState<Modes3Mode | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes3Prompt | null>(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [summary, setSummary] = useState<Modes3Summary | null>(null);
  const [picked, setPicked] = useState<number[]>([]); // sentence chip indexes in chosen order
  const [hintText, setHintText] = useState<string | null>(null);
  const [petNameDraft, setPetNameDraft] = useState('');
  const timerRef = useRef<number | null>(null);
  const answeringRef = useRef(false);
  const stateRef = useRef({ mode, runId, prompt, picked });
  stateRef.current = { mode, runId, prompt, picked };

  const refreshMe = useCallback(async () => {
    try {
      const data = await fetchModes3Me();
      setMe(data);
      setPetNameDraft(data.pet.name);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ');
    }
  }, []);

  useEffect(() => { void refreshMe(); }, [refreshMe]);

  const stopTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const showPrompt = useCallback((p: Modes3Prompt) => {
    setPrompt(p);
    setPicked([]);
    setHintText(null);
    setFeedback(null);
    setTimeLeft(p.timeLeftSec);
    stopTimer();
    timerRef.current = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          stopTimer();
          void submitAnswer(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => stopTimer, []);

  const startGame = async (m: Modes3Mode) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setSummary(null);
    try {
      const res = await startModes3Run(m);
      playMatchStartSound();
      setMode(m);
      setRunId(res.runId);
      showPrompt(res.prompt);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'เริ่มเกมไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (timedOut = false, choice?: number) => {
    const { mode: m, runId: rid, prompt: p, picked: pk } = stateRef.current;
    if (!m || !rid || !p || answeringRef.current) return;
    answeringRef.current = true;
    stopTimer();
    try {
      let body: Record<string, unknown>;
      if (m === 'map') {
        body = { index: p.index, choice: choice ?? 0 };
      } else {
        const chips = p.chips ?? [];
        const chosen = pk.map((i) => chips[i]);
        const rest = chips.filter((_, i) => !pk.includes(i));
        body = { index: p.index, tokens: [...chosen, ...rest] };
      }
      const res = await answerModes3(m, rid, body);
      if (res.timeout || timedOut) playTimeoutSound();
      else if (res.correct) playCorrectChime(res.streak);
      else playWrongBuzz();
      setFeedback({
        ok: res.correct,
        text: res.correct
          ? `ถูกต้อง! +${res.points} คะแนน`
          : `${res.timeout ? 'หมดเวลา! ' : res.flagged ? 'ตอบเร็วผิดปกติ! ' : 'ยังไม่ถูก '}${res.correctAnswerTh}`,
      });
      window.setTimeout(() => {
        answeringRef.current = false;
        if (res.finished && res.summary) {
          setSummary(res.summary);
          setPrompt(null);
          setMode(null);
          setRunId(null);
          setFeedback(null);
          if (res.summary.coinsGranted > 0) playCoinCollect();
          if (res.summary.correct >= 7) playVictoryFanfare();
          onCoinsChanged?.();
          void refreshMe();
        } else if (res.nextPrompt) {
          showPrompt(res.nextPrompt);
        }
      }, 1600);
    } catch (err) {
      answeringRef.current = false;
      setNotice(err instanceof Error ? err.message : 'ส่งคำตอบไม่สำเร็จ');
      if (err instanceof GameModes3Error && (err.code === 'RUN_NOT_FOUND' || err.code === 'RUN_EXPIRED')) {
        setPrompt(null);
        setMode(null);
        setRunId(null);
      }
    }
  };

  const useHint = async () => {
    if (!runId || busy) return;
    setBusy(true);
    try {
      const res = await hintSentence(runId);
      playPowerUpSound();
      setHintText(`คำใบ้: ${res.hintTh} · คำแรกคือ “${res.firstToken}” (เสียเวลา ${res.costSec} วินาที)`);
      setTimeLeft(res.prompt.timeLeftSec);
      setPrompt((prev) => (prev ? { ...prev, hintUsed: true } : prev));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ขอคำใบ้ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const quitGame = async (finish: boolean) => {
    if (!mode || !runId) return;
    stopTimer();
    try {
      if (finish) {
        const res = await finishModes3Run(mode, runId);
        setSummary(res.summary);
        onCoinsChanged?.();
      } else {
        await abandonModes3Run(mode, runId);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ออกจากเกมไม่สำเร็จ');
    }
    setPrompt(null);
    setMode(null);
    setRunId(null);
    setFeedback(null);
    void refreshMe();
  };

  const petAction = async (action: 'feed' | 'play') => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await petCareAction(action);
      playPetHappy();
      setMe((prev) => (prev ? { ...prev, pet: res.pet, wallet: res.wallet } : prev));
      setNotice(action === 'feed' ? `ให้อาหารแล้ว +${res.xpGranted} XP` : `เล่นด้วยแล้ว +${res.xpGranted} XP`);
      onCoinsChanged?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ดูแลสัตว์เลี้ยงไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const savePetName = async () => {
    if (busy || !petNameDraft.trim()) return;
    setBusy(true);
    try {
      const res = await renamePet(petNameDraft.trim());
      setMe((prev) => (prev ? { ...prev, pet: res.pet } : prev));
      setNotice('เปลี่ยนชื่อสัตว์เลี้ยงแล้ว');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'เปลี่ยนชื่อไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const equip = async (accessoryId: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await equipPetAccessory(accessoryId);
      playClickSound();
      setMe((prev) => (prev ? { ...prev, pet: res.pet } : prev));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'สวมเครื่องประดับไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const claimSeason = async () => {
    if (!me || busy) return;
    setBusy(true);
    try {
      const res = await claimSeasonReward(me.season.previous.seasonKey);
      playCoinCollect();
      setMe((prev) => (prev ? { ...prev, season: res.season } : prev));
      setNotice(`รับรางวัลฤดูกาลอันดับ ${res.rank} แล้ว +${res.grantedCoins} เหรียญ`);
      onCoinsChanged?.();
      void refreshMe();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'รับรางวัลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <div className="rounded-2xl border border-rose-500/40 bg-slate-900 p-5 text-slate-100">
        <p className="font-semibold text-rose-300">{loadError}</p>
        <button onClick={() => void refreshMe()} className="mt-3 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white">
          ลองใหม่
        </button>
      </div>
    );
  }
  if (!me) return <div className="rounded-2xl bg-slate-900 p-5 text-slate-300">กำลังโหลดโหมดใหม่…</div>;

  const chips = prompt?.chips ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-white">🗺️ แผนที่ไทย · เรียงประโยค · คู่หู · ฤดูกาล</h3>
        <GameSoundToggle dark />
      </div>
      {me.weekend.active && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-200">
          🎉 กิจกรรมสุดสัปดาห์ เหรียญ ×2 ทุกโหมดเกม (ยังอยู่ในเพดาน 600 เหรียญ/วัน)
        </div>
      )}
      {notice && <div className="rounded-xl bg-sky-500/10 px-4 py-2 text-sm text-sky-200">{notice}</div>}

      {/* ===== game area ===== */}
      {prompt && mode ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-bold">{mode === 'map' ? '🗺️ แผนที่ประเทศไทย' : '🧩 เรียงประโยค'} ข้อ {prompt.index + 1}/{prompt.totalRounds}</span>
            <span>คะแนน {prompt.score} · ถูก {prompt.correct} · สตรีค 🔥{prompt.streak}</span>
            <span className={`rounded-lg px-2 py-1 font-bold ${timeLeft <= 5 ? 'bg-rose-600 text-white' : 'bg-slate-800'}`}>⏱️ {timeLeft} วิ</span>
          </div>
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${(prompt.answered / prompt.totalRounds) * 100}%` }} />
          </div>

          {mode === 'map' ? (
            <div className="grid gap-4 md:grid-cols-2">
              <RegionMap highlight={prompt.mapRegion ?? null} />
              <div>
                <p className="mb-3 text-base font-semibold">{prompt.promptTh}</p>
                <div className="grid gap-2">
                  {(prompt.choices ?? []).map((choice, i) => (
                    <button
                      key={choice}
                      disabled={!!feedback}
                      onClick={() => { playClickSound(); void submitAnswer(false, i); }}
                      className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-left font-medium transition hover:border-sky-400 hover:bg-slate-700 disabled:opacity-60"
                    >
                      {['ก', 'ข', 'ค', 'ง'][i]}. {choice}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div>
              <p className="mb-2 font-semibold">
                เรียง{prompt.lang === 'en' ? 'ประโยคภาษาอังกฤษ' : 'ประโยคภาษาไทย'}ให้ถูกต้อง แตะชิ้นคำตามลำดับ
              </p>
              <div className="mb-3 flex min-h-[52px] flex-wrap items-center gap-2 rounded-xl border border-dashed border-sky-500/50 bg-slate-800/60 p-3">
                {picked.length === 0 && <span className="text-sm text-slate-400">ประโยคที่เรียงจะแสดงตรงนี้…</span>}
                {picked.map((chipIdx, order) => (
                  <button
                    key={`${chipIdx}-${order}`}
                    disabled={!!feedback}
                    onClick={() => setPicked((prev) => prev.filter((_, o) => o !== order))}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white"
                    title="แตะเพื่อเอาออก"
                  >
                    {chips[chipIdx]}
                  </button>
                ))}
              </div>
              <div className="mb-4 flex flex-wrap gap-2">
                {chips.map((chip, i) =>
                  picked.includes(i) ? null : (
                    <button
                      key={i}
                      disabled={!!feedback}
                      onClick={() => { playClickSound(); setPicked((prev) => [...prev, i]); }}
                      className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 font-medium transition hover:border-sky-400"
                    >
                      {chip}
                    </button>
                  )
                )}
              </div>
              {hintText && <p className="mb-3 text-sm text-amber-200">💡 {hintText}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={picked.length !== chips.length || !!feedback}
                  onClick={() => void submitAnswer(false)}
                  className="rounded-lg bg-emerald-600 px-5 py-2.5 font-bold text-white disabled:opacity-40"
                >
                  ส่งคำตอบ
                </button>
                <button
                  disabled={prompt.hintUsed || !!feedback || busy}
                  onClick={() => void useHint()}
                  className="rounded-lg bg-amber-600 px-4 py-2.5 font-semibold text-white disabled:opacity-40"
                >
                  💡 คำใบ้ (-{prompt.hintCostSec ?? 5} วิ)
                </button>
                <button disabled={!!feedback} onClick={() => setPicked([])} className="rounded-lg bg-slate-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40">
                  ล้างที่เรียง
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div className={`mt-4 rounded-xl px-4 py-3 font-semibold ${feedback.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>
              {feedback.text}
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <button onClick={() => void quitGame(true)} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white">
              จบรอบเพื่อรับรางวัล
            </button>
            <button onClick={() => void quitGame(false)} className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-300">
              ออกโดยไม่รับรางวัล
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
            <RegionMap highlight={null} />
            <h4 className="mt-2 text-base font-bold">🗺️ แผนที่ประเทศไทย</h4>
            <p className="mt-1 text-sm text-slate-300">
              10 ข้อ ข้อละ 20 วินาที ทายภาค จังหวัดข้างเคียง และจังหวัดจากคำใบ้ ครบ 77 จังหวัด ไม่ซ้ำจนกว่าจะหมดคลัง
              รางวัลสูงสุด 40 เหรียญ/รอบ เพดานโหมด 120 เหรียญ/วัน
            </p>
            <button disabled={busy} onClick={() => void startGame('map')} className="mt-3 rounded-lg bg-sky-600 px-5 py-2.5 font-bold text-white disabled:opacity-50">
              เริ่มเล่นแผนที่ไทย
            </button>
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
            <div className="flex h-44 items-center justify-center gap-2 text-4xl">🧩<span className="text-2xl">ไทย + English</span></div>
            <h4 className="mt-2 text-base font-bold">🧩 เรียงประโยค</h4>
            <p className="mt-1 text-sm text-slate-300">
              10 ข้อ ข้อละ 30 วินาที แตะชิ้นคำเรียงเป็นประโยคที่ถูกต้องทั้งไทยและอังกฤษตามชั้นเรียน ใช้คำใบ้ได้แต่เสียเวลา 5 วินาที
              รางวัลสูงสุด 40 เหรียญ/รอบ เพดานโหมด 120 เหรียญ/วัน
            </p>
            <button disabled={busy} onClick={() => void startGame('sentence')} className="mt-3 rounded-lg bg-violet-600 px-5 py-2.5 font-bold text-white disabled:opacity-50">
              เริ่มเล่นเรียงประโยค
            </button>
          </div>
        </div>
      )}

      {summary && (
        <div className="rounded-2xl border border-emerald-500/40 bg-slate-900 p-5 text-slate-100">
          <h4 className="font-bold">🏁 สรุปผล{summary.mode === 'map' ? 'แผนที่ประเทศไทย' : 'เรียงประโยค'}</h4>
          <p className="mt-1 text-sm">
            ตอบถูก {summary.correct}/{summary.answered} ข้อ · คะแนน {summary.score} · สตรีคสูงสุด {summary.maxStreak}
          </p>
          <p className="mt-1 text-sm text-amber-200">{summary.rewardNoteTh}</p>
        </div>
      )}

      {/* ===== pet ===== */}
      <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
        <h4 className="font-bold">🐾 สัตว์เลี้ยงคู่หู</h4>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <div className="relative flex h-28 w-28 items-center justify-center rounded-2xl bg-slate-800 text-6xl">
            {me.pet.stageEmoji}
            {me.pet.equippedAccessoryLabelTh && (
              <span className="absolute -top-2 right-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-900">
                {me.pet.equippedAccessoryLabelTh}
              </span>
            )}
          </div>
          <div className="min-w-[220px] flex-1">
            <p className="text-lg font-bold">{me.pet.name} <span className="text-sm font-medium text-sky-300">ขั้น {me.pet.stage} · {me.pet.stageLabelTh}</span></p>
            <p className="text-sm text-slate-300">
              เลเวล {me.pet.level}
              {me.pet.nextStage ? ` · วิวัฒนาการเป็น${me.pet.nextStage.labelTh}ที่เลเวล ${me.pet.nextStage.minLevel}` : ' · ขั้นสูงสุดแล้ว!'}
            </p>
            <div className="mt-2">
              <div className="mb-1 flex justify-between text-xs text-slate-300">
                <span>ความสุข {me.pet.moodTh}</span><span>{me.pet.happiness}/100</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all ${me.pet.happiness >= 50 ? 'bg-pink-500' : 'bg-amber-500'}`}
                  style={{ width: `${me.pet.happiness}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-400">ความสุขลดลงเรื่อย ๆ เมื่อไม่ได้มาดูแล อย่าลืมแวะมาทุกวันนะ</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy || me.pet.feedLeftToday <= 0} onClick={() => void petAction('feed')}
                className="rounded-lg bg-pink-600 px-4 py-2 font-semibold text-white disabled:opacity-40">
                🍽️ ให้อาหาร (เหลือ {me.pet.feedLeftToday}/{me.pet.feedMaxPerDay} · +5 XP)
              </button>
              <button disabled={busy || me.pet.playLeftToday <= 0} onClick={() => void petAction('play')}
                className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-40">
                🎾 เล่นด้วย (เหลือ {me.pet.playLeftToday}/{me.pet.playMaxPerDay} · +3 XP)
              </button>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            value={petNameDraft}
            onChange={(e) => setPetNameDraft(e.target.value.slice(0, 24))}
            className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
            placeholder="ชื่อสัตว์เลี้ยง"
          />
          <button disabled={busy} onClick={() => void savePetName()} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            เปลี่ยนชื่อ
          </button>
        </div>
        <div className="mt-3">
          <p className="mb-2 text-sm font-semibold">เครื่องประดับจากร้านค้า</p>
          {me.pet.ownedAccessories.length === 0 ? (
            <p className="text-sm text-slate-400">ยังไม่มีเครื่องประดับ ซื้อได้ที่แท็บร้านค้า แล้วกลับมาสวมให้คู่หูที่นี่</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {me.pet.ownedAccessories.map((acc) => (
                <button
                  key={acc.id}
                  disabled={busy}
                  onClick={() => void equip(me.pet.equippedAccessory === acc.id ? null : acc.id)}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold ${me.pet.equippedAccessory === acc.id ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-200'}`}
                >
                  {acc.labelTh}{me.pet.equippedAccessory === acc.id ? ' ✓ กำลังสวม' : ''}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ===== season ===== */}
      <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
        <h4 className="font-bold">🏆 ลีกฤดูกาลรายเดือน · {me.season.labelTh}</h4>
        <p className="mt-1 text-sm text-slate-300">
          คะแนนฤดูกาลมาจากคะแนนเกมทุกโหมดในเดือนนี้ อันดับของฉัน: {me.season.myRank ?? '—'} · {me.season.myScore} คะแนน
          จบเดือน Top 10 รับรางวัล {me.season.rewards.join('/')} เหรียญในเดือนถัดไป
        </p>
        {me.season.previous.claimable && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/50 bg-amber-500/10 px-4 py-3">
            <span className="text-sm font-semibold text-amber-200">
              🎉 {me.season.previous.labelTh} ได้อันดับ {me.season.previous.myRank} รับรางวัล {me.season.previous.reward} เหรียญ
              {me.season.previous.badgeEarned ? ' + เหรียญตรา Top 10 ฤดูกาล' : ''}
            </span>
            <button disabled={busy} onClick={() => void claimSeason()} className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900 disabled:opacity-50">
              รับรางวัลฤดูกาล
            </button>
          </div>
        )}
        {me.season.previous.claimed && (
          <p className="mt-2 text-sm text-emerald-300">
            รับรางวัล{me.season.previous.labelTh}แล้ว +{me.season.previous.granted} เหรียญ (อันดับ {me.season.previous.myRank})
          </p>
        )}
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-800 text-left text-slate-300">
              <tr><th className="px-3 py-2">อันดับ</th><th className="px-3 py-2">ผู้เล่น</th><th className="px-3 py-2 text-right">คะแนนฤดูกาล</th><th className="px-3 py-2 text-right">รางวัลปลายเดือน</th></tr>
            </thead>
            <tbody>
              {me.season.top.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-3 text-center text-slate-400">ยังไม่มีคะแนนในฤดูกาลนี้ เล่นเกมเพื่อขึ้นตารางเลย!</td></tr>
              )}
              {me.season.top.map((s) => (
                <tr key={`${s.rank}-${s.name}`} className="border-t border-slate-800">
                  <td className="px-3 py-2 font-bold">{s.rank <= 3 ? ['🥇', '🥈', '🥉'][s.rank - 1] : s.rank}</td>
                  <td className="px-3 py-2">{s.name}</td>
                  <td className="px-3 py-2 text-right">{s.score}</td>
                  <td className="px-3 py-2 text-right text-amber-200">{me.season.rewards[s.rank - 1] ?? 0} เหรียญ</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {me.season.archive.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-sm font-semibold">ฤดูกาลที่ผ่านมา</p>
            <div className="grid gap-2 md:grid-cols-2">
              {me.season.archive.map((a) => (
                <div key={a.seasonKey} className="rounded-xl bg-slate-800/70 px-3 py-2 text-sm">
                  <span className="font-semibold">{a.labelTh}</span>
                  {a.badgeEarned && <span className="ml-2 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-900">Top 10</span>}
                  <div className="mt-1 text-slate-300">
                    {a.top.map((t) => `${t.rank}. ${t.name} (${t.score})`).join(' · ')}
                  </div>
                  <div className="text-xs text-slate-400">อันดับของฉัน: {a.myRank ?? '—'} · {a.myScore} คะแนน</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
