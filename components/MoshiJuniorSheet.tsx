'use client';

// 中1・中2の本番レベル模試の個人成績表（A4 横1枚。国語・英語・数学と三教科）。枠とグラフは中3の成績表（MoshiReportSheet.tsx）と同じ。
// 志望校判定は置かない（判定基準は中3の入試のもの）。
//   左：表題・受験番号・氏名・所属・学年 ／ 得点表（国英数・三教科 × 得点・平均点・偏差値・順位・県内順位(推定)・母数）／ 成績のポイント ／ 前回との比較
//   中：得点の分布（三教科）／ 教科のバランス ／ 設問別得点
//   右：教科別偏差値推移（同じ年度・同じ学年の回）／ 偏差値の分布（三教科）
// 偏差値・県内順位(推定)・設問別の県平均は中3と同じ基準（回に結んだ過去の実施データ。教科ごとの足す点も同じ。components/MoshiPast.tsx）。
// 数字の計算は lib/moshi/model.ts（reportFigures・trendRows・prevRecordFor・pointsOf）。

import { useMemo } from 'react';
import {
  SUBJECT_NAMES, STAT_NAMES, campusInfo, devBinsOf, examKeys, pointsOf, prevRecordFor, reportFigures, scoreBinsOf, subjectOf, trendRows,
  type ExamStats, type MoshiExam, type RowStat, type StatKey, type SubjectKey,
} from '@/lib/moshi/model';
import { pastMax, pastN, pastRank } from '@/lib/moshi/pastData';
import { Balance, DevDist, REPORT_TITLE, ScoreDist, TrendLines, f1, padRows, trendLabel } from './MoshiReportSheet';
import { pastDistBins, pastModeOf, pastOf, pastQuestionCells, pastUses, pastWhen, shiftNote } from './MoshiPast';

const COL_NAME: Record<StatKey, string> = { ...STAT_NAMES, k3: '三教科' };
const SHORT_NAME: Record<StatKey, string> = { ...STAT_NAMES, k3: '3教科', k5: '5教科' };

function ym(e: MoshiExam): string {
  const m = /^(\d{4})-(\d{2})/.exec(e.date || '');
  return m ? `${m[1]}.${m[2]}` : '';
}

/** 生徒ごとの三教科の偏差値（成績表と同じ値。換算の平均点・標準偏差があればその値）。偏差値の分布に使う。 */
export function dev3List(stats: ExamStats): number[] {
  return stats.rows
    .map((x) => reportFigures(stats, x).find((f) => f.key === 'k3')?.dev ?? null)
    .filter((d): d is number => d != null);
}

