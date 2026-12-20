export type EnglishAccent = 'en-US' | 'en-GB' | 'en-AU';
export type SpeechRateOption = 0.55 | 0.7 | 0.85 | 1.0 | 1.15;

export const SLOW_PACED_RATE = 0.6;

export interface EnglishAccentOption {
  value: EnglishAccent;
  shortLabel: string;
  labelTh: string;
  descriptionTh: string;
}

export const ENGLISH_ACCENT_OPTIONS: readonly EnglishAccentOption[] = [
  {
    value: 'en-US',
    shortLabel: 'US',
    labelTh: 'US อเมริกัน',
    descriptionTh: 'สำเนียงอเมริกัน (American English)',
  },
  {
    value: 'en-GB',
    shortLabel: 'UK',
    labelTh: 'UK อังกฤษ',
    descriptionTh: 'สำเนียงอังกฤษบริติช (British English)',
  },
  {
    value: 'en-AU',
    shortLabel: 'AU',
    labelTh: 'AU ออสฯ',
    descriptionTh: 'สำเนียงออสเตรเลีย (Australian English)',
  },
] as const;

export interface SpeechRateDescriptor {
  value: SpeechRateOption;
  label: string;
  captionTh: string;
}

export const SPEECH_RATE_OPTIONS: readonly SpeechRateDescriptor[] = [
  { value: 0.55, label: '0.55x', captionTh: 'ช้ามาก' },
  { value: 0.7, label: '0.7x', captionTh: 'ช้าชัด' },
  { value: 0.85, label: '0.85x', captionTh: 'ช้าเล็กน้อย' },
  { value: 1.0, label: '1.0x', captionTh: 'ปกติ' },
  { value: 1.15, label: '1.15x', captionTh: 'เร็ว' },
] as const;

export interface EnglishSpeechPrefs {
  accent: EnglishAccent;
  rate: SpeechRateOption;
}

const SPEECH_PREFS_STORAGE_KEY = 'smartm1_english_speech_prefs_v1';
const VALID_ACCENTS: ReadonlySet<string> = new Set(['en-US', 'en-GB', 'en-AU']);
const VALID_RATES: ReadonlySet<number> = new Set([0.55, 0.7, 0.85, 1.0, 1.15]);

export function loadEnglishSpeechPrefs(): EnglishSpeechPrefs {
  if (typeof window === 'undefined') {
    return { accent: 'en-US', rate: 1.0 };
  }
  try {
    const raw = window.localStorage.getItem(SPEECH_PREFS_STORAGE_KEY);
    if (!raw) return { accent: 'en-US', rate: 1.0 };
    const parsed = JSON.parse(raw) as Partial<EnglishSpeechPrefs>;
    const accent: EnglishAccent =
      typeof parsed.accent === 'string' && VALID_ACCENTS.has(parsed.accent)
        ? (parsed.accent as EnglishAccent)
        : 'en-US';
    const rate: SpeechRateOption =
      typeof parsed.rate === 'number' && VALID_RATES.has(parsed.rate)
        ? (parsed.rate as SpeechRateOption)
        : 1.0;
    return { accent, rate };
  } catch {
    return { accent: 'en-US', rate: 1.0 };
  }
}

export function saveEnglishSpeechPrefs(prefs: EnglishSpeechPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPEECH_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function getEnglishAccentShortLabel(accent: EnglishAccent): string {
  return ENGLISH_ACCENT_OPTIONS.find((o) => o.value === accent)?.shortLabel ?? 'US';
}

export function getEnglishAccentLabel(accent: EnglishAccent): string {
  return ENGLISH_ACCENT_OPTIONS.find((o) => o.value === accent)?.labelTh ?? 'US อเมริกัน';
}

export function getSpeechRateCaption(rate: number): string {
  if (rate <= 0.6) return 'ช้ามาก';
  if (rate <= 0.75) return 'ช้าชัด';
  if (rate < 0.95) return 'ช้าเล็กน้อย';
  if (rate <= 1.05) return 'ปกติ';
  return 'เร็ว';
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

// Warm up browser voice registry early (Chrome/Edge/Safari load voices asynchronously)
let voicesWarmupRegistered = false;
function ensureVoicesWarmedUp(): void {
  if (voicesWarmupRegistered || !isSpeechSynthesisSupported()) return;
  voicesWarmupRegistered = true;
  try {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      window.speechSynthesis.getVoices();
    });
  } catch {
    // ignore browser voice listener quirks
  }
}

