const params = new URLSearchParams(window.location.search);
const urlCode = params.get('code');

const noticeSection = document.getElementById('noticeSection');
const dashboardSection = document.getElementById('dashboardSection');
const pairCodeEl = document.getElementById('pairCode');
const statusEl = document.getElementById('status');
const requestCard = document.getElementById('requestCard');
const shareBtn = document.getElementById('shareBtn');
const declineBtn = document.getElementById('declineBtn');
const preview = document.getElementById('preview');
const sharingBanner = document.getElementById('sharingBanner');
const settingsBtn = document.getElementById('settingsBtn');
const settingsPanel = document.getElementById('settingsPanel');
const stopBtn = document.getElementById('stopBtn');
const unpairBtn = document.getElementById('unpairBtn');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const agreeBtn = document.getElementById('agreeBtn');
const cancelBtn = document.getElementById('cancelBtn');

const STORAGE_KEY = 'screenPairCode';
const storedCode = localStorage.getItem(STORAGE_KEY);

// A code in the link always wins over whatever was saved before —
// otherwise opening a brand-new pairing link on a device that was
// already paired would silently keep using the old, stale code.
let pairCode = urlCode || storedCode;

let ws;
let pc;
let localStream;

const RTC_CONFIG = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function setStatus(text) {
  statusEl.textContent = text;
}

function showDashboard() {
  noticeSection.classList.add('hidden');
  dashboardSection.classList.remove('hidden');
  settingsBtn.classList.remove('hidden');
  pairCodeEl.textContent = pairCode;
}

function notifyUser(title, body) {
  if (window.Notification && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

function connectSignaling() {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${protocol}://${window.location.host}`);

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'register', code: pairCode, role: 'receiver' }));
  });

  ws.addEventListener('message', async (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'request-session') {
      setStatus('Session request received.');
      requestCard.classList.remove('hidden');
      notifyUser('Screen request', 'The other device wants to view your screen.');
    }

    if (msg.type === 'answer') {
      await pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
    }

    if (msg.type === 'ice-candidate' && msg.candidate) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } catch (err) {
        console.error('ICE error', err);
      }
    }

    if (msg.type === 'session-ended') {
      stopSharingLocal(false);
      setStatus('The other device ended the session.');
    }

    if (msg.type === 'peer-disconnected' && msg.role === 'sender') {
      setStatus('The sending device disconnected.');
    }
  });
}

// Must run directly inside a user click handler — getDisplayMedia requires
// an active user gesture; it cannot be triggered automatically.
async function handleShareTap() {
  requestCard.classList.add('hidden');

  try {
    localStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 15 },
      audio: false,
    });
  } catch (err) {
    // User cancelled the native picker, or it's unsupported.
    ws.send(JSON.stringify({ type: 'session-declined' }));
    setStatus('Sharing cancelled.');
    return;
  }

  preview.srcObject = localStream;
  preview.classList.remove('hidden');
  sharingBanner.classList.remove('hidden');
  stopBtn.classList.remove('hidden');
  setStatus('Sharing screen.');

  localStream.getVideoTracks()[0].addEventListener('ended', () => stopSharingLocal(true));

  pc = new RTCPeerConnection(RTC_CONFIG);
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      ws.send(JSON.stringify({ type: 'ice-candidate', candidate: event.candidate }));
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type: 'offer', offer }));
}

function handleDeclineTap() {
  requestCard.classList.add('hidden');
  ws.send(JSON.stringify({ type: 'session-declined' }));
  setStatus('Request declined.');
}

function stopSharingLocal(notifyPeer) {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  if (pc) {
    pc.close();
    pc = null;
  }
  preview.srcObject = null;
  preview.classList.add('hidden');
  sharingBanner.classList.add('hidden');
  stopBtn.classList.add('hidden');
  setStatus('Waiting for session requests…');

  if (notifyPeer && ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify({ type: 'session-ended' }));
  }
}

function unpair() {
  stopSharingLocal(true);
  localStorage.removeItem(STORAGE_KEY);
  if (ws) ws.close();
  noticeSection.classList.remove('hidden');
  dashboardSection.classList.add('hidden');
  settingsBtn.classList.add('hidden');
  settingsPanel.classList.add('hidden');
}

// --- Consent flow ---
agreeBtn.addEventListener('click', () => {
  if (!urlCode) {
    alert('Missing pairing code in the link.');
    return;
  }
  pairCode = urlCode;
  localStorage.setItem(STORAGE_KEY, pairCode);

  if (window.Notification && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  showDashboard();
  connectSignaling();
});

cancelBtn.addEventListener('click', () => {
  window.location.href = 'about:blank';
});

// --- Dashboard interactions ---
shareBtn.addEventListener('click', handleShareTap);
declineBtn.addEventListener('click', handleDeclineTap);

settingsBtn.addEventListener('click', () => {
  settingsPanel.classList.toggle('hidden');
});
closeSettingsBtn.addEventListener('click', () => {
  settingsPanel.classList.add('hidden');
});
stopBtn.addEventListener('click', () => {
  stopSharingLocal(true);
  settingsPanel.classList.add('hidden');
});
unpairBtn.addEventListener('click', () => {
  if (confirm('Remove this pairing?')) {
    unpair();
  }
});

// --- Boot logic ---
// Only skip straight to the dashboard if this is the SAME pairing the
// device already agreed to before. A different/new code in the link
// means a new pairing, so the consent notice must be shown again.
if (storedCode && (!urlCode || urlCode === storedCode)) {
  pairCode = storedCode;
  showDashboard();
  connectSignaling();
}
