// This is a measurement override, never an online graphics setting.
export function comparePotatoOutput(hostname, search) {
  if (!['localhost', '127.0.0.1'].includes(hostname)) return false;
  const query = new URLSearchParams(search);
  return query.get('perf') === '1' && query.get('potatoOutput') === 'offscreen';
}
