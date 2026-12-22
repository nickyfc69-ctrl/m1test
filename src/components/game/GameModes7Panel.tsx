import React, { useEffect, useRef, useState } from 'react';
import {
  abandonModes7Run, answerModes7, startModes7Run,
  type Modes7AnswerResult, type Modes7Mode, type Modes7Prompt, type Modes7Summary, type Modes7Visual,
} from '../../lib/gameModes7Client';
import { playClickSound, playCoinCollect, playCorrectChime, playMatchStartSound, playTimeoutSound, playVictoryFanfare, playWrongBuzz } from '../../lib/gameSoundFx';
import GameSoundToggle from './GameSoundToggle';

/** โจทย์ปัญหาคณิตขั้นตอน / วิทยาศาสตร์ภาพ / อังกฤษสนทนา / สังคมพลเมือง — เซิร์ฟเวอร์ตัดสินทั้งหมด */
interface Props { userId: string; studentName: string; onCoinsChanged?: () => void }

const MODES: Array<{ key: Modes7Mode; title: string; desc: string }> = [
  { key: 'wordproblem', title: 'โจทย์ปัญหาคณิตขั้นตอน', desc: 'เลือกวิธีตั้งสมการก่อน แล้วคำนวณคำตอบ 10 ข้อ' },
  { key: 'sciencevisual', title: 'วิทยาศาสตร์ภาพ', desc: 'วงจรไฟฟ้า ร่างกาย ห่วงโซ่อาหาร วัฏจักรน้ำ 10 ข้อ' },
  { key: 'dialogue', title: 'อังกฤษสนทนา', desc: 'เลือกคำตอบบทสนทนาที่เหมาะที่สุดตามสถานการณ์ 10 ข้อ' },
  { key: 'civics', title: 'สังคมพลเมือง', desc: 'พลเมือง เศรษฐกิจพอเพียง ศาสนาและวัฒนธรรม 10 ข้อ' },
];

function CircuitVisual({ visual }: { visual: Modes7Visual }) {
  const comps = visual.components ?? [];
  const closed = comps.some((c) => c.includes('closed'));
  const open = comps.some((c) => c.includes('open'));
  const bulbs = Math.max(1, Math.min(4, visual.bulbs ?? comps.filter((c) => c.includes('bulb')).length ?? 1));
  const lit = closed && !open;
  return (
    <svg viewBox="0 0 320 170" className="mx-auto w-full max-w-md" role="img" aria-label="วงจรไฟฟ้า">
      <rect x="40" y="35" width="240" height="100" fill="none" stroke="#94a3b8" strokeWidth="3" rx="6" />
      {/* battery */}
      <g>
        <rect x="130" y="122" width="26" height="26" fill="#f59e0b" rx="3" />
        <rect x="162" y="128" width="8" height="14" fill="#f59e0b" />
        <text x="143" y="162" textAnchor="middle" fontSize="12" fill="currentColor">ถ่านไฟฉาย</text>
      </g>
      {/* switch */}
      <g>
        <circle cx="80" cy="35" r="5" fill="#e2e8f0" />
        <circle cx="120" cy="35" r="5" fill="#e2e8f0" />
        <line x1="80" y1="35" x2={open ? 112 : 120} y2={open ? 12 : 35} stroke="#38bdf8" strokeWidth="4" />
        <text x="100" y="22" textAnchor="middle" fontSize="12" fill="currentColor">สวิตช์{open ? 'เปิด' : 'ปิด'}</text>
      </g>
      {/* bulbs */}
      {Array.from({ length: bulbs }, (_, i) => {
        const x = bulbs === 1 ? 280 : 280;
        const y = bulbs === 1 ? 85 : 55 + i * (60 / Math.max(1, bulbs - 1));
        return (
          <g key={i}>
            {lit && <circle cx={x} cy={y} r="24" fill="#fde047" opacity="0.35" />}
            <circle cx={x} cy={y} r="15" fill={lit ? '#fde047' : '#475569'} stroke="#e2e8f0" strokeWidth="2" />
            <path d={`M${x - 6} ${y + 6} L${x} ${y - 6} L${x + 6} ${y + 6}`} fill="none" stroke="#92400e" strokeWidth="2" />
          </g>
        );
      })}
      <text x="280" y="162" textAnchor="middle" fontSize="12" fill="currentColor">หลอดไฟ {bulbs} ดวง{visual.arrangement === 'parallel' ? ' (ขนาน)' : visual.arrangement === 'series' ? ' (อนุกรม)' : ''}</text>
    </svg>
  );
}

