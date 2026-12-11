// ── VIBRATIONS ────────────────────────────────────────────────────────────────
// Centralized haptic feedback for OpenSight.
// This is the ONLY file that should call navigator.vibrate / navigator.mozVibrate.
// Every other file calls Vibrations.<name>() instead.
//
// To change how a given interaction feels, edit the pattern below - nothing
// else in the codebase needs to change. To add a global on/off toggle later,
// gate `Vibrations.enabled` (see bottom of this file) from a Settings UI.

const Vibrations = {
    enabled: true,
    intensity: 1,
    _lastCallAt: 0,
    _lastPreviewAt: 0,
    _lastChargeAt: 0,
    _lastPhoneSliderAt: 0,
    _currentClickTarget: null,
    _requestCount: 0,

    _getApi() {
        if (typeof navigator === 'undefined') return null;
        if (typeof navigator.vibrate === 'function') return navigator.vibrate.bind(navigator);
        if (typeof navigator.mozVibrate === 'function') return navigator.mozVibrate.bind(navigator);
        return null;
    },
    isSupported() { return Boolean(this._getApi()); },
    setIntensity(value) {
        const intensity = Number(value);
        this.intensity = Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 1;
    },
    preview() {
        if (!this.enabled || this.intensity === 0 || !this.isSupported()) return;
        const now = Date.now();
        if (now - this._lastPreviewAt < 120) return;
        this._lastPreviewAt = now;
        this._raw([70, 30, 70]);
    },
    charge(progress) {
        if (!this.enabled || this.intensity === 0 || !this.isSupported()) return;
        const now = Date.now();
        if (now - this._lastChargeAt < 140) return;
        this._lastChargeAt = now;
        const normalizedProgress = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
        this._raw(Math.round(14 + normalizedProgress * 34));
    },
    phoneSlider(level) {
        if (!this.enabled || this.intensity === 0 || !this.isSupported()) return false;
        const now = Date.now();
        if (now - this._lastPhoneSliderAt < 120) return false;
        this._lastPhoneSliderAt = now;
        const normalizedLevel = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
        return this._raw(Math.round(12 + normalizedLevel * 68)) !== false;
    },
    unsupportedMessage() {
        const userAgent = navigator.userAgent || '';
        const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        if (isAppleMobile) {
            return 'iPhone browsers do not expose haptics to webpages. A native iOS app or wrapper is required to use the Taptic Engine.';
        }
        if (window.isSecureContext === false) {
            return 'Web vibration is unavailable on this connection. Open OpenSight over HTTPS or localhost.';
        }
        return 'This browser does not expose web vibration. On Android, try a current version of Chrome or Samsung Internet.';
    },
    test() {
        const hint = document.getElementById('vibrationHint');
        const setHint = message => {
            if (hint) hint.textContent = message;
        };
        if (window.isSecureContext === false || !this.isSupported()) {
            setHint(this.unsupportedMessage());
            return false;
        }
        if (!this.enabled || this.intensity === 0) {
            setHint('Vibrations are off. Increase the intensity slider to test them.');
            return false;
        }
        const result = this._raw([60, 35, 60], true);
        setHint(result
            ? 'The browser accepted the request. If you felt nothing, enable system vibration and turn off Do Not Disturb or power restrictions.'
            : 'The browser rejected the request. Keep this page visible and check browser and device vibration settings.');
        return result === true;
    },

    // The browser requires sticky activation; transient userActivation.isActive
    // incorrectly blocks haptics triggered after asynchronous game events.
    _raw(pattern, bypassCooldown) {
        if (!this.enabled || this.intensity === 0 || window.isSecureContext === false) return false;
        const api = this._getApi();
        if (!api) return false;
        const now = Date.now();
        if (!bypassCooldown && now - this._lastCallAt < 80) return null;
        const scaledPattern = Array.isArray(pattern)
            ? pattern.map((duration, index) => index % 2 === 0
                ? Math.max(6, Math.round(duration * this.intensity))
                : duration)
            : Math.max(6, Math.round(pattern * this.intensity));
        this._requestCount += 1;
        try {
            if (api(scaledPattern) === false) return false;
            this._lastCallAt = now;
            return true;
        } catch (error) {
            console.warn('[haptics] browser rejected a vibration request', error);
            return false;
        }
    },

    // ── Named patterns ──
    tap() { this._raw(55); },
    click(target) {
        const button = target || this._currentClickTarget;
        const side = this._getButtonSide(button);
        if (side === 'left') this._raw([66, 24, 32]);
        else if (side === 'right') this._raw([32, 24, 66]);
        else this._raw(62);
    },
    success()  { this._raw([42, 30, 68]); },
    coinFlip() { this._raw([24, 34, 24, 34, 58]); },

    _getButtonSide(button) {
        if (!(button instanceof Element)) return 'center';
        const app = button.closest('.app-container') || document.querySelector('.app-container');
        const bounds = app ? app.getBoundingClientRect() : document.documentElement.getBoundingClientRect();
        const buttonBounds = button.getBoundingClientRect();
        if (!bounds.width) return 'center';
        const offset = (buttonBounds.left + buttonBounds.width / 2 - (bounds.left + bounds.width / 2)) / bounds.width;
        if (offset < -0.12) return 'left';
        if (offset > 0.12) return 'right';
        return 'center';
    },

    // Generic escape hatch, kept for parity with the old Vibrate.buzz(pattern) API
    // in case any external/legacy code still calls it directly.
    buzz(pattern) { this._raw(pattern); }
};

// ── BACKWARD-COMPAT ALIAS ────────────────────────────────────────────────────
// game.js and coinMode.js currently reference a global `Vibrate` object with
// tap()/click()/buzz(). Keeping this alias means neither file needs its
// call sites rewritten one-by-one - they all route through Vibrations above.
const Vibrate = Vibrations;

// Inline HTML handlers access the compatibility alias through window.
window.Vibrations = Vibrations;
window.Vibrate = Vibrations;

document.addEventListener('click', event => {
    const target = event.target instanceof Element
        ? event.target.closest('button, summary, [role="button"], [role="option"], [role="switch"], .circle-btn, .deck-pill, .round-pill, .game-setting-toggle, .player-pill, .btn-cat, .lobby-select-trigger, .lobby-select-option')
        : null;
    if (!event.isTrusted || !target || target.hasAttribute('disabled') ||
        target.dataset.haptic === 'none' ||
        target.getAttribute('aria-disabled') === 'true' ||
        target.disabled) return;
    Vibrations._currentClickTarget = target;
    const requestCount = Vibrations._requestCount;
    window.setTimeout(() => {
        if (Vibrations._requestCount === requestCount) Vibrations.click(target);
        if (Vibrations._currentClickTarget === target) Vibrations._currentClickTarget = null;
    }, 0);
}, true);