'use client';

// 成績管理：面談（中1・中2）（/moshi/junior/interview）。特待生選抜テスト（国語・英語・数学）の生徒を1人選んで、面談でそのまま見せられる画面に出す。
// 中3の面談（components/MoshiInterviewUI.tsx・MoshiHonbanDetail.tsx）と同じ形で、志望校判定のタブは無い。
//   成績一覧：今回の成績（得点・県平均・偏差値・偏差値グラフ・塾内順位・県内順位（推定）・前回との差）／設問別得点（塾平均は出さず県平均とくらべる）／
//             県全体の分布（三教科・国英数）／教科別レーダーチャート（あなた・県平均・前回）／教科別偏差値推移
//   過去テスト一覧：同じ学年の特待生選抜テストの回（押すとその回に切り替わる）
//   成績表：印刷するのと同じ個人成績表（A4 横。components/MoshiJuniorSheet.tsx）
// 学年（中1／中2）を選んで、その学年の回だけを出す。前回は、この回より前の同じ学年の回。
// 「大きく表示」で左の一覧とメニューを隠す（ほかの生徒の名前を見せないため）。

import { useEffect, useMemo, useState } from 'react';
import {
  SUBJECT_KEYS, SUBJECT_NAMES, byExamNo, campusInfo, computeStats, examKeys, prevRecordFor, reportFigures, sameStudent, subjectMax, trendRows,
  type ExamStats, type PrevRecord, type RowStat, type StatKey, type SubjectKey,
} from '@/lib/moshi/model';
import { FitSheet, ScoreDist, f1 } from './MoshiReportSheet';
import { NowTable, ORDER, RADAR_ORDER, RadarMulti, TabBar, TrendView } from './MoshiDetailParts';
import { pastOf, pastRankText, pastUses } from './MoshiPast';
import { DIST_NAME, JuniorReportSheet, juniorDists, juniorQuestionRows, seniorRates } from './MoshiJuniorSheet';
import {
  EMPTY_EXAMS, ExamCampusBar, GradeSeg, PageHead, StateNote, fmt1, printLandscape, useExamCampus, useJuniorGrade, useMoshiData,
} from './MoshiShared';

type Rates = Partial<Record<SubjectKey, number[]>>;

