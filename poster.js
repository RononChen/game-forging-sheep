/* =========================================================
   3:4 高颜值战绩晒图海报生成器（900×1200）
   专为小红书种草笔记 / 抖音评论区晒战绩打造，100% 离线 Canvas 生成
   ========================================================= */
(function (global) {
  'use strict';

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function formatMoney(num) {
    return '￥' + Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function generatePoster(info) {
    var canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;
    var ctx = canvas.getContext('2d');

    var isBoom = info.outcome === 'shatter';
    var isMax = info.level >= 15 && !isBoom;

    // 1. 背景国潮黑金/深红渐变
    var bg = ctx.createLinearGradient(0, 0, 0, 1200);
    if (isBoom) {
      bg.addColorStop(0, '#2c0b10');
      bg.addColorStop(0.55, '#190609');
      bg.addColorStop(1, '#0d0405');
    } else if (isMax) {
      bg.addColorStop(0, '#4d1908');
      bg.addColorStop(0.5, '#260d06');
      bg.addColorStop(1, '#120604');
    } else {
      bg.addColorStop(0, '#3b1115');
      bg.addColorStop(0.55, '#1c080a');
      bg.addColorStop(1, '#0f0506');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 900, 1200);

    // 中心光晕
    var glow = ctx.createRadialGradient(450, 440, 40, 450, 440, 420);
    glow.addColorStop(0, isBoom ? 'rgba(255, 70, 88, 0.34)' : 'rgba(255, 208, 92, 0.34)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 900, 1200);

    // 2. 双层鎏金装饰画框
    ctx.strokeStyle = isBoom ? 'rgba(255, 102, 118, 0.65)' : 'rgba(246, 196, 83, 0.78)';
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, 34, 34, 832, 1132, 34);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 163, 0.25)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 48, 48, 804, 1104, 26);
    ctx.stroke();

    // 3. 顶部标题区
    drawRoundedRect(ctx, 250, 82, 400, 52, 26);
    ctx.fillStyle = isBoom ? '#8f1420' : '#b81d2b';
    ctx.fill();
    ctx.strokeStyle = '#ffe49c';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#fff5cc';
    ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2027 丁未羊年 · 再敲一下就收手', 450, 109);

    // 状态副标题
    ctx.fillStyle = isBoom ? '#ff7c89' : '#f6c453';
    ctx.font = '900 38px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(isBoom ? '💥 贪心碎炉 · 血本无归' : (isMax ? '👑 至尊满级 · 封神登顶' : '💰 见好就收 · 落袋为安'), 450, 188);

    // 4. 中央等级徽章圆环
    ctx.save();
    ctx.beginPath();
    ctx.arc(450, 415, 168, 0, Math.PI * 2);
    ctx.fillStyle = isBoom ? 'rgba(130, 16, 28, 0.45)' : 'rgba(246, 196, 83, 0.14)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = isBoom ? '#ff5263' : '#ffd86f';
    ctx.stroke();

    // 碎裂裂纹线或神光点缀
    if (isBoom) {
      ctx.strokeStyle = '#ff8c97';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(395, 275);
      ctx.lineTo(440, 360);
      ctx.lineTo(408, 445);
      ctx.lineTo(475, 545);
      ctx.stroke();
    }

    ctx.fillStyle = isBoom ? '#ffccd2' : '#fff4c2';
    ctx.font = '900 128px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('+' + info.level, 450, 396);

    ctx.fillStyle = isBoom ? '#ff8c97' : '#f6c453';
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(info.tierName, 450, 496);
    ctx.restore();

    // 5. 核心估值痛点/爽感大字
    ctx.fillStyle = '#d9bfa9';
    ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(isBoom ? '最后那一锤，让你直接痛失估值' : '本炉成功带走开运估值', 450, 646);

    ctx.fillStyle = isBoom ? '#ff5263' : '#ffd86f';
    ctx.font = '900 78px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(formatMoney(info.peakWorth), 450, 725);

    if (isBoom) {
      ctx.fillStyle = '#ff9ea8';
      ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText('最终落袋：￥0（就差那么一点点！）', 450, 784);
    }

    // 6. 社交攀比三宫格数据卡片
    var boxY = 824;
    var boxes = [
      { label: '击败全网赌怪', value: info.beatPercent + '%' },
      { label: '鸿运神锻', value: info.perfectCount + ' 次' },
      { label: '本局封号', value: info.badgeTitle }
    ];
    for (var i = 0; i < boxes.length; i++) {
      var bx = 76 + i * 256;
      drawRoundedRect(ctx, bx, boxY, 236, 128, 18);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(246, 196, 83, 0.32)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ccb39e';
      ctx.font = 'bold 22px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(boxes[i].label, bx + 118, boxY + 40);

      ctx.fillStyle = '#fff3c4';
      ctx.font = '900 30px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(boxes[i].value, bx + 118, boxY + 88);
    }

    // 7. 羊年毒舌/开运批语框
    drawRoundedRect(ctx, 76, 978, 748, 86, 16);
    ctx.fillStyle = 'rgba(246, 196, 83, 0.1)';
    ctx.fill();
    ctx.fillStyle = '#f8e6ce';
    ctx.font = 'bold 25px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('「 ' + info.quote + ' 」', 450, 1022);

    // 8. 底部挑战钩子
    ctx.fillStyle = '#f6c453';
    ctx.font = '900 28px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('不服来战！你敢敲到 +几 才收手？', 450, 1112);

    return canvas.toDataURL('image/png');
  }

  global.PosterGenerator = {
    generate: generatePoster
  };
})(window);
