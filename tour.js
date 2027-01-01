import {isV108RoomPage, v108RoomMap} from './room-map-version.js';
import {buildEveningField, installEveningField, lightEveryLamp} from './after-hours-field.js';
import {createEveningScene} from './after-hours-scene.js';
let eveningScene, acousticHint;
import {recessLk3Entrance} from './lk3-recess.js';
import {closeNetworkRoomDoors, withRC07PortalOpen} from './rc07-network-map.js';
import {canRetryFullMap, roomStreamMode, streamDetailsAllowed} from './streaming-budget.js';
import {repairStairEntry, shortFlight, shortRiser} from './stair-entry.js';
import {gripAccess} from './grip-access.js';
import {createSurfaceFinish,surfaceFinishAllowed} from './surface-finish.js';
import {currentSchoolField, installSchoolField, loadSchoolField} from './school-field.js';
import {canUnzip, download, unzip} from './rc07-transfer.js';
import {binPrecisionEnabled, createBinPrecisionRecord} from './bin-precision.js';
import {createTennisVolley, tennisVolleyGoal} from './tennis-volley.js';
import {observeTennisCatch} from './tennis-catch-audio.js';
import {carryLocomotion} from './carry-locomotion.js';
import {createBottleChallenge, bottlePracticeGoal, bottlePracticeLimit} from './bottle-challenge.js';
import {createBallActivityRecords} from './ball-activity-records.js';
import {createHoopChallenge, hoopChallengeSeconds, hoopChallengeTarget} from './hoop-challenge.js';
import {furnitureGripWalkSpeed} from './furniture-grip.js';
import {createPotatoGlass, potatoGlassRequested, usePotatoGlass} from './potato-glass.js';
import {createLightGlass} from './light-glass.js';
import {createFarDetails} from './far-details.js';
import {linkFirstView} from './first-view.js';
import {createSchoolViews, readViews, viewsFile} from './school-views.js';
import {createMapRenderRanges, profiledMapGeometry} from './map-render-ranges.js';
import {createSchoolBatches} from './school-batches.js';
import {createPerfDiagnostics} from './perf-diagnostics.js';
import {lanPerfMetaName, perfAccess} from './perf-access.js';
import {comparePotatoOutput, resolvePotatoOutput} from './perf-output-probe.js';
import {createPerfRoute} from './perf-route.js';
import {scanSchoolProps, splitSchoolProp} from './school-props.js';
import {loadArenaNavigation, loadZoneNavigation} from './arena-navigation.js';
import * as T from 'three';
import {loadSchoolMap, soloLight, takeWarmSchoolGeometry} from './school-map.js';
import {createRemoteStudents} from './remote-students.js';
import {createMimicActor} from './mimic-actor.js';
import {createPlayerNameplates} from './player-nameplates.js';
import {poseAirborne, poseCrouched} from './room-snapshots.js';
import {aimedShoveTarget, carryChoice, createSelfFallRecovery, createShoveRecovery} from './player-shove.js';
import {createSoloSession, directorMode} from './solo.js';
import {createBasketRecord} from './basket-record.js';
import {createLocalAchievements, nextBinPrecisionTarget} from './local-achievements.js';
import {corridorFade, corridorFixtureMaterial, createCorridorLightCue} from './corridor-lights.js';
import {findSchoolPanelSites, openPanelSites, pickSchoolPanels} from './hunt-layout.js';
import panelSites from './hunt-panel-sites.json' with {type:'json'};
import panelSitesV108 from './hunt-panel-sites-v108.json' with {type:'json'};
import {buildSchoolHuntArena, createArenaRaycast} from './hunt-arena.js';
import {repairExitText, leaveRepairOnMovement, huntLidResult, soloLid} from './hunt-decision.js';
import {huntObjective} from './hunt-objectives.js';
import {huntNights} from './hunt-nights.js';
import {stationTask, stationStep, openStation} from './hunt-station.js';
import {bindStationDialog} from './hunt-station-view.js';
import {createHuntPanels} from './hunt-panels.js';
import {stepAroundCabinets} from './hunt-cabinet.js';
import {createHuntSession} from './hunt.js';
import {newHuntSparks} from './hunt-spark-audio.js';
import {createMonitorGait, lensHeight} from './monitor-gait.js';
import {createHuntLights} from './hunt-lights.js';
import {createHuntAudio, networkHuntSignal, soloHuntSignal} from './hunt-audio.js';
import {shouldPlayStudentExhale} from './student-exertion-audio.js';
import {schoolAudioHorrorIntensity, schoolAudioOutput} from './school-audio.js';
import {createHallMonitor, prepareHallMonitor} from './hall-monitor.js';
import {createRoomToneBeat, playPanelContact, groundContactMaterial, groundStepSurface, playDoor, playFurnitureMotion, playImpact, playJump, playLampStarter, playMonitorBreath, playPhoneSound, playSpark, playStep, playStudentExhale, playTennisCatch, playThrow, schoolAudioRunning, setCoverAudio, setCorridorLampLoss, setSchoolAcoustics, setSchoolAudio, unlockSchoolAudio, unlockSchoolAudioOnGameInput, updateSchoolListener} from './school-audio.js';
import {worldSoundSource} from './audio-spatial.js';
import {acousticProbeInterval, createAcousticZoneTracker, schoolAcousticZone} from './audio-zones.js';
import {aimedCover, clearCoverEntry, clearCoverExit, clearCoverPassage, createCoverCatalogue, prepareCoverSpots, releaseCoverSpots, setCoverDoor, usesReviewedGreyLocker, reviewedGreyLockerPeekPitch, waitForCoverRelease, confirmCoverRelease} from './cover.js';
import {schoolItems} from './school-items.js';
import {createItemWheel} from './item-wheel.js';
import {itemPointerTime, itemPointerRelease, throwHoldMs} from './item-input-timing.js';
import {huntRules, lidSecondsFor} from './hunt-rules.js';
import {createHuntMarkers} from './hunt-markers.js';
import {gameCopy} from './game-copy.js';
import {chaosBearing, deliveryCrates, insideDeliveryZone} from './chaos-delivery.js';
import {createCircuitRing, circuitPrompt} from './chaos-circuit-hud.js';
import {createPlayerLegs} from './player-legs.js';
import {createFootstepClock} from './footstep-phase.js';
import {createStudentBody} from './student-body.js';
import {withFirstPersonRecoveryAnchor} from './first-person-student.js';
import {cameraStagger, createSteadyCamera, keepRecoveryCameraClear, prepareRecoveryCameraOffset} from './camera-stagger.js';
import {bindPointerHold, createStick, lookDelta} from './touch-stick.js';
import {createBodyGraph} from './body-graph.js';
import {createHeadroomProbe} from './stance-headroom.js';
import {makeFlightClearance, makeFlightMeshSweep, playerSweepHeights} from './player-clearance.js';
import {createStudentActor,prepareStudentModel,prepareUnknownStudentModel} from './student-model.js';
import {DoorSwings,installDoors,roomDoorKeys,syncSchoolDoorAngles} from './doors.js';
import {fitLibraryEntrance,registerLibraryDoors} from './structural-library.js';
import {clearF2CorridorBlocker} from './structural-corridor-f2.js';
import {closeInfoCenterFascia} from './structural-infocenter-fascia.js';
import {restoreLoungeF2} from './structural-lounge-f2.js';
import {applyGroundFloorReview} from './oral-hall.js';
import {removeMarkedLoungeLockerBank} from './lounge-end-locker-bank.js';
import {narrowPassage, roomDoorTouches} from './room-door-fit.js';
import {lightInterior,loadSurfaceTextures,finishSurfaces} from './interior.js';
import {createNightOutput} from './night-output.js';
import {canUseLightLab,createSchoolLightLab,lightLabMap,lightLabModes,lightLabViews,requestedLightLab} from './school-light-lab.js';
import {renderQuality} from './render-quality.js';
import {syncRenderViewport} from './render-viewport.js';
import {createAdaptiveResolution} from './adaptive-resolution.js';
import {bindable, bindingLabel, keyHint, resolve as boundKey} from './key-bindings.js';
import {createNearestHit} from './nearest-hit.js';
import {createDarkSight} from './night-grade.js';
import {createStillCollision} from './still-collision.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import {finishBoundsTrees, postponeBoundsTrees} from './late-bounds.js';
import {buildMapBoundsTrees} from './map-load-queue.js';
T.Mesh.prototype.raycast=acceleratedRaycast;
const $=id=>document.getElementById(id);
let player, emoteCamera, studentModel = null, unknownStudentModel = null;
let nightOutput, surfaceFinish;
const darkSight = createDarkSight();
let renderer,camera,scene,map,pending,active=false,paused=false,selected,drag=null;
import {createOperatorsWorldReplay} from './operators-world-replay.js';
import {operatorsRules} from './operators-round.js';
import {createOperatorCamera} from './operator-camera.js';

let dirty=true;
// Optional, presentation-only coaching. Learn from accepted local input and
// authoritative snapshots, never by changing physics or sending a command.
let gameGuide, guideDistance = 0, guideTurn = 0, guideDoor = null, guideDoorUntil = 0;
export function setGameGuide(next) {
  gameGuide = next;
  guideDistance = guideTurn = 0;
  guideDoor = null;
}
const soloGuide = () => Boolean(gameGuide && solo && !multiplayer);

let doors, solo, hunt, huntArena, savedDoors;
const schoolPanelSites = new Map(); // One checked list of wall places per night, found on first use.
const huntLights = createHuntLights();
const huntAudio = createHuntAudio({output: schoolAudioOutput, intensity: schoolAudioHorrorIntensity});
let huntOutcome = '';
let monitorTemplate, captureView, monitorView;
const monitorEye = 1.89;
let huntStationSeed = null;
// Hunt actions held on E: opening a panel lid (students) or «Прислушаться» (the Hall Monitor).
let useHeld = false, keyboardUseHeld = false, lid = null, listenHold = 0, rushUntil = 0, markers;
const usesStamina = () => Boolean(solo || hunt || multiplayer?.arena);
const canFly = () => !multiplayer && !foyer && (!usesStamina() || (rc07 && solo && !hunt));
const inSchoolLobby = () => Boolean(multiplayer?.game?.lobbySpawn && multiplayer.game.phase === 'wait');
const networkSchool = () => multiplayer?.game?.schoolRevision !== undefined;
const seekOnly = () => multiplayer?.game?.seekSearch && multiplayer.game.role === 'seeker';
const networkStopped = () => {
  const match = multiplayer?.arena ? multiplayer.game : null;
  if (!multiplayer?.arena || inSchoolLobby()) return false;
  if (!match || !match.spawn || multiplayer.caught) return true;
  if (match.phase === 'prep') return match.role === 'monitor' || match.role === 'seeker' || multiplayer.mode === 'chaos';
  return match.phase !== 'round';
};
let multiplayer;
const remoteTarget = new T.Vector3();
const serverFeet = new T.Vector3();

export function remotePose(pose) {
  if (!multiplayer?.avatar) return;
  const avatar = multiplayer.avatar;
  if (pose) {
    remoteTarget.fromArray(pose);
    if (!avatar.visible) avatar.position.copy(remoteTarget);
  }
  avatar.visible = Boolean(pose);
  dirty = true;
}

export function remoteSnapshot(snapshot, self) {
  if (!multiplayer?.students) return;
  if (!snapshot && multiplayer.phone) {
    multiplayer.game = multiplayer.self = null;
    dirty = true;
  }
  const now = performance.now();
  const serverTime = snapshot?.serverTime ?? (snapshot ? snapshot.tick * 50 : null);
  // Wave 5 authorities advertise persistent fallen snapshots through myFall,
  // even when null. Older room services still use their event/timeout fallback.
  const authoritativeFall = Boolean(snapshot?.game && Object.hasOwn(snapshot.game, 'myFall'));
  if (multiplayer.students.sync(snapshot?.players ?? [], self, serverTime, now, snapshot?.game?.round, authoritativeFall)) dirty = true;
  if (multiplayer.mode === 'chaos') {
    const replay = snapshot?.game?.phase === 'wait' ? snapshot.game.mimic : null;
    if (replay && studentModel) multiplayer.mimic ??= createMimicActor(scene, studentModel);
    if (multiplayer.mimic?.sync(replay, serverTime, now)) dirty = true;
    if (!snapshot && multiplayer.mimic?.dispose()) dirty = true;
  }
  if (multiplayer.nameplates && (snapshot?.tick ?? Infinity) >= (multiplayer.nameplateTick ?? -Infinity)) {
    // Trust only the server-filtered snapshot, never remembered player coordinates.
    multiplayer.nameplateTick = snapshot?.tick ?? multiplayer.nameplateTick;
    if (multiplayer.nameplates.sync(snapshot?.players ?? [], multiplayer.mode, snapshot?.game, self)) dirty = true;
  }
  if (multiplayer.mode === 'free' && snapshot?.game) {
    const {open, revision} = snapshot.game;
    if (revision !== multiplayer.doorRevision) {
      const next = new Set(open);
      for (const key of new Set([...next, ...multiplayer.openDoors])) {
        const hinge = multiplayer.doorKeys.get(key);
        if (hinge && multiplayer.openDoors.has(key) !== next.has(key)) {
          doorSwings.setOpen(hinge, next.has(key), multiplayer.doorRevision == null);
        }
      }
      multiplayer.openDoors = next;
      multiplayer.doorRevision = revision;
      dirty = true;
    }
  }
  if (!multiplayer.arena || !snapshot?.game) return;
  const {game} = snapshot;
  const ownPlayer = snapshot.players.find(peer => peer.id === self);
  const ownPose = ownPlayer?.pose;
  if (multiplayer.game && (game.round !== multiplayer.game.round || game.phase !== multiplayer.game.phase)) endFurnitureGrip();
  if (game.lobbySpawn && !multiplayer.game) resetToNetworkSpawn(ownPose ?? game.lobbySpawn, true);
  if (multiplayer.mode === 'operators' && multiplayer.operatorsReplay && game.phase !== 'final') {
    multiplayer.operatorsReplay.dispose();
    multiplayer.operatorsReplay = null;
    multiplayer.operatorsPlaybackFrames = 0;
    dirty = true;
  }
  if (game.spawn && game.round !== multiplayer.game?.round) {
    if (multiplayer.schoolLobby) resetSchoolLobby();
    resetToNetworkSpawn(game.spawn, true);
    multiplayer.driftSince = null;
    multiplayer.nextReadyAt = 0;
  }
  if (game.phase === 'loading' && game.spawn && !ownPose && performance.now() >= multiplayer.nextReadyAt) {
    multiplayer.command('ready', {round: game.round});
    multiplayer.nextReadyAt = performance.now() + 500;
  }
  const old = multiplayer.game;
  multiplayer.game = game;
  if (game.phase === 'final' && old?.phase !== 'final') {
    if (game.screeningSeat && multiplayer.mode === 'operators') {
      multiplayer.operatorsReplay ??= createOperatorsWorldReplay(scene, studentModel);
      drag = null;
      dirty = true;
    }
    // The shared review AND ordinary scorecards need a free pointer. This
    // transition is not the player pressing Escape; don't cover it with pause.
    wheel.close();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  if (multiplayer.mode === 'hunt') {
    setMonitorView(game.role === 'monitor');
    if (monitorView && game.attackAt != null && game.attackAt !== monitorView.attackAt) {
      monitorView.attackAt = game.attackAt;
      monitorView.attackStarted = now;
    }
  }
  multiplayer.players = snapshot.players;
  multiplayer.self = self;
  if (game.schoolRevision !== undefined && !coverIndex) prepareSchoolCovers();
  if (multiplayer.arena) syncNetworkItems(game);
  if (multiplayer.mode === 'hunt' && game.capture && !old?.capture && !multiplayer.caught) {
    beginNetworkCapture(game.capture, game.hunter);
  }
  if (game.schoolRevision !== undefined) {
    syncSchoolInteractions(game, serverTime, now, ownPose);
  }
  if (multiplayer.panels && game.panels !== old?.panels) {
    multiplayer.panels.setCount(game.panels ?? 3);
    dirty = true;
  }
  if (multiplayer.mode === 'hunt') huntSnapshot(game, old);
  if (multiplayer.panels && (game.round !== old?.round || String(game.done) !== String(old?.done))) {
    multiplayer.panels.update(game.done);
    dirty = true;
  }
  const caught = Boolean(game.seekWatching || game.caught.includes(self));
  if (game.seekWatching && !multiplayer.caught) {
    clearCover();
    cancelItemAction();
    sandbox?.drop();
    if (ragdollActive()) sandbox.endRagdoll();
    wheel.close();
    emitPrompt(null);
  }
  if (multiplayer.mode === 'hunt') syncStation(game, caught, serverTime - now);
  multiplayer.caught = caught;
  if (multiplayer.mode === 'chaos') {
    if (game.chaosCircuit && game.phase !== 'final' &&
        (!multiplayer.circuitRing || old?.chaosCircuit?.lap !== game.chaosCircuit.lap || old?.round !== game.round)) {
      multiplayer.circuitRing ??= createCircuitRing(T,scene);
      multiplayer.circuitRing.show(game.chaosCircuit);
      dirty = true;
    } else if (multiplayer.circuitRing && (!game.chaosCircuit || game.phase === 'final')) {
      multiplayer.circuitRing.dispose();
      multiplayer.circuitRing = null;
      dirty = true;
    }
    const recovery = multiplayer.shoveRecovery ??= createShoveRecovery();
    recovery.reset(game.round);
    if (game.myShove) {
      // A restored down state isn't a new impact. Live fall events still use
      // the ordinary contact probe; the recovery/pose behavior is identical.
      receiveShove(game.myShove, {quiet: true});
      if (recovery.followCarry(game.myShove, game.round, typeof game.carriedBy === 'string',
        (feet, carrying) => sandbox?.moveRagdollAnchor(feet, carrying))) dirty = true;
    }
    else if (recovery.reconcile(game.round, serverTime, game.myShove, ownPlayer, completeShoveStand)) dirty = true;
  }
  if (game.myFall !== undefined && game.schoolRevision !== undefined) {
    const recovery = multiplayer.selfFallRecovery ??= createSelfFallRecovery();
    if (recovery.observe(game, serverTime, ownPlayer, adoptSelfFall, completeShoveStand)) dirty = true;
  }
  if (ownPose && !ragdollActive() && !networkStopped() && !game.myCover && !cover && !coverMotion) {
    serverFeet.fromArray(ownPose).y += eye;
    if (serverFeet.distanceToSquared(camera.position) > 1.25 ** 2) {
      multiplayer.driftSince ??= performance.now();
      if (performance.now() - multiplayer.driftSince > 420) {
        endFurnitureGrip();
        camera.position.copy(serverFeet);
        velocity.set(0, 0);
        vy = airTime = jumpBuffer = 0;
        dirty = true;
        multiplayer.driftSince = null;
      }
    } else {
      multiplayer.driftSince = null;
    }
  }
  multiplayer.spectating = caught && game.phase === 'round' ? spectateView(snapshot, game, self) : null;
  if (networkStopped()) carryControls.hidden = true;
  if (touch) {
    const pad = $('pad'), stopped = networkStopped();
    if (stopped && !pad.hidden) cancelTouchGesture();
    if (pad.hidden !== stopped) pad.hidden = stopped;
  }
}

export function remoteEvent(event, self) {
  if (!multiplayer?.students) return;
  if (event.action === 'seek-decoy' && multiplayer.mode === 'seek' && multiplayer.game?.round === event.round &&
      Array.isArray(event.position) && event.position.length === 3 && event.position.every(Number.isFinite)) {
    const source = schoolSoundAt(new T.Vector3(...event.position), 13);
    const bent = Number.isFinite(event.strength);
    const strength = bent ? T.MathUtils.clamp(event.strength, .125, 1) : 1;
    if (source) playImpact(.85 * strength, 0, [105, bent ? 1050 : 1400], source);
    return;
  }
  if (event.action === 'seek-inspect' && multiplayer.mode === 'seek' && multiplayer.game?.round === event.round) {
    toast(event.found ? 'seekInspectFound' : 'seekInspectEmpty');
    return;
  }
  // A refused grab is the authority telling this client to let go of a contested piece.
  if (event.action === 'item-reject') {
    if (event.from === self && sandbox) {
      const released = sandbox.rejectItem(event.id);
      if (released) dirty = true;
      // A blocked authoritative pose can already have detached the local
      // grip; throw commands also let go before the server's reply arrives.
      if (released || event.reason === 'blocked' || event.reason === 'throw') itemRefusal(event.reason);
    }
    return;
  }
  if (event.action === 'item') {
    if ((multiplayer.game?.grip2 === true || event.owner !== self) && sandbox?.applyRemote(event, self)) dirty = true;
    return;
  }
  if (event.from === self) {
    if (event.action === 'fall' && event.cause === 'shove') receiveShove(event);
    if (event.action === 'stand' && !multiplayer.game?.carriedBy) {
      const stood = multiplayer.shoveRecovery?.accept(multiplayer.game?.round, event.pose, completeShoveStand);
      if (!stood) multiplayer.selfFallRecovery?.accept(event.pose, completeShoveStand);
    }
    return;
  }
  if (event.action === 'fall') {
    const pose = Array.isArray(event.feet) && event.feet.length === 3 ? [...event.feet, event.yaw] : null;
    multiplayer.students.fall?.(event.from, pose);
    dirty = true;
    return;
  }
  if (event.action === 'stand') {
    multiplayer.students.stand?.(event.from, event.pose);
    dirty = true;
    return;
  }
  if (event.action === 'plane' && multiplayer.mode === 'free') solo?.remotePlane(event.from, event.position, event.direction);
  if (event.action === 'emote') multiplayer.students.emote(event.from, event.emote);
  dirty = true;
}

let networkItemAt = 0, networkCoastSentAt = 0, networkCoastId = null;

// The room snapshot restores props after a reconnect and clears them when a round begins.
function syncNetworkItems(game) {
  if (!sandbox) return;
  if (game.itemReset !== multiplayer.itemReset) {
    multiplayer.itemReset = game.itemReset ?? 0;
    sandbox.resetProps();
    networkItemAt = 0;
    dirty = true;
  }
  const carriers = new Set(), grips = new Set(), contacts = new Map();
  for (const item of game.items ?? []) {
    if (item.owner && item.state === 'held') carriers.add(item.owner);
    if (item.owner && item.state === 'push') grips.add(item.owner);
    if (game.grip2 === true && item.state === 'push' && Array.isArray(item.grips)) {
      for (const participant of item.grips) {
        if (participant.id === multiplayer.self || !Array.isArray(participant.local) ||
            !Array.isArray(item.p) || !Array.isArray(item.q)) continue;
        grips.add(participant.id);
        const world = sandbox.worldGripContact?.(item, participant.local);
        if (world) contacts.set(participant.id, {id:item.id, local:participant.local, world, effort:0, stretch:0});
      }
    }
    if ((game.grip2 === true || item.owner !== multiplayer.self) &&
        sandbox.applyRemote(item, multiplayer.self)) dirty = true;
  }
  multiplayer.students?.setCarrying(carriers, grips, contacts);
}

// The owner of a piece streams its pose at 10 Hz and reports grab, drop and throw once.
function pumpNetworkItems(time) {
  if (!multiplayer?.arena || !sandbox) return;
  const round = multiplayer.game?.round;
  if (!Number.isSafeInteger(round)) return;
  const lap = multiplayer.game?.chaosCircuit?.lap;
  for (const event of sandbox.drainNetworkEvents()) multiplayer.command('item', {...event, round, lap});
  const coast = multiplayer.game?.grip2 === true ? sandbox.networkCoast?.() : null;
  if (coast?.id !== networkCoastId) {
    networkCoastSentAt = time;
    networkCoastId = coast?.id;
  }
  if (coast && time - networkCoastSentAt >= 85) {
    networkCoastSentAt = time;
    multiplayer.command('item', {action:'settle', ...coast, round, lap});
  }
  const held = sandbox.networkState();
  if (!held) {
    networkItemAt = 0;
    return;
  }
  if (time - networkItemAt < 100) return;
  networkItemAt = time;
  multiplayer.command('item', {action: 'hold', id: held.id, pose: held.pose, heavy: held.heavy, round, lap});
}

// Caught players flip between the living students and, in the Hunt, the school cameras at each panel (D-003).
function spectateView(snapshot, game, self) {
  if (game.seekWatching) return snapshot.players.some(peer => peer.id === game.hunter && peer.pose) ? game.hunter : null;
  const living = snapshot.players.filter(peer => peer.id !== self && peer.id !== game.hunter && peer.pose).map(peer => peer.id);
  const cameras = multiplayer.mode === 'hunt' ? Array.from({length: game.panels ?? 0}, (_, index) => 'cam:' + index) : [];
  const views = [...living, ...cameras];
  if (!views.length) return null;
  const index = multiplayer.viewIndex ?? 0;
  return views[(index % views.length + views.length) % views.length];
}

function stationPoint(index) {
  const box = multiplayer?.panels?.stations[index]?.box;
  return box ? [box.position.x, box.position.y - .92, box.position.z] : null;
}

function itemRefusal(reason) {
  // One private receipt per attempt burst. Never reveal a second player's
  // location or whether a desk is serving as someone's hiding place.
  const now = performance.now();
  if (multiplayer.itemNoticeAt > now) return;
  multiplayer.itemNoticeAt = now + 2300;
  let text;
  switch (reason) {
    case 'busy': text = multiplayer.mode === 'seek'
      ? say('Сейчас предмет недоступен', 'Item unavailable right now')
      : say('Предмет занят', 'Item in use'); break;
    case 'reach': text = say('Подойди ближе без преград и попробуй снова', 'Step closer with a clear view and try again'); break;
    case 'blocked': text = say('Перемещение остановлено. Попробуй с другой стороны.', 'Movement blocked. Try another angle.'); break;
    case 'throw': text = say('Сервер отклонил бросок', 'The server rejected that throw'); break;
    case 'owner': text = say('Захват недействителен. Отпусти предмет и попробуй снова.', 'Grip no longer valid. Release and try again.'); break;
    case 'limit': text = say('Достигнут лимит предметов в комнате', 'Room item limit reached'); break;
    default: text = say('Не удалось взять предмет', 'Could not pick up the item');
  }
  window.dispatchEvent(new CustomEvent('nis:toast', {detail:{text}}));
}

function toast(key) {
  window.dispatchEvent(new CustomEvent('nis:toast', {detail: {text: gameCopy[language][key]}}));
}

// Markers and sounds the server sends to one role only: the mark from the cameras for the living,
// heard footsteps for the Hall Monitor, sparking panels for the monitor (everybody near hears the crackle).
function huntSnapshot(game, old) {
  markers ??= createHuntMarkers(scene);
  let changed = markers.show('monitor', game.marked ? [game.marked] : []);
  changed = markers.show('heard', game.heard ?? []) || changed;
  const sparks = game.sparks ?? [];
  changed = markers.show('spark', game.role === 'monitor' ? sparks.map(stationPoint).filter(Boolean) : []) || changed;
  // Even the repairer's own spark is authority-confirmed, not optimistic audio.
  for (const index of newHuntSparks(game, old)) {
    const box = multiplayer.panels?.stations[index]?.box;
    if (box?.visible) playPanelSpark(box.position);
  }
  if (game.marked && !old?.marked && !multiplayer.caught) toast('huntMarked');
  if (game.heard && !old?.heard) toast(game.heard.length ? 'huntHeard' : 'huntHeardNone');
  if (changed) dirty = true;
}

function placeCamera(index) {
  const box = multiplayer.panels?.stations[index]?.box;
  if (!box) return false;
  multiplayer.cameras ??= [];
  if (!multiplayer.cameras[index]) {
    // Mount the camera where the panel can be seen from the furthest free spot, up to 3 m away.
    let best = null, far = 0;
    for (let step = 0; step < 8; step++) {
      const angle = step * Math.PI / 4;
      dir.set(Math.sin(angle), .35, Math.cos(angle)).normalize();
      origin.copy(box.position).y += .6;
      const free = hit(origin, dir, 3)?.distance ?? 3;
      if (free > far) {
        far = free;
        best = origin.clone().addScaledVector(dir, Math.max(.4, free - .3));
      }
    }
    multiplayer.cameras[index] = best;
  }
  const point = multiplayer.cameras[index];
  if (multiplayer.cameraView !== index) {
    multiplayer.cameraView = index;
    dir.subVectors(box.position, point).normalize();
    yaw = Math.atan2(-dir.x, -dir.z);
    pitch = Math.asin(T.MathUtils.clamp(dir.y, -1, 1));
    look();
  }
  if (camera.position.equals(point)) return false;
  camera.position.copy(point);
  return true;
}

function startMultiplayer(options, arena) {
  const {sendPose, lan, networkMode: mode, command} = options;
  lightEveryLamp(mode === 'chaos');
  if (lan) {
    const makeMonster = arena && ['hunt', 'seek'].includes(mode) ? () => createHallMonitor(monitorTemplate) : null;
    multiplayer = {students: createRemoteStudents(scene, makeMonster, studentModel, footHeight), sendPose, lastSent: -Infinity, mode, arena, command, schoolLobby: options.schoolLobby};
    if (mode === 'operators') multiplayer.phone = createOperatorCamera(scene, playPhoneSound);
    if (mode === 'chaos' || mode === 'hunt') multiplayer.nameplates = createPlayerNameplates($('viewport'), hit);
    if (mode === 'free' || arena) {
      multiplayer.doorKeys = roomDoorKeys(doors);
      multiplayer.doorIds = new Map([...multiplayer.doorKeys].map(([key, hinge]) => [hinge, key]));
      multiplayer.openDoors = new Set();
    }
    if (arena && ['hunt','chaos'].includes(mode)) multiplayer.panels = createHuntPanels(scene, arena.taskNodes, mode === 'hunt');

    return;
  }
  const geometry = new T.CapsuleGeometry(0.2, 1.1, 4, 8);
  geometry.translate(0, 0.75, 0);
  const avatar = new T.Mesh(geometry, new T.MeshBasicMaterial({color: 0x929292}));
  avatar.visible = false;
  scene.add(avatar);
  multiplayer = {avatar, sendPose, lastSent: -Infinity};
}

function stopMultiplayer() {
  endFurnitureGrip();
  setMonitorView(false);
  markers?.clear();
  lid = opening = null;
  listenHold = 0;
  if (!multiplayer) return;
  lightEveryLamp(false);
  repairPanel.close();
  const {avatar, students, panels} = multiplayer;
  multiplayer.nameplates?.dispose();
  multiplayer.circuitRing?.dispose();
  multiplayer.mimic?.dispose();
  multiplayer.operatorsReplay?.dispose();
  multiplayer.phone?.dispose();
  students?.dispose();
  panels?.dispose();
  if (avatar) {
    scene.remove(avatar);
    avatar.geometry.dispose();
    avatar.material.dispose();
  }
  multiplayer = null;
}

function updateMultiplayer(time, dt, force = false) {
  pumpNetworkItems(time);
  const {avatar, students, lastSent, sendPose} = multiplayer;
  const interval = students ? 50 : 100;
  const elapsed = time - lastSent;
  if (!networkStopped() && !ragdollActive() && (force || (!cover && !multiplayer.game?.myCover && elapsed >= interval))) {
    const overshoot = students && !force && Number.isFinite(elapsed) ? Math.min(15, elapsed - interval) : 0;
    multiplayer.lastSent = time - overshoot;
    const {x, y, z} = camera.position;
    const body = (grounded ? 0 : poseAirborne) | (!monitorView && eye < standingEye - .08 ? poseCrouched : 0);
    sendPose([x, y - eye, z], yaw, body, pitch);
  }
  if (students?.update(dt, time, feetNow.copy(camera.position).setY(camera.position.y - eye))) dirty = true;
  if (multiplayer.phone) {
    const snapshot = multiplayer.game?.operators;
    if (touch) $('touch-emote').hidden = snapshot?.phase !== 'filming';
    if (multiplayer.phone.update({snapshot, self: multiplayer.self, actor: students?.operatorActor(snapshot?.holder),
      dt, now: time, blocked: paused || document.hidden || Boolean(cover || coverMotion || ragdollActive()),
      reduced: motionReduced(), moving: velocity.lengthSq() / 4})) dirty = true;
  }
  if (touch && multiplayer.mode === 'hunt') {
    // The Hall Monitor and caught students keep their two buttons; students see «Щиток» only at a panel.
    const game = multiplayer.game, round = game?.phase === 'round';
    const special = multiplayer.caught || game?.role === 'monitor';
    $('hunt-ability').hidden = !(round && special);
    if (special) $('hunt-use').hidden = !round;
  }
  if (touch && multiplayer.mode === 'seek') {
    const game = multiplayer.game;
    showTouchControl($('hunt-ability'), game?.seekListen || game?.seekHold || game?.seekDecoy,
      game?.seekListen ? say('Слушать', 'Listen') : game?.seekHold ? say('Замри', 'Be still') : say('Ложный стук', 'Decoy knock'));
  }
  if (captureView?.network) return;
  const view = multiplayer.spectating;
  if (view?.startsWith('cam:')) {
    if (placeCamera(Number(view.slice(4)))) dirty = true;
    return;
  }
  multiplayer.cameraView = null;
  const target = view && students?.positionOf(view);
  if (target) {
    serverFeet.copy(target).y += standingEye + .32;
    if (multiplayer.game?.seekWatching) {
      const actor = students.monitorOf(view)?.root;
      if (actor) {
        actor.visible = false;
        if (yaw !== actor.rotation.y || pitch !== 0) {
          yaw = actor.rotation.y;
          pitch = 0;
          look();
          dirty = true;
        }
      }
    }
    if (!camera.position.equals(serverFeet)) {
      camera.position.copy(serverFeet);
      dirty = true;
    }
  }
  if (avatar?.visible && avatar.position.distanceToSquared(remoteTarget) > 0.000001) {
    avatar.position.lerp(remoteTarget, 1 - Math.exp(-dt * 18));
    dirty = true;
  }
}
let language = 'ru';
const doorSwings = new DoorSwings({independentAtrium: () => !multiplayer});
let roomHinges;
const rc07 = typeof NIS_RC07 !== 'undefined' && NIS_RC07;
const strideCamera = createSteadyCamera();
document.addEventListener('visibilitychange', () => {
  if (document.hidden && eveningScene) { eveningScene.reset(); dirty = true; }
  if (document.hidden && strideCamera.reset()) dirty = true;
  if (document.hidden && solo?.resetCorridor()) dirty = true;
});
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionReduced = () => reducedMotion.matches || prefs?.['hud-reduced-motion'] === true;
reducedMotion.addEventListener?.('change', () => { dirty = true; });
const doorDirection=new T.Vector3();
let yaw=0,pitch=0,prev=0,frames=0,last=0;
const keys=new Set(),meshes=[],ray=new T.Raycaster(),origin=new T.Vector3(),dir=new T.Vector3(),down=new T.Vector3(0,-1,0);
ray.firstHitOnly=true;
const nearestMeshHit = createNearestHit(ray, meshes);
const touch=matchMedia('(pointer:coarse)').matches;
const stick = new T.Vector2();
let touchCrouch = false;
let nextDoorCheck = 0, nextPromptCheck = 0;

const canStartTouch = () => active && !paused && !wheel.open && !captureView &&
  !hunt?.finished && !hunt?.capturing && !$('panel').open && !repairPanel.open && !networkStopped();
const moveStick = createStick($('joystick'), {canStart: canStartTouch, onChange: ({x, y}) => stick.set(x, y)});
// The right thumb stick turns the view at a steady speed; a swipe on the scene still works too.
const lookStick = createStick($('look-stick'), {canStart: () => canStartTouch() && !drag});
function resetTouch() {
  moveStick.reset();
  lookStick.reset();
  useDoorHold.reset();
  huntUseHold.reset();
  itemUseHold.reset();
  for (const hold of padMovementHolds) hold.reset();
  if (drag) {
    const {id} = drag;
    drag = null;
    const viewport = $('viewport');
    if (viewport.hasPointerCapture(id)) {
      try { viewport.releasePointerCapture(id); } catch {}
    }
  }
}
function cancelTouchGesture() {
  resetTouch();
  jumpBuffer = 0;
}
const touchOrientation = matchMedia('(orientation: portrait)');
let touchPortrait = touchOrientation.matches;
function updateTouchOrientation() {
  const portrait = window.innerHeight >= window.innerWidth;
  if (portrait === touchPortrait) return;
  touchPortrait = portrait;
  if (active && touch) cancelTouchGesture();
}
touchOrientation.addEventListener?.('change', updateTouchOrientation);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) huntAudio.stop();
  if (active && touch && document.hidden) cancelTouchGesture();
});
window.addEventListener('pagehide', huntAudio.stop);
window.addEventListener('pagehide', () => { if (active && touch) cancelTouchGesture(); });

