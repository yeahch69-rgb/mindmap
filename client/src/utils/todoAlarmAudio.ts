import {
  isNativeAndroidApp,
  previewNativeNotificationAlert,
  stopNativeForegroundAlarm,
} from './nativeBridge';
import type {
  NotificationCategoryId,
  NotificationSoundPreset,
  VibrationStrength,
} from './notificationPreferences';

/**
 * Notification sound & vibration preview utility.
 * - On Android APK (Capacitor): delegates directly to native AlarmAudioPlayer.playOneShotAlert()
 *   so users preview the exact bundled WAV / OS custom MP3 + exact volume + exact vibration amplitude.
 * - On Web / PWA: synthesizes a matching Web Audio chime + navigator.vibrate() preview.
 */

let audioCtx: AudioContext | null = null;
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

function getNotesForPreset(preset: NotificationSoundPreset): SynthNote[] {
  switch (preset) {
    case 'default':
      return [
        { freq: 880, start: 0.0, dur: 0.16, type: 'sine', peak: 0.24 },
        { freq: 1318.5, start: 0.14, dur: 0.28, type: 'sine', peak: 0.24 },
      ];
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
    case 'silent':
      return [];
    case 'os_custom':
    case 'chime':
    default:
      return [
        { freq: 1046.5, start: 0.0, dur: 0.22, type: 'triangle', peak: 0.24 },
        { freq: 1318.5, start: 0.2, dur: 0.22, type: 'triangle', peak: 0.24 },
        { freq: 1567.98, start: 0.4, dur: 0.42, type: 'triangle', peak: 0.24 },
      ];
  }
}

const WEB_MASTER_VOLUME_SCALE = 0.8;

function playWebAudioPattern(preset: NotificationSoundPreset, volume: number): void {
  if (preset === 'silent') return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const now = ctx.currentTime;
  const notes = getNotesForPreset(preset);

  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type || 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      const peak = Math.max(0.01, (n.peak ?? 0.24) * volume * WEB_MASTER_VOLUME_SCALE);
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

function getWebVibratePattern(strength: VibrationStrength): number[] {
  if (strength === 'weak') return [65];
  if (strength === 'strong') return [260, 90, 260, 90, 320];
  return [150, 80, 150];
}

export function previewNotificationAlert(params: {
  category: NotificationCategoryId | string;
  soundPreset: NotificationSoundPreset;
  volume: number;
  vibrate: boolean;
  vibrationStrength: VibrationStrength;
}): void {
  if (typeof window === 'undefined') return;
  installTodoAlarmAudioUnlock();

  if (
    isNativeAndroidApp() &&
    previewNativeNotificationAlert({
      category: params.category,
      soundPreset: params.soundPreset,
      volume: params.volume,
      vibrate: params.vibrate,
      vibrationStrength: params.vibrationStrength,
    })
  ) {
    return;
  }

  if (params.vibrate) {
    try {
      navigator.vibrate?.(getWebVibratePattern(params.vibrationStrength));
    } catch {
      // ignore unsupported vibration API
    }
  }

  if (params.soundPreset === 'silent') return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => playWebAudioPattern(params.soundPreset, params.volume))
      .catch(() => {});
    return;
  }
  playWebAudioPattern(params.soundPreset, params.volume);
}

export function stopTodoAlarmSound(): void {
  if (isNativeAndroidApp()) {
    stopNativeForegroundAlarm();
  }
  try {
    navigator.vibrate?.(0);
  } catch {
    // ignore
  }
}
