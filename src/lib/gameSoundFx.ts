/**
 * Synthesized Web Audio API Game Sound Effects for Smart M.1 Exam Master.
 * Zero external audio assets; respects user mute toggle and browser autoplay policies.
 */

const SOUND_PREF_KEY = 'smart_m1_game_sound_enabled_v1';
const VOLUME_PREF_KEY = 'smart_m1_game_sound_volume_v1';
const PREV_VOLUME_PREF_KEY = 'smart_m1_game_sound_prev_volume_v1';
export const DEFAULT_GAME_SOUND_VOLUME = 0.7;
export const GAME_SOUND_CHANGED_EVENT = 'smart-m1-game-sound-changed';
const lastPlayedAt = new Map<string, number>();
/** กันเสียงซ้ำรัว: คืน true ถ้าเล่นได้ */
function throttle(key: string, minGapMs: number): boolean {
  const now = Date.now();
  if (now - (lastPlayedAt.get(key) ?? 0) < minGapMs) return false;
  lastPlayedAt.set(key, now);
  return true;
}
function readStoredVolume(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null || raw.trim() === '') return null; // Number(null)===0 คือบั๊กเดิมที่ทำให้สไลเดอร์เป็น 0
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
  } catch { return null; }
}
function readSoundPref(): boolean {
  try { return window.localStorage.getItem(SOUND_PREF_KEY) !== 'false'; } catch { return true; }
}
export function getGameSoundVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_GAME_SOUND_VOLUME;
  const stored = readStoredVolume(VOLUME_PREF_KEY);
  if (stored === null) return DEFAULT_GAME_SOUND_VOLUME;
  // migrate สถานะเสียเดิม: เสียงเปิดแต่ระดับเสียง 0 (เกิดจากบั๊กค่าเริ่มต้น)
  if (stored === 0 && readSoundPref()) {
    const restored = readStoredVolume(PREV_VOLUME_PREF_KEY);
    const v = restored && restored > 0 ? restored : DEFAULT_GAME_SOUND_VOLUME;
    try { window.localStorage.setItem(VOLUME_PREF_KEY, String(v)); } catch {}
    return v;
  }
  return stored;
}
export function setGameSoundVolume(v: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.min(1, Math.max(0, v));
  try {
    const prev = readStoredVolume(VOLUME_PREF_KEY);
    if (clamped === 0 && prev && prev > 0) window.localStorage.setItem(PREV_VOLUME_PREF_KEY, String(prev));
    window.localStorage.setItem(VOLUME_PREF_KEY, String(clamped));
    // สไลเดอร์กับปุ่มต้องตรงกันเสมอ: 0 = ปิดเสียง, >0 = เปิดเสียง
    window.localStorage.setItem(SOUND_PREF_KEY, clamped > 0 ? 'true' : 'false');
  } catch {}
  window.dispatchEvent(new CustomEvent(GAME_SOUND_CHANGED_EVENT));
}

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!isGameSoundEnabled()) return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isGameSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  return readSoundPref() && getGameSoundVolume() > 0;
}

export function setGameSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (!enabled) {
      const cur = readStoredVolume(VOLUME_PREF_KEY);
      if (cur && cur > 0) window.localStorage.setItem(PREV_VOLUME_PREF_KEY, String(cur));
    } else if ((readStoredVolume(VOLUME_PREF_KEY) ?? 0) === 0) {
      // เปิดเสียงอีกครั้ง: คืนระดับเสียงเดิม หรือค่าเริ่มต้นถ้าไม่มี
      const prev = readStoredVolume(PREV_VOLUME_PREF_KEY);
      window.localStorage.setItem(VOLUME_PREF_KEY, String(prev && prev > 0 ? prev : DEFAULT_GAME_SOUND_VOLUME));
    }
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {}
  window.dispatchEvent(new CustomEvent(GAME_SOUND_CHANGED_EVENT));
  if (enabled) getAudioContext(); // resume ใน user gesture
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'triangle',
  gainPeak = 0.12
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak * getGameSoundVolume()), now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Ascending cheerful chime that scales pitch with combo streak. */
export function playCorrectChime(combo = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const idx = Math.min(pentatonic.length - 1, Math.max(0, combo - 1));
  const base = pentatonic[idx];
  playTone(ctx, base, 0, 0.14, 'triangle', 0.13);
  playTone(ctx, base * 1.25, 0.07, 0.2, 'sine', 0.12);
  if (combo >= 3) {
    playTone(ctx, base * 1.5, 0.14, 0.26, 'sine', 0.11);
  }
}