function showTouchControl(button, visible, label) {
  visible = Boolean(visible);
  if (button.hidden === visible) button.hidden = !visible;
  if (visible && label && button.textContent !== label) button.textContent = label;
}
const touchDoor = $('use-door'), touchHunt = $('hunt-use'), touchItem = $('item-use');
$('touch-crouch').onclick = () => {
  if (!active || paused || !usesStamina() || hunt?.finished) return;
  touchCrouch = !touchCrouch;
  $('touch-crouch').setAttribute('aria-pressed', String(touchCrouch));
};
let prefs, adaptiveResolution, refreshTextureFiltering;
const qualityPosition = new T.Vector3();
let qualityYaw, qualityPitch, qualityLastRender, adaptiveCpuMs, qualitySampling = false;
const viewportSize = new T.Vector2();
function resize(scale = adaptiveResolution?.scale ?? renderQuality(prefs?.quality).scale) {
  dirty = true;
  if (!renderer) return;
  const viewport = $('viewport');
  syncRenderViewport(renderer, camera, viewportSize, viewport.clientWidth, viewport.clientHeight,
    scale, Math.min(95, Number(prefs?.fov ?? 72) + (monitorView ? 8 : 0)));
}
export function configure(settings){
  if (prefs && ['quality', 'potato-output', 'film', 'fov', 'reduced-capture', 'player-nameplates'].some(key => prefs[key] !== settings[key])) {
    perfDiagnostics?.graphicsChanged();
    stopPerfRoute('interrupted');
    adaptiveResolution?.clear();
    qualitySampling = false;
    adaptiveCpuMs = undefined;
  }
  if (active && settings.language && settings.language !== language) {
    language = settings.language;
    syncMouseCapture();
  }
  const qualityChanged = prefs?.quality !== settings.quality;
  prefs=settings;
  if (qualityChanged) refreshTextureFiltering?.(prefs.quality);
  if (!prefs['stride-camera'] || motionReduced()) strideCamera.reset();
  if (prefs['player-nameplates'] !== true) multiplayer?.nameplates?.hide();
  surfaceFinish?.setEnabled(surfaceFinishAllowed(prefs.quality));
  nightOutput?.configure(prefs.quality, potatoOutput(), prefs.film !== false, (prefs.brightness ?? 100) / 100);
  dirty = true;
  updateAudio();
  if(renderer){
    const profile = renderQuality(prefs.quality);
    if (profile.adaptive) {
      adaptiveResolution ??= createAdaptiveResolution(renderer.getContext(), ms => perfDiagnostics?.adaptiveGpuSample(ms));
    } else if (adaptiveResolution) {
      adaptiveResolution.clear();
      adaptiveResolution = null;
      qualitySampling = false;
    }
    perfDiagnostics?.useAdaptiveTimer(Boolean(adaptiveResolution));
    resize(adaptiveResolution?.scale ?? profile.scale);
  }
}
window.addEventListener('resize', () => {
  // Some clients notify resize before the orientation media listener. Clear
  // coordinates and captures before allocating a differently-sized buffer.
  updateTouchOrientation();
  adaptiveResolution?.clear();
  qualitySampling = false;
  adaptiveCpuMs = undefined;
  resize();
});

let sandbox, schoolPhysics, schoolCovers, coverIndex, physicsDoors;
let hoopChallenge, bottleChallenge, tennisVolley;
let cover = null, coverMotion = null;
const activeCovers = new Set();
let coverStreamAt = 0, staggerTime = 0, staggerStrength = 0;
const wheel = createItemWheel($('item-wheel'), id => {
  if (active && !paused && !cover && sandbox?.equip(id)) {
    solo?.cancelEmote();
    dirty = true;
  }
});
let planeRecord = 0;
const impactPoint = new T.Vector3();

const perfDiagnostics = perfAccess(location.hostname, location.search,
  document.querySelector(`meta[name="${lanPerfMetaName}"][content="1"]`) !== null)
  ? createPerfDiagnostics() : null;
const potatoOutputProbe = comparePotatoOutput(location.hostname, location.search);
const potatoOutput = () => prefs?.quality === 'potato' ? resolvePotatoOutput(prefs['potato-output'], potatoOutputProbe) : null;
const potatoGlassOptIn = !rc07 && potatoGlassRequested(location.search);
const refractingGlass = !rc07 || new URLSearchParams(location.search).get('potatoGlass') === 'original';
let farDetails, schoolViews;
const potatoGeometryProbe = Boolean(perfDiagnostics) && new URLSearchParams(location.search).get('potatoGeometry') === '1';
const potatoGeometryActive = () => Boolean(potatoGeometryProbe && mapRenderRanges &&
  prefs?.quality === 'potato' && !renderer?.shadowMap.enabled);
let potatoGlass, potatoGlassSoloFree = false;
const potatoGlassMode = () => (rc07 ? !refractingGlass
  : potatoGlass && usePotatoGlass(prefs?.quality, potatoGlassSoloFree, multiplayer)) ? 'light' : 'original';
perfDiagnostics?.setDetails(() => ({
  quality: prefs?.quality, effects: prefs?.effects, potatoOutput: potatoOutput(), potatoGlass: potatoGlassMode(),
  potatoGeometry: potatoGeometryActive(),
  adaptiveResolution: adaptiveResolution ? {available: adaptiveResolution.available, scale: adaptiveResolution.scale,
    policy: adaptiveResolution.policy, probing: adaptiveResolution.probing} : null,
  buffer: renderer ? {width: renderer.domElement.width, height: renderer.domElement.height} : null,
  webglObjects: renderer ? {...renderer.info.memory, programs: renderer.info.programs?.length ?? null} : null,
  physics: sandbox?.stats() ?? null,
}), () => renderer ? `${prefs?.quality ?? ''} ${renderer.domElement.width}×${renderer.domElement.height}` : prefs?.quality ?? '',
() => {
  if (!renderer || !camera || !prefs) return null;
  const profile = renderQuality(prefs.quality);
  return {
    preset: prefs.quality, fov: camera.fov, cameraFar: camera.far,
    effectsRequested: Boolean(prefs.effects), cssEffectsEnabled: Boolean(prefs.effects && !profile.direct),
    directOutput: nightOutput?.direct ?? (potatoOutput() === 'direct'), potatoOutput: potatoOutput(), potatoGlass: potatoGlassMode(),
    potatoGeometry: potatoGeometryActive(),
    adaptive: Boolean(profile.adaptive),
    pixelRatio: renderer.getPixelRatio(),
    buffer: [renderer.domElement.width, renderer.domElement.height],
    canvasCss: [renderer.domElement.clientWidth, renderer.domElement.clientHeight],
    antialias: renderer.getContext().getContextAttributes()?.antialias ?? null,
    mapVersion: map?.version ?? null, geometrySha256: map?.geometry?.sha256 ?? null,
  };
}, () => camera ? {x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw, pitch,
  view: perfRouteRun?.view?.id ?? null} : null);

let perfRouteRun, perfRouteCamera;
function stopPerfRoute(status) {
  if (!perfRouteRun) return;
  perfRouteRun = null;
  syncTennisClock();
  perfDiagnostics.endRoute(status);
  dirty = true;
}
if (perfDiagnostics) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPerfRoute('interrupted');
  });
  window.addEventListener('resize', () => {
    perfDiagnostics.graphicsChanged();
    stopPerfRoute('interrupted');
  });
}
function preparePerfRoute(mode) {
  const route = mode === 'solo' ? createPerfRoute(map.spawns) : null;
  perfDiagnostics.setupRoute(() => {
    if (!route || !active || perfRouteRun || !solo || multiplayer || document.hidden) return;
    // Permit launching from the paused screen; no player or physics teleport.
    if (paused) resume(false);
    perfRouteCamera ??= new T.PerspectiveCamera();
    perfRouteRun = {route, start: null, view: null};
    // Keep a scripted camera benchmark out of the player's local time trial.
    syncTennisClock();
    perfDiagnostics.startRoute();
    dirty = true;
  }, Boolean(route));
}
let loadingObserver;
function loading(stage, fraction) {
  perfDiagnostics?.stage(stage);
  loadingObserver?.(stage, fraction);
}

// Let the loading state paint before beginning CPU work on the scene.
function afterPaint() {
  return new Promise(resolve => {
    if (document.hidden) setTimeout(resolve, 0);
    else requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

let classroomLight;
const streamQuery = new URLSearchParams(location.search);
const streamingCapability = !!globalThis.crypto?.subtle && typeof DecompressionStream === 'function';
// GPU culling and shader pre-linking remain separate explicit experiments.
const streamRender = streamQuery.get('mapStream') === '1' && streamQuery.get('mapStreamRender') === '1';
let roomStream, streamLoad;

export function usesSoloGeometry() { return Boolean(roomStream?.soloGeometry); }

function usesV108School(mode) {
  if (!rc07) return false;
  if (mode === 'multiplayer') return isV108RoomPage();
  return (mode === 'solo' || mode === 'hunt') && document.body.dataset.rc07Solo === 'true';
}

async function coldLoad(spawnId, gameMode) {
  const network = gameMode === 'multiplayer';
  const soloMode = gameMode === 'solo';
  const soloMap = usesV108School(gameMode);
  const mode = soloMap && streamingCapability && streamQuery.get('mapStream') !== '0'
    ? 'automatic' : soloMap ? 'full' : roomStreamMode({rc07, capable:streamingCapability, requested:streamQuery.get('mapStream'),
    quality:prefs?.quality, userAgent:navigator.userAgent});
  if (mode !== 'full' && soloMap && soloMode && await startsFast()) {
    try { return await openBuilding(); }
    catch (error) {
      if (error?.name === 'AbortError' || renderer?.getContext().isContextLost()) throw error;
      console.warn('Fast start unavailable, loading the complete school', error);
      performance.mark('nis-start:fallback');
    }
  }
  if (foyer?.pack) {
    try { return await openRound(spawnId, network, soloMap); }
    catch (error) {
      if (error?.name === 'AbortError' || renderer?.getContext().isContextLost() || !foyer) throw error;
      console.warn('The light network map is unavailable, loading the complete one', error);
      performance.mark('nis-round:fallback');
    }
  }
  retireFoyer();
  if (mode === 'full' || (network && !soloMap)) return load(undefined, network, {soloMap});
  const controller = new AbortController();
  streamLoad = controller;
  const state = {signal:controller.signal, spawnId,
    geometryPilot: soloMode && mode === 'explicit' && !streamRender &&
      document.body.dataset.rc07Solo === 'true' && streamQuery.get('mapGeometry') === '1'};
  const timeout = soloMap ? undefined : setTimeout(() => controller.abort(), 120000);
  try {
    await Promise.race([load(state, network, {soloMap}), new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new DOMException('Map load interrupted', 'AbortError')), {once:true});
    })]);
  } catch (error) {
    const retry = canRetryFullMap(state.geometryPilot ? 'automatic' : mode, controller.signal,
      state.published, renderer?.getContext().isContextLost());
    controller.abort();
    state.stream?.session.dispose();
    if (retry) {
      performance.mark('nis-stream:fallback');
      return load(undefined, network, {soloMap});
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    if (streamLoad === controller) streamLoad = null;
  }
}

function loadPhysics() {
  return import('./school-physics.js').then(async physics => {
    await physics.preparePhysics();
    schoolPhysics = physics;
  });
}
function loadWatcher() {
  return prepareUnknownStudentModel().then(gltf => { unknownStudentModel = gltf; }).catch(() => {});
}

const roundNeeds = ({mode, networkMode}) => ({
  physics:mode === 'hunt' || mode === 'multiplayer' && Boolean(networkMode) && networkMode !== 'free',
  monitor:mode === 'hunt' || ['hunt', 'seek'].includes(networkMode),
});

export async function prepare(options = {}) {
  language = options.language || prefs?.language || 'ru';
  loadingObserver = options.onLoading;
  perfDiagnostics?.beginLoad();
  const reenter = Boolean(pending);
  if (!pending) {
    const work = pending = coldLoad(options.spawnId, options.mode);
    work.catch(() => { if (pending === work) pending = null; });
  }
  const quick = options.mode === 'solo' && document.body.dataset.rc07Solo === 'true' && (quickStart || !reenter) && await startsFast();
  const assets = [pending];
  if (quick) {
    // Items and the watcher join when the complete school does.
    assets.push(pending.then(() => quickStart ? null : Promise.all([loadPhysics(), loadWatcher()])));
  } else if (quickStart) {
    quickStart.begin();
    assets.push(quickStart.done);
  }
  if (directorMode(options) && !quick) {
    assets.push(loadWatcher());
  }
  const needs = roundNeeds(options);
  if ((options.mode === 'solo' && !quick) || needs.physics) assets.push(loadPhysics());
  if (needs.monitor) assets.push(prepareHallMonitor().then(template => { monitorTemplate = template; }));
  const arenaMode = options.mode === 'multiplayer' && options.networkMode && options.networkMode !== 'free';
  const soloMap = usesV108School(options.mode);
  const zone = arenaMode && options.zoneRevision;
  if (zone && zonedArena?.revision !== zone) {
    // A selected LAN profile is mandatory. Do not join with the classic
    // boundary or let a stale network graph leak into Solo on re-entry.
    assets.push(loadSchoolMap({soloMap}).then(async map => {
      const arena = await loadZoneNavigation(map, cachedArenaRaycast, zone);
      zonedArena = {revision: zone, arena};
    }));
  }
  const navigation = !zone && !huntArena && (options.mode === 'hunt' || arenaMode)
    ? loadSchoolMap({soloMap}).then(map => loadArenaNavigation(map, cachedArenaRaycast, {currentRoom: rc07 && (arenaMode || soloMap)})).catch(() => null)
    : null;
  if (rc07) pending.then(() => { if (!schoolPhysics && !quickStart) loading('physics'); }, () => {});
  await Promise.all(assets);
  if (reenter && roomStream && !roomStream.deferredDetail) await roomStream.preload(options.spawnId ?? map.defaultSpawnId);
  if (navigation) {
    const hydrated = await navigation;
    huntArena ??= hydrated;
  }
  if (arenaMode) {
    loading('arena');
    if ((!zone && !huntArena) || !schoolCovers) {
      await afterPaint();
      if (!zone) huntArena ??= prepareArena(rc07 && arenaMode);
      schoolCovers ??= createCoverCatalogue({meshes, camera, hit, scene, narrowest: narrowestLocker(), props: scanSchoolProps(meshes).entries});
    }
  }
}

