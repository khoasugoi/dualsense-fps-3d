import { DualSenseController } from './dualsense.js';
import { FPSGame } from './game.js';
import { WEAPONS } from './weapons.js';
import { MultiplayerClient } from './network.js';
import { MobileTouchController } from './mobile.js';

const ds = new DualSenseController();
const canvas = document.getElementById('gameCanvas');

// DOM refs
const startOverlay = document.getElementById('startOverlay');
const labOverlay = document.getElementById('labOverlay');
const connDot = document.getElementById('connDot');
const connText = document.getElementById('connText');
const batteryBadge = document.getElementById('batteryBadge');
const hudScore = document.getElementById('hudScore');
const hudAcc = document.getElementById('hudAcc');
const hudHs = document.getElementById('hudHs');
const hudSurface = document.getElementById('hudSurface');
const crosshair = document.getElementById('crosshair');
const sniperScope = document.getElementById('sniperScope');
const reloadBarWrap = document.getElementById('reloadBarWrap');
const reloadBarFill = document.getElementById('reloadBarFill');
const sprintBadge = document.getElementById('sprintBadge');
const hitmarker = document.getElementById('hitmarker');
const toastEl = document.getElementById('toast');

const barL2 = document.getElementById('barL2');
const barR2 = document.getElementById('barR2');
const barMotorL = document.getElementById('barMotorL');
const barMotorR = document.getElementById('barMotorR');
const gyroIndicator = document.getElementById('gyroIndicator');
const lightbarPreview = document.getElementById('lightbarPreview');

const hudWeaponCat = document.getElementById('hudWeaponCat');
const hudWeaponName = document.getElementById('hudWeaponName');
const hudTriggerInfo = document.getElementById('hudTriggerInfo');
const hudAmmo = document.getElementById('hudAmmo');
const hudMag = document.getElementById('hudMag');
const reloadBadge = document.getElementById('reloadBadge');
const weaponStrip = document.getElementById('weaponStrip');

// Lab telemetry refs
const dotL = document.getElementById('dotL');
const dotR = document.getElementById('dotR');
const valL = document.getElementById('valL');
const valR = document.getElementById('valR');
const teleL2 = document.getElementById('teleL2');
const teleR2 = document.getElementById('teleR2');
const teleGyro = document.getElementById('teleGyro');
const teleTouch = document.getElementById('teleTouch');
const teleTransport = document.getElementById('teleTransport');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

let hitTimer = null;
function flashHitmarker(isHeadshot) {
  hitmarker.classList.remove('show', 'headshot');
  void hitmarker.offsetWidth;
  hitmarker.classList.add('show');
  if (isHeadshot) hitmarker.classList.add('headshot');
  clearTimeout(hitTimer);
  hitTimer = setTimeout(() => hitmarker.classList.remove('show', 'headshot'), 140);
}

// Build weapon selector strip
WEAPONS.forEach((w, idx) => {
  const el = document.createElement('button');
  el.className = 'w-slot';
  el.innerHTML = `<span>[${idx + 1}]</span><strong>${w.name}</strong>`;
  el.addEventListener('click', () => game.selectWeapon(idx));
  weaponStrip.appendChild(el);
});

const hudHpText = document.getElementById('hudHpText');
const mpBoard = document.getElementById('mpBoard');
const scoreboardOverlay = document.getElementById('scoreboardOverlay');
const sbRoomInfo = document.getElementById('sbRoomInfo');
const sbBody = document.getElementById('sbBody');
const roomListBox = document.getElementById('roomListBox');
const roomCountBadge = document.getElementById('roomCountBadge');
const killfeed = document.getElementById('killfeed');
const damageFlash = document.getElementById('damageFlash');
const respawnBanner = document.getElementById('respawnBanner');
const btnRoomCopy = document.getElementById('btnRoomCopy');
const btnToggleTouch = document.getElementById('btnToggleTouch');
const btnFullscreen = document.getElementById('btnFullscreen');
const inpPlayerName = document.getElementById('inpPlayerName');
const mobileControlsEl = document.getElementById('mobileControls');

