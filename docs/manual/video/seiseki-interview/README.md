# 動画「成績管理 面談画面の使い方」

PDF マニュアル（`../../seiseki-interview-manual.html`、成績管理 面談画面 使い方マニュアル）の動画版（14枚、v1.38.0 の画面）。しくみは成績入力の動画（`../seiseki-entry/`）と同じ。

| ファイル | 中身 |
|---|---|
| `storyboard.mjs` | 台本。スライド1枚ごとの字幕と読み上げ原稿（say）、上の帯の手順（STEPS） |
| `台本_音読さん用.txt` | 音読さんに貼る原稿と、保存する mp3 の名前（say と同じ文） |
| `slides.html` | スライドの見た目（1920×1080。上に手順の帯、左に画面写真、右に字幕） |
| `shots/` | 赤枠なしの画面写真（2倍の解像度）と、強調する枠の位置（`.json`。CSS の px） |
| `render.mjs` | コマ撮りして `out/seiseki-interview.mp4` と `out/poster.jpg` を作る |

## ナレーションを入れる

1. `台本_音読さん用.txt` の【1】〜【14】を音読さんで読み上げ、mp3 を「保存名」の名前で `audio/` に置く。声・速さ・高さはこれまでの成績管理の動画と同じにする
2. このフォルダで `node render.mjs` を実行する。音声の長さに合わせて各スライドの表示時間が決まる
   （字幕だけなら `--silent`、届いた分だけ読み上げるなら `--partial`、1枚だけ確かめるなら `--only <0から数えた番号>`）

## 写真を撮り直す

1. リポジトリで `node --experimental-strip-types docs/manual/seiseki/report-seed.mjs`（架空のデータを `.data/moshi.json` に作る）、`npx next dev -p 3125`
2. `VIDEO=1 node docs/manual/seiseki/report-shots.js <出力フォルダ> http://localhost:3125`（赤枠なしの写真と枠の位置の `.json` ができる）
3. `seiseki_iv_<名前>.png/.json` を `shots/v_iv_<名前>.png/.json` の名前で置く
- 生徒・職員の氏名、得点、判定は架空。本番のスプレッドシートには何も書き込まない

## 載せる

`out/seiseki-interview.mp4` を `public/manual/seiseki-interview.mp4` に、`out/poster.jpg` を `public/manual/seiseki-interview-poster.jpg` に置く（`lib/manuals.ts` の id `seiseki-interview-video`）。
`audio/` 以外の作業用（`frames/` `out/` `data.js`）は git に入れない。