function withClosedArenaDoors(build) {
  const hinges = [...new Set(doors.values())].map(hinge => [hinge, hinge.rotation.y]);
  for (const [hinge] of hinges) {
    hinge.rotation.y = 0;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
  try {
    return build();
  } finally {
    for (const [hinge, angle] of hinges) {
      hinge.rotation.y = angle;
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
    }
  }
}

function prepareArena(currentRoom = false) {
  const build = () => buildSchoolHuntArena(map, createArenaRaycast(meshes)).arena;
  return withClosedArenaDoors(() => currentRoom && map.version !== v108RoomMap ? withRC07PortalOpen(doors, build) : build());
}

let cachedArenaHit, zonedArena;
function cachedArenaRaycast(...args) {
  cachedArenaHit ??= withClosedArenaDoors(() => createArenaRaycast(meshes));
  return cachedArenaHit(...args);
}

// The walls of a room that lives in this page.
export function stillCollision() { return withClosedArenaDoors(() => createStillCollision(meshes)); }

function prepareRenderer() {
  if(!renderer){
    // Scene AA lives in its offscreen target; the presentation buffer needs no MSAA.
    renderer=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance'});$('viewport').append(renderer.domElement);
    perfDiagnostics?.attach(renderer);
    renderer.domElement.addEventListener('webglcontextlost', () => {
      solo?.resetCorridor();
      adaptiveResolution?.clear();
      adaptiveResolution = null;
      qualitySampling = false;
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => { if (prefs) configure(prefs); });
    scene=new T.Scene();nightOutput=createNightOutput(renderer, perfDiagnostics ? sample => perfDiagnostics.renderPasses(sample) : undefined);camera=new T.PerspectiveCamera(72,1,.1,1400);camera.rotation.order='YXZ';

    player = createPlayerLegs();
    emoteCamera = new T.PerspectiveCamera();
    lightInterior(renderer, scene);
    scene.add(camera, player.root);configure(prefs);
  }
}

function wearStudentBody() {
  if (studentModel && !player.skinned) {
    // The skinned student replaces the procedural body; a failed build keeps the old one.
    try {
      const body = createStudentBody(studentModel);
      scene.remove(player.root);
      player = body;
      player.skinned = true;
      scene.add(player.root);
    } catch {}
  }
}

// ---- Fast start: walk in the bare building, then receive the whole school.
let quickStart = null, equipSession = null;
let fastStart;
function startsFast() {
  if (!streamingCapability || streamQuery.get('fastStart') === '0') return Promise.resolve(false);
  return fastStart ??= Promise.all([import('./school-start.js'), loadSchoolMap({soloMap:true})])
    .then(([start, school]) => start.canStartFast(school.geometry.sha256)).catch(() => false);
}

// The passes every part of the v108 school goes through, in the order of load().
async function raiseSchool(gltf, look, adapter, {complete = true, first = false, rest = () => {}, budget} = {}) {
  const model = gltf.scene, {bake, finishes} = look;
  if (complete) repairStairEntry(model, map.geometry.sha256);
  adapter.restore(gltf, finishes, bake, {soloMap:true});
  await rest();
  const eveningField = complete ? buildEveningField(model) : null;
  if (eveningField) installEveningField(eveningField);
  await rest();
  finishSurfaces(model, renderer, bake);
  adapter.lightOralHall(model);
  const filterTextures = adapter.sharpenFinishes.bind(null, renderer, finishes, model);
  filterTextures(prefs.quality);
  const light = complete ? adapter.createRoom305Light(model, map) : null;
  const finish = createSurfaceFinish(model, {rc07:true});
  finish.setEnabled(surfaceFinishAllowed(prefs.quality));
  createLightGlass(model).setEnabled(!refractingGlass);
  await rest();
  const hinges = complete ? installDoors(model, {extended:true, room305:true, shut:map.shutDoors}) : new Map();
  model.updateMatrixWorld(true);
  await rest();
  const parts = [];
  model.traverse(mesh => {
    mesh.matrixAutoUpdate = false;
    if (mesh.isMesh) parts.push(mesh);
  });
  const batches = createSchoolBatches(parts, hinges), detach = batches.attach(scene, model);
  if (first) linkView(model);
  await buildMapBoundsTrees(parts, computeBoundsTree, budget ? {budget:budget()} : {budget:24});
  return {model, parts, eveningField, light, finish, hinges, filterTextures, batches, detach};
}

// The first building of the quick start is a part of the school: only a whole one has a table.
function schoolStands(parts) {
  schoolViews = createSchoolViews(parts, doors, point => !hit(point, up, 120));
  window.nisSchoolStands?.({meshes:parts, doors, map});
  if (active) learnViews();
}

// What stands behind walls is not drawn once the table is here. The first frame
// does not wait for it, and without it the whole school is drawn as before.
let viewsTable;
async function learnViews() {
  const views = schoolViews, geometry = map?.geometry.sha256;
  if (!rc07 || !canUnzip || !views || views.known) return;
  if (viewsTable?.geometry !== geometry)
    viewsTable = {geometry, table:download(viewsFile(geometry), {priority:'low'}).then(unzip).then(readViews)};
  try {
    views.learn(await viewsTable.table);
    performance.mark('nis-views:ready');
    dirty = true;
  } catch (error) {
    viewsTable = null;
    console.warn('Drawing the whole school', error);
  }
}

function publishSchool({model, parts, eveningField, light, finish, hinges, filterTextures}) {
  doors = hinges;
  eveningScene?.dispose();
  eveningScene = createEveningScene({field:eveningField, map, scene, doors, cast:nearestMeshHit, random:roomRandom()});
  classroomLight = light;
  roomHinges = new Set(hinges.values());
  surfaceFinish = finish;
  refreshTextureFiltering = filterTextures;
  meshes.push(...parts);
  farDetails = createFarDetails(parts);
  scene.add(model);
}

// School Wi-Fi comes and goes. The game is already playable, so keep asking.
async function persist(task, tries = Infinity) {
  for (let delay = 2000; ; delay = Math.min(30_000, delay * 2)) {
    try { return await task(); }
    catch (error) {
      if (!--tries || error.status) throw error;
      console.warn('Waiting for the connection', error);
    }
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

// Take turns with the game: a slice of work, then a rendered frame. A slow
// computer gets longer slices, otherwise waiting for frames would never end.
function takeTurns() {
  let slice = 4, deadline = 0;
  const rest = async () => {
    const from = performance.now();
    await new Promise(resolve => {
      if (document.hidden || !active) setTimeout(resolve, 0);
      else requestAnimationFrame(() => setTimeout(resolve, 0));
    });
    const now = performance.now();
    slice = Math.min(150, Math.max(4, (now - from) * .3));
    deadline = now + slice;
  };
  return {rest, share:() => performance.now() < deadline ? undefined : rest(), budget:() => slice};
}

function arrivalLabel() {
  const label = document.createElement('p');
  label.id = 'school-arrival';
  label.hidden = true;
  $('tour').append(label);
  return label;
}

// Link every surface a few at a time, for the exact target the game draws to.
async function warmSchool({model, batches}, {share, rest}) {
  const seen = new Set(), queue = [], batch = new T.Group();
  model.traverse(mesh => {
    const drawn = mesh.isMesh && batches.drawnBy(mesh), key = drawn && drawn.material.uuid + Boolean(drawn.isInstancedMesh);
    if (!key || seen.has(key)) return;
    seen.add(key);
    queue.push(drawn);
  });
  const spread = async task => {
    for (let i = 0; i < queue.length && active; i += 3) {
      await share();
      task(queue.slice(i, i + 3));
    }
  };
  await spread(some => {
    batch.children = some; // Borrowed for traversal, never reparented.
    nightOutput.warmScene(batch, camera, scene);
    batch.children = [];
  });
  // The driver links on its own threads; drawing sooner would wait for it.
  for (const limit = performance.now() + 4000; active && performance.now() < limit; await rest()) {
    if (renderer.info.programs.every(program => program.isReady?.() ?? true)) break;
  }
  await spread(some => { nightOutput.rehearse(some, camera, scene); dirty = true; });
}

// The last megabytes are only sharper pictures, one short upload at a time.
async function sharpenSchool({start, look, signs, pictures, soloMap}, rest) {
  const folder = soloMap ? soloLight : '';
  const swap = async (texture, image) => { await rest(); start.sharpen(texture, image, renderer); dirty = true; };
  const plain = async url => start.decodeImage(await download(url, {priority:'low'}), url.endsWith('.webp') ? 'image/webp' : url.endsWith('.jpg') ? 'image/jpeg' : 'image/png');
  const field = await loadSchoolField(map.geometry.sha256, url => fetch(url, {priority:'low'}), {soloMap});
  if (field) dirty = true;
  for (const [file, texture] of look.finishes) await swap(texture, await plain('v91/' + file));
  const {bake} = look;
  for (const [name, {map:texture}] of Object.entries(bake.albedo)) await swap(texture, await plain('albedo-' + name + '.jpg'));
  for (const level of [1, 2, 3]) await swap(bake['light' + level], await plain(folder + 'floor-light-f' + level + '.png'));
  const panels = await plain(folder + 'night-panels.png');
  await swap(bake.panelAtlas, panels);
  await swap(bake.panelPool, panels);
  for (const [key, data] of await pictures()) {
    const [index, type] = key.split(' '), source = new T.Source(await start.decodeImage(data, type));
    for (const texture of signs.get(Number(index))) await swap(texture, source);
  }
}

// Geometry and pictures go; the lighting shared with the next school stays.
function disposeStandIn({model, detach}, {bake, finishes, albedo}) {
  const shared = new Set([bake.light1, bake.light2, bake.light3, bake.panelAtlas, bake.panelPool,
    ...finishes.values(), ...Object.values(albedo).map(tile => tile.map)]);
  scene.remove(model);
  detach();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const value of Object.values(mesh.material)) if (value?.isTexture && !shared.has(value)) value.dispose();
  });
}

async function openBuilding() {
  const stage = await readBuilding();
  quickStart = completeInPlay({...stage, raised:await raiseBuilding(stage)});
  performance.mark('nis-start:building');
}

// The first pack and the lighting made from it.
async function readBuilding(report) {
  prepareRenderer();
  const controller = new AbortController(), {signal} = controller;
  streamLoad = controller;
  try {
    const [adapter, start] = await Promise.all([import('./rc07.js'), import('./school-start.js')]);
    if (!report) loading('geometry', 0);
    const size = start.transferBytes(start.building);
    let last = -1;
    const [pack] = await Promise.all([
      start.readPack(start.building, {signal, priority:'high', report:received => {
        const percent = Math.floor(100 * received / size);
        if (percent === last) return;
        last = percent;
        if (report) report(received);
        else loading('geometry', percent / 100);
      }}),
      prepareStudentModel().then(gltf => { studentModel = gltf; }).catch(() => {}),
    ]);
    const parse = bytes => adapter.parseGeometry(new GLTFLoader(new T.LoadingManager()).setMeshoptDecoder(MeshoptDecoder), bytes, {soloMap:true});
    const source = start.packLook(pack);
    const [bake, finishes] = await Promise.all([loadSurfaceTextures(renderer, source.lighting, soloLight), adapter.loadFinishes(source.finish)]);
    signal.throwIfAborted();
    return {start, adapter, parse, building:pack, field:source.field, look:{bake, finishes, albedo:{...bake.albedo}}};
  } finally {
    if (streamLoad === controller) streamLoad = null;
  }
}

async function raiseBuilding({start, adapter, parse, building, field, look}) {
  const controller = new AbortController(), {signal} = controller;
  streamLoad = controller;
  try {
    map = await loadSchoolMap({soloMap:true});
    loading('decode');
    const gltf = await parse(start.packModel(building));
    installSchoolField(...field());
    signal.throwIfAborted();
    loading('scene');
    await afterPaint();
    wearStudentBody();
    const raised = await raiseSchool(gltf, look, adapter, {first:true});
    signal.throwIfAborted();
    publishSchool(raised);
    return raised;
  } finally {
    if (streamLoad === controller) streamLoad = null;
  }
}

// Everything after control: furniture to see and walk around, then the exact
// school the slower route loads, exchanged in one step, then the fine pictures.
function completeInPlay({start, adapter, look, parse, building, raised}) {
  const received = new Map(), physicsBytes = 1_300_000;
  const sizes = [start.furniture, start.decor, start.whole].map(start.transferBytes);
  const total = sizes.reduce((sum, bytes) => sum + bytes, physicsBytes);
  const standIns = [raised];
  const label = arrivalLabel();
  let settle, begun = false, entered = 0;
  const done = new Promise(resolve => { settle = resolve; });
  const report = (key, bytes) => {
    received.set(key, bytes);
    const percent = Math.min(99, Math.floor(100 * [...received.values()].reduce((sum, value) => sum + value, 0) / total));
    if (!active) loading('geometry', percent / 100);
    label.textContent = say('Догружаем мебель и предметы', 'Loading furniture and items') + ' · ' + percent + '%';
  };
  const fetchPack = index => persist(() => start.readPack(index, {report:bytes => report(index, bytes)}));
  const {rest, share, budget} = takeTurns();
  // One after another, without waiting for the game to unpack each of them.
  const furniture = fetchPack(start.furniture);
  const physics = furniture.then(() => persist(loadPhysics)).then(() => report('physics', physicsBytes));
  const decor = physics.then(() => fetchPack(start.decor));
  const scenery = decor.then(() => fetchPack(start.whole));

  async function complete() {
    const chairs = await furniture;
    const decorated = await raiseSchool(await parse(start.packModel(chairs)), look, adapter, {complete:false, rest, budget});
    await warmSchool(decorated, {share, rest});
    meshes.push(...decorated.parts);
    scene.add(decorated.model);
    standIns.push(decorated);
    clearPlayer();
    dirty = true;
    performance.mark('nis-start:furniture');
    const core = await start.joinSchool([building, chairs, await decor], await scenery);
    await rest();
    const {loadRoomStream} = await persist(() => import('./room-stream.js'));
    let signs;
    const stream = await persist(async () => await loadRoomStream({core, deferDetail:true, map, spawn:map.defaultSpawnId, report() {}, renderer, camera,
      signal:new AbortController().signal, invalidate:() => { dirty = true; },
      parse:async bytes => {
        const gltf = await parse(bytes);
        signs = await start.authoredTextures(gltf);
        return gltf;
      }}) ?? Promise.reject(Error('School texture index unavailable')), 6);
    await rest();
    look.bake.albedo = {...look.albedo};
    const whole = await raiseSchool(stream.gltf, look, adapter, {rest, budget});
    await stream.finish(look.bake, currentSchoolField());
    await warmSchool(whole, {share, rest});
    for (const mesh of whole.parts) {
      await share();
      splitSchoolProp(mesh);
    }
    const equip = exchange(whole, stream);
    await outfit(equip);
    performance.mark('nis-start:complete');
    label.remove();
    settle();
    return signs;
  }

  // One synchronous step: no frame ever sees half a school.
  function exchange(whole, stream) {
    const place = hinge => hinge.getWorldPosition(new T.Vector3()).toArray().map(n => n.toFixed(3)).join();
    const before = new Map([...new Set(doors.values())].map(hinge => [place(hinge), hinge]));
    const swings = new Map(), angles = new Map();
    for (const hinge of new Set(whole.hinges.values())) {
      const old = before.get(place(hinge));
      if (!old) continue;
      hinge.rotation.y = old.rotation.y;
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
      if (doorSwings.moving.has(old)) swings.set(hinge, doorSwings.moving.get(old));
      if (savedDoors?.angles.has(old)) angles.set(hinge, savedDoors.angles.get(old));
    }
    doorSwings.moving = swings;
    if (savedDoors) savedDoors = {angles, swings:new Map()};
    meshes.length = 0;
    classroomLight?.reset();
    publishSchool(whole);
    schoolStands(whole.parts);
    roomStream = stream.session;
    quickStart = null;
    const equip = equipSession;
    equipSession = null;
    clearPlayer();
    if (active && !paused) roomStream.start();
    dirty = true;
    // The small materials keep their compiled shaders alive for the same
    // surfaces of the new school.
    for (const standIn of standIns) disposeStandIn(standIn, look);
    return equip;
  }

  // Items, covers and challenges join the session that is still being played.
  async function outfit(equip) {
    const session = solo;
    for (const steps = equip?.(); steps; ) {
      await rest();
      if (solo !== session || steps.next().done) break;
    }
    if (equip && solo === session) $('item-select').hidden = !sandbox;
    dirty = true;
  }

  async function refine(signs) {
    await loadWatcher();
    solo?.meetWitness(unknownStudentModel, (performance.now() - entered) / 1000);
    await sharpenSchool({start, look, signs, pictures:() => start.readPack(start.authoredImages), soloMap:true}, rest);
  }

  return {
    done,
    begin() {
      if (begun) return;
      begun = true;
      entered = performance.now();
      report('building', 0);
      label.hidden = false;
      complete().then(signs => refine(signs).then(() => performance.mark('nis-start:refined'))
        .catch(error => console.warn('Keeping the small pictures', error)), error => {
        console.error('The complete school could not be raised', error);
        performance.mark('nis-start:failed');
        label.textContent = say('Предметы не загрузились. Обнови страницу', 'Items did not load. Reload the page');
      });
    },
  };
}

// ---- Fast start of a round. Hunt and rooms play on the complete network map, so
// nobody meets furniture the server knows and they do not see. Until its light
// copy arrives the player walks in the same bare building as Free Play.
let foyer = null, roundPictures = null;
function roundStartsFast(soloMap) {
  if (!rc07 || streamQuery.get('mapStream') !== null) return Promise.resolve(null);
  return Promise.all([soloMap ? import('./round-start-v108.js') : import('./round-start.js'), loadSchoolMap({soloMap}), startsFast()])
    .then(([round, school, building]) => building && round.canStartRound(school.geometry.sha256) ? round : null)
    .catch(() => null);
}

// Resolves to null when the ordinary entry should simply go on. `walking` tells
// whether there is a building to enter() with mode 'foyer' until `received`.
export async function openFoyer(options) {
  language = options.language || prefs?.language || 'ru';
  loadingObserver = options.onLoading;
  if (foyer) return foyer;
  if (pending) return null;
  const round = await roundStartsFast(usesV108School(options.mode));
  if (!round) return null;
  const next = {round, walking:false, pack:null};
  try {
    const start = await import('./school-start.js'), needs = roundNeeds(options);
    const physicsBytes = needs.physics && !schoolPhysics ? 1_300_000 : 0, monitorBytes = needs.monitor && !monitorTemplate ? 620_000 : 0;
    const first = start.transferBytes(start.building), total = first + round.roundBytes + physicsBytes + monitorBytes;
    const received = new Map();
    let share = 0;
    const report = (key, bytes) => {
      if (next.retired) return;
      received.set(key, bytes);
      share = [...received.values()].reduce((sum, value) => sum + value, 0) / total;
      const percent = Math.min(99, Math.floor(100 * share));
      if (!active) loading('geometry', percent / 100);
      if (next.label) {
        // This caption outlives the combined progress meter. Show only
        // measured map bytes here, excluding estimated model/physics sizes.
        const mapSize = first + round.roundBytes;
        const loaded = Math.min(mapSize, (received.get('building') ?? 0) + (received.get('map') ?? 0));
        const mb = bytes => (bytes / 1e6).toFixed(1).replace('.', say(',', '.'));
        const label = loaded < mapSize
          ? say('Карта', 'Map') + ' · ' + mb(loaded) + ' / ' + mb(mapSize) + say(' МБ', ' MB')
          : say('Подготовка игры', 'Preparing game');
        if (next.label.textContent !== label) next.label.textContent = label;
      }
    };
    const since = performance.now();
    const building = readBuilding(bytes => report('building', bytes));
    next.received = (async () => {
      // Let the playable shell share the line with scripts, physics and
      // the Monitor, not the much larger detail packs. Rooms keep their
      // original schedule because the server may already be waiting.
      const receiveMap = () => persist(() => round.receiveRound(bytes => report('map', Math.min(bytes, round.roundBytes))), 2)
        .then(pack => { report('map', round.roundBytes); return pack; });
      const [pack] = await Promise.all([
        options.mode === 'hunt' ? building.then(receiveMap) : receiveMap(),
        needs.physics && persist(loadPhysics, 2).then(() => report('physics', physicsBytes)),
        needs.monitor && persist(prepareHallMonitor, 2).then(() => report('monitor', monitorBytes)),
        persist(() => import('./room-stream.js'), 2),
      ]);
      next.pack = pack;
      performance.mark('nis-round:received');
    })();
    // Observe rejection immediately while building loads. The original
    // promise still reports any error to the normal recovery path.
    const settled = next.received.then(() => true, () => true);
    const stage = await building;
    Object.assign(next, stage);
    next.label = arrivalLabel();
    report('building', first);
    // An initial burst (e.g. cached physics) is not proof that the rest
    // will arrive. If the prediction misses, let the player walk anyway.
    // A finished round wins either race immediately.
    const pendingAfter = async ms => {
      let timeout;
      try {
        return !await Promise.race([settled, new Promise(resolve => {
          timeout = setTimeout(() => resolve(false), ms);
        })]);
      } finally { clearTimeout(timeout); }
    };
    const pendingRound = await pendingAfter(700);
    const left = pendingRound ? round.secondsLeft({total, had:first, has:share * total,
      elapsed:(performance.now() - since) / 1000, speed:round.lineSpeed(start.packUrl(start.building))}) : 0;
    if (pendingRound && (left > 4 || await pendingAfter(2400))) {
      next.raised = await raiseBuilding(stage);
      next.walking = true;
    }
    return foyer = next;
  } catch (error) {
    next.retired = true;
    next.label?.remove();
    round.releaseRound();
    if (error?.name === 'AbortError' || renderer?.getContext().isContextLost()) throw error;
    console.warn('Opening the round without a walk', error);
    performance.mark('nis-round:fallback');
    return null;
  }
}

// Stop playing in the foyer, keep its picture and the captured mouse.
export function closeFoyer() {
  active = false;
  keys.clear();
  velocity.set(0, 0);
  resetTouch();
  emitPrompt(null);
  syncMouseCapture();
  $('pad').hidden = true;
  foyer.label.hidden = true;
  renderer.setAnimationLoop(null);
}

function retireFoyer() {
  if (!foyer) return;
  foyer.retired = true;
  foyer.round.releaseRound();
  const {label, raised, look} = foyer;
  foyer = null;
  label.remove();
  if (!raised) return;
  classroomLight?.reset();
  doorSwings.moving.clear();
  savedDoors = null;
  meshes.length = 0;
  cachedArenaHit = undefined;
  disposeStandIn(raised, look);
}

async function openRound(spawnId, network, soloMap) {
  const {round, start, look, pack} = foyer, controller = new AbortController();
  streamLoad = controller;
  look.bake.albedo = {...look.albedo};
  const state = {signal:controller.signal, spawnId};
  try {
    const arrived = await round.openRound(pack, foyer);
    controller.signal.throwIfAborted();
    arrived.look = look;
    arrived.signs = async gltf => { arrived.pictures = await start.authoredTextures(gltf, round.authored); };
    state.arrived = arrived;
    const model = await load(state, network, {soloMap});
    roundPictures = {model, start, look, signs:arrived.pictures, pictures:round.readPictures, soloMap};
    performance.mark('nis-round:raised');
  } catch (error) {
    state.stream?.session.dispose();
    throw error;
  } finally {
    if (streamLoad === controller) streamLoad = null;
  }
}

// Furniture may arrive where the player already stands. Step to the nearest
// free floor in open sight; walls were there before, so never cross one.
const standing = new T.Vector3(), around = new T.Vector3();
function standsFree(x, feet, z) {
  const floor = floorAt(x, feet, z, .3);
  if (!floor) return null;
  const y = floor.point.y;
  if (hit(standing.set(x, y + eye, z), down, eye - maxStep - .05)) return null;
  for (const height of [maxStep + .05, eye * .5, eye - .1]) for (let i = 0; i < 8; i++) {
    if (hit(standing.set(x, y + height, z), around.set(Math.cos(i * Math.PI / 4), 0, Math.sin(i * Math.PI / 4)), bodyRadius - .02)) return null;
  }
  return floor.point.y;
}
function clearPlayer() {
  if (!active || flying || !grounded) return;
  const {x, y, z} = camera.position, feet = y - eye;
  if (standsFree(x, feet, z) !== null) return;
  for (let radius = .3; radius <= 3; radius += .3) for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8, dx = Math.cos(angle), dz = Math.sin(angle);
    if (hit(standing.set(x, y + .15, z), around.set(dx, 0, dz), radius)) continue;
    const floor = standsFree(x + dx * radius, feet, z + dz * radius);
    if (floor === null) continue;
    camera.position.set(x + dx * radius, floor + eye, z + dz * radius);
    velocity.set(0, 0);
    syncPlayer();
    dirty = true;
    return;
  }
}

