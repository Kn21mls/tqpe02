// A trusted loopback override for reproducible A/B runs; the ordinary user
// preference works independently of diagnostics, including on a LAN.
export function comparePotatoOutput(hostname, search) {
  if (!['localhost', '127.0.0.1'].includes(hostname)) return null;
  const query = new URLSearchParams(search);
  if (query.get('perf') !== '1') return null;
  const output = query.get('potatoOutput');
  return ['direct', 'offscreen'].includes(output) ? output : null;
}

export function resolvePotatoOutput(preference, probe) {
  return (probe ?? preference) === 'offscreen' ? 'offscreen' : 'direct';
}
