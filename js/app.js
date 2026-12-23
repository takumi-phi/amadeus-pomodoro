import * as store from './store.js';
import * as backup from './backup.js';
import * as T from './timer.js';
import * as signal from './signal.js';
import {uid, normalizeSettings} from './schema.js';
import {VERSION, SPLASH, BRANCH, LOG_DAYS, DEFAULTS, LIMITS} from './config.js';
import {lifeDay, jstDate, jstTime, addDays, mondayOf, dayLabel, md, fmtDur, fmtLeft, secOf, startOf, endOf, review, toCSV} from './time.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const status = (s, warn = false) => { $('status').textContent = s; $('status').className = 'status' + (warn ? ' warn' : ''); };
const options = (sel, list, value) => { sel.replaceChildren(...list.map(([v, t]) => new Option(t, v))); if (value != null) sel.value = value; };
const EST = Array.from({length: 12}, (_, i) => [String(i + 1), (i + 1) + '回']);
// 一覧にない活動（設定から外したもの）も、記録に付いていれば選べるように残す
const actOptions = (now = '') => [...new Set([...cfg.acts, now].filter(Boolean))].map(a => [a, a]);

let cfg = normalizeSettings(null), st = T.fresh(Date.now(), cfg);
const today = () => lifeDay(Date.now(), cfg.dayStart);

// Artifact では confirm() が使えないので、画面の中で確かめる
function ask(msg) {
  $('askMsg').textContent = msg;
  $('ask').returnValue = '';
  $('ask').showModal(); $('askNo').focus();
  return new Promise(r => $('ask').addEventListener('close', () => r($('ask').returnValue === 'yes'), {once: true}));
}
$('askYes').onclick = () => $('ask').close('yes');
$('askNo').onclick = () => $('ask').close('');

// ---- 画面切り替え ------------------------------------------------------
function show(name) {
  for (const s of document.querySelectorAll('.screen')) {
    const on = s.dataset.screen === name;
    if (on && s.hidden) { s.hidden = false; s.classList.remove('entering'); void s.offsetWidth; s.classList.add('entering'); scrollTo(0, 0); }
    else if (!on) s.hidden = true;
  }
}
const RENDER = {focus: renderFocus, menu: renderMenu, task: renderTask, session: renderSession, log: renderLog, review: renderReview, export: renderExport, config: renderConfig};
let screen = 'focus', routeSeq = 0;
// 起動直後（ハッシュなし）はタイマー。遷移が重なったら最後の遷移だけを表示する
async function route() {
  const seq = ++routeSeq;
  const hash = location.hash, i = hash.indexOf('/'), name = hash.slice(1, i < 0 ? undefined : i), arg = i < 0 ? '' : decodeURIComponent(hash.slice(i + 1));
  delete document.body.dataset.route;
  resetBranches();
  screen = Object.hasOwn(RENDER, name) ? name : 'focus';
  const found = await RENDER[screen](arg);
  if (seq !== routeSeq) return;
  if (found === false) { location.hash = screen === 'session' ? '#log' : '#'; return; }
  show(screen);
  if (screen === 'menu') $('branches').querySelector('.branch').focus({preventScroll: true});
  await renderAlert();
  if (seq === routeSeq) document.body.dataset.route = location.hash;   // 試験用：描画が終わった印
}

