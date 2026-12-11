// Companion to check-pushpull-glb.mjs: uses the exact shipped GLB, normal
// picking and real compound Rapier bodies. Positioning here is staging;
// this probe does not exercise browser input, two clients or online authority.
import assert from 'node:assert/strict';
import {PerspectiveCamera, Quaternion, Raycaster, Scene, Vector3} from 'three';
import {installDoors, roomDoorKeys} from '../doors.js';
import {createSchoolPhysics} from '../school-physics.js';
import {scanSchoolProps} from '../school-props.js';

const id = 'desk_laminate_001#mq4a3e';
const key = '6144:361:2990';
const doorway = new Vector3(61.140625, 3.60009765625, 29.6015625);
const across = new Vector3(1, 0, -1).normalize();
const tangent = new Vector3(1, 0, 1).normalize();
const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const eye = 1.62, step = 1 / 60;
const project = point => point.clone().sub(doorway).dot(across);
const at = distance => doorway.clone().addScaledVector(across, distance);
const seeds = [
  {name: 'closed leaf', opening: 0, player: -2.92, desk: -1.86, advance: -.70, approach: true},
  {name: 'open leaf, approach', opening: 1, player: -2.92, desk: -1.86, advance: -1.17, approach: true},
  {name: 'open leaf, positive swing', opening: 1, player: .58, desk: -1.22, advance: .855, approach: false},
  {name: 'open leaf, negative swing', opening: -1, player: .58, desk: -1.22, advance: .855, approach: false},
];

export function checkGripDoorway(model) {
  for (const scenario of seeds) {
    const room = model.clone(true), scene = new Scene(), camera = new PerspectiveCamera();
    camera.position.copy(at(scenario.player)).y += eye;
    scene.add(room, camera);
    const doors = installDoors(room, {extended: true});
    const hinge = roomDoorKeys(doors).get(key);
    assert.ok(hinge?.userData.leafBounds, 'exact authored diagonal leaf');
    hinge.rotation.y = scenario.opening * Math.PI / 2;
    scene.updateMatrixWorld(true);
    const meshes = [];
    room.traverse(object => { if (object.isMesh) meshes.push(object); });
    const entry = scanSchoolProps(meshes).entries.find(prop => prop.id === id);
    assert.equal(entry?.mass, 24, 'the actual fitting desk is a heavy compound prop');
    const ray = new Raycaster();
    ray.firstHitOnly = true;
    const hit = (origin, direction, range) => {
      ray.set(origin, direction);
      ray.far = range;
      return ray.intersectObjects(meshes.filter(object => object.visible), false)[0];
    };
    const floor = hit(camera.position, down, 2);
    assert.ok(floor && Math.abs(camera.position.y - eye - floor.point.y) < .04, 'authored floor under holder');
    const physics = createSchoolPhysics({scene, meshes, doors, camera, hit});
    try {
      for (let i = 0; i < 160; i++) physics.update(step, eye, null);
      const seed = at(scenario.desk);
      seed.y = entry.centre.y;
      const rotation = new Quaternion().setFromAxisAngle(up, Math.PI / 2);
      assert.ok(physics.applyRemote({id, p: seed.toArray(), q: rotation.toArray(), owner: null, state: 'idle'}));
      for (let i = 0; i < 20; i++) physics.update(step, eye, null);
      const prop = physics.reviewFurniture().entries.find(row => row.name === entry.name && row.centre.distanceTo(entry.centre) < .001);
      const before = prop.visual.position.clone();
      const targets = scenario.approach ? [-1.86, -2.07, -2.22, -2.37, -2.53, -2.62] : [-.4, -.55, -.7, -.9];
      let picked = false;
      search: for (const d of targets) for (const offset of [0, .04, -.04, .10, -.10]) for (const y of [4.34, 4.30, 4.23, 4.12]) {
        const target = at(d).addScaledVector(tangent, offset);
        target.y = y;
        camera.lookAt(target);
        camera.updateMatrixWorld(true);
        if (physics.reviewFurniture().aimed === prop.id) { picked = true; break search; }
      }
      assert.ok(picked && physics.grab(false, true), 'normal collider pick ray grabs the exact desk');
      const originalGrip = physics.gripContact().local;
      for (let i = 0; i < 410; i++) {
        const dx = .010 * across.x, dz = .010 * across.z;
        const allowed = physics.limitGripTravel(dx, dz, eye);
        camera.position.x += dx * allowed;
        camera.position.z += dz * allowed;
        camera.updateMatrixWorld(true);
        physics.update(step, eye, {dx: dx * allowed, dz: dz * allowed, active: true, yaw: Math.atan2(across.x, across.z)});
        if (!physics.heldInfo() || project(prop.visual.position) > scenario.advance) break;
      }
      const final = prop.visual.position.clone();
      const verts = entry.parts.flatMap(part => part.local.map(point => point.clone().applyMatrix4(part.matrix)
        .sub(entry.centre).applyQuaternion(prop.visual.quaternion).add(final)));
      const front = Math.max(...verts.map(project)), rear = Math.min(...verts.map(project));
      assert.ok(Math.abs(final.y - before.y) < .055, 'the desk remains on the authored floor');
      if (!scenario.opening) {
        assert.ok(final.distanceTo(before) > .6 && front < .035, 'the real closed leaf stops the actual compound desk');
      } else {
        assert.deepEqual(physics.gripContact()?.local, originalGrip, 'same physical anchor while moving');
        if (scenario.approach) assert.ok(project(final) > -1.17, 'user-side shove puts desk in reach');
        else assert.ok(rear > .10, 'every convex source vertex clears the open doorway');
      }
      physics.update(step, eye, null);
      assert.equal(physics.heldInfo(), null, 'release detaches');
      if (!scenario.opening) {
        for (let i = 0; i < 36; i++) physics.update(step, eye, null);
        assert.ok(prop.visual.position.distanceTo(final) < .065, 'releasing a jammed desk does not push it through the door');
      }
      console.log(`${scenario.name}: desk moved ${final.distanceTo(before).toFixed(3)} m, rear/front ${rear.toFixed(3)}/${front.toFixed(3)} m from door, released.`);
    } finally { physics.dispose(); }
  }
}