// Only for drivers that link in parallel: elsewhere this would be the same wait, earlier.
function linkView(model, spawnId = map.defaultSpawnId) {
  const spawn = map.spawns.find(item => item.id === spawnId);
  if (!spawn || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
  linkFirstView(model, camera, spawn, (batch, view) => nightOutput.warmScene(batch, view, scene));
  performance.mark('nis-start:linking');
}

async function load(state, network, {soloMap = false} = {}){
  prepareRenderer();
  const [school,adapter,runtime] = await Promise.all([
    loadSchoolMap({soloMap}),
    rc07 ? import('./rc07.js') : null,
    state ? import('./room-stream.js') : null,
  ]);
  state?.signal.throwIfAborted();
  map = school;
  const arrived = state?.arrived, lighting = arrived ? undefined : runtime?.createStreamLighting(state.signal);
  const loader = new GLTFLoader(rc07 ? new T.LoadingManager() : undefined).setMeshoptDecoder(MeshoptDecoder);
  let lastProgress = -1;
  function updateProgress(fraction) {
    const percent = Math.floor(fraction * 100);
    if (percent === lastProgress) return;
    lastProgress = percent;
    loading(fraction < 1 ? 'geometry' : rc07 ? 'decode' : 'scene', fraction);
  }
  async function loadGeometry() {
    if (state && adapter) {
      state.stream = await runtime.loadRoomStream({
        geometryPilot:state.geometryPilot, deferDetail:soloMap || Boolean(arrived), core:arrived?.core,
        map, spawn:state.spawnId ?? map.defaultSpawnId, report:updateProgress, renderer, camera,
        parse:async bytes => {
          const gltf = await adapter.parseGeometry(loader, bytes, {soloMap});
          await arrived?.signs(gltf);
          return gltf;
        },
        signal:state.signal, invalidate:() => { dirty = true; },
      });
      if (state.stream) return state.stream.gltf;
      if (arrived) throw Error('Network map texture index unavailable');
    }
    if (adapter) return adapter.readGeometry(loader, map.geometry, updateProgress, {soloMap});
    const buffer = await takeWarmSchoolGeometry(map.geometry, updateProgress);
    if (buffer) return loader.parseAsync(buffer, T.LoaderUtils.extractUrlBase(map.geometry.url));
    return loader.loadAsync(map.geometry.url, event => {
      if (event.total) updateProgress(Math.min(1, event.loaded / event.total));
    });
  }
  loading(arrived ? 'decode' : 'geometry');
  const [g,bake,field,,finishes]=await Promise.all([
    loadGeometry(),
    arrived?.look.bake ?? loadSurfaceTextures(renderer, lighting, soloMap ? soloLight : ''),
    arrived ? installSchoolField(...arrived.field) : loadSchoolField(map.geometry.sha256, lighting?.request, {soloMap}),
    // The skinned student is small (about 70 KB); without it players are drawn as simple shells.
    prepareStudentModel().then(gltf=>{studentModel=gltf;}).catch(()=>{}),
    arrived?.look.finishes ?? adapter?.loadFinishes(),
  ]);
  state?.signal.throwIfAborted();
  if (state?.stream) lighting?.validate(state.stream.lighting);
  loading('scene');
  await afterPaint();
  state?.signal.throwIfAborted();
  wearStudentBody();
  // The online worker uses the original collision export, not local patches.
  if (!network) repairStairEntry(g.scene, map.geometry.sha256);
  if (!network && adapter && !soloMap) {
    clearF2CorridorBlocker(g.scene);
    applyGroundFloorReview(g.scene);
    restoreLoungeF2(g.scene);
  }
  adapter?.restore(g, finishes, bake, {soloMap});
  const eveningField = buildEveningField(g.scene);
  installEveningField(eveningField);
  finishSurfaces(g.scene, renderer, bake);
  adapter?.lightOralHall(g.scene);
  if (!network && adapter && !soloMap) {
    closeInfoCenterFascia(g.scene);
    removeMarkedLoungeLockerBank(g.scene);
  }
  const filterTextures = adapter?.sharpenFinishes.bind(null, renderer, finishes, g.scene);
  filterTextures?.(prefs.quality);
  const light = adapter?.createRoom305Light(g.scene, map);
  const finish = createSurfaceFinish(g.scene, {rc07: Boolean(adapter)});
  finish.setEnabled(surfaceFinishAllowed(prefs.quality));
  createLightGlass(g.scene).setEnabled(!refractingGlass);
  const hinges = installDoors(g.scene, {extended: true, room305: rc07, shut: map.shutDoors});
  if (!network && adapter && !soloMap) registerLibraryDoors(hinges, fitLibraryEntrance(g.scene));
  if (rc07 && !soloMap) {
    recessLk3Entrance(g.scene, hinges, {preserveStair: !network});
    if (network) closeNetworkRoomDoors(hinges);
  }
  g.scene.updateMatrixWorld(true);
  const collisionMeshes = [];
  g.scene.traverse(mesh => {
    mesh.matrixAutoUpdate = false;
    if (mesh.isMesh) collisionMeshes.push(mesh);
  });
  if (arrived) linkView(g.scene, state.spawnId);
  const stream = state?.stream;
  const yieldFrame = stream && streamRender && renderer.extensions.has('KHR_parallel_shader_compile')
    ? stream.warmup(camera, (batch, view) => nightOutput.warmScene(batch, view, scene)) : undefined;
  if (arrived) postponeBoundsTrees(collisionMeshes);
  else await buildMapBoundsTrees(collisionMeshes, computeBoundsTree, {yieldFrame});
  state?.signal.throwIfAborted();
  if (stream) {
    performance.mark('nis-stream:bvh');
    loading('upload');
    await stream.finish(bake,field);
    state.signal.throwIfAborted();
    roomStream = stream.session;
  }
  // Publish only after the core, full collision BVHs, lighting and local
  // high-resolution textures are complete. A failed load owns no live meshes.
  if (state) state.published = true;
  retireFoyer();
  doors = hinges;
  eveningScene?.dispose();
  eveningScene = createEveningScene({field:eveningField,map,scene,doors,cast:nearestMeshHit,random:roomRandom()});
  classroomLight = light;
  if (rc07) roomHinges = new Set(hinges.values());
  surfaceFinish = finish;
  refreshTextureFiltering = filterTextures;
  if ((stream && streamRender) || map.geometry.sha256 === profiledMapGeometry) mapRenderRanges = createMapRenderRanges(collisionMeshes, doors, {instanceCulling: !!stream || potatoGeometryProbe});
  potatoGlass = potatoGlassOptIn && map.geometry.sha256 === profiledMapGeometry ? createPotatoGlass(collisionMeshes) : null;
  meshes.push(...collisionMeshes);
  schoolStands(collisionMeshes);
  if (rc07) farDetails = createFarDetails(collisionMeshes);
  schoolBatches = createSchoolBatches(collisionMeshes, doors);
  schoolBatches.attach(scene, g.scene);
  scene.add(g.scene);
  if (adapter && !stream) {
    loading('upload');
    await afterPaint();
    // The v108 export has more room textures. Let Three upload them as
    // their meshes enter the view instead of uploading the entire school.
    await adapter.upload(renderer, soloMap ? null : g.scene, bake, field, afterPaint);
    // Shader compilation runs on the first real frame. Polling the whole
    // scene here stalls some Safari/Metal drivers.
  }
  if (lightLabRequest && map.geometry.sha256 === lightLabMap) lightLab = createSchoolLightLab(g.scene, renderer, scene, {baked:lightLabRequest === 'baked',locker:lightLabRequest === 'locker-baked'});
  return g.scene;
}
export function throwPlane() {
  if (!active || paused || !solo) return;
  camera.getWorldDirection(doorDirection);
  if (solo.throwPlane(camera.position, doorDirection)) {
    playThrow(0);
    if (multiplayer?.mode === 'free') {
      updateMultiplayer(performance.now(), 0, true);
      multiplayer.command('plane', {direction: doorDirection.toArray(), eye});
    }
  }
  dirty = true;
}
function doorAhead() {
  camera.getWorldDirection(doorDirection);
  const direct = hit(camera.position, doorDirection, rc07 ? 2.1 : 1.9);
  if (direct || !rc07) return doors.get(direct?.object);
  // A few degrees of tolerance on a thin edge. Never look through a hit.
  for (const angle of [-.045, .09]) {
    doorDirection.applyAxisAngle(up, angle);
    const hinge = doors.get(hit(camera.position, doorDirection, 2.1)?.object);
    if (hinge) return hinge;
  }
}

function doorAction(hinge, short = false) {
  if (doorSwings.isOpen(hinge)) return short ? say('Закрыть','Close') : say('Закрыть дверь','Close the door');
  if (hinge.userData.roomDoor && !doorSwings.moving.has(hinge) && hinge.rotation.y !== 0) {
    return say('Открыть шире','Open wider');
  }
  return short ? say('Открыть','Open') : say('Открыть дверь','Open the door');
}
export function networkPanel() {
  const game = multiplayer?.game;
  if (!multiplayer?.panels || networkStopped() || game.phase !== 'round' || game.role === 'monitor') return -1;
  if (multiplayer.mode === 'hunt' && (cover || coverMotion || game.myCover || game.myFall || ragdollActive())) return -1;
  return multiplayer.panels.stations.findIndex(({box}, index) => {
    if (Number.isInteger(game.chaosDelivery) || game.done.includes(index) || index >= (game.panels ?? 3)) return false;
    doorDirection.subVectors(box.position, camera.position);
    const range = doorDirection.length();
    return range > 0 && range < huntRules.reach - .1 && !hit(camera.position, doorDirection.divideScalar(range), range - .09);
  });
}

function feet() {
  return origin.copy(camera.position).setY(camera.position.y - eye);
}

// Another living student at the same panel opens the lid twice as fast (the server checks it too).
function togetherAt(task) {
  const box = multiplayer?.panels?.stations[task]?.box;
  if (!box) return false;
  return (multiplayer.players ?? []).some(peer => peer.id !== multiplayer.self && peer.role === 'student' && peer.pose &&
    !multiplayer.game.caught.includes(peer.id) &&
    Math.hypot(peer.pose[0] - box.position.x, peer.pose[1] + 1.18 - box.position.y, peer.pose[2] - box.position.z) < huntRules.reach);
}

// Associate an answer with this exact press, never whichever lid happens
// to be active on arrival. An ACK alone cannot open a server-owned panel.
function sendLid(type, attempt) {
  const sent = multiplayer.command(type, {index: attempt.task, round: attempt.round}, accepted => {
    if (!accepted) attempt.rejected = true;
  });
  if (!sent) attempt.rejected = true;
}

function crouchHeld() {
  return touchCrouch || movementHeld('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight');
}

export function quietLidReady() {
  return !!hunt && !flying && crouchHeld();
}

// Room timing and hearing remain authoritative, with a bonus for a classmate.
function startLid(task, round = null) {
  if (lid?.task === task || opening?.task === task) return;
  const quiet = round === null && quietLidReady();
  const needed = round === null ? soloLid(quiet).seconds : lidSecondsFor(togetherAt(task));
  lid = {task, round, quiet, elapsed: 0, noise: .5, needed};
  if (round !== null) {
    // Like doors and cover, submit the approaching student's feet first.
    updateMultiplayer(performance.now(), 0, true);
    if (Array.isArray(multiplayer.game.openLids)) sendLid('lid', lid);
    else multiplayer.command('lid', {index: task, round}); // pre-shared-lid rooms
  } else {
    hunt?.panelLidNoise(camera.position, task, quiet);
    playPanelContact('lid', quiet);
  }
}

function updateHuntActions(dt, clockDelta) {
  if (opening || repairPanel.open) updateStation();
  if (lid) {
    const near = lid.round === null ? hunt?.taskAt(camera.position) ?? -1 : networkPanel();
    if (lid.rejected) {
      opening = lid;
      lid = null;
      updateStation();
    } else if (!useHeld || near !== lid.task) {
      if (lid.round !== null && Array.isArray(multiplayer?.game?.openLids)) {
        multiplayer.command('lid-cancel', {index: lid.task, round: lid.round});
      }
      lid = null;
    } else {
      const agreed = lid.round === null ? null : multiplayer.game.lidHold;
      if (agreed?.index === lid.task && [huntRules.lidSeconds, huntRules.lidTogetherSeconds].includes(agreed.seconds)) {
        lid.needed = agreed.seconds;
        if (!lid.heard) { lid.heard = true; playPanelContact('lid'); }
      }
      lid.elapsed += clockDelta;
      lid.noise -= clockDelta;
      if (lid.round === null && lid.noise <= 0) {
        lid.noise = .5;
        hunt?.panelLidNoise(camera.position, lid.task, lid.quiet);
      }
      if (lid.elapsed >= lid.needed) {
        const attempt = lid;
        lid = null;
        if (attempt.round !== null && Array.isArray(multiplayer?.game?.openLids)) {
          opening = attempt;
          opening.until = performance.now() + 1800;
          sendLid('lid-ready', attempt);
        } else startRepair(attempt.task, attempt.round);
      }
    }
  }
  if (listenHold > 0) {
    if (!useHeld || velocity.lengthSq() > .04 || multiplayer?.game?.phase !== 'round') listenHold = 0;
    else if ((listenHold += dt) >= huntRules.listenHold) {
      listenHold = 0;
      multiplayer.command('listen', {round: multiplayer.game.round});
    }
  }
}

// What E is doing right now, for the HUD prompt.
export function huntAction() {
  if (opening) return {kind: 'lid-pending'};
  if (lid) return {kind: 'lid', quiet: lid.quiet, left: Math.max(0, lid.needed - lid.elapsed)};
  if (listenHold > 0) return {kind: 'listen', left: Math.max(0, huntRules.listenHold - listenHold)};
  return null;
}

export function spectatingView() {
  return multiplayer?.spectating ?? null;
}

// In a modern network Hunt the physics sandbox also exists. The role action
// has priority over its item wheel, just as it does in a legacy room.
function huntTools() {
  return multiplayer?.mode === 'hunt' && multiplayer.game?.phase === 'round' &&
    (multiplayer.caught || multiplayer.game.role === 'monitor');
}

// Q: «Рывок» for the Hall Monitor; for a caught student, light the monitor up for the living (D-003).
export function huntAbility() {
  const game = multiplayer?.game;
  if (multiplayer?.mode === 'seek') {
    const action = game?.seekListen ? 'seek-listen' : game?.seekHold ? 'seek-hold' : game?.seekDecoy ? 'seek-decoy' : null;
    if (!active || paused || !action) return false;
    if (action !== 'seek-hold') updateMultiplayer(performance.now(), 0, true);
    multiplayer.command(action, {round: game.round});
    return true;
  }
  if (!active || paused || multiplayer?.mode !== 'hunt' || game?.phase !== 'round') return;
  if (multiplayer.caught) {
    if (game.mark === 0) {
      multiplayer.command('mark', {round: game.round});
      toast('huntMarkSent');
    }
    return;
  }
  if (game.role === 'monitor' && game.rush === 0 && performance.now() >= rushUntil) {
    multiplayer.command('rush', {round: game.round});
    rushUntil = performance.now() + huntRules.rushSeconds * 1000;
  }
}

const repairPanel = $('repair-panel');
const soloStations = new WeakMap();
repairPanel.addEventListener('keydown', event => {
  if (leaveRepairOnMovement(event, boundKey(event.code))) repairPanel.close();
});
const paintStation = bindStationDialog(repairPanel, pressStation, replayStation);
let repair, opening;

function stationClock() {
  return performance.now() + (repair?.round == null ? 0 : multiplayer?.stationOffset ?? 0);
}

function startRepair(index, round = null) {
  if (repairPanel.open) return;
  const game = multiplayer?.game;
  const shared = round !== null && game.huntSteps;
  const legacy = round !== null && !shared ? huntObjective(round, index, game.huntTaskSet === 1) : null;
  const seed = shared ? shared.seed : round ?? huntStationSeed;
  let state;
  if (shared) {
    state = shared.states[index];
    if (!state) return;
  } else if (legacy) {
    state = openStation(legacy, 0);
    state.readyAt = 0;
  } else {
    if (!soloStations.has(hunt)) soloStations.set(hunt, []);
    const stations = soloStations.get(hunt);
    state = stations[index] ??= openStation(stationTask(seed, index), performance.now());
  }
  repair = {index, round, seed, state, legacy, sync: round === null || shared?.sync, pending: 0, replay: 0};
  refreshStation();
  keys.clear();
  velocity.set(0, 0);
  resetTouch();
  repairPanel.showModal();
  if (document.pointerLockElement) document.exitPointerLock();
}

function refreshStation(retry = false) {
  const {index, seed, state, legacy, pending, replay} = repair;
  const now = stationClock();
  repair.task = stationTask(seed, index, state.stage, legacy, repair.sync);
  repair.refreshAt = Math.min(...[state.readyAt, pending, replay].filter(t => t > now));
  const next = paintStation(repair.task, state, language, now, replay > now, legacy, Boolean(pending), retry,
    repair.round === null ? null : multiplayer?.self);
  repair.refreshAt = Math.min(repair.refreshAt, next);
}

function replayStation() {
  if (!repairPanel.open || repair.pending || repair.task.kind !== 'sequence' || repair.legacy) return;
  repair.replay = stationClock() + 2200;
  refreshStation();
}

function updateStation() {
  if (opening) {
    const {task, round} = opening;
    const status = huntLidResult(multiplayer?.game, opening, performance.now());
    const nearby = networkPanel() === task;
    if (status !== 'waiting' || !nearby) opening = null;
    if (status === 'open' && nearby) startRepair(task, round);
    if (status === 'rejected') {
      const text = say('Крышка не открылась. Подойди к щитку и повтори.', 'Cover not open. Move closer and retry.');
      window.dispatchEvent(new CustomEvent('nis:toast', {detail:{text}}));
    }
  }
  if (!repairPanel.open) return;
  const now = stationClock();
  if (now >= repair.refreshAt) {
    const retry = !!repair.pending && now >= repair.pending;
    if (retry) repair.pending = 0;
    refreshStation(retry);
  }
}

function syncStation(game, caught, offset) {
  multiplayer.stationOffset = offset;
  if (caught || game.myFall || game.myCover || game.phase !== 'round') {
    opening = lid = null;
    repairPanel.close();
    return;
  }
  if (!repairPanel.open) return;
  const {index, round, state} = repair;
  if (repair.legacy) {
    const button = $('repair-close');
    const text = repairExitText(language, round, index, multiplayer);
    if (button.textContent !== text) button.textContent = text;
  }
  if (game.round !== round || game.done.includes(index)) {
    if (game.round === round) playPanelContact('switch');
    repairPanel.close();
    return;
  }
  const next = game.huntSteps?.states[index];
  if (!next || next.revision <= state.revision) return;
  if (!next.miss) playPanelContact('switch');
  repair.state = next;
  repair.pending = repair.replay = 0;
  refreshStation();
}

function pressStation(input) {
  if (!repairPanel.open) return;
  const {index, round, state, legacy, task} = repair;
  const now = stationClock();
  if (repair.pending || repair.replay > now || now < state.readyAt) return;
  const near = round === null ? hunt?.taskAt(camera.position) : networkPanel();
  if (near !== index || hunt?.capturing || cover || coverMotion || ragdollActive()) return repairPanel.close();
  if (round !== null && !legacy) {
    // No optimistic score, spark or private click on a racing or rejected move.
    multiplayer.command('panel', {index, round, input, revision: state.revision});
    repair.pending = now + 1500;
    refreshStation();
    return;
  }
  const next = stationStep(task, state, input, now);
  if (!next) return;
  if (next.stage === task.stages) {
    if (legacy) multiplayer.command('panel', {index, round, switches: [...state.inputs, input]});
    else if (hunt.repair(camera.position, index)) playPanelContact('switch');
    repairPanel.close();
    dirty = true;
    return;
  }
  if (next.miss) {
    playPanelContact('switch');
    if (legacy) multiplayer.command('spark', {index, round});
    else hunt.spark(index);
  } else playPanelContact('switch');
  if (legacy && !next.miss) next.readyAt = now;
  if (!legacy) soloStations.get(hunt)[index] = next;
  repair.state = next;
  refreshStation();
}

function lightAhead() {
  return classroomLight && solo && !multiplayer && !hunt && !cover && !ragdollActive() &&
    !sandbox?.heldInfo() && classroomLight.aimed(camera, hit);
}

export function useDoor(touchInteraction = false, itemPress = null) {
  if (!active || paused || hunt?.finished || hunt?.capturing || wheel.open || coverMotion) return;
  if (multiplayer?.mode === 'hunt' && multiplayer.caught && multiplayer.game?.phase === 'round') {
    multiplayer.viewIndex = (multiplayer.viewIndex ?? 0) + 1;
    dirty = true;
    return;
  }
  if (networkStopped()) return;
  if (multiplayer?.arena && !inSchoolLobby()) {
    if (multiplayer.mode === 'hunt' && cover) { leaveCover(); return; }
    if (multiplayer.mode === 'hunt' && multiplayer.game?.role === 'monitor') {
      if (multiplayer.game.phase === 'round' && multiplayer.game.listen === 0) listenHold = 1e-6;
      return;
    }
    const index = networkPanel();
    if (index !== -1) {
      if (multiplayer.mode === 'hunt') {
        if (multiplayer.game.openLids?.includes(index)) startRepair(index, multiplayer.game.round);
        else startLid(index, multiplayer.game.round);
      } else multiplayer.command('panel', {index, round: multiplayer.game.round});
    }
    if (index !== -1 || !networkSchool()) return;
  }
  if (cover) { leaveCover(); return; }
  if (multiplayer && !multiplayer.students) return;
  const task = hunt?.taskAt(camera.position) ?? -1;
  if (task >= 0 && !ragdollActive()) {
    startLid(task);
    return;
  }
  if (lightAhead()) {
    classroomLight.toggle();
    playLampStarter(schoolSoundAt(classroomLight.position, 9));
    nextDoorCheck = nextPromptCheck = 0;
    dirty = true;
    return;
  }
  const spot = coverAhead();
  if (spot && multiplayer?.game?.role === 'seeker') {
    if (clearCoverEntry(spot, camera.position, hit)) {
      updateMultiplayer(performance.now(), 0, true);
      multiplayer.command('seek-inspect', {key: spot.id, round: multiplayer.game.round});
    }
    return;
  }
  if (touchInteraction && !seekOnly() && spot?.type !== 'desk' && sandbox) {
    const heavy = sandbox.heldInfo()?.heavy || (!sandbox.heldInfo() && sandbox.aim()?.heavy);
    // Touch uses the same sustained grip as the mouse, never a synthetic click toggle.
    if (heavy && itemPress && startItemAction(itemPress)) return;
    if (!heavy && sandbox.grab(false)) { solo?.cancelEmote(); dirty = true; return; }
  }
  if (spot) {
    if (networkSchool()) {
      if (!multiplayer.game.busyCovers?.includes(spot.id) && clearCoverEntry(spot, camera.position, hit)) {
        updateMultiplayer(performance.now(), 0, true);
        multiplayer.command('cover-enter', {key: spot.id, round: multiplayer.game.round});
      }
    } else enterCover(spot);
    return;
  }
  const hinge = doorAhead();
  if (!hinge) return;
  if (soloGuide() && gameGuide.wants('door')) {
    guideDoor = hinge;
    guideDoorUntil = performance.now() + 1000;
  }
  if (multiplayer?.mode === 'free') {
    multiplayer.command('door', {key: multiplayer.doorIds.get(hinge)});
  } else {
    const direction = doorDirectionFrom(hinge,camera.position);
    monitorSwings.delete(hinge);
    if (networkSchool()) {
      updateMultiplayer(performance.now(), 0, true);
      multiplayer.command('door', {key: multiplayer.doorIds.get(hinge), side: direction < 0 ? -1 : 1, round: multiplayer.game.round});
    } else {
      doorSwings.toggle(hinge, direction);
    }
  }
}
function hit(p,d,far){return nearestMeshHit(p,d,far);}
// Rooms, covers and arenas are measured for an eye at 1.62 m. Alone in Free Play
// a student stands taller: doors and lockers have their real size here.
const ruleEye = 1.62, freeEye = 1.68;
let standingEye = ruleEye;
const crouchingEye = 0.92;
let eye = standingEye;
const feetNow = new T.Vector3();
const velocity = new T.Vector2();
const desired = new T.Vector2();
let recoveryDelay = 0, edgeGrace = 0;
let jumpBuffer = 0, stamina = 100, exhausted = false;
const localFootsteps = createFootstepClock();
const emoteFocus = new T.Vector3();
const emoteOffset = new T.Vector3();

function updateAudio() {
  const enabled = Boolean(active && !paused && prefs?.['school-audio']);
  if (!enabled) huntAudio.stop();
  setSchoolAudio(enabled);
}

const audioRay = new T.Vector3(), audioForward = new T.Vector3(), soundPoint = new T.Vector3();
const audioUp = new T.Vector3(0, 1, 0);
const acousticZone = createAcousticZoneTracker();
let nextAcousticCheck = 0;

function updateAudioPose(time) {
  if (!schoolAudioRunning()) return;
  updateSchoolListener(camera.position, camera.getWorldDirection(audioForward));
  if (time < nextAcousticCheck) return;
  nextAcousticCheck = time + acousticProbeInterval;
  acousticHint = acousticZone.update(schoolAcousticZone(camera.position, eye, nearestMeshHit));
  setSchoolAcoustics(acousticHint);
}

function schoolSoundAt(point, limit) {
  if (!schoolAudioRunning()) return null;
  return worldSoundSource(camera.position, point, audioRay, hit, limit);
}

function furnitureSoundAt(point) {
  return schoolSoundAt(Array.isArray(point) ? soundPoint.fromArray(point) : soundPoint.copy(point));
}

function playPanelSpark(point) {
  playSpark(schoolSoundAt(point, huntRules.sparkNoise));
}

const monitorSwings = new WeakSet();
function doorDirectionFrom(hinge, position) {
  if (hinge.userData.roomDoor) return hinge.parent.worldToLocal(position.clone()).z;
  const bounds = hinge.userData.leafBounds;
  const local = hinge.worldToLocal(position.clone());
  const across = bounds?.getSize(new T.Vector3());
  const centre = bounds?.getCenter(new T.Vector3());
  return across && across.z > across.x
    ? -local.x * Math.sign(centre.z) : local.z * Math.sign(centre?.x ?? 1);
}

function openHuntDoor(hinge, position) {
  if (doorSwings.moving.has(hinge)) return;
  monitorSwings.add(hinge);
  doorSwings.setOpen(hinge,true,false,doorDirectionFrom(hinge,position));
}

function hearMovedDoor(hinge, open) {
  if (!active) return;
  playWorldDoor(hinge, open);
  if (monitorSwings.delete(hinge)) return;
  if (hinge === guideDoor) {
    guideDoor = null;
    if (performance.now() <= guideDoorUntil) gameGuide?.observe('door');
  }
  const bounds = hinge.userData.leafBounds;
  if (hunt && bounds) hunt.doorSound(hinge, hinge.localToWorld(bounds.getCenter(soundPoint)), !open);
}

function playWorldDoor(hinge, open) {
  solo?.noteActivity();
  if (!schoolAudioRunning()) return;
  const source = schoolSoundAt(hinge.getWorldPosition(soundPoint).addScaledVector(audioUp, .95));
  if (source) playDoor(open, 0, source);
}

function playBotStep(position, chasing = false) {
  const source = schoolSoundAt(soundPoint.copy(position).addScaledVector(audioUp, .2), 15);
  if (chasing && source && !source.blocked && camera.position.distanceToSquared(position) < 36) huntAudio.nearStep();
  if (source) playStep(chasing ? .77 : .45, 0, 'monitor', source);
}

export function playEmote() {
  if (!active || !grounded || paused || cover || ragdollActive()) return;
  if (multiplayer?.mode === 'operators' && multiplayer.game?.operators?.phase === 'filming') {
    updateMultiplayer(performance.now(), 0, true);
    multiplayer.command('emote', {emote:$('emote-choice').value, round:multiplayer.game.round});
    return;
  }
  if (!solo) return;
  const feet = emoteFocus.copy(camera.position);
  feet.y -= eye;
  const emote = $('emote-choice').value;
  if (solo.startEmote(emote, feet, yaw)) {
    if (multiplayer?.mode === 'free' || inSchoolLobby()) multiplayer.command('emote', {emote, round: multiplayer.game?.round});
    dirty = true;
  }
}

let lastPromptKey = '';

function emitPrompt(detail) {
  const bound = detail && keyHint(detail.key, language);
  const key = detail ? (detail.kind ?? '') + ':' + bound + ':' + detail.action : '';
  if (key === lastPromptKey) return;
  lastPromptKey = key;
  if (detail) detail = {...detail, key: bound};
  window.dispatchEvent(new CustomEvent('nis:interactAvailable', {detail}));
  const hint = $('interact-hint');
  if (!hint) return;
  hint.hidden = !detail;
  if (!detail) return;
  hint.dataset.kind = detail.kind ?? 'activity';
  $('interact-key').textContent = detail.key || '';
  $('interact-text').textContent = detail.action || '';
}

function say(ru, en) {
  return language === 'en' ? en : ru;
}

function propLabel(material) {
  if (material === 'chaos-crate:blue') return say('синий ящик', 'blue crate');
  if (material === 'chaos-crate:red') return say('красный ящик', 'red crate');
  if (schoolItems[material]) return schoolItems[material][language === 'en' ? 'en' : 'ru'];
  if (/chair/.test(material)) return say('стул', 'chair');
  if (/desk|table_white/.test(material)) return say('стол', 'desk');
  if (/leather_|sofa_/.test(material)) return say('диван', 'sofa');
  if (/cabinet/.test(material)) return say('тумба', 'cabinet');
  if (/bag_/.test(material)) return say('рюкзак', 'backpack');
  if (/laptop/.test(material)) return say('ноутбук', 'laptop');
  if (/ball/.test(material)) return say('мяч', 'ball');
  return say('предмет', 'prop');
}

function massLabel(mass) {
  return `${mass < 10 ? mass.toFixed(1) : Math.round(mass)} ${say('кг', 'kg')}`;
}

// The context prompt mirrors the one HUD line: one action at a time, no icons needed.
// Read only the team objective and crate poses the server already sent.
// Sampled at the interaction prompt cadence, never per physics step.
function chaosObjective(held) {
  const game = multiplayer?.game;
  if (multiplayer?.mode !== 'chaos' || game?.phase !== 'round') return null;
  if (game.chaosCircuit) return circuitPrompt({game,held,position:camera.position,yaw,touch,say});
  let index = game.chaosDelivery ?? game.chaosCheckpoint;
  // Classic: prefer an available panel in the direction the player faces.
  // Use only panels already public to the team. Exclude recharging panels.
  if (index == null && !held && game.panels && game.done) {
    let best = Infinity;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (let i=0; i<game.panels; i++) {
      const point = multiplayer.panels?.stations[i]?.box.position;
      if (!point || game.done.includes(i)) continue;
      const dx = point.x-camera.position.x, dz = point.z-camera.position.z;
      const cost = camera.position.distanceTo(point) - .48*(dx*fx+dz*fz);
      if (cost < best) { best = cost; index = i; }
    }
    if (index == null && game.done.length === game.panels)
      return {key:'',action:say('Щитки перезаряжаются','Panels recharging')};
  }
  const target = multiplayer.panels?.stations[index]?.box.position;
  if (!target) return null;
  let {x,z} = target;
  let label = gameCopy[language].huntTask.replace('{n}', index + 1);
  if (Number.isInteger(game.chaosDelivery)) {
    const crate = game.items?.find(item => item.id === deliveryCrates[game.team]);
    if (!crate) return null;
    if (!held && !crate.owner) {
      [x,,z] = crate.p;
      label = say('Ваш ящик','Team crate');
    } else if (held && held.name === crate.id && crate.owner === multiplayer.self && insideDeliveryZone(crate.p, target)) {
      doorDirection.subVectors(target,camera.position);
      const range = doorDirection.length();
      if (range > 0 && range < huntRules.reach && !hit(camera.position, doorDirection.divideScalar(range), range - .09)) {
        return {key:touch ? 'E' : say('ЛКМ','LMB'), action:say('Отпусти ящик у щитка','Drop the crate by the panel')};
      }
    }
  }
  const {arrow,metres} = chaosBearing(camera.position,yaw,x,z);
  return {key:'', action:label + ' · ' + arrow + ' ' + metres + ' ' + gameCopy[language].unit};
}

function courtPrompt(hasBall) {
  const state = hoopChallenge?.state();
  if (!state || !['ready','running'].includes(state.phase)) return null;
  const target = sandbox.courtTarget();
  if (!target) return null;
  const {arrow,metres} = chaosBearing(camera.position,yaw,target.x,target.z);
  const elevation = target.y - camera.position.y;
  const label = hasBall ? say('Кольцо','Hoop') : say('Мяч','Ball');
  const vertical = elevation < -1 ? ' ↘' : elevation > .65 ? ' ↗' : '';
  const distance = camera.position.distanceTo(target);
  return {key:'',action: !hasBall && distance < 2.1 && elevation < -.65
    ? say('Посмотри вниз и подними мяч', 'Look down and pick up the ball')
    : label + ' ' + arrow + vertical + ' · ' + metres + ' ' + gameCopy[language].unit};
}

function nextBottle() {
  const drill = bottleChallenge?.state();
  return drill?.phase === 'running' && !drill.inFlight && drill.used > 0;
}

function interactPrompt(shoveTarget) {
  if (ragdollActive()) return null;
  if (wheel.open || coverMotion || networkStopped() || (touch && huntTools())) return null;
  if (cover) return {kind:'cover', key: 'E', action: say('Выйти из укрытия', 'Leave cover')};
  const info = sandbox?.heldInfo();
  if (info?.heavy) {
    const contact = sandbox.gripContact();
    if (contact?.jammed) return {kind:'blocked', key:'', action:say('Упёрлось · отступи или смени угол', 'Blocked · back up or change angle')};
    if (contact?.helper) return {kind:'furniture', key:'', action:say('Помогаешь · двигайтесь вместе', 'Helping · move together')};
    if (contact?.crew > 1) return {kind:'furniture', key:touch ? '' : 'R', action:say('Вместе · поворот за тобой', 'Team grip · you steer')};
    const back = bindingLabel('back', language), forward = bindingLabel('forward', language);
    const lateral = bindingLabel('left', language) + '/' + bindingLabel('right', language);
    const turn = bindingLabel('rotate', language);
    return {kind:'furniture', key:'', action:touch
      ? say('Стик: назад — тяни, вперёд — толкай, вбок — сдвигай', 'Stick: pull back, push forward, slide sideways')
      : say(`${back} — тяни · ${forward} — толкай · ${lateral} — вбок · ${turn} — поверни`, `${back} pull · ${forward} push · ${lateral} slide · ${turn} turn`)};
  }
  if ((multiplayer && !inSchoolLobby() && !networkSchool()) || hunt?.actionAt(camera.position) || networkPanel() >= 0) return null;
  if (lightAhead()) return {kind:'light', key:'E', action:classroomLight.on
    ? say('Выключить свет', 'Turn off the light') : say('Включить свет', 'Turn on the light')};
  if (sandbox?.canCatch()) return {kind:'activity', key:touch ? '' : say('ЛКМ', 'LMB'),
    action:say('Поймай мяч после отскока от стены', 'Catch the rebound off the wall')};
  if (shoveTarget) return {kind:'shove', key:touch ? '' : 'G', action:say('Толкнуть соперника', 'Shove opponent')};
  const spot = coverAhead();
  if (spot && multiplayer?.game?.role === 'seeker') return {kind:'cover', key: 'E', action: say('Проверить укрытие', 'Search cover')};
  if (spot && multiplayer?.game?.busyCovers?.includes(spot.id)) return {kind:'busy', key: '', action: say('Укрытие занято', 'Cover occupied')};
  if (spot?.type === 'desk') return {kind:'cover', key: 'E', action: say('Спрятаться под партой', 'Hide under the desk')};
  if (spot) return {kind:'cover', key: 'E', action: say(`Спрятаться в ${spot.type === 'cabinet' ? 'шкаф' : 'шкафчик'}`, `Hide in the ${spot.type === 'cabinet' ? 'cabinet' : 'locker'}`)};
  // On a touchscreen Use first drops the held object. Do not promise
  // a door toggle when aiming through the prop would actually release it.
  const hinge = !huntTools() && !(touch && info) && doorAhead();
  if (hinge) return {kind:'door', key:'E', action:doorAction(hinge)};
  if (seekOnly()) return null;
  const primary = touch ? '' : say('ЛКМ', 'LMB');
  if (info) {
    if (info.name === 'flashlight') return {kind:'item', key:primary, action:info.flashlightOn
      ? say('Выключить фонарик', 'Turn flashlight off') : say('Включить фонарик', 'Turn flashlight on')};
    if ((multiplayer?.game?.chaosCircuit && Object.values(deliveryCrates).includes(info.name)) ||
        (!info.charging && info.name === deliveryCrates[multiplayer?.game?.team])) {
      const guide = chaosObjective(info);
      if (guide) return guide;
    }
    if (info.name === 'ball') {
      if (info.charging) return {kind:'activity', key:'',action:say('Отпусти, когда дуга пройдёт через кольцо','Release when the arc passes through the rim')};
      const guide = courtPrompt(true);
      return {kind:'activity', key:primary,action:(guide ? guide.action + ' · ' : '') + say('Удерживай для броска по дуге','Hold to line up a shot')};
    }
    if (info.furniture && !info.charging && !touch) return {kind:'item', key:'R', action:say('Поверни · колесо меняет расстояние · удерживай ЛКМ для броска', 'Rotate · scroll to adjust reach · hold LMB to throw')};
    if (sandbox.canDraw()) return {kind:'activity', key: primary, action: touch ? say('Рисовать мелом', 'Draw with chalk')
      : say('Рисовать мелом · Shift + ЛКМ стереть', 'Draw with chalk · Shift + LMB to erase')};
    if (tennisVolley && info.name === 'tennis') return {kind:'activity', key:primary, action:info.charging
      ? say('Отпусти и нажми ещё раз, чтобы поймать', 'Release and press again to catch')
      : say('Встань в двух шагах от стены и брось сильно', 'Stand two steps from a wall and throw hard')};
    if (info.bottleFlip) return {kind:'activity', key: primary, action: info.charging
      ? say('Отпусти в отмеченной зоне', 'Release in the marked range')
      : say('Ровный пол · отпусти в отмеченной зоне', 'Aim for flat ground · release in the marked zone')};
    return {kind:'item', key: primary, action: info.charging ? say('Отпусти для броска', 'Release to throw') : touch
      ? say('Удерживай «Бросок» и отпусти', 'Hold Throw, then release')
      : say('Клик — отпустить · удерживай для броска', 'Click to drop · hold to throw')};
  }
  const aimed = sandbox?.aim();
  if (aimed) {
    if (aimed.heavy && (!grounded || flying)) return {kind:'blocked', key:'',action:say('Встань на пол, чтобы двигать мебель', 'Stand on the floor to move furniture')};
    const access = gripAccess(aimed, multiplayer?.game, multiplayer?.self);
    if (access === 'busy') return {kind:'busy', key:'', action:say('Предмет занят', 'Item in use')};
    if (access === 'help') return {kind:'furniture', key: primary, action:say('Удерживай, чтобы помочь', 'Hold to help move it')};
    return aimed.heavy
      ? {kind:'furniture', key: primary, action: say(`Удерживай, чтобы двигать: ${propLabel(aimed.name)} · ${massLabel(aimed.mass)}`, `Hold to move: ${propLabel(aimed.name)} · ${massLabel(aimed.mass)}`)}
      : {kind:'item', key: primary, action: say(`Поднять ${propLabel(aimed.name)} · ${massLabel(aimed.mass)}`, `Pick up the ${propLabel(aimed.name)} · ${massLabel(aimed.mass)}`)};
  }
  const court = courtPrompt(false);
  if (court) return court;
  if (nextBottle()) return {kind:'activity', key:primary, action:say('Взять ещё бутылку · смени место броска', 'Take another bottle · try a clear spot')};
  if (multiplayer?.game?.seekKnockSeconds) return {key:'',action:gameCopy[language].seekCountdown.replace('{n}',multiplayer.game.seekKnockSeconds)};
  if (multiplayer?.game?.seekDecoy) return touch ? null : {key:'V',action:gameCopy[language].seekDecoy};
  // Inventory discovery belongs to the first-run guide, not the idle sightline.
  return chaosObjective(null);
}

function updatePropReadout() {
  const info = sandbox?.heldInfo();
  const chip = $('held-prop'), meter = $('throw-meter');
  // This is on the render path. Keep static text (including the live
  // <output>) untouched while a prop stays in hand.
  if (chip.hidden !== !info) chip.hidden = !info;
  const charging = Boolean(info?.charging && !wheel.open && !cover);
  if (meter.hidden !== !charging) meter.hidden = !charging;
  if (!info) return;
  const label = propLabel(info.name);
  if (chip.textContent !== label) chip.textContent = label;
  if (charging) {
    meter.value = info.charge || 0;
    meter.classList.toggle('flip-range', Boolean(info.bottleFlip));
  }
}

function coverAhead() {
  const match = multiplayer?.game;
  if (cover || !coverIndex || match?.role === 'monitor' || (match?.role === 'seeker' && match.seekInspect !== true)) return null;
  camera.getWorldDirection(doorDirection);
  return aimedCover(coverIndex.near(camera.position, 2.25).filter(spot => !spot.prop || sandbox?.coverAvailable(spot.prop)), camera.position, doorDirection, hit);
}

// The measured school has lockers 30 cm wide with a leaf of 24.
function narrowestLocker() { return map.version === v108RoomMap ? .22 : undefined; }

function prepareSchoolCovers(reviewedGreyLockers = false) {
  schoolCovers ??= createCoverCatalogue({meshes, camera, hit, scene, reviewedGreyLockers, narrowest: narrowestLocker(), props: scanSchoolProps(meshes).entries});
  coverIndex = schoolCovers;
  physicsDoors ??= new Map(doors);
}

function syncSchoolInteractions(game, serverTime, now, ownPose) {
  if (game.schoolRevision !== multiplayer.schoolRevision || game.round !== multiplayer.schoolRound) {
    multiplayer.schoolDoorAngles = syncSchoolDoorAngles(multiplayer.doorKeys, doorSwings,
      multiplayer.schoolDoorAngles, game.doorsOpen);
    multiplayer.schoolRevision = game.schoolRevision;
    multiplayer.schoolRound = game.round;
    dirty = true;
  }
  if (!captureView?.network && game.myCover !== undefined && game.myCover !== multiplayer.confirmedCover) {
    multiplayer.confirmedCover = game.myCover;
    const spot = coverIndex.get(game.myCover);
    if (spot && !enterCover(spot)) sendCoverExit(spot, spot.exit);
    if (!game.myCover && cover && (game.caught.includes(multiplayer.self) ||
        !confirmCoverRelease(coverMotion, game.myCover, ownPose))) {
      if (ownPose) resetToNetworkSpawn(ownPose);
      else leaveCover();
    }
  }
  multiplayer.coverEffects ??= new Map();
  for (const [id, until] of game.coverMotions ?? []) {
    const spot = coverIndex.get(id);
    const previous = multiplayer.coverEffects.get(id);
    if (!spot || spot === cover || previous?.until === until || until <= serverTime) continue;
    activateCover(spot);
    multiplayer.coverEffects.set(id, {spot, until, start: now + until - serverTime - 1000});
  }
}

function sendCoverExit(spot, position) {
  if (!networkSchool() || multiplayer.confirmedCover !== spot.id) return;
  const feet = position.toArray();
  feet[1] -= standingEye;
  return multiplayer.command('cover-leave', {key: spot.id, feet, round: multiplayer.game.round});
}

function advanceRemoteCovers(time) {
  for (const [id, {spot, start}] of multiplayer?.coverEffects ?? []) {
    const progress = T.MathUtils.clamp((time - start) / 1000, 0, 1);
    if (spot !== cover && camera.position.distanceToSquared(spot.threshold) < 12 ** 2) {
      setCoverDoor(spot, T.MathUtils.smoothstep(progress, 0, .26) * (1 - T.MathUtils.smoothstep(progress, .8, 1)));
      dirty = true;
    }
    if (progress === 1) multiplayer.coverEffects.delete(id);
  }
}

function activateCover(spot) {
  if (spot.type === 'desk' || activeCovers.has(spot)) return;
  prepareCoverSpots([spot], physicsDoors);
  activeCovers.add(spot);
  sandbox?.refreshGeometryNear(spot.threshold);
}

function streamCovers(time) {
  if (time < coverStreamAt) return;
  coverStreamAt = time + 400;
  const far = [...activeCovers].filter(spot => spot !== cover && spot.threshold.distanceToSquared(camera.position) > 12 ** 2);
  if (!far.length) return;
  releaseCoverSpots(far, physicsDoors);
  for (const spot of far) {
    activeCovers.delete(spot);
    sandbox?.refreshGeometryNear(spot.threshold);
  }
}

function enterCover(spot) {
  if (!spot || cover || !grounded || flying || ragdollActive()) return false;
  const entry = clearCoverEntry(spot, camera.position, hit);
  if (!entry) return false;
  hunt?.witnessCover(spot, camera.position, eye);
  activateCover(spot);
  cover = spot;
  coverMotion = {from: camera.position.clone(), outside: entry, startYaw: yaw, elapsed: 0, leaving: false};
  wheel.close();
  cancelItemAction();
  sandbox?.drop();
  solo?.cancelEmote();
  vy = 0;
  grounded = true;
  velocity.set(0, 0);
  playDoor(true,0,undefined,cover.type);
  dirty = true;
  return true;
}

function leaveCover() {
  if (!cover) return;
  const exit = clearCoverExit(cover, hit);
  if (!exit) {
    nextPromptCheck = performance.now() + 900;
    emitPrompt({kind:'blocked', key: '', action: say('Выход перекрыт', 'Exit blocked')});
    return;
  }
  hunt?.leaveCover(cover);
  coverMotion = {from: camera.position.clone(), outside: exit, startYaw: yaw, startPitch: pitch, elapsed: 0,
    leaving: true, needsRelease: networkSchool() && multiplayer.confirmedCover === cover.id};
  playDoor(true,0,undefined,cover.type);
  dirty = true;
}

function clearCover() {
  if (cover) bodyGraph.cancelReach();
  setCoverDoor(cover, 0);
  cover = coverMotion = null;
  setCoverAudio(false);
  if (camera && camera.near !== .1) { camera.near = .1; camera.updateProjectionMatrix(); }
}

function advanceCover(dt, now) {
  if (!coverMotion) return;
  const motion = coverMotion;
  const duration = motionReduced() ? .48 : .98;
  const waiting = motion.needsRelease && !motion.released;
  const progress = Math.min(waiting ? .26 : 1, (motion.elapsed += dt) / duration);
  const ease = (value, start, end) => T.MathUtils.smoothstep(value, start, end);
  setCoverDoor(cover, ease(progress, 0, .26) * (1 - ease(progress, .80, 1)));
  if (progress >= .26 && !motion.checked) {
    motion.checked = true;
    if (!clearCoverPassage(cover, hit, motion.outside)) {
      camera.position.copy(motion.from);
      if (motion.leaving) { setCoverDoor(cover, 0); coverMotion = null; }
      else { sendCoverExit(cover, motion.outside); clearCover(); }
      look();
      nextPromptCheck = performance.now() + 900;
      emitPrompt({kind:'blocked', key: '', action: say('Проход перекрыт', 'Passage blocked')});
      return;
    }
  }
  if (waiting && progress >= .26) {
    motion.elapsed = duration * .26;
    if (!waitForCoverRelease(motion, now, () => sendCoverExit(cover, motion.outside))) {
      // Retain the reservation and the inside pose on denial or lost transport.
      // A late authoritative release uses the normal network reconciliation.
      camera.position.copy(motion.from);
      yaw = motion.startYaw;
      pitch = motion.startPitch;
      setCoverDoor(cover, 0);
      coverMotion = null;
      look();
      nextPromptCheck = performance.now() + 900;
      emitPrompt({kind:'blocked', key:'', action:say('Выход не подтверждён', 'Exit not confirmed')});
      return;
    }
  }
  const facing = motion.leaving ? cover.yaw : cover.yaw + Math.PI;
  const delta = T.MathUtils.euclideanModulo(facing - motion.startYaw + Math.PI, 2 * Math.PI) - Math.PI;
  yaw = motion.startYaw + delta * ease(progress, 0, .26);
  pitch *= 1 - ease(progress, 0, .32);
  if (motion.leaving) {
    if (progress <= .60) camera.position.lerpVectors(motion.from, cover.threshold, ease(progress, .26, .60));
    else camera.position.lerpVectors(cover.threshold, motion.outside, ease(progress, .60, .84));
  } else if (progress <= .22) camera.position.lerpVectors(motion.from, motion.outside, ease(progress, 0, .22));
  else if (progress <= .56) camera.position.lerpVectors(motion.outside, cover.threshold, ease(progress, .26, .56));
  else {
    camera.position.lerpVectors(cover.threshold, cover.inside, ease(progress, .56, .79));
    yaw += Math.PI * ease(progress, .59, .84);
  }
  const enclosed = motion.leaving ? progress < .49 : progress > .54;
  const near = enclosed ? .035 : .1;
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); setCoverAudio(enclosed && cover.type !== 'desk'); }
  if (progress === 1) {
    if (motion.leaving) { clearCover(); eye = Math.min(eye, ruleEye); }   // the way out ends at that height; straighten up from there
    else { yaw = cover.yaw; pitch = reviewedGreyLockerPeekPitch(cover) ?? -.06; playDoor(false,0,undefined,cover.type); }
    coverMotion = null;
    vy = 0;
    airTime = 0;
  }
  look();
}

