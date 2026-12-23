// 演出・表示の調整値。演出は Amadeus と同じ値
export const VERSION = 'v0.1.0';
export const SPLASH = {
  enabled: true,           // A-UI-01 起動タイトル演出（タップ・キーでスキップ可）
  ms: 1900,
  oncePerLaunch: true,     // アプリを開くたびに1回。開いている間の再読込では出さない（sessionStorage）
};
export const BRANCH = {fadeMs: 320, scale: 1.08, enterMs: 400};   // A-UI-02 Branch Resolve
export const LOG_DAYS = 14;      // LOG に一度に並べる日数
// タイマーの既定値（SETTINGS で変えられる）。時間は分
export const DEFAULTS = {
  focus: 25, short: 5, long: 15, every: 4, goal: 8, dayStart: 4,
  autoBreak: true, autoFocus: false, sound: true, awake: true, notify: false,
  acts: ['研究', '読書', '開発', '仕事', '学習'],   // Life Log の活動名とそろえる
};
export const LIMITS = {focus: [1, 180], short: [1, 60], long: [1, 90], every: [2, 8], goal: [1, 20], dayStart: [0, 6]};
