import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  abandonModes5Run, advanceModes5Run, answerModes5, fetchQuestMap, startModes5Run,
  type Modes5AnswerResult, type Modes5Mode, type Modes5Prompt, type Modes5Summary, type QuestMap,
} from '../../lib/gameModes5Client';
import { playClickSound, playCoinCollect, playCorrectChime, playMatchStartSound, playTimeoutSound, playVictoryFanfare, playWrongBuzz } from '../../lib/gameSoundFx';
import GameSoundToggle from './GameSoundToggle';

/** อ่านจับใจความ / เศษส่วนภาพ / เรียงเหตุการณ์ / เควสต์เนื้อเรื่อง — เซิร์ฟเวอร์ตัดสินทั้งหมด */
interface Props { userId: string; studentName: string; onCoinsChanged?: () => void }

const MODES: Array<{ key: Modes5Mode; title: string; desc: string }> = [
  { key: 'reading', title: 'อ่านจับใจความแข่งเวลา', desc: 'อ่านบทความไทย/อังกฤษ 3 เรื่อง เรื่องละ 3 คำถาม' },
  { key: 'fraction', title: 'เศษส่วนภาพ', desc: 'วงกลม แถบ และเส้นจำนวนเศษส่วน 10 ข้อ' },
  { key: 'history', title: 'เรียงเหตุการณ์ประวัติศาสตร์', desc: 'เรียงลำดับเหตุการณ์ไทย 8 ชุด' },
  { key: 'quest', title: 'เควสต์เนื้อเรื่อง 30 ด่าน', desc: 'ผจญภัย 6 ดินแดนวิชา บอสทุก 5 ด่าน' },
];

