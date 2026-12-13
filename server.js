const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8095;
const MAX_PLAYERS_PER_ROOM = 4;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const PLAYER_COLORS = ['#00d2ff', '#ff4769', '#10f091', '#ffa800'];

// 6 well-separated spawn points for the 2-Story FFA Arena
const FFA_SPAWN_POINTS = [
  { x: -18, y: 1.7, z: 18, yaw: -0.75 },
  { x: 18, y: 1.7, z: 18, yaw: 0.75 },
  { x: -18, y: 1.7, z: -18, yaw: -2.35 },
  { x: 18, y: 1.7, z: -18, yaw: 2.35 },
  { x: 0, y: 1.7, z: 20, yaw: 0 },
  { x: 0, y: 1.7, z: -20, yaw: Math.PI },
];

const rooms = new Map(); // roomCode -> Map<playerId, playerObj>

function getRoomListSummary() {
  const list = [];
  for (const [code, players] of rooms.entries()) {
    list.push({
      code,
      count: players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
    });
  }
  return list;
}

// HTTP static file server + /api/rooms endpoint
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/rooms') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ rooms: getRoomListSummary() }));
    return;
  }

  const filePath = path.join(__dirname, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
});

// WebSocket 4-Player Room Manager
const wss = new WebSocketServer({ server });
let nextPlayerId = 1;

function getOrCreateRoom(code) {
  let clean = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (!clean) {
    clean = String(Math.floor(1000 + Math.random() * 9000));
  }
  if (!rooms.has(clean)) {
    rooms.set(clean, new Map());
  }
  return { code: clean, players: rooms.get(clean) };
}

function pickSafestSpawn(roomPlayers, excludeId = null) {
  let best = FFA_SPAWN_POINTS[0];
  let bestMinDist = -1;
  for (const sp of FFA_SPAWN_POINTS) {
    let minDist = Infinity;
    for (const [pid, p] of roomPlayers.entries()) {
      if (pid === excludeId || !p.alive) continue;
      const d = Math.hypot(sp.x - p.x, sp.z - p.z);
      if (d < minDist) minDist = d;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      best = sp;
    }
  }
  return best;
}

function broadcastRoom(roomCode, payload, excludeId = null) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const raw = JSON.stringify(payload);
  for (const [pid, p] of room.entries()) {
    if (pid !== excludeId && p.ws.readyState === 1) {
      p.ws.send(raw);
    }
  }
}

function broadcastRoomListToAll() {
  const raw = JSON.stringify({ type: 'room_list', rooms: getRoomListSummary() });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(raw);
    }
  }
}

function serializePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    slot: p.slot,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    pitch: p.pitch,
    crouching: p.crouching,
    sliding: p.sliding,
    weaponIndex: p.weaponIndex,
    hp: p.hp,
    alive: p.alive,
    kills: p.kills,
    deaths: p.deaths,
  };
}

// CoD-style Auto Health Regen loop: after 4s without taking damage, heal +12 HP every 400ms
setInterval(() => {
  const now = Date.now();
  for (const [roomCode, room] of rooms.entries()) {
    for (const p of room.values()) {
      if (p.alive && p.hp < 100 && now - p.lastDamagedAt >= 4000) {
        p.hp = Math.min(100, p.hp + 12);
        if (p.ws.readyState === 1) {
          p.ws.send(JSON.stringify({ type: 'player_regen', id: p.id, hp: p.hp }));
        }
      }
    }
  }
}, 400);

