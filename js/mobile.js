/**
 * CoD Mobile-style Dual-Touch FPS Controller
 * - Left zone: Virtual floating joystick (push > 85% forward = auto-sprint!)
 * - Right zone: Smooth drag-to-aim camera look
 * - Right action cluster: Fire (also drag-to-aim!), ADS toggle, Jump, Slide/Crouch, Reload, Weapon switch
 */
export class MobileTouchController {
  constructor(rootEl, callbacks = {}) {
    this.root = rootEl;
    this.callbacks = callbacks;

    this.enabled = false;
    this.moveX = 0;
    this.moveZ = 0;
    this.autoSprint = false;
    this.firing = false;
    this.adsToggle = false;
    this.crouching = false;

    this.joyTouchId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.joyRadius = 54;

    this.lookTouchId = null;
    this.lookLast = { x: 0, y: 0 };

    this.fireTouchId = null;
    this.fireLast = { x: 0, y: 0 };

    this._bindDom();

    // Auto-enable on touch-capable devices
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (isTouch && window.innerWidth <= 1180) {
      this.setEnabled(true);
    }
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    this.root.classList.toggle('hidden', !this.enabled);
    document.body.classList.toggle('touch-mode', this.enabled);
  }

  _bindDom() {
    const joyZone = this.root.querySelector('#touchJoyZone');
    const joyBase = this.root.querySelector('#touchJoyBase');
    const joyKnob = this.root.querySelector('#touchJoyKnob');
    const lookZone = this.root.querySelector('#touchLookZone');

    const btnFire = this.root.querySelector('#mBtnFire');
    const btnAds = this.root.querySelector('#mBtnAds');
    const btnJump = this.root.querySelector('#mBtnJump');
    const btnSlide = this.root.querySelector('#mBtnSlide');
    const btnReload = this.root.querySelector('#mBtnReload');
    const btnWeapon = this.root.querySelector('#mBtnWeapon');
    const btnMelee = this.root.querySelector('#mBtnMelee');

    // Left Virtual Joystick
    joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this.joyTouchId = t.identifier;
      this.joyOrigin = { x: t.clientX, y: t.clientY };
      joyBase.style.left = `${t.clientX}px`;
      joyBase.style.top = `${t.clientY}px`;
      joyBase.classList.add('active');
      joyKnob.style.transform = 'translate(-50%, -50%)';
    }, { passive: false });

    joyZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) {
          let dx = t.clientX - this.joyOrigin.x;
          let dy = t.clientY - this.joyOrigin.y;
          const dist = Math.hypot(dx, dy);
          if (dist > this.joyRadius) {
            dx = (dx / dist) * this.joyRadius;
            dy = (dy / dist) * this.joyRadius;
          }
          joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
          this.moveX = dx / this.joyRadius;
          this.moveZ = dy / this.joyRadius;
          this.autoSprint = this.moveZ < -0.82 && Math.abs(this.moveX) < 0.55;
        }
      }
    }, { passive: false });

    const endJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) {
          this.joyTouchId = null;
          this.moveX = 0;
          this.moveZ = 0;
          this.autoSprint = false;
          joyBase.classList.remove('active');
          joyKnob.style.transform = 'translate(-50%, -50%)';
        }
      }
    };
    joyZone.addEventListener('touchend', endJoy);
    joyZone.addEventListener('touchcancel', endJoy);

    // Right Look Zone (drag to aim)
    lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lookLast = { x: t.clientX, y: t.clientY };
    }, { passive: false });

    lookZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.lookTouchId) {
          const dx = t.clientX - this.lookLast.x;
          const dy = t.clientY - this.lookLast.y;
          this.lookLast = { x: t.clientX, y: t.clientY };
          if (this.callbacks.onLook) this.callbacks.onLook(dx, dy);
        }
      }
    }, { passive: false });

    const endLook = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.lookTouchId) this.lookTouchId = null;
      }
    };
    lookZone.addEventListener('touchend', endLook);
    lookZone.addEventListener('touchcancel', endLook);

    // Fire Button (supports drag-to-aim while holding fire!)
    btnFire.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.fireTouchId = t.identifier;
      this.fireLast = { x: t.clientX, y: t.clientY };
      this.firing = true;
      btnFire.classList.add('pressed');
      if (this.callbacks.onFireTap) this.callbacks.onFireTap();
    }, { passive: false });

    btnFire.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.fireTouchId) {
          const dx = t.clientX - this.fireLast.x;
          const dy = t.clientY - this.fireLast.y;
          this.fireLast = { x: t.clientX, y: t.clientY };
          if (this.callbacks.onLook) this.callbacks.onLook(dx, dy);
        }
      }
    }, { passive: false });

    const endFire = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.fireTouchId) {
          this.fireTouchId = null;
          this.firing = false;
          btnFire.classList.remove('pressed');
        }
      }
    };
    btnFire.addEventListener('touchend', endFire);
    btnFire.addEventListener('touchcancel', endFire);

    // ADS Toggle
    btnAds.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.adsToggle = !this.adsToggle;
      btnAds.classList.toggle('active', this.adsToggle);
    }, { passive: false });

    // Jump / Slide-Cancel
    btnJump.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.callbacks.onJump) this.callbacks.onJump();
    }, { passive: false });

    // Slide / Crouch Toggle
    btnSlide.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.callbacks.onCrouchSlide) this.callbacks.onCrouchSlide();
    }, { passive: false });

    // Reload
    btnReload.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.callbacks.onReload) this.callbacks.onReload();
    }, { passive: false });

    // Switch Weapon
    btnWeapon.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.callbacks.onNextWeapon) this.callbacks.onNextWeapon();
    }, { passive: false });

    // Quick Melee Knife
    if (btnMelee) {
      btnMelee.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (this.callbacks.onMelee) this.callbacks.onMelee();
      }, { passive: false });
    }
  }
}
