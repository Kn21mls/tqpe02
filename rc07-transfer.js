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
      let received = 0, failures = 0, attempts = 0;
      while (received < length) {
        if (++attempts > 8) throw Error('Too many interruptions while loading ' + url);

        const before = received;
        const controller = new AbortController();
        const timeout = () => setTimeout(() => controller.abort(), 35_000);
        let timer = timeout();
        try {
          const headers = received ? {Range:'bytes=' + received + '-'} : undefined;
          const response = await fetch(url + '.part' + index, {signal:controller.signal,headers});
          if (response.status === 200 && received) {
            // A host without range support sends the whole piece again.
            loaded -= received;
            received = 0;
          } else if (response.status === 206) {
            const expected = 'bytes ' + received + '-' + (length-1) + '/' + length;
            if (response.headers.get('Content-Range') !== expected) throw Error('Unexpected asset range');
          } else if (!response.ok) throw Error('HTTP ' + response.status);
          const reader = response.body.getReader();
          for (;;) {
            const {value, done} = await reader.read();
            if (done) break;
            clearTimeout(timer);
            timer = timeout();
            if (received + value.length > length) throw Error('Oversized asset piece');
            buffer.set(value, offset + received);
            received += value.length;
            loaded += value.length;
            report(loaded / bytes);
          }
          if (received !== length) throw Error('Incomplete asset piece');
        } catch (error) {
          if (received > before) failures = 0;
          else if (++failures >= 3) throw Error('Could not load ' + url + ' part ' + index,{cause:error});
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,parts)},worker));
  return buffer;
}
