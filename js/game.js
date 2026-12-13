import * as THREE from 'three';
import { WEAPONS, buildWeaponMesh } from './weapons.js';

export class FPSGame {
  constructor(canvas, dualsense, callbacks = {}) {
    this.canvas = canvas;
    this.ds = dualsense;
    this.callbacks = callbacks; // { onHudUpdate, onHit, onToggleLab, onToast }

    // Three.js core
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d131d);
    this.scene.fog = new THREE.FogExp2(0x0d131d, 0.014);

    this.baseFov = 75;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.05, 160);
    this.scene.add(this.camera);

    // Player state
    this.player = {
      pos: new THREE.Vector3(0, 1.7, 14),
      vel: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      roll: 0,
      height: 1.7,
      hp: 100,
      alive: true,
      crouching: false,
      sprinting: false,
      sprintToggle: false,
      sliding: false,
      slideTimer: 0,
      slideDuration: 0.65,
      slideCooldownUntil: 0,
      slideDir: new THREE.Vector3(),
      slideHapticTick: 0,
      grounded: true,
      stepAccum: 0,
      currentSurface: 'CONCRETE',
    };
    this.prevKeyC = false;

    // Multiplayer & Mobile hooks
    this.net = null;
    this.mobile = null;
    this.remotePlayers = new Map(); // id -> { group, body, head, hpBar, data, targetPos, targetYaw }

    // Controls & settings
    this.keys = {};
    this.mouseDown = false;
    this.mouseAds = false;
    this.pointerLocked = false;
    this.paused = true; // true when overlay/lab is open
    this.gyroEnabled = false;
    this.lookSens = 2.4;
    this.gyroSens = 2.2;
    this.labOverrideTriggers = false;

    // Weapon state
    this.weaponIndex = 1; // Start with VX-47 Carbine
    this.ammo = WEAPONS.map((w) => w.magSize);
    this.reloading = false;
    this.reloadStartTime = 0;
    this.reloadEndTime = 0;
    this.autoReloadAt = 0;
    this.lastFireTime = 0;
    this.adsBlend = 0;
    this.r2SemiLocked = false;
    this.weaponMeshes = [];
    this.weaponHolder = new THREE.Group();
    this.camera.add(this.weaponHolder);

    // Recoil & feel
    this.recoilOffset = 0;
    this.recoilPitchRecover = 0;
    this.screenShake = 0;
    this.muzzleFlashTimer = 0;
    this.lightbarFlashUntil = 0;

    // Score & stats
    this.stats = {
      score: 0,
      hits: 0,
      headshots: 0,
      shots: 0,
      streak: 0,
    };

    // World entities
    this.targets = [];
    this.barrels = [];
    this.tracers = [];
    this.particles = [];
    this.surfacePads = [];
    this.raycaster = new THREE.Raycaster();

    this._buildEnvironment();
    this._buildWeapons();
    this._spawnInitialTargets();
    this._bindInput();

    this.selectWeapon(this.weaponIndex, true);
    this._clock = new THREE.Clock();
  }

  _buildEnvironment() {
    // Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x2c3a4f, 1.35);
    this.scene.add(hemi);

    // Subtle fill light attached to camera so 3D weapon viewmodel is always crisp
    const gunFill = new THREE.PointLight(0xe0f2fe, 0.9, 6);
    gunFill.position.set(0.3, 0.4, 0.2);
    this.camera.add(gunFill);

    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(14, 28, 16);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 85;
    dir.shadow.camera.left = -32;
    dir.shadow.camera.right = 32;
    dir.shadow.camera.top = 32;
    dir.shadow.camera.bottom = -32;
    this.scene.add(dir);

    // Procedural tactical grid floor texture
    const gridCanvas = document.createElement('canvas');
    gridCanvas.width = 512;
    gridCanvas.height = 512;
    const ctx = gridCanvas.getContext('2d');
    ctx.fillStyle = '#18202c';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#263347';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, 512, 512);
    ctx.strokeStyle = '#1f2a3a';
    ctx.lineWidth = 2;
    for (let i = 64; i < 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    const floorTex = new THREE.CanvasTexture(gridCanvas);
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(22, 26);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(76, 92),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.78, metalness: 0.15 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Arena perimeter walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x131b26, roughness: 0.85, metalness: 0.2 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x00d2ff,
      emissive: 0x00d2ff,
      emissiveIntensity: 1.2,
    });

    const addWall = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.scene.add(m);
    };
    addWall(76, 12, 1.5, 0, 6, -34); // Back target wall
    addWall(76, 8, 1.5, 0, 4, 24);   // Behind player
    addWall(1.5, 10, 60, -26, 5, -5); // Left wall
    addWall(1.5, 10, 60, 26, 5, -5);  // Right wall

    // Glowing horizontal lane trim strips
    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(50, 0.18, 0.2), trimMat);
    backTrim.position.set(0, 7.2, -33.1);
    this.scene.add(backTrim);

    // Overhead structural arches + neon lights
    for (let z = 12; z >= -28; z -= 10) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(52, 0.5, 0.6), wallMat);
      beam.position.set(0, 10.5, z);
      this.scene.add(beam);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(22, 0.12, 0.22),
        new THREE.MeshBasicMaterial({ color: 0x8be9ff })
      );
      strip.position.set(0, 10.18, z);
      this.scene.add(strip);
    }

    // Distance marker lines on the range floor (10m, 20m, 35m)
    const distMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.45 });
    for (const zPos of [4, -6, -18, -28]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(46, 0.12), distMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.015, zPos);
      this.scene.add(line);
    }

    // Tactical cover blocks
    const coverMat = new THREE.MeshStandardMaterial({ color: 0x253042, roughness: 0.6, metalness: 0.3 });
    const covers = [
      [-8, 0.75, 4, 3.2, 1.5, 0.8],
      [8, 0.75, 4, 3.2, 1.5, 0.8],
      [-14, 1.1, -8, 2.4, 2.2, 1.2],
      [14, 1.1, -8, 2.4, 2.2, 1.2],
    ];
    for (const [x, y, z, w, h, d] of covers) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), coverMat);
      c.position.set(x, y, z);
      c.castShadow = true;
      c.receiveShadow = true;
      this.scene.add(c);
    }

    // 4 Tactile Haptic Surface Pads near player area!
    this._createSurfacePad('GRAVEL', -9.5, 11.5, 4.8, 4.8, 0xb8864b, 'surface_gravel');
    this._createSurfacePad('METAL GRATE', -3.2, 11.5, 4.8, 4.8, 0x4f6d8a, 'surface_metal');
    this._createSurfacePad('WATER', 3.2, 11.5, 4.8, 4.8, 0x0ea5e9, 'surface_water');
    this._createSurfacePad('JUMP PAD', 9.5, 11.5, 4.8, 4.8, 0x10f091, 'jumppad');
  }

  _createSurfacePad(label, x, z, w, d, colorHex, hapticPreset) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: label === 'JUMP PAD' ? 0.55 : 0.18,
      roughness: label === 'WATER' ? 0.1 : 0.75,
      metalness: label === 'METAL GRATE' ? 0.8 : 0.1,
      transparent: label === 'WATER',
      opacity: label === 'WATER' ? 0.72 : 1,
    });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), mat);
    pad.position.set(x, 0.04, z);
    pad.receiveShadow = true;
    this.scene.add(pad);

    // Floating label billboard using CanvasTexture
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(10, 16, 26, 0.75)';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#' + colorHex.toString(16).padStart(6, '0');
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 33);

    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true })
    );
    sprite.position.set(x, 0.85, z - d * 0.52);
    sprite.scale.set(2.4, 0.6, 1);
    this.scene.add(sprite);

    this.surfacePads.push({
      label,
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      hapticPreset,
      isJumpPad: label === 'JUMP PAD',
    });
  }

  _buildWeapons() {
    for (const w of WEAPONS) {
      const mesh = buildWeaponMesh(w);
      mesh.visible = false;
      this.weaponHolder.add(mesh);
      this.weaponMeshes.push(mesh);
    }
    this.weaponHolder.position.set(0.24, -0.22, -0.44);
  }

  _spawnInitialTargets() {
    // Clear existing
    for (const t of this.targets) this.scene.remove(t.group);
    for (const b of this.barrels) this.scene.remove(b.mesh);
    this.targets = [];
    this.barrels = [];

    // 1. Static Precision Bullseye Targets (near & mid range)
    const staticPositions = [
      [-10, 0, -4],
      [-4, 0, -10],
      [4, 0, -10],
      [10, 0, -4],
      [0, 0, -24],
    ];
    for (const [x, y, z] of staticPositions) {
      this._createBullseyeTarget(x, y, z, false);
    }

    // 2. Moving Strafing Holo-Drones
    const droneConfigs = [
      { x: -11, y: 2.6, z: -16, range: 6.5, speed: 1.5 },
      { x: 0, y: 3.4, z: -19, range: 9.0, speed: 2.1 },
      { x: 11, y: 2.4, z: -14, range: 6.0, speed: 1.8 },
      { x: 0, y: 4.5, z: -29, range: 13.0, speed: 2.6 },
    ];
    for (const cfg of droneConfigs) {
      this._createDroneTarget(cfg);
    }

    // 3. Explosive Red Barrels (for huge shockwave haptic tests!)
    const barrelPositions = [
      [-6.5, 0.7, -6],
      [6.5, 0.7, -6],
      [-15, 0.7, -18],
      [15, 0.7, -18],
      [0, 0.7, -14],
    ];
    for (const [x, y, z] of barrelPositions) {
      this._createBarrel(x, y, z);
    }
  }

  _createBullseyeTarget(x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.5, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 })
    );
    post.position.y = 0.75;
    group.add(post);

    // Body plate
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.5,
      emissive: 0x0f172a,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.25, 0.12), bodyMat);
    body.position.y = 1.65;
    body.castShadow = true;
    body.userData = { targetType: 'body' };
    group.add(body);

    // Head / Bullseye glowing ring
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xff3b5c,
      emissive: 0xff2244,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    });
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 20), headMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 2.52, 0);
    head.userData = { targetType: 'head' };
    group.add(head);

    this.scene.add(group);
    const targetObj = {
      kind: 'bullseye',
      group,
      meshes: [body, head],
      hp: 100,
      maxHp: 100,
      downUntil: 0,
    };
    body.userData.target = targetObj;
    head.userData.target = targetObj;
    this.targets.push(targetObj);
  }

  _createDroneTarget(cfg) {
    const group = new THREE.Group();
    group.position.set(cfg.x, cfg.y, cfg.z);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00b8ff,
      emissiveIntensity: 0.85,
      metalness: 0.5,
      roughness: 0.2,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 1), coreMat);
    core.userData = { targetType: 'head' };
    group.add(core);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.06, 10, 24),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.6 })
    );
    ring.userData = { targetType: 'body' };
    group.add(ring);

    this.scene.add(group);
    const targetObj = {
      kind: 'drone',
      group,
      meshes: [core, ring],
      baseX: cfg.x,
      baseY: cfg.y,
      range: cfg.range,
      speed: cfg.speed,
      phase: Math.random() * Math.PI * 2,
      hp: 80,
      maxHp: 80,
      downUntil: 0,
    };
    core.userData.target = targetObj;
    ring.userData.target = targetObj;
    this.targets.push(targetObj);
  }

  _createBarrel(x, y, z) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.35,
      metalness: 0.45,
      roughness: 0.4,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.35, 18), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.475, 0.475, 0.22, 18),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    mesh.add(stripe);

    this.scene.add(mesh);
    const barrelObj = {
      kind: 'barrel',
      mesh,
      basePos: new THREE.Vector3(x, y, z),
      alive: true,
      respawnAt: 0,
    };
    mesh.userData = { barrel: barrelObj };
    this.barrels.push(barrelObj);
  }

  _bindInput() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        if (this.callbacks.onToggleLab) this.callbacks.onToggleLab();
        return;
      }
      this.keys[e.code] = true;
      if (this.paused) return;
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'Digit1') this.selectWeapon(0);
      if (e.code === 'Digit2') this.selectWeapon(1);
      if (e.code === 'Digit3') this.selectWeapon(2);
      if (e.code === 'Digit4') this.selectWeapon(3);
      if (e.code === 'Digit5') this.selectWeapon(4);
      if (e.code === 'KeyG') this.toggleGyro();
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || this.paused) return;
      this.player.yaw -= e.movementX * 0.0022;
      this.player.pitch = Math.max(-1.35, Math.min(1.35, this.player.pitch - e.movementY * 0.0022));
    });

    window.addEventListener('mousedown', (e) => {
      if (this.paused) return;
      if (e.button === 0) {
        this.mouseDown = true;
        if (!WEAPONS[this.weaponIndex].auto) this.tryFire();
      } else if (e.button === 2) {
        this.mouseAds = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.mouseAds = false;
    });

    window.addEventListener('contextmenu', (e) => {
      if (!this.paused) e.preventDefault();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });
  }

  requestPointerLock() {
    if (this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch (_) {
        // Ignore pointer lock restriction in non-interactive/embedded frames
      }
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.mouseDown = false;
      this.mouseAds = false;
      this.exitPointerLock();
    }
  }

  attachNetwork(net) {
    this.net = net;
  }

  attachMobile(mobile) {
    this.mobile = mobile;
  }

  applyTouchLook(dx, dy) {
    if (this.paused || !this.player.alive) return;
    const adsScale = this.adsBlend > 0.35 ? 0.55 : 1.0;
    const sens = 0.0052 * adsScale;
    this.player.yaw -= dx * sens;
    this.player.pitch = Math.max(-1.35, Math.min(1.35, this.player.pitch - dy * sens));
  }

  triggerJump() {
    if (this.paused || !this.player.alive || !this.player.grounded) return;
    const now = performance.now();
    if (this.player.sliding) {
      this.player.sliding = false;
      this.player.slideCooldownUntil = now + 350;
    }
    this.player.vel.y = 6.6;
    this.player.grounded = false;
    this.ds.pulseHaptic(0.2, 0.15, 65);
  }

  triggerCrouchOrSlide() {
    if (this.paused || !this.player.alive) return;
    const now = performance.now();
    if (
      (this.player.sprinting || (this.mobile && this.mobile.autoSprint)) &&
      this.player.grounded &&
      !this.player.sliding &&
      now >= this.player.slideCooldownUntil
    ) {
      this._startSlide();
    } else if (this.mobile) {
      this.mobile.crouching = !this.mobile.crouching;
    }
  }

  _startSlide() {
    const forward = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    this.player.sliding = true;
    this.player.slideTimer = this.player.slideDuration;
    this.player.sprintToggle = false;
    this.player.sprinting = false;
    this.player.slideDir.copy(forward).normalize();
    this.player.slideHapticTick = 0;
    this.ds.pulseHaptic(0.65, 0.45, 95);
    this.ds.playSlideSound();
    this.screenShake = Math.min(0.06, this.screenShake + 0.025);
  }

  setSpawn(spawn) {
    if (!spawn) return;
    this.player.pos.set(spawn.x, spawn.y || 1.7, spawn.z);
    this.player.yaw = spawn.yaw || 0;
    this.player.pitch = 0;
    this.player.vel.set(0, 0, 0);
    this.player.hp = 100;
    this.player.alive = true;
    this.player.sliding = false;
    this.ammo = WEAPONS.map((w) => w.magSize);
    this.reloading = false;
    this.selectWeapon(this.weaponIndex, true);
  }

  // ---- Multiplayer 3D Remote Avatars ----

  syncRemotePlayers(playersList, selfId) {
    // Remove players no longer present
    const validIds = new Set(playersList.map((p) => p.id));
    for (const [id] of this.remotePlayers) {
      if (!validIds.has(id)) this.removeRemotePlayer(id);
    }
    for (const p of playersList) {
      if (p.id === selfId) continue;
      if (!this.remotePlayers.has(p.id)) {
        this.addRemotePlayer(p);
      }
    }
  }

  addRemotePlayer(p) {
    if (this.remotePlayers.has(p.id)) return;
    const group = new THREE.Group();
    group.position.set(p.x, (p.y || 1.7) - 1.7, p.z);

    const color = new THREE.Color(p.color || '#00d2ff');
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.4,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });

    // Legs
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.78, 0.34), armorMat);
    legs.position.y = 0.39;
    legs.userData = { remotePlayerId: p.id, targetType: 'body' };
    group.add(legs);

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.4), armorMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    torso.userData = { remotePlayerId: p.id, targetType: 'body' };
    group.add(torso);

    // Neon chest trim
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.42), glowMat);
    trim.position.y = 1.24;
    trim.userData = { remotePlayerId: p.id, targetType: 'body' };
    group.add(trim);

    // Head + Glowing Visor (Headshot Hitbox!)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), armorMat);
    head.position.y = 1.68;
    head.castShadow = true;
    head.userData = { remotePlayerId: p.id, targetType: 'head' };
    group.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), glowMat);
    visor.position.set(0, 1.7, -0.18);
    visor.userData = { remotePlayerId: p.id, targetType: 'head' };
    group.add(visor);

    // Simple rifle in right hand
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.65), armorMat);
    gun.position.set(0.36, 1.18, -0.32);
    group.add(gun);

    // Nameplate sprite
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 256;
    labelCanvas.height = 64;
    const ctx = labelCanvas.getContext('2d');
    ctx.fillStyle = 'rgba(10, 16, 28, 0.78)';
    ctx.fillRect(10, 10, 236, 44);
    ctx.strokeStyle = p.color || '#00d2ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.name || p.id, 128, 33);

    const nameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(labelCanvas), transparent: true })
    );
    nameSprite.position.set(0, 2.25, 0);
    nameSprite.scale.set(1.8, 0.45, 1);
    group.add(nameSprite);

    this.scene.add(group);
    this.remotePlayers.set(p.id, {
      id: p.id,
      group,
      meshes: [legs, torso, trim, head, visor],
      data: { ...p },
      targetPos: new THREE.Vector3(p.x, (p.y || 1.7) - 1.7, p.z),
      targetYaw: p.yaw || 0,
    });
  }

  removeRemotePlayer(id) {
    const rp = this.remotePlayers.get(id);
    if (!rp) return;
    this.scene.remove(rp.group);
    this.remotePlayers.delete(id);
  }

  updateRemotePlayerState(msg) {
    const rp = this.remotePlayers.get(msg.id);
    if (!rp) return;
    rp.targetPos.set(msg.x, (msg.y || 1.7) - 1.7, msg.z);
    rp.targetYaw = msg.yaw || 0;
    rp.data.crouching = !!msg.crouching;
    rp.data.sliding = !!msg.sliding;
  }

  onRemoteShoot(msg) {
    if (msg.start && msg.end) {
      const s = new THREE.Vector3(msg.start.x, msg.start.y, msg.start.z);
      const e = new THREE.Vector3(msg.end.x, msg.end.y, msg.end.z);
      this._spawnTracer(s, e, msg.color || '#ffa800');
      this.ds.playTone(340, 0.04, 'sawtooth', 0.08);
    }
  }

  onLocalDamaged(hp, damage) {
    this.player.hp = hp;
    this.screenShake = Math.min(0.18, this.screenShake + 0.09);
    this.ds.pulseHaptic(0.85, 0.65, 160);
    this.ds.setLightbar(255, 25, 45);
    this.lightbarFlashUntil = performance.now() + 260;
    this.ds.playTone(150, 0.11, 'sawtooth', 0.22);
    if (this.callbacks.onDamage) this.callbacks.onDamage(hp, damage);
  }

  onPlayerKilled(msg, selfId) {
    if (msg.victimId === selfId) {
      this.player.alive = false;
      this.player.hp = 0;
      this.ds.playPreset('explosion');
      this.ds.setTriggerR('off');
    } else {
      const rp = this.remotePlayers.get(msg.victimId);
      if (rp) {
        rp.group.visible = false;
        this._spawnImpactSparks(rp.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)), '#ff3b5c', 26);
      }
    }
  }

  onPlayerRespawn(msg, selfId) {
    if (msg.id === selfId) {
      this.setSpawn(msg.spawn);
    } else {
      const rp = this.remotePlayers.get(msg.id);
      if (rp) {
        rp.targetPos.set(msg.spawn.x, (msg.spawn.y || 1.7) - 1.7, msg.spawn.z);
        rp.group.position.copy(rp.targetPos);
        rp.group.visible = true;
      }
    }
  }

  explodeBarrelByIndex(idx) {
    const b = this.barrels[idx];
    if (b && b.alive) this._explodeBarrel(b, false);
  }

  toggleGyro() {
    this.gyroEnabled = !this.gyroEnabled;
    this.ds.pulseHaptic(0.1, 0.45, 50);
    if (this.callbacks.onToast) {
      this.callbacks.onToast(this.gyroEnabled ? 'Gyro Aim: BẬT (Nghiêng tay cầm để ngắm)' : 'Gyro Aim: TẮT');
    }
  }

  resetTargets() {
    this._spawnInitialTargets();
    this.ds.pulseHaptic(0.3, 0.5, 110);
    if (this.callbacks.onToast) this.callbacks.onToast('Đã làm mới toàn bộ bia & thùng nổ!');
  }

  selectWeapon(idx, silent = false) {
    const newIdx = ((idx % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
    this.weaponIndex = newIdx;
    this.reloading = false;
    this.r2SemiLocked = false;

    this.weaponMeshes.forEach((m, i) => {
      m.visible = i === newIdx;
    });

    const w = WEAPONS[newIdx];
    this._applyWeaponDualSenseProfile(w);

    if (!silent) {
      this.ds.pulseHaptic(0.22, 0.52, 75);
      this.ds.playTone(540, 0.05, 'triangle', 0.12);
    }
  }

  _applyWeaponDualSenseProfile(w) {
    const currentAmmo = this.ammo[this.weaponIndex];
    if (!this.labOverrideTriggers) {
      if (currentAmmo <= 0) {
        // Empty magazine -> trigger goes completely slack/free (0x05) like an empty chamber
        this.ds.setTriggerR('off');
        this.ds.setMuteLed(2); // Pulse mute LED for empty ammo
      } else {
        this.ds.setTriggerR(w.triggerR.mode, w.triggerR.p1, w.triggerR.p2, w.triggerR.p3);
        this.ds.setMuteLed(0);
      }
      this.ds.setTriggerL(w.triggerL.mode, w.triggerL.p1, w.triggerL.p2, w.triggerL.p3);
    }

    if (performance.now() > this.lightbarFlashUntil) {
      this.ds.setLightbar(w.lightbar.r, w.lightbar.g, w.lightbar.b);
    }

    // Map ammo ratio to the 5 Player Indicator LEDs under the Touchpad
    const ratio = currentAmmo / w.magSize;
    const bars = currentAmmo === 0 ? 0 : Math.max(1, Math.ceil(ratio * 5));
    const ledMasks = [0x00, 0x04, 0x0a, 0x0e, 0x1b, 0x1f];
    this.ds.setPlayerLeds(ledMasks[bars] ?? 0x1f);
  }

  startReload() {
    const w = WEAPONS[this.weaponIndex];
    if (this.reloading || this.ammo[this.weaponIndex] >= w.magSize) return;
    const now = performance.now();
    this.reloading = true;
    this.autoReloadAt = 0;
    this.reloadStartTime = now;
    this.reloadEndTime = now + w.reloadMs;
    this.player.sprintToggle = false;
    this.ds.playPreset('reload');
    this.ds.playTone(320, 0.08, 'square', 0.1);
    if (!this.labOverrideTriggers) {
      this.ds.setTriggerR('off');
    }
    this.ds.setLightbar(255, 220, 60);
    this.ds.setMuteLed(1);
  }

  tryFire() {
    const now = performance.now();
    const w = WEAPONS[this.weaponIndex];
    if (this.reloading || !this.player.alive) return;
    const interval = 60000 / w.rpm;
    if (now - this.lastFireTime < interval) return;

    if (this.ammo[this.weaponIndex] <= 0) {
      this.startReload();
      return;
    }

    this.player.sprintToggle = false;
    this.lastFireTime = now;
    this.ammo[this.weaponIndex]--;
    this.stats.shots++;

    // Haptics + Sound + Lightbar muzzle flash
    this.ds.pulseHaptic(w.hapticShot.heavy, w.hapticShot.crisp, w.hapticShot.duration);
    if (w.postShotPreset) {
      this.ds.playPreset(w.postShotPreset);
    }
    this.ds.playGunSound(w.id);

    this.ds.setLightbar(255, 240, 210);
    this.lightbarFlashUntil = now + 75;

    // Weapon kickback & camera recoil
    this.recoilOffset = Math.min(0.18, this.recoilOffset + w.recoilKick);
    this.player.pitch = Math.min(1.35, this.player.pitch + w.recoilPitch);
    this.screenShake = Math.min(0.06, this.screenShake + w.recoilPitch * 0.65);
    this.muzzleFlashTimer = 0.055;

    // Raycast pellets
    const isAds = this.mouseAds || this.ds.input.l2 > 0.35 || !!(this.mobile && this.mobile.adsToggle);
    const spread = isAds ? w.adsSpread : w.spread;

    const shootable = [];
    for (const t of this.targets) {
      if (t.downUntil <= now) shootable.push(...t.meshes);
    }
    for (const b of this.barrels) {
      if (b.alive) shootable.push(b.mesh);
    }
    for (const rp of this.remotePlayers.values()) {
      if (rp.group.visible) shootable.push(...rp.meshes);
    }

    const muzzleWorld = new THREE.Vector3();
    const activeMesh = this.weaponMeshes[this.weaponIndex];
    const flashObj = activeMesh.getObjectByName('muzzleFlash');
    if (flashObj) flashObj.getWorldPosition(muzzleWorld);
    else this.camera.getWorldPosition(muzzleWorld);

    let hitAny = false;
    let hitHead = false;
    let lastEndPoint = null;

    for (let p = 0; p < w.pellets; p++) {
      const sx = (Math.random() - 0.5) * spread * 2;
      const sy = (Math.random() - 0.5) * spread * 2;
      this.raycaster.setFromCamera(new THREE.Vector2(sx, sy), this.camera);
      const hits = this.raycaster.intersectObjects(shootable, false);

      let endPoint;
      if (hits.length > 0) {
        const hit = hits[0];
        endPoint = hit.point;
        this._spawnImpactSparks(hit.point, w.accentHex, 7);

        if (hit.object.userData.remotePlayerId) {
          const isHead = hit.object.userData.targetType === 'head';
          const dmg = Math.round(isHead ? w.damage * 2.1 : w.damage);
          hitAny = true;
          if (isHead) hitHead = true;
          if (this.net && this.net.connected) {
            this.net.sendHitPlayer(hit.object.userData.remotePlayerId, dmg, isHead, w.name);
          }
          this._spawnImpactSparks(hit.point, isHead ? '#ff2244' : '#ffffff', 12);
        } else if (hit.object.userData.barrel) {
          this._explodeBarrel(hit.object.userData.barrel, true);
          hitAny = true;
        } else if (hit.object.userData.target) {
          const target = hit.object.userData.target;
          const isHead = hit.object.userData.targetType === 'head';
          const dmg = isHead ? w.damage * 2.2 : w.damage;
          target.hp -= dmg;
          hitAny = true;
          if (isHead) hitHead = true;

          if (target.hp <= 0) {
            target.downUntil = now + 3200;
            target.group.visible = false;
            this._spawnImpactSparks(hit.point, isHead ? '#ff3b5c' : '#00e5ff', 18);
            this.stats.score += isHead ? 250 : 120;
            this.stats.streak++;
          } else {
            this.stats.score += isHead ? 50 : 25;
          }
        }
      } else {
        endPoint = this.raycaster.ray.origin.clone().add(this.raycaster.ray.direction.clone().multiplyScalar(65));
      }

      lastEndPoint = endPoint;
      this._spawnTracer(muzzleWorld, endPoint, w.accentHex);
    }

    if (this.net && this.net.connected && lastEndPoint) {
      this.net.sendShoot(
        { x: muzzleWorld.x, y: muzzleWorld.y, z: muzzleWorld.z },
        { x: lastEndPoint.x, y: lastEndPoint.y, z: lastEndPoint.z },
        w.accentHex
      );
    }

    if (hitAny) {
      this.stats.hits++;
      if (hitHead) {
        this.stats.headshots++;
        this.ds.playPreset('headshot');
        this.ds.playTone(1480, 0.09, 'sine', 0.2);
      } else {
        this.ds.playPreset('hitmarker');
        this.ds.playTone(880, 0.05, 'triangle', 0.14);
      }
      if (this.callbacks.onHit) this.callbacks.onHit(hitHead);
    }

    // Update triggers & player LEDs for remaining ammo
    this._applyWeaponDualSenseProfile(w);

    // Auto-reload automatically after firing the last round in the magazine!
    if (this.ammo[this.weaponIndex] <= 0) {
      this.autoReloadAt = now + 180;
    }
  }

  _explodeBarrel(barrel, broadcast = true) {
    if (!barrel.alive) return;
    barrel.alive = false;
    barrel.mesh.visible = false;
    barrel.respawnAt = performance.now() + 6500;

    if (broadcast && this.net && this.net.connected) {
      const idx = this.barrels.indexOf(barrel);
      if (idx >= 0) this.net.sendBarrelExplode(idx);
    }

    const pos = barrel.mesh.position.clone();
    this._spawnImpactSparks(pos, '#ff6a00', 42, 12);
    this._spawnImpactSparks(pos, '#facc15', 24, 8);

    // Distance-scaled shockwave haptics!
    const dist = this.player.pos.distanceTo(pos);
    const falloff = Math.max(0.35, 1 - dist / 40);
    this.screenShake = Math.min(0.24, this.screenShake + 0.18 * falloff);
    this.ds.playPreset('explosion');
    this.ds.playExplosionSound();
    this.ds.setLightbar(255, 40, 10);
    this.lightbarFlashUntil = performance.now() + 450;

    this.stats.score += 300;
  }

  _spawnTracer(start, end, hexColor) {
    const geom = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(hexColor),
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.075 });
  }

  _spawnImpactSparks(pos, hexColor, count = 10, speed = 6) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hexColor) });
    const geom = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geom, mat);
      m.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed,
        Math.random() * speed * 0.9 + 1,
        (Math.random() - 0.5) * speed
      );
      this.scene.add(m);
      this.particles.push({ mesh: m, vel, life: 0.35 + Math.random() * 0.35 });
    }
  }

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this._clock.getDelta());
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }

  update(dt) {
    const now = performance.now();

    // Always poll DualSense so Haptic Lab telemetry stays live even when paused!
    this.ds.poll();

    // Options button toggles Haptic Lab
    if (this.ds.justPressed('options')) {
      if (this.callbacks.onToggleLab) this.callbacks.onToggleLab();
    }

    if (!this.paused && this.player.alive) {
      this._updatePlayer(dt, now);
      this._updateWeapons(dt, now);
    }

    // Stream local state to online multiplayer room (~25Hz)
    if (this.net && this.net.connected) {
      this.net.sendState({
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        crouching: this.player.crouching,
        sliding: this.player.sliding,
        weaponIndex: this.weaponIndex,
      });
    }

    this._updateWorld(dt, now);

    // Restore weapon lightbar color after flash
    if (now > this.lightbarFlashUntil && !this.reloading && !this.labOverrideTriggers) {
      const w = WEAPONS[this.weaponIndex];
      this.ds.setLightbar(w.lightbar.r, w.lightbar.g, w.lightbar.b);
    }

    if (this.callbacks.onHudUpdate) {
      this.callbacks.onHudUpdate(this.getHudState());
    }
  }

  _updatePlayer(dt, now) {
    const inp = this.ds.input;

    // Look via Right Stick
    if (Math.abs(inp.rx) > 0 || Math.abs(inp.ry) > 0) {
      const adsScale = (this.mouseAds || inp.l2 > 0.35) ? 0.55 : 1.0;
      const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.45);
      this.player.yaw -= curve(inp.rx) * this.lookSens * adsScale * dt;
      this.player.pitch = Math.max(
        -1.35,
        Math.min(1.35, this.player.pitch - curve(inp.ry) * this.lookSens * 0.8 * adsScale * dt)
      );
    }

    // Optional DualSense Gyro Aim (from WebHID IMU)
    if (this.gyroEnabled && inp.hidConnected) {
      const gScale = (this.mouseAds || inp.l2 > 0.35) ? 0.65 : 1.0;
      this.player.yaw += inp.gyro.y * this.gyroSens * gScale * dt;
      this.player.pitch = Math.max(
        -1.35,
        Math.min(1.35, this.player.pitch + inp.gyro.x * this.gyroSens * gScale * dt)
      );
    }

    // Movement input (Left Stick + WASD + Mobile Virtual Joystick)
    let moveX = inp.lx + (this.mobile ? this.mobile.moveX : 0);
    let moveZ = inp.ly + (this.mobile ? this.mobile.moveZ : 0);
    if (this.keys['KeyA']) moveX -= 1;
    if (this.keys['KeyD']) moveX += 1;
    if (this.keys['KeyW']) moveZ -= 1;
    if (this.keys['KeyS']) moveZ += 1;

    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    // L3 Toggle Sprint (tap L3 once to sprint like Call of Duty / PS5 FPS!)
    if (this.ds.justPressed('l3')) {
      this.player.sprintToggle = !this.player.sprintToggle;
      if (this.player.sprintToggle) {
        this.ds.pulseHaptic(0.12, 0.22, 40);
      }
    }

    const crouchPressedNow = (!!this.keys['KeyC'] && !this.prevKeyC) || this.ds.justPressed('circle');
    this.prevKeyC = !!this.keys['KeyC'];

    const pushingForward = moveZ < -0.25;
    const isAdsNow = this.mouseAds || inp.l2 > 0.3 || !!(this.mobile && this.mobile.adsToggle);

    const forward = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    const right = new THREE.Vector3(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));

    // Trigger Call of Duty Tactical Slide when pressing Crouch (Circle / C) while sprinting & grounded!
    if (
      crouchPressedNow &&
      this.player.sprinting &&
      this.player.grounded &&
      !this.player.sliding &&
      now >= this.player.slideCooldownUntil
    ) {
      this.player.sliding = true;
      this.player.slideTimer = this.player.slideDuration;
      this.player.sprintToggle = false;
      this.player.sprinting = false;
      this.player.slideDir
        .set(0, 0, 0)
        .addScaledVector(right, moveX)
        .addScaledVector(forward, -moveZ);
      if (this.player.slideDir.lengthSq() < 0.01) {
        this.player.slideDir.copy(forward);
      } else {
        this.player.slideDir.normalize();
      }
      this.player.slideHapticTick = 0;

      // Knee-drop impact haptic + sound
      this.ds.pulseHaptic(0.65, 0.45, 95);
      this.ds.playSlideSound();
      this.screenShake = Math.min(0.06, this.screenShake + 0.025);
    }

    let moveVec = new THREE.Vector3();
    let speed = 6.8;

    if (this.player.sliding) {
      this.player.slideTimer -= dt;
      const frac = Math.max(0, this.player.slideTimer / this.player.slideDuration); // 1 -> 0
      // Fast burst (16.5 m/s) smoothly decelerating to 5.2 m/s
      const slideSpeed = 5.2 + 11.3 * Math.pow(frac, 0.72);
      moveVec.copy(this.player.slideDir);
      speed = slideSpeed;
      this.player.crouching = true;
      this.player.sprinting = false;

      // Continuous surface-matched friction haptics during slide!
      this.player.slideHapticTick -= dt;
      if (this.player.slideHapticTick <= 0 && this.player.grounded) {
        this.player.slideHapticTick = 0.065;
        const surf = this.player.currentSurface;
        const hHeavy = surf === 'WATER' ? 0.32 : surf === 'GRAVEL' ? 0.28 : 0.20;
        const hCrisp = surf === 'METAL GRATE' ? 0.58 : surf === 'GRAVEL' ? 0.48 : 0.30;
        this.ds.pulseHaptic(hHeavy * frac, hCrisp * frac, 55);
      }

      if (this.player.slideTimer <= 0) {
        this.player.sliding = false;
        this.player.slideCooldownUntil = now + 450;
      }
    } else {
      this.player.crouching = !!(this.keys['KeyC'] || inp.buttons.circle || (this.mobile && this.mobile.crouching));

      if (!pushingForward || isAdsNow || this.player.crouching || this.reloading) {
        this.player.sprintToggle = false;
      }

      const mobileSprint = !!(this.mobile && this.mobile.autoSprint);
      const sprinting = (!!this.keys['ShiftLeft'] || this.player.sprintToggle || mobileSprint) && pushingForward && !isAdsNow && !this.player.crouching;
      this.player.sprinting = sprinting;

      speed = this.player.crouching ? 4.2 : sprinting ? 11.2 : 6.8;
      moveVec
        .addScaledVector(right, moveX)
        .addScaledVector(forward, -moveZ);
    }

    this.player.pos.x += moveVec.x * speed * dt;
    this.player.pos.z += moveVec.z * speed * dt;

    // Arena bounds
    this.player.pos.x = Math.max(-24, Math.min(24, this.player.pos.x));
    this.player.pos.z = Math.max(-22, Math.min(22, this.player.pos.z));

    // Detect tactile surface pad under player
    let surface = 'CONCRETE';
    let surfacePreset = null;
    for (const pad of this.surfacePads) {
      if (
        this.player.pos.x >= pad.minX &&
        this.player.pos.x <= pad.maxX &&
        this.player.pos.z >= pad.minZ &&
        this.player.pos.z <= pad.maxZ
      ) {
        surface = pad.label;
        surfacePreset = pad.hapticPreset;
        if (pad.isJumpPad && this.player.grounded) {
          this.player.vel.y = 11.5;
          this.player.grounded = false;
          this.ds.playPreset('jumppad');
          this.ds.playTone(420, 0.16, 'sine', 0.2);
        }
        break;
      }
    }
    this.player.currentSurface = surface;

    // Jump (Cross / Space) — also supports CoD Slide-Cancel!
    if ((this.keys['Space'] || this.ds.justPressed('cross')) && this.player.grounded) {
      if (this.player.sliding) {
        this.player.sliding = false;
        this.player.slideCooldownUntil = now + 350;
      }
      this.player.vel.y = 6.6;
      this.player.grounded = false;
      this.ds.pulseHaptic(0.2, 0.15, 65);
    }

    // Gravity & landing impact haptic
    const targetEye = this.player.sliding ? 0.82 : this.player.crouching ? 1.1 : 1.7;
    if (!this.player.grounded) {
      this.player.vel.y -= 18.5 * dt;
      this.player.pos.y += this.player.vel.y * dt;
      if (this.player.pos.y <= targetEye) {
        const impact = Math.min(1, Math.abs(this.player.vel.y) / 11);
        this.player.pos.y = targetEye;
        this.player.vel.y = 0;
        this.player.grounded = true;
        this.ds.pulseHaptic(impact * 0.8, impact * 0.35, 110);
        this.screenShake = Math.min(0.08, this.screenShake + impact * 0.04);
      }
    } else {
      this.player.pos.y += (targetEye - this.player.pos.y) * Math.min(1, dt * 16);
    }

    // Footstep haptics scaled by surface texture (paused while sliding — slide has its own friction haptics!)
    const horizSpeed = Math.hypot(moveVec.x, moveVec.z) * speed;
    if (this.player.grounded && !this.player.sliding && horizSpeed > 1.2) {
      this.player.stepAccum += horizSpeed * dt;
      const stepDist = this.player.sprinting ? 2.4 : 2.1;
      if (this.player.stepAccum >= stepDist) {
        this.player.stepAccum = 0;
        if (surfacePreset && surfacePreset !== 'jumppad') {
          this.ds.playPreset(surfacePreset);
        } else {
          this.ds.pulseHaptic(0.06, 0.1, 32);
        }
      }
    }

    // DualSense shortcut buttons
    if (this.ds.justPressed('square')) this.startReload();
    if (this.ds.justPressed('r1') || this.ds.justPressed('triangle')) this.selectWeapon(this.weaponIndex + 1);
    if (this.ds.justPressed('l1')) this.selectWeapon(this.weaponIndex - 1);
    if (this.ds.justPressed('up')) this.toggleGyro();
    if (this.ds.justPressed('right')) this.resetTargets();

    // Update Camera Transform + CoD Slide Dutch Tilt (roll) + subtle shake
    const targetRoll = this.player.sliding ? -0.11 : 0;
    this.player.roll += (targetRoll - this.player.roll) * Math.min(1, dt * 12);

    this.screenShake = Math.max(0, this.screenShake - dt * 0.45);
    const sx = (Math.random() - 0.5) * this.screenShake;
    const sy = (Math.random() - 0.5) * this.screenShake;

    this.camera.position.copy(this.player.pos);
    this.camera.position.x += sx;
    this.camera.position.y += sy;

    const euler = new THREE.Euler(this.player.pitch, this.player.yaw, this.player.roll, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }

  _updateWeapons(dt, now) {
    const w = WEAPONS[this.weaponIndex];
    const inp = this.ds.input;

    // Trigger scheduled auto-reload when magazine hits 0
    if (!this.reloading && this.autoReloadAt > 0 && now >= this.autoReloadAt) {
      this.autoReloadAt = 0;
      this.startReload();
    }

    // Reload completion
    if (this.reloading && now >= this.reloadEndTime) {
      this.reloading = false;
      this.ammo[this.weaponIndex] = w.magSize;
      this._applyWeaponDualSenseProfile(w);
      this.ds.playTone(760, 0.06, 'sine', 0.14);
    }

    // Firing via R2 synced to each weapon's physical trigger snap point!
    const r2Val = inp.r2;
    const thresh = w.fireThreshold ?? 0.45;
    if (r2Val < 0.22) this.r2SemiLocked = false;

    const mobileFire = !!(this.mobile && this.mobile.firing);
    if (w.auto) {
      if (this.mouseDown || mobileFire || r2Val > thresh) {
        this.tryFire();
      }
    } else {
      if (r2Val > thresh && !this.r2SemiLocked) {
        this.r2SemiLocked = true;
        this.tryFire();
      }
    }

    // Smooth ADS transition (L2 analog, Right Click, or Mobile ADS toggle) + Sprint FOV boost
    const mobileAds = this.mobile && this.mobile.adsToggle ? 1 : 0;
    const targetAds = this.reloading ? 0 : Math.max(this.mouseAds ? 1 : 0, mobileAds, inp.l2);
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 16);
    const adsBlend = this.adsBlend;

    const sprintFovBoost = this.player.sliding ? 9 : this.player.sprinting ? 6 : 0;
    const targetFov = THREE.MathUtils.lerp(this.baseFov + sprintFovBoost, w.adsFov, adsBlend);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
    this.camera.updateProjectionMatrix();

    // Hide 3D sniper model when fully scoped in (uses clean full-screen sniper scope overlay)
    const activeMesh = this.weaponMeshes[this.weaponIndex];
    activeMesh.visible = !(w.id === 'sniper' && adsBlend > 0.72);

    // Viewmodel recoil, sprint tilt & exact Red Dot alignment when ADS
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.7);
    const bobSpeed = this.player.sprinting ? 0.014 : 0.008;
    const bobT = now * bobSpeed;
    const bobAmt = this.player.grounded ? (this.player.sprinting ? 0.014 : 0.004) * (1 - adsBlend * 0.85) : 0;

    const hipPos = this.player.sprinting
      ? new THREE.Vector3(0.20, -0.26, -0.40)
      : new THREE.Vector3(0.24, -0.21, -0.44);
    const adsY = w.id === 'minigun' ? -0.078 : -0.092;
    const adsPos = new THREE.Vector3(0.0, adsY, -0.28);
    const targetPos = hipPos.lerp(adsPos, adsBlend);

    this.weaponHolder.position.x += (targetPos.x - this.weaponHolder.position.x) * Math.min(1, dt * 18);
    this.weaponHolder.position.y += (targetPos.y + Math.sin(bobT) * bobAmt - this.weaponHolder.position.y) * Math.min(1, dt * 18);
    this.weaponHolder.position.z = targetPos.z + this.recoilOffset;

    // Reload / Sprint / CoD Slide tac-stance tilt animation
    const targetRotX = this.reloading ? -0.55 : this.player.sprinting ? -0.18 : this.recoilOffset * 1.4;
    const targetRotY = this.player.sprinting ? 0.38 : 0;
    const targetRotZ = this.reloading ? 0.45 : this.player.sliding ? 0.32 * (1 - adsBlend * 0.7) : this.player.sprinting ? 0.18 : 0;
    this.weaponHolder.rotation.x += (targetRotX - this.weaponHolder.rotation.x) * Math.min(1, dt * 12);
    this.weaponHolder.rotation.y += (targetRotY - this.weaponHolder.rotation.y) * Math.min(1, dt * 12);
    this.weaponHolder.rotation.z += (targetRotZ - this.weaponHolder.rotation.z) * Math.min(1, dt * 12);

    // Muzzle flash decay
    const flash = activeMesh.getObjectByName('muzzleFlash');
    const light = activeMesh.getObjectByName('muzzleLight');
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (flash) {
        flash.material.opacity = 0.95;
        flash.rotation.z = Math.random() * Math.PI;
        flash.scale.setScalar(0.8 + Math.random() * 0.7);
      }
      if (light) light.intensity = 4.5;
    } else {
      if (flash) flash.material.opacity = 0;
      if (light) light.intensity = 0;
    }
  }

  _updateWorld(dt, now) {
    // Animate targets & respawns
    for (const t of this.targets) {
      if (t.downUntil > 0 && now >= t.downUntil) {
        t.downUntil = 0;
        t.hp = t.maxHp;
        t.group.visible = true;
      }
      if (t.kind === 'drone' && t.group.visible) {
        t.phase += dt * t.speed;
        t.group.position.x = t.baseX + Math.sin(t.phase) * t.range;
        t.group.position.y = t.baseY + Math.cos(t.phase * 1.6) * 0.45;
        t.group.rotation.y += dt * 1.8;
      }
    }

    // Smoothly interpolate 3D Remote Players
    for (const rp of this.remotePlayers.values()) {
      rp.group.position.lerp(rp.targetPos, Math.min(1, dt * 16));
      rp.group.rotation.y = rp.targetYaw;
      const targetScaleY = rp.data.sliding ? 0.55 : rp.data.crouching ? 0.75 : 1.0;
      rp.group.scale.y += (targetScaleY - rp.group.scale.y) * Math.min(1, dt * 14);
    }

    // Respawn explosive barrels
    for (const b of this.barrels) {
      if (!b.alive && now >= b.respawnAt) {
        b.alive = true;
        b.mesh.visible = true;
      }
    }

    // Tracers fade
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.line.material.opacity = tr.life / 0.075;
      }
    }

    // Impact sparks physics
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 16 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.01, p.life * 1.8));
      }
    }
  }

  getHudState() {
    const w = WEAPONS[this.weaponIndex];
    const now = performance.now();
    const reloadProgress = this.reloading
      ? Math.max(0, Math.min(1, (now - this.reloadStartTime) / Math.max(1, w.reloadMs)))
      : 0;
    return {
      weapon: w,
      weaponIndex: this.weaponIndex,
      ammo: this.ammo[this.weaponIndex],
      magSize: w.magSize,
      reloading: this.reloading,
      reloadProgress,
      adsBlend: this.adsBlend,
      sprinting: this.player.sprinting,
      sliding: this.player.sliding,
      hp: this.player.hp,
      alive: this.player.alive,
      stats: this.stats,
      surface: this.player.currentSurface,
      gyroEnabled: this.gyroEnabled,
      dsInput: this.ds.input,
      dsState: this.ds.state,
    };
  }
}
