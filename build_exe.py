# -*- coding: utf-8 -*-
"""重新打包 exe：python build_exe.py（或双击 打包exe.bat）。

需要先装好 pyinstaller：pip install pyinstaller
产物：dist/拼豆图生成器.exe
"""

import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = "拼豆图生成器"

cmd = [
    sys.executable,
    "-m",
    "PyInstaller",
    "--noconfirm",
    "--clean",
    "--onefile",
    "--console",
    "--name",
    NAME,
    "--icon",
    "assets/icon.ico",
    "main.py",
]
print("开始打包：", " ".join(cmd[1:]))
subprocess.run(cmd, cwd=HERE, check=True)

# 把色卡模板放到 exe 旁边，方便用户直接改成 palette.csv
template = HERE / "palette.example.csv"
dist = HERE / "dist"
if template.exists() and dist.exists():
    shutil.copy2(template, dist / "palette.example.csv")

exe = dist / f"{NAME}.exe"
print(f"\n完成：{exe}")
if exe.exists():
    print(f"大小：{exe.stat().st_size / 1024 / 1024:.1f} MB")