const urlParams = new URLSearchParams(window.location.search);
const invitedRoom = urlParams.get('room') ? urlParams.get('room').toUpperCase().slice(0, 8) : null;

let dmgTimer = null;
function flashDamage() {
  damageFlash.classList.add('show');
  clearTimeout(dmgTimer);
  dmgTimer = setTimeout(() => damageFlash.classList.remove('show'), 260);
}

function addKillfeed(text, isHs = false) {
  const item = document.createElement('div');
  item.className = `kf-item${isHs ? ' hs' : ''}`;
  item.textContent = text;
  killfeed.prepend(item);
  setTimeout(() => item.remove(), 4500);
}

function getPlayerName() {
  return (inpPlayerName.value || `Player${Math.floor(Math.random() * 90 + 10)}`).trim();
}

async function joinRoomAndPlay(code) {
  try {
    await net.connectAndJoin(code, getPlayerName());
    game.loadMap('ffa');
    startOverlay.classList.add('hidden');
    game.setPaused(false);
    if (!mobile.enabled) game.requestPointerLock();
  } catch (err) {
    showToast(err.message || 'Lỗi kết nối phòng Online!');
  }
}

function renderRoomList(rooms) {
  roomCountBadge.textContent = `${rooms.length} phòng`;
  if (!rooms || rooms.length === 0) {
    roomListBox.innerHTML = `<div class="room-empty">Chưa có phòng nào — bấm <b>＋ Tạo phòng mới</b> để mở đấu trường!</div>`;
    return;
  }
  roomListBox.innerHTML = '';
  for (const r of rooms) {
    const isFull = r.count >= r.maxPlayers;
    const row = document.createElement('div');
    row.className = 'room-item';
    row.innerHTML = `
      <div class="room-item-info">
        <strong>#${r.code}</strong>
        <span class="room-slots ${isFull ? 'full' : ''}">${r.count}/${r.maxPlayers} người</span>
      </div>
      <button class="btn-chip ${isFull ? '' : 'btn-accent'}" ${isFull ? 'disabled' : ''}>
        ${isFull ? 'Đầy' : 'Vào phòng'}
      </button>
    `;
    const btn = row.querySelector('button');
    if (!isFull) {
      btn.addEventListener('click', () => joinRoomAndPlay(r.code));
    }
    roomListBox.appendChild(row);
  }
}

function renderScoreboard(playersMap) {
  if (!playersMap || playersMap.size === 0) {
    mpBoard.classList.add('hidden');
    sbRoomInfo.textContent = 'OFFLINE RANGE';
    sbBody.innerHTML = `<tr class="is-self"><td>${getPlayerName()}</td><td>${game.stats.hits}</td><td>0</td><td>-</td><td>100</td></tr>`;
    return;
  }
  mpBoard.classList.remove('hidden');
  const sorted = [...playersMap.values()].sort((a, b) => (b.kills || 0) - (a.kills || 0));
  mpBoard.innerHTML = sorted
    .map(
      (p) => `
      <div class="mp-row">
        <span class="mp-name"><i class="mp-dot" style="background:${p.color}"></i>${p.name}</span>
        <span class="mp-kd">${p.kills || 0}K / ${p.deaths || 0}D</span>
      </div>`
    )
    .join('');

  sbRoomInfo.textContent = `PHÒNG #${net.roomCode} (${playersMap.size}/4)`;
  sbBody.innerHTML = sorted
    .map((p) => {
      const k = p.kills || 0;
      const d = p.deaths || 0;
      const kd = d === 0 ? k.toFixed(1) : (k / d).toFixed(2);
      return `<tr class="${p.id === net.playerId ? 'is-self' : ''}">
        <td><span class="mp-name"><i class="mp-dot" style="background:${p.color}"></i>${p.name}</span></td>
        <td>${k}</td>
        <td>${d}</td>
        <td>${kd}</td>
        <td>${p.alive === false ? '0' : (p.hp ?? 100)}</td>
      </tr>`;
    })
    .join('');

  if (net.roomCode) {
    btnRoomCopy.classList.remove('hidden');
    btnRoomCopy.textContent = `🌐 #${net.roomCode} (${playersMap.size}/4) • Copy`;
  }
}

