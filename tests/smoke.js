// 画面の試験: node tests/smoke.js （要 Playwright + Chromium）。時計は偽の時刻で進める
const fs = require('fs');
const {serve, launch, ok, finish, watch, noSplash} = require('./helpers.js');
(async () => {
  const {server, url} = await serve(), origin = url.replace(/\/$/, ''), b = await launch(), errs = [];
  const ctx = await b.newContext({viewport: {width: 1024, height: 768}, acceptDownloads: true, timezoneId: 'Asia/Tokyo'}); await noSplash(ctx);
  await ctx.clock.install({time: new Date('2026-12-01T10:00:00+09:00')});
  const p = await ctx.newPage(); watch(p, origin, errs);
  const at = (h, q = p) => q.waitForFunction(h => document.body.dataset.route === h, h);
  const go = async (h, q = p) => { await q.evaluate(h => { location.hash = h; }, h); await at(h, q); };
  const text = (s, q = p) => q.textContent(s);
  const until = (s, v, q = p) => q.waitForFunction(([s, v]) => document.querySelector(s).textContent.includes(v), [s, v]).then(() => true, () => false);
  const all = s => p.evaluate(async s => (await import('./js/store.js')).getAll(s), s);
  await p.goto(url); await at('');
  ok(await p.locator('#time.tubes i').count() === 5, '残り時間がニキシー管で出る');
  ok(await text('#time') === '25:00' && await text('#go') === 'START', '起動するとすぐタイマーの画面');

  await p.fill('#taskNew', '序論を書く'); await p.selectOption('#taskEst', '2'); await p.press('#taskNew', 'Enter');
  ok(await until('#onTask', '序論を書く'), '足した課題がそのまま選ばれる');
  await p.click('#go'); await until('#go', 'PAUSE');
  await p.clock.runFor(60e3);
  ok(await until('#time', '24:0') && (await p.title()).includes('FOCUS'), '残り時間が進み、タブの題名にも出る');
  await p.reload(); await at('');
  ok(/^2[34]:/.test(await text('#time')) && await text('#go') === 'PAUSE', '再読込しても続く');
  await p.click('#go'); await until('#phase', 'PAUSED');
  const held = await text('#time'); await p.clock.runFor(120e3);
  ok(await text('#time') === held, '一時停止の間は減らない');
  await p.click('#go'); await until('#go', 'PAUSE');
  await p.clock.runFor(25 * 60e3);
  ok(await until('#phase', 'BREAK'), '集中が終わると休憩に移る');
  ok(await until('#tasks .n', '1 / 2') && (await text('#goal')).includes('今日 1 / 8 回・25分'), '課題と今日の回数に数える');
  let ss = await all('sessions');
  ok(ss.length === 1 && ss[0].complete && ss[0].segs.length === 2 && ss[0].act === '研究', '記録は1件、一時停止で区間が分かれる');
  await p.click('#stop'); ok(await until('#phase', 'FOCUS'), '休憩を飛ばせる');

  // 2つのタブで同時に終わっても1件
  const p2 = await ctx.newPage(); watch(p2, origin, errs); await p2.goto(url); await at('', p2);
  await p.click('#go'); ok(await until('#go', 'PAUSE', p2), '別のタブにも開始が伝わる');
  await p.clock.runFor(25 * 60e3); await until('#phase', 'BREAK'); await until('#phase', 'BREAK', p2);
  ok((await all('sessions')).length === 2, '2つのタブで開いていても記録は1回に1件');
  await p2.close(); await p.click('#stop'); await until('#phase', 'FOCUS');

  // 中断・スペースキー
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Space'); await until('#go', 'PAUSE');
  await p.clock.runFor(5 * 60e3); await p.click('#stop'); await until('#status', '中断');
  ss = await all('sessions');
  ok(ss.length === 3 && ss.filter(s => !s.complete).length === 1, 'スペースキーで開始、中断は別に記録される');

  // メニュー・LOG・記録を直す
  await go('#menu'); await p.locator('.branch[data-to=log]').click(); await p.clock.runFor(1000); await at('#log');
  ok(await p.locator('.day a').count() === 3, 'メニューから LOG へ移り、3件並ぶ');
  await p.locator('.day a').first().click(); await p.waitForSelector('[data-screen=session]:not([hidden])');
  await p.fill('#sNote', '<b>電話</b>'); await p.click('#sSave'); await at('#log');
  ok((await text('#days')).includes('<b>電話</b>'), 'メモを書ける。記号はそのまま文字として出る');
  await go('#review');
  ok(await text('#wkBig') === '55分' && (await text('#wkInfo')) === '集中 2回・中断 1回', 'REVIEW の週の合計');

  // 設定
  await go('#config'); await p.fill('#n-focus', '50'); await p.press('#n-focus', 'Tab'); await until('#status', '設定を保存');
  await go(''); await p.waitForSelector('[data-screen=focus]:not([hidden])');
  ok(await until('#time', '50:00'), '集中の長さを変えられる');
  await go('#config'); await p.fill('#n-focus', '999'); await p.press('#n-focus', 'Tab');
  ok(await p.inputValue('#n-focus') === '50', '範囲外の値は受け付けない');
  await p.click('#test');

  // 書き出し→別の環境で復元
  await go('#export');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#json')]); const file = await d.path();
  ok(JSON.parse(fs.readFileSync(file, 'utf8').slice(1)).data.sessions.length === 3, 'JSONバックアップに全件入る');
  const [d2] = await Promise.all([p.waitForEvent('download'), p.click('#csvAll')]);
  ok(!fs.readFileSync(await d2.path(), 'utf8').includes('序論'), 'CSVに課題名が入らない');
  const c2 = await b.newContext(); await noSplash(c2); const r = await c2.newPage(); watch(r, origin, errs);
  await r.goto(url + '#export'); await at('#export', r);
  await r.setInputFiles('#restoreFile', {name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(file)});
  await until('#restoreMsg', '追加 4件', r); await r.click('#restoreGo'); await until('#status', '復元しました', r);
  ok(await r.evaluate(async () => (await (await import('./js/store.js')).getAll('sessions')).length) === 3, '別の環境で復元できる');

  // 削除は画面内で確かめる
  await go('#log'); await p.locator('.day a').first().click(); await p.waitForSelector('[data-screen=session]:not([hidden])');
  await p.click('#sDel'); await p.click('#askNo'); ok((await all('sessions')).length === 3, 'やめると消えない');
  await p.click('#sDel'); await p.click('#askYes'); await at('#log'); ok((await all('sessions')).length === 2, '確かめてから消える');
  await go('#nothing'); ok(await p.locator('[data-screen=focus]').isVisible(), '知らない画面名ではタイマーに戻る');

  // 起動演出・オフライン・写しの一覧
  const c3 = await b.newContext(), s = await c3.newPage(); watch(s, origin, errs); await s.goto(url);
  ok(await s.waitForSelector('#splash:not([hidden])', {timeout: 3000}).then(() => true, () => false), '起動演出が出る'); await s.click('#splash'); await s.waitForSelector('#splash', {state: 'hidden'}); ok(true, 'タップで飛ばせる');
  await s.evaluate(() => navigator.serviceWorker.ready); await s.waitForTimeout(300);
  await c3.setOffline(true); await s.reload(); await at('', s); ok(await text('#time', s) === '25:00', '電波がなくても開く'); await c3.setOffline(false);
  const sw = fs.readFileSync(__dirname + '/../sw.js', 'utf8');
  ok(fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).every(f => sw.includes("'js/" + f + "'")), 'sw.js の一覧に全てのJSがある');
  ok(errs.length === 0, 'エラー・CSP違反・外部通信なし' + (errs.length ? '：' + errs.join(' / ') : ''));
  await b.close(); server.close(); finish();
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
