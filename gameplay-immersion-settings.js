export const readGameTape = value => value === 'lite' ? 'lite' : 'off';
export const readStrideIntensity = value => Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 65;
export const gameTapeForSession = (settings, mode) =>
  mode === 'solo' && settings.quality !== 'potato' && !settings['hud-reduced-motion'] ? readGameTape(settings['gameplay-tape']) : 'off';