const net = new MultiplayerClient({
  onRoomList: (rooms) => renderRoomList(rooms),
  onWelcome: (msg) => {
    game.loadMap('ffa');
    game.setSpawn(msg.spawn);
    game.syncRemotePlayers(msg.players, msg.id);
    renderScoreboard(net.players);
    showToast(`Đã vào phòng #${msg.room} (${msg.players.length}/4)!`);
  },
  onPlayerJoined: (p) => {
    game.addRemotePlayer(p);
    renderScoreboard(net.players);
    addKillfeed(`+ ${p.name} vào phòng`);
  },
  onPlayerLeft: (id) => {
    game.removeRemotePlayer(id);
    renderScoreboard(net.players);
  },
  onPlayerState: (msg) => game.updateRemotePlayerState(msg),
  onPlayerShoot: (msg) => game.onRemoteShoot(msg),
  onPlayerDamaged: (msg) => {
    if (msg.victimId === net.playerId) {
      game.onLocalDamaged(msg.hp, msg.damage);
      flashDamage();
    }
    renderScoreboard(net.players);
  },
  onPlayerRegen: (msg) => {
    if (msg.id === net.playerId) {
      game.onLocalRegen(msg.hp);
    }
  },
  onPlayerKilled: (msg) => {
    game.onPlayerKilled(msg, net.playerId);
    renderScoreboard(net.players);
    const icon = msg.isMelee ? '[DAO]' : msg.headshot ? '[HS]' : '->';
    addKillfeed(`${msg.attackerName} ${icon} ${msg.victimName}`, msg.headshot || msg.isMelee);
    if (msg.victimId === net.playerId) {
      respawnBanner.classList.remove('hidden');
    }
  },
  onPlayerRespawn: (msg) => {
    game.onPlayerRespawn(msg, net.playerId);
    renderScoreboard(net.players);
    if (msg.id === net.playerId) {
      respawnBanner.classList.add('hidden');
      showToast('Đã hồi sinh!');
    }
  },
  onBarrelExplode: (idx) => game.explodeBarrelByIndex(idx),
  onError: (errMsg) => showToast(errMsg),
});

