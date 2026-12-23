# Supabase（データベース）

智翔館アプリ群のデータを、Google スプレッドシート（Apps Script 経由）から Supabase に順番に移していく。
スプレッドシートは1回の読み書きに1〜3秒かかるが、Supabase は数十ミリ秒で済む。

| アプリ | 状態 |
|---|---|
| 門配管理 | `migrations/0001_monpai.sql`（v0.6.0〜）・`0003_monpai_staff.sql`（門配スタッフの名簿。スタッフ専用画面 /monpai-staff のログインに使う） |
| 適性検査 | `migrations/0002_aptitude.sql`（v0.13.0〜）。Supabase 専用（スプレッドシートには置かない） |
| 門配のスキマバイト募集 | `migrations/0009_monpai_sukima.sql`（応募者・応募・締め切り）。Supabase 専用。応募者の個人情報を持つので、1年で自動削除（/api/monpai/sukima/purge） |
| ヘルプデスクの研修 | `migrations/0011_training.sql`（v1.57.0〜）。受講チェック（動画の再生した秒・資料を開いた）とリフレクション。Supabase 専用 |
| 採用チャット（ショウが育つ） | `migrations/0012_recruit_chat.sql`（v1.61.0〜）。答えた数と、人事が教える質問・答え。Supabase 専用（無ければ、姿は「ひよこ」のまま・記録しないだけ） |
| 問合せ管理の変更の申請 | `migrations/0013_inquiry_changes.sql`（v1.62.0〜）。HP の申込のキャンセル・回数計算などの申請と経理の処理。Supabase 専用（無ければ「変更の申請」に案内が出るだけで、経理の一覧は使える） |
| 問合せ管理 | 未移行（Apps Script） |
| 会議DX | 本体は未移行（Apps Script）。事前共有の確認・Zoom 連携は `0004`〜`0007`、総合画面の「新着のお知らせ」の動画は `0008_portal_videos.sql` |

## 設定の手順（既存のプロジェクトに同居させる）

無料プランはプロジェクト数に上限があるため、既存のプロジェクトの中に**区画（スキーマ）**を2つ作り、
dev 用＝`chishokan_dev`、本番用＝`chishokan_prod` に分けて置く。既存のアプリのテーブルとは混ざらない。

1. 既存のプロジェクトの **Region** を確認する（Project Settings → General）。Tokyo 以外だと速さの効果が薄れる
2. **SQL Editor** で `migrations/` の SQL を番号順に実行する
   - まずそのまま実行（`chishokan_dev` にできる）
   - 次に、先頭の2行の `chishokan_dev` を `chishokan_prod` に書き換えてもう一度実行
3. **Project Settings → Data API（API）→ Exposed schemas** に `chishokan_dev` と `chishokan_prod` を追加して保存
   - これをしないとアプリから読めない（エラーになる）
   - 権限は service_role にだけ渡しているので、公開用のキー（anon）では読めない
4. **Project Settings → API Keys** で Project URL と `service_role`（secret）キーを控える
   ※ **絶対にブラウザや画面に出さない・人に送らない**
5. Vercel の Environment Variables に登録して再デプロイする

| 変数 | Preview・Development（dev） | Production（本番） |
|---|---|---|
| `SUPABASE_URL` | Project URL | 同じ |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role キー（Secret） | 同じ |
| `SUPABASE_SCHEMA` | `chishokan_dev` | `chishokan_prod` |

登録すると、門配管理はスプレッドシートではなく Supabase を読み書きするようになる。
環境変数を外せば、スプレッドシート（MONPAI_SCRIPT_URL）に戻る。

## 同居させるときの注意

- service_role キーはプロジェクト全体（既存のアプリのデータも含む）に効く。扱いはこれまで以上に慎重に
- 無料プランは、**7日間アクセスが無いとプロジェクトが一時停止**する（毎日使っていれば止まらない）。
  自動バックアップも無い。問合せ管理など個人情報や業務の正本を移す前に、有料プラン（Pro）を検討する
- 容量（無料は 500MB）を既存のアプリと分け合う

## 守ること

- 全テーブルで RLS を有効にし、ポリシーは作らない。読み書きはアプリのサーバが service_role キーで行う
- 生徒・保護者の個人情報を扱うテーブルを作るときは、列の必要性を見直し、不要な項目は持たない
- テーブルや列を変えるときは、新しい番号の SQL ファイルを足す（既存のファイルは書き換えない）
