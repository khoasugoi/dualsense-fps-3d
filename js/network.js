/**
 * WebSocket Multiplayer Client (up to 4 players per room)
 */
export class MultiplayerClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.roomCode = null;
    this.players = new Map(); // id -> player data
    this.lastSend = 0;
  }

  connectAndJoin(roomCode, playerName) {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}`;

      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
      }

      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        this.connected = true;
        ws.send(JSON.stringify({
          type: 'join',
          room: roomCode || 'ARENA1',
          name: playerName || 'Player',
        }));
      };

      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch (_) { return; }

        if (msg.type === 'error') {
          if (!settled) {
            settled = true;
            reject(new Error(msg.message));
          }
          if (this.handlers.onError) this.handlers.onError(msg.message);
          return;
        }

        if (msg.type === 'welcome') {
          this.playerId = msg.id;
          this.roomCode = msg.room;
          this.players.clear();
          for (const p of msg.players) {
            this.players.set(p.id, p);
          }
          if (!settled) {
            settled = true;
            resolve(msg);
          }
          if (this.handlers.onWelcome) this.handlers.onWelcome(msg);
          return;
        }

        if (msg.type === 'player_joined') {
          this.players.set(msg.player.id, msg.player);
          if (this.handlers.onPlayerJoined) this.handlers.onPlayerJoined(msg.player);
        } else if (msg.type === 'player_left') {
          this.players.delete(msg.id);
          if (this.handlers.onPlayerLeft) this.handlers.onPlayerLeft(msg.id);
        } else if (msg.type === 'player_state') {
          const p = this.players.get(msg.id);
          if (p) Object.assign(p, msg);
          if (this.handlers.onPlayerState) this.handlers.onPlayerState(msg);
        } else if (msg.type === 'player_shoot') {
          if (this.handlers.onPlayerShoot) this.handlers.onPlayerShoot(msg);
        } else if (msg.type === 'player_damaged') {
          const v = this.players.get(msg.victimId);
          if (v) v.hp = msg.hp;
          if (this.handlers.onPlayerDamaged) this.handlers.onPlayerDamaged(msg);
        } else if (msg.type === 'player_killed') {
          if (msg.players) {
            for (const p of msg.players) this.players.set(p.id, p);
          }
          if (this.handlers.onPlayerKilled) this.handlers.onPlayerKilled(msg);
        } else if (msg.type === 'player_respawn') {
          const p = this.players.get(msg.id);
          if (p) {
            p.hp = msg.hp;
            p.alive = true;
            p.x = msg.spawn.x;
            p.y = msg.spawn.y;
            p.z = msg.spawn.z;
          }
          if (this.handlers.onPlayerRespawn) this.handlers.onPlayerRespawn(msg);
        } else if (msg.type === 'barrel_explode') {
          if (this.handlers.onBarrelExplode) this.handlers.onBarrelExplode(msg.index);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Không thể kết nối server Online!'));
        }
      };

      ws.onclose = () => {
        this.connected = false;
        if (this.handlers.onDisconnect) this.handlers.onDisconnect();
      };
    });
  }

  sendState(state) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    const now = performance.now();
    if (now - this.lastSend < 40) return; // ~25Hz
    this.lastSend = now;
    this.ws.send(JSON.stringify({ type: 'state', ...state }));
  }

  sendShoot(start, end, color) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'shoot', start, end, color }));
  }

  sendHitPlayer(targetId, damage, headshot, weaponName) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'hit_player', targetId, damage, headshot, weaponName }));
  }

  sendBarrelExplode(index) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'barrel_explode', index }));
  }
}
