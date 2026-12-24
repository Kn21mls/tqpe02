import {DynamicDrawUsage, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3} from 'three';

// Soft dark spots where a body meets the floor, all in one draw. The school's
// light is baked, so without them a character looks pasted over the picture.
const spotFade = .30;      // a limb this high above the floor leaves no spot
function spotMesh(count) {
  const geometry = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    vertexShader: `
      varying vec2 spot;
      varying float weight;
      void main() {
        spot = position.xz;
        // The unused column of a flat matrix carries the weight of its spot.
        weight = instanceMatrix[1].y;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position.x, 0., position.z, 1.);
      }`,
    fragmentShader: `
      varying vec2 spot;
      varying float weight;
      void main() {
        float fall = max(0., 1. - dot(spot, spot));
        gl_FragColor = vec4(0., 0., 0., weight * fall * fall);
      }`
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.name = 'contact shadow';
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

export function createContactShadow(root, spots, strength = .84) {
  const mesh = spotMesh(spots.length), {geometry, material} = mesh;
  root.add(mesh);
  const point = new Vector3(), matrix = new Matrix4();
  return {
    mesh,
    // `flat` falls to zero on stairs, where a level spot would hang in the air.
    settle(flat = 1) {
      root.updateMatrixWorld(true);
      spots.forEach(({bone, at, wide, long = wide, weight = 1, always = false}, i) => {
        root.worldToLocal(bone.localToWorld(point.copy(at)));
        const height = Math.max(0, point.y), near = Math.max(0, 1 - height / spotFade);
        const grow = 1 + Math.min(1, height / spotFade) * .5;
        matrix.makeScale(wide * grow, strength * weight * flat * (always ? 1 : near), long * grow);
        matrix.setPosition(point.x, .034, point.z); // above floor tape and tiles
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = flat > .02;
    },
    dispose() { root.remove(mesh); mesh.dispose(); geometry.dispose(); material.dispose(); }
  };
}

// The same spots under loose things. Each one is given its place on the floor and
// how far above it the thing is, so a thrown ball loses its shadow and finds it again.
const looseFade = .7;
export function createLooseShadows(scene, count) {
  const mesh = spotMesh(count), matrix = new Matrix4();
  mesh.name = 'loose shadow';
  scene.add(mesh);
  return {
    mesh,
    place(i, x, floor, z, radius, gap) {
      const near = Math.max(0, 1 - gap / looseFade), size = near && radius * (1 + gap / looseFade);
      matrix.makeScale(size, .78 * near * near, size).setPosition(x, floor + .012, z);
      mesh.setMatrixAt(i, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    },
    clear(i) { this.place(i, 0, 0, 0, 0, looseFade); },
    dispose() { scene.remove(mesh); mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); }
  };
}
