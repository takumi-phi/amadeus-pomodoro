// ポモドーロの状態遷移（純粋関数。DOMにもIndexedDBにも依存しない）
// 残り時間は1秒ずつ引かず、終了時刻 endAt と今の時刻の差で毎回求める。端末が眠っても再読込しても狂わない。
// 状態：{phase: 'focus'|'short'|'long', run: 'idle'|'on'|'pause', set, dur, endAt, remain, segs: [[開始ms, 終了ms|null]], task, day}
//   set＝この組で終えた集中の数。長い休憩が終わると0に戻る
import {lifeDay} from './time.js';

export const GRACE = 60e3;       // 集中の自動開始を許す遅れ。これより後に気づいたとき（離席・スリープ）は始めない
export const MIN_KEEP = 60e3;    // 中断した集中を記録に残す最短の長さ
const MIN = 60e3;

export const durOf = (phase, cfg) => cfg[phase] * MIN;
export const idle = (phase, set, task, day) => ({phase, run: 'idle', set, dur: 0, endAt: 0, remain: 0, segs: [], task: task || null, day});
export const fresh = (now, cfg, task) => idle('focus', 0, task, lifeDay(now, cfg.dayStart));
export const worked = segs => segs.reduce((a, [s, e]) => a + Math.max(0, e - s), 0);

export function left(st, now, cfg) {
  if (st.run === 'idle') return durOf(st.phase, cfg);
  return st.run === 'pause' ? st.remain : Math.min(st.dur, Math.max(0, st.endAt - now));
}
export function start(st, now, cfg) {
  if (st.run === 'on') return st;
  if (st.run === 'pause') return {...st, run: 'on', endAt: now + st.remain, segs: [...st.segs, [now, null]]};
  const dur = durOf(st.phase, cfg);
  return {...st, run: 'on', dur, endAt: now + dur, segs: [[now, null]], day: lifeDay(now, cfg.dayStart)};
}
const close = (segs, at) => segs.map(([s, e]) => [s, e ?? Math.max(s, at)]);
export function pause(st, now) {
  if (st.run !== 'on') return st;
  return {...st, run: 'pause', remain: Math.max(0, st.endAt - now), segs: close(st.segs, now)};
}
export function extend(st, ms) {
  if (st.run === 'idle') return st;
  return {...st, dur: st.dur + ms, endAt: st.endAt + ms, remain: st.remain + ms};
}

// 集中の記録を作る。IDは開始時刻から決めるので、2つのタブが同時に終わりに気づいても1件になる
function session(st, segs, complete) {
  const iso = t => new Date(t).toISOString();
  return {id: 'focus:' + iso(segs[0][0]), taskId: st.task?.id || '', name: st.task?.name || '', act: st.task?.act || '', note: '',
    planned: Math.round(st.dur / 1000), complete, segs: segs.filter(([s, e]) => e > s).map(([s, e]) => [iso(s), iso(e)])};
}
// いまの段階が終わったあとの待機状態
function next(st, cfg) {
  if (st.phase === 'focus') { const set = st.set + 1; return idle(set >= cfg.every ? 'long' : 'short', set, st.task, st.day); }
  return idle('focus', st.phase === 'long' ? 0 : st.set, st.task, st.day);
}

// 途中でやめる。集中なら1分以上のものだけ「中断」として残し、組の数は進めない。休憩なら次の集中へ
export function stop(st, now, cfg) {
  if (st.phase !== 'focus') return {state: next(st, cfg), session: null};
  const segs = close(st.segs, Math.min(now, st.run === 'on' ? st.endAt : now));
  return {state: idle('focus', st.set, st.task, st.day), session: worked(segs) >= MIN_KEEP ? session(st, segs, false) : null};
}

// 終了時刻を過ぎていれば先へ進める。長く眠っていた場合は、過ぎた分をまとめて処理する
export function settle(st, now, cfg) {
  const sessions = [], ended = [];
  while (st.run === 'on' && now >= st.endAt) {
    const at = st.endAt, was = st;
    if (was.phase === 'focus') sessions.push(session(was, close(was.segs, at), true));
    ended.push({phase: was.phase, at});
    st = next(was, cfg);
    if (was.phase === 'focus' ? cfg.autoBreak : cfg.autoFocus && now - at < GRACE) st = start(st, at, cfg);
  }
  // 日をまたいだら組を数え直す
  if (st.run === 'idle' && st.day !== lifeDay(now, cfg.dayStart)) st = fresh(now, cfg, st.task);
  return {state: st, sessions, ended};
}

// 保存してあった状態を読む。壊れていれば新しい状態にする
export function revive(x, now, cfg) {
  const num = Number.isFinite;
  const ok = x && ['focus', 'short', 'long'].includes(x.phase) && ['idle', 'on', 'pause'].includes(x.run) && Number.isInteger(x.set) && x.set >= 0
    && Array.isArray(x.segs) && (x.run === 'idle' || (x.segs.length && x.segs.every(g => Array.isArray(g) && num(g[0]) && (g[1] === null || num(g[1]))) && num(x.dur) && x.dur > 0 && num(x.endAt) && num(x.remain)));
  return ok ? x : fresh(now, cfg);
}
