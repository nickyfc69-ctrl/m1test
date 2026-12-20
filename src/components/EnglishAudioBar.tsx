import React, { useEffect, useState } from 'react';
import { Volume2, Square, Headphones, Turtle } from 'lucide-react';
import {
  ENGLISH_ACCENT_OPTIONS,
  EnglishAccent,
  SLOW_PACED_RATE,
  SPEECH_RATE_OPTIONS,
  SpeechRateOption,
  getEnglishAccentShortLabel,
  getSpeechRateCaption,
  isSpeechSynthesisSupported,
  loadEnglishSpeechPrefs,
  prepareEnglishTextForSpeech,
  saveEnglishSpeechPrefs,
  speakEnglishText,
  stopEnglishSpeech,
} from '../lib/englishSpeech';

interface EnglishAudioBarProps {
  questionId: string;
  promptText: string;
  choices?: [string, string, string, string];
  allowChoiceAudio?: boolean;
  compact?: boolean;
}

export const EnglishAudioBar: React.FC<EnglishAudioBarProps> = ({
  questionId,
  promptText,
  choices,
  allowChoiceAudio = false,
  compact = false,
}) => {
  const [supported] = useState(() => isSpeechSynthesisSupported());
  const [accent, setAccent] = useState<EnglishAccent>(() => loadEnglishSpeechPrefs().accent);
  const [rate, setRate] = useState<SpeechRateOption>(() => loadEnglishSpeechPrefs().rate);
  const [playingMode, setPlayingMode] = useState<'none' | 'prompt' | 'slow' | 'choices'>('none');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    stopEnglishSpeech();
    setPlayingMode('none');
    setErrorText(null);
    return () => {
      stopEnglishSpeech();
    };
  }, [questionId]);

  if (!supported) {
    return null;
  }

  const updateAccent = (nextAccent: EnglishAccent) => {
    stopEnglishSpeech();
    setPlayingMode('none');
    setAccent(nextAccent);
    saveEnglishSpeechPrefs({ accent: nextAccent, rate });
  };

  const updateRate = (nextRate: SpeechRateOption) => {
    stopEnglishSpeech();
    setPlayingMode('none');
    setRate(nextRate);
    saveEnglishSpeechPrefs({ accent, rate: nextRate });
  };

  const handlePlayPrompt = () => {
    if (playingMode === 'prompt') {
      stopEnglishSpeech();
      setPlayingMode('none');
      return;
    }
    setErrorText(null);
    const spoken = prepareEnglishTextForSpeech(promptText);
    speakEnglishText(spoken, {
      accent,
      rate,
      slowPaced: rate <= 0.7,
      onStart: () => setPlayingMode('prompt'),
      onEnd: () => setPlayingMode('none'),
      onError: (msg) => {
        setPlayingMode('none');
        setErrorText(msg);
      },
    });
  };

  const handlePlaySlowAccent = () => {
    if (playingMode === 'slow') {
      stopEnglishSpeech();
      setPlayingMode('none');
      return;
    }
    setErrorText(null);
    const spoken = prepareEnglishTextForSpeech(promptText);
    const slowRate = rate <= SLOW_PACED_RATE ? rate : SLOW_PACED_RATE;
    speakEnglishText(spoken, {
      accent,
      rate: slowRate,
      slowPaced: true,
      pauseBetweenPhrasesMs: 420,
      onStart: () => setPlayingMode('slow'),
      onEnd: () => setPlayingMode('none'),
      onError: (msg) => {
        setPlayingMode('none');
        setErrorText(msg);
      },
    });
  };

  const handlePlayChoices = () => {
    if (!choices) return;
    if (playingMode === 'choices') {
      stopEnglishSpeech();
      setPlayingMode('none');
      return;
    }
    setErrorText(null);
    const letters = ['A', 'B', 'C', 'D'];
    const combined = choices
      .map((c, idx) => `Option ${letters[idx]}. ${prepareEnglishTextForSpeech(c)}`)
      .join('. ');

    speakEnglishText(combined, {
      accent,
      rate,
      slowPaced: rate <= 0.7,
      pauseBetweenPhrasesMs: 420,
      onStart: () => setPlayingMode('choices'),
      onEnd: () => setPlayingMode('none'),
      onError: (msg) => {
        setPlayingMode('none');
        setErrorText(msg);
      },
    });
  };

  const accentShort = getEnglishAccentShortLabel(accent);

  return (
    <div
      className={`rounded-lg border border-slate-200 bg-slate-50 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
            <Headphones className="h-3.5 w-3.5 text-[#0F4C81]" />
            {compact ? 'ฟังเสียงอังกฤษ' : 'เสียงอ่านภาษาอังกฤษ'}
          </span>

          <button
            type="button"
            onClick={handlePlayPrompt}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              playingMode === 'prompt'
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
            }`}
          >
            {playingMode === 'prompt' ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                หยุดเสียง
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5" />
                ฟังโจทย์ ({accentShort} · {rate}x)
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePlaySlowAccent}
            title={`อ่านแบบสำเนียง ${accentShort} ช้าๆ ชัดๆ ทีละช่วงประโยค (0.6x)`}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              playingMode === 'slow'
                ? 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700'
                : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
            }`}
          >
            {playingMode === 'slow' ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                หยุดอ่านช้า
              </>
            ) : (
              <>
                <Turtle className="h-3.5 w-3.5" />
                อ่านช้าๆ ชัดๆ ({accentShort})
              </>
            )}
          </button>

          {allowChoiceAudio && choices && (
            <button
              type="button"
              onClick={handlePlayChoices}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                playingMode === 'choices'
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {playingMode === 'choices' ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  หยุดตัวเลือก
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  ฟังตัวเลือก A–D
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Accent segmented control */}
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="เลือกสำเนียงภาษาอังกฤษ"
          >
            {ENGLISH_ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                title={opt.descriptionTh}
                onClick={() => updateAccent(opt.value)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  accent === opt.value
                    ? 'bg-[#0F4C81] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {compact ? opt.shortLabel : opt.labelTh}
              </button>
            ))}
          </div>

          {/* Speed segmented control */}
          <div
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="ความเร็วเสียงอ่าน"
          >
            {SPEECH_RATE_OPTIONS.map((spd) => (
              <button
                key={spd.value}
                type="button"
                title={`${spd.label} (${spd.captionTh})`}
                onClick={() => updateRate(spd.value)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors tabular-nums whitespace-nowrap ${
                  rate === spd.value
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {spd.label}
              </button>
            ))}
            {!compact && (
              <span className="hidden px-2 text-[11px] font-medium text-slate-500 sm:inline whitespace-nowrap">
                {getSpeechRateCaption(rate)}
              </span>
            )}
          </div>
        </div>
      </div>

      {errorText && (
        <div className="mt-2 text-xs text-rose-700">{errorText}</div>
      )}
    </div>
  );
};
