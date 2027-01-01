import * as T from 'three';
import {createCamcorderModel} from './operator-camcorder.js';
import {createFinder} from './operator-finder.js';

export const deviceWrist = Object.freeze([.153, -.067, .042]);
const progress = (dt, gentle) => gentle ? 1 : 1 - Math.exp(-Math.max(0, dt) * 15);

export function createOperatorCamera(scene, playSound) {
  const overlay = new T.Scene();
  const view = new T.PerspectiveCamera(57, 1, .015, 2);
  const sky = new T.HemisphereLight(0xe4e6dc, 0x666a78, 2);
  const lamp = new T.DirectionalLight(0xfff9e7, 1.25);
  lamp.position.set(-.2, .4, .5);
  overlay.add(sky, lamp);
  const wristA = new T.Vector3(), wristB = new T.Vector3();
  let finder, local, remote, step = 0, lift = 0, remoteStep = 0, remoteLift = 0, offer = 0, remoteOffer = 0;
  let elapsedSinceTap = Infinity, previousHolder, previousRecording, time = 0;
  let rendered = 0, remoteVisible = false, state, close = false;
  function hide() {
    if (remote) remote.root.visible = false;
    if (local) local.root.visible = false;
    remoteVisible = false;
    step = lift = remoteStep = remoteLift = offer = remoteOffer = 0;
    elapsedSinceTap = Infinity;
    previousHolder = state = undefined;
    previousRecording = undefined;
    finder?.sleep();
  }
  return {
    update({snapshot, self, actor, dt, now, blocked, reduced, moving}) {
      if (snapshot?.phase !== 'filming') { hide(); return false; }
      time = now;
      state = snapshot;
      const holder = state.holder;
      const mode = state.device ?? (state.recording ? 'raised' : 'held');
      const isLocal = holder != null && holder === self;
      const own = isLocal && !blocked;
      const gaze = T.MathUtils.clamp(state.lensPitch || 0, -.9, .9);
      const visible = mode !== 'stowed';
      const raised = mode === 'raised';
      const recording = Boolean(state.recording);
      // Keep the camcorder with the current owner until the authoritative accept.
      // Lower/extend it on offer; refusal or timeout eases back to the same framing.
      const presenting = Boolean(state.passing) && !recording;
      const amount = progress(dt, reduced);
      if (previousHolder !== holder) {
        remoteStep = remoteLift = offer = remoteOffer = 0;
        if (!isLocal) step = lift = 0;
        if (own && previousHolder != null) playSound('click');
      }
      if (Boolean(previousRecording) !== recording) {
        // A handoff seals the sender's take. The recipient only hears the
        // clasp; an initial or reconnected snapshot is not a camera tap.
        const author = (state.recording ?? previousRecording)?.owner;
        if (own && previousHolder === self && author === self) playSound(recording ? 'start' : 'stop');
        elapsedSinceTap = 0;
      }
      previousHolder = holder;
      previousRecording = state.recording;
      elapsedSinceTap += dt;
      const tap = reduced ? 0 : Math.max(0, 1 - elapsedSinceTap / .24);
      step = T.MathUtils.lerp(step, own && visible ? 1 : 0, amount);
      lift = T.MathUtils.lerp(lift, raised && !presenting ? 1 : 0, amount);
      offer = T.MathUtils.lerp(offer, presenting ? 1 : 0, amount);
      if (step > .015 && own) {
        if (!local) {
          finder = createFinder();
          local = createCamcorderModel(finder.panel);
          overlay.add(local.root);
        }
        close = raised && !presenting || lift > .5;
        local.root.visible = true;
        // Position follows the player, but not camera-roll comfort effects.
        // Keep the centre clear at rest; raise a physical screen, not a camera cut.
        const bob = reduced ? 0 : Math.min(1, moving || 0) * .004 * Math.sin(time / 123);
        // The glass is 39 mm to the left of the tape mechanism.
        local.root.position.set(.039 + .107*(1-lift), -.001 - .051*(1-lift) - (1-step)*.18 + bob,
          -.148 - .196*(1-lift) - .048*offer);
        local.root.rotation.set(-.012 - .31*(1-lift), -.19*(1-lift), -.048*(1-lift) + .08*offer);
        local.pose(tap, recording);
      } else if (local?.root.visible) {
        local.root.visible = false;
        finder.sleep();
      }
      const peer = holder != null && !isLocal && actor?.root.visible && !actor.down ? actor : null;
      if (peer && (visible || remoteStep > .025)) {
        if (!remote) {
          remote = createCamcorderModel();
          scene.add(remote.root);
        }
        const body = peer.root;
        remoteStep = T.MathUtils.lerp(remoteStep, visible ? 1 : 0, amount);
        remoteLift = T.MathUtils.lerp(remoteLift, raised && !presenting ? 1 : 0, amount);
        remoteOffer = T.MathUtils.lerp(remoteOffer, presenting ? 1 : 0, amount);
        const reach = .29 + .038*remoteLift + .045*remoteOffer;
        remote.root.position.copy(body.position);
        remote.root.position.x -= Math.sin(body.rotation.y)*reach;
        remote.root.position.z -= Math.cos(body.rotation.y)*reach;
        remote.root.position.y += (peer.crouched ? .93 : 1.29) + .13 * remoteLift
          - .21*(1-remoteStep) - .027*remoteOffer + Math.sin(gaze)*.12*remoteLift;
        remote.root.rotation.set(gaze * remoteLift - .27*(1-remoteLift), body.rotation.y, .08*remoteOffer, 'YXZ');
        remote.root.visible = remoteVisible = remoteStep > .025;
        remote.pose(tap, recording);
        if (remoteVisible) {
          remote.root.updateMatrixWorld();
          peer.model?.setDeviceGrip(
            remote.root.localToWorld(wristA.fromArray(deviceWrist)),
            remote.root.localToWorld(wristB.set(-deviceWrist[0], deviceWrist[1], deviceWrist[2])));
        }
      } else {
        remoteStep = remoteLift = remoteOffer = 0;
        remoteVisible = false;
        if (remote) remote.root.visible = false;
      }
      return Boolean(local?.root.visible || remoteVisible);
    },
    render(renderer, worldView, sceneColor, settings) {
      if (!local?.root.visible || !state) return false;
      finder.refresh(renderer, scene, worldView, sceneColor, {...settings, close, time, state});
      view.aspect = worldView.aspect;
      view.updateProjectionMatrix();
      const distance = Math.max(1, 1.82 / view.aspect);
      const {x, y, z} = local.root.position;
      local.root.position.set(x, y * distance, z * distance);
      const autoClear = renderer.autoClear;
      // The viewer's hands stay on this side of nearby walls and cannot be
      // captured recursively by the optical pass.
      try {
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(overlay, view);
        rendered++;
        return true;
      } finally {
        renderer.autoClear = autoClear;
        local.root.position.set(x, y, z);
      }
    },
    debug: () => ({
      state: state?.device ?? null, local: Boolean(local?.root.visible), remote: remoteVisible, rendered,
      finder: finder?.frames ?? 0, finderPath: finder?.path, fallbackFrames: finder?.fallbackFrames ?? 0, recording: Boolean(state?.recording),
    }),
    dispose() {
      hide();
      local?.dispose();
      remote?.dispose();
      finder?.dispose();
    },
  };
}
