/* 第二轮：极限参数耗时 + 取出对照表图片 */
const fs = require('fs');
const path = require('path');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const target = list.find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  const expr = `(async () => {
    const b = await (await fetch('dev/test.png')).blob();
    const f = new File([b], '示例图片.png', { type: 'image/png' });
    const out = {};
    // 极限：300 颗宽、不限色数、平滑 3
    document.getElementById('cols').value = 300;
    document.getElementById('colors').value = 0;
    document.getElementById('cellPx').value = 18;
    PindouApp.state.smooth = 3;
    const t0 = performance.now();
    PindouApp.acceptFile(f);
    await PindouApp.generate();
    out.maxCase = {
      ms: Math.round(performance.now() - t0),
      grid: document.getElementById('sGrid').textContent,
      colors: document.getElementById('sColors').textContent,
      pattern: PindouApp.state.result.pattern.width + 'x' + PindouApp.state.result.pattern.height
    };
    out.legendData = PindouApp.state.result.legend.toDataURL('image/png');
    // 回到默认参数并重新生成，用于截图
    document.getElementById('cols').value = 58;
    document.getElementById('colors').value = 24;
    document.getElementById('cellPx').value = 32;
    PindouApp.state.smooth = 0;
    await PindouApp.generate();
    return out;
  })()`;

  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) { console.log('异常', JSON.stringify(res.exceptionDetails)); process.exit(1); }
  const v = res.result.value;
  console.log('极限用例:', JSON.stringify(v.maxCase));
  fs.writeFileSync(path.join(__dirname, '_legend.png'), Buffer.from(v.legendData.split(',')[1], 'base64'));

  await send('Runtime.evaluate', { expression: `document.getElementById('resultCard').scrollIntoView({block:'start'}); 1` });
  await sleep(400);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, '_shot_phone2.png'), Buffer.from(shot.data, 'base64'));
  ws.close();
}

main().catch((e) => { console.error('FAIL', e); process.exit(1); });