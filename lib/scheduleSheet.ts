// 「月間スケジュール一覧（日付横×部門縦）」のスプレッドシートを、カレンダーの予定に読み替える。
// 値は Apps Script（apps_script/schedule.gs）が画面に見えているとおりの文字で返す。ここで部門・区分・日付・時刻を見分ける。
// 読むのは各月のタブ（「2026年12月」）。日付横×部門縦で、1つのセルに改行で何件も入る。
//   行頭の記号で区分が分かる（■講習 ●模試・テスト ▲特訓・講座 ◆学校行事 ☆面談・保護者会 ◇広報制作 ★デッドライン ▽サキヨミ ・その他）。
//   「〔要確認〕」は状態＝要確認。「9:00〜11:50」があれば時刻。
// ★「マスタ」タブは読まない。月のタブのほうが新しく（2026-12-10 時点で、中3冬期①・県一斉模試などの日付がマスタと違い、
//   時刻・場所も月のタブにだけある）、広報・開発は月のタブにしか無いため。職員が見ているとおりのものをカレンダーに出す。
//   何日かにわたる予定（「（〜12/25）」）は、月のタブと同じく始まりの日にだけ出す。
// 部門はデータに出てくるものをそのまま使う（人事・行事などの行を足せば、カレンダーの切り替えにも自動で出る）。
//
// ★画面・API・テストのどこからでも読めるよう、ここには import を置かない（型と計算だけ）。

export type SheetEvent = {
  key: string;
  dept: string; // 部門（中等部・高等部・県中・小等部・RED・個別・学校暦・共通・広報・開発…）
  kind: string; // 区分（講習・模試・テスト・特訓・講座・学校行事・面談・保護者会・広報制作・デッドライン・サキヨミ・その他）
  mark: string; // 記号（■●▲◆☆◇★▽・）
  name: string;
  time: string; // 時刻（名称の中の「9:00〜11:50」。無ければ空）
  status: string; // 確定・要確認
  source: string; // 月のタブの名前（「2026年12月」）
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD（いまは start と同じ。月のタブの1マス＝1日）
};

/** 記号と区分（スプレッドシートの「凡例」）。並びはカレンダーの「内容」の切り替えの並び。 */
export const KINDS: { kind: string; mark: string }[] = [
  { kind: '講習', mark: '■' },
  { kind: '模試・テスト', mark: '●' },
  { kind: '特訓・講座', mark: '▲' },
  { kind: '学校行事', mark: '◆' },
  { kind: '面談・保護者会', mark: '☆' },
  { kind: '広報制作', mark: '◇' },
  { kind: 'デッドライン', mark: '★' },
  { kind: 'サキヨミ', mark: '▽' },
  { kind: 'その他', mark: '・' },
];

const KIND_OF_MARK: Record<string, string> = Object.fromEntries(KINDS.map((k) => [k.mark, k.kind]));

/** 部門の並び（カレンダーの「部門」の切り替えの並び）。ここに無い部門は、この後ろに出てきた順で並ぶ。 */
export const DEPT_ORDER = ['学校暦・共通', '中等部', '県中', '小等部', '高等部', 'RED', '個別', '人事', '行事', '広報', '開発'];

const pad = (n: number) => String(n).padStart(2, '0');

const TIME_RE = /\d{1,2}[:：]\d{2}\s*(?:[〜～~\-－–]\s*(?:\d{1,2}[:：]\d{2})?)?/;

/**
 * 月のタブ（「2026年12月」）のセルを予定にする。
 * 見出しは「部門 ＼ 日付」の行（2列目から日付の数字）。「曜日」「週」の行は飛ばし、「件数（日別）」の行で終わる。
 * セルの1行が1予定。行頭の記号で区分、「〔要確認〕」で状態＝要確認、「9:00〜11:50」があれば時刻。
 */
export function parseMonthSheet(sheetName: string, values: string[][]): SheetEvent[] {
  const ym = sheetName.match(/^(\d{4})年(\d{1,2})月$/);
  if (!ym) return [];
  const h = values.findIndex((r) => String(r[0] ?? '').trim().startsWith('部門'));
  if (h < 0) return [];
  const days = values[h].map((c) => Number(String(c ?? '').trim()));
  const out: SheetEvent[] = [];
  for (const r of values.slice(h + 1)) {
    const dept = String(r[0] ?? '').trim();
    if (dept.startsWith('件数')) break;
    if (!dept || dept === '曜日' || dept === '週') continue;
    for (let i = 1; i < r.length; i++) {
      const day = days[i];
      const cell = String(r[i] ?? '').trim();
      if (!cell || !Number.isInteger(day) || day < 1 || day > 31) continue;
      const date = `${ym[1]}-${pad(Number(ym[2]))}-${pad(day)}`;
      cell.split('\n').forEach((raw, k) => {
        let line = raw.trim();
        if (!line) return;
        let mark = '・';
        if (KIND_OF_MARK[line[0]]) {
          mark = line[0];
          line = line.slice(1).trim();
        }
        const unsure = line.includes('〔要確認〕');
        const name = line.replace(/〔要確認〕/g, '').trim();
        if (!name) return;
        out.push({
          key: `month-${sheetName}-${dept}-${day}-${k}`,
          dept,
          kind: KIND_OF_MARK[mark] ?? 'その他',
          mark,
          name,
          time: timeIn(name),
          status: unsure ? '要確認' : '確定',
          source: sheetName,
          start: date,
          end: date,
        });
      });
    }
  }
  return out;
}

function timeIn(text: string): string {
  return (TIME_RE.exec(text)?.[0] ?? '').replace(/：/g, ':').replace(/\s+/g, '');
}

/** スプレッドシートの月のタブ全部 → 予定（日付の順）。 */
export function parseSchedule(months: { name: string; values: string[][] }[]): SheetEvent[] {
  return months.flatMap((m) => parseMonthSheet(m.name, m.values)).sort((a, b) => a.start.localeCompare(b.start));
}

/** 部門の一覧（DEPT_ORDER の並び → ほかは出てきた順）。 */
export function sheetDepts(events: SheetEvent[]): string[] {
  const seen: string[] = [];
  for (const e of events) if (!seen.includes(e.dept)) seen.push(e.dept);
  const known = DEPT_ORDER.filter((d) => seen.includes(d));
  return [...known, ...seen.filter((d) => !DEPT_ORDER.includes(d))];
}

/** その日にかかる予定。 */
export function sheetEventsOn(events: SheetEvent[], date: string): SheetEvent[] {
  return events.filter((e) => e.start <= date && date <= e.end);
}
