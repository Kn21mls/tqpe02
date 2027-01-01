import {currentRoomMap, v108RoomMap, selectRoomMap, isV108RoomPage} from './room-map-version.js';
import {initialRenderQuality, renderQuality} from './render-quality.js';
import {resolvePotatoOutput} from './perf-output-probe.js';
import {openLoadingPlane} from './loading-plane.js';
import {createHud} from './hud.js';
import {createHuntRecords} from './hunt-nights.js';
import {huntEnding, nightBrief} from './hunt-ending.js';
import {createLoadProgress} from './load-progress.js';
import {countUsage} from './usage.js';
import {playPhoneSound, playRoundFeedback, setSchoolAudioMix, unlockSchoolAudio} from './school-audio.js';
import {mountSoundMix, readSoundMix} from './sound-mix.js';
import {readyToLeave, receiveEarlyFiles} from './early-files.js';
import {initMenu, setMenuSoundMix, titleLobby} from './menu.js';
import {cancelSchoolWarmup, loadSchoolMap, warmSchoolGeometry} from './school-map.js';
import {createRoom} from './multiplayer.js';
import {probeOperatorsCapability, readRoomCode} from './room-service.js';
import {createServerRoom, discoverRoomService} from './lan-room.js';
import {roomCodePattern} from './room-code.js';
import {gameModes as modeCards, offeredModes, roomModeAvailable} from './game-modes.js';
import {gameCopy, lanResultTitle} from './game-copy.js';
import {localizeControls, panelTitle} from './game-controls.js';
import {localizeSettings, qualityDescription} from './settings-copy.js';
import {mountHudPreferences, readHudPreferences} from './hud-preferences.js';
import {watchPhoneUpright} from './gameplay-orientation.js';
import {bindingLabel, keyHint, loadBindings} from './key-bindings.js';
import {mountBindings} from './bindings-ui.js';
import {createRpsHud} from './rps-hud.js';
import {createOperatorsHud} from './operators-hud.js';
import {mountGameGuide} from './onboarding.js';
import {createRoomFeedback, roomFeedbackCopy} from './room-feedback.js';
import {createModeAudioFeedback} from './mode-audio-feedback.js';
import {circuitLabel, circuitStart} from './chaos-circuit-hud.js';

const rc07 = typeof NIS_RC07 !== 'undefined' && NIS_RC07;
const newRoomClient = rc07 && document.body.dataset.roomMap === 'current';
const localOnly = rc07 && !newRoomClient;
const v108Room = isV108RoomPage();
const roomMap = v108Room ? 'v108' : newRoomClient ? 'rc07' : 'legacy';
const roomMapHandoff = 'nis-current-room-launch-v1';
const $ = id => document.getElementById(id);
const guide = mountGameGuide($('tour'), $('options'));
const currentPlayerName = () => null; // Guests only: the old photo-report profile is gone from the menu.
const defaultSensitivity = 100;
const prefs = {sensitivity: defaultSensitivity, touchSensitivity: defaultSensitivity, quality: initialRenderQuality(rc07, navigator), 'potato-output': 'direct', brightness: 100, fov: 64, film: true, counter: false, effects: true, 'stride-camera': true, 'reduced-capture': false, 'school-audio': true, 'player-nameplates': true};
try { Object.assign(prefs, JSON.parse(localStorage.tapeSettings || '{}')); } catch {}
// Saved copies of the former default view move to the new one; a chosen angle stays.
if (prefs.view !== 2) { if (prefs.fov === 72) prefs.fov = 64; prefs.view = 2; }
// Ignore old visual-effect values in all game modes.
prefs.effects = false;
function savePrefs() {
  try { localStorage.tapeSettings = JSON.stringify(prefs); } catch {}
}
prefs.sensitivity = Number.isFinite(prefs.sensitivity)
  ? Math.max(25, Math.min(250, Math.round(prefs.sensitivity / 5) * 5))
  : defaultSensitivity;
prefs.touchSensitivity = Number.isFinite(prefs.touchSensitivity)
  ? Math.max(25, Math.min(250, Math.round(prefs.touchSensitivity / 5) * 5))
  : defaultSensitivity;
prefs.brightness = Number.isFinite(prefs.brightness) ? Math.max(70, Math.min(200, prefs.brightness)) : 100;
prefs['potato-output'] = resolvePotatoOutput(prefs['potato-output']);
loadBindings(prefs.keys);
Object.assign(prefs, readHudPreferences(prefs));
prefs.soundMix = readSoundMix(prefs.soundMix);
const localizeSoundMix = mountSoundMix($('options').querySelector('.settings-board'), prefs, () => {
  setSchoolAudioMix(prefs.soundMix);
  setMenuSoundMix(prefs.soundMix);
  savePrefs();
});
const localizeHudPreferences = mountHudPreferences($('options').querySelector('.settings-board'), $('tour'), prefs, () => {
  savePrefs();
  tour?.configure({...prefs, language: area === 'reports' ? 'ru' : gameLanguage});
});

let tour, entryButton, entryPlace;
let session = 0, schoolPrepared = false;
let preparedScene;
let gameLanguage = 'ru';
try { if (localStorage.getItem('nisLanguage') === 'en') gameLanguage = 'en'; } catch {}
let area = 'play';
let gameActive = false;
const pauseUprightPhone = watchPhoneUpright(() => {
  if ($('tour').classList.contains('live-view')) tour?.pause();
});
let room, roomStatus = '', roomGuest = false;
let roomService, roomMax, inviteUrl = '', roomCode = '', roomSnapshot, roomSelf, roomLatency, roomMode, preparingRoom = false;
const linkedMode = new URLSearchParams(location.search).get('play-mode');
let selectedMode = Object.hasOwn(modeCards, linkedMode) ? linkedMode : 'free';
let discoveryRequest, discoveryStatus = '';
let copiedUntil = 0, copyFailedUntil = 0;
let roomAttempt = 0, roomCodeInvalid = false, retryRoomCode = '';
const roomFeedback = createRoomFeedback(renderRoom);
const roundAudioFeedback = createModeAudioFeedback();
const gameLinkNotice = $('room-game-status');
// The match notice belongs to the game, not to old persistent web chrome.
$('tour').append(gameLinkNotice);
const initialRoomCode = localOnly ? null : readRoomCode(new URLSearchParams(location.search).get('room'));
if (initialRoomCode) {
  $('room-code').value = initialRoomCode;
  roomStatus = 'room-invited';
}
const joinCancel = Object.assign(document.createElement('button'), {
  id: 'cancel-join-room', className: 'ghost ghost-exit', type: 'button', hidden: true,
});
$('join-room-submit').after(joinCancel);
const rpsHud = createRpsHud($('school-room'), (action, data) => room?.command('rps', {action, ...data}));
function renderRps(snapshot = roomSnapshot, self = roomSelf) {
  rpsHud.update({snapshot, self, language: gameLanguage,
    active: area === 'multiplayer' && roomStatus === 'room-lan-ready'});
}
const operatorsHud = createOperatorsHud($('school-room'),
  (type, data) => room?.command('operators-' + type, {...data, round:roomSnapshot?.game?.round}),
  frame => tour?.setOperatorsReplayFrame(frame), playPhoneSound, () => tour?.faceScreen());
let operatorsProbe = null, operatorsRetryAt = 0, operatorsAvailability = 'unavailable';
// Seek against bots: a room inside this page. It stands in for the service meanwhile.
let onlineService, practising = false, practiceBegun = false;
let serviceReady, serviceState = localOnly ? 'missing' : 'checking';
function refreshOperatorsCapability(creation = null) {
  const info = roomService;
  // The destination page discovers its service while the creation is already
  // pending. Only this exact attempt may use the result during that window.
  const blocked = () => room || (creation === null ? preparingRoom : !preparingRoom || creation !== roomAttempt);
  if (info?.kind !== 'online' || !info.listingURL || blocked() ||
      operatorsProbe || performance.now() < operatorsRetryAt) return;
  // Retry when the player selects Operators. A previously successful check
  // must not leave the button enabled after a Worker rollback. Never change
  // mode availability underneath an ongoing or opening room.
  operatorsProbe = probeOperatorsCapability(info).then(state => {
    if (roomService !== info || blocked()) return;
    operatorsAvailability = state;
    const supported = state === 'supported';
    if (supported !== info.modes.includes('operators')) {
      const modes = supported ? [...info.modes, 'operators'] : info.modes.filter(mode => mode !== 'operators');
      roomService = {...info, modes};
    }
  }).finally(() => {
    operatorsProbe = null;
    operatorsRetryAt = performance.now() + 2000;
    updateModeCard();
    renderRoom();
  });
  updateModeCard();
  renderRoom();
  return operatorsProbe;
}
function findRoomService(retry = false) {
  if (localOnly) return Promise.resolve(null);
  if (serviceReady && !(retry && serviceState === 'missing')) return serviceReady;
  serviceState = 'checking';
  serviceReady = discoverRoomService().then(info => {
    if (practising) onlineService = info;
    else roomService = info;
    serviceState = info ? 'ready' : 'missing';
    refreshOperatorsCapability();
    updateModeCard();
    $('start-solo').textContent = info ? gameCopy[gameLanguage].startSolo : gameCopy[gameLanguage].start;
    renderRoom();
  });
  return serviceReady;
}
findRoomService();