const ORGAN_POS: Record<string, { x: number; y: number; label: string }> = {
  brain: { x: 100, y: 28, label: 'สมอง' }, heart: { x: 92, y: 82, label: 'หัวใจ' },
  lungs: { x: 112, y: 82, label: 'ปอด' }, liver: { x: 112, y: 108, label: 'ตับ' },
  stomach: { x: 90, y: 110, label: 'กระเพาะอาหาร' }, kidney: { x: 100, y: 126, label: 'ไต' },
  bones: { x: 72, y: 150, label: 'กระดูก' }, muscles: { x: 128, y: 150, label: 'กล้ามเนื้อ' },
};
function BodyVisual({ visual }: { visual: Modes7Visual }) {
  const organ = String(visual.organ ?? visual.highlight ?? 'heart');
  const pos = ORGAN_POS[organ] ?? ORGAN_POS.heart;
  return (
    <svg viewBox="0 0 200 230" className="mx-auto h-56" role="img" aria-label="ร่างกายมนุษย์">
      <circle cx="100" cy="28" r="20" fill="#fca5a555" stroke="#fca5a5" strokeWidth="2" />
      <rect x="72" y="52" width="56" height="84" rx="18" fill="#38bdf833" stroke="#38bdf8" strokeWidth="2" />
      <line x1="72" y1="66" x2="42" y2="118" stroke="#38bdf8" strokeWidth="8" strokeLinecap="round" />
      <line x1="128" y1="66" x2="158" y2="118" stroke="#38bdf8" strokeWidth="8" strokeLinecap="round" />
      <line x1="86" y1="136" x2="78" y2="205" stroke="#38bdf8" strokeWidth="9" strokeLinecap="round" />
      <line x1="114" y1="136" x2="122" y2="205" stroke="#38bdf8" strokeWidth="9" strokeLinecap="round" />
      <circle cx={pos.x} cy={pos.y} r="13" fill="#f59e0b" stroke="#fff7ed" strokeWidth="2">
        <animate attributeName="r" values="11;15;11" dur="1.2s" repeatCount="indefinite" />
      </circle>
      <text x="100" y="226" textAnchor="middle" fontSize="12" fill="currentColor">จุดสีส้มคืออวัยวะที่ถาม</text>
    </svg>
  );
}

