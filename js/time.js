// 日付と集計（純粋関数）。日付の計算は日本時間（UTC+9、夏時間なし）で行う。Life Log の life.js と同じ規則
export const JST = 9 * 3600e3;
const H = 3600e3;
export const jstDate = ms => new Date(ms + JST).toISOString().slice(0, 10);
export const jstTime = ms => new Date(ms + JST).toISOString().slice(11, 16);
export const jstDateTime = ms => { const s = new Date(ms + JST).toISOString(); return s.slice(0, 10) + ' ' + s.slice(11, 19); };
export const jstMidnight = day => Date.parse(day + 'T00:00:00Z') - JST;
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const weekday = day => '日月火水木金土'[new Date(day + 'T00:00:00Z').getUTCDay()];
export const mondayOf = day => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7)); // 週は月曜始まり
export const md = day => +day.slice(5, 7) + '/' + +day.slice(8, 10);
export const dayLabel = day => md(day) + '（' + weekday(day) + '）';
// 生活日：区切り時刻 h（時）より前は前日に入れる
export const lifeDay = (v, h = 4) => jstDate((typeof v === 'number' ? v : Date.parse(v)) - h * H);

export const fmtDur = sec => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? h + '時間' + (m ? m + '分' : '') : m + '分'; };
const p2 = n => String(n).padStart(2, '0');
// 残り時間。端数の秒は切り上げる（25:00 から始まり、0:00 で終わる）
export const fmtLeft = ms => { const s = Math.ceil(ms / 1000); return p2(Math.floor(s / 60)) + ':' + p2(s % 60); };

// 1件の記録で集中していた秒数（一時停止を除く）
export const secOf = s => Math.round(s.segs.reduce((a, [b, e]) => a + Date.parse(e) - Date.parse(b), 0) / 1000);
export const startOf = s => s.segs[0][0];
export const endOf = s => s.segs[s.segs.length - 1][1];

// 週の集計（生活日。記録は始めた日に入れる）
export function review(sessions, from, h) {
  const days = Array.from({length: 7}, (_, i) => ({day: addDays(from, i), sec: 0, count: 0, cut: 0}));
  const by = new Map(days.map(d => [d.day, d])), acts = {};
  for (const s of sessions) {
    const d = by.get(lifeDay(startOf(s), h));
    if (!d) continue;
    const sec = secOf(s), a = s.act || '（活動なし）';
    d.sec += sec; s.complete ? d.count++ : d.cut++;
    acts[a] = (acts[a] || 0) + sec;
  }
  const sum = k => days.reduce((a, d) => a + d[k], 0);
  return {days, sec: sum('sec'), count: sum('count'), cut: sum('cut'),
    acts: Object.entries(acts).map(([name, sec]) => ({name, sec})).sort((a, b) => b.sec - a.sec || a.name.localeCompare(b.name))};
}

// CSV（Life Log・Tempo と同じ列）：活動、開始日時(JST)、終了日時(JST)、秒数。日本時間0時で分ける。
// 一時停止で分かれた区間は別の行にする。Life Log の DIGEST にそのまま取り込める
const cell = v => { if (/^[=+\-@\t]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export function toCSV(sessions, fallback, from = '', to = '') {
  const rows = [];
  for (const x of sessions) for (const [b, e] of x.segs) {
    // Life Log は秒までしか読まないので秒にそろえる（続く区間が重ならない）
    let s = Math.floor(Date.parse(b) / 1000) * 1000; const end = Math.floor(Date.parse(e) / 1000) * 1000;
    while (s < end) {
      const day = jstDate(s), stop = Math.min(end, jstMidnight(addDays(day, 1)));
      if ((!from || day >= from) && (!to || day <= to)) rows.push([s, x.act || fallback, stop]);
      s = stop;
    }
  }
  rows.sort((a, b) => a[0] - b[0]);
  return ['活動,開始日時(JST),終了日時(JST),秒数', ...rows.map(r => [cell(r[1]), jstDateTime(r[0]), jstDateTime(r[2]), (r[2] - r[0]) / 1000].join(','))].join('\r\n') + '\r\n';
}