interface BrowserSpeechRecognitionEvent {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string;
        confidence?: number;
      };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

const ACCENT_PREFERRED_VOICE_PATTERNS: Record<EnglishAccent, RegExp> = {
  'en-US': /(google us english|samantha|ava|alex|aria|jenny|guy|natural|enhanced|microsoft)/i,
  'en-GB': /(google uk english|daniel|serena|martha|kate|arthur|libby|ryan|sonia|british|natural|enhanced|microsoft)/i,
  'en-AU': /(google australian|karen|catherine|gordon|natasha|william|australian|natural|enhanced|microsoft)/i,
};

function pickEnglishVoice(accent: EnglishAccent): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  ensureVoicesWarmedUp();
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const normalizedTarget = accent.toLowerCase();
  const normalizedTargetUnderscore = normalizedTarget.replace('-', '_');
  const exactMatches = voices.filter((v) => {
    const lang = v.lang.toLowerCase();
    return lang === normalizedTarget || lang === normalizedTargetUnderscore;
  });

  const preferredExact = exactMatches.find((v) =>
    ACCENT_PREFERRED_VOICE_PATTERNS[accent].test(v.name)
  );
  if (preferredExact) return preferredExact;
  if (exactMatches[0]) return exactMatches[0];

  // Secondary match: voice name explicitly mentions British/UK/American/US/Australian
  if (accent === 'en-GB') {
    const byName = voices.find((v) =>
      v.lang.toLowerCase().startsWith('en') && /(uk|british|england|daniel|serena|kate)/i.test(v.name)
    );
    if (byName) return byName;
  } else if (accent === 'en-AU') {
    const byName = voices.find((v) =>
      v.lang.toLowerCase().startsWith('en') && /(austral|karen|catherine)/i.test(v.name)
    );
    if (byName) return byName;
  }

  const langPrefix = accent.split('-')[0].toLowerCase();
  const anyEnglish = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
  return anyEnglish ?? null;
}

/**
 * Extracts clean English readable text from a mixed Thai/English question prompt.
 * Replaces fill-in-the-blank underscores with a spoken "blank" cue so learners
 * hear natural sentence cadence.
 */
export function prepareEnglishTextForSpeech(raw: string): string {
  const cleaned = raw
    .replace(/_{2,}/g, ' blank ')
    .replace(/[\u0E00-\u0E7F]+/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[|•·]/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3) {
    return cleaned;
  }
  // Fallback if prompt has mostly symbols or short token
  return raw.replace(/_{2,}/g, ' blank ').trim();
}

/**
 * Splits a longer English text into natural spoken chunks so slow-paced mode
 * inserts gentle pauses between clauses/sentences for primary learners.
 */
function splitIntoSlowPhrases(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  // Split after sentence/clause punctuation while keeping the punctuation attached
  const rawSegments = normalized
    .split(/(?<=[.?!;:,])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const seg of rawSegments) {
    const words = seg.split(/\s+/);
    if (words.length <= 9) {
      chunks.push(seg);
    } else {
      // Gently break very long clauses into 7-word readable phrases
      for (let i = 0; i < words.length; i += 7) {
        chunks.push(words.slice(i, i + 7).join(' '));
      }
    }
  }
  return chunks.length > 0 ? chunks : [normalized];
}

let activeSpeechSessionId = 0;
let activePauseTimer: ReturnType<typeof setTimeout> | null = null;

function clearActivePauseTimer(): void {
  if (activePauseTimer !== null) {
    clearTimeout(activePauseTimer);
    activePauseTimer = null;
  }
}

export function stopEnglishSpeech(): void {
  activeSpeechSessionId += 1;
  clearActivePauseTimer();
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser cancellation quirk
  }
}

