const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const roomUnavailable = () => new Error('room-unavailable');

async function roomRequest(action, body, token) {
  const headers = {'Content-Type': 'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch('api/rooms/' + action, {
    method: 'POST', headers, body: JSON.stringify(body),
    keepalive: action === 'leave',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    if ([400, 409, 429].includes(response.status)) throw roomUnavailable();
    throw new Error('room-server');
  }
  return response.json();
}

function waitForIce(connection) {
  if (connection.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(finish, 3500);
    function finish() {
      clearTimeout(timer);
      connection.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() {
      if (connection.iceGatheringState === 'complete') finish();
    }
    connection.addEventListener('icegatheringstatechange', check);
  });
}

export function createRoom({onCode, onStatus, onPose}) {
  let connection;
  const makeConnection = () => new RTCPeerConnection({iceServers: [{urls: 'stun:stun.cloudflare.com:3478'}]});
  let code, token, channel, connectTimer, disconnectTimer;
  let closed = false;
  let useRelay = false;
  let pose;

  async function relayLoop() {
    useRelay = true;
    let connected = false;
    while (!closed) {
      const update = await roomRequest('relay', {code, pose}, token);
      if (closed) return;
      if (update.connected && !connected) {
        connected = true;
        onStatus('room-connected');
      }
      if (update.pose) onPose(update.pose);
      await delay(connected ? 1000 : 2000);
    }
  }

  function forget() {
    if (!token) return;
    const current = token;
    token = null;
    roomRequest('leave', {code}, current).catch(() => {});
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(connectTimer);
    clearTimeout(disconnectTimer);
    channel?.close();
    connection?.close();
    forget();
  }
  function fail(error) {
    if (closed) return;
    close();
    onStatus(error);
  }

  function bind(dataChannel) {
    channel = dataChannel;
    channel.onopen = () => {
      if (closed) return;
      clearTimeout(connectTimer);
      onStatus('room-connected');
      // Both browsers now have a direct connection and stop using the room API.
      forget();
    };
    channel.onclose = () => fail('room-disconnected');
    channel.onerror = () => fail('room-network');
    channel.onmessage = ({data}) => {
      if (typeof data !== 'string' || data.length > 128) return;
      let pose;
      try { pose = JSON.parse(data); } catch { return; }
      if (!Array.isArray(pose) || pose.length !== 3
          || !pose.every(value => Number.isFinite(value) && Math.abs(value) <= 1000)) return;
      onPose(pose);
    };
  }

  function setupDirect() {
  connection = makeConnection();
  connection.ondatachannel = event => bind(event.channel);
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === 'failed') fail('room-network');
    clearTimeout(disconnectTimer);
    if (connection.connectionState === 'disconnected') {
      disconnectTimer = setTimeout(() => fail('room-disconnected'), 5000);
    }
  };

  }

  function startSignalTimeout() {
    connectTimer = setTimeout(() => fail('room-network'), 25000);
  }

  return {
    close,
    send(nextPose) {
      if (useRelay) pose = nextPose.map(value => Math.round(value * 100) / 100);
      if (channel?.readyState === 'open' && channel.bufferedAmount < 1024) channel.send(JSON.stringify(nextPose));
    },
    async start(version, requestedCode) {
      if (closed) return;
      try {
        if (requestedCode) {
          code = requestedCode;
          const offer = await roomRequest('join', {code, version});
          token = offer.token;
          if (closed) return forget();
          onCode(code);
          if (offer.sdp === 'relay') return await relayLoop();
          setupDirect();
          await connection.setRemoteDescription({type: 'offer', sdp: offer.sdp});
          await connection.setLocalDescription(await connection.createAnswer());
          await waitForIce(connection);
          if (closed) return;
          startSignalTimeout();
          await roomRequest('answer', {code, sdp: connection.localDescription.sdp}, token);
          return;
        }

        const room = await roomRequest('create', {version, sdp: 'relay'});
        code = room.code;
        token = room.token;
        if (closed) return forget();
        onCode(code);
        await relayLoop();
      } catch (error) {
        fail(['room-unavailable', 'room-server'].includes(error.message) ? error.message : 'room-network');
      }
    },
  };
}