// ---- A-UI-02 Branch Resolve（Amadeus と同じ） ------------------------------
let resolving = false;
function resetBranches() {
  resolving = false;
  const b = $('branches'); b.classList.remove('resolving');
  for (const x of b.children) { x.classList.remove('chosen'); x.style.removeProperty('--dx'); x.style.removeProperty('--dy'); }
}
async function resolveBranch(btn) {
  if (resolving) return;                 // 連打・二重遷移を防ぐ
  resolving = true;
  const box = $('branches').getBoundingClientRect(), r = btn.getBoundingClientRect();
  if (!reduced.matches) {
    btn.style.setProperty('--dx', (box.left + box.width / 2 - (r.left + r.width / 2)) + 'px');
    btn.style.setProperty('--dy', (box.top + box.height / 2 - (r.top + r.height / 2)) + 'px');
  }
  btn.classList.add('chosen');
  $('branches').classList.add('resolving');
  await wait(reduced.matches ? 80 : BRANCH.fadeMs + 120);
  if (screen === 'menu') location.hash = '#' + btn.dataset.to;   // 待つ間に別の画面へ移っていたら何もしない
}
$('branches').addEventListener('click', e => { const b = e.target.closest('.branch'); if (b) resolveBranch(b); });
$('branches').addEventListener('keydown', e => {
  const list = [...$('branches').children], i = list.indexOf(document.activeElement);
  const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
  if (i < 0 || !step || resolving) return;
  e.preventDefault(); list[(i + step + list.length) % list.length].focus();
});
function renderMenu() { $('today').textContent = dayLabel(today()); }

// ---- タイマーの状態 -------------------------------------------------------
// 状態は meta の timer に置く。操作は1つずつ順に行い、毎回保存済みの状態から始める（別のタブの操作と食い違わない）
let chain = Promise.resolve();
const inOrder = fn => (chain = chain.then(fn, fn));
async function change(fn) {
  return inOrder(async () => {
    const now = Date.now();
    const r = T.settle(T.revive(await store.getMeta('timer'), now, cfg), now, cfg);
    let sessions = r.sessions;
    // 操作の直前に時間切れになっていたら、その操作はしない（中断のつもりで次の休憩を消さないように）
    let next = r.state;
    if (fn && !r.ended.length) { const x = await fn(next, now); if (x) { next = x.state || x; if (x.session) sessions = [...sessions, x.session]; } }
    if (sessions.length) {
      const have = new Set((await store.getAll('sessions')).map(s => s.id)), t = new Date(now).toISOString();
      const add = sessions.filter(s => !have.has(s.id)).map(s => ({...s, created: t, updated: t}));
      if (add.length) { await store.putMany('sessions', add); await backup.markChanged(); }
    }
    const dirty = JSON.stringify(next) !== JSON.stringify(await store.getMeta('timer'));
    st = next;
    if (dirty) await store.setMeta('timer', next);
    if (r.ended.length) finished(r.ended, now);
    signal.awake(cfg.awake && st.run === 'on');
    paint();
    if ((dirty || sessions.length) && screen === 'focus') await renderFocus();
    if (sessions.length && ['log', 'review'].includes(screen)) await RENDER[screen]();
  });
}
function finished(ended, now) {
  const last = ended[ended.length - 1];
  status(last.phase === 'focus' ? '集中が終わりました' : '休憩が終わりました');
  $('dial').classList.remove('flare'); void $('dial').offsetWidth; $('dial').classList.add('flare');
  if (now - last.at > T.GRACE) return;     // ずっと前に終わっていたものは鳴らさない
  if (cfg.sound) signal.chime(last.phase);
  if (cfg.notify) signal.notify(last.phase === 'focus' ? '集中が終わりました' : '休憩が終わりました', last.phase === 'focus' ? '休憩しましょう。' : '次の集中を始められます。');
}

const NAME = {focus: 'FOCUS', short: 'BREAK', long: 'LONG BREAK'};
// 残り時間だけを描く（1秒に1回）
function paint() {
  const ms = T.left(st, Date.now(), cfg), full = st.run === 'idle' ? T.durOf(st.phase, cfg) : st.dur, text = fmtLeft(ms);
  if ($('time').textContent !== text) $('time').textContent = text;
  $('time').classList.toggle('long', text.length > 5);
  $('ring').style.strokeDashoffset = String(Math.round(1000 * (1 - ms / full)));
  $('phase').textContent = st.run === 'pause' ? 'PAUSED' : NAME[st.phase];
  $('dial').classList.toggle('rest', st.phase !== 'focus');
  $('dial').classList.toggle('paused', st.run === 'pause');
  const title = st.run === 'idle' ? 'Amadeus Pomodoro' : text + ' ' + NAME[st.phase];
  if (document.title !== title) document.title = title;
}
function beat() { if (st.run === 'on' && Date.now() >= st.endAt) change(); else paint(); }

