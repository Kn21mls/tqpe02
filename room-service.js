const loopback = name => ['localhost', '127.0.0.1', '[::1]'].includes(name);

export function readRoomService(data, pageOrigin) {
  if (data?.protocol !== 1 || !['lan', 'online'].includes(data.kind)) return null;
  if (!Array.isArray(data.modes) || !data.modes.every(mode => typeof mode === 'string')) return null;
  try {
    const page = new URL(pageOrigin);
    const socket = new URL(data.socketURL);
    if (socket.username || socket.password || socket.search || socket.hash) return null;
    const secure = socket.protocol === 'wss:';
    if (!secure && socket.protocol !== 'ws:') return null;
    if (page.protocol === 'https:' && !secure) return null;
    let lobby = page;
    if (data.kind === 'lan') {
      if (socket.host !== page.host) return null;
      lobby = new URL(data.base);
      if (lobby.username || lobby.password || lobby.protocol !== page.protocol || lobby.port !== page.port) return null;
    } else if (!secure && !(loopback(page.hostname) && loopback(socket.hostname))) {
      return null;
    }
    let listingURL;
    if (data.listingURL) {
      const listing = new URL(socket);
      listing.protocol = secure ? 'https:' : 'http:';
      const url = new URL(data.listingURL, listing.origin);
      if (url.origin !== listing.origin || url.username || url.password || url.search || url.hash) return null;
      listingURL = url.href;
    }
    return {listingURL, kind: data.kind, modes: data.modes.filter(mode => data.kind === 'lan' || mode !== 'operators'), base: lobby.origin, socketURL: socket.href,
      localPreview: data.kind === 'online' && loopback(socket.hostname)};
  } catch {
    return null;
  }
}

// Never infer a public Worker upgrade from the site build. Older services
// return {rooms: []} for this query. Keep their existing modes playable.
export async function supportsOperators(service, request = fetch) {
  if (service?.kind !== 'online' || !service.listingURL) return false;
  const url = new URL(service.listingURL);
  // Static loopback previews are not an allowed production origin.
  if (service.base && loopback(new URL(service.base).hostname) && !loopback(url.hostname)) return false;
  url.searchParams.set('mode', 'operators');
  url.searchParams.set('capabilities', '1');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await request(url, {signal: controller.signal, cache: 'no-store', credentials: 'omit'});
    return response.ok && (await response.json()).operators === 1;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function roomSocketURL(service, code, options) {
  const socket = new URL(service.socketURL);
  if (service.kind === 'online') {
    if (code) socket.searchParams.set('room', code);
    else if (options?.public) socket.searchParams.set('visibility', 'public');
  }
  return socket;
}