function FractionVisual({ visual }: { visual: NonNullable<Modes5Prompt['fraction']>['visual'] }) {
  const bars = [{ n: visual.numerator, d: visual.denominator },
    ...(visual.numerator2 !== undefined ? [{ n: visual.numerator2, d: visual.denominator2 ?? 1 }] : [])];
  if (visual.kind === 'pie' && bars.length === 1) {
    const { n, d } = bars[0];
    const slices = Array.from({ length: d }, (_, i) => {
      const a0 = (i / d) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / d) * Math.PI * 2 - Math.PI / 2;
      const x0 = 60 + 52 * Math.cos(a0), y0 = 60 + 52 * Math.sin(a0);
      const x1 = 60 + 52 * Math.cos(a1), y1 = 60 + 52 * Math.sin(a1);
      return <path key={i} d={`M60 60 L${x0} ${y0} A52 52 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1} Z`}
        fill={i < n ? '#f59e0b' : '#e2e8f0'} stroke="#334155" strokeWidth="1.5" />;
    });
    return <svg viewBox="0 0 120 120" className="mx-auto h-36 w-36" role="img" aria-label={`วงกลมระบาย ${n} จาก ${d} ส่วน`}>{slices}</svg>;
  }
  if (visual.kind === 'numberline' && bars.length === 1) {
    const { n, d } = bars[0];
    return (
      <svg viewBox="0 0 320 70" className="mx-auto w-full max-w-md" role="img" aria-label={`เส้นจำนวนจุดที่ ${n} จาก ${d} ส่วน`}>
        <line x1="20" y1="35" x2="300" y2="35" stroke="#334155" strokeWidth="3" />
        {Array.from({ length: d + 1 }, (_, i) => (
          <g key={i}><line x1={20 + (280 * i) / d} y1="25" x2={20 + (280 * i) / d} y2="45" stroke="#334155" strokeWidth="2" />
          <text x={20 + (280 * i) / d} y="64" textAnchor="middle" fontSize="11">{i === 0 ? '0' : i === d ? '1' : `${i}/${d}`}</text></g>
        ))}
        <circle cx={20 + (280 * n) / d} cy="35" r="8" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <div className="mx-auto w-full max-w-md space-y-3">
      {bars.map((b, bi) => (
        <div key={bi} className="flex overflow-hidden rounded-lg border-2 border-slate-700" role="img" aria-label={`แถบระบาย ${b.n} จาก ${b.d} ส่วน`}>
          {Array.from({ length: b.d }, (_, i) => (
            <div key={i} className={`h-10 flex-1 border-r border-slate-500 last:border-r-0 ${i < b.n ? 'bg-amber-400' : 'bg-slate-200'}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export const GameModes5Panel: React.FC<Props> = ({ onCoinsChanged }) => {
  const [mode, setMode] = useState<Modes5Mode | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes5Prompt | null>(null);
  const [feedback, setFeedback] = useState<Modes5AnswerResult | null>(null);
  const [summary, setSummary] = useState<Modes5Summary | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [typed, setTyped] = useState('');
  const [order, setOrder] = useState<string[]>([]);
  const [questMap, setQuestMap] = useState<QuestMap | null>(null);
  const timerRef = useRef<number | null>(null);

  const loadQuest = useCallback(async () => {
    try { setQuestMap(await fetchQuestMap()); } catch { /* แสดงตอนกดเริ่มแทน */ }
  }, []);
  useEffect(() => { void loadQuest(); }, [loadQuest]);

  useEffect(() => {
    if (!prompt || feedback || summary) return;
    setTimeLeft(prompt.timeLeftSec);
    timerRef.current = window.setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [prompt, feedback, summary]);

  const start = async (m: Modes5Mode, stage?: number) => {
    setBusy(true); setError(''); setFeedback(null); setSummary(null); setTyped(''); setOrder([]);
    try {
      const r = await startModes5Run(m, stage);
      setMode(m); setRunId(r.runId); setPrompt(r.prompt);
      playMatchStartSound();
    } catch (e) { setError(e instanceof Error ? e.message : 'เริ่มเกมไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const submit = async (body: { choiceIndex?: number; text?: string; order?: string[] }) => {
    if (!runId || !prompt || busy) return;
    setBusy(true);
    try {
      const r = await answerModes5(runId, { index: prompt.index, ...body });
      if (r.correct) playCorrectChime(); else if (r.timeout) playTimeoutSound(); else playWrongBuzz();
      setFeedback(r); setTyped(''); setOrder([]);
      if (r.finished && r.summary) {
        setSummary(r.summary);
        if (r.summary.coinsGranted > 0) playCoinCollect();
        if (r.summary.quest?.passed) playVictoryFanfare();
        onCoinsChanged?.(); void loadQuest();
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'ส่งคำตอบไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const next = () => {
    playClickSound();
    if (feedback?.nextPrompt) { setPrompt(feedback.nextPrompt); setFeedback(null); }
  };

  const advanceReading = async () => {
    if (!runId || !prompt || busy) return;
    setBusy(true);
    try { const r = await advanceModes5Run(runId, prompt.index); setPrompt(r.prompt); playClickSound(); }
    catch (e) { setError(e instanceof Error ? e.message : 'ยังตอบไม่ได้'); }
    finally { setBusy(false); }
  };

  const quit = async () => {
    if (runId) { try { await abandonModes5Run(runId); } catch { /* ignore */ } }
    setMode(null); setRunId(null); setPrompt(null); setFeedback(null); setSummary(null); setError('');
    void loadQuest();
  };

  if (!mode || (!prompt && !summary)) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold">โหมดผจญภัยความรู้</h3><GameSoundToggle /></div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {MODES.filter((m) => m.key !== 'quest').map((m) => (
            <button key={m.key} disabled={busy} onClick={() => void start(m.key)}
              className="rounded-xl border-2 border-indigo-200 bg-indigo-50 p-4 text-left hover:border-indigo-400 disabled:opacity-50">
              <span className="block font-bold text-indigo-900">{m.title}</span>
              <span className="text-sm text-slate-600">{m.desc}</span>
            </button>
          ))}
        </div>
        <div className="rounded-xl border-2 border-amber-200 bg-amber-50 p-4">
          <h4 className="font-bold text-amber-900">เควสต์เนื้อเรื่อง 30 ด่าน · 6 ดินแดนวิชา</h4>
          <p className="mb-3 text-sm text-slate-600">ผ่านด่านด้วยคำตอบถูกอย่างน้อย 4 จาก 5 ข้อ บอสประจำดินแดนทุกด่านที่ 5 ปลดล็อกเรียงลำดับ</p>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
            {(questMap?.stages ?? Array.from({ length: 30 }, (_, i) => ({ stage: i + 1, status: i === 0 ? 'unlocked' as const : 'locked' as const, boss: (i + 1) % 5 === 0, titleTh: '', storyTh: '', landNameTh: '' }))).map((s) => (
              <button key={s.stage} disabled={busy || s.status === 'locked'} title={s.titleTh}
                onClick={() => void start('quest', s.stage)}
                className={`rounded-lg py-2 text-sm font-bold ${s.status === 'cleared' ? 'bg-emerald-500 text-white' : s.status === 'unlocked' ? 'bg-amber-400 text-amber-950 hover:bg-amber-300' : 'bg-slate-200 text-slate-400'}`}>
                {s.boss ? '★' : ''}{s.stage}
              </button>
            ))}
          </div>
          {questMap && <p className="mt-2 text-xs text-slate-500">ผ่านแล้ว {questMap.clearedStages.length}/30 ด่าน · ด่านล่าสุดที่ปลดล็อก {questMap.unlockedStage}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{MODES.find((m) => m.key === mode)?.title}</h3>
        <div className="flex items-center gap-3 text-sm font-semibold">
          {prompt && <span>ข้อ {Math.min(prompt.index + 1, prompt.totalRounds)}/{prompt.totalRounds} · คะแนน {prompt.score} · เวลา {timeLeft} วิ</span>}
          <GameSoundToggle />
          <button onClick={() => void quit()} className="rounded-lg bg-slate-200 px-3 py-1">ออก</button>
        </div>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {summary ? (
        <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 p-5 text-center">
          <p className="text-2xl font-bold">{summary.quest ? (summary.quest.passed ? 'ผ่านด่านแล้ว!' : 'ยังผ่านด่านไม่ได้ ลองอีกครั้งนะ') : 'จบเกม!'}</p>
          <p className="mt-2">ตอบถูก {summary.correct}/{summary.answered} ข้อ · คะแนน {summary.score}</p>
          <p className="mt-1 font-semibold text-amber-700">+{summary.coinsGranted} เหรียญ · +{summary.xpGranted} XP</p>
          <p className="mt-1 text-sm text-slate-600">{summary.rewardNoteTh}</p>
          <button onClick={() => void quit()} className="mt-4 rounded-lg bg-emerald-600 px-5 py-2 font-bold text-white">กลับไปเลือกโหมด</button>
        </div>
      ) : feedback ? (
        <div className={`rounded-xl border-2 p-5 ${feedback.correct ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50'}`}>
          <p className="text-xl font-bold">{feedback.correct ? `ถูกต้อง! +${feedback.points} คะแนน` : feedback.timeout ? 'หมดเวลา!' : 'ยังไม่ถูก'}</p>
          <p className="mt-2 text-sm"><span className="font-semibold">เฉลย:</span> {feedback.correctAnswerTh}</p>
          <p className="mt-1 text-sm text-slate-600">{feedback.explanationTh}</p>
          <button onClick={next} className="mt-4 rounded-lg bg-indigo-600 px-5 py-2 font-bold text-white">ข้อต่อไป</button>
        </div>
      ) : prompt?.reading?.phase === 'read' ? (
        <div className="rounded-xl border-2 border-sky-200 bg-sky-50 p-5">
          <p className="text-sm font-semibold text-sky-700">เรื่องที่ {prompt.reading.passageNumber}/{prompt.reading.totalPassages} · อ่านให้จบก่อนตอบ (อย่างน้อย {prompt.reading.minReadSec} วินาที)</p>
          <h4 className="mt-2 text-lg font-bold">{prompt.reading.title}</h4>
          <p className="mt-2 whitespace-pre-line leading-relaxed">{prompt.reading.passage}</p>
          <button disabled={busy} onClick={() => void advanceReading()} className="mt-4 rounded-lg bg-sky-600 px-5 py-2 font-bold text-white disabled:opacity-50">อ่านจบแล้ว ตอบคำถาม</button>
        </div>
      ) : prompt ? (
        <div className="rounded-xl border-2 border-indigo-200 bg-white p-5">
          {prompt.reading && <>
            <p className="text-sm text-slate-500">{prompt.reading.title} · คำถาม {prompt.reading.questionNumber}/3</p>
            <p className="mt-2 text-lg font-semibold">{prompt.reading.question}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {(prompt.reading.choices ?? []).map((c, i) => (
                <button key={i} disabled={busy} onClick={() => void submit({ choiceIndex: i })} className="rounded-lg border-2 border-slate-200 p-3 text-left hover:border-indigo-400 disabled:opacity-50">{c}</button>
              ))}
            </div>
          </>}
          {prompt.fraction && <>
            <FractionVisual visual={prompt.fraction.visual} />
            <p className="mt-3 text-center text-lg font-semibold">{prompt.fraction.questionTh}</p>
            {prompt.fraction.answerType === 'typed' ? (
              <div className="mx-auto mt-4 flex max-w-sm gap-2">
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="เช่น 3/4"
                  className="w-full rounded-lg border-2 border-slate-300 px-3 py-2 text-center text-lg" />
                <button disabled={busy || !typed.trim()} onClick={() => void submit({ text: typed })} className="rounded-lg bg-indigo-600 px-5 font-bold text-white disabled:opacity-50">ตอบ</button>
              </div>
            ) : (
              <div className="mx-auto mt-4 grid max-w-md grid-cols-2 gap-2">
                {prompt.fraction.choices.map((c, i) => (
                  <button key={i} disabled={busy} onClick={() => void submit({ choiceIndex: i })} className="rounded-lg border-2 border-slate-200 p-3 text-lg font-bold hover:border-indigo-400 disabled:opacity-50">{c}</button>
                ))}
              </div>
            )}
          </>}
          {prompt.history && <>
            <p className="text-lg font-semibold">{prompt.history.title}</p>
            <p className="text-sm text-slate-500">แตะเหตุการณ์ตามลำดับจากเกิดก่อนไปเกิดหลังสุด แตะซ้ำเพื่อถอดออก</p>
            <div className="mt-3 space-y-2">
              {order.map((id, i) => {
                const ev = prompt.history!.events.find((e) => e.id === id);
                return <button key={id} onClick={() => setOrder(order.filter((x) => x !== id))} className="block w-full rounded-lg bg-indigo-600 p-3 text-left font-semibold text-white">{i + 1}. {ev?.label}</button>;
              })}
              {prompt.history.events.filter((e) => !order.includes(e.id)).map((e) => (
                <button key={e.id} onClick={() => { playClickSound(); setOrder([...order, e.id]); }} className="block w-full rounded-lg border-2 border-slate-200 p-3 text-left hover:border-indigo-400">{e.label}</button>
              ))}
            </div>
            <button disabled={busy || order.length !== prompt.history.events.length} onClick={() => void submit({ order })}
              className="mt-4 rounded-lg bg-indigo-600 px-5 py-2 font-bold text-white disabled:opacity-50">ส่งลำดับ</button>
          </>}
          {prompt.quest && <>
            <p className="text-sm font-semibold text-amber-700">{prompt.quest.landNameTh} · ด่าน {prompt.quest.stage}{prompt.quest.boss ? ' · บอส!' : ''}</p>
            <p className="mt-1 text-sm text-slate-600">{prompt.quest.storyTh}</p>
            <p className="mt-3 text-lg font-semibold">{prompt.quest.stem}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {prompt.quest.choices.map((c, i) => (
                <button key={i} disabled={busy} onClick={() => void submit({ choiceIndex: i })} className="rounded-lg border-2 border-slate-200 p-3 text-left hover:border-amber-400 disabled:opacity-50">{c}</button>
              ))}
            </div>
          </>}
        </div>
      ) : null}
    </div>
  );
};