wss.on('connection', (ws) => {
  const playerId = `P${nextPlayerId++}`;
  let currentRoomCode = null;
  let player = null;

  // Immediately push live room list to newly connected lobby clients
  ws.send(JSON.stringify({ type: 'room_list', rooms: getRoomListSummary() }));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (_) {
      return;
    }

    if (msg.type === 'list_rooms') {
      ws.send(JSON.stringify({ type: 'room_list', rooms: getRoomListSummary() }));
      return;
    }

    if (msg.type === 'join') {
      if (currentRoomCode && rooms.has(currentRoomCode)) {
        rooms.get(currentRoomCode).delete(playerId);
        broadcastRoom(currentRoomCode, { type: 'player_left', id: playerId });
        if (rooms.get(currentRoomCode).size === 0) rooms.delete(currentRoomCode);
      }

      const { code, players } = getOrCreateRoom(msg.room);
      if (players.size >= MAX_PLAYERS_PER_ROOM) {
        ws.send(JSON.stringify({
          type: 'error',
          message: `Phòng ${code} đã đủ ${MAX_PLAYERS_PER_ROOM} người!`,
        }));
        return;
      }

      const usedSlots = new Set([...players.values()].map((p) => p.slot));
      let slot = 0;
      while (usedSlots.has(slot) && slot < MAX_PLAYERS_PER_ROOM) slot++;

      const spawn = pickSafestSpawn(players, playerId);
      const cleanName = String(msg.name || `Player ${slot + 1}`).trim().slice(0, 14) || `Player ${slot + 1}`;

      player = {
        id: playerId,
        ws,
        name: cleanName,
        slot,
        color: PLAYER_COLORS[slot % PLAYER_COLORS.length],
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: spawn.yaw,
        pitch: 0,
        crouching: false,
        sliding: false,
        weaponIndex: 1,
        hp: 100,
        alive: true,
        kills: 0,
        deaths: 0,
        lastDamagedAt: 0,
      };

      currentRoomCode = code;
      players.set(playerId, player);

      ws.send(JSON.stringify({
        type: 'welcome',
        id: playerId,
        room: code,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        spawn,
        self: serializePlayer(player),
        players: [...players.values()].map(serializePlayer),
      }));

      broadcastRoom(code, {
        type: 'player_joined',
        player: serializePlayer(player),
      }, playerId);

      broadcastRoomListToAll();
      return;
    }

    if (!player || !currentRoomCode) return;

    if (msg.type === 'state') {
      player.x = Number(msg.x) || 0;
      player.y = Number(msg.y) || 1.7;
      player.z = Number(msg.z) || 0;
      player.yaw = Number(msg.yaw) || 0;
      player.pitch = Number(msg.pitch) || 0;
      player.crouching = !!msg.crouching;
      player.sliding = !!msg.sliding;
      player.weaponIndex = Number(msg.weaponIndex) || 0;

      broadcastRoom(currentRoomCode, {
        type: 'player_state',
        id: playerId,
        x: player.x,
        y: player.y,
        z: player.z,
        yaw: player.yaw,
        pitch: player.pitch,
        crouching: player.crouching,
        sliding: player.sliding,
        weaponIndex: player.weaponIndex,
        step: !!msg.step,
      }, playerId);
    } else if (msg.type === 'shoot') {
      broadcastRoom(currentRoomCode, {
        type: 'player_shoot',
        id: playerId,
        weaponIndex: player.weaponIndex,
        start: msg.start,
        end: msg.end,
        color: msg.color,
        isMelee: !!msg.isMelee,
      }, playerId);
    } else if (msg.type === 'hit_player') {
      const room = rooms.get(currentRoomCode);
      const victim = room && room.get(msg.targetId);
      if (!victim || !victim.alive || !player.alive) return;

      const dmg = Math.max(1, Math.min(200, Math.round(Number(msg.damage) || 25)));
      const isHead = !!msg.headshot;
      const isMelee = !!msg.isMelee;
      victim.hp = Math.max(0, victim.hp - dmg);
      victim.lastDamagedAt = Date.now();

      broadcastRoom(currentRoomCode, {
        type: 'player_damaged',
        victimId: victim.id,
        attackerId: player.id,
        hp: victim.hp,
        damage: dmg,
        headshot: isHead,
        isMelee,
      });

      if (victim.hp <= 0) {
        victim.alive = false;
        victim.deaths++;
        player.kills++;

        broadcastRoom(currentRoomCode, {
          type: 'player_killed',
          victimId: victim.id,
          victimName: victim.name,
          attackerId: player.id,
          attackerName: player.name,
          headshot: isHead,
          isMelee,
          weaponName: String(msg.weaponName || ''),
          players: [...room.values()].map(serializePlayer),
        });

        const roomRef = currentRoomCode;
        setTimeout(() => {
          const r = rooms.get(roomRef);
          if (!r || !r.has(victim.id)) return;
          const sp = pickSafestSpawn(r, victim.id);
          victim.hp = 100;
          victim.alive = true;
          victim.x = sp.x;
          victim.y = sp.y;
          victim.z = sp.z;
          victim.yaw = sp.yaw;
          victim.lastDamagedAt = 0;
          broadcastRoom(roomRef, {
            type: 'player_respawn',
            id: victim.id,
            spawn: sp,
            hp: 100,
          });
        }, 3000);
      }
    } else if (msg.type === 'barrel_explode') {
      broadcastRoom(currentRoomCode, {
        type: 'barrel_explode',
        index: msg.index,
      }, playerId);
    }
  });

  ws.on('close', () => {
    if (currentRoomCode && rooms.has(currentRoomCode)) {
      rooms.get(currentRoomCode).delete(playerId);
      broadcastRoom(currentRoomCode, { type: 'player_left', id: playerId });
      if (rooms.get(currentRoomCode).size === 0) {
        rooms.delete(currentRoomCode);
      }
      broadcastRoomListToAll();
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`DualSense Range 3D Multiplayer Server running at http://localhost:${PORT}`);
});
