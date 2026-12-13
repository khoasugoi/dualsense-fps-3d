import * as THREE from 'three';

/**
 * 5 Weapons tailored to showcase every PS5 DualSense Adaptive Trigger & Haptic mode
 */
export const WEAPONS = [
  {
    id: 'pistol',
    name: 'M9 TACTICAL',
    category: 'SEMI-AUTO PISTOL',
    triggerLabel: 'R2: Weapon Snap (0x25 • Sắc gọn) • L2: Tự do',
    auto: false,
    rpm: 380,
    magSize: 15,
    reloadMs: 1100,
    damage: 34,
    pellets: 1,
    spread: 0.008,
    adsSpread: 0.002,
    recoilPitch: 0.022,
    recoilKick: 0.055,
    adsFov: 60,
    lightbar: { r: 0, g: 210, b: 255 },
    accentHex: '#00d2ff',
    triggerR: { mode: 'weapon', p1: 2, p2: 5, p3: 3 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.54,
    hapticShot: { heavy: 0.35, crisp: 0.82, duration: 68 },
    postShotPreset: null,
  },
  {
    id: 'rifle',
    name: 'VX-47 CARBINE',
    category: 'FULL-AUTO ASSAULT RIFLE',
    triggerLabel: 'R2: Auto Recoil (0x26 • 11Hz theo RPM) • L2: Tự do',
    auto: true,
    rpm: 650,
    magSize: 30,
    reloadMs: 1450,
    damage: 28,
    pellets: 1,
    spread: 0.015,
    adsSpread: 0.004,
    recoilPitch: 0.015,
    recoilKick: 0.042,
    adsFov: 52,
    lightbar: { r: 255, g: 168, b: 0 },
    accentHex: '#ffa800',
    triggerR: { mode: 'vibration', p1: 3, p2: 4, p3: 11 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.35,
    hapticShot: { heavy: 0.55, crisp: 0.72, duration: 75 },
    postShotPreset: null,
  },
  {
    id: 'shotgun',
    name: 'M870 BREACHER',
    category: 'PUMP-ACTION SHOTGUN',
    triggerLabel: 'R2: Heavy Weapon Snap (0x25) • Pump Rack • L2: Tự do',
    auto: false,
    rpm: 75,
    magSize: 6,
    reloadMs: 1850,
    damage: 22,
    pellets: 8,
    spread: 0.062,
    adsSpread: 0.042,
    recoilPitch: 0.055,
    recoilKick: 0.12,
    adsFov: 62,
    lightbar: { r: 255, g: 64, b: 48 },
    accentHex: '#ff4030',
    triggerR: { mode: 'weapon', p1: 2, p2: 6, p3: 5 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.62,
    hapticShot: { heavy: 1.0, crisp: 0.92, duration: 155 },
    postShotPreset: 'shotgun_pump',
  },
  {
    id: 'sniper',
    name: 'RAIL-X .50',
    category: 'BOLT-ACTION PRECISION',
    triggerLabel: 'R2: 2-Stage Sniper Break (0x25) • Bolt • L2: Tự do',
    auto: false,
    rpm: 48,
    magSize: 5,
    reloadMs: 2000,
    damage: 120,
    pellets: 1,
    spread: 0.012,
    adsSpread: 0.0005,
    recoilPitch: 0.072,
    recoilKick: 0.14,
    adsFov: 28,
    lightbar: { r: 170, g: 85, b: 255 },
    accentHex: '#aa55ff',
    triggerR: { mode: 'weapon', p1: 3, p2: 7, p3: 6 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.72,
    hapticShot: { heavy: 1.0, crisp: 1.0, duration: 190 },
    postShotPreset: 'sniper_bolt',
  },
  {
    id: 'minigun',
    name: 'VULCAN-9 SMG',
    category: 'HIGH-RPM ROTARY',
    triggerLabel: 'R2: High-RPM Rotary Kick (0x26 • 18Hz) • L2: Tự do',
    auto: true,
    rpm: 1050,
    magSize: 60,
    reloadMs: 1900,
    damage: 17,
    pellets: 1,
    spread: 0.028,
    adsSpread: 0.013,
    recoilPitch: 0.009,
    recoilKick: 0.025,
    adsFov: 56,
    lightbar: { r: 16, g: 240, b: 145 },
    accentHex: '#10f091',
    triggerR: { mode: 'vibration', p1: 2, p2: 5, p3: 18 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.30,
    hapticShot: { heavy: 0.45, crisp: 0.88, duration: 52 },
    postShotPreset: null,
  },
  {
    id: 'knife',
    name: 'KARAMBIT-X',
    category: 'TACTICAL KNIFE',
    triggerLabel: 'R2 / V / R3: Chém nhanh • Chạy siêu tốc (+24%)',
    isMelee: true,
    moveSpeedMult: 1.24,
    auto: false,
    rpm: 150,
    magSize: 1,
    reloadMs: 1,
    damage: 65,
    meleeRange: 3.1,
    pellets: 1,
    spread: 0,
    adsSpread: 0,
    recoilPitch: 0.01,
    recoilKick: 0,
    adsFov: 72,
    lightbar: { r: 244, g: 63, b: 94 },
    accentHex: '#f43f5e',
    triggerR: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    fireThreshold: 0.35,
    hapticShot: { heavy: 0.25, crisp: 0.9, duration: 60 },
    postShotPreset: null,
  },
];

/**
 * Build a sleek procedural 3D first-person weapon model
 */
export function buildWeaponMesh(weapon) {
  const root = new THREE.Group();

  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x1d222b,
    metalness: 0.72,
    roughness: 0.3,
  });
  const gunBody = new THREE.MeshStandardMaterial({
    color: 0x2d3544,
    metalness: 0.55,
    roughness: 0.38,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x12151b,
    metalness: 0.15,
    roughness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(weapon.accentHex),
    emissive: new THREE.Color(weapon.accentHex),
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const addBox = (w, h, d, x, y, z, mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };

  // Helper: attach a crisp 3D holographic Red Dot sight on top of the weapon rail
  const addRedDotSight = (yBase, zPos) => {
    const sightGroup = new THREE.Group();
    sightGroup.position.set(0, yBase, zPos);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x161b24, metalness: 0.8, roughness: 0.25 });
    const glassMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });

    // Base mount
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.012, 0.055), frameMat);
    base.position.set(0, 0.006, 0);
    sightGroup.add(base);

    // Left / Right / Top hood pillars
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.036, 0.042), frameMat);
    pillarL.position.set(-0.02, 0.028, 0);
    sightGroup.add(pillarL);

    const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.036, 0.042), frameMat);
    pillarR.position.set(0.02, 0.028, 0);
    sightGroup.add(pillarR);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.005, 0.042), frameMat);
    topBar.position.set(0, 0.046, 0);
    sightGroup.add(topBar);

    // Translucent reflex glass
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.032), glassMat);
    lens.position.set(0, 0.028, 0);
    sightGroup.add(lens);

    // Glowing 3D red dot in the center of the lens
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), dotMat);
    dot.position.set(0, 0.028, 0.001);
    sightGroup.add(dot);

    root.add(sightGroup);
  };

  if (weapon.id === 'pistol') {
    addBox(0.055, 0.075, 0.28, 0, 0.02, -0.06, gunBody); // slide
    addBox(0.048, 0.032, 0.25, 0, -0.025, -0.05, darkMetal); // frame
    addBox(0.045, 0.12, 0.07, 0, -0.085, 0.04, gripMat); // grip
    addBox(0.014, 0.012, 0.24, 0, 0.06, -0.07, accentMat); // top rail glow
    addBox(0.022, 0.022, 0.06, 0, 0.022, -0.22, darkMetal); // muzzle
    addRedDotSight(0.06, -0.02);
  } else if (weapon.id === 'rifle') {
    addBox(0.065, 0.095, 0.44, 0, 0.01, -0.1, gunBody); // receiver
    addBox(0.03, 0.03, 0.34, 0, 0.025, -0.44, darkMetal); // barrel
    addBox(0.052, 0.065, 0.24, 0, 0.01, -0.34, darkMetal); // handguard
    addBox(0.042, 0.16, 0.075, 0, -0.1, -0.15, gripMat); // magazine
    addBox(0.045, 0.11, 0.065, 0, -0.08, 0.06, gripMat); // grip
    addBox(0.016, 0.016, 0.36, 0, 0.062, -0.15, accentMat); // optic rail strip
    addRedDotSight(0.065, -0.06);
  } else if (weapon.id === 'shotgun') {
    addBox(0.075, 0.095, 0.36, 0, 0.01, -0.06, gunBody); // receiver
    addBox(0.038, 0.038, 0.52, 0, 0.035, -0.42, darkMetal); // heavy barrel
    addBox(0.034, 0.034, 0.46, 0, -0.01, -0.39, darkMetal); // tube mag
    addBox(0.068, 0.065, 0.2, 0, -0.015, -0.34, gripMat); // pump forend
    addBox(0.02, 0.012, 0.18, 0, 0.062, -0.06, accentMat); // top glow
    addRedDotSight(0.065, -0.04);
  } else if (weapon.id === 'sniper') {
    addBox(0.062, 0.09, 0.46, 0, 0.005, -0.08, gunBody); // chassis
    addBox(0.028, 0.028, 0.68, 0, 0.025, -0.56, darkMetal); // long rail barrel
    addBox(0.018, 0.012, 0.58, 0, 0.048, -0.48, accentMat); // rail coils
    addBox(0.052, 0.052, 0.26, 0, 0.095, -0.12, darkMetal); // scope tube
    addBox(0.045, 0.13, 0.09, 0, -0.09, -0.12, gripMat); // mag
  } else if (weapon.id === 'minigun') {
    addBox(0.11, 0.11, 0.36, 0, -0.01, -0.08, gunBody); // drum housing
    // 4 rotary barrels
    const offsets = [
      [0.025, 0.025],
      [-0.025, 0.025],
      [0.025, -0.025],
      [-0.025, -0.025],
    ];
    for (const [ox, oy] of offsets) {
      addBox(0.018, 0.018, 0.46, ox, oy, -0.44, darkMetal);
    }
    addBox(0.085, 0.085, 0.04, 0, 0, -0.54, accentMat); // barrel clamp ring
    addBox(0.09, 0.12, 0.14, 0, -0.11, -0.12, gripMat); // ammo box
    addRedDotSight(0.05, -0.06);
  } else if (weapon.id === 'knife') {
    // Sleek tactical karambit / combat knife
    addBox(0.026, 0.036, 0.14, 0, -0.03, 0.02, gripMat); // handle
    addBox(0.032, 0.042, 0.022, 0, -0.025, -0.055, darkMetal); // guard
    // Blade + glowing plasma edge
    const blade = addBox(0.008, 0.034, 0.22, 0, -0.018, -0.17, gunBody);
    blade.rotation.x = 0.06;
    const edge = addBox(0.011, 0.008, 0.21, 0, -0.034, -0.17, accentMat);
    edge.rotation.x = 0.06;
    // Pommel ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0045, 8, 16), accentMat);
    ring.position.set(0, -0.03, 0.105);
    ring.rotation.y = Math.PI / 2;
    root.add(ring);
  }

  // Muzzle flash sprite/mesh at barrel tip
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), flashMat);
  const tipZ =
    weapon.id === 'sniper' ? -0.92 :
    weapon.id === 'shotgun' ? -0.7 :
    weapon.id === 'minigun' ? -0.7 :
    weapon.id === 'rifle' ? -0.64 : -0.27;
  flash.position.set(0, 0.025, tipZ);
  flash.name = 'muzzleFlash';
  root.add(flash);

  // Subtle point light for muzzle flash
  const flashLight = new THREE.PointLight(new THREE.Color(weapon.accentHex), 0, 5);
  flashLight.position.set(0, 0.03, tipZ - 0.05);
  flashLight.name = 'muzzleLight';
  root.add(flashLight);

  return root;
}
