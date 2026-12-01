'use client';

// 成績管理：成績表・順位表（/moshi/report）。上の「見る模試」で本番レベル模試と県一斉模試を切り替える。
// 本番レベル模試：
//   - 順位表：5教科合計の高い順（入力シートの「順位表」タブに当たる）。印刷・CSV。
//     ［得点（平均点）］と［偏差値］で表の中身を切り替える。偏差値は成績表と同じ（reportFigures：換算の平均点・標準偏差があればその値）
//   - 平均点：全体と校舎ごとの平均点、大問ごとの平均得点率
//   - 個人成績表：生徒を選んで、1人1枚（A4）で印刷する
//   順位・偏差値は智翔館の受験者の中でのもの（lib/moshi/model.ts の computeStats）。
// 県一斉模試：取り込んだ成績だけで、一覧と個人成績表を出す（components/MoshiKenUI.tsx）。

import { useMemo, useState, type ReactNode } from 'react';
import {
  JUNIOR_TEST_NAME, SUBJECT_KEYS, SUBJECT_NAMES, SUBJECT_SHORT, byExamNo, campusInfo, computeStats, examKeys, examMax, isJuniorGrade, rankedRows, reportFigures,
  kenExams, subjectMax, subjectOf, toCsv,
  type ExamStats, type KenitsuResult, type RowStat, type StatKey, type SubjectKey,
} from '@/lib/moshi/model';
import { schoolName } from '@/lib/moshi/schools';
import { FitSheet, ReportSheet } from './MoshiReportSheet';
import { KenReportView } from './MoshiKenUI';
import {
  ExamCampusBar, KindSwitch, PageHead, StateNote, campusLabel, downloadCsv, fmt1, hasHonbanScores, pct, printLandscape, printPortrait,
  NO_KEN, useExamCampus, useKind, useMoshiData, EMPTY_EXAMS, seniorExams
} from './MoshiShared';

type Tab = 'rank' | 'avg' | 'cards';

export default function MoshiReportUI({ name }: { name: string }) {
  const { state, reload } = useMoshiData();
  // 中3の回だけ（中1・中2の回は /moshi/junior）
  const allExams = state.status === 'ready' ? state.exams : EMPTY_EXAMS;
  const exams = useMemo(() => seniorExams(allExams), [allExams]);
  const results = state.status === 'ready' ? state.results : [];
  const kenitsu = state.status === 'ready' ? state.kenitsu : NO_KEN;
  const { exam, examId, campus, pickExam, pickCampus } = useExamCampus(exams, { allowAll: true, withData: results });
  const [tab, setTab] = useState<Tab>('rank');
  const statsList = useMemo(() => exams.map((e) => computeStats(e, results)), [exams, results]);
  const stats = statsList.find((s) => s.exam.id === examId) ?? null;
  const kenList = useMemo(() => kenExams(kenitsu), [kenitsu]);
  const hasHonban = useMemo(() => hasHonbanScores(results), [results]);
  const { kind, pickKind, kenExam, pickKen } = useKind(hasHonban, kenList);
  const head = <PageHead title="成績管理｜成績表・順位表" desc="順位表・平均点・個人成績表（1人1枚）を画面で見て、印刷やCSVで出します。本番レベル模試と県一斉模試を切り替えられます。" name={name} />;

  if (state.status !== 'ready') {
    return <div className="ms">{head}<div className="ms-body"><StateNote state={state} onRetry={reload} /></div></div>;
  }
  if (kind === 'ken' || !exams.length || !exam || !stats) {
    return (
      <div className="ms">
        {head}
        <div className="ms-body">
          <KindSwitch kind={kind} onKind={pickKind} kenCount={kenList.length} />
          {kind === 'ken'
            ? <KenReportView kenitsu={kenitsu} kenList={kenList} kenExam={kenExam} onKen={pickKen} campus={campus} onCampus={pickCampus} exams={exams} results={results} statsList={statsList} />
            : <StateNote state={state} onRetry={reload} />}
        </div>
      </div>
    );
  }

  return (
    <div className="ms">
      {head}
      <div className="ms-body">
        <KindSwitch kind={kind} onKind={pickKind} kenCount={kenList.length} />
        <ExamCampusBar exams={exams} examId={examId} campus={campus} onExam={pickExam} onCampus={pickCampus} allowAll />
        <div className="ms-toolbar ms-noprint">
          <div className="ms-seg" role="tablist">
            <button type="button" className={tab === 'rank' ? 'on' : ''} onClick={() => setTab('rank')}>順位表</button>
            <button type="button" className={tab === 'avg' ? 'on' : ''} onClick={() => setTab('avg')}>平均点</button>
            <button type="button" className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>個人成績表</button>
          </div>
          <span className="ms-muted">全校舎の受験者 {stats.entered}人（5教科そろった人 {stats.complete}人）</span>
        </div>
        {tab === 'rank' && <RankTab stats={stats} campus={campus} />}
        {tab === 'avg' && <AvgTab stats={stats} />}
        {tab === 'cards' && <CardsTab stats={stats} statsList={statsList} campus={campus} kenitsu={kenitsu} />}
      </div>
    </div>
  );
}