function roomAvailability(mode) {
  if (roomModeAvailable(mode, roomService?.modes)) return 'supported';
  if (serviceState === 'checking' || (mode === 'operators' && operatorsProbe)) return 'checking';
  if (mode === 'operators' && roomService?.kind === 'online') return operatorsAvailability;
  return roomService ? 'unavailable' : 'missing';
}

function roomAvailabilityHint(copy, mode) {
  if (mode === 'free') return copy.freeSoloOnly;
  switch (roomAvailability(mode)) {
    case 'checking': return mode === 'operators' ? copy.operatorsChecking : copy.roomChecking;
    case 'legacy': return copy.operatorsLegacy;
    case 'unreachable': return copy.operatorsUnreachable;
    case 'missing': return copy.roomServiceMissing;
    default: return mode === 'operators' ? copy.operatorsUnavailable : copy['room-mode'];
  }
}

function renderRoom() {
  renderRps();
  operatorsHud.update(area === 'multiplayer' ? roomSnapshot : null, roomSelf, gameLanguage);
  const copy = gameCopy[gameLanguage];
  const networkMode = roomMode ?? selectedMode;
  const available = roomService ? roomModeAvailable(networkMode, roomService.modes) : networkMode === 'free' && serviceState !== 'checking';
  const details = roomSnapshot ? copy.lanHeads + ' ' + roomSnapshot.players.length + '/' + roomMax
    + (roomLatency != null ? ' · ' + roomLatency + (gameLanguage === 'en' ? ' ms' : ' мс') : '') : '';
  const online = roomService?.kind === 'online';
  $('room-title').textContent = practising ? copy.seekPractice : online ? (roomService.localPreview ? copy.localRoomTitle : copy.onlineRoomTitle)
    : roomService ? copy.lanTitle : copy.roomTitle;
  if (area === 'play') titleLobby();
  $('room-note').textContent = practising ? copy.seekIntro : online ? (roomService.localPreview ? copy.localRoomNote : copy.onlineRoomNote)
    : roomService ? copy.lanNote : copy.roomNote;
  $('create-room').textContent = roomService ? copy.lanCreate : copy.roomCreate;
  $('practice-room').hidden = localOnly || selectedMode !== 'seek' || Boolean(room || preparingRoom);
  $('practice-room').textContent = copy.seekPractice;
  const match = roomSnapshot?.game;
  const coordinated = typeof match?.round === 'number';
  const owner = Boolean(roomSelf && roomSnapshot?.owner === roomSelf);
  const canStart = Boolean(roomSnapshot?.players.length >= 2);
  const lobbyStatus = coordinated && roomStatus === 'room-lan-ready' && match.phase === 'wait'
    ? canStart ? (owner ? copy['room-lan-ready'] : copy.lanWait) : copy.lanMinimum : '';
  const feedback = roomFeedback.state;
  const startPending = feedback === 'start-pending';
  const brief = roomFeedbackCopy[gameLanguage][feedback] ?? '';
  const joining = $('screen-room').dataset.tab === 'join';
  const joinOnlyStatus = ['room-code-invalid', 'room-invited'].includes(roomStatus);
  const status = brief || lobbyStatus || (!joinOnlyStatus || joining ? copy[roomStatus] : '') || (joining ? copy.roomJoinHint
    : !available ? roomAvailabilityHint(copy, networkMode)
    : networkMode === 'operators' ? copy.operatorsInviteOnly : '');
  const roster = roomSnapshot?.players.map(({id, name}, index) =>
    (name || copy.guest + ' ' + (index + 1)) + (id === roomSnapshot.owner ? ' ★' : '')).join(' · ') ?? '';
  $('room-roster').hidden = !inviteUrl || !roster;
  if ($('room-roster').textContent !== roster) $('room-roster').textContent = roster;
  const lobbyNotice = $('room-status');
  const lobbyText = [status, details].filter(Boolean).join(' · ');
  if (lobbyNotice.textContent !== lobbyText) lobbyNotice.textContent = lobbyText;
  if (lobbyNotice.dataset.state !== roomStatus) lobbyNotice.dataset.state = roomStatus;
  const gameText = brief || (['room-lan-lost', 'room-disconnected', 'room-server', 'room-network'].includes(roomStatus) ? copy[roomStatus] : '');
  const linkState = feedback || roomStatus;
  if (gameLinkNotice.textContent !== gameText) gameLinkNotice.textContent = gameText;
  if (gameLinkNotice.dataset.state !== linkState) gameLinkNotice.dataset.state = linkState;
  gameLinkNotice.hidden = area !== 'multiplayer' || !gameText;
  const canDiscover = Boolean(roomService?.listingURL && !room && !preparingRoom &&
    selectedMode !== 'operators' && roomModeAvailable(selectedMode, roomService.modes));
  $('room-options').hidden = !canDiscover;
  $('room-first-caught-row').hidden = selectedMode !== 'hunt';
  $('room-discovery').hidden = !canDiscover;
  $('room-list-status').textContent = copy[discoveryStatus] ?? '';
  $('create-room').disabled = Boolean(room || preparingRoom || !available);
  $('join-room-submit').disabled = Boolean(room || preparingRoom);
  $('join-room').setAttribute('aria-busy', String(Boolean((room || preparingRoom) && roomGuest && !roomCode)));
  if (roomCodeInvalid) $('room-code').setAttribute('aria-invalid', 'true');
  else $('room-code').removeAttribute('aria-invalid');
  $('room-code').setAttribute('aria-describedby', 'room-status');
  $('cancel-room').hidden = !room && !preparingRoom;
  joinCancel.hidden = !room && !preparingRoom;
  joinCancel.textContent = copy.roomCancel;
  $('room-invite').hidden = !room || !roomCode;
  $('enter-lan').hidden = !inviteUrl || !roomSnapshot || roomStatus !== 'room-lan-ready' ||
    (coordinated && (!owner || !['wait', 'final'].includes(match.phase)));
  $('enter-lan').disabled = coordinated && (!canStart || startPending);
  $('enter-lan').textContent = coordinated ? copy.lanStart : copy.lanEnter;
  $('room-invite-link').hidden = !inviteUrl;
  $('room-qr').hidden = !inviteUrl || !$('room-qr').hasAttribute('src');
  $('room-qr').alt = copy.lanQr;
  const schoolLobby = area === 'multiplayer' && match?.phase === 'wait' && Boolean(match.lobbySpawn);
  $('school-room').hidden = area !== 'multiplayer' || !(roomCode || practising) || !roomService;
  $('school-room').dataset.phase = match?.phase ?? '';
  $('school-room-mode').textContent = copy[modeCards[networkMode]?.title] || copy.roomTitle;
  const showCode = !!roomCode && schoolLobby;
  $('school-room-code').hidden = !showCode;
  $('school-room-code').textContent = showCode ? roomCode : '';
  const failure = Date.now() < copyFailedUntil;
  $('school-room-code').setAttribute('aria-label', copy.lanRoomCode);
  const playerCount = roomSnapshot ? `${copy.lanHeads} ${roomSnapshot.players.length}/${roomMax}` : '';
  $('school-room-status').textContent = schoolLobby ? `${copy.lanWaitingPlayers} · ${playerCount}` : playerCount;
  $('school-room-start').hidden = !schoolLobby || !owner;
  $('school-room-start').disabled = !canStart || startPending || roomStatus !== 'room-lan-ready';
  $('school-room-start').textContent = copy.lanStart;
  $('game-invite').hidden = !showCode || !inviteUrl || area !== 'multiplayer';
  const copied = Date.now() < copiedUntil;
  $('copy-game-invite').textContent = failure ? copy.roomCopyManual : copied ? copy.lanCopied : copy.lanCopy;
  $('copy-room').textContent = failure ? copy.roomCopyManual : inviteUrl ? (copied ? copy.lanCopied : copy.lanCopy) : (copied ? copy.roomCopied : copy.roomCopy);
}

function clearRoomDetails() {
  roundAudioFeedback.clear();
  cancelSchoolWarmup();
  inviteUrl = '';
  copiedUntil = 0;
  copyFailedUntil = 0;
  roomCode = '';
  roomMax = null;
  $('room-qr').removeAttribute('src');
  roomSnapshot = roomSelf = roomLatency = roomMode = null;
}

function closeRoom() {
  room?.close();
  room = null;
  roomStatus = '';
  preparingRoom = false;
  roomAttempt++;
  clearRoomDetails();
  roomFeedback.clear();
  if (practising) {
    practising = false;
    roomService = onlineService;
  }
  renderRoom();
}