// A fall: the capsule is switched off, a jointed body tumbles and the camera rides on its head.
const riseOffset = new T.Vector3(), riseRay = new T.Vector3(), riseEnd = new T.Vector3();
let lastHead = new T.Vector3();
function ragdollActive() { return Boolean(sandbox?.ragdollActive()); }
// The authority freezes the capsule while the client tumbles the model, so a fall is a
// room command, and standing up is accepted only in a free spot near the fall.
function announceFall(yaw) {
  const round = multiplayer?.game?.round;
  if (!networkSchool() || !multiplayer?.command || !Number.isSafeInteger(round)) return;
  if (multiplayer.command('fall', {round, yaw})) multiplayer.selfFallRecovery?.sent(performance.now());
}
function announceStand(spot) {
  const round = multiplayer?.game?.round;
  if (!networkSchool() || !multiplayer?.command || !Number.isSafeInteger(round)) return;
  multiplayer.command('stand', {round, pose: [spot.x, spot.y, spot.z, spot.yaw]});
}
function fallOver(strength = .6) {
  if (!sandbox || ragdollActive() || cover || flying || solo?.dancer) return false;
  endFurnitureGrip();
  const aim = camera.getWorldDirection(new T.Vector3()).setY(0).normalize();
  const feet = camera.position.clone();
  feet.y -= eye;
  const started = sandbox.startRagdoll({
    feet, yaw,
    velocity: new T.Vector3(velocity.x, 0, velocity.y),
    impulse: aim.multiplyScalar(-2.6 * strength).setY(1.2 * strength),
  });
  if (!started) return false;
  announceFall(yaw);
  lastHead.copy(camera.position);
  dirty = true;
  return true;
}
function receiveShove(message, {quiet = false} = {}) {
  const game = multiplayer?.game;
  if (!active || !sandbox || multiplayer.mode !== 'chaos' || game?.phase !== 'round' ||
      multiplayer.caught || (message.round != null && message.round !== game.round)) return false;
  return multiplayer.shoveRecovery?.start(message, game.round, ({feet, yaw, impulse}) => {
    clearCover();
    cancelItemAction();
    repairPanel.close();
    wheel.close(false);
    if (ragdollActive()) sandbox.endRagdoll();
    const started = sandbox.startRagdoll({feet: new T.Vector3(...feet), yaw, impulse: new T.Vector3(...impulse), quiet});
    if (started) {
      lastHead.copy(camera.position);
      multiplayer.driftSince = null;
      dirty = true;
    }
    return started;
  });
}
function adoptSelfFall({feet, yaw}) {
  if (!active || !sandbox || networkStopped()) return false;
  if (ragdollActive()) return true;
  const started = sandbox.startRagdoll({feet: new T.Vector3(...feet), yaw, quiet: true});
  if (started) lastHead.copy(camera.position);
  return started;
}
function getUp() {
  const recovery = multiplayer?.shoveRecovery;
  if (recovery?.down) {
    if (multiplayer.game?.carriedBy) return;
    recovery.request(performance.now(), sandbox?.ragdollStandingSpot(), multiplayer.command);
    return;
  }
  if (multiplayer?.game?.myFall !== undefined && multiplayer.selfFallRecovery?.request(performance.now(), sandbox?.ragdollStandingSpot(), multiplayer.command)) return;
  const spot = sandbox?.ragdollStandingSpot();
  if (!spot) return;
  sandbox.endRagdoll(spot);
  announceStand(spot);
  applyGetUp(spot);
}
function completeShoveStand(accepted) {
  const spot = sandbox?.endRagdoll(accepted);
  if (spot) applyGetUp(spot);
}
function applyGetUp(spot) {
  camera.position.set(spot.x, spot.y + eye, spot.z);
  prepareRecoveryCameraOffset(riseOffset, lastHead, camera.position, motionReduced());
  yaw = spot.yaw;
  pitch = 0;
  velocity.set(0, 0);
  vy = 0;
  grounded = true;
  airTime = 0;
  look();
  if (player.recoverFromFall && !monitorView) player.recoverFromFall();
  else player.reset();
  bodyGraph.reset();
  dirty = true;
}
const shoveTouch = document.createElement('button');
shoveTouch.id = 'touch-shove';
shoveTouch.type = 'button';
shoveTouch.hidden = true;
$('use-door').parentNode.append(shoveTouch);
const shoveFrom = new T.Vector3(), shoveTo = new T.Vector3();
function shoveLineClear(feet, target) {
  shoveFrom.set(feet[0], feet[1] + 1.02, feet[2]);
  shoveTo.set(target[0], target[1] + 1.02, target[2]).sub(shoveFrom);
  const distance = shoveTo.length();
  return distance > .02 && !hit(shoveFrom, shoveTo.divideScalar(distance), distance - .02);
}
function aimedShove() {
  if (!active || paused || !sandbox || !grounded || cover || coverMotion || ragdollActive() ||
      wheel.open || repairPanel.open || $('panel').open || networkStopped() || itemAction ||
      sandbox.heldInfo() || multiplayer?.game?.shoveAvailable !== true) return null;
  return aimedShoveTarget({mode: multiplayer.mode, game: multiplayer.game, players: multiplayer.players ?? [],
    self: multiplayer.self, feet: [camera.position.x, camera.position.y - eye, camera.position.z], yaw, clear: shoveLineClear});
}
function shovePlayer() {
  const target = aimedShove();
  if (!target) return false;
  if (!multiplayer.command('shove', {round: multiplayer.game.round, target})) return false;
  bodyGraph.reach();
  dirty = true;
  return true;
}
shoveTouch.onclick = shovePlayer;

// Keep desktop pointer-lock consent keyboard-accessible; touch uses the same
// explicit actions, and neither transport nor rendering infers consent.
const carryControls = document.createElement('div');
carryControls.id = 'carry-controls';
carryControls.hidden = true;
Object.assign(carryControls.style, {position: 'fixed', left: '50%', bottom: '25%', transform: 'translateX(-50%)',
  zIndex: '10', textAlign: 'center', background: 'rgba(0,0,0,.75)', padding: '.5rem'});
const carryLabel = document.createElement('div');
carryLabel.setAttribute('aria-live', 'polite');
carryControls.append(carryLabel);
const carryMain = document.createElement('button'), carryDecline = document.createElement('button');
for (const el of [carryMain, carryDecline]) { el.type = 'button'; carryControls.append(el); }
document.body.append(carryControls);
function carryTarget() {
  const game = multiplayer?.game;
  if (!active || paused || multiplayer?.mode !== 'chaos' || game?.phase !== 'round' || game.carryPartner ||
      !grounded || cover || coverMotion || ragdollActive() || wheel.open || repairPanel.open || $('panel').open ||
      networkStopped() || itemAction || sandbox?.heldInfo() || !Array.isArray(game.carryTargets)) return null;
  const feet = [camera.position.x, camera.position.y - eye, camera.position.z];
  let best = null, closest = Infinity;
  for (const candidate of multiplayer.players ?? []) {
    const pose = candidate.pose;
    if (!game.carryTargets.includes(candidate.id) || !pose) continue;
    const dx = pose[0] - feet[0], dz = pose[2] - feet[2], distance = Math.hypot(dx, dz);
    if (distance < .01 || distance > 1.55 || Math.abs(pose[1] - feet[1]) > .45 || distance >= closest ||
        (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) < .35 * distance || !shoveLineClear(feet, pose)) continue;
    best = candidate.id;
    closest = distance;
  }
  return best;
}
function carryCommand(action) {
  if (!active || paused || multiplayer?.mode !== 'chaos' || networkStopped()) return false;
  const request = carryChoice(multiplayer.game, action, action === 'offer' ? carryTarget() : null);
  return Boolean(request && multiplayer.command('carry', request));
}
function carryMainAction() {
  const game = multiplayer?.game;
  if (carryChoice(game, 'accept')) return 'accept';
  if (carryChoice(game, 'cancel')) return 'cancel';
  return 'offer';
}
carryMain.onclick = () => carryCommand(carryMainAction());
carryDecline.onclick = () => carryCommand('decline');
function updateCarryControls() {
  const game = multiplayer?.game;
  const action = carryMainAction();
  const visible = active && !paused && multiplayer?.mode === 'chaos' && !networkStopped() &&
    (action !== 'offer' || Boolean(carryTarget()));
  carryControls.hidden = !visible;
  if (!visible) return;
  const label = action === 'accept' ? say('Союзник предлагает перенести вас', 'An ally offers to carry you')
    : action === 'cancel' ? (game.carriedBy ? say('Вас несёт союзник', 'Ally is carrying you') : say('Вы несёте союзника', 'Carrying an ally')) : '';
  if (carryLabel.textContent !== label) carryLabel.textContent = label;
  const prefix = touch ? '' : action === 'accept' ? 'Y · ' : action === 'cancel' ? 'N · ' : `${keyHint('G', language)} · `;
  const mainText = prefix + (action === 'accept' ? say('Согласиться', 'Accept')
    : action === 'cancel' ? say('Прекратить перенос', 'End carry') : say('Предложить перенос', 'Offer carry'));
  if (carryMain.textContent !== mainText) carryMain.textContent = mainText;
  carryDecline.hidden = action !== 'accept';
  const declineText = (touch ? '' : 'N · ') + say('Отказаться', 'Decline');
  if (!carryDecline.hidden && carryDecline.textContent !== declineText) carryDecline.textContent = declineText;
}
function toggleFall() {
  if (!ragdollActive()) fallOver(.7);
  else if (sandbox.ragdollReady()) getUp();
}
function stagger(strength) {
  if (sandbox && fallOver(T.MathUtils.clamp(strength, .5, 1))) return;
  if (cover || staggerTime > 0 || flying) return;
  staggerTime = 1.2;
  staggerStrength = T.MathUtils.clamp(strength, .2, 1);
  playImpact(.55, 0);
  dirty = true;
}

export function capturePlaying() { return Boolean(captureView?.network); }

function beginNetworkCapture(data, hunter) {
  const monitor = multiplayer.students.monitorOf(hunter);
  if (!monitor) return;
  const spot = cover?.id === data.cover ? cover : coverIndex?.get(data.cover);
  const target = new T.Vector3().fromArray(data.target);
  target.y += eye;
  if (spot) {
    activateCover(spot);
    cover = spot;
    coverMotion = null;
    target.copy(spot.inside);
    camera.near = .025;
    camera.updateProjectionMatrix();
  }
  camera.position.copy(target);
  const shot = {progress: 0, gentle: prefs['reduced-capture'] || motionReduced(), spot};
  showCapture(monitor, shot);
  captureView.network = {target, position: new T.Vector3().fromArray(data.hunter), started: performance.now()};
}

function advanceNetworkCapture(time) {
  const {network, shot, monitor} = captureView;
  const p = (time - network.started) / (shot.gentle ? 500 : 860);
  if (p >= 1) {
    clearCover();
    multiplayer.confirmedCover = multiplayer.game?.myCover;
    captureView = null;
    dirty = true;
    return;
  }
  shot.progress = Math.max(0, p);
  const reach = T.MathUtils.smoothstep(shot.progress, shot.spot ? .20 : 0, .70);
  monitor.root.position.copy(network.position);
  monitor.capture(network.target, reach * (shot.gentle ? .44 : 1), Boolean(shot.spot));
  showCapture(monitor, shot);
}

function showCapture(monitor, shot) {
  if (!captureView) {
    keys.clear();
    resetTouch();
    velocity.set(0, 0);
    cancelItemAction();
    wheel.close();
    repairPanel.close();
    emitPrompt(null);
    player.root.visible = false;
    captureView = {monitor, shot};
    if (!shot.gentle && schoolAudioHorrorIntensity() > 0) playImpact(.32 * schoolAudioHorrorIntensity(), 0);
  }
  if (shot.spot && shot.spot.type !== 'desk') {
    setCoverDoor(shot.spot, T.MathUtils.smoothstep(shot.progress, .07, .34));
    if (shot.progress > .07 && !captureView.opened) {
      captureView.opened = true;
      playDoor();
    }
  }
  dirty = true;
}

let mapRenderRanges, schoolBatches;
const lightLabRequest = requestedLightLab(location.hostname, location.search);
let lightLab, lightLabActor, lightLabCamera;
const inLightLab = () => canUseLightLab(lightLabRequest,map?.geometry.sha256,potatoGlassSoloFree,multiplayer,prefs?.quality);
function renderSchoolView(view, exposure = 1, labCapture) {
  const probe = lightLab?.configure(view, inLightLab() ? labCapture?.mode ?? lightLabRequest : 'baseline', labCapture);
  const ranges = ((roomStream && streamRender) || prefs?.quality === 'potato') && !renderer.shadowMap.enabled ? mapRenderRanges : null;
  const glass = usePotatoGlass(prefs?.quality, potatoGlassSoloFree, multiplayer) ? potatoGlass : null;
  const views = renderer.shadowMap.enabled ? null : schoolViews;
  try {
    views?.begin(view, flying || view !== camera);
    ranges?.begin(view);
    glass?.begin();
    farDetails?.begin(view, prefs?.quality, renderer.domElement.clientHeight || 650);
    nightOutput.render(scene, view, exposure, multiplayer?.mode !== 'chaos');
  } finally {
    farDetails?.end();
    glass?.end();
    ranges?.end();
    views?.end();
  }
  return probe;
}

// Reproducible local captures rotate a second camera, never the real player or their controls.
if (lightLabRequest) window.nisLightLabShot = (name, mode, off = null) => {
  if (!active || !lightLab || !inLightLab() || !Object.hasOwn(lightLabViews,name) ||
    !lightLabModes.includes(mode) || ![null,0,1,2].includes(off)) return null;
  const {position,target,pupil,region} = lightLabViews[name];
  if (pupil && !studentModel) return null;
  lightLabCamera ??= new T.PerspectiveCamera();
  lightLabCamera.copy(camera,false);
  lightLabCamera.position.fromArray(position);
  lightLabCamera.lookAt(...target);
  if (pupil && !lightLabActor) {
    lightLabActor = createStudentActor(studentModel, {seed:0});
    lightLabActor.root.traverse(mesh => {
      if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    });
    scene.add(lightLabActor.root);
    lightLabActor.root.position.fromArray(pupil);
    lightLabActor.root.rotation.y = Math.PI;
  }
  if (lightLabActor) lightLabActor.root.visible = Boolean(pupil);
  const visible = player.root.visible, autoReset = renderer.info.autoReset;
  player.root.visible = false;
  renderer.info.autoReset = false;
  renderer.info.reset();
  try {
    const lighting = renderSchoolView(lightLabCamera, 1, {zone:region,mode,off});
    return {url:renderer.domElement.toDataURL('image/png'),calls:renderer.info.render.calls,
      triangles:renderer.info.render.triangles,buffer:[renderer.domElement.width,renderer.domElement.height],
      fov:lightLabCamera.fov,exposure:renderer.toneMappingExposure,position,target,quality:prefs.quality,
      effects:prefs.effects, map:map.geometry.sha256, lighting};
  } finally {
    if (lightLabActor) lightLabActor.root.visible = false;
    player.root.visible = visible;
    renderer.info.reset();
    renderer.info.autoReset = autoReset;
    lightLab.configure(camera, lightLabRequest);
    dirty = true;
  }
};

export function setOperatorsReplayFrame(frame) {
  if (multiplayer?.mode !== 'operators' || multiplayer.game?.phase !== 'final') return;
  if (frame) multiplayer.operatorsReplay ??= createOperatorsWorldReplay(scene, studentModel);
  if (!multiplayer.operatorsReplay) return;
  multiplayer.operatorsReplay.setFrame(frame);
  dirty = true;
}

function reviewingInClass() {
  return multiplayer?.game?.screeningSeat && multiplayer.game.phase === 'final' && multiplayer.operatorsReplay;
}
export function faceScreen() {
  if (!reviewingInClass()) return;
  multiplayer.operatorsReplay.faceScreen();
  dirty = true;
}

function renderFrame() {
  const replay = multiplayer?.operatorsReplay?.view(camera);
  if (replay || reviewingInClass()) {
    const wasVisible = player.root.visible;
    player.root.visible = false;
    try {
      const tape = multiplayer.operatorsReplay;
      if (!tape.project(renderer, replay ?? camera, multiplayer.doorKeys, map, multiplayer.game.screeningSeat,
        touch || prefs.quality === 'potato' || prefs.quality === 'low', renderSchoolView)) {
        tape.withDoors(multiplayer.doorKeys, () => renderSchoolView(replay ?? camera));
      }
      multiplayer.operatorsPlaybackFrames = (multiplayer.operatorsPlaybackFrames ?? 0) + 1;
    } finally { player.root.visible = wasVisible; }
    return;
  }
  const nameplates = multiplayer?.nameplates;
  if (perfRouteRun?.view) {
    const {view} = perfRouteRun;
    perfRouteCamera.copy(camera, false);
    perfRouteCamera.position.fromArray(view.position);
    perfRouteCamera.rotation.set(view.pitch, view.yaw, 0, 'YXZ');
    renderSchoolView(perfRouteCamera);
    return;
  }
  if (captureView) {
    nameplates?.hide();
    const {monitor, shot} = captureView;
    emoteCamera.copy(camera, false);
    monitor.withCaptureFraming(emoteCamera.position, () => {
      // Keep the player's gaze at contact. The existing close-range body
      // mask prevents clipping without turning the lens toward the actor.
      renderSchoolView(emoteCamera, shot.gentle ? 1 : darkSight.exposure(multiplayer?.mode !== 'chaos'));
    });
    return;
  }
  const dancer = solo?.dancer;
  if (!dancer) {
    const staggerView = cameraStagger(staggerTime, staggerStrength,
      {reducedMotion: motionReduced(), flying, monitorBob: monitorView?.bob, monitorRoll: monitorView?.roll});
    const stride = strideAllowed();
    const visualOffset = staggerView.y + (stride ? strideCamera.y : 0) + (monitorView && !flying ? lensHeight - eye : 0);
    const roll = staggerView.roll + (stride ? strideCamera.roll : 0);
    // Cancel a residual glide if the live space closes or the comfort setting changes.
    const easing = keepRecoveryCameraClear(camera.position, riseOffset, riseRay, riseEnd, hit,
      motionReduced() || flying || cover || coverMotion || ragdollActive());
    const swayX = Math.cos(yaw) * (monitorView?.sway ?? 0), swayZ = -Math.sin(yaw) * (monitorView?.sway ?? 0);
    camera.position.y += visualOffset;
    camera.position.x += swayX;
    camera.position.z += swayZ;
    camera.position.add(riseOffset);
    // The rendered gaze is the real one; only the walk adds a small roll.
    const baseRoll = camera.rotation.z;
    camera.rotation.z = baseRoll + roll;
    try {
      if (nameplates && prefs['player-nameplates'] === true && !paused && !easing
          && !cover && !coverMotion && !multiplayer.caught && !multiplayer.spectating
          && !monitorView && !ragdollActive()) {
        nameplates.render(camera, id => multiplayer.students.positionOf(id));
      } else nameplates?.hide();
      if (riseOffset.x !== 0 || riseOffset.z !== 0) {
        withFirstPersonRecoveryAnchor(player.root, riseOffset, () =>
          renderSchoolView(camera, darkSight.exposure(multiplayer?.mode !== 'chaos')));
      } else renderSchoolView(camera, darkSight.exposure(multiplayer?.mode !== 'chaos'));
      if (multiplayer?.phone && !paused && !document.hidden) {
        multiplayer.phone.render(renderer, camera, nightOutput.sceneColor, {
          quality: prefs?.quality, touch, slow: Number.isFinite(adaptiveCpuMs) && adaptiveCpuMs > 30,
        });
      }
    } finally {
      camera.rotation.z = baseRoll;
      camera.position.sub(riseOffset);
      camera.position.x -= swayX;
      camera.position.z -= swayZ;
      camera.position.y -= visualOffset;
      camera.updateMatrixWorld();
    }
    return;
  }
  nameplates?.hide();
  emoteCamera.copy(camera, false);
  emoteFocus.copy(dancer.position).y += 1.13;
  const cameraPitch = T.MathUtils.clamp(pitch, -.45, .35);
  const distance = 2.3;
  const horizontal = Math.cos(cameraPitch) * distance;
  emoteOffset.set(
    Math.sin(yaw) * horizontal + Math.cos(yaw) * .42,
    .50 - Math.sin(cameraPitch) * distance,
    Math.cos(yaw) * horizontal - Math.sin(yaw) * .42
  );
  const reach = emoteOffset.length();
  emoteOffset.divideScalar(reach);
  const nearest = hit(emoteFocus, emoteOffset, reach);
  emoteCamera.position.copy(emoteFocus).addScaledVector(emoteOffset, Math.max(.08, (nearest?.distance ?? reach) - .14));
  emoteCamera.lookAt(emoteFocus);
  renderSchoolView(emoteCamera);
}
const bodyRadius=0.30, paceEase=12;
// Jumping: vertical speed, ground contact and time in the air (respawn if we fall out of the model).
const gravity=9.8,jumpSpeed=3.85,up=new T.Vector3(0,1,0);
let vy=0,grounded=true,airTime=0;
// Public RC07 free flight keeps the same solid map as walking.
let flying=false;
function setFlying(on) {
  // Walking allows a toe to overlap the next riser before stepping up. Do not
  // switch to a full capsule while inside that riser or another solid object.
  if (on && rc07 && !flightMeshSweep.isClear(camera.position, eye)) {
    emitPrompt({kind:'blocked', key:'', action:say('Для полёта нужно свободное место', 'Move to a clear spot to fly')});
    return;
  }
  flying = on;
  vy = 0; airTime = 0; edgeGrace = 0; jumpBuffer = 0;
  if (rc07 || !on) grounded = false;
  $('flyBadge').hidden = !on;
  $('padDown').hidden = !on;
  $('padFly').classList.toggle('on', on);
  dirty = true;
}
function look(){dirty=true;camera.rotation.set(pitch,yaw,0,'YXZ');}
let presenceSeed;
function roomRandom() {
  if (presenceSeed === undefined) return Math.random;
  let seed = presenceSeed;
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
}
// Review hook, local machines only: place the camera at a fixed viewpoint for before/after captures.
if(/^(localhost|127\.0\.0\.1)$/.test(location.hostname)){
  window.nisAfterHours=()=>eveningScene?.state();
  window.nisEveryLamp=on=>{ lightEveryLamp(on); dirty = true; };
  if (streamQuery.get('presenceQA') === '1') {
    window.nisEveningCue=kind=>!!(active && !paused && !multiplayer && solo && !hunt && eveningScene?.review(kind));
  }
  window.nisScene=()=>({scene,renderer,camera,requestRender() { dirty = true; }});
  window.nisRemoteStudents=()=>multiplayer?.students?.review();
  window.nisFurniture=()=>sandbox?.reviewFurniture();
  window.nisGripContact=()=>sandbox?.gripContact();
  window.nisFurnitureAim=(from, to)=>{
    camera.position.fromArray(from);
    camera.lookAt(...to);
    const facing = new T.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    yaw = facing.y; pitch = facing.x;
    look();
    camera.updateMatrixWorld(true);
  };
  window.nisSchoolRoom=()=>multiplayer?.game;
  window.nisNetworkBody=()=>multiplayer?.players?.find(peer => peer.id === multiplayer.self)?.body;
  window.nisNetworkPose=()=>multiplayer?.players?.find(peer => peer.id === multiplayer.self)?.pose ?? null;
  window.nisHallMonitor=()=>hunt?.monitor;
  window.nisObserver=()=>solo?.observer;
  if (streamQuery.get('presenceQA') === '1') {
    const n = streamQuery.get('presenceSeed');
    if (/^\d{1,9}$/.test(n)) presenceSeed = Number(n);
    window.nisPresenceQA = kind => {
      if (!active || paused || document.hidden || multiplayer || hunt || !solo || !grounded ||
          cover || coverMotion || flying || ragdollActive() || perfRouteRun || wheel.open || itemAction) return false;
      camera.updateMatrixWorld();
      const started = solo.reviewCue(kind);
      if (started && kind !== 'seen') dirty = true;
      return started;
    };
  }
  window.nisMonitorView=()=>monitorView?.actor.root;
  window.nisBecomeMonitor=async(on=true, strike=false)=>{
    monitorTemplate ??= await prepareHallMonitor(); setMonitorView(on);
    if (strike && monitorView) monitorView.attackStarted=performance.now();
  };
  window.nisCapture=()=>captureView ? {
    progress: captureView.shot.progress, cover: captureView.shot.spot?.id, gentle: captureView.shot.gentle,
  } : null;
  window.nisCovers=()=>(coverIndex?.all() ?? []).map(({id, inside, entry, threshold, exit}) => ({id, inside, entry, threshold, exit}));
  window.nisShot=(id,turn=0)=>{
    const s=map.spawns.find(item=>item.id===id);if(!s)return null;
    camera.position.fromArray(s.position);yaw=Math.atan2(-s.direction[0],-s.direction[2])+turn;pitch=Math.asin(s.direction[1]);look();
    return renderer.info.render;
  };
}
const bodyGraph = createBodyGraph();
function setMonitorView(enabled) {
  if (enabled && !monitorView) {
    const actor = createHallMonitor(monitorTemplate, {firstPerson: true});
    scene.add(actor.root);
    monitorView = {actor, gait: createMonitorGait(monitorFloor), breathAt: performance.now() + 600, probeAt: 0,
      room: 9, air: 0, dx: 0, dz: 0, bob: 0, roll: 0, sway: 0, hunger: 0};
    player.root.visible = false;
    $('touch-crouch').hidden = true;
    resize();
  } else if (!enabled && monitorView) {
    scene.remove(monitorView.actor.root);
    monitorView.actor.dispose();
    monitorView = null;
    nightOutput.hunt(0);
    $('touch-crouch').hidden = !usesStamina();
    resize();
  }
}

