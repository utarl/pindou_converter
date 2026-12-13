"""生成 PWA 图标：从 assets/icon.png 派生 192/512 与 maskable 版本。"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent.parent
src = Image.open(root / "assets" / "icon.png").convert("RGBA")
out = Path(__file__).resolve().parent.parent

for size in (192, 512):
    src.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png", "PNG", optimize=True)

# maskable：主体缩到 80%，四周留安全边距，底色同主题
size = 512
canvas = Image.new("RGBA", (size, size), (17, 24, 39, 255))
inner = int(size * 0.78)
icon = src.resize((inner, inner), Image.LANCZOS)
canvas.alpha_composite(icon, ((size - inner) // 2, (size - inner) // 2))
canvas.save(out / "icon-512-maskable.png", "PNG", optimize=True)

print("icons ok:", [p.name for p in sorted(out.glob('icon-*.png'))])