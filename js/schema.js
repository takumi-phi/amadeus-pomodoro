// データの形。JSONバックアップの schema 版番号もここで管理する。
// 記録はリポジトリに入れない（端末のIndexedDBとJSONバックアップだけに置く）。
import {isDate} from './merge.js';
import {DEFAULTS, LIMITS} from './config.js';

export const APP = 'amadeus-pomodoro';
export const SCHEMA = 1;            // JSONバックアップの形式版。形を変えたら上げ、migrate() に変換を足す
export const DB_NAME = 'amadeus-pomodoro';
export const DB_VERSION = 1;        // IndexedDBの版。ストアを増やしたら上げる
export const STORES = ['tasks', 'sessions']; // バックアップ・統合の対象
export const BACKUP_WARN_DAYS = 7;  // 最終書き出しからこの日数を超えたら警告

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

const str = v => typeof v === 'string' ? v : '';
const base = x => {
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id) throw Error('IDがない');
  return {id: x.id, created: isDate(x.created) ? x.created : '', updated: isDate(x.updated) ? x.updated : ''};
};

// 課題：est は見積もりのポモドーロ数。済んだ数は sessions から数える（二重に持たない）
function normalizeTask(x) {
  const t = base(x);
  t.name = str(x.name).trim();
  if (!t.name) throw Error('課題名がない');
  t.act = str(x.act).trim();
  t.est = Number.isInteger(x.est) && x.est >= 1 && x.est <= 12 ? x.est : 1;
  t.done = x.done === true;
  return t;
}

// 集中の記録：segs は実際に集中していた区間 [[開始, 終了], ...]（一時停止の間は入らない）。
// complete が false なら途中で中断したもの。name・act は計測したときの名前（課題を直しても過去は変わらない）
function normalizeSession(x) {
  const s = base(x);
  s.taskId = str(x.taskId); s.name = str(x.name); s.act = str(x.act).trim(); s.note = str(x.note);
  s.planned = Number.isFinite(x.planned) && x.planned > 0 ? x.planned : 0;
  s.complete = x.complete === true;
  const ok = g => Array.isArray(g) && isDate(g[0]) && isDate(g[1]) && Date.parse(g[1]) >= Date.parse(g[0]);
  if (!Array.isArray(x.segs) || !x.segs.length || !x.segs.every(ok)) throw Error('区間の形が不正');
  s.segs = x.segs.map(g => [g[0], g[1]]);
  return s;
}
export const NORMALIZE = {tasks: normalizeTask, sessions: normalizeSession};

// 設定：範囲の外や壊れた値は既定に戻す
export function normalizeSettings(x) {
  const c = {...DEFAULTS}, v = x && typeof x === 'object' ? x : {};
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) if (Number.isInteger(v[k]) && v[k] >= lo && v[k] <= hi) c[k] = v[k];
  for (const k of ['autoBreak', 'autoFocus', 'sound', 'awake', 'notify']) if (typeof v[k] === 'boolean') c[k] = v[k];
  const acts = Array.isArray(v.acts) ? [...new Set(v.acts.map(a => str(a).trim()).filter(Boolean))].slice(0, 20) : [];
  c.acts = acts.length ? acts : [...DEFAULTS.acts];
  return c;
}

// 古い schema のバックアップを現在の形へ変換する
export function migrate(data) {
  if (data.schema === SCHEMA) return data;
  throw Error('対応していない形式版です（schema ' + data.schema + '）');
}
