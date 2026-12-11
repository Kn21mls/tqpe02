const key = 'nis-basketball-record';

function count(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

// This is a personal Free Play record, separate from the paper toss bin.
export function createBasketRecord(storage = () => globalThis.localStorage) {
  function read() {
    try { return count(Number(storage()?.getItem(key))); }
    catch { return 0; }
  }
  let best = read();
  return {
    get best() { return best; },
    note(score) {
      score = count(score);
      if (score <= best) return;
      // Another open tab may already have set a higher record.
      best = Math.max(score, read());
      if (score !== best) return;
      try { storage()?.setItem(key, String(best)); } catch {}
    },
  };
}