// ---- FOCUS ----------------------------------------------------------------
const countBy = sessions => { const n = {}; for (const s of sessions) if (s.complete && s.taskId) n[s.taskId] = (n[s.taskId] || 0) + 1; return n; };
async function renderFocus() {
  const [tasks, sessions] = await Promise.all([store.getAll('tasks'), store.getAll('sessions')]);
  paint();
  const rest = st.phase !== 'focus', idle = st.run === 'idle';
  $('onTask').textContent = rest ? '' : st.task?.name || '課題なし';
  $('go').textContent = idle ? 'START' : st.run === 'on' ? 'PAUSE' : 'RESUME';
  $('go').classList.toggle('primary', st.run !== 'on');
  $('plus').hidden = idle;
  $('stop').hidden = idle && !rest;
  $('stop').textContent = rest ? '休憩を飛ばす' : '中断';
  // 組の進み。最後の四角は長い休憩
  $('nodes').replaceChildren(...Array.from({length: cfg.every + 1}, (_, i) => {
    const li = el('li'), last = i === cfg.every;
    if (last) li.className = 'rest' + (st.phase === 'long' ? ' now' : '');
    else li.className = i < st.set ? 'done' : i === st.set && !rest ? 'now' : '';
    li.append(el('i')); return li;
  }));
  $('nodes').setAttribute('aria-label', 'この組で終えた集中 ' + Math.min(st.set, cfg.every) + ' / ' + cfg.every);
  const mine = sessions.filter(s => lifeDay(startOf(s), cfg.dayStart) === today());
  $('goal').textContent = '今日 ' + mine.filter(s => s.complete).length + ' / ' + cfg.goal + ' 回・' + fmtDur(mine.reduce((a, s) => a + secOf(s), 0));

  const n = countBy(sessions), t0 = today();
  // 済んだ課題は、その日のうちだけ下に残す
  const list = tasks.filter(t => !t.done || lifeDay(t.updated, cfg.dayStart) === t0).sort((a, b) => a.done - b.done || a.created.localeCompare(b.created));
  const focusKey = document.activeElement?.dataset?.f;
  $('tasks').replaceChildren(...list.map(t => {
    const li = el('li', null, (t.done ? 'done ' : '') + (st.task?.id === t.id ? 'sel' : '')); li.dataset.id = t.id;
    const c = el('button', null, 'chk1'); c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', String(t.done)); c.setAttribute('aria-label', '「' + t.name + '」を済みにする'); c.dataset.f = 'c' + t.id;
    const p = el('button', t.name, 'pick'); p.setAttribute('aria-pressed', String(st.task?.id === t.id)); p.disabled = t.done; p.dataset.f = 'p' + t.id;
    if (t.act) p.append(el('small', t.act));
    const num = el('span', (n[t.id] || 0) + ' / ' + t.est, 'n'); num.setAttribute('aria-label', '見積もり' + t.est + '回のうち' + (n[t.id] || 0) + '回');
    const a = el('a', '直す'); a.href = '#task/' + encodeURIComponent(t.id); a.setAttribute('aria-label', '「' + t.name + '」を直す');
    li.append(c, p, num, a); return li;
  }));
  if (!list.length) $('tasks').append(el('li', '課題を足して選ぶと、集中の記録に名前が付く。選ばずに始めてもよい。', 'none'));
  if (focusKey) $('tasks').querySelector('[data-f="' + CSS.escape(focusKey) + '"]')?.focus();   // 描き直しても操作位置を保つ
  const act = $('taskAct').value, est = $('taskEst').value;
  options($('taskAct'), actOptions(), cfg.acts.includes(act) ? act : cfg.acts[0]);
  options($('taskEst'), EST, est || '1');
}
const brief = t => ({id: t.id, name: t.name, act: t.act});
$('go').onclick = () => {
  signal.unlock();
  const was = st.run;     // 見えていたボタンの意味どおりに動かす
  change((s, now) => {
    if (s.run !== was) return null;
    if (s.run === 'on') return T.pause(s, now);
    return T.start(s.task ? s : {...s, task: {id: '', name: '', act: cfg.acts[0]}}, now, cfg);
  });
};
$('plus').onclick = () => change(s => T.extend(s, 5 * 60e3));
$('stop').onclick = () => {
  const phase = st.phase;
  change((s, now) => {
    if (s.phase !== phase) return null;
    const r = T.stop(s, now, cfg);
    status(phase !== 'focus' ? '休憩を終えました' : r.session ? '中断として記録しました' : '1分未満なので記録しません');
    return r;
  });
};
$('tasks').addEventListener('click', async e => {
  const id = e.target.closest('li')?.dataset.id;
  if (!id) return;
  if (e.target.closest('.pick')) change(async s => { const t = await store.get('tasks', id); return t && {...s, task: s.task?.id === id ? null : brief(t)}; });
  else if (e.target.closest('.chk1')) {
    const t = await store.get('tasks', id); if (!t) return;
    await store.put('tasks', {...t, done: !t.done}); await backup.markChanged();
    // 計測していないときに済みにしたら選択も外す（計測中は、いまの集中をその課題の記録として残す）
    await change(s => !t.done && s.task?.id === id && s.run === 'idle' ? {...s, task: null} : null);
    await renderFocus();
  }
});
$('add').onsubmit = async e => {
  e.preventDefault();
  const name = $('taskNew').value.trim();
  if (!name) { $('taskNew').focus(); return; }
  const t = {id: uid(), name, act: $('taskAct').value, est: +$('taskEst').value, done: false};
  $('taskNew').value = '';                  // 保存を待つ間の二度押しで2件にならないよう先に空にする
  await store.put('tasks', t); await backup.markChanged();
  $('taskEst').value = '1';
  await change(s => s.task?.id ? null : {...s, task: brief(t)});   // 何も選んでいなければ選ぶ
  await renderFocus(); await renderAlert();
};
// スペースキーで開始・一時停止
addEventListener('keydown', e => {
  if (e.key !== ' ' || e.repeat || screen !== 'focus' || $('ask').open || !$('splash').hidden || e.target.closest('input,textarea,select,button,a')) return;
  e.preventDefault(); $('go').click();
});

