/* 与 Python 版对拍：校验 Lab 与 CIEDE2000 数值、最近色号是否一致 */
const fs = require('fs');
const path = require('path');
const { rgbToLab, deltaE } = require('../color.js');

const sandbox = { window: {} };
const paletteSrc = fs.readFileSync(path.join(__dirname, '..', 'palette.js'), 'utf8');
new Function('window', paletteSrc)(sandbox.window);
const PALETTE = sandbox.window.PINDOU_PALETTE;
if (!PALETTE || PALETTE.length !== 83) throw new Error('色板数量不是 83：' + (PALETTE && PALETTE.length));

const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const palLab = PALETTE.map((e) => { const [r, g, b] = hexToRgb(e[2]); const l = [0, 0, 0]; rgbToLab(r, g, b, l, 0); return l; });

const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '_parity_py.json'), 'utf8'));
let maxLab = 0, maxDE = 0, mismatch = 0;
const lab = [0, 0, 0];

for (const c of cases) {
  rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2], lab, 0);
  for (let k = 0; k < 3; k++) maxLab = Math.max(maxLab, Math.abs(lab[k] - c.lab[k]));

  let best = Infinity, code = '';
  palLab.forEach((pl, i) => {
    const d = deltaE(lab[0], lab[1], lab[2], pl[0], pl[1], pl[2]);
    if (d < best) { best = d; code = PALETTE[i][0]; }
  });
  maxDE = Math.max(maxDE, Math.abs(best - c.dist));
  if (code !== c.nearest) { mismatch++; console.log('色号不一致', c.rgb, code, c.nearest); }
}

console.log('用例数', cases.length);
console.log('Lab 最大偏差', maxLab.toExponential(2));
console.log('色差最大偏差', maxDE.toExponential(2));
console.log('最近色号不一致数', mismatch);
if (maxLab > 1e-9 || maxDE > 1e-7 || mismatch) { console.log('FAIL'); process.exit(1); }
console.log('PASS 与 Python 版一致');