/* 通过 CDP 真机（无头 Edge）跑一遍完整流程，输出结果并截图 */
const fs = require('fs');
const path = require('path');

const PORT = 9222;
const URL = 'http://127.0.0.1:8123/index.html';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const target = list.find((t) => t.type === 'page');
  if (!target) throw new Error('没有可用的 page target');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  const logs = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    }
  });

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 2, mobile: true
  });
  await send('Page.navigate', { url: URL });
  await sleep(1200);
  // 清掉 Service Worker 与缓存，确保测的是最新代码
  await send('Runtime.evaluate', {
    expression: `(async () => {
      if (navigator.serviceWorker) {
        const rs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(rs.map(r => r.unregister()));
      }
      if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); }
      return true;
    })()`,
    awaitPromise: true, returnByValue: true
  });
  await send('Page.reload', { ignoreCache: true });
  await sleep(1500);

  const expr = `(async () => {
    const b = await (await fetch('dev/test.png')).blob();
    const f = new File([b], '示例图片.png', { type: 'image/png' });
    const t0 = performance.now();
    PindouApp.acceptFile(f);
    await PindouApp.generate();
    const ms = Math.round(performance.now() - t0);
    const r = PindouApp.state.result;
    const csv = PindouApp.buildCsv(r.usage, r.total);
    return {
      ms,
      grid: document.getElementById('sGrid').textContent,
      size: document.getElementById('sSize').textContent,
      total: document.getElementById('sTotal').textContent,
      colors: document.getElementById('sColors').textContent,
      pattern: r.pattern.width + 'x' + r.pattern.height,
      legend: r.legend.width + 'x' + r.legend.height,
      csvHead: csv.split('\\r\\n').slice(0, 3).join(' / '),
      csvTail: csv.trim().split('\\r\\n').slice(-1)[0],
      csvBom: csv.charCodeAt(0) === 0xFEFF,
      badge: document.getElementById('captionBadge').textContent,
      usageTop: [...document.querySelectorAll('#usageList li')].slice(0, 3).map(li => li.textContent.trim())
    };
  })()`;

  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) {
    console.log('JS 异常:', JSON.stringify(res.exceptionDetails, null, 2));
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify(res.result.value, null, 2));
  }

  // 截图：结果区
  await send('Runtime.evaluate', {
    expression: `document.getElementById('resultCard').scrollIntoView({block:'start'}); 1`,
    returnByValue: true
  });
  await sleep(600);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, '_shot_phone.png'), Buffer.from(shot.data, 'base64'));

  // 单独把图纸画布截出来
  const canvasShot = await send('Runtime.evaluate', {
    expression: `(() => { const c = PindouApp.state.result.pattern; return c.toDataURL('image/png'); })()`,
    returnByValue: true
  });
  const data = canvasShot.result.value.split(',')[1];
  fs.writeFileSync(path.join(__dirname, '_pattern.png'), Buffer.from(data, 'base64'));
  console.log('screenshots ok');
  if (logs.length) console.log('console:', logs.join('\n'));
  ws.close();
}

main().catch((e) => { console.error('FAIL', e); process.exit(1); });