/* 拼豆图生成器 · PWA 版
   算法与桌面版 converter.py 保持一致：
   BOX 采样 → 3×3 中值平滑 → CIEDE2000 最近色匹配 → 限制色数 → 绘制图纸/对照表/清单
*/
(function () {
  'use strict';

  /* ------------------------------------------------------------ 颜色工具 */
  /* 公式放在 color.js，浏览器与 Node 共用同一份实现，必须在使用前取到 */

  var hexToRgb = window.PindouColor.hexToRgb;
  var rgbToLab = window.PindouColor.rgbToLab;
  var deltaE = window.PindouColor.deltaE;

  var PALETTE = (window.PINDOU_PALETTE || []).map(function (e) {
    return { code: e[0], name: e[1], hex: e[2].toUpperCase(), rgb: hexToRgb(e[2]) };
  });

  // 色板预处理
  var palLab = new Float64Array(PALETTE.length * 3);
  var palText = [];
  PALETTE.forEach(function (p, i) {
    rgbToLab(p.rgb[0], p.rgb[1], p.rgb[2], palLab, i * 3);
    var lum = 0.2126 * p.rgb[0] + 0.7152 * p.rgb[1] + 0.0722 * p.rgb[2];
    palText.push(lum > 150 ? '#191919' : '#ffffff');
  });

  /* ------------------------------------------------------------ 图片 → 网格 */

  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).catch(function () { return loadViaImg(file); });
    }
    return loadViaImg(file);
  }

  function loadViaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片打不开')); };
      img.src = url;
    });
  }

  // BOX 采样：反复折半缩小，逼近区域平均；透明处铺白底
  function sampleGrid(bmp, cols, rows) {
    var sw = bmp.width || bmp.naturalWidth;
    var sh = bmp.height || bmp.naturalHeight;

    var src = document.createElement('canvas');
    var scale = Math.min(1, 3000 / Math.max(sw, sh));   // 超大图先压到 3000px 内，省内存
    src.width = Math.max(1, Math.round(sw * scale));
    src.height = Math.max(1, Math.round(sh * scale));
    var sctx = src.getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(bmp, 0, 0, src.width, src.height);

    var cur = src, cw = src.width, ch = src.height;
    while (cw > cols * 2 && ch > rows * 2) {
      var nw = Math.max(cols, Math.floor(cw / 2));
      var nh = Math.max(rows, Math.floor(ch / 2));
      var nc = document.createElement('canvas');
      nc.width = nw; nc.height = nh;
      var nctx = nc.getContext('2d');
      nctx.imageSmoothingQuality = 'high';
      nctx.drawImage(cur, 0, 0, nw, nh);
      cur = nc; cw = nw; ch = nh;
    }

    var out = document.createElement('canvas');
    out.width = cols; out.height = rows;
    var octx = out.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, cols, rows);
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(cur, 0, 0, cols, rows);
    return octx.getImageData(0, 0, cols, rows).data;
  }

  function medianBlur(rgb, rows, cols, times) {
    var out = rgb;
    for (var t = 0; t < times; t++) {
      var next = new Float32Array(out.length);
      for (var y = 0; y < rows; y++) {
        for (var x = 0; x < cols; x++) {
          var rs = [], gs = [], bs = [];
          for (var dy = -1; dy <= 1; dy++) {
            var yy = Math.min(rows - 1, Math.max(0, y + dy));
            for (var dx = -1; dx <= 1; dx++) {
              var xx = Math.min(cols - 1, Math.max(0, x + dx));
              var o = (yy * cols + xx) * 3;
              rs.push(out[o]); gs.push(out[o + 1]); bs.push(out[o + 2]);
            }
          }
          var k = (y * cols + x) * 3;
          next[k] = median9(rs); next[k + 1] = median9(gs); next[k + 2] = median9(bs);
        }
      }
      out = next;
    }
    return out;
  }

  function median9(arr) {
    arr.sort(function (a, b) { return a - b; });
    return arr[4];
  }

  function matchPalette(rgb, count) {
    var idx = new Int32Array(count);
    var lab = new Float32Array(3);
    var n = PALETTE.length;
    for (var k = 0; k < count; k++) {
      var o = k * 3;
      rgbToLab(rgb[o] | 0, rgb[o + 1] | 0, rgb[o + 2] | 0, lab, 0);
      var best = Infinity, bestI = 0;
      for (var p = 0; p < n; p++) {
        var q = p * 3;
        var d = deltaE(lab[0], lab[1], lab[2], palLab[q], palLab[q + 1], palLab[q + 2]);
        if (d < best) { best = d; bestI = p; }
      }
      idx[k] = bestI;
    }
    return idx;
  }

  function reduceColors(idx, maxColors) {
    if (maxColors <= 0) return idx;
    var counts = new Int32Array(PALETTE.length);
    var i;
    for (i = 0; i < idx.length; i++) counts[idx[i]]++;

    var used = [];
    for (i = 0; i < counts.length; i++) if (counts[i] > 0) used.push(i);
    if (used.length <= maxColors) return idx;

    var order = used.slice().sort(function (a, b) { return counts[b] - counts[a] || a - b; });
    var keep = order.slice(0, maxColors);

    var lookup = new Int32Array(PALETTE.length);
    for (i = 0; i < lookup.length; i++) lookup[i] = i;
    used.forEach(function (u) {
      var best = Infinity, bestK = keep[0];
      for (var j = 0; j < keep.length; j++) {
        var qa = u * 3, qb = keep[j] * 3;
        var d = deltaE(palLab[qa], palLab[qa + 1], palLab[qa + 2], palLab[qb], palLab[qb + 1], palLab[qb + 2]);
        if (d < best) { best = d; bestK = keep[j]; }
      }
      lookup[u] = bestK;
    });

    var out = new Int32Array(idx.length);
    for (i = 0; i < idx.length; i++) out[i] = lookup[idx[i]];
    return out;
  }

  /* ------------------------------------------------------------ 绘制 */

  var CJK = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB",system-ui,sans-serif';
  var LATIN = '"Segoe UI",Arial,"Helvetica Neue",sans-serif';

  function newCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fitFont(ctx, text, maxSize, maxWidth, family) {
    var size = maxSize;
    while (size > 8) {
      ctx.font = '600 ' + size + 'px ' + family;
      if (ctx.measureText(text).width <= maxWidth) return size;
      size -= 1;
    }
    return 8;
  }

  // 图纸：格内印色号、每 10 颗粗线、坐标刻度、底部尺寸说明
  function renderPattern(idx, rows, cols, opt) {
    var cell = Math.max(12, opt.cellPx | 0);
    var margin = 14;
    var rulerW = opt.ruler ? 36 : 0;
    var rulerH = opt.ruler ? 34 : 0;
    var captionH = opt.caption ? 46 : 0;
    var W = margin * 2 + rulerW + cols * cell;
    var H = margin * 2 + rulerH + rows * cell + captionH;
    var canvas = newCanvas(W, H);
    var ctx = canvas.getContext('2d');
    var left = margin + rulerW, top = margin + rulerH;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // 1) 格子底色
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var p = idx[r * cols + c];
        ctx.fillStyle = PALETTE[p].hex;
        ctx.fillRect(left + c * cell, top + r * cell, cell, cell);
      }
    }

    // 2) 色号文字
    if (opt.showCodes && cell >= 14) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var maxW = cell - 4;
      var baseSize = Math.max(9, Math.round(cell * 0.46));
      var cache = {};
      for (var r2 = 0; r2 < rows; r2++) {
        var cy = top + r2 * cell + cell / 2;
        for (var c2 = 0; c2 < cols; c2++) {
          var pp = idx[r2 * cols + c2];
          var code = PALETTE[pp].code;
          var size = cache[code];
          if (size === undefined) {
            size = fitFont(ctx, code, baseSize, maxW, LATIN);
            cache[code] = size;
          }
          ctx.font = '600 ' + size + 'px ' + LATIN;
          ctx.fillStyle = palText[pp];
          ctx.fillText(code, left + c2 * cell + cell / 2, cy);
        }
      }
    }

    // 3) 网格线
    for (var gc = 0; gc <= cols; gc++) {
      var x = left + gc * cell;
      var major = gc % 10 === 0;
      ctx.strokeStyle = major ? '#464646' : '#ffffff';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, top);
      ctx.lineTo(x + 0.5, top + rows * cell);
      ctx.stroke();
    }
    for (var gr = 0; gr <= rows; gr++) {
      var y = top + gr * cell;
      var major2 = gr % 10 === 0;
      ctx.strokeStyle = major2 ? '#464646' : '#ffffff';
      ctx.lineWidth = major2 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(left, y + 0.5);
      ctx.lineTo(left + cols * cell, y + 0.5);
      ctx.stroke();
    }

    // 4) 坐标刻度
    if (opt.ruler) {
      ctx.fillStyle = '#f8f8f8';
      ctx.fillRect(margin, top - rulerH, W - margin * 2, rulerH - 6);
      ctx.fillRect(margin, top, rulerW - 6, rows * cell);
      ctx.font = '15px ' + LATIN;
      ctx.fillStyle = '#3c3c3c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var tc = 10; tc <= cols; tc += 10) {
        ctx.fillText(String(tc), left + tc * cell, top - rulerH / 2 - 4);
      }
      for (var tr = 10; tr <= rows; tr += 10) {
        ctx.fillText(String(tr), margin + (rulerW - 6) / 2, top + tr * cell);
      }
    }

    // 5) 外框
    ctx.strokeStyle = '#282828';
    ctx.lineWidth = 2;
    ctx.strokeRect(left - 1, top - 1, cols * cell + 2, rows * cell + 2);

    // 6) 底部尺寸
    if (opt.caption) {
      var capSize = Math.min(24, Math.max(16, Math.round(cell * 0.62)));
      ctx.font = '500 ' + capSize + 'px ' + CJK;
      ctx.fillStyle = '#3c3c3c';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(opt.caption, margin + 2, top + rows * cell + captionH / 2);
    }

    return canvas;
  }

  function usageList(idx) {
    var counts = new Int32Array(PALETTE.length);
    for (var i = 0; i < idx.length; i++) counts[idx[i]]++;
    var pairs = [];
    for (var p = 0; p < counts.length; p++) if (counts[p] > 0) pairs.push([p, counts[p]]);
    pairs.sort(function (a, b) { return b[1] - a[1] || a[0] - b[0]; });
    return pairs;
  }

  function renderLegend(usage, title, subtitle) {
    var columns = usage.length > 6 ? Math.min(3, usage.length) : 2;
    columns = Math.max(1, columns);
    var itemW = 300, itemH = 46, pad = 26, headerH = 96;
    var rows = Math.ceil(usage.length / columns);
    var W = pad * 2 + columns * itemW;
    var H = headerH + rows * itemH + pad;
    var canvas = newCanvas(W, H);
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '600 28px ' + CJK;
    ctx.fillStyle = '#1e1e1e';
    ctx.fillText(title, pad, 26);

    if (subtitle) {
      ctx.font = '400 17px ' + CJK;
      ctx.fillStyle = '#6e6e6e';
      ctx.fillText(subtitle, pad, 66);
    }

    ctx.strokeStyle = '#c8c8c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, headerH - 10);
    ctx.lineTo(W - pad, headerH - 10);
    ctx.stroke();

    for (var i = 0; i < usage.length; i++) {
      var p = usage[i][0], count = usage[i][1];
      var col = i % columns, row = Math.floor(i / columns);
      var x = pad + col * itemW;
      var y = headerH + row * itemH;

      roundRect(ctx, x, y + 4, 38, 38, 6);
      ctx.fillStyle = PALETTE[p].hex;
      ctx.fill();
      ctx.strokeStyle = '#5a5a5a';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = '600 19px ' + LATIN;
      ctx.fillStyle = '#141414';
      ctx.fillText(PALETTE[p].code, x + 48, y + 23);

      ctx.font = '400 18px ' + CJK;
      ctx.fillStyle = '#3c3c3c';
      ctx.fillText(PALETTE[p].name.slice(0, 8), x + 116, y + 23);

      ctx.font = '400 17px ' + LATIN;
      ctx.fillStyle = '#787878';
      ctx.textAlign = 'right';
      ctx.fillText('× ' + count, x + itemW - 8, y + 23);
      ctx.textAlign = 'left';
    }

    return canvas;
  }

  /* ------------------------------------------------------------ 下载 */

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) canvas.toBlob(resolve, 'image/png');
      else {
        var data = atob(canvas.toDataURL('image/png').split(',')[1]);
        var arr = new Uint8Array(data.length);
        for (var i = 0; i < data.length; i++) arr[i] = data.charCodeAt(i);
        resolve(new Blob([arr], { type: 'image/png' }));
      }
    });
  }

  function buildCsv(usage, total) {
    var lines = ['色号,颜色名,十六进制,用量(颗),占比'];
    usage.forEach(function (u) {
      var p = u[0], count = u[1];
      lines.push([PALETTE[p].code, PALETTE[p].name, PALETTE[p].hex, count, (count / total * 100).toFixed(1) + '%'].join(','));
    });
    lines.push('');
    lines.push(['合计', '', '', total, '100.0%'].join(','));
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  /* ------------------------------------------------------------ 界面 */

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    dropzone: $('dropzone'), fileInput: $('fileInput'), thumbWrap: $('thumbWrap'), thumb: $('thumb'),
    fileMeta: $('fileMeta'), cols: $('cols'), colsOut: $('colsOut'), colors: $('colors'), colorsOut: $('colorsOut'),
    smoothOut: $('smoothOut'), cellPx: $('cellPx'), cellOut: $('cellOut'), ruler: $('ruler'), codes: $('codes'),
    goBtn: $('goBtn'), status: $('status'), resultCard: $('resultCard'), captionBadge: $('captionBadge'),
    sGrid: $('sGrid'), sSize: $('sSize'), sTotal: $('sTotal'), sColors: $('sColors'),
    usageList: $('usageList'), patternCanvas: $('patternCanvas'), legendCanvas: $('legendCanvas'),
    dlPattern: $('dlPattern'), dlLegend: $('dlLegend'), dlCsv: $('dlCsv'),
    openPattern: $('openPattern'), openLegend: $('openLegend'),
    installBtn: $('installBtn'), resetBtn: $('resetBtn'), beadSeg: $('beadSeg'), beadCustom: $('beadCustom'),
    beadMm: $('beadMm'), smoothSeg: $('smoothSeg'), paletteBadge: $('paletteBadge')
  };

  var state = { file: null, stem: '', beadMm: 5, beadLabel: '中号', smooth: 0, result: null };
  var DEFAULT = { cols: 58, colors: 24, cellPx: 32, beadMm: 5, smooth: 0, ruler: true, codes: true };

  function setStatus(text, opts) {
    el.status.textContent = text || '';
    el.status.className = 'status' + (opts && opts.busy ? ' busy' : '') + (opts && opts.err ? ' err' : '');
  }

  function saveSettings() {
    try {
      localStorage.setItem('pindou.settings', JSON.stringify({
        cols: +el.cols.value, colors: +el.colors.value, cellPx: +el.cellPx.value,
        beadMm: state.beadMm, beadLabel: state.beadLabel, smooth: state.smooth,
        ruler: el.ruler.checked, codes: el.codes.checked
      }));
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function loadSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem('pindou.settings') || 'null'); } catch (e) {}
    if (!s) return;
    if (s.cols) el.cols.value = s.cols;
    if (s.colors !== undefined) el.colors.value = s.colors;
    if (s.cellPx) el.cellPx.value = s.cellPx;
    if (s.ruler !== undefined) el.ruler.checked = !!s.ruler;
    if (s.codes !== undefined) el.codes.checked = !!s.codes;
    if (s.smooth) setSmooth(s.smooth);
    if (s.beadMm) setBead(s.beadLabel || '自定义', s.beadMm);
  }

  function syncLabels() {
    el.colsOut.textContent = el.cols.value;
    el.colorsOut.textContent = el.colors.value;
    el.cellOut.textContent = el.cellPx.value;
    el.smoothOut.textContent = state.smooth;
  }

  function setSmooth(v) {
    state.smooth = +v;
    Array.prototype.forEach.call(el.smoothSeg.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', +b.dataset.v === state.smooth);
    });
    syncLabels();
    saveSettings();
  }

  function setBead(label, mm) {
    state.beadLabel = label;
    state.beadMm = mm;
    Array.prototype.forEach.call(el.beadSeg.querySelectorAll('button'), function (b) {
      var on = b.dataset.mm === 'custom' ? label === '自定义' : +b.dataset.mm === mm && label !== '自定义';
      b.classList.toggle('on', on);
    });
    el.beadCustom.hidden = label !== '自定义';
    if (label === '自定义') el.beadMm.value = mm;
    saveSettings();
  }

  function acceptFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(file.name)) {
      setStatus('这不是图片文件', { err: true });
      return;
    }
    state.file = file;
    state.stem = file.name.replace(/\.[^.]+$/, '');
    var url = URL.createObjectURL(file);
    el.thumb.onload = function () {
      el.fileMeta.textContent = file.name + ' · ' + el.thumb.naturalWidth + '×' + el.thumb.naturalHeight + ' px';
      URL.revokeObjectURL(url);
    };
    el.thumb.src = url;
    el.thumbWrap.hidden = false;
    el.goBtn.disabled = false;
    setStatus('图片已就绪，点「生成拼豆图」');
  }

  // 让界面先刷新一帧再继续（后台标签页/无头环境里 rAF 可能不触发，留个兜底）
  function nextFrame() {
    return new Promise(function (resolve) {
      var done = false;
      var fin = function () { if (!done) { done = true; resolve(); } };
      if (window.requestAnimationFrame) {
        requestAnimationFrame(function () { setTimeout(fin, 0); });
      }
      setTimeout(fin, 60);
    });
  }

  async function generate() {
    if (!state.file) return;
    el.goBtn.disabled = true;
    el.resultCard.hidden = true;
    try {
      setStatus('读取图片…', { busy: true });
      await nextFrame();
      var bmp = await loadBitmap(state.file);

      var cols = Math.max(10, Math.min(300, +el.cols.value));
      var rows = Math.max(1, Math.round(cols * (bmp.height / bmp.width)));

      setStatus('采样成 ' + cols + '×' + rows + ' 网格…', { busy: true });
      await nextFrame();
      var data = sampleGrid(bmp, cols, rows);

      var rgb = new Float32Array(cols * rows * 3);
      for (var i = 0, o = 0; i < data.length; i += 4, o += 3) {
        rgb[o] = data[i]; rgb[o + 1] = data[i + 1]; rgb[o + 2] = data[i + 2];
      }

      var smooth = state.smooth | 0;
      if (smooth > 0) {
        setStatus('平滑处理（' + smooth + ' 级）…', { busy: true });
        await nextFrame();
        rgb = medianBlur(rgb, rows, cols, smooth);
      }

      setStatus('匹配色号（CIEDE2000）…', { busy: true });
      await nextFrame();
      var idx = matchPalette(rgb, cols * rows);
      idx = reduceColors(idx, +el.colors.value);

      var usage = usageList(idx);
      var total = cols * rows;
      var beadMm = state.beadMm;
      var widthCm = beadMm * cols / 10;
      var heightCm = beadMm * rows / 10;
      var caption = '尺寸 ' + cols + '×' + rows + ' 颗 ｜ ' + state.beadLabel + ' ' + beadMm + 'mm ｜ ' +
        '成品约 ' + widthCm.toFixed(1) + '×' + heightCm.toFixed(1) + ' cm ｜ 共 ' + total + ' 颗 ｜ ' + usage.length + ' 色';

      setStatus('绘制图纸…', { busy: true });
      await nextFrame();
      var pattern = renderPattern(idx, rows, cols, {
        cellPx: +el.cellPx.value, ruler: el.ruler.checked, showCodes: el.codes.checked, caption: caption
      });
      var legend = renderLegend(
        usage,
        '色号对照表 · ' + state.file.name,
        cols + '×' + rows + ' 颗 ｜ ' + state.beadLabel + ' ' + beadMm + 'mm ｜ 成品约 ' +
        widthCm.toFixed(1) + '×' + heightCm.toFixed(1) + ' cm ｜ 共 ' + total + ' 颗 ｜ ' + usage.length + ' 色 ｜ 色板：内置通用色板（83 色）'
      );

      // 预览
      [['patternCanvas', pattern], ['legendCanvas', legend]].forEach(function (pair) {
        var cv = el[pair[0]];
        cv.width = pair[1].width; cv.height = pair[1].height;
        cv.getContext('2d').drawImage(pair[1], 0, 0);
      });

      state.result = { idx: idx, rows: rows, cols: cols, usage: usage, total: total, pattern: pattern, legend: legend, caption: caption };

      el.sGrid.textContent = cols + '×' + rows + ' 颗';
      el.sSize.textContent = widthCm.toFixed(1) + '×' + heightCm.toFixed(1) + ' cm';
      el.sTotal.textContent = total + ' 颗';
      el.sColors.textContent = usage.length + ' 色';
      el.captionBadge.textContent = state.beadLabel + ' ' + beadMm + 'mm';
      el.usageList.innerHTML = '';
      usage.slice(0, 8).forEach(function (u) {
        var p = u[0];
        var li = document.createElement('li');
        li.innerHTML = '<span class="sw" style="background:' + PALETTE[p].hex + '"></span>' +
          '<span class="code">' + PALETTE[p].code + '</span>' +
          '<span class="name">' + PALETTE[p].name + '</span>' +
          '<span class="cnt">' + u[1] + ' 颗</span>';
        el.usageList.appendChild(li);
      });

      el.resultCard.hidden = false;
      setStatus('完成：' + total + ' 颗，' + usage.length + ' 色');
      el.resultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      console.error(err);
      setStatus('出错了：' + (err && err.message ? err.message : err), { err: true });
    } finally {
      el.goBtn.disabled = false;
    }
  }

  /* ------------------------------------------------------------ 事件绑定 */

  el.dropzone.addEventListener('click', function () { el.fileInput.click(); });
  el.dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.fileInput.click(); }
  });
  el.fileInput.addEventListener('change', function () { acceptFile(this.files && this.files[0]); });

  ['dragenter', 'dragover'].forEach(function (t) {
    el.dropzone.addEventListener(t, function (e) { e.preventDefault(); el.dropzone.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (t) {
    el.dropzone.addEventListener(t, function (e) { e.preventDefault(); el.dropzone.classList.remove('over'); });
  });
  el.dropzone.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) acceptFile(e.dataTransfer.files[0]);
  });
  window.addEventListener('paste', function (e) {
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') === 0) {
        var f = items[i].getAsFile();
        if (f) { acceptFile(f); e.preventDefault(); return; }
      }
    }
  });

  el.cols.addEventListener('input', function () { syncLabels(); saveSettings(); });
  el.colors.addEventListener('input', function () { syncLabels(); saveSettings(); });
  el.cellPx.addEventListener('input', function () { syncLabels(); saveSettings(); });
  el.ruler.addEventListener('change', saveSettings);
  el.codes.addEventListener('change', saveSettings);

  el.beadSeg.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mm === 'custom') {
      setBead('自定义', parseFloat(el.beadMm.value) || 3);
    } else {
      setBead(b.dataset.label, parseFloat(b.dataset.mm));
    }
  });
  el.beadMm.addEventListener('input', function () {
    var v = Math.min(10, Math.max(1, parseFloat(this.value) || 3));
    state.beadMm = Math.round(v * 10) / 10;
    saveSettings();
  });

  el.smoothSeg.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) setSmooth(b.dataset.v);
  });

  el.goBtn.addEventListener('click', generate);

  el.dlPattern.addEventListener('click', async function () {
    if (!state.result) return;
    downloadBlob(await canvasToBlob(state.result.pattern), state.stem + '_拼豆图纸.png');
  });
  el.dlLegend.addEventListener('click', async function () {
    if (!state.result) return;
    downloadBlob(await canvasToBlob(state.result.legend), state.stem + '_色号对照表.png');
  });
  el.dlCsv.addEventListener('click', function () {
    if (!state.result) return;
    var csv = buildCsv(state.result.usage, state.result.total);
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), state.stem + '_材料清单.csv');
  });

  // 大图查看：新标签页打开原尺寸 PNG，手机上可双指放大
  function openLarge(canvas, suffix) {
    if (!canvas) return;
    canvas.toBlob(function (blob) {
      if (!blob) return;
      var url = URL.createObjectURL(blob);
      var win = window.open(url, '_blank');
      if (!win) downloadBlob(blob, state.stem + suffix);
    }, 'image/png');
  }
  el.openPattern.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation();
    openLarge(state.result && state.result.pattern, '_拼豆图纸.png');
  });
  el.openLegend.addEventListener('click', function (e) {
    e.preventDefault(); e.stopPropagation();
    openLarge(state.result && state.result.legend, '_色号对照表.png');
  });

  el.resetBtn.addEventListener('click', function () {
    el.cols.value = DEFAULT.cols;
    el.colors.value = DEFAULT.colors;
    el.cellPx.value = DEFAULT.cellPx;
    el.ruler.checked = DEFAULT.ruler;
    el.codes.checked = DEFAULT.codes;
    setSmooth(DEFAULT.smooth);
    setBead('中号', DEFAULT.beadMm);
    syncLabels();
    saveSettings();
    setStatus('已恢复默认参数');
  });

  // 安装提示
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    el.installBtn.hidden = false;
  });
  el.installBtn.addEventListener('click', async function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    el.installBtn.hidden = true;
  });

  // 初始化
  el.paletteBadge.textContent = '内置 ' + PALETTE.length + ' 色';
  loadSettings();
  setSmooth(state.smooth);
  setBead(state.beadLabel, state.beadMm);
  syncLabels();

  // 调试/自动化入口（不影响正常使用）
  window.PindouApp = { acceptFile: acceptFile, generate: generate, state: state, buildCsv: buildCsv };

  // Service Worker（本地预览/部署时启用离线缓存；file:// 打开时自动跳过）
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();