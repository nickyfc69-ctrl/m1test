import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  abandonModes6Run, answerModes6, fetchWeaknessProfile, startModes6Run,
  type Modes6AnswerResult, type Modes6Chart, type Modes6Mode, type Modes6Prompt,
  type Modes6Summary, type WeaknessProfile,
} from '../../lib/gameModes6Client';
import { playClickSound, playCoinCollect, playCorrectChime, playMatchStartSound, playTimeoutSound, playVictoryFanfare, playWrongBuzz } from '../../lib/gameSoundFx';
import GameSoundToggle from './GameSoundToggle';

/** ซ่อมจุดอ่อน / อ่านตารางกราฟ / เรขาคณิตภาพ / คำไทยสำนวน — เซิร์ฟเวอร์ตัดสินทั้งหมด */
interface Props { userId: string; studentName: string; onCoinsChanged?: () => void }

const MODES: Array<{ key: Modes6Mode; title: string; desc: string }> = [
  { key: 'remedial', title: 'ซ่อมจุดอ่อน', desc: 'เซิร์ฟเวอร์หาวิชา/หัวข้อที่อ่อนที่สุด แล้วจัดข้อสอบคลังหลักซ่อมตรงจุด 10 ข้อ' },
  { key: 'chart', title: 'อ่านตารางกราฟ', desc: 'กราฟแท่ง เส้น วงกลม และตาราง คณิต/วิทย์/สังคม 10 ข้อ' },
  { key: 'geometry', title: 'เรขาคณิตภาพ', desc: 'มุม เส้นรอบรูป พื้นที่ สมมาตร รูปคลี่ พิกัด 10 ข้อ' },
  { key: 'idiom', title: 'คำไทยสำนวน', desc: 'ความหมาย การใช้ และเติมคำในช่องว่าง 10 ข้อ' },
];
const COLORS = ['#f59e0b', '#38bdf8', '#34d399', '#f472b6', '#a78bfa', '#facc15'];

function ChartVisual({ chart }: { chart: Modes6Chart }) {
  const max = Math.max(...chart.values, 1);
  if (chart.kind === 'table') {
    return (
      <div className="mx-auto w-full max-w-md">
        <p className="mb-2 text-center font-bold">{chart.titleTh} ({chart.unitTh})</p>
        <table className="w-full overflow-hidden rounded-lg text-center">
          <thead><tr>{chart.labels.map((l) => <th key={l} className="bg-slate-700 px-2 py-2 text-white">{l}</th>)}</tr></thead>
          <tbody><tr>{chart.values.map((v, i) => <td key={i} className="bg-slate-100 px-2 py-2 font-bold text-slate-800">{v}</td>)}</tr></tbody>
        </table>
      </div>
    );
  }
  if (chart.kind === 'pie') {
    const total = chart.values.reduce((a, b) => a + b, 0) || 1;
    let acc = -Math.PI / 2;
    const slices = chart.values.map((v, i) => {
      const a0 = acc; const a1 = acc + (v / total) * Math.PI * 2; acc = a1;
      const x0 = 70 + 58 * Math.cos(a0), y0 = 70 + 58 * Math.sin(a0);
      const x1 = 70 + 58 * Math.cos(a1), y1 = 70 + 58 * Math.sin(a1);
      return <path key={i} d={`M70 70 L${x0} ${y0} A58 58 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1} Z`}
        fill={COLORS[i % COLORS.length]} stroke="#1e293b" strokeWidth="1.5" />;
    });
    return (
      <div className="text-center">
        <p className="mb-1 font-bold">{chart.titleTh} ({chart.unitTh})</p>
        <svg viewBox="0 0 140 140" className="mx-auto h-40 w-40" role="img" aria-label={chart.titleTh}>{slices}</svg>
        <div className="flex flex-wrap justify-center gap-2 text-sm">
          {chart.labels.map((l, i) => <span key={l}><span className="mr-1 inline-block h-3 w-3 rounded" style={{ background: COLORS[i % COLORS.length] }} />{l} {chart.values[i]}%</span>)}
        </div>
      </div>
    );
  }
  if (chart.kind === 'line') {
    const pts = chart.values.map((v, i) => `${30 + (260 * i) / Math.max(1, chart.values.length - 1)},${130 - (105 * v) / max}`).join(' ');
    return (
      <div className="text-center">
        <p className="mb-1 font-bold">{chart.titleTh} ({chart.unitTh})</p>
        <svg viewBox="0 0 320 160" className="mx-auto w-full max-w-md" role="img" aria-label={chart.titleTh}>
          <line x1="30" y1="130" x2="300" y2="130" stroke="#64748b" strokeWidth="2" />
          <polyline points={pts} fill="none" stroke="#38bdf8" strokeWidth="3" />
          {chart.values.map((v, i) => {
            const x = 30 + (260 * i) / Math.max(1, chart.values.length - 1), y = 130 - (105 * v) / max;
            return <g key={i}><circle cx={x} cy={y} r="5" fill="#f59e0b" />
              <text x={x} y={y - 10} textAnchor="middle" fontSize="11" fill="currentColor">{v}</text>
              <text x={x} y="150" textAnchor="middle" fontSize="11" fill="currentColor">{chart.labels[i]}</text></g>;
          })}
        </svg>
      </div>
    );
  }
  return (
    <div className="text-center">
      <p className="mb-1 font-bold">{chart.titleTh} ({chart.unitTh})</p>
      <svg viewBox="0 0 320 170" className="mx-auto w-full max-w-md" role="img" aria-label={chart.titleTh}>
        <line x1="20" y1="140" x2="310" y2="140" stroke="#64748b" strokeWidth="2" />
        {chart.values.map((v, i) => {
          const bw = 260 / chart.values.length, x = 30 + i * bw, h = (110 * v) / max;
          return <g key={i}>
            <rect x={x} y={140 - h} width={bw - 12} height={h} rx="4" fill={COLORS[i % COLORS.length]} />
            <text x={x + (bw - 12) / 2} y={132 - h} textAnchor="middle" fontSize="11" fill="currentColor">{v}</text>
            <text x={x + (bw - 12) / 2} y="158" textAnchor="middle" fontSize="11" fill="currentColor">{chart.labels[i]}</text>
          </g>;
        })}
      </svg>
    </div>
  );
}