function FoodChainVisual({ visual }: { visual: Modes7Visual }) {
  const chain = visual.chain ?? [];
  return (
    <div className="flex flex-wrap items-center justify-center gap-2" role="img" aria-label={`ห่วงโซ่อาหาร ${chain.join(' ไป ')}`}>
      {chain.map((c, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="text-xl font-bold text-amber-400">→</span>}
          <span className="rounded-xl border border-emerald-400/60 bg-emerald-500/10 px-3 py-2 font-bold">{c}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

const STAGE_TH: Record<string, string> = {
  evaporation: 'การระเหย', condensation: 'การควบแน่น', precipitation: 'ฝนตก', collection: 'การรวมตัวของน้ำ',
};
function WaterCycleVisual({ visual }: { visual: Modes7Visual }) {
  const stage = String(visual.stage ?? 'evaporation');
  const hl = (s: string) => (stage === s ? '#f59e0b' : '#38bdf8');
  return (
    <svg viewBox="0 0 320 190" className="mx-auto w-full max-w-md" role="img" aria-label="วัฏจักรน้ำ">
      <circle cx="282" cy="34" r="20" fill="#fde047" stroke="#f59e0b" strokeWidth="2" />
      <ellipse cx="110" cy="42" rx="52" ry="20" fill={stage === 'condensation' ? '#f59e0b88' : '#e2e8f088'} />
      <ellipse cx="150" cy="34" rx="38" ry="17" fill={stage === 'condensation' ? '#f59e0b88' : '#e2e8f088'} />
      <polygon points="10,150 80,78 140,150" fill="#34d39966" stroke="#34d399" strokeWidth="2" />
      <rect x="0" y="150" width="320" height="34" fill={stage === 'collection' ? '#f59e0b66' : '#0ea5e966'} />
      <path d="M215 148 C 225 110, 205 92, 168 62" fill="none" stroke={hl('evaporation')} strokeWidth={stage === 'evaporation' ? 5 : 3} strokeDasharray="6 4" />
      <text x="238" y="105" fontSize="12" fill={hl('evaporation')}>ระเหย ↑</text>
      {[70, 95, 120].map((x) => (
        <line key={x} x1={x} y1="66" x2={x - 8} y2="104" stroke={hl('precipitation')} strokeWidth={stage === 'precipitation' ? 4 : 2} />
      ))}
      <text x="52" y="122" fontSize="12" fill={hl('precipitation')}>ฝนตก</text>
      <text x="110" y="24" textAnchor="middle" fontSize="12" fill={hl('condensation')}>เมฆ</text>
      <text x="225" y="172" fontSize="12" fill={hl('collection')}>แหล่งน้ำ</text>
      <text x="160" y="188" textAnchor="middle" fontSize="12" fontWeight="bold" fill="#f59e0b">ขั้นที่เน้น: {STAGE_TH[stage] ?? stage}</text>
    </svg>
  );
}

function ScienceVisual({ kind, visual }: { kind?: string; visual?: Modes7Visual }) {
  if (!visual) return null;
  if (kind === 'circuit') return <CircuitVisual visual={visual} />;
  if (kind === 'body') return <BodyVisual visual={visual} />;
  if (kind === 'foodchain') return <FoodChainVisual visual={visual} />;
  if (kind === 'watercycle') return <WaterCycleVisual visual={visual} />;
  return null;
}

export const GameModes7Panel: React.FC<Props> = ({ onCoinsChanged }) => {
  const [mode, setMode] = useState<Modes7Mode | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Modes7Prompt | null>(null);
  const [feedback, setFeedback] = useState<Modes7AnswerResult | null>(null);
  const [phaseNote, setPhaseNote] = useState('');
  const [summary, setSummary] = useState<Modes7Summary | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prompt || feedback || summary) return;
    setTimeLeft(prompt.timeLeftSec);
    timerRef.current = window.setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [prompt, feedback, summary]);

  const start = async (m: Modes7Mode) => {
    setBusy(true); setError(''); setFeedback(null); setSummary(null); setPhaseNote('');
    try {
      const r = await startModes7Run(m);
      setMode(m); setRunId(r.runId); setPrompt(r.prompt);
      playMatchStartSound();
    } catch (e) { setError(e instanceof Error ? e.message : 'เริ่มเกมไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  const submit = async (choiceIndex: number) => {
    if (!runId || !prompt || busy) return;
    setBusy(true);
    try {
      const r = await answerModes7(runId, { index: prompt.index, phase: prompt.phase, choiceIndex });
      if (r.phaseResult) {
        if (r.equationCorrect) { playCorrectChime(); setPhaseNote('วิธีคิดถูกต้อง +50 แต้ม ตอนนี้คำนวณคำตอบ'); }
        else { playWrongBuzz(); setPhaseNote('วิธีคิดยังไม่ถูก ลองคำนวณคำตอบต่อ เฉลยวิธีคิดจะแสดงหลังจบข้อ'); }
        if (r.nextPrompt) setPrompt(r.nextPrompt);
      } else {
        if (r.correct) playCorrectChime(); else if (r.timeout) playTimeoutSound(); else playWrongBuzz();
        setFeedback(r); setPhaseNote('');
        if (r.finished && r.summary) {
          setSummary(r.summary);
          if (r.summary.coinsGranted > 0) playCoinCollect();
          if (r.summary.correct >= 7) playVictoryFanfare();
          onCoinsChanged?.();
        }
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
    if (runId && !summary) { try { await abandonModes7Run(runId); } catch { /* ignore */ } }
    setMode(null); setRunId(null); setPrompt(null); setFeedback(null); setSummary(null); setPhaseNote('');
  };

  if (!mode || !prompt) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold">โจทย์ปัญหา & วิทย์ภาพ & สนทนา & พลเมือง</h3><GameSoundToggle /></div>
        {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-red-300">{error}</p>}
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
          {summary.equationCorrectCount !== undefined && <p>ตั้งสมการถูก {summary.equationCorrectCount}/{summary.totalRounds} ข้อ</p>}
          <p>{summary.rewardNoteTh}</p>
          <div className="flex justify-center gap-2">
            <button className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900" onClick={() => mode && void start(mode)}>เล่นอีกครั้ง</button>
            <button className="rounded-lg border border-slate-500 px-4 py-2" onClick={() => void quit()}>กลับเมนูโหมด</button>
          </div>
        </div>
      ) : feedback ? (
        <div className={`space-y-2 rounded-xl border p-4 ${feedback.correct ? 'border-emerald-400/60' : 'border-red-400/60'}`}>
          <p className="font-bold">{feedback.correct ? `ถูกต้อง +${feedback.points} แต้ม` : feedback.timeout ? 'หมดเวลา' : feedback.flagged ? 'ตอบเร็วผิดปกติ นับเป็นผิด' : 'ยังไม่ถูก'}</p>
          {feedback.equationCorrect !== undefined && feedback.equationCorrect !== null && (
            <p className="text-sm">ขั้นตั้งสมการ: {feedback.equationCorrect ? 'ถูกต้อง' : 'ยังไม่ถูก'}</p>
          )}
          <p>เฉลย: {feedback.correctAnswerTh}</p>
          <p className="text-sm opacity-90">{feedback.explanationTh}</p>
          {!feedback.finished && <button className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-slate-900" onClick={next}>ข้อถัดไป</button>}
        </div>
      ) : item && (
        <div className="space-y-3">
          {item.topic && <p className="text-sm opacity-80">{item.topic}</p>}
          {item.situationTh && <p className="rounded-lg bg-slate-500/10 px-3 py-2 text-sm">{item.situationTh}</p>}
          {item.dialogueEn && <p className="whitespace-pre-line rounded-lg bg-sky-500/10 px-3 py-2 font-medium">{item.dialogueEn}</p>}
          <ScienceVisual kind={item.visualKind} visual={item.visual} />
          {item.phaseLabelTh && <p className="font-bold text-amber-400">{item.phaseLabelTh}</p>}
          {phaseNote && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm">{phaseNote}</p>}
          <p className="text-lg font-semibold">{item.questionTh}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {item.choices.map((c, i) => (
              <button key={i} disabled={busy} onClick={() => void submit(i)}
                className="rounded-xl border border-slate-600/60 px-4 py-3 text-left transition hover:border-amber-400 disabled:opacity-50">
                {['ก', 'ข', 'ค', 'ง'][i]}. {c}
              </button>
            ))}
          </div>
          <button className="text-sm opacity-70 underline" onClick={() => void quit()}>ออกจากรอบ</button>
        </div>
      )}
    </div>
  );
};
