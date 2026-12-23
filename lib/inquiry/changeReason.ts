// 「変更の申請」の失敗の理由を、次にすることが分かる文に言い換える。画面側（ブラウザ）で使う。

import { dbErrorText } from '@/lib/core/dbError';

const TEXT: Record<string, string> = {
  unauthorized: 'ログインの期限が切れています。ログインし直してください。',
  forbidden: 'この操作は、いまの部門ではできません。',
  not_configured: '変更の申請の保存先（データベース）が未設定です。管理者に知らせてください。',
  entries_not_supported: '申込履歴を読めません。Apps Script の更新が必要です。管理者に知らせてください。',
  already_open: 'この申込には、終わっていない申請がすでにあります。「更新」を押して、その申請を開いてください。',
  conflict: 'ほかの人が先にこの申請を変えています。「閉じる」を押してから開き直し、いまの内容を確かめてください。',
  bad_action: 'この申請の状態が変わっているため、できませんでした。「更新」を押してください。',
  need_comment: '差し戻す理由を、500字までで書いてください。',
  entry_not_found: 'もとの申込が見つかりません。「更新」を押して、選び直してください。',
  not_found: 'この申請が見つかりません。「更新」を押してください。',
};

export function changeReasonText(r: { reason?: string; code?: string; message?: string }): string {
  if (r.reason === 'db_error') return dbErrorText(r.code ?? '', r.message ?? '');
  return TEXT[r.reason ?? ''] ?? '台帳に接続できませんでした。少し待ってから、もう一度お試しください。';
}