const monitorFeet = new T.Vector3(), monitorAhead = new T.Vector3(), monitorLens = new T.Vector3();
const monitorRed = .7;
const monitorPose = {gaze: 0, breathing: 0, strike: 0};
function monitorFloor(x, y, z) {
  const floor = hit(monitorAhead.set(x, y + .9, z), down, 1.8);
  return floor ? floor.point.y : y;
}
function updateMonitorView(time, dt) {
  const view = monitorView, {actor, gait, attackStarted} = view, calm = motionReduced();
  const rushing = time < rushUntil, elapsed = time - (attackStarted ?? -Infinity), attacking = elapsed < 540;
  monitorFeet.copy(camera.position).y -= eye;
  const dx = view.dx, dz = view.dz;
  view.dx = view.dz = 0;
  // Palms stop short of a wall instead of passing through it.
  if (time >= view.probeAt) {
    view.probeAt = time + 90;
    monitorAhead.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    view.room = hit(monitorLens.copy(camera.position).setY(monitorFeet.y + .55), monitorAhead, 2.4)?.distance ?? 9;
  }
  if (grounded || !view.settled) gait.update(dt, monitorFeet, yaw, dx, dz, {rushing, room: view.room});
  view.settled = true;
  if (gait.landed && grounded && !flying) playGroundStep(T.MathUtils.clamp(gait.landed, .3, 1));
  view.air += dt * (rushing ? 2.9 : 1.75);
  monitorPose.breathing = calm ? 0 : Math.sin(view.air);
  monitorPose.gaze = pitch;
  monitorPose.strike = attacking ? Math.sin(Math.max(0, elapsed) / 540 * Math.PI) : 0;
  // The eyes hang low between the shoulders. Only the picture goes down
  // there; collisions, reach and what the room is told stay as they were.
  view.bob = calm ? 0 : gait.dip + .007 * monitorPose.breathing;
  view.roll = calm ? 0 : -gait.roll * (rushing ? .020 : .014);
  view.sway = calm ? 0 : gait.sway;
  monitorLens.set(camera.position.x + Math.cos(yaw) * view.sway, monitorFeet.y + lensHeight + view.bob, camera.position.z - Math.sin(yaw) * view.sway);
  actor.root.position.copy(monitorFeet);
  actor.root.rotation.y = yaw;
  actor.root.updateMatrixWorld(true);
  actor.crawl(gait, monitorLens, monitorPose);
  view.hunger = T.MathUtils.damp(view.hunger, rushing || attacking ? 1 : 0, 5, dt);
  nightOutput.hunt(monitorRed, view.hunger, monitorPose.breathing);
  dirty = true;
  if (!paused && multiplayer?.game?.phase === 'round' && time >= view.breathAt) {
    playMonitorBreath(rushing ? 1 : .7);
    view.breathAt = time + (rushing ? 2150 : 3400);
  }
}

function syncPlayer(dt = 0){
  player.root.visible = !monitorView && !captureView && !flying && !cover && !solo?.dancer && !ragdollActive();
  player.root.position.copy(camera.position);
  player.root.position.y -= eye;
  player.root.rotation.y = yaw;
  if (player.setFurnitureGrip?.(gripFurniture() ? sandbox?.gripContact?.() ?? null : null, dt)) dirty = true;
}
function spawn(){
  strideCamera.reset();
  endFurnitureGrip();
  if (ragdollActive()) sandbox.endRagdoll();
  riseOffset.set(0, 0, 0);
  solo?.cancelEmote();
  solo?.resetCorridor();
  solo?.noteActivity();
  eye = standingEye;
  edgeGrace = recoveryDelay = 0;
  velocity.set(0, 0);
  jumpBuffer = 0;
  localFootsteps.reset();
  clearCover();
  staggerTime = 0;
  staggerStrength = 0;
  emitPrompt(null);
  const v=selected;camera.position.fromArray(v.position);
  const floor=hit(camera.position,down,2.5);if(floor)camera.position.y=floor.point.y+eye;
  const [x,y,z]=v.direction;yaw=Math.atan2(-x,-z);pitch=Math.asin(y);vy=0;grounded=true;airTime=0;if(flying)setFlying(false);look();
  player.reset();bodyGraph.reset();syncPlayer();
}
// Give each game clean doors and restore the separate walkthrough on exit.
function closeRoundDoors() {
  savedDoors = {angles: new Map(), swings: new Map(doorSwings.moving)};
  doorSwings.moving.clear();
  for (const hinge of new Set(doors.values())) {
    savedDoors.angles.set(hinge, hinge.rotation.y);
    hinge.rotation.y = hinge.userData.defaultAngle ?? 0;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
}
// The room turns everybody the same way, and for the Hall Monitor's corner that
// is a wall. Nose to a wall, start facing the longest view instead.
function openHeading(heading) {
  const reach = angle => hit(camera.position, new T.Vector3(-Math.sin(angle), 0, -Math.cos(angle)), 16)?.distance ?? 16;
  if (reach(heading) > 3.5) return heading;
  let best = heading, far = 0;
  for (let i = 0; i < 24; i++) {
    const angle = heading + i * Math.PI / 12, free = reach(angle);
    if (free > far + .2) { far = free; best = angle; }
  }
  return Math.atan2(Math.sin(best), Math.cos(best));
}
function resetToNetworkSpawn(pose, fresh = false) {
  spawn();
  camera.position.fromArray(pose).y += eye;
  yaw = fresh ? openHeading(pose[3]) : pose[3];
  pitch = 0;
  look();
  syncPlayer();
}

function resetSchoolLobby() {
  multiplayer.coverEffects?.clear();
  multiplayer.schoolLobby = false;
  if (ragdollActive()) sandbox.endRagdoll();
  // The networked sandbox survives the lobby: the same props carry into the round.
  stopLocalMode(true);
  closeRoundDoors();
  keys.clear();
  resetTouch();
  keyboardUseHeld = useHeld = false;
  stamina = 100;
  exhausted = false;
  $('stamina').value = stamina;
  carryControls.hidden = true;
  for (const id of ['touch-shove', 'item-select', 'item-use', 'held-prop', 'throw-meter', 'touch-emote', 'emote-controls']) $(id).hidden = true;
}


// Both pause and in-game menus own a view of the same three optional drills.
// Expose only controllers present for this mode and the current school map.
function practiceRack(menu) {
  let rack = menu.querySelector('.practice-rack');
  if (!rack) {
    rack = document.createElement('section');
    rack.className = 'practice-rack';
    const title = document.createElement('h3');
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    rack.append(title, note);
    menu.append(rack);
  }
  return rack;
}
function practiceLabel(action, label, guide, running) {
  const heading = action.parentElement.querySelector('h3');
  const title = say('Испытания', 'Challenges');
  if (heading.textContent !== title) heading.textContent = title;
  action.classList.toggle('in-progress', running);
  if (action.firstElementChild.textContent !== label) action.firstElementChild.textContent = label;
  if (action.lastElementChild.textContent !== guide) action.lastElementChild.textContent = guide;
}

function activityControls(id, current, render, after) {
  const output = document.createElement('output');
  output.id = id + '-challenge-status';
  output.className = 'chip';
  output.hidden = true;
  output.setAttribute('aria-live', 'off');
  after.after(output);
  const menus = [$('game-actions'), document.querySelector('.pause-menu')].filter(Boolean).map(menu => {
    const action = document.createElement('button');
    const cancel = document.createElement('button');
    action.type = cancel.type = 'button';
    action.className = cancel.className = 'ghost';
    action.dataset.activity = id;
    cancel.dataset.activity = 'cancel-' + id;
    action.hidden = cancel.hidden = true;
    const rack = practiceRack(menu);
    const notice = rack.querySelector('p');
    action.append(document.createElement('span'), document.createElement('small'));
    rack.append(action, cancel);
    function activate(method) {
      const challenge = current();
      if (!active || !challenge) return;
      notice.textContent = '';
      if (method === 'start') {
        if (cover || coverMotion || ragdollActive()) {
          notice.textContent = cover || coverMotion ? say('Сначала выйди из укрытия.', 'Leave cover first.')
            : say('Сначала встань на ноги.', 'Get back on your feet first.');
          return;
        }
        const item = id === 'bottle' ? 'bottle' : id === 'tennis-volley' ? 'tennis' : null;
        if (item && !sandbox?.equip(item)) {
          notice.textContent = say('Дождись конца броска и повтори.', 'Finish your throw, then try again.');
          return;
        }
        solo?.cancelEmote();
        // Keep one goal and its own clock visible. Old physical throws
        // finish normally, but cannot count towards a new series.
        for (const [other, refresh] of [[tennisVolley, showTennisVolley], [hoopChallenge, showHoopChallenge],
          [bottleChallenge, showBottleChallenge]]) {
          if (other && other !== challenge) { other.cancel(); refresh(); }
        }
      }
      if (method === 'start' && id === 'hoop') challenge.prepare();
      else challenge[method]();
      render();
      if (method === 'start') gameGuide?.observe('activities');
      if ($('panel').open) $('panel').close();
      resume(false);
    }
    action.onclick = () => activate('start');
    cancel.onclick = () => activate('cancel');
    return {action, cancel};
  });
  return {output, menus};
}
const {output: hoopChallengeOutput, menus: hoopChallengeMenus} =
  activityControls('hoop', () => hoopChallenge, showHoopChallenge, $('basket-score'));
const {output: bottleChallengeOutput, menus: bottleChallengeMenus} =
  activityControls('bottle', () => bottleChallenge, showBottleChallenge, hoopChallengeOutput);
const {output: tennisVolleyOutput, menus: tennisVolleyMenus} =
  activityControls('tennis-volley', () => tennisVolley, showTennisVolley, bottleChallengeOutput);
function showTennisVolley() {
  const status = tennisVolley?.state();
  const running = status?.phase === 'running';
  for (const {action, cancel} of tennisVolleyMenus) {
    action.hidden = !status;
    cancel.hidden = !running;
    practiceLabel(action, running ? say('Теннис: начать заново', 'Wall tennis: restart')
      : say('Теннис о стену · 3 ловли', 'Wall tennis · 3 catches'),
      say('В двух шагах от стены. Лови мяч до касания пола.', 'Stand two steps from a wall. Catch it before it bounces.'), running);
    cancel.textContent = say('Отменить серию тенниса', 'Cancel tennis drill');
  }
  tennisVolleyOutput.hidden = !status || status.phase === 'idle';
  if (tennisVolleyOutput.hidden) { tennisVolleyOutput.textContent = ''; return; }
  const {finishMs, bestMs} = tennisVolley.record();
  const seconds = ms => (ms / 1000).toLocaleString(language === 'en' ? 'en' : 'ru', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }) + say(' с', 's');
  tennisVolleyOutput.textContent = say('Поймано до пола: ', 'Caught before the bounce: ') +
    status.catches + '/' + tennisVolleyGoal + (running ? '' : say(' · цель выполнена', ' · goal reached')) +
    (finishMs === null ? '' : ' · ' + seconds(finishMs)) +
    (bestMs === null ? '' : say(' · рекорд ', ' · best ') + seconds(bestMs));
}
function showBottleChallenge(result) {
  const status = bottleChallenge?.state();
  const running = status?.phase === 'running';
  for (const {action, cancel} of bottleChallengeMenus) {
    action.hidden = !status;
    cancel.hidden = !running;
    practiceLabel(action, running ? say('Подбросы бутылки: заново', 'Bottle flips: restart')
      : say(`Подбросы бутылки: ${bottlePracticeGoal} из ${bottlePracticeLimit}`, `Bottle flips: ${bottlePracticeGoal} of ${bottlePracticeLimit}`),
      say('Найди ровный пол. Отпусти на отметке шкалы.', 'Find level ground. Release in the marked zone.'), running);
    cancel.textContent = say('Отменить подбросы', 'Cancel bottle challenge');
  }
  bottleChallengeOutput.hidden = !status || status.phase === 'idle';
  if (bottleChallengeOutput.hidden) { bottleChallengeOutput.textContent = ''; return; }
  const remaining = bottlePracticeLimit - status.used;
  const tail = running ? (status.inFlight ? say(' · в полёте', ' · airborne')
    : say(' · попыток осталось: ', ' · tries left: ') + remaining)
    : status.phase === 'completed' ? say(' · цель выполнена', ' · goal reached')
      : say(' · попытки закончились', ' · out of tries');
  bottleChallengeOutput.textContent = (running && !status.inFlight && status.used ? (result === 'landed'
    ? say('Устояла · ', 'Upright · ') : say('Не устояла · ', 'Miss · ')) : '') + say('Подбросы бутылки: ', 'Bottle flips: ') + status.landed + '/' + bottlePracticeGoal + tail;
}
function syncTennisClock() {
  tennisVolley?.setActive(active && !paused && !document.hidden && !perfRouteRun);
}
function syncActivityClocks() {
  syncTennisClock();
  if (hoopChallenge?.setActive(!paused && !document.hidden)) showHoopChallenge();
}
function showHoopChallenge() {
  const status = hoopChallenge?.state();
  const running = status?.phase === 'running';
  const ready = status?.phase === 'ready';
  for (const {action, cancel} of hoopChallengeMenus) {
    action.hidden = !status;
    cancel.hidden = !running && !ready;
    practiceLabel(action, running || ready ? say('Баскетбол: начать заново', 'Hoop challenge: restart')
      : say(`Баскетбол: ${hoopChallengeTarget} за ${hoopChallengeSeconds} с`, `Hoop challenge: ${hoopChallengeTarget} in ${hoopChallengeSeconds}s`),
      say('В спортзале. Время пойдёт с первого броска.', 'In the gym. The clock starts on your first shot.'), running || ready);
    cancel.textContent = say('Завершить попытку', 'End attempt');
  }
  hoopChallengeOutput.hidden = !status || status.phase === 'idle';
  if (hoopChallengeOutput.hidden) { hoopChallengeOutput.textContent = ''; return; }
  const time = value => (value / 1000).toLocaleString(language === 'en' ? 'en' : 'ru', {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  }) + say(' с', 's');
  const leader = say('Три попадания: ', 'Three baskets: ');
  if (ready) {
    hoopChallengeOutput.textContent = say('60 с с первого броска · три попадания','Three baskets · 60s from first shot');
  } else if (running) {
    hoopChallengeOutput.textContent = leader + status.hits + '/' + hoopChallengeTarget + ' · ' +
      status.remainingSeconds + say(' с', 's');
  } else if (status.phase === 'completed') {
    hoopChallengeOutput.textContent = leader + time(status.elapsedMs) + ' · ' + say('рекорд ', 'best ') + time(status.bestMs);
  } else {
    hoopChallengeOutput.textContent = leader + status.hits + '/' + hoopChallengeTarget + ' · ' + say('время вышло', 'time is up');
  }
}

