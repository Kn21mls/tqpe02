import {roomCodePattern} from './room-code.js';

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
      if (data.zoneRevision !== undefined &&
          (typeof data.zoneRevision !== 'string' || !/^[a-f0-9]{64}$/.test(data.zoneRevision))) return null;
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
    const localLan = data.kind === 'lan' && loopback(page.hostname) && loopback(lobby.hostname);
    return {listingURL, kind: data.kind, modes: data.modes.filter(mode => data.kind === 'lan' || mode !== 'operators'), base: lobby.origin, socketURL: socket.href,
      ...(data.kind === 'lan' && data.huntSteps === true ? {huntSteps:true} : {}),
      ...(data.kind === 'lan' && data.zoneRevision ? {zoneRevision: data.zoneRevision} : {}),
      ...(data.kind === 'lan' && data.seekSearch === true ? {seekSearch:true} : {}),
      ...(localLan && data.chaosCircuit === true ? {chaosCircuit:true} : {}),
      ...(localLan && data.operatorsAssignment === true ? {operatorsAssignment:true} : {}),
      localPreview: data.kind === 'online' && loopback(socket.hostname)};
  } catch {
    return null;
  }
}

// Never infer a public Worker upgrade from the site build. Older services
// return {rooms: []} for this query. Keep their existing modes playable.
export async function probeOperatorsCapability(service, request = fetch) {
  if (service?.kind !== 'online' || !service.listingURL) return 'unavailable';
  const url = new URL(service.listingURL);
  // Static loopback previews are not an allowed production origin.
  if (service.base && loopback(new URL(service.base).hostname) && !loopback(url.hostname)) return 'unavailable';
  url.searchParams.set('mode', 'operators');
  url.searchParams.set('capabilities', '1');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await request(url, {signal: controller.signal, cache: 'no-store', credentials: 'omit'});
    if (!response.ok) return 'unreachable';
    const reply = await response.json();
    if (reply?.operators === 1) return 'supported';
    return Array.isArray(reply?.rooms) ? 'legacy' : 'unreachable';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

export async function supportsOperators(service, request = fetch) {
  return await probeOperatorsCapability(service, request) === 'supported';
}

// Codes may be typed, copied as text, or pasted as an invite. An invite is
// only a source of a code: its host never chooses the room service.
export function readRoomCode(value) {
  const input = String(value ?? '').trim();
  let code = input.replace(/[\s-]+/g, ''); // Shown and read aloud as two groups.
  if (/^https?:\/\//i.test(input)) {
    try { code = new URL(input).searchParams.get('room') ?? ''; }
    catch { return ''; }
  }
  if (!/^[a-z0-9]+$/i.test(code)) return '';
  const normalized = code.toUpperCase();
  return roomCodePattern.test(normalized) ? normalized : '';
}

export function roomSocketURL(service, code, options) {
  const socket = new URL(service.socketURL);
  if (service.kind === 'online') {
    if (/^[a-f0-9]{64}$/.test(options?.mapVersion ?? '')) socket.searchParams.set('mapVersion', options.mapVersion);
    if (code) socket.searchParams.set('room', code);
    else if (options?.public) socket.searchParams.set('visibility', 'public');
  }
  return socket;
}
