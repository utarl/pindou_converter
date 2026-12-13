# -*- coding: utf-8 -*-
"""拼豆色板。

关于"色号"你需要知道的：
- 程序内置一套通用 83 色色板，按色系编号：N 中性灰阶 / S 肤色 / R 红粉 /
  O 橙黄 / G 绿 / B 蓝青 / P 紫 / T 大地棕，RGB 取常见拼豆的近似值。
- 不同品牌的色号体系完全不同（Hama、Perler、Artkal、国产融合豆、水雾魔珠……），
  同一颗"红色"在不同品牌里可能叫 05、A12、S18。
- 所以：如果你固定用某个品牌，请把该品牌的色卡填进项目根目录的 palette.csv，
  程序启动时会自动优先读取它，图上打印的色号就换成你手上那盒豆子的真实编号。

palette.csv 示例（UTF-8 编码，第一行是表头，逗号分隔，一行一个颜色）：

    code,name,r,g,b
    A01,白色,255,255,255
    A02,黑色,25,25,25
    B11,大红,214,38,46

r/g/b 也可以直接写十六进制 #FFFFFF 或 FFFFFF，程序都能识别。
"""

from __future__ import annotations

import csv
import sys
from pathlib import Path
from typing import List, Tuple

# (色号, 中文名, 十六进制)
# 编号规则：N 中性灰阶 / S 肤色 / R 红粉 / O 橙黄 / G 绿 / B 蓝青 / P 紫 / T 大地棕
DEFAULT_PALETTE: List[Tuple[str, str, str]] = [
    # —— N 中性色、灰阶、雾面色 ——
    ("N01", "白色", "#FFFFFF"),
    ("N02", "米白", "#F6F1E4"),
    ("N03", "象牙", "#FFF6E9"),
    ("N04", "浅灰", "#D8D8D8"),
    ("N05", "银灰", "#A8AFB8"),
    ("N06", "中灰", "#8A8A8A"),
    ("N07", "深灰", "#5A5A5A"),
    ("N08", "炭灰", "#3A3A3A"),
    ("N09", "黑色", "#1C1C1C"),
    ("N10", "蓝调灰", "#7C8794"),
    ("N11", "浅蓝灰", "#C3D4E0"),
    ("N12", "雾蓝灰", "#96A7B8"),
    ("N13", "深灰蓝", "#55636F"),
    ("N14", "灰褐", "#8C8073"),
    ("N15", "卡其", "#B5A47C"),
    ("N16", "奶咖", "#D8C3A5"),
    # —— S 肤色 ——
    ("S01", "肤色浅", "#FBE0CB"),
    ("S02", "肤色", "#F0C6A8"),
    ("S03", "肤色深", "#D9A37D"),
    ("S04", "小麦", "#C08B5C"),
    ("S05", "红棕肤", "#A9613F"),
    # —— R 红粉色系 ——
    ("R01", "粉白", "#FBD3DE"),
    ("R02", "粉红", "#F6A6C5"),
    ("R03", "玫红", "#E5488F"),
    ("R04", "亮粉", "#FF7BB5"),
    ("R05", "荧光粉", "#FF5EA8"),
    ("R06", "珊瑚", "#F2705A"),
    ("R07", "红", "#D9262E"),
    ("R08", "朱红", "#E03C1C"),
    ("R09", "深红", "#9E1B22"),
    ("R10", "酒红", "#6E1E2C"),
    ("R11", "砖红", "#B04A32"),
    ("R12", "豆沙", "#C97B6B"),
    # —— O 橙黄色系 ——
    ("O01", "橙", "#F58220"),
    ("O02", "深橙", "#E2621B"),
    ("O03", "橘黄", "#F9A11B"),
    ("O04", "荧光橙", "#FF8A3D"),
    ("O05", "中黄", "#FFD400"),
    ("O06", "深黄", "#E8B800"),
    ("O07", "柠檬黄", "#FFF200"),
    ("O08", "米黄", "#F1DFA8"),
    ("O09", "芥末", "#C8A33A"),
    ("O10", "荧光黄绿", "#D8F04B"),
    # —— G 绿色系 ——
    ("G01", "草绿", "#57A84B"),
    ("G02", "中绿", "#2E9B4F"),
    ("G03", "深绿", "#14683B"),
    ("G04", "墨绿", "#0E4B32"),
    ("G05", "黄绿", "#8CC63F"),
    ("G06", "荧光绿", "#33E06A"),
    ("G07", "薄荷绿", "#7FD9B8"),
    ("G08", "橄榄绿", "#6B7B32"),
    ("G09", "军绿", "#4C5B2E"),
    ("G10", "鼠尾草绿", "#9CB08A"),
    ("G11", "苔绿", "#7E8B5A"),
    ("G12", "青绿", "#12A0A0"),
    # —— B 蓝青色系 ——
    ("B01", "冰蓝", "#D6EAF5"),
    ("B02", "天蓝", "#7FC4EE"),
    ("B03", "浅蓝", "#A8CFE8"),
    ("B04", "荧光蓝", "#3BC8F5"),
    ("B05", "中蓝", "#2E7FD0"),
    ("B06", "宝蓝", "#1553A8"),
    ("B07", "深蓝", "#123A8F"),
    ("B08", "藏青", "#0B1F4B"),
    ("B09", "牛仔蓝", "#5F87A8"),
    ("B10", "灰蓝", "#7C99B0"),
    ("B11", "湖蓝", "#0E7C9B"),
    ("B12", "孔雀蓝", "#10667F"),
    ("B13", "钢蓝", "#4A6E8A"),
    ("B14", "靛蓝", "#2C4F7C"),
    # —— P 紫色系 ——
    ("P01", "浅紫", "#C9B8E8"),
    ("P02", "淡紫灰", "#B9AECB"),
    ("P03", "紫", "#8A5BC4"),
    ("P04", "深紫", "#4A2A85"),
    ("P05", "丁香紫", "#A98BD6"),
    ("P06", "紫红", "#9B2E6B"),
    # —— T 大地棕 ——
    ("T01", "浅棕", "#C68F5E"),
    ("T02", "棕", "#8B5A2B"),
    ("T03", "深棕", "#5A3518"),
    ("T04", "栗色", "#3E2416"),
    ("T05", "驼色", "#B99A6B"),
    ("T06", "焦糖", "#A9662F"),
    ("T07", "巧克力", "#6B4423"),
    ("T08", "砖褐", "#8F5B3F"),
]

