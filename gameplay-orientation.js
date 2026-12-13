// Recommend a wider view before gameplay or from pause. Never rotate the DOM,
// request fullscreen, lock the screen, or interrupt a live match.
const phonePortrait = '(pointer: coarse) and (orientation: portrait) and (max-width: 850px)';
const dismissKey = 'nis-touch-orientation-dismissed';
const words = {
  ru: ['Поверни телефон', 'В горизонтальном положении лучше видно школу и кнопки управления.', 'Остаться в вертикальном'],
  en: ['Turn your phone', 'Landscape gives you a wider view of the school and controls.', 'Keep portrait'],
};

export function mountGameplayOrientation(root, {view = root.ownerDocument.defaultView, onHide = () => {}} = {}) {
  const narrowPortrait = view.matchMedia(phonePortrait);
  const title = root.querySelector('strong'), note = root.querySelector('p'), dismiss = root.querySelector('button');
  let playing = false, dismissed = false;
  try { dismissed = view.sessionStorage.getItem(dismissKey) === '1'; } catch {}
  function render() {
    const hide = !playing || dismissed || !narrowPortrait.matches;
    if (root.hidden !== hide) {
      const restore = hide && root.ownerDocument.activeElement === dismiss;
      root.hidden = hide;
      if (restore) onHide();
    }
  }
  narrowPortrait.addEventListener?.('change', render);
  // Fallback for mobile engines that omit or delay orientation media changes.
  view.addEventListener('resize', render);
  dismiss.addEventListener('click', () => {
    dismissed = true;
    try { view.sessionStorage.setItem(dismissKey, '1'); } catch {}
    render();
  });
  render();
  return {
    setPlaying(value) { playing = value; render(); },
    localize(language) {
      const line = words[language === 'en' ? 'en' : 'ru'];
      [title.textContent, note.textContent, dismiss.textContent] = line;
    },
  };
}
