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

// Only inject the LAN diagnostic marker into an explicitly selected game page.
// Return a fixed relative path, never a request-derived filesystem path.
export function lanPerfDocument(url, enabled) {
  if (enabled !== true || !isPrivateIPv4(url.hostname) || !perfAccess(url.hostname, url.search, true)) return null;
  switch (url.pathname) {
    case '/':
    case '/index.html': return 'index.html';
    case '/room-305/index.html': return 'room-305/index.html';
    case '/room-305/online.html': return 'room-305/online.html';
    default: return null;
  }
}