// Nobody else is needed: the others are bots, and the round starts by itself.
async function startPractice() {
  if (localOnly || room || preparingRoom) return;
  if (!v108Room) return openOtherRoomPage('/room-305/online.html?school=v108', 'seek', undefined, {practice:true});
  resetDiscovery();
  selectedMode = 'seek';
  preparingRoom = true;
  roomGuest = false;
  roomStatus = 'room-starting';
  const attempt = ++roomAttempt;
  renderRoom();
  try {
    const [map, {openSeekPractice}] = await Promise.all([loadSchoolMap(), import('./seek-practice.js'), findRoomService()]);
    if (map.version !== v108RoomMap) throw Error('Bots do not know this school');
    const {open} = await openSeekPractice({map, collision: () => tour.stillCollision(),
      name: i => gameCopy[gameLanguage].botName + ' ' + i});
    if (!preparingRoom || attempt !== roomAttempt) return;
    onlineService = roomService;
    practising = true;
    practiceBegun = preparingRoom = false;
    roomService = {kind:'practice', modes:['seek'], base:location.origin, open};
    await startRoom(undefined, true);
  } catch (error) {
    if (attempt !== roomAttempt) return;
    console.warn('No bots', error);
    closeRoom();
    roomStatus = 'room-practice';
    renderRoom();
  }
}

// Rooms on the current map live on their own page. It carries on from there.
function openOtherRoomPage(path, mode, code, more) {
  const url = new URL(path, location.origin);
  url.hash = 'play';
  url.searchParams.set('play-mode', mode);
  url.searchParams.set('entry', code ? 'join' : 'create');
  if (code) url.searchParams.set('room', code);
  try {
    sessionStorage.setItem(roomMapHandoff, JSON.stringify({
      path:url.pathname, code:code || '', until:Date.now()+15000,
      capacity:$('room-capacity').value, published:$('room-public').checked,
      firstCaught:$('room-first-caught').checked, ...more,
    }));
  } catch {} // Players can submit the pre-selected form manually.
  location.assign(url.href);
}

function enterLan() {
  if (!room || roomStatus !== 'room-lan-ready') return;
  if (prefs['school-audio']) unlockSchoolAudio();
  if (roomMode === 'free') {
    enterLanView();
  } else if (roomSnapshot?.owner === roomSelf && roomSnapshot?.players.length >= 2) {
    roomFeedback.start(roomSnapshot.game, () => room.command('start'));
  }
}

function enterLanView() {
  location.hash = 'multiplayer';
}

async function startRoom(code, transferred = false) {
  if (localOnly) return;
  if (room || preparingRoom) return;
  resetDiscovery();
  retryRoomCode = '';
  roomFeedback.clear();
  const attempt = ++roomAttempt;
  const chosenMode = selectedMode;
  preparingRoom = true;
  roomGuest = Boolean(code);
  roomStatus = 'room-starting';
  renderRoom();
  await findRoomService();
  if (!preparingRoom || attempt !== roomAttempt) return;
  if (transferred && !code && chosenMode === 'operators') {
    await refreshOperatorsCapability(attempt);
    if (!preparingRoom || attempt !== roomAttempt) return;
  }
  if (!code && (roomService ? !roomModeAvailable(chosenMode, roomService.modes) : chosenMode !== 'free')) {
    preparingRoom = false;
    roomStatus = '';
    renderRoom();
    return;
  }
  if (roomService && !transferred) {
    const selectedMap = await selectRoomMap(roomService, code);
    if (!preparingRoom || attempt !== roomAttempt) return;
    if (selectedMap !== roomMap) {
      const page = selectedMap === 'v108' ? '/room-305/online.html?school=v108'
        : selectedMap === 'rc07' ? '/room-305/online.html' : '/index.html';
      openOtherRoomPage(page, chosenMode, code);
      return;
    }
  }
  let next, map;
  function onCode(invite, link = '', mode, capacity) {
    if (room !== next || (code && !link)) return;
    roomMax = capacity;
    if (practising) return; // Nobody can be invited here.
    roomCode = invite;
    inviteUrl = link;
    // A valid welcome from the configured authority can beat the menu probe.
    if (link && code && mode === 'operators' && !roomService.modes.includes(mode)) {
      roomService = {...roomService, modes:[...roomService.modes, mode]};
    }
    if (link && !roomModeAvailable(mode, roomService?.modes)) {
      closeRoom();
      roomStatus = 'room-mode';
      renderRoom();
      return;
    }
    if (mode && mode !== roomMode) roomMode = mode;
    if (mode && mode !== selectedMode) {
      selectedMode = mode;
      updateModeCard();
    }
    // Preserve the grouping on invitations from older rooms.
    $('room-invite-code').replaceChildren(...[invite.slice(0, 5), invite.slice(5)].filter(Boolean).map(part => {
      const group = document.createElement('span');
      group.textContent = part;
      return group;
    }));
    if (link) {
      for (const id of ['room-invite-link','game-invite-link']) {
        $(id).href = link;
        $(id).textContent = link;
      }
      // The browser encodes the very same invite the player can copy, regardless of transport.
      import('./room-qr.js').then(({inviteImage}) => inviteImage(link)).then(src => {
        if (room !== next || inviteUrl !== link) return;
        $('room-qr').src = src;
        $('room-qr').hidden = false;
      }).catch(() => { /* The link and manual code are always available. */ });
      if (!schoolPrepared && !newRoomClient) warmSchoolGeometry(map.geometry);
    }
    roomStatus = 'room-waiting';
    renderRoom();
  }
  function onStatus(status) {
    if (room !== next) return;
    roomStatus = status;
    if (status === 'room-reconnecting' || status === 'room-disconnected') tour?.releaseFurnitureGrip?.();
    if (status === 'room-reconnecting') {
      roundAudioFeedback.clear();
      roomFeedback.reconnecting();
    }
    if (status === 'room-connected') {
      location.hash = 'multiplayer';
    } else if (status !== 'room-reconnecting' && status !== 'room-lan-ready') {
      if (roomService && status === 'room-disconnected') {
        roomStatus = 'room-lan-lost';
        if (area === 'multiplayer') retryRoomCode = roomCode;
      }
      roomFeedback.clear();
      room = null;
      clearRoomDetails();
      tour?.remotePose(null);
      tour?.remoteSnapshot(null, null);
    }
    renderRoom();
  }
  try {
    roomMode = roomService ? chosenMode : 'free';
    next = roomService ? createServerRoom(roomService, {onCode, onStatus, onSnapshot(snapshot, self, latency) {
      if (room !== next) return;
      const lobbyChanged = !roomSnapshot
        || roomSnapshot.owner !== snapshot.owner || roomSnapshot.mode !== snapshot.mode
        || roomSnapshot.game?.phase !== snapshot.game?.phase || roomLatency !== latency
        || roomSnapshot.players.length !== snapshot.players.length
        || snapshot.players.some((player, index) => player.id !== roomSnapshot.players[index].id);
      roomSnapshot = snapshot;
      roomSelf = self;
      roomLatency = latency;
      roomMode = snapshot.mode;
      roomFeedback.onSnapshot(snapshot.game);
      if (area === 'multiplayer') {
        // Consume confirmed transitions even when muted so unmuting cannot
        // replay a stale score. This monitor reads only public HUD facts.
        const audioCue = roundAudioFeedback.update(snapshot, self);
        if (audioCue) playRoundFeedback(audioCue);
      } else roundAudioFeedback.clear();
      if (area === 'multiplayer') {
        tour?.remoteSnapshot(snapshot, self);
        updateLanHud(snapshot, self);
        renderRps(snapshot, self);
      } else if ((code && roomMode === 'free') || snapshot.game?.lobbySpawn || (snapshot.game?.spawn && snapshot.game.phase === 'loading')) {
        enterLanView();
      }
      if (lobbyChanged) renderRoom();
      if (practising && !practiceBegun && snapshot.players.length > 1) {
        practiceBegun = true;
        enterLan();
      }
    }, onEvent(event, self) {
      if (room === next && area === 'multiplayer') {
        if (event.action === 'operators-clip') operatorsHud.clip(event);
        else tour?.remoteEvent(event, self);
      }
    }}) : createRoom({onCode, onStatus,
      onPose(pose) { if (room === next && area === 'multiplayer') tour?.remotePose(pose); }
    });
    preparingRoom = false;
    room = next;
    renderRoom();
    map = await loadSchoolMap();
    const requestedMode = roomMode;
    if (room === next) next.start(map.version, code, {
      ...(roomService?.zoneRevision ? {zoneRevision: roomService.zoneRevision} : {}),
      ...(newRoomClient && [currentRoomMap,v108RoomMap].includes(map.version) ? {mapVersion:map.version} : {}),
      mode: requestedMode, name: currentPlayerName(), capacity: requestedMode === 'operators' ? modeCards.operators.maxPlayers : Number($('room-capacity').value),
      public: requestedMode !== 'operators' && $('room-public').checked,
      firstCaughtLeads: requestedMode === 'hunt' && $('room-first-caught').checked,
    });
  } catch {
    if (next && room !== next) return;
    closeRoom();
    roomStatus = 'room-server';
    renderRoom();
  }
}

function resetDiscovery() {
  discoveryRequest?.abort();
  discoveryRequest = null;
  discoveryStatus = '';
  $('room-list').replaceChildren();
}

