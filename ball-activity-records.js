function createBest(key, limit, storage) {
  const count = value => Number.isSafeInteger(value) && value > 0 && value <= limit ? value : 0;
  function read() {
    try { return count(Number(storage()?.getItem(key))); }
    catch { return 0; }
  }
  let best = read();
  return {
    get best() { return best; },
    note(value) {
      const score = count(value);
      if (!score) return;
      // A tab opened earlier must not write over a newer score it can already read.
      best = Math.max(best, read());
      if (score <= best) return;
      best = score;
      try { storage()?.setItem(key, String(best)); } catch {}
    },
  };
}

export function createBallActivityRecords(storage = () => globalThis.localStorage) {
  return {
    bottle: createBest('nis-bottle-flip-best', Number.MAX_SAFE_INTEGER, storage),
    tennis: createBest('nis-wall-tennis-best', 999, storage),
  };
}
