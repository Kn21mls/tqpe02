// V3 carries the embroidery, tie and facial detail in the skinned colour stream.
// Use the same albedo for the minimum night light, preserving dark seams.
export function finishStudent(material) {
  const key = material.customProgramCacheKey, compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => key.call(material) + '-student-v3';
  material.roughness = ({shoes:.41, hair:.65, badge:.55, tie:.66})[material.name] ?? .83;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * .16 + .002;');
  };
}
