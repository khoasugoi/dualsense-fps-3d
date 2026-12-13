/**
 * DualSense PS5 Controller Driver
 * Supports:
 * 1. WebHID API (USB Report 0x02 & Bluetooth Report 0x31 with CRC32)
 *    - Adaptive Triggers (L2 / R2): Off, Continuous, Section (Weapon Break), Vibration (Machine Gun)
 *    - Dual Haptic Motors (Left Heavy / Right Crisp)
 *    - RGB Lightbar, 5 Player LEDs, Mute LED
 *    - 6-Axis IMU (Gyroscope + Accelerometer) & Touchpad / Battery
 * 2. Standard Gamepad API Fallback (works immediately without pairing WebHID)
 *    - Dual-rumble vibrationActuator
 *    - Full analog sticks, triggers, buttons
 * 3. Procedural Web Audio Sound + Optional VCA Audio Haptics
 */

const SONY_VID = 0x054c;
const DUALSENSE_PIDS = [0x0ce6, 0x0df2]; // DualSense & DualSense Edge

// Precompute IEEE 802.3 CRC32 table for DualSense Bluetooth Output Report 0x31
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32DualSenseBT(reportId, payloadWithoutCrc) {
  // DualSense Bluetooth output report CRC32 is seeded with 0xA2, then reportId (0x31), then bytes 0..72
  let crc = 0xffffffff;
  const update = (byte) => {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  };
  update(0xa2);
  update(reportId);
  for (let i = 0; i < payloadWithoutCrc.length; i++) {
    update(payloadWithoutCrc[i]);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export class DualSenseController {
  constructor() {
    this.hidDevice = null;
    this.isBluetooth = false;
    this.btSeq = 0;

    this.gamepadIndex = null;
    this.connectedGamepadName = '';

    // Output state for WebHID
    this.state = {
      rumbleLeft: 0,  // 0..255 (heavy / low-freq)
      rumbleRight: 0, // 0..255 (crisp / high-freq)
      lightbar: { r: 0, g: 195, b: 255 },
      playerLeds: 0x1f, // 5 bits (0x01..0x1f)
      muteLed: 0,       // 0 = off, 1 = solid, 2 = pulse
      triggerL: { mode: 'off', p1: 0, p2: 0, p3: 0 },
      triggerR: { mode: 'off', p1: 0, p2: 0, p3: 0 },
    };

    // Active rumble envelopes (layered haptics)
    this.rumblePulses = [];
    this.dirtyHid = false;
    this.lastHidSend = 0;

    // Input telemetry (merged Gamepad + WebHID IMU/Touch)
    this.input = {
      connected: false,
      hidConnected: false,
      transport: 'NONE', // 'USB' | 'BT' | 'GAMEPAD' | 'NONE'
      lx: 0, ly: 0,
      rx: 0, ry: 0,
      l2: 0, r2: 0,
      buttons: {
        cross: false, circle: false, square: false, triangle: false,
        l1: false, r1: false, l2Btn: false, r2Btn: false,
        create: false, options: false, l3: false, r3: false,
        up: false, down: false, left: false, right: false,
        ps: false, touchpad: false,
      },
      prevButtons: {},
      gyro: { x: 0, y: 0, z: 0 },   // Pitch, Yaw, Roll (rad/s approx)
      accel: { x: 0, y: 0, z: 0 },
      touch: { active: false, x: 0, y: 0 },
      battery: { level: null, charging: false },
    };

    // User settings
    this.deadzone = 0.08;
    this.hapticIntensity = 1.0;
    this.triggerIntensity = 1.0;

    // Web Audio synth + optional haptic audio sink
    this.audioCtx = null;
    this.hapticAudioCtx = null;
    this.soundEnabled = true;

    this._bindEvents();
  }

  _bindEvents() {
    window.addEventListener('gamepadconnected', (e) => {
      const gp = e.gamepad;
      this.gamepadIndex = gp.index;
      this.connectedGamepadName = gp.id;
      this.input.connected = true;
      if (!this.input.hidConnected) {
        this.input.transport = 'GAMEPAD';
      }
      this.pulseHaptic(0.35, 0.7, 160);
    });

    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) {
        this.gamepadIndex = null;
        this.connectedGamepadName = '';
        if (!this.input.hidConnected) {
          this.input.connected = false;
          this.input.transport = 'NONE';
        }
      }
    });

    if ('hid' in navigator) {
      navigator.hid.addEventListener('disconnect', (e) => {
        if (this.hidDevice && e.device === this.hidDevice) {
          this.hidDevice = null;
          this.input.hidConnected = false;
          this.input.transport = this.gamepadIndex !== null ? 'GAMEPAD' : 'NONE';
          this.input.connected = this.gamepadIndex !== null;
        }
      });
    }
  }

  /**
   * Request WebHID connection to DualSense (requires user gesture click)
   */
  async connectWebHID() {
    if (!('hid' in navigator)) {
      throw new Error('Trình duyệt không hỗ trợ WebHID. Hãy dùng Chrome hoặc Edge trên PC.');
    }
    const filters = DUALSENSE_PIDS.map((productId) => ({
      vendorId: SONY_VID,
      productId,
    }));
    const devices = await navigator.hid.requestDevice({ filters });
    if (!devices || devices.length === 0) {
      return false;
    }
    const device = devices[0];
    if (!device.opened) {
      await device.open();
    }
    this.hidDevice = device;
    this.input.hidConnected = true;
    this.input.connected = true;

    // Detect USB vs Bluetooth based on output report sizes
    this.isBluetooth = this._detectBluetooth(device);
    this.input.transport = this.isBluetooth ? 'BT' : 'USB';

    device.addEventListener('inputreport', (e) => this._onHidInputReport(e));

    // Send initial wake/welcome pulse + cyan lightbar
    this.setLightbar(0, 195, 255);
    this.setPlayerLeds(0x1f);
    this.dirtyHid = true;
    await this.sendHidReport();
    this.pulseHaptic(0.5, 0.8, 180);
    return true;
  }

  _detectBluetooth(device) {
    // USB DualSense uses output report 0x02 (47 bytes), BT uses 0x31 (77 bytes)
    if (!device.collections) return false;
    for (const col of device.collections) {
      if (col.outputReports) {
        for (const r of col.outputReports) {
          if (r.reportId === 0x31) return true;
          if (r.reportId === 0x02) return false;
        }
      }
    }
    return false;
  }

  _onHidInputReport(event) {
    const { data, reportId } = event;
    // USB reportId === 0x01 (63 bytes)
    // Bluetooth reportId === 0x31 (77 bytes, offset +1 for sequence byte) or 0x01 (basic BT)
    if (reportId === 0x01 && data.byteLength >= 40) {
      this._parseDualSenseInput(data, 0);
    } else if (reportId === 0x31 && data.byteLength >= 42) {
      this._parseDualSenseInput(data, 1);
    }
  }

  _parseDualSenseInput(view, offset) {
    // Gyroscope (int16 LE): bytes 15..20 (USB offset 0)
    const gx = view.getInt16(15 + offset, true);
    const gy = view.getInt16(17 + offset, true);
    const gz = view.getInt16(19 + offset, true);
    // Accelerometer (int16 LE): bytes 21..26
    const ax = view.getInt16(21 + offset, true);
    const ay = view.getInt16(23 + offset, true);
    const az = view.getInt16(25 + offset, true);

    // Normalize gyro to approx deg/s -> rad/s scale
    const gyroScale = 1 / 1024;
    this.input.gyro.x = gx * gyroScale;
    this.input.gyro.y = gy * gyroScale;
    this.input.gyro.z = gz * gyroScale;

    const accelScale = 1 / 8192;
    this.input.accel.x = ax * accelScale;
    this.input.accel.y = ay * accelScale;
    this.input.accel.z = az * accelScale;

    // Touchpad finger 0: bytes 32..35
    if (view.byteLength >= 36 + offset) {
      const t0 = view.getUint8(32 + offset);
      const active = (t0 & 0x80) === 0;
      const tx = ((view.getUint8(34 + offset) & 0x0f) << 8) | view.getUint8(33 + offset);
      const ty = (view.getUint8(35 + offset) << 4) | ((view.getUint8(34 + offset) & 0xf0) >> 4);
      this.input.touch.active = active;
      if (active) {
        this.input.touch.x = tx / 1920;
        this.input.touch.y = ty / 1080;
      }
    }

    // Battery byte: byte 52 (USB offset 0)
    if (view.byteLength >= 53 + offset) {
      const bat = view.getUint8(52 + offset);
      const level = Math.min(100, ((bat & 0x0f) + 1) * 10);
      const status = (bat >> 4) & 0x0f;
      this.input.battery.level = level;
      this.input.battery.charging = status === 0x01 || status === 0x02;
    }
  }

  /**
   * Build 11-byte adaptive trigger block using Sony's official PS5 DualSense opcodes:
   * - 0x05: Off (actively retracts actuator -> 100% weightless)
   * - 0x21: Feedback (10-zone smooth resistance)
   * - 0x25: Weapon (crisp gun trigger wall + clean mechanical snap-through)
   * - 0x26: Vibration (10-zone automatic gunfire kick synced to Hz)
   */
  _encodeTrigger(cfg) {
    const out = new Uint8Array(11);
    const intensity = this.triggerIntensity;
    if (!cfg || cfg.mode === 'off' || intensity <= 0.01) {
      out[0] = 0x05; // Official Reset/Off — disengages motor completely
      return out;
    }

    const scaleStrength = (s) => {
      // s is 1..8
      const scaled = Math.round(s * intensity);
      return Math.max(1, Math.min(8, scaled));
    };

    switch (cfg.mode) {
      case 'weapon':
      case 'section': {
        // Official PS5 Mode 0x25 (Weapon): p1 = startZone (2..7), p2 = endZone (start+1..8), p3 = strength (1..8)
        const startZone = Math.max(2, Math.min(7, Math.round(cfg.p1 ?? 2)));
        const endZone = Math.max(startZone + 1, Math.min(8, Math.round(cfg.p2 ?? 5)));
        const strength = scaleStrength(cfg.p3 ?? 4);
        const zones = (1 << startZone) | (1 << endZone);
        out[0] = 0x25;
        out[1] = zones & 0xff;
        out[2] = (zones >> 8) & 0xff;
        out[3] = (strength - 1) & 0x07;
        break;
      }

      case 'vibration': {
        // Official PS5 Mode 0x26 (Vibration): p1 = startZone (0..9), p2 = amplitude (1..8), p3 = frequency Hz (1..255)
        const startZone = Math.max(0, Math.min(9, Math.round(cfg.p1 ?? 3)));
        const amp = scaleStrength(cfg.p2 ?? 4);
        const freq = Math.max(1, Math.min(255, Math.round(cfg.p3 ?? 12)));
        const strengthVal = (amp - 1) & 0x07;
        let activeZones = 0;
        let ampZones = 0;
        for (let i = startZone; i < 10; i++) {
          activeZones |= (1 << i);
          ampZones |= (strengthVal << (3 * i));
        }
        out[0] = 0x26;
        out[1] = activeZones & 0xff;
        out[2] = (activeZones >> 8) & 0xff;
        out[3] = ampZones & 0xff;
        out[4] = (ampZones >>> 8) & 0xff;
        out[5] = (ampZones >>> 16) & 0xff;
        out[6] = (ampZones >>> 24) & 0xff;
        out[9] = freq & 0xff;
        break;
      }

      case 'continuous':
      case 'feedback': {
        // Official PS5 Mode 0x21 (Feedback): p1 = startZone (0..9), p2 = strength (1..8)
        const startZone = Math.max(0, Math.min(9, Math.round(cfg.p1 ?? 2)));
        const strength = scaleStrength(cfg.p2 ?? 3);
        const strengthVal = (strength - 1) & 0x07;
        let activeZones = 0;
        let forceZones = 0;
        for (let i = startZone; i < 10; i++) {
          activeZones |= (1 << i);
          forceZones |= (strengthVal << (3 * i));
        }
        out[0] = 0x21;
        out[1] = activeZones & 0xff;
        out[2] = (activeZones >> 8) & 0xff;
        out[3] = forceZones & 0xff;
        out[4] = (forceZones >>> 8) & 0xff;
        out[5] = (forceZones >>> 16) & 0xff;
        out[6] = (forceZones >>> 24) & 0xff;
        break;
      }

      default:
        out[0] = 0x05;
    }
    return out;
  }

  /**
   * Send WebHID Output Report (USB 0x02 or BT 0x31)
   */
  async sendHidReport() {
    if (!this.hidDevice || !this.hidDevice.opened) return;

    // Build common 47-byte DualSense payload (indices 0..46 match USB report 0x02 payload)
    const common = new Uint8Array(47);

    // Byte 0: valid_flag0
    // 0x01 = compatible vibration, 0x02 = haptics select, 0x04 = right trigger, 0x08 = left trigger
    common[0] = 0x01 | 0x02 | 0x04 | 0x08;

    // Byte 1: valid_flag1
    // 0x01 = mic mute LED, 0x04 = lightbar RGB, 0x10 = player indicator LEDs
    common[1] = 0x01 | 0x04 | 0x10;

    // Byte 2: Right motor (high-freq crisp), Byte 3: Left motor (low-freq heavy)
    common[2] = Math.max(0, Math.min(255, Math.round(this.state.rumbleRight * this.hapticIntensity)));
    common[3] = Math.max(0, Math.min(255, Math.round(this.state.rumbleLeft * this.hapticIntensity)));

    // Byte 8: Mic mute LED (0=off, 1=on, 2=pulse)
    common[8] = this.state.muteLed;

    // Bytes 10..20: Right Trigger (R2) effect
    const rTrig = this._encodeTrigger(this.state.triggerR);
    common.set(rTrig, 10);

    // Bytes 21..31: Left Trigger (L2) effect
    const lTrig = this._encodeTrigger(this.state.triggerL);
    common.set(lTrig, 21);

    // Byte 38: valid_flag2 (0x02 = lightbar setup)
    common[38] = 0x02;
    // Byte 41: lightbar brightness (0x00 = bright)
    common[41] = 0x00;
    // Byte 42: lightbar fade
    common[42] = 0x02;
    // Byte 43: Player LEDs (lower 5 bits + 0x20 instant bit)
    common[43] = (this.state.playerLeds & 0x1f) | 0x20;
    // Bytes 44..46: Lightbar R, G, B
    common[44] = this.state.lightbar.r & 0xff;
    common[45] = this.state.lightbar.g & 0xff;
    common[46] = this.state.lightbar.b & 0xff;

    try {
      if (!this.isBluetooth) {
        await this.hidDevice.sendReport(0x02, common);
      } else {
        // Bluetooth Output Report 0x31 (77 bytes payload: seq + tag + 47 common + padding + 4-byte CRC32)
        const btReport = new Uint8Array(77);
        btReport[0] = ((this.btSeq++ & 0x0f) << 4) | 0x02; // sequence + HID tag
        btReport[1] = 0x10; // DS_OUTPUT_TAG
        btReport.set(common, 2);
        const crc = crc32DualSenseBT(0x31, btReport.subarray(0, 73));
        btReport[73] = crc & 0xff;
        btReport[74] = (crc >>> 8) & 0xff;
        btReport[75] = (crc >>> 16) & 0xff;
        btReport[76] = (crc >>> 24) & 0xff;
        await this.hidDevice.sendReport(0x31, btReport);
      }
      this.dirtyHid = false;
      this.lastHidSend = performance.now();
    } catch (err) {
      // Avoid spamming console if device unplugged mid-frame
    }
  }

  // ---- High-level Haptic & Adaptive Trigger API ----

  setTriggerR(mode, p1 = 0, p2 = 0, p3 = 0) {
    const t = this.state.triggerR;
    if (t.mode === mode && t.p1 === p1 && t.p2 === p2 && t.p3 === p3) return;
    this.state.triggerR = { mode, p1, p2, p3 };
    this.dirtyHid = true;
  }

  setTriggerL(mode, p1 = 0, p2 = 0, p3 = 0) {
    const t = this.state.triggerL;
    if (t.mode === mode && t.p1 === p1 && t.p2 === p2 && t.p3 === p3) return;
    this.state.triggerL = { mode, p1, p2, p3 };
    this.dirtyHid = true;
  }

  setLightbar(r, g, b) {
    const lb = this.state.lightbar;
    if (lb.r === r && lb.g === g && lb.b === b) return;
    this.state.lightbar = { r, g, b };
    this.dirtyHid = true;
  }

  setPlayerLeds(mask) {
    if (this.state.playerLeds === mask) return;
    this.state.playerLeds = mask;
    this.dirtyHid = true;
  }

  setMuteLed(mode) {
    if (this.state.muteLed === mode) return;
    this.state.muteLed = mode;
    this.dirtyHid = true;
  }

  /**
   * Layered Haptic Pulse (works on BOTH WebHID and Standard Gamepad API!)
   * @param {number} heavy 0..1 (Left low-freq motor)
   * @param {number} crisp 0..1 (Right high-freq motor)
   * @param {number} durationMs milliseconds
   * @param {number} delayMs optional start delay
   */
  pulseHaptic(heavy, crisp, durationMs = 100, delayMs = 0) {
    if (this.hapticIntensity <= 0.01) return;
    const now = performance.now();
    this.rumblePulses.push({
      start: now + delayMs,
      end: now + delayMs + durationMs,
      heavy: Math.max(0, Math.min(1, heavy)),
      crisp: Math.max(0, Math.min(1, crisp)),
    });

    // Also fire standard Gamepad API dual-rumble if WebHID is NOT connected
    if (!this.input.hidConnected) {
      this._playGamepadRumble(
        heavy * this.hapticIntensity,
        crisp * this.hapticIntensity,
        durationMs,
        delayMs
      );
    }
  }

  _playGamepadRumble(strong, weak, duration, startDelay = 0) {
    if (this.gamepadIndex === null) return;
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gps[this.gamepadIndex];
    if (!gp || !gp.vibrationActuator) return;
    try {
      gp.vibrationActuator.playEffect('dual-rumble', {
        startDelay,
        duration: Math.max(20, Math.round(duration)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
      });
    } catch (_) {
      // Ignore if browser rejects concurrent calls
    }
  }

  /**
   * Preset Haptic Sequences for the Haptic Test Lab & Gameplay Events
   */
  playPreset(name) {
    switch (name) {
      case 'reload':
        // Mag out -> pause -> mag slap -> slide rack
        this.pulseHaptic(0.15, 0.45, 55, 0);
        this.pulseHaptic(0.45, 0.65, 80, 320);
        this.pulseHaptic(0.3, 0.85, 70, 560);
        break;
      case 'explosion':
        this.pulseHaptic(1.0, 0.9, 260, 0);
        this.pulseHaptic(0.65, 0.35, 340, 220);
        this.pulseHaptic(0.25, 0.1, 260, 500);
        break;
      case 'heartbeat':
        for (let i = 0; i < 3; i++) {
          const t = i * 720;
          this.pulseHaptic(0.55, 0.15, 95, t);
          this.pulseHaptic(0.38, 0.1, 80, t + 160);
        }
        break;
      case 'raindrops':
        for (let i = 0; i < 12; i++) {
          const t = i * 95 + Math.random() * 45;
          this.pulseHaptic(0.0, 0.18 + Math.random() * 0.28, 30, t);
        }
        break;
      case 'engine':
        for (let i = 0; i < 10; i++) {
          const frac = i / 9;
          this.pulseHaptic(0.25 + frac * 0.65, 0.2 + frac * 0.6, 110, i * 100);
        }
        break;
      case 'shotgun_pump':
        this.pulseHaptic(0.25, 0.6, 65, 180);
        this.pulseHaptic(0.35, 0.75, 75, 310);
        break;
      case 'sniper_bolt':
        this.pulseHaptic(0.2, 0.55, 55, 220);
        this.pulseHaptic(0.3, 0.7, 65, 420);
        break;
      case 'hitmarker':
        this.pulseHaptic(0.08, 0.55, 42, 0);
        break;
      case 'headshot':
        this.pulseHaptic(0.25, 0.95, 75, 0);
        break;
      case 'dryfire':
        this.pulseHaptic(0.05, 0.4, 30, 0);
        break;
      case 'surface_gravel':
        this.pulseHaptic(0.12, 0.32, 38, 0);
        break;
      case 'surface_metal':
        this.pulseHaptic(0.18, 0.55, 45, 0);
        break;
      case 'surface_water':
        this.pulseHaptic(0.22, 0.14, 70, 0);
        break;
      case 'jumppad':
        this.pulseHaptic(0.85, 0.65, 220, 0);
        break;
    }
  }

  /**
   * Call once per animation frame to poll Gamepad API & flush WebHID haptics
   */
  poll() {
    const now = performance.now();

    // 1. Poll Standard Gamepad API
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = this.gamepadIndex !== null ? gps[this.gamepadIndex] : null;
    if (!gp) {
      for (let i = 0; i < gps.length; i++) {
        if (gps[i] && gps[i].connected) {
          gp = gps[i];
          this.gamepadIndex = i;
          this.connectedGamepadName = gp.id;
          this.input.connected = true;
          if (!this.input.hidConnected) this.input.transport = 'GAMEPAD';
          break;
        }
      }
    }

    if (gp) {
      this.input.prevButtons = { ...this.input.buttons };

      const dz = (v) => {
        if (Math.abs(v) < this.deadzone) return 0;
        const sign = Math.sign(v);
        return sign * ((Math.abs(v) - this.deadzone) / (1 - this.deadzone));
      };

      this.input.lx = dz(gp.axes[0] || 0);
      this.input.ly = dz(gp.axes[1] || 0);
      this.input.rx = dz(gp.axes[2] || 0);
      this.input.ry = dz(gp.axes[3] || 0);

      const b = gp.buttons;
      const pressed = (idx) => !!(b[idx] && b[idx].pressed);
      const val = (idx) => (b[idx] ? b[idx].value : 0);

      this.input.buttons = {
        cross: pressed(0),
        circle: pressed(1),
        square: pressed(2),
        triangle: pressed(3),
        l1: pressed(4),
        r1: pressed(5),
        l2Btn: pressed(6),
        r2Btn: pressed(7),
        create: pressed(8),
        options: pressed(9),
        l3: pressed(10),
        r3: pressed(11),
        up: pressed(12),
        down: pressed(13),
        left: pressed(14),
        right: pressed(15),
        ps: pressed(16),
        touchpad: pressed(17),
      };

      this.input.l2 = val(6);
      this.input.r2 = val(7);
    }

    // 2. Evaluate layered rumble envelopes
    let heavy = 0;
    let crisp = 0;
    let stillActive = [];
    for (const p of this.rumblePulses) {
      if (now <= p.end) {
        stillActive.push(p);
        if (now >= p.start) {
          // Smooth decay tail over last 30% of pulse
          const prog = (now - p.start) / Math.max(1, p.end - p.start);
          const env = prog > 0.7 ? 1 - (prog - 0.7) / 0.3 : 1;
          heavy = Math.max(heavy, p.heavy * env);
          crisp = Math.max(crisp, p.crisp * env);
        }
      }
    }
    this.rumblePulses = stillActive;

    const targetL = Math.round(heavy * 255);
    const targetR = Math.round(crisp * 255);

    if (targetL !== this.state.rumbleLeft || targetR !== this.state.rumbleRight) {
      this.state.rumbleLeft = targetL;
      this.state.rumbleRight = targetR;
      this.dirtyHid = true;
    }

    // 3. Flush WebHID output report at up to ~60Hz when dirty
    if (this.input.hidConnected && this.dirtyHid && now - this.lastHidSend >= 14) {
      this.sendHidReport();
    }
  }

  justPressed(btnName) {
    return !!this.input.buttons[btnName] && !this.input.prevButtons[btnName];
  }

  // ---- Procedural Tactical Sound Engine (Web Audio API) ----

  _ensureAudio() {
    if (!this.soundEnabled) return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  playGunSound(weaponId) {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    // White noise burst
    const len = weaponId === 'shotgun' ? 0.24 : weaponId === 'sniper' ? 0.32 : 0.11;
    const bufferSize = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value =
      weaponId === 'shotgun' ? 520 :
      weaponId === 'sniper' ? 880 :
      weaponId === 'minigun' ? 1450 :
      weaponId === 'pistol' ? 1700 : 1150;
    filter.Q.value = 0.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(weaponId === 'shotgun' || weaponId === 'sniper' ? 0.45 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + len);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    // Low punch oscillator
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = weaponId === 'sniper' ? 'sawtooth' : 'triangle';
    const startFreq =
      weaponId === 'shotgun' ? 150 :
      weaponId === 'sniper' ? 220 :
      weaponId === 'minigun' ? 190 : 175;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (weaponId === 'sniper' ? 0.22 : 0.09));

    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (weaponId === 'sniper' ? 0.24 : 0.1));

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playTone(freq, duration = 0.07, type = 'sine', vol = 0.16) {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playExplosionSound() {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = 0.65;
    const bufferSize = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, now);
    lp.frequency.exponentialRampToValueAtTime(55, now + len);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + len);
    noise.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  playSlideSound() {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = 0.58;
    const bufferSize = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      // Quick ramp up then smooth friction decay
      const env = Math.min(1, t * 10) * Math.pow(1 - t, 1.35);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.exponentialRampToValueAtTime(260, now + len);
    bp.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + len);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  playKnifeSound(hit = false) {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp air swoosh
    const len = 0.16;
    const bufferSize = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + len);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + len);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    if (hit) {
      this.playTone(220, 0.07, 'sawtooth', 0.24);
      this.playTone(980, 0.05, 'triangle', 0.18);
    }
  }

  playSpatialShot(dist, isMelee = false) {
    const ctx = this._ensureAudio();
    if (!ctx) return;
    const atten = Math.max(0.02, 1 / (1 + dist * 0.09));
    if (isMelee) {
      this.playTone(540, 0.06, 'triangle', 0.18 * atten);
      return;
    }
    const now = ctx.currentTime;
    const len = 0.11;
    const bufferSize = Math.floor(ctx.sampleRate * len);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.26));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(450, 2200 - dist * 45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32 * atten, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + len);
    noise.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  playSpatialFootstep(dist) {
    if (dist > 22) return;
    const atten = Math.max(0.015, 1 / (1 + dist * 0.18));
    this.playTone(115, 0.045, 'triangle', 0.16 * atten);
  }
}