async function findRooms(quick) {
  if (localOnly) return;
  if (!roomService?.listingURL || room || preparingRoom) return;
  resetDiscovery();
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 8000);
  discoveryRequest = request;
  discoveryStatus = 'roomListLoading';
  renderRoom();
  try {
    const url = new URL(roomService.listingURL);
    url.searchParams.set('mode', selectedMode);
    const response = await fetch(url, {signal: request.signal, cache: 'no-store'});
    if (!response.ok) throw new Error('Room list unavailable');
    const {rooms} = await response.json();
    if (discoveryRequest !== request) return;
    const found = rooms.filter(item => typeof item.code === 'string' && roomCodePattern.test(item.code) && item.mode === selectedMode &&
      Number.isInteger(item.players) && item.players > 0 && [8, 12].includes(item.capacity) &&
      item.players < item.capacity);
    if (quick && found.length) {
      startRoom(found[0].code);
      return;
    }
    for (const item of found) {
      const row = document.createElement('li');
      const join = document.createElement('button');
      join.type = 'button';
      join.className = 'ghost';
      join.textContent = item.code + ' · ' + item.players + '/' + item.capacity;
      join.onclick = () => startRoom(item.code);
      row.append(join);
      $('room-list').append(row);
    }
    discoveryStatus = found.length ? '' : 'roomListEmpty';
  } catch {
    if (discoveryRequest === request) discoveryStatus = 'room-server';
  } finally {
    clearTimeout(timeout);
    if (discoveryRequest === request) {
      discoveryRequest = null;
      renderRoom();
    }
  }
}

$('show-rooms').onclick = () => findRooms(false);
$('quick-room').onclick = () => findRooms(true);
$('create-room').onclick = () => startRoom();
$('practice-room').onclick = startPractice;
$('cancel-room').onclick = joinCancel.onclick = closeRoom;
$('enter-lan').onclick = enterLan;
$('school-room-start').onclick = () => {
  // Reuse this click for the camera; the later server snapshot has no gesture.
  if (!$('school-room-start').disabled) tour?.captureMouse();
  enterLan();
};
$('room-code').addEventListener('paste', event => {
  const code = readRoomCode(event.clipboardData?.getData('text/plain'));
  if (!code) return;
  event.preventDefault();
  $('room-code').value = code;
  $('room-code').dispatchEvent(new Event('input', {bubbles: true}));
});
$('room-code').addEventListener('input', () => {
  if (!roomCodeInvalid && !['room-invited', 'room-unavailable', 'room-code-invalid'].includes(roomStatus)) return;
  roomCodeInvalid = false;
  roomStatus = '';
  renderRoom();
});
$('join-room').noValidate = true;
$('join-room').onsubmit = event => {
  event.preventDefault();
  const field = $('room-code');
  const code = readRoomCode(field.value);
  roomCodeInvalid = !code;
  if (!code) {
    roomStatus = 'room-code-invalid';
    renderRoom();
    field.focus();
    return;
  }
  field.value = code;
  startRoom(code);
};
async function copyRoom(target, value, codeOnly = false) {
  if (!value) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(value);
    copied = true;
  } catch {
    const range = document.createRange();
    const selection = window.getSelection();
    if (selection) {
      range.selectNodeContents(target);
      selection.removeAllRanges();
      selection.addRange(range);
      try { copied = document.execCommand('copy'); } catch {}
      if (copied) selection.removeAllRanges();
    }
  }
  if ((codeOnly ? roomCode : inviteUrl || roomCode) !== value) return;
  const until = Date.now() + 2200;
  if (codeOnly) {
    const key = copied ? 'roomCopied' : 'roomCopyManual';
    target.title = gameCopy[gameLanguage][key];
    target.setAttribute('aria-label', gameCopy[gameLanguage][key]);
    setTimeout(() => {
      if (roomCode !== value) return;
      target.removeAttribute('title');
      target.setAttribute('aria-label', gameCopy[gameLanguage].lanRoomCode);
    }, 2200);
  } else {
    copiedUntil = copied ? until : 0;
    copyFailedUntil = copied ? 0 : until;
    renderRoom();
    setTimeout(renderRoom, 2200);
  }
}
$('school-room-code').onclick = () => copyRoom($('school-room-code'), roomCode, true);
$('copy-room').onclick = () => copyRoom($(inviteUrl ? 'room-invite-link' : 'room-invite-code'), inviteUrl || roomCode);
$('copy-game-invite').onclick = () => copyRoom($('game-invite-link'), inviteUrl);
$('screen-room').addEventListener('nis:room-tab', renderRoom);

function updateGameProfile() {
  const copy = gameCopy[gameLanguage];
  const name = currentPlayerName();
  $('game-profile').textContent = name ? copy.player + ' · ' + name : copy.guest;
}
window.addEventListener('nis-profile-change', updateGameProfile);

let huntHud;
let huntChasing = false, huntNight = 0, huntEnd = null;
const huntRecords = createHuntRecords();

function networkModeIntro(copy, mode) {
  if (mode === 'seek' && roomService?.seekSearch) return copy.seekSearchIntro;
  if (mode === 'chaos' && roomService?.chaosCircuit) return copy.chaosCircuitIntro;
  if (mode === 'operators' && roomService?.operatorsAssignment) return copy.operatorsAssignmentIntro;
  return copy[modeCards[mode]?.intro];
}

function updateModeCard() {
  const copy = gameCopy[gameLanguage];
  const card = modeCards[selectedMode];
  const network = roomModeAvailable(selectedMode, roomService?.modes);
  const count = card.solo && !network ? '1' : (card.solo ? 1 : card.minPlayers) + '–' + card.maxPlayers;
  $('mode-title').textContent = copy[card.title];
  $('solo-intro').textContent = card.multiplayer && !card.solo && !network
    ? roomAvailabilityHint(copy, selectedMode)
    : networkModeIntro(copy, selectedMode);
  $('selected-mode-number').textContent = copy.modeLabel.replace('01', '0' + ((offeredModes.indexOf(selectedMode) + 1) || offeredModes.length + 1));
  $('mode-opposition').hidden = selectedMode !== 'hunt';
  $('mode-player-count').textContent = count === '1' ? copy.factPlayers : copy.lanHeads + ' ' + count;
  $('selected-mode-time').textContent = selectedMode === 'chaos' && roomService?.chaosCircuit
    ? '2 × 45 ' + copy.huntSeconds : card.duration ? copy[card.duration] : card.seconds ? card.seconds + (gameLanguage === 'en' ? ' s' : ' с') : '';
  $('start-solo').hidden = !card.solo;
  $('start-room').hidden = !network;
  $('start-room').textContent = copy.lanCreate;
  document.querySelector('.mode-meta .ready').hidden = !card.solo && !network;
  for (const [mode, definition] of Object.entries(modeCards)) {
    const button = $('mode-' + mode);
    const selected = mode === selectedMode;
    button.classList.toggle('is-active', selected);
    button.classList.toggle('is-locked', !definition.solo && !roomModeAvailable(mode, roomService?.modes));
    button.setAttribute('aria-pressed', String(selected));
    const availability = roomAvailability(mode);
    if (button.dataset.availability !== availability) button.dataset.availability = availability;
  }
}

