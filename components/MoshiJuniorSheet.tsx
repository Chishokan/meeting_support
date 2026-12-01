'use client';

// 中1・中2の特待生選抜テストの個人成績表（A4 横1枚。国語・英語・数学と三教科）。志望校判定は置かない（判定基準は中3の入試のもの）。
// 面談の画面（components/MoshiHonbanDetail.tsx）で見せる中身を、1枚に並べる：
//   上の段：表題・受験番号・氏名・所属・学年と成績のポイント ／ 今回の成績（得点・県平均・偏差値・偏差値グラフ・塾内順位・県内順位(推定)・前回との差）
//   下の段：設問別得点（得点率のグラフつき。塾平均は出さず県平均とくらべる）と教科のバランス ／ 県全体の得点の分布（三教科・国語・英語・数学）／ 教科別偏差値推移と偏差値の分布
// 設問別の県平均・県全体の分布・面談の画面（components/MoshiJuniorInterviewUI.tsx）で使う計算は juniorQuestionRows・juniorDists・seniorRates。
// 注には、基準にした資料の実施年月・学年は書かない。
// 偏差値・県内順位(推定)・県平均は中3と同じ基準（回に結んだ過去の実施データ。教科ごとの足す点も同じ。components/MoshiPast.tsx）。
// 前回は、この回より前の同じ学年の回（MoshiJuniorReportUI がその学年の回だけを渡す）。
// 数字の計算は lib/moshi/model.ts（reportFigures・trendRows・prevRecordFor・pointsOf）。

import { useMemo } from 'react';
import {
  JUNIOR_TEST_NAME, SUBJECT_NAMES, campusInfo, computeStats, devBinsOf, examKeys, pointsOf, prevRecordFor, reportFigures, scoreBinsOf, seniorBaseFor,
  subjectMax, subjectOf, trendRows,
  type Bin, type ExamStats, type Figure, type MoshiExam, type MoshiResult, type RowStat, type StatKey, type SubjectKey,
} from '@/lib/moshi/model';
import { pastMax, pastN } from '@/lib/moshi/pastData';
import { COLOR, NAME, ORDER } from './MoshiDetailParts';
import { Balance, DevDist, ScoreDist, TrendLines, f1, padRows, trendLabel } from './MoshiReportSheet';
import { pastDistBins, pastModeOf, pastOf, pastQuestionCells, pastRankText, pastUses } from './MoshiPast';

const SHORT_NAME: Record<StatKey, string> = { ja: '国語', en: '英語', ma: '数学', so: '社会', sc: '理科', k3: '3教科', k5: '5教科' };
export const DIST_NAME: Record<StatKey, string> = { ...SHORT_NAME, k3: '三教科', k5: '五教科' };

// 偏差値グラフの目盛り（面談の画面と同じ 25〜75）
const LO = 25, HI = 75;
const TICKS = [30, 35, 40, 45, 50, 55, 60, 65, 70, 75];
const pos = (v: number) => Math.max(0, Math.min(100, ((v - LO) / (HI - LO)) * 100));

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

/** 中3の同じ問題の回（seniorBaseFor）の、大問ごとの塾内の正解率（0〜1）。問題が資料と違う教科（数学）の県平均の欄に使う（中3の成績表と同じ値）。 */
export function seniorRates(exam: MoshiExam, exams: MoshiExam[], results: MoshiResult[]): Partial<Record<SubjectKey, number[]>> | undefined {
  const base = seniorBaseFor(exam, exams);
  if (!base) return undefined;
  const st = computeStats(base, results);
  const out: Partial<Record<SubjectKey, number[]>> = {};
  for (const k of examKeys(exam)) {
    if (!st.overall.sub[k]) continue;
    out[k] = subjectOf(base, k).questions.map((q, i) => (st.overall.questionMean[k][i] ?? 0) / q.max);
  }
  return out;
}