function GeometryVisual({ visual }: { visual: NonNullable<Modes6Prompt['item']>['visual'] }) {
  if (!visual) return null;
  if (visual.kind === 'coordinate') {
    const x = visual.x ?? 0, y = visual.y ?? 0;
    return (
      <svg viewBox="0 0 200 200" className="mx-auto h-44 w-44" role="img" aria-label={`จุดพิกัด ${x}, ${y}`}>
        {Array.from({ length: 13 }, (_, i) => <line key={`v${i}`} x1={10 + i * 15} y1="10" x2={10 + i * 15} y2="190" stroke="#334155" strokeWidth="0.5" />)}
        {Array.from({ length: 13 }, (_, i) => <line key={`h${i}`} x1="10" y1={10 + i * 15} x2="190" y2={10 + i * 15} stroke="#334155" strokeWidth="0.5" />)}
        <line x1="100" y1="10" x2="100" y2="190" stroke="#94a3b8" strokeWidth="2" />
        <line x1="10" y1="100" x2="190" y2="100" stroke="#94a3b8" strokeWidth="2" />
        <circle cx={100 + x * 15} cy={100 - y * 15} r="6" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
        <text x={108 + x * 15} y={96 - y * 15} fontSize="13" fontWeight="bold" fill="currentColor">A</text>
      </svg>
    );
  }
  if (visual.kind === 'angle') {
    const a = visual.angleA ?? 30;
    const rad = (a * Math.PI) / 180;
    return (
      <svg viewBox="0 0 220 140" className="mx-auto w-full max-w-sm" role="img" aria-label={`มุม ${a} องศา`}>
        <line x1="30" y1="115" x2="200" y2="115" stroke="#94a3b8" strokeWidth="3" />
        <line x1="30" y1="115" x2={30 + 150 * Math.cos(rad)} y2={115 - 150 * Math.sin(rad)} stroke="#38bdf8" strokeWidth="3" />
        {visual.total === 90 && <line x1="30" y1="115" x2="30" y2="15" stroke="#94a3b8" strokeWidth="3" />}
        <text x="70" y="105" fontSize="14" fill="currentColor">{a}°</text>
        <text x="120" y="70" fontSize="16" fontWeight="bold" fill="#f59e0b">?</text>
      </svg>
    );
  }
  if (visual.shape === 'triangle') {
    return (
      <svg viewBox="0 0 220 140" className="mx-auto w-full max-w-sm" role="img" aria-label="สามเหลี่ยม">
        <polygon points="30,115 190,115 110,25" fill="#0ea5e955" stroke="#38bdf8" strokeWidth="3" />
        <line x1="110" y1="25" x2="110" y2="115" stroke="#f59e0b" strokeDasharray="5 4" strokeWidth="2" />
        <text x="95" y="135" fontSize="13" fill="currentColor">ฐาน {visual.w} ซม.</text>
        <text x="116" y="75" fontSize="13" fill="currentColor">สูง {visual.h} ซม.</text>
      </svg>
    );
  }
  if (visual.shape === 'rectangle') {
    return (
      <svg viewBox="0 0 220 140" className="mx-auto w-full max-w-sm" role="img" aria-label="สี่เหลี่ยมผืนผ้า">
        <rect x="40" y="30" width="140" height="80" rx="4" fill="#34d39955" stroke="#34d399" strokeWidth="3" />
        <text x="85" y="128" fontSize="13" fill="currentColor">{visual.w} ซม.</text>
        <text x="186" y="75" fontSize="13" fill="currentColor">{visual.h} ซม.</text>
      </svg>
    );
  }
  const sides = Math.max(3, visual.sides ?? visual.faces ?? 4);
  const pts = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
    return `${70 + 52 * Math.cos(a)},${70 + 52 * Math.sin(a)}`;
  }).join(' ');
  return (
    <div className="text-center">
      <svg viewBox="0 0 140 140" className="mx-auto h-36 w-36" role="img" aria-label={visual.shapeName ?? 'รูปเรขาคณิต'}>
        <polygon points={pts} fill="#a78bfa55" stroke="#a78bfa" strokeWidth="3" />
      </svg>
      {visual.shapeName && <p className="font-bold">{visual.shapeName}</p>}
    </div>
  );
}

