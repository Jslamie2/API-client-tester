import { useEffect } from "react";

// Plays a short two-note chime when a push notification arrives while the
// tester is open. Phones also vibrate, which public/sw.js asks for.
function chime(audio: AudioContext) {
  [880, 1175].forEach((frequency, i) => {
    const start = audio.currentTime + i * 0.18;
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
    note.connect(volume).connect(audio.destination);
    note.start(start);
    note.stop(start + 0.4);
  });
}

export function usePushSound() {
  useEffect(() => {
    if (!navigator.serviceWorker || !window.AudioContext) return;
    let audio: AudioContext | undefined;
    // Browsers only allow sound after the person has used the page.
    function unlock() {
      audio ??= new AudioContext();
      if (audio.state !== "running") void audio.resume().catch(() => {});
    }
    function receive(event: MessageEvent) {
      if (event.data?.type !== "PUSH_RECEIVED" || audio?.state !== "running")
        return;
      const ready = audio;
      // With several tabs open, only the first one to get the lock plays.
      void navigator.locks.request(
        "dw-push-sound",
        { ifAvailable: true },
        async (lock) => {
          if (!lock) return;
          chime(ready);
          await new Promise((done) => setTimeout(done, 800));
        },
      );
    }
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    navigator.serviceWorker.addEventListener("message", receive);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      navigator.serviceWorker.removeEventListener("message", receive);
      void audio?.close();
    };
  }, []);
}
