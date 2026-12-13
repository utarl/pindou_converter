# -*- coding: utf-8 -*-
"""生成与前端 color.js 对拍用的基准数据（不参与产品运行）。"""
import json
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
import converter
from palette import DEFAULT_PALETTE

random.seed(20261213)
pal = [(c, converter.hex_to_rgb(h)) for c, _name, h in DEFAULT_PALETTE]
pal_lab = converter.rgb_to_lab(np.array([rgb for _c, rgb in pal], dtype=np.float64))

samples = [(0, 0, 0), (255, 255, 255), (255, 0, 0), (0, 255, 0), (0, 0, 255),
           (128, 128, 128), (17, 24, 39), (250, 200, 120)]
samples += [(random.randrange(256), random.randrange(256), random.randrange(256)) for _ in range(200)]

out = []
for rgb in samples:
    lab = converter.rgb_to_lab(np.array(rgb, dtype=np.float64))
    d = converter.delta_e_2000(lab, pal_lab)
    i = int(np.argmin(d))
    out.append({
        "rgb": list(rgb),
        "lab": [round(float(v), 10) for v in lab],
        "nearest": pal[i][0],
        "dist": round(float(d[i]), 10),
    })

Path(__file__).with_name("_parity_py.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
print("wrote", len(out), "cases")