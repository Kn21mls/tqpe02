export const binPrecisionEnabled = query => new URLSearchParams(query).get('binPrecision') === '1';
const minDistance = 1;
const maxDistance = 12;
// The lip is at .46 m; the reduced center aperture accounts for the paper ball's radius.
const lipHeight = .46;
const aperture = .11;
const keyPrefix = 'nis-bin-precision-best-cm:';
export const validBinPrecisionDistance = value => Number.isFinite(value) && value >= minDistance && value <= maxDistance;

export function crossedBin(previous, current, bin) {
  const lip = bin.y + lipHeight;
  if (!(previous.y > lip && current.y <= lip)) return false;
  const t = (previous.y - lip) / (previous.y - current.y);
  const x = previous.x + t * (current.x - previous.x) - bin.x;
  const z = previous.z + t * (current.z - previous.z) - bin.z;
  return x*x + z*z < aperture*aperture;
}

// One live attempt; starting another throw replaces it. Only the normal charge/release
// path calls launch, never a spawned prop or a held item moved over the mouth.
export function createBinPrecisionShot(bin) {
  let tracked = null, range = 0, age = 0;
  return {
    get item() { return tracked; },
    launch(item, feet) {
      tracked = null;
      if (item.name !== 'paper') return;
      range = Math.hypot(feet.x - bin.x, feet.z - bin.z);
      const height = feet.y - bin.y;
      if (!validBinPrecisionDistance(range) || !Number.isFinite(height) || Math.abs(height) > .6) return;
      tracked = item;
      age = 0;
    },
    clear(item) { if (item === tracked) tracked = null; },
    step(item, previous, current, dt, touched) {
      if (!item || item !== tracked) return null;
      if ((age += dt) > 3 || touched || current.y <= bin.y) { tracked = null; return null; }
      if (!crossedBin(previous, current, bin)) return null;
      tracked = null;
      return range;
    },
  };
}

export function createBinPrecisionRecord(mapVersion, storage = () => globalThis.localStorage) {
  const key = keyPrefix + mapVersion;
  function read() {
    try {
      const value = storage()?.getItem(key);
      if (typeof value !== 'string' || !/^\d{3,4}$/.test(value)) return 0;
      const cm = Number(value);
      return validBinPrecisionDistance(cm / 100) ? cm : 0;
    } catch { return 0; }
  }
  let best = read(), last = 0;
  return {
    state: () => ({last, best}),
    note(meters) {
      if (!validBinPrecisionDistance(meters)) return false;
      last = Math.round(meters * 100);
      best = Math.max(best, read());
      if (last <= best) return true;
      best = last;
      try { storage()?.setItem(key, String(best)); } catch {}
      return true;
    },
  };
}
