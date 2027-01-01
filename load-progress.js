// One honest number for the whole entry. Every stage owns a part of the meter;
// inside a stage without a count of its own the number creeps and never stops
// at the end, so a slow computer does not look frozen. It never runs back.
const stages = {geometry: [0, .62], decode: [.62, .7], scene: [.7, .78], physics: [.78, .84],
  upload: [.84, .9], arena: [.9, .93], shaders: [.93, .96], spawn: [.96, .98], frame: [.98, 1]};

export function createLoadProgress(show) {
  let value = 0, to = 0, timer = 0;
  const set = next => { if (next > value) { value = next; show(Math.min(.99, value)); } };
  return {
    stage(name, fraction) {
      const [from, end] = stages[name] ?? [value, value];
      set(Number.isFinite(fraction) ? from + (end - from) * Math.min(1, Math.max(0, fraction)) : from);
      show(Math.min(.99, value));
      if (Number.isFinite(fraction)) {
        // Never invent download progress during a network stall.
        clearInterval(timer);
        timer = 0;
      } else {
        to = end;
        timer ||= setInterval(() => set(value + (to - value) * .045), 220);
      }
    },
    stop() { clearInterval(timer); timer = 0; },
  };
}