/** Punchy arcade impact when dealing damage to a Boss. */
export function playBossHit(isCritical = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, isCritical ? 220 : 170, 0, 0.11, 'sawtooth', isCritical ? 0.12 : 0.09);
  playTone(ctx, isCritical ? 880 : 660, 0.04, 0.18, 'triangle', 0.12);
  if (isCritical) {
    playTone(ctx, 1174.66, 0.11, 0.28, 'sine', 0.13);
  }
}

/** Gentle marimba-like descending tone when missing a question (encouraging, never harsh). */
export function playWrongBuzz(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 311.13, 0, 0.14, 'sine', 0.1);
  playTone(ctx, 246.94, 0.11, 0.22, 'sine', 0.1);
}

/** Magical arpeggio for activating 50:50, Heart/Time Boost, or Hint Radar. */
export function playPowerUpSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => playTone(ctx, n, i * 0.055, 0.18, 'sine', 0.1));
}

/** Crisp double-ping when claiming coins or chest rewards. */
export function playCoinCollect(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 987.77, 0, 0.09, 'sine', 0.11);
  playTone(ctx, 1318.51, 0.08, 0.24, 'sine', 0.12);
}

/** Bright celebratory 4-note fanfare when defeating a Boss or leveling up. */
export function playVictoryFanfare(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const melody = [
    { f: 523.25, t: 0.0, d: 0.14 },
    { f: 659.25, t: 0.13, d: 0.14 },
    { f: 783.99, t: 0.26, d: 0.14 },
    { f: 1046.5, t: 0.4, d: 0.42 },
  ];
  melody.forEach((m) => playTone(ctx, m.f, m.t, m.d, 'triangle', 0.13));
}

/** Soft clock tick for final 10 seconds in Speed Blitz. */
export function playTickUrgent(): void {
  if (!throttle('tick', 700)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 880, 0, 0.045, 'sine', 0.06);
}

/** Crisp tactile flick when tapping a Match Blitz card. */
export function playCardFlip(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 440, 0, 0.045, 'triangle', 0.065);
  playTone(ctx, 660, 0.025, 0.04, 'sine', 0.05);
}

/** Ascending xylophone combo chime for Speed Match pairs. */
export function playMatchCombo(combo = 1): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const base = 523.25 + Math.min(combo, 8) * 36;
  playTone(ctx, base, 0, 0.09, 'triangle', 0.11);
  playTone(ctx, base * 1.25, 0.065, 0.12, 'triangle', 0.12);
  if (combo >= 3) {
    playTone(ctx, base * 1.5, 0.13, 0.16, 'sine', 0.11);
  }
}

/** Sparkling arpeggio fanfare when opening a Treasure Chest. */
export function playChestOpen(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [440, 554.37, 659.25, 880, 1108.73];
  notes.forEach((f, i) => playTone(ctx, f, i * 0.07, 0.2, 'triangle', 0.11));
  playTone(ctx, 1318.51, 0.36, 0.35, 'sine', 0.12);
}

/** Cheerful double-chirp when feeding or petting the study companion. */
export function playPetHappy(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 698.46, 0, 0.08, 'sine', 0.09);
  playTone(ctx, 932.33, 0.08, 0.11, 'sine', 0.1);
  playTone(ctx, 1046.5, 0.17, 0.14, 'triangle', 0.085);
}

/** Heroic step-up sound when advancing a Tower floor (extra chord on Mini-Boss floors). */
export function playTowerFloorUp(isBossFloor = false): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (isBossFloor) {
    playTone(ctx, 392, 0, 0.12, 'triangle', 0.12);
    playTone(ctx, 523.25, 0.1, 0.14, 'triangle', 0.13);
    playTone(ctx, 659.25, 0.2, 0.16, 'triangle', 0.13);
    playTone(ctx, 783.99, 0.3, 0.28, 'sine', 0.14);
  } else {
    playTone(ctx, 493.88, 0, 0.08, 'triangle', 0.095);
    playTone(ctx, 659.25, 0.07, 0.14, 'triangle', 0.1);
  }
}


/** Descending three-note tone when losing a duel (gentle, encouraging). */
export function playLoseSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 392.0, 0, 0.18, 'triangle', 0.11);
  playTone(ctx, 329.63, 0.16, 0.18, 'triangle', 0.11);
  playTone(ctx, 261.63, 0.32, 0.34, 'sine', 0.11);
}

/** Short UI blip for button taps and menu selection. */
export function playClickSound(): void {
  if (!throttle('click', 60)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 660, 0, 0.05, 'triangle', 0.07);
  playTone(ctx, 880, 0.035, 0.06, 'sine', 0.055);
}

