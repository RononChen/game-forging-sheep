/* =========================================================
   高性能 Canvas 2D 熔炉与 8 阶神羊进化渲染器
   支持：多随机暴击区域（1->2->3->4）、每次敲击随机刷新、线性加速旋转、
         心跳脉冲光环、铁锤蓄力砸击、火星粒子与碎炉碎片
   ========================================================= */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var BASE_RING_SPEED = 1.85;   // 初始旋转速度（rad/s）
  var LINEAR_SPEED_STEP = 0.28; // 每次敲击线性加速步长（rad/s）

  var TIER_PALETTES = [
    { min: 0,  name: '泥胚小羊', body: '#b89f8d', belly: '#d9c6b8', horn: '#7d6859', glow: 'rgba(210,175,140,0.28)', aura: '#d4a373', crown: false, wings: false },
    { min: 1,  name: '赤铜福羊', body: '#d97a4a', belly: '#f2b895', horn: '#8f421f', glow: 'rgba(235,120,65,0.42)',  aura: '#f28f52', crown: false, wings: false },
    { min: 3,  name: '鎏金瑞羊', body: '#f4c04e', belly: '#fff0bd', horn: '#b87414', glow: 'rgba(255,204,77,0.55)',  aura: '#ffd257', crown: false, wings: false },
    { min: 5,  name: '碧玉灵羊', body: '#36c9a5', belly: '#b8fff0', horn: '#f4c04e', glow: 'rgba(54,201,165,0.55)',  aura: '#5cf2cd', crown: true,  wings: false },
    { min: 7,  name: '烈焰炎羊', body: '#ff5247', belly: '#ffd2a6', horn: '#ffe066', glow: 'rgba(255,82,71,0.68)',   aura: '#ff7043', crown: true,  wings: false },
    { min: 9,  name: '紫微玄羊', body: '#a855f7', belly: '#efd6ff', horn: '#ffd86f', glow: 'rgba(182,102,255,0.74)', aura: '#c084fc', crown: true,  wings: true  },
    { min: 11, name: '焚天星羊', body: '#ff2e63', belly: '#fff1b8', horn: '#fff4a3', glow: 'rgba(255,70,130,0.82)',  aura: '#ff9e44', crown: true,  wings: true  },
    { min: 14, name: '至尊羊皇', body: '#fff3b0', belly: '#ffffff', horn: '#ff9f1c', glow: 'rgba(255,228,118,0.95)', aura: '#ffe66d', crown: true,  wings: true  }
  ];

  function getPalette(level) {
    var result = TIER_PALETTES[0];
    for (var i = 0; i < TIER_PALETTES.length; i++) {
      if (level >= TIER_PALETTES[i].min) {
        result = TIER_PALETTES[i];
      }
    }
    return result;
  }

  function normAngle(a) {
    var r = a % TWO_PI;
    return r < 0 ? r + TWO_PI : r;
  }

  function angleDiff(a, b) {
    var d = Math.abs(normAngle(a) - normAngle(b));
    return d > Math.PI ? TWO_PI - d : d;
  }

  function FurnaceRenderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 320;
    this.height = 360;
    this.dpr = Math.min(global.devicePixelRatio || 1, 2);

    this.level = 0;
    this.hitCount = 0;
    this.mode = 'idle'; // idle | charging | impact | shattered
    this.time = 0;

    // 旋转指针与多随机暴击区域
    this.pointerAngle = 0;
    this.ringSpeed = BASE_RING_SPEED;
    this.critZones = []; // [{ center: rad, halfArc: rad }]
    this.zoneFlashAlpha = 0;

    // 动画状态
    this.hammerAngle = -0.35;
    this.chargeProgress = 0;
    this.squash = 1;
    this.flashAlpha = 0;
    this.flashColor = '#ffd86f';
    this.shieldFlash = 0;

    // 音画同步：心跳鼓点与 BGM 节拍驱动圆环 + 羊羊同步跳动
    this.heartBeat = 0;      // 0..1 强心跳膨胀值（圆环半径+羊羊缩放+外扩波纹）
    this.grooveBeat = 0;     // 0..1 BGM 旋律律动弹跳
    this.lastAudioBeatTime = -10;
    this.fallbackBeatAcc = 0;
    this.beatRings = [];     // 圆环心跳扩散细波纹

    this.sparks = [];
    this.embers = [];
    this.shockwaves = [];
    this.shards = [];

    this._initEmbers();
    this.randomizeCritZones(1, false);
    this.resize();
  }

  FurnaceRenderer.prototype._initEmbers = function () {
    this.embers = [];
    for (var i = 0; i < 28; i++) {
      this.embers.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.2 + Math.random() * 2.4,
        vy: 0.08 + Math.random() * 0.18,
        alpha: 0.25 + Math.random() * 0.65,
        phase: Math.random() * TWO_PI
      });
    }
  };

  FurnaceRenderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = Math.min(global.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  };

  // 线性加速：每次敲击速度线性递增
  FurnaceRenderer.prototype.updateRingSpeed = function (hitCount) {
    this.hitCount = Math.max(0, hitCount || 0);
    this.ringSpeed = BASE_RING_SPEED + this.hitCount * LINEAR_SPEED_STEP;
  };

  // 随机生成 count 个互不重叠的暴击区域（1 ~ 4 个）
  FurnaceRenderer.prototype.randomizeCritZones = function (count, avoidPointer) {
    var zoneCount = Math.max(1, Math.min(4, count || 1));
    // 区域越多，单个弧宽略微精致，保持总覆盖率既爽又有挑战
    var halfArc = zoneCount === 1 ? 0.36 : (zoneCount === 2 ? 0.31 : (zoneCount === 3 ? 0.27 : 0.24));
    var minGap = halfArc * 2 + 0.24;

    var placed = [];
    var pointer = normAngle(this.pointerAngle);

    // 采用随机偏移的扇区分配 + 碰撞校验，确保绝不重叠且完全随机
    var attempts = 0;
    while (placed.length < zoneCount && attempts < 160) {
      attempts += 1;
      var candidate = Math.random() * TWO_PI;

      // 避免新刷出来的暴击区刚好贴在指针正下方导致误判
      if (avoidPointer && placed.length === 0 && angleDiff(candidate, pointer) < halfArc + 0.42) {
        continue;
      }

      var ok = true;
      for (var i = 0; i < placed.length; i++) {
        if (angleDiff(candidate, placed[i].center) < minGap) {
          ok = false;
          break;
        }
      }
      if (ok) {
        placed.push({ center: candidate, halfArc: halfArc });
      }
    }

    // 兜底：若极少数随机碰撞未满，按随机起始角均匀分布
    if (placed.length < zoneCount) {
      placed = [];
      var baseOffset = Math.random() * TWO_PI;
      for (var k = 0; k < zoneCount; k++) {
        var jitter = (Math.random() - 0.5) * 0.22;
        placed.push({
          center: normAngle(baseOffset + (TWO_PI / zoneCount) * k + jitter),
          halfArc: halfArc
        });
      }
    }

    this.critZones = placed;
    this.zoneFlashAlpha = 0.85;
  };

  FurnaceRenderer.prototype.setLevel = function (level) {
    this.level = level;
    if (this.mode === 'shattered') {
      this.mode = 'idle';
      this.shards = [];
    }
  };

  // 精确评估当前指针落点：返回 perfect(中心靶心) / wealth(暴击条其他位置) / normal(非暴击区) 与距离比例
  var CENTER_CORE_RATIO = 0.22; // 暴击条正中央 22% 区间为“完美锻造”靶心

  FurnaceRenderer.prototype.evaluateHit = function () {
    var p = normAngle(this.pointerAngle);
    for (var i = 0; i < this.critZones.length; i++) {
      var z = this.critZones[i];
      var dist = angleDiff(p, z.center);
      if (dist <= z.halfArc) {
        var normDist = dist / z.halfArc; // 0 = 正中心, 1 = 暴击条边缘
        if (normDist <= CENTER_CORE_RATIO) {
          return { grade: 'perfect', ratio: 1.0, zoneIndex: i, normDist: normDist };
        }
        // 暴击条其他位置：按距中心远近线性从 0.96 过渡到 0.55（严格高于非暴击区的 0.50）
        var edgeProgress = (normDist - CENTER_CORE_RATIO) / (1 - CENTER_CORE_RATIO);
        var ratio = 0.96 - edgeProgress * 0.41;
        return { grade: 'wealth', ratio: ratio, zoneIndex: i, normDist: normDist };
      }
    }
    return { grade: 'normal', ratio: 0.5, zoneIndex: -1, normDist: 1.5 };
  };

  FurnaceRenderer.prototype.getActiveCritZoneIndex = function () {
    return this.evaluateHit().zoneIndex;
  };

  FurnaceRenderer.prototype.isInCritZone = function () {
    return this.evaluateHit().zoneIndex !== -1;
  };

  FurnaceRenderer.prototype.getRingSpeedMultiplier = function () {
    return (this.ringSpeed / BASE_RING_SPEED).toFixed(1);
  };

  // 供 audio.js 实时回调：精准驱动圆环与羊羊的双拍心跳 & BGM 律动
  FurnaceRenderer.prototype.pulseBeat = function (type, strength, isFallback) {
    if (!isFallback) {
      this.lastAudioBeatTime = this.time;
    }
    var s = Math.max(0.15, Math.min(1, strength || 0.5));
    if (type === 'heart') {
      this.heartBeat = Math.max(this.heartBeat, s);
      this.beatRings.push({
        offset: 0,
        maxOffset: 20 + s * 18,
        alpha: 0.42 + s * 0.35,
        color: this.level >= 7 ? '#ff5c6c' : '#ffd86f'
      });
    } else if (type === 'heart_sub') {
      this.heartBeat = Math.max(this.heartBeat, s * 0.78);
    } else if (type === 'groove') {
      this.grooveBeat = Math.max(this.grooveBeat, s * 0.65);
    }
  };

  FurnaceRenderer.prototype.startCharge = function () {
    this.mode = 'charging';
    this.chargeProgress = 0;
  };

  FurnaceRenderer.prototype.triggerSuccess = function (newLevel, grade) {
    var isPerfect = grade === 'perfect';
    var isWealth = grade === 'wealth';
    this.level = newLevel;
    this.mode = 'impact';
    this.squash = isPerfect ? 0.7 : (isWealth ? 0.78 : 0.86);
    this.hammerAngle = 0.28;
    this.flashAlpha = isPerfect ? 0.72 : (isWealth ? 0.44 : 0.22);
    this.flashColor = isPerfect ? '#ffffff' : (isWealth ? '#ffd061' : '#f2a365');

    var cx = this.width * 0.5;
    var cy = this.height * 0.5;
    this.shockwaves.push({ x: cx, y: cy, r: 22, maxR: Math.min(this.width, this.height) * (isPerfect ? 0.54 : 0.44), alpha: 0.95, color: this.flashColor });
    if (isPerfect) {
      this.shockwaves.push({ x: cx, y: cy, r: 10, maxR: Math.min(this.width, this.height) * 0.6, alpha: 0.92, color: '#ffe875' });
    }
    this._spawnSparks(cx, cy, isPerfect ? 88 : (isWealth ? 48 : 22), isPerfect ? '#fff3a1' : (isWealth ? '#ffb74d' : '#e09f7d'));
  };

  FurnaceRenderer.prototype.triggerShieldSave = function () {
    this.mode = 'impact';
    this.squash = 0.85;
    this.hammerAngle = 0.2;
    this.shieldFlash = 1;
    this.flashAlpha = 0.42;
    this.flashColor = '#67f3ff';
    var cx = this.width * 0.5;
    var cy = this.height * 0.5;
    this.shockwaves.push({ x: cx, y: cy, r: 26, maxR: Math.min(this.width, this.height) * 0.48, alpha: 1, color: '#67f3ff' });
    this._spawnSparks(cx, cy, 48, '#7df9ff');
  };

  FurnaceRenderer.prototype.triggerShatter = function () {
    var pal = getPalette(this.level);
    this.mode = 'shattered';
    this.hammerAngle = 0.35;
    this.flashAlpha = 0.72;
    this.flashColor = '#ff3b4e';

    var cx = this.width * 0.5;
    var cy = this.height * 0.5;
    this.shockwaves.push({ x: cx, y: cy, r: 18, maxR: Math.min(this.width, this.height) * 0.52, alpha: 1, color: '#ff4d5a' });
    this._spawnSparks(cx, cy, 64, '#ff6b6b');

    this.shards = [];
    for (var i = 0; i < 62; i++) {
      var angle = Math.random() * TWO_PI;
      var speed = 110 + Math.random() * 290;
      this.shards.push({
        x: cx + (Math.random() - 0.5) * 44,
        y: cy + (Math.random() - 0.5) * 44,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 90,
        size: 6 + Math.random() * 11,
        rot: Math.random() * TWO_PI,
        vrot: (Math.random() - 0.5) * 14,
        color: i % 3 === 0 ? pal.horn : (i % 2 === 0 ? pal.body : '#ffe8a3'),
        alpha: 1
      });
    }
  };

  FurnaceRenderer.prototype._spawnSparks = function (x, y, count, mainColor) {
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * TWO_PI;
      var spd = 90 + Math.random() * 280;
      this.sparks.push({
        x: x,
        y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        life: 0.45 + Math.random() * 0.5,
        maxLife: 0.95,
        size: 2 + Math.random() * 3.5,
        color: i % 4 === 0 ? '#ffffff' : mainColor
      });
    }
  };

  FurnaceRenderer.prototype.update = function (dt) {
    this.time += dt;

    if (this.mode === 'idle') {
      this.pointerAngle = normAngle(this.pointerAngle + this.ringSpeed * dt);
      this.hammerAngle += (-0.42 - this.hammerAngle) * Math.min(1, dt * 8);
    } else if (this.mode === 'charging') {
      this.chargeProgress = Math.min(1, this.chargeProgress + dt * 2.2);
      var targetHammer = -1.25 - Math.sin(this.time * 36) * 0.05;
      this.hammerAngle += (targetHammer - this.hammerAngle) * Math.min(1, dt * 12);
    } else if (this.mode === 'impact') {
      this.hammerAngle += (-0.42 - this.hammerAngle) * Math.min(1, dt * 6);
      if (Math.abs(this.squash - 1) < 0.02 && this.flashAlpha < 0.04) {
        this.mode = 'idle';
      }
    }

    this.squash += (1 - this.squash) * Math.min(1, dt * 10);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.9);
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 1.6);
    this.zoneFlashAlpha = Math.max(0, this.zoneFlashAlpha - dt * 2.5);
    this.heartBeat = Math.max(0, this.heartBeat - dt * 4.6);
    this.grooveBeat = Math.max(0, this.grooveBeat - dt * 5.2);

    // 静音或首次点击前：自动按同等 BPM 驱动视觉心跳，保证无声信息流里圆环和羊羊也在呼吸跳动
    if (this.mode !== 'shattered' && (this.time - this.lastAudioBeatTime) > 0.85) {
      var bpm = 112 + Math.min(this.level, 15) * 2.6;
      var beatPeriod = (60 / bpm) * (this.level >= 6 ? 1 : 2);
      this.fallbackBeatAcc += dt;
      if (this.fallbackBeatAcc >= beatPeriod) {
        this.fallbackBeatAcc -= beatPeriod;
        var baseStrength = 0.38 + Math.min(0.5, this.level * 0.04);
        this.pulseBeat('heart', baseStrength, true);
      }
    }

    for (var br = this.beatRings.length - 1; br >= 0; br--) {
      var b = this.beatRings[br];
      b.offset += (b.maxOffset - b.offset) * Math.min(1, dt * 9);
      b.alpha -= dt * 1.8;
      if (b.alpha <= 0) this.beatRings.splice(br, 1);
    }

    for (var i = 0; i < this.embers.length; i++) {
      var e = this.embers[i];
      e.y -= e.vy * dt * (1 + this.level * 0.08);
      if (e.y < -0.05) {
        e.y = 1.05;
        e.x = Math.random();
      }
    }

    for (var s = this.shockwaves.length - 1; s >= 0; s--) {
      var sw = this.shockwaves[s];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 9);
      sw.alpha -= dt * 2.2;
      if (sw.alpha <= 0) this.shockwaves.splice(s, 1);
    }

    for (var p = this.sparks.length - 1; p >= 0; p--) {
      var sp = this.sparks[p];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 420 * dt;
      sp.life -= dt;
      if (sp.life <= 0) this.sparks.splice(p, 1);
    }

    for (var k = this.shards.length - 1; k >= 0; k--) {
      var sh = this.shards[k];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 580 * dt;
      sh.rot += sh.vrot * dt;
      sh.alpha -= dt * 0.85;
      if (sh.alpha <= 0) this.shards.splice(k, 1);
    }
  };

  FurnaceRenderer.prototype.draw = function () {
    var ctx = this.ctx;
    var w = this.width;
    var h = this.height;
    var cx = w * 0.5;
    var cy = h * 0.5;
    var minSide = Math.min(w, h);
    var ringR = minSide * 0.36;
    var pal = getPalette(this.level);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, w, h);

    // 1. 背景炉火光晕（跟随真实心跳鼓点膨胀呼吸）
    var beatPulse = 1 + this.heartBeat * 0.22 + this.grooveBeat * 0.06;
    var bgGrad = ctx.createRadialGradient(cx, cy, ringR * 0.1, cx, cy, ringR * 1.65 * beatPulse);
    bgGrad.addColorStop(0, pal.glow);
    bgGrad.addColorStop(0.55, 'rgba(130, 22, 26, 0.16)');
    bgGrad.addColorStop(1, 'rgba(15, 6, 7, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. 上升火星
    for (var i = 0; i < this.embers.length; i++) {
      var e = this.embers[i];
      var ex = e.x * w + Math.sin(this.time * 2 + e.phase) * 8;
      var ey = e.y * h;
      ctx.beginPath();
      ctx.arc(ex, ey, e.r, 0, TWO_PI);
      ctx.fillStyle = 'rgba(255, 205, 105, ' + (e.alpha * 0.7) + ')';
      ctx.fill();
    }

    // 3. 高阶放射神光射线（+3以上激活）
    if (this.level >= 3 && this.mode !== 'shattered') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.time * (0.28 + this.level * 0.03));
      var rayCount = this.level >= 9 ? 14 : 8;
      for (var r = 0; r < rayCount; r++) {
        ctx.rotate(TWO_PI / rayCount);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-10, -ringR * 1.18);
        ctx.lineTo(10, -ringR * 1.18);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 220, 120, ' + (0.04 + Math.min(this.level, 15) * 0.008) + ')';
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. 熔炉底座光盘
    ctx.save();
    ctx.translate(cx, cy + ringR * 0.56);
    ctx.scale(1, 0.3);
    var baseGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, ringR * 0.82);
    baseGrad.addColorStop(0, 'rgba(255, 210, 112, 0.52)');
    baseGrad.addColorStop(0.65, 'rgba(180, 42, 32, 0.3)');
    baseGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, ringR * 0.82, 0, TWO_PI);
    ctx.fillStyle = baseGrad;
    ctx.fill();
    ctx.restore();

    // 5. 多随机暴击旋转光环（随心跳鼓点弹性微扩 + 外圈脉冲波纹）
    var animatedRingR = ringR * (1 + this.heartBeat * 0.048 + this.grooveBeat * 0.015);
    this._drawTimingRing(ctx, cx, cy, animatedRingR);

    // 6. 中央神羊主体（随心跳鼓点 Q 弹跳动 + BGM 轻度律动点头）
    if (this.mode !== 'shattered') {
      var bob = Math.sin(this.time * 3.2) * 3 - this.grooveBeat * 4.5 - this.heartBeat * 3;
      var jitterX = this.mode === 'charging' ? (Math.random() - 0.5) * (4 + this.level * 0.4) : 0;
      var jitterY = this.mode === 'charging' ? (Math.random() - 0.5) * (4 + this.level * 0.4) : 0;
      var beatScaleX = 1 + this.heartBeat * 0.11 + this.grooveBeat * 0.025;
      var beatScaleY = 1 + this.heartBeat * 0.095 - this.grooveBeat * 0.02;
      ctx.save();
      ctx.translate(cx + jitterX, cy + bob + jitterY);
      ctx.scale((2 - this.squash) * beatScaleX, this.squash * beatScaleY);
      this._drawSheep(ctx, ringR * 0.62, pal, this.level);
      ctx.restore();
    }

    // 7. 锻造金锤
    this._drawHammer(ctx, cx + ringR * 0.64, cy - ringR * 0.34, minSide * 0.22);

    // 8. 防碎护盾圈
    if (this.shieldFlash > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 0.78, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(103, 243, 255, ' + this.shieldFlash + ')';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }

    // 9. 冲击波
    for (var swi = 0; swi < this.shockwaves.length; swi++) {
      var sw = this.shockwaves[swi];
      ctx.save();
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, TWO_PI);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }

    // 10. 火花粒子
    for (var pi = 0; pi < this.sparks.length; pi++) {
      var sp = this.sparks[pi];
      ctx.save();
      ctx.globalAlpha = Math.max(0, sp.life / sp.maxLife);
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }

    // 11. 碎炉碎片
    for (var ki = 0; ki < this.shards.length; ki++) {
      var sh = this.shards[ki];
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.globalAlpha = Math.max(0, sh.alpha);
      ctx.fillStyle = sh.color;
      ctx.beginPath();
      ctx.moveTo(-sh.size * 0.5, -sh.size * 0.4);
      ctx.lineTo(sh.size * 0.6, -sh.size * 0.1);
      ctx.lineTo(0, sh.size * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 12. 撞击闪屏
    if (this.flashAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = this.flashAlpha * 0.45;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    ctx.restore();
  };

  FurnaceRenderer.prototype._drawTimingRing = function (ctx, cx, cy, r) {
    var activeIdx = this.getActiveCritZoneIndex();
    var inAnyCrit = activeIdx !== -1;

    ctx.save();
    // 心跳外扩细波纹（每次鼓点敲下从圆环向外荡开）
    for (var bi = 0; bi < this.beatRings.length; bi++) {
      var br = this.beatRings[bi];
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r + br.offset, 0, TWO_PI);
      ctx.strokeStyle = br.color;
      ctx.globalAlpha = Math.max(0, br.alpha);
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 底层轨道（随心跳亮起微弱呼吸边）
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(255, 220, 150, ' + (0.16 + this.heartBeat * 0.22) + ')';
    ctx.lineWidth = 8 + this.heartBeat * 2.5;
    ctx.stroke();

    // 绘制每一个随机暴击弧段 + 正中央「完美靶心」高亮标记
    for (var i = 0; i < this.critZones.length; i++) {
      var z = this.critZones[i];
      var isHot = (i === activeIdx);
      var coreHalf = z.halfArc * CENTER_CORE_RATIO;

      // 暴击条主体（发财锻造区）
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, z.center - z.halfArc, z.center + z.halfArc);
      ctx.strokeStyle = isHot ? '#ffe875' : (this.zoneFlashAlpha > 0.2 ? '#fff0a6' : '#f6c453');
      ctx.lineWidth = isHot ? 13 : (9 + this.zoneFlashAlpha * 3);
      ctx.lineCap = 'round';
      ctx.shadowColor = isHot ? '#ffe875' : '#ffd86f';
      ctx.shadowBlur = isHot ? 18 : 9;
      ctx.stroke();

      // 正中央完美靶心段（完美锻造区：高饱和亮白金光点）
      ctx.beginPath();
      ctx.arc(cx, cy, r, z.center - coreHalf, z.center + coreHalf);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isHot ? 15 : 11;
      ctx.lineCap = 'round';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 16;
      ctx.stroke();

      // 靶心中心菱形宝石点
      var bx = cx + Math.cos(z.center) * r;
      var by = cy + Math.sin(z.center) * r;
      ctx.beginPath();
      ctx.arc(bx, by, isHot ? 5.2 : 4, 0, TWO_PI);
      ctx.fillStyle = '#ff3b5c';
      ctx.fill();
      ctx.restore();

      // 弧段外侧小标“神锻”
      var labelR = r + 18;
      var lx = cx + Math.cos(z.center) * labelR;
      var ly = cy + Math.sin(z.center) * labelR;
      ctx.fillStyle = isHot ? '#ffffff' : '#ffe49c';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('神锻', lx, ly);
    }

    // 指针尾迹（速度越快尾迹越长，线性加速体感清晰可见）
    var trailSteps = 6;
    var trailSpan = Math.min(0.42, 0.08 + this.ringSpeed * 0.05);
    for (var t = trailSteps; t >= 1; t--) {
      var ta = this.pointerAngle - (trailSpan * t) / trailSteps;
      var tx = cx + Math.cos(ta) * r;
      var ty = cy + Math.sin(ta) * r;
      ctx.beginPath();
      ctx.arc(tx, ty, 6.5 * (1 - t / (trailSteps + 1)), 0, TWO_PI);
      ctx.fillStyle = inAnyCrit
        ? ('rgba(255, 246, 175, ' + (0.45 * (1 - t / (trailSteps + 1))) + ')')
        : ('rgba(255, 92, 108, ' + (0.38 * (1 - t / (trailSteps + 1))) + ')');
      ctx.fill();
    }

    // 旋转指针光球
    var px = cx + Math.cos(this.pointerAngle) * r;
    var py = cy + Math.sin(this.pointerAngle) * r;
    ctx.beginPath();
    ctx.arc(px, py, inAnyCrit ? 9.5 : 8, 0, TWO_PI);
    ctx.fillStyle = inAnyCrit ? '#ffffff' : '#ff5c6c';
    ctx.shadowColor = inAnyCrit ? '#fff3a1' : '#ff4d5a';
    ctx.shadowBlur = inAnyCrit ? 20 : 14;
    ctx.fill();
    ctx.restore();
  };

  FurnaceRenderer.prototype._drawSheep = function (ctx, size, pal, level) {
    ctx.save();

    if (pal.wings) {
      ctx.save();
      ctx.strokeStyle = pal.aura;
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.72;
      for (var side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        ctx.moveTo(side * size * 0.45, 0);
        ctx.quadraticCurveTo(side * size * 1.18, -size * 0.62, side * size * 0.96, size * 0.15);
        ctx.quadraticCurveTo(side * size * 0.72, size * 0.25, side * size * 0.45, size * 0.16);
        ctx.fillStyle = pal.glow;
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.fillStyle = pal.body;
    ctx.shadowColor = pal.aura;
    ctx.shadowBlur = 14 + level * 1.4;
    var puffs = [
      { x: 0, y: 0, r: size * 0.56 },
      { x: -size * 0.38, y: -size * 0.12, r: size * 0.34 },
      { x: size * 0.38, y: -size * 0.12, r: size * 0.34 },
      { x: -size * 0.32, y: size * 0.24, r: size * 0.32 },
      { x: size * 0.32, y: size * 0.24, r: size * 0.32 },
      { x: 0, y: -size * 0.38, r: size * 0.35 },
      { x: 0, y: size * 0.3, r: size * 0.34 }
    ];
    for (var i = 0; i < puffs.length; i++) {
      ctx.beginPath();
      ctx.arc(puffs[i].x, puffs[i].y, puffs[i].r, 0, TWO_PI);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    var hornScale = 1 + Math.min(level, 15) * 0.032;
    ctx.strokeStyle = pal.horn;
    ctx.lineWidth = Math.max(6, size * 0.13);
    ctx.lineCap = 'round';
    for (var s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.arc(s * size * 0.42, -size * 0.34, size * 0.22 * hornScale, s === -1 ? Math.PI * 0.35 : Math.PI * 0.65, s === -1 ? Math.PI * 1.75 : -Math.PI * 0.75, s === 1);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.ellipse(0, size * 0.06, size * 0.36, size * 0.3, 0, 0, TWO_PI);
    ctx.fillStyle = pal.belly;
    ctx.fill();

    ctx.fillStyle = pal.horn;
    ctx.beginPath();
    ctx.ellipse(-size * 0.42, -size * 0.02, size * 0.14, size * 0.07, -0.35, 0, TWO_PI);
    ctx.ellipse(size * 0.42, -size * 0.02, size * 0.14, size * 0.07, 0.35, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = '#23100c';
    if (this.mode === 'charging') {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#23100c';
      ctx.beginPath();
      ctx.moveTo(-size * 0.2, 0);
      ctx.lineTo(-size * 0.1, size * 0.06);
      ctx.lineTo(-size * 0.2, size * 0.12);
      ctx.moveTo(size * 0.2, 0);
      ctx.lineTo(size * 0.1, size * 0.06);
      ctx.lineTo(size * 0.2, size * 0.12);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-size * 0.15, size * 0.03, size * 0.06, 0, TWO_PI);
      ctx.arc(size * 0.15, size * 0.03, size * 0.06, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-size * 0.13, size * 0.01, size * 0.022, 0, TWO_PI);
      ctx.arc(size * 0.17, size * 0.01, size * 0.022, 0, TWO_PI);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(255, 95, 110, 0.38)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.23, size * 0.13, size * 0.07, size * 0.04, 0, 0, TWO_PI);
    ctx.ellipse(size * 0.23, size * 0.13, size * 0.07, size * 0.04, 0, 0, TWO_PI);
    ctx.fill();

    ctx.strokeStyle = '#5c2c1d';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, size * 0.12, size * 0.08, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    if (pal.crown) {
      ctx.save();
      ctx.translate(0, -size * 0.66);
      ctx.fillStyle = '#ffd86f';
      ctx.strokeStyle = '#a85d08';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-size * 0.24, size * 0.12);
      ctx.lineTo(-size * 0.28, -size * 0.12);
      ctx.lineTo(-size * 0.1, 0);
      ctx.lineTo(0, -size * 0.2);
      ctx.lineTo(size * 0.1, 0);
      ctx.lineTo(size * 0.28, -size * 0.12);
      ctx.lineTo(size * 0.24, size * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#8f111c';
    ctx.strokeStyle = '#ffe8a3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(-size * 0.28, size * 0.42, size * 0.56, size * 0.28, 8);
    } else {
      ctx.rect(-size * 0.28, size * 0.42, size * 0.56, size * 0.28);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff5cc';
    ctx.font = '900 ' + Math.round(size * 0.2) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('+' + level, 0, size * 0.56);

    if (this.mode === 'charging' && level >= 4) {
      ctx.strokeStyle = 'rgba(255, 65, 80, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-size * 0.12, -size * 0.22);
      ctx.lineTo(0, -size * 0.05);
      ctx.lineTo(-size * 0.08, size * 0.14);
      ctx.lineTo(size * 0.1, size * 0.26);
      ctx.stroke();
    }

    ctx.restore();
  };

  FurnaceRenderer.prototype._drawHammer = function (ctx, x, y, len) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.hammerAngle);

    ctx.fillStyle = '#8b4513';
    ctx.strokeStyle = '#f6c453';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-5, -len * 0.1, 10, len * 0.95);
    ctx.strokeRect(-5, -len * 0.1, 10, len * 0.95);

    var headGrad = ctx.createLinearGradient(-len * 0.4, -len * 0.25, len * 0.4, len * 0.1);
    headGrad.addColorStop(0, '#fff2b2');
    headGrad.addColorStop(0.5, '#f6c453');
    headGrad.addColorStop(1, '#b8680a');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(-len * 0.44, -len * 0.34, len * 0.88, len * 0.42, 8);
    } else {
      ctx.rect(-len * 0.44, -len * 0.34, len * 0.88, len * 0.42);
    }
    ctx.fill();
    ctx.strokeStyle = '#5c2800';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#8f111c';
    ctx.font = '900 ' + Math.round(len * 0.23) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('發', 0, -len * 0.13);

    ctx.restore();
  };

  global.FurnaceRenderer = FurnaceRenderer;
  global.SHEEP_TIERS = TIER_PALETTES;
})(window);
