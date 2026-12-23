'use client';

// 画面の見出しの横に置く「？」。押すと、その画面の使い方が開く。
// ふだん読まなくてよい説明は、見出しの下に直接書かずにここへ入れる（スマホでも押して読めるよう、マウスを乗せる形にはしない）。
// 外側を押すか Esc で閉じる。

import { useEffect, useRef, type ReactNode } from 'react';

export default function PageHelp({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function close() {
      if (ref.current) ref.current.open = false;
    }
    function onDown(e: PointerEvent) {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || !ref.current?.open) return;
      close();
      ref.current.querySelector('summary')?.focus();
    }
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details className="page-help" ref={ref}>
      <summary aria-label="この画面の使い方" title="この画面の使い方">？</summary>
      <div className="page-help-body">{children}</div>
    </details>
  );
}