def app_dir() -> Path:
    """程序所在目录：源码运行时是项目目录，打包成 exe 后是 exe 所在目录。"""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


PROJECT_DIR = app_dir()
CUSTOM_PALETTE_FILE = PROJECT_DIR / "palette.csv"


def _parse_color(r: str, g: str, b: str) -> str | None:
    """把 csv 里的 r,g,b 三列（十进制或十六进制）统一成 #RRGGBB。"""
    r, g, b = (str(x).strip() for x in (r, g, b))
    if r.startswith("#"):
        r = r[1:]
    if g == "" and b == "":  # 整行写成 "#RRGGBB" 或 "FFFFFF"
        hexstr = r
        if len(hexstr) == 3:
            hexstr = "".join(ch * 2 for ch in hexstr)
        if len(hexstr) != 6:
            return None
        try:
            int(hexstr, 16)
        except ValueError:
            return None
        return "#" + hexstr.upper()
    try:
        values = (int(float(r)), int(float(g)), int(float(b)))
    except ValueError:
        return None
    if not all(0 <= v <= 255 for v in values):
        return None
    return "#%02X%02X%02X" % values


def load_palette_csv(path: Path) -> List[Tuple[str, str, str]]:
    entries: List[Tuple[str, str, str]] = []
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        rows = [row for row in reader if any(cell.strip() for cell in row)]
    if not rows:
        raise ValueError(f"{path.name} 是空文件")

    header = [c.strip().lower() for c in rows[0]]
    has_header = any(h in ("code", "色号", "编号") for h in header)
    body = rows[1:] if has_header else rows
    # 列顺序：优先按表头找，找不到就按 code,name,r,g,b
    def col(*names, default):
        for n in names:
            if n in header:
                return header.index(n)
        return default

    i_code = col("code", "色号", "编号", default=0)
    i_name = col("name", "名称", "颜色名", "颜色", default=1)
    i_r = col("r", "red", default=2)
    i_g = col("g", "green", default=3)
    i_b = col("b", "blue", default=4)

    for row in body:
        if len(row) <= max(i_code, i_r):
            continue
        code = row[i_code].strip()
        if not code:
            continue
        name = row[i_name].strip() if len(row) > i_name else ""
        hex_color = _parse_color(
            row[i_r] if len(row) > i_r else "",
            row[i_g] if len(row) > i_g else "",
            row[i_b] if len(row) > i_b else "",
        )
        if hex_color is None:
            continue
        entries.append((code, name or code, hex_color))

    if not entries:
        raise ValueError(f"{path.name} 里没有解析出任何有效颜色，请检查 r,g,b 三列")
    return entries


def load_palette(custom_path: Path | None = None) -> Tuple[List[Tuple[str, str, str]], str]:
    """返回 (色板条目, 来源说明)。优先使用自定义色卡。"""
    path = custom_path or CUSTOM_PALETTE_FILE
    if path and Path(path).exists():
        entries = load_palette_csv(Path(path))
        return entries, f"自定义色卡 {Path(path).name}（{len(entries)} 色）"
    return list(DEFAULT_PALETTE), f"内置通用色板（{len(DEFAULT_PALETTE)} 色）"