export default function MoshiJuniorInterviewUI({ name }: { name: string }) {
  const { state, reload } = useMoshiData();
  const { grade, pickGrade } = useJuniorGrade();
  const allExams = state.status === 'ready' ? state.exams : EMPTY_EXAMS;
  const exams = useMemo(() => allExams.filter((e) => e.grade === grade), [allExams, grade]);
  const results = state.status === 'ready' ? state.results : [];
  const { exam, examId, campus, pickExam, pickCampus } = useExamCampus(exams, { allowAll: true, withData: results });
  const statsList = useMemo(() => exams.map((e) => computeStats(e, results)), [exams, results]);
  const stats = statsList.find((s) => s.exam.id === examId) ?? null;
  const refRates = useMemo(() => (exam ? seniorRates(exam, allExams, results) : undefined), [exam, allExams, results]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState('');
  const [big, setBig] = useState(false);
  const [printing, setPrinting] = useState(false);

  const list = useMemo(() => {
    if (!stats) return [] as RowStat[];
    const k = q.replace(/[\s　]/g, '');
    return byExamNo(stats.rows
      .filter((x) => !campus || x.r.campus === campus)
      .filter((x) => !k || x.r.name.replace(/[\s　]/g, '').includes(k) || x.r.examNo.includes(k))
      .map((x) => ({ ...x, examNo: x.r.examNo, name: x.r.name })));
  }, [stats, campus, q]);
  const takers = list.filter((x) => SUBJECT_KEYS.some((k) => x.sub[k] != null));
  const row = list.find((x) => x.r.id === sel) ?? takers[0] ?? null;
  const prev = useMemo(() => (row && stats ? prevRecordFor(statsList, [], stats.exam, row.r) : null), [row, stats, statsList]);

  // 大きく表示：左のメニューと生徒の一覧を隠す（Esc で戻る）
  useEffect(() => {
    document.body.classList.toggle('ms-focus', big);
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(false); };
    if (big) window.addEventListener('keydown', h);
    return () => { window.removeEventListener('keydown', h); document.body.classList.remove('ms-focus'); };
  }, [big]);

  const head = <PageHead title="特待生選抜テスト（中1・中2）｜面談" desc="生徒を1人選んで、面談で見せる画面を出します。「大きく表示」でほかの生徒の名前を隠せます。" name={name} />;
  const gradeBar = (
    <div className="ms-toolbar ms-noprint ms-junior-bar">
      <GradeSeg grade={grade} onGrade={pickGrade} />
      <span className="ms-fine">国語・英語・数学の3教科。中3の面談とは別です。</span>
    </div>
  );
  if (state.status !== 'ready') {
    return <div className="ms">{head}<div className="ms-body"><StateNote state={state} onRetry={reload} /></div></div>;
  }
  if (!exams.length || !exam || !stats) {
    return (
      <div className="ms">
        {head}
        <div className="ms-body">
          {gradeBar}
          <p className="ms-note">{grade}の特待生選抜テストの回がまだありません。「成績入力（中1・中2）」で回を作って、得点を入れてください。</p>
        </div>
      </div>
    );
  }

  const idx = row ? takers.findIndex((x) => x.r.id === row.r.id) : -1;

  return (
    <div className={`ms ms-interview${big ? ' big' : ''}`}>
      {head}
      <div className="ms-body">
        {!big && gradeBar}
        {!big && <ExamCampusBar exams={exams} examId={examId} campus={campus} onExam={pickExam} onCampus={pickCampus} allowAll />}
        <div className="ms-split">
          {!big && (
            <aside className="ms-noprint">
              <input className="ms-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="氏名・受験番号で探す" />
              <ul className="ms-pick">
                {list.map((x) => {
                  const taken = SUBJECT_KEYS.some((k) => x.sub[k] != null);
                  return (
                    <li key={x.r.id} className={row?.r.id === x.r.id ? 'on' : ''}>
                      <button type="button" disabled={!taken} onClick={() => setSel(x.r.id)}>
                        <span className="ms-pick-no">{x.r.examNo}</span>
                        <span className="ms-pick-name">{x.r.name || '（氏名なし）'}</span>
                        <span className="ms-pick-score">{taken ? (x.rank ? `${x.rank}位` : '途中') : '未受験'}</span>
                      </button>
                    </li>
                  );
                })}
                {!list.length && <li className="ms-muted">見つかりません</li>}
              </ul>
            </aside>
          )}
          <div className="ms-preview">
            {!row ? <p className="ms-note">得点が入っている生徒がまだいません。</p> : (
              <>
                <div className="ms-toolbar ms-noprint">
                  <button type="button" className="ms-btn ms-btn-sub" disabled={idx <= 0} onClick={() => setSel(takers[idx - 1].r.id)}>← 前の生徒</button>
                  <button type="button" className="ms-btn ms-btn-sub" disabled={idx < 0 || idx >= takers.length - 1} onClick={() => setSel(takers[idx + 1].r.id)}>次の生徒 →</button>
                  <span className="ms-spacer" />
                  <button type="button" className="ms-btn ms-btn-sub" onClick={() => setBig((b) => !b)}>{big ? '一覧に戻る（Esc）' : '大きく表示'}</button>
                  <button type="button" className="ms-btn" onClick={() => printLandscape(() => setPrinting(true))}>成績表を印刷</button>
                </div>
                {prev && <PrevCompare prev={prev} stats={stats} row={row} />}
                <div className="ms-noprint">
                  <JuniorDetail stats={stats} statsList={statsList} row={row} prev={prev} refRates={refRates} onPick={pickExam} />
                </div>
                {printing && (
                  <div className="ms-print-only">
                    <div className="ms-page"><JuniorReportSheet stats={stats} statsList={statsList} row={row} refRates={refRates} /></div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function diffText(n: number, unit: string, digits = 0): string {
  const v = digits ? Math.round(n * 10) / 10 : Math.round(n);
  if (v === 0) return `±0${unit}`;
  return `${v > 0 ? '+' : ''}${digits ? v.toFixed(1) : v}${unit}`;
}

/** 前回（この回より前の同じ学年の回）との比較：3教科の得点・偏差値。 */
function PrevCompare({ prev, stats, row }: { prev: PrevRecord; stats: ExamStats; row: RowStat }) {
  const k3 = reportFigures(stats, row).find((f) => f.key === 'k3');
  const b = prev.stats.k3;
  if (!k3 || k3.score == null || b?.score == null) return null;
  const up = k3.score - b.score;
  return (
    <div className="ms-compare ms-noprint">
      <span className="ms-compare-h">前回（{prev.name}）との比較</span>
      <span>3教科 <b className={up > 0 ? 'up' : up < 0 ? 'down' : ''}>{diffText(up, '点')}</b>（{b.score} → {k3.score}）</span>
      {b.dev != null && k3.dev != null && <span>偏差値 <b>{diffText(k3.dev - b.dev, '', 1)}</b>（{fmt1(b.dev)} → {fmt1(k3.dev)}）</span>}
      {b.rank != null && <span>前回の塾内順位 {b.rank}位</span>}
    </div>
  );
}

// ---- 面談の画面（詳細） ------------------------------------------------------------

type Tab = 'score' | 'past' | 'sheet';
type Sub = 'now' | 'q' | 'dist' | 'radar' | 'trend';

function JuniorDetail({ stats, statsList, row, prev, refRates, onPick }: {
  stats: ExamStats; statsList: ExamStats[]; row: RowStat; prev: PrevRecord | null; refRates?: Rates; onPick: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('score');
  const [sub, setSub] = useState<Sub>('now');
  const { exam } = stats;
  const r = row.r;
  const keys = useMemo(() => examKeys(exam), [exam]);
  const cols: StatKey[] = useMemo(() => [...keys, 'k3'], [keys]);
  const order = useMemo(() => ORDER.filter((k) => cols.includes(k)), [cols]);
  const figs = useMemo(() => reportFigures(stats, row), [stats, row]);
  const outside = cols.some((k) => figs.find((f) => f.key === k)?.outside);
  const trend = useMemo(() => trendRows(statsList, exam, r), [statsList, exam, r]);
  const past = pastOf(exam);
  const cur: Sub = sub === 'dist' && !past ? 'now' : sub;
  const subs: [Sub, string][] = [['now', '今回の成績'], ['q', '設問別得点'], ...(past ? [['dist', '県全体の分布'] as [Sub, string]] : []), ['radar', '教科別レーダーチャート'], ['trend', '教科別偏差値推移']];
  return (
    <section className="kd">
      <div className="kd-head">
        <span>氏名：<b>{r.name || '（氏名なし）'}</b>（受験番号：{r.examNo}）</span>
        <span className="kd-sub">智翔館 {campusInfo(r.campus)?.label ?? r.campus}（{exam.grade}）・{exam.name}{prev ? `・前回は${prev.name}` : ''}</span>
      </div>
      <TabBar<Tab> tabs={[['score', '成績一覧'], ['past', '過去テスト一覧'], ['sheet', '成績表']]} value={tab} onChange={setTab} />
      {tab === 'score' && (
        <div className="kd-panel">
          <TabBar<Sub> sub tabs={subs} value={cur} onChange={setSub} />
          {cur === 'now' && (
            <>
              <h3 className="kd-h">今回の成績</h3>
              <NowTable
                meanHead={outside ? '県平均' : '平均点'} rankHead="順位（塾内）" prevHead={prev ? `前回（${prev.label}）` : undefined}
                insideHead={past ? '県内順位（推定）' : undefined}
                rows={order.map((key) => {
                  const f = figs.find((x) => x.key === key)!;
                  return {
                    key, score: f.score, max: f.max, mean: f.mean, dev: f.dev,
                    rank: f.rank != null ? <><b>{f.rank}</b><small> 位 / {f.rankN}人中</small></> : '—',
                    inside: past ? ((pastUses(exam, past, key) && pastRankText(past, key, f.score, f.max)) || '—') : undefined,
                    prevScore: prev?.stats[key]?.score ?? null, prevDev: prev?.stats[key]?.dev ?? null,
                  };
                })}
              />
              <p className="kd-note">
                {outside ? '平均点・偏差値は、県全体の模試の平均点・標準偏差で換算した参考値。' : '平均点・偏差値は、この回を受けた智翔館の受験者の中でのもの。'}
                順位は、この回を受けた智翔館の{exam.grade}生の中での順位。
                {past && '県内順位（推定）は、県全体の得点の分布から出した目安。'}
                {prev && `前回は${prev.name}の得点・偏差値。`}
              </p>
            </>
          )}
          {cur === 'q' && <JrQuestionTable stats={stats} row={row} refRates={refRates} />}
          {cur === 'dist' && past && <JrDistView stats={stats} row={row} />}
          {cur === 'radar' && <JrRadar stats={stats} statsList={statsList} row={row} prev={prev} outside={outside} />}
          {cur === 'trend' && (
            <TrendView
              trend={trend} order={order} groups={[['k3'], order.filter((k) => k !== 'k3')]}
              note={`同じ年度の${exam.grade}の特待生選抜テストの回を古い順に並べています（偏差値は県全体の模試の平均点・標準偏差で換算した値）。`}
            />
          )}
        </div>
      )}
      {tab === 'past' && <div className="kd-panel"><JrPastTable statsList={statsList} row={row} current={exam.id} onPick={onPick} /></div>}
      {tab === 'sheet' && <div className="kd-panel ms-interview-card"><FitSheet max={1.6}><JuniorReportSheet stats={stats} statsList={statsList} row={row} refRates={refRates} /></FitSheet></div>}
    </section>
  );
}

// ---- 設問別得点（塾平均は出さない） ----------------------------------------------------

function JrQuestionTable({ stats, row, refRates }: { stats: ExamStats; row: RowStat; refRates?: Rates }) {
  const { exam } = stats;
  const { rows, hasRef } = useMemo(() => juniorQuestionRows(exam, row, refRates), [exam, row, refRates]);
  return (
    <>
      <h3 className="kd-h">設問別得点</h3>
      <div className="kd-scroll">
        <table className="kd-table kd-q">
          <thead><tr><th>教科</th><th>大問</th><th>分野</th><th>配点</th><th>得点</th><th>得点率</th>{hasRef && <th>県平均</th>}<th className="kd-qbar-h">得点率のグラフ{hasRef && '（線は県平均）'}</th></tr></thead>
          <tbody>
            {rows.map((q) => {
              const low = q.rate != null && q.ref != null && q.rate < q.ref;
              return (
                <tr key={`${q.k}${q.i}`} className={q.i === 0 ? 'kd-q-first' : ''}>
                  {q.i === 0 && <th rowSpan={q.n}>{SUBJECT_NAMES[q.k]}<br /><small>{q.taken ? `${row.sub[q.k]}点 / ${subjectMax(exam, q.k)}点` : '未受験'}</small></th>}
                  <td className="num">{q.i + 1}</td>
                  <td>{q.topic || `大問${q.i + 1}`}</td>
                  <td className="num">{q.max}</td>
                  <td className="num"><b>{q.score ?? '—'}</b></td>
                  <td className={`num${low ? ' kd-low' : ''}`}>{q.rate == null ? '—' : `${Math.round(q.rate * 100)}%`}</td>
                  {hasRef && q.cell !== 'skip' && <td className="num kd-ken-mean" rowSpan={q.cell.span}>{q.cell.text || '—'}</td>}
                  <td className="kd-graph">
                    <div className="kd-track kd-qtrack">
                      {q.rate != null && <div className="kd-bar" style={{ width: `${Math.round(q.rate * 100)}%`, background: low ? '#e0675a' : '#5b9bd5' }} />}
                      {q.ref != null && <b className="kd-prev" style={{ left: `${Math.round(q.ref * 100)}%` }} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="kd-note">{hasRef ? '得点率が県平均より低い大問は赤。グラフの縦線は県平均です。' : 'この回には県平均の資料がありません。'}</p>
    </>
  );
}

// ---- 県全体の分布 -----------------------------------------------------------------

function JrDistView({ stats, row }: { stats: ExamStats; row: RowStat }) {
  const dists = useMemo(() => juniorDists(stats, row), [stats, row]);
  return (
    <>
      <h3 className="kd-h">県全体の得点の分布</h3>
      <p className="kd-note">色の付いた棒が、この生徒の得点の階級です。</p>
      <div className="kd-dist">
        {dists.map((d) => (
          <figure key={d.k} className={`kd-dist-one${d.usePast ? '' : ' kd-dist-self'}`}>
            <figcaption>
              <b>{DIST_NAME[d.k]}</b>
              <span>{d.usePast ? '県平均' : '今回の平均'} {d.mean != null ? `${f1(d.mean)}点` : '—'}</span>
              {d.f.score != null && d.rank && <span className="kd-dist-rank">{d.f.score}点：{d.usePast ? '県内' : '塾内'} {d.rank}</span>}
            </figcaption>
            <ScoreDist bins={d.bins} label={`${DIST_NAME[d.k]}の${d.usePast ? '県全体' : 'この回'}の得点の分布`} />
            {!d.usePast && <p className="kd-dist-src">この回の結果（智翔館 {d.n}人）</p>}
          </figure>
        ))}
      </div>
      <p className="kd-note">県内順位（推定）は、度数分布から出した目安です。</p>
    </>
  );
}

// ---- 教科別レーダーチャート ---------------------------------------------------------

function JrRadar({ stats, statsList, row, prev, outside }: { stats: ExamStats; statsList: ExamStats[]; row: RowStat; prev: PrevRecord | null; outside: boolean }) {
  const { exam } = stats;
  const keys = RADAR_ORDER.filter((k) => examKeys(exam).includes(k));
  const figs = reportFigures(stats, row);
  const max = (k: SubjectKey) => subjectMax(exam, k) || 100;
  const prevMax = (k: SubjectKey) => {
    const pe = prev ? statsList.find((s) => s.exam.id === prev.id)?.exam : undefined;
    return pe ? subjectMax(pe, k) || 100 : 100;
  };
  const rate = (v: number | null | undefined, m: number) => (v == null ? null : (v / m) * 100);
  return (
    <>
      <h3 className="kd-h">教科別レーダーチャート</h3>
      <p className="kd-muted">3教科の得点率（その教科の満点に対する割合）。凡例を押すと線の表示を切り替えられます。</p>
      <RadarMulti keys={keys} series={[
        { id: 'me', label: 'あなたの得点率', color: '#3aa757', fill: 'rgba(58,167,87,.22)', vals: keys.map((k) => rate(row.sub[k], max(k))) },
        { id: 'avg', label: `${outside ? '県平均' : '平均'}の得点率`, color: '#5bb6d9', fill: 'rgba(91,182,217,.16)', vals: keys.map((k) => rate(figs.find((f) => f.key === k)?.mean, max(k))) },
        ...(prev ? [{ id: 'prev', label: `前回（${prev.label}）の得点率`, color: '#8a8f98', fill: 'rgba(138,143,152,.08)', vals: keys.map((k) => rate(prev.stats[k]?.score, prevMax(k))) }] : []),
      ]} />
      {prev && <p className="kd-note">前回は点線。</p>}
    </>
  );
}

// ---- 過去テスト一覧 ----------------------------------------------------------------

function JrPastTable({ statsList, row, current, onPick }: { statsList: ExamStats[]; row: RowStat; current: string; onPick: (id: string) => void }) {
  const entries = useMemo(() => statsList
    .map((st) => {
      const x = st.exam.id === current ? row : sameStudent(st, row.r);
      if (!x || !SUBJECT_KEYS.some((k) => x.sub[k] != null)) return null;
      const k3 = reportFigures(st, x).find((f) => f.key === 'k3')!;
      return { id: st.exam.id, name: st.exam.name, date: st.exam.date, score: k3.score, max: k3.max, dev: k3.dev, rank: k3.rank, n: k3.rankN };
    })
    .filter((e): e is NonNullable<typeof e> => !!e)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '')), [statsList, row, current]);
  return (
    <>
      <h3 className="kd-h">過去テスト一覧</h3>
      <div className="kd-scroll">
        <table className="kd-table kd-past">
          <thead><tr><th>回</th><th>実施日</th><th>3教科</th><th>偏差値</th><th>順位（塾内）</th><th></th></tr></thead>
          <tbody>
            {entries.map((x) => {
              const on = x.id === current;
              return (
                <tr key={x.id} className={on ? 'on' : ''}>
                  <td>{x.name}</td>
                  <td className="num">{(x.date || '').replace(/-/g, '/')}</td>
                  <td className="num"><b>{x.score ?? '—'}</b> 点 / {x.max}点</td>
                  <td className="num">{f1(x.dev) || '—'}</td>
                  <td className="num">{x.rank != null ? `${x.rank}位 / ${x.n}人` : '—'}</td>
                  <td>{on ? <span className="kd-muted">表示中</span> : <button type="button" className="ms-btn ms-btn-sub" onClick={() => onPick(x.id)}>この回を見る</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="kd-note">この生徒が受けた同じ学年の特待生選抜テストの回（同じ氏名）。［この回を見る］で、その回の成績に切り替わります。</p>
    </>
  );
}
