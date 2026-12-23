# Amadeus Pomodoro

集中と休憩を刻む時計。論文執筆支援アプリ Amadeus の姉妹版。ビルドなし・外部ライブラリなしで動く。

| 画面 | 内容 |
|---|---|
| タイマー（起動時） | 円形の時計、組の進み（4回で長い休憩）、課題と見積もり |
| LOG | 日ごとの集中の記録。押すと課題名・活動・メモを直せる |
| REVIEW | 週（月〜日）の合計、日別と活動別 |
| EXPORT | JSONバックアップと復元、CSV |
| SETTINGS | 時間、自動開始、音・画面の点灯・通知、活動の名前 |

## 動き
- 残り時間は終了時刻から求める。再読込や端末のスリープがあっても狂わない。
- 一時停止した間は集中に数えない。1分以上で中断したものは「中断」として残し、回数には数えない。
- 集中の自動開始は、休憩が終わってから1分以内に気づいたときだけ。離席中に、していない集中を記録しない。
- 日付は日本時間。1日の始まりは既定で4時（Life Log の生活日と同じ）。
- スペースキーで開始・一時停止。

## できないこと
- iPhone では、画面を消している間は音も通知も出ない（計測中に画面を消さない設定が既定で入っている）。
- 端末どうしの同期はしない。移すときは JSONバックアップを使う。設定と計測中の1回はバックアップに入らない。

## Life Log との連携
EXPORT の CSV は `活動,開始日時(JST),終了日時(JST),秒数`。Amadeus Life Log の DIGEST「TEMPO の CSV を取り込む」で読める。Life Log で同じ時間を計測していると、重なる区間は取り込まれない。課題名とメモは CSV に入れない。

## JSON バックアップ（schema 1）
`{app: "amadeus-pomodoro", schema: 1, exported, data: {tasks, sessions}, deleted: {ストア名: [{id, deleted}]}}`
- tasks `{id, created, updated, name, act, est, done}`
- sessions `{id, created, updated, taskId, name, act, note, planned(秒), complete, segs: [[開始, 終了], ...]}`

復元は統合（新しい更新が勝つ・削除したものは復活させない）。

## 構成
`js/timer.js` 状態遷移／`js/time.js` 日付・集計・CSV（どちらも純粋関数）／`js/app.js` 画面／`js/signal.js` 音・点灯・通知／`js/ticker.js` 裏のタブ用の拍／`js/store.js`・`js/merge.js`・`js/backup.js` 保存（Life Log と同じ規則）

```
npm install
npm test
```
Artifact に載せるときは `index.html` の CSP の行を外す。
