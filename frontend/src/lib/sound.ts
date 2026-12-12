/** Short two-note chime for new alerts, synthesised with the Web Audio API (no audio file needed). */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** Browsers only allow sound after a user gesture: unlock the audio context on the first click or key press. */
export function primeAlertSound() {
  if (typeof window === "undefined") return;
  const unlock = () => {
    audio()?.resume().catch(() => undefined);
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

export function playAlertSound() {
  const ac = audio();
  if (!ac) return;
  if (ac.state === "suspended") ac.resume().catch(() => undefined);
  const now = ac.currentTime;
  [
    { f: 880, t: 0 },
    { f: 1318.5, t: 0.13 },
  ].forEach(({ f, t }) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, now + t);
    gain.gain.exponentialRampToValueAtTime(0.18, now + t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.35);
    osc.connect(gain).connect(ac.destination);
    osc.start(now + t);
    osc.stop(now + t + 0.4);
  });
}
