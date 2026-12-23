-- 問合せ管理「変更の申請」（v1.62.0）。lib/inquiry/changes.ts ・ lib/inquiry/changeStore.ts。
--   inquiry_changes … HP から届いた申込（申込履歴の1行）に付ける変更の申請。1申請1行。
--     申込そのもの（申込履歴・台帳）は書き換えない。何をどう変えるかと、経理の処理の結果だけをここに持つ。
-- 生徒・保護者の氏名や連絡先は持たない（申込の ID でつなぎ、画面に出すときに台帳から付ける）。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても壊れない。
--
-- ★下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

create table if not exists inquiry_changes (
  id            uuid primary key,
  entry_id      text not null,                       -- 申込履歴の ID
  inquiry_id    text not null default '',            -- 台帳の ID（申請した時点）
  kind          text not null,                       -- キャンセル／回数計算／金額の変更／他校舎受講／締切後の申込
  status        text not null default '申請中',      -- 申請中／差し戻し／処理済み／取り下げ
  offered_on    date not null,                       -- 申し出日（保護者から連絡があった日）
  billing       text not null default '',            -- キャンセルのとき：請求なし／一部だけ請求
  amount        integer check (amount is null or amount >= 0), -- 変更後の請求額（税込・円）
  calc          jsonb,                               -- 回数計算のもと（税込の料金・教材費・テスト代・日数と、計算どおりの金額）
  campus_to     text not null default '',            -- 他校舎受講のとき：受ける校舎
  reason        text not null default '',
  requested_by  text not null default '',
  requested_at  timestamptz not null default now(),
  keiri_comment text not null default '',            -- 差し戻しの理由など、経理から
  handled_by    text not null default '',
  handled_at    timestamptz,
  version       integer not null default 1,          -- 保存のたびに1増える（同時に変えたときの検知）
  updated_at    timestamptz not null default now()
);

create index if not exists inquiry_changes_entry on inquiry_changes (entry_id);
create index if not exists inquiry_changes_requested on inquiry_changes (requested_at desc);
-- 1つの申込で、終わっていない申請は1件まで
create unique index if not exists inquiry_changes_one_open on inquiry_changes (entry_id) where status in ('申請中', '差し戻し');

alter table inquiry_changes enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
end $$;
