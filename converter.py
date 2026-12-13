# -*- coding: utf-8 -*-
"""拼豆图核心：图片 -> 网格 -> 图纸。

流程：
1. 图片等比缩放到"宽 N 颗豆"的网格，每个格子取平均色（BOX 采样，抗噪）；
2. 把每个格子的颜色用 CIEDE2000 色差匹配到最近的拼豆色号；
3. 可选地限制总用色数（保留用得最多的 N 色，其余就近归并）；
4. 渲染带色号的图纸、色号对照表、材料清单。
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

# ---------------------------------------------------------------- 颜色科学

def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def hex_to_rgb(color: str) -> Tuple[int, int, int]:
    h = color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def rgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """sRGB(0-255) -> CIELAB(D65)。输入 (...,3)，输出 (...,3)。"""
    rgb = np.asarray(rgb, dtype=np.float64)
    lin = _srgb_to_linear(rgb)
    m = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ]
    )
    xyz = lin @ m.T
    white = np.array([0.95047, 1.00000, 1.08883])
    xyz = xyz / white
    eps = 216 / 24389
    kappa = 24389 / 27
    f = np.where(xyz > eps, np.cbrt(xyz), (kappa * xyz + 16) / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def delta_e_2000(lab1: np.ndarray, lab2: np.ndarray) -> np.ndarray:
    """向量化 CIEDE2000 色差，支持广播。"""
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]

    C1 = np.hypot(a1, b1)
    C2 = np.hypot(a2, b2)
    Cbar = (C1 + C2) / 2.0
    Cbar7 = Cbar ** 7
    G = 0.5 * (1 - np.sqrt(Cbar7 / (Cbar7 + 25.0 ** 7)))

    a1p = (1 + G) * a1
    a2p = (1 + G) * a2
    C1p = np.hypot(a1p, b1)
    C2p = np.hypot(a2p, b2)

    h1p = np.degrees(np.arctan2(b1, a1p)) % 360
    h2p = np.degrees(np.arctan2(b2, a2p)) % 360

    dLp = L2 - L1
    dCp = C2p - C1p

    dhp = h2p - h1p
    dhp = np.where(dhp > 180, dhp - 360, dhp)
    dhp = np.where(dhp < -180, dhp + 360, dhp)
    chroma_zero = (C1p * C2p) == 0
    dhp = np.where(chroma_zero, 0.0, dhp)
    dHp = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dhp / 2.0))

    Lbarp = (L1 + L2) / 2.0
    Cbarp = (C1p + C2p) / 2.0
    hsum = h1p + h2p
    hbarp = np.where(
        np.abs(h1p - h2p) > 180,
        np.where(hsum < 360, (hsum + 360) / 2.0, (hsum - 360) / 2.0),
        hsum / 2.0,
    )
    hbarp = np.where(chroma_zero, hsum, hbarp)

    T = (
        1
        - 0.17 * np.cos(np.radians(hbarp - 30))
        + 0.24 * np.cos(np.radians(2 * hbarp))
        + 0.32 * np.cos(np.radians(3 * hbarp + 6))
        - 0.20 * np.cos(np.radians(4 * hbarp - 63))
    )
    d_theta = 30 * np.exp(-(((hbarp - 275) / 25.0) ** 2))
    Cbarp7 = Cbarp ** 7
    Rc = 2 * np.sqrt(Cbarp7 / (Cbarp7 + 25.0 ** 7))
    Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / np.sqrt(20 + (Lbarp - 50) ** 2)
    Sc = 1 + 0.045 * Cbarp
    Sh = 1 + 0.015 * Cbarp * T
    Rt = -np.sin(np.radians(2 * d_theta)) * Rc

    return np.sqrt(
        (dLp / Sl) ** 2
        + (dCp / Sc) ** 2
        + (dHp / Sh) ** 2
        + Rt * (dCp / Sc) * (dHp / Sh)
    )


# ---------------------------------------------------------------- 色板对象

@dataclass
class Palette:
    entries: List[Tuple[str, str, str]]  # (code, name, #RRGGBB)

    def __post_init__(self) -> None:
        self.codes = [e[0] for e in self.entries]
        self.names = [e[1] for e in self.entries]
        self.hexes = [e[2] for e in self.entries]
        self.rgb = np.array([hex_to_rgb(h) for h in self.hexes], dtype=np.float64)
        self.lab = rgb_to_lab(self.rgb)
        # 文字颜色：浅底黑字、深底白字
        lum = 0.2126 * self.rgb[:, 0] + 0.7152 * self.rgb[:, 1] + 0.0722 * self.rgb[:, 2]
        self.text_rgb = np.where(lum[:, None] > 150, 25, 255).repeat(3, axis=1).astype(int)

    def __len__(self) -> int:
        return len(self.entries)

    def color(self, i: int) -> Tuple[int, int, int]:
        return tuple(int(v) for v in self.rgb[i])


# ---------------------------------------------------------------- 图片 -> 网格

SUPPORTED_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".tif", ".tiff", ".jfif"}


def load_image(path: Path, background: Tuple[int, int, int] = (255, 255, 255)) -> Image.Image:
    """读取图片：自动纠正 EXIF 方向，透明区域铺白底。"""
    img = Image.open(path)
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        canvas = Image.new("RGBA", rgba.size, background + (255,))
        canvas.alpha_composite(rgba)
        return canvas.convert("RGB")
    return img.convert("RGB")


def grid_shape(img: Image.Image, cols: int) -> Tuple[int, int]:
    w, h = img.size
    rows = max(1, int(round(cols * h / w)))
    return cols, rows


def cell_rgb(img: Image.Image, cols: int, rows: int) -> np.ndarray:
    small = img.resize((cols, rows), Image.Resampling.BOX)
    return np.asarray(small, dtype=np.float64)


def median_blur(rgb: np.ndarray, times: int = 1) -> np.ndarray:
    """对网格做 3x3 中值滤波，去掉照片噪点造成的碎色块。"""
    if times <= 0:
        return rgb
    out = rgb
    for _ in range(times):
        h, w = out.shape[:2]
        padded = np.pad(out, ((1, 1), (1, 1), (0, 0)), mode="edge")
        stack = np.stack(
            [padded[i : i + h, j : j + w] for i in range(3) for j in range(3)], axis=0
        )
        out = np.median(stack, axis=0)
    return out


def nearest_palette(lab: np.ndarray, pal_lab: np.ndarray, chunk: int = 8192) -> np.ndarray:
    idx = np.empty(len(lab), dtype=np.int32)
    for start in range(0, len(lab), chunk):
        block = lab[start : start + chunk]
        d = delta_e_2000(block[:, None, :], pal_lab[None, :, :])
        idx[start : start + chunk] = np.argmin(d, axis=1)
    return idx


def reduce_colors(idx: np.ndarray, palette: Palette, max_colors: int) -> np.ndarray:
    """保留用量最多的 max_colors 个色号，其余格子就近归并。"""
    if max_colors <= 0:
        return idx
    used = np.unique(idx)
    if len(used) <= max_colors:
        return idx
    counts = np.bincount(idx.ravel(), minlength=len(palette))
    keep = np.argsort(counts)[::-1][:max_colors]
    keep = keep[counts[keep] > 0]
    keep_lab = palette.lab[keep]
    d = delta_e_2000(palette.lab[used][:, None, :], keep_lab[None, :, :])
    lookup = np.arange(len(palette))
    for i, color_index in enumerate(used):
        lookup[color_index] = keep[int(np.argmin(d[i]))]
    return lookup[idx]


def image_to_grid(
    img: Image.Image,
    cols: int,
    palette: Palette,
    max_colors: int = 0,
    smooth: int = 0,
) -> np.ndarray:
    _, rows = grid_shape(img, cols)
    rgb = median_blur(cell_rgb(img, cols, rows), smooth)
    lab = rgb_to_lab(rgb.reshape(-1, 3))
    idx = nearest_palette(lab, palette.lab).reshape(rows, cols)
    return reduce_colors(idx, palette, max_colors)


# ---------------------------------------------------------------- 字体

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]


def get_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, max(8, int(size)))
            except OSError:
                continue
    return ImageFont.load_default()


def _fit_font(text: str, max_size: int, max_width: int) -> ImageFont.FreeTypeFont:
    size = max_size
    while size > 8:
        font = get_font(size)
        box = font.getbbox(text)
        if box[2] - box[0] <= max_width:
            return font
        size -= 1
    return get_font(8)


# ---------------------------------------------------------------- 图纸渲染

def render_pattern(
    idx: np.ndarray,
    palette: Palette,
    cell_px: int = 32,
    ruler: bool = True,
    show_codes: bool = True,
    caption: str | None = None,
    margin: int = 14,
) -> Image.Image:
    rows, cols = idx.shape
    cell_px = max(12, int(cell_px))
    ruler_w = 36 if ruler else 0
    ruler_h = 34 if ruler else 0
    caption_h = 46 if caption else 0
    width = margin * 2 + ruler_w + cols * cell_px
    height = margin * 2 + ruler_h + rows * cell_px + caption_h

    img = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(img)
    left = margin + ruler_w
    top = margin + ruler_h

    # 1) 格子底色
    for r in range(rows):
        y0 = top + r * cell_px
        for c in range(cols):
            x0 = left + c * cell_px
            draw.rectangle(
                [x0, y0, x0 + cell_px - 1, y0 + cell_px - 1],
                fill=palette.color(int(idx[r, c])),
            )

    # 2) 色号文字
    if show_codes and cell_px >= 14:
        max_w = cell_px - 4
        font_size = max(9, int(cell_px * 0.46))
        font_cache: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}
        for r in range(rows):
            cy = top + r * cell_px + cell_px / 2
            for c in range(cols):
                p = int(idx[r, c])
                code = palette.codes[p]
                key = (code, font_size)
                font = font_cache.get(key)
                if font is None:
                    font = _fit_font(code, font_size, max_w)
                    font_cache[key] = font
                draw.text(
                    (left + c * cell_px + cell_px / 2, cy),
                    code,
                    font=font,
                    fill=tuple(int(v) for v in palette.text_rgb[p]),
                    anchor="mm",
                )

    # 3) 网格线：细线每颗，粗线每 10 颗
    light = (255, 255, 255)
    dark = (70, 70, 70)
    for c in range(cols + 1):
        x = left + c * cell_px
        is_major = c % 10 == 0
        draw.line(
            [(x, top), (x, top + rows * cell_px)],
            fill=dark if is_major else light,
            width=2 if is_major else 1,
        )
    for r in range(rows + 1):
        y = top + r * cell_px
        is_major = r % 10 == 0
        draw.line(
            [(left, y), (left + cols * cell_px, y)],
            fill=dark if is_major else light,
            width=2 if is_major else 1,
        )

    # 4) 坐标刻度
    if ruler:
        tick_font = get_font(15)
        draw.rectangle([margin, top - ruler_h, width - margin, top - 6], fill=(248, 248, 248))
        draw.rectangle([margin, top, margin + ruler_w - 6, top + rows * cell_px], fill=(248, 248, 248))
        for c in range(0, cols + 1, 10):
            if c == 0:
                continue
            x = left + c * cell_px
            draw.text((x, top - ruler_h / 2 - 4), str(c), font=tick_font, fill=(60, 60, 60), anchor="mm")
        for r in range(0, rows + 1, 10):
            if r == 0:
                continue
            y = top + r * cell_px
            draw.text((margin + (ruler_w - 6) / 2, y), str(r), font=tick_font, fill=(60, 60, 60), anchor="mm")

    # 5) 外框
    draw.rectangle(
        [left - 1, top - 1, left + cols * cell_px, top + rows * cell_px],
        outline=(40, 40, 40),
        width=2,
    )

    # 6) 底部尺寸说明
    if caption:
        cap_font = get_font(min(24, max(16, int(cell_px * 0.62))))
        draw.text((margin + 2, top + rows * cell_px + caption_h / 2), caption, font=cap_font, fill=(60, 60, 60), anchor="lm")

    return img


# ---------------------------------------------------------------- 色号对照表

def usage_list(idx: np.ndarray) -> List[Tuple[int, int]]:
    counts = np.bincount(idx.ravel())
    pairs = [(i, int(c)) for i, c in enumerate(counts) if c > 0]
    pairs.sort(key=lambda x: (-x[1], x[0]))
    return pairs


def render_legend(
    palette: Palette,
    usage: List[Tuple[int, int]],
    title: str,
    subtitle: str = "",
    columns: int = 3,
) -> Image.Image:
    cols = max(1, min(columns, len(usage)) if len(usage) > 6 else 2)
    item_w, item_h = 300, 46
    pad = 26
    header_h = 96
    rows = math.ceil(len(usage) / cols)
    width = pad * 2 + cols * item_w
    height = header_h + rows * item_h + pad
    img = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(img)

    draw.text((pad, 26), title, font=get_font(28), fill=(30, 30, 30), anchor="lm")
    if subtitle:
        draw.text((pad, 66), subtitle, font=get_font(17), fill=(110, 110, 110), anchor="lm")
    draw.line([(pad, header_h - 10), (width - pad, header_h - 10)], fill=(200, 200, 200), width=2)

    name_font = get_font(18)
    code_font = get_font(19)
    count_font = get_font(17)
    for i, (p, count) in enumerate(usage):
        row, col = divmod(i, cols)
        x = pad + col * item_w
        y = header_h + row * item_h
        draw.rounded_rectangle([x, y + 4, x + 38, y + 42], radius=6, fill=palette.color(p), outline=(90, 90, 90))
        draw.text((x + 48, y + 23), palette.codes[p], font=code_font, fill=(20, 20, 20), anchor="lm")
        name = palette.names[p][:8]
        draw.text((x + 116, y + 23), name, font=name_font, fill=(60, 60, 60), anchor="lm")
        draw.text((x + item_w - 8, y + 23), f"× {count}", font=count_font, fill=(120, 120, 120), anchor="rm")
    return img