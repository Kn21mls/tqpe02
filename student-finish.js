// V3 carries the embroidery, tie and facial detail in the skinned colour stream.
// Use the same albedo for the minimum night light, preserving dark seams.
export function finishStudent(material) {
  const key = material.customProgramCacheKey, compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => key.call(material) + '-student-v3-' + (material.name === 'tie' ? 'green-tie' : 'stock');
  material.roughness = ({shoes:.41, hair:.65, badge:.55, tie:.66})[material.name] ?? .83;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    if (material.name === 'tie') {
      // Keep the woven pattern and near-neutral highlights; shift only the dye.
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 tieRGB = diffuseColor.rgb;
        float tieValue = max(tieRGB.r, max(tieRGB.g, tieRGB.b));
        float tieChroma = tieValue - min(tieRGB.r, min(tieRGB.g, tieRGB.b));
        diffuseColor.rgb = mix(tieRGB, vec3(.075, .66, .29) * tieValue,
          smoothstep(.04, .26, tieChroma / max(tieValue, .0001)));
      `);
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * .16 + .002;');
  };
}