// ---- 課題を直す -----------------------------------------------------------
let task = null;
async function renderTask(id) {
  task = await store.get('tasks', id);
  if (!task) return false;
  $('tName').value = task.name; $('tErr').hidden = true;
  options($('tAct'), actOptions(task.act), task.act); options($('tEst'), EST, String(task.est));
}
$('tSave').onclick = async () => {
  const name = $('tName').value.trim();
  if (!name) { $('tErr').textContent = '課題の名前を入れてください。'; $('tErr').hidden = false; return; }
  const t = {...task, name, act: $('tAct').value, est: +$('tEst').value};
  await store.put('tasks', t); await backup.markChanged();
  await change(s => s.task?.id === t.id ? {...s, task: brief(t)} : null);
  status('課題を保存しました'); location.hash = '#';
};
$('tDel').onclick = async () => {
  const t = task;
  if (!await ask('課題「' + t.name + '」を削除しますか？\nこれまでの集中の記録は残ります。')) return;
  await store.remove('tasks', t.id); await backup.markChanged();
  await change(s => s.task?.id === t.id ? {...s, task: s.run === 'idle' ? null : {...s.task, id: ''}} : null);
  status('課題を削除しました'); location.hash = '#';
};

// ---- LOG ------------------------------------------------------------------
let logDays = LOG_DAYS;
async function renderLog() {
  const all = await store.getAll('sessions'), by = {}, from = addDays(today(), 1 - logDays);
  for (const s of all) (by[lifeDay(startOf(s), cfg.dayStart)] ||= []).push(s);
  const days = Object.keys(by).filter(d => d >= from).sort().reverse();
  $('days').replaceChildren(...days.map(d => {
    const list = by[d].sort((a, b) => startOf(b).localeCompare(startOf(a))), sec = el('section', null, 'day'), h = el('h3', dayLabel(d) + (d === today() ? ' 今日' : ''));
    h.append(el('span', list.filter(s => s.complete).length + '回・' + fmtDur(list.reduce((a, s) => a + secOf(s), 0))));
    sec.append(h);
    for (const s of list) {
      const a = el('a'); a.href = '#session/' + encodeURIComponent(s.id);
      const b = el('b', s.name || s.act || '課題なし'), box = el('span');
      box.append(b); const sub = [s.name && s.act, s.note].filter(Boolean).join('｜'); if (sub) box.append(el('small', sub));
      a.append(el('span', jstTime(Date.parse(startOf(s))) + '–' + jstTime(Date.parse(endOf(s))), 't'), box, el('span', (s.complete ? '' : '中断 ') + fmtDur(secOf(s)), s.complete ? '' : 'cut'));
      sec.append(a);
    }
    return sec;
  }));
  if (!days.length) $('days').append(el('p', 'この' + logDays + '日間の記録はありません。', 'muted'));
  $('more').hidden = !Object.keys(by).some(d => d < from);
}
$('more').onclick = () => { logDays += LOG_DAYS; renderLog(); };

