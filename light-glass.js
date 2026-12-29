// Refracting glass makes Three draw the whole opaque school a second time for
// every frame. A light pane is blended over the finished picture instead: one
// pass, the same tint and reflections. The change is made on the shared
// materials themselves, so doors, instances and split props all follow it.

// In a round with other people everyone looks through the same glass.
export function useLightGlass(quality, shared = false) {
  return shared || quality !== 'high';
}

// How much of its own surface a pane shows. Clear glass is nearly nothing; a
// milky or ribbed sheet, coloured water and dark glazing hide more.
export function paneOpacity({transmission, roughness, color}) {
  const milk = Math.max(0, roughness - .2) * .2;
  const tint = 1 - (color.r + color.g + color.b) / 3;
  return Math.min(.75, .06 + (1 - transmission) * .55 + milk + tint * tint * .5);
}

// These two face the street. From a lit room at night the outside is black, and
// the school grounds are not built to be looked at.
const street = /^(window_glass\.001|V54 • Рифлёное стекло двери)$/;

const light = {transmission: 0, transparent: true, depthWrite: false, forceSinglePass: true};

export function createLightGlass(model) {
  const panes = new Map();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const material of [].concat(mesh.material)) {
      if (!(material?.transmission > 0) || panes.has(material)) continue;
      const {opacity} = material, dark = street.test(material.name);
      panes.set(material, {
        original: {transmission: material.transmission, transparent: material.transparent,
          depthWrite: material.depthWrite, forceSinglePass: material.forceSinglePass, opacity},
        light: {...light, opacity: dark ? .95 : opacity * paneOpacity(material)},
        tint: material.color.getHex(), dusk: dark ? 0x050505 : material.color.getHex(),
      });
      keepHighlights(material);
    }
  });
  let enabled = false;
  return {
    count: panes.size,
    setEnabled(state) {
      if (state === enabled) return;
      enabled = state;
      for (const [material, look] of panes) {
        Object.assign(material, state ? look.light : look.original);
        material.color.setHex(state ? look.dusk : look.tint);
        material.needsUpdate = true;
      }
    },
  };
}

// Blending fades a lamp's reflection together with the pane. Bright spots
// cover what is behind them, as they do on real glass.
function keepHighlights(material) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => key.call(material) + '-light-glass';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      #ifndef USE_TRANSMISSION
        vec3 glint = totalSpecular + totalEmissiveRadiance;
        diffuseColor.a += (1. - diffuseColor.a) * clamp(max(glint.r, max(glint.g, glint.b)), 0., 1.);
      #endif
      #include <opaque_fragment>`);
  };
}
