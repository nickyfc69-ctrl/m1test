import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  GAME_SOUND_CHANGED_EVENT,
  getGameSoundVolume,
  isGameSoundEnabled,
  playClickSound,
  setGameSoundEnabled,
  setGameSoundVolume,
} from '../../lib/gameSoundFx';

/** ปุ่มเปิด/ปิดเสียงเอฟเฟกต์เกม + แถบปรับระดับเสียง ใช้ร่วมทุกโหมด ซิงก์กันทุกจุด */
export default function GameSoundToggle({ dark = false, showVolume = true }: { dark?: boolean; showVolume?: boolean }) {
  const [on, setOn] = useState<boolean>(() => isGameSoundEnabled());
  const [volume, setVolume] = useState<number>(() => getGameSoundVolume());

  useEffect(() => {
    const sync = () => {
      setOn(isGameSoundEnabled());
      setVolume(getGameSoundVolume());
    };
    window.addEventListener(GAME_SOUND_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(GAME_SOUND_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = () => {
    const next = !on;
    setGameSoundEnabled(next);
    setOn(next);
    if (next) playClickSound();
  };

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={on ? 'ปิดเสียงเอฟเฟกต์เกม' : 'เปิดเสียงเอฟเฟกต์เกม'}
        title={on ? 'ปิดเสียงเอฟเฟกต์เกม' : 'เปิดเสียงเอฟเฟกต์เกม'}
        className={
          dark
            ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap'
            : 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap'
        }
      >
        {on ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        {on ? '🔊 เสียงเปิด' : '🔇 เสียงปิด'}
      </button>
      {showVolume && (
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          aria-label="ระดับเสียงเอฟเฟกต์เกม"
          title="ระดับเสียงเอฟเฟกต์เกม"
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setVolume(v);
            setOn(v > 0);
            setGameSoundVolume(v);
          }}
          onMouseUp={() => playClickSound()}
          onTouchEnd={() => playClickSound()}
          className="w-20 accent-sky-500"
        />
      )}
    </span>
  );
}