export function JuniorReportSheet({ stats, statsList, row, devs3 }: {
  stats: ExamStats; statsList: ExamStats[]; row: RowStat;
  /** 受験者みんなの三教科の偏差値（dev3List。何枚も印刷するときに1回だけ計算する） */
  devs3?: number[];
}) {
  const { exam } = stats;
  const r = row.r;
  const keys: SubjectKey[] = useMemo(() => examKeys(exam), [exam]);
  const cols: StatKey[] = useMemo(() => [...keys, 'k3'], [keys]);
  const figs = useMemo(() => {
    const all = reportFigures(stats, row);
    return cols.map((k) => all.find((f) => f.key === k)!);
  }, [stats, row, cols]);
  const k3 = figs.find((f) => f.key === 'k3')!;
  const anyOutside = figs.some((f) => f.outside);
  const trend = useMemo(() => trendRows(statsList, exam, r), [statsList, exam, r]);
  const prev = useMemo(() => prevRecordFor(statsList, [], exam, r), [statsList, exam, r]);
  // 成績のポイント：合計は三教科（pointsOf の「五教科」の欄に三教科を入れる）
  const now: Partial<Record<StatKey, { score: number | null; dev: number | null }>> = Object.fromEntries(figs.map((f) => [f.key, { score: f.score, dev: f.dev }]));
  now.k5 = now.k3;
  const points = pointsOf(now, prev?.stats ?? null, k3.mean);
  const past = pastOf(exam);
  const pastK3 = !!past && k3.max === pastMax(past, 'k3');
  const pq = useMemo(() => pastQuestionCells(exam, past), [exam, past]);
  // 資料をずらして使う教科（問題が違う教科）は、県平均の欄に塾内の正解率を出す
  const own = (k: SubjectKey) => !!past && !pq?.[k] && pastModeOf(exam, past, k) === 'shift';
  const showRef = !!pq || keys.some(own);
  const devs = useMemo(() => devs3 ?? dev3List(stats), [devs3, stats]);
  const totals3 = useMemo(() => stats.rows.filter((x) => x.total3 != null).map((x) => x.total3 as number), [stats]);
  const pastLabel = past ? `${pastWhen(past)}に県全体で受けた中3生` : '';

  return (
    <article className="rs-sheet rs-junior">
      {/* ---- 左 ---- */}
      <section className="rs-col">
        <header className="rs-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="rs-logo" src="/moshi/logo.png" alt="智翔館" />
          <div className="rs-title">{REPORT_TITLE}</div>
        </header>
        <div className="rs-ym">{exam.grade}　{ym(exam) || exam.name}</div>
        <dl className="rs-info">
          <dt>受験番号</dt><dd>{r.examNo}</dd>
          <dt>氏名</dt><dd className="rs-name">{r.name}</dd>
          <dt>所属</dt><dd>智翔館 {campusInfo(r.campus)?.label ?? r.campus}（{exam.grade}）</dd>
        </dl>

        <table className="rs-score">
          <thead>
            <tr><th>本番レベル模試</th>{cols.map((k) => <th key={k}>{COL_NAME[k]}</th>)}</tr>
          </thead>
          <tbody>
            <tr><th>得点</th>{figs.map((f) => <td key={f.key}>{f.score ?? ''}</td>)}</tr>
            <tr><th>平均点</th>{figs.map((f) => <td key={f.key}>{f1(f.mean)}</td>)}</tr>
            <tr><th>偏差値</th>{figs.map((f) => <td key={f.key}>{f1(f.dev)}</td>)}</tr>
            <tr><th>{anyOutside ? '順位(塾内)' : '順位'}</th>{figs.map((f) => <td key={f.key}>{f.rank == null ? '' : anyOutside ? `${f.rank}/${f.rankN}` : f.rank}</td>)}</tr>
            {past && <tr><th>県内順位(推定)</th>{figs.map((f) => <td key={f.key}>{pastUses(exam, past, f.key) ? pastRank(past, f.key, f.score, f.max)?.rank ?? '' : ''}</td>)}</tr>}
            <tr><th>母数</th>{figs.map((f) => <td key={f.key}>{(past ? (pastUses(exam, past, f.key) ? pastN(past, f.key) : f.rankN) : f.rankN) || ''}</td>)}</tr>
          </tbody>
        </table>

        <div className="rs-pill rs-pill-green">成績のポイント</div>
        <ul className="rs-points">
          {points.strong.length > 0 && <li><b>得意な教科</b>{points.strong.map((x) => `${SUBJECT_NAMES[x.key]} ${f1(x.dev)}`).join('・')}</li>}
          {points.weak.length > 0 && <li><b>のばしたい教科</b>{points.weak.map((x) => `${SUBJECT_NAMES[x.key]} ${f1(x.dev)}`).join('・')}</li>}
          {prev && <li><b>{prev.label}から上がった</b>{points.up.length ? points.up.map((x) => `${SUBJECT_NAMES[x.key]} +${x.diff.toFixed(1)}`).join('・') : 'なし（＋1.0 以上）'}</li>}
          {prev && <li><b>{prev.label}から下がった</b>{points.down.length ? points.down.map((x) => `${SUBJECT_NAMES[x.key]} ${x.diff.toFixed(1)}`).join('・') : 'なし（−1.0 以下）'}</li>}
          {points.vsMean != null && <li><b>3教科と{anyOutside ? '県平均' : '平均'}</b>{points.vsMean >= 0 ? `${anyOutside ? '県平均' : '平均'}より ${points.vsMean.toFixed(1)}点 上` : `${anyOutside ? '県平均' : '平均'}まで あと ${(-points.vsMean).toFixed(1)}点`}</li>}
        </ul>

        <div className="rs-h rs-h-sm">前回との比較{prev && <small className="rs-h-note">{prev.name}</small>}</div>
        {prev ? (
          <table className="rs-cmp">
            <thead><tr><th></th>{cols.map((k) => <th key={k}>{SHORT_NAME[k]}</th>)}</tr></thead>
            <tbody>
              <tr><th>得点（{prev.label}）</th>{cols.map((k) => <td key={k}>{prev.stats[k]?.score ?? ''}</td>)}</tr>
              <tr><th>得点（今回）</th>{figs.map((f) => <td key={f.key}>{f.score ?? ''}</td>)}</tr>
              <tr><th>偏差値（{prev.label}）</th>{cols.map((k) => <td key={k}>{f1(prev.stats[k]?.dev)}</td>)}</tr>
              <tr><th>偏差値（今回）</th>{figs.map((f) => <td key={f.key}>{f1(f.dev)}</td>)}</tr>
              <tr className="rs-cmp-diff"><th>偏差値の差</th>{figs.map((f) => {
                const a = prev.stats[f.key]?.dev;
                const d = a == null || f.dev == null ? null : Math.round((f.dev - a) * 10) / 10;
                return <td key={f.key} className={d == null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d == null ? '' : d === 0 ? '±0.0' : `${d > 0 ? '+' : ''}${d.toFixed(1)}`}</td>;
              })}</tr>
            </tbody>
          </table>
        ) : <p className="rs-cmp-none">これより前の{exam.grade}の本番レベル模試の成績はありません。</p>}
      </section>

      {/* ---- 中 ---- */}
      <section className="rs-col">
        <div className="rs-pill rs-pill-orange">得点の分布（三教科）{pastK3 && <small className="rs-pill-note">県全体（{pastWhen(past!)}実施・中3 {pastN(past!, 'k3')}人）</small>}</div>
        {pastK3
          ? <ScoreDist bins={pastDistBins(past!, 'k3', k3.score)} label="三教科の県全体の得点の分布" />
          : <ScoreDist bins={scoreBinsOf(totals3, k3.score, k3.max, 15)} label="三教科の得点の分布" />}
        <div className="rs-pill rs-pill-blue">教科のバランス</div>
        <Balance stats={stats} row={row} keys={keys} />
        <table className="rs-q">
          <colgroup><col className="rs-q-c1" /><col /><col className="rs-q-c3" /><col className="rs-q-c3" /><col className="rs-q-c5" /><col className="rs-q-c6" />{showRef && <col className="rs-q-c6" />}</colgroup>
          <thead><tr><th colSpan={2} className="rs-q-title">設問別得点</th><th>配点</th><th>得点</th><th>得点率</th><th>{anyOutside ? '塾平均' : '平均'}</th>{showRef && <th>県平均</th>}</tr></thead>
          <tbody>
            {keys.map((k) => subjectOf(exam, k).questions.map((q, i) => {
              const taken = row.sub[k] != null;
              const score = r.scores[k]?.[i];
              const rate = taken ? (score ?? 0) / q.max : null;
              const avg = (stats.overall.questionMean[k][i] ?? 0) / q.max;
              const n = subjectOf(exam, k).questions.length;
              return (
                <tr key={`${k}${i}`} className={i === 0 ? 'rs-q-first' : ''}>
                  {i === 0 && <th rowSpan={n}>{SUBJECT_NAMES[k]}</th>}
                  <td className="rs-q-topic">{i + 1}.{q.topic || `大問${i + 1}`}</td>
                  <td>{q.max}</td>
                  <td>{taken ? score ?? 0 : ''}</td>
                  <td className={`rs-q-rate${rate != null && rate < avg ? ' low' : ''}`}>{rate == null ? '' : `${Math.round(rate * 100)}%`}</td>
                  <td>{stats.overall.sub[k] ? `${Math.round(avg * 100)}%` : ''}</td>
                  {showRef && (() => {
                    if (own(k)) return <td>{stats.overall.sub[k] ? `${Math.round(avg * 100)}%` : ''}</td>;
                    const c = pq?.[k]?.[i];
                    if (c === 'skip') return null;
                    return <td rowSpan={c ? c.span : 1}>{c ? `${c.rate}%` : ''}</td>;
                  })()}
                </tr>
              );
            }))}
          </tbody>
        </table>
      </section>

      {/* ---- 右 ---- */}
      <section className="rs-col">
        <div className="rs-h">教科別偏差値推移</div>
        <table className="rs-trend">
          <thead><tr><th></th>{cols.map((k) => <th key={k}>{SHORT_NAME[k]}</th>)}</tr></thead>
          <tbody>
            {padRows(trend, 4).map((t, i) => (
              <tr key={t?.key ?? `pad${i}`} className={t?.current ? 'rs-cur' : ''}>
                <th>{t ? trendLabel(t) : ''}</th>
                {cols.map((k) => <td key={k}>{t ? f1(t.dev[k]) : ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <TrendLines trend={trend} keys={cols} />
        <div className="rs-pill rs-pill-pink">偏差値の分布（三教科）</div>
        <DevDist bins={devBinsOf(devs, k3.dev)} label="三教科の偏差値の分布" />
      </section>

      <footer className="rs-foot">
        {anyOutside
          ? `平均点・偏差値は${exam.outside?.source || '県全体の模試'}の平均点・標準偏差で換算した参考値（中3と同じ基準。偏差値は25.0〜75.0）。順位(塾内)・設問別の塾平均・偏差値の分布は、この回を受けた智翔館の${exam.grade}生（三教科 ${k3.rankN}人）。`
          : `平均点・偏差値・順位・分布は、この回を受けた智翔館の${exam.grade}生の中でのもの（三教科 ${k3.rankN}人）。`}
        得点率が平均より低い設問は赤字。{prev && `前回は${prev.name}。`}
        {past && `県内順位(推定)${pastK3 ? '・得点の分布' : ''}は、同じ問題を${pastLabel}${pastN(past, 'k3')}人（${past.label}）の集計による目安。${pq ? `設問別の県平均は${past.questionsSource}。` : ''}`}
        {past && (() => {
          const self = keys.filter((k) => !pastUses(exam, past, k));
          return self.length ? `${self.map((k) => SUBJECT_NAMES[k]).join('・')}は問題が資料と違うので、平均点・偏差値・母数はこの回の智翔館の受験者のもの。` : '';
        })()}
        {past && shiftNote(exam, past)}
      </footer>
    </article>
  );
}