let sess = null;
async function renderSession(id) {
  sess = await store.get('sessions', id);
  if (!sess) return false;
  $('sInfo').textContent = dayLabel(jstDate(Date.parse(startOf(sess)))) + ' ' + jstTime(Date.parse(startOf(sess))) + '–' + jstTime(Date.parse(endOf(sess))) + '・集中 ' + fmtDur(secOf(sess)) + (sess.complete ? '' : '・中断') + (sess.segs.length > 1 ? '・一時停止 ' + (sess.segs.length - 1) + '回' : '');
  $('sName').value = sess.name; $('sNote').value = sess.note;
  options($('sAct'), actOptions(sess.act), sess.act || cfg.acts[0]);
}
$('sSave').onclick = async () => {
  await store.put('sessions', {...sess, name: $('sName').value.trim(), act: $('sAct').value, note: $('sNote').value.trim()}); await backup.markChanged();
  status('記録を保存しました'); location.hash = '#log';
};
$('sDel').onclick = async () => {
  const s = sess;
  if (!await ask('この集中の記録を削除しますか？')) return;
  await store.remove('sessions', s.id); await backup.markChanged();
  status('記録を削除しました'); location.hash = '#log';
};

// ---- REVIEW：週の集計 --------------------------------------------------------
let week = '';
const bar = (name, sec, max, value) => {
  const li = el('li'), b = el('span', null, 'b'); b.style.setProperty('--w', (max ? sec / max * 100 : 0) + '%');
  const box = el('span'); box.append(b); li.append(el('span', name), box, el('span', value, 'v')); return li;
};
async function renderReview() {
  week ||= mondayOf(today());
  const r = review(await store.getAll('sessions'), week, cfg.dayStart), end = addDays(week, 6), t = today();
  $('wkLabel').textContent = week.slice(0, 4) + '年 ' + md(week) + '〜' + md(end);
  $('wkNext').disabled = end >= t;
  $('wkBig').textContent = fmtDur(r.sec);
  $('wkInfo').textContent = '集中 ' + r.count + '回・中断 ' + r.cut + '回';
  const max = Math.max(...r.days.map(d => d.sec));
  $('wkDays').replaceChildren(...r.days.map(d => bar(dayLabel(d.day), d.sec, max, d.day > t ? '' : d.sec ? d.count + '回・' + fmtDur(d.sec) : '記録なし')));
  $('wkActs').replaceChildren(...r.acts.map(a => bar(a.name, a.sec, r.acts[0].sec, fmtDur(a.sec))));
  if (!r.acts.length) $('wkActs').append(el('li', 'なし', 'muted'));
}
$('wkPrev').onclick = () => { week = addDays(week, -7); renderReview(); };
$('wkNext').onclick = () => { week = addDays(week, 7); renderReview(); };
const saveCSV = async (from, to, name) => { const ok = await backup.download(toCSV(await store.getAll('sessions'), cfg.acts[0], from, to), name, 'text/csv;charset=utf-8'); status(ok ? 'CSVを書き出しました' : 'CSVを保存できませんでした', !ok); };
$('wkCSV').onclick = () => saveCSV(week, addDays(week, 6), 'pomodoro-' + week + '.csv');
$('csvAll').onclick = () => saveCSV('', '', 'pomodoro-all-' + backup.stamp() + '.csv');