/** 設問別得点の1行。ref はくらべる県平均の得点率（0〜1）。cell は県平均の欄（'skip' は上の行にまとめてある）。 */
export type JrQRow = {
  k: SubjectKey; i: number; n: number; max: number; topic: string; taken: boolean;
  score: number | null; rate: number | null; ref: number | null; cell: { text: string; span: number } | 'skip';
};

/**
 * 中1・中2の設問別得点（塾平均は出さない）。県平均は中3と同じ：大問が資料と合う教科は資料の県平均（2つの大問で1行のときは同じ値）、
 * 資料をずらして使う教科（問題が違う教科。数学）は中3の同じ問題の回の塾内の正解率（refRates）。
 */
export function juniorQuestionRows(exam: MoshiExam, row: RowStat, refRates?: Partial<Record<SubjectKey, number[]>>): { rows: JrQRow[]; hasRef: boolean } {
  const past = pastOf(exam);
  const pq = pastQuestionCells(exam, past);
  const rows: JrQRow[] = [];
  for (const k of examKeys(exam)) {
    const qs = subjectOf(exam, k).questions;
    const taken = row.sub[k] != null;
    const cells = pq?.[k] ?? null;
    const shifted = !cells && !!past && pastModeOf(exam, past, k) === 'shift';
    let groupRate: number | null = null;
    qs.forEach((q, i) => {
      const score = taken ? row.r.scores[k]?.[i] ?? 0 : null;
      let ref: number | null = null;
      let cell: JrQRow['cell'];
      if (cells) {
        const c = cells[i];
        if (c === 'skip') { ref = groupRate; cell = 'skip'; }
        else { groupRate = c.rate / 100; ref = groupRate; cell = { text: `${c.rate}%`, span: c.span }; }
      } else {
        ref = shifted ? refRates?.[k]?.[i] ?? null : null;
        cell = { text: ref == null ? '' : `${Math.round(ref * 100)}%`, span: 1 };
      }
      rows.push({ k, i, n: qs.length, max: q.max, topic: q.topic, taken, score, rate: score == null ? null : score / q.max, ref, cell });
    });
  }
  return { rows, hasRef: rows.some((x) => x.ref != null) };
}

export type JrDist = { k: StatKey; f: Figure; usePast: boolean; bins: Bin[]; n: number; mean: number | null; rank: string };

/** 県全体の得点の分布（三教科・国英数）。資料を使う項目は県全体の分布と県内順位（推定）、使わない項目はこの回の智翔館の受験者の分布と塾内順位。 */
export function juniorDists(stats: ExamStats, row: RowStat): JrDist[] {
  const { exam } = stats;
  const past = pastOf(exam);
  const figs = reportFigures(stats, row);
  return (['k3', ...examKeys(exam)] as StatKey[]).map((k) => {
    const f = figs.find((x) => x.key === k)!;
    const usePast = !!past && pastUses(exam, past, k) && f.max === pastMax(past, k);
    const vals = k === 'k3'
      ? stats.rows.map((x) => x.total3).filter((v): v is number => v != null)
      : stats.rows.map((x) => x.sub[k as SubjectKey]).filter((v): v is number => v != null);
    return {
      k, f, usePast,
      bins: usePast ? pastDistBins(past!, k, f.score) : scoreBinsOf(vals, f.score, f.max, k === 'k3' ? 15 : 5),
      n: usePast ? pastN(past!, k) : vals.length,
      mean: usePast ? past!.mean[k] : (k === 'k3' ? stats.overall.total3?.mean : stats.overall.sub[k as SubjectKey]?.mean) ?? null,
      rank: usePast ? pastRankText(past, k, f.score, f.max) : (f.rank != null ? `${f.rank}位 / ${f.rankN}人` : ''),
    };
  });
}

