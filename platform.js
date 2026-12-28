/* =========================================================
   统一平台桥接层：兼容 小红书小工具 / 抖音小站 DouBridge / 常规浏览器
   零外链、零 eval、优雅降级
   ========================================================= */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'sheep_forge_2027_v1';
  var memoryStore = {};

  function detectEnv() {
    var ua = (navigator && navigator.userAgent) ? navigator.userAgent.toLowerCase() : '';
    if (global.Doubridge || global.doubridge || ua.indexOf('aweme') !== -1 || ua.indexOf('douyin') !== -1) {
      return 'douyin';
    }
    if (global.xhs || global.XHSBridge || ua.indexOf('xhs') !== -1 || ua.indexOf('discover') !== -1) {
      return 'xiaohongshu';
    }
    return 'web';
  }

  function vibrate(pattern) {
    try {
      if (global.Doubridge && typeof global.Doubridge.vibrate === 'function') {
        global.Doubridge.vibrate({ type: Array.isArray(pattern) ? 'heavy' : 'medium' });
        return;
      }
      if (global.xhs && typeof global.xhs.vibrateShort === 'function') {
        global.xhs.vibrateShort({});
        return;
      }
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern || 18);
      }
    } catch (e) {
      // 静默降级
    }
  }

  function loadState(fallback) {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : memoryStore[STORAGE_KEY];
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveState(data) {
    try {
      var str = JSON.stringify(data);
      memoryStore[STORAGE_KEY] = str;
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, str);
      }
    } catch (e) {
      // 沙箱禁止 localStorage 时退回内存
    }
  }

  function savePosterDataUrl(dataUrl, filename) {
    var env = detectEnv();
    // 1. 小红书容器原生保存图片接口（若宿主注入）
    try {
      if (env === 'xiaohongshu' && global.xhs && typeof global.xhs.saveImageToPhotosAlbum === 'function') {
        global.xhs.saveImageToPhotosAlbum({ filePath: dataUrl });
        return { ok: true, mode: 'native', msg: '已调用小红书相册保存' };
      }
    } catch (e) {}

    // 2. 抖音小站容器保存/分享（若宿主注入）
    try {
      if (env === 'douyin' && global.Doubridge && typeof global.Doubridge.saveImage === 'function') {
        global.Doubridge.saveImage({ dataUrl: dataUrl });
        return { ok: true, mode: 'native', msg: '已调用抖音相册保存' };
      }
    } catch (e) {}

    // 3. 标准浏览器降级下载
    try {
      var a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename || '2027开运金羊战绩.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return { ok: true, mode: 'download', msg: '已开始下载，也可直接长按图片保存' };
    } catch (e) {
      return { ok: false, mode: 'longpress', msg: '请直接长按上方战绩图保存到相册' };
    }
  }

  global.GamePlatform = {
    env: detectEnv(),
    vibrate: vibrate,
    loadState: loadState,
    saveState: saveState,
    savePosterDataUrl: savePosterDataUrl
  };
})(window);
