/* =========================================================
   《再敲一下就收手 · 2027开运金羊炉》核心状态机与精算博弈
   1. 距离精确积分（精确到十位数）：
      - 暴击条中心靶心（前22%）：100% 最高涨幅 ->「🌟 完美锻造！」
      - 暴击条其他位置：按距中心线性插值 96%~55% ->「💰 发财锻造！」
      - 非暴击区域：50%（中心得分的一半）->「🔨 普通锻造」
   2. 分数区间动态降爆算法：
      - 根据当前累计得分在 [理论最低分, 理论最高分] 中的达成度 P (0..1)
      - 划分 C / B / A / S 四档分数区间，最高直降 60% 默认爆率
      - 再叠加本锤落点加成（完美中心×0.75 / 发财暴击×0.88 / 普通×1.0）
   3. 4/6/8 次后暴击区依次 +1（1->2->3->4），每次敲击线性提速并随机刷新
   ========================================================= */
(function (global) {
  'use strict';

  var BASE_START_WORTH = 100;

  // 每级最高涨幅 maxGain（100 整数倍）与默认基础爆率 baseBoom（C档最低分且未中暴击区时的爆率）
  var LEVEL_TABLE = [
    { lv: 0,  maxGain: 200,     baseBoom: 0,  tier: '泥胚小羊', beat: 5.00  },
    { lv: 1,  maxGain: 400,     baseBoom: 0,  tier: '赤铜福羊', beat: 18.24 },
    { lv: 2,  maxGain: 1000,    baseBoom: 6,  tier: '赤铜福羊', beat: 31.65 },
    { lv: 3,  maxGain: 2200,    baseBoom: 12, tier: '鎏金瑞羊', beat: 46.80 },
    { lv: 4,  maxGain: 5000,    baseBoom: 18, tier: '鎏金瑞羊', beat: 59.35 },
    { lv: 5,  maxGain: 10000,   baseBoom: 25, tier: '碧玉灵羊', beat: 71.18 },
    { lv: 6,  maxGain: 20000,   baseBoom: 32, tier: '碧玉灵羊', beat: 79.42 },
    { lv: 7,  maxGain: 30000,   baseBoom: 40, tier: '烈焰炎羊', beat: 86.15 },
    { lv: 8,  maxGain: 60000,   baseBoom: 50, tier: '烈焰炎羊', beat: 91.08 },
    { lv: 9,  maxGain: 140000,  baseBoom: 58, tier: '紫微玄羊', beat: 94.76 },
    { lv: 10, maxGain: 260000,  baseBoom: 64, tier: '紫微玄羊', beat: 97.14 },
    { lv: 11, maxGain: 470000,  baseBoom: 70, tier: '焚天星羊', beat: 98.52 },
    { lv: 12, maxGain: 890000,  baseBoom: 75, tier: '焚天星羊', beat: 99.28 },
    { lv: 13, maxGain: 2000000, baseBoom: 80, tier: '焚天星羊', beat: 99.69 },
    { lv: 14, maxGain: 5000000, baseBoom: 85, tier: '至尊羊皇', beat: 99.91 },
    { lv: 15, maxGain: 0,       baseBoom: 0,  tier: '至尊羊皇', beat: 99.99 }
  ];

  // 预计算每一级的理论最低分 MinScore(L) 与理论最高分 MaxScore(L)
  var MIN_SCORE_BY_LV = [BASE_START_WORTH];
  var MAX_SCORE_BY_LV = [BASE_START_WORTH];
  for (var lvIdx = 0; lvIdx < 15; lvIdx++) {
    var mg = LEVEL_TABLE[lvIdx].maxGain;
    MIN_SCORE_BY_LV[lvIdx + 1] = MIN_SCORE_BY_LV[lvIdx] + Math.round((mg * 0.5) / 10) * 10;
    MAX_SCORE_BY_LV[lvIdx + 1] = MAX_SCORE_BY_LV[lvIdx] + mg;
  }

  var TICKER_FEED = [
    '浙江网友 刚把 +12 焚天星羊 敲碎了😭 痛失 ￥998,900',
    '广东欧皇 全程S档满分减爆 稳冲 +11 焚天星羊🔥',
    '四川赌怪 连踩 5 次中心靶心 触发🌟鸿运神锻！',
    '上海网友 连续普通一锤掉进C档 结果 +8 当场碎炉💥',
    '北京大神 靠 4 金区旺运暴击 逆天拿下 +14 至尊羊皇',
    '江苏网友 稳健收手 落袋 ￥68,900 评论区求超越',
    '湖南老铁 刚刚一锤定音 登顶 +15 至尊羊皇 👑',
    '山东网友 S档把 +8 默认50%爆率压到15% 爽翻了'
  ];

  // 4次以后+1（2个），6次以后再+1（3个），8次以后再+1（4个）
  function calcCritZoneCount(hitCount) {
    if (hitCount >= 8) return 4;
    if (hitCount >= 6) return 3;
    if (hitCount >= 4) return 2;
    return 1;
  }

  // 精确到十位数的涨幅计算
  function calcGainByRatio(level, ratio) {
    var mg = LEVEL_TABLE[level].maxGain;
    if (mg <= 0) return 0;
    return Math.max(10, Math.round((mg * ratio) / 10) * 10);
  }

  // 根据当前等级与当前累计分数，计算分数达成度 P、所属分数区间(C/B/A/S) 与降爆折扣(0 ~ 0.60)
  function evalScoreTier(level, currentWorth) {
    if (level <= 0) {
      return { progress: 1, rank: 'S', discount: 0.60, label: 'S档满分' };
    }
    var minS = MIN_SCORE_BY_LV[level];
    var maxS = MAX_SCORE_BY_LV[level];
    var span = Math.max(1, maxS - minS);
    var p = (currentWorth - minS) / span;
    if (p < 0) p = 0;
    if (p > 1) p = 1;

    var rank, discount, label;
    if (p >= 0.85) {
      rank = 'S';
      discount = 0.48 + ((p - 0.85) / 0.15) * 0.12; // 48% ~ 60%
      label = 'S档护体';
    } else if (p >= 0.55) {
      rank = 'A';
      discount = 0.28 + ((p - 0.55) / 0.30) * 0.20; // 28% ~ 48%
      label = 'A档高分';
    } else if (p >= 0.25) {
      rank = 'B';
      discount = 0.10 + ((p - 0.25) / 0.30) * 0.18; // 10% ~ 28%
      label = 'B档中分';
    } else {
      rank = 'C';
      discount = (p / 0.25) * 0.10;                 // 0% ~ 10%
      label = 'C档低分';
    }
    return { progress: p, rank: rank, discount: discount, label: label };
  }

  // 计算指定等级、当前分数、指定落点档位下的最终爆炸概率（整数百分比）
  function calcFinalBoomRate(level, currentWorth, hitGrade) {
    var base = LEVEL_TABLE[level].baseBoom;
    if (base <= 0) return 0;
    // 前 4 阶热身保护：只要命中暴击区（完美/发财），直接 0% 爆炸
    if (level <= 3 && hitGrade !== 'normal') return 0;

    var tier = evalScoreTier(level, currentWorth);
    var hitFactor = hitGrade === 'perfect' ? 0.75 : (hitGrade === 'wealth' ? 0.88 : 1.0);
    var rate = base * (1 - tier.discount) * hitFactor;
    return Math.max(1, Math.round(rate));
  }

  var saved = global.GamePlatform.loadState({
    bestLevel: 0,
    bestCashout: 0,
    shatterCount: 0,
    unlockedMax: 0
  });

  var state = {
    level: 0,
    worth: BASE_START_WORTH,
    hitCount: 0,
    critZoneCount: 1,
    isForging: false,
    charmAvailable: true,
    charmArmed: false,
    perfectCount: 0,
    perfectStreak: 0,
    lastPosterUrl: '',
    directorMode: 'normal', // normal | crash | god
    godStepsLeft: 0,
    titleTaps: 0,
    titleTapTimer: null
  };

  var dom = {
    shell: document.getElementById('app'),
    brandTitle: document.getElementById('brandTitle'),
    btnBgm: document.getElementById('btnBgm'),
    btnSound: document.getElementById('btnSound'),
    btnCodex: document.getElementById('btnCodex'),
    tickerText: document.getElementById('tickerText'),
    uiLevel: document.getElementById('uiLevel'),
    uiWorth: document.getElementById('uiWorth'),
    uiBest: document.getElementById('uiBest'),
    stageArea: document.getElementById('stageArea'),
    canvas: document.getElementById('gameCanvas'),
    uiRiskPill: document.getElementById('uiRiskPill'),
    uiZonePill: document.getElementById('uiZonePill'),
    uiComboPill: document.getElementById('uiComboPill'),
    uiTimingHint: document.getElementById('uiTimingHint'),
    floatLayer: document.getElementById('floatLayer'),
    btnCharm: document.getElementById('btnCharm'),
    uiCharmText: document.getElementById('uiCharmText'),
    uiNextPreview: document.getElementById('uiNextPreview'),
    btnForge: document.getElementById('btnForge'),
    uiForgeMain: document.getElementById('uiForgeMain'),
    uiForgeSub: document.getElementById('uiForgeSub'),
    btnCashout: document.getElementById('btnCashout'),
    uiCashoutText: document.getElementById('uiCashoutText'),
    resultModal: document.getElementById('resultModal'),
    resTag: document.getElementById('resTag'),
    resTitle: document.getElementById('resTitle'),
    resSubtitle: document.getElementById('resSubtitle'),
    posterPreview: document.getElementById('posterPreview'),
    btnSavePoster: document.getElementById('btnSavePoster'),
    btnPlayAgain: document.getElementById('btnPlayAgain'),
    codexModal: document.getElementById('codexModal'),
    codexStats: document.getElementById('codexStats'),
    codexGrid: document.getElementById('codexGrid'),
    btnCloseCodex: document.getElementById('btnCloseCodex'),
    directorBar: document.getElementById('directorBar'),
    dirNormal: document.getElementById('dirNormal'),
    dirCrash: document.getElementById('dirCrash'),
    dirGod: document.getElementById('dirGod'),
    dirClose: document.getElementById('dirClose')
  };

  var renderer = new global.FurnaceRenderer(dom.canvas);
  global.GameAudio.setBeatListener(function (evt) {
    renderer.pulseBeat(evt.type, evt.strength, false);
  });

  function formatMoney(num) {
    return '￥' + Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function triggerShake(big) {
    dom.shell.classList.remove('shake-sm', 'shake-lg');
    void dom.shell.offsetWidth;
    dom.shell.classList.add(big ? 'shake-lg' : 'shake-sm');
  }

  function popText(text, type) {
    var el = document.createElement('div');
    el.className = 'float-pop ' + (type || 'success');
    el.textContent = text;
    dom.floatLayer.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 980);
  }

  function getTitleAndQuote(level, outcome) {
    if (outcome === 'shatter') {
      if (level >= 11) return { badge: '传奇碎炉王', quote: '距离封神只差一锤，贪心是人类永恒的痛' };
      if (level >= 7) return { badge: '嘴硬大冤种', quote: '刚才明明可以见好就收，偏说再敲最后一下' };
      return { badge: '手气热身中', quote: '碎碎平安！2027 羊年把霉运全敲碎了' };
    }
    if (level >= 15) return { badge: '天选至尊羊皇', quote: '全网万中无一！2027 丁未羊年鸿运当头' };
    if (level >= 11) return { badge: '赛博赌圣', quote: '高危区精准踩靶心，这手气建议立刻去买彩票' };
    if (level >= 7) return { badge: '见好就收大师', quote: '懂得在掌声最响时离场，今年必发大财' };
    if (level >= 4) return { badge: '稳健理财人', quote: '小赚也是赚，绝不给熔炉当慈善家' };
    return { badge: '极致稳健老六', quote: '只要我跑得够快，碎炉就追不上我' };
  }

  function calcBeatPercent(level, worth, perfectCount) {
    var base = LEVEL_TABLE[level].beat;
    var scoreTier = evalScoreTier(level, worth);
    var bonus = scoreTier.progress * 0.35 + Math.min(0.25, perfectCount * 0.04);
    return Math.min(99.99, base + bonus).toFixed(2);
  }

  function updateUI() {
    var cur = LEVEL_TABLE[state.level];
    var isMax = state.level >= 15;
    var scoreTier = evalScoreTier(state.level, state.worth);
    var discountPct = Math.round(scoreTier.discount * 100);

    var perfectBoom = isMax ? 0 : calcFinalBoomRate(state.level, state.worth, 'perfect');
    var normalBoom = isMax ? 0 : calcFinalBoomRate(state.level, state.worth, 'normal');

    dom.uiLevel.textContent = '+' + cur.lv + ' ' + cur.tier;
    dom.uiWorth.textContent = formatMoney(state.worth);
    dom.uiBest.textContent = '+' + saved.bestLevel;

    // 风险与分数区间降爆提示条
    dom.uiRiskPill.classList.remove('warn', 'danger');
    if (isMax) {
      dom.uiRiskPill.textContent = '👑 满级至尊羊皇！快领战绩晒图';
    } else if (cur.baseBoom === 0) {
      dom.uiRiskPill.textContent = '热身零爆 · 踩中红心触发鸿运神锻！';
    } else if (perfectBoom <= 10) {
      dom.uiRiskPill.classList.add('warn');
      dom.uiRiskPill.textContent = scoreTier.label + '(-' + discountPct + '%爆) · 神锻爆率 ' + perfectBoom + '%';
    } else {
      dom.uiRiskPill.classList.add('danger');
      dom.uiRiskPill.textContent = scoreTier.label + '(-' + discountPct + '%爆) · 神锻' + perfectBoom + '% / 普通' + normalBoom + '%';
    }

    dom.uiZonePill.textContent = '🎯 金区×' + state.critZoneCount + ' · ' + renderer.getRingSpeedMultiplier() + 'x速';

    if (state.perfectStreak >= 2) {
      dom.uiComboPill.classList.remove('hidden');
      dom.uiComboPill.textContent = '🌟 鸿运连击 x' + state.perfectStreak;
    } else {
      dom.uiComboPill.classList.add('hidden');
    }

    if (state.hitCount < 4) {
      dom.uiTimingHint.innerHTML = '瞄准 <span class="hint-gold">白红靶心</span> 拿满分降爆！再敲 <strong>' + (4 - state.hitCount) + '</strong> 锤金区 +1';
    } else if (state.hitCount < 6) {
      dom.uiTimingHint.innerHTML = '已开 <span class="hint-gold">2 个随机金区</span>！再敲 <strong>' + (6 - state.hitCount) + '</strong> 锤金区再 +1';
    } else if (state.hitCount < 8) {
      dom.uiTimingHint.innerHTML = '已开 <span class="hint-gold">3 个随机金区</span>！再敲 <strong>' + (8 - state.hitCount) + '</strong> 锤满开 4 金区';
    } else {
      dom.uiTimingHint.innerHTML = '🔥 已满开 <span class="hint-gold">4 个随机金区</span> · 高分保住 S 档爆率直降 60%！';
    }

    dom.btnCharm.classList.remove('active', 'used');
    if (!state.charmAvailable) {
      dom.btnCharm.classList.add('used');
      dom.uiCharmText.textContent = '防碎符已消耗（本局无护盾）';
    } else if (state.level < 4) {
      dom.uiCharmText.textContent = '防碎符（+4 起可开启，抵挡 1 次碎炉）';
    } else if (state.charmArmed) {
      dom.btnCharm.classList.add('active');
      dom.uiCharmText.textContent = '已开启防碎护盾 · 下锤绝不碎炉！';
    } else {
      dom.uiCharmText.textContent = '点此启用防碎符（本局剩 1 张）';
    }

    dom.uiNextPreview.textContent = isMax
      ? '已登顶封神'
      : ('神锻 +' + formatMoney(cur.maxGain).slice(1) + ' / 普通 +' + formatMoney(calcGainByRatio(state.level, 0.5)).slice(1));

    dom.btnForge.classList.toggle('gold-mode', isMax);
    dom.btnForge.disabled = state.isForging;
    if (isMax) {
      dom.uiForgeMain.textContent = '👑 生成 +15 至尊封神战绩图';
      dom.uiForgeSub.textContent = '击败全网 99.99% 赌怪，立刻发朋友圈/小红书';
    } else {
      var wealthBoom = calcFinalBoomRate(state.level, state.worth, 'wealth');
      dom.uiForgeMain.textContent = '🔨 再敲一锤！冲刺 +' + (state.level + 1);
      dom.uiForgeSub.textContent = '爆率：鸿运神锻 ' + perfectBoom + '% · 旺运暴击 ' + wealthBoom + '% · 普通 ' + normalBoom + '%';
    }

    if (state.level === 0) {
      dom.btnCashout.disabled = true;
      dom.uiCashoutText.textContent = '💰 见好就收 · 先敲 1 锤开运';
    } else {
      dom.btnCashout.disabled = state.isForging;
      dom.uiCashoutText.textContent = '💰 见好就收 · 带走 ' + formatMoney(state.worth) + '（晒战绩）';
    }
  }

  function showResult(outcome) {
    global.GameAudio.setTensionActive(false);
    var cur = LEVEL_TABLE[state.level];
    var isBoom = outcome === 'shatter';
    var meta = getTitleAndQuote(state.level, outcome);
    var beatPercent = calcBeatPercent(state.level, state.worth, state.perfectCount);

    dom.resTag.className = 'result-tag' + (isBoom ? ' boom' : '');
    dom.resTag.textContent = isBoom ? '贪心碎炉' : (state.level >= 15 ? '满级封神' : '见好就收');
    dom.resTitle.textContent = isBoom
      ? ('+' + state.level + ' 轰然碎裂 · ' + meta.badge)
      : ('落袋 ' + formatMoney(state.worth) + ' · ' + meta.badge);
    dom.resSubtitle.textContent = isBoom
      ? ('痛失 ' + formatMoney(state.worth) + '！截图发评论区比比谁更冤')
      : ('击败全网 ' + beatPercent + '% 赌怪，截图晒到小红书/抖音！');

    state.lastPosterUrl = global.PosterGenerator.generate({
      outcome: outcome,
      level: state.level,
      tierName: cur.tier,
      peakWorth: state.worth,
      beatPercent: beatPercent,
      perfectCount: state.perfectCount,
      badgeTitle: meta.badge,
      quote: meta.quote
    });
    dom.posterPreview.src = state.lastPosterUrl;
    dom.resultModal.classList.remove('hidden');
  }

  function handleForgeTap() {
    if (state.isForging) return;
    if (!dom.resultModal.classList.contains('hidden')) return;
    if (!dom.codexModal.classList.contains('hidden')) return;

    global.GameAudio.unlock();
    global.GameAudio.setTensionActive(true);

    if (state.level >= 15) {
      global.GameAudio.playCashout();
      showResult('cashout');
      return;
    }

    var hit = renderer.evaluateHit();
    var boomRate = calcFinalBoomRate(state.level, state.worth, hit.grade);

    state.isForging = true;
    updateUI();

    var delayMs = state.level >= 4 ? 500 : (state.level >= 2 ? 240 : 140);
    renderer.startCharge();
    if (state.level >= 2) {
      global.GameAudio.playHeartbeat(state.level);
      global.GamePlatform.vibrate(15);
    }

    setTimeout(function () {
      var grade = hit.grade;
      var ratio = hit.ratio;
      var succeeded;

      if (state.directorMode === 'crash') {
        succeeded = false;
      } else if (state.directorMode === 'god' && state.godStepsLeft > 0) {
        succeeded = true;
        state.godStepsLeft -= 1;
        grade = 'perfect';
        ratio = 1.0;
      } else {
        succeeded = (Math.random() * 100) >= boomRate;
      }

      // 每次敲击计数 +1，转速线性递增，4/6/8 次后暴击区依次 +1，并立即随机刷新位置
      state.hitCount += 1;
      var prevZones = state.critZoneCount;
      state.critZoneCount = calcCritZoneCount(state.hitCount);
      var zoneExpanded = state.critZoneCount > prevZones;

      renderer.updateRingSpeed(state.hitCount);
      renderer.randomizeCritZones(state.critZoneCount, true);

      global.GameAudio.playHammerHit(grade);

      if (succeeded) {
        var gain = calcGainByRatio(state.level, ratio);
        state.worth += gain;
        state.level += 1;
        global.GameAudio.setLevel(state.level);

        if (grade === 'perfect') {
          state.perfectCount += 1;
          state.perfectStreak += 1;
        } else {
          state.perfectStreak = 0;
        }

        if (state.level > saved.bestLevel) saved.bestLevel = state.level;
        if (state.level > saved.unlockedMax) saved.unlockedMax = state.level;
        global.GamePlatform.saveState(saved);

        renderer.triggerSuccess(state.level, grade);
        global.GameAudio.playSuccess(state.level, grade);
        global.GamePlatform.vibrate(grade === 'perfect' ? [24, 26, 24] : 16);
        triggerShake(grade === 'perfect' || state.level >= 7);

        if (grade === 'perfect') {
          popText('🌟 鸿运神锻！+' + formatMoney(gain), 'perfect');
          global.GameAudio.playVoice('perfect');
        } else if (grade === 'wealth') {
          popText('🔥 旺运暴击！+' + formatMoney(gain), 'wealth');
          global.GameAudio.playVoice('wealth');
        } else {
          popText('🔨 普通一锤 +' + formatMoney(gain), 'normal');
          global.GameAudio.playVoice('normal');
        }

        if (zoneExpanded) {
          setTimeout(function () {
            global.GameAudio.playZoneExpand();
            global.GameAudio.playVoice('expand');
            popText('🎯 暴击区 +1！当前 ' + state.critZoneCount + ' 个金区', 'shield');
          }, 580);
        }

        state.isForging = false;
        updateUI();

        if (state.level >= 15) {
          setTimeout(function () {
            global.GameAudio.playCashout();
            showResult('cashout');
          }, 720);
        }
      } else if (state.charmAvailable && state.charmArmed && state.level >= 4) {
        state.charmAvailable = false;
        state.charmArmed = false;
        state.perfectStreak = 0;

        renderer.triggerShieldSave();
        global.GameAudio.playShieldSave();
        global.GamePlatform.vibrate([30, 40, 30]);
        triggerShake(false);
        popText('🧧 防碎符挡灾！保住 +' + state.level, 'shield');

        state.isForging = false;
        updateUI();
      } else {
        saved.shatterCount += 1;
        global.GamePlatform.saveState(saved);
        state.perfectStreak = 0;

        renderer.triggerShatter();
        global.GameAudio.playShatter();
        global.GameAudio.playVoice('shatter');
        global.GamePlatform.vibrate([60, 40, 90]);
        triggerShake(true);
        popText('💥 碎炉了！血本无归', 'fail');

        setTimeout(function () {
          state.isForging = false;
          updateUI();
          showResult('shatter');
        }, 820);
      }
    }, delayMs);
  }

  function handleCashout() {
    if (state.isForging || state.level <= 0) return;
    global.GameAudio.unlock();
    global.GameAudio.playCashout();
    if (state.worth > saved.bestCashout) {
      saved.bestCashout = state.worth;
      global.GamePlatform.saveState(saved);
    }
    showResult('cashout');
  }

  function resetRound(startLevel) {
    state.level = typeof startLevel === 'number' ? startLevel : 0;
    state.worth = MAX_SCORE_BY_LV[state.level] || BASE_START_WORTH;
    state.hitCount = state.level;
    state.critZoneCount = calcCritZoneCount(state.hitCount);
    state.isForging = false;
    state.charmAvailable = true;
    state.charmArmed = false;
    state.perfectCount = 0;
    state.perfectStreak = 0;

    dom.resultModal.classList.add('hidden');
    renderer.setLevel(state.level);
    renderer.updateRingSpeed(state.hitCount);
    renderer.randomizeCritZones(state.critZoneCount, false);
    global.GameAudio.setLevel(state.level);
    global.GameAudio.setTensionActive(true);
    updateUI();
  }

  function renderCodex() {
    var tiers = global.SHEEP_TIERS;
    var unlockedCount = 0;
    var html = '';
    for (var i = 0; i < tiers.length; i++) {
      var t = tiers[i];
      var unlocked = saved.unlockedMax >= t.min;
      if (unlocked) unlockedCount += 1;
      html += '<div class="codex-item' + (unlocked ? '' : ' locked') + '">' +
        '<div class="codex-badge">' + (unlocked ? '🐑' : '🔒') + '</div>' +
        '<div class="codex-name">' + (unlocked ? t.name : '未解锁形态') + '</div>' +
        '<div class="codex-meta">解锁门槛：+' + t.min + '</div>' +
        '</div>';
    }
    dom.codexStats.textContent = '已解锁 ' + unlockedCount + '/' + tiers.length + ' 阶 · 历史最高 +' + saved.bestLevel + ' · 累计碎炉 ' + saved.shatterCount + ' 次';
    dom.codexGrid.innerHTML = html;
  }

  function setDirectorPreset(mode) {
    state.directorMode = mode;
    dom.dirNormal.classList.toggle('active', mode === 'normal');
    dom.dirCrash.classList.toggle('active', mode === 'crash');
    dom.dirGod.classList.toggle('active', mode === 'god');
    if (mode === 'crash') {
      resetRound(10);
      popText('🎬 A版就绪：+10 下锤必碎', 'fail');
    } else if (mode === 'god') {
      state.godStepsLeft = 3;
      resetRound(9);
      popText('🎬 B版就绪：+9 连出鸿运神锻', 'perfect');
    } else {
      resetRound(0);
      popText('已恢复正常公平模式', 'success');
    }
  }

  dom.btnForge.addEventListener('click', handleForgeTap);
  dom.stageArea.addEventListener('click', handleForgeTap);
  dom.btnCashout.addEventListener('click', handleCashout);

  dom.btnCharm.addEventListener('click', function () {
    global.GameAudio.unlock();
    if (state.isForging || !state.charmAvailable) return;
    if (state.level < 4) {
      popText('+4 及以上高危阶段可开启防碎符', 'shield');
      return;
    }
    state.charmArmed = !state.charmArmed;
    global.GamePlatform.vibrate(12);
    updateUI();
  });

  dom.btnBgm.addEventListener('click', function () {
    var next = !global.GameAudio.isBgmEnabled();
    global.GameAudio.setBgmEnabled(next);
    dom.btnBgm.classList.toggle('muted', !next);
    dom.btnBgm.textContent = next ? '🎵' : '🎵✕';
  });

  dom.btnSound.addEventListener('click', function () {
    var next = !global.GameAudio.isEnabled();
    global.GameAudio.setEnabled(next);
    dom.btnSound.classList.toggle('muted', !next);
    dom.btnSound.textContent = next ? '🔊' : '🔇';
  });

  dom.btnCodex.addEventListener('click', function () {
    global.GameAudio.unlock();
    renderCodex();
    dom.codexModal.classList.remove('hidden');
  });

  dom.btnCloseCodex.addEventListener('click', function () {
    dom.codexModal.classList.add('hidden');
  });

  dom.codexModal.addEventListener('click', function (e) {
    if (e.target === dom.codexModal) dom.codexModal.classList.add('hidden');
  });

  dom.btnSavePoster.addEventListener('click', function () {
    if (!state.lastPosterUrl) return;
    var res = global.GamePlatform.savePosterDataUrl(state.lastPosterUrl, '2027开运金羊_+' + state.level + '.png');
    dom.btnSavePoster.textContent = res.ok ? '✅ 已保存（也可长按）' : '👆 请长按图片保存';
    setTimeout(function () {
      dom.btnSavePoster.textContent = '📥 保存战绩图';
    }, 2000);
  });

  dom.btnPlayAgain.addEventListener('click', function () {
    global.GameAudio.unlock();
    if (state.directorMode === 'crash') {
      setDirectorPreset('crash');
    } else if (state.directorMode === 'god') {
      setDirectorPreset('god');
    } else {
      resetRound(0);
    }
  });

  dom.brandTitle.addEventListener('click', function () {
    state.titleTaps += 1;
    clearTimeout(state.titleTapTimer);
    if (state.titleTaps >= 5) {
      state.titleTaps = 0;
      dom.directorBar.classList.toggle('hidden');
    } else {
      state.titleTapTimer = setTimeout(function () {
        state.titleTaps = 0;
      }, 1200);
    }
  });

  dom.dirNormal.addEventListener('click', function () { setDirectorPreset('normal'); });
  dom.dirCrash.addEventListener('click', function () { setDirectorPreset('crash'); });
  dom.dirGod.addEventListener('click', function () { setDirectorPreset('god'); });
  dom.dirClose.addEventListener('click', function () { dom.directorBar.classList.add('hidden'); });

  var tickerIndex = 0;
  setInterval(function () {
    tickerIndex = (tickerIndex + 1) % TICKER_FEED.length;
    dom.tickerText.style.opacity = '0';
    setTimeout(function () {
      dom.tickerText.textContent = TICKER_FEED[tickerIndex];
      dom.tickerText.style.opacity = '1';
    }, 220);
  }, 3600);

  var lastTs = performance.now();
  function frame(ts) {
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    renderer.update(dt);
    renderer.draw();
    global.requestAnimationFrame(frame);
  }

  global.addEventListener('resize', function () {
    renderer.resize();
  });

  updateUI();
  global.GameAudio.initAutoPlay();
  global.requestAnimationFrame(frame);
})(window);