function playNoise(ctx: AudioContext, durationSec: number, gainPeak = 0.16, lowpassHz = 900): void {
  const now = ctx.currentTime;
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * durationSec)), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = lowpassHz;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak * getGameSoundVolume(), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  src.connect(filter); filter.connect(gain); gain.connect(ctx.destination); src.start(now);
}
/** หมดเวลา: นาฬิกาปลุกสั้น ๆ */
export function playTimeoutSound(): void { if (!throttle('timeout', 800)) return; const ctx = getAudioContext(); if (!ctx) return;
  [880, 880, 1174.66].forEach((f, i) => playTone(ctx, f, i * 0.13, 0.11, 'square', 0.055)); }
/** ตอบถูกต่อเนื่องตั้งแต่ 3 ข้อขึ้นไป */
export function playStreakSound(streak = 3): void { if (!throttle('streak', 500)) return; const ctx = getAudioContext(); if (!ctx) return;
  const base = 659.25 + Math.min(streak, 10) * 30;
  [1, 1.25, 1.5, 2].forEach((m, i) => playTone(ctx, base * m, i * 0.06, 0.16, 'triangle', 0.1)); }
/** เลเวลอัป */
export function playLevelUpSound(): void { const ctx = getAudioContext(); if (!ctx) return;
  [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => playTone(ctx, f, i * 0.09, 0.24, 'triangle', 0.12)); }
/** ซื้อของสำเร็จ: เครื่องคิดเงิน + เหรียญ */
export function playPurchaseSound(): void { const ctx = getAudioContext(); if (!ctx) return;
  playTone(ctx, 1567.98, 0, 0.08, 'sine', 0.1); playTone(ctx, 2093, 0.07, 0.16, 'sine', 0.09); playCoinCollect(); }
/** ผู้เล่นโดนบอสโจมตี */
export function playPlayerDamageSound(): void { if (!throttle('damage', 400)) return; const ctx = getAudioContext(); if (!ctx) return;
  playNoise(ctx, 0.16, 0.1, 700); playTone(ctx, 196, 0, 0.2, 'sawtooth', 0.08); playTone(ctx, 146.83, 0.1, 0.24, 'sawtooth', 0.07); }
/** ระเบิดทำงาน */
export function playExplosionSound(): void { if (!throttle('explosion', 1000)) return; const ctx = getAudioContext(); if (!ctx) return;
  playNoise(ctx, 0.7, 0.22, 500); playTone(ctx, 65.41, 0, 0.6, 'sine', 0.18); }
/** กู้ระเบิดสำเร็จ */
export function playDefuseSuccessSound(): void { const ctx = getAudioContext(); if (!ctx) return;
  [783.99, 987.77, 1174.66].forEach((f, i) => playTone(ctx, f, i * 0.1, 0.2, 'sine', 0.11)); window.setTimeout(playVictoryFanfare, 320); }
/** กู้ระเบิดพลาด/ตัดสายผิด */
export function playDefuseFailSound(): void { const ctx = getAudioContext(); if (!ctx) return;
  playTone(ctx, 440, 0, 0.12, 'square', 0.06); playTone(ctx, 349.23, 0.12, 0.16, 'square', 0.06); playExplosionSound(); }
/** เริ่มแมตช์/รอบใหม่ */
export function playMatchStartSound(): void { if (!throttle('matchStart', 1000)) return; const ctx = getAudioContext(); if (!ctx) return;
  [392, 523.25, 659.25].forEach((f, i) => playTone(ctx, f, i * 0.11, 0.16, 'triangle', 0.11));
  playTone(ctx, 783.99, 0.36, 0.3, 'triangle', 0.13); }
/** เสมอ */
export function playDrawSound(): void { const ctx = getAudioContext(); if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.2, 'triangle', 0.1); playTone(ctx, 523.25, 0.22, 0.32, 'triangle', 0.1); }
/** คู่แข่ง/เพื่อนเข้าห้อง */
export function playOpponentJoinedSound(): void { if (!throttle('joined', 1000)) return; const ctx = getAudioContext(); if (!ctx) return;
  playTone(ctx, 659.25, 0, 0.1, 'sine', 0.1); playTone(ctx, 987.77, 0.09, 0.18, 'sine', 0.1); }
/** เปลี่ยนข้อ/รอบ */
export function playRoundChangeSound(): void { if (!throttle('round', 600)) return; const ctx = getAudioContext(); if (!ctx) return;
  playTone(ctx, 587.33, 0, 0.07, 'triangle', 0.07); playTone(ctx, 880, 0.06, 0.1, 'sine', 0.07); }