export function JuniorReportSheet({ stats, statsList, row, devs3, refRates }: {
  stats: ExamStats; statsList: ExamStats[]; row: RowStat;
  /** 受験者みんなの三教科の偏差値（dev3List。何枚も印刷するときに1回だけ計算する） */
  devs3?: number[];
  /** 中3の同じ問題の回の大問ごとの正解率（seniorRates）。問題が資料と違う教科の県平均の欄に出す */
  refRates?: Partial<Record<SubjectKey, number[]>>;
}) {
  const { exam } = stats;
  const r = row.r;
  const keys: SubjectKey[] = useMemo(() => examKeys(exam), [exam]);
  const cols: StatKey[] = useMemo(() => [...keys, 'k3'], [keys]);
  // 今回の成績の並び（面談の画面と同じ：3科合計・英語・数学・国語）
  const order = useMemo(() => ORDER.filter((k) => cols.includes(k)), [cols]);
  const figs = useMemo(() => reportFigures(stats, row), [stats, row]);
  const fig = (k: StatKey) => figs.find((f) => f.key === k)!;
  const k3 = fig('k3');
  const anyOutside = cols.some((k) => fig(k).outside);
  const trend = useMemo(() => trendRows(statsList, exam, r), [statsList, exam, r]);
  const prev = useMemo(() => prevRecordFor(statsList, [], exam, r), [statsList, exam, r]);
  // 成績のポイント：合計は三教科（pointsOf の「五教科」の欄に三教科を入れる）
  const now: Partial<Record<StatKey, { score: number | null; dev: number | null }>> = Object.fromEntries(cols.map((k) => [k, { score: fig(k).score, dev: fig(k).dev }]));
  now.k5 = now.k3;
  const points = pointsOf(now, prev?.stats ?? null, k3.mean);
  const past = pastOf(exam);
  const qrows = useMemo(() => juniorQuestionRows(exam, row, refRates), [exam, row, refRates]);
  const devs = useMemo(() => devs3 ?? dev3List(stats), [devs3, stats]);
  const meanWord = anyOutside ? '県平均' : '平均';
  const dists = useMemo(() => juniorDists(stats, row), [stats, row]);

  return (
    <article className="rs-sheet rs-jr">
      {/* ---- 上の段 ---- */}
      <div className="rs-jr-top">
        <section className="rs-col">
          <header className="rs-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="rs-logo" src="/moshi/logo.png" alt="智翔館" />
            <div className="rs-title">{JUNIOR_TEST_NAME}</div>
          </header>
          <div className="rs-ym">{exam.grade}　{ym(exam) || exam.name}</div>
          <dl className="rs-info rs-jr-info">
            <dt>受験番号</dt><dd>{r.examNo}</dd>
            <dt>氏名</dt><dd className="rs-name">{r.name}</dd>
            <dt>所属</dt><dd>智翔館 {campusInfo(r.campus)?.label ?? r.campus}（{exam.grade}）</dd>
          </dl>
          <ul className="rs-points rs-jr-points">
            {points.strong.length > 0 && <li><b>得意な教科</b>{points.strong.map((x) => `${SUBJECT_NAMES[x.key]} ${f1(x.dev)}`).join('・')}</li>}
            {points.weak.length > 0 && <li><b>のばしたい教科</b>{points.weak.map((x) => `${SUBJECT_NAMES[x.key]} ${f1(x.dev)}`).join('・')}</li>}
            {prev && <li><b>{prev.label}から上がった</b>{points.up.length ? points.up.map((x) => `${SUBJECT_NAMES[x.key]} +${x.diff.toFixed(1)}`).join('・') : 'なし（＋1.0 以上）'}</li>}
            {prev && <li><b>{prev.label}から下がった</b>{points.down.length ? points.down.map((x) => `${SUBJECT_NAMES[x.key]} ${x.diff.toFixed(1)}`).join('・') : 'なし（−1.0 以下）'}</li>}
            {points.vsMean != null && <li><b>3教科と{meanWord}</b>{points.vsMean >= 0 ? `${meanWord}より ${points.vsMean.toFixed(1)}点 上` : `${meanWord}まで あと ${(-points.vsMean).toFixed(1)}点`}</li>}
          </ul>
        </section>

        <section className="rs-col">
          <div className="rs-pill rs-pill-orange rs-jr-pill">今回の成績</div>
          <table className="rs-now">
            <colgroup>
              <col className="rs-now-c1" /><col className="rs-now-c2" /><col className="rs-now-c3" /><col className="rs-now-c4" /><col />
              <col className="rs-now-c6" />{past && <col className="rs-now-c7" />}{prev && <col className="rs-now-c8" />}{prev && <col className="rs-now-c9" />}
            </colgroup>
            <thead>
              <tr>
                <th>教科</th><th>得点</th><th>{meanWord}</th><th>偏差値</th>
                <th className="rs-now-g">
                  <div>偏差値グラフ{prev && <small>　｜は前回（{prev.label}）</small>}</div>
                  <div className="rs-now-scale">{TICKS.map((t) => <span key={t} style={{ left: `${pos(t)}%` }}>{t}</span>)}</div>
                </th>
                <th>順位（塾内）</th>
                {past && <th>県内順位（推定）</th>}
                {prev && <th>前回（{prev.label}）<br /><small>得点・偏差値</small></th>}
                {prev && <th>偏差値の差</th>}
              </tr>
            </thead>
            <tbody>
              {order.map((k) => {
                const f = fig(k);
                const pd = prev?.stats[k]?.dev ?? null;
                const diff = pd == null || f.dev == null ? null : Math.round((f.dev - pd) * 10) / 10;
                return (
                  <tr key={k} className={k === 'k3' ? 'rs-now-total' : ''}>
                    <th>{NAME[k]}</th>
                    <td><b>{f.score ?? '—'}</b><small> 点 / {f.max}点</small></td>
                    <td>{f.mean != null ? f1(f.mean) : '—'}<small> 点</small></td>
                    <td className="rs-now-dev">{f1(f.dev) || '—'}</td>
                    <td className="rs-now-g">
                      <div className="rs-track">
                        {TICKS.map((t) => <i key={t} style={{ left: `${pos(t)}%` }} className={t === 50 ? 'rs-50' : ''} />)}
                        {f.dev != null && <div className="rs-tbar" style={{ width: `${pos(f.dev)}%`, background: COLOR[k] }} />}
                        {pd != null && <b className="rs-tprev" style={{ left: `${pos(pd)}%` }} />}
                      </div>
                    </td>
                    <td>{f.rank != null ? <><b>{f.rank}</b><small> 位 / {f.rankN}人</small></> : '—'}</td>
                    {past && <td>{(pastUses(exam, past, k) && pastRankText(past, k, f.score, f.max)) || '—'}</td>}
                    {prev && <td>{prev.stats[k]?.score ?? '—'}<small> 点・</small>{f1(pd) || '—'}</td>}
                    {prev && <td className={`rs-now-diff ${diff == null ? '' : diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff == null ? '—' : diff === 0 ? '±0.0' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      {/* ---- 下の段・左：設問別得点と教科のバランス ---- */}
      <section className="rs-col">
        <div className="rs-pill rs-pill-blue rs-jr-pill">設問別得点</div>
        <table className="rs-q rs-jr-q">
          <colgroup><col className="rs-q-c1" /><col /><col className="rs-q-c3" /><col className="rs-q-c3" /><col className="rs-q-c5" />{qrows.hasRef && <col className="rs-q-c6" />}<col className="rs-jr-q-g" /></colgroup>
          <thead><tr><th>教科</th><th>大問・分野</th><th>配点</th><th>得点</th><th>得点率</th>{qrows.hasRef && <th>県平均</th>}<th>得点率グラフ</th></tr></thead>
          <tbody>
            {qrows.rows.map((q) => {
              const low = q.rate != null && q.ref != null && q.rate < q.ref;
              return (
                <tr key={`${q.k}${q.i}`} className={q.i === 0 ? 'rs-q-first' : ''}>
                  {q.i === 0 && <th rowSpan={q.n}>{SUBJECT_NAMES[q.k]}<small className="rs-jr-q-sum">{q.taken ? `${row.sub[q.k]}/${subjectMax(exam, q.k)}` : '未受験'}</small></th>}
                  <td className="rs-q-topic">{q.i + 1}.{q.topic || `大問${q.i + 1}`}</td>
                  <td>{q.max}</td>
                  <td>{q.score ?? ''}</td>
                  <td className={`rs-q-rate${low ? ' low' : ''}`}>{q.rate == null ? '' : `${Math.round(q.rate * 100)}%`}</td>
                  {qrows.hasRef && q.cell !== 'skip' && <td rowSpan={q.cell.span}>{q.cell.text}</td>}
                  <td className="rs-jr-q-g">
                    <div className="rs-track rs-track-q">
                      {q.rate != null && <div className="rs-tbar" style={{ width: `${Math.round(q.rate * 100)}%`, background: low ? '#e0675a' : '#5b9bd5' }} />}
                      {q.ref != null && <b className="rs-tprev" style={{ left: `${Math.round(q.ref * 100)}%` }} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="rs-pill rs-pill-blue rs-jr-pill">教科のバランス<small className="rs-pill-note">満点に対する得点の割合</small></div>
        <div className="rs-jr-radar"><Balance stats={stats} row={row} keys={keys} /></div>
      </section>

      {/* ---- 下の段・中：県全体の得点の分布 ---- */}
      <section className="rs-col">
        <div className="rs-pill rs-pill-orange rs-jr-pill">県全体の得点の分布</div>
        {dists.map((d) => (
          <figure key={d.k} className="rs-jd">
            <figcaption>
              <b>{DIST_NAME[d.k]}</b>
              <span>{d.usePast ? '県平均' : '今回の平均'} {f1(d.mean)}点</span>
              {d.f.score != null && d.rank && <span className="rs-jd-me">{d.f.score}点：{d.usePast ? '県内' : '塾内'} {d.rank}</span>}
            </figcaption>
            <ScoreDist bins={d.bins} h={108} label={`${DIST_NAME[d.k]}の${d.usePast ? '県全体' : 'この回'}の得点の分布`} />
            {!d.usePast && <p className="rs-jd-src">この回の結果（智翔館 {d.n}人）</p>}
          </figure>
        ))}
      </section>

      {/* ---- 下の段・右：教科別偏差値推移と偏差値の分布 ---- */}
      <section className="rs-col">
        <div className="rs-pill rs-pill-green rs-jr-pill">教科別偏差値推移</div>
        <table className="rs-trend">
          <thead><tr><th></th>{cols.map((k) => <th key={k}>{SHORT_NAME[k]}</th>)}</tr></thead>
          <tbody>
            {padRows(trend, 3).map((t, i) => (
              <tr key={t?.key ?? `pad${i}`} className={t?.current ? 'rs-cur' : ''}>
                <th>{t ? trendLabel(t) : ''}</th>
                {cols.map((k) => <td key={k}>{t ? f1(t.dev[k]) : ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <TrendLines trend={trend} keys={cols} />
        <div className="rs-pill rs-pill-pink rs-jr-pill">偏差値の分布（三教科・塾内）</div>
        <DevDist bins={devBinsOf(devs, k3.dev)} label="三教科の偏差値の分布" />
      </section>

      <footer className="rs-foot">
        {anyOutside
          ? `平均点・偏差値は県全体の模試の平均点・標準偏差で換算した参考値（偏差値は25.0〜75.0）。順位（塾内）・偏差値の分布は、この回を受けた智翔館の${exam.grade}生（三教科 ${k3.rankN}人）。`
          : `平均点・偏差値・順位・分布は、この回を受けた智翔館の${exam.grade}生の中でのもの（三教科 ${k3.rankN}人）。`}
        {qrows.hasRef && '得点率が県平均より低い設問は赤（得点率グラフの縦線は県平均）。'}
        {past && '県内順位（推定）は、県全体の得点の分布から出した目安。'}
        {prev && `前回は${prev.name}。`}
      </footer>
    </article>
  );
}
