// Keep timing evidence exportable without coordinates, exact wall clock,
// browser fingerprint strings or request paths (including private room keys).
export function sharePerformanceSnapshot(snapshot) {
  const {player, browser, clock, stalls, resourceTiming, ...report} = snapshot;
  const withoutPose = ({player: _pose, ...event}) => event;
  const totals = new Map();
  for (const {path, ms, transferBytes, encodedBytes, decodedBytes} of resourceTiming ?? []) {
    const extension = /\.([a-z0-9]{1,8})$/i.exec(path ?? '')?.[1]?.toLowerCase() ?? '';
    const type = ['js', 'json', 'glb', 'gltf', 'wasm', 'ktx2', 'webp', 'png', 'jpg', 'jpeg'].includes(extension) ? extension : 'other';
    const bucket = totals.get(type) ?? {count: 0, ms: 0, transferBytes: 0, encodedBytes: 0, decodedBytes: 0};
    bucket.count++;
    for (const [key, value] of Object.entries({ms, transferBytes, encodedBytes, decodedBytes})) {
      if (Number.isFinite(value)) bucket[key] += value;
    }
    totals.set(type, bucket);
  }
  return {
    ...report,
    exportScope: 'shareable',
    browserEngine: /(?:Chrome|Chromium)\//.test(browser ?? '') ? 'chromium'
      : /Firefox\//.test(browser ?? '') ? 'gecko' : /AppleWebKit\//.test(browser ?? '') ? 'webkit' : 'other',
    stalls: stalls && {
      counts: stalls.counts,
      recent: stalls.recent.map(withoutPose),
      worst: Object.fromEntries(Object.entries(stalls.worst).map(([key, event]) => [key, withoutPose(event)])),
    },
    resourcesByType: Object.fromEntries(totals),
  };
}
