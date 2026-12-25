/**
 * Web Audio API repeating chime synthesizer for foreground Shared Calendar Todo Alarms.
 * Requires no external MP3/WAV assets and automatically unlocks AudioContext on first user gesture.
 */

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

function playSingleChimePattern(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const now = ctx.currentTime;
  // Crisp 3-tone ascending bell motif (C6 -> E6 -> G6)
  const notes = [
    { freq: 1046.5, start: 0.0, dur: 0.22 },
    { freq: 1318.5, start: 0.2, dur: 0.22 },
    { freq: 1567.98, start: 0.4, dur: 0.42 },
  ];

  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.22, now + n.start + 0.025);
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

export function startTodoAlarmSound(maxDurationMs = 60_000): void {
  if (typeof window === 'undefined') return;
  installTodoAlarmAudioUnlock();

  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  if (playing) return;
  playing = true;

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
  try {
    navigator.vibrate?.(0);
  } catch {
    // ignore
  }
}

export function isTodoAlarmSoundPlaying(): boolean {
  return playing;
}
