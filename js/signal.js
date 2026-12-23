// 知らせる手段：音・画面の点灯・通知。どれも使えない環境では黙って何もしない
let ac = null, lock = null, wanted = false;

// iOSは操作の中で一度鳴らす準備をしないと音が出ない。開始ボタンを押したときに呼ぶ
export function unlock() {
  try { ac ||= new (self.AudioContext || self.webkitAudioContext)(); if (ac.state !== 'running') ac.resume().catch(() => {}); } catch {}
}
// 集中の終わりは下がる三音、休憩の終わりは上がる三音
export function chime(phase) {
  if (!ac) return;
  const notes = phase === 'focus' ? [880, 659.3, 440] : [440, 659.3, 880];
  notes.forEach((f, i) => {
    const t = ac.currentTime + .05 + i * .38, o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f; o.type = 'sine';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.32, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + 1.3);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 1.35);
  });
  try { navigator.vibrate?.([200, 120, 200]); } catch {}
}
export async function awake(on) {
  wanted = on;
  if (!on) { const l = lock; lock = null; l?.release().catch(() => {}); return; }
  if (lock || document.hidden || !navigator.wakeLock) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wanted || lock) { l.release().catch(() => {}); return; }
    lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch {}
}
export const notifyState = () => !('Notification' in self) ? 'none' : Notification.permission;
export async function askNotify() { try { return await Notification.requestPermission(); } catch { return 'denied'; } }
export async function notify(title, body) {
  if (notifyState() !== 'granted' || !document.hidden) return;   // 見ているときは画面と音で足りる
  const o = {body, icon: 'icons/icon-192.png', tag: 'amadeus-pomodoro'};
  try { const r = await navigator.serviceWorker?.getRegistration(); r ? await r.showNotification(title, o) : new Notification(title, o); } catch {}
}
