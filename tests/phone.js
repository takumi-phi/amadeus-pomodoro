// 狭い画面の表示試験: node tests/phone.js （要 Playwright + Chromium）。実機ではない
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
const SCREENS = ['', '#menu', '#task/t1', '#session/s1', '#log', '#review', '#export', '#config'];
(async () => {
  const {server, url} = await serve(), b = await launch(), errs = [];
  const ctx = await b.newContext({viewport: {width: 375, height: 553}, isMobile: true, hasTouch: true}); await noSplash(ctx);
  const p = await ctx.newPage(); watch(p, url.replace(/\/$/, ''), errs);
  const go = async h => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => document.body.dataset.route === h, h); };
  await p.goto(url); await p.waitForFunction(() => document.body.dataset.route === '');
  ok(await p.evaluate(() => { const r = document.querySelector('#go').getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight; }), '開始ボタンがスクロールなしで見える（375×553）');
  await p.evaluate(async () => {
    const s = await import('./js/store.js'), n = Date.now(), long = 'とても長い課題名'.repeat(8) + 'a'.repeat(90);
    await s.put('tasks', {id: 't1', name: long, act: '区切りのない長い活動名ABCDEFGHIJKLMN', est: 12, done: false});
    await s.put('sessions', {id: 's1', taskId: 't1', name: long, act: '区切りのない長い活動名ABCDEFGHIJKLMN', note: long, planned: 1500, complete: false, segs: [[new Date(n - 15e5).toISOString(), new Date(n).toISOString()]]});
  });
  await go('#menu'); await go(''); await p.tap('#tasks .pick'); await p.tap('#go'); await p.waitForFunction(() => document.querySelector('#go').textContent === 'PAUSE');
  for (const w of [320, 375, 390, 430, 768]) { await p.setViewportSize({width: w, height: 700}); for (const h of SCREENS) {
    await go(h); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(o <= 0, w + 'px ' + (h || 'focus') + '：横にはみ出さない' + (o > 0 ? '（' + o + 'px）' : ''));
  } }
  await p.setViewportSize({width: 320, height: 553});
  for (const h of SCREENS) {
    await go(h); await p.waitForTimeout(500);
    const bad = await p.evaluate(() => [...[...document.querySelectorAll('input:not([type=checkbox]):not([type=file]),select,textarea')].filter(e => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16), ...[...document.querySelectorAll('button,.gear,.back,.tasks a,.day a,.chk')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.9)].map(e => e.id || e.className || e.textContent.slice(0, 12)));
    ok(!bad.length, (h || 'focus') + '：入力欄16px以上・ボタン44px以上' + (bad.length ? '：' + bad.join(',') : ''));
  }
  ok(!errs.length, 'エラーなし' + errs.join(' / '));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
