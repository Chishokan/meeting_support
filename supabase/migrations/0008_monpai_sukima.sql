-- 門配のスキマバイト募集（/sukima・門配管理の「スキマ応募」）。Supabase の SQL Editor に貼り付けて実行する。
-- 何度実行しても壊れない。
--
-- ★0001 と同じく、下の2行の chishokan_dev を、dev 用はそのまま、本番用は chishokan_prod に書き換えて、2回実行する。
create schema if not exists chishokan_dev;
set search_path = chishokan_dev;

-- しくみ：
--   採用LINEの中で開く応募画面（LIFF）に、門配管理の今後の門配（予定）を並べる。
--   応募は LINE のアカウント（userId）で本人を確かめてから受け付ける（入り口は採用LINEだけ）。
--   門配管理の「スキマ応募」で［担当にする］を押すと、門配の担当欄と門配スタッフの名簿（monpai_staff）に入る。
--
-- 個人情報：持つのは 名前・ふりがな・所属・電話（任意）・LINE の表示名と userId だけ。
--   門配の日付から1年たった応募と、応募が残っていない応募者は自動で消す（/api/monpai/sukima/purge）。

-- 応募者（1行＝LINE のアカウント1つ＝1人）。2回目からは前の入力を使い回す。
create table if not exists monpai_sukima_people (
  line_user_id  text primary key,                    -- LINE の userId（LINEログインのIDトークンで確かめた値）
  line_name     text not null default '',            -- LINE の表示名（採用LINEのチャットで探すとき用）
  name          text not null,                       -- 名前（本名。門配の担当欄と名簿にはこの名前で入る）
  kana          text not null default '',
  affiliation   text not null default '',            -- 所属（例 長崎県立大学2年／社会人）
  phone         text not null default '',            -- 電話（任意）
  note          text not null default '',            -- 人事のメモ
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 応募（1行＝1人が1回の門配に応募）。同じ人が同じ門配に2回応募しても1行。
create table if not exists monpai_sukima_entries (
  id            uuid primary key default gen_random_uuid(),
  line_user_id  text not null references monpai_sukima_people (line_user_id) on delete cascade,
  record_id     uuid not null,                       -- monpai_records.id
  -- 応募したときの門配の控え（あとで記録が変わっても、何に応募したか分かるように）
  date          date not null,
  time          text not null default '',
  district      text not null default '',
  school        text not null default '',
  message       text not null default '',            -- 応募のときのひとこと・質問
  status        text not null default '応募' check (status in ('応募', '担当', '見送り', '取消')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    text not null default '',
  unique (line_user_id, record_id)
);
create index if not exists monpai_sukima_entries_date_idx on monpai_sukima_entries (date);

-- 募集を締め切った門配（ここにある門配は応募画面に出さない）
create table if not exists monpai_sukima_closed (
  record_id   uuid primary key,
  closed_at   timestamptz not null default now(),
  closed_by   text not null default ''
);

alter table monpai_sukima_people  enable row level security;
alter table monpai_sukima_entries enable row level security;
alter table monpai_sukima_closed  enable row level security;

-- アプリのサーバ（service_role）だけが読み書きできるようにする。anon / authenticated には権限を渡さない。
do $$
declare sch text := current_schema();
begin
  execute format('grant all on all tables in schema %I to service_role', sch);
end $$;
