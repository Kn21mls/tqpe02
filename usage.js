// Three anonymous counts: opened the site, started a round, finished a round.
// No names, room codes, cookies or device ids; the address is cut down to the
// step's own path before it leaves. Off until the owner turns on Web Analytics
// for this project in Vercel; then set `enabled` to true.
export const enabled = false;
export const steps = Object.freeze({visit: '/count/visit', start: '/count/round-start', finish: '/count/round-finish'});

export function createUsage(on = enabled, page = globalThis) {
  let ready = false;
  const seen = new Set();
  function open() {
    if (ready) return;
    ready = true;
    page.va ??= function va() { (page.vaq ??= []).push(arguments); };
    page.va('beforeSend', event => ({...event, url: page.location.origin + new URL(event.url, page.location.origin).pathname}));
    const script = page.document.createElement('script');
    script.src = '/_vercel/insights/script.js';
    script.defer = true;
    script.dataset.disableAutoTrack = '1';
    page.document.head.append(script);
  }
  return step => {
    const path = steps[step];
    if (!on || !path || step === 'visit' && seen.has(step)) return false;
    seen.add(step);
    open();
    page.va('pageview', {path, route: path});
    return true;
  };
}

export const countUsage = createUsage();
