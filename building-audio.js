// A quiet, non-looping ventilation swell; no download or timer on the menu.
export function createBuildingAudio({
  canPlay, prepare, play, random = Math.random,
  schedule = setTimeout, cancel = clearTimeout,
}) {
  let generation = 0;
  let timer = null;
  let running = false;
  let sample;
  function arm(delay, epoch) {
    timer = schedule(async () => {
      timer = null;
      if (epoch !== generation || !running) return;
      if (canPlay()) {
        try {
          sample ??= Promise.resolve().then(prepare).catch(() => null);
          const loaded = await sample;
          if (loaded && epoch === generation && running && canPlay()) play(loaded);
        } catch { /* Optional room bed never blocks the rest of audio. */ }
      }
      if (epoch === generation && running) arm(42500 + random() * 35000, epoch);
    }, delay);
  }
  return {
    start() {
      if (running) return;
      running = true;
      arm(19000 + random() * 15500, ++generation);
    },
    stop() {
      running = false;
      ++generation;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}

export function createBallastCue() {
  let last = -Infinity;
  return now => {
    if (!Number.isFinite(now) || now - last < 5) return false;
    last = now;
    return true;
  };
}

export async function loadBuildingAir(audioContext, request = globalThis.fetch) {
  const protocol = globalThis.location?.protocol;
  if (!protocol || !/^https?:$/.test(protocol) || typeof request !== 'function') return null;
  const response = await request('./audio/after-hours-air-109c39ab.mp3', {mode:'same-origin', credentials:'same-origin'});
  if (!response.ok) return null;
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 26000) return null;
  const decoded = await audioContext.decodeAudioData(bytes);
  const count = decoded.length;
  if (decoded.numberOfChannels !== 1 || decoded.duration < 3.5 || decoded.duration > 4.5) return null;
  // prepare() happens just once after opting into gameplay audio.
  const data = decoded.getChannelData(0);
  for (let i=0; i<count; i++) {
    const t=i/decoded.sampleRate, fade=Math.min(1,t/.78,(decoded.duration-t)/1.24);
    data[i] *= Math.max(0,fade) ** 2;
  }
  return decoded;
}
