export const currentRoomMap = '93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6';

export const v108RoomMap = 'e7d149bb3aa64a003630a5af9e1f48b136b0728b61f4a5de8c5a79cd654626bb';

export function isV108RoomPage() {
  return globalThis.document?.body?.dataset.roomMap === 'current'
    && new URLSearchParams(globalThis.location?.search).get('school') === 'v108';
}

// A static site release cannot establish which map its live authority uses.
// New rooms use the newest map advertised by the configured service.
// Existing invites use their room's pinned map; unavailable probes fail back
// to the original client, not to a blind mismatch.
export async function selectRoomMap(service, code, request = fetch) {
  if (!service?.listingURL) return 'legacy';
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
      if (!response.ok) return 'legacy';
      const data = await response.json();
      const versions = code ? [data?.roomMapVersion]
        : [data?.mapVersion, ...(Array.isArray(data?.mapVersions) ? data.mapVersions : [])];
      if (versions.includes(v108RoomMap)) return 'v108';
      if (versions.includes(currentRoomMap)) return 'rc07';
      return 'legacy';
    } catch {}
  }
  return 'legacy';
}

export async function roomUsesCurrentMap(service, code, request) {
  return await selectRoomMap(service, code, request) === 'rc07';
}
