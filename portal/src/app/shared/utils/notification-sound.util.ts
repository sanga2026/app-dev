// Same Web-Audio-synthesized-tone approach as the chat widget's sound
// picker (no audio files, nothing to load) — pulled out into a standalone
// utility since notification sounds need to play from a root-provided
// service (NotificationsService), not a mounted component.

const SOUND_FREQUENCIES: Record<string, number[]> = {
  chime: [880, 660],
  pop: [520, 520],
  ding: [1046, 1318],
};

// `label` is a translate KEY, not display text (rendered via `| translate`
// in profile.component.html) — reuses the identical CHAT.PRESETS.SOUND.*
// keys the chat widget's own (separately defined, same 3 presets) picker uses.
export const NOTIFICATION_SOUND_PRESETS: { key: string; label: string }[] = [
  { key: 'chime', label: 'CHAT.PRESETS.SOUND.CHIME' },
  { key: 'pop', label: 'CHAT.PRESETS.SOUND.POP' },
  { key: 'ding', label: 'CHAT.PRESETS.SOUND.DING' },
];

let audioCtx: AudioContext | null = null;
function ensureAudioContext(): AudioContext {
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    audioCtx = new Ctor();
  }
  return audioCtx;
}

export function playNotificationTone(preset: string): void {
  try {
    const ctx = ensureAudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const freqs = SOUND_FREQUENCIES[preset] || SOUND_FREQUENCIES['chime'];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + i * 0.12;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  } catch {
    // Web Audio unsupported/blocked (e.g. no user gesture yet) — sound is a nicety, never block on it.
  }
}
