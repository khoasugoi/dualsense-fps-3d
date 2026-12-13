/**
 * WebSocket Multiplayer Client (up to 4 players per room + live lobby room list)
 */
export class MultiplayerClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.inRoom = false;
    this.playerId = null;
    this.roomCode = null;
    this.players = new Map();
    this.lastSend = 0;
    this._joinResolver = null;
    this._joinRejecter = null;
  }

  ensureSocket() {
    if (this.ws && this.ws.readyState === 1) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let opened = false;

      ws.onopen = () => {
        opened = true;
        this.connected = true;
        resolve();
      };

      ws.onmessage = (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch (_) { return; }

        if (msg.type === 'room_list') {
          if (this.handlers.onRoomList) this.handlers.onRoomList(msg.rooms || []);
          return;
        }

        if (msg.type === 'error') {
          if (this._joinRejecter) {
            this._joinRejecter(new Error(msg.message));
            this._joinResolver = null;
            this._joinRejecter = null;
          }
          if (this.handlers.onError) this.handlers.onError(msg.message);
          return;
        }

        if (msg.type === 'welcome') {
          this.inRoom = true;
          this.playerId = msg.id;
          this.roomCode = msg.room;
          this.players.clear();
          for (const p of msg.players) this.players.set(p.id, p);
          if (this._joinResolver) {
            this._joinResolver(msg);
            this._joinResolver = null;
            this._joinRejecter = null;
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
        } else if (msg.type === 'player_regen') {
          const p = this.players.get(msg.id);
          if (p) p.hp = msg.hp;
          if (this.handlers.onPlayerRegen) this.handlers.onPlayerRegen(msg);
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
        if (!opened) reject(new Error('Không thể kết nối server Online!'));
      };

      ws.onclose = () => {
        this.connected = false;
        this.inRoom = false;
        if (this.handlers.onDisconnect) this.handlers.onDisconnect();
      };
    });
  }

  async connectAndJoin(roomCode, playerName) {
    await this.ensureSocket();
    return new Promise((resolve, reject) => {
      this._joinResolver = resolve;
      this._joinRejecter = reject;
      this.ws.send(JSON.stringify({
        type: 'join',
        room: roomCode || '',
        name: playerName || 'Player',
      }));
    });
  }

  sendState(state) {
    if (!this.inRoom || !this.ws || this.ws.readyState !== 1) return;
    const now = performance.now();
    if (now - this.lastSend < 40 && !state.step) return;
    this.lastSend = now;
    this.ws.send(JSON.stringify({ type: 'state', ...state }));
  }

  sendShoot(start, end, color, isMelee = false) {
    if (!this.inRoom || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'shoot', start, end, color, isMelee }));
  }

  sendHitPlayer(targetId, damage, headshot, weaponName, isMelee = false) {
    if (!this.inRoom || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'hit_player', targetId, damage, headshot, weaponName, isMelee }));
  }

  sendBarrelExplode(index) {
    if (!this.inRoom || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify({ type: 'barrel_explode', index }));
  }
}
