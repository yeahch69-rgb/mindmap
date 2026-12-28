import {
  isNativeAndroidApp,
  playNativeForegroundAlarm,
  previewNativeAlarmSound,
  stopNativeForegroundAlarm,
  syncNativeAlarmSoundPrefs,
} from './nativeBridge';

/**
 * Alarm sound engine for foreground Shared Calendar Todo Alarms.
 * - On Android APK (Capacitor): delegates to native MediaPlayer + Vibrator (P0-3),
 *   completely bypassing WebView AudioContext autoplay blocks and syncing preset/volume
 *   to Android SharedPreferences for background TodoAlarmService playback.
 * - On Web / PWA: uses the Web Audio API synthesizer with user gesture unlock.
 */

export type TodoAlarmSoundPreset = 'chime' | 'classic' | 'digital' | 'marimba' | 'urgent';

const PRESET_STORAGE_KEY = 'pj_todo_alarm_sound_preset';
const VOLUME_STORAGE_KEY = 'pj_todo_alarm_sound_volume';

export const TODO_ALARM_SOUND_PRESETS: Array<{
  id: TodoAlarmSoundPreset;
  labelKo: string;
  labelJa: string;
  labelEn: string;
}> = [
  { id: 'chime', labelKo: '부드러운 차임', labelJa: 'ソフトチャイム', labelEn: 'Soft Chime' },
  { id: 'classic', labelKo: '클래식 알람벨', labelJa: 'クラシックベル', labelEn: 'Classic Bell' },
  { id: 'digital', labelKo: '디지털 비프', labelJa: 'デジタルビープ', labelEn: 'Digital Beep' },
  { id: 'marimba', labelKo: '경쾌한 마림바', labelJa: 'マリンバ', labelEn: 'Marimba' },
  { id: 'urgent', labelKo: '강한 재촉음', labelJa: '強調アラーム', labelEn: 'Urgent Alert' },
];

export function getTodoAlarmSoundPreset(): TodoAlarmSoundPreset {
  try {
    const saved = localStorage.getItem(PRESET_STORAGE_KEY);
    if (
      saved === 'chime' ||
      saved === 'classic' ||
      saved === 'digital' ||
      saved === 'marimba' ||
      saved === 'urgent'
    ) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'chime';
}

export function setTodoAlarmSoundPreset(preset: TodoAlarmSoundPreset): void {
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, preset);
  } catch {
    // ignore
  }
  syncNativeAlarmSoundPrefs(preset, getTodoAlarmSoundVolume());
}

export function getTodoAlarmSoundVolume(): number {
  try {
    const raw = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 0.1 && raw <= 1) return Math.round(raw * 100) / 100;
  } catch {
    // ignore
  }
  return 0.85;
}

export function setTodoAlarmSoundVolume(volume: number): void {
  const clamped = Math.min(1, Math.max(0.1, Math.round(volume * 100) / 100));
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
  } catch {
    // ignore
  }
  syncNativeAlarmSoundPrefs(getTodoAlarmSoundPreset(), clamped);
}

let audioCtx: AudioContext | null = null;
let repeatTimer: number | null = null;
let autoStopTimer: number | null = null;
let playing = false;
let unlockInstalled = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function installTodoAlarmAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockInstalled) return;
  unlockInstalled = true;
  if (isNativeAndroidApp()) {
    syncNativeAlarmSoundPrefs(getTodoAlarmSoundPreset(), getTodoAlarmSoundVolume());
  }
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

interface SynthNote {
  freq: number;
  start: number;
  dur: number;
  type?: OscillatorType;
  peak?: number;
}