const game = new FPSGame(canvas, ds, {
  onHit: flashHitmarker,
  onDamage: flashDamage,
  onToast: showToast,
  onScoreboard: (mode) => {
    if (!startOverlay.classList.contains('hidden')) return;
    if (mode === 'toggle') {
      scoreboardOverlay.classList.toggle('hidden');
    } else {
      scoreboardOverlay.classList.toggle('hidden', !mode);
    }
    if (!scoreboardOverlay.classList.contains('hidden')) {
      renderScoreboard(net.players);
    }
  },
  onToggleLab: () => {
    if (!startOverlay.classList.contains('hidden')) return;
    const isHidden = labOverlay.classList.contains('hidden');
    if (isHidden) {
      labOverlay.classList.remove('hidden');
      game.setPaused(true);
    } else {
      labOverlay.classList.add('hidden');
      game.setPaused(false);
    }
  },
  onHudUpdate: (s) => {
    // Connection badge
    if (s.dsInput.hidConnected) {
      connDot.className = 'dot dot-hid';
      connText.textContent = `DualSense WebHID (${s.dsInput.transport})`;
    } else if (s.dsInput.connected) {
      connDot.className = 'dot dot-gp';
      connText.textContent = 'DualSense Gamepad API (Chưa mở WebHID)';
    } else {
      connDot.className = 'dot dot-off';
      connText.textContent = 'Chưa kết nối tay cầm (Đang dùng Phím/Chuột)';
    }

    if (s.dsInput.battery.level !== null) {
      batteryBadge.classList.remove('hidden');
      batteryBadge.textContent = `${s.dsInput.battery.charging ? '⚡' : '🔋'} ${s.dsInput.battery.level}%`;
    } else {
      batteryBadge.classList.add('hidden');
    }

    // Score & surface
    hudScore.textContent = s.stats.score;
    const acc = s.stats.shots > 0 ? Math.round((s.stats.hits / s.stats.shots) * 100) : 0;
    hudAcc.textContent = `${acc}%`;
    hudHs.textContent = s.stats.headshots;
    hudSurface.textContent = s.surface;

    // Weapon & ammo
    hudWeaponCat.textContent = s.weapon.category;
    hudWeaponName.textContent = s.weapon.name;
    hudTriggerInfo.textContent = s.weapon.triggerLabel;
    hudAmmo.textContent = s.weapon.isMelee ? '∞' : s.ammo;
    hudMag.textContent = s.weapon.isMelee ? '∞' : s.magSize;
    reloadBadge.classList.toggle('hidden', !s.reloading);

    // Red Dot ADS, Sniper Scope, Reload Progress Bar & Sprint Indicator
    const isScopedSniper = s.weapon.id === 'sniper' && s.adsBlend > 0.72;
    sniperScope.classList.toggle('hidden', !isScopedSniper);
    crosshair.classList.toggle('ads', s.adsBlend > 0.45 && !isScopedSniper);
    crosshair.classList.toggle('sprinting', s.sprinting);
    crosshair.style.opacity = isScopedSniper ? '0' : '1';

    reloadBarWrap.classList.toggle('hidden', !s.reloading);
    if (s.reloading) {
      reloadBarFill.style.width = `${Math.round(s.reloadProgress * 100)}%`;
    }
    const showMoveBadge = s.sliding || s.sprinting;
    sprintBadge.classList.toggle('hidden', !showMoveBadge);
    if (s.sliding) {
      sprintBadge.textContent = '🔥 SLIDING';
      sprintBadge.classList.add('sliding');
    } else if (s.sprinting) {
      sprintBadge.textContent = '⚡ SPRINT (L3)';
      sprintBadge.classList.remove('sliding');
    }

    const slots = weaponStrip.children;
    for (let i = 0; i < slots.length; i++) {
      slots[i].classList.toggle('active', i === s.weaponIndex);
    }

    // Mini telemetry bars
    barL2.style.width = `${Math.round(s.dsInput.l2 * 100)}%`;
    barR2.style.width = `${Math.round(s.dsInput.r2 * 100)}%`;
    barMotorL.style.width = `${Math.round((s.dsState.rumbleLeft / 255) * 100)}%`;
    barMotorR.style.width = `${Math.round((s.dsState.rumbleRight / 255) * 100)}%`;
    gyroIndicator.textContent = `GYRO: ${s.gyroEnabled ? 'ON' : 'OFF'}`;
    if (hudHpText) hudHpText.textContent = `❤️ HP ${Math.max(0, s.hp)}`;

    const lb = s.dsState.lightbar;
    const rgbStr = `rgb(${lb.r}, ${lb.g}, ${lb.b})`;
    lightbarPreview.style.background = rgbStr;
    lightbarPreview.style.boxShadow = `0 0 12px ${rgbStr}`;

    // Update Lab telemetry if open
    if (!labOverlay.classList.contains('hidden')) {
      dotL.style.transform = `translate(calc(-50% + ${s.dsInput.lx * 26}px), calc(-50% + ${s.dsInput.ly * 26}px))`;
      dotR.style.transform = `translate(calc(-50% + ${s.dsInput.rx * 26}px), calc(-50% + ${s.dsInput.ry * 26}px))`;
      valL.textContent = `${s.dsInput.lx.toFixed(2)}, ${s.dsInput.ly.toFixed(2)}`;
      valR.textContent = `${s.dsInput.rx.toFixed(2)}, ${s.dsInput.ry.toFixed(2)}`;
      teleL2.textContent = `${Math.round(s.dsInput.l2 * 100)}%`;
      teleR2.textContent = `${Math.round(s.dsInput.r2 * 100)}%`;
      teleGyro.textContent = `${s.dsInput.gyro.x.toFixed(2)} / ${s.dsInput.gyro.y.toFixed(2)} / ${s.dsInput.gyro.z.toFixed(2)}`;
      teleTouch.textContent = s.dsInput.touch.active
        ? `${(s.dsInput.touch.x * 100).toFixed(0)}%, ${(s.dsInput.touch.y * 100).toFixed(0)}%`
        : 'Inactive';
      teleTransport.textContent = s.dsInput.transport;
    }
  },
});

