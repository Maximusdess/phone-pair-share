// Signaling server for paired screen sharing.
// Relays small JSON control/signaling messages only — never touches video.

const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
};

const server = http.createServer((req, res) => {
  let urlPath = req.url.split('?')[0];
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, urlPath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

// pairs: Map<code, { sender: ws|null, receiver: ws|null }>
const pairs = new Map();

function getPair(code) {
  if (!pairs.has(code)) {
    pairs.set(code, { sender: null, receiver: null });
  }
  return pairs.get(code);
}

function otherRole(role) {
  return role === 'sender' ? 'receiver' : 'sender';
}

wss.on('connection', (ws) => {
  let myCode = null;
  let myRole = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'register') {
      const { code, role } = msg;
      if (!code || (role !== 'sender' && role !== 'receiver')) return;

      const p = getPair(code);
      p[role] = ws;
      myCode = code;
      myRole = role;

      ws.send(JSON.stringify({ type: 'registered', code, role }));
      return;
    }

    if (!myCode || !myRole) return;
    const p = getPair(myCode);
    const peer = p[otherRole(myRole)];

    // Pass through every other message type to the paired peer:
    // 'request-session', 'session-declined', 'offer', 'answer',
    // 'ice-candidate', 'session-ended'
    if (peer && peer.readyState === peer.OPEN) {
      peer.send(JSON.stringify(msg));
    }
  });

  ws.on('close', () => {
    if (myCode && myRole) {
      const p = pairs.get(myCode);
      if (p) {
        p[myRole] = null;
        const peer = p[otherRole(myRole)];
        if (peer && peer.readyState === peer.OPEN) {
          peer.send(JSON.stringify({ type: 'peer-disconnected', role: myRole }));
        }
        if (!p.sender && !p.receiver) {
          pairs.delete(myCode);
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Signaling server running at http://localhost:${PORT}`);
});
