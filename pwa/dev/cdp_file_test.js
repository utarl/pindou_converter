/* 验证 file:// 双击打开也能正常出图（不依赖 http 服务） */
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
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
  });
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const send = (m, p = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method: m, params: p }));
  });

  await send('Page.enable');
  await send('Page.navigate', { url: 'file:///C:/Users/NINGMEI/PycharmProjects/pindou_converter/pwa/index.html' });
  await sleep(1200);

  const expr = `(async () => {
    // 现场画一张测试图，避免 file:// 下的 fetch 限制
    const c = document.createElement('canvas');
    c.width = 320; c.height = 320;
    const g = c.getContext('2d');
    g.fillStyle = '#7FC4EE'; g.fillRect(0, 0, 320, 200);
    g.fillStyle = '#57A84B'; g.fillRect(0, 200, 320, 120);
    g.fillStyle = '#FFD400'; g.beginPath(); g.arc(250, 60, 40, 0, 7); g.fill();
    g.fillStyle = '#D9262E'; g.fillRect(120, 140, 90, 70);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const file = new File([blob], '现场测试.png', { type: 'image/png' });
    const t0 = performance.now();
    PindouApp.acceptFile(file);
    await PindouApp.generate();
    const r = PindouApp.state.result;
    return {
      protocol: location.protocol,
      swSkipped: !(navigator.serviceWorker.controller),
      ms: Math.round(performance.now() - t0),
      grid: document.getElementById('sGrid').textContent,
      colors: document.getElementById('sColors').textContent,
      size: document.getElementById('sSize').textContent,
      pattern: r.pattern.width + 'x' + r.pattern.height,
      firstCells: [...r.idx.slice(0, 3)].map(i => window.PINDOU_PALETTE[i][0]).join(',')
    };
  })()`;

  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) { console.log('异常', JSON.stringify(res.exceptionDetails)); process.exit(1); }
  console.log(JSON.stringify(res.result.value, null, 2));
  ws.close();
}

main().catch((e) => { console.error('FAIL', e); process.exit(1); });