export type SoundEffectType = 'move' | 'capture' | 'check' | 'castle' | 'gameEnd' | 'illegal';

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (sharedAudioContext.state === 'suspended') {
    sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
  delaySec = 0,
): void {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

/**
 * Web Audio API を用いた軽量な効果音再生（外部音声ファイル不要）
 */
export function playChessSound(type: SoundEffectType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (type) {
    case 'move':
      playTone(ctx, 240, 130, 0.065, 0.14, 'triangle');
      break;
    case 'capture':
      playTone(ctx, 360, 95, 0.085, 0.19, 'sawtooth');
      break;
    case 'castle':
      playTone(ctx, 250, 150, 0.055, 0.13, 'triangle', 0);
      playTone(ctx, 300, 175, 0.06, 0.13, 'triangle', 0.07);
      break;
    case 'check':
      playTone(ctx, 640, 440, 0.12, 0.16, 'sine');
      break;
    case 'gameEnd':
      playTone(ctx, 440, 440, 0.12, 0.14, 'sine', 0);
      playTone(ctx, 554.37, 554.37, 0.18, 0.14, 'sine', 0.11);
      break;
    case 'illegal':
      playTone(ctx, 180, 130, 0.09, 0.1, 'square');
      break;
  }
}