// ---- EXPORT ----------------------------------------------------------------
async function renderExport() {
  const s = await backup.backupState();
  $('backupState').textContent = s.last ? '最終バックアップ：' + new Date(s.last).toLocaleString('ja-JP') + (s.dirty ? '（その後に変更あり）' : '') : 'まだバックアップしていません。';
}
$('json').onclick = async () => { const ok = await backup.exportJSON(); status(ok ? 'バックアップを書き出しました' : 'バックアップを保存できませんでした', !ok); await renderExport(); await renderAlert(); };
let plan = null;
const endRestore = () => { plan = null; $('restorePlan').hidden = true; $('restoreFile').value = ''; };
$('restoreFile').onchange = async () => {
  const f = $('restoreFile').files[0];
  if (!f) return;
  try {
    plan = await backup.planImport(await f.text());
    const sum = k => Object.values(plan.stores).reduce((a, p) => a + p[k], 0);
    $('restoreMsg').textContent = '追加 ' + sum('added') + '件・更新 ' + sum('updated') + '件・削除 ' + sum('removed') + '件' + (plan.bad ? '・読めない記録 ' + plan.bad + '件' : '') + '。この端末の新しい記録は残る。';
    $('restorePlan').hidden = false;
  } catch (e) { endRestore(); status('読み込めません：' + e.message, true); }
};
$('restoreGo').onclick = async () => { if (!plan) return; const p = plan; endRestore(); await backup.applyImport(p); status('復元しました'); await renderExport(); await renderAlert(); };
$('restoreCancel').onclick = endRestore;

// ---- 設定 ---------------------------------------------------------------
const NUMS = [['focus', '集中（分）'], ['short', '休憩（分）'], ['long', '長い休憩（分）'], ['every', '長い休憩までの集中'], ['goal', '1日の目標（回）'], ['dayStart', '1日の始まり（時）']];
for (const [k, name] of NUMS) {
  const box = el('div'), l = el('label', name), i = el('input');
  i.id = 'n-' + k; l.htmlFor = i.id; i.type = 'number'; i.inputMode = 'numeric'; [i.min, i.max] = LIMITS[k]; i.dataset.k = k;
  box.append(l, i); $('nums').append(box);
}
async function saveCfg(patch) {
  cfg = normalizeSettings({...cfg, ...patch});
  await store.setMeta('settings', cfg);
  await change();                         // 待機中の残り時間に反映する。計測中の1回は始めたときの長さのまま
  await renderConfig(); status('設定を保存しました');
}
async function renderConfig() {
  for (const i of document.querySelectorAll('[data-k]')) if (i.type === 'checkbox') i.checked = cfg[i.dataset.k]; else i.value = cfg[i.dataset.k];
  $('acts').value = cfg.acts.join('\n');
  const n = signal.notifyState();
  document.querySelector('[data-k=notify]').disabled = n === 'none';
  $('notifyInfo').textContent = n === 'none' ? 'このブラウザでは通知を使えない。' : n === 'denied' ? '通知はブラウザの設定で止められている。' : '';
  $('setStorage').textContent = store.storageOK ? 'この端末のブラウザ内（IndexedDB）' : '使えません（一時保存のみ）';
  $('setPersist').textContent = await navigator.storage?.persisted?.().catch(() => false) ? '許可済み（自動削除されにくい）' : '未許可（ホーム画面に追加すると通りやすい）';
  $('setVer').textContent = VERSION;
}
document.querySelector('[data-screen=config]').addEventListener('change', async e => {
  const i = e.target, k = i.dataset.k;
  if (i.id === 'acts') return saveCfg({acts: i.value.split('\n')});
  if (!k) return;
  if (i.type === 'checkbox') {
    if (k === 'notify' && i.checked && await signal.askNotify() !== 'granted') { await renderConfig(); status('通知が許可されていません', true); return; }
    return saveCfg({[k]: i.checked});
  }
  const [lo, hi] = LIMITS[k], v = i.value.trim() === '' ? NaN : Math.round(+i.value);
  if (!(v >= lo && v <= hi)) { i.value = cfg[k]; status(lo + '〜' + hi + 'の数を入れてください', true); return; }
  saveCfg({[k]: v});
});
$('test').onclick = () => { signal.unlock(); signal.chime('focus'); };

