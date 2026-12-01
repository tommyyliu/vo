// A short sound for a game found while its tab is in the background, so whoever is waiting looks
// back. Browsers let a page play sound only after someone has pressed something on it, so the
// press that starts the wait primes it.

let sound: AudioContext | null = null;

/** Readies the chime. Call it from a press. */
export function primeChime(): void {
  sound ??= new AudioContext();
  void sound.resume();
}

/** Plays two rising notes, if the chime was primed. */
export function chime(): void {
  if (!sound) return;
  const start = sound.currentTime;
  for (const [delay, pitch] of [
    [0, 660],
    [0.15, 880],
  ]) {
    const note = sound.createOscillator();
    const volume = sound.createGain();
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0.15, start + delay);
    volume.gain.exponentialRampToValueAtTime(0.001, start + delay + 0.3);
    note.connect(volume).connect(sound.destination);
    note.start(start + delay);
    note.stop(start + delay + 0.3);
  }
}