function stopLocalMode(keepPhysics = false) {
  equipSession = null;
  eveningScene?.reset();
  acousticZone.clear();
  acousticHint = undefined;
  nextAcousticCheck = 0;
  huntOutcome = '';
  huntAudio.stop();
  if (huntLights.reset()) setCorridorLampLoss(0);
  if (hoopChallenge || tennisVolley) document.removeEventListener('visibilitychange', syncActivityClocks);
  hoopChallenge = bottleChallenge = tennisVolley = null;
  showTennisVolley();
  showHoopChallenge();
  showBottleChallenge();
  captureView = null;
  wheel.close();
  cancelItemAction();
  clearCover();
  releaseCoverSpots(activeCovers, physicsDoors);
  activeCovers.clear();
  if (!keepPhysics) {
    physicsDoors = null;
    sandbox?.dispose();
    sandbox = null;
    coverIndex = null;
  }
  staggerTime = 0;
  emitPrompt(null);
  $('repair-panel').close();
  lid = null;
  listenHold = 0;
  hunt?.dispose();
  hunt = null;
  solo?.dispose();
  solo = null;
  if (!savedDoors) return;
  for (const [hinge, angle] of savedDoors.angles) {
    hinge.rotation.y = angle;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
  doorSwings.moving = savedDoors.swings;
  savedDoors = null;
}
const corridorSide = new T.Vector3(), corridorSight = new T.Vector3();
function clearCorridorSegment(point, fixture) {
  // The trail predates the cue. A door may have closed since it was recorded.
  corridorSight.set(fixture.x - point.x, 0, fixture.z - point.z);
  const distance = corridorSight.length();
  return distance > 0 && !hit(point, corridorSight.divideScalar(distance), distance);
}
function walledCorridor(point, forward) {
  corridorSide.set(-forward.z, 0, forward.x);
  const left = hit(point, corridorSide, 3.3);
  const right = hit(point, corridorSide.negate(), 3.3);
  if (!left || !right || left.distance < .27 || right.distance < .27 || left.distance + right.distance < 1.5) return false;
  return /^wall/.test(left.object.material?.name ?? '') && /^wall/.test(right.object.material?.name ?? '');
}
const localProgressPreview = new URLSearchParams(location.search).get('localProgress') === '1';
let localProgress = null, newestLocalAward = null;

function publishLocalProgress() {
  // Read-only adapter. No listener accepts an award from the page or a network peer.
  window.dispatchEvent(new CustomEvent('nis:localProgress', {detail: localProgress?.snapshot() ?? null}));
}

function noteLocalAchievement(event, evidence) {
  if (!localProgress || !solo || multiplayer || !active || paused || document.hidden || perfRouteRun) return false;
  const earned = event === 'binPrecision'
    ? localProgress.observeBinPrecision(evidence) : localProgress.observe(event, evidence);
  if (!earned) return false;
  newestLocalAward = earned;
  publishLocalProgress();
  return true;
}

export function enter(spawnId = map.defaultSpawnId, options = {}) {
  perfDiagnostics?.stage('enter');
  potatoGlassSoloFree = options.mode === 'solo';
  classroomLight?.reset();
  stopLocalMode();
  stopMultiplayer();
  language = options.language || prefs?.language || 'ru';
  selected = map.spawns.find(spawn => spawn.id === spawnId);
  if (!selected) throw new Error('Unknown spawn ID: ' + spawnId);
  standingEye = rc07 && options.mode === 'solo' ? freeEye : ruleEye;
  resize();
  if (options.mode === 'solo' || options.mode === 'hunt' || options.lan) closeRoundDoors();
  if (options.mode === 'solo' || options.networkMode === 'free' || options.schoolLobby) {
    if (!options.schoolLobby) {
      try { planeRecord = Number(localStorage.getItem('nis-plane-record')) || 0; } catch {}
    }
    const directed = directorMode(options);
    const corridorCue = directed ? createCorridorLightCue(position => {
      const ceiling = hit(position, up, 2.1);
      if (ceiling?.distance > .55 && corridorFixtureMaterial(ceiling.object?.material?.name ?? '')) return ceiling.point;
    }, corridorFade, walledCorridor, clearCorridorSegment, setCorridorLampLoss, point => playLampStarter(schoolSoundAt(point, 9))) : null;
    const random = roomRandom();
    solo = createSoloSession({
      scene, hit, studentModel, unknownStudentModel, observer: directed, directed, corridorCue,
      awaitWitness: Boolean(quickStart),
      directorRandom: random, opening: directed ? 90 + 90 * random() : 0,
      roomTone: directed ? createRoomToneBeat({random}) : null,
      hearBuilding: () => Boolean(schoolAudioOutput('ambience')),
      confirmDraw: directed,
      available: () => !eveningScene?.busy && hoopChallenge?.state().phase !== 'running' && bottleChallenge?.state().phase !== 'running' &&
        tennisVolley?.state().phase !== 'running' && !renderer.getContext().isContextLost(),
      intensity: () => {
        if (!directed || prefs['free-atmosphere'] === 'off' || !schoolAudioHorrorIntensity()) return 0;
        return motionReduced() || prefs['free-atmosphere'] === 'quiet' ? .42 : 1;
      },
      onStatus: options.schoolLobby ? undefined : status => {
        if ((status.bestDistance ?? 0) > planeRecord) {
          planeRecord = status.bestDistance;
          try { localStorage.setItem('nis-plane-record', String(planeRecord)); } catch {}
        }
        options.onStatus?.({...status, bestDistance: Math.max(planeRecord, status.bestDistance ?? 0), record: planeRecord});
      },
    });
  }
  stamina = 100;
  exhausted = false;
  $('stamina').value = stamina;
  spawn();
  const basketScore = $('basket-score');
  const hadLocalProgress = localProgress !== null;
  localProgress = localProgressPreview && options.mode === 'solo' ? createLocalAchievements() : null;
  newestLocalAward = null;
  if (localProgress || hadLocalProgress) publishLocalProgress();
  const binPrecision = options.mode === 'solo' && binPrecisionEnabled(location.search)
    ? createBinPrecisionRecord(map.version) : null;
  const basketRecord = options.mode === 'solo' ? createBasketRecord() : null;
  let baskets = 0, binShots = 0, binRecord = 0;
  const ballRecords = options.mode === 'solo' ? createBallActivityRecords() : null;
  let tennisStreak = 0, tennisPhase = 'idle';
  let bottleScore = null;
  try { binRecord = Number(localStorage.getItem('nis-bin-record')) || 0; } catch {}
  const showScore = () => {
    const parts = [], localSnapshot = localProgress?.snapshot();
    if (basketRecord?.best) parts.push(say('Баскетбол: ', 'Basketball: ') + baskets +
      ' (' + say('рекорд', 'best') + ' ' + basketRecord.best + ')');
    if (binShots) parts.push((language === 'en' ? 'Bin: ' : 'Корзина: ') + binShots + (binRecord > binShots ? (language === 'en' ? ' (best ' : ' (рекорд ') + binRecord + ')' : ''));
    if (binPrecision && sandbox?.hasBin) {
      const {last, best} = binPrecision.state();
      const format = cm => (cm / 100).toLocaleString(language === 'en' ? 'en' : 'ru', {maximumFractionDigits:2}) + say(' м', ' m');
      const next = nextBinPrecisionTarget(localSnapshot);
      parts.push(say('Точный бросок: бумага в корзину', 'Precision toss: paper into the bin') +
        (last ? ' · ' + format(last) : '') + (best ? say(' · рекорд ', ' · best ') + format(best) : '') +
        (next !== null ? say(' · цель ', ' · target ') + format(100 * next) :
          localSnapshot ? say(' · обе цели выполнены', ' · both targets reached') : ''));
    }
    if (tennisPhase !== 'idle') {
      const score = say('Теннис о стену', 'Wall tennis') + ': ' + tennisStreak + ' (' + say('рекорд', 'best') + ' ' + (ballRecords?.tennis.best ?? 0) + ')';
      const hint = tennisPhase === 'ready' ? say('Брось мяч в стену', 'Throw the ball at a wall')
        : tennisPhase === 'returned' ? say('Лови!', 'Catch!')
        : tennisPhase === 'miss' ? say('Подбери мяч или выбери его снова', 'Pick up or reselect the ball') : '';
      parts.push(hint ? score + ' · ' + hint : score);
    }
    if (bottleScore && bottleChallenge?.state().phase !== 'running') {
      const score = say('Переворот бутылки', 'Bottle flip') + ': ' + bottleScore.streak +
        ' (' + say('рекорд', 'best') + ' ' + (ballRecords?.bottle.best ?? 0) + ')';
      const hint = bottleScore.outcome === 'landed' ? say('Устойчиво приземлилась', 'Landed upright')
        : bottleScore.outcome === 'missed' ? say('Серия сброшена', 'Streak reset')
        : say('В полёте', 'In flight');
      parts.push(score + ' · ' + hint);
    }
    if (localSnapshot) {
      const {level, xp, featuredTitle} = localSnapshot;
      const title = featuredTitle ? ' · ' + say(featuredTitle.ru, featuredTitle.en) : '';
      const award = newestLocalAward ? ' · ' + say(newestLocalAward.ru, newestLocalAward.en) : '';
      parts.push(say('На этом устройстве: уровень ', 'On this device: level ') + level + ' · ' + xp + ' XP' + title + award);
    }
    basketScore.textContent = parts.join(' · ');
  };
  basketScore.hidden = options.mode !== 'solo';
  showScore();
  // Network rounds share the same Rapier sandbox; ownership and remote poses come from the room.
  const networkPhysics = options.mode === 'multiplayer' && Boolean(options.networkMode) && options.networkMode !== 'free';
  equipSession = null;
  // Each yield is a point where a session already in play may draw a frame.
  function* equip() {
    if (options.mode === 'solo' || options.mode === 'hunt' || options.schoolLobby || networkPhysics) {
      prepareSchoolCovers(rc07 && (options.mode === 'solo' || options.mode === 'hunt'));
      yield;
    }
    if (options.mode === 'solo') {
      tennisVolley = createTennisVolley({
        playing: false,
        onFinish: evidence => { if (noteLocalAchievement('tennisVolley', evidence)) showScore(); },
      });
      document.addEventListener('visibilitychange', syncActivityClocks);
      showTennisVolley();
    }
    if (options.mode === 'solo' || options.mode === 'hunt' || networkPhysics) {
      sandbox = schoolPhysics.createSchoolPhysics({
        scene, meshes, doors: physicsDoors, camera, hit, activities: options.mode === 'solo', mapVersion: map.version,
        bottleBest: ballRecords?.bottle.best ?? 0,
        onBottleFlip: score => {
          bottleScore = score;
          if (score.outcome === 'landed') ballRecords?.bottle.note(score.streak);
          if (bottleChallenge?.observe(score.outcome)) showBottleChallenge(score.outcome);
          showScore();
        },
        onBasket: score => {
          baskets = score;
          basketRecord?.note(score);
          if (!document.hidden && hoopChallenge?.score()) showHoopChallenge();
          showScore();
        },
        onBin: score => {
          binShots = score;
          try {
            if (score > binRecord) { binRecord = score; localStorage.setItem('nis-bin-record', String(score)); }
          } catch {}
          showScore();
        },
        onBinPrecision: binPrecision ? meters => {
          if (!active || paused || document.hidden || perfRouteRun || !binPrecision.note(meters)) return;
          noteLocalAchievement('binPrecision', meters);
          showScore();
        } : undefined,
        onTennisVolley: tennisVolley ? event => {
          if (observeTennisCatch(tennisVolley, event, playTennisCatch)) showTennisVolley();
        } : undefined,
        onTennis: ({streak, phase}) => {
          tennisStreak = streak;
          tennisPhase = phase;
          if (phase === 'returned') ballRecords?.tennis.note(streak);
          showScore();
        },
        onImpact: (strength, pan, profile, point, sound, thrown) => {
          if (camera.position.distanceToSquared(point) < 15 ** 2) solo?.noteActivity();
          const source = schoolSoundAt(point);
          if (source) playImpact(strength, pan, profile, source, sound);
          if (hunt) {
            impactPoint.copy(point);
            if (thrown) hunt.thrownImpact(impactPoint, strength);
            else hunt.noise(impactPoint, 2 + strength * 7);
          }
        },
        onRagdollContact: strength => {
          if (active && !paused && !document.hidden && !captureView && !hunt?.capturing && !perfRouteRun)
            playImpact(.38 * strength, 0, [105, 960], undefined, 'body');
        },
        onThrow: ({pan}) => {
          if (hoopChallenge?.state().phase === 'ready' && sandbox.heldInfo()?.name === 'ball') {
            hoopChallenge.start();
            showHoopChallenge();
          }
          solo?.noteActivity();
          playThrow(pan);
        },
        onHit: strength => stagger(strength),
        onPlane: (distance, completed) => {
          solo?.recordPhysicalPlane(distance);
          if (completed && noteLocalAchievement('plane', distance)) showScore();
        },
      });
      yield;
    }
    if (binPrecision && sandbox?.hasBin) showScore();
    if (options.mode === 'solo' && sandbox) {
      bottleChallenge = createBottleChallenge();
      showBottleChallenge();
    }
    if (options.mode === 'solo' && sandbox?.hasHoop) {
      hoopChallenge = createHoopChallenge();
      document.addEventListener('visibilitychange', syncActivityClocks);
      showHoopChallenge();
    }
    if ((sandbox || options.schoolLobby) && new URLSearchParams(location.search).has('debug')) {
      // Gated diagnostic for the Playwright smoke test, never a player-facing control.
      window.__nisDebug = () => ({cover: coverIndex?.candidates ?? 0, activeCovers: activeCovers.size, coverId: cover?.id, ...sandbox?.stats(), hidden: Boolean(cover && !coverMotion), staggered: staggerTime > 0, bodyClip: player.clip, bodyVisible: player.root.visible, canStand: sandbox?.ragdollReady() ?? false, operatorsPlaybackFrames: multiplayer?.operatorsPlaybackFrames ?? 0, operatorsProjectedFrames: multiplayer?.operatorsReplay?.projectedFrames ?? 0, operatorPhone: multiplayer?.phone?.debug()});
    }
  }
  // A fast start walks first; furniture, items and covers come with the complete school.
  if (quickStart) equipSession = equip;
  else [...equip()];
  $('item-select').hidden = !sandbox || networkPhysics;
  $('item-use').hidden = true;
  $('item-select').textContent = say('Предметы', 'Items');
  $('throw-meter').setAttribute('aria-label', say('Сила броска', 'Throw power'));
  $('held-prop').hidden = true;
  $('throw-meter').hidden = true;
  $('throw-meter').value = 0;
  emitPrompt(null);
  if (options.mode === 'multiplayer') {
    let arena;
    if (options.networkMode && options.networkMode !== 'free') {
      if (options.zoneRevision) {
        if (zonedArena?.revision !== options.zoneRevision) throw Error('Missing LAN zone profile');
        arena = zonedArena.arena;
      } else {
        huntArena ??= prepareArena(rc07);
        arena = huntArena;
      }
    }
    startMultiplayer(options, arena);
  }
  if (options.mode === 'hunt') {
    try {
      huntArena ??= prepareArena();
      // A player's first solo round gets three extra seconds of head start.
      let firstRound = false;
      try {
        firstRound = !localStorage.getItem('nis-hunt-played');
        localStorage.setItem('nis-hunt-played', '1');
      } catch {}
      huntStationSeed = huntStationSeed === null ? Math.floor(Math.random() * 100) : (huntStationSeed + 1) % 100;
      const night = huntNights[options.night] ?? huntNights[0];
      if (!schoolPanelSites.has(night)) schoolPanelSites.set(night,
        openPanelSites(map.version === v108RoomMap ? panelSitesV108 : panelSites, map, huntArena, night.grid) ?? findSchoolPanelSites(huntArena, createArenaRaycast(meshes), makeFlightMeshSweep(meshes, bodyRadius), night.grid));
      const layout = pickSchoolPanels(schoolPanelSites.get(night), huntStationSeed, night.panels);
      const monitor = createHallMonitor(monitorTemplate);
      hunt = createHuntSession({
        scene, arena: huntArena, layout, hit, monitor, night,
        nearbyCovers: (point, radius) => (coverIndex?.near(point, radius) ?? [])
          .filter(spot => !spot.prop || sandbox?.coverAvailable(spot.prop)),
        onStatus: state => {
          huntOutcome = state.result;
          options.onStatus?.(state);
        },
        onCapture: shot => showCapture(monitor, shot),
        reducedCapture: () => prefs['reduced-capture'] || motionReduced(),
        openDoor: openHuntDoor, inspectRouteDoors: Boolean(rc07),
        onStep: playBotStep,
        onSpark: playPanelSpark,
        headStart: huntRules.prepSeconds + (firstRound ? huntRules.firstRoundBonus : 0),
      });
    } catch (error) {
      stopLocalMode();
      throw error;
    }
  }
  $('padFly').hidden = !canFly();
  if (multiplayer && !multiplayer.arena && options.guest) {
    for (let step = 0; step < 7; step++) move(0.2 * Math.cos(yaw), -0.2 * Math.sin(yaw));
    syncPlayer();
  }
  perfDiagnostics?.beginInitialRender(renderer);
  renderSchoolView(camera);
  perfDiagnostics?.endInitialRender(renderer);
  dirty = false;
  active = true;
  paused = false;
  mouseDenied = typeof renderer.domElement.requestPointerLock !== 'function';
  hoverLook = null;
  syncMouseCapture();
  syncActivityClocks();
  $('pad').hidden = !touch;
  $('touch-crouch').hidden = !usesStamina() || Boolean(monitorView);
  $('hunt-use').hidden = true;
  $('hunt-ability').hidden = true;
  $('use-door').hidden = true;
  touchCrouch = false;
  $('touch-crouch').setAttribute('aria-pressed', 'false');
  updateAudio();
  prev = performance.now();
  if (perfDiagnostics) {
    perfDiagnostics.ready(options.networkMode ?? options.mode ?? 'walk');
    preparePerfRoute(options.mode);
  }
  if (!rc07) renderer.setAnimationLoop(frame);
  return selected.name;
}
export async function firstSoloFrame() {
  await afterPaint();
  if (!active) return;
  // enter() already submitted the actual view. Do not replay a second,
  // identical school/transmission pass if the view has not changed.
  const viewport = $('viewport');
  renderer.getSize(viewportSize);
  if (viewport.clientWidth > 0 && viewport.clientHeight > 0 &&
      (viewport.clientWidth !== viewportSize.x || viewport.clientHeight !== viewportSize.y)) resize();
  if (dirty) { renderFrame(); dirty = false; }
  if (renderer.getContext().isContextLost()) throw Error('WebGL context lost');
  await afterPaint();
  if (active) {
    renderer.setAnimationLoop(frame);
    roomStream?.start();
    quickStart?.begin();
    learnViews();
    if (foyer?.walking) foyer.label.hidden = false;
    if (roundPictures) {
      const late = roundPictures, turns = takeTurns();
      roundPictures = null;
      // First what the player will meet round the corner, then sharper pictures.
      warmSchool({model:late.model, batches:schoolBatches}, turns).then(() => finishBoundsTrees(meshes, turns.share, () => active))
        .then(() => { performance.mark('nis-round:whole'); return sharpenSchool(late, turns.rest); }).then(() => performance.mark('nis-round:refined'))
        .catch(error => console.warn('Keeping the small pictures', error));
    }
  }
}
export function leave() {
  if (streamLoad) { streamLoad.abort(); pending = null; }
  roomStream?.stop();
  if (localProgress) {
    localProgress = null;
    newestLocalAward = null;
    publishLocalProgress();
  }
  potatoGlassSoloFree = false;
  stopPerfRoute('interrupted');
  perfDiagnostics?.setupRoute(null, false);
  active = false;
  resetMouseRequest();
  hoverLook = null;
  syncMouseCapture();
  emitPrompt(null);
  updateAudio();
  stopLocalMode();
  stopMultiplayer();
  $('padFly').hidden = false;
  keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  renderer?.setAnimationLoop(null);
  $('pad').hidden = true;
  resetTouch();
  setFlying(false);
}
export function pause() {
  carryControls.hidden = true;
  if (!active || hunt?.finished || paused) return;
  stopPerfRoute('interrupted');
  paused = true;
  roomStream?.suspend();
  hoverLook = null;
  syncActivityClocks();
  solo?.resetCorridor();
  solo?.noteActivity();
  dirty = true;
  multiplayer?.nameplates?.hide();
  updateAudio();
  keys.clear();
  velocity.set(0, 0);
  jumpBuffer = 0;
  resetTouch();
  wheel.close();
  cancelItemAction();
  keyboardUseHeld = useHeld = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('resume').textContent = (usesStamina() || multiplayer) ? (language === 'en' ? 'Resume game' : 'Продолжить игру') : 'Продолжить прогулку';
  $('resume').hidden = false;
  $('pause-actions').hidden = ['game-invite', 'emote-controls', 'reset', 'snap'].every(id => $(id).hidden);
  for (const note of document.querySelectorAll('.practice-rack p')) note.textContent = '';
  // A real modal keeps pad, room and replay controls out of the tab order.
  // Releasing pointer lock fires another pause; don't open/focus twice.
  const sheet = $('pause-view');
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
export function resume(capture = true) {
  if (hunt?.finished) {
    // A capture can complete in the background of the pause sheet.
    $('resume').hidden = true;
    $('pause-view').close();
    document.querySelector('.hud-results.is-on button:not([hidden]):enabled')?.focus({preventScroll:true});
    return;
  }
  paused = false;
  syncActivityClocks();
  dirty = true;
  if (prefs['school-audio']) unlockSchoolAudio();
  updateAudio();
  $('resume').hidden = true;
  $('pause-view').close();
  if (capture) lock();
}
export function elevation() { return camera.position.y; }
$('reset').onclick = () => {
  if (!active || hunt || multiplayer?.arena) return;
  $('panel').close();
  spawn();
  resume(false);
};
// The browser requires a trusted click or key. A webview can still reject
// pointer lock entirely; keep a bounded, button-free look fallback in that case.
const mouseCapture = $('mouse-capture'), mouseStandalone = $('mouse-standalone');
let mouseDenied = false, mouseRequestPending = false, mouseRequestTimer = 0, hoverLook = null;
function showingRoundEnd() {
  return multiplayer?.game?.phase === 'final';
}
function syncMouseCapture() {
  const available = active && !touch && document.pointerLockElement !== renderer?.domElement;
  mouseCapture.hidden = !available || !renderer?.domElement?.requestPointerLock;
  mouseCapture.textContent = say('Захватить мышь', 'Capture mouse');
  mouseStandalone.hidden = !available || !mouseDenied;
  mouseStandalone.textContent = say('Открыть в браузере ↗', 'Open in browser ↗');
  mouseStandalone.title = say('Браузер не захватил указатель. В игре мышь всё ещё поворачивает камеру в пределах окна.',
    'Pointer capture was blocked. You can still look with the mouse within the game window.');
  mouseStandalone.href = location.href;
}
function canCaptureMouse() {
  return active && !touch && !paused && !repairPanel.open && !$('panel').open &&
    !hunt?.finished && !hunt?.capturing && !showingRoundEnd();
}
function resetMouseRequest() {
  clearTimeout(mouseRequestTimer);
  mouseRequestPending = false;
}
function denyMouseCapture() {
  if (!mouseRequestPending) return;
  resetMouseRequest();
  mouseDenied = true;
  hoverLook = null;
  syncMouseCapture();
}
export function captureMouse() {
  if (canCaptureMouse()) lock();
}
function lock() {
  if (reviewingInClass() || !canCaptureMouse() || !renderer || document.pointerLockElement || mouseRequestPending) return;
  const el = renderer.domElement;
  mouseRequestPending = true;
  if (typeof el.requestPointerLock !== 'function') {
    denyMouseCapture();
    return;
  }
  mouseRequestTimer = setTimeout(denyMouseCapture, 1100);
  try {
    // No raw-only option: some Linux builds and embedded browsers reject it.
    el.requestPointerLock()?.catch?.(denyMouseCapture);
  } catch { denyMouseCapture(); }
}
function unlockAudioFromPlay(event) {
  if (active && !paused && !hunt?.finished && !hunt?.capturing && !showingRoundEnd() &&
      $('tour').classList.contains('live-view')) unlockSchoolAudioOnGameInput(event);
}
mouseCapture.onclick = event => {
  if (canCaptureMouse()) unlockAudioFromPlay(event);
  captureMouse();
};
// Touch activation occurs on release, including a touch that started on a
// movement/look control instead of in the rendered viewport.
for (const type of ['pointerup', 'click']) $('pad').addEventListener(type, unlockAudioFromPlay, {capture:true});
document.addEventListener('pointerlockerror', denyMouseCapture);
document.addEventListener('pointerlockchange', () => {
  resetMouseRequest();
  hoverLook = null;
  if (document.pointerLockElement === renderer?.domElement) mouseDenied = false;
  syncMouseCapture();
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement || !active || paused || repairPanel.open || showingRoundEnd()) return;
  if (inSchoolLobby()) {
    // The waiting-room HUD has live controls such as Start round and Invite.
    // Releasing the mouse must leave those controls outside a modal.
    keys.clear();
    velocity.set(0, 0);
    jumpBuffer = 0;
    keyboardUseHeld = useHeld = false;
    cancelItemAction();
    dirty = true;
    return;
  }
  pause();
});
function rotate(x,y,scale=1){
  if (reviewingInClass()) {
    multiplayer.operatorsReplay.turn(x*.0023*scale,y*.0023*scale);
    dirty = true;
    return;
  }
  if (ragdollActive() || hunt?.capturing) return;
  if (coverMotion) return;
  const priorYaw = yaw, priorPitch = pitch;
  yaw -= x*.0023*scale;
  if (cover) {
    const delta = T.MathUtils.euclideanModulo(yaw - cover.yaw + Math.PI, Math.PI * 2) - Math.PI;
    yaw = cover.yaw + T.MathUtils.clamp(delta, -.55, .55);
  }
  const maxCoverPitch = cover && usesReviewedGreyLocker(cover) ? 1.18 : .32;
  pitch = T.MathUtils.clamp(pitch-y*.0023*scale,cover ? -.43 : -1.48,cover ? maxCoverPitch : 1.48);
  if (soloGuide() && gameGuide.wants('look')) {
    if ((guideTurn += Math.abs(yaw - priorYaw) + Math.abs(pitch - priorPitch)) >= .22) gameGuide.observe('look');
  }
  look();
}
$('viewport').onpointerdown = event => {
  if (!active || paused || hunt?.finished || hunt?.capturing || wheel.open) return;
  unlockAudioFromPlay(event);
  if (event.pointerType !== 'touch' && sandbox && !reviewingInClass()) {
    if (event.button === 0 && startItemAction(event)) {
      if (!mouseDenied) lock();
      return;
    }
    if (event.button === 2 && !cover && sandbox.heldInfo()) {
      cancelItemAction();
      sandbox.drop();
      dirty = true;
      event.preventDefault();
      return;
    }
    if (document.pointerLockElement) return;
  }
  if (drag || (event.pointerType === 'touch' && lookStick.active) || event.button !== 0) return;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  try { event.currentTarget.setPointerCapture(event.pointerId); } catch {} // the window still clears the drag on release
  if (event.pointerType !== 'touch' && !mouseDenied) lock();
};
$('viewport').onpointermove = event => {
  if (!reviewingInClass() && mouseDenied && event.pointerType === 'mouse' && !document.pointerLockElement && canCaptureMouse()) {
    const previous = hoverLook;
    hoverLook = {x: event.clientX, y: event.clientY};
    if (previous && !wheel.open) {
      const x = event.clientX - previous.x, y = event.clientY - previous.y;
      if (Math.hypot(x,y) <= 160) rotate(x,y,prefs.sensitivity / 100);
    }
    return;
  }
  if (!drag || drag.id !== event.pointerId || paused || document.pointerLockElement) return;
  // A finger has much less room than a mouse, so a swipe turns further.
  rotate(event.clientX - drag.x, event.clientY - drag.y, event.pointerType === 'mouse'
    ? 1.7 * prefs.sensitivity / 100 : 2.7 * (prefs.touchSensitivity ?? 100) / 100);
  drag.x = event.clientX;
  drag.y = event.clientY;
};
$('viewport').addEventListener('pointerleave', () => { hoverLook = null; });
$('viewport').onpointerup = $('viewport').onpointercancel = $('viewport').onlostpointercapture = event => {
  if (drag?.id === event.pointerId) {
    if (event.type === 'pointerup') unlockAudioFromPlay(event);
    drag = null;
  }
  if (event.type === 'lostpointercapture') finishItemAction(event, true);
};
// A real flick builds up over several events; a lone jump of hundreds of pixels right after slow motion
// is the browser's pointer-lock glitch, so it is dropped instead of turning the view.
let lastMouseStep=0;
document.onmousemove=e=>{
  if(!active||paused||hunt?.finished||document.pointerLockElement!==renderer?.domElement)return;
  if (wheel.open) { wheel.move(e.movementX, e.movementY); return; }
  const step=Math.hypot(e.movementX,e.movementY);
  const spike=step>200&&step>lastMouseStep*8+40;
  lastMouseStep=spike?lastMouseStep:step;
  if(!spike)rotate(e.movementX,e.movementY, prefs.sensitivity / 100);
};
document.addEventListener('pointerlockchange',()=>{lastMouseStep=0;});
const movementKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'ControlLeft', 'ControlRight'
]);
const audioGestureKeys = new Set([...movementKeys, ...bindable.map(({code}) => code)]);
let itemAction = null, furnitureAudioId = null;
const moveInput = {forward: 0, strafe: 0};
const gripFrame = {dx: 0, dz: 0, active: false, yaw: 0};
function gripFurniture() {
  if (itemAction?.kind !== 'furniture') return null;
  const item = sandbox?.heldInfo();
  return item?.heavy ? item : null;
}
function endFurnitureGrip(orderly = false) {
  if (!orderly) sandbox?.cancelNetworkCoast?.();
  if (itemAction?.kind !== 'furniture') return;
  itemAction = null;
  if (sandbox?.heldInfo()?.heavy) sandbox.drop(orderly);
  dirty = true;
}
export function releaseFurnitureGrip() { endFurnitureGrip(); }
function readMoveInput() {
  moveInput.forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown')) - stick.y;
  moveInput.strafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')) + stick.x;
  return moveInput;
}
function cancelItemAction() {
  endFurnitureGrip();
  itemAction = null;
  sandbox?.cancelCharge();
  sandbox?.stopDrawing();
  $('throw-meter').hidden = true;
}
function startItemAction(event) {
  if (seekOnly()) return;
  if (cover || paused || wheel.open || !sandbox || itemAction || ragdollActive() || networkStopped()) return;
  const held = sandbox.heldInfo();
  if (held?.name === 'flashlight' && sandbox.toggleFlashlight()) {
    dirty = true;
    event.preventDefault();
    return true;
  }
  const aim = !held && sandbox.aim();
  if (!held && (!aim || event.currentTarget.id === 'item-use') && sandbox.reachForBall()) {
    bodyGraph.reach();
    event.preventDefault();
    return true;
  }
  if (!held && (!aim || event.currentTarget.id === 'item-use') && nextBottle() && sandbox.equip('bottle')) {
    event.preventDefault();
    bodyGraph.reach();
    return true;
  }
  if ((held?.heavy || aim?.heavy) && (!grounded || flying)) return;
  if (gripAccess(aim, multiplayer?.game, multiplayer?.self) === 'busy') return;
  const at = itemPointerTime(event.timeStamp, performance.now());
  let kind;
  if (!held) {
    if (!sandbox.grab(false, multiplayer?.game?.grip2 === true)) return;
    // This release belongs to the grab. Only another press can begin a throw.
    if (sandbox.heldInfo()?.heavy) kind = 'furniture';
  } else if (held.heavy) kind = 'furniture';
  else if (event.shiftKey && sandbox.canErase()) kind = 'erase';
  else if (sandbox.canDraw()) kind = 'draw';
  else if (event.currentTarget.id !== 'item-use') kind = 'hold';
  else if (sandbox.charge(at)) kind = 'throw';
  else return;

  if (kind) itemAction = {pointer: event.pointerId, button: event.button, kind, at, charging: false};
  if (kind === 'furniture') { jumpBuffer = 0; velocity.clampLength(0, furnitureGripWalkSpeed(sandbox.heldInfo()?.mass)); }
  solo?.cancelEmote();
  dirty = true;
  event.preventDefault();
  return true;
}
function finishItemAction(event, cancelled = false) {
  if (itemAction?.pointer !== event.pointerId || (!cancelled && itemAction.button !== event.button)) return;
  if (itemAction.kind === 'furniture') { endFurnitureGrip(!cancelled); return; }
  const {kind, at, charging} = itemAction;
  itemAction = null;
  if (cancelled) {
    if (kind === 'throw' || charging) sandbox?.cancelCharge();
  } else {
    const {releasedAt, quick} = itemPointerRelease(at, event.timeStamp, performance.now());
    if (kind === 'hold') {
      if (quick) sandbox?.drop();
      else if (charging || sandbox?.charge(at)) sandbox?.throw(releasedAt);
    }
    if (kind === 'throw') sandbox?.throw(releasedAt);
  }
  sandbox?.stopDrawing();
  $('throw-meter').hidden = true;
}
function advanceItemAction(time) {
  if (itemAction?.kind !== 'hold' || itemAction.charging || time - itemAction.at < throwHoldMs) return;
  // A release already waiting behind a slow frame can still be a quick click.
  // Keep the action kind and decide click vs hold from the real release time.
  if (sandbox?.charge(itemAction.at)) itemAction.charging = true;
}

for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, event => {
    if (drag?.id === event.pointerId) drag = null;
    finishItemAction(event, type === 'pointercancel');
  });
}
$('viewport').oncontextmenu = event => { if (sandbox && active && !paused) event.preventDefault(); };
const itemUseHold = bindPointerHold(touchItem, {
  canStart: canStartTouch,
  onStart(event) {
    if (gripFurniture()) {
      event.preventDefault();
      sandbox.adjustHold({turn: Math.PI/4});
    } else startItemAction(event);
  },
  onEnd(event, pointer) {
    if (event) finishItemAction(event, event.type !== 'pointerup');
    else if (itemAction?.pointer === pointer) cancelItemAction();
  }
});
function showItems(touchInput) {
  if (seekOnly()) return;
  if (!active || paused || cover || !sandbox || networkStopped() || huntTools() || captureView || repairPanel.open) return;
  cancelItemAction();
  keys.clear();
  keyboardUseHeld = useHeld = false;
  velocity.set(0, 0);
  resetTouch();
  emitPrompt(null);
  wheel.show(language === 'en' ? 'en' : 'ru', touchInput, Boolean(tennisVolley), sandbox.heldInfo()?.name);
  if (wheel.open) gameGuide?.observe('inventory');
}
$('item-select').onclick = () => showItems(true);
const syncUseHeld = () => { useHeld = keyboardUseHeld || useDoorHold.active || huntUseHold.active; };
const useDoorHold = bindPointerHold(touchDoor, {
  canStart: () => canStartTouch() && !huntUseHold.active,
  onStart(event) {
    syncUseHeld();
    useDoor(true, event);
  },
  onEnd(event, pointer) {
    if (itemAction?.kind === 'furniture' && itemAction.pointer === pointer) {
      if (event) finishItemAction(event, event.type !== 'pointerup');
      else endFurnitureGrip();
    }
    syncUseHeld();
  }
});
touchDoor.onclick = event => { if (!event.detail) useDoor(true); };
const huntUseHold = bindPointerHold(touchHunt, {
  canStart: () => canStartTouch() && !useDoorHold.active,
  onStart(event) {
    event.preventDefault();
    syncUseHeld();
    useDoor();
  },
  onEnd: syncUseHeld,
});
touchHunt.onclick = event => { if (!event.detail) useDoor(); };

const padKeys = new Set();
const movementHeld = key => keys.has(key) || padKeys.has(key);
function pressMovement(key, held = keys) {
  if (key === 'Space' && !flying && !movementHeld(key) && !gripFurniture() && carryLocomotion(multiplayer?.game) === null) jumpBuffer = .09;
  held.add(key);
}
window.addEventListener('keydown', event => {
  if (!active || paused || hunt?.finished || hunt?.capturing || $('panel').open || $('repair-panel').open ||
      event.target instanceof HTMLSelectElement || event.target.closest?.('.hud-results')) return;
  if (!wheel.open && !event.repeat && (event.code === 'KeyY' && carryCommand('accept') ||
      event.code === 'KeyN' && (carryCommand('decline') || carryCommand('cancel')))) {
    event.preventDefault();
    return;
  }
  const key = boundKey(event.code);
  if (key === null) return;
  if (wheel.open) {
    if (key !== 'Tab') { event.preventDefault(); wheel.key(key); }
    return;
  }
  if (key === 'Escape') {
    event.preventDefault();
    // Some browsers dispatch Escape before pointerlockchange, some release it
    // first. Neither order may open the pause modal in the waiting room.
    if (inSchoolLobby()) {
      if (document.pointerLockElement) document.exitPointerLock?.();
      return;
    }
    pause();
    $('resume').focus({preventScroll:true});
    return;
  }
  if (audioGestureKeys.has(key)) unlockAudioFromPlay(event);
  if (movementKeys.has(key)) {
    event.preventDefault();
    // A real movement key supplies the browser gesture, so walking into the
    // game doesn't require a separate click. Auto-repeat must not re-grab Esc.
    if (!mouseDenied && !event.repeat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) captureMouse();
    pressMovement(key);
  }
  if (event.repeat) return;
  if (key === 'KeyE') {
    keyboardUseHeld = useHeld = true;
    bodyGraph.reach();
    useDoor();
  }
  if (key === 'KeyQ') {
    event.preventDefault();
    if (huntTools() || !sandbox) huntAbility();
    else if (!networkStopped()) showItems(false);
  }
  if (key === 'KeyV' && multiplayer?.mode === 'seek' && huntAbility()) event.preventDefault();
  if (key === 'KeyG') {
    if (multiplayer?.mode === 'free') throwPlane();
    else if (carryCommand('offer') || shovePlayer()) event.preventDefault();
  }
  if (key === 'KeyB' && !cover) playEmote();
  if (key === 'KeyR') sandbox?.adjustHold({turn: (event.shiftKey ? -1 : 1) * Math.PI / 4});
  if (key === 'KeyF' && canFly()) setFlying(!flying);
  if (key === 'KeyX' && sandbox) toggleFall();
});
window.addEventListener('keyup', event => {
  const key = boundKey(event.code);
  if (key === null) return;
  if (key === 'KeyQ') wheel.close(true);
  keys.delete(key);
  if (key === 'KeyE') { keyboardUseHeld = false; syncUseHeld(); }
});
// The wheel moves a carried piece nearer or further while it is held.
window.addEventListener('wheel', event => {
  if (!active || paused || wheel.open || !sandbox) return;
  const direction = Math.sign(event.deltaY);
  if (sandbox.adjustHold(gripFurniture() ? {turn: -direction * Math.min(.22, Math.abs(event.deltaY)*.005)} : {distance: -direction * .15})) event.preventDefault();
}, {passive: false});
window.addEventListener('blur', () => { if (active) pause(); });
$('padFly').onpointerdown = event => {
  event.preventDefault();
  if (active && !paused && canFly()) setFlying(!flying);
};
const padMovementHolds = [...document.querySelectorAll('#pad [data-key]')].map(button =>
  bindPointerHold(button, {canStart: canStartTouch, onStart(event) {
    event.preventDefault();
    pressMovement(button.dataset.key, padKeys);
  }, onEnd: () => padKeys.delete(button.dataset.key)}));
const movementNormal = new T.Matrix3();
const contactNormal = new T.Vector3();
const movementProbe = new T.Vector3();
const torsoProbe = new T.Vector3();
const headroom = createHeadroomProbe(movementProbe, up, bodyRadius, hit);
const flightClearance = makeFlightClearance(movementProbe, up, down, bodyRadius * .9, hit);
const flightMeshSweep = makeFlightMeshSweep(meshes, bodyRadius * .92);
const stepProbe = new T.Vector3();
const maxStep = .24;
const contactSkin = .005;
const footProbeHeight = .10;
const sweepOffsets = [-bodyRadius * .8, 0, bodyRadius * .8];
const narrowRadius = .22;
const narrowOffsets = [-narrowRadius * .8, 0, narrowRadius * .8];

function floorAt(x, feet, z, drop) {
  return hit(origin.set(x, feet + maxStep + contactSkin, z), down, maxStep + contactSkin + drop);
}

function footHeight(x,y,z) {
  const support = floorAt(x,y,z,.22);
  return support?.point.y ?? y;
}

function clearsRiser(contact, feet, heading, footOrigin) {
  if (!grounded) return false;
  if (shortRiser(contact)) return true;
  // Coming down a slanted flight, one side of the body is still over the step
  // above: its foot probe starts inside that step and meets the riser from within.
  if (level(floorAt(footOrigin.x, feet, footOrigin.z, 0)) > contact.point.y) {
    stepProbe.copy(footOrigin).y = feet + maxStep + contactSkin;
    return !hit(stepProbe, heading, contact.distance + .035);
  }
  // The capsule reaches a riser before its centre reaches the tread. Check
  // for a surface just beyond the contact, then keep the actual feet on the
  // tread under the centre until they cross the edge.
  stepProbe.copy(contact.point).addScaledVector(heading, .035);
  const tread = floorAt(stepProbe.x, feet, stepProbe.z, .02);
  if (level(tread) <= contact.point.y) return false;
  stepProbe.copy(footOrigin).y = feet + maxStep + contactSkin;
  return !hit(stepProbe, heading, contact.distance + .035);
}