const seekSearchHints = {
  ru: {
    seeker: 'Повернись к игроку и подойди вплотную. Проверяй шкафчики. Остановись, чтобы прислушаться.',
    hider: 'Спрячься. Брось обманку на ходу или замри в укрытии, когда тебя слушают.',
    spectator: 'Ты видишь только ищущего. В следующем раунде роли сменятся.',
  },
  en: {
    seeker: 'Face players and close in. Check lockers. Stop to listen.',
    hider: 'Hide. Toss a decoy on the move or hold still in cover when the seeker listens.',
    spectator: 'You can only see the seeker. Roles rotate next round.',
  },
};
let previousLanHud = {};
function updateLanHud(snapshot, self) {
  if (snapshot.mode === 'operators') { operatorsHud.update(snapshot, self, gameLanguage); return; }
  if (!huntHud || !snapshot.game?.phase || tour?.capturePlaying()) return;
  const {game} = snapshot;
  const copy = gameCopy[gameLanguage];
  const role = game.seekWatching || game.caught.includes(self) ? 'spectator' : game.role;
  const changedRound = game.round !== previousLanHud.round;
  if (changedRound || role !== previousLanHud.role || game.team !== previousLanHud.team ||
      (game.chaosCircuit && game.phase === 'prep' && previousLanHud.phase !== 'prep')) {
    huntHud.setMode({mode: snapshot.mode, role});
    if (role && snapshot.mode !== 'chaos') huntHud.showRole(role, currentPlayerName() || copy.guest,
      game.seekSearch ? seekSearchHints[gameLanguage][role] : '');
    if (game.team) huntHud.toast(copy.chaosTeams[game.team]);
  }
  if (changedRound || game.phase !== previousLanHud.phase || game.seconds !== previousLanHud.seconds) {
    huntHud.setCountdown(['wait', 'loading', 'final'].includes(game.phase) ? undefined : {
      phase: snapshot.mode === 'seek' && game.phase === 'round' ? 'search' : game.phase,
      seconds: game.seconds,
    });
    if (game.phase === 'loading') huntHud.toast(copy.lanLoading);
  }
  if (game.nearby !== previousLanHud.nearby) huntHud.setNearby(game.nearby);
  const promptDetail = lanPrompt(snapshot, game, role, copy);
  // The contextual Use prompt takes precedence near a locker. Keep the
  // short reaction window legible there, too, even without sound.
  if (game.seekCue && game.seekCue !== previousLanHud.seekCue && promptDetail) {
    huntHud.toast([promptDetail.key, promptDetail.action].filter(Boolean).join(' · '), 2300);
  }
  previousLanHud.seekCue = game.seekCue;
  const prompt = promptDetail ? promptDetail.key + promptDetail.action : '';
  if (prompt !== previousLanHud.prompt) huntHud.setPrompt(promptDetail);
  if (snapshot.mode === 'hunt' && (String(game.done) !== previousLanHud.done || role !== previousLanHud.role ||
      game.panels !== previousLanHud.panels || game.quota !== previousLanHud.quota)) {
    huntHud.setTasks(role === 'student' ? Array.from({length: game.panels ?? 3},
      (_, index) => ({label: taskName(copy, index), done: game.done.includes(index)})) : [], game.quota);
  }
  if (snapshot.mode === 'hunt' && role !== previousLanHud.role) {
    $('hunt-use').textContent = role === 'monitor' ? copy.huntUseMonitor : role === 'spectator' ? copy.huntUseCaught : copy.huntUseShort;
    $('hunt-ability').textContent = role === 'monitor' ? copy.huntAbilityMonitor : copy.huntAbilityCaught;
  }
  const switchedLeg = game.chaosCircuit?.lap !== previousLanHud.chaosCircuit?.lap;
  if (game.phase !== 'wait' && snapshot.mode === 'chaos' && (changedRound || switchedLeg || game.phase !== previousLanHud.phase || game.blue !== previousLanHud.blue || game.red !== previousLanHud.red)) {
    if (game.chaosCircuit && game.phase === 'round' && (switchedLeg || previousLanHud.phase !== 'round'))
      huntHud.toast(circuitStart(game.chaosCircuit, gameLanguage));
    const label = game.chaosCircuit ? circuitLabel(game.chaosCircuit,gameLanguage)
      : Number.isInteger(game.chaosDelivery) ? copy.chaosDeliveryTarget.replace('{n}', game.chaosDelivery + 1)
      : Number.isInteger(game.chaosCheckpoint) ? copy.chaosRelayTarget.replace('{n}', game.chaosCheckpoint + 1)
        : game.round;
    huntHud.setTeams({blue: game.blue, red: game.red, round: game.phase === 'final' ? game.round : label});
  }
  if (role === 'spectator') {
    const view = tour?.spectatingView() ?? '';
    const name = game.seekWatching ? (gameLanguage === 'ru' ? (view ? 'Ищущий' : 'Ждём ищущего') : (view ? 'Seeker' : 'Waiting for seeker'))
      : view.startsWith('cam:') ? copy.huntCamera.replace('{n}', Number(view.slice(4)) + 1)
      : snapshot.players.find(peer => peer.id === view)?.name || copy.guest;
    if (changedRound || name !== previousLanHud.spectating || prompt !== previousLanHud.prompt || game.phase !== previousLanHud.phase) {
      // Caught players have no movement pad. Keep their two actual camera
      // actions reachable without exposing any new player data or movement.
      huntHud.setSpectating(game.phase === 'round' ? name : '', snapshot.mode === 'hunt' ? {
        next: () => tour?.useDoor(), mark: () => tour?.huntAbility(), cooldown: game.mark,
        nextLabel: copy.huntUseCaught, markLabel: copy.huntAbilityCaught, unit: copy.huntSeconds,
      } : null);
    }
    previousLanHud.spectating = name;
  } else if (previousLanHud.spectating) {
    huntHud.setSpectating('');
    previousLanHud.spectating = '';
  }
  const owner = snapshot.owner === self;
  const canRematch = owner && snapshot.players.length >= 2;
  if (game.phase === 'final' && previousLanHud.phase === 'round') countUsage('finish');
  if (game.phase === 'final' && (previousLanHud.phase !== 'final' || owner !== previousLanHud.owner || canRematch !== previousLanHud.canRematch || game.resultReason !== previousLanHud.resultReason)) {
    const rows = snapshot.mode === 'chaos' ? Object.entries(copy.chaosTeams).map(([key, name]) => ({name, score: game[key]}))
      : snapshot.mode === 'hunt' ? [{name: copy.huntTaskScore, score: game.done.length + '/' + (game.quota ?? game.done.length)}] : [];
    if (game.seekSearch && game.winner !== 'abandoned') rows.push({name: gameLanguage === 'ru' ? 'Найдено' : 'Found', score: game.caught.length});
    if (game.chaosCircuit && game.team) rows.push({
      name: gameLanguage === 'en' ? 'You · points / assists' : 'Ты · очки / передачи',
      score: game.chaosCircuit.points + ' / ' + game.chaosCircuit.assists,
    });
    huntHud.showResults({title: lanResultTitle(copy, snapshot.mode, game), rows,
      rematch: {owner, canRematch, reason: !owner ? copy.lanRematch : !canRematch ? copy.lanMinimum : ''}});
  } else if (previousLanHud.phase === 'final' && game.phase !== 'final') {
    huntHud.showResults();
  }
  Object.assign(previousLanHud, {...game, role, owner, canRematch, prompt, done: String(game.done)});
}

const taskName = (copy, index) => copy.huntTask.replace('{n}', index + 1);

// Opening a panel lid: hold E, the prompt counts down.
function lidPrompt(copy) {
  const action = tour?.huntAction();
  if (action?.kind === 'lid-pending') return {key: '', action: gameLanguage === 'en' ? 'Waiting for the panel…' : 'Ждём подтверждения…'};
  if (action?.kind !== 'lid') return null;
  const title = action.quiet ? copy.huntLidQuiet : copy.huntLid;
  return {key: keyHint('E', gameLanguage), action: title + ' · ' + action.left.toFixed(1) + ' ' + copy.huntSeconds};
}

function soloLidPrompt(copy) {
  const touch = matchMedia('(pointer:coarse)').matches;
  const hint = touch ? copy.crouch : bindingLabel('crouch', gameLanguage);
  const action = tour?.quietLidReady() ? copy.huntGentle : copy.huntGrip.replace('{crouch}', hint);
  return {key: touch ? '' : keyHint('E', gameLanguage), action};
}

// One prompt line per role: students get the panel, the Hall Monitor its two abilities, caught players the cameras.
function lanPrompt(snapshot, game, role, copy) {
  if (game.seekSearch && game.phase === 'round' && role !== 'spectator') {
    const en = gameLanguage === 'en';
    const action = (ru, english, press = false) => ({
      key: press && !matchMedia('(pointer:coarse)').matches ? keyHint('V', gameLanguage) : '',
      action: en ? english : ru,
    });
    if (game.seekHold) return action('Замри в укрытии · один раз за раунд', 'Stay still in cover · once a round', true);
    switch (game.seekCue) {
      case 'listening': return action('Слушаешь… Не двигайся', 'Listening… Stay still');
      case 'moved': return action('Шаги помешали. Остановись и повтори', 'Interrupted. Stop and try again');
      case 'quiet': return action('Тихо. Кто-то мог затаиться', 'Quiet. Someone may be holding still');
      case 'sound': return action('Слышен шорох. Обманка?', 'Heard something. A decoy?');
      case 'warning': return action('Тебя могут услышать', 'The seeker is listening');
      case 'held': return action('Затаился. Не выходи', 'Holding still. Stay in cover');
    }
    if (game.seekListen) return action('Остановись и прислушайся', 'Stop and listen', true);
    if (game.seekWait) return action('Слушать через ' + game.seekWait + ' с', 'Listen in ' + game.seekWait + 's');
  }
  if (snapshot.mode === 'seek' && game.seekKnockSeconds) return {key:'',action:copy.seekCountdown.replace('{n}',game.seekKnockSeconds)};
  if (snapshot.mode === 'seek') return game.seekDecoy ? {key: keyHint('V', gameLanguage), action: copy.seekDecoy} : null;
  if (snapshot.mode !== 'hunt') return tour?.networkPanel() >= 0 ? {key: keyHint('E', gameLanguage), action: copy.chaosUse} : null;
  if (game.phase !== 'round') return null;
  const use = keyHint('E', gameLanguage), ability = keyHint('Q', gameLanguage);
  const wait = seconds => seconds ? ' ' + seconds + ' ' + copy.huntSeconds : '';
  if (role === 'spectator') return {key: use + ' · ' + ability, action: copy.huntNextView + ' · ' + copy.huntMark + wait(game.mark)};
  if (role === 'monitor') return {key: ability + ' · ' + use, action: copy.huntRush + wait(game.rush) + ' · ' + copy.huntListen + wait(game.listen)};
  const panel = tour?.networkPanel() ?? -1;
  if (panel < 0) return null;
  return lidPrompt(copy) ?? {key: use, action: game.openLids?.includes(panel)
    ? copy.huntUseShort + ' ' + (panel + 1) : copy.huntUse};
}

