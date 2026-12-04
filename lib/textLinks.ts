// 文章の中の URL を、押せるリンクにするための切り分け。
// 事前共有の議題に貼られた資料（Google ドキュメント等）や、次回の下書きが添える
// 「前回の議事録：/dashboard?minutes=ID」を、詳細のポップアップから開けるようにする。
// ★画面・テストのどこからでも読めるよう、ここには import を置かない。

export type TextPart = { text: string; href?: string };

// http(s) の URL と、アプリ内の議事録・事前共有へのリンク。末尾の句読点・閉じかっこは URL に含めない。
const LINK = /(https?:\/\/[^\s<>"'）)」』、。]+|\/dashboard\?(?:minutes|preshare)=[A-Za-z0-9%_\-]+)/g;

/** 文章を、ふつうの文字とリンクの部分に分ける（リンクが無ければ1つだけ返す）。 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ text: m[0], href: m[0] });
    last = at + m[0].length;
  }
  if (last < text.length || parts.length === 0) parts.push({ text: text.slice(last) });
  return parts;
}
