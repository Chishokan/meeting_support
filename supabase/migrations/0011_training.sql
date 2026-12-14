-- ヘルプデスク「研修」タブの受講チェックとリフレクション（v1.57.0）。lib/training.ts ・ lib/trainingStore.ts。
--   training_progress   … 1人×1項目（動画1本・資料1つ・「確認しました」）につき1行。動画は再生した秒を持ち、8割で済みにする
--   training_reflections … 1人×1研修につき1行。研修をすべて済ませた人だけが出せる（出し直すと上書き）
-- 人の見分けは、ログインで確かめたメールアドレス（共通ログイン）。従来のログインの人は記録しない。
-- 研修の中身（動画・資料の一覧）は lib/training.ts にあり、ここには持たない。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても壊れない。
--
-- ★0001 と同じく、下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

create table if not exists training_progress (
  email       text not null,                       -- 受講した人（ログインで確かめたメールアドレス・小文字）
  lesson_id   text not null,                       -- lib/training.ts の研修の id（例：cb-03）
  item        text not null,                       -- 項目（v:動画ID ／ d:資料の番号 ／ confirm）
  user_name   text not null default '',            -- 受講状況の一覧に出す名前・部門（書くたびに今の値にする）
  campus      text not null default '',
  seconds     integer[] not null default '{}',     -- 動画：再生した秒（0始まり。重なりは除く）
  duration    integer not null default 0,          -- 動画：長さ（秒）
  done        boolean not null default false,
  done_at     timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (email, lesson_id, item)
);

create index if not exists training_progress_updated on training_progress (updated_at desc);

create table if not exists training_reflections (
  email          text not null,
  course_id      text not null,                    -- lib/training.ts の研修の分類（例：cb）
  user_name      text not null default '',
  campus         text not null default '',
  training_name  text not null default '',         -- 研修名
  training_date  date,                             -- 研修日
  summary        text not null default '',         -- 研修内容（概要）
  learnings      text not null default '',         -- 気づき、学び、アイデア、仲間に伝えたい情報
  actions        text not null default '',         -- 行動、実行すること、やってみたいこと
  submitted_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (email, course_id)
);

create index if not exists training_reflections_submitted on training_reflections (submitted_at desc);

alter table training_progress enable row level security;
alter table training_reflections enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
end $$;
