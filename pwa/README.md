# 网页版（PWA）

同一套算法的浏览器实现，不依赖后端，图片只在本地处理。

## 直接打开

双击 `index.html` 即可（file:// 模式也能用，只是不能"安装到桌面"）。

## 本地起服务（推荐，可安装 + 离线）

```bash
python -m http.server 8000
# 浏览器打开 http://localhost:8000
```

或双击 `预览PWA.bat`。

Chrome / Edge 地址栏右侧出现"安装"图标后，装到桌面就是独立窗口，断网也能用。
手机上访问 `http://电脑IP:8000`，Safari 用"添加到主屏幕"。

## 与 exe 版的一致性

- 网格：宽度定颗数，高度按比例四舍五入（最少 1 颗）
- 采样：逐级折半缩到目标网格，近似区域平均（对应 Pillow 的 BOX 重采样）
- 平滑：3×3 中值滤波，边缘按边界复制，0–3 级
- 匹配：sRGB → CIELAB(D65) → CIEDE2000 取最小色差
- 限色：按用量降序保留前 N 色，其余就近归并
- 版式：格内印色号、每 10 颗粗线、刻度尺、底部尺寸说明、对照表、CSV（带 BOM）

`dev/check_parity.js` 会拿 208 组随机颜色和 Python 版比数值，色号必须完全一致：

```bash
python dev/check_parity.py
node dev/check_parity.js      # 输出 PASS 才算通过
```

## 换色卡

`palette.js` 里就是整张色表，`[色号, 名称, #RRGGBB]` 一行一个，改完刷新页面即生效。

## 目录

- `index.html` / `style.css` — 界面
- `app.js` — 采样、匹配、图纸与对照表绘制、下载
- `color.js` — 颜色科学（浏览器与 Node 共用）
- `palette.js` — 83 色色板
- `sw.js` / `manifest.webmanifest` — 离线与安装
- `dev/` — 图标生成、数值对拍、CDP 端到端测试