function showHuntStatus(state) {
  if (!huntHud) return;
  const copy = gameCopy[gameLanguage];
  huntHud.setCountdown(state.result ? undefined : state);
  huntHud.setTasks(state.stations.map(({index, distance, arrow, done}) => ({
    done, label: done ? taskName(copy, index) : taskName(copy, index) + ' · ' + (arrow ? arrow + ' ' : '') + distance + ' ' + copy.unit
  })), state.quota);
  huntHud.setPrompt(lidPrompt(copy) ?? (state.nearTask >= 0 ? soloLidPrompt(copy) : null));
  if (state.chasing && !huntChasing) huntHud.toast(copy.huntSpotted);
  huntChasing = state.chasing;
  if (state.result) {
    if (!huntEnd) countUsage('finish');
    huntEnd ??= {...huntRecords.finish(huntNight, state.result, state.elapsed), time: Math.max(1, Math.round(state.elapsed))};
    huntHud.showResults(huntEnding({...state, done: state.done.length, night: huntNight, outcome: huntEnd,
      survived: huntRecords.survived}, copy, gameLanguage));
  }
}

function stopHuntHud() {
  huntHud?.destroy();
  huntHud = null;
  huntChasing = false;
  previousLanHud = {};
}

const tapeLabels = {
  ru: {pause: 'Пауза', online: 'Меню', settings: 'Настройки', actions: 'Эмоции и действия',
    invite: 'Пригласить друга', live: 'Игра продолжается', gameMenu: 'Игровое меню', loading: 'Загрузка'},
  en: {pause: 'Paused', online: 'Menu', settings: 'Settings', actions: 'Emotes and actions',
    invite: 'Invite a friend', live: 'Play continues', gameMenu: 'Game menu', loading: 'Loading'},
};

function applyLanguage() {
  const gameArea = area !== 'reports';
  const language = gameArea ? gameLanguage : 'ru';
  const copy = gameCopy[language];
  document.documentElement.lang = language;
  guide.localize(language);
  document.title = 'NIS Files — ' + (gameArea ? copy.title : 'Неточности карты');
  if (area === 'play') titleLobby();
  updateModeCard();
  $('hunt-use').textContent = copy.huntUseShort;
  $('start-solo').textContent = roomService ? copy.startSolo : copy.start;
  $('play-emote').textContent = copy.emote;
  $('emote-choice').setAttribute('aria-label', copy.emoteChoice);
  for (const [index, option] of [...$('emote-choice').options].entries()) option.textContent = copy.emotes[index];
  $('stamina').setAttribute('aria-label', copy.stamina);
  $('touch-crouch').textContent = copy.crouch;
  $('touch-emote').textContent = language === 'en' ? 'Emote' : 'Эмоция';
  $('emote-label').textContent = copy.emoteChoice;
  const tape = tapeLabels[language];
  const network = area === 'multiplayer';
  $('game-menu').setAttribute('aria-label', network ? tape.gameMenu : tape.pause);
  $('game-menu').title = network ? tape.gameMenu : tape.pause;
  $('pause-title').textContent = network ? tape.online : tape.pause;
  $('pause-actions').textContent = network ? tape.invite : tape.actions;
  document.querySelector('.veil-play').textContent = tape.loading;
  document.querySelector('#panel .menu-osd').textContent = tape.online;
  document.querySelector('[data-pause="settings"]').textContent = tape.settings;
  for (const [id, key] of Object.entries({
    'room-title': 'roomTitle', 'room-code-label': 'roomCode', 'join-room-submit': 'roomJoin',
    'create-room': 'roomCreate', 'cancel-room': 'roomCancel', 'copy-room': 'roomCopy'
  })) $(id).textContent = copy[key];
  for (const element of document.querySelectorAll('[data-copy]')) {
    const text = copy[element.dataset.copy];
    if (typeof text === 'string') element.textContent = text;
  }
  renderRoom();
  $('game-language').value = $('settings-language').value = gameLanguage;
  localizeSettings($('options'), language);
  localizeHudPreferences(language);
  localizeSoundMix(language);
  $('close').setAttribute('aria-label', language === 'en' ? 'Close' : 'Закрыть');
  $('quality-note').textContent = qualityDescription(language, prefs.quality);
  $('throw-plane').textContent = language === 'en' ? 'Throw' : 'Бросок';
  $('use-door').textContent = language === 'en' ? 'Door' : 'Дверь';
  $('loading-leave').textContent = gameArea ? copy.leave : 'К обзору';
  document.querySelector('[data-pause="leave"]').textContent = gameArea ? copy.pauseExit : 'Вернуться к обзору';
  localizeControls(language, gameArea, area === 'multiplayer', area === 'hunt');
  if (area === 'multiplayer') $('tour').setAttribute('aria-label', copy.roomTitle);
  if (area === 'hunt') $('tour').setAttribute('aria-label', copy.modeHunt);
  updateGameProfile();
}
for (const field of [$('game-language'), $('settings-language')]) field.onchange = () => {
  gameLanguage = field.value;
  try { localStorage.setItem('nisLanguage', gameLanguage); } catch {}
  applyLanguage();
  huntHud?.setLanguage(gameLanguage);
  applySettings();
  if (!$('options').hidden) $('panelTitle').textContent = tapeLabels[gameLanguage].settings;
};

// A flight is an event, not a permanent statistics panel. Keep the final
// readings in the DOM, but stow them after the player has seen the result.
let stowFlight;
// One OSD line per value; "in flight" comes from data-flying in CSS, a bot challenge is a note line.
function showSoloStatus({throws, inFlight, lastDistance, bestDistance}) {
  const c = gameCopy[gameLanguage];
  const rows = [[c.throws, throws]];
  for (const [label, distance] of [[c.last, lastDistance], [c.best, bestDistance]]) {
    if (distance != null) rows.push([label, distance.toLocaleString(gameLanguage, {maximumFractionDigits: 1}) + ' ' + c.unit]);
  }
  const status = $('solo-status');
  status.replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('span');
    const name = document.createElement('i');
    const amount = document.createElement('b');
    name.textContent = label;
    amount.textContent = value;
    row.append(name, amount);
    return row;
  }));
  status.dataset.flying = c.flying;
  status.classList.toggle('in-flight', inFlight);
  clearTimeout(stowFlight);
  status.classList.toggle('show-flight', Boolean(throws || inFlight));
  if (!inFlight && throws) stowFlight = setTimeout(() => status.classList.remove('show-flight'), 6000);
}

function applySettings() {
  setSchoolAudioMix(prefs.soundMix);
  setMenuSoundMix(prefs.soundMix);
  const potato = prefs.quality === 'potato';
  $('potato-output').disabled = !potato;
  $('potato-output-setting').hidden = rc07 || !potato;
  $('quality-note').textContent = qualityDescription(gameLanguage, prefs.quality);
  document.documentElement.classList.add('clean-game');
  $('brightness-value').value = prefs.brightness + '%';
  $('angle').value = prefs.fov + '°';
  $('sensitivity-value').value = prefs.sensitivity + '%';
  $('touch-sensitivity-value').value = prefs.touchSensitivity + '%';
  $('fps').hidden = !prefs.counter;
  tour?.configure({...prefs, language: area === 'reports' ? 'ru' : gameLanguage});
}
for (const id of ['quality', 'potato-output', 'brightness', 'fov', 'sensitivity', 'touchSensitivity', 'film', 'counter', 'stride-camera', 'school-audio', 'reduced-capture', 'player-nameplates']) {
  const input = $(id === 'touchSensitivity' ? 'touch-sensitivity' : id);
  if (input.type === 'checkbox') input.checked = prefs[id];
  else input.value = prefs[id];
  input.oninput = () => {
    prefs[id] = input.type === 'checkbox' ? input.checked : input.type === 'range' ? input.valueAsNumber : input.value;
    if (id === 'school-audio' && input.checked) unlockSchoolAudio();
    applySettings();
    savePrefs();
  };
}
$('sensitivity-reset').onclick = () => {
  for (const id of ['sensitivity', 'touchSensitivity']) {
    const input = $(id === 'touchSensitivity' ? 'touch-sensitivity' : id);
    input.valueAsNumber = defaultSensitivity;
    input.oninput();
  }
};
applySettings();

if ('IntersectionObserver' in window) {
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in-view');
      reveal.unobserve(entry.target);
    }
  }, {threshold: 0.08});
  document.querySelectorAll('.card, .block-head, .contacts > div, .contact-links li')
    .forEach(element => reveal.observe(element));
}

