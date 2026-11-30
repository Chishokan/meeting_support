-- 総合画面（メニュー）の「新着のお知らせ」に載せる動画（全体会議のダイジェストなど。智翔館の公式 YouTube）。
-- 管理部門がお知らせの枠の［＋ 動画を載せる］から登録すると1行できる。［取り下げる］で消える。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても壊れない。
--
-- ★0001 と同じく、下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

create table if not exists portal_videos (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,                       -- お知らせに出すタイトル（例：11月 全体会議 ダイジェスト）
  video_id   text not null,                       -- YouTube の動画ID（11文字）。URL はアプリが組み立てる
  posted_by  text not null default '',            -- 載せた人
  campus     text not null default '',            -- その人の部門
  created_at timestamptz not null default now()   -- 載せた日時（お知らせの日付）
);

create index if not exists portal_videos_created_at on portal_videos (created_at desc);

alter table portal_videos enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
end $$;
