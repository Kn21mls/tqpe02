// A plain sphere reads as a flat disc in the dark. Seams make it a ball and show it roll.
export function stitchBall(material) {
  material.customProgramCacheKey = () => 'basketball';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 seamAt;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n seamAt = position;');
    shader.fragmentShader = 'varying vec3 seamAt;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      {
        vec3 s = normalize(seamAt);
        float bow = abs(length(vec2(s.x * .92, abs(s.y) - 1.02)) - .72);
        float seam = min(min(abs(s.x), abs(s.z)), bow), edge = fwidth(seam) + .004;
        diffuseColor.rgb *= mix(.16, 1., smoothstep(.022, .022 + edge, seam));
        // Hands have darkened the leather unevenly.
        diffuseColor.rgb *= .90 + .10 * sin(s.x * 5. + s.y * 3.) * sin(s.z * 6. - s.y * 4.);
      }`);
  };
  return material;
}
