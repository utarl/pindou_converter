/* 颜色科学：sRGB → CIE Lab → CIEDE2000
   与 converter.py 中的实现一致，浏览器与 Node 共用（便于和 Python 版对拍） */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PindouColor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  var LIN = new Float64Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i / 255;
    LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  var EPS = 216 / 24389, KAPPA = 24389 / 27, POW25_7 = Math.pow(25, 7);

  function rgbToLab(r, g, b, out, at) {
    out = out || [0, 0, 0];
    at = at || 0;
    var R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
    var X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
    var Y = (0.2126729 * R + 0.7151522 * G + 0.0721750 * B) / 1.0;
    var Z = (0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883;
    var fx = X > EPS ? Math.cbrt(X) : (KAPPA * X + 16) / 116;
    var fy = Y > EPS ? Math.cbrt(Y) : (KAPPA * Y + 16) / 116;
    var fz = Z > EPS ? Math.cbrt(Z) : (KAPPA * Z + 16) / 116;
    out[at] = 116 * fy - 16;
    out[at + 1] = 500 * (fx - fy);
    out[at + 2] = 200 * (fy - fz);
    return out;
  }

  function deltaE(L1, a1, b1, L2, a2, b2) {
    var C1 = Math.sqrt(a1 * a1 + b1 * b1);
    var C2 = Math.sqrt(a2 * a2 + b2 * b2);
    var Cbar = (C1 + C2) / 2;
    var Cbar7 = Math.pow(Cbar, 7);
    var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + POW25_7)));

    var a1p = (1 + G) * a1, a2p = (1 + G) * a2;
    var C1p = Math.sqrt(a1p * a1p + b1 * b1);
    var C2p = Math.sqrt(a2p * a2p + b2 * b2);

    var h1p = Math.atan2(b1, a1p) * 180 / Math.PI;
    if (h1p < 0) h1p += 360;
    var h2p = Math.atan2(b2, a2p) * 180 / Math.PI;
    if (h2p < 0) h2p += 360;

    var dLp = L2 - L1;
    var dCp = C2p - C1p;

    var dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
    if (C1p * C2p === 0) dhp = 0;
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);

    var Lbarp = (L1 + L2) / 2;
    var Cbarp = (C1p + C2p) / 2;
    var hsum = h1p + h2p;
    var hbarp;
    if (Math.abs(h1p - h2p) > 180) hbarp = hsum < 360 ? (hsum + 360) / 2 : (hsum - 360) / 2;
    else hbarp = hsum / 2;
    if (C1p * C2p === 0) hbarp = hsum;

    var T = 1
      - 0.17 * Math.cos((hbarp - 30) * Math.PI / 180)
      + 0.24 * Math.cos(2 * hbarp * Math.PI / 180)
      + 0.32 * Math.cos((3 * hbarp + 6) * Math.PI / 180)
      - 0.20 * Math.cos((4 * hbarp - 63) * Math.PI / 180);

    var dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    var Cbarp7 = Math.pow(Cbarp, 7);
    var Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + POW25_7));
    var Sl = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    var Sc = 1 + 0.045 * Cbarp;
    var Sh = 1 + 0.015 * Cbarp * T;
    var Rt = -Math.sin(2 * dTheta * Math.PI / 180) * Rc;

    var t1 = dLp / Sl, t2 = dCp / Sc, t3 = dHp / Sh;
    return Math.sqrt(t1 * t1 + t2 * t2 + t3 * t3 + Rt * t2 * t3);
  }

  return { hexToRgb: hexToRgb, rgbToLab: rgbToLab, deltaE: deltaE };
});