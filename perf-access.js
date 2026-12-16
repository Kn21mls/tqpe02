// The ordinary build enables the diagnostic overlay only on loopback.
// A trusted LAN playtest host can opt in per response, never via query alone.
export const lanPerfMetaName = 'nis-lan-perf';
export const lanPerfMeta = '<meta name="' + lanPerfMetaName + '" content="1">';

export function isPrivateIPv4(host) {
  if (typeof host !== 'string' || !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(host)) return false;
  const [a, b, c, d] = host.split('.').map(Number);
  return Math.max(a, b, c, d) <= 255
    && (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
}

export function perfAccess(host, search, lanOptIn = false) {
  return new URLSearchParams(search).get('perf') === '1'
    && (host === 'localhost' || host === '127.0.0.1' || (lanOptIn === true && isPrivateIPv4(host)));
}

// Resolve only known gameplay entries; the caller must still validate the host.
export function lanPerfDocument(pathname, rc07) {
  if (pathname === '/' || pathname === '/index.html') return 'index.html';
  if (rc07 && pathname === '/room-305/index.html') return 'room-305/index.html';
  return null;
}
