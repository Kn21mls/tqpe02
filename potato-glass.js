// The exact packed map was checked: only these five surfaces use transmission.
// The satin sheets in the atrium are the translucent fixture diffusers. Leaving
// them on the original material still triggers Three's opaque replay in the atrium.
const paneProfiles = new Map([
  ['55 · Стекло', {meshes: 2, transmission: 1, opacity: .10}],
  ['V54 • Рифлёное стекло двери', {meshes: 1, transmission: .66, opacity: .28}],
  ['Молочный пластик · сатин', {meshes: 2, transmission: .86, opacity: .19}],
]);

export function potatoGlassRequested(search) {
  return new URLSearchParams(search).get('potatoGlass') === 'light';
}

// A lightweight pane does not blur the scene behind it. Keep authored
// visibility in multiplayer and scripted modes even with the opt-in URL.
export function usePotatoGlass(quality, solo, multiplayer, rc07 = false) {
  const light = quality === 'potato' || (rc07 && ['adaptive','low','medium'].includes(quality));
  return light && Boolean(solo) && !multiplayer;
}

// Call only for the verified map digest and after finishSurfaces has attached
// the school's baked-lighting callback. No geometry, bounds, object identity,
// side, layer, transform, textures or authored materials change.
export function createPotatoGlass(meshes) {
  const candidates = [], counts = new Map();
  for (const mesh of meshes) {
    const source = mesh.material;
    if (Array.isArray(source)) {
      if (source.some(material => material?.transmission > 0)) return null;
      continue;
    }
    if (!(source?.transmission > 0)) continue;
    const profile = paneProfiles.get(source.name);
    if (!profile || !source.isMeshPhysicalMaterial || source.transparent ||
      Math.abs(source.transmission - profile.transmission) > .0001 || source.transmissionMap ||
      source.alphaMap || source.alphaTest || source.opacity !== 1) return null;
    counts.set(source.name, (counts.get(source.name) || 0) + 1);
    candidates.push({mesh, source, opacity: profile.opacity});
  }
  if ([...paneProfiles].some(([name, {meshes}]) => counts.get(name) !== meshes)) return null;

  const alternatives = new Map();
  for (const entry of candidates) {
    const {source, opacity} = entry;
    if (!alternatives.has(source)) {
      const tint = source.clone();
      // Material.clone does not copy the shader hooks added by finishSurfaces.
      tint.onBeforeCompile = source.onBeforeCompile;
      tint.customProgramCacheKey = source.customProgramCacheKey;
      tint.transmission = 0;
      tint.transparent = true;
      tint.opacity = opacity;
      tint.depthWrite = false;
      // Single submission with the original DoubleSide; not two transparent draws.
      tint.forceSinglePass = true;
      alternatives.set(source, tint);
    }
    entry.tint = alternatives.get(source);
  }
  const active = [];
  return {
    begin() {
      for (const entry of candidates) {
        if (entry.mesh.material !== entry.source) continue;
        entry.mesh.material = entry.tint;
        active.push(entry);
      }
    },
    end() {
      for (const {mesh, tint, source} of active) {
        if (mesh.material === tint) mesh.material = source;
      }
      active.length = 0;
    },
  };
}