function getNotesForPreset(preset: TodoAlarmSoundPreset): SynthNote[] {
  switch (preset) {
    case 'classic':
      return [
        { freq: 880, start: 0.0, dur: 0.12, type: 'sine', peak: 0.28 },
        { freq: 1174.66, start: 0.13, dur: 0.12, type: 'sine', peak: 0.28 },
        { freq: 880, start: 0.26, dur: 0.12, type: 'sine', peak: 0.28 },
        { freq: 1174.66, start: 0.39, dur: 0.24, type: 'sine', peak: 0.28 },
      ];
    case 'digital':
      return [
        { freq: 1760, start: 0.0, dur: 0.09, type: 'square', peak: 0.14 },
        { freq: 1760, start: 0.13, dur: 0.09, type: 'square', peak: 0.14 },
        { freq: 1760, start: 0.26, dur: 0.09, type: 'square', peak: 0.14 },
        { freq: 2093, start: 0.42, dur: 0.18, type: 'square', peak: 0.16 },
      ];
    case 'marimba':
      return [
        { freq: 523.25, start: 0.0, dur: 0.16, type: 'sine', peak: 0.28 },
        { freq: 659.25, start: 0.12, dur: 0.16, type: 'sine', peak: 0.28 },
        { freq: 783.99, start: 0.24, dur: 0.18, type: 'sine', peak: 0.28 },
        { freq: 1046.5, start: 0.36, dur: 0.34, type: 'triangle', peak: 0.26 },
      ];
    case 'urgent':
      return [
        { freq: 1396.91, start: 0.0, dur: 0.14, type: 'sawtooth', peak: 0.18 },
        { freq: 1760, start: 0.16, dur: 0.14, type: 'sawtooth', peak: 0.2 },
        { freq: 1396.91, start: 0.34, dur: 0.14, type: 'sawtooth', peak: 0.18 },
        { freq: 1760, start: 0.5, dur: 0.24, type: 'sawtooth', peak: 0.22 },
      ];
    case 'chime':
    default:
      return [
        { freq: 1046.5, start: 0.0, dur: 0.22, type: 'triangle', peak: 0.24 },
        { freq: 1318.5, start: 0.2, dur: 0.22, type: 'triangle', peak: 0.24 },
        { freq: 1567.98, start: 0.4, dur: 0.42, type: 'triangle', peak: 0.24 },
      ];
  }
}

function playSingleChimePattern(
  presetOverride?: TodoAlarmSoundPreset,
  volumeOverride?: number
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const preset = presetOverride ?? getTodoAlarmSoundPreset();
  const volume = volumeOverride ?? getTodoAlarmSoundVolume();
  const now = ctx.currentTime;
  const notes = getNotesForPreset(preset);

  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type || 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      const peak = Math.max(0.02, (n.peak ?? 0.24) * volume);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(peak, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    } catch {
      // ignore audio scheduling failure
    }
  }
}

export function previewTodoAlarmSound(
  preset?: TodoAlarmSoundPreset,
  volume?: number
): void {
  if (typeof window === 'undefined') return;
  installTodoAlarmAudioUnlock();
  const resolvedPreset = preset ?? getTodoAlarmSoundPreset();
  const resolvedVolume = volume ?? getTodoAlarmSoundVolume();
  if (isNativeAndroidApp() && previewNativeAlarmSound(resolvedPreset, resolvedVolume)) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => playSingleChimePattern(resolvedPreset, resolvedVolume))
      .catch(() => {});
    return;
  }
  playSingleChimePattern(resolvedPreset, resolvedVolume);
}

export function startTodoAlarmSound(maxDurationMs = 60_000): void {
  if (typeof window === 'undefined') return;
  installTodoAlarmAudioUnlock();

  if (playing) return;
  playing = true;

  if (
    isNativeAndroidApp() &&
    playNativeForegroundAlarm(getTodoAlarmSoundPreset(), getTodoAlarmSoundVolume(), maxDurationMs)
  ) {
    autoStopTimer = window.setTimeout(() => {
      stopTodoAlarmSound();
    }, maxDurationMs);
    return;
  }

  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  playSingleChimePattern();
  try {
    navigator.vibrate?.([250, 100, 250, 100, 400]);
  } catch {
    // ignore unsupported vibration API
  }

  repeatTimer = window.setInterval(() => {
    if (!playing) return;
    playSingleChimePattern();
    try {
      navigator.vibrate?.([220, 100, 220]);
    } catch {
      // ignore
    }
  }, 2400);

  autoStopTimer = window.setTimeout(() => {
    stopTodoAlarmSound();
  }, maxDurationMs);
}

export function stopTodoAlarmSound(): void {
  playing = false;
  if (repeatTimer !== null) {
    window.clearInterval(repeatTimer);
    repeatTimer = null;
  }
  if (autoStopTimer !== null) {
    window.clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
  if (isNativeAndroidApp()) {
    stopNativeForegroundAlarm();
  }
  try {
    navigator.vibrate?.(0);
  } catch {
    // ignore
  }
}

export function isTodoAlarmSoundPlaying(): boolean {
  return playing;
}