let bindingsView;
function openPanel(help, actions = false) {
  tour?.pause();
  if (!help && !actions) {
    bindingsView?.stop();
    bindingsView = mountBindings($('bindings'), {
      language: area === 'reports' ? 'ru' : gameLanguage,
      onChange: keys => {
        prefs.keys = keys;
        savePrefs();
        localizeControls(gameLanguage, area !== 'reports', area === 'multiplayer', area === 'hunt');
        guide.localize(gameLanguage);
      },
    });
  }
  const language = area === 'reports' ? 'ru' : gameLanguage;
  $('panelTitle').textContent = actions ? $('pause-actions').textContent :
    help ? panelTitle(language, true) : tapeLabels[language].settings;
  $('game-actions').hidden = !actions;
  $('options').hidden = help || actions;
  $('instructions').hidden = !help || actions;
  $('panel').classList.toggle('settings-dialog', !help && !actions);
  if (!$('panel').open) $('panel').showModal();
}
$('game-menu').onclick = () => tour?.pause();
$('pause-view').oncancel = event => {
  // Escape dismisses the active dialog only, never the loading screen.
  event.preventDefault();
  if ($('tour').classList.contains('live-view')) tour?.resume(false);
};
$('settings').onclick = () => openPanel(false);
$('help').onclick = () => openPanel(true);
$('close').onclick = () => $('panel').close();
// Keep the pause sheet mounted underneath the dialog. Its opener receives
// focus on close even on browsers that don't focus a button on pointer down.
for (const button of document.querySelectorAll('#pause-view [aria-haspopup="dialog"]')) {
  button.onclick = () => {
    button.focus({preventScroll:true});
    openPanel(button.dataset.pause === 'help', button.id === 'pause-actions');
  };
}
$('panel').addEventListener('close', () => bindingsView?.stop());

// Players wait for each other in the lobby. Meanwhile everything a round needs
// comes in quietly, one file at a time, so the start button opens it at once.
async function warmRound() {
  if (!newRoomClient || navigator.connection?.saveData) return;
  const query = new URLSearchParams(location.search);
  if (query.get('fastStart') === '0' || query.has('mapStream')) return;
  try {
    const [round, map] = await Promise.all([v108Room ? import('./round-start-v108.js') : import('./round-start.js'), loadSchoolMap()]);
    if (!round.canStartRound(map.geometry.sha256)) return;
    for (const url of await (await fetch('early.json')).json()) {
      if (gameActive) return; // The game orders its own files from here on.
      await (await fetch(url, {priority:'low'})).arrayBuffer();
    }
    for (const step of [() => round.receiveRound(), () => import('./school-physics.js').then(physics => physics.preparePhysics()),
      () => import('./hall-monitor.js').then(monitor => monitor.prepareHallMonitor())]) {
      if (gameActive) return;
      await step();
    }
    performance.mark('nis-round:warm');
  } catch (error) { console.warn('The round will load on entry', error); }
}
addEventListener('load', () => setTimeout(warmRound, 1200));
// Someone reading about Free Play or Hunt in the lobby gets the same quiet head start.
let headStart;
function giveHeadStart() {
  clearTimeout(headStart);
  headStart = setTimeout(() => {
    const mode = selectedMode;
    if (area !== 'play' || !['free', 'hunt'].includes(mode)) return;
    receiveEarlyFiles(() => gameActive || selectedMode !== mode, mode).catch(() => {});
  }, 1200);
}
if (!rc07) addEventListener('load', giveHeadStart);

// On slow school internet the player walks in the empty building until the
// round has arrived, then the ordinary entry goes on behind the loading screen.
async function waitInFoyer(options, current) {
  const foyer = await tour.openFoyer(options);
  if (current !== session) return false;
  if (!foyer) return true;
  const resume = $('resume'), meter = $('load-meter'), text = resume.textContent;
  if (foyer.walking) {
    tour.enter(undefined, {mode:'foyer', language:gameLanguage});
    await tour.firstSoloFrame();
    if (current !== session) return false;
    performance.mark('solo:foyer');
    $('tour').toggleAttribute('data-foyer', true);
    closeLoadingPlane?.();
    $('pause-view').close();
    document.activeElement?.blur(); // Space must jump, not press «Exit».
    resume.disabled = false;
    resume.hidden = true; // Until a pause: the touch controls hide behind it.
    resume.onclick = tour.resume;
  }
  try {
    await foyer.received.catch(error => console.warn('Entering with the complete map', error));
    // A solo round never starts behind the pause sheet. A room keeps its clock.
    const sheet = $('pause-view');
    if (foyer.walking && options.mode === 'hunt' && sheet.open) await new Promise(resolve => sheet.addEventListener('close', resolve, {once:true}));
  } finally {
    if (current === session && foyer.walking) {
      tour.closeFoyer();
      $('tour').toggleAttribute('data-foyer', false);
      if ($('panel').open) $('panel').close();
      $('pause-view').close();
      $('pause-view').show();
      resume.hidden = false;
      resume.disabled = true;
      resume.textContent = text;
      meter.removeAttribute('value');
    }
  }
  return current === session;
}

let closeLoadingPlane, loadProgress;
async function openTour(button, mode) {
  closeLoadingPlane?.();
  const multiplayer = mode === 'multiplayer';
  const networkMode = multiplayer && roomService ? roomMode : null;
  const networkRound = networkMode && networkMode !== 'free';
  const solo = mode === 'solo' || networkMode === 'free';
  const hunt = mode === 'hunt';
  if (hunt) { huntNight = huntRecords.night; huntEnd = null; }
  gameActive = Boolean(mode);
  const copy = gameCopy[gameLanguage];
  const options = mode === 'solo' ? {mode: 'solo', language: gameLanguage, onStatus: showSoloStatus}
    : hunt ? {mode: 'hunt', night: huntNight, language: gameLanguage, onStatus: showHuntStatus}
    : multiplayer ? {
      mode: 'multiplayer', schoolLobby: Boolean(roomSnapshot?.game?.lobbySpawn), language: gameLanguage, guest: roomGuest, lan: Boolean(roomService), networkMode,
      zoneRevision: roomService?.zoneRevision,
      sendPose: (pose, yaw, body, pitch) => room?.send(pose, yaw, body, pitch),
      command: (type, data, onResult) => room?.command(type, data, onResult),
      onStatus: showSoloStatus
    }
    : undefined;
  const current = ++session;
  entryButton = button;
  const spawnId = gameActive ? undefined : button.dataset.spawn;
  const resume = $('resume');
  $('tour').classList.remove('live-view');
  $('tour').toggleAttribute('data-foyer', false);
  $('tour').toggleAttribute('data-room-entry', Boolean(networkRound));
  const meter = $('load-meter');
  meter.removeAttribute('value');

  $('place-name').textContent = networkMode ? copy[modeCards[networkMode].title] : multiplayer ? copy.roomTitle : solo ? copy.title : copy.modeHunt;
  $('pause-mode').textContent = (solo ? copy.modeFree : $('place-name').textContent) +
    (multiplayer ? ' / ' + tapeLabels[gameLanguage].live : '');
  $('game-lobby').hidden = true;
  $('snap').hidden = gameActive;
  $('reset').hidden = Boolean(hunt || networkRound);
  $('room-game-status').hidden = !multiplayer;
  for (const id of ['throw-plane', 'touch-emote', 'solo-status', 'emote-controls', 'stamina']) $(id).hidden = true;
  $('tour').hidden = false;
  closeLoadingPlane = openLoadingPlane($('loading-plane'), gameActive ? gameLanguage : 'ru');
  $('snap').disabled = $('reset').disabled = true;
  resume.disabled = true;
  resume.hidden = false;
  resume.textContent = networkRound ? copy.roomEntryConnected : gameActive ? copy.loading : 'Загрузка прогулки…';
  const tips = matchMedia('(pointer:coarse)').matches ? copy.touchTips : copy.tips;
  $('loading-tip').textContent = networkRound ? networkModeIntro(copy, networkMode) : hunt ? (gameLanguage === 'en' ? 'Night ' : 'Ночь ') + (huntNight + 1) + ': ' + nightBrief(huntNight, gameLanguage) + '. ' + copy.huntLoad : gameActive ? tips[Math.floor(Math.random() * tips.length)] : gameCopy.ru.walkTip;
  if (!$('pause-view').open) $('pause-view').show();
  $('loading-leave').focus({preventScroll: true});
  try {
    tour = await import('./tour.js');
    if (current !== session) return;
    tour.configure({...prefs, language: gameActive ? gameLanguage : 'ru'});
    let doing = '';
    loadProgress?.stop();
    const progress = loadProgress = createLoadProgress(value => {
      if (current !== session) return progress.stop();
      if (!resume.disabled) return; // Walking in the foyer: the button says «Continue».
      meter.value = value;
      resume.textContent = `${doing} · ${Math.floor(value * 100)}%`;
    });
    function onLoading(stage, fraction) {
      if (current !== session) return;
      $('tour').dataset.loadingStage = stage;
      if (rc07 && stage !== 'geometry') performance.mark('solo:' + stage);
      const descriptions = {geometry: copy.model, scene: copy.roomEntryScene, arena: copy.roomEntryArena, spawn: copy.roomEntrySpawn};
      if (rc07) Object.assign(descriptions, gameLanguage === 'ru'
        ? {decode:'Распаковка карты', physics:'Загрузка физики', upload:'Текстуры и свет', shaders:'Подготовка графики', frame:'Первый кадр'}
        : {decode:'Decoding map', physics:'Loading physics', upload:'Textures and lighting', shaders:'Preparing graphics', frame:'First frame'});
      doing = stage === 'geometry' && Number.isFinite(fraction) ? copy.roomEntryDownload : descriptions[stage];
      progress.stage(stage, fraction);
    }
    preparedScene = multiplayer ? 'network' : 'local';
    if (rc07 && (hunt || multiplayer) && !await waitInFoyer({...options, onLoading}, current)) return;
    await tour.prepare({...options, spawnId, onLoading});
    schoolPrepared = true;
    if (current !== session) return;
    onLoading('spawn');
    if (networkRound && !document.hidden) {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (current !== session) return;
    }
    if (hunt || networkRound) {
      stopHuntHud();
      huntHud = createHud($('tour'), {language: gameLanguage, roomSummary: networkRound ? $('school-room-match') : null, onResults(action) {
        if (action === 'lobby') leaveTour();
        else if (networkRound) enterLan();
        else {
          stopTour();
          openTour(button, 'hunt');
        }
      }});
      huntHud.setMode({mode: networkMode || 'hunt', role: networkRound ? undefined : 'student'});
    }
    if (hunt || networkRound) countUsage('start');
    guide.begin();
    tour.setGameGuide(guide);
    entryPlace = tour.enter(spawnId, options);
    if (rc07) {
      onLoading('frame');
      await tour.firstSoloFrame();
      if (current !== session) return;
      performance.mark('solo:ready');
    }
    if (multiplayer && roomSnapshot) {
      tour.remoteSnapshot(roomSnapshot, roomSelf);
      updateLanHud(roomSnapshot, roomSelf);
    }
    if (hunt) huntHud.showRole('student', currentPlayerName() || copy.guest);
    if (!gameActive) $('place-name').textContent = entryPlace;
    for (const id of ['solo-status', 'emote-controls', 'stamina']) $(id).hidden = !solo;
    $('touch-emote').hidden = networkMode !== 'free' && !options?.schoolLobby;
    $('throw-plane').hidden = networkMode !== 'free';
    if (hunt || networkRound) $('stamina').hidden = false;
    renderRoom();
    loadProgress.stop();
    closeLoadingPlane?.();
    $('pause-view').close();
    $('tour').classList.add('live-view');
    $('snap').disabled = $('reset').disabled = false;
    resume.disabled = false;
    resume.hidden = true;
    resume.onclick = tour.resume;
    if ($('panel').open) tour.pause();
    pauseUprightPhone();
  } catch (error) {
    if (current !== session) return;
    stopHuntHud();
    guide.end();
    tour?.setGameGuide(null);
    closeLoadingPlane?.();
    loadProgress?.stop();
    console.error(error);
    if (hunt && error?.code === 'HUNT_NO_LAYOUT') {
      $('loading-tip').textContent = gameLanguage === 'en'
        ? 'No safe route to three stations. Reload the map to retry.'
        : 'Нет доступного пути к трём станциям. Перезагрузи карту и попробуй снова.';
    }
    resume.textContent = gameActive ? copy.retry : 'Не удалось открыть 3D · Повторить';
    resume.disabled = false;
    // A failed dynamic import is cached for the lifetime of the document.
    resume.onclick = rc07 ? () => location.reload() : () => openTour(button, mode);
  }
}
function stopTour() {
  closeLoadingPlane?.();
  loadProgress?.stop();
  ++session;
  guide.end();
  tour?.setGameGuide(null);
  tour?.leave();
  stopHuntHud();
  gameActive = false;
  if ($('panel').open) $('panel').close();
  $('pause-view').close();
  clearTimeout(stowFlight);
  $('tour').hidden = true;
}
function leaveTour() {
  closeRoom();
  stopTour();
  const params = new URLSearchParams(location.search);
  if (newRoomClient || (rc07 && params.get('fromModes') === '1')) {
    params.delete('fromModes');
    const query = params.toString();
    location.assign('/index.html' + (query ? '?' + query : '') + '#play');
  } else location.assign('/welcome.html');
}