// ---- 警告 ---------------------------------------------------------------
async function renderAlert() {
  const msgs = [];
  if (!store.storageOK) msgs.push('端末内に保存できません。ページを閉じる前に「EXPORT」からJSONバックアップを出力してください。');
  else {
    const s = await backup.backupState(), first = (await store.getAll('sessions')).length;
    // 使い始めの1回目から急かさない。記録が10件たまったら最初のバックアップを促す
    if (s.warn && (s.last || first >= 10)) msgs.push(s.last ? s.days + '日以上バックアップしていません。「EXPORT」からJSONバックアップを出力してください。' : 'まだJSONバックアップがありません。ブラウザのデータが消えると復元できません。');
  }
  $('alert').textContent = msgs.join(' ');
  $('alert').hidden = !msgs.length;
}

// 別のタブで変わったら読み直す
store.onChange(async m => {
  if (m.meta === 'settings') cfg = normalizeSettings(await store.getMeta('settings'));
  if (m.meta === 'timer') await inOrder(async () => { st = T.revive(await store.getMeta('timer'), Date.now(), cfg); signal.awake(cfg.awake && st.run === 'on'); paint(); });
  if ((m.store || m.meta === 'timer' || m.meta === 'settings') && ['focus', 'log', 'review'].includes(screen)) await RENDER[screen]();
});

// ---- A-UI-01 起動演出（?splash=1 で必ず表示） ------------------------------
const SPLASH_SEEN = 'amadeus-pomodoro.splashShown';
async function splash() {
  const force = new URLSearchParams(location.search).has('splash');
  let seen = false; try { seen = sessionStorage.getItem(SPLASH_SEEN) === '1'; } catch {}
  if (!force && (!SPLASH.enabled || (SPLASH.oncePerLaunch && seen))) return;
  try { sessionStorage.setItem(SPLASH_SEEN, '1'); } catch {}
  const s = $('splash'); s.hidden = false;
  let skip;
  const skipped = new Promise(r => { skip = r; });
  s.addEventListener('pointerdown', skip, {once: true});
  addEventListener('keydown', skip, {once: true});
  await Promise.race([wait(reduced.matches ? 400 : SPLASH.ms), skipped]);
  removeEventListener('keydown', skip);
  s.classList.add('out'); await wait(reduced.matches ? 0 : 350); s.hidden = true;
}

// ---- 起動 ---------------------------------------------------------------
document.documentElement.style.setProperty('--fade', BRANCH.fadeMs + 'ms');
document.documentElement.style.setProperty('--enter', BRANCH.enterMs + 'ms');
document.documentElement.style.setProperty('--scale', BRANCH.scale);
addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => { if (!document.hidden) change().then(() => { if (screen === 'focus') renderFocus(); }); });

await store.open();
cfg = normalizeSettings(await store.getMeta('settings') ?? DEFAULTS);
if (!store.storageOK) status('端末内保存を確認できません。一時保存のみです', true);
await change();
setInterval(beat, 250);
try { new Worker(new URL('./ticker.js', import.meta.url)).onmessage = beat; } catch {}   // 裏のタブでも遅れずに知らせる
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});
await Promise.all([splash(), route()]);
