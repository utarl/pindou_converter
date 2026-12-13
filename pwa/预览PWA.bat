@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动本地预览服务： http://localhost:8000/
echo 关闭这个黑窗口即停止服务。
start "" http://localhost:8000/index.html
py -3 -m http.server 8000 2>nul || python -m http.server 8000