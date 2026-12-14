// Each immutable release asset has small, independently retryable pieces.
export const partBytes = 768_000;
export async function readParts(url, bytes, report = () => {}) {
  const buffer = new Uint8Array(bytes);
  const parts = Math.ceil(bytes / partBytes);
  let next = 0, loaded = 0;
  async function worker() {
    while (next < parts) {
      const index = next++;
      const offset = index * partBytes;
      const length = Math.min(partBytes, bytes - offset);
      for (let attempt = 0; ; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const response = await fetch(url + '.part' + index, {signal:controller.signal,
            cache:attempt ? 'reload' : 'default'});
          if (!response.ok) throw Error('HTTP ' + response.status);
          const part = await response.arrayBuffer();
          if (part.byteLength !== length) throw Error('Incomplete asset piece');
          buffer.set(new Uint8Array(part), offset);
          loaded += length;
          report(loaded / bytes);
          break;
        } catch (error) {
          if (attempt >= 2) throw Error('Could not load ' + url + ' part ' + index, {cause:error});
        } finally {
          clearTimeout(timer);
        }
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(5,parts)},worker));
  return buffer;
}
