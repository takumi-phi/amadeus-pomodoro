// タイマーの状態遷移と集計の単体試験（ブラウザ不要）: node tests/timer.js
const {ok, finish} = require('./helpers.js');
(async () => {
  const T = await import('../js/timer.js'), L = await import('../js/time.js'), S = await import('../js/schema.js');
  const M = 60e3, t0 = Date.parse('2026-12-01T10:00:00+09:00');
  const cfg = S.normalizeSettings({}), manual = {...cfg, autoBreak: false}, loop = {...cfg, autoFocus: true};
  const task = {id: 'a', name: '論文', act: '研究'};
  let s = T.start(T.fresh(t0, cfg, task), t0, cfg);
  ok(T.left(s, t0, cfg) === 25 * M && T.left(s, t0 + 10 * M, cfg) === 15 * M, '残りは終了時刻から求める');
  ok(T.settle(s, t0 + 25 * M - 1, cfg).sessions.length === 0, '終わる前は何も起きない');
  let r = T.settle(s, t0 + 25 * M, cfg);
  ok(r.sessions.length === 1 && r.sessions[0].complete && L.secOf(r.sessions[0]) === 1500 && r.sessions[0].name === '論文', '25分で集中が1件記録される');
  ok(r.state.phase === 'short' && r.state.run === 'on' && r.state.set === 1 && T.left(r.state, t0 + 25 * M, cfg) === 5 * M, '続けて休憩が始まる');
  ok(T.settle(s, t0 + 25 * M, manual).state.run === 'idle', '自動開始を切ると休憩は待機する');
  r = T.settle(s, t0 + 27 * M, cfg);
  ok(T.left(r.state, t0 + 27 * M, cfg) === 3 * M, '2分遅れて気づいても、休憩は集中の終わりから数える');
  r = T.settle(s, t0 + 180 * M, loop);
  ok(r.sessions.length === 1 && r.state.phase === 'focus' && r.state.run === 'idle' && L.secOf(r.sessions[0]) === 1500, '3時間眠っても、していない集中を記録しない');
  // 一時停止と延長
  let p = T.pause(s, t0 + 10 * M);
  ok(T.left(p, t0 + 60 * M, cfg) === 15 * M, '一時停止の間は減らない');
  p = T.start(p, t0 + 20 * M, cfg);
  r = T.settle(p, t0 + 35 * M, cfg);
  ok(r.sessions[0]?.segs.length === 2 && L.secOf(r.sessions[0]) === 1500, '一時停止を除いて記録する');
  ok(T.settle(T.extend(s, 5 * M), t0 + 25 * M, cfg).sessions.length === 0 && T.left(T.extend(T.pause(s, t0 + 10 * M), 5 * M), 0, cfg) === 20 * M, '+5分は計測中も一時停止中も効く');
  // 中断
  let x = T.stop(s, t0 + 7 * M, cfg);
  ok(x.session && !x.session.complete && L.secOf(x.session) === 420 && x.state.set === 0 && x.state.run === 'idle', '中断は記録に残すが組は進まない');
  ok(T.stop(s, t0 + 59e3, cfg).session === null, '1分未満の中断は残さない');
  // 4回で長い休憩、そのあと組が0に戻る
  let q = T.fresh(t0, cfg), t = t0; const kinds = [];
  for (let i = 0; i < 4; i++) { q = T.start(q, t, cfg); t += 25 * M; q = T.settle(q, t, cfg).state; kinds.push(q.phase); t = q.endAt; q = T.settle(q, t, cfg).state; }
  ok(kinds.join() === 'short,short,short,long' && q.phase === 'focus' && q.set === 0, '4回目のあとは長い休憩、終わると組は0に戻る');
  const lb = {...T.idle('long', 4, null, '2026-12-01')};
  ok(T.stop(lb, t0, cfg).state.set === 0, '長い休憩を飛ばしても組は0に戻る');
  ok(T.settle({...T.idle('short', 2, null, '2026-11-30')}, t0, cfg).state.set === 0, '日が変わると組を数え直す');
  ok(T.settle(s, t0 + 25 * M, cfg).sessions[0].id === T.settle(s, t0 + 26 * M, cfg).sessions[0].id, '同じ集中のIDはどのタブでも同じ');
  ok(T.left(s, t0 - 60 * M, cfg) === 25 * M, '時計が戻っても残りは元の長さを超えない');
  ok(T.revive({phase: 'focus', run: 'on', set: 0, segs: []}, t0, cfg).run === 'idle' && T.revive(null, t0, cfg).phase === 'focus', '壊れた状態は作り直す');
  // 表示・設定
  ok(L.fmtLeft(25 * M) === '25:00' && L.fmtLeft(59001) === '01:00' && L.fmtLeft(0) === '00:00' && L.fmtLeft(90 * M) === '90:00', '残り時間の表示');
  const c = S.normalizeSettings({focus: 0, short: '5', goal: 6, acts: [' 研究 ', '', '研究']});
  ok(c.focus === 25 && c.short === 5 && c.goal === 6 && c.acts.join() === '研究', '範囲外の設定は既定に戻す');
  // CSV と週の集計
  const iso = d => new Date(d + '+09:00').toISOString();
  const se = {id: 'z', act: '研究', name: '秘密の課題', note: '', complete: true, segs: [[iso('2026-12-06T23:50:00'), iso('2026-12-07T00:15:00.400')]]};
  const csv = L.toCSV([se], '研究');
  ok(csv === '活動,開始日時(JST),終了日時(JST),秒数\r\n研究,2026-12-06 23:50:00,2026-12-07 00:00:00,600\r\n研究,2026-12-07 00:00:00,2026-12-07 00:15:00,900\r\n', 'CSVは0時で分け、課題名を含まない');
  ok(L.toCSV([{...se, act: '=1+1'}], '').includes("'=1+1"), 'CSVを表計算で開いても数式にならない');
  const w = L.review([se, {...se, complete: false, act: ''}], '2026-11-30', 4);
  ok(w.days[6].count === 1 && w.days[6].cut === 1 && w.count === 1 && w.acts.length === 2, '日曜深夜の記録は日曜（生活日）の週に入る');
  finish();
})();