export const GameModes6Panel: React.FC<Props> = ({ onCoinsChanged }) => {
  const [mode, setMode] = useState<Modes6Mode | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes6Prompt | null>(null);
  const [feedback, setFeedback] = useState<Modes6AnswerResult | null>(null);
  const [summary, setSummary] = useState<Modes6Summary | null>(null);
  const [profile, setProfile] = useState<WeaknessProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [typed, setTyped] = useState('');
  const timerRef = useRef<number | null>(null);

  const loadProfile = useCallback(async () => {
    try { setProfile(await fetchWeaknessProfile()); } catch { /* แสดงตอนกดเริ่มแทน */ }
  }, []);
  useEffect(() => { void loadProfile(); }, [loadProfile]);

  useEffect(() => {
    if (!prompt || feedback || summary) return;
    setTimeLeft(prompt.timeLeftSec);
    timerRef.current = window.setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [prompt, feedback, summary]);

  const start = async (m: Modes6Mode) => {
    setBusy(true); setError(''); setFeedback(null); setSummary(null); setTyped('');
    try {
      const r = await startModes6Run(m);
      setMode(m); setRunId(r.runId); setPrompt(r.prompt);
      playMatchStartSound();
    } catch (e) { setError(e instanceof Error ? e.message : 'เริ่มเกมไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const submit = async (body: { choiceIndex?: number; text?: string }) => {
    if (!runId || !prompt || busy) return;
    setBusy(true);
    try {
      const r = await answerModes6(runId, { index: prompt.index, ...body });
      if (r.correct) playCorrectChime(); else if (r.timeout) playTimeoutSound(); else playWrongBuzz();
      setFeedback(r); setTyped('');
      if (r.finished && r.summary) {
        setSummary(r.summary);
        if (r.summary.coinsGranted > 0) playCoinCollect();
        if (r.summary.correct >= 7) playVictoryFanfare();
        onCoinsChanged?.(); void loadProfile();
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'ส่งคำตอบไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const next = () => {
    playClickSound();
    if (feedback?.nextPrompt) { setPrompt(feedback.nextPrompt); setFeedback(null); }
  };
  const quit = async () => {
    playClickSound();
    if (runId && !summary) { try { await abandonModes6Run(runId); } catch { /* ignore */ } }
    setMode(null); setRunId(null); setPrompt(null); setFeedback(null); setSummary(null);
    void loadProfile();
  };

  if (!mode || !prompt) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold">ซ่อมจุดอ่อน & กราฟ & เรขาคณิต & สำนวน</h3><GameSoundToggle /></div>
        {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-red-300">{error}</p>}
        {profile && (
          <div className="rounded-xl border border-slate-600/50 p-3">
            <p className="font-bold">แผนที่จุดอ่อนของฉัน</p>
            {!profile.hasData
              ? <p className="text-sm opacity-80">ยังไม่มีข้อมูลผลสอบ เล่นโหมดซ่อมจุดอ่อนรอบแรกเป็นชุดวินิจฉัย แล้วระบบจะจำวิชาที่อ่อนให้</p>
              : (
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                  {profile.subjects.map((s) => (
                    <div key={s.subject} className="rounded-lg bg-slate-500/10 px-2 py-1">
                      {s.subjectTh}: {s.attempts ? `${Math.round(s.accuracy * 100)}% (${s.correct}/${s.attempts})` : 'ยังไม่มีข้อมูล'}
                    </div>
                  ))}
                </div>
              )}
            {profile.weakestTopics.length > 0 && (
              <p className="mt-2 text-sm">หัวข้ออ่อนสุด: {profile.weakestTopics.slice(0, 3).map((t) => `${t.subjectTh}${t.topic ? `/${t.topic}` : ''} ${Math.round(t.accuracy * 100)}%`).join(' · ')}</p>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {MODES.map((m) => (
            <button key={m.key} disabled={busy} onClick={() => void start(m.key)}
              className="rounded-xl border border-slate-600/50 p-4 text-left transition hover:border-amber-400 disabled:opacity-50">
              <span className="font-bold">{m.title}</span>
              <span className="mt-1 block text-sm opacity-80">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const item = prompt.item;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{MODES.find((m) => m.key === mode)?.title} ข้อ {prompt.index + 1}/{prompt.totalRounds}</h3>
        <div className="flex items-center gap-3 text-sm">
          <span>คะแนน {prompt.score}</span><span>ถูก {prompt.correct}</span>
          <span className={timeLeft <= 5 ? 'font-bold text-red-400' : ''}>เวลา {timeLeft} วิ</span>
          <GameSoundToggle />
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded bg-slate-600/40">
        <div className="h-full bg-amber-400 transition-all" style={{ width: `${(prompt.answered / prompt.totalRounds) * 100}%` }} />
      </div>
      {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-red-300">{error}</p>}
      {summary ? (
        <div className="space-y-3 rounded-xl border border-amber-400/50 p-4 text-center">
          <p className="text-xl font-bold">จบรอบ ถูก {summary.correct}/{summary.totalRounds} ข้อ คะแนน {summary.score}</p>
          <p>{summary.rewardNoteTh}</p>
          {summary.improvement && summary.improvement.length > 0 && (
            <div className="space-y-1 text-left text-sm">
              <p className="font-bold">พัฒนาการจุดอ่อนรอบนี้</p>
              {summary.improvement.map((im) => (
                <p key={im.subjectTh}>{im.subjectTh}: ก่อนซ่อม {im.beforeAccuracyPct}% · รอบนี้ {im.runAccuracyPct}% ({im.runCorrect}/{im.runAnswered}) · สะสมล่าสุด {im.afterAccuracyPct}%</p>
              ))}
            </div>
          )}
          <div className="flex justify-center gap-2">
            <button className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900" onClick={() => mode && void start(mode)}>เล่นอีกครั้ง</button>
            <button className="rounded-lg border border-slate-500 px-4 py-2" onClick={() => void quit()}>กลับเมนูโหมด</button>
          </div>
        </div>
      ) : feedback ? (
        <div className={`space-y-2 rounded-xl border p-4 ${feedback.correct ? 'border-emerald-400/60' : 'border-red-400/60'}`}>
          <p className="font-bold">{feedback.correct ? `ถูกต้อง +${feedback.points} แต้ม` : feedback.timeout ? 'หมดเวลา' : feedback.flagged ? 'ตอบเร็วผิดปกติ นับเป็นผิด' : 'ยังไม่ถูก'}</p>
          <p>เฉลย: {feedback.correctAnswerTh}</p>
          <p className="text-sm opacity-90">{feedback.explanationTh}</p>
          {!feedback.finished && <button className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900" onClick={next}>ข้อถัดไป</button>}
        </div>
      ) : item && (
        <div className="space-y-3">
          {item.subjectTh && <p className="text-sm opacity-80">{item.subjectTh}{item.topic ? ` · ${item.topic}` : ''}{prompt.targetedSubjectsTh?.length ? ` · เป้าซ่อม: ${prompt.targetedSubjectsTh.join(', ')}` : ''}</p>}
          {item.chart && <ChartVisual chart={item.chart} />}
          {item.visual && <GeometryVisual visual={item.visual} />}
          <p className="text-lg font-semibold">{item.questionTh}</p>
          {item.answerType === 'typed' ? (
            <div className="flex gap-2">
              <input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric"
                className="w-40 rounded-lg border border-slate-500 bg-transparent px-3 py-2" placeholder="พิมพ์ตัวเลข" />
              <button disabled={busy || !typed.trim()} onClick={() => void submit({ text: typed })}
                className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900 disabled:opacity-50">ตอบ</button>
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {item.choices.map((c, i) => (
                <button key={i} disabled={busy} onClick={() => void submit({ choiceIndex: i })}
                  className="rounded-xl border border-slate-600/60 px-4 py-3 text-left transition hover:border-amber-400 disabled:opacity-50">
                  {['ก', 'ข', 'ค', 'ง'][i]}. {c}
                </button>
              ))}
            </div>
          )}
          <button className="text-sm opacity-70 underline" onClick={() => void quit()}>ออกจากรอบ</button>
        </div>
      )}
    </div>
  );
};