// Connect WebHID Handler
async function handleConnectHid() {
  try {
    const ok = await ds.connectWebHID();
    if (ok) {
      showToast(`Đã kết nối PS5 DualSense qua WebHID (${ds.input.transport})! Đã mở khoá Adaptive Triggers & LED.`);
      game.selectWeapon(game.weaponIndex, true);
    }
  } catch (err) {
    showToast(err.message || 'Không thể kết nối WebHID DualSense.');
  }
}

document.getElementById('btnConnectHid').addEventListener('click', handleConnectHid);
document.getElementById('btnConnectTop').addEventListener('click', handleConnectHid);
document.getElementById('btnLabConnect').addEventListener('click', handleConnectHid);

document.getElementById('btnPlayNow').addEventListener('click', () => {
  game.loadMap('range');
  game.setSpawn({ x: 0, y: 1.7, z: 14, yaw: 0 });
  startOverlay.classList.add('hidden');
  game.setPaused(false);
  if (!mobile.enabled) game.requestPointerLock();
});

canvas.addEventListener('click', () => {
  if (!game.paused && !game.pointerLocked) {
    game.requestPointerLock();
  }
});

document.getElementById('btnOpenLab').addEventListener('click', () => {
  startOverlay.classList.add('hidden');
  labOverlay.classList.remove('hidden');
  game.setPaused(true);
});

document.getElementById('btnCloseLab').addEventListener('click', () => {
  labOverlay.classList.add('hidden');
  game.setPaused(false);
});

// ---- Haptic Lab Controls Wiring ----

const rngHaptic = document.getElementById('rngHaptic');
const lblHaptic = document.getElementById('lblHaptic');
rngHaptic.addEventListener('input', () => {
  ds.hapticIntensity = Number(rngHaptic.value) / 100;
  lblHaptic.textContent = `${rngHaptic.value}%`;
});

const rngTrig = document.getElementById('rngTrig');
const lblTrig = document.getElementById('lblTrig');
rngTrig.addEventListener('input', () => {
  ds.triggerIntensity = Number(rngTrig.value) / 100;
  lblTrig.textContent = `${rngTrig.value}%`;
  if (chkLabOverride.checked) {
    applyManualTriggersIfEnabled();
  } else {
    ds.dirtyHid = true;
    game.selectWeapon(game.weaponIndex, true);
  }
});

const rngSens = document.getElementById('rngSens');
const lblSens = document.getElementById('lblSens');
rngSens.addEventListener('input', () => {
  game.lookSens = Number(rngSens.value);
  lblSens.textContent = Number(rngSens.value).toFixed(1);
});

const chkGyro = document.getElementById('chkGyro');
chkGyro.addEventListener('change', () => {
  game.gyroEnabled = chkGyro.checked;
});

// Manual Adaptive Trigger controls
const chkLabOverride = document.getElementById('chkLabOverride');
const selR2Mode = document.getElementById('selR2Mode');
const r2P1 = document.getElementById('r2P1');
const r2P2 = document.getElementById('r2P2');
const r2P3 = document.getElementById('r2P3');
const selL2Mode = document.getElementById('selL2Mode');
const l2P1 = document.getElementById('l2P1');
const l2P2 = document.getElementById('l2P2');
const l2P3 = document.getElementById('l2P3');

function applyManualTriggersIfEnabled() {
  if (!chkLabOverride.checked) return;
  ds.setTriggerR(selR2Mode.value, Number(r2P1.value), Number(r2P2.value), Number(r2P3.value));
  ds.setTriggerL(selL2Mode.value, Number(l2P1.value), Number(l2P2.value), Number(l2P3.value));
}