export function speakEnglishText(
  text: string,
  options: {
    accent?: EnglishAccent;
    rate?: number;
    /**
     * When true, reads slowly phrase-by-phrase with a brief pause between clauses
     * so learners can clearly hear English pronunciation and stress.
     */
    slowPaced?: boolean;
    pauseBetweenPhrasesMs?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  } = {}
): boolean {
  if (!isSpeechSynthesisSupported()) {
    options.onError?.('เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง (Web Speech API)');
    return false;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    options.onError?.('ไม่มีข้อความภาษาอังกฤษสำหรับอ่านออกเสียง');
    return false;
  }

  const accent = options.accent ?? 'en-US';
  const slowPaced = Boolean(options.slowPaced);
  const rawRate = options.rate ?? (slowPaced ? SLOW_PACED_RATE : 1.0);
  const effectiveRate = Math.max(0.45, Math.min(1.3, slowPaced ? Math.min(rawRate, 0.65) : rawRate));
  const pauseMs = options.pauseBetweenPhrasesMs ?? 360;

  try {
    stopEnglishSpeech();
    const sessionId = activeSpeechSessionId;
    const voice = pickEnglishVoice(accent);
    const segments = slowPaced ? splitIntoSlowPhrases(trimmed) : [trimmed];
    let startedNotified = false;

    const speakSegmentAt = (index: number) => {
      if (sessionId !== activeSpeechSessionId) return;
      if (index >= segments.length) {
        options.onEnd?.();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(segments[index]);
      utterance.lang = accent;
      utterance.rate = effectiveRate;
      utterance.pitch = 1.0;
      if (voice) {
        utterance.voice = voice;
      }

      utterance.onstart = () => {
        if (sessionId !== activeSpeechSessionId) return;
        if (!startedNotified) {
          startedNotified = true;
          options.onStart?.();
        }
      };

      utterance.onend = () => {
        if (sessionId !== activeSpeechSessionId) return;
        if (index + 1 < segments.length) {
          clearActivePauseTimer();
          activePauseTimer = setTimeout(() => {
            activePauseTimer = null;
            speakSegmentAt(index + 1);
          }, pauseMs);
        } else {
          options.onEnd?.();
        }
      };

      utterance.onerror = (ev) => {
        if (sessionId !== activeSpeechSessionId) return;
        clearActivePauseTimer();
        if (ev.error === 'interrupted' || ev.error === 'canceled') {
          options.onEnd?.();
          return;
        }
        options.onError?.('ไม่สามารถเล่นเสียงได้ในขณะนี้ กรุณาลองกดฟังอีกครั้ง');
      };

      window.speechSynthesis.speak(utterance);
    };

    speakSegmentAt(0);
    return true;
  } catch {
    options.onError?.('ไม่สามารถเริ่มเสียงพูดในเบราว์เซอร์ได้');
    return false;
  }
}

export interface PronunciationCheckResult {
  transcript: string;
  similarityPct: number;
  matchedWords: string[];
  missedWords: string[];
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function evaluatePronunciationMatch(
  targetPhrase: string,
  spokenTranscript: string
): PronunciationCheckResult {
  const targetWords = normalizeWords(targetPhrase);
  const spokenSet = new Set(normalizeWords(spokenTranscript));

  if (targetWords.length === 0) {
    return {
      transcript: spokenTranscript,
      similarityPct: 0,
      matchedWords: [],
      missedWords: [],
    };
  }

  const matchedWords: string[] = [];
  const missedWords: string[] = [];

  for (const w of targetWords) {
    if (spokenSet.has(w)) {
      matchedWords.push(w);
    } else {
      missedWords.push(w);
    }
  }

  const similarityPct = Math.round((matchedWords.length / targetWords.length) * 100);
  return {
    transcript: spokenTranscript.trim(),
    similarityPct,
    matchedWords,
    missedWords,
  };
}

export function startEnglishPronunciationCapture(options: {
  accent?: EnglishAccent;
  onResult: (transcript: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    options.onError('เบราว์เซอร์นี้ยังไม่รองรับการตรวจเสียงผ่านไมโครโฟน (แนะนำ Chrome หรือ Edge)');
    return null;
  }

  try {
    const recognition = new Ctor();
    recognition.lang = options.accent ?? 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      options.onResult(transcript);
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        options.onError('ยังไม่ได้อนุญาตการใช้ไมโครโฟน กรุณาเปิดสิทธิ์ไมโครโฟนในเบราว์เซอร์');
      } else if (event.error === 'no-speech') {
        options.onError('ไม่ได้ยินเสียงพูด กรุณากดปุ่มแล้วพูดใกล้ไมโครโฟนอีกครั้ง');
      } else if (event.error !== 'aborted') {
        options.onError('ไม่สามารถรับเสียงจากไมโครโฟนได้ในขณะนี้');
      }
    };

    recognition.onend = () => {
      options.onEnd();
    };

    recognition.start();
    return () => {
      try {
        recognition.stop();
      } catch {
        // ignore stop error
      }
    };
  } catch {
    options.onError('ไม่สามารถเริ่มต้นการอัดเสียงผ่านไมโครโฟนได้');
    return null;
  }
}
