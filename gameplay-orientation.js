// Phones play in landscape only. dist/turn-phone.css covers every page with the
// «turn your phone» screen; this pauses the game running behind it.
export const phoneUpright = '(pointer:coarse) and (orientation:portrait) and (max-width:600px)';

export function watchPhoneUpright(onUpright, view = window) {
  const query = view.matchMedia(phoneUpright);
  const check = () => { if (query.matches) onUpright(); };
  query.addEventListener?.('change', check);
  // Fallback for mobile engines that omit or delay orientation media changes.
  view.addEventListener('resize', check);
  return check;
}
