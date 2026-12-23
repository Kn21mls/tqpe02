export const currentRoomMap = '93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6';

// A static site release cannot establish which map its live authority uses.
// New rooms opt into RC07 only after the configured service advertises it.
// Existing invites use their room's pinned map; unavailable probes fail back
// to the original client, not to a blind mismatch.
export async function roomUsesCurrentMap(service, code, request = fetch) {
  if (!service?.listingURL) return false;
  const url = new URL(service.listingURL);
  url.searchParams.set('capabilities', '1');
  if (code) url.searchParams.set('room', code);
  // A slow school line can take seconds just to connect. Giving up early would
  // open the original client on another map, so ask patiently and once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await request(url, {
        signal: AbortSignal.timeout(8000), credentials: 'omit', cache: 'no-store',
      });
      if (!response.ok) return false;
      const data = await response.json();
      return code ? data?.roomMapVersion === currentRoomMap
        : data?.mapVersion === currentRoomMap || (Array.isArray(data?.mapVersions) && data.mapVersions.includes(currentRoomMap));
    } catch {}
  }
  return false;
}
