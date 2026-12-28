/* =========================================================
   100% 离线 Web Audio API 强节奏「动次打次」国潮电音 BGM + 心跳大鼓引擎
   16 步鼓机（重底鼓动 / 脆反拍镲次 / 拍手军鼓打 / Sidechain 弹性贝斯 / 五声电音主旋律）
   音画同步回调：每个“动/打/次”节拍精准驱动圆环与羊羊跳动
   ========================================================= */
(function (global) {
  'use strict';

  var ctx = null;
  var sfxEnabled = true;
  var bgmEnabled = true;
  var bgmRunning = false;
  var bgmTimer = null;
  var bgmStep = 0;
  var currentLevel = 0;
  var tensionActive = true;
  var beatListener = null;

  // 本地离线中文语音包（符合小红书/抖音包内本地 mp3 规范，file:// 与 WebView 通用）
  var VOICE_FILES = {
    perfect: './assets/voice-perfect.mp3',
    wealth: './assets/voice-wealth.mp3',
    normal: './assets/voice-normal.mp3',
    expand: './assets/voice-expand.mp3',
    shatter: './assets/voice-shatter.mp3'
  };
  var VOICE_TEXT_FALLBACK = {
    perfect: '鸿运神锻！',
    wealth: '旺运暴击！',
    normal: '普通一锤',
    expand: '暴击区加一！',
    shatter: '哎呀，碎炉了！'
  };
  var voicePool = {};
  var activeVoice = null;

  function preloadVoices() {
    var keys = Object.keys(VOICE_FILES);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!voicePool[k]) {
        try {
          var a = new Audio(VOICE_FILES[k]);
          a.preload = 'auto';
          a.volume = k === 'normal' ? 0.82 : 1.0;
          voicePool[k] = a;
        } catch (e) {}
      }
    }
  }

  function speakFallback(key) {
    try {
      if (!global.speechSynthesis || typeof global.SpeechSynthesisUtterance !== 'function') return;
      global.speechSynthesis.cancel();
      var u = new global.SpeechSynthesisUtterance(VOICE_TEXT_FALLBACK[key] || '');
      u.lang = 'zh-CN';
      u.rate = key === 'shatter' ? 1.05 : 1.25;
      u.pitch = key === 'perfect' ? 1.18 : 1.05;
      global.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function playVoice(key) {
    if (!sfxEnabled) return;
    preloadVoices();
    try {
      if (activeVoice) {
        activeVoice.pause();
        activeVoice.currentTime = 0;
      }
    } catch (e) {}

    var audioEl = voicePool[key];
    if (!audioEl) {
      speakFallback(key);
      return;
    }
    try {
      audioEl.currentTime = 0;
      activeVoice = audioEl;
      var p = audioEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          speakFallback(key);
        });
      }
    } catch (e) {
      speakFallback(key);
    }
  }

  // 高能国潮电音五声旋律（16 步循环，D 宫调，带切分律动）
  var LEAD_SEQ = [
    587.33, 0, 587.33, 659.25,
    739.99, 0, 659.25, 587.33,
    440.00, 0, 587.33, 659.25,
    880.00, 739.99, 659.25, 0
  ];
  // 动次打次反拍弹性贝斯（专攻 club 蹦迪抽吸感）
  var BASS_SEQ = [
    0, 0, 146.83, 0,
    0, 0, 146.83, 164.81,
    0, 0, 110.00, 0,
    0, 0, 123.47, 130.81
  ];

  function emitBeat(type, strength) {
    if (typeof beatListener === 'function') {
      try {
        beatListener({ type: type, strength: strength });
      } catch (e) {}
    }
  }

  function ensureContext() {
    if (!sfxEnabled && !bgmEnabled) return null;
    try {
      if (!ctx) {
        var AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {});
        }
      }
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function createNoiseBuffer(audioCtx, duration) {
    var sampleRate = audioCtx.sampleRate;
    var length = Math.floor(sampleRate * duration);
    var buffer = audioCtx.createBuffer(1, length, sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.32));
    }
    return buffer;
  }

  // 「动！」重拳电音底鼓（Sub Kick + 冲击瞬态）
  function triggerKick(ac, time, power) {
    var p = Math.min(1, power || 0.75);
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148 + p * 26, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.095);
    osc.frequency.exponentialRampToValueAtTime(30, time + 0.19);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.36 + p * 0.16, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.21);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(time);
    osc.stop(time + 0.22);

    // 鼓槌点击瞬态，让手机外放也能听出强“动”感
    var click = ac.createOscillator();
    var cGain = ac.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(620, time);
    click.frequency.exponentialRampToValueAtTime(110, time + 0.022);
    cGain.gain.setValueAtTime(0.16, time);
    cGain.gain.exponentialRampToValueAtTime(0.001, time + 0.025);
    click.connect(cGain);
    cGain.connect(ac.destination);
    click.start(time);
    click.stop(time + 0.028);

    var delayMs = Math.max(0, Math.round((time - ac.currentTime) * 1000));
    setTimeout(function () {
      emitBeat('heart', Math.min(1, 0.55 + p * 0.45));
    }, delayMs);
  }

  // 「打！」清脆拍手 + 军鼓（Snare + Clap）
  function triggerSnareClap(ac, time, power) {
    var p = Math.min(1, power || 0.7);
    // 拍手白噪（双连击模拟真实电音 Clap）
    var offsets = [0, 0.014];
    for (var i = 0; i < offsets.length; i++) {
      var t = time + offsets[i];
      var noise = ac.createBufferSource();
      noise.buffer = createNoiseBuffer(ac, 0.11);
      var bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 0.9;
      var nGain = ac.createGain();
      nGain.gain.setValueAtTime((0.2 + p * 0.1) * (i === 0 ? 0.7 : 1), t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(ac.destination);
      noise.start(t);
    }

    // 军鼓腔体共鸣
    var body = ac.createOscillator();
    var bGain = ac.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(215, time);
    body.frequency.exponentialRampToValueAtTime(115, time + 0.07);
    bGain.gain.setValueAtTime(0.18, time);
    bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
    body.connect(bGain);
    bGain.connect(ac.destination);
    body.start(time);
    body.stop(time + 0.09);
  }

  // 「次！」反拍开合踩镲（Hi-Hat，动-次-打-次 的灵魂！）
  function triggerHiHat(ac, time, isOpen, power) {
    var dur = isOpen ? 0.11 : 0.036;
    var noise = ac.createBufferSource();
    noise.buffer = createNoiseBuffer(ac, dur);
    var hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = isOpen ? 6200 : 8200;
    var gain = ac.createGain();
    var vol = (isOpen ? 0.11 : 0.048) * (0.75 + (power || 0.5) * 0.45);
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(ac.destination);
    noise.start(time);
  }

  // 反拍弹性电音 Bass（Sawtooth + Lowpass Envelope）
  function triggerBounceBass(ac, freq, time, power) {
    var osc = ac.createOscillator();
    var filter = ac.createBiquadFilter();
    var gain = ac.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920 + power * 500, time);
    filter.frequency.exponentialRampToValueAtTime(190, time + 0.14);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.13 + power * 0.05, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  // 高能国潮电音主音（Pluck Lead）
  function triggerLead(ac, freq, time, vol) {
    var osc = ac.createOscillator();
    var osc2 = ac.createOscillator();
    var filter = ac.createBiquadFilter();
    var gain = ac.createGain();

    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 1.004, time); // 轻微失谐更有电音厚度

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, time);
    filter.frequency.exponentialRampToValueAtTime(700, time + 0.16);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    osc.start(time);
    osc2.start(time);
    osc.stop(time + 0.19);
    osc2.stop(time + 0.19);
  }

  // 双拍心跳低鼓（用于蓄力紧张心跳 & 高危加倍心跳）
  function triggerHeartThump(ac, time, intensity) {
    var vol = Math.min(0.46, 0.18 + intensity * 0.24);
    var delayMs = Math.max(0, Math.round((time - ac.currentTime) * 1000));
    setTimeout(function () {
      emitBeat('heart', Math.min(1, 0.55 + intensity * 0.45));
    }, delayMs);
    setTimeout(function () {
      emitBeat('heart_sub', Math.min(0.88, 0.38 + intensity * 0.42));
    }, delayMs + 105);

    var o1 = ac.createOscillator();
    var g1 = ac.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(92 + intensity * 18, time);
    o1.frequency.exponentialRampToValueAtTime(36, time + 0.1);
    g1.gain.setValueAtTime(0.001, time);
    g1.gain.linearRampToValueAtTime(vol, time + 0.01);
    g1.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
    o1.connect(g1);
    g1.connect(ac.destination);
    o1.start(time);
    o1.stop(time + 0.13);

    var t2 = time + 0.105;
    var o2 = ac.createOscillator();
    var g2 = ac.createGain();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(72 + intensity * 14, t2);
    o2.frequency.exponentialRampToValueAtTime(30, t2 + 0.085);
    g2.gain.setValueAtTime(0.001, t2);
    g2.gain.linearRampToValueAtTime(vol * 0.72, t2 + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.001, t2 + 0.1);
    o2.connect(g2);
    g2.connect(ac.destination);
    o2.start(t2);
    o2.stop(t2 + 0.11);
  }

  // 16 步标准「动 - 次 - 打 - 次」节奏调度
  // 拍子：0=动 | 2=次+Bass | 4=动+打 | 6=次+Bass | 8=动 | 10=次+Bass | 12=动+打 | 14=次+Bass
  function triggerBgmBeat(ac, step, time) {
    var intensity = Math.min(1, currentLevel / 12);
    var delayMs = Math.max(0, Math.round((time - ac.currentTime) * 1000));

    // 1. 动（四拍强底鼓 0, 4, 8, 12）
    if (step % 4 === 0) {
      triggerKick(ac, time, 0.58 + intensity * 0.42);
    }
    // 高阶（+6起）在第 14 步加一个抢拍心跳副踢鼓，越打越嗨
    if (currentLevel >= 6 && step === 14 && tensionActive) {
      triggerKick(ac, time, 0.42 + intensity * 0.3);
    }

    // 2. 打（2、4 拍拍手军鼓：step 4, 12）
    if (step === 4 || step === 12) {
      triggerSnareClap(ac, time, 0.62 + intensity * 0.35);
    }

    // 3. 次（反拍开镲：step 2, 6, 10, 14；其余奇数步轻闭镲）
    if (step % 4 === 2) {
      triggerHiHat(ac, time, true, 0.65 + intensity * 0.35);
      setTimeout(function () {
        emitBeat('groove', 0.52 + intensity * 0.35);
      }, delayMs);
    } else if (step % 2 === 1) {
      triggerHiHat(ac, time, false, 0.45 + intensity * 0.3);
    }

    // 4. 反拍弹性贝斯（踩在“次”上，立刻出来动次打次抽吸律动）
    var bassFreq = BASS_SEQ[step];
    if (bassFreq > 0) {
      triggerBounceBass(ac, bassFreq, time, 0.48 + intensity * 0.45);
    }

    // 5. 国潮电音主旋律
    var leadFreq = LEAD_SEQ[step];
    if (leadFreq > 0) {
      var octaveMult = (currentLevel >= 9 && (step === 12 || step === 13)) ? 1.5 : 1;
      triggerLead(ac, leadFreq * octaveMult, time, 0.058 + intensity * 0.025);
    }
  }

  function scheduleNextBgmStep() {
    if (!bgmRunning || !bgmEnabled) return;
    var ac = ensureContext();
    if (!ac) return;

    // 126 BPM 起步（天生强律动电音速度），随品阶提速至 156 BPM
    var bpm = 126 + Math.min(currentLevel, 15) * 2.0;
    var stepMs = Math.round((60 / bpm / 4) * 1000); // 16分音符精确步进

    if (ac.state === 'running') {
      triggerBgmBeat(ac, bgmStep, ac.currentTime + 0.01);
      bgmStep = (bgmStep + 1) % 16;
    }

    bgmTimer = setTimeout(scheduleNextBgmStep, stepMs);
  }

  function startBgm() {
    if (!bgmEnabled || bgmRunning) return;
    preloadVoices();
    var ac = ensureContext();
    if (!ac) return;
    bgmRunning = true;
    scheduleNextBgmStep();
  }

  // 页面加载即尝试自动启动 BGM；若被浏览器静音策略挂起，在任意首次交互瞬间无缝恢复
  function initAutoPlay() {
    preloadVoices();
    startBgm();
    var events = ['pointerdown', 'touchstart', 'mousedown', 'keydown'];
    var onFirstGesture = function () {
      var ac = ensureContext();
      if (bgmEnabled && !bgmRunning) {
        startBgm();
      }
      if (ac && ac.state === 'running') {
        for (var i = 0; i < events.length; i++) {
          global.removeEventListener(events[i], onFirstGesture, true);
        }
      }
    };
    for (var i = 0; i < events.length; i++) {
      global.addEventListener(events[i], onFirstGesture, true);
    }
  }

  function stopBgm() {
    bgmRunning = false;
    if (bgmTimer) {
      clearTimeout(bgmTimer);
      bgmTimer = null;
    }
  }

  function setLevel(level) {
    currentLevel = Math.max(0, level || 0);
  }

  function setTensionActive(active) {
    tensionActive = !!active;
  }

  // 挥锤蓄力心跳鼓点
  function playHeartbeat(level) {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;
    var intensity = Math.min(1, 0.45 + level * 0.055);
    var beats = level >= 8 ? [0, 0.14, 0.28, 0.41] : [0, 0.19, 0.37];

    for (var i = 0; i < beats.length; i++) {
      triggerHeartThump(ac, now + beats[i], intensity + i * 0.1);
    }

    var riser = ac.createOscillator();
    var rGain = ac.createGain();
    riser.type = 'triangle';
    riser.frequency.setValueAtTime(170 + level * 14, now);
    riser.frequency.exponentialRampToValueAtTime(460 + level * 28, now + 0.45);
    rGain.gain.setValueAtTime(0.01, now);
    rGain.gain.linearRampToValueAtTime(0.09, now + 0.41);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.49);
    riser.connect(rGain);
    rGain.connect(ac.destination);
    riser.start(now);
    riser.stop(now + 0.51);
  }

  // 三档敲击反馈：perfect（炫亮高音金属暴击）/ wealth（清脆金响）/ normal（普通打铁）
  function playHammerHit(grade) {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;

    var freqs = grade === 'perfect'
      ? [1046, 1568, 2637]
      : (grade === 'wealth' ? [740, 1108, 1760] : [440, 660, 990]);

    for (var i = 0; i < freqs.length; i++) {
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.88, now + 0.18);
      gain.gain.setValueAtTime((grade === 'perfect' ? 0.24 : 0.18) / (i + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    var noise = ac.createBufferSource();
    noise.buffer = createNoiseBuffer(ac, 0.08);
    var filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = grade === 'perfect' ? 3200 : (grade === 'wealth' ? 2200 : 1400);
    var nGain = ac.createGain();
    nGain.gain.setValueAtTime(0.28, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ac.destination);
    noise.start(now);
  }

  function playSuccess(level, grade) {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;
    var base = 380 + Math.min(level, 15) * 28;
    var notes = grade === 'perfect'
      ? [base, base * 1.25, base * 1.5, base * 2, base * 2.5]
      : (grade === 'wealth' ? [base, base * 1.25, base * 1.5, base * 2] : [base, base * 1.25]);

    for (var i = 0; i < notes.length; i++) {
      var t = now + i * 0.045;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.21, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  }

  function playZoneExpand() {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;
    var seq = [587.33, 739.99, 880.00, 1174.66];
    for (var i = 0; i < seq.length; i++) {
      var t = now + i * 0.05;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(seq[i], t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    }
  }

  function playShieldSave() {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;
    var freqs = [523, 659, 987, 1318];
    for (var i = 0; i < freqs.length; i++) {
      var t = now + i * 0.05;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    }
  }

  function playShatter() {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;

    var bass = ac.createOscillator();
    var bassGain = ac.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(140, now);
    bass.frequency.exponentialRampToValueAtTime(28, now + 0.42);
    bassGain.gain.setValueAtTime(0.32, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    bass.connect(bassGain);
    bassGain.connect(ac.destination);
    bass.start(now);
    bass.stop(now + 0.46);

    var noise = ac.createBufferSource();
    noise.buffer = createNoiseBuffer(ac, 0.35);
    var hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    var nGain = ac.createGain();
    nGain.gain.setValueAtTime(0.36, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ac.destination);
    noise.start(now);

    var sad = ac.createOscillator();
    var sadGain = ac.createGain();
    sad.type = 'triangle';
    sad.frequency.setValueAtTime(340, now + 0.14);
    sad.frequency.linearRampToValueAtTime(160, now + 0.56);
    sadGain.gain.setValueAtTime(0.16, now + 0.14);
    sadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    sad.connect(sadGain);
    sadGain.connect(ac.destination);
    sad.start(now + 0.14);
    sad.stop(now + 0.6);
  }

  function playCashout() {
    if (!sfxEnabled) return;
    var ac = ensureContext();
    if (!ac) return;
    var now = ac.currentTime;
    var seq = [987, 1318, 1568, 2093];
    for (var i = 0; i < seq.length; i++) {
      var t = now + i * 0.07;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(seq[i], t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.27);
    }
  }

  function unlock() {
    preloadVoices();
    var ac = ensureContext();
    if (ac && bgmEnabled && !bgmRunning) {
      startBgm();
    }
    return ac;
  }

  function setEnabled(val) {
    sfxEnabled = !!val;
    return sfxEnabled;
  }

  function isEnabled() {
    return sfxEnabled;
  }

  function setBgmEnabled(val) {
    bgmEnabled = !!val;
    if (bgmEnabled) {
      startBgm();
    } else {
      stopBgm();
    }
    return bgmEnabled;
  }

  function isBgmEnabled() {
    return bgmEnabled;
  }

  function setBeatListener(fn) {
    beatListener = typeof fn === 'function' ? fn : null;
  }

  global.GameAudio = {
    initAutoPlay: initAutoPlay,
    unlock: unlock,
    startBgm: startBgm,
    stopBgm: stopBgm,
    setLevel: setLevel,
    setTensionActive: setTensionActive,
    setBeatListener: setBeatListener,
    playHeartbeat: playHeartbeat,
    playHammerHit: playHammerHit,
    playSuccess: playSuccess,
    playVoice: playVoice,
    playZoneExpand: playZoneExpand,
    playShieldSave: playShieldSave,
    playShatter: playShatter,
    playCashout: playCashout,
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    setBgmEnabled: setBgmEnabled,
    isBgmEnabled: isBgmEnabled
  };
})(window);
