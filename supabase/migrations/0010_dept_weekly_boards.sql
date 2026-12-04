-- 週礼の表（部門会議の事前共有に付ける、教室ごとの「生徒数」と「KKTSチェック」）。
-- RED個別がスプレッドシートの週タブで書いていたものの置き場。lib/weeklyBoard.ts ・ lib/weeklyBoardStore.ts。
--   1つの会議（事前共有）につき、部門で1つの行（campus が空＝KKTS の項目）と、教室ごとの行（数値・☑）を持つ。
--   教室ごとに行を分けているのは、教室の担当が同時に自分の列を直しても、互いに上書きしないようにするため。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても壊れない。
--
-- ★0001 と同じく、下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

create table if not exists dept_weekly_boards (
  preshare_id  text not null,                       -- 事前共有ID（どの会議の表か）
  campus       text not null default '',            -- 教室。空は部門で1つの部分（KKTS の項目）
  dept         text not null,                       -- 部門（前の週の表を探すため）
  meeting_day  date,                                -- 会議の開催日（前の週の表を探すため。読めなければ空）
  data         jsonb not null default '{}'::jsonb,  -- 中身（lib/weeklyBoard.ts の CampusEntry ／ BoardShared）
  updated_by   text not null default '',
  updated_at   timestamptz not null default now(),
  rev          integer not null default 1,          -- 保存のたびに1つ増える版数。同時に直したときの上書きを防ぐ
  primary key (preshare_id, campus)
);

-- 先に古い形（rev の無い表）を作ってしまっていても、足せるようにしておく。
alter table dept_weekly_boards add column if not exists rev integer not null default 1;

create index if not exists dept_weekly_boards_dept_day on dept_weekly_boards (dept, meeting_day desc, updated_at desc);

alter table dept_weekly_boards enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
end $$;