function enterCurrentSoloMap(mode = 'solo', replace = false) {
  const params = new URLSearchParams(location.search);
  // A public room invitation or menu entry choice is never forwarded to Solo.
  for (const key of ['room', 'entry', 'play-mode']) params.delete(key);
  params.set('fromModes', '1');
  const url = '/room-305/index.html?' + params + '#' + mode;
  if (replace) location.replace(url);
  else location.assign(url);
}

function route() {
  const hash = location.hash;
  // Old bookmarks and links should load the same current map as the Free Play button.
  if (!localOnly && (hash === '#solo' || hash === '#hunt')) return enterCurrentSoloMap(hash.slice(1), true);
  const previous = area;
  const wasTour = !$('tour').hidden;
  if (wasTour) stopTour();
  // Do not carry a Split Solo scene into Hunt when manually editing the hash.
  if (localOnly && hash === '#hunt' && tour?.usesSoloGeometry()) {
    location.reload();
    return;
  }

  // A hash/back navigation can bypass leaveTour. Local geometry differs
  // from the worker's; never reuse a prepared scene across that boundary.
  // Keep network -> lobby -> network intact for reconnect and retry codes.
  const localRoute = hash === '#solo' || hash === '#hunt';
  if (!rc07 && ((preparedScene === 'local' && !localRoute) || (preparedScene === 'network' && localRoute))) {
    if (!localRoute) history.replaceState(null, '', '/index.html' + location.search + '#play');
    location.reload();
    return;
  }
  if (hash === '#multiplayer' && ['room-connected','room-lan-ready','room-reconnecting'].includes(roomStatus) && room) area = 'multiplayer';
  else {
    if (previous === 'multiplayer' || hash === '#solo' || hash === '#hunt') closeRoom();
    if (hash === '#multiplayer') history.replaceState(null, '', '#play');
    area = hash === '#solo' ? 'solo' : hash === '#hunt' ? 'hunt' : 'play';
  }
  if (area === 'hunt') selectedMode = 'hunt';
  if (area === 'solo') selectedMode = 'free';
  $('game-lobby').hidden = area !== 'play';
  applyLanguage();
  if (area === 'multiplayer') {
    openTour($('create-room'), 'multiplayer');
  } else if (area === 'solo') {
    openTour($('start-solo'), 'solo');
  } else if (area === 'hunt') {
    openTour($('start-solo'), 'hunt');
  } else {
    window.scrollTo(0, 0);
    if (wasTour) {
      if (retryRoomCode) {
        $('room-code').value = retryRoomCode;
        retryRoomCode = '';
        roomStatus = 'room-invited';
        $('game-lobby').dispatchEvent(new Event('nis:room-retry'));
        renderRoom();
      } else $('game-lobby').dispatchEvent(new Event('nis:menu-return'));
    }
  }
}
function startSelectedMode() {
  const solo = modeCards[selectedMode].solo;
  if (!solo) return;
  if (prefs['school-audio']) unlockSchoolAudio();
  if (!localOnly) {
    const last = readyToLeave();
    if (!last) return enterCurrentSoloMap(solo);
    const button = $('start-solo');
    if (button.getAttribute('aria-busy') === 'true') return;
    const text = button.textContent;
    button.setAttribute('aria-busy', 'true');
    button.textContent = gameLanguage === 'en' ? 'Opening the school…' : 'Открываем школу…';
    last.then(() => {
      button.removeAttribute('aria-busy');
      button.textContent = text;
      enterCurrentSoloMap(solo);
    });
    return;
  }
  location.hash = solo;
}
for (const [mode, card] of Object.entries(modeCards)) {
  const button = $('mode-' + mode);
  button.onclick = () => {
    if (selectedMode !== mode) resetDiscovery();
    if (selectedMode !== mode && !room && !preparingRoom && roomStatus !== 'room-invited') {
      roomStatus = '';
      roomCodeInvalid = false;
    }
    selectedMode = mode;
    if (card.multiplayer) findRoomService(true).then(() => {
      if (mode === 'operators') refreshOperatorsCapability();
    });
    updateModeCard();
    renderRoom();
    if (!rc07) giveHeadStart();
  };
}
$('start-solo').onclick = startSelectedMode;
$('play-emote').onclick = () => {
  $('panel').close();
  tour?.resume(false);
  tour?.playEmote();
};
$('touch-emote').onclick = () => tour?.playEmote();
$('throw-plane').onclick = () => tour?.throwPlane();
$('hunt-ability').onclick = () => tour?.huntAbility();
$('loading-leave').onclick = $('leave').onclick = leaveTour;
initMenu();
window.addEventListener('hashchange', route);
window.addEventListener('pagehide', closeRoom);
route();

if (!localOnly) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(roomMapHandoff) || 'null');
    sessionStorage.removeItem(roomMapHandoff);
    if (pending?.path === location.pathname && pending.until > Date.now() &&
        pending.code === (initialRoomCode || '') && area === 'play') {
      $('room-capacity').value = pending.capacity === '8' ? '8' : '12';
      $('room-public').checked = pending.published === true;
      $('room-first-caught').checked = pending.firstCaught === true;
      if (pending.practice) void startPractice();
      else void startRoom(pending.code || undefined, true);
    }
  } catch {}
}
