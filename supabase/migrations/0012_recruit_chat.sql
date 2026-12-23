-- 採用チャットのキャラクター「ショウ」が育つしくみ（v1.61.0）。lib/recruitChat/growth.ts ・ lib/recruitChat/store.ts。
--   recruit_chat_answers … 採用チャットが答えた質問1つにつき1行（質問の文は持たない）。行の数で、ショウの姿が育つ
--   recruit_chat_lessons … 資料に無くて答えられなかった質問と、人事が教えた答え。人事が /recruit-chat/teach で扱う
--                          status：open（まだ）／taught（教えた＝次の質問から答えに使う）／skipped（教えない）
-- 採用サイトの訪問者はログインしない。人を見分ける項目（IPアドレスなど）は持たない。
-- 質問の文には、まれに訪問者の個人のことが書かれることがあるので、教える画面の「消す」で行ごと消せる。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても壊れない。
--
-- ★0001 と同じく、下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

create table if not exists recruit_chat_answers (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  page        text not null default 'site',          -- どのページの窓か（lib/recruitChat/guard.ts の PAGES のキー）
  unknown     boolean not null default false           -- 資料に無くて答えられなかったか
);

create index if not exists recruit_chat_answers_created on recruit_chat_answers (created_at desc);

create table if not exists recruit_chat_lessons (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  page        text not null default 'site',
  question    text not null,                           -- 訪問者の質問（人事が自分で足したものは人事が書いた質問）
  ai_answer   text not null default '',                -- そのときのショウの答え
  status      text not null default 'open' check (status in ('open', 'taught', 'skipped')),
  answer      text not null default '',                -- 人事が教えた答え
  taught_by   text not null default '',                -- 教えた人（ログインの名前）
  taught_at   timestamptz,
  updated_at  timestamptz not null default now()
);

create index if not exists recruit_chat_lessons_status on recruit_chat_lessons (status, created_at desc);

alter table recruit_chat_answers enable row level security;
alter table recruit_chat_lessons enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
  execute format('grant all on all sequences in schema %I to service_role', sch);
end $$;
