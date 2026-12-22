const params = new URLSearchParams(window.location.search);
const code = params.get('code');

document.getElementById('pairCode').textContent = code || '(missing code)';

const requestBtn = document.getElementById('requestBtn');
const stopBtn = document.getElementById('stopBtn');
const statusEl = document.getElementById('status');
const remoteVideo = document.getElementById('remoteVideo');

let ws;
let pc;

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function setStatus(text) {
  statusEl.textContent = text;
}

function connectSignaling() {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${protocol}://${window.location.host}`);

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'register', code, role: 'sender' }));
  });

  ws.addEventListener('message', async (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'session-declined') {
      setStatus('The other device declined or cancelled the request.');
      requestBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
    }

    if (msg.type === 'offer') {
      await handleOffer(msg.offer);
    }

    if (msg.type === 'ice-candidate' && msg.candidate) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } catch (err) {
        console.error('ICE error', err);
      }
    }

    if (msg.type === 'session-ended') {
      cleanup();
      setStatus('The other device stopped the session.');
    }

    if (msg.type === 'peer-disconnected' && msg.role === 'receiver') {
      cleanup();
      setStatus('The receiving device disconnected.');
    }
  });
}

async function handleOffer(offer) {
  pc = new RTCPeerConnection(RTC_CONFIG);

  pc.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
    remoteVideo.classList.remove('hidden');
    setStatus('Connected — viewing the screen.');
    requestBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      ws.send(JSON.stringify({ type: 'ice-candidate', candidate: event.candidate }));
    }
  };

  await pc.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  ws.send(JSON.stringify({ type: 'answer', answer }));
}

function cleanup() {
  if (pc) {
    pc.close();
    pc = null;
  }
  remoteVideo.srcObject = null;
  remoteVideo.classList.add('hidden');
  requestBtn.classList.remove('hidden');
  stopBtn.classList.add('hidden');
}

requestBtn.addEventListener('click', () => {
  setStatus('Requesting session… waiting for the other device to accept.');
  ws.send(JSON.stringify({ type: 'request-session' }));
});

stopBtn.addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'session-ended' }));
  cleanup();
  setStatus('Session stopped.');
});

if (!code) {
  setStatus('Missing pairing code in the link.');
  requestBtn.disabled = true;
} else {
  connectSignaling();
}
