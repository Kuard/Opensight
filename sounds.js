let audioSessionWarningShown = false;

function preferAmbientAudioSession() {
    try {
        const session = navigator.audioSession;
        if (session && 'type' in session && session.type !== 'ambient') {
            session.type = 'ambient';
        }
    } catch (error) {
        if (!audioSessionWarningShown) {
            audioSessionWarningShown = true;
            console.warn('[audio] could not enable ambient audio mixing', error);
        }
    }
}

preferAmbientAudioSession();

const SOUND_EFFECTS = {
    glassBreak: { source: 'sounds/glass%20break.mp3?v=20261214-glass2', gain: 1 },
    glassCrack: { source: 'sounds/glass%20crack.mp3?v=20261214-glass-crack2', gain: 0.7, useBuffer: true },
    pageFlip: { source: 'sounds/page%20flip.mp3?v=20261214-pageflip2', gain: 1, startTime: 0.12 },
    phoneVibration: { source: 'sounds/phone%20vibration.mp3?v=20261214-vibration2', gain: 0.2, duration: 0.45 },
    photo: { source: 'sounds/photo.mp3?v=20261214-photo2', gain: 1, startTime: 0.02, duration: 0.88 }
};

const Sound = {
    ctx: null,
    volume: 1,
    _activeEffects: new Map(),
    _activeBufferEffects: new Map(),
    _effectBuffers: new Map(),
    _effectBufferLoads: new Map(),
    _music: null,
    _musicGain: 0.12,

    setVolume(value) {
        const volume = Number(value);
        this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
        this._activeEffects.forEach((gain, audio) => { audio.volume = this.volume * gain; });
        this._activeBufferEffects.forEach(effect => {
            effect.gainNode.gain.setValueAtTime(this.volume * effect.gain, this.ctx.currentTime);
        });
        if (this._music) this._music.volume = this.volume * this._musicGain;
    },

    init() {
        preferAmbientAudioSession();
        if (!this.ctx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) throw new Error('Web Audio is not supported in this browser.');
            this.ctx = new AudioContext();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(error => console.warn('[audio] could not resume Web Audio', error));
        }
    },

    preloadEffect(name) {
        const effect = SOUND_EFFECTS[name];
        if (!effect || this._effectBuffers.has(effect.source) || this._effectBufferLoads.has(effect.source)) return;

        try {
            preferAmbientAudioSession();
            if (!this.ctx) {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (!AudioContext) return;
                this.ctx = new AudioContext();
            }
        } catch (error) {
            console.warn(`[audio] could not prepare sound effect "${name}"`, error);
            return;
        }

        this.loadEffectBuffer(name, effect);
    },

    loadEffectBuffer(name, effect) {
        const cached = this._effectBuffers.get(effect.source);
        if (cached) return Promise.resolve(cached);

        const pending = this._effectBufferLoads.get(effect.source);
        if (pending) return pending;

        const context = this.ctx;
        const loading = fetch(new URL(effect.source, document.baseURI))
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.arrayBuffer();
            })
            .then(data => context.decodeAudioData(data))
            .then(decoded => {
                this._effectBuffers.set(effect.source, decoded);
                return decoded;
            })
            .catch(error => {
                console.warn(`[audio] could not load sound effect "${name}"`, error);
                return null;
            })
            .finally(() => this._effectBufferLoads.delete(effect.source));

        this._effectBufferLoads.set(effect.source, loading);
        return loading;
    },

    play(freq, type, duration) {
        if (this.volume === 0) return;
        try {
            this.init();
            const oscillator = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            oscillator.type = type;
            oscillator.frequency.setValueAtTime(freq, this.ctx.currentTime);
            gain.gain.setValueAtTime(0.04 * this.volume, this.ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
            oscillator.connect(gain);
            gain.connect(this.ctx.destination);
            oscillator.start();
            oscillator.stop(this.ctx.currentTime + duration);
        } catch (error) {
            console.warn('[audio] could not play synthesized sound', error);
        }
    },

    draw() {
        this.playSketchSound(false);
    },

    drawRound() {
        this.playSketchSound(true);
    },

    playSketchSound(isRound) {
        if (this.volume === 0) return;
        try {
            this.init();
            const now = this.ctx.currentTime;
            const duration = isRound ? 0.13 : 0.09;
            const oscillator = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            oscillator.type = 'triangle';
            oscillator.frequency.setValueAtTime(isRound ? 360 : 480, now);
            oscillator.frequency.exponentialRampToValueAtTime(isRound ? 220 : 300, now + duration);
            gain.gain.setValueAtTime(0.035 * this.volume, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            oscillator.connect(gain);
            gain.connect(this.ctx.destination);
            oscillator.start(now);
            oscillator.stop(now + duration);
        } catch (error) {
            console.warn('[audio] could not play sketch sound', error);
        }
    },

    playEffect(name, options = {}) {
        if (this.volume === 0) return false;
        const effect = SOUND_EFFECTS[name];
        if (!effect) {
            console.warn(`[audio] unknown sound effect: ${name}`);
            return false;
        }
        preferAmbientAudioSession();
        const hasPitch = options.pitch !== undefined;
        const requestedPitch = hasPitch ? Number(options.pitch) : 1;
        const pitch = Number.isFinite(requestedPitch) && requestedPitch > 0
            ? Math.max(0.7, Math.min(1.3, requestedPitch))
            : 1;
        if (effect.useBuffer || effect.startTime !== undefined || hasPitch || window.AudioContext || window.webkitAudioContext) {
            return this.playBufferEffect(name, effect, pitch);
        }

        let audio;
        try {
            audio = new Audio(new URL(effect.source, document.baseURI));
            audio.volume = this.volume * effect.gain;
        } catch (error) {
            console.warn(`[audio] could not load sound effect "${name}"`, error);
            return false;
        }

        let stopTimer = null;
        const cleanup = () => {
            this._activeEffects.delete(audio);
            if (stopTimer !== null) window.clearTimeout(stopTimer);
        };
        const limitDuration = () => {
            if (!effect.duration || !this._activeEffects.has(audio)) return;
            stopTimer = window.setTimeout(() => {
                audio.pause();
                cleanup();
            }, effect.duration * 1000);
        };
        audio.addEventListener('ended', cleanup, { once: true });
        audio.addEventListener('error', () => {
            cleanup();
            console.warn(`[audio] failed to load sound effect "${name}"`);
        }, { once: true });
        this._activeEffects.set(audio, effect.gain);

        try {
            const playback = audio.play();
            if (playback && typeof playback.catch === 'function') {
                if (typeof playback.then === 'function') {
                    playback.then(limitDuration).catch(error => {
                        cleanup();
                        if (error.name !== 'AbortError') {
                            console.warn(`[audio] could not play sound effect "${name}"`, error);
                        }
                    });
                } else {
                    limitDuration();
                    playback.catch(error => {
                        cleanup();
                        if (error.name !== 'AbortError') {
                            console.warn(`[audio] could not play sound effect "${name}"`, error);
                        }
                    });
                }
            } else {
                limitDuration();
            }
            return true;
        } catch (error) {
            cleanup();
            console.warn(`[audio] could not play sound effect "${name}"`, error);
            return false;
        }
    },

    playBufferEffect(name, effect, pitch) {
        let context;
        try {
            this.init();
            context = this.ctx;
        } catch (error) {
            console.warn(`[audio] could not initialize sound effect "${name}"`, error);
            return false;
        }

        const playBuffer = buffer => {
            if (this.volume === 0) return;
            let source = null;
            try {
                source = context.createBufferSource();
                const gainNode = context.createGain();
                source.buffer = buffer;
                source.playbackRate.setValueAtTime(pitch, context.currentTime);
                gainNode.gain.setValueAtTime(this.volume * effect.gain, context.currentTime);
                source.connect(gainNode);
                gainNode.connect(context.destination);
                source.addEventListener('ended', () => this._activeBufferEffects.delete(source), { once: true });
                this._activeBufferEffects.set(source, { gain: effect.gain, gainNode });
                const startTime = effect.startTime || 0;
                if (effect.duration) source.start(0, startTime, effect.duration);
                else source.start(0, startTime);
            } catch (error) {
                if (source) this._activeBufferEffects.delete(source);
                console.warn(`[audio] could not play sound effect "${name}"`, error);
            }
        };

        this.loadEffectBuffer(name, effect).then(buffer => {
            if (buffer) playBuffer(buffer);
        });
        return true;
    },

    startMusic(source, gain = 0.12) {
        if (!source) return false;
        this.stopMusic();
        preferAmbientAudioSession();
        try {
            const audio = new Audio(new URL(source, document.baseURI));
            audio.loop = true;
            const level = Number(gain);
            this._musicGain = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0.12;
            audio.volume = this.volume * this._musicGain;
            this._music = audio;
            const playback = audio.play();
            if (playback && typeof playback.catch === 'function') {
                playback.catch(error => {
                    if (this._music === audio) this._music = null;
                    if (error.name !== 'AbortError') console.warn('[audio] could not start music', error);
                });
            }
            return true;
        } catch (error) {
            console.warn('[audio] could not start music', error);
            return false;
        }
    },

    stopMusic() {
        if (!this._music) return;
        this._music.pause();
        this._music.currentTime = 0;
        this._music = null;
    }
};

window.Sound = Sound;
Sound.preloadEffect('glassBreak');
Sound.preloadEffect('glassCrack');
Sound.preloadEffect('pageFlip');
Sound.preloadEffect('photo');