chkLabOverride.addEventListener('change', () => {
  game.labOverrideTriggers = chkLabOverride.checked;
  if (chkLabOverride.checked) {
    applyManualTriggersIfEnabled();
    showToast('Đang áp dụng cấu hình Adaptive Trigger thủ công!');
  } else {
    game.selectWeapon(game.weaponIndex, true);
    showToast('Đã trả Adaptive Trigger về chế độ tự động theo súng.');
  }
});

[selR2Mode, r2P1, r2P2, r2P3, selL2Mode, l2P1, l2P2, l2P3].forEach((el) => {
  el.addEventListener('input', () => {
    if (!chkLabOverride.checked) {
      chkLabOverride.checked = true;
      game.labOverrideTriggers = true;
    }
    applyManualTriggersIfEnabled();
  });
});

// Haptic motor & preset buttons
document.querySelectorAll('.btn-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const motor = btn.dataset.motor;
    const preset = btn.dataset.preset;
    if (motor === 'left') {
      ds.pulseHaptic(1.0, 0.0, 350);
    } else if (motor === 'right') {
      ds.pulseHaptic(0.0, 1.0, 350);
    } else if (preset) {
      ds.playPreset(preset);
    }
  });
});

// Lightbar RGB
const inpLightbar = document.getElementById('inpLightbar');
inpLightbar.addEventListener('input', () => {
  const hex = inpLightbar.value;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  chkLabOverride.checked = true;
  game.labOverrideTriggers = true;
  ds.setLightbar(r, g, b);
});

document.querySelectorAll('.swatch').forEach((sw) => {
  sw.addEventListener('click', () => {
    const [r, g, b] = sw.dataset.rgb.split(',').map(Number);
    chkLabOverride.checked = true;
    game.labOverrideTriggers = true;
    ds.setLightbar(r, g, b);
  });
});

// 5 Player LEDs
document.querySelectorAll('.led-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    btn.classList.toggle('active');
    let mask = 0;
    document.querySelectorAll('.led-btn.active').forEach((a) => {
      mask |= Number(a.dataset.bit);
    });
    ds.setPlayerLeds(mask);
  });
});

// Mute LED
document.querySelectorAll('.mute-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    ds.setMuteLed(Number(btn.dataset.mute));
  });
});

// Attach Multiplayer & CoD Mobile Touch Controller
game.attachNetwork(net);

const mobile = new MobileTouchController(mobileControlsEl, {
  onLook: (dx, dy) => game.applyTouchLook(dx, dy),
  onFireTap: () => {
    const w = WEAPONS[game.weaponIndex];
    if (w.isMelee) game.performMelee();
    else if (!w.auto) game.tryFire();
  },
  onJump: () => game.triggerJump(),
  onCrouchSlide: () => game.triggerCrouchOrSlide(),
  onReload: () => game.startReload(),
  onNextWeapon: () => game.selectWeapon(game.weaponIndex + 1),
  onMelee: () => game.performMelee(),
});
game.attachMobile(mobile);

document.getElementById('btnCreateRoom').addEventListener('click', () => {
  const randomNumericCode = String(Math.floor(1000 + Math.random() * 9000));
  joinRoomAndPlay(randomNumericCode);
});

// Connect WS right on login screen to stream live room list!
net.ensureSocket().then(() => {
  if (invitedRoom) {
    joinRoomAndPlay(invitedRoom);
  }
}).catch(() => {
  roomListBox.innerHTML = `<div class="room-empty">Offline — bấm <b>Tập bắn (Offline)</b> để chơi 1 mình.</div>`;
});

btnRoomCopy.addEventListener('click', async () => {
  if (!net.roomCode) return;
  const inviteUrl = `${location.origin}${location.pathname}?room=${net.roomCode}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    showToast(`Đã copy link mời phòng ${net.roomCode}! Gửi cho bạn bè vào chơi ngay.`);
  } catch (_) {
    showToast(`Link phòng: ${inviteUrl}`);
  }
});

btnToggleTouch.addEventListener('click', () => {
  mobile.setEnabled(!mobile.enabled);
  showToast(mobile.enabled ? 'Đã bật nút điều khiển cảm ứng Mobile!' : 'Đã tắt nút cảm ứng Mobile.');
});

btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

// Start 3D Engine Loop
game.start();
