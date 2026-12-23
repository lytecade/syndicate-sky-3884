// ============================================================================
// Syndicate Sky 3884 - Game Logic
// A sci-fi/cyberpunk vertical shooter inspired by 1942
// ============================================================================

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Chasm Color Palette (strict — only these 22 colors)
  // ---------------------------------------------------------------------------
  const C = {
    void:      '#32313b', // darkest charcoal-violet backdrop
    plum:      '#463c5e', // deep shadow / ship undercarriage
    midnight:  '#444774', // fuselage / grid indigo
    violet:    '#5d4776', // armored mid-violet
    cobalt:    '#4c60aa', // wing base / borders
    indigo:    '#5f6ee7', // wing panel / electric blue
    azure:     '#5fa1e7', // highlights / L3 shots
    sky:       '#5fc9e7', // wing accents / L2 shots
    ice:       '#85daeb', // nose / HUD cyan
    aqua:      '#5efdf7', // neon core / shield / L1 shots
    white:     '#ffffff', // pure specular / flash
    orchid:    '#855395', // boss inner armor
    magenta:   '#ab58a8', // shooter / boss hull
    rose:      '#ca60ae', // basic enemy hull
    hotPink:   '#ff5dcc', // danger / enemy shots / markers
    steel:     '#4593a5', // tank armor / turret barrels
    seafoam:   '#4ab9a3', // zigzag outer hull
    emerald:   '#5dc190', // healthy HP bar
    mint:      '#8dd894', // powerup / L4 shots / victory
    coral:     '#f3a787', // fast enemy / thrusters / warning HP
    champagne: '#f5daa7', // fast enemy trim / explosion glow
    yellow:    '#fdfe89', // engine core / combos / life drop
  };

  // ---------------------------------------------------------------------------
  // Canvas constants – dynamic logical resolution normalized around BASE_SIZE
  // ---------------------------------------------------------------------------
  const BASE_SIZE = 800;
  const MIN_LOGICAL_SHORT_SIDE = 480;
  let CW = BASE_SIZE;
  let CH = BASE_SIZE;
  let dpr = 1;
  let initialized = false;

  // ---------------------------------------------------------------------------
  // DOM refs (assigned once after DOMContentLoaded)
  // ---------------------------------------------------------------------------
  let canvas, ctx;
  let hudEl, scoreEl, livesEl, waveEl, powerEl, hudInnerEl, touchHintEl;
  let waveBannerEl, waveBannerMainEl, waveBannerSubEl, comboEl;
  let lastWaveBannerKey = '';
  let lastWaveBannerAlpha = '';
  let lastComboKey = '';
  let startScreen, gameOverScreen, pauseOverlay, victoryScreen;
  let muteBtn, pauseBtn;

  // ---------------------------------------------------------------------------
  // Safe localStorage helpers (with in-memory fallback)
  // ---------------------------------------------------------------------------
  let memoryHighScore = 0;
  let memoryMuted = false;

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // ignore quota / privacy mode errors
    }
  }

  function getHighScore() {
    const raw = safeStorageGet('ss3884_hs');
    if (raw !== null) {
      const parsed = parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        memoryHighScore = Math.max(memoryHighScore, parsed);
      }
    }
    return memoryHighScore;
  }

  function saveHighScore(val) {
    const current = getHighScore();
    const safeVal = Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    if (safeVal > current) {
      memoryHighScore = safeVal;
      safeStorageSet('ss3884_hs', String(safeVal));
      return safeVal;
    }
    return current;
  }

  function loadMutedPref() {
    const raw = safeStorageGet('ss3884_muted');
    if (raw === '1' || raw === 'true') {
      memoryMuted = true;
    } else if (raw === '0' || raw === 'false') {
      memoryMuted = false;
    }
    return memoryMuted;
  }

  function saveMutedPref(muted) {
    memoryMuted = !!muted;
    safeStorageSet('ss3884_muted', memoryMuted ? '1' : '0');
  }

  function isTouchDevice() {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    if (window.matchMedia && window.matchMedia('(pointer: fine) and (hover: hover)').matches) return false;
    return ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  }

  // ---------------------------------------------------------------------------
  // Custom self-contained Web Audio SFX module
  // ---------------------------------------------------------------------------
  const SFX = (() => {
    const MAX_VOICES = 24;
    let audioCtx = null;
    let masterGain = null;
    let compressor = null;
    let noiseBuffer = null;
    let boostGain = null;
    let boostOsc = null;
    let boostNoiseSrc = null;
    let boostActive = false;
    let muted = loadMutedPref();
    let activeVoices = 0;
    const lastPlayTime = Object.create(null);
    const eventCounts = Object.create(null);
    let totalPlays = 0;
    let lastEvent = null;

    function ensureContext() {
      if (audioCtx) return audioCtx;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        audioCtx = new AudioCtx();
        compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-16, audioCtx.currentTime);
        compressor.knee.setValueAtTime(18, audioCtx.currentTime);
        compressor.ratio.setValueAtTime(6, audioCtx.currentTime);
        compressor.attack.setValueAtTime(0.003, audioCtx.currentTime);
        compressor.release.setValueAtTime(0.15, audioCtx.currentTime);

        masterGain = audioCtx.createGain();
        masterGain.gain.setValueAtTime(muted ? 0 : 0.42, audioCtx.currentTime);

        masterGain.connect(compressor);
        compressor.connect(audioCtx.destination);

        // Reusable 1.5s white noise buffer
        const sampleRate = audioCtx.sampleRate;
        const len = Math.floor(sampleRate * 1.5);
        noiseBuffer = audioCtx.createBuffer(1, len, sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      } catch (_) {
        audioCtx = null;
      }
      return audioCtx;
    }

    function unlock() {
      const ac = ensureContext();
      if (!ac) return;
      if (ac.state === 'suspended') {
        try {
          const p = ac.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
    }

    function setMuted(next) {
      muted = !!next;
      saveMutedPref(muted);
      if (masterGain && audioCtx) {
        const now = audioCtx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(masterGain.gain.value, now);
        masterGain.gain.linearRampToValueAtTime(muted ? 0 : 0.42, now + 0.02);
      }
      if (muted) setBoost(false);
    }

    function isMuted() {
      return muted;
    }

    function recordEvent(name) {
      totalPlays++;
      eventCounts[name] = (eventCounts[name] || 0) + 1;
      lastEvent = name;
    }

    function canPlay(name, minGapMs = 0) {
      const nowMs = performance.now();
      if (minGapMs > 0) {
        const prev = lastPlayTime[name] || 0;
        if (nowMs - prev < minGapMs) return false;
      }
      if (activeVoices >= MAX_VOICES) return false;
      lastPlayTime[name] = nowMs;
      return true;
    }

    function trackNode(node) {
      activeVoices++;
      node.onended = () => {
        activeVoices = Math.max(0, activeVoices - 1);
      };
    }

    function playTone(opts) {
      const ac = ensureContext();
      if (!ac || muted || activeVoices >= MAX_VOICES) return;
      const now = ac.currentTime + (opts.delay || 0);
      const dur = opts.duration || 0.1;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = opts.type || 'square';
      osc.frequency.setValueAtTime(opts.freqStart, now);
      if (opts.freqEnd !== undefined) {
        const endFreq = Math.max(20, opts.freqEnd);
        if (opts.linear) {
          osc.frequency.linearRampToValueAtTime(endFreq, now + dur);
        } else {
          osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
        }
      }
      const vol = opts.volume || 0.2;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + (opts.attack || 0.005));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(masterGain);
      trackNode(osc);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    function playNoise(opts) {
      const ac = ensureContext();
      if (!ac || muted || !noiseBuffer || activeVoices >= MAX_VOICES) return;
      const now = ac.currentTime + (opts.delay || 0);
      const dur = opts.duration || 0.18;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ac.createBiquadFilter();
      filter.type = opts.filterType || 'bandpass';
      filter.frequency.setValueAtTime(opts.freqStart || 1000, now);
      if (opts.freqEnd !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), now + dur);
      }
      filter.Q.setValueAtTime(opts.q || 1.2, now);

      const gain = ac.createGain();
      const vol = opts.volume || 0.2;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + (opts.attack || 0.005));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(masterGain);
      trackNode(src);
      const offset = Math.random() * Math.max(0.1, noiseBuffer.duration - dur - 0.05);
      src.start(now, offset, dur + 0.02);
      src.stop(now + dur + 0.02);
    }

    function ensureBoostNodes() {
      const ac = ensureContext();
      if (!ac || boostGain) return;
      boostGain = ac.createGain();
      boostGain.gain.setValueAtTime(0, ac.currentTime);
      boostGain.connect(masterGain);

      boostOsc = ac.createOscillator();
      boostOsc.type = 'sawtooth';
      boostOsc.frequency.setValueAtTime(82, ac.currentTime);
      const oscFilter = ac.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.setValueAtTime(220, ac.currentTime);
      const oscGain = ac.createGain();
      oscGain.gain.setValueAtTime(0.35, ac.currentTime);
      boostOsc.connect(oscFilter);
      oscFilter.connect(oscGain);
      oscGain.connect(boostGain);
      boostOsc.start();

      if (noiseBuffer) {
        boostNoiseSrc = ac.createBufferSource();
        boostNoiseSrc.buffer = noiseBuffer;
        boostNoiseSrc.loop = true;
        const nFilter = ac.createBiquadFilter();
        nFilter.type = 'bandpass';
        nFilter.frequency.setValueAtTime(680, ac.currentTime);
        nFilter.Q.setValueAtTime(0.9, ac.currentTime);
        const nGain = ac.createGain();
        nGain.gain.setValueAtTime(0.28, ac.currentTime);
        boostNoiseSrc.connect(nFilter);
        nFilter.connect(nGain);
        nGain.connect(boostGain);
        boostNoiseSrc.start();
      }
    }

    function setBoost(active) {
      const next = !!active && !muted;
      if (next === boostActive) return;
      boostActive = next;
      const ac = ensureContext();
      if (!ac) return;
      if (next) {
        ensureBoostNodes();
        recordEvent('boost');
      }
      if (!boostGain) return;
      const now = ac.currentTime;
      boostGain.gain.cancelScheduledValues(now);
      boostGain.gain.setValueAtTime(boostGain.gain.value, now);
      boostGain.gain.linearRampToValueAtTime(next ? 0.14 : 0, now + (next ? 0.08 : 0.1));
    }

    function playStart() {
      if (!canPlay('start', 150)) return;
      unlock();
      recordEvent('start');
      playTone({ type: 'square', freqStart: 330, freqEnd: 440, duration: 0.09, volume: 0.16, delay: 0 });
      playTone({ type: 'square', freqStart: 440, freqEnd: 660, duration: 0.09, volume: 0.16, delay: 0.08 });
      playTone({ type: 'triangle', freqStart: 660, freqEnd: 880, duration: 0.2, volume: 0.22, delay: 0.16 });
    }

    function playPlayerFire(powerLevel) {
      if (!canPlay('playerFire', 65)) return;
      recordEvent('playerFire');
      const base = 780 + (powerLevel || 1) * 70;
      playTone({ type: 'square', freqStart: base, freqEnd: 210, duration: 0.065, volume: 0.09 });
      if ((powerLevel || 1) >= 3) {
        playTone({ type: 'sawtooth', freqStart: base * 1.25, freqEnd: 320, duration: 0.055, volume: 0.05, delay: 0.01 });
      }
    }

    function playEnemyHit(isBoss) {
      if (!canPlay('enemyHit', 35)) return;
      recordEvent('enemyHit');
      if (isBoss) {
        playTone({ type: 'square', freqStart: 190, freqEnd: 95, duration: 0.055, volume: 0.1 });
        playNoise({ filterType: 'bandpass', freqStart: 1600, freqEnd: 600, duration: 0.04, volume: 0.08 });
      } else {
        playTone({ type: 'triangle', freqStart: 340, freqEnd: 160, duration: 0.045, volume: 0.08 });
      }
    }

    function playExplosion(enemyType) {
      if (!canPlay('explosion', 40)) return;
      recordEvent('explosion');
      if (enemyType === 'boss') {
        playBossExplosion();
        return;
      }
      const isTank = enemyType === 'tank';
      playNoise({
        filterType: 'lowpass',
        freqStart: isTank ? 1200 : 1800,
        freqEnd: 90,
        duration: isTank ? 0.34 : 0.22,
        volume: isTank ? 0.26 : 0.18,
      });
      playTone({
        type: 'sawtooth',
        freqStart: isTank ? 130 : 180,
        freqEnd: 38,
        duration: isTank ? 0.28 : 0.18,
        volume: isTank ? 0.16 : 0.11,
      });
    }

    function playBossExplosion() {
      if (!canPlay('bossExplosion', 120)) return;
      recordEvent('bossExplosion');
      playNoise({ filterType: 'lowpass', freqStart: 1400, freqEnd: 60, duration: 0.75, volume: 0.34, delay: 0 });
      playNoise({ filterType: 'bandpass', freqStart: 900, freqEnd: 120, duration: 0.5, volume: 0.25, delay: 0.12 });
      playTone({ type: 'sawtooth', freqStart: 140, freqEnd: 28, duration: 0.65, volume: 0.22, delay: 0 });
      playTone({ type: 'square', freqStart: 240, freqEnd: 42, duration: 0.35, volume: 0.14, delay: 0.18 });
    }

    function playCombo(count) {
      if (count !== 3 && count !== 5 && count !== 8 && count !== 10) return;
      if (!canPlay('combo', 120)) return;
      recordEvent('combo');
      const root = count === 10 ? 784 : (count === 8 ? 659 : (count === 5 ? 587 : 523));
      playTone({ type: 'triangle', freqStart: root, freqEnd: root * 1.25, duration: 0.1, volume: 0.15, delay: 0 });
      playTone({ type: 'square', freqStart: root * 1.5, freqEnd: root * 1.5, duration: 0.14, volume: 0.12, delay: 0.06 });
    }

    function playPowerup(type) {
      if (!canPlay('powerup', 80)) return;
      recordEvent('powerup');
      if (type === 'life') {
        playTone({ type: 'triangle', freqStart: 523, duration: 0.09, volume: 0.18, delay: 0 });
        playTone({ type: 'triangle', freqStart: 659, duration: 0.09, volume: 0.18, delay: 0.07 });
        playTone({ type: 'triangle', freqStart: 784, duration: 0.14, volume: 0.2, delay: 0.14 });
      } else if (type === 'shield') {
        playTone({ type: 'sine', freqStart: 440, freqEnd: 880, duration: 0.16, volume: 0.18, delay: 0 });
        playTone({ type: 'triangle', freqStart: 660, freqEnd: 1320, duration: 0.16, volume: 0.12, delay: 0.05 });
      } else {
        playTone({ type: 'square', freqStart: 440, duration: 0.07, volume: 0.12, delay: 0 });
        playTone({ type: 'square', freqStart: 660, duration: 0.07, volume: 0.12, delay: 0.06 });
        playTone({ type: 'square', freqStart: 880, duration: 0.12, volume: 0.15, delay: 0.12 });
      }
    }

    function playShieldBreak() {
      if (!canPlay('shieldBreak', 100)) return;
      recordEvent('shieldBreak');
      playNoise({ filterType: 'highpass', freqStart: 2200, freqEnd: 400, duration: 0.22, volume: 0.22 });
      playTone({ type: 'sawtooth', freqStart: 720, freqEnd: 120, duration: 0.22, volume: 0.16 });
    }

    function playPlayerHit() {
      if (!canPlay('playerHit', 100)) return;
      recordEvent('playerHit');
      playNoise({ filterType: 'lowpass', freqStart: 1500, freqEnd: 80, duration: 0.3, volume: 0.28 });
      playTone({ type: 'sawtooth', freqStart: 260, freqEnd: 55, duration: 0.26, volume: 0.2 });
    }

    function playEnemyShot(isBoss) {
      if (!canPlay('enemyShot', isBoss ? 140 : 90)) return;
      recordEvent('enemyShot');
      if (isBoss) {
        playTone({ type: 'sawtooth', freqStart: 320, freqEnd: 110, duration: 0.12, volume: 0.11 });
      } else {
        playTone({ type: 'square', freqStart: 420, freqEnd: 180, duration: 0.07, volume: 0.07 });
      }
    }

    function playWaveClear() {
      if (!canPlay('waveClear', 300)) return;
      recordEvent('waveClear');
      const notes = [392, 523, 659, 784];
      notes.forEach((n, i) => {
        playTone({ type: 'triangle', freqStart: n, duration: 0.14, volume: 0.16, delay: i * 0.07 });
      });
    }

    function playBossWarning() {
      if (!canPlay('bossWarning', 400)) return;
      recordEvent('bossWarning');
      for (let i = 0; i < 3; i++) {
        playTone({ type: 'sawtooth', freqStart: 180, freqEnd: 110, duration: 0.18, volume: 0.18, delay: i * 0.22 });
      }
    }

    function playVictory() {
      if (!canPlay('victory', 300)) return;
      recordEvent('victory');
      const notes = [523, 659, 784, 1047, 784, 1047];
      const delays = [0, 0.1, 0.2, 0.32, 0.48, 0.58];
      const durs = [0.12, 0.12, 0.14, 0.2, 0.12, 0.35];
      notes.forEach((n, i) => {
        playTone({ type: 'triangle', freqStart: n, duration: durs[i], volume: 0.2, delay: delays[i] });
      });
    }

    function playGameOver() {
      if (!canPlay('gameOver', 300)) return;
      recordEvent('gameOver');
      const notes = [392, 349, 311, 220];
      notes.forEach((n, i) => {
        playTone({ type: 'sawtooth', freqStart: n, freqEnd: n * 0.92, duration: 0.22, volume: 0.16, delay: i * 0.14 });
      });
    }

    function playUiToggle(on) {
      if (!canPlay('uiToggle', 50)) return;
      unlock();
      recordEvent('uiToggle');
      playTone({ type: 'square', freqStart: on ? 660 : 440, freqEnd: on ? 880 : 330, duration: 0.06, volume: 0.12 });
    }

    function getStats() {
      return {
        ctxState: audioCtx ? audioCtx.state : 'uninitialized',
        muted,
        totalPlays,
        activeVoices,
        eventCounts: { ...eventCounts },
        lastEvent,
        boostActive,
      };
    }

    return {
      unlock,
      setMuted,
      isMuted,
      setBoost,
      playStart,
      playPlayerFire,
      playEnemyHit,
      playExplosion,
      playBossExplosion,
      playCombo,
      playPowerup,
      playShieldBreak,
      playPlayerHit,
      playEnemyShot,
      playWaveClear,
      playBossWarning,
      playVictory,
      playGameOver,
      playUiToggle,
      getStats,
    };
  })();

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  const MAX_WAVE = 25;
  const MAX_PARTICLES = 350;
  const FIXED_STEP = 1000 / 60;
  let lastFrameTime = 0;
  let accumulator = 0;
  let state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover' | 'victory'
  let score = 0;
  let lives = 3;
  let wave = 1;
  let waveTimer = 0;
  let enemiesPerWave = 6;
  let enemiesSpawned = 0;
  let enemiesDefeated = 0;
  let waveDelay = 0;
  let screenShake = 0;
  let comboCount = 0;
  let comboTimer = 0;
  let bossActive = false;
  let bossSpawnedForWave = false;
  let bossDefeatedBanner = false;
  let endScreenTime = 0;

  // ---------------------------------------------------------------------------
  // Player
  // ---------------------------------------------------------------------------
  const player = {
    x: CW / 2,
    y: CH - 100,
    w: 48,
    h: 48,
    speed: 5,
    boosting: false,
    fireRate: 10,
    fireTimer: 0,
    invincible: 0,
    powerLevel: 1,
    shieldEnergy: 0,
  };

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  const STICK_MAX_RADIUS = 50;
  const STICK_KNOB_RADIUS = 20;
  const STICK_DEADZONE = 4;
  const FIRE_BTN_RADIUS = 38;

  const keys = {};
  let touchFiring = false;

  const leftTouch = {
    active: false,
    id: null,
    originX: 0,
    originY: 0,
    currentX: 0,
    currentY: 0,
    knobX: 0,
    knobY: 0,
    dx: 0,
    dy: 0,
    alpha: 0,
  };

  const rightTouch = {
    active: false,
    touchIds: new Set(),
    x: 0,
    y: 0,
    alpha: 0,
    pulse: 0,
    tapQueued: false,
  };

  // ---------------------------------------------------------------------------
  // Game arrays
  // ---------------------------------------------------------------------------
  let stars = [];
  let gridLines = [];
  let bullets = [];
  let enemies = [];
  let enemyBullets = [];
  let particles = [];
  let powerups = [];
  let explosions = [];
  let bossBullets = [];

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------
  function init() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');

    hudEl = document.getElementById('hud');
    scoreEl = document.getElementById('score');
    livesEl = document.getElementById('lives');
    waveEl = document.getElementById('wave');
    powerEl = document.getElementById('power');
    hudInnerEl = document.getElementById('hud-inner');
    waveBannerEl = document.getElementById('waveBanner');
    waveBannerMainEl = document.getElementById('waveBannerMain');
    waveBannerSubEl = document.getElementById('waveBannerSub');
    comboEl = document.getElementById('comboDisplay');
    touchHintEl = document.querySelector('.touch-controls-hint');
    startScreen = document.getElementById('startScreen');
    gameOverScreen = document.getElementById('gameOver');
    pauseOverlay = document.getElementById('pauseOverlay');
    victoryScreen = document.getElementById('victoryScreen');
    muteBtn = document.getElementById('muteBtn');
    pauseBtn = document.getElementById('pauseBtn');

    scaleCanvas();
    player.x = CW / 2;
    player.y = Math.max(player.h / 2 + 10, CH - 100);

    rebuildStarfield();
    rebuildGridLines();
    initialized = true;

    syncHudState();
    updateMuteBtn();
    updatePauseBtn();
    updateUI();
    exposeDebug();

    setupInput();
    setupTouch();

    window.addEventListener('resize', scaleCanvas);
    window.addEventListener('orientationchange', () => {
      scaleCanvas();
      setTimeout(scaleCanvas, 120);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', scaleCanvas);
    }

    requestAnimationFrame(gameLoop);
  }

  function updateMuteBtn() {
    if (!muteBtn) return;
    const muted = SFX.isMuted();
    muteBtn.textContent = muted ? 'MUTE' : 'SFX';
    muteBtn.classList.toggle('muted', muted);
    muteBtn.setAttribute('aria-pressed', String(muted));
  }

  function updateComboPosition() {
    if (!comboEl) return;
    let topPx = 56;
    let rightPx = 24;
    if (hudInnerEl && hudEl && !hudEl.classList.contains('hidden')) {
      const hudRect = hudInnerEl.getBoundingClientRect();
      if (hudRect.height > 0) {
        topPx = Math.round(hudRect.bottom + 8);
      }
    }
    if (canvas) {
      const canvasRect = canvas.getBoundingClientRect();
      if (canvasRect.width > 0) {
        const insetRight = Math.max(0, window.innerWidth - canvasRect.right);
        rightPx = Math.round(insetRight + Math.max(16, Math.min(28, canvasRect.width * 0.03)));
      }
    }
    comboEl.style.top = topPx + 'px';
    comboEl.style.right = rightPx + 'px';
  }

  function syncActionOverlays() {
    if (waveBannerEl && waveBannerMainEl && waveBannerSubEl) {
      const showWave = (state === 'playing' || state === 'paused') && waveDelay > 0 && waveDelay < 70;
      if (!showWave) {
        if (lastWaveBannerKey !== 'hidden') {
          waveBannerEl.classList.add('hidden');
          waveBannerEl.style.opacity = '';
          lastWaveBannerKey = 'hidden';
          lastWaveBannerAlpha = '';
        }
      } else {
        const mainText = bossDefeatedBanner ? 'BOSS DEFEATED!' : ('WAVE ' + wave + ' CLEAR');
        const mainClass = bossDefeatedBanner ? 'banner-boss-defeated' : 'banner-clear';
        let subText = '';
        let subClass = 'hidden';

        if (!bossActive) {
          if (wave % 5 === 0 && !bossSpawnedForWave) {
            const bossCount = getBossCountForWave(wave);
            subText = bossCount > 1
              ? ('⚠ ' + bossCount + ' BOSSES INCOMING ⚠')
              : '⚠ BOSS INCOMING ⚠';
            subClass = 'banner-boss-warning';
          } else if (wave < MAX_WAVE || !bossSpawnedForWave) {
            const nextWave = wave < MAX_WAVE ? wave + 1 : MAX_WAVE;
            subText = 'WAVE ' + nextWave + ' INCOMING';
            subClass = 'banner-incoming';
          }
        }

        const key = mainText + '|' + mainClass + '|' + subText + '|' + subClass;
        if (key !== lastWaveBannerKey) {
          waveBannerMainEl.textContent = mainText;
          waveBannerMainEl.className = mainClass;
          waveBannerSubEl.textContent = subText;
          waveBannerSubEl.className = subClass;
          waveBannerEl.classList.remove('hidden');
          lastWaveBannerKey = key;
        }

        const alpha = Math.min(1, waveDelay / 15, (70 - waveDelay) / 15).toFixed(3);
        if (alpha !== lastWaveBannerAlpha) {
          waveBannerEl.style.opacity = alpha;
          lastWaveBannerAlpha = alpha;
        }
      }
    }

    if (comboEl) {
      const showCombo = (state === 'playing' || state === 'paused') && comboCount > 1;
      if (!showCombo) {
        if (lastComboKey !== 'hidden') {
          comboEl.classList.add('hidden');
          lastComboKey = 'hidden';
        }
      } else {
        const text = 'COMBO x' + Math.min(comboCount, 10);
        if (lastComboKey === 'hidden' || lastComboKey === '') {
          updateComboPosition();
        }
        if (text !== lastComboKey) {
          comboEl.textContent = text;
          comboEl.classList.remove('hidden');
          lastComboKey = text;
        }
      }
    }
  }

  function syncHudState() {
    if (!hudEl) return;
    hudEl.classList.toggle('hidden', state === 'start');
    hudEl.classList.toggle('hud-paused', state === 'paused');
    if (state !== 'start') updateComboPosition();
    syncActionOverlays();
  }

  function updatePauseBtn() {
    if (!pauseBtn) return;
    const paused = state === 'paused';
    pauseBtn.textContent = paused ? '▶' : 'II';
    pauseBtn.classList.toggle('active', paused);
    pauseBtn.setAttribute('aria-pressed', String(paused));
  }

  function toggleMute() {
    const next = !SFX.isMuted();
    SFX.setMuted(next);
    updateMuteBtn();
    if (!next) SFX.playUiToggle(true);
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      SFX.setBoost(false);
      player.boosting = false;
      clearKeys();
      resetTouchState();
      accumulator = 0;
      lastFrameTime = 0;
      if (pauseOverlay) pauseOverlay.classList.remove('hidden');
      syncHudState();
      updatePauseBtn();
      SFX.playUiToggle(false);
    } else if (state === 'paused') {
      state = 'playing';
      accumulator = 0;
      lastFrameTime = 0;
      if (pauseOverlay) pauseOverlay.classList.add('hidden');
      syncHudState();
      updatePauseBtn();
      SFX.playUiToggle(true);
    }
  }

  function clearKeys() {
    for (const k in keys) {
      keys[k] = false;
    }
  }

  function bindHudButton(btn, handler) {
    if (!btn) return;
    const swallow = (e) => {
      e.stopPropagation();
    };
    btn.addEventListener('mousedown', (e) => {
      swallow(e);
      e.preventDefault();
    });
    btn.addEventListener('touchstart', (e) => {
      swallow(e);
    }, { passive: true });
    btn.addEventListener('click', (e) => {
      swallow(e);
      handler();
      btn.blur();
    });
  }

  function exposeDebug() {
    window.__SYNDICATE_DEBUG__ = {
      get state() { return state; },
      get wave() { return wave; },
      get score() { return score; },
      get lives() { return lives; },
      get highScore() { return getHighScore(); },
      get bossActive() { return bossActive; },
      get bossSpawnedForWave() { return bossSpawnedForWave; },
      get screenShake() { return screenShake; },
      get CW() { return CW; },
      get CH() { return CH; },
      get enemyCount() { return enemies.length; },
      get enemies() {
        return enemies.map(e => ({
          type: e.type, x: e.x, y: e.y, w: e.w, h: e.h,
          hp: e.hp, maxHp: e.maxHp, entering: !!e.entering,
        }));
      },
      get bossBullets() {
        return bossBullets.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, life: b.life }));
      },
      get enemyBullets() {
        return enemyBullets.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy }));
      },
      get bulletCount() { return bullets.length; },
      get particleCount() { return particles.length; },
      get player() {
        return {
          x: player.x, y: player.y, w: player.w, h: player.h,
          powerLevel: player.powerLevel, shieldEnergy: player.shieldEnergy,
          invincible: player.invincible, boosting: player.boosting,
          fireTimer: player.fireTimer,
        };
      },
      get audio() { return SFX.getStats(); },
      setWaveForTest(w) {
        wave = Math.max(1, Math.min(MAX_WAVE, Math.floor(w)));
        enemiesPerWave = getEnemiesPerWave(wave);
        enemiesSpawned = 0;
        enemiesDefeated = 0;
        bossActive = false;
        bossSpawnedForWave = false;
        bossDefeatedBanner = false;
        waveDelay = 0;
        enemies = [];
        bossBullets = [];
        enemyBullets = [];
        updateUI();
      },
      triggerBossForTest() {
        if (state !== 'playing') return;
        enemies = [];
        enemiesSpawned = enemiesPerWave;
        bossSpawnedForWave = true;
        waveDelay = 0;
        spawnBoss();
        updateUI();
      },
      spawnEnemyForTest(type, x, y) {
        if (state !== 'playing') return;
        spawnEnemy(type);
        const e = enemies[enemies.length - 1];
        if (x !== undefined) e.x = x;
        if (y !== undefined) e.y = y;
      },
      setPlayerInvincibleForTest(frames) {
        player.invincible = Math.max(0, Math.floor(frames));
      },
      setPlayerLivesForTest(l) {
        lives = Math.max(0, Math.floor(l));
        updateUI();
      },
      setScoreForTest(s) {
        score = Math.max(0, Math.floor(s));
        updateUI();
      },
      damageBossForTest(dmg) {
        enemies.forEach(e => {
          if (e.type === 'boss') e.hp = Math.max(0, e.hp - dmg);
        });
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Starfield & grid helpers
  // ---------------------------------------------------------------------------
  function getTargetStarCount() {
    return Math.max(80, Math.round(150 * (CW * CH) / (BASE_SIZE * BASE_SIZE)));
  }

  function rebuildStarfield() {
    const targetCount = getTargetStarCount();
    stars = [];
    for (let i = 0; i < targetCount; i++) {
      stars.push({
        x: Math.random() * CW,
        y: Math.random() * CH,
        speed: 0.3 + Math.random() * 2.5,
        size: Math.random() < 0.2 ? 3 : (Math.random() < 0.5 ? 2 : 1),
        brightness: Math.random(),
      });
    }
  }

  function rebuildGridLines() {
    gridLines = [];
    for (let y = 0; y < CH; y += 50) {
      gridLines.push({ y: y, speed: 0.8 });
    }
  }

  function remapEntities(oldCW, oldCH, newCW, newCH) {
    const ratioX = newCW / oldCW;
    const ratioY = newCH / oldCH;

    player.x = Math.max(player.w / 2 + 10, Math.min(newCW - player.w / 2 - 10, player.x * ratioX));
    player.y = Math.max(player.h / 2 + 10, Math.min(newCH - player.h / 2 - 10, player.y * ratioY));

    const scalePoint = (obj) => {
      obj.x *= ratioX;
      obj.y *= ratioY;
    };

    bullets.forEach(scalePoint);
    enemyBullets.forEach(scalePoint);
    bossBullets.forEach(scalePoint);
    powerups.forEach(scalePoint);
    particles.forEach(scalePoint);
    explosions.forEach(scalePoint);

    enemies.forEach((e) => {
      scalePoint(e);
      e.x = Math.max(e.w / 2 + 12, Math.min(newCW - e.w / 2 - 12, e.x));
      if (e.type === 'boss') {
        e.targetY = Math.min(100, newCH * 0.2);
        if (!e.entering) {
          e.y = Math.max(60, Math.min(Math.min(180, newCH * 0.35), e.y));
        }
      }
    });

    const targetStars = getTargetStarCount();
    stars.forEach((s) => {
      s.x = (s.x * ratioX) % newCW;
      s.y = (s.y * ratioY) % newCH;
    });
    while (stars.length < targetStars) {
      stars.push({
        x: Math.random() * newCW,
        y: Math.random() * newCH,
        speed: 0.3 + Math.random() * 2.5,
        size: Math.random() < 0.2 ? 3 : (Math.random() < 0.5 ? 2 : 1),
        brightness: Math.random(),
      });
    }
    if (stars.length > targetStars) {
      stars.length = targetStars;
    }

    if (leftTouch.alpha > 0 || leftTouch.active) {
      leftTouch.originX *= ratioX;
      leftTouch.originY *= ratioY;
      leftTouch.currentX *= ratioX;
      leftTouch.currentY *= ratioY;
      leftTouch.knobX *= ratioX;
      leftTouch.knobY *= ratioY;
    }
    if (rightTouch.alpha > 0 || rightTouch.active) {
      rightTouch.x *= ratioX;
      rightTouch.y *= ratioY;
    }

    rebuildGridLines();
  }

  // ---------------------------------------------------------------------------
  // Canvas scaling — dynamic resolution & aspect ratio to fit viewport
  // ---------------------------------------------------------------------------
  function scaleCanvas() {
    const vpW = window.visualViewport ? window.visualViewport.width : window.innerWidth;
    const vpH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const margin = Math.min(vpW, vpH) < 600 ? 4 : 12;
    const displayW = Math.max(200, Math.floor(vpW - margin));
    const displayH = Math.max(200, Math.floor(vpH - margin));
    const aspect = displayW / displayH;

    let newCW, newCH;
    if (aspect >= 1) {
      newCH = Math.max(MIN_LOGICAL_SHORT_SIDE, Math.round(BASE_SIZE / Math.sqrt(aspect)));
      newCW = Math.round(newCH * aspect);
    } else {
      newCW = Math.max(MIN_LOGICAL_SHORT_SIDE, Math.round(BASE_SIZE * Math.sqrt(aspect)));
      newCH = Math.round(newCW / aspect);
    }

    const oldCW = CW;
    const oldCH = CH;
    CW = newCW;
    CH = newCH;

    canvas.style.width = displayW + 'px';
    canvas.style.height = displayH + 'px';

    const cssContentW = canvas.clientWidth || Math.max(1, displayW - 4);
    const cssContentH = canvas.clientHeight || Math.max(1, displayH - 4);
    const MAX_CANVAS_PIXELS = 8000000;
    const rawDpr = Math.min(window.devicePixelRatio || 1, 3);
    const areaAtRawDpr = cssContentW * cssContentH * rawDpr * rawDpr;
    dpr = areaAtRawDpr > MAX_CANVAS_PIXELS
      ? Math.sqrt(MAX_CANVAS_PIXELS / (cssContentW * cssContentH))
      : rawDpr;
    canvas.width = Math.max(1, Math.round(cssContentW * dpr));
    canvas.height = Math.max(1, Math.round(cssContentH * dpr));

    if (initialized && (oldCW !== newCW || oldCH !== newCH)) {
      remapEntities(oldCW, oldCH, newCW, newCH);
    }
    updateComboPosition();
  }

  // ---------------------------------------------------------------------------
  // Input handlers
  // ---------------------------------------------------------------------------
  function setupInput() {
    window.addEventListener('keydown', (e) => {
      SFX.unlock();

      if (e.code === 'ArrowUp' || e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
          e.code === 'Space' || e.code === 'KeyZ') {
        e.preventDefault();
      }

      if (e.code === 'KeyM' && !e.repeat) {
        toggleMute();
        return;
      }

      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat &&
          (state === 'playing' || state === 'paused')) {
        togglePause();
        return;
      }

      keys[e.code] = true;

      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
        if (state === 'start') {
          startGame();
        } else if ((state === 'gameover' || state === 'victory') &&
                   performance.now() - endScreenTime >= 500) {
          restartGame();
        }
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    window.addEventListener('blur', () => {
      clearKeys();
      player.boosting = false;
      SFX.setBoost(false);
    });

    document.addEventListener('visibilitychange', () => {
      clearKeys();
      resetTouchState();
      player.boosting = false;
      SFX.setBoost(false);
      accumulator = 0;
      lastFrameTime = 0;
      if (document.hidden && state === 'playing') {
        togglePause();
      }
    });

    document.getElementById('restartBtn').addEventListener('click', (e) => {
      SFX.unlock();
      restartGame();
      e.currentTarget.blur();
    });

    const victoryRestartBtn = document.getElementById('victoryRestartBtn');
    if (victoryRestartBtn) {
      victoryRestartBtn.addEventListener('click', (e) => {
        SFX.unlock();
        restartGame();
        e.currentTarget.blur();
      });
    }

    const resumeBtn = document.getElementById('resumeBtn');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', (e) => {
        SFX.unlock();
        if (state === 'paused') togglePause();
        e.currentTarget.blur();
      });
    }

    document.getElementById('startBtn').addEventListener('click', (e) => {
      SFX.unlock();
      startGame();
      e.currentTarget.blur();
    });

    bindHudButton(muteBtn, toggleMute);
    bindHudButton(pauseBtn, togglePause);
  }

  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? CW / rect.width : 1;
    const scaleY = rect.height > 0 ? CH / rect.height : 1;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  function resetTouchState() {
    leftTouch.active = false;
    leftTouch.id = null;
    leftTouch.dx = 0;
    leftTouch.dy = 0;
    leftTouch.alpha = 0;
    leftTouch.knobX = leftTouch.originX;
    leftTouch.knobY = leftTouch.originY;

    rightTouch.active = false;
    rightTouch.touchIds.clear();
    rightTouch.alpha = 0;
    rightTouch.pulse = 0;
    rightTouch.tapQueued = false;
    touchFiring = false;
  }

  function startLeftStick(id, x, y) {
    leftTouch.active = true;
    leftTouch.id = id;
    leftTouch.originX = x;
    leftTouch.originY = y;
    leftTouch.currentX = x;
    leftTouch.currentY = y;
    leftTouch.knobX = x;
    leftTouch.knobY = y;
    leftTouch.dx = 0;
    leftTouch.dy = 0;
    leftTouch.alpha = 1;
  }

  function updateLeftStick(x, y) {
    leftTouch.currentX = x;
    leftTouch.currentY = y;

    let rawDx = x - leftTouch.originX;
    let rawDy = y - leftTouch.originY;
    let dist = Math.hypot(rawDx, rawDy);

    // Floating stick origin follows long drags so reversing direction responds immediately
    if (dist > STICK_MAX_RADIUS) {
      const excess = dist - STICK_MAX_RADIUS;
      leftTouch.originX += (rawDx / dist) * excess;
      leftTouch.originY += (rawDy / dist) * excess;
      leftTouch.originX = Math.max(20, Math.min(CW / 2 - 10, leftTouch.originX));
      leftTouch.originY = Math.max(20, Math.min(CH - 20, leftTouch.originY));
      rawDx = x - leftTouch.originX;
      rawDy = y - leftTouch.originY;
      dist = Math.hypot(rawDx, rawDy);
    }

    if (dist > STICK_MAX_RADIUS && dist > 0) {
      leftTouch.knobX = leftTouch.originX + (rawDx / dist) * STICK_MAX_RADIUS;
      leftTouch.knobY = leftTouch.originY + (rawDy / dist) * STICK_MAX_RADIUS;
    } else {
      leftTouch.knobX = x;
      leftTouch.knobY = y;
    }

    if (dist > STICK_DEADZONE && dist > 0) {
      const mag = Math.min(1, (dist - STICK_DEADZONE) / (STICK_MAX_RADIUS - STICK_DEADZONE));
      leftTouch.dx = (rawDx / dist) * mag;
      leftTouch.dy = (rawDy / dist) * mag;
    } else {
      leftTouch.dx = 0;
      leftTouch.dy = 0;
    }
  }

  function endLeftStick() {
    leftTouch.active = false;
    leftTouch.id = null;
    leftTouch.dx = 0;
    leftTouch.dy = 0;
    leftTouch.knobX = leftTouch.originX;
    leftTouch.knobY = leftTouch.originY;
  }

  function startRightFire(id, x, y) {
    rightTouch.touchIds.add(id);
    rightTouch.active = true;
    rightTouch.x = x;
    rightTouch.y = y;
    rightTouch.alpha = 1;
    rightTouch.pulse = 0;
    rightTouch.tapQueued = true;
    touchFiring = true;
  }

  function endRightFire(id) {
    rightTouch.touchIds.delete(id);
    if (rightTouch.touchIds.size === 0) {
      rightTouch.active = false;
      touchFiring = false;
    }
  }

  function setupTouch() {
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', handleTouchEnd, { passive: false });

    let mouseDownZone = null;

    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || state !== 'playing') return;
      const pos = getCanvasCoords(e.clientX, e.clientY);
      if (pos.x < CW / 2) {
        if (!leftTouch.active) {
          mouseDownZone = 'left';
          startLeftStick('mouse', pos.x, pos.y);
        }
      } else {
        mouseDownZone = 'right';
        startRightFire('mouse', pos.x, pos.y);
      }
    });

    canvas.addEventListener('mousemove', (e) => {
      if (!mouseDownZone || state !== 'playing') return;
      const pos = getCanvasCoords(e.clientX, e.clientY);
      if (mouseDownZone === 'left' && leftTouch.active && leftTouch.id === 'mouse') {
        updateLeftStick(pos.x, pos.y);
      } else if (mouseDownZone === 'right' && rightTouch.touchIds.has('mouse')) {
        rightTouch.x = Math.max(CW / 2 + 10, pos.x);
        rightTouch.y = pos.y;
      }
    });

    const endMouseControl = () => {
      if (!mouseDownZone) return;
      if (mouseDownZone === 'left' && leftTouch.active && leftTouch.id === 'mouse') {
        endLeftStick();
      } else if (mouseDownZone === 'right' && rightTouch.touchIds.has('mouse')) {
        endRightFire('mouse');
      }
      mouseDownZone = null;
    };

    canvas.addEventListener('mouseup', endMouseControl);
    canvas.addEventListener('mouseleave', endMouseControl);
    window.addEventListener('mouseup', endMouseControl);
    window.addEventListener('blur', () => {
      mouseDownZone = null;
      resetTouchState();
    });

    // Also handle click for the start screen on mobile
    startScreen.addEventListener('touchstart', (e) => {
      e.preventDefault();
      SFX.unlock();
      startGame();
    }, { passive: false });

    gameOverScreen.addEventListener('touchstart', (e) => {
      if (e.target.id === 'restartBtn' || e.target.closest('#restartBtn')) return;
      e.preventDefault();
    }, { passive: false });

    if (victoryScreen) {
      victoryScreen.addEventListener('touchstart', (e) => {
        if (e.target.id === 'victoryRestartBtn' || e.target.closest('#victoryRestartBtn')) return;
        e.preventDefault();
      }, { passive: false });
    }
  }

  function handleTouchStart(e) {
    e.preventDefault();
    SFX.unlock();
    if (state === 'start') { startGame(); return; }
    if (state !== 'playing') return;

    const list = e.changedTouches || e.touches;
    if (!list) return;

    for (let i = 0; i < list.length; i++) {
      const touch = list[i];
      const pos = getCanvasCoords(touch.clientX, touch.clientY);
      const id = touch.identifier !== undefined ? touch.identifier : 0;

      if (pos.x < CW / 2) {
        if (!leftTouch.active) {
          startLeftStick(id, pos.x, pos.y);
        }
      } else {
        startRightFire(id, pos.x, pos.y);
      }
    }
  }

  function handleTouchMove(e) {
    e.preventDefault();
    if (state !== 'playing') return;

    const list = e.changedTouches || e.touches;
    if (!list) return;

    for (let i = 0; i < list.length; i++) {
      const touch = list[i];
      const pos = getCanvasCoords(touch.clientX, touch.clientY);
      const id = touch.identifier !== undefined ? touch.identifier : 0;

      if (leftTouch.active && (leftTouch.id === id || touch.identifier === undefined)) {
        updateLeftStick(pos.x, pos.y);
      } else if (rightTouch.touchIds.has(id)) {
        rightTouch.x = Math.max(CW / 2 + 10, pos.x);
        rightTouch.y = pos.y;
      }
    }
  }

  function handleTouchEnd(e) {
    e.preventDefault();

    const list = e.changedTouches;
    if (list && list.length > 0) {
      for (let i = 0; i < list.length; i++) {
        const touch = list[i];
        const id = touch.identifier !== undefined ? touch.identifier : 0;
        if (leftTouch.active && leftTouch.id === id) {
          endLeftStick();
        }
        if (rightTouch.touchIds.has(id)) {
          endRightFire(id);
        }
      }
    }

    if (e.touches) {
      const activeIds = new Set();
      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        activeIds.add(t.identifier !== undefined ? t.identifier : 0);
      }
      if (leftTouch.active && !activeIds.has(leftTouch.id)) {
        endLeftStick();
      }
      for (const id of Array.from(rightTouch.touchIds)) {
        if (!activeIds.has(id)) {
          endRightFire(id);
        }
      }
    } else if (!list || list.length === 0) {
      endLeftStick();
      for (const id of Array.from(rightTouch.touchIds)) {
        endRightFire(id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Game state management
  // ---------------------------------------------------------------------------
  function startGame() {
    if (state !== 'start') return;
    SFX.unlock();
    resetTouchState();
    clearKeys();
    accumulator = 0;
    lastFrameTime = 0;
    state = 'playing';
    syncHudState();
    startScreen.classList.add('hidden');
    if (touchHintEl && isTouchDevice()) touchHintEl.classList.remove('hidden');
    updateUI();
    updatePauseBtn();
    SFX.playStart();
  }

  function restartGame() {
    SFX.unlock();
    resetTouchState();
    clearKeys();
    SFX.setBoost(false);
    accumulator = 0;
    lastFrameTime = 0;
    score = 0;
    lives = 3;
    wave = 1;
    waveTimer = 0;
    waveDelay = 0;
    screenShake = 0;
    enemiesPerWave = getEnemiesPerWave(1);
    enemiesSpawned = 0;
    enemiesDefeated = 0;
    comboCount = 0;
    comboTimer = 0;
    bossActive = false;
    bossSpawnedForWave = false;
    bossDefeatedBanner = false;
    player.x = CW / 2;
    player.y = Math.max(player.h / 2 + 10, CH - 100);
    player.boosting = false;
    player.invincible = 60;
    player.powerLevel = 1;
    player.fireTimer = 0;
    player.shieldEnergy = 0;
    bullets = [];
    enemies = [];
    enemyBullets = [];
    particles = [];
    powerups = [];
    explosions = [];
    bossBullets = [];
    gameOverScreen.classList.add('hidden');
    if (pauseOverlay) pauseOverlay.classList.add('hidden');
    if (victoryScreen) victoryScreen.classList.add('hidden');
    if (touchHintEl && isTouchDevice()) touchHintEl.classList.remove('hidden');
    state = 'playing';
    syncHudState();
    updateUI();
    updatePauseBtn();
    SFX.playStart();
  }

  function triggerGameOver() {
    if (state === 'gameover' || state === 'victory') return;
    state = 'gameover';
    syncHudState();
    endScreenTime = performance.now();
    player.boosting = false;
    SFX.setBoost(false);
    clearKeys();
    resetTouchState();
    const hs = saveHighScore(score);
    gameOverScreen.classList.remove('hidden');
    if (pauseOverlay) pauseOverlay.classList.add('hidden');
    if (touchHintEl) touchHintEl.classList.add('hidden');
    document.getElementById('finalScore').textContent = 'SCORE: ' + score.toLocaleString();
    document.getElementById('finalWave').textContent = 'WAVE REACHED: ' + wave;
    document.getElementById('highScoreText').textContent = 'HIGH SCORE: ' + hs.toLocaleString();
    updateUI();
    updatePauseBtn();
    SFX.playGameOver();
  }

  function triggerVictory() {
    if (state === 'gameover' || state === 'victory') return;
    state = 'victory';
    syncHudState();
    endScreenTime = performance.now();
    player.boosting = false;
    SFX.setBoost(false);
    clearKeys();
    resetTouchState();
    const hs = saveHighScore(score);
    if (victoryScreen) victoryScreen.classList.remove('hidden');
    if (pauseOverlay) pauseOverlay.classList.add('hidden');
    if (touchHintEl) touchHintEl.classList.add('hidden');
    const vs = document.getElementById('victoryScore');
    const vw = document.getElementById('victoryWave');
    const vhs = document.getElementById('victoryHighScore');
    if (vs) vs.textContent = 'SCORE: ' + score.toLocaleString();
    if (vw) vw.textContent = 'WAVE REACHED: ' + wave;
    if (vhs) vhs.textContent = 'HIGH SCORE: ' + hs.toLocaleString();
    updateUI();
    updatePauseBtn();
    SFX.playVictory();
  }

  // ---------------------------------------------------------------------------
  // Enemy spawning
  // ---------------------------------------------------------------------------
  function getEnemiesPerWave(w) {
    return 6 + w * 3;
  }

  function pickEnemyType(w) {
    const weighted = [
      { type: 'basic', weight: w <= 5 ? 3 : Math.max(1, 7 - w) },
    ];
    if (w >= 2) weighted.push({ type: 'fast', weight: w <= 5 ? 3 : 3 + Math.floor((w - 5) / 2) });
    if (w >= 3) weighted.push({ type: 'tank', weight: w <= 5 ? 3 : 3 + Math.floor((w - 4) / 2) });
    if (w >= 4) weighted.push({ type: 'shooter', weight: w <= 5 ? 3 : 3 + Math.floor((w - 4) / 2) });
    if (w >= 5) weighted.push({ type: 'zigzag', weight: w <= 5 ? 3 : 3 + Math.floor((w - 5) / 2) });

    const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
    let r = Math.random() * totalWeight;
    for (let i = 0; i < weighted.length; i++) {
      r -= weighted[i].weight;
      if (r <= 0) return weighted[i].type;
    }
    return weighted[weighted.length - 1].type;
  }

  function getBossCountForWave(w) {
    if (w % 5 !== 0) return 0;
    if (w >= 25) return 3;
    if (w >= 15) return 2;
    return 1;
  }

  function spawnEnemy(forcedType) {
    const type = forcedType || pickEnemyType(wave);
    const margin = 50;
    const speedMult = Math.min(2.0, 1 + (wave - 1) * 0.045);

    const base = {
      x: margin + Math.random() * (CW - margin * 2),
      y: -40,
      w: 36,
      h: 36,
      type: type,
      hp: wave >= 16 ? 3 : (wave >= 7 ? 2 : 1),
      speed: 1.5 * speedMult,
      score: 100,
      moveTimer: Math.random() * Math.PI * 2,
      movePhase: Math.random() * Math.PI * 2,
      fireTimer: Math.floor(Math.random() * 60),
      fireRate: 120,
      flashTimer: 0,
    };

    switch (type) {
      case 'fast':
        Object.assign(base, {
          speed: 2.8 * speedMult, w: 28, h: 28,
          hp: wave >= 18 ? 3 : (wave >= 8 ? 2 : 1), score: 150,
          movePattern: 'sine',
        });
        break;
      case 'tank':
        Object.assign(base, {
          speed: 0.7 * speedMult, w: 48, h: 48,
          hp: 3 + Math.floor(wave / 2), score: 300,
          movePattern: 'straight',
        });
        break;
      case 'shooter':
        Object.assign(base, {
          speed: 1.0 * speedMult, w: 40, h: 40,
          hp: 2 + Math.floor((wave - 1) / 3), score: 250,
          movePattern: 'sine',
          fireRate: Math.max(32, 110 - wave * 4),
        });
        break;
      case 'zigzag':
        Object.assign(base, {
          speed: 1.4 * speedMult, w: 32, h: 32,
          hp: 2 + Math.floor((wave - 1) / 4), score: 200,
          movePattern: 'zigzag',
        });
        break;
    }

    base.maxHp = base.hp;
    enemies.push(base);
  }

  function spawnBoss() {
    bossActive = true;
    SFX.playBossWarning();
    const count = Math.max(1, getBossCountForWave(wave));
    const bossHp = 20 + wave * 6;
    const baseTargetY = Math.min(100, CH * 0.2);

    for (let i = 0; i < count; i++) {
      let spawnX = CW / 2;
      let targetY = baseTargetY;
      if (count === 2) {
        spawnX = i === 0 ? CW * 0.3 : CW * 0.7;
      } else if (count === 3) {
        spawnX = i === 0 ? CW * 0.22 : (i === 1 ? CW * 0.5 : CW * 0.78);
        targetY = i === 1 ? Math.max(65, baseTargetY - 20) : baseTargetY + 15;
      }

      const boss = {
        x: spawnX,
        y: -80 - i * 35,
        w: 120,
        h: 80,
        type: 'boss',
        hp: bossHp,
        maxHp: bossHp,
        speed: 0.5 + Math.min(0.6, wave * 0.025),
        score: 2000 + wave * 500,
        moveTimer: (i * Math.PI * 2) / count,
        movePattern: 'boss',
        phase: i % 3,
        phaseTimer: 0,
        fireTimer: Math.floor((i * 14) / count),
        fireRate: Math.max(20, 36 - Math.floor(wave * 0.6)) + (count - 1) * 10,
        flashTimer: 0,
        entering: true,
        targetY: targetY,
      };
      enemies.push(boss);
    }
  }

  function bossBulletLife(speed) {
    return Math.ceil(Math.hypot(CW, CH) / Math.max(1, speed)) + 80;
  }

  // ---------------------------------------------------------------------------
  // Particles & effects
  // ---------------------------------------------------------------------------
  function spawnParticles(x, y, color, count, spread, life) {
    const baseLife = life || 25;
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) {
        particles.shift();
      }
      const pLife = baseLife + Math.random() * baseLife;
      particles.push({
        x, y,
        vx: (Math.random() - 0.5) * spread,
        vy: (Math.random() - 0.5) * spread,
        life: pLife,
        maxLife: pLife,
        color: color,
        size: 1.5 + Math.random() * 4,
      });
    }
  }

  function spawnExplosion(x, y, big) {
    const colors = [C.white, C.yellow, C.champagne, C.coral, C.hotPink, C.rose];
    const count = big ? 40 : 15;
    const spread = big ? 10 : 6;
    colors.forEach(c => spawnParticles(x, y, c, count / colors.length, spread));
    explosions.push({
      x, y,
      radius: big ? 60 : 25,
      maxRadius: big ? 60 : 25,
      progress: 0,
      color: C.coral,
    });
  }

  // ---------------------------------------------------------------------------
  // Collision detection
  // ---------------------------------------------------------------------------
  function collides(a, b) {
    const aw = a.w / 2, ah = a.h / 2;
    const bw = b.w / 2, bh = b.h / 2;
    return a.x - aw < b.x + bw &&
      a.x + aw > b.x - bw &&
      a.y - ah < b.y + bh &&
      a.y + ah > b.y - bh;
  }

  // ---------------------------------------------------------------------------
  // Player hit
  // ---------------------------------------------------------------------------
  function playerHit() {
    if (player.invincible > 0) return;
    if (player.shieldEnergy > 0) {
      player.shieldEnergy = 0;
      player.invincible = 30;
      spawnParticles(player.x, player.y, C.aqua, 20, 8);
      SFX.playShieldBreak();
      return;
    }
    lives--;
    screenShake = 15;
    spawnExplosion(player.x, player.y, false);
    SFX.playPlayerHit();
    player.invincible = 90;
    player.powerLevel = Math.max(1, player.powerLevel - 1);

    if (lives <= 0) {
      triggerGameOver();
    }
  }

  function updateAmbientAndFx() {
    // ---- Particles ----
    particles = particles.filter(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.95;
      p.vy *= 0.95;
      p.life--;
      return p.life > 0;
    });

    // ---- Explosions ----
    explosions = explosions.filter(e => {
      e.progress += 0.05;
      return e.progress < 1;
    });

    // ---- Starfield ----
    const starSpeedMult = (state === 'playing' && player.boosting) ? 2.5 : 1;
    stars.forEach(s => {
      s.y += s.speed * starSpeedMult;
      if (s.y > CH) {
        s.y = 0;
        s.x = Math.random() * CW;
      }
    });

    // ---- Grid lines ----
    gridLines.forEach(g => {
      g.y += g.speed * starSpeedMult;
      if (g.y > CH) g.y -= CH;
    });

    // ---- Screen shake decay ----
    if (screenShake > 0) screenShake *= 0.85;
    if (screenShake < 0.5) screenShake = 0;
  }

  // ---------------------------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------------------------
  function update() {
    if (state === 'start' || state === 'gameover' || state === 'victory') {
      updateAmbientAndFx();
      return;
    }

    if (state !== 'playing') return;

    // ---- Player movement ----
    let moveX = 0;
    let moveY = 0;
    if (keys['ArrowLeft'] || keys['KeyA']) moveX -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) moveX += 1;
    if (keys['ArrowUp'] || keys['KeyW']) moveY -= 1;
    if (keys['ArrowDown'] || keys['KeyS']) moveY += 1;

    player.boosting = !!(keys['ShiftLeft'] || keys['ShiftRight']);
    SFX.setBoost(player.boosting);
    let spd = player.speed * (player.boosting ? 1.8 : 1);

    if (moveX !== 0 || moveY !== 0) {
      if (moveX !== 0 && moveY !== 0) {
        const inv = 1 / Math.SQRT2;
        moveX *= inv;
        moveY *= inv;
      }
      player.x += moveX * spd;
      player.y += moveY * spd;
    }

    // Touch movement — virtual analog stick on left side
    if (leftTouch.active) {
      const rawDx = leftTouch.currentX - leftTouch.originX;
      const rawDy = leftTouch.currentY - leftTouch.originY;
      const dist = Math.hypot(rawDx, rawDy);
      if (dist > STICK_DEADZONE) {
        const normMag = Math.min(1, (dist - STICK_DEADZONE) / (STICK_MAX_RADIUS - STICK_DEADZONE));
        const moveSpeed = spd * 1.25 * normMag;
        player.x += (rawDx / dist) * moveSpeed;
        player.y += (rawDy / dist) * moveSpeed;
      }
    }

    // Touch control indicator fade & pulse animations
    if (leftTouch.active) {
      leftTouch.alpha = 1;
    } else if (leftTouch.alpha > 0) {
      leftTouch.alpha = Math.max(0, leftTouch.alpha - 0.08);
    }

    if (rightTouch.active) {
      rightTouch.alpha = 1;
      rightTouch.pulse = Math.min(1, rightTouch.pulse + 0.07);
      if (rightTouch.pulse >= 1) rightTouch.pulse = 0;
    } else {
      if (rightTouch.pulse < 1) {
        rightTouch.pulse = Math.min(1, rightTouch.pulse + 0.08);
      }
      if (rightTouch.alpha > 0) {
        rightTouch.alpha = Math.max(0, rightTouch.alpha - 0.07);
      }
    }

    // Clamp player to bounds
    player.x = Math.max(player.w / 2 + 10, Math.min(CW - player.w / 2 - 10, player.x));
    player.y = Math.max(player.h / 2 + 10, Math.min(CH - player.h / 2 - 10, player.y));

    if (player.invincible > 0) player.invincible--;

    // Combo timer decay
    if (comboTimer > 0) {
      comboTimer--;
      if (comboTimer <= 0) comboCount = 0;
    }

    // ---- Firing ----
    if (player.fireTimer > 0) player.fireTimer--;
    const firing = keys['Space'] || keys['KeyZ'] || touchFiring || rightTouch.active || rightTouch.tapQueued;
    if (firing) {
      if (rightTouch.tapQueued && player.fireTimer > 4) {
        player.fireTimer = 4;
      }
      if (player.fireTimer <= 0) {
        player.fireTimer = player.fireRate;
        rightTouch.tapQueued = false;
        const bSpeed = -12;

        // Center shot
        bullets.push({ x: player.x, y: player.y - player.h / 2, w: 5, h: 16, vx: 0, vy: bSpeed, color: C.aqua });

        if (player.powerLevel >= 2) {
          bullets.push({ x: player.x - 14, y: player.y - player.h / 2 + 6, w: 4, h: 12, vx: -0.3, vy: bSpeed, color: C.sky });
          bullets.push({ x: player.x + 14, y: player.y - player.h / 2 + 6, w: 4, h: 12, vx: 0.3, vy: bSpeed, color: C.sky });
        }
        if (player.powerLevel >= 3) {
          bullets.push({ x: player.x - 22, y: player.y - 8, w: 4, h: 12, vx: -1.2, vy: bSpeed * 0.95, color: C.azure });
          bullets.push({ x: player.x + 22, y: player.y - 8, w: 4, h: 12, vx: 1.2, vy: bSpeed * 0.95, color: C.azure });
        }
        if (player.powerLevel >= 4) {
          bullets.push({ x: player.x - 30, y: player.y, w: 3, h: 10, vx: -2, vy: bSpeed * 0.85, color: C.mint });
          bullets.push({ x: player.x + 30, y: player.y, w: 3, h: 10, vx: 2, vy: bSpeed * 0.85, color: C.mint });
        }
        SFX.playPlayerFire(player.powerLevel);
      }
    }

    // ---- Update player bullets ----
    bullets = bullets.filter(b => {
      b.y += b.vy;
      b.x += b.vx || 0;
      return b.y > -20 && b.y < CH + 20 && b.x > -20 && b.x < CW + 20;
    });

    // ---- Update enemy bullets ----
    enemyBullets = enemyBullets.filter(b => {
      b.x += b.vx || 0;
      b.y += b.vy ?? 4;
      return b.y > -20 && b.y < CH + 20 && b.x > -20 && b.x < CW + 20;
    });

    // ---- Update boss bullets ----
    bossBullets = bossBullets.filter(b => {
      b.x += b.vx || 0;
      b.y += b.vy || 0;
      b.life = (b.life ?? 600) - 1;
      return b.life > 0 && b.y > -30 && b.y < CH + 30 && b.x > -30 && b.x < CW + 30;
    });

    // ---- Wave management ----
    if (!bossActive && enemiesSpawned < enemiesPerWave && waveDelay <= 0) {
      waveTimer++;
      const spawnInterval = Math.max(10, 46 - Math.floor(wave * 1.5));
      if (waveTimer % spawnInterval === 0) {
        spawnEnemy();
        enemiesSpawned++;
      }
    }

    if (!bossActive && enemiesSpawned >= enemiesPerWave && enemies.length === 0) {
      if (waveDelay === 0) {
        SFX.playWaveClear();
      }
      waveDelay++;
      if (waveDelay > 70) {
        // Boss every 5 waves (1 boss on 5/10, 2 on 15/20, 3 on 25)
        if (wave % 5 === 0 && !bossSpawnedForWave) {
          bossSpawnedForWave = true;
          bossDefeatedBanner = false;
          spawnBoss();
          waveDelay = 0;
        } else if (wave >= MAX_WAVE && bossSpawnedForWave) {
          waveDelay = 0;
          triggerVictory();
          return;
        } else {
          if (wave < MAX_WAVE) {
            wave++;
          }
          bossSpawnedForWave = false;
          bossDefeatedBanner = false;
          enemiesPerWave = getEnemiesPerWave(wave);
          waveDelay = 0;
          enemiesSpawned = 0;
          enemiesDefeated = 0;
        }
      }
    }

    // ---- Update enemies ----
    enemies = enemies.filter(e => {
      // Flash timer
      if (e.flashTimer > 0) e.flashTimer--;

      if (e.type === 'boss') {
        updateBoss(e);
        if (!e.entering && player.invincible <= 0 && collides(player, e)) {
          playerHit();
          if (state !== 'playing') return e.hp > 0;
        }
        return e.hp > 0;
      }

      e.y += e.speed;
      e.moveTimer += 0.03;

      if (e.movePattern === 'sine') {
        e.x += Math.sin(e.moveTimer * 2 + e.movePhase) * 1.5;
      } else if (e.movePattern === 'zigzag') {
        e.x += Math.sin(e.moveTimer * 3 + e.movePhase) * 3;
      }
      e.x = Math.max(e.w / 2 + 12, Math.min(CW - e.w / 2 - 12, e.x));

      // Enemy shooting
      if (e.type === 'shooter') {
        e.fireTimer++;
        if (e.fireTimer >= e.fireRate && e.y > 40 && e.y < CH - 120) {
          e.fireTimer = 0;
          const dx = player.x - e.x;
          const dy = player.y - e.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const speed = 3.5 + wave * 0.15;
          enemyBullets.push({
            x: e.x, y: e.y + e.h / 2,
            w: 5, h: 10,
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
          });
          SFX.playEnemyShot(false);
        }
      }

      // Collision with player
      if (player.invincible <= 0 && collides(player, e)) {
        playerHit();
        e.hp -= 2;
        if (e.hp <= 0) {
          spawnExplosion(e.x, e.y, false);
          SFX.playExplosion(e.type);
          score += e.score;
          dropPowerup(e);
          if (state !== 'playing') return false;
          return false;
        }
        if (state !== 'playing') return true;
      }

      // Off screen
      if (e.y > CH + 60) return false;
      return true;
    });
    if (state !== 'playing') return;

    // Enforce bossActive invariant
    if (bossActive && !enemies.some(en => en.type === 'boss')) {
      bossActive = false;
      if (bossSpawnedForWave) bossDefeatedBanner = true;
    }

    // ---- Bullet-enemy collisions ----
    bullets = bullets.filter(b => {
      let hit = false;
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        if (collides(b, e)) {
          hit = true;
          e.hp--;
          e.flashTimer = 4;
          spawnParticles(b.x, b.y, C.aqua, 4, 3, 10);
          if (e.hp <= 0) {
            const big = e.type === 'boss';
            spawnExplosion(e.x, e.y, big);
            SFX.playExplosion(e.type);
            comboCount++;
            comboTimer = 90;
            const comboMult = Math.min(comboCount, 10);
            score += e.score * comboMult;
            SFX.playCombo(comboCount);
            screenShake = big ? 20 : 5;
            dropPowerup(e);
            if (e.type === 'boss') {
              // Extra powerup drop for boss
              powerups.push({
                x: e.x, y: e.y,
                type: 'power', w: 20, h: 20,
                vy: 1.5, pulseTimer: 0,
              });
              powerups.push({
                x: e.x - 30, y: e.y + 10,
                type: 'life', w: 20, h: 20,
                vy: 1.5, pulseTimer: Math.PI,
              });
            }
            enemies.splice(i, 1);
            enemiesDefeated++;
            if (e.type === 'boss' && !enemies.some(en => en.type === 'boss')) {
              bossActive = false;
              if (bossSpawnedForWave) bossDefeatedBanner = true;
            }
          } else {
            SFX.playEnemyHit(e.type === 'boss');
          }
          break;
        }
      }
      return !hit;
    });

    // Enforce bossActive invariant
    if (bossActive && !enemies.some(en => en.type === 'boss')) {
      bossActive = false;
      if (bossSpawnedForWave) bossDefeatedBanner = true;
    }

    // ---- Enemy bullet-player collisions ----
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      if (collides(enemyBullets[i], player)) {
        enemyBullets.splice(i, 1);
        playerHit();
        if (state !== 'playing') return;
      }
    }

    for (let i = bossBullets.length - 1; i >= 0; i--) {
      if (collides(bossBullets[i], player)) {
        bossBullets.splice(i, 1);
        playerHit();
        if (state !== 'playing') return;
      }
    }

    // ---- Powerups ----
    powerups = powerups.filter(p => {
      p.y += p.vy;
      p.pulseTimer += 0.08;
      if (collides(player, p)) {
        if (p.type === 'power') {
          if (player.powerLevel >= 4) {
            score += 500;
          } else {
            player.powerLevel = Math.min(4, player.powerLevel + 1);
          }
          spawnParticles(p.x, p.y, C.mint, 15, 5);
        } else if (p.type === 'life') {
          lives = Math.min(5, lives + 1);
          spawnParticles(p.x, p.y, C.yellow, 15, 5);
        } else if (p.type === 'shield') {
          player.shieldEnergy = 1;
          spawnParticles(p.x, p.y, C.aqua, 15, 5);
        }
        SFX.playPowerup(p.type);
        return false;
      }
      return p.y < CH + 20;
    });

    updateAmbientAndFx();

    // ---- Update UI ----
    updateUI();
  }

  // ---------------------------------------------------------------------------
  // Boss update
  // ---------------------------------------------------------------------------
  function updateBoss(b) {
    b.moveTimer += 0.02;

    if (b.entering) {
      b.y += 1.5;
      if (b.y >= b.targetY) {
        b.entering = false;
      }
      return;
    }

    // Movement pattern
    b.phaseTimer++;
    b.x += Math.sin(b.moveTimer) * 2;
    b.x = Math.max(b.w / 2 + 12, Math.min(CW - b.w / 2 - 12, b.x));
    b.y += Math.sin(b.moveTimer * 0.5) * 0.5;
    b.y = Math.max(60, Math.min(Math.min(180, CH * 0.35), b.y));

    // Firing patterns
    b.fireTimer++;
    const fireRate = b.fireRate;

    if (b.fireTimer >= fireRate) {
      b.fireTimer = 0;
      b.phase = (b.phase + 1) % 3;
      SFX.playEnemyShot(true);

      if (b.phase === 0) {
        // Spread shot
        const spd = 3;
        const life = bossBulletLife(spd);
        for (let a = -3; a <= 3; a++) {
          const angle = Math.PI / 2 + (a * 0.2);
          bossBullets.push({
            x: b.x, y: b.y + b.h / 2,
            w: 8, h: 8,
            vx: Math.cos(angle) * spd,
            vy: Math.sin(angle) * spd,
            life,
            color: C.hotPink,
          });
        }
      } else if (b.phase === 1) {
        // Aimed shot
        const spd = 4;
        const life = bossBulletLife(spd);
        const dx = player.x - b.x;
        const dy = player.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        bossBullets.push({
          x: b.x - 20, y: b.y + b.h / 2,
          w: 10, h: 10,
          vx: (dx / dist) * spd,
          vy: (dy / dist) * spd,
          life,
          color: C.rose,
        });
        bossBullets.push({
          x: b.x + 20, y: b.y + b.h / 2,
          w: 10, h: 10,
          vx: (dx / dist) * spd,
          vy: (dy / dist) * spd,
          life,
          color: C.rose,
        });
      } else {
        // Ring burst
        const spd = 2.5;
        const life = bossBulletLife(spd);
        for (let a = 0; a < 12; a++) {
          const angle = (a / 12) * Math.PI * 2 + b.moveTimer;
          bossBullets.push({
            x: b.x, y: b.y,
            w: 6, h: 6,
            vx: Math.cos(angle) * spd,
            vy: Math.sin(angle) * spd,
            life,
            color: C.coral,
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Powerup dropping
  // ---------------------------------------------------------------------------
  function dropPowerup(e) {
    if (Math.random() < 0.12) {
      const r = Math.random();
      const type = r < 0.5 ? 'power' : (r < 0.8 ? 'shield' : 'life');
      powerups.push({
        x: e.x, y: e.y,
        type: type,
        w: 20, h: 20,
        vy: 1.5,
        pulseTimer: 0,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // UI update
  // ---------------------------------------------------------------------------
  function updateUI() {
    if (scoreEl) scoreEl.textContent = 'SCORE: ' + score.toLocaleString();
    if (livesEl) livesEl.textContent = 'LIVES: ' + '♥'.repeat(Math.max(0, lives));
    if (waveEl) {
      waveEl.textContent = bossActive ? '⚠ BOSS ⚠' : 'WAVE: ' + wave;
      waveEl.style.color = bossActive ? C.hotPink : C.aqua;
    }
    if (powerEl) {
      const pips = [];
      for (let i = 0; i < 4; i++) pips.push(i < player.powerLevel ? '◆' : '◇');
      powerEl.textContent = 'POWER: ' + pips.join('');
    }
    syncActionOverlays();
  }

  // ---------------------------------------------------------------------------
  // DRAW helpers
  // ---------------------------------------------------------------------------
  function drawNeonRect(x, y, w, h, color, glow) {
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = glow;
    }
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.shadowBlur = 0;
  }

  function drawNeonLine(x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // ---------------------------------------------------------------------------
  // Draw player spacecraft
  // ---------------------------------------------------------------------------
  function drawPlayer() {
    if (player.invincible > 0 && Math.floor(player.invincible / 3) % 2 === 0) return;

    const px = player.x, py = player.y;
    const s = 1.2; // scale
    const boosting = !!(keys['ShiftLeft'] || keys['ShiftRight']);

    ctx.save();
    ctx.translate(px, py);

    // Engine glow (switches to plasma aqua when boosting)
    const flameLen = ((boosting ? 20 : 12) + Math.random() * (boosting ? 14 : 10)) * s;
    const flameW = (boosting ? 7.5 : 6) * s;
    ctx.fillStyle = boosting ? C.aqua : C.yellow;
    ctx.beginPath();
    ctx.moveTo(-flameW, 16 * s);
    ctx.lineTo(flameW, 16 * s);
    ctx.lineTo(0, 16 * s + flameLen);
    ctx.fill();

    ctx.fillStyle = boosting ? C.ice : C.coral;
    ctx.beginPath();
    ctx.moveTo(-flameW * 0.6, 16 * s);
    ctx.lineTo(flameW * 0.6, 16 * s);
    ctx.lineTo(0, 16 * s + flameLen * 0.7);
    ctx.fill();

    ctx.fillStyle = C.white;
    ctx.beginPath();
    ctx.moveTo(-2 * s, 16 * s);
    ctx.lineTo(2 * s, 16 * s);
    ctx.lineTo(0, 16 * s + flameLen * 0.4);
    ctx.fill();

    // Main fuselage
    ctx.fillStyle = C.midnight;
    ctx.beginPath();
    ctx.moveTo(0, -24 * s);
    ctx.lineTo(6 * s, -16 * s);
    ctx.lineTo(6 * s, 16 * s);
    ctx.lineTo(-6 * s, 16 * s);
    ctx.lineTo(-6 * s, -16 * s);
    ctx.closePath();
    ctx.fill();

    // Dorsal fuselage highlight spine
    ctx.fillStyle = C.azure;
    ctx.fillRect(-1.5 * s, -19 * s, 3 * s, 33 * s);

    // Nose
    ctx.fillStyle = C.ice;
    ctx.beginPath();
    ctx.moveTo(0, -28 * s);
    ctx.lineTo(4 * s, -20 * s);
    ctx.lineTo(-4 * s, -20 * s);
    ctx.closePath();
    ctx.fill();

    // Nose tip
    ctx.fillStyle = C.white;
    ctx.fillRect(-1.5 * s, -30 * s, 3 * s, 4 * s);

    // Wing left
    ctx.fillStyle = C.cobalt;
    ctx.beginPath();
    ctx.moveTo(-6 * s, -2 * s);
    ctx.lineTo(-26 * s, 8 * s);
    ctx.lineTo(-26 * s, 16 * s);
    ctx.lineTo(-8 * s, 12 * s);
    ctx.lineTo(-6 * s, 8 * s);
    ctx.closePath();
    ctx.fill();

    // Wing right
    ctx.beginPath();
    ctx.moveTo(6 * s, -2 * s);
    ctx.lineTo(26 * s, 8 * s);
    ctx.lineTo(26 * s, 16 * s);
    ctx.lineTo(8 * s, 12 * s);
    ctx.lineTo(6 * s, 8 * s);
    ctx.closePath();
    ctx.fill();

    // Inner wing panels
    ctx.fillStyle = C.indigo;
    ctx.beginPath();
    ctx.moveTo(-6 * s, 1 * s);
    ctx.lineTo(-19 * s, 8 * s);
    ctx.lineTo(-19 * s, 12 * s);
    ctx.lineTo(-7 * s, 9 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(6 * s, 1 * s);
    ctx.lineTo(19 * s, 8 * s);
    ctx.lineTo(19 * s, 12 * s);
    ctx.lineTo(7 * s, 9 * s);
    ctx.closePath();
    ctx.fill();

    // Wing accents
    ctx.fillStyle = C.sky;
    ctx.fillRect(-24 * s, 10 * s, 16 * s, 2 * s);
    ctx.fillRect(8 * s, 10 * s, 16 * s, 2 * s);

    // Wing tips (hot pink markers)
    ctx.fillStyle = C.hotPink;
    ctx.fillRect(-28 * s, 13 * s, 4 * s, 6 * s);
    ctx.fillRect(24 * s, 13 * s, 4 * s, 6 * s);

    // Cockpit
    ctx.fillStyle = C.aqua;
    ctx.beginPath();
    ctx.moveTo(0, -18 * s);
    ctx.lineTo(4 * s, -10 * s);
    ctx.lineTo(4 * s, -2 * s);
    ctx.lineTo(-4 * s, -2 * s);
    ctx.lineTo(-4 * s, -10 * s);
    ctx.closePath();
    ctx.fill();

    // Cockpit highlight
    ctx.fillStyle = C.white;
    ctx.fillRect(-1 * s, -12 * s, 2 * s, 4 * s);

    // Side engine pods
    ctx.fillStyle = C.plum;
    ctx.fillRect(-20 * s, 6 * s, 6 * s, 10 * s);
    ctx.fillRect(14 * s, 6 * s, 6 * s, 10 * s);

    // Engine glow on pods
    ctx.fillStyle = boosting ? C.aqua : C.coral;
    ctx.fillRect(-19 * s, 14 * s, 4 * s, 3 * s);
    ctx.fillRect(15 * s, 14 * s, 4 * s, 3 * s);

    // Shield effect
    if (player.shieldEnergy > 0) {
      const alpha = 0.35 + Math.sin(Date.now() / 150) * 0.15;
      ctx.strokeStyle = C.aqua;
      ctx.lineWidth = 2;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(0, 0, 32 * s, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = C.ice;
      ctx.lineWidth = 1;
      ctx.globalAlpha = alpha * 0.65;
      ctx.beginPath();
      ctx.arc(0, 0, 28 * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Draw enemy ships
  // ---------------------------------------------------------------------------
  function drawEnemy(e) {
    const ex = e.x, ey = e.y;
    const flash = e.flashTimer > 0;

    ctx.save();
    ctx.translate(ex, ey);

    if (e.type === 'basic') {
      drawEnemyBasic(e, flash);
    } else if (e.type === 'fast') {
      drawEnemyFast(e, flash);
    } else if (e.type === 'tank') {
      drawEnemyTank(e, flash);
    } else if (e.type === 'shooter') {
      drawEnemyShooter(e, flash);
    } else if (e.type === 'zigzag') {
      drawEnemyZigzag(e, flash);
    } else if (e.type === 'boss') {
      drawBoss(e);
    }

    ctx.restore();
  }

  function drawEnemyBasic(e, flash) {
    const col = flash ? C.white : C.rose;
    const col2 = flash ? C.yellow : C.violet;
    // Body
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 16);
    ctx.lineTo(14, -8);
    ctx.lineTo(10, -16);
    ctx.lineTo(-10, -16);
    ctx.lineTo(-14, -8);
    ctx.closePath();
    ctx.fill();
    // Dorsal ridge
    ctx.fillStyle = flash ? C.white : C.magenta;
    ctx.fillRect(-5, -13, 10, 16);
    // Wings
    ctx.fillStyle = col2;
    ctx.fillRect(-18, -2, 8, 12);
    ctx.fillRect(10, -2, 8, 12);
    // Eye
    ctx.fillStyle = C.yellow;
    ctx.fillRect(-3, -6, 6, 4);
    // Engine
    ctx.fillStyle = C.coral;
    ctx.fillRect(-4, -18, 3, 4);
    ctx.fillRect(1, -18, 3, 4);
  }

  function drawEnemyFast(e, flash) {
    const col = flash ? C.white : C.coral;
    // Sleek body
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(12, 0);
    ctx.lineTo(8, -14);
    ctx.lineTo(-8, -14);
    ctx.lineTo(-12, 0);
    ctx.closePath();
    ctx.fill();
    // Dorsal stripe
    ctx.fillStyle = flash ? C.white : C.champagne;
    ctx.fillRect(-4, -12, 8, 18);
    // Accent
    ctx.fillStyle = C.yellow;
    ctx.fillRect(-2, -10, 4, 8);
    // Wing markers
    ctx.fillStyle = C.hotPink;
    ctx.fillRect(-14, -4, 3, 6);
    ctx.fillRect(11, -4, 3, 6);
  }

  function drawEnemyTank(e, flash) {
    const col = flash ? C.white : C.violet;
    const col2 = flash ? C.yellow : C.steel;
    // Heavy body
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 20);
    ctx.lineTo(22, 6);
    ctx.lineTo(18, -14);
    ctx.lineTo(6, -20);
    ctx.lineTo(-6, -20);
    ctx.lineTo(-18, -14);
    ctx.lineTo(-22, 6);
    ctx.closePath();
    ctx.fill();
    // Inner bevel
    ctx.fillStyle = flash ? C.white : C.orchid;
    ctx.fillRect(-12, -12, 24, 22);
    // Armor plates
    ctx.fillStyle = col2;
    ctx.fillRect(-16, -2, 12, 10);
    ctx.fillRect(4, -2, 12, 10);
    // Core
    ctx.fillStyle = C.hotPink;
    ctx.fillRect(-4, -10, 8, 6);
    ctx.fillStyle = C.yellow;
    ctx.fillRect(-2, -8, 4, 2);
    // HP bar
    if (e.maxHp > 1) {
      const hpRatio = Math.max(0, Math.min(1, e.hp / e.maxHp));
      ctx.fillStyle = C.void;
      ctx.fillRect(-20, -24, 40, 4);
      ctx.fillStyle = hpRatio > 0.5 ? C.emerald : (hpRatio > 0.25 ? C.coral : C.hotPink);
      ctx.fillRect(-20, -24, 40 * hpRatio, 4);
      ctx.strokeStyle = C.ice;
      ctx.lineWidth = 1;
      ctx.strokeRect(-20, -24, 40, 4);
    }
  }

  function drawEnemyShooter(e, flash) {
    const col = flash ? C.white : C.magenta;
    // Body
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 18);
    ctx.lineTo(16, 4);
    ctx.lineTo(14, -14);
    ctx.lineTo(-14, -14);
    ctx.lineTo(-16, 4);
    ctx.closePath();
    ctx.fill();
    // Cannons
    ctx.fillStyle = C.plum;
    ctx.fillRect(-22, 2, 6, 14);
    ctx.fillRect(16, 2, 6, 14);
    ctx.fillStyle = C.steel;
    ctx.fillRect(-20, 4, 2, 10);
    ctx.fillRect(18, 4, 2, 10);
    // Cannon tips
    ctx.fillStyle = C.hotPink;
    ctx.fillRect(-23, 12, 4, 5);
    ctx.fillRect(19, 12, 4, 5);
    // Eye
    ctx.fillStyle = C.yellow;
    ctx.beginPath();
    ctx.arc(0, -4, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.void;
    ctx.beginPath();
    ctx.arc(0, -3, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawEnemyZigzag(e, flash) {
    const col = flash ? C.white : C.seafoam;
    // Diamond body
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 16);
    ctx.lineTo(16, 0);
    ctx.lineTo(0, -16);
    ctx.lineTo(-16, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.steel;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Inner
    ctx.fillStyle = C.mint;
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, -8);
    ctx.lineTo(-8, 0);
    ctx.closePath();
    ctx.fill();
    // Center dot
    ctx.fillStyle = C.yellow;
    ctx.fillRect(-2, -2, 4, 4);
  }

  function drawBoss(b) {
    const col = b.flashTimer > 0 ? C.white : C.magenta;
    const col2 = b.flashTimer > 0 ? C.yellow : C.plum;

    // Main hull
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, -b.h / 2);
    ctx.lineTo(b.w / 2, -b.h / 4);
    ctx.lineTo(b.w / 2, b.h / 4);
    ctx.lineTo(b.w / 3, b.h / 2);
    ctx.lineTo(-b.w / 3, b.h / 2);
    ctx.lineTo(-b.w / 2, b.h / 4);
    ctx.lineTo(-b.w / 2, -b.h / 4);
    ctx.closePath();
    ctx.fill();

    // Armor bevel layer
    ctx.fillStyle = b.flashTimer > 0 ? C.white : C.orchid;
    ctx.beginPath();
    ctx.moveTo(0, -b.h * 0.42);
    ctx.lineTo(b.w * 0.42, -b.h * 0.16);
    ctx.lineTo(b.w * 0.42, b.h * 0.16);
    ctx.lineTo(b.w * 0.28, b.h * 0.42);
    ctx.lineTo(-b.w * 0.28, b.h * 0.42);
    ctx.lineTo(-b.w * 0.42, b.h * 0.16);
    ctx.lineTo(-b.w * 0.42, -b.h * 0.16);
    ctx.closePath();
    ctx.fill();

    // Structural ribs
    ctx.strokeStyle = C.rose;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-b.w * 0.35, -b.h * 0.18);
    ctx.lineTo(b.w * 0.35, -b.h * 0.18);
    ctx.moveTo(-b.w * 0.35, b.h * 0.18);
    ctx.lineTo(b.w * 0.35, b.h * 0.18);
    ctx.stroke();

    // Inner hull
    ctx.fillStyle = col2;
    ctx.beginPath();
    ctx.moveTo(0, -b.h / 3);
    ctx.lineTo(b.w / 3, 0);
    ctx.lineTo(b.w / 4, b.h / 3);
    ctx.lineTo(-b.w / 4, b.h / 3);
    ctx.lineTo(-b.w / 3, 0);
    ctx.closePath();
    ctx.fill();

    // Pulsing Core
    const corePulse = 1 + Math.sin(Date.now() * 0.01) * 0.12;
    ctx.fillStyle = C.hotPink;
    ctx.beginPath();
    ctx.arc(0, 0, 14 * corePulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.yellow;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    // Wing guns
    ctx.fillStyle = C.steel;
    ctx.fillRect(-b.w / 2 - 8, -b.h / 4, 12, 10);
    ctx.fillRect(b.w / 2 - 4, -b.h / 4, 12, 10);
    ctx.fillRect(-b.w / 2 - 8, b.h / 4 - 2, 12, 10);
    ctx.fillRect(b.w / 2 - 4, b.h / 4 - 2, 12, 10);
    ctx.fillStyle = C.aqua;
    ctx.fillRect(-b.w / 2 - 8, -b.h / 4 + 3, 4, 4);
    ctx.fillRect(b.w / 2 + 4, -b.h / 4 + 3, 4, 4);
    ctx.fillRect(-b.w / 2 - 8, b.h / 4 + 1, 4, 4);
    ctx.fillRect(b.w / 2 + 4, b.h / 4 + 1, 4, 4);

    // HP bar
    const hpRatio = b.hp / b.maxHp;
    const barW = 100;
    ctx.fillStyle = C.void;
    ctx.fillRect(-barW / 2, -b.h / 2 - 16, barW, 6);
    ctx.fillStyle = hpRatio > 0.5 ? C.emerald : (hpRatio > 0.25 ? C.coral : C.hotPink);
    ctx.fillRect(-barW / 2, -b.h / 2 - 16, barW * hpRatio, 6);
    ctx.strokeStyle = C.ice;
    ctx.lineWidth = 1;
    ctx.strokeRect(-barW / 2, -b.h / 2 - 16, barW, 6);
  }

  // ---------------------------------------------------------------------------
  // Draw bullets
  // ---------------------------------------------------------------------------
  function drawBullet(b) {
    ctx.save();
    ctx.fillStyle = b.color || C.aqua;
    ctx.shadowColor = b.color || C.aqua;
    ctx.shadowBlur = 8;

    // Elongated bullet with glow
    ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);

    // Bright core
    ctx.fillStyle = C.white;
    ctx.shadowBlur = 4;
    ctx.fillRect(b.x - b.w / 4, b.y - b.h / 3, b.w / 2, b.h * 0.66);

    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawBossBullet(b) {
    ctx.save();
    const color = b.color || C.hotPink;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;

    ctx.beginPath();
    ctx.arc(b.x, b.y, (b.w / 2), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = C.white;
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(b.x, b.y, (b.w / 4), 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Draw powerup
  // ---------------------------------------------------------------------------
  function drawPowerup(p) {
    const pulse = 0.8 + Math.sin(p.pulseTimer) * 0.2;
    const size = 10 * pulse;

    ctx.save();
    ctx.translate(p.x, p.y);

    let color, label;
    if (p.type === 'power') { color = C.mint; label = 'P'; }
    else if (p.type === 'life') { color = C.yellow; label = '♥'; }
    else { color = C.aqua; label = 'S'; }

    // Outer glow
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();

    // Inner diamond
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.white;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();

    // Label
    ctx.fillStyle = C.void;
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Draw semi-visible touch controls (left analog stick & right fire button)
  // ---------------------------------------------------------------------------
  function drawTouchControls() {
    if (leftTouch.alpha <= 0.01 && rightTouch.alpha <= 0.01) return;

    ctx.save();

    // Subtle split-screen zone divider
    ctx.strokeStyle = C.sky;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.08 * Math.max(leftTouch.alpha, rightTouch.alpha);
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(CW / 2, 16);
    ctx.lineTo(CW / 2, CH - 16);
    ctx.stroke();
    ctx.setLineDash([]);

    // Left virtual analog stick
    if (leftTouch.alpha > 0.01) {
      const ox = leftTouch.originX;
      const oy = leftTouch.originY;
      const kx = leftTouch.knobX;
      const ky = leftTouch.knobY;
      const a = leftTouch.alpha;

      // Outer base ring
      ctx.fillStyle = C.plum;
      ctx.globalAlpha = 0.26 * a;
      ctx.beginPath();
      ctx.arc(ox, oy, STICK_MAX_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = C.sky;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.38 * a;
      ctx.beginPath();
      ctx.arc(ox, oy, STICK_MAX_RADIUS, 0, Math.PI * 2);
      ctx.stroke();

      // Inner guide ring
      ctx.strokeStyle = C.indigo;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.26 * a;
      ctx.beginPath();
      ctx.arc(ox, oy, STICK_MAX_RADIUS * 0.55, 0, Math.PI * 2);
      ctx.stroke();

      // Cardinal direction ticks
      ctx.strokeStyle = C.aqua;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.3 * a;
      const tickIn = STICK_MAX_RADIUS * 0.78;
      const tickOut = STICK_MAX_RADIUS * 0.96;
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(ox + Math.cos(ang) * tickIn, oy + Math.sin(ang) * tickIn);
        ctx.lineTo(ox + Math.cos(ang) * tickOut, oy + Math.sin(ang) * tickOut);
        ctx.stroke();
      }

      // Center anchor dot
      ctx.fillStyle = C.sky;
      ctx.globalAlpha = 0.35 * a;
      ctx.beginPath();
      ctx.arc(ox, oy, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Vector shaft from origin to thumb knob
      ctx.strokeStyle = C.aqua;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.35 * a;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(kx, ky);
      ctx.stroke();

      // Draggable thumb knob
      ctx.fillStyle = C.sky;
      ctx.globalAlpha = 0.32 * a;
      ctx.beginPath();
      ctx.arc(kx, ky, STICK_KNOB_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = C.aqua;
      ctx.globalAlpha = 0.45 * a;
      ctx.beginPath();
      ctx.arc(kx, ky, STICK_KNOB_RADIUS * 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = C.aqua;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.58 * a;
      ctx.beginPath();
      ctx.arc(kx, ky, STICK_KNOB_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Right fire button indicator
    if (rightTouch.alpha > 0.01) {
      const fx = rightTouch.x;
      const fy = rightTouch.y;
      const a = rightTouch.alpha;

      // Expanding ripple pulse ring
      const pulseRadius = FIRE_BTN_RADIUS * (0.85 + rightTouch.pulse * 0.55);
      ctx.strokeStyle = C.coral;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.35 * (1 - rightTouch.pulse) * a;
      ctx.beginPath();
      ctx.arc(fx, fy, pulseRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Outer button housing ring
      ctx.fillStyle = C.plum;
      ctx.globalAlpha = 0.28 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, FIRE_BTN_RADIUS, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = C.hotPink;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.45 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, FIRE_BTN_RADIUS, 0, Math.PI * 2);
      ctx.stroke();

      // Inner tactile pad
      const padRadius = rightTouch.active ? 22 : 24;
      ctx.fillStyle = C.rose;
      ctx.globalAlpha = 0.32 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, padRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = C.yellow;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.5 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, padRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Inner core
      ctx.fillStyle = C.coral;
      ctx.globalAlpha = 0.4 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, 11, 0, Math.PI * 2);
      ctx.fill();

      // 4 targeting crosshair ticks around inner core
      ctx.strokeStyle = C.yellow;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.55 * a;
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(fx + Math.cos(ang) * 14, fy + Math.sin(ang) * 14);
        ctx.lineTo(fx + Math.cos(ang) * 20, fy + Math.sin(ang) * 20);
        ctx.stroke();
      }

      // Subtle center reticle dot
      ctx.fillStyle = C.white;
      ctx.globalAlpha = 0.55 * a;
      ctx.beginPath();
      ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Main draw
  // ---------------------------------------------------------------------------
  function draw() {
    ctx.setTransform(canvas.width / CW, 0, 0, canvas.height / CH, 0, 0);
    ctx.save();

    // Screen shake
    if (screenShake > 0) {
      ctx.translate(
        (Math.random() - 0.5) * screenShake * 2,
        (Math.random() - 0.5) * screenShake * 2
      );
    }

    // Background
    ctx.fillStyle = C.void;
    ctx.fillRect(0, 0, CW, CH);

    // Cyberpunk grid
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = C.midnight;
    ctx.lineWidth = 1;
    gridLines.forEach(g => {
      ctx.beginPath();
      ctx.moveTo(0, g.y);
      ctx.lineTo(CW, g.y);
      ctx.stroke();
    });
    for (let x = 0; x < CW; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CH);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 4-tier synth-twilight starfield
    stars.forEach((s, idx) => {
      const alpha = 0.35 + s.brightness * 0.65;
      ctx.globalAlpha = alpha;
      if (s.speed > 1.8) {
        ctx.fillStyle = C.white;
      } else if (s.speed > 1.35) {
        ctx.fillStyle = C.aqua;
      } else if (s.speed > 0.9) {
        ctx.fillStyle = C.ice;
      } else {
        ctx.fillStyle = idx % 11 === 0 ? C.hotPink : C.violet;
      }
      ctx.fillRect(s.x, s.y, s.size, s.size);
    });
    ctx.globalAlpha = 1;

    // Double-layered arena border with corner ticks
    ctx.strokeStyle = C.indigo;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.45;
    ctx.strokeRect(8, 8, CW - 16, CH - 16);
    const cLen = 22;
    ctx.strokeStyle = C.aqua;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(8, 8 + cLen); ctx.lineTo(8, 8); ctx.lineTo(8 + cLen, 8);
    ctx.moveTo(CW - 8 - cLen, 8); ctx.lineTo(CW - 8, 8); ctx.lineTo(CW - 8, 8 + cLen);
    ctx.moveTo(8, CH - 8 - cLen); ctx.lineTo(8, CH - 8); ctx.lineTo(8 + cLen, CH - 8);
    ctx.moveTo(CW - 8 - cLen, CH - 8); ctx.lineTo(CW - 8, CH - 8); ctx.lineTo(CW - 8, CH - 8 - cLen);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (state === 'playing' || state === 'paused' || state === 'gameover' || state === 'victory') {
      // Powerups
      powerups.forEach(p => drawPowerup(p));

      // Player bullets
      bullets.forEach(b => drawBullet(b));

      // Enemy bullets
      enemyBullets.forEach(b => drawBullet({ ...b, color: C.hotPink }));

      // Boss bullets
      bossBullets.forEach(b => drawBossBullet(b));

      // Enemies
      enemies.forEach(e => drawEnemy(e));

      // Player
      if (state === 'playing' || state === 'paused' || state === 'victory') drawPlayer();

      // Explosions with crisp shockwave ring
      explosions.forEach(e => {
        const progress = e.progress;
        const radius = e.maxRadius * progress;
        const alpha = Math.max(0, Math.min(1, 1 - progress));
        ctx.globalAlpha = alpha * 0.65;
        ctx.fillStyle = e.color;
        ctx.shadowColor = e.color;
        ctx.shadowBlur = 15;
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = C.champagne;
        ctx.lineWidth = 2;
        ctx.globalAlpha = alpha * 0.9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius * 1.08, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      });

      // Particles
      particles.forEach(p => {
        const alpha = Math.max(0, Math.min(1, p.life / (p.maxLife || 1)));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        const s = p.size * alpha;
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      });
      ctx.globalAlpha = 1;

      // Mobile touch controls overlay
      if (state === 'playing') drawTouchControls();
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Game loop (60Hz fixed-timestep accumulator)
  // ---------------------------------------------------------------------------
  function gameLoop(now) {
    if (lastFrameTime === 0) lastFrameTime = now;
    const rawDt = Math.min(Math.max(0, now - lastFrameTime), 100);
    lastFrameTime = now;

    if (state !== 'paused') {
      accumulator += rawDt;
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < 5) {
        update();
        accumulator -= FIXED_STEP;
        steps++;
      }
      if (steps >= 5) accumulator = 0;
    }

    draw();
    requestAnimationFrame(gameLoop);
  }

  // ---------------------------------------------------------------------------
  // Start on DOM ready
  // ---------------------------------------------------------------------------
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