// The height of a surface one can stand on, or minus infinity.
function level(tread) {
  if (!tread?.face) return -Infinity;
  contactNormal.copy(tread.face.normal).applyNormalMatrix(movementNormal.getNormalMatrix(tread.object.matrixWorld));
  // Some double-sided treads in the diagonal flight are wound downwards.
  // The support ray comes from above. Test the slope of the side it reached.
  if (tread.object.material?.side === T.DoubleSide && contactNormal.y < 0) contactNormal.negate();
  return contactNormal.y < .7 ? -Infinity : tread.point.y;
}

function sweepBody(position, feet, rise, distance) {
  let nearest = null;
  const narrow = rc07 && narrowPassage(roomHinges, position);
  const radius = narrow ? narrowRadius : bodyRadius;
  const heights = rc07 ? playerSweepHeights(eye, flying) : [footProbeHeight, eye * .56, eye + .055];
  for (const offset of narrow ? narrowOffsets : sweepOffsets) {
    const reach = Math.sqrt(radius ** 2 - offset ** 2);
    for (const height of heights) {
      const walkingHeight = height === footProbeHeight ? height : rise + height;
      movementProbe.set(position.x - dir.z * offset, feet + walkingHeight, position.z + dir.x * offset);
      const contact = hit(movementProbe, dir, (nearest?.travel ?? distance) + reach);
      if (!contact || (!flying && height === footProbeHeight && clearsRiser(contact, feet, dir, movementProbe))) continue;
      const travel = Math.max(0, contact.distance - reach - contactSkin);
      if (travel < (nearest?.travel ?? distance)) nearest = {contact, travel};
    }
  }
  return nearest;
}

const aroundPanels = {x: 0, z: 0};
function move(dx, dz, allowSlide = true, gripping = false) {
  if (dx*dx + dz*dz > .15*.15 && grounded && !flying && shortFlight(camera.position)) {
    // Probe support and clearance on each tread, even in a long frame.
    move(dx*.5, dz*.5, allowSlide, gripping);
    move(dx*.5, dz*.5, allowSlide, gripping);
    return;
  }
  if (gripping || (rc07 && sandbox && !multiplayer)) {
    // Rapier's dynamic compound meshes are not part of the static camera BVH.
    // Sweep before both our principal step and our optional wall slide.
    const fraction = sandbox.limitGripTravel(dx, dz, eye, rc07 && !multiplayer);
    dx *= fraction;
    dz *= fraction;
  }
  const position = camera.position;
  const stations = hunt?.stations ?? multiplayer?.panels?.stations;
  if (stations && !flying) {
    aroundPanels.x = dx; aroundPanels.z = dz;
    ({x: dx, z: dz} = stepAroundCabinets(stations, position, aroundPanels));
  }
  const distance = Math.hypot(dx, dz);
  if (distance < .00001) return;
  if (flying && !rc07) {
    position.x += dx; position.z += dz; dirty = true;
    return;
  }
  const feet = position.y - eye;
  const x = position.x + dx, z = position.z + dz;
  let floor = flying ? null : floorAt(x, feet, z, grounded ? maxStep : 1.45);
  if (multiplayer?.arena && (!inSchoolLobby() || multiplayer.arena === zonedArena?.arena) &&
      (!floor || !multiplayer.arena.contains(x, z, floor.point.y))) {
    if (floor && multiplayer.arena === zonedArena?.arena && !(multiplayer.zoneNoticeAt > performance.now())) {
      multiplayer.zoneNoticeAt = performance.now() + 8000;
      const text = say('Этот участок пока недоступен в сетевой игре', 'This area is not available in multiplayer yet');
      window.dispatchEvent(new CustomEvent('nis:toast', {detail: {text}}));
    }
    return;
  }

  const rise = grounded && floor ? Math.max(0, floor.point.y - feet) : 0;
  if (rise > contactSkin && (!headClearance(rise) || !headClearance(rise, dx, dz))) return;
  dir.set(dx / distance, 0, dz / distance);
  const block = sweepBody(position, feet, rise, distance);
  // Keep the calibrated narrow-door probes: a rounded torso brushes the
  // fully open leaf on some oblique, physically passable game doorways.
  const useTorso = rc07 && !multiplayer && eye >= 1.18 && !narrowPassage(roomHinges, position);
  torsoProbe.copy(position).y += rise;
  const solidTravel = (flying || useTorso)
    ? distance * flightMeshSweep(torsoProbe, eye, dx, 0, dz, flying ? 0 : .42)
    : distance;
  const travelled = Math.min(solidTravel, block?.travel ?? distance);
  if (!flying && travelled < distance) {
    floor = floorAt(position.x + dir.x * travelled, feet, position.z + dir.z * travelled, maxStep);
  }

  if (travelled > 0) {
    position.x += dir.x * travelled;
    position.z += dir.z * travelled;
    if (grounded && floor) position.y = floor.point.y + eye;
    else if (grounded) {
      grounded = false;
      edgeGrace = .09;
      vy = 0;
      airTime = 0;
    }
    dirty = true;
  }

  if (!allowSlide || travelled >= distance) return;
  const remain = 1 - travelled / distance;
  if (useTorso) {
    // Along what the body itself touches. A single ray meets one facet of a round
    // handrail, which may face anywhere: a runner beside a slanted flight stood still.
    const reach = Math.min(distance - travelled, .04);
    torsoProbe.copy(position).y += travelled ? 0 : rise;
    const away = flightMeshSweep.wallNormal(torsoProbe, eye, dir.x * reach, dir.z * reach, .42);
    const into = away ? dx * away.x + dz * away.z : 0;
    if (into < 0) {
      move((dx - into * away.x) * remain, (dz - into * away.z) * remain, false, gripping);
      return;
    }
  }
  if (solidTravel < (block?.travel ?? distance)) {
    // Preserve tangential motion when the capsule, not a single ray, hits.
    if (Math.abs(dx) > .001 && Math.abs(dz) > .001) {
      move(dx * remain, 0, false, gripping);
      move(0, dz * remain, false, gripping);
    }
  } else if (block?.contact.face) {
    const {contact} = block;
    contactNormal.copy(contact.face.normal).applyNormalMatrix(movementNormal.getNormalMatrix(contact.object.matrixWorld));
    const length = Math.hypot(contactNormal.x, contactNormal.z);
    if (length > .1) {
      const nx = contactNormal.x / length, nz = contactNormal.z / length;
      const into = dx * nx + dz * nz;
      move((dx - into * nx) * remain, (dz - into * nz) * remain, false, gripping);
    }
  }
}
function headClearance(rise, dx = 0, dz = 0) {
  return headroom.clear(camera.position, rise, dx, dz);
}
function vertical(dt,sprint){
  const p=camera.position;
  if(flying){
    const v=Number(movementHeld('Space'))-Number(movementHeld('KeyC'));if(!v)return;
    const wish = v * (sprint ? 10 : 2.8) * dt;
    const limited = rc07 ? flightClearance(p, eye, wish) : wish;
    const furniture = rc07 && sandbox ? sandbox.limitGripTravel(0, 0, eye, true, limited) : 1;
    const travel = limited * furniture;
    p.y += rc07 ? travel * flightMeshSweep(p, eye, 0, travel, 0) : travel;
    dirty = true;
    return;
  }
  if (jumpBuffer > 0 && (grounded || edgeGrace > 0)) {
    solo?.cancelEmote();
    playJump(grounded, () => hit(origin.set(p.x, p.y - eye + .04, p.z), down, .13), Boolean(monitorView));
    vy = eye < 1.18 ? 2.7 : jumpSpeed;
    jumpBuffer = edgeGrace = 0;
    grounded = false;
    airTime = 0;
  }
  jumpBuffer = Math.max(0, jumpBuffer - dt);
  edgeGrace = Math.max(0, edgeGrace - dt);
  if(grounded){
    origin.set(p.x,p.y-eye+.32,p.z);
    if(!hit(origin,down,.88)){grounded=false;vy=0;airTime=0;}
    return;
  }
  airTime+=dt;vy-=gravity*dt;const dy=vy*dt;dirty=true;
  if(dy>0){if(headClearance(dy))p.y+=dy;else vy=0;return;}
  origin.set(p.x,p.y-eye+.05,p.z);const floor=hit(origin,down,-dy+.06);
  if (floor) {
    p.y = floor.point.y + eye;
    vy = 0;
    grounded = true;
    return floor;
  }
  p.y += dy;
  if (airTime > 4) spawn();
}
function updateMovement(dt, {forward, strafe}, gripping) {
  if ($('repair-panel').open || cover || ragdollActive()) { localFootsteps.reset(); return; }
  if (staggerTime > 0) {
    localFootsteps.reset();
    staggerTime = Math.max(0, staggerTime - dt);
    velocity.multiplyScalar(Math.exp(-5 * dt));
    dirty = true;
    return;
  }
  const sprintHeld = keys.has('ShiftLeft') || keys.has('ShiftRight') || (usesStamina() && stick.lengthSq() > .91);
  const moving = Boolean(forward || strafe);
  const wantsCrouch = !flying && usesStamina() && !monitorView && crouchHeld();
  if (usesStamina()) {
    const targetEye = monitorView ? monitorEye : wantsCrouch ? crouchingEye : standingEye;
    const nextEye = T.MathUtils.damp(eye, targetEye, 14, dt);
    const rise = headroom.stanceStep(camera.position, nextEye - eye);
    if (rise !== 0) {
      camera.position.y += rise;
      eye += rise;
      dirty = true;
    }
  }
  const crouched = wantsCrouch || eye < standingEye - .08;
  // The Hall Monitor has no stamina: one steady pace, faster only during «Рывок» (Q).
  const monitorRole = multiplayer?.mode === 'hunt' && multiplayer.game?.role === 'monitor';
  const carrySpeed = carryLocomotion(multiplayer?.game);
  const holdingPeer = carrySpeed !== null;
  // A pending jump may precede the consent snapshot. Never launch on that
  // buffered input or retain the previous sprint momentum after acceptance.
  if (holdingPeer) jumpBuffer = 0;
  const sprint = !gripping && !holdingPeer && !monitorRole && sprintHeld && !crouched && (!usesStamina() || !exhausted);
  const speed = flying ? (sprint ? 14 : 3.5) : monitorRole ? (performance.now() < rushUntil ? huntRules.rushSpeed : huntRules.hunterSpeed)
    : gripping ? furnitureGripWalkSpeed(gripping.mass, sandbox.gripContact()) : crouched ? 1.35 : carrySpeed ?? (sprint ? 4.3 : 2.4);
  const size = speed / Math.max(1, Math.hypot(forward, strafe));
  desired.set(strafe * Math.cos(yaw) - forward * Math.sin(yaw), -strafe * Math.sin(yaw) - forward * Math.cos(yaw)).multiplyScalar(size);
  // Ease into and out of a pace: quick at first, soft at the end, no hard stop.
  velocity.lerp(desired, 1 - Math.exp(-dt * paceEase * (grounded || flying ? 1 : .28)));
  if (!moving && velocity.lengthSq() < .0009) velocity.set(0, 0);
  const beforeX = camera.position.x, beforeZ = camera.position.z;
  const wasGrounded = grounded;
  if (gripping || holdingPeer) velocity.clampLength(0, speed);
  move(velocity.x * dt, velocity.y * dt, true, Boolean(gripping));
  const dx = camera.position.x - beforeX, dz = camera.position.z - beforeZ;
  const distance = Math.hypot(dx, dz);
  const landing = !grounded || flying || distance || jumpBuffer > 0 ? vertical(dt, sprint) : null;
  if (usesStamina()) {
    if (sprint && distance > .003) {
      recoveryDelay = 1;
      const beforeStamina = stamina;
      stamina = Math.max(0, stamina - 100 * dt / 6);
      if (shouldPlayStudentExhale(beforeStamina, stamina, distance, {
        sprint, studentOnFoot: !monitorRole && !monitorView && !flying && (grounded || wasGrounded),
      })) playStudentExhale();
    } else {
      const recoveryTime = Math.max(0, dt - recoveryDelay);
      recoveryDelay = Math.max(0, recoveryDelay - dt);
      stamina = Math.min(100, stamina + 100 * recoveryTime / 9);
    }
    if (stamina <= 0) exhausted = true;
    if (stamina >= 27) exhausted = false;
    const displayed = Math.round(stamina);
    if ($('stamina').value !== displayed) $('stamina').value = displayed;
  }
  if (!flying) {
    if (monitorView) { monitorView.dx += dx; monitorView.dz += dz; }
    const forwardTravel = grounded ? -dx * Math.sin(yaw) - dz * Math.cos(yaw) : 0;
    const sideTravel = grounded ? dx * Math.cos(yaw) - dz * Math.sin(yaw) : 0;
    const posture = !grounded ? .7 : !wasGrounded ? 1 : crouched ? 1 : 0;
    const weights = bodyGraph.update(dt, {
      grounded, wasGrounded, crouched, running: sprint && distance > .003,
      carrying: holdingPeer || Boolean(gripping) || Boolean(sandbox?.heldInfo() && !sandbox.heldInfo().heavy && !sandbox.heldInfo().charging && sandbox.heldInfo().mass > 5),
    });
    if (!monitorView && player.update(dt, forwardTravel, sideTravel, sprint, posture, weights,
      {gripping: Boolean(gripping) || holdingPeer, yaw,
        groundX:camera.position.x, groundY:camera.position.y-eye, groundZ:camera.position.z, groundAt:footHeight})) dirty = true;
    if (!grounded) localFootsteps.reset();
    else if (!wasGrounded) {
      localFootsteps.reset();
      if (landing) playGroundStep(.95, landing);
    } else if (!monitorView && localFootsteps.update(dt, distance, player.footstepAction, sprint ? .88 : .68)) {
      playGroundStep(crouched ? .34 : sprint ? .96 : .69);
    }
  } else localFootsteps.reset();
}

function doorObstructed(hinge, previousAngle) {
  if (sandbox?.doorBlocked(hinge)) return true;
  const bounds = hinge.userData.leafBounds;
  if (!active || (flying && !rc07) || !bounds) return false;
  if (hinge.userData.roomDoor) return roomDoorTouches(hinge, camera.position, eye, bodyRadius, previousAngle);
  const centre = movementProbe.copy(camera.position);
  centre.y -= eye * .5;
  const local = hinge.worldToLocal(centre);
  const x = local.x - T.MathUtils.clamp(local.x, bounds.min.x, bounds.max.x);
  const z = local.z - T.MathUtils.clamp(local.z, bounds.min.z, bounds.max.z);
  return local.y > bounds.min.y && local.y < bounds.max.y && x * x + z * z < bodyRadius ** 2;
}

function reportBlockedDoor() {
  nextPromptCheck = performance.now() + 900;
  emitPrompt({kind:'blocked', key:'', action:say('Двери что-то мешает', 'Door blocked')});
}

function playGroundStep(strength, contact) {
  if (!schoolAudioRunning()) return;
  const floor = contact ?? hit(movementProbe.copy(camera.position), down, eye + .25);
  const surface = groundStepSurface(groundContactMaterial(floor), Boolean(monitorView));
  playStep(strength, 0, surface);
}

function strideAllowed() {
  return prefs['stride-camera'] && !motionReduced() && !paused && !document.hidden &&
    !flying && !monitorView && !cover && !coverMotion && !staggerTime && !ragdollActive() &&
    !riseOffset.lengthSq() && !multiplayer?.spectating && !solo?.dancer && !perfRouteRun &&
    !hunt?.capturing && !hunt?.finished && !networkStopped();
}

function updateEvening(dt) {
  if (!eveningScene) return false;
  const game=multiplayer?.game;
  const mode=multiplayer ? multiplayer.mode : hunt ? 'hunt' : solo ? 'free' : null;
  const playing=active && !paused && !document.hidden && !networkStopped() && !inSchoolLobby() &&
    !captureView && !monitorView && !hunt?.finished && !hunt?.capturing &&
    (!multiplayer?.arena || game?.phase==='round');
  const disabled=!schoolAudioHorrorIntensity() || (mode==='free' && prefs['free-atmosphere']==='off');
  const threat=mode==='hunt' && (hunt ? soloHuntSignal(hunt,huntOutcome) : networkHuntSignal(game,multiplayer?.caught));
  const blocked=disabled || cover || coverMotion || flying || ragdollActive() || wheel.open || itemAction ||
    perfRouteRun || solo?.dancer || solo?.ambientBusy || (threat && threat!=='quiet') ||
    hoopChallenge?.state().phase==='running' || bottleChallenge?.state().phase==='running' ||
    tennisVolley?.state().phase==='running';
  return eveningScene.tick(dt,{camera,eye,mode,game,active:playing,blocked,disabled,shared:!!multiplayer,
    players:multiplayer?.players?.length || 1,zoneHint:acousticHint,low:prefs.quality==='potato',
    quietMode:motionReduced() || (mode==='free' && prefs['free-atmosphere']==='quiet')});
}

function frame(time) {
  const perfStartedAt = perfDiagnostics ? performance.now() : undefined;
  const cadenceStart = adaptiveResolution?.policy === 'cadence' && active && !paused && !document.hidden
    ? performance.now() : null;
  if (perfRouteRun) {
    perfRouteRun.start ??= time;
    perfRouteRun.view = perfRouteRun.route(time - perfRouteRun.start);
    if (perfRouteRun.view) dirty = true;
    else stopPerfRoute('finished');
  }
  perfDiagnostics?.beginFrame(time, paused, perfStartedAt);
  const clockDelta = Math.min(Math.max(0, (time - prev) / 1000), .25);
  const dt = Math.min(clockDelta, .05);
  // Use the same capped simulation dt as the local gait. An over-budget
  // frame is not a camera cut; regularly slow devices still need full motion.
  if (!strideAllowed() && strideCamera.reset()) dirty=true;
  if (darkSight.update(paused ? 0 : dt, camera.near < .05, camera.near < .05 && cover?.type !== 'desk' && !captureView) && !paused) dirty = true;
  if (multiplayer?.mimic?.update(time, dt)) dirty = true;
  prev = time;
  if (lookStick.active && active && !paused) {
    const [turnX, turnY] = lookDelta(lookStick.value.x, lookStick.value.y, dt, prefs.touchSensitivity ?? 100);
    if (turnX || turnY) rotate(turnX, turnY, 1);
  }
  if ((!paused || multiplayer) && doorSwings.update(dt, motionReduced(), multiplayer ? undefined : doorObstructed,
    hearMovedDoor, reportBlockedDoor)) dirty = true;
  if (itemAction?.kind === 'furniture' && (paused || cover || coverMotion || !grounded || flying ||
      ragdollActive() || networkStopped() || hunt?.capturing || hunt?.finished || !gripFurniture())) endFurnitureGrip();
  if (hunt?.capturing) {
    hunt.update(dt, clockDelta, camera.position, eye, 0, yaw);
    if (hunt.finished) {
      $('pad').hidden = true;
      if (document.pointerLockElement) document.exitPointerLock();
    }
  } else if (!paused && !hunt?.finished && !networkStopped()) {
    if (hoopChallenge?.tick()) showHoopChallenge();

    streamCovers(time);
    advanceRemoteCovers(time);
    advanceCover(clockDelta, time);
    const source = readMoveInput();
    const beforeX = camera.position.x, beforeZ = camera.position.z;
    const oldFootY=camera.position.y-eye, onFloor=grounded;
    nearestMeshHit.whileStill(() => updateMovement(dt, source, gripFurniture()));
    if (strideAllowed()) {
      const dx=camera.position.x-beforeX, dz=camera.position.z-beforeZ;
      if (strideCamera.update(dt, Math.hypot(dx,dz), camera.position.y-eye-oldFootY,
        grounded, grounded && !onFloor, velocity.lengthSq()>9.61,
        eye<standingEye-.08, player.footstepAction)) dirty=true;
    } else strideCamera.reset();
    if (!grounded) endFurnitureGrip();
    // A blocked avatar must not continue driving a desk through a wall.
    // Capture resolved planar body travel only, not raw buttons or camera pitch.
    gripFrame.dx = camera.position.x - beforeX;
    gripFrame.dz = camera.position.z - beforeZ;
    gripFrame.active = Math.hypot(source.forward, source.strafe) > .04;
    gripFrame.yaw = yaw;
    if (gameGuide && solo && !multiplayer && !flying && grounded && !ragdollActive() && gripFrame.active) {
      const moved = gripFrame.dx * gripFrame.dx + gripFrame.dz * gripFrame.dz;
      if (gameGuide.wants('move') && (guideDistance += Math.sqrt(moved)) >= .35) gameGuide.observe('move');
      if (moved >= .002 ** 2 && gameGuide.wants('furniture') && gripFurniture() && !sandbox.gripContact()?.jammed) {
        gameGuide.observe('furniture');
      }
    }
    updateAudioPose(time);
    advanceItemAction(time);
    const physicsStarted = perfDiagnostics && sandbox ? performance.now() : null;
    if (sandbox?.update(dt, eye, gripFurniture() ? gripFrame : null)) dirty = true;
    const furnitureAudio = sandbox?.gripAudio?.();
    const audibleGrip = furnitureAudio && sandbox?.gripContact?.();
    const audioId = audibleGrip?.id;
    if (furnitureAudioId && furnitureAudioId !== audioId) playFurnitureMotion(furnitureAudioId, time, null);
    if (audioId) playFurnitureMotion(audioId, time, furnitureAudio, furnitureSoundAt, audibleGrip.world);
    furnitureAudioId = audioId || null;
    if (physicsStarted !== null) perfDiagnostics.sandbox(performance.now() - physicsStarted);
    if (riseOffset.lengthSq() > 1e-6) { riseOffset.multiplyScalar(Math.exp(-9 * dt)); dirty = true; } else riseOffset.set(0, 0, 0);
    if (ragdollActive()) {
      sandbox.ragdollPose(camera.position, camera.quaternion);
      lastHead.copy(camera.position);
      camera.updateMatrixWorld();
      dirty = true;
      if (sandbox.ragdollReady() && (movementHeld('Space') || keys.has('KeyW') || keys.has('KeyS') || keys.has('KeyA') || keys.has('KeyD') || stick.lengthSq() > .04)) getUp();
    }
    if (sandbox || networkSchool()) {
      updatePropReadout();
      if (time >= nextPromptCheck) {
        nextPromptCheck = time + 120;
        updateCarryControls();
        const target = aimedShove();
        showTouchControl(shoveTouch, touch && target, say('Толкнуть игрока', 'Shove player'));
        emitPrompt(interactPrompt(carryTarget() ? null : target));
        if (gameGuide?.showingTips && (soloGuide() || multiplayer?.mode === 'operators')) {
          const phone = multiplayer?.game?.operators;
          const holdingPhone = phone?.phase === 'filming' && phone.holder === multiplayer.self;
          if (holdingPhone && phone.recording?.owner === multiplayer.self) gameGuide.observe('camera');
          gameGuide.update({now:time, solo:soloGuide(), camera:holdingPhone && phone.takeCount < operatorsRules.maxClips,
            inventory:Boolean(sandbox && !huntTools()),
            activities:Boolean(hoopChallenge || tennisVolley || bottleChallenge), touch,
            quiet: !wheel.open && !cover && !coverMotion && !ragdollActive() && !captureView && !$('panel').open && !repairPanel.open});
        }
      }
      if (touch && sandbox && time >= nextDoorCheck) {
        const held = sandbox.heldInfo();
        showTouchControl($('item-select'), !cover && !huntTools() && !seekOnly());
        const catching = sandbox.canCatch(), refill = !held && nextBottle();
        const itemVisible = !cover && !seekOnly() && (held || catching || refill) && !(held?.heavy && sandbox.gripContact()?.helper);
        if (!itemUseHold.active) showTouchControl(touchItem, itemVisible,
          refill ? say('Ещё бутылку', 'Next bottle') : catching ? say('Лови','Catch') :
          held?.heavy ? say('Повернуть', 'Turn') : sandbox.canDraw() ? say('Рисовать', 'Draw') :
          held?.name === 'flashlight' ? say('Свет', 'Light') :
          held?.bottleFlip ? say('Подбросить', 'Flip') : say('Бросок', 'Throw'));
      }
    }
    if (itemAction?.kind === 'draw' && !cover && !wheel.open) {
      if (sandbox?.draw()) dirty = true;
    } else if (itemAction?.kind === 'erase' && !cover && !wheel.open) {
      if (sandbox?.erase()) dirty = true;
    } else sandbox?.stopDrawing();
    updateHuntActions(dt, clockDelta);
    if (touch && (!multiplayer || multiplayer.students) && time >= nextDoorCheck) {
      nextDoorCheck = time + 100;
      const task = multiplayer?.arena ? networkPanel() !== -1 || (multiplayer.mode === 'hunt' && multiplayer.game?.role === 'monitor')
        : hunt?.actionAt(camera.position);
      showTouchControl(touchHunt, huntUseHold.active || (task && !useDoorHold.active));
      const info = sandbox?.heldInfo();
      const light = lightAhead();
      const aim = seekOnly() ? null : sandbox?.aim();
      const spot = coverAhead();
      const hinge = !cover && !info && !aim && !spot && doorAhead();
      const usable = gripFurniture() || (!((multiplayer?.arena && !inSchoolLobby() && !networkSchool()) ||
        task || coverMotion || wheel.open || huntUseHold.active) && (cover || info || light || aim || hinge || spot));
      if (!useDoorHold.active) showTouchControl(touchDoor, usable, usable && (cover ? say('Выйти', 'Leave')
        : light ? say('Свет', 'Light')
        : info ? (info.heavy ? say('Держи', 'Holding') : say('Отпустить', 'Drop')) : aim ? (gripAccess(aim, multiplayer?.game, multiplayer?.self) === 'help' ? say('Помочь','Help')
            : gripAccess(aim, multiplayer?.game, multiplayer?.self) === 'busy' ? say('Занято','Busy')
            : aim.heavy ? say('Удерживай', 'Hold') : say('Поднять', 'Pick up'))
          : spot ? (multiplayer?.game?.role === 'seeker' ? say('Проверить', 'Search') : say('Укрытие', 'Hide')) : hinge && rc07 ? doorAction(hinge, true) : say('Дверь', 'Door')));
    }
    if (solo) {
      camera.updateMatrixWorld();
      const corridorBlocked = Boolean(cover || coverMotion || flying || ragdollActive() || monitorView || captureView ||
        perfRouteRun || !grounded || wheel.open || itemAction || solo.dancer);
      const walking = grounded && velocity.lengthSq() >= .12;
      const observerEligible = !corridorBlocked && velocity.lengthSq() <= 2.8 ** 2;
      if (solo.update(dt, camera, eye, clockDelta, observerEligible, walking, corridorBlocked, !document.hidden)) dirty = true;
    }
    if (hunt) {
      if (hunt.update(dt, clockDelta, camera.position, eye, velocity.length(), yaw, Boolean(cover && !coverMotion), Boolean(coverMotion && !coverMotion.leaving))) dirty = true;
      if (hunt.finished) {
        repairPanel.close();
        $('pad').hidden = true;
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    const dancer = solo?.dancer;
    if (dancer) {
      dancer.position.copy(camera.position).y -= eye;
      dancer.rotation.y = yaw;
    }
    syncPlayer(dt);
  }
  if (networkStopped() && multiplayer.caught) {
    player.root.visible = false;
  }
  if (multiplayer) updateMultiplayer(time, dt);
  if (monitorView && (!paused || multiplayer?.game?.phase === 'final')) {
    updateMonitorView(time, dt);
  }
  if (captureView?.network) advanceNetworkCapture(time);
  if ((hunt || multiplayer?.mode === 'hunt') && active && !paused && !document.hidden) {
    const signal = hunt ? soloHuntSignal(hunt, huntOutcome) : networkHuntSignal(multiplayer.game, multiplayer.caught);
    huntAudio.update(signal, prefs['reduced-capture'] || motionReduced());
    if (hunt) {
      huntLights.update(clockDelta, hunt.monitor.position, hunt.finished ? null : hunt.mode, motionReduced());
      setCorridorLampLoss(Math.round(huntLights.at(camera.position) * 16) / 16);
    }
  }
  if (updateEvening(clockDelta)) dirty=true;
  if (dirty) {
    const adaptive = adaptiveResolution;
    if (adaptive) {
      const play = active && !paused && !document.hidden && !captureView && !hunt?.capturing
        && !hunt?.finished && !networkStopped() && !coverMotion && !ragdollActive() && !solo?.dancer;
      const moved = !perfRouteRun && qualitySampling && time - qualityLastRender < 200 && (qualityPosition.distanceToSquared(camera.position) > .002 ** 2
        || Math.abs(yaw - qualityYaw) > .002 || Math.abs(pitch - qualityPitch) > .002);
      if (play && moved) {
        adaptive.begin(time - qualityLastRender, time, adaptiveCpuMs);
      } else if (qualitySampling) {
        adaptive.clear();
      }
      if (renderer.getPixelRatio() !== adaptive.scale) resize(adaptive.scale);
      qualitySampling = play;
      qualityLastRender = time;
      qualityPosition.copy(camera.position);
      qualityYaw = yaw;
      qualityPitch = pitch;
    }
    const measured = perfDiagnostics?.beforeRender(renderer, time, perfRouteRun?.view?.id);
    try { renderFrame(); }
    finally {
      adaptive?.end();
      if (measured) perfDiagnostics.afterRender(renderer);
      adaptiveCpuMs = cadenceStart === null ? undefined : performance.now() - cadenceStart;
    }
    dirty = false;
  }
  if (roomStream) {
    const playable = active && !paused && !document.hidden && !perfRouteRun && !captureView;
    roomStream.tick(time, camera.position, velocity, clockDelta * 1000,
      playable && (roomStream.deferredDetail || streamDetailsAllowed(prefs.quality)), playable && !monitorView && !multiplayer && !hunt);
  }
  frames++;
  if (time - last > 650) {
    if (prefs.counter) $('fps').textContent = Math.round(frames * 1000 / (time - last)) + ' FPS';
    last = time;
    frames = 0;
  }
  perfDiagnostics?.endFrame();
}
