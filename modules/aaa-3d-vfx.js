/**
 * Vua Đầu Bếp Việt Nam — 2.5D Isometric Living Market Stage, Tactile VFX & Procedural Audio Module
 * Exposes `window.VdbAAA` with 3 self-contained offline subsystems:
 *   1. `VdbAAA.enhanceScene(ctx)` / `upgradeChefStandee(...)` / `setPeekMode(enabled)`
 *   2. `VdbAAA.vfx`   — Tactile 2D/DOM boardgame juice & Vietnamese festival confetti
 *   3. `VdbAAA.audio` — Multi-layered Web Audio synthesis, pentatonic lo-fi loop & haptics
 *
 * Strictly self-contained offline (zero remote URLs), respects `prefers-reduced-motion`,
 * zero Three.js / WebGL overhead — pure GPU-composited 2.5D HTML/CSS + SVG stage.
 */
(function (global) {
  'use strict';

  if (global.VdbAAA && global.VdbAAA.__loaded) return;

  // ==========================================
  // 0. SHARED ENVIRONMENT & PREFERENCES HELPERS
  // ==========================================
  const HAS_DOM = typeof window !== 'undefined' && typeof document !== 'undefined';

  const reducedMotionQuery = (HAS_DOM && typeof window.matchMedia === 'function')
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reducedMotionOverride = null;

  function prefersReducedMotion() {
    if (typeof reducedMotionOverride === 'boolean') return reducedMotionOverride;
    return !!(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function storageGet(key, fallback) {
    try {
      const v = global.localStorage && global.localStorage.getItem(key);
      return v === null || v === undefined ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, String(value));
    } catch (_) { /* ignore quota / private mode errors */ }
  }

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function drawRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function fitCanvasText(ctx, text, x, y, maxW) {
    const str = String(text || '');
    const w = ctx.measureText(str).width;
    if (w <= maxW || w <= 0) {
      ctx.fillText(str, x, y);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(maxW / w, 1);
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }

  const CHEF_FALLBACK_META = {
    lola:     { name: 'Cô Ba',    avatar: '👩‍🍳', colorHex: '#ec4899' },
    angus:    { name: 'Mệ Thảo',  avatar: '👵',  colorHex: '#dc2626' },
    chen:     { name: 'Chú Bảy',  avatar: '👨‍🍳', colorHex: '#0d9488' },
    lucrezia: { name: 'Dì Năm',   avatar: '👩‍🌾', colorHex: '#eab308' },
    hai:      { name: 'Chị Hai',  avatar: '👩‍🦰', colorHex: '#8b5cf6' },
    sau:      { name: 'Anh Sáu',  avatar: '🧔',  colorHex: '#2563eb' },
    tam:      { name: 'Bà Tám',   avatar: '👩‍🦳', colorHex: '#f97316' },
    muoi:     { name: 'Út Mười',  avatar: '🧑‍🌾', colorHex: '#65a30d' },
  };

  // ==========================================
  // 1. PROCEDURAL WEB AUDIO & HAPTICS SUBSYSTEM
  // ==========================================
  const audioState = {
    ctx: null,
    masterGain: null,
    sfxGain: null,
    musicGain: null,
    noiseBuffer: null,
    muted: storageGet('vdb_muted', '0') === '1',
    musicOn: storageGet('vdb_music', '0') === '1',
    musicTimer: null,
    musicStep: 0,
    musicPendingStart: false,
    lastTickSec: -1,
    lastTickAt: 0,
    lastBellAt: 0,
    lastVibrateAt: 0,
    activeVoices: 0,
    userGestureSeen: false,
    gestureBound: false,
  };
  const MAX_AUDIO_VOICES = 18;

  function ensureAudioContext() {
    if (!HAS_DOM) return null;
    if (!audioState.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        const ctx = new AC();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.14;

        const master = ctx.createGain();
        master.gain.value = audioState.muted ? 0.0001 : 0.92;

        const sfx = ctx.createGain();
        sfx.gain.value = 1.0;

        const music = ctx.createGain();
        music.gain.value = audioState.musicOn && !audioState.muted ? 0.065 : 0.0001;

        sfx.connect(master);
        music.connect(master);
        master.connect(compressor);
        compressor.connect(ctx.destination);

        // Recover iOS Safari WebKit 'interrupted' / 'suspended' audio contexts cleanly
        if (typeof ctx.addEventListener === 'function') {
          ctx.addEventListener('statechange', () => {
            if (ctx.state !== 'running' && audioState.userGestureSeen && document.visibilityState === 'visible') {
              try { ctx.resume().catch(() => {}); } catch (_) {}
            }
          });
        }

        audioState.ctx = ctx;
        audioState.masterGain = master;
        audioState.sfxGain = sfx;
        audioState.musicGain = music;
      } catch (_) {
        return null;
      }
    }
    // Check !== 'running' (handles both 'suspended' and iOS Safari 'interrupted'!)
    if (audioState.ctx && audioState.ctx.state !== 'running') {
      try { audioState.ctx.resume().catch(() => {}); } catch (_) {}
    }
    return audioState.ctx;
  }

  function getNoiseBuffer(ctx) {
    if (audioState.noiseBuffer && audioState.noiseBuffer.sampleRate === ctx.sampleRate) {
      return audioState.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly warm filtered noise spectrum
      last = (last + 0.35 * white) / 1.35;
      data[i] = white * 0.65 + last * 0.35;
    }
    audioState.noiseBuffer = buf;
    return buf;
  }

  function scheduleTone(ctx, dest, opts) {
    if (audioState.activeVoices >= MAX_AUDIO_VOICES) return;
    const now = ctx.currentTime + (opts.delay || 0);
    const dur = Math.max(0.015, opts.dur || 0.15);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    let filter = null;
    let tail = osc;

    osc.type = opts.type || 'sine';
    const f0 = Math.max(20, opts.f0 || 440);
    const f1 = Math.max(20, opts.f1 !== undefined ? opts.f1 : f0);
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) {
      if (opts.linearFreq) osc.frequency.linearRampToValueAtTime(f1, now + dur);
      else osc.frequency.exponentialRampToValueAtTime(f1, now + dur);
    }

    if (opts.filterFreq) {
      filter = ctx.createBiquadFilter();
      filter.type = opts.filterType || 'lowpass';
      filter.frequency.setValueAtTime(opts.filterFreq, now);
      if (opts.filterQ) filter.Q.value = opts.filterQ;
      tail.connect(filter);
      tail = filter;
    }

    const vol = Math.max(0.001, opts.vol || 0.12);
    const attack = Math.min(dur * 0.4, opts.attack !== undefined ? opts.attack : 0.008);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    tail.connect(gain);
    gain.connect(dest);
    audioState.activeVoices++;
    osc.onended = () => {
      audioState.activeVoices = Math.max(0, audioState.activeVoices - 1);
      try { osc.disconnect(); } catch (_) {}
      if (filter) { try { filter.disconnect(); } catch (_) {} }
      try { gain.disconnect(); } catch (_) {}
    };
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function scheduleNoise(ctx, dest, opts) {
    if (audioState.activeVoices >= MAX_AUDIO_VOICES) return;
    const now = ctx.currentTime + (opts.delay || 0);
    const dur = Math.max(0.015, opts.dur || 0.12);
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType || 'bandpass';
    filter.frequency.setValueAtTime(opts.freq || 2400, now);
    if (opts.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, opts.freqEnd), now + dur);
    }
    filter.Q.value = opts.Q !== undefined ? opts.Q : 1.2;

    const gain = ctx.createGain();
    const vol = Math.max(0.001, opts.vol || 0.08);
    const attack = Math.min(dur * 0.35, opts.attack !== undefined ? opts.attack : 0.006);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    audioState.activeVoices++;
    src.onended = () => {
      audioState.activeVoices = Math.max(0, audioState.activeVoices - 1);
      try { src.disconnect(); } catch (_) {}
      try { filter.disconnect(); } catch (_) {}
      try { gain.disconnect(); } catch (_) {}
    };
    src.start(now, Math.random() * 0.25, dur + 0.02);
  }

  function vibrate(pattern) {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
      // Avoid Chrome intervention console errors before any user tap (e.g. ?botmode)
      const activated = navigator.userActivation ? navigator.userActivation.hasBeenActive : audioState.userGestureSeen;
      if (!activated) return;
      const now = performance.now();
      if (now - audioState.lastVibrateAt < 90) return;
      audioState.lastVibrateAt = now;
      navigator.vibrate(pattern);
    } catch (_) { /* ignore blocked haptics */ }
  }

  function playSfx(type, opts) {
    if (audioState.muted) return;
    if (type === 'bell') {
      const now = performance.now();
      if (now - audioState.lastBellAt < 140) return; // Prevents double-bell phase cancellation!
      audioState.lastBellAt = now;
    }
    const ctx = ensureAudioContext();
    if (!ctx || !audioState.sfxGain) return;
    const out = audioState.sfxGain;
    const o = opts || {};

    switch (type) {
      case 'coin': {
        // Metallic dual-clink + bright harmonic shimmer
        scheduleNoise(ctx, out, { dur: 0.028, freq: 5200, Q: 2.0, vol: 0.05 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 1568, f1: 1585, dur: 0.14, vol: 0.16, attack: 0.004 });
        scheduleTone(ctx, out, { type: 'sine', f0: 3136, f1: 3180, dur: 0.11, vol: 0.06, attack: 0.003 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 2093, f1: 2110, dur: 0.24, vol: 0.18, delay: 0.065, attack: 0.004 });
        scheduleTone(ctx, out, { type: 'sine', f0: 4186, dur: 0.18, vol: 0.05, delay: 0.068, attack: 0.003 });
        break;
      }

      case 'bell': {
        // Classic brass kitchen service bell with realistic inharmonic partials
        scheduleNoise(ctx, out, { dur: 0.022, freq: 4400, Q: 3.0, vol: 0.06 });
        scheduleTone(ctx, out, { type: 'sine', f0: 1568, dur: 0.85, vol: 0.22, attack: 0.003 });
        scheduleTone(ctx, out, { type: 'sine', f0: 1568 * 2.756, dur: 0.42, vol: 0.08, attack: 0.003 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 1568 * 1.995, dur: 0.55, vol: 0.06, attack: 0.004 });
        scheduleTone(ctx, out, { type: 'sine', f0: 784, dur: 0.52, vol: 0.07, attack: 0.005 });
        break;
      }

      case 'hop': {
        // Warm wooden boardgame pawn hop
        scheduleTone(ctx, out, { type: 'sine', f0: 290, f1: 580, dur: 0.095, vol: 0.17, attack: 0.004 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 185, f1: 110, dur: 0.055, vol: 0.09, attack: 0.003 });
        scheduleNoise(ctx, out, { dur: 0.025, freq: 1100, Q: 1.5, vol: 0.04 });
        break;
      }

      case 'cook': {
        // Wok sizzle + celebratory Vietnamese pentatonic fanfare chord
        scheduleNoise(ctx, out, {
          filterType: 'bandpass', freq: 3400, freqEnd: 5800, Q: 0.85,
          dur: 0.34, vol: 0.12, attack: 0.035,
        });
        scheduleNoise(ctx, out, {
          filterType: 'highpass', freq: 5000, Q: 0.7,
          dur: 0.22, vol: 0.06, delay: 0.06, attack: 0.02,
        });
        const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          scheduleTone(ctx, out, {
            type: 'triangle', f0: freq, dur: 0.38, vol: 0.14,
            delay: 0.08 + i * 0.055, attack: 0.008, filterFreq: 3800,
          });
          scheduleTone(ctx, out, {
            type: 'sine', f0: freq * 2, dur: 0.24, vol: 0.045,
            delay: 0.085 + i * 0.055, attack: 0.006,
          });
        });
        vibrate([20, 25, 35]);
        break;
      }

      case 'card': {
        // Crisp linen playing-card snap
        scheduleNoise(ctx, out, { filterType: 'highpass', freq: 2200, Q: 0.9, dur: 0.048, vol: 0.12, attack: 0.002 });
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 950, Q: 1.4, dur: 0.055, vol: 0.08, attack: 0.002 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 680, f1: 260, dur: 0.055, vol: 0.08, attack: 0.002 });
        break;
      }

      case 'error': {
        // Soft woody double bonk (clear, never harsh)
        scheduleTone(ctx, out, { type: 'triangle', f0: 210, f1: 145, dur: 0.13, vol: 0.16, filterFreq: 900 });
        scheduleTone(ctx, out, { type: 'sawtooth', f0: 165, f1: 112, dur: 0.17, vol: 0.08, delay: 0.09, filterFreq: 680 });
        vibrate(35);
        break;
      }

      case 'trumpet': {
        // Warm festival brass fanfare
        const fanfare = [
          { f: 392.0,  d: 0.14, t: 0.00, v: 0.11 },
          { f: 523.25, d: 0.14, t: 0.11, v: 0.12 },
          { f: 659.25, d: 0.16, t: 0.22, v: 0.13 },
          { f: 783.99, d: 0.52, t: 0.34, v: 0.15 },
        ];
        fanfare.forEach(n => {
          scheduleTone(ctx, out, { type: 'sawtooth', f0: n.f, dur: n.d, vol: n.v * 0.55, delay: n.t, attack: 0.014, filterFreq: 2100 });
          scheduleTone(ctx, out, { type: 'triangle', f0: n.f, dur: n.d, vol: n.v, delay: n.t, attack: 0.012 });
        });
        // Warm backing fifth on final chord
        scheduleTone(ctx, out, { type: 'triangle', f0: 523.25, dur: 0.48, vol: 0.08, delay: 0.34, attack: 0.015 });
        scheduleTone(ctx, out, { type: 'sine', f0: 1046.5, dur: 0.45, vol: 0.06, delay: 0.36, attack: 0.02 });
        vibrate([25, 30, 45]);
        break;
      }

      case 'trash': {
        // Bag crinkle + hollow bin drop
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 1800, freqEnd: 700, Q: 1.1, dur: 0.16, vol: 0.11 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 185, f1: 62, dur: 0.20, vol: 0.18, attack: 0.006 });
        scheduleNoise(ctx, out, { filterType: 'highpass', freq: 3200, dur: 0.09, vol: 0.05, delay: 0.05 });
        break;
      }

      case 'dial': {
        // Tactile mechanical wheel click
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 3200, Q: 2.2, dur: 0.024, vol: 0.11, attack: 0.001 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 980, f1: 310, dur: 0.038, vol: 0.11, attack: 0.001 });
        break;
      }

      case 'gavel': {
        // Authoritative hardwood auction gavel slam + secondary bounce
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 1450, Q: 1.5, dur: 0.075, vol: 0.20, attack: 0.002 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 165, f1: 54, dur: 0.14, vol: 0.26, attack: 0.002 });
        scheduleTone(ctx, out, { type: 'square', f0: 340, f1: 118, dur: 0.06, vol: 0.08, filterFreq: 1100, attack: 0.002 });
        // Second quick authoritative knock
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 1650, Q: 1.8, dur: 0.055, vol: 0.14, delay: 0.125, attack: 0.002 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 195, f1: 66, dur: 0.11, vol: 0.19, delay: 0.125, attack: 0.002 });
        vibrate([30, 35, 50]);
        break;
      }

      case 'tick': {
        // Crisp wooden clock tick (supports optional pitch scaling for urgency)
        const pitch = clamp(Number(o.pitch) || 1.0, 0.7, 1.8);
        const vol = clamp(Number(o.vol) || 0.13, 0.05, 0.25);
        scheduleNoise(ctx, out, { filterType: 'bandpass', freq: 2900 * pitch, Q: 3.2, dur: 0.022, vol: vol * 0.75, attack: 0.001 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 880 * pitch, f1: 420 * pitch, dur: 0.042, vol, attack: 0.001 });
        if (o.double) {
          scheduleTone(ctx, out, { type: 'triangle', f0: 1180 * pitch, f1: 580 * pitch, dur: 0.038, vol: vol * 0.85, delay: 0.11, attack: 0.001 });
        }
        break;
      }

      case 'emote': {
        // Playful rising reaction bubble pop
        scheduleTone(ctx, out, { type: 'sine', f0: 440, f1: 920, dur: 0.11, vol: 0.14, attack: 0.005 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 1320, f1: 1580, dur: 0.08, vol: 0.06, delay: 0.045, attack: 0.004 });
        break;
      }

      case 'event': {
        // Mystical Vietnamese bronze market gong for Daily Event
        scheduleNoise(ctx, out, { filterType: 'lowpass', freq: 650, Q: 1.0, dur: 0.11, vol: 0.12, attack: 0.004 });
        scheduleTone(ctx, out, { type: 'sine', f0: 196, f1: 192, dur: 1.35, vol: 0.20, attack: 0.012 });
        scheduleTone(ctx, out, { type: 'triangle', f0: 294, f1: 291, dur: 1.05, vol: 0.10, attack: 0.018, filterFreq: 1400 });
        scheduleTone(ctx, out, { type: 'sine', f0: 416, f1: 412, dur: 0.88, vol: 0.075, attack: 0.025 });
        scheduleTone(ctx, out, { type: 'sine', f0: 588, dur: 0.70, vol: 0.055, delay: 0.03, attack: 0.02 });
        break;
      }

      default: {
        scheduleTone(ctx, out, { type: 'sine', f0: 660, f1: 880, dur: 0.08, vol: 0.10 });
        break;
      }
    }
  }

  function tickCountdown(secondsLeft) {
    const sec = Math.ceil(Number(secondsLeft));
    if (!Number.isFinite(sec) || sec < 1 || sec > 10) return;
    const now = Date.now();
    if (sec === audioState.lastTickSec && now - audioState.lastTickAt < 900) return;
    audioState.lastTickSec = sec;
    audioState.lastTickAt = now;

    // Escalate urgency as timer counts 10 -> 1
    const urgency = (11 - sec) / 10; // 0.1 .. 1.0
    const pitch = 0.92 + urgency * 0.45;
    const vol = 0.10 + urgency * 0.10;
    playSfx('tick', { pitch, vol, double: sec <= 3 });
    if (sec <= 3) vibrate(16);
  }

  // Gentle procedural Vietnamese pentatonic lo-fi ambient loop
  // Scale: C-D-F-G-A (warm folk ngũ cung)
  const PENTA_MELODY = [
    523.25, 0, 587.33, 698.46, 783.99, 0, 698.46, 587.33,
    523.25, 0, 440.00, 392.00, 523.25, 0, 0, 587.33,
    698.46, 0, 783.99, 880.00, 783.99, 0, 698.46, 587.33,
    523.25, 587.33, 440.00, 0, 392.00, 0, 440.00, 0,
  ];
  const PENTA_BASS = [
    130.81, 0, 0, 0, 174.61, 0, 0, 0,
    196.00, 0, 0, 0, 130.81, 0, 0, 0,
    174.61, 0, 0, 0, 196.00, 0, 0, 0,
    146.83, 0, 0, 0, 196.00, 0, 130.81, 0,
  ];

  function stepAmbientMusic() {
    if (!audioState.musicOn || audioState.muted) return;
    if (HAS_DOM && document.visibilityState === 'hidden') return;
    const ctx = audioState.ctx;
    if (!ctx || ctx.state !== 'running' || !audioState.musicGain) return;

    const out = audioState.musicGain;
    const idx = audioState.musicStep % PENTA_MELODY.length;
    audioState.musicStep = (audioState.musicStep + 1) % PENTA_MELODY.length;

    const mel = PENTA_MELODY[idx];
    const bass = PENTA_BASS[idx];

    if (mel > 0) {
      // Soft đàn tranh / kalimba plucked pentatonic note
      const detuneFactor = 1 + (Math.random() - 0.5) * 0.003;
      scheduleTone(ctx, out, {
        type: 'triangle',
        f0: mel * detuneFactor,
        dur: 0.62,
        vol: 0.42,
        attack: 0.012,
        filterFreq: 1650,
      });
      scheduleTone(ctx, out, {
        type: 'sine',
        f0: mel * 2,
        dur: 0.22,
        vol: 0.11,
        attack: 0.008,
      });
    }

    if (bass > 0) {
      // Warm gentle low lo-fi bass pad
      scheduleTone(ctx, out, {
        type: 'sine',
        f0: bass,
        dur: 1.15,
        vol: 0.48,
        attack: 0.06,
      });
    }

    // Subtle wooden percussion pulse on offbeats
    if (idx % 4 === 2) {
      scheduleNoise(ctx, out, {
        filterType: 'bandpass', freq: 2400, Q: 2.0, dur: 0.032, vol: 0.14, attack: 0.002,
      });
    }
  }

  function startMusicLoop() {
    if (audioState.musicTimer) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    if (audioState.musicGain && !audioState.muted) {
      try {
        audioState.musicGain.gain.setTargetAtTime(0.065, ctx.currentTime, 0.15);
      } catch (_) {}
    }
    audioState.musicTimer = setInterval(stepAmbientMusic, 360); // ~83 BPM 8th-notes
    stepAmbientMusic();
  }

  function stopMusicLoop() {
    if (audioState.musicTimer) {
      clearInterval(audioState.musicTimer);
      audioState.musicTimer = null;
    }
    if (audioState.ctx && audioState.musicGain) {
      try {
        audioState.musicGain.gain.setTargetAtTime(0.0001, audioState.ctx.currentTime, 0.12);
      } catch (_) {}
    }
  }

  function syncAudioGain() {
    if (!audioState.ctx || !audioState.masterGain || !audioState.musicGain) return;
    const t = audioState.ctx.currentTime;
    try {
      audioState.masterGain.gain.setTargetAtTime(audioState.muted ? 0.0001 : 0.92, t, 0.04);
      audioState.musicGain.gain.setTargetAtTime(audioState.musicOn && !audioState.muted ? 0.065 : 0.0001, t, 0.12);
    } catch (_) {}
  }

  function setMuted(flag) {
    audioState.muted = !!flag;
    storageSet('vdb_muted', audioState.muted ? '1' : '0');
    syncAudioGain();
    if (audioState.muted) stopMusicLoop();
    else if (audioState.musicOn) startMusicLoop();
    return audioState.muted;
  }

  function toggleMute() {
    return setMuted(!audioState.muted);
  }

  function isMuted() {
    return audioState.muted;
  }

  function setMusic(flag) {
    audioState.musicOn = !!flag;
    storageSet('vdb_music', audioState.musicOn ? '1' : '0');
    if (audioState.musicOn && !audioState.muted) {
      startMusicLoop();
    } else {
      stopMusicLoop();
    }
    syncAudioGain();
    return audioState.musicOn;
  }

  function toggleMusic() {
    return setMusic(!audioState.musicOn);
  }

  function isMusicOn() {
    return audioState.musicOn;
  }

  function unlockAudioOnFirstGesture() {
    if (!HAS_DOM || audioState.gestureBound) return;
    audioState.gestureBound = true;
    const events = ['pointerdown', 'touchend', 'click', 'keydown'];
    const onGesture = () => {
      audioState.userGestureSeen = true;
      const ctx = ensureAudioContext();
      if (audioState.musicOn && !audioState.muted) {
        startMusicLoop();
      }
      if (ctx && ctx.state === 'running') {
        events.forEach(ev => window.removeEventListener(ev, onGesture, true));
      }
    };
    events.forEach(ev => window.addEventListener(ev, onGesture, true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && audioState.ctx && audioState.ctx.state !== 'running' && audioState.userGestureSeen) {
        try { audioState.ctx.resume().catch(() => {}); } catch (_) {}
      }
    });
  }
  unlockAudioOnFirstGesture();

  const audioAPI = {
    play: playSfx,
    toggleMute,
    setMuted,
    isMuted,
    toggleMusic,
    setMusic,
    isMusicOn,
    tickCountdown,
    vibrate,
    unlock: ensureAudioContext,
  };

  // ==========================================
  // 2. TACTILE 2D / DOM BOARDGAME VFX SUBSYSTEM
  // ==========================================
  let vfxLayer = null;
  let vfxStyleInjected = false;
  let emoteLaneCounter = 0;

  function ensureVfxLayer() {
    if (!HAS_DOM || !document.body) return null;
    if (!vfxStyleInjected) {
      vfxStyleInjected = true;
      const st = document.createElement('style');
      st.id = 'vdb-aaa-vfx-styles';
      st.textContent = `
        #vdb-aaa-vfx-layer {
          position: fixed;
          inset: 0;
          z-index: 120;
          pointer-events: none;
          overflow: hidden;
        }
        .vdb-vfx-coin {
          position: absolute;
          transform: translate(-50%, -50%);
          font: 900 17px/1 system-ui, -apple-system, sans-serif;
          padding: 4px 10px;
          border-radius: 999px;
          white-space: nowrap;
          text-shadow: 0 2px 6px rgba(0,0,0,0.85);
          box-shadow: 0 6px 18px rgba(0,0,0,0.45);
          will-change: transform, opacity;
          animation: vdbCoinFloat 1050ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .vdb-vfx-coin.pos {
          background: linear-gradient(135deg, rgba(16,185,129,0.95), rgba(5,150,105,0.92));
          color: #fef08a;
          border: 1.5px solid #fde047;
        }
        .vdb-vfx-coin.neg {
          background: linear-gradient(135deg, rgba(225,29,72,0.94), rgba(159,18,57,0.92));
          color: #fff1f2;
          border: 1.5px solid #fda4af;
        }
        @keyframes vdbCoinFloat {
          0%   { opacity: 0; transform: translate(-50%, -40%) scale(0.65); }
          18%  { opacity: 1; transform: translate(-50%, -65%) scale(1.12); }
          72%  { opacity: 1; transform: translate(-50%, -125%) scale(1.0); }
          100% { opacity: 0; transform: translate(-50%, -165%) scale(0.88); }
        }
        .vdb-vfx-steam {
          position: absolute;
          width: 28px;
          height: 28px;
          border-radius: 999px;
          background: radial-gradient(circle, rgba(255,248,220,0.75) 0%, rgba(251,191,36,0.28) 55%, rgba(255,255,255,0) 75%);
          transform: translate(-50%, -50%);
          will-change: transform, opacity;
          animation: vdbSteamRise 850ms ease-out forwards;
        }
        @keyframes vdbSteamRise {
          0%   { opacity: 0.85; transform: translate(-50%, -50%) scale(0.45); }
          100% { opacity: 0; transform: translate(calc(-50% + var(--dx, 0px)), calc(-50% - 58px)) scale(1.9); }
        }
        .vdb-vfx-star {
          position: absolute;
          left: 0;
          top: 0;
          font-size: 22px;
          line-height: 1;
          filter: drop-shadow(0 0 8px rgba(251, 191, 36, 0.95));
          will-change: transform, opacity;
        }
        .vdb-vfx-trash-puff {
          position: absolute;
          border-radius: 999px;
          background: radial-gradient(circle, rgba(163, 184, 128, 0.82) 0%, rgba(87, 83, 78, 0.55) 55%, rgba(41, 37, 36, 0) 76%);
          transform: translate(-50%, -50%);
          will-change: transform, opacity;
          animation: vdbTrashPuff 660ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes vdbTrashPuff {
          0%   { opacity: 0.9; transform: translate(-50%, -50%) scale(0.35); }
          100% { opacity: 0; transform: translate(calc(-50% + var(--dx, 0px)), calc(-50% + var(--dy, -24px))) scale(1.65); }
        }
        .vdb-vfx-gavel-wrap {
          position: absolute;
          left: 50%;
          top: 44%;
          transform: translate(-50%, -50%);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
        }
        .vdb-vfx-gavel-ring {
          position: absolute;
          left: 50%;
          top: 50%;
          width: 120px;
          height: 120px;
          border-radius: 999px;
          border: 4px solid #fbbf24;
          box-shadow: 0 0 28px rgba(245,158,11,0.85), inset 0 0 22px rgba(251,191,36,0.45);
          transform: translate(-50%, -50%) scale(0.3);
          animation: vdbGavelRing 620ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes vdbGavelRing {
          0%   { opacity: 0.95; transform: translate(-50%, -50%) scale(0.28); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(2.15); }
        }
        .vdb-vfx-gavel-icon {
          font-size: 64px;
          line-height: 1;
          filter: drop-shadow(0 8px 20px rgba(0,0,0,0.8));
          transform-origin: 70% 80%;
          animation: vdbGavelSlam 680ms cubic-bezier(0.2, 0.95, 0.3, 1) forwards;
        }
        @keyframes vdbGavelSlam {
          0%   { opacity: 0; transform: rotate(-55deg) scale(0.75); }
          22%  { opacity: 1; transform: rotate(-42deg) scale(1.18); }
          44%  { opacity: 1; transform: rotate(16deg) scale(1.06); }
          64%  { opacity: 1; transform: rotate(-4deg) scale(1.0); }
          100% { opacity: 0; transform: rotate(0deg) scale(0.92) translateY(-10px); }
        }
        .vdb-vfx-gavel-label {
          font: 900 14px/1.2 system-ui, -apple-system, sans-serif;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #fef3c7;
          background: linear-gradient(135deg, rgba(180,83,9,0.95), rgba(153,27,27,0.95));
          border: 2px solid #fbbf24;
          border-radius: 999px;
          padding: 4px 14px;
          box-shadow: 0 8px 24px rgba(0,0,0,0.65);
          animation: vdbBannerPop 720ms ease-out forwards;
        }
        .vdb-vfx-milestone {
          position: absolute;
          left: 50%;
          top: 22%;
          transform: translate(-50%, -50%);
          font: 900 16px/1.25 system-ui, -apple-system, sans-serif;
          color: #fef3c7;
          background: linear-gradient(135deg, rgba(146,64,14,0.96), rgba(185,28,28,0.94));
          border: 2px solid #fde047;
          border-radius: 16px;
          padding: 10px 20px;
          text-align: center;
          box-shadow: 0 12px 34px rgba(0,0,0,0.7), 0 0 24px rgba(251,191,36,0.45);
          animation: vdbMilestoneAnim 1950ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes vdbMilestoneAnim {
          0%   { opacity: 0; transform: translate(-50%, -30%) scale(0.75); }
          14%  { opacity: 1; transform: translate(-50%, -50%) scale(1.06); }
          80%  { opacity: 1; transform: translate(-50%, -52%) scale(1.0); }
          100% { opacity: 0; transform: translate(-50%, -72%) scale(0.95); }
        }
        @keyframes vdbBannerPop {
          0%   { opacity: 0; transform: scale(0.7); }
          25%  { opacity: 1; transform: scale(1.06); }
          75%  { opacity: 1; transform: scale(1.0); }
          100% { opacity: 0; transform: scale(0.94); }
        }
        .vdb-vfx-emote {
          position: absolute;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 12px 6px 8px;
          border-radius: 999px;
          background: rgba(18, 14, 12, 0.92);
          border: 1.5px solid rgba(251, 191, 36, 0.78);
          box-shadow: 0 10px 26px rgba(0, 0, 0, 0.55), 0 0 14px rgba(245, 158, 11, 0.25);
          color: #fef3c7;
          font: 700 12px/1.1 system-ui, -apple-system, sans-serif;
          will-change: transform, opacity;
          animation: vdbEmoteFloat 2600ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .vdb-vfx-emote-emoji {
          font-size: 24px;
          line-height: 1;
        }
        .vdb-vfx-emote-meta {
          display: flex;
          flex-direction: column;
          gap: 1px;
        }
        .vdb-vfx-emote-name {
          font-weight: 800;
          color: #fde68a;
          font-size: 11px;
          max-width: 140px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        @keyframes vdbEmoteFloat {
          0%   { opacity: 0; transform: translate3d(0, 18px, 0) scale(0.7); }
          14%  { opacity: 1; transform: translate3d(0, 0, 0) scale(1.06); }
          24%  { opacity: 1; transform: translate3d(0, -6px, 0) scale(1.0); }
          80%  { opacity: 1; transform: translate3d(0, -64px, 0) scale(1.0); }
          100% { opacity: 0; transform: translate3d(0, -96px, 0) scale(0.92); }
        }
        .vdb-vfx-shake {
          animation: vdbScreenShake 320ms cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
        }
        @keyframes vdbScreenShake {
          0%, 100% { transform: translate3d(0, 0, 0); }
          15%      { transform: translate3d(-5px, 3px, 0); }
          32%      { transform: translate3d(5px, -3px, 0); }
          50%      { transform: translate3d(-4px, -2px, 0); }
          68%      { transform: translate3d(3px, 2px, 0); }
          84%      { transform: translate3d(-2px, 1px, 0); }
        }
        .vdb-vfx-target-pop {
          animation: vdbTargetPop 340ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        @keyframes vdbTargetPop {
          0%   { transform: scale(1); opacity: 1; }
          45%  { transform: scale(1.18); opacity: 0.96; }
          100% { transform: scale(1); opacity: 1; }
        }
        .vdb-vfx-bell-ring {
          position: absolute;
          width: 72px;
          height: 72px;
          border-radius: 999px;
          border: 3px solid #fde047;
          box-shadow: 0 0 18px rgba(251, 191, 36, 0.85), inset 0 0 12px rgba(254, 240, 138, 0.45);
          transform: translate(-50%, -50%) scale(0.45);
          will-change: transform, opacity;
          animation: vdbBellRipple 580ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .vdb-vfx-bell-ring.is-outer {
          border-width: 2px;
          border-color: #f59e0b;
          animation-duration: 680ms;
          animation-delay: 85ms;
        }
        @keyframes vdbBellRipple {
          0%   { opacity: 0.95; transform: translate(-50%, -50%) scale(0.45); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(2.15); }
        }
        @media (prefers-reduced-motion: reduce) {
          .vdb-vfx-shake,
          .vdb-vfx-gavel-icon,
          .vdb-vfx-gavel-ring,
          .vdb-vfx-gavel-label,
          .vdb-vfx-bell-ring,
          .vdb-vfx-steam,
          .vdb-vfx-trash-puff,
          .vdb-vfx-coin,
          .vdb-vfx-milestone,
          .vdb-vfx-emote,
          .vdb-vfx-target-pop,
          .vdb-vfx-star {
            animation-duration: 1ms !important;
          }
        }
      `;
      document.head.appendChild(st);
    }

    if (!vfxLayer || !vfxLayer.isConnected) {
      vfxLayer = document.getElementById('vdb-aaa-vfx-layer');
      if (!vfxLayer) {
        vfxLayer = document.createElement('div');
        vfxLayer.id = 'vdb-aaa-vfx-layer';
        vfxLayer.setAttribute('aria-hidden', 'true');
        document.body.appendChild(vfxLayer);
      }
    }
    return vfxLayer;
  }

  function resolvePoint(originEl, fallbackSelector, fx, fy) {
    const vw = HAS_DOM ? window.innerWidth : 1280;
    const vh = HAS_DOM ? window.innerHeight : 720;
    let el = null;
    if (originEl && typeof originEl === 'object' && typeof originEl.x === 'number' && typeof originEl.y === 'number') {
      return { x: clamp(originEl.x, 20, vw - 20), y: clamp(originEl.y, 20, vh - 20) };
    }
    if (typeof originEl === 'string' && HAS_DOM) {
      try { el = document.querySelector(originEl); } catch (_) { el = null; }
    } else if (originEl && typeof originEl.getBoundingClientRect === 'function') {
      el = originEl;
    } else if (fallbackSelector && HAS_DOM) {
      try { el = document.querySelector(fallbackSelector); } catch (_) { el = null; }
    }
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        return {
          x: clamp(r.left + r.width / 2, 24, vw - 24),
          y: clamp(r.top + r.height / 2, 24, vh - 24),
        };
      }
    }
    return { x: vw * (fx || 0.5), y: vh * (fy || 0.52) };
  }

  function pulseTarget(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('vdb-vfx-target-pop');
    void el.offsetWidth;
    el.classList.add('vdb-vfx-target-pop');
    setTimeout(() => el.classList.remove('vdb-vfx-target-pop'), 380);
  }

  function cookBurst(originEl, stars) {
    const layer = ensureVfxLayer();
    if (!layer) return;
    const count = clamp(Math.round(Number(stars) || 2), 1, 8);
    const start = resolvePoint(originEl, '#recipes-container', 0.5, 0.62);
    const likesEl = document.getElementById('player-likes');
    const target = resolvePoint(likesEl, '#player-likes', 0.22, 0.06);

    // Floating +N⭐ pill right at the cooked dish
    const badge = document.createElement('div');
    badge.className = 'vdb-vfx-coin pos';
    badge.style.left = start.x + 'px';
    badge.style.top = (start.y - 12) + 'px';
    badge.textContent = `+${count}⭐`;
    layer.appendChild(badge);
    setTimeout(() => badge.remove(), 1100);

    if (prefersReducedMotion()) {
      pulseTarget(likesEl);
      return;
    }

    // Warm aromatic steam burst
    for (let i = 0; i < 5; i++) {
      const steam = document.createElement('div');
      steam.className = 'vdb-vfx-steam';
      steam.style.left = (start.x + (Math.random() - 0.5) * 44) + 'px';
      steam.style.top = (start.y + (Math.random() - 0.5) * 20) + 'px';
      steam.style.setProperty('--dx', ((Math.random() - 0.5) * 36).toFixed(1) + 'px');
      steam.style.animationDelay = (i * 55) + 'ms';
      layer.appendChild(steam);
      setTimeout(() => steam.remove(), 1150);
    }

    // Arcing golden ⭐ tokens flying from cooked dish to #player-likes
    for (let i = 0; i < count; i++) {
      const delay = i * 65;
      setTimeout(() => {
        const token = document.createElement('div');
        token.className = 'vdb-vfx-star';
        token.textContent = '⭐';
        layer.appendChild(token);

        const sx = start.x + (Math.random() - 0.5) * 26;
        const sy = start.y + (Math.random() - 0.5) * 14;
        const ex = target.x + (Math.random() - 0.5) * 10;
        const ey = target.y + (Math.random() - 0.5) * 6;
        // Control point arcs outward gracefully
        const cx = (sx + ex) * 0.5 + (sx > ex ? 48 : -48) + (Math.random() - 0.5) * 40;
        const cy = Math.min(sy, ey) - 65 - Math.random() * 45;
        const dur = 640 + Math.random() * 140;
        const t0 = performance.now();

        function step(now) {
          const t = clamp((now - t0) / dur, 0, 1);
          const u = 1 - t;
          const x = u * u * sx + 2 * u * t * cx + t * t * ex;
          const y = u * u * sy + 2 * u * t * cy + t * t * ey;
          const scale = t < 0.25 ? (0.65 + t * 2.4) : (1.25 - (t - 0.25) * 0.65);
          const rot = t * 220 * (i % 2 === 0 ? 1 : -1);
          const opacity = t > 0.85 ? (1 - t) / 0.15 : 1;
          token.style.transform = `translate3d(${(x - 11).toFixed(1)}px, ${(y - 11).toFixed(1)}px, 0) scale(${scale.toFixed(2)}) rotate(${rot.toFixed(0)}deg)`;
          token.style.opacity = opacity.toFixed(2);
          if (t < 1) {
            requestAnimationFrame(step);
          } else {
            token.remove();
            if (i === 0 || i === count - 1) pulseTarget(likesEl);
          }
        }
        requestAnimationFrame(step);
      }, delay);
    }
  }

  function coinFly(originEl, amount) {
    const layer = ensureVfxLayer();
    if (!layer) return;
    const num = Number(amount);
    const isValidNum = Number.isFinite(num) && num !== 0;
    const isPos = isValidNum ? num > 0 : String(amount || '').trim().charAt(0) !== '-';
    const label = isValidNum
      ? `${isPos ? '+' : '-'}$${Math.abs(Math.round(num))}`
      : String(amount || '+$100');

    const pt = resolvePoint(originEl, '#player-money', 0.2, 0.12);
    const pop = document.createElement('div');
    pop.className = 'vdb-vfx-coin ' + (isPos ? 'pos' : 'neg');
    pop.style.left = (pt.x + (Math.random() - 0.5) * 18) + 'px';
    pop.style.top = pt.y + 'px';
    pop.textContent = (isPos ? '🪙 ' : '💸 ') + label;
    layer.appendChild(pop);
    setTimeout(() => pop.remove(), 1120);

    const moneyEl = document.getElementById('player-money');
    if (moneyEl) pulseTarget(moneyEl);
  }

  function gavelSmash(label) {
    const layer = ensureVfxLayer();
    if (!layer) return;

    const wrap = document.createElement('div');
    wrap.className = 'vdb-vfx-gavel-wrap';

    const ring = document.createElement('div');
    ring.className = 'vdb-vfx-gavel-ring';

    const icon = document.createElement('div');
    icon.className = 'vdb-vfx-gavel-icon';
    icon.textContent = '🔨';

    const pill = document.createElement('div');
    pill.className = 'vdb-vfx-gavel-label';
    pill.textContent = typeof label === 'string' && label.trim() ? label.trim() : '⚔️ ĐẤU GIÁ TRANH MUA!';

    wrap.append(ring, icon, pill);
    layer.appendChild(wrap);
    setTimeout(() => wrap.remove(), 780);

    if (!prefersReducedMotion()) {
      const targets = [
        document.getElementById('webgl-canvas'),
        document.querySelector('.hud-layer'),
      ].filter(Boolean);
      targets.forEach(el => {
        el.classList.remove('vdb-vfx-shake');
        void el.offsetWidth;
        el.classList.add('vdb-vfx-shake');
        setTimeout(() => el.classList.remove('vdb-vfx-shake'), 360);
      });
    }
    vibrate([25, 30, 50]);
  }

  function trashBurst(originEl) {
    const layer = ensureVfxLayer();
    if (!layer) return;
    const pt = resolvePoint(originEl, '#header-garbage', 0.35, 0.14);

    if (prefersReducedMotion()) {
      const badge = document.createElement('div');
      badge.className = 'vdb-vfx-coin neg';
      badge.style.left = pt.x + 'px';
      badge.style.top = pt.y + 'px';
      badge.textContent = '🗑️';
      layer.appendChild(badge);
      setTimeout(() => badge.remove(), 700);
      return;
    }

    const puffs = 7;
    for (let i = 0; i < puffs; i++) {
      const angle = (i / puffs) * Math.PI * 2 + Math.random() * 0.5;
      const dist = 22 + Math.random() * 28;
      const puff = document.createElement('div');
      puff.className = 'vdb-vfx-trash-puff';
      const sz = 16 + Math.random() * 14;
      puff.style.width = sz + 'px';
      puff.style.height = sz + 'px';
      puff.style.left = pt.x + 'px';
      puff.style.top = pt.y + 'px';
      puff.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(1) + 'px');
      puff.style.setProperty('--dy', (Math.sin(angle) * dist - 14).toFixed(1) + 'px');
      layer.appendChild(puff);
      setTimeout(() => puff.remove(), 720);
    }

    const icon = document.createElement('div');
    icon.className = 'vdb-vfx-coin neg';
    icon.style.left = pt.x + 'px';
    icon.style.top = pt.y + 'px';
    icon.textContent = '💨 🗑️';
    layer.appendChild(icon);
    setTimeout(() => icon.remove(), 900);
  }

  function stopConfetti() {
    if (sceneState.activeConfettiRaf) {
      cancelAnimationFrame(sceneState.activeConfettiRaf);
      sceneState.activeConfettiRaf = 0;
    }
    if (sceneState.activeConfettiCanvas && sceneState.activeConfettiCanvas.isConnected) {
      sceneState.activeConfettiCanvas.remove();
    }
    sceneState.activeConfettiCanvas = null;
  }

  function launchConfettiCanvas(durationMs, count, mountBehindVictory = false) {
    const victoryEl = mountBehindVictory && HAS_DOM ? document.getElementById('modal-victory') : null;
    const layer = (victoryEl && !victoryEl.classList.contains('hidden')) ? victoryEl : ensureVfxLayer();
    if (!layer) return;

    if (prefersReducedMotion()) {
      const glow = document.createElement('div');
      glow.style.cssText = 'position:absolute;inset:0;z-index:0;pointer-events:none;background:radial-gradient(circle at 50% 35%, rgba(251,191,36,0.25), rgba(220,38,38,0.08) 55%, transparent 78%);transition:opacity 0.6s ease;opacity:1;';
      layer.prepend(glow);
      setTimeout(() => { glow.style.opacity = '0'; }, 600);
      setTimeout(() => glow.remove(), 1250);
      return;
    }

    // Enforce singleton confetti canvas (cancels any active burst to prevent 18MB canvas stacking!)
    stopConfetti();
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;';
    if (layer === victoryEl) layer.prepend(canvas);
    else layer.appendChild(canvas);
    sceneState.activeConfettiCanvas = canvas;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    ctx.scale(dpr, dpr);

    // Vietnamese festival palette: imperial gold, lucky crimson, warm amber, jade, ivory
    const palette = ['#fbbf24', '#ef4444', '#f59e0b', '#dc2626', '#fde047', '#10b981', '#fffbeb'];
    const pieces = [];
    for (let i = 0; i < count; i++) {
      const fromLeft = i % 3 === 0;
      const fromRight = i % 3 === 1;
      const x = fromLeft
        ? w * 0.08 + Math.random() * 48
        : (fromRight ? w * 0.92 - Math.random() * 48 : Math.random() * w);
      const y = (fromLeft || fromRight)
        ? h * (0.48 + Math.random() * 0.22)
        : -12 - Math.random() * 90;
      const vx = fromLeft
        ? (3.2 + Math.random() * 9.2)
        : (fromRight ? -(3.2 + Math.random() * 9.2) : (Math.random() - 0.5) * 4.2);
      const vy = (fromLeft || fromRight)
        ? -(8.5 + Math.random() * 8.5)
        : (1.8 + Math.random() * 4.0);
      pieces.push({
        x, y, vx, vy,
        w: 6 + Math.random() * 7,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.24,
        color: palette[i % palette.length],
        isDiamond: i % 5 === 0,
        drag: 0.985 + Math.random() * 0.008,
      });
    }

    const tStart = performance.now();
    let prev = tStart;
    let rafId = 0;

    function frame(now) {
      const elapsed = now - tStart;
      if (elapsed >= durationMs || !canvas.isConnected) {
        if (rafId) cancelAnimationFrame(rafId);
        if (sceneState.activeConfettiCanvas === canvas) {
          sceneState.activeConfettiCanvas = null;
          sceneState.activeConfettiRaf = 0;
        }
        canvas.remove();
        return;
      }
      const dt = Math.min(2.2, (now - prev) / 16.67);
      prev = now;

      ctx.clearRect(0, 0, w, h);
      const fade = elapsed > durationMs - 650 ? clamp((durationMs - elapsed) / 650, 0, 1) : 1;

      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        p.vx *= Math.pow(p.drag, dt);
        p.vy = p.vy * Math.pow(p.drag, dt) + 0.22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;

        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        const flip = Math.cos(p.rot * 1.7);
        if (p.isDiamond) {
          ctx.beginPath();
          ctx.moveTo(0, -p.w * 0.6);
          ctx.lineTo(p.w * 0.45 * flip, 0);
          ctx.lineTo(0, p.w * 0.6);
          ctx.lineTo(-p.w * 0.45 * flip, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, (-p.h / 2) * Math.max(0.25, Math.abs(flip)), p.w, p.h * Math.max(0.25, Math.abs(flip)));
        }
        ctx.restore();
      }
      rafId = requestAnimationFrame(frame);
      sceneState.activeConfettiRaf = rafId;
    }
    rafId = requestAnimationFrame(frame);
    sceneState.activeConfettiRaf = rafId;
  }

  function milestoneBurst(milestoneStars) {
    const layer = ensureVfxLayer();
    if (!layer) return;
    const banner = document.createElement('div');
    banner.className = 'vdb-vfx-milestone';
    const starsNum = Number(milestoneStars);
    banner.textContent = Number.isFinite(starsNum) && starsNum > 0
      ? `✨ ĐẠT MỐC ${starsNum}⭐ DANH TIẾNG! ✨`
      : '✨ MỞ KHÓA MỐC DANH TIẾNG! ✨';
    layer.appendChild(banner);
    setTimeout(() => banner.remove(), 2050);
    launchConfettiCanvas(2100, 62);
  }

  function victoryConfetti() {
    // Mounts behind #modal-victory card so victory text & stats remain 100% crisp & readable
    launchConfettiCanvas(2800, 130, true);
  }

  function floatingEmote(chefName, avatar, emoji) {
    const layer = ensureVfxLayer();
    if (!layer) return;

    const bubble = document.createElement('div');
    bubble.className = 'vdb-vfx-emote';

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const lane = (emoteLaneCounter++) % 4;
    // Spread across right-center area safely away from edges and bottom turn bar
    const rightPx = Math.min(vw - 180, Math.max(12, 16 + lane * 44));
    const topPx = clamp(Math.round(vh * 0.34 + (lane % 3) * 44), 76, Math.max(110, vh - 180));
    bubble.style.right = rightPx + 'px';
    bubble.style.top = topPx + 'px';

    const emojiNode = document.createElement('span');
    emojiNode.className = 'vdb-vfx-emote-emoji';
    emojiNode.textContent = String(emoji || '🔥');

    const meta = document.createElement('div');
    meta.className = 'vdb-vfx-emote-meta';

    const nameNode = document.createElement('span');
    nameNode.className = 'vdb-vfx-emote-name';
    const prefix = avatar ? String(avatar) + ' ' : '';
    nameNode.textContent = prefix + String(chefName || 'Đầu Bếp');

    meta.appendChild(nameNode);
    bubble.append(emojiNode, meta);
    layer.appendChild(bubble);
    setTimeout(() => bubble.remove(), 2700);
  }

  function eventFlash(emoji, title) {
    const layer = ensureVfxLayer();
    if (!layer) return;
    const banner = document.createElement('div');
    banner.className = 'vdb-vfx-milestone';
    banner.textContent = `${emoji ? String(emoji) + ' ' : ''}${String(title || 'SỰ KIỆN NGÀY MỚI')}`;
    layer.appendChild(banner);
    setTimeout(() => banner.remove(), 2000);
  }

  function bellRipple(originEl) {
    if (!originEl) return;
    const layer = ensureVfxLayer();
    if (!layer) return;
    const pt = resolvePoint(originEl, '#btn-tabletop-bell', 0.88, 0.88);
    if (prefersReducedMotion()) return;

    const r1 = document.createElement('div');
    r1.className = 'vdb-vfx-bell-ring';
    r1.style.left = pt.x + 'px';
    r1.style.top = pt.y + 'px';

    const r2 = document.createElement('div');
    r2.className = 'vdb-vfx-bell-ring is-outer';
    r2.style.left = pt.x + 'px';
    r2.style.top = pt.y + 'px';

    layer.append(r1, r2);
    setTimeout(() => { r1.remove(); r2.remove(); }, 820);
  }

  const vfxAPI = {
    cookBurst,
    coinFly,
    gavelSmash,
    trashBurst,
    milestoneBurst,
    victoryConfetti,
    stopConfetti,
    floatingEmote,
    eventFlash,
    bellRipple,
  };

  // ==========================================
  // 3. 2.5D ISOMETRIC LIVING VIETNAMESE MARKET STAGE ENGINE (ZERO THREE.JS / ZERO CARDS)
  // ==========================================
  const sceneState = {
    enhanced: false,
    ctx: null,
    interactiveCtx: null,
    peekMode: false,
    stageRoot: null,
    townSceneEl: null,
    townBgEl: null,
    townPinsEl: null,
    townSvgEl: null,
    charLayerEl: null,
    dustLayerEl: null,
    stallSceneEl: null,
    stallBgEl: null,
    stallStageEl: null,
    stallActorsEl: null,
    kitchenSceneEl: null,
    kitchenStageEl: null,
    kitchenActorsEl: null,
    joystickEl: null,
    joystickKnobEl: null,
    joyActive: false,
    joyPointerId: null,
    joyOriginX: 0,
    joyOriginY: 0,
    joyVx: 0,
    joyVy: 0,
    compassEl: null,
    activeConfettiCanvas: null,
    activeConfettiRaf: 0,
    phase2GlanceMap: false,
    lastPhase: 0,
    lastShopKey: null,
    portraitPanX: 0,
    portraitPanTargetX: 0,
    portraitPanAutoInit: false,
    dragActive: false,
    dragStartX: 0,
    dragStartPan: 0,
    dragMoved: false,
    preloaded: false,
    lastRenderSig: '',
    actors: new Map(),
    actorRaf: 0,
    lastFrameTs: 0,
    keysDown: new Set(),
    kbBound: false,
    lastAutoSelectKey: null,
    gpsCacheSig: '',
    // Phase 1 Pre-Launch 3-2-1-GO! Countdown state
    goOverlayEl: null,
    goCountdownActive: false,
    goCountdownTimers: [],
    onlineLastGoDay: 0,
    // Phase 2 Overcooked Stall Floor actors & rival telegraphs
    stallPlayer: null,
    stallRivals: new Map(),
    stallTelegraphs: new Map(), // slotIdx -> { chefId, slotIdx, elapsedMs, durationMs, onComplete }
    stallProxKey: null,
    // Phase 3 Overcooked Playable Kitchen Arena state
    kitchenPlayer: null,
    kitchenWoks: [],
    kitchenDayKey: '',
    kitchenProxKey: null,
    kitchenPassFlash: 0,
  };

  const SCENE_ASSETS = {
    town: './images/scenes/town_map.webp',
    kitchen: './images/scenes/kitchen_hearth.webp',
    stalls: {
      fruit: './images/scenes/stall_fruit.webp',
      vegetable: './images/scenes/stall_vegetable.webp',
      carbs: './images/scenes/stall_carbs.webp',
      chop: './images/scenes/stall_chop.webp',
      dairy: './images/scenes/stall_dairy.webp',
      mystery: './images/scenes/stall_mystery.webp',
      island: './images/scenes/stall_island.webp',
    },
  };

  const TOWN_IMG_W = 1280;
  const TOWN_IMG_H = 720;

  // Exact building & street anchors mapped pixel-for-pixel onto images/scenes/town_map.webp
  const SHOP_MAP_META = {
    fruit:     { poi: [33, 18], hit: [33, 25], char: [35, 42], accent: '#38bdf8', bannerBg: 'rgba(7, 89, 133, 0.94)',  icon: '🍉', short: 'Sạp Hoa Quả',   title: 'SẠP HOA QUẢ MIỀN TÂY' },
    vegetable: { poi: [14, 43], hit: [15, 53], char: [19, 55], accent: '#34d399', bannerBg: 'rgba(20, 83, 45, 0.94)',  icon: '🥗', short: 'Rau Đà Lạt',    title: 'SẠP RAU CỦ ĐÀ LẠT' },
    chop:      { poi: [28, 68], hit: [27, 73], char: [40, 70], accent: '#f87171', bannerBg: 'rgba(127, 29, 29, 0.94)', icon: '🥩', short: 'Sạp Thịt Tươi', title: 'SẠP THỊT TƯƠI' },
    island:    { poi: [50, 24], hit: [50, 48], char: [49, 64], accent: '#2dd4bf', bannerBg: 'rgba(17, 94, 89, 0.94)',  icon: '🏛️', short: 'Chợ Bến Thành', title: 'SẢNH CHỢ BẾN THÀNH' },
    carbs:     { poi: [72, 19], hit: [72, 29], char: [64, 42], accent: '#fbbf24', bannerBg: 'rgba(146, 64, 14, 0.94)', icon: '🌾', short: 'Gạo & Bánh Phở',title: 'TIỆM GẠO & BÁNH PHỞ' },
    dairy:     { poi: [87, 35], hit: [87, 46], char: [78, 52], accent: '#2dd4bf', bannerBg: 'rgba(15, 118, 110, 0.94)',icon: '🦐', short: 'Vựa Hải Sản',   title: 'VỰA HẢI SẢN VŨNG TÀU' },
    mystery:   { poi: [77, 66], hit: [77, 77], char: [65, 76], accent: '#c084fc', bannerBg: 'rgba(88, 28, 135, 0.94)', icon: '🌿', short: 'Tiệm Gia Vị',   title: 'TIỆM GIA VỊ PHỐ CỔ' },
  };

  const CHEF_CLUSTER_OFFSETS = [
    [0, 0], [8.2, 4.4], [-8.2, 4.4], [5.8, -4.8], [-5.8, -4.8], [10.4, 0.8], [-10.4, 0.8], [0, 7.6],
  ];

  const SHOP_ORDER = ['fruit', 'vegetable', 'chop', 'island', 'carbs', 'dairy', 'mystery'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  const KNOWN_CHEF_IDS = ['lola', 'angus', 'chen', 'lucrezia', 'hai', 'sau', 'tam', 'muoi'];

  // Ben Thanh Clock Tower roundabout ring waypoints (clockwise) so walking chefs follow real streets!
  const ROUNDABOUT_RING = [
    [36, 39], // 0 NW (outside Fruit)
    [50, 32], // 1 N  (north road)
    [64, 39], // 2 NE (outside Carbs)
    [68, 53], // 3 E  (east road to Seafood)
    [64, 68], // 4 SE (southeast road to Spice)
    [50, 74], // 5 S  (front of Ben Thanh)
    [36, 68], // 6 SW (southwest road to Butcher)
    [31, 53], // 7 W  (west road to Vegetable)
  ];

  // Clock Tower central obstacle ellipse (in % map space)
  const TOWER_CX = 50, TOWER_CY = 50, TOWER_RX = 11.5, TOWER_RY = 15.5;

  function isInsideTower(x, y) {
    const dx = (x - TOWER_CX) / TOWER_RX;
    const dy = (y - TOWER_CY) / TOWER_RY;
    return (dx * dx + dy * dy) < 1;
  }

  function pushOutOfTower(x, y) {
    let cx = clamp(x, 8, 92);
    let cy = clamp(y, 24, 86);
    if (isInsideTower(cx, cy)) {
      const dx = (cx - TOWER_CX) / TOWER_RX;
      const dy = (cy - TOWER_CY) / TOWER_RY;
      const len = Math.hypot(dx, dy) || 0.001;
      cx = clamp(TOWER_CX + (dx / len) * (TOWER_RX + 1.4), 8, 92);
      cy = clamp(TOWER_CY + (dy / len) * (TOWER_RY + 1.4), 24, 86);
    }
    return [cx, cy];
  }

  function segmentHitsTower(x1, y1, x2, y2) {
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      if (isInsideTower(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return true;
    }
    return false;
  }

  function nearestRingIdx(x, y) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < ROUNDABOUT_RING.length; i++) {
      const d = Math.hypot(ROUNDABOUT_RING[i][0] - x, ROUNDABOUT_RING[i][1] - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function computeStreetPath(x1, y1, x2, y2) {
    const [tx, ty] = pushOutOfTower(x2, y2);
    if (!segmentHitsTower(x1, y1, tx, ty)) {
      return [[tx, ty]];
    }
    const iStart = nearestRingIdx(x1, y1);
    const iEnd = nearestRingIdx(tx, ty);
    const n = ROUNDABOUT_RING.length;
    const cwSteps = (iEnd - iStart + n) % n;
    const ccwSteps = (iStart - iEnd + n) % n;
    const dir = cwSteps <= ccwSteps ? 1 : -1;
    const steps = Math.min(cwSteps, ccwSteps);
    const pts = [];
    for (let s = 0; s <= steps; s++) {
      const node = ROUNDABOUT_RING[(iStart + dir * s + n * 2) % n];
      pts.push([node[0], node[1]]);
    }
    pts.push([tx, ty]);
    return pts;
  }

  function chefSpriteSrc(chef) {
    const raw = (chef && (chef.powerChefId || chef.portraitId || chef.id)) || 'lola';
    const id = KNOWN_CHEF_IDS.includes(raw) ? raw : 'lola';
    return `./images/sprites/chef_${id}.webp`;
  }

  function preloadScenesOnce() {
    if (sceneState.preloaded || !HAS_DOM) return;
    sceneState.preloaded = true;
    // Immediately warm all 8 full-body chibi sprites + portraits so actors paint on first frame
    KNOWN_CHEF_IDS.forEach((cid) => {
      try { const s = new Image(); s.src = `./images/sprites/chef_${cid}.webp`; } catch (_) {}
      try { const p = new Image(); p.src = `./images/chefs/${cid}.webp`; } catch (_) {}
    });
    const urls = [SCENE_ASSETS.town, SCENE_ASSETS.kitchen, ...Object.values(SCENE_ASSETS.stalls)];
    urls.forEach((src, i) => {
      setTimeout(() => {
        try { const img = new Image(); img.decoding = 'async'; img.src = src; } catch (_) {}
      }, i * 80);
    });
    // Warm all 28 lightweight (~10 KB) 2.5D painterly ingredient & hub sprites so Phase 2 stalls paint with 0ms pop-in
    const ingUrls = Array.from(new Set([...Object.values(ING_ART_MAP), ...Object.values(PROP_ART)]));
    ingUrls.forEach((src) => {
      try { const img = new Image(); img.decoding = 'async'; img.src = src; } catch (_) {}
    });
  }

  function getPanBounds() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const scale = Math.max(vw / TOWN_IMG_W, vh / TOWN_IMG_H);
    const drawW = TOWN_IMG_W * scale;
    const drawH = TOWN_IMG_H * scale;
    const maxPanX = Math.max(0, (drawW - vw) / 2);
    return { vw, vh, scale, drawW, drawH, maxPanX, isPortrait: vh > vw };
  }

  function syncTownCoverLayout() {
    if (!sceneState.townBgEl || !sceneState.townPinsEl) return;
    const b = getPanBounds();
    if (!b.isPortrait) {
      sceneState.portraitPanX = 0;
    } else {
      sceneState.portraitPanX = clamp(sceneState.portraitPanX, -b.maxPanX, b.maxPanX);
    }
    const panY = (!b.isPortrait && b.vw / b.vh > 1.85) ? b.drawH * 0.035 : 0;
    const leftPx = (b.vw - b.drawW) / 2 + sceneState.portraitPanX;
    const topPx = (b.vh - b.drawH) / 2 + panY;

    const applyRect = (el) => {
      el.style.width = b.drawW + 'px';
      el.style.height = b.drawH + 'px';
      el.style.left = leftPx + 'px';
      el.style.top = topPx + 'px';
    };
    applyRect(sceneState.townBgEl);
    applyRect(sceneState.townPinsEl);
  }

  function panTownToShop(shopKey) {
    const meta = SHOP_MAP_META[shopKey];
    if (!meta) return;
    const b = getPanBounds();
    if (!b.isPortrait || b.maxPanX <= 1) return;
    // Target X of shop in drawn pixels -> center it in viewport
    const shopPx = (meta.hit[0] / 100) * b.drawW;
    const desiredPan = (b.drawW / 2) - shopPx;
    sceneState.portraitPanX = clamp(desiredPan, -b.maxPanX, b.maxPanX);
    syncTownCoverLayout();
  }

  function bindTownDrag(el) {
    if (!el || el.dataset.dragBound) return;
    el.dataset.dragBound = '1';
    el.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest('button, .v25-shop-poi, .v25-actor, .v25-mobile-compass')) return;
      sceneState.dragMoved = false;
      const b = getPanBounds();
      if (!b.isPortrait || b.maxPanX <= 4) return;
      sceneState.dragActive = true;
      sceneState.dragStartX = e.clientX;
      sceneState.dragStartPan = sceneState.portraitPanX;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    });
    el.addEventListener('pointermove', (e) => {
      if (!sceneState.dragActive) return;
      const dx = e.clientX - sceneState.dragStartX;
      if (Math.abs(dx) > 4) sceneState.dragMoved = true;
      const b = getPanBounds();
      sceneState.portraitPanX = clamp(sceneState.dragStartPan + dx, -b.maxPanX, b.maxPanX);
      syncTownCoverLayout();
    });
    const endDrag = () => { sceneState.dragActive = false; };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    // Click/tap directly on the cobblestone street to walk your chef there like a live 2.5D RPG!
    el.addEventListener('click', (e) => {
      if (sceneState.dragMoved) { sceneState.dragMoved = false; return; }
      if (sceneState.goCountdownActive) return;
      if (e.target && e.target.closest('button, .v25-shop-poi, .v25-actor, .v25-mobile-compass')) return;
      const ctx = sceneState.interactiveCtx;
      if (ctx && typeof ctx.isPhase1CountdownActive === 'function' && ctx.isPhase1CountdownActive()) return;
      const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
      if (!gs || !gs.player || (gs.phase || 1) !== 1 || !sceneState.townPinsEl) return;
      const rect = sceneState.townPinsEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const pctX = ((e.clientX - rect.left) / rect.width) * 100;
      const pctY = ((e.clientY - rect.top) / rect.height) * 100;
      const [wx, wy] = pushOutOfTower(pctX, pctY);
      spawnTapRipple(wx, wy);
      walkPlayerToPoint(wx, wy, true);
    });
  }

  function isDomOverlayVisible(el) {
    if (!el || !HAS_DOM) return false;
    if (el.classList.contains('hidden')) return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    } catch (_) {}
    return true;
  }

  function isUiBlockedForControls() {
    if (!HAS_DOM) return true;
    if (sceneState.goCountdownActive) return true;
    if (sceneState.interactiveCtx && typeof sceneState.interactiveCtx.isPhase1CountdownActive === 'function' && sceneState.interactiveCtx.isPhase1CountdownActive()) return true;
    if (document.body.classList.contains('rr-start-open')) return true;
    if (document.querySelector('dialog[open]')) return true;
    if (document.getElementById('hud-main-deck')?.dataset.tab === 'mat') return true;
    for (const id of ['modal-barter', 'modal-action-cards', 'modal-snatch', 'modal-upgrades', 'modal-dumpster', 'modal-rival-kitchens', 'modal-level-up', 'modal-victory', 'hpvn-lobby', 'hpvn-log-modal']) {
      if (isDomOverlayVisible(document.getElementById(id))) return true;
    }
    return false;
  }

  function bindKeyboardControlsOnce() {
    if (sceneState.kbBound || !HAS_DOM) return;
    sceneState.kbBound = true;
    const DIR_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isUiBlockedForControls()) return;
      if (!sceneState.stageRoot) return;
      const sc = sceneState.stageRoot.dataset.scene;
      const ctx = sceneState.interactiveCtx;
      const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
      if (!gs) return;

      if (DIR_KEYS.has(e.code)) {
        e.preventDefault();
        sceneState.keysDown.add(e.code);
        ensureActorLoopRunning();
      } else if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') {
        if (sc === 'town' && (gs.phase || 1) === 1) {
          if (e.code === 'Enter' || e.code === 'Space') {
            const bell = document.getElementById('btn-tabletop-bell');
            const ae = document.activeElement;
            const inHudAction = ae && ae.closest && ae.closest('#v25-bottom-hotbar, #v25-util-wrap, #hud-top-chrome, #coachmark-banner');
            if (bell && !bell.disabled && !inHudAction) {
              e.preventDefault();
              bell.click();
            }
          }
        } else if (sc === 'stall' && gs.phase === 2 && (e.code === 'Space' || e.code === 'KeyE')) {
          e.preventDefault();
          triggerStallProximityAction();
        } else if (sc === 'kitchen' && gs.phase === 3 && (e.code === 'Space' || e.code === 'KeyE')) {
          e.preventDefault();
          triggerKitchenProximityAction();
        }
      }
    });
    window.addEventListener('keyup', (e) => { sceneState.keysDown.delete(e.code); });
    window.addEventListener('blur', () => { sceneState.keysDown.clear(); sceneState.joyActive = false; sceneState.joyVx = 0; sceneState.joyVy = 0; });
  }

  function bindTouchJoystick(root) {
    if (!root || root.dataset.joyBound) return;
    root.dataset.joyBound = '1';
    const maxR = 38;
    const hideJoy = () => {
      sceneState.joyActive = false;
      sceneState.joyPointerId = null;
      sceneState.joyVx = 0;
      sceneState.joyVy = 0;
      if (sceneState.joystickEl) sceneState.joystickEl.classList.remove('is-active');
      if (sceneState.joystickKnobEl) sceneState.joystickKnobEl.style.transform = 'translate(-50%, -50%)';
    };
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      if (sceneState.goCountdownActive || isUiBlockedForControls()) return;
      const sc = root.dataset.scene;
      // In Mobile Portrait Town preserve horizontal drag-to-pan; in Mobile Portrait or Ultra-Short Landscape Stall/Kitchen floor actors are hidden!
      if (sc === 'town' && getPanBounds().isPortrait) return;
      if ((sc === 'stall' || sc === 'kitchen') && window.matchMedia && (window.matchMedia('(max-width: 560px)').matches || window.matchMedia('(max-height: 460px) and (min-width: 600px)').matches)) return;
      if (e.target && e.target.closest('button, input, label, .v25-platter-slot, .v25-hub-station, .v25-prep-card, .v25-wok-station, .v25-serve-pass, .v25-shop-poi, .v25-mobile-compass')) return;
      sceneState.joyActive = true;
      sceneState.joyPointerId = e.pointerId;
      sceneState.joyOriginX = e.clientX;
      sceneState.joyOriginY = e.clientY;
      sceneState.joyVx = 0;
      sceneState.joyVy = 0;
      if (sceneState.joystickEl) {
        sceneState.joystickEl.style.left = e.clientX + 'px';
        sceneState.joystickEl.style.top = e.clientY + 'px';
        sceneState.joystickEl.classList.add('is-active');
      }
      ensureActorLoopRunning();
    });
    window.addEventListener('pointermove', (e) => {
      if (!sceneState.joyActive || e.pointerId !== sceneState.joyPointerId) return;
      const dx = e.clientX - sceneState.joyOriginX;
      const dy = e.clientY - sceneState.joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, maxR);
      const nx = dist > 6 ? (dx / dist) : 0;
      const ny = dist > 6 ? (dy / dist) : 0;
      const power = dist > 6 ? clamped / maxR : 0;
      sceneState.joyVx = nx * power;
      sceneState.joyVy = ny * power;
      if (sceneState.joystickKnobEl) {
        sceneState.joystickKnobEl.style.transform = `translate(calc(-50% + ${(nx * clamped).toFixed(1)}px), calc(-50% + ${(ny * clamped).toFixed(1)}px))`;
      }
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerId === sceneState.joyPointerId) hideJoy(); });
    window.addEventListener('pointercancel', (e) => { if (e.pointerId === sceneState.joyPointerId) hideJoy(); });
  }

  function ensureStageMounted() {
    if (!HAS_DOM) return null;
    const host = document.getElementById('webgl-canvas');
    if (!host) return null;
    if (sceneState.stageRoot && sceneState.stageRoot.parentElement === host) {
      return sceneState.stageRoot;
    }
    host.innerHTML = '';
    const root = document.createElement('div');
    root.id = 'v25-stage-root';
    root.className = 'v25-stage-root';
    root.dataset.scene = 'town';
    root.innerHTML = `
      <section class="v25-scene v25-scene-town" id="v25-scene-town" aria-label="Khu phố Chợ Việt 2.5D">
        <img class="v25-world-bg" id="v25-town-bg" src="${SCENE_ASSETS.town}" alt="Khu phố Chợ Bến Thành" decoding="async" />
        <div class="v25-world-vignette"></div>
        <div class="v25-map-pins" id="v25-map-pins">
          <svg class="v25-map-svg" id="v25-map-svg" viewBox="0 0 1280 720" preserveAspectRatio="none" aria-hidden="true"></svg>
          <div class="v25-map-entities" id="v25-map-entities"></div>
          <div class="v25-dust-layer" id="v25-dust-layer" aria-hidden="true"></div>
          <div class="v25-char-layer" id="v25-char-layer" aria-label="Các đầu bếp trên phố chợ"></div>
        </div>
        <div class="v25-mobile-compass" id="v25-mobile-compass" aria-label="Chọn nhanh 7 khu chợ"></div>
      </section>
      <section class="v25-scene v25-scene-stall" id="v25-scene-stall" aria-label="Quầy sạp chợ 2.5D">
        <img class="v25-stall-bg" id="v25-stall-bg" src="${SCENE_ASSETS.stalls.chop}" alt="Quầy sạp chợ Việt Nam" decoding="async" />
        <div class="v25-world-vignette v25-stall-vignette"></div>
        <div class="v25-stall-stage" id="v25-stall-stage"></div>
        <div class="v25-floor-actors" id="v25-stall-actors" aria-label="Đầu bếp hoạt động tại sạp"></div>
      </section>
      <section class="v25-scene v25-scene-kitchen" id="v25-scene-kitchen" aria-label="Bếp Lửa Đông Dương 2.5D">
        <img class="v25-stall-bg" id="v25-kitchen-bg" src="${SCENE_ASSETS.kitchen}" alt="Bếp Lửa Đông Dương" decoding="async" />
        <div class="v25-world-vignette v25-kitchen-vignette"></div>
        <div class="v25-kitchen-stage" id="v25-kitchen-stage"></div>
        <div class="v25-floor-actors" id="v25-kitchen-actors" aria-label="Đầu bếp nấu ăn trực tiếp"></div>
      </section>
      <div class="v25-joystick" id="v25-joystick" aria-hidden="true">
        <div class="v25-joystick-knob" id="v25-joystick-knob"></div>
      </div>
    `;
    host.appendChild(root);

    // Mount #v25-go-countdown directly on document.body (top-level stacking context above #tt-bell-zone z-index: 30!)
    let goEl = document.getElementById('v25-go-countdown');
    if (!goEl) {
      goEl = document.createElement('div');
      goEl.className = 'v25-go-countdown';
      goEl.id = 'v25-go-countdown';
      goEl.setAttribute('aria-live', 'assertive');
      goEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(goEl);
    }

    sceneState.stageRoot = root;
    sceneState.townSceneEl = root.querySelector('#v25-scene-town');
    sceneState.townBgEl = root.querySelector('#v25-town-bg');
    sceneState.townPinsEl = root.querySelector('#v25-map-pins');
    sceneState.townSvgEl = root.querySelector('#v25-map-svg');
    sceneState.charLayerEl = root.querySelector('#v25-char-layer');
    sceneState.dustLayerEl = root.querySelector('#v25-dust-layer');
    sceneState.stallSceneEl = root.querySelector('#v25-scene-stall');
    sceneState.stallBgEl = root.querySelector('#v25-stall-bg');
    sceneState.stallStageEl = root.querySelector('#v25-stall-stage');
    sceneState.stallActorsEl = root.querySelector('#v25-stall-actors');
    sceneState.kitchenSceneEl = root.querySelector('#v25-scene-kitchen');
    sceneState.kitchenStageEl = root.querySelector('#v25-kitchen-stage');
    sceneState.kitchenActorsEl = root.querySelector('#v25-kitchen-actors');
    sceneState.joystickEl = root.querySelector('#v25-joystick');
    sceneState.joystickKnobEl = root.querySelector('#v25-joystick-knob');
    sceneState.goOverlayEl = goEl;
    sceneState.compassEl = root.querySelector('#v25-mobile-compass');

    bindTownDrag(sceneState.townSceneEl);
    bindKeyboardControlsOnce();
    bindTouchJoystick(root);
    if (!sceneState.captureFlushBound) {
      sceneState.captureFlushBound = true;
      // Capture-phase guard ensures sizzling/ready/serving woks flush even before hpvn.js online listeners run!
      document.addEventListener('click', (e) => {
        if (sceneState.stageRoot?.dataset?.scene !== 'kitchen') return;
        const t = e.target && e.target.closest ? e.target.closest('#btn-next-day, #btn-tabletop-bell') : null;
        if (t && !t.disabled && hasActiveWoks()) {
          flushReadyWoks();
        }
      }, true);
    }
    window.addEventListener('resize', syncTownCoverLayout);
    preloadScenesOnce();
    syncTownCoverLayout();
    return root;
  }

  // ---- LIVING 2.5D FULL-BODY CHARACTER ENGINE (PATHFINDING + WALK PHYSICS + WASD) ----
  function spawnDustPuff(x, y) {
    if (!sceneState.dustLayerEl || prefersReducedMotion()) return;
    if (sceneState.dustLayerEl.childElementCount > 24) return;
    const d = document.createElement('span');
    d.className = 'v25-dust-puff';
    d.style.left = (x + (Math.random() - 0.5) * 1.4).toFixed(2) + '%';
    d.style.top = (y + (Math.random() - 0.5) * 0.8).toFixed(2) + '%';
    sceneState.dustLayerEl.appendChild(d);
    setTimeout(() => d.remove(), 420);
  }

  function spawnTapRipple(x, y) {
    if (!sceneState.dustLayerEl) return;
    const r = document.createElement('span');
    r.className = 'v25-tap-ripple';
    r.style.left = x.toFixed(2) + '%';
    r.style.top = y.toFixed(2) + '%';
    sceneState.dustLayerEl.appendChild(r);
    setTimeout(() => r.remove(), 620);
  }

  function findNearestShop(x, y, maxDist) {
    let bestKey = null, bestD = maxDist;
    for (const key of SHOP_ORDER) {
      const m = SHOP_MAP_META[key];
      const d = Math.min(
        Math.hypot(m.char[0] - x, m.char[1] - y),
        Math.hypot(m.hit[0] - x, m.hit[1] - y)
      );
      if (d < bestD) { bestD = d; bestKey = key; }
    }
    return bestKey;
  }

  function getActorTargetPos(locKey, clusterIdx) {
    const base = (SHOP_MAP_META[locKey] || SHOP_MAP_META.island).char;
    const off = CHEF_CLUSTER_OFFSETS[clusterIdx % CHEF_CLUSTER_OFFSETS.length];
    return pushOutOfTower(base[0] + off[0], base[1] + off[1]);
  }

  function ensureActorDom(chef, isMe, initX, initY) {
    const id = String(chef.id);
    let actor = sceneState.actors.get(id);
    const col = chef.colorHex || '#f59e0b';
    const label = isMe ? `${chef.short || chef.name} (Bạn)` : (chef.short || chef.name);
    const sprUrl = chefSpriteSrc(chef);
    const fallbackUrl = chefPortraitSrc(chef);

    if (!actor && sceneState.charLayerEl) {
      const el = document.createElement('div');
      el.className = `v25-actor v25-chef-pin ${isMe ? 'is-me' : 'is-rival'}`;
      el.setAttribute('data-chef-id', id);
      el.style.setProperty('--c-col', col);
      el.innerHTML = `
        <div class="v25-actor-speech" style="display:none;"></div>
        <div class="v25-actor-body">
          ${isMe ? '<div class="v25-actor-ring"></div>' : ''}
          <div class="v25-actor-shadow"></div>
          <div class="v25-actor-flip">
            <div class="v25-actor-bob">
              <img class="v25-actor-sprite" src="${sprUrl}" alt="${esc(chef.name)}" decoding="sync"
                onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fallbackUrl}';this.classList.add('is-fallback-port');}"/>
            </div>
          </div>
        </div>
        <div class="v25-actor-name">${esc(label)}</div>
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!actor || actor.isMe) return;
        const ctx = sceneState.interactiveCtx;
        if (ctx && typeof ctx.onInspectRival === 'function') ctx.onInspectRival(id);
      });
      sceneState.charLayerEl.appendChild(el);
      actor = {
        id,
        chef,
        isMe,
        x: initX,
        y: initY,
        homeX: initX,
        homeY: initY,
        waypoints: [],
        facing: initX > 50 ? -1 : 1,
        walkPhase: Math.random() * Math.PI * 2,
        moving: false,
        speed: 28,
        idleSeed: Math.random() * 10,
        nextStrollAt: performance.now() + 2800 + Math.random() * 4500,
        hopPulse: 0,
        dustCooldown: 0,
        lastLoc: chef.currentLocation || 'island',
        autoSelectShop: null,
        onArrive: null,
        el,
        flipEl: el.querySelector('.v25-actor-flip'),
        bobEl: el.querySelector('.v25-actor-bob'),
        shadowEl: el.querySelector('.v25-actor-shadow'),
        speechEl: el.querySelector('.v25-actor-speech'),
        nameEl: el.querySelector('.v25-actor-name'),
        spriteEl: el.querySelector('.v25-actor-sprite'),
      };
      sceneState.actors.set(id, actor);
      applyActorDom(actor, performance.now());
    } else if (actor) {
      actor.chef = chef;
      actor.isMe = isMe;
      actor.el.classList.toggle('is-me', isMe);
      actor.el.classList.toggle('is-rival', !isMe);
      actor.el.style.setProperty('--c-col', col);
      if (actor.nameEl && actor.nameEl.textContent !== label) actor.nameEl.textContent = label;
      if (actor.spriteEl && actor.spriteEl.getAttribute('src') !== sprUrl) {
        actor.spriteEl.removeAttribute('data-fb');
        actor.spriteEl.classList.remove('is-fallback-port');
        actor.spriteEl.setAttribute('src', sprUrl);
      }
      if (isMe && !actor.el.querySelector('.v25-actor-ring')) {
        const ring = document.createElement('div');
        ring.className = 'v25-actor-ring';
        actor.el.querySelector('.v25-actor-body')?.prepend(ring);
      } else if (!isMe) {
        actor.el.querySelector('.v25-actor-ring')?.remove();
      }
    }
    return actor;
  }

  function setActorSpeech(actor, text) {
    if (!actor || !actor.speechEl) return;
    if (text) {
      actor.speechEl.textContent = text;
      actor.speechEl.style.display = '';
    } else {
      actor.speechEl.style.display = 'none';
    }
  }

  function applyActorDom(actor, nowMs) {
    if (!actor || !actor.el) return;
    actor.el.style.left = actor.x.toFixed(2) + '%';
    actor.el.style.top = actor.y.toFixed(2) + '%';
    actor.el.style.zIndex = String(100 + Math.round(actor.y * 10) + (actor.isMe ? 8 : 0));
    actor.el.classList.toggle('is-walking', actor.moving);

    if (actor.flipEl) {
      actor.flipEl.style.transform = actor.facing < 0 ? 'scaleX(-1)' : 'scaleX(1)';
    }
    if (actor.bobEl) {
      let ty = 0, rot = 0, sx = 1, sy = 1;
      if (actor.moving && !prefersReducedMotion()) {
        const s = Math.sin(actor.walkPhase);
        const hop = Math.abs(s);
        ty = -hop * 8.5;
        rot = s * 6.5;
        sx = hop < 0.22 ? 1.07 : 0.965;
        sy = hop < 0.22 ? 0.93 : 1.04;
      } else {
        const t = nowMs * 0.0026 + actor.idleSeed;
        const br = prefersReducedMotion() ? 0 : Math.sin(t);
        sy = 1 + br * 0.03;
        sx = 1 - br * 0.018;
        if (actor.hopPulse > 0.01 && !prefersReducedMotion()) {
          ty = -Math.sin(actor.hopPulse * Math.PI) * 11;
          sx = 1 + (1 - actor.hopPulse) * 0.04;
        }
      }
      actor.bobEl.style.transform = `translate3d(0,${ty.toFixed(1)}px,0) rotate(${rot.toFixed(1)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      if (actor.shadowEl) {
        const shScale = clamp(1 + ty * 0.026, 0.68, 1.08);
        actor.shadowEl.style.transform = `translateX(-50%) scale(${shScale.toFixed(2)})`;
        actor.shadowEl.style.opacity = clamp(0.62 + ty * 0.025, 0.32, 0.68).toFixed(2);
      }
    }
  }

  function walkActorToShop(chefId, shopKey, opts = {}) {
    const actor = sceneState.actors.get(String(chefId));
    if (!actor || !SHOP_MAP_META[shopKey]) return;
    let cIdx = typeof opts.clusterIdx === 'number' ? opts.clusterIdx : 0;
    let [tx, ty] = getActorTargetPos(shopKey, cIdx);
    // Avoid landing directly on top of another chef standing at or heading to this stall
    if (typeof opts.clusterIdx !== 'number') {
      const occupied = (px, py) => {
        for (const [oid, other] of sceneState.actors.entries()) {
          if (oid === String(chefId)) continue;
          if (Math.hypot(other.x - px, other.y - py) < 7.2) return true;
          if (typeof other.homeX === 'number' && Math.hypot(other.homeX - px, other.homeY - py) < 7.2) return true;
        }
        return false;
      };
      for (let attempt = 0; attempt < CHEF_CLUSTER_OFFSETS.length; attempt++) {
        const cand = getActorTargetPos(shopKey, attempt);
        if (!occupied(cand[0], cand[1])) { tx = cand[0]; ty = cand[1]; break; }
      }
    }
    actor.homeX = tx;
    actor.homeY = ty;
    actor.speed = opts.speed || 30;
    actor.autoSelectShop = null;
    actor.onArrive = typeof opts.onArrive === 'function' ? opts.onArrive : null;
    if (prefersReducedMotion() || opts.instant) {
      actor.x = tx;
      actor.y = ty;
      actor.waypoints = [];
      actor.moving = false;
      actor.hopPulse = 0.8;
      applyActorDom(actor, performance.now());
      const cb = actor.onArrive;
      actor.onArrive = null;
      if (typeof cb === 'function') cb(actor.id);
    } else {
      actor.waypoints = computeStreetPath(actor.x, actor.y, tx, ty);
      actor.moving = actor.waypoints.length > 0;
      if (!actor.moving && typeof actor.onArrive === 'function') {
        const cb = actor.onArrive;
        actor.onArrive = null;
        cb(actor.id);
      } else {
        ensureActorLoopRunning();
      }
    }
  }

  function walkPlayerToPoint(wx, wy, autoSelectNearby = true) {
    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
    if (!gs || !gs.player) return;
    const actor = sceneState.actors.get(String(gs.player.id));
    if (!actor) return;
    actor.speed = 32;
    actor.homeX = wx;
    actor.homeY = wy;
    actor.autoSelectShop = autoSelectNearby ? findNearestShop(wx, wy, 13.5) : null;
    actor.waypoints = computeStreetPath(actor.x, actor.y, wx, wy);
    actor.moving = actor.waypoints.length > 0;
    if (actor.autoSelectShop && typeof ctx.onSelectMarket === 'function') {
      ctx.onSelectMarket(actor.autoSelectShop);
      audioAPI.play('dial');
    } else {
      audioAPI.play('hop');
    }
    ensureActorLoopRunning();
  }

  function resetTouchJoystickState() {
    sceneState.joyActive = false;
    sceneState.joyPointerId = null;
    sceneState.joyVx = 0;
    sceneState.joyVy = 0;
    if (sceneState.joystickEl) sceneState.joystickEl.classList.remove('is-active');
    if (sceneState.joystickKnobEl) sceneState.joystickKnobEl.style.transform = 'translate(-50%, -50%)';
  }

  function cancelPhase1GoCountdown() {
    (sceneState.goCountdownTimers || []).forEach(id => clearTimeout(id));
    sceneState.goCountdownTimers = [];
    const wasActive = sceneState.goCountdownActive;
    sceneState.goCountdownActive = false;
    resetTouchJoystickState();
    if (sceneState.goOverlayEl) {
      sceneState.goOverlayEl.className = 'v25-go-countdown';
      sceneState.goOverlayEl.innerHTML = '';
      sceneState.goOverlayEl.setAttribute('aria-hidden', 'true');
    }
    if (wasActive && HAS_DOM && typeof window.syncTabletopBellUI === 'function') {
      window.syncTabletopBellUI();
    }
  }

  function isGoCountdownActive() {
    return !!sceneState.goCountdownActive;
  }

  function playPhase1GoCountdown(dayNum, onGo, opts = {}) {
    ensureStageMounted();
    cancelPhase1GoCountdown();
    const fast = !!(opts.instant || prefersReducedMotion() || (HAS_DOM && new URLSearchParams(window.location.search).has('botmode')));
    if (fast || !sceneState.goOverlayEl) {
      if (typeof onGo === 'function') onGo();
      return;
    }

    const ov = sceneState.goOverlayEl;
    const d = Math.max(1, Number(dayNum) || 1);
    sceneState.goCountdownActive = true;
    sceneState.keysDown.clear();
    resetTouchJoystickState();
    ov.setAttribute('aria-hidden', 'false');
    if (HAS_DOM && typeof window.syncTabletopBellUI === 'function') window.syncTabletopBellUI();

    const renderStep = (numText, subText, stepCls) => {
      ov.className = `v25-go-countdown is-active ${stepCls}`;
      ov.innerHTML = `
        <div class="v25-go-day-pill">☀️ NGÀY ${d} • CHUẨN BỊ ĐI CHỢ!</div>
        <div class="v25-go-burst">
          <div class="v25-go-ring"></div>
          <div class="v25-go-num">${esc(numText)}</div>
        </div>
        <div class="v25-go-sub">${esc(subText)}</div>
      `;
    };

    const stepMs = Math.max(250, Number(opts.stepMs) || 640);
    renderStep('3', 'Sẵn sàng chọn chợ...', 'is-s3');
    audioAPI.tickCountdown(3);

    const t1 = setTimeout(() => {
      renderStep('2', 'Chuẩn bị lao ra phố...', 'is-s2');
      audioAPI.tickCountdown(2);
    }, stepMs);

    const t2 = setTimeout(() => {
      renderStep('1', 'Sắp xuất phát!!', 'is-s1');
      audioAPI.tickCountdown(1);
    }, stepMs * 2);

    const t3 = setTimeout(() => {
      sceneState.goCountdownActive = false;
      renderStep('GO!', '🛵 TẤT CẢ CÙNG CHẠY VÀO CHỢ!', 'is-go');
      audioAPI.play('bell');
      if (HAS_DOM && typeof window.syncTabletopBellUI === 'function') window.syncTabletopBellUI();
      if (typeof onGo === 'function') onGo();
    }, stepMs * 3);

    const t4 = setTimeout(() => {
      ov.className = 'v25-go-countdown';
      ov.innerHTML = '';
      ov.setAttribute('aria-hidden', 'true');
      sceneState.goCountdownTimers = [];
    }, stepMs * 3 + 740);

    sceneState.goCountdownTimers = [t1, t2, t3, t4];
  }

  function launchPhase1GoRush(chefsList, onChefArrive) {
    if (!Array.isArray(chefsList) || !chefsList.length) return;
    const counts = {};
    const fast = prefersReducedMotion() || (HAS_DOM && new URLSearchParams(window.location.search).has('botmode'));
    chefsList.forEach((c, orderIdx) => {
      if (!c) return;
      const dest = (c.selectedDestination && SHOP_MAP_META[c.selectedDestination]) ? c.selectedDestination : (c.currentLocation || 'island');
      if (!SHOP_MAP_META[dest]) return;
      const idx = counts[dest] || 0;
      counts[dest] = idx + 1;
      const actor = sceneState.actors.get(String(c.id));
      if (actor) {
        const rushVerbs = ['Vào', 'Săn', 'Chạy', 'Ghé'];
        const verb = rushVerbs[orderIdx % rushVerbs.length];
        setActorSpeech(actor, `${SHOP_MAP_META[dest].icon} ${verb} ${SHOP_MAP_META[dest].short}!`);
      }
      const speed = 34 + (orderIdx % 3) * 4;
      walkActorToShop(c.id, dest, {
        clusterIdx: idx,
        speed,
        instant: fast,
        onArrive: (cid) => {
          if (typeof onChefArrive === 'function') onChefArrive(cid);
        },
      });
    });
  }

  function walkChefsToMarkets(chefsList) {
    if (!Array.isArray(chefsList) || !chefsList.length) return;
    const counts = {};
    const fast = prefersReducedMotion() || new URLSearchParams(window.location.search).has('botmode');
    chefsList.forEach(c => {
      if (!c) return;
      const dest = (c.selectedDestination && SHOP_MAP_META[c.selectedDestination]) ? c.selectedDestination : 'island';
      const idx = counts[dest] || 0;
      counts[dest] = idx + 1;
      const actor = sceneState.actors.get(String(c.id));
      if (actor) {
        actor.lastLoc = dest;
        setActorSpeech(actor, `${SHOP_MAP_META[dest].icon} Tới liền!`);
      }
      walkActorToShop(c.id, dest, { clusterIdx: idx, speed: 46, instant: fast });
    });
  }

  function updateTownGpsSvg(gs) {
    if (!sceneState.townSvgEl || !gs || !gs.player) return;
    const p = gs.player;
    const phase = gs.phase || 1;
    const selKey = p.selectedDestination || 'fruit';
    const actor = sceneState.actors.get(String(p.id));
    const px = actor ? actor.x : (SHOP_MAP_META[p.currentLocation] || SHOP_MAP_META.island).char[0];
    const py = actor ? actor.y : (SHOP_MAP_META[p.currentLocation] || SHOP_MAP_META.island).char[1];
    const sig = `${phase}|${selKey}|${px.toFixed(0)},${py.toFixed(0)}`;
    if (sig === sceneState.gpsCacheSig) return;
    sceneState.gpsCacheSig = sig;

    let svgHtml = `
      <defs>
        <radialGradient id="v25WpGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fde047" stop-opacity="0.60"/>
          <stop offset="70%" stop-color="#f59e0b" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
        </radialGradient>
      </defs>`;
    if (phase === 1 && SHOP_MAP_META[selKey]) {
      const dst = SHOP_MAP_META[selKey];
      const dx = (dst.hit[0] / 100) * TOWN_IMG_W;
      const dy = (dst.hit[1] / 100) * TOWN_IMG_H;
      svgHtml += `
        <ellipse cx="${dx}" cy="${dy}" rx="124" ry="60" fill="url(#v25WpGlow)"/>
        <ellipse class="v25-wp-ring" cx="${dx}" cy="${dy}" rx="108" ry="50" fill="none" stroke="#fde047" stroke-width="4" stroke-dasharray="12 8"/>
      `;
      const dist = Math.hypot(px - dst.char[0], py - dst.char[1]);
      if (dist > 7) {
        const sx = (px / 100) * TOWN_IMG_W;
        const sy = (py / 100) * TOWN_IMG_H - 6;
        const mx = (sx + dx) / 2;
        const my = Math.min(sy, dy) - 34;
        svgHtml += `
          <path class="v25-gps-path" d="M ${sx.toFixed(0)} ${sy.toFixed(0)} Q ${mx.toFixed(0)} ${my.toFixed(0)} ${dx.toFixed(0)} ${dy.toFixed(0)}"
            fill="none" stroke="#fef08a" stroke-width="5" stroke-dasharray="10 10" stroke-linecap="round"/>
          <circle cx="${dx.toFixed(0)}" cy="${dy.toFixed(0)}" r="7" fill="#fef08a" stroke="#78350f" stroke-width="2"/>
        `;
      }
    }
    sceneState.townSvgEl.innerHTML = svgHtml;
  }

  function getInputVector() {
    let vx = 0, vy = 0;
    if (sceneState.keysDown.has('ArrowLeft') || sceneState.keysDown.has('KeyA')) vx -= 1;
    if (sceneState.keysDown.has('ArrowRight') || sceneState.keysDown.has('KeyD')) vx += 1;
    if (sceneState.keysDown.has('ArrowUp') || sceneState.keysDown.has('KeyW')) vy -= 1;
    if (sceneState.keysDown.has('ArrowDown') || sceneState.keysDown.has('KeyS')) vy += 1;
    if (vx === 0 && vy === 0 && sceneState.joyActive) {
      vx = sceneState.joyVx;
      vy = sceneState.joyVy;
    }
    const len = Math.hypot(vx, vy);
    if (len > 1) { vx /= len; vy /= len; }
    return [vx, vy];
  }

  function createFloorActorDom(container, chef, isMe) {
    const el = document.createElement('div');
    el.className = `v25-floor-actor ${isMe ? 'is-me' : 'is-rival'}`;
    el.setAttribute('data-chef-id', String(chef.id));
    el.style.setProperty('--c-col', chef.colorHex || '#f59e0b');
    const sprUrl = chefSpriteSrc(chef);
    const fallbackUrl = chefPortraitSrc(chef);
    const label = isMe ? `${chef.short || chef.name} (Bạn)` : (chef.short || chef.name);
    el.innerHTML = `
      <div class="v25-actor-speech" style="display:none;"></div>
      <div class="v25-actor-carry" style="display:none;"></div>
      <div class="v25-actor-body">
        ${isMe ? '<div class="v25-actor-ring"></div>' : ''}
        <div class="v25-actor-shadow"></div>
        <div class="v25-actor-flip">
          <div class="v25-actor-bob">
            <img class="v25-actor-sprite" src="${sprUrl}" alt="${esc(chef.name)}" decoding="sync"
              onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${fallbackUrl}';this.classList.add('is-fallback-port');}"/>
          </div>
        </div>
      </div>
      <div class="v25-actor-name">${esc(label)}</div>
    `;
    container.appendChild(el);
    return {
      id: String(chef.id),
      chef,
      isMe,
      x: isMe ? 50 : 32,
      y: isMe ? 79 : 40,
      tx: null,
      ty: null,
      facing: 1,
      walkPhase: Math.random() * 6,
      moving: false,
      hopPulse: 0,
      speed: isMe ? 52 : 24,
      idleSeed: Math.random() * 10,
      nextStrollAt: performance.now() + 2000 + Math.random() * 3500,
      onArrive: null,
      carryUntil: 0,
      kicked: false,
      el,
      flipEl: el.querySelector('.v25-actor-flip'),
      bobEl: el.querySelector('.v25-actor-bob'),
      shadowEl: el.querySelector('.v25-actor-shadow'),
      speechEl: el.querySelector('.v25-actor-speech'),
      carryEl: el.querySelector('.v25-actor-carry'),
      spriteEl: el.querySelector('.v25-actor-sprite'),
      nameEl: el.querySelector('.v25-actor-name'),
    };
  }

  function showFloorCarry(actor, contentHtml, durationMs = 900) {
    if (!actor || !actor.carryEl) return;
    if (!contentHtml) {
      actor.carryEl.style.display = 'none';
      actor.carryEl.innerHTML = '';
      actor.carryUntil = 0;
      return;
    }
    actor.carryEl.innerHTML = contentHtml;
    actor.carryEl.style.display = 'flex';
    actor.carryUntil = durationMs > 0 ? (performance.now() + durationMs) : 0;
  }

  function applyFloorActorDom(actor, nowMs) {
    if (!actor || !actor.el) return;
    actor.el.style.left = actor.x.toFixed(2) + '%';
    actor.el.style.top = actor.y.toFixed(2) + '%';
    actor.el.style.zIndex = String(actor.isMe ? 24 : 18);
    actor.el.classList.toggle('is-walking', actor.moving);
    if (actor.carryUntil > 0 && nowMs >= actor.carryUntil) {
      showFloorCarry(actor, '', 0);
    }
    if (actor.flipEl) {
      actor.flipEl.style.transform = actor.facing < 0 ? 'scaleX(-1)' : 'scaleX(1)';
    }
    if (actor.bobEl) {
      let ty = 0, rot = 0, sx = 1, sy = 1;
      if (actor.moving && !prefersReducedMotion()) {
        const s = Math.sin(actor.walkPhase);
        const hop = Math.abs(s);
        ty = -hop * 9;
        rot = s * 7;
        sx = hop < 0.22 ? 1.07 : 0.96;
        sy = hop < 0.22 ? 0.93 : 1.04;
      } else {
        const br = prefersReducedMotion() ? 0 : Math.sin(nowMs * 0.0028 + actor.idleSeed);
        sy = 1 + br * 0.03;
        sx = 1 - br * 0.018;
        if (actor.hopPulse > 0.01 && !prefersReducedMotion()) {
          ty = -Math.sin(actor.hopPulse * Math.PI) * 12;
        }
      }
      actor.bobEl.style.transform = `translate3d(0,${ty.toFixed(1)}px,0) rotate(${rot.toFixed(1)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      if (actor.shadowEl) {
        const sc = clamp(1 + ty * 0.025, 0.68, 1.08);
        actor.shadowEl.style.transform = `translateX(-50%) scale(${sc.toFixed(2)})`;
      }
    }
  }

  // Exact mapping of all 23 canonical Vietnamese ingredients + stall props -> bespoke 2.5D painterly WebP sprites
  const ING_ART_MAP = {
    'thịt ba rọi': './images/ingredients/ing_baroi.webp',
    'sườn heo cốt lết': './images/ingredients/ing_suon.webp',
    'bắp bò tươi': './images/ingredients/ing_bapbo.webp',
    'xoài cát hòa lộc': './images/ingredients/ing_xoai.webp',
    'dưa hấu long an': './images/ingredients/ing_duahau.webp',
    'chanh ớt tươi': './images/ingredients/ing_chanhot.webp',
    'rau thơm & dưa leo': './images/ingredients/ing_rauthom.webp',
    'giá đỗ & hẹ': './images/ingredients/ing_giado.webp',
    'hành ngò tươi': './images/ingredients/ing_hanhngo.webp',
    'bánh mì sài gòn': './images/ingredients/ing_banhmi.webp',
    'bánh phở tươi': './images/ingredients/ing_banhpho.webp',
    'gạo tấm thơm': './images/ingredients/ing_gaotam.webp',
    'tôm sú tươi': './images/ingredients/ing_tomsu.webp',
    'cua biển cà mau': './images/ingredients/ing_cuabien.webp',
    'trứng gà ta': './images/ingredients/ing_trungga.webp',
    'hồi quế thảo mộc': './images/ingredients/ing_hoique.webp',
    'mắm ruốc huế': './images/ingredients/ing_mamruoc.webp',
    'nước cốt dừa bến tre': './images/ingredients/ing_nuocdua.webp',
    'rượu nếp cẩm': './images/ingredients/ing_ruounep.webp',
    'sốt bí truyền': './images/ingredients/ing_sotbi.webp',
    'đậu hũ hoàng gia': './images/ingredients/ing_dauhu.webp',
    'đậu hũ hảo hạng': './images/ingredients/ing_dauhu.webp',
    'sô-cô-la đặc sản': './images/ingredients/ing_socola.webp',
    'gia vị ảo thuật': './images/ingredients/ing_wild.webp',
  };
  const PROP_ART = {
    basket: './images/ingredients/prop_basket.webp',
    trash: './images/ingredients/hub_trash.webp',
    upgrade: './images/ingredients/hub_upgrade.webp',
    action: './images/ingredients/hub_action.webp',
    choc: './images/ingredients/ing_socola.webp',
    dumpster: './images/ingredients/hub_dumpster.webp',
  };

  function ingredientSpriteSrc(cardOrName) {
    const raw = typeof cardOrName === 'string' ? cardOrName : (cardOrName && cardOrName.name) || '';
    const key = String(raw).trim().toLowerCase();
    if (ING_ART_MAP[key]) return ING_ART_MAP[key];
    for (const [k, url] of Object.entries(ING_ART_MAP)) {
      if (key && (key.includes(k) || k.includes(key))) return url;
    }
    return '';
  }

  function renderFoodArtHtml(src, fallbackEmoji, altText) {
    if (!src) return `<span class="v25-food-ico">${esc(fallbackEmoji || '🍲')}</span>`;
    return `<img class="v25-food-art" src="${src}" alt="${esc(altText || '')}" decoding="sync" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='block';" /><span class="v25-food-ico" style="display:none;">${esc(fallbackEmoji || '🍲')}</span>`;
  }

  function getStallPlayerHomeY() {
    if (!HAS_DOM) return 85.2;
    return window.innerHeight <= 680 ? 81.8 : 85.2;
  }

  function getStallRivalHomeY() {
    if (!HAS_DOM) return 38;
    return window.innerHeight <= 680 ? 33.5 : 38;
  }

  // ---- PHASE 2 OVERCOOKED LIVE STALL FLOOR HELPERS ----
  function getStallSlotAnchorX(idx, isIsland) {
    if (isIsland) return [12, 31, 50, 69, 88][idx] ?? 50;
    return [18, 39, 61, 82][idx] ?? 50;
  }

  function syncStallProximityDom() {
    if (!sceneState.stallStageEl || !sceneState.stallPlayer) return;
    const isIsland = sceneState.lastShopKey === 'island';
    const count = isIsland ? 5 : 4;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const d = Math.abs(sceneState.stallPlayer.x - getStallSlotAnchorX(i, isIsland));
      if (d < bestD) { bestD = d; best = i; }
    }
    const nextKey = `${isIsland ? 'hub' : 'slot'}_${best}`;
    if (sceneState.stallProxKey !== nextKey) {
      sceneState.stallProxKey = nextKey;
      sceneState.stallStageEl.querySelectorAll('.is-prox').forEach(n => n.classList.remove('is-prox'));
      const nodes = sceneState.stallStageEl.querySelectorAll(isIsland ? '.v25-hub-station' : '.v25-platter-slot');
      if (nodes[best]) nodes[best].classList.add('is-prox');
    }
  }

  function updateStallTimerBar(ratio, isUrgent) {
    if (!sceneState.stallStageEl) return;
    const fill = sceneState.stallStageEl.querySelector('.v25-stall-timer-fill');
    if (!fill) return;
    const r = clamp(typeof ratio === 'number' ? ratio : 1, 0, 1);
    fill.style.transform = `scaleX(${r.toFixed(4)})`;
    fill.classList.toggle('is-urgent', !!isUrgent);
  }

  function syncStallFloorActors(ctx, gs, shopKey, rivalsHere) {
    if (!sceneState.stallActorsEl || !gs || !gs.player) return;
    const p = gs.player;
    const sprUrl = chefSpriteSrc(p);
    const homeY = getStallPlayerHomeY();
    const rivalY = getStallRivalHomeY();
    if (!sceneState.stallPlayer || sceneState.stallPlayer.id !== String(p.id) || sceneState.stallPlayer.el.parentElement !== sceneState.stallActorsEl) {
      if (sceneState.stallPlayer?.el) sceneState.stallPlayer.el.remove();
      sceneState.stallPlayer = createFloorActorDom(sceneState.stallActorsEl, p, true);
      sceneState.stallPlayer.x = 50;
      sceneState.stallPlayer.y = homeY;
    } else {
      if (sceneState.stallPlayer.spriteEl && sceneState.stallPlayer.spriteEl.getAttribute('src') !== sprUrl) {
        sceneState.stallPlayer.spriteEl.setAttribute('src', sprUrl);
      }
      if (!sceneState.stallPlayer.moving && sceneState.stallPlayer.tx === null) {
        sceneState.stallPlayer.y = homeY;
      }
    }

    const activeIds = new Set();
    if (shopKey !== 'island') {
      (rivalsHere || []).forEach((riv, idx) => {
        if (!riv) return;
        const id = String(riv.id);
        activeIds.add(id);
        let ra = sceneState.stallRivals.get(id);
        if (!ra || ra.el.parentElement !== sceneState.stallActorsEl) {
          ra = createFloorActorDom(sceneState.stallActorsEl, riv, false);
          ra.x = [26, 50, 74][idx % 3];
          ra.y = rivalY;
          sceneState.stallRivals.set(id, ra);
        } else if (!ra.moving && ra.tx === null) {
          ra.y = rivalY;
        }
        ra.kicked = false;
      });
    }
    sceneState.stallRivals.forEach((ra, id) => {
      if (!activeIds.has(id) && !ra.kicked) {
        ra.el?.remove();
        sceneState.stallRivals.delete(id);
      }
    });
    ensureActorLoopRunning();
  }

  function dashStallPlayerTo(targetX, carryToken, onArrive) {
    const fast = prefersReducedMotion() || new URLSearchParams(window.location.search).has('botmode');
    const sp = sceneState.stallPlayer;
    const homeY = getStallPlayerHomeY();
    const carryHtml = carryToken && String(carryToken).startsWith('./')
      ? `<img class="v25-carry-art" src="${carryToken}" alt="" />`
      : carryToken ? `<span>${esc(carryToken)}</span>` : '';
    if (!sp || fast) {
      if (sp) {
        sp.x = clamp(targetX, 10, 90);
        sp.y = homeY;
        sp.hopPulse = 0.9;
        if (carryHtml) showFloorCarry(sp, carryHtml, 700);
        applyFloorActorDom(sp, performance.now());
      }
      if (typeof onArrive === 'function') onArrive();
      return;
    }
    sp.tx = clamp(targetX, 10, 90);
    sp.ty = homeY;
    sp.speed = 145;
    sp.onArrive = () => {
      sp.hopPulse = 1.0;
      if (carryHtml) showFloorCarry(sp, carryHtml, 850);
      if (typeof onArrive === 'function') onArrive();
    };
    ensureActorLoopRunning();
  }

  function triggerStallProximityAction() {
    if (!sceneState.stallStageEl || !sceneState.stallPlayer) return;
    const isIsland = sceneState.lastShopKey === 'island';
    const sp = sceneState.stallPlayer;
    if (isIsland) {
      const hubs = ['dispose1', 'upgrade', 'action', 'choc', 'dumpster'];
      let best = 0, bestD = Infinity;
      for (let i = 0; i < hubs.length; i++) {
        const d = Math.abs(sp.x - getStallSlotAnchorX(i, true));
        if (d < bestD) { bestD = d; best = i; }
      }
      const btn = sceneState.stallStageEl.querySelector(`[data-hub="${hubs[best]}"]`);
      if (btn && !btn.disabled) btn.click();
      return;
    }
    let best = 0, bestD = Infinity;
    for (let i = 0; i < 4; i++) {
      const d = Math.abs(sp.x - getStallSlotAnchorX(i, false));
      if (d < bestD) { bestD = d; best = i; }
    }
    const sel = best === 3 ? '.v25-buy-pill[data-slot-action="shelf"]' : `.v25-buy-pill[data-slot-idx="${best}"]`;
    const btn = sceneState.stallStageEl.querySelector(sel);
    if (btn && !btn.disabled) btn.click();
  }

  function telegraphRivalIntent(chefId, slotIdx, durationMs, onComplete) {
    if (sceneState.stageRoot?.dataset?.scene !== 'stall') {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const fast = prefersReducedMotion() || new URLSearchParams(window.location.search).has('botmode');
    if (fast) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    const id = String(chefId);
    const ra = sceneState.stallRivals.get(id);
    if (ra) {
      ra.tx = getStallSlotAnchorX(slotIdx, false);
      ra.ty = getStallRivalHomeY();
      ra.speed = 42;
      setActorSpeech(ra, '❗ Nhắm mua món này!');
      ra.el.classList.add('is-alert');
    }
    sceneState.stallTelegraphs.set(Number(slotIdx), {
      chefId: id,
      slotIdx: Number(slotIdx),
      elapsedMs: 0,
      durationMs: Math.max(800, durationMs || 2200),
      onComplete,
    });
    updateTelegraphSlotDom(Number(slotIdx), 0);
    ensureActorLoopRunning();
  }

  function cancelRivalTelegraph(slotIdx) {
    const t = sceneState.stallTelegraphs.get(Number(slotIdx));
    if (!t) return;
    sceneState.stallTelegraphs.delete(Number(slotIdx));
    const ra = sceneState.stallRivals.get(t.chefId);
    if (ra) {
      setActorSpeech(ra, '');
      ra.el.classList.remove('is-alert');
    }
    clearTelegraphSlotDom(Number(slotIdx));
  }

  function clearAllRivalTelegraphs() {
    sceneState.stallTelegraphs.forEach((t) => {
      const ra = sceneState.stallRivals.get(t.chefId);
      if (ra) {
        setActorSpeech(ra, '');
        ra.el.classList.remove('is-alert');
      }
      clearTelegraphSlotDom(t.slotIdx);
    });
    sceneState.stallTelegraphs.clear();
  }

  function updateTelegraphSlotDom(slotIdx, pct) {
    if (!sceneState.stallStageEl) return;
    const slotEl = sceneState.stallStageEl.querySelector(`.v25-platter-slot[data-slot-idx="${slotIdx}"]`);
    if (!slotEl) return;
    slotEl.classList.add('is-telegraphed');
    let bar = slotEl.querySelector('.v25-telegraph-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'v25-telegraph-bar';
      bar.innerHTML = `<span class="v25-telegraph-lbl">⚠️ ĐỐI THỦ SẮP MUA!</span><div class="v25-telegraph-track"><div class="v25-telegraph-fill"></div></div>`;
      slotEl.prepend(bar);
    }
    const fill = bar.querySelector('.v25-telegraph-fill');
    if (fill) fill.style.width = Math.min(100, Math.round(pct * 100)) + '%';
  }

  function clearTelegraphSlotDom(slotIdx) {
    if (!sceneState.stallStageEl) return;
    const slotEl = sceneState.stallStageEl.querySelector(`.v25-platter-slot[data-slot-idx="${slotIdx}"]`);
    if (!slotEl) return;
    slotEl.classList.remove('is-telegraphed');
    slotEl.querySelector('.v25-telegraph-bar')?.remove();
  }

  function kickRivalFromStall(chefId) {
    const ra = sceneState.stallRivals.get(String(chefId));
    if (!ra) return;
    ra.kicked = true;
    ra.tx = 115;
    ra.ty = 38;
    ra.speed = 110;
    setActorSpeech(ra, 'Á!! Bị Đuổi Chợ! 💨');
    ra.onArrive = () => {
      ra.el?.remove();
      sceneState.stallRivals.delete(String(chefId));
    };
    ensureActorLoopRunning();
  }

  // ---- PHASE 3 OVERCOOKED PLAYABLE INDOCHINE KITCHEN ARENA ----
  function resetKitchenWoks(maxCook) {
    const count = maxCook >= 2 ? 2 : 1;
    sceneState.kitchenWoks = [];
    for (let i = 0; i < count; i++) {
      sceneState.kitchenWoks.push({
        idx: i,
        status: 'idle', // 'idle' | 'loading' | 'cooking' | 'ready' | 'serving'
        rec: null,
        useAddon: false,
        progress: 0,
        durationMs: 2200,
        tossFlash: 0,
      });
    }
  }

  function clearWokForRecipe(recId) {
    if (!recId) return;
    sceneState.kitchenWoks.forEach(w => {
      if (w.status !== 'idle' && w.rec && w.rec.id === recId) {
        w.status = 'idle';
        w.rec = null;
        w.useAddon = false;
        w.progress = 0;
      }
    });
  }

  function resetKitchenState() {
    sceneState.kitchenDayKey = '';
    sceneState.kitchenWoks = [];
    if (sceneState.kitchenPlayer) {
      sceneState.kitchenPlayer.tx = null;
      sceneState.kitchenPlayer.ty = null;
      sceneState.kitchenPlayer.onArrive = null;
      showFloorCarry(sceneState.kitchenPlayer, '', 0);
    }
  }

  function ensureKitchenStateForDay(gs, maxCook) {
    const key = `${gs.day || 1}_${gs.player?.id || 'p'}`;
    const want = maxCook >= 2 ? 2 : 1;
    if (sceneState.kitchenDayKey !== key || sceneState.kitchenWoks.length === 0) {
      sceneState.kitchenDayKey = key;
      resetKitchenWoks(want);
      if (sceneState.kitchenPlayer) {
        sceneState.kitchenPlayer.x = 46;
        sceneState.kitchenPlayer.y = 85;
        sceneState.kitchenPlayer.tx = null;
        sceneState.kitchenPlayer.ty = null;
        sceneState.kitchenPlayer.onArrive = null;
        showFloorCarry(sceneState.kitchenPlayer, '', 0);
      }
    } else if (sceneState.kitchenWoks.length < want) {
      while (sceneState.kitchenWoks.length < want) {
        sceneState.kitchenWoks.push({ idx: sceneState.kitchenWoks.length, status: 'idle', rec: null, useAddon: false, progress: 0, durationMs: 2200, tossFlash: 0 });
      }
    } else if (sceneState.kitchenWoks.length > want) {
      sceneState.kitchenWoks = sceneState.kitchenWoks.slice(0, want);
      sceneState.kitchenWoks.forEach((w, idx) => { w.idx = idx; });
    }
  }

  function settlePendingKitchenWalk() {
    const kp = sceneState.kitchenPlayer;
    if (!kp) return;
    if (typeof kp.onArrive === 'function') {
      const cb = kp.onArrive;
      kp.onArrive = null;
      kp.tx = null;
      kp.ty = null;
      kp.moving = false;
      cb();
    } else if (kp.carryEl && kp.carryUntil === 0 && kp.carryEl.style.display !== 'none') {
      showFloorCarry(kp, '', 0);
    }
  }

  function getActiveWokCount() {
    return sceneState.kitchenWoks.filter(w => w.status !== 'idle').length;
  }

  function hasActiveWoks() {
    return getActiveWokCount() > 0;
  }

  function isRecipeOnWok(recId) {
    return sceneState.kitchenWoks.some(w => w.status !== 'idle' && w.rec && w.rec.id === recId);
  }

  function canStartRecipeOnWok(ctx, p, rec) {
    const maxCook = typeof ctx.getCookLimit === 'function' ? ctx.getCookLimit(p) : 1;
    if ((p.cookedToday || 0) + getActiveWokCount() >= maxCook) return false;
    if (isRecipeOnWok(rec.id)) return false;
    const activeRecs = sceneState.kitchenWoks.filter(w => w.status !== 'idle' && w.rec).map(w => w.rec);
    if (activeRecs.length > 0 && typeof ctx.canCookCombined === 'function') {
      return ctx.canCookCombined(p, [...activeRecs, rec]);
    }
    return typeof ctx.canChefCook === 'function' ? ctx.canChefCook(p, rec) : false;
  }

  function startRecipeOnWok(ctx, gs, rec, useAddon) {
    // Finish any in-flight load/serve walk cleanly before starting the next walk (zero dropped callbacks!)
    settlePendingKitchenWalk();
    const p = gs.player;
    if (!canStartRecipeOnWok(ctx, p, rec)) {
      if (hasActiveWoks() && (p.cookedToday || 0) + getActiveWokCount() >= (ctx.getCookLimit ? ctx.getCookLimit(p) : 1)) {
        audioAPI.play('error');
      }
      return false;
    }
    const freeWok = sceneState.kitchenWoks.find(w => w.status === 'idle');
    if (!freeWok) return false;

    const fast = prefersReducedMotion() || new URLSearchParams(window.location.search).has('botmode');
    if (fast) {
      if (typeof ctx.onCookRecipe === 'function') ctx.onCookRecipe(rec, useAddon);
      return true;
    }

    // Reserve wok IMMEDIATELY as 'loading' so rapid clicks or Double Cooktop never double-assign or double-spend!
    freeWok.status = 'loading';
    freeWok.rec = rec;
    freeWok.useAddon = !!useAddon;
    freeWok.progress = 0;
    freeWok.durationMs = 2200;

    const wokX = sceneState.kitchenWoks.length > 1 ? (freeWok.idx === 0 ? 54 : 68) : 60;
    const kp = sceneState.kitchenPlayer;
    const placeOnWok = () => {
      if (freeWok.status !== 'loading') return;
      freeWok.status = 'cooking';
      freeWok.progress = 0.04;
      freeWok.tossFlash = 1.0;
      audioAPI.play('cook');
      if (kp) {
        kp.hopPulse = 1.0;
        setActorSpeech(kp, '🔥 Xào nóng! Chạm chảo để Xóc!');
        showFloorCarry(kp, '', 0);
      }
      renderKitchenScene(ctx, gs);
      ensureActorLoopRunning();
    };

    if (kp) {
      showFloorCarry(kp, `<span>🧺</span>`, 0);
      setActorSpeech(kp, `Bưng đồ lên chảo! 🏃`);
      kp.tx = wokX;
      kp.ty = 85;
      kp.speed = 145;
      kp.onArrive = placeOnWok;
      renderKitchenScene(ctx, gs);
      ensureActorLoopRunning();
    } else {
      placeOnWok();
    }
    return true;
  }

  function tossWok(wokIdx) {
    const w = sceneState.kitchenWoks[wokIdx];
    if (!w) return;
    if (w.status === 'loading') {
      settlePendingKitchenWalk();
      if (w.status !== 'cooking') return;
    }
    if (w.status !== 'cooking') return;
    w.progress = Math.min(1, w.progress + 0.34);
    w.tossFlash = 1.0;
    audioAPI.play('hop');
    const kp = sceneState.kitchenPlayer;
    if (kp && !kp.onArrive) {
      const wokX = sceneState.kitchenWoks.length > 1 ? (wokIdx === 0 ? 54 : 68) : 60;
      kp.tx = wokX;
      kp.ty = 85;
      kp.speed = 95;
      kp.hopPulse = 1.0;
      setActorSpeech(kp, '🔥 XÓC CHẢO! XÈO XÈO!');
    }
    if (w.progress >= 1) {
      completeWokCooking(w);
    } else {
      updateWokProgressDom(w);
    }
  }

  function completeWokCooking(w) {
    if (!w || w.status !== 'cooking') return;
    w.progress = 1;
    w.status = 'ready';
    audioAPI.play('coin');
    const kp = sceneState.kitchenPlayer;
    if (kp) setActorSpeech(kp, '🔔 Chín rồi! Bưng ra quầy!');
    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
    if (ctx && gs) renderKitchenScene(ctx, gs);
  }

  function serveWokDish(wokIdx) {
    // Settle any previous walk first so serving Wok 0 then Wok 1 rapidly NEVER drops Wok 0!
    settlePendingKitchenWalk();
    const w = sceneState.kitchenWoks[wokIdx];
    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
    if (!w || w.status !== 'ready' || !w.rec || !ctx || !gs) return false;
    const rec = w.rec;
    const useAddon = w.useAddon;
    const dishImg = dishImageSrc(rec);

    // Keep w.rec & mark 'serving' until actually served so flushReadyWoks() can NEVER lose an in-flight dish!
    w.status = 'serving';

    const finishServe = () => {
      if (w.status !== 'serving') return;
      w.status = 'idle';
      w.rec = null;
      w.useAddon = false;
      w.progress = 0;
      sceneState.kitchenPassFlash = 1.0;
      audioAPI.play('bell');
      if (sceneState.kitchenPlayer) {
        sceneState.kitchenPlayer.hopPulse = 1.0;
        showFloorCarry(sceneState.kitchenPlayer, '', 0);
        setActorSpeech(sceneState.kitchenPlayer, '🔔 RA MÓN NÓNG HỔI! ⭐');
      }
      if (typeof ctx.onCookRecipe === 'function') ctx.onCookRecipe(rec, useAddon);
    };

    const kp = sceneState.kitchenPlayer;
    const fast = prefersReducedMotion() || new URLSearchParams(window.location.search).has('botmode');
    if (kp && !fast) {
      showFloorCarry(kp, `<img class="v25-carry-plate" src="${dishImg}" alt=""/>`, 0);
      setActorSpeech(kp, '🍽️ Ra món ngay!!');
      kp.tx = 85;
      kp.ty = 85;
      kp.speed = 145;
      kp.onArrive = finishServe;
      renderKitchenScene(ctx, gs);
      ensureActorLoopRunning();
    } else {
      finishServe();
    }
    return true;
  }

  function flushReadyWoks() {
    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
    if (!ctx || !gs) return 0;
    if (sceneState.kitchenPlayer) {
      sceneState.kitchenPlayer.onArrive = null;
      sceneState.kitchenPlayer.tx = null;
      sceneState.kitchenPlayer.ty = null;
      showFloorCarry(sceneState.kitchenPlayer, '', 0);
    }
    let served = 0;
    sceneState.kitchenWoks.forEach(w => {
      if (w.status !== 'idle' && w.rec) {
        const rec = w.rec;
        const useAddon = w.useAddon;
        w.status = 'idle';
        w.rec = null;
        w.useAddon = false;
        w.progress = 0;
        if (typeof ctx.onCookRecipe === 'function') {
          ctx.onCookRecipe(rec, useAddon);
          served++;
        }
      }
    });
    return served;
  }

  function triggerKitchenProximityAction() {
    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;
    if (!ctx || !gs || !gs.player) return;
    // Priority 1: serve any ready wok
    const readyWok = sceneState.kitchenWoks.find(w => w.status === 'ready');
    if (readyWok) { serveWokDish(readyWok.idx); return; }
    // Priority 2: toss any sizzling wok
    const cookWok = sceneState.kitchenWoks.find(w => w.status === 'cooking');
    if (cookWok) { tossWok(cookWok.idx); return; }
    // Priority 3: start first ready dish on Prep Table
    const p = gs.player;
    const readyRec = (p.activeRecipes || []).find(r => canStartRecipeOnWok(ctx, p, r));
    if (readyRec) {
      const addon = typeof ctx.eligibleAddonFor === 'function' ? ctx.eligibleAddonFor(p, readyRec) : null;
      const useAddon = !!addon && !!(ctx.getAddonFlag && ctx.getAddonFlag(readyRec.id, !!addon));
      startRecipeOnWok(ctx, gs, readyRec, useAddon);
    }
  }

  function updateWokProgressDom(w) {
    if (!sceneState.kitchenStageEl) return;
    const el = sceneState.kitchenStageEl.querySelector(`.v25-wok-station[data-wok-idx="${w.idx}"]`);
    if (!el) return;
    const fill = el.querySelector('.v25-wok-prog-fill');
    if (fill) fill.style.width = Math.min(100, Math.round(w.progress * 100)) + '%';
    const pct = el.querySelector('.v25-wok-pct');
    if (pct) pct.textContent = Math.min(100, Math.round(w.progress * 100)) + '%';
    el.classList.toggle('is-tossing', w.tossFlash > 0.25);
  }

  function syncKitchenFloorActor(gs) {
    if (!sceneState.kitchenActorsEl || !gs || !gs.player) return;
    const p = gs.player;
    const sprUrl = chefSpriteSrc(p);
    if (!sceneState.kitchenPlayer || sceneState.kitchenPlayer.id !== String(p.id) || sceneState.kitchenPlayer.el.parentElement !== sceneState.kitchenActorsEl) {
      if (sceneState.kitchenPlayer?.el) sceneState.kitchenPlayer.el.remove();
      sceneState.kitchenPlayer = createFloorActorDom(sceneState.kitchenActorsEl, p, true);
      sceneState.kitchenPlayer.x = 46;
      sceneState.kitchenPlayer.y = 85;
    } else if (sceneState.kitchenPlayer.spriteEl && sceneState.kitchenPlayer.spriteEl.getAttribute('src') !== sprUrl) {
      sceneState.kitchenPlayer.spriteEl.setAttribute('src', sprUrl);
    }
    ensureActorLoopRunning();
  }

  function stepStallFrame(dt, nowMs, ctx, gs) {
    const sp = sceneState.stallPlayer;
    if (!sp) return;
    const [vx, vy] = getInputVector();
    const paused = typeof ctx.isPhase2Paused === 'function' && ctx.isPhase2Paused();

    const homeY = getStallPlayerHomeY();
    const rivalY = getStallRivalHomeY();
    if (vx !== 0 || vy !== 0) {
      sp.tx = null; sp.ty = null; sp.onArrive = null;
      sp.x = clamp(sp.x + vx * 44 * dt, 10, 90);
      sp.y = clamp(sp.y + vy * 14 * dt, homeY - 1.4, homeY + 1.4);
      if (Math.abs(vx) > 0.08) sp.facing = vx < 0 ? -1 : 1;
      sp.moving = true;
      sp.walkPhase += dt * 15;
    } else if (sp.tx !== null) {
      const dx = sp.tx - sp.x, dy = (sp.ty ?? homeY) - sp.y;
      const dist = Math.hypot(dx, dy);
      const step = sp.speed * dt;
      if (Math.abs(dx) > 0.3) sp.facing = dx < 0 ? -1 : 1;
      if (dist <= step) {
        sp.x = sp.tx; sp.y = sp.ty ?? homeY;
        sp.tx = null; sp.ty = null;
        sp.moving = false;
        const cb = sp.onArrive; sp.onArrive = null;
        if (typeof cb === 'function') cb();
      } else {
        sp.x += (dx / dist) * step;
        sp.y += (dy / dist) * step;
        sp.moving = true;
        sp.walkPhase += dt * 16;
      }
    } else {
      sp.moving = false;
    }
    if (sp.hopPulse > 0) sp.hopPulse = Math.max(0, sp.hopPulse - dt * 3);
    applyFloorActorDom(sp, nowMs);

    // Highlight nearest interactive slot for keyboard Space/E visual feedback
    syncStallProximityDom();

    // Step rival floor actors & pause-aware telegraphs!
    sceneState.stallRivals.forEach((ra) => {
      if (ra.tx !== null) {
        const dx = ra.tx - ra.x, dy = (ra.ty ?? rivalY) - ra.y;
        const dist = Math.hypot(dx, dy);
        const step = ra.speed * dt;
        if (Math.abs(dx) > 0.3) ra.facing = dx < 0 ? -1 : 1;
        if (dist <= step) {
          ra.x = ra.tx; ra.y = ra.ty ?? rivalY;
          ra.tx = null; ra.ty = null;
          ra.moving = false;
          const cb = ra.onArrive; ra.onArrive = null;
          if (typeof cb === 'function') cb();
        } else {
          ra.x += (dx / dist) * step;
          ra.y += (dy / dist) * step;
          ra.moving = true;
          ra.walkPhase += dt * 14;
        }
      } else {
        ra.moving = false;
        if (!ra.kicked && !paused && nowMs >= ra.nextStrollAt && !Array.from(sceneState.stallTelegraphs.values()).some(t => t.chefId === ra.id)) {
          ra.nextStrollAt = nowMs + 2800 + Math.random() * 3500;
          ra.tx = clamp(22 + Math.random() * 56, 18, 82);
          ra.ty = rivalY;
          ra.speed = 15;
        }
      }
      applyFloorActorDom(ra, nowMs);
    });

    if (!paused && sceneState.stallTelegraphs.size > 0) {
      const doneList = [];
      sceneState.stallTelegraphs.forEach((t) => {
        t.elapsedMs += dt * 1000;
        const pct = t.elapsedMs / t.durationMs;
        updateTelegraphSlotDom(t.slotIdx, pct);
        if (t.elapsedMs >= t.durationMs) doneList.push(t);
      });
      doneList.forEach(t => {
        sceneState.stallTelegraphs.delete(t.slotIdx);
        clearTelegraphSlotDom(t.slotIdx);
        const ra = sceneState.stallRivals.get(t.chefId);
        if (ra) {
          ra.el.classList.remove('is-alert');
          ra.hopPulse = 1.0;
          setActorSpeech(ra, 'Lấy được rồi! 😏');
          setTimeout(() => { if (ra.speechEl?.textContent === 'Lấy được rồi! 😏') setActorSpeech(ra, ''); }, 1400);
        }
        if (typeof t.onComplete === 'function') t.onComplete();
      });
    }
  }

  function stepKitchenFrame(dt, nowMs, ctx) {
    const kp = sceneState.kitchenPlayer;
    if (!kp) return;
    const [vx, vy] = getInputVector();
    const paused = !!(ctx && typeof ctx.isPhase3Paused === 'function' && ctx.isPhase3Paused());
    if (vx !== 0 || vy !== 0) {
      // Settle any in-flight loading/serving cleanly instead of dropping callback or sticking carryEl!
      settlePendingKitchenWalk();
      kp.tx = null; kp.ty = null;
      kp.x = clamp(kp.x + vx * 46 * dt, 10, 90);
      kp.y = clamp(kp.y + vy * 24 * dt, 81, 87);
      if (Math.abs(vx) > 0.08) kp.facing = vx < 0 ? -1 : 1;
      kp.moving = true;
      kp.walkPhase += dt * 15;
    } else if (kp.tx !== null) {
      const dx = kp.tx - kp.x, dy = (kp.ty ?? 85) - kp.y;
      const dist = Math.hypot(dx, dy);
      const step = kp.speed * dt;
      if (Math.abs(dx) > 0.3) kp.facing = dx < 0 ? -1 : 1;
      if (dist <= step) {
        kp.x = kp.tx; kp.y = kp.ty ?? 85;
        kp.tx = null; kp.ty = null;
        kp.moving = false;
        const cb = kp.onArrive; kp.onArrive = null;
        if (typeof cb === 'function') cb();
      } else {
        kp.x += (dx / dist) * step;
        kp.y += (dy / dist) * step;
        kp.moving = true;
        kp.walkPhase += dt * 16;
      }
    } else {
      kp.moving = false;
    }
    if (kp.hopPulse > 0) kp.hopPulse = Math.max(0, kp.hopPulse - dt * 3);
    applyFloorActorDom(kp, nowMs);

    // Advance sizzling woks in real time (paused cleanly whenever a modal/dialog is open!)
    if (!paused) {
      sceneState.kitchenWoks.forEach(w => {
        if (w.tossFlash > 0) w.tossFlash = Math.max(0, w.tossFlash - dt * 3.5);
        if (w.status === 'cooking') {
          w.progress = Math.min(1, w.progress + (dt * 1000) / w.durationMs);
          updateWokProgressDom(w);
          if (w.progress >= 1) completeWokCooking(w);
        }
      });
    }
  }

  function stepActorsFrame(nowMs) {
    sceneState.actorRaf = 0;
    if (!sceneState.stageRoot) {
      sceneState.lastFrameTs = 0;
      return;
    }
    const activeSc = sceneState.stageRoot.dataset.scene;
    const dt = sceneState.lastFrameTs ? Math.min(0.05, (nowMs - sceneState.lastFrameTs) / 1000) : 0.016;
    sceneState.lastFrameTs = nowMs;

    const ctx = sceneState.interactiveCtx;
    const gs = ctx && typeof ctx.getGameState === 'function' ? ctx.getGameState() : null;

    if (activeSc === 'stall') {
      if (ctx && gs) stepStallFrame(dt, nowMs, ctx, gs);
      sceneState.actorRaf = requestAnimationFrame(stepActorsFrame);
      return;
    }
    if (activeSc === 'kitchen') {
      stepKitchenFrame(dt, nowMs, ctx);
      sceneState.actorRaf = requestAnimationFrame(stepActorsFrame);
      return;
    }
    if (activeSc !== 'town') {
      sceneState.lastFrameTs = 0;
      return;
    }

    const phase = (gs && gs.phase) || 1;
    const pId = gs && gs.player ? String(gs.player.id) : null;

    // 1. Direct WASD / Arrow-Key / Touch Joystick RPG Steering for Player Chef in Phase 1 (blocked during 3-2-1 countdown)!
    const cdSteeringBlocked = sceneState.goCountdownActive || (ctx && typeof ctx.isPhase1CountdownActive === 'function' && ctx.isPhase1CountdownActive());
    const [ivx, ivy] = cdSteeringBlocked ? [0, 0] : getInputVector();
    const hasSteer = (ivx !== 0 || ivy !== 0);
    if (pId && phase === 1 && hasSteer) {
      const me = sceneState.actors.get(pId);
      if (me) {
        const kbSpeed = 24;
        const [nx, ny] = pushOutOfTower(me.x + ivx * kbSpeed * dt, me.y + ivy * kbSpeed * dt);
        if (Math.abs(ivx) > 0.08) me.facing = ivx < 0 ? -1 : 1;
        me.x = nx;
        me.y = ny;
        me.homeX = nx;
        me.homeY = ny;
        me.waypoints = [];
        me.moving = true;
        me.walkPhase += dt * 15.5;
        me.dustCooldown -= dt;
        if (me.dustCooldown <= 0) {
          spawnDustPuff(me.x, me.y);
          me.dustCooldown = 0.16;
        }
        const near = findNearestShop(me.x, me.y, 11.5);
        if (near && near !== gs.player.selectedDestination && near !== sceneState.lastAutoSelectKey) {
          sceneState.lastAutoSelectKey = near;
          if (typeof ctx.onSelectMarket === 'function') {
            ctx.onSelectMarket(near);
            audioAPI.play('dial');
          }
        } else if (!near) {
          sceneState.lastAutoSelectKey = null;
        }
      }
    }

    // 2. Step all actors' waypoint walks, arrival hops & cozy rival strolling
    let playerMoved = false;
    sceneState.actors.forEach((actor) => {
      const kbDrivingMe = actor.isMe && phase === 1 && hasSteer;
      if (!kbDrivingMe) {
        if (actor.waypoints.length > 0) {
          const [tx, ty] = actor.waypoints[0];
          const dx = tx - actor.x;
          const dy = ty - actor.y;
          const dist = Math.hypot(dx, dy);
          const step = actor.speed * dt;
          if (Math.abs(dx) > 0.25) actor.facing = dx < 0 ? -1 : 1;
          if (dist <= step) {
            actor.x = tx;
            actor.y = ty;
            actor.waypoints.shift();
            if (actor.waypoints.length === 0) {
              actor.moving = false;
              actor.hopPulse = 1.0;
              if (typeof actor.onArrive === 'function') {
                const cb = actor.onArrive;
                actor.onArrive = null;
                cb(actor.id);
              }
              if (actor.isMe) {
                const near = findNearestShop(actor.x, actor.y, 12.5);
                if (near && SHOP_MAP_META[near]) {
                  setActorSpeech(actor, `Tới ${SHOP_MAP_META[near].short}! ✨`);
                }
              }
            }
          } else {
            actor.x += (dx / dist) * step;
            actor.y += (dy / dist) * step;
            actor.moving = true;
            actor.walkPhase += dt * 15;
            actor.dustCooldown -= dt;
            if (actor.dustCooldown <= 0) {
              spawnDustPuff(actor.x, actor.y);
              actor.dustCooldown = 0.17;
            }
          }
          if (actor.isMe) playerMoved = true;
        } else {
          actor.moving = false;
          // Cozy ambient town strolling for idle AI rivals in Phase 1 (paused during 3-2-1-GO or once locked at chosen stall!)
          const cdActive = sceneState.goCountdownActive || (ctx && typeof ctx.isPhase1CountdownActive === 'function' && ctx.isPhase1CountdownActive());
          const readyLocked = actor.el && actor.el.classList.contains('is-p1-ready');
          if (!actor.isMe && phase === 1 && !cdActive && !readyLocked && !prefersReducedMotion() && nowMs >= actor.nextStrollAt) {
            actor.nextStrollAt = nowMs + 4200 + Math.random() * 5200;
            const sx = actor.homeX + (Math.random() - 0.5) * 5.2;
            const sy = actor.homeY + (Math.random() - 0.5) * 3.4;
            const [wx, wy] = pushOutOfTower(sx, sy);
            actor.speed = 9.5;
            actor.waypoints = [[wx, wy]];
          }
        }
      } else {
        playerMoved = true;
      }

      if (actor.hopPulse > 0) {
        actor.hopPulse = Math.max(0, actor.hopPulse - dt * 2.8);
      }
      applyActorDom(actor, nowMs);
    });

    if (playerMoved && gs) {
      updateTownGpsSvg(gs);
      const b = getPanBounds();
      const me = pId ? sceneState.actors.get(pId) : null;
      if (me && b.isPortrait && b.maxPanX > 4 && !sceneState.dragActive) {
        const desired = clamp((b.drawW / 2) - (me.x / 100) * b.drawW, -b.maxPanX, b.maxPanX);
        sceneState.portraitPanX += (desired - sceneState.portraitPanX) * Math.min(1, dt * 6);
        syncTownCoverLayout();
      }
    }

    sceneState.actorRaf = requestAnimationFrame(stepActorsFrame);
  }

  function ensureActorLoopRunning() {
    if (!HAS_DOM || sceneState.actorRaf) return;
    if (!sceneState.stageRoot) return;
    sceneState.lastFrameTs = 0;
    sceneState.actorRaf = requestAnimationFrame(stepActorsFrame);
  }

  function stopActorLoop() {
    if (sceneState.actorRaf) {
      cancelAnimationFrame(sceneState.actorRaf);
      sceneState.actorRaf = 0;
    }
    sceneState.lastFrameTs = 0;
    sceneState.keysDown.clear();
  }

  function chefPortraitSrc(chef) {
    const raw = (chef && (chef.powerChefId || chef.portraitId || chef.id)) || 'lola';
    const id = KNOWN_CHEF_IDS.includes(raw) ? raw : 'lola';
    return `./images/chefs/${id}.webp`;
  }

  function dishImageSrc(rec) {
    if (rec && rec.id) {
      const base = String(rec.id).replace(/(_[a-z0-9]+){2}$/i, '');
      // Prefer canonical id when available via helper
      if (sceneState.interactiveCtx && typeof sceneState.interactiveCtx.getDishWebp === 'function') {
        return sceneState.interactiveCtx.getDishWebp(rec);
      }
      return `./images/dishes/${base}.webp`;
    }
    return './images/dishes/rec_banhmi.webp';
  }

  function getMatchListForCard(ctx, chef, card) {
    if (!ctx || !card || typeof ctx.getRecipeMatchesForCard !== 'function') return [];
    try { return ctx.getRecipeMatchesForCard(chef, card) || []; } catch (_) { return []; }
  }

  // ---- RENDER SCENE 1: LIVING 2.5D TOWN MAP ----
  function renderTownScene(ctx, gs) {
    if (!sceneState.townPinsEl || !sceneState.townSvgEl) return;
    const entitiesEl = sceneState.townPinsEl.querySelector('#v25-map-entities');
    if (!entitiesEl) return;
    const p = gs.player;
    const phase = gs.phase || 1;
    const selKey = p.selectedDestination || 'fruit';
    const isClosed = (k) => (gs.closedMarkets || []).includes(k);
    const evDeltaOf = (k) => (typeof ctx.getEventPriceDelta === 'function' ? ctx.getEventPriceDelta(k) : 0);
    const gCost = typeof ctx.getEffectiveGarbageCost === 'function' ? ctx.getEffectiveGarbageCost() : 100;
    const chocVal = typeof ctx.getEffectiveChocolateValue === 'function' ? ctx.getEffectiveChocolateValue() : 500;
    const hasChoc = (p.inventory || []).some(i => i && i.type === 'chocolate');

    // 1. Update live SVG Waypoint Ring + Curved Golden GPS Footpath Arrow from actor's live feet
    sceneState.gpsCacheSig = '';
    updateTownGpsSvg(gs);

    // 2. Render 7 Interactive Shop Building Hit-Zones + Game POI Markers
    const htmlParts = [];
    const compassParts = [];

    for (const key of SHOP_ORDER) {
      const meta = SHOP_MAP_META[key];
      const market = gs.markets && gs.markets[key];
      const closed = isClosed(key);
      const isSelected = phase === 1 && selKey === key;
      const isPlayerHere = phase >= 2 && (p.deliveryMarket || p.currentLocation) === key;

      // Compute quest matches & live stock bubbles
      let firstMatchDish = null;
      let matchCount = 0;
      let hasSpecialBonus = false;
      let stockHtml = '';

      if (key !== 'island' && market) {
        const cards = market.cards || [];
        const orbs = [];
        for (let i = 0; i < cards.length; i++) {
          const c = cards[i];
          if (!c) {
            orbs.push(`<span class="v25-stock-orb is-empty" title="Đã hết hôm nay">·</span>`);
            continue;
          }
          const holder = c.claimedBy && typeof ctx.getClaimHolder === 'function' ? ctx.getClaimHolder(c) : null;
          const matches = !c.claimedBy ? getMatchListForCard(ctx, p, c) : [];
          if (matches.length > 0) {
            matchCount++;
            if (!firstMatchDish) firstMatchDish = matches[0];
          }
          if (key === 'mystery' && !c.claimedBy && ['wine', 'secret_sauce', 'wild', 'chocolate', 'tofu'].includes(c.type)) {
            hasSpecialBonus = true;
          }
          const cls = holder === p
            ? 'is-mine'
            : holder
              ? 'is-rival'
              : c.claimedBy
                ? 'is-empty'
                : matches.length > 0
                  ? 'is-wanted'
                  : '';
          const tip = holder ? `${c.name} (${holder.short || holder.name} đang giữ)` : `${c.name}`;
          orbs.push(`<span class="v25-stock-orb ${cls}" title="${esc(tip)}">${esc(c.emoji || '🍲')}</span>`);
        }
        stockHtml = `<div class="v25-poi-stock">${orbs.join('')}</div>`;
      }

      // Price / status badge
      let priceBadge = '';
      if (key === 'island') {
        priceBadge = `<span class="v25-poi-price is-hub">${gCost === 0 ? 'Rác $0 • Nâng Cấp' : 'Nâng Cấp • Rác'}</span>`;
      } else if (market) {
        const d = evDeltaOf(key);
        const eff = d < 0 ? Math.max(50, market.cost + d) : market.cost + d;
        const saleCls = d < 0 ? ' is-sale' : d > 0 ? ' is-hike' : '';
        priceBadge = `<span class="v25-poi-price${saleCls}">$${eff}</span>`;
      }

      // Quest / Alert floating pointer above shop
      let beaconHtml = '';
      let compassMini = '';
      if (closed) {
        beaconHtml = `<div class="v25-poi-beacon is-closed">🛑 PHONG TỎA VSATTP</div>`;
        compassMini = `<span class="v25-c-badge is-red">🛑</span>`;
      } else if (key === 'island' && hasChoc) {
        beaconHtml = `<div class="v25-poi-beacon is-emerald">🍫 BÁN SÔ-CÔ-LA +$${chocVal}</div>`;
        compassMini = `<span class="v25-c-badge is-green">🍫</span>`;
      } else if (key === 'island' && ((p.garbage || 0) >= 2 || (gCost === 0 && (p.garbage || 0) >= 1))) {
        beaconHtml = `<div class="v25-poi-beacon is-teal">${gCost === 0 ? '♻️ ĐỔ RÁC MIỄN PHÍ!' : `🧹 DỌN ${p.garbage} RÁC`}</div>`;
        compassMini = `<span class="v25-c-badge is-teal">🧹</span>`;
      } else if (matchCount > 0 && firstMatchDish) {
        const shortDish = String(firstMatchDish).split(' ').slice(0, 2).join(' ');
        beaconHtml = `<div class="v25-poi-beacon is-quest">🎯 CẦN CHO ${esc(shortDish.toUpperCase())}!</div>`;
        compassMini = `<span class="v25-c-badge is-gold">🎯</span>`;
      } else if (hasSpecialBonus) {
        beaconHtml = `<div class="v25-poi-beacon is-purple">✨ ĐỒ HIẾM HUYỀN BÍ</div>`;
        compassMini = `<span class="v25-c-badge is-purple">✨</span>`;
      }

      const topCls = key === 'fruit'
        ? ' v25-poi-top-fruit'
        : key === 'carbs'
          ? ' v25-poi-top-carbs'
          : key === 'island'
            ? ' v25-poi-top-island'
            : key === 'dairy'
              ? ' v25-poi-top-dairy'
              : '';

      // Large transparent building click area
      htmlParts.push(`
        <button type="button" class="v25-building-hit ${isSelected ? 'is-targeted' : ''} ${closed ? 'is-closed' : ''}"
          data-shop-key="${key}"
          style="left:${meta.hit[0]}%; top:${meta.hit[1]}%;"
          aria-label="Chọn ${esc(meta.short)}"></button>
        <div class="v25-shop-poi${topCls}${isSelected ? ' is-targeted' : ''}${isPlayerHere ? ' is-here' : ''}${closed ? ' is-closed' : ''}"
          data-shop-key="${key}"
          style="left:${meta.poi[0]}%; top:${meta.poi[1]}%; --accent:${meta.accent};">
          ${beaconHtml}
          <div class="v25-poi-signboard">
            <span class="v25-poi-name">${meta.icon} ${esc(meta.short)}</span>
            ${priceBadge}
          </div>
          ${stockHtml}
        </div>
      `);

      compassParts.push(`
        <button type="button" class="v25-compass-btn${isSelected || isPlayerHere ? ' is-active' : ''}"
          data-compass-key="${key}" title="${esc(meta.short)}">
          <span>${meta.icon}</span>
          ${compassMini}
        </button>
      `);
    }

    // 3. Sync ALL Active Chefs (4–8 players) into Persistent Animated 2.5D Character Models
    const chefs = typeof ctx.allChefs === 'function' ? ctx.allChefs() : [p, ...(gs.rivals || [])];
    const activeIds = new Set();
    const byLoc = {};
    chefs.forEach(c => {
      if (!c) return;
      activeIds.add(String(c.id));
      const loc = c.currentLocation && SHOP_MAP_META[c.currentLocation] ? c.currentLocation : 'island';
      if (!byLoc[loc]) byLoc[loc] = [];
      byLoc[loc].push(c);
    });

    // Remove stale actors (e.g., player changed roster on new game)
    sceneState.actors.forEach((act, id) => {
      if (!activeIds.has(id)) {
        act.el?.remove();
        sceneState.actors.delete(id);
      }
    });

    const readyIds = new Set([
      ...((typeof ctx.getPhase1ReadyIds === 'function' ? ctx.getPhase1ReadyIds() : []) || []).map(String),
      ...((window.__hpvnRivalMeta && Array.isArray(window.__hpvnRivalMeta.dialReady) ? window.__hpvnRivalMeta.dialReady : []) || []).map(String),
    ]);

    Object.entries(byLoc).forEach(([loc, list]) => {
      list.forEach((chef, idx) => {
        const isMe = chef === p || chef.id === p.id;
        const [tx, ty] = getActorTargetPos(loc, idx);
        const existed = sceneState.actors.has(String(chef.id));
        const actor = ensureActorDom(chef, isMe, tx, ty);
        if (!actor) return;

        const isP1Ready = phase === 1 && readyIds.has(String(chef.id));
        actor.el.classList.toggle('is-p1-ready', isP1Ready);

        // If location changed (e.g. Wok Away, Day transition, Online sync), walk smoothly along streets!
        if (existed && actor.lastLoc !== loc) {
          actor.lastLoc = loc;
          walkActorToShop(chef.id, loc, { clusterIdx: idx, speed: 34 });
        }

        let speech = '';
        if (phase === 1) {
          if (isMe) {
            if (isP1Ready) {
              speech = '✓ Đã bấm ĐI CHỢ! ⏳';
            } else {
              const targetMeta = SHOP_MAP_META[selKey];
              speech = targetMeta ? `Đi ${targetMeta.short}! 🛵` : '';
            }
          } else {
            if (isP1Ready) {
              speech = '✓ Đã vào chợ!';
            } else if (actor.moving && chef.selectedDestination && SHOP_MAP_META[chef.selectedDestination]) {
              const bm = SHOP_MAP_META[chef.selectedDestination];
              speech = `${bm.icon} Chạy ${bm.short}! 🏃`;
            } else if (actor.speechEl && actor.speechEl.style.display !== 'none' && actor.speechEl.textContent && !actor.speechEl.textContent.includes('🏃')) {
              speech = actor.speechEl.textContent;
            }
          }
        } else if (!isMe && phase === 2 && chef.currentLocation === p.currentLocation && loc !== 'island') {
          speech = 'Tranh mua nè! ⚔️';
        }
        setActorSpeech(actor, speech);
      });
    });

    sceneState.gpsCacheSig = '';
    updateTownGpsSvg(gs);
    ensureActorLoopRunning();

    // If user clicked "Xem Phố" while in Phase 2, show a convenient floating return-to-stall pill
    if (phase === 2 && sceneState.phase2GlanceMap) {
      const curMeta = SHOP_MAP_META[p.deliveryMarket || p.currentLocation] || SHOP_MAP_META.chop;
      htmlParts.push(`
        <button type="button" class="v25-back-to-stall-btn" id="v25-btn-return-stall">
          ↩️ Quay Lại ${curMeta.icon} ${esc(curMeta.short)}
        </button>
      `);
    }

    entitiesEl.innerHTML = htmlParts.join('');
    if (sceneState.compassEl) {
      sceneState.compassEl.innerHTML = compassParts.join('');
    }

    // Bind shop click events -> walk player character directly to that shop along Saigon streets!
    entitiesEl.querySelectorAll('[data-shop-key]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sceneState.dragMoved || sceneState.goCountdownActive) return;
        if (typeof ctx.isPhase1CountdownActive === 'function' && ctx.isPhase1CountdownActive()) return;
        const key = el.getAttribute('data-shop-key');
        if (phase === 1 && typeof ctx.onSelectMarket === 'function') {
          if (ctx.onSelectMarket(key) === false) return;
          audioAPI.play('dial');
          walkActorToShop(p.id, key, { speed: 34 });
          panTownToShop(key);
        } else if (phase === 2 && key === (p.deliveryMarket || p.currentLocation)) {
          sceneState.phase2GlanceMap = false;
          syncBoardOverlays();
        }
      });
    });

    const retBtn = entitiesEl.querySelector('#v25-btn-return-stall');
    if (retBtn) {
      retBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        sceneState.phase2GlanceMap = false;
        syncBoardOverlays();
      });
    }

    if (sceneState.compassEl) {
      sceneState.compassEl.querySelectorAll('[data-compass-key]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (sceneState.goCountdownActive) return;
          if (typeof ctx.isPhase1CountdownActive === 'function' && ctx.isPhase1CountdownActive()) return;
          const key = btn.getAttribute('data-compass-key');
          panTownToShop(key);
          if (phase === 1 && typeof ctx.onSelectMarket === 'function') {
            if (ctx.onSelectMarket(key) === false) return;
            audioAPI.play('dial');
            walkActorToShop(p.id, key, { speed: 34 });
          }
        });
      });
    }

    if (!sceneState.portraitPanAutoInit) {
      sceneState.portraitPanAutoInit = true;
      panTownToShop(selKey);
    } else {
      syncTownCoverLayout();
    }
  }

  // ---- RENDER SCENE 2: BESPOKE 2.5D STALL COUNTER (ZERO CARDS!) ----
  function renderStallScene(ctx, gs) {
    if (!sceneState.stallStageEl || !sceneState.stallBgEl) return;
    const p = gs.player;
    const shopKey = p.deliveryMarket || p.currentLocation || 'fruit';
    const meta = SHOP_MAP_META[shopKey] || SHOP_MAP_META.fruit;
    const market = gs.markets && gs.markets[shopKey];
    if (!market) return;

    // Swap backdrop image smoothly to exact stall's painted art
    const targetSrc = SCENE_ASSETS.stalls[shopKey] || SCENE_ASSETS.stalls.chop;
    if (sceneState.stallBgEl.getAttribute('src') !== targetSrc) {
      sceneState.stallBgEl.setAttribute('src', targetSrc);
    }

    const isClosed = (gs.closedMarkets || []).includes(shopKey);
    const evDelta = typeof ctx.getEventPriceDelta === 'function' ? ctx.getEventPriceDelta(shopKey) : 0;
    const effBase = evDelta < 0 ? Math.max(50, market.cost + evDelta) : market.cost + evDelta;

    // Check rivals sharing this stall
    const rivalsHere = (gs.rivals || []).filter(r => r && r.currentLocation === shopKey);
    const isRegular = shopKey !== 'island' && shopKey !== 'mystery';
    const canWokAway = isRegular && rivalsHere.length > 0
      && typeof ctx.canUseWokAway === 'function' && ctx.canUseWokAway();
    const hasSurcharge = isRegular && rivalsHere.length > 0
      && typeof ctx.hasSurchargePower === 'function' && ctx.hasSurchargePower();
    const deliveryMarkets = typeof ctx.getDeliveryOptions === 'function' ? ctx.getDeliveryOptions() : null;

    // 1. TOP AWNING BEAM: Centered Carved Indochine Signboard + Compact Rival Duel Chip (Zero overlap with left rival rail!)
    let rivalDuelHtml = '';
    if (shopKey !== 'island' && rivalsHere.length > 0) {
      const leadRival = rivalsHere[0];
      const moreCount = rivalsHere.length > 1 ? ` +${rivalsHere.length - 1}` : '';
      rivalDuelHtml = `
        <div class="v25-counter-rival" title="${esc(leadRival.name)} đang đứng chung sạp cạnh tranh nguyên liệu">
          <img class="v25-counter-rival-sprite" src="${chefSpriteSrc(leadRival)}" alt="${esc(leadRival.name)}" onerror="this.src='${chefPortraitSrc(leadRival)}'"/>
          <div class="v25-counter-rival-meta">
            <span class="v25-duel-badge">⚔️ TRANH SẠP${moreCount}</span>
            <span class="v25-rival-quote">${esc(leadRival.short || leadRival.name)}</span>
          </div>
          ${canWokAway ? `<button type="button" class="v25-wok-btn" id="v25-btn-wok">🔥 Đuổi Chợ</button>` : ''}
        </div>
      `;
    }

    let deliveryHtml = '';
    if (deliveryMarkets && deliveryMarkets.length > 0) {
      deliveryHtml = `
        <div class="v25-delivery-bar">
          <span class="v25-deliv-lbl">🛵 Giao Hàng:</span>
          ${deliveryMarkets.map(dk => {
            const dm = SHOP_MAP_META[dk];
            const active = dk === shopKey;
            return `<button type="button" class="v25-deliv-chip${active ? ' is-active' : ''}" data-deliv-key="${dk}">${dm.icon} ${esc(dm.short)}</button>`;
          }).join('')}
        </div>
      `;
    }

    const priceChipHtml = shopKey !== 'island'
      ? `<span class="v25-sign-price${evDelta < 0 ? ' is-sale' : evDelta > 0 ? ' is-hike' : ''}">$${effBase}</span>`
      : '';
    const surchargeBadgeHtml = hasSurcharge
      ? `<span class="v25-sign-perk" title="Cô Ba thu thêm $50 mỗi lượt đối thủ mua tại sạp này">💰 +$50/lượt</span>`
      : '';

    // 2. CENTER WOODEN COUNTER ITEMS — AAA 2.5D PAINTED SPRITES ON WOVEN BAMBOO TRAYS!
    let counterHtml = '';
    if (isClosed && shopKey !== 'island') {
      counterHtml = `
        <div class="v25-closed-barricade">
          <div class="v25-closed-tape">🛑 PHONG TỎA VSATTP • TẠM ĐÓNG CỬA TRỌN VÒNG NÀY 🛑</div>
          <div class="v25-closed-sub">Không ai mua được thực phẩm ở sạp này hôm nay. Bạn vẫn có thể Trao Đổi hoặc tung Chiêu Trò ở thanh dưới!</div>
        </div>
      `;
    } else if (shopKey === 'island') {
      const gCount = p.garbage || 0;
      const gCost = typeof ctx.getEffectiveGarbageCost === 'function' ? ctx.getEffectiveGarbageCost() : 100;
      const aCost = typeof ctx.getEffectiveActionCost === 'function' ? ctx.getEffectiveActionCost() : 200;
      const cVal = typeof ctx.getEffectiveChocolateValue === 'function' ? ctx.getEffectiveChocolateValue() : 500;
      const chocCount = (p.inventory || []).filter(i => i && i.type === 'chocolate').length;
      const dumpCount = (gs.dumpster || []).length;
      const upgCount = (p.upgrades || []).length;

      counterHtml = `
        <div class="v25-island-stations">
          <div class="v25-hub-station ${gCount > 0 ? 'is-hot' : ''}">
            <div class="v25-hub-tag ${gCost === 0 ? 'is-green' : gCount > 0 ? 'is-red' : 'is-muted'}">${gCost === 0 ? '♻️ ĐỔ RÁC $0' : `🗑️ ${gCount} túi rác`}</div>
            <div class="v25-platter-vis is-hub">
              ${gCount > 0 ? '<div class="v25-platter-aura is-red"></div>' : ''}
              <div class="v25-bamboo-tray is-hub"></div>
              ${renderFoodArtHtml(PROP_ART.trash, '🧹', 'Dọn Rác Bếp')}
            </div>
            <div class="v25-platter-plate">
              <div class="v25-item-name">Dọn Rác Bếp</div>
              <div class="v25-hub-btns">
                <button type="button" class="v25-buy-pill is-red" data-hub="dispose1" ${gCount > 0 && p.money >= gCost ? '' : 'disabled'}>Đổ 1 · $${gCost}</button>
                ${gCount > 1 ? `<button type="button" class="v25-buy-pill is-amber" data-hub="disposeAll" ${p.money >= gCount * gCost ? '' : 'disabled'}>Sạch · $${gCount * gCost}</button>` : ''}
              </div>
              ${gCount > 0 && p.money >= gCost ? '<span class="v25-prox-key">Space</span>' : ''}
            </div>
          </div>

          <div class="v25-hub-station">
            <div class="v25-hub-tag is-amber">🛠️ ${upgCount}/4 Trang Bị</div>
            <div class="v25-platter-vis is-hub">
              <div class="v25-platter-aura is-gold"></div>
              <div class="v25-bamboo-tray is-hub"></div>
              ${renderFoodArtHtml(PROP_ART.upgrade, '🔥', 'Nâng Cấp Bếp')}
            </div>
            <div class="v25-platter-plate is-gold">
              <div class="v25-item-name">Nâng Cấp Bếp</div>
              <button type="button" class="v25-buy-pill is-amber" data-hub="upgrade">🛠️ Mở Cửa Hàng</button>
              <span class="v25-prox-key">Space</span>
            </div>
          </div>

          <div class="v25-hub-station">
            <div class="v25-hub-tag is-purple">⚡ 1 lần/ngày</div>
            <div class="v25-platter-vis is-hub">
              <div class="v25-platter-aura is-purple"></div>
              <div class="v25-bamboo-tray is-hub"></div>
              ${renderFoodArtHtml(PROP_ART.action, '⚡', 'Học Chiêu Trò')}
            </div>
            <div class="v25-platter-plate is-purple">
              <div class="v25-item-name">Học Chiêu Trò</div>
              <button type="button" class="v25-buy-pill is-purple" data-hub="action">✨ Lấy Chiêu · $${aCost}</button>
              <span class="v25-prox-key">Space</span>
            </div>
          </div>

          <div class="v25-hub-station ${chocCount > 0 ? 'is-hot' : ''}">
            <div class="v25-hub-tag ${chocCount > 0 ? 'is-green' : 'is-muted'}">${chocCount > 0 ? `🍫 Có ${chocCount} hộp!` : 'Cần Sô-cô-la'}</div>
            <div class="v25-platter-vis is-hub">
              ${chocCount > 0 ? '<div class="v25-platter-aura is-green"></div>' : ''}
              <div class="v25-bamboo-tray is-hub"></div>
              ${renderFoodArtHtml(PROP_ART.choc, '🍫', 'Bán Đặc Sản')}
            </div>
            <div class="v25-platter-plate${chocCount > 0 ? ' is-green' : ''}">
              <div class="v25-item-name">Bán Đặc Sản</div>
              <button type="button" class="v25-buy-pill" data-hub="choc" ${chocCount > 0 ? '' : 'disabled'}>💰 Bán +$${cVal}</button>
              ${chocCount > 0 ? '<span class="v25-prox-key">Space</span>' : ''}
            </div>
          </div>

          <div class="v25-hub-station">
            <div class="v25-hub-tag is-teal">♻️ ${dumpCount} món · $0</div>
            <div class="v25-platter-vis is-hub">
              <div class="v25-bamboo-tray is-hub"></div>
              ${renderFoodArtHtml(PROP_ART.dumpster, '🧺', 'Khay Đồ Bỏ')}
            </div>
            <div class="v25-platter-plate">
              <div class="v25-item-name">Khay Đồ Bỏ</div>
              <button type="button" class="v25-buy-pill is-teal" data-hub="dumpster">♻️ Nhặt Miễn Phí</button>
              <span class="v25-prox-key">Space</span>
            </div>
          </div>
        </div>
      `;
    } else {
      // 3 Painterly 2.5D Ingredient Trays + 1 Covered Woven Bamboo Mystery Basket
      const platters = (market.cards || []).map((card, idx) => {
        if (!card) {
          return `
            <div class="v25-platter-slot is-empty">
              <div class="v25-slot-tag-row"><span class="v25-float-tag is-muted">HẾT HÀNG</span></div>
              <div class="v25-platter-vis"><div class="v25-bamboo-tray is-dim"></div><span class="v25-food-ico" style="opacity:0.2">🍽️</span></div>
              <div class="v25-platter-plate is-dim"><div class="v25-item-name" style="opacity:0.55">Trống hôm nay</div></div>
            </div>
          `;
        }
        const holder = card.claimedBy && typeof ctx.getClaimHolder === 'function' ? ctx.getClaimHolder(card) : null;
        const neededBy = getMatchListForCard(ctx, p, card);
        const artUrl = ingredientSpriteSrc(card);

        if (card.claimedBy && !holder) {
          return `
            <div class="v25-platter-slot is-empty">
              <div class="v25-slot-tag-row"><span class="v25-float-tag is-muted">ĐÃ BÁN</span></div>
              <div class="v25-platter-vis"><div class="v25-bamboo-tray is-dim"></div><div class="v25-food-dim">${renderFoodArtHtml(artUrl, card.emoji, card.name)}</div></div>
              <div class="v25-platter-plate is-dim"><div class="v25-item-name" style="opacity:0.55">${esc(card.name)}</div></div>
            </div>
          `;
        }
        if (holder === p) {
          return `
            <div class="v25-platter-slot is-owned">
              <div class="v25-slot-tag-row"><span class="v25-float-tag is-green">✓ ĐÃ BỎ GIỎ</span></div>
              <div class="v25-platter-vis">
                <div class="v25-platter-aura is-green"></div>
                <div class="v25-bamboo-tray"></div>
                ${renderFoodArtHtml(artUrl, card.emoji, card.name)}
                <div class="v25-owned-stamp">✓</div>
              </div>
              <div class="v25-platter-plate is-green"><div class="v25-item-name">${esc(card.name)}</div><div class="v25-owned-sub">Đã mua · $${card.claimedBy.baseCost || card.cost}</div></div>
            </div>
          `;
        }
        if (holder) {
          const base = card.claimedBy.baseCost || card.cost;
          const isLocked = !!(card.claimedBy.fromAuction || card.claimedBy.locked);
          return `
            <div class="v25-platter-slot ${isLocked ? 'is-locked' : 'is-contested'}" data-slot-idx="${idx}"${isLocked ? '' : ' data-slot-action="snatch"'}>
              <div class="v25-slot-tag-row"><span class="v25-float-tag is-red">${isLocked ? '🔒 ĐÃ CHỐT' : `⚔️ ${esc((holder.short || holder.name).toUpperCase())} GIỮ`}</span></div>
              <div class="v25-platter-vis">
                <div class="v25-platter-aura is-red"></div>
                <div class="v25-bamboo-tray"></div>
                ${renderFoodArtHtml(artUrl, card.emoji, card.name)}
                <div class="v25-rival-lock"><img src="${chefPortraitSrc(holder)}" alt="${esc(holder.name)}"/></div>
              </div>
              <div class="v25-platter-plate is-red">
                <div class="v25-item-name">${esc(card.name)}</div>
                ${isLocked
                  ? `<div class="v25-owned-sub" style="color:#fca5a5">🔒 ${esc(holder.short || holder.name)}</div>`
                  : `<button type="button" class="v25-buy-pill is-red" data-slot-idx="${idx}" data-slot-action="snatch">⚔️ TRANH · $${base + 50}</button>`}
                ${isLocked ? '' : '<span class="v25-prox-key">Space</span>'}
              </div>
            </div>
          `;
        }

        const cost = typeof ctx.getCardCostFor === 'function' ? ctx.getCardCostFor(p, card, shopKey, false) : card.cost;
        const shortDish = neededBy.length ? String(neededBy[0]).split(' ').slice(0, 2).join(' ') : '';
        // AAA Visual Clarity: ONLY float high-signal tags (Quest Needed or Special) — NO redundant "Hàng tươi" clutter!
        const tagHtml = neededBy.length
          ? `<span class="v25-float-tag is-gold">🎯 CẦN CHO ${esc(shortDish.toUpperCase())}</span>`
          : card.special
            ? `<span class="v25-float-tag is-purple">✨ ĐẶC BIỆT</span>`
            : '';
        const discountSpan = cost !== card.cost ? ` <s style="opacity:0.65;font-weight:700">$${card.cost}</s>` : '';
        const canAfford = (p.money || 0) >= cost;

        return `
          <div class="v25-platter-slot ${neededBy.length ? 'is-wanted' : ''}${canAfford ? '' : ' is-cant-afford'}" data-slot-idx="${idx}" data-slot-action="buy">
            <div class="v25-slot-tag-row">${tagHtml}</div>
            <div class="v25-platter-vis">
              ${neededBy.length ? '<div class="v25-sunbeam"></div><div class="v25-platter-aura is-gold"></div>' : ''}
              <div class="v25-bamboo-tray${neededBy.length ? ' is-gold' : ''}"></div>
              ${renderFoodArtHtml(artUrl, card.emoji, card.name)}
            </div>
            <div class="v25-platter-plate${neededBy.length ? ' is-gold' : ''}">
              <div class="v25-item-name">${esc(card.name)}</div>
              ${card.special ? `<div class="v25-item-special">${esc(card.special)}</div>` : ''}
              <button type="button" class="v25-buy-pill${neededBy.length ? ' is-gold-cta' : ''}" data-slot-idx="${idx}" data-slot-action="buy"><svg class="v25-btn-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h2l1.6 7h7.2l1.2-5H4.8"/><circle cx="6.5" cy="13" r="1.1" fill="currentColor"/><circle cx="11.5" cy="13" r="1.1" fill="currentColor"/></svg> BỎ GIỎ · $${cost}${discountSpan}</button>
              <span class="v25-prox-key">Space</span>
            </div>
          </div>
        `;
      }).join('');

      // 4th Object: Painted Covered Bamboo Mystery Basket
      const shelfRem = typeof market.shelfCount === 'number'
        ? market.shelfCount
        : (Array.isArray(market.shelf) ? market.shelf.length : (market.shelfDeck || []).length);
      const shelfCost = typeof ctx.getCardCostFor === 'function' ? ctx.getCardCostFor(p, { cost: market.cost, name: '' }, shopKey, true) : market.cost;
      const basketHtml = `
        <div class="v25-platter-slot is-basket-slot"${shelfRem > 0 ? ' data-slot-action="shelf"' : ''}>
          <div class="v25-slot-tag-row"><span class="v25-float-tag is-purple">🧺 GIỎ BÍ MẬT · CÒN ${shelfRem}</span></div>
          <div class="v25-platter-vis">
            <div class="v25-platter-aura is-purple"></div>
            <div class="v25-bamboo-tray is-purple"></div>
            ${renderFoodArtHtml(PROP_ART.basket, '🧺', 'Giỏ Bí Mật')}
          </div>
          <div class="v25-platter-plate is-purple">
            <div class="v25-item-name">Giỏ Bí Mật</div>
            <div class="v25-item-special">Ngẫu nhiên • Không bị tranh</div>
            <button type="button" class="v25-buy-pill is-amber" data-slot-action="shelf" ${shelfRem > 0 ? '' : 'disabled'}>${shelfRem > 0 ? `✨ MỞ GIỎ · $${shelfCost}` : 'HẾT ĐỒ'}</button>
            ${shelfRem > 0 ? '<span class="v25-prox-key">Space</span>' : ''}
          </div>
        </div>
      `;
      counterHtml = `<div class="v25-counter-goods">${platters}${basketHtml}</div>`;
    }

    const p2Ratio = typeof ctx.getPhase2TimerRatio === 'function' ? ctx.getPhase2TimerRatio() : 1;
    const p2Urgent = typeof ctx.isPhase2TimerUrgent === 'function' ? !!ctx.isPhase2TimerUrgent() : false;
    sceneState.stallStageEl.innerHTML = `
      <div class="v25-stall-top-row">
        <div class="v25-stall-sign-wrap">
          <div class="v25-stall-sign" style="--sign-bg:${meta.bannerBg}; --sign-acc:${meta.accent};">
            <span class="v25-sign-rivet is-l" aria-hidden="true"></span>
            <span class="v25-sign-rivet is-r" aria-hidden="true"></span>
            <div class="v25-stall-sign-ico">${meta.icon}</div>
            <div class="v25-stall-sign-title">${esc(meta.title)}</div>
            ${priceChipHtml}
            ${surchargeBadgeHtml}
            <button type="button" class="v25-glance-map-btn" id="v25-btn-glance-map" title="Nhìn nhanh toàn cảnh khu phố">🗺️ Phố</button>
            <div class="v25-stall-timer-bar" aria-hidden="true"><div class="v25-stall-timer-fill${p2Urgent ? ' is-urgent' : ''}" style="transform:scaleX(${clamp(p2Ratio, 0, 1).toFixed(4)})"></div></div>
          </div>
          ${deliveryHtml}
        </div>
        ${rivalDuelHtml}
      </div>

      ${counterHtml}
    `;
    // Reset proximity cache so .is-prox & [Space] keycap re-apply immediately on fresh DOM nodes
    sceneState.stallProxKey = null;

    // Wire events
    sceneState.stallStageEl.querySelector('#v25-btn-glance-map')?.addEventListener('click', () => {
      sceneState.phase2GlanceMap = true;
      syncBoardOverlays();
    });
    sceneState.stallStageEl.querySelector('#v25-btn-wok')?.addEventListener('click', () => {
      if (typeof ctx.onUseWokAway === 'function') ctx.onUseWokAway();
    });
    sceneState.stallStageEl.querySelectorAll('[data-deliv-key]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (typeof ctx.onSelectDeliveryMarket === 'function') ctx.onSelectDeliveryMarket(btn.getAttribute('data-deliv-key'));
      });
    });

    // Hub buttons -> chef sprints over to that Ben Thanh station before triggering!
    const hubAnchors = { dispose1: 0, disposeAll: 0, upgrade: 1, action: 2, choc: 3, dumpster: 4 };
    const hubArt = { dispose1: PROP_ART.trash, disposeAll: PROP_ART.trash, upgrade: PROP_ART.upgrade, action: PROP_ART.action, choc: PROP_ART.choc, dumpster: PROP_ART.dumpster };
    sceneState.stallStageEl.querySelectorAll('[data-hub]').forEach(btn => {
      btn.addEventListener('click', () => {
        const h = btn.getAttribute('data-hub');
        const colIdx = hubAnchors[h] ?? 2;
        dashStallPlayerTo(getStallSlotAnchorX(colIdx, true), hubArt[h] || '✨', () => {
          if (h === 'dispose1' && ctx.onDisposeGarbage) ctx.onDisposeGarbage(1);
          else if (h === 'disposeAll' && ctx.onDisposeGarbage) ctx.onDisposeGarbage('all');
          else if (h === 'upgrade' && ctx.onBuyHub) ctx.onBuyHub('upgrade');
          else if (h === 'action' && ctx.onBuyHub) ctx.onBuyHub('action');
          else if (h === 'choc' && ctx.onSellChocolate) ctx.onSellChocolate();
          else if (h === 'dumpster' && ctx.onBuyHub) ctx.onBuyHub('dumpster');
        });
      });
    });

    // Platter & Mystery Basket clicks -> chef sprints right up to that platter & grabs!
    sceneState.stallStageEl.querySelectorAll('[data-slot-action]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.currentTarget !== el || el.disabled) return;
        e.stopPropagation();
        const act = el.getAttribute('data-slot-action');
        if (!act || act === 'none') return;
        if (act === 'shelf') {
          dashStallPlayerTo(getStallSlotAnchorX(3, false), PROP_ART.basket, () => {
            if (typeof ctx.onBuyShelf === 'function') ctx.onBuyShelf(shopKey);
          });
          return;
        }
        const idx = Number(el.getAttribute('data-slot-idx'));
        const card = market.cards && market.cards[idx];
        if (!card) return;
        cancelRivalTelegraph(idx);
        dashStallPlayerTo(getStallSlotAnchorX(idx, false), ingredientSpriteSrc(card) || card.emoji || '🍲', () => {
          if (act === 'buy' && typeof ctx.onBuyCounter === 'function') ctx.onBuyCounter(card, idx);
          else if (act === 'snatch' && typeof ctx.onSnatchCounter === 'function') ctx.onSnatchCounter(card, idx);
        });
      });
    });

    // Re-apply any active rival telegraphs after re-render & sync live floor actors + proximity highlight!
    sceneState.stallTelegraphs.forEach((t) => updateTelegraphSlotDom(t.slotIdx, t.elapsedMs / t.durationMs));
    syncStallFloorActors(ctx, gs, shopKey, rivalsHere);
    syncStallProximityDom();
  }

  // ---- RENDER SCENE 3: OVERCOOKED PLAYABLE INDOCHINE KITCHEN ARENA ----
  function renderKitchenScene(ctx, gs) {
    if (!sceneState.kitchenStageEl) return;
    const p = gs.player;
    const maxCook = typeof ctx.getCookLimit === 'function' ? ctx.getCookLimit(p) : 1;
    const cooked = p.cookedToday || 0;
    const activeWoks = getActiveWokCount();
    const limitHit = cooked >= maxCook;
    const rest = typeof ctx.restaurantOf === 'function' ? ctx.restaurantOf(p) : null;

    ensureKitchenStateForDay(gs, maxCook);

    // 1. LEFT: 2 PREP DISH STATIONS
    const shortDishTitle = (name) => {
      const parts = String(name || '').trim().split(/\s+/);
      return parts.length > 3 ? parts.slice(0, 3).join(' ') : parts.join(' ');
    };
    const prepHtml = (p.activeRecipes || []).map((rec) => {
      const addon = typeof ctx.eligibleAddonFor === 'function' ? ctx.eligibleAddonFor(p, rec) : null;
      const useAddon = !!addon && !!(ctx.getAddonFlag && ctx.getAddonFlag(rec.id, !!addon));
      const wokForRec = sceneState.kitchenWoks.find(w => w.status !== 'idle' && w.rec && w.rec.id === rec.id) || null;
      const onWok = !!wokForRec;
      const isWokReady = !!(wokForRec && wokForRec.status === 'ready');
      const isWokServing = !!(wokForRec && wokForRec.status === 'serving');
      const canStart = !limitHit && canStartRecipeOnWok(ctx, p, rec);
      const prev = typeof ctx.previewCookOutcome === 'function' ? ctx.previewCookOutcome(p, rec, useAddon) : { netLikes: rec.likes, addedGarbage: rec.garbage || 1 };
      const missInfo = typeof ctx.getMissingIngredients === 'function' ? ctx.getMissingIngredients(p, rec) : { missing: [], wildCount: 0, tofuUsed: 0 };
      const isSpecialty = rest && rec.cuisine === rest.cuisine;

      const stillMissing = [...(missInfo.missing || [])];
      let wildLeft = missInfo.wildCount || 0;
      const ingDots = (rec.requires || []).map(req => {
        const tpl = typeof ctx.findIngredientTemplate === 'function' ? ctx.findIngredientTemplate(req) : { emoji: '🍲' };
        let have = true;
        const mi = stillMissing.indexOf(req);
        if (mi !== -1) {
          stillMissing.splice(mi, 1);
          if (wildLeft > 0) wildLeft--;
          else have = false;
        }
        const shortName = String(req) === 'Thịt Ba Rọi'
          ? 'Ba Rọi'
          : String(req).split('&')[0].trim().split(' ').slice(0, 2).join(' ');
        const artSrc = ingredientSpriteSrc(req);
        const icoHtml = artSrc
          ? `<img class="v25-ing-mini-art" src="${artSrc}" alt="" decoding="sync"/>`
          : esc(tpl.emoji);
        return `<span class="v25-ing-dot ${have ? 'is-ok' : 'is-miss'}">${have ? '✓' : '✕'} ${icoHtml} ${esc(shortName)}</span>`;
      }).join('');

      const parts = [`${prev.baseLikes}⭐`];
      if (prev.cuisineBonus) parts.push('+1⭐ quán');
      if (prev.addonBonus && addon) parts.push(`+1⭐ ${addon.name.split(' ')[0]}`);
      if (prev.reviewBonus) parts.push(`+${prev.reviewBonus}⭐ 5★`);
      if (prev.cleanCelebrityBonus) parts.push('+1⭐ KOL');
      if (prev.milestoneBonus) parts.push('+1⭐ Mốc 12');
      if (prev.eventGourmetBonus) parts.push('+1⭐ Lễ Hội');
      if (prev.garbagePenalty) parts.push(`−${prev.garbagePenalty}⭐ rác`);
      if (prev.eventCashBonus) parts.push(`+$${prev.eventCashBonus}`);

      const btnLabel = isWokReady
        ? '🔔 CHÍN — BƯNG RA!'
        : isWokServing
          ? '✨ ĐANG BƯNG RA...'
          : onWok
            ? '🔥 ĐANG XÀO...'
            : limitHit
              ? '✓ Xong suất hôm nay'
              : (cooked + activeWoks >= maxCook)
                ? '🔥 Đủ suất bếp'
                : canStart
                  ? `${rec.isGourmet ? '🔥 LÊN CHẢO' : '🍳 LÊN CHẢO'} (+${prev.netLikes}⭐)`
                  : `Thiếu: ${esc((missInfo.missing || []).slice(0, 2).join(', ') || 'nguyên liệu')}`;

      const btnStateCls = isWokReady
        ? 'is-serve-ready'
        : canStart
          ? 'is-ready'
          : onWok
            ? 'is-sizzling'
            : 'is-locked';
      const starPenHtml = prev.garbagePenalty ? `<span class="v25-star-pen" title="Bị trừ do Rác Bếp">−${prev.garbagePenalty}🗑️</span>` : '';

      return `
        <div class="v25-plated-dish v25-prep-card ${rec.isGourmet ? 'is-gourmet' : ''} ${canStart ? 'is-ready' : ''} ${onWok ? 'is-on-wok' : ''} ${isWokReady ? 'is-wok-done' : ''}" data-rec-id="${esc(rec.id)}">
          <div class="v25-prep-top">
            <div class="v25-prep-plate-mini" data-zoom-rec="${esc(rec.id)}" title="Bấm xem chi tiết món ăn">
              <img src="${dishImageSrc(rec)}" alt="${esc(rec.name)}" decoding="sync"/>
            </div>
            <div class="v25-prep-meta">
              <div class="v25-dish-title-row">
                <span>${esc(rec.name)}</span>
                <span class="v25-dish-star-pill">${rec.isGourmet ? '👑 ' : ''}+${prev.netLikes}⭐${starPenHtml}</span>
              </div>
              <div class="v25-dish-ing-row">${ingDots}</div>
              <div class="v25-cook-math">${esc(parts.join(' '))} • +${prev.addedGarbage}🗑️${isSpecialty ? ' • ✨ Quán' : ''}</div>
            </div>
          </div>
          ${addon ? `
            <label class="v25-addon-toggle">
              <input type="checkbox" data-addon-rec="${esc(rec.id)}" ${useAddon ? 'checked' : ''} ${onWok ? 'disabled' : ''} />
              <span>${esc(addon.emoji)} Thêm ${esc(addon.name)} (+1⭐)</span>
            </label>
          ` : ''}
          <button type="button" class="v25-cook-btn ${btnStateCls}"
            ${isWokReady ? `data-serve-wok="${wokForRec.idx}"` : `data-cook-rec="${esc(rec.id)}"`} ${(canStart || isWokReady) ? '' : 'disabled'}>
            ${btnLabel}
          </button>
        </div>
      `;
    }).join('');

    // 2. CENTER: 1 OR 2 CAST-IRON WOK STATIONS
    const woksHtml = sceneState.kitchenWoks.map((w) => {
      const pct = Math.min(100, Math.round(w.progress * 100));
      if (w.status === 'idle') {
        return `
          <div class="v25-wok-station is-idle" data-wok-idx="${w.idx}">
            <span class="v25-wok-label">🔥 CHẢO GANG ${sceneState.kitchenWoks.length > 1 ? `#${w.idx + 1}` : ''}</span>
            <div class="v25-wok-pan">
              <div class="v25-wok-coal"></div>
              <span class="v25-wok-empty-ico">🍳</span>
            </div>
            <div class="v25-wok-hint">Chạm món để nấu<span class="v25-kb-hint"><br/>hoặc nhấn [Space]</span></div>
          </div>
        `;
      }
      const isReady = w.status === 'ready';
      const isLoading = w.status === 'loading';
      const isServing = w.status === 'serving';
      const shortNm = shortDishTitle(w.rec?.name || '');
      const lblText = isReady
        ? '🔔 CHÍN RỒI!'
        : isServing
          ? '✨ ĐANG BƯNG RA'
          : isLoading
            ? `🏃 ${esc(shortNm)}`
            : `🔥 ${esc(shortNm)}`;
      const ctaText = isReady
        ? '🔔 BƯNG RA QUẦY!'
        : isServing
          ? '✨ Đang bưng ra...'
          : isLoading
            ? '🏃 Đang lên chảo...'
            : '🔥 CHẠM<span class="v25-kb-hint"> / SPACE</span>: XÓC CHẢO!';
      return `
        <button type="button" class="v25-wok-station ${isReady || isServing ? 'is-ready' : 'is-cooking'}" data-wok-idx="${w.idx}">
          <span class="v25-wok-label ${isReady || isServing ? 'is-ready' : 'is-hot'}">${lblText}</span>
          <div class="v25-wok-pan ${isReady || isServing ? 'is-ready' : 'is-sizzle'}">
            <div class="v25-wok-flames"></div>
            <img class="v25-wok-dish-img" src="${dishImageSrc(w.rec)}" alt="${esc(w.rec?.name || '')}" decoding="sync"/>
            <span class="v25-wok-pct">${pct}%</span>
          </div>
          <div class="v25-wok-prog-track"><div class="v25-wok-prog-fill" style="width:${pct}%"></div></div>
          <span class="v25-wok-cta ${isReady || isServing ? 'is-ready' : ''}">${ctaText}</span>
        </button>
      `;
    }).join('');

    // 3. RIGHT: GOLDEN SERVING PASS + KITCHEN TRASH COUNTER
    const readyWok = sceneState.kitchenWoks.find(w => w.status === 'ready');
    const passBellSvg = `<svg class="v25-pass-bell-svg" viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="37" rx="18" ry="5" fill="#78350f"/><path d="M10 34c0-9 6-16 14-16s14 7 14 16H10z" fill="url(#passBellG)" stroke="#fef08a" stroke-width="1.8"/><rect x="21" y="13" width="6" height="5" rx="2" fill="#fde047"/><rect x="17" y="11" width="14" height="3.2" rx="1.6" fill="#fef08a"/><rect x="7" y="34" width="34" height="4" rx="2" fill="#b45309"/><defs><linearGradient id="passBellG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="55%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#92400e"/></linearGradient></defs></svg>`;
    const passVisual = readyWok
      ? `<div class="v25-pass-plate"><img class="v25-pass-dish-img" src="${dishImageSrc(readyWok.rec)}" alt="${esc(readyWok.rec?.name || '')}" decoding="sync"/></div>`
      : `<div class="v25-pass-bell">${passBellSvg}</div>`;
    const passHtml = `
      <button type="button" class="v25-serve-pass ${readyWok ? 'is-hot' : ''}" id="v25-btn-serve-pass" ${readyWok ? '' : 'disabled'}>
        <span class="v25-pass-badge">${readyWok ? '🔔 RA MÓN NGAY!' : 'QUẦY RA MÓN'}</span>
        ${passVisual}
        <div class="v25-pass-sub">${readyWok ? `Phục vụ ${esc(readyWok.rec?.name || '')}` : `Đã phục vụ ${cooked}/${maxCook} món`}</div>
        <div class="v25-pass-trash">🗑️ Rác Bếp: <b>${p.garbage || 0}</b> túi</div>
      </button>
    `;

    sceneState.kitchenStageEl.innerHTML = `
      <div class="v25-kitchen-header">
        <span style="font-size:16px;line-height:1;">🔥</span>
        <div>
          <div class="v25-kh-title">BẾP LỬA SÀI GÒN • ${cooked}/${maxCook} MÓN${maxCook === 2 ? ' (🔥 BẾP ĐÔI)' : ''}</div>
          <div class="v25-kh-sub">Chạm món đưa lên Chảo → Bấm Chảo / Space để Xóc Chảo nhanh → Bấm Quầy Ra Món 🔔 ghi ⭐! (Đạt 20⭐ thắng ngay)</div>
        </div>
      </div>
      <div class="v25-kitchen-arena">
        <div class="v25-prep-col">${prepHtml}</div>
        <div class="v25-woks-col ${sceneState.kitchenWoks.length > 1 ? 'is-double' : ''}">${woksHtml}</div>
        <div class="v25-pass-col">${passHtml}</div>
      </div>
    `;

    // Wire Prep -> Wok, Ready Prep -> Serve, Wok -> Toss / Serve, Pass -> Serve, Addon & Zoom
    sceneState.kitchenStageEl.querySelectorAll('[data-serve-wok]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-serve-wok'));
        if (Number.isFinite(idx)) serveWokDish(idx);
      });
    });
    sceneState.kitchenStageEl.querySelectorAll('[data-cook-rec]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.getAttribute('data-cook-rec');
        const rec = (p.activeRecipes || []).find(r => r.id === rid);
        if (!rec) return;
        const addon = typeof ctx.eligibleAddonFor === 'function' ? ctx.eligibleAddonFor(p, rec) : null;
        const useAddon = !!addon && !!(ctx.getAddonFlag && ctx.getAddonFlag(rec.id, !!addon));
        startRecipeOnWok(ctx, gs, rec, useAddon);
      });
    });
    sceneState.kitchenStageEl.querySelectorAll('button.v25-wok-station').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-wok-idx'));
        const w = sceneState.kitchenWoks[idx];
        if (!w) return;
        if (w.status === 'loading' || w.status === 'cooking') tossWok(idx);
        else if (w.status === 'ready') serveWokDish(idx);
      });
    });
    sceneState.kitchenStageEl.querySelector('#v25-btn-serve-pass')?.addEventListener('click', () => {
      const rw = sceneState.kitchenWoks.find(w => w.status === 'ready');
      if (rw) serveWokDish(rw.idx);
    });
    sceneState.kitchenStageEl.querySelectorAll('[data-addon-rec]').forEach(chk => {
      chk.addEventListener('change', () => {
        if (typeof ctx.setAddonFlag === 'function') {
          ctx.setAddonFlag(chk.getAttribute('data-addon-rec'), chk.checked);
        }
        syncBoardOverlays();
      });
    });
    sceneState.kitchenStageEl.querySelectorAll('[data-zoom-rec]').forEach(el => {
      el.addEventListener('click', () => {
        if (typeof ctx.onZoomRecipe === 'function') ctx.onZoomRecipe(el.getAttribute('data-zoom-rec'));
      });
    });

    syncKitchenFloorActor(gs);
  }

  // ---- UNIFIED SYNC CONTROLLER (CALLED BY GAME & HPVN.JS) ----
  function syncBoardOverlays() {
    const root = ensureStageMounted();
    const ctx = sceneState.interactiveCtx;
    if (!root || !ctx || typeof ctx.getGameState !== 'function') return;
    const gs = ctx.getGameState();
    if (!gs || !gs.player) return;

    const phase = gs.phase || 1;
    const shopKey = gs.player.deliveryMarket || gs.player.currentLocation || 'fruit';
    if (phase !== sceneState.lastPhase) {
      sceneState.phase2GlanceMap = false;
      clearAllRivalTelegraphs();
      if (phase !== 1) cancelPhase1GoCountdown();
      sceneState.lastPhase = phase;
    }
    sceneState.lastShopKey = shopKey;

    // Trigger 3-2-1-GO! visual intro once per Day in Online mode (hpvn.js) without touching hpvn.js!
    if (phase === 1 && typeof ctx.isOnlineActive === 'function' && ctx.isOnlineActive()) {
      const lobbyOpen = isDomOverlayVisible(document.getElementById('hpvn-lobby'));
      const dayNum = gs.day || 1;
      if (lobbyOpen) {
        sceneState.onlineLastGoDay = 0;
        if (sceneState.goCountdownActive) cancelPhase1GoCountdown();
      } else if (!document.body.classList.contains('rr-start-open') && sceneState.onlineLastGoDay !== dayNum) {
        sceneState.onlineLastGoDay = dayNum;
        playPhase1GoCountdown(dayNum, () => {
          const myDest = gs.player?.selectedDestination;
          if (myDest && SHOP_MAP_META[myDest]) walkActorToShop(gs.player.id, myDest, { speed: 34 });
          (gs.rivals || []).forEach((rv, i) => {
            if (!rv) return;
            const ringPt = ROUNDABOUT_RING[(i * 2 + dayNum) % ROUNDABOUT_RING.length];
            const act = sceneState.actors.get(String(rv.id));
            if (act && ringPt) {
              act.speed = 28;
              act.waypoints = computeStreetPath(act.x, act.y, ringPt[0], ringPt[1]);
              act.moving = act.waypoints.length > 0;
              setActorSpeech(act, '🛵 Đang chọn chợ...');
            }
          });
          ensureActorLoopRunning();
        });
      }
    } else if (typeof ctx.isOnlineActive === 'function' && !ctx.isOnlineActive()) {
      sceneState.onlineLastGoDay = 0;
    }

    const activeScene = phase === 3
      ? 'kitchen'
      : (phase === 2 && !sceneState.phase2GlanceMap)
        ? 'stall'
        : 'town';

    root.dataset.scene = activeScene;
    root.dataset.phase = String(phase);

    if (activeScene === 'town') {
      renderTownScene(ctx, gs);
    } else if (activeScene === 'stall') {
      renderStallScene(ctx, gs);
    } else {
      renderKitchenScene(ctx, gs);
    }
    ensureActorLoopRunning();
  }

  // ---- BACKWARD-COMPATIBLE VdbAAA STUBS FOR index.html & hpvn.js ----
  function enhanceScene(ctx) {
    sceneState.ctx = ctx || {};
    sceneState.enhanced = true;
    ensureStageMounted();
    return {
      upgradeChefStandee,
      setInteractiveContext,
      updateMarketsRef,
      syncBoardOverlays,
      syncRivalTableProps,
      setActiveMarketTilt,
      focusStage,
      ringServiceBell,
      setPeekMode,
      togglePeekMode,
      isPeekMode,
    };
  }

  function setInteractiveContext(ctx) {
    sceneState.interactiveCtx = ctx || null;
    ensureStageMounted();
    syncBoardOverlays();
  }

  function updateMarketsRef() { syncBoardOverlays(); }
  function upgradeChefStandee() { syncBoardOverlays(); }
  function syncRivalTableProps() {}
  function setActiveMarketTilt() {}

  function focusStage(mode) {
    if (mode === 'overview') {
      sceneState.phase2GlanceMap = false;
    }
    syncBoardOverlays();
  }

  function ringServiceBell() {
    const btn = document.getElementById('btn-tabletop-bell');
    if (btn) vfxAPI.bellRipple(btn);
    audioAPI.play('bell');
  }

  function setPeekMode(enabled) {
    sceneState.peekMode = !!enabled;
    if (HAS_DOM) {
      document.body.classList.toggle('rr-peek-3d', sceneState.peekMode);
      if (sceneState.peekMode && sceneState.stageRoot) {
        sceneState.phase2GlanceMap = true;
        syncBoardOverlays();
      } else if (!sceneState.peekMode) {
        sceneState.phase2GlanceMap = false;
        syncBoardOverlays();
      }
    }
    return sceneState.peekMode;
  }

  function togglePeekMode() { return setPeekMode(!sceneState.peekMode); }
  function isPeekMode() { return !!sceneState.peekMode; }

  // ==========================================
  // 4. PUBLIC API EXPORT
  // ==========================================
  global.VdbAAA = {
    __loaded: true,
    version: '3.2.0-overcooked',
    enhanceScene,
    upgradeChefStandee,
    setInteractiveContext,
    updateMarketsRef,
    syncBoardOverlays,
    syncRivalTableProps,
    setActiveMarketTilt,
    focusStage,
    ringServiceBell,
    setPeekMode,
    togglePeekMode,
    isPeekMode,
    panTownToShop,
    walkActorToShop,
    walkChefsToMarkets,
    playPhase1GoCountdown,
    cancelPhase1GoCountdown,
    isGoCountdownActive,
    launchPhase1GoRush,
    updateStallTimerBar,
    ingredientSpriteSrc,
    telegraphRivalIntent,
    cancelRivalTelegraph,
    clearAllRivalTelegraphs,
    kickRivalFromStall,
    hasActiveWoks,
    flushReadyWoks,
    clearWokForRecipe,
    resetKitchenState,
    tossWok,
    serveWokDish,
    setReducedMotion(flag) {
      reducedMotionOverride = typeof flag === 'boolean' ? flag : null;
    },
    vfx: vfxAPI,
    audio: audioAPI,
  };
})(typeof window !== 'undefined' ? window : globalThis);