// ---- 順位表 ----------------------------------------------------------------

type RankView = 'score' | 'dev';
const DEV_HEAD: Record<StatKey, string> = { ja: '国', en: '英', ma: '数', so: '社', sc: '理', k3: '3教科', k5: '5教科' };
const DEV_NAME: Record<StatKey, string> = { ...SUBJECT_NAMES, k3: '三教科', k5: '五教科' };

/** 回の教科と合計の数え方。中3は5教科（合計＝五教科）、中1・中2は国英数（合計＝三教科。志望校の列は出さない）。 */
export function examShape(exam: ExamStats['exam']) {
  const keys: SubjectKey[] = examKeys(exam);
  const junior = isJuniorGrade(exam.grade);
  const totalKey: StatKey = junior ? 'k3' : 'k5';
  const devKeys: StatKey[] = junior ? [...keys, 'k3'] : [...SUBJECT_KEYS, 'k3', 'k5'];
  // 見出し・CSV の名前（中1・中2は「特待生選抜テスト」が名前に無ければ前に付ける）
  const title = junior && !exam.name.includes(JUNIOR_TEST_NAME) ? `${JUNIOR_TEST_NAME} ${exam.name}`.trim() : exam.name;
  return { keys, junior, totalKey, devKeys, nk: `${keys.length}教科`, gradeLabel: exam.grade || '中3', title };
}

