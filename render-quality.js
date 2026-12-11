// Preset values are CSS-pixel scales, independent of devicePixelRatio.
const potato = Object.freeze({scale: .45, direct: true, bloom: false, samples: 0});
const low = Object.freeze({scale: .65, direct: false, bloom: false, samples: 0});
const medium = Object.freeze({scale: 1, direct: false, bloom: true, samples: 0});
const high = Object.freeze({scale: 1.5, direct: false, bloom: true, samples: 2});

const adaptive = Object.freeze({...low, adaptive: true});

export function renderQuality(name) {
  if (name === 'adaptive') return adaptive;
  if (name === 'potato') return potato;
  if (name === 'low') return low;
  if (name === 'high') return high;
  return medium;
}
