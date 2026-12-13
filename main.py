# -*- coding: utf-8 -*-
"""拼豆图生成器 —— 交互式主程序。

用法：
    python main.py                 # 一步一步回答问题
    python main.py --image a.jpg --cols 58 --cells 32   # 跳过提问（可选）
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from pathlib import Path

from converter import (
    SUPPORTED_EXTS,
    Palette,
    grid_shape,
    image_to_grid,
    load_image,
    render_legend,
    render_pattern,
    usage_list,
)
from palette import load_palette

LINE = "─" * 62


# ---------------------------------------------------------------- 输入小工具

def _clean(text: str) -> str:
    return text.strip().strip('"').strip("'").strip()


def ask_text(prompt: str, default: str | None = None, hint: str = "") -> str:
    while True:
        tail = f"（默认 {default}）" if default else ""
        raw = input(f"{prompt}{tail}：").strip()
        if not raw and default is not None:
            return default
        if raw:
            return _clean(raw)
        print("   ⚠ 这一项不能为空，请重新输入。")


def ask_int(prompt: str, default: int, lo: int, hi: int, hint: str = "") -> int:
    while True:
        raw = input(f"{prompt}（{lo}–{hi}，默认 {default}）{' ' + hint if hint else ''}：").strip()
        if not raw:
            return default
        try:
            value = int(float(raw))
        except ValueError:
            print("   ⚠ 请输入整数。")
            continue
        if lo <= value <= hi:
            return value
        print(f"   ⚠ 请填 {lo}–{hi} 之间的整数。")


def ask_choice(prompt: str, options: dict[str, str], default: str) -> str:
    print(f"\n{prompt}")
    for key, label in options.items():
        print(f"   {key}. {label}")
    while True:
        raw = input(f"   请选择序号（默认 {default}）：").strip()
        if not raw:
            return default
        if raw in options:
            return raw
        print("   ⚠ 没有这个选项。")


def ask_yes_no(prompt: str, default: bool = True) -> bool:
    tip = "Y/n" if default else "y/N"
    while True:
        raw = input(f"{prompt}（{tip}）：").strip().lower()
        if not raw:
            return default
        if raw in ("y", "yes", "是", "1"):
            return True
        if raw in ("n", "no", "否", "0"):
            return False
        print("   ⚠ 请输入 y 或 n。")


def ask_image_path() -> Path:
    while True:
        raw = ask_text("步骤 1/8  图片路径（可直接把图片拖进窗口）")
        path = Path(os.path.expandvars(os.path.expanduser(raw)))
        if not path.exists():
            print(f"   ⚠ 找不到文件：{path}")
            continue
        if path.is_dir():
            print("   ⚠ 这是一个文件夹，请给出具体的图片文件。")
            continue
        if path.suffix.lower() not in SUPPORTED_EXTS:
            print(f"   ⚠ 不支持的格式 {path.suffix}，支持：{'、'.join(sorted(SUPPORTED_EXTS))}")
            if not ask_yes_no("   仍要尝试打开吗？", default=False):
                continue
        return path


# ---------------------------------------------------------------- 转换主流程

def convert(
    image_path: Path,
    cols: int,
    bead_mm: float,
    bead_label: str,
    max_colors: int,
    cell_px: int,
    ruler: bool,
    out_dir: Path,
    palette: Palette,
    palette_source: str,
    smooth: int = 0,
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = image_path.stem

    print("\n ① 读取图片并生成网格…")
    img = load_image(image_path)
    cols, rows = grid_shape(img, cols)
    print(f"    原图 {img.width}×{img.height} px  →  网格 {cols}×{rows} 颗")

    print(" ② 逐格匹配最近色号（CIEDE2000 色差）…")
    idx = image_to_grid(img, cols, palette, max_colors=max_colors, smooth=smooth)

    usage = usage_list(idx)
    total = int(cols) * int(rows)
    width_cm = bead_mm * cols / 10.0
    height_cm = bead_mm * rows / 10.0
    caption = (
        f"尺寸 {cols}×{rows} 颗 ｜ {bead_label} {bead_mm}mm ｜ "
        f"成品约 {width_cm:.1f}×{height_cm:.1f} cm ｜ 共 {total} 颗 ｜ {len(usage)} 色"
    )

    print(" ③ 绘制图纸…")
    pattern = render_pattern(idx, palette, cell_px=cell_px, ruler=ruler, show_codes=True, caption=caption)
    pattern_path = out_dir / f"{stem}_拼豆图纸.png"
    pattern.save(pattern_path)

    print(" ④ 生成色号对照表和材料清单…")
    legend = render_legend(
        palette,
        usage,
        title=f"色号对照表 · {image_path.name}",
        subtitle=f"{cols}×{rows} 颗 ｜ {bead_label} {bead_mm}mm ｜ 成品约 {width_cm:.1f}×{height_cm:.1f} cm ｜ 共 {total} 颗 ｜ {len(usage)} 色 ｜ 色板：{palette_source}",
    )
    legend_path = out_dir / f"{stem}_色号对照表.png"
    legend.save(legend_path)

    csv_path = out_dir / f"{stem}_材料清单.csv"
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["色号", "颜色名", "十六进制", "用量(颗)", "占比"])
        for p, count in usage:
            writer.writerow([palette.codes[p], palette.names[p], palette.hexes[p], count, f"{count / total * 100:.1f}%"])
        writer.writerow([])
        writer.writerow(["合计", "", "", total, "100.0%"])

    return {
        "cols": cols,
        "rows": rows,
        "total": total,
        "colors": len(usage),
        "width_cm": width_cm,
        "height_cm": height_cm,
        "bead_mm": bead_mm,
        "bead_label": bead_label,
        "pattern_path": pattern_path,
        "legend_path": legend_path,
        "csv_path": csv_path,
        "usage": usage,
        "palette": palette,
        "caption": caption,
        "out_dir": out_dir,
    }


def print_summary(result: dict) -> None:
    print("\n" + LINE)
    print(" 拼豆图已生成")
    print(LINE)
    print(f" 图纸尺寸：{result['cols']} 颗（宽）× {result['rows']} 颗（高）")
    print(f" 豆子规格：{result['bead_label']} {result['bead_mm']}mm")
    print(f" 成品尺寸：约 {result['width_cm']:.1f} cm × {result['height_cm']:.1f} cm")
    print(f" 总  用  豆：{result['total']} 颗，共 {result['colors']} 个色号")
    print(LINE)
    top = result["usage"][:6]
    palette: Palette = result["palette"]
    print(" 用量最大的色号：")
    for p, count in top:
        print(f"   {palette.codes[p]:>4}  {palette.names[p]:<6} {palette.hexes[p]}   {count} 颗")
    print(LINE)
    print(f" 图纸：{result['pattern_path']}")
    print(f" 对照表：{result['legend_path']}")
    print(f" 清单：{result['csv_path']}")
    print(LINE)


def interactive_main() -> None:
    print("\n" + "=" * 62)
    print("              老 冯 家 拼 豆 图 生 成 器")
    print("=" * 62)
    print(" 把任意图片转成带色号的拼豆图纸，并给出成品尺寸与材料清单。")
    print(" 每一步按回车即使用默认值，Ctrl+C 可随时退出。")

    entries, source = load_palette()
    palette = Palette(entries)
    print(f" 当前色板：{source}")
    if "内置" in source:
        print(" 提示：想用自己的品牌色卡，把 palette.csv 放到项目根目录即可自动读取。")

    image_path = ask_image_path()

    cols = ask_int("\n步骤 2/8  成品宽度用多少颗豆（宽度决定成品大小）", default=58, lo=10, hi=300, hint="越大越清晰")

    choice = ask_choice(
        "步骤 3/8  豆子规格",
        {"1": "2.6mm 迷你豆（成品小、细节多）", "2": "5mm 中号豆（最常见）", "3": "自定义尺寸"},
        default="2",
    )
    if choice == "1":
        bead_mm, bead_label = 2.6, "迷你"
    elif choice == "3":
        bead_mm = float(ask_int("   输入豆子直径（毫米×10，例如 3.0mm 填 30）", default=30, lo=10, hi=100) / 10)
        bead_label = "自定义"
    else:
        bead_mm, bead_label = 5.0, "中号"

    max_colors = ask_int(
        "\n步骤 4/8  最多用几个色号（0 = 不限制，色号越多越像但备料越麻烦）",
        default=24,
        lo=0,
        hi=len(palette),
    )

    smooth = ask_int(
        "\n步骤 5/8  画面平滑程度（0 关闭 / 1 轻 / 2 强，照片建议 1–2，插画图标建议 0）",
        default=0,
        lo=0,
        hi=3,
    )

    cell_px = ask_int("\n步骤 6/8  图纸上每颗豆画多大像素（影响色号字是否看得清）", default=32, lo=18, hi=64)

    ruler = ask_yes_no("\n步骤 7/8  图纸上要坐标刻度吗（每 10 颗一个数字，方便数格子）", default=True)

    default_out = image_path.parent / f"拼豆_{image_path.stem}"
    out_raw = ask_text("\n步骤 8/8  输出文件夹", default=str(default_out))
    out_dir = Path(os.path.expandvars(os.path.expanduser(out_raw)))

    print("\n" + LINE)
    print(f" 图片：{image_path.name}")
    print(f" 宽度：{cols} 颗　豆子：{bead_label} {bead_mm}mm　色数上限：{max_colors or '不限'}")
    print(f" 平滑：{smooth}　格子：{cell_px}px　坐标：{'有' if ruler else '无'}")
    print(f" 输出：{out_dir}")
    print(LINE)
    if not ask_yes_no(" 开始生成？", default=True):
        print(" 已取消。")
        return

    result = convert(
        image_path=image_path,
        cols=cols,
        bead_mm=bead_mm,
        bead_label=bead_label,
        max_colors=max_colors,
        cell_px=cell_px,
        ruler=ruler,
        out_dir=out_dir,
        palette=palette,
        palette_source=source,
        smooth=smooth,
    )
    print_summary(result)

    if ask_yes_no("\n 打开输出文件夹看看？", default=True):
        try:
            os.startfile(out_dir)  # type: ignore[attr-defined]
        except Exception:
            pass


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="把图片转成带色号的拼豆图纸")
    p.add_argument("path", nargs="?", help="把图片拖到 exe 图标上时，会自动当成 --image")
    p.add_argument("--image", help="图片路径（给了就跳过全部提问）")
    p.add_argument("--cols", type=int, default=58, help="成品宽度颗数，默认 58")
    p.add_argument("--bead", type=float, default=5.0, help="豆子直径 mm，默认 5")
    p.add_argument("--colors", type=int, default=24, help="色号数量上限，0 为不限，默认 24")
    p.add_argument("--cell", type=int, default=32, help="每颗豆的像素大小，默认 32")
    p.add_argument("--smooth", type=int, default=0, help="平滑程度 0-3，默认 0")
    p.add_argument("--no-ruler", action="store_true", help="不画坐标刻度")
    p.add_argument("--out", help="输出文件夹")
    p.add_argument("--palette", help="自定义色卡 csv 路径")
    return p


def _setup_console() -> None:
    """终端里保持系统编码（中文才不乱码），被重定向时统一成 UTF-8。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            if stream.isatty():
                stream.reconfigure(errors="replace")
            else:
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _pause_if_needed() -> None:
    """双击 exe 运行时，结束前停一下，避免窗口一闪就关。"""
    if getattr(sys, "frozen", False):
        try:
            input("\n按回车键退出…")
        except Exception:
            pass


def main() -> None:
    _setup_console()

    parser = build_parser()
    args = parser.parse_args()
    if not args.image and args.path:
        args.image = args.path

    if not args.image:
        try:
            interactive_main()
        except KeyboardInterrupt:
            print("\n 已退出。")
        except EOFError:
            print("\n 输入已结束，程序退出。")
        _pause_if_needed()
        return

    image_path = Path(os.path.expandvars(os.path.expanduser(args.image.strip().strip('"'))))
    if not image_path.exists():
        print(f"找不到文件：{image_path}")
        sys.exit(1)
    entries, source = load_palette(Path(args.palette) if args.palette else None)
    out_dir = Path(args.out) if args.out else image_path.parent / f"拼豆_{image_path.stem}"
    result = convert(
        image_path=image_path,
        cols=args.cols,
        bead_mm=args.bead,
        bead_label={2.6: "迷你", 5.0: "中号"}.get(args.bead, "自定义"),
        max_colors=args.colors,
        cell_px=args.cell,
        ruler=not args.no_ruler,
        out_dir=out_dir,
        palette=Palette(entries),
        palette_source=source,
        smooth=args.smooth,
    )
    print_summary(result)
    _pause_if_needed()


if __name__ == "__main__":
    main()