export function RankTab({ stats, campus }: { stats: ExamStats; campus: string }) {
  const { exam } = stats;
  const { keys, junior, totalKey, devKeys, nk, gradeLabel, title } = examShape(exam);
  const DEV_KEYS = devKeys;
  const [view, setView] = useState<RankView>('score');
  const rows = rankedRows(stats, campus || undefined);
  const ranked = rows.filter((x) => x.total != null);
  const rest = rows.filter((x) => x.total == null && keys.some((k) => x.sub[k] != null));
  const none = rows.filter((x) => keys.every((k) => x.sub[k] == null));
  // 生徒ごとの偏差値（成績表と同じ。換算の平均点・標準偏差があればその値、無い教科は智翔館の受験者で計算）
  const devs = useMemo(() => {
    const m = new Map<string, Partial<Record<StatKey, number | null>>>();
    for (const x of rankedRows(stats, campus || undefined)) {
      m.set(x.r.id, Object.fromEntries(reportFigures(stats, x).map((f) => [f.key, f.dev])));
    }
    return m;
  }, [stats, campus]);
  const devOf = (x: RowStat, k: StatKey) => devs.get(x.r.id)?.[k] ?? null;
  const devMean = (k: StatKey) => {
    const v = ranked.map((x) => devOf(x, k)).filter((d): d is number => d != null);
    return v.length ? v.reduce((a, d) => a + d, 0) / v.length : null;
  };
  const outside = Object.values(exam.outside?.mean ?? {}).some((v) => v != null);

  function csv() {
    const head = ['順位', '校舎内順位', '校舎', '受験番号', '氏名', ...keys.map((k) => SUBJECT_NAMES[k]), '合計',
      ...DEV_KEYS.map((k) => `${DEV_NAME[k]}偏差値`),
      ...(junior ? [] : ['第一志望', '第二志望', '第三志望', '第四志望'])];
    const body = rows.map((x) => [
      x.rank ?? '', x.campusRank ?? '', x.r.campus, x.r.examNo, x.r.name,
      ...keys.map((k) => x.sub[k] ?? ''), x.total ?? '',
      ...DEV_KEYS.map((k) => { const d = x.total != null ? devOf(x, k) : null; return d == null ? '' : fmt1(d); }),
      ...(junior ? [] : x.r.choices.map(schoolName)),
    ]);
    downloadCsv(`${title}_順位表_${campus || '全校舎'}.csv`, toCsv([head, ...body]));
  }

  return (
    <section className="ms-sheet">
      <div className="ms-toolbar ms-noprint">
        <div className="ms-seg" role="tablist" aria-label="順位表の中身">
          <button type="button" role="tab" aria-selected={view === 'score'} className={view === 'score' ? 'on' : ''} onClick={() => setView('score')}>得点（平均点）</button>
          <button type="button" role="tab" aria-selected={view === 'dev'} className={view === 'dev' ? 'on' : ''} onClick={() => setView('dev')}>偏差値</button>
        </div>
        <span className="ms-spacer" />
        <button type="button" className="ms-btn" onClick={printPortrait}>印刷する</button>
        <button type="button" className="ms-btn ms-btn-sub" onClick={csv} disabled={!rows.length}>CSV で書き出す</button>
      </div>
      <h2 className="ms-print-title">{title}　順位表{view === 'dev' ? '（偏差値）' : ''}（{campusLabel(campus)}）</h2>
      {!ranked.length ? <p className="ms-note">{nk}すべての得点が入った人がまだいません。</p> : view === 'score' ? (
        <table className="ms-table ms-rank">
          <thead>
            <tr>
              <th>順位</th><th>校舎内</th><th>校舎</th><th>受験番号</th><th>氏名</th>
              {keys.map((k) => <th key={k}>{SUBJECT_SHORT[k]}</th>)}
              <th>合計</th><th>偏差値</th>{!junior && <th>第一志望</th>}
            </tr>
          </thead>
          <tbody>
            {ranked.map((x) => (
              <tr key={x.r.id}>
                <td className="num">{x.rank}</td>
                <td className="num">{x.campusRank}</td>
                <td>{x.r.campus}</td>
                <td className="num">{x.r.examNo}</td>
                <td className="ms-name">{x.r.name}</td>
                {keys.map((k) => <td key={k} className="num">{x.sub[k]}</td>)}
                <td className="num"><b>{x.total}</b></td>
                <td className="num">{fmt1(devOf(x, totalKey))}</td>
                {!junior && <td className="ms-school">{schoolName(x.r.choices[0] ?? '')}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={5}>平均点（{campusLabel(campus)}・{ranked.length}人）</th>
              {keys.map((k) => <td key={k} className="num">{fmt1((campus ? stats.byCampus[campus] : stats.overall)?.sub[k]?.mean)}</td>)}
              <td className="num">{fmt1((campus ? stats.byCampus[campus] : stats.overall)?.total?.mean)}</td>
              <td className="num">{fmt1(devMean(totalKey))}</td>
              {!junior && <td></td>}
            </tr>
          </tfoot>
        </table>
      ) : (
        <table className="ms-table ms-rank">
          <thead>
            <tr>
              <th>順位</th><th>校舎内</th><th>校舎</th><th>受験番号</th><th>氏名</th>
              {DEV_KEYS.map((k) => <th key={k}>{DEV_HEAD[k]}</th>)}
              {!junior && <th>第一志望</th>}
            </tr>
          </thead>
          <tbody>
            {ranked.map((x) => (
              <tr key={x.r.id}>
                <td className="num">{x.rank}</td>
                <td className="num">{x.campusRank}</td>
                <td>{x.r.campus}</td>
                <td className="num">{x.r.examNo}</td>
                <td className="ms-name">{x.r.name}</td>
                {DEV_KEYS.map((k) => <td key={k} className="num">{k === totalKey ? <b>{fmt1(devOf(x, k))}</b> : fmt1(devOf(x, k))}</td>)}
                {!junior && <td className="ms-school">{schoolName(x.r.choices[0] ?? '')}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={5}>偏差値の平均（{campusLabel(campus)}・{ranked.length}人）</th>
              {DEV_KEYS.map((k) => <td key={k} className="num">{fmt1(devMean(k))}</td>)}
              {!junior && <td></td>}
            </tr>
          </tfoot>
        </table>
      )}
      {rest.length > 0 && (
        <>
          <h3 className="ms-h3">{nk}がそろっていない人（順位・偏差値なし）</h3>
          <table className="ms-table ms-rank">
            <thead><tr><th>校舎</th><th>受験番号</th><th>氏名</th>{keys.map((k) => <th key={k}>{SUBJECT_SHORT[k]}</th>)}<th>入っていない教科</th></tr></thead>
            <tbody>
              {rest.map((x) => (
                <tr key={x.r.id}>
                  <td>{x.r.campus}</td><td className="num">{x.r.examNo}</td><td className="ms-name">{x.r.name}</td>
                  {keys.map((k) => <td key={k} className="num">{x.sub[k] ?? ''}</td>)}
                  <td>{keys.filter((k) => x.sub[k] == null).map((k) => SUBJECT_NAMES[k]).join('・')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {none.length > 0 && (
        <p className="ms-fine">得点が1つも入っていない人（未受験・未入力）：{none.length}人（{none.map((x) => x.r.name || x.r.examNo).join('、')}）</p>
      )}
      <p className="ms-fine">
        順位は、この回を受けた智翔館の{gradeLabel}生のうち{nk}がそろった {stats.complete}人の中でのもの（同点は同じ順位）。
        偏差値は成績表と同じ値（{outside ? `${(!junior && exam.outside?.source) || '県全体の模試'}の平均点・標準偏差で換算。換算の値が無い教科は智翔館の受験者で計算` : '智翔館の受験者の中で計算'}）。
      </p>
    </section>
  );
}

// ---- 平均点 ----------------------------------------------------------------

export function AvgTab({ stats }: { stats: ExamStats }) {
  const { exam } = stats;
  const { keys, nk, title } = examShape(exam);
  const campuses = Object.keys(stats.byCampus).sort((a, b) => (campusInfo(a)?.prefix ?? a).localeCompare(campusInfo(b)?.prefix ?? b));
  const groups = [{ label: '全体', g: stats.overall }, ...campuses.map((c) => ({ label: campusInfo(c)?.label ?? c, g: stats.byCampus[c] }))];
  return (
    <section className="ms-sheet">
      <div className="ms-toolbar ms-noprint">
        <button type="button" className="ms-btn" onClick={printPortrait}>印刷する</button>
      </div>
      <h2 className="ms-print-title">{title}　平均点</h2>
      <table className="ms-table ms-avg">
        <thead>
          <tr>
            <th></th><th>人数</th>
            {keys.map((k) => <th key={k}>{SUBJECT_NAMES[k]}<small>／{subjectMax(exam, k)}</small></th>)}
            <th>合計<small>／{examMax(exam)}</small></th><th>最高</th><th>最低</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(({ label, g }) => (
            <tr key={label} className={label === '全体' ? 'ms-sum' : ''}>
              <th>{label}</th>
              <td className="num">{g.total?.n ?? 0}</td>
              {keys.map((k) => <td key={k} className="num">{fmt1(g.sub[k]?.mean)}</td>)}
              <td className="num"><b>{fmt1(g.total?.mean)}</b></td>
              <td className="num">{g.total?.max ?? '—'}</td>
              <td className="num">{g.total?.min ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ms-fine">人数は{nk}そろった人。教科の平均は、その教科を受けた人の平均。</p>

      <h3 className="ms-h3">大問ごとの平均得点率</h3>
      <div className="ms-avg-topics">
        {keys.map((k) => (
          <table key={k} className="ms-table ms-avg-q">
            <thead>
              <tr><th colSpan={2}>{SUBJECT_NAMES[k]}</th><th>配点</th><th>全体</th>{campuses.map((c) => <th key={c}>{(campusInfo(c)?.label ?? c).replace('佐世保', '')}</th>)}</tr>
            </thead>
            <tbody>
              {subjectOf(exam, k).questions.map((q, i) => {
                const all = (stats.overall.questionMean[k][i] ?? 0) / q.max;
                return (
                  <tr key={i}>
                    <td className="num">{i + 1}</td>
                    <td>{q.topic || '—'}</td>
                    <td className="num">{q.max}</td>
                    <td className={`num${all < 0.5 ? ' ms-low' : ''}`}>{stats.overall.sub[k] ? pct(all) : '—'}</td>
                    {campuses.map((c) => {
                      const g = stats.byCampus[c];
                      const r = (g.questionMean[k][i] ?? 0) / q.max;
                      return <td key={c} className="num">{g.sub[k] ? pct(r) : '—'}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </div>
      <p className="ms-fine">太字の赤は全体の得点率が50%未満の大問（授業で取り上げる候補）。</p>
    </section>
  );
}

// ---- 個人成績表 -------------------------------------------------------------

export function CardsTab({ stats, statsList, campus, kenitsu, sheet }: {
  stats: ExamStats; statsList: ExamStats[]; campus: string; kenitsu: KenitsuResult[];
  /** 1人分の成績表（中1・中2は JuniorReportSheet）。無ければ中3の ReportSheet */
  sheet?: (row: RowStat) => ReactNode;
}) {
  const render = sheet ?? ((row: RowStat) => <ReportSheet stats={stats} statsList={statsList} row={row} kenitsu={kenitsu} />);
  const list = byExamNo(stats.rows.filter((x) => (!campus || x.r.campus === campus)).map((x) => ({ ...x, examNo: x.r.examNo, name: x.r.name })));
  const takers = list.filter((x) => SUBJECT_KEYS.some((k) => x.sub[k] != null));
  const [checked, setChecked] = useState<Set<string> | null>(null);
  const [focus, setFocus] = useState('');
  const [printing, setPrinting] = useState<RowStat[]>([]);
  const sel = checked ?? new Set(takers.map((x) => x.r.id));
  const focusRow = list.find((x) => x.r.id === focus) ?? takers[0] ?? null;

  function toggle(id: string) {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id); else n.add(id);
    setChecked(n);
  }
  function print(rows: RowStat[]) {
    printLandscape(() => setPrinting(rows));
  }

  return (
    <section className="ms-cards-tab">
      <div className="ms-toolbar ms-noprint">
        <button type="button" className="ms-btn" disabled={!sel.size} onClick={() => print(list.filter((x) => sel.has(x.r.id)))}>選んだ {sel.size}人の成績表を印刷</button>
        <button type="button" className="ms-btn ms-btn-sub" onClick={() => setChecked(new Set(takers.map((x) => x.r.id)))}>すべて選ぶ</button>
        <button type="button" className="ms-btn ms-btn-sub" onClick={() => setChecked(new Set())}>すべて外す</button>
        <span className="ms-muted">1人1枚（A4・横）。印刷の画面で「背景のグラフィック」を入れると色が出ます。</span>
      </div>
      <div className="ms-split ms-noprint">
        <ul className="ms-pick">
          {list.map((x) => {
            const taken = SUBJECT_KEYS.some((k) => x.sub[k] != null);
            return (
              <li key={x.r.id} className={focusRow?.r.id === x.r.id ? 'on' : ''}>
                <input type="checkbox" checked={sel.has(x.r.id)} disabled={!taken} onChange={() => toggle(x.r.id)} aria-label={`${x.r.name}を印刷に入れる`} />
                <button type="button" onClick={() => setFocus(x.r.id)}>
                  <span className="ms-pick-no">{x.r.examNo}</span>
                  <span className="ms-pick-name">{x.r.name || '（氏名なし）'}</span>
                  <span className="ms-pick-score">{taken ? (x.total ?? '途中') : '未受験'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="ms-preview">
          {focusRow && SUBJECT_KEYS.some((k) => focusRow.sub[k] != null)
            ? <FitSheet>{render(focusRow)}</FitSheet>
            : <p className="ms-note">得点が入っている生徒を選ぶと、ここに成績表が出ます。</p>}
        </div>
      </div>
      <div className="ms-print-only">
        {printing.map((x) => (
          <div key={x.r.id} className="ms-page">
            {render(x)}
          </div>
        ))}
      </div>
    </section>
  );
}

