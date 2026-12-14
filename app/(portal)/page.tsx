import Link from 'next/link';
import { getSession } from '@/lib/core/auth';
import { PORTAL_APPS } from '@/lib/portalApps';
import { isEmployeeRole, roleCanUseApp } from '@/lib/roleAccess';
import PortalNews from '@/components/PortalNews';

export default function PortalPage() {
  // layout でログインを確認済み。ここではロールと部門（と名前）による出し分けにだけ使う。
  // スタッフ（講師・アルバイト）には、開いているアプリ（lib/roleAccess.ts）のカードだけを出す。
  const s = getSession();
  const campus = s?.campus ?? '';
  const name = s?.name ?? '';
  const apps = PORTAL_APPS.filter((a) => roleCanUseApp(s?.role, a.id));
  // 新着のお知らせ（議事録・事前共有・数値報告と門配の未入力・動画）は社員だけに出す。スタッフ（講師・アルバイト）には出さない。
  const showNews = isEmployeeRole(s?.role);
  // スタッフには、アプリの一部の画面だけを開いていることがある（ヘルプデスクは研修だけ）。カードの開く先と説明をそれに合わせる。
  const staffView = !showNews;

  return (
    <div className="portal">
      {showNews && <PortalNews />}
      <h1 className="portal-title">使うアプリを選んでください</h1>
      <div className="portal-grid">
        {apps.map((a) => {
          const allowed = !a.canUse || a.canUse(campus, name, s?.role);
          if (!allowed && a.hideIfDenied) return null;
          const open = a.status === 'ready' && allowed;
          const href = (staffView && a.staffHref) || a.href;
          const body = (
            <>
              <div className="portal-card-head">
                <span className="portal-card-name">{a.name}</span>
                {a.status === 'soon' && <span className="portal-badge">準備中</span>}
                {a.devNote && <span className="portal-badge dev">開発中</span>}
              </div>
              <p className="portal-card-desc">{(staffView && a.staffDesc) || a.desc}</p>
              {a.devNote && <p className="portal-card-note dev">{a.devNote}</p>}
              {a.status === 'ready' && !allowed && a.deniedNote && (
                <p className="portal-card-note">{a.deniedNote}</p>
              )}
            </>
          );
          if (open && a.external) {
            return (
              <a key={a.id} href={href} className="portal-card" target="_blank" rel="noopener noreferrer">
                {body}
              </a>
            );
          }
          return open ? (
            <Link key={a.id} href={href} className="portal-card">
              {body}
            </Link>
          ) : (
            <div key={a.id} className="portal-card disabled" aria-disabled="true">
              {body}
            </div>
          );
        })}
      </div>
      <p className="portal-version">智翔館アプリ v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
    </div>
  );
}
