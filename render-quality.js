// Preset values are CSS-pixel scales, independent of devicePixelRatio.
// `composite` draws through an antialiased buffer with the film finish; the rest go straight to the canvas.
const potato = Object.freeze({scale: .45, direct: true, bloom: false, samples: 0});
const low = Object.freeze({scale: .65, direct: false, bloom: false, samples: 0});
const medium = Object.freeze({scale: 1, direct: false, bloom: true, samples: 2, composite: true});
const high = Object.freeze({scale: 1.5, direct: false, bloom: true, samples: 2, composite: true});

const adaptive = Object.freeze({...low, adaptive: true});

export function renderQuality(name) {
  if (name === 'adaptive') return adaptive;
  if (name === 'potato') return potato;
  if (name === 'low') return low;
  if (name === 'high') return high;
  return medium;
}

// Use only conservative browser capability hints for a first visit. Explicit
// saved settings still win, and the legacy/network client is unchanged.
export function initialRenderQuality(rc07, {deviceMemory, hardwareConcurrency} = {}) {
  if (!rc07) return 'medium';
  const lowMemory = Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 4;
  const lowCoreCount = Number.isFinite(hardwareConcurrency) && hardwareConcurrency > 0 && hardwareConcurrency <= 4;
  return lowMemory || lowCoreCount ? 'adaptive' : 'medium';
}
