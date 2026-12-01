'use client';

// 成績管理：中1・中2の特待生選抜テストの成績表・順位表（/moshi/junior/report）。中3の「成績表・順位表」（/moshi/report）と同じく1つの画面で、
// タブで順位表・平均点・個人成績表を切り替える（左のメニューも中3と同じく1つ。前の /moshi/junior/rank はここへ移る）。
// 学年（中1／中2）を選んで、その学年の回だけを出す（中3の成績表・順位表には中1・中2の回は出ない）。
//   順位表：3教科合計の高い順。［得点（平均点）］と［偏差値］の切り替え・印刷・CSV（中3と同じ部品。MoshiReportUI.tsx の RankTab）
//   平均点：全体と校舎ごとの平均点、大問ごとの平均得点率（AvgTab）
//   個人成績表：生徒を選んで、1人1枚（A4 横）で印刷する（components/MoshiJuniorSheet.tsx。志望校判定は無し）
// 偏差値・県内順位（推定）・設問別の県平均は中3と同じ基準（回に結んだ過去の実施データ。教科ごとの足す点も同じ）。

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { computeStats } from '@/lib/moshi/model';
import { JuniorReportSheet, dev3List, seniorRates } from './MoshiJuniorSheet';
import { AvgTab, CardsTab, RankTab } from './MoshiReportUI';
import { EMPTY_EXAMS, ExamCampusBar, GradeSeg, NO_KEN, PageHead, StateNote, useExamCampus, useJuniorGrade, useMoshiData } from './MoshiShared';

type Tab = 'rank' | 'avg' | 'cards';

export default function MoshiJuniorReportUI({ name }: { name: string }) {
  const { state, reload } = useMoshiData();
  const { grade, pickGrade } = useJuniorGrade();
  const allExams = state.status === 'ready' ? state.exams : EMPTY_EXAMS;
  const exams = useMemo(() => allExams.filter((e) => e.grade === grade), [allExams, grade]);
  const results = state.status === 'ready' ? state.results : [];
  const { exam, examId, campus, pickExam, pickCampus } = useExamCampus(exams, { allowAll: true, withData: results });
  const statsList = useMemo(() => exams.map((e) => computeStats(e, results)), [exams, results]);
  const stats = statsList.find((s) => s.exam.id === examId) ?? null;
  const [tab, setTab] = useState<Tab>('rank');
  const devs3 = useMemo(() => (stats && tab === 'cards' ? dev3List(stats) : []), [stats, tab]);
  // 問題が資料と違う教科（数学）の設問別の県平均は、中3の同じ問題の回の正解率（中3の成績表と同じ）
  const refRates = useMemo(() => (exam && tab === 'cards' ? seniorRates(exam, allExams, results) : undefined), [exam, allExams, results, tab]);
  const head = (
    <PageHead
      title="特待生選抜テスト（中1・中2）｜成績表・順位表"
      desc="中1・中2の順位表・平均点・個人成績表（1人1枚）を画面で見て、印刷やCSVで出します。"
      name={name}
    />
  );
  const gradeBar = (
    <div className="ms-toolbar ms-noprint ms-junior-bar">
      <GradeSeg grade={grade} onGrade={pickGrade} />
      <span className="ms-fine">国語・英語・数学の3教科。中3の成績表・順位表とは別です。</span>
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
          <div className="ms-note">
            <p>{grade}の特待生選抜テストの回がまだありません。</p>
            <p><Link href="/moshi/junior">成績入力（中1・中2）</Link>で{grade}の回を作って、得点を入れてください。</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ms">
      {head}
      <div className="ms-body">
        {gradeBar}
        <ExamCampusBar exams={exams} examId={examId} campus={campus} onExam={pickExam} onCampus={pickCampus} allowAll />
        <div className="ms-toolbar ms-noprint">
          <div className="ms-seg" role="tablist">
            <button type="button" className={tab === 'rank' ? 'on' : ''} onClick={() => setTab('rank')}>順位表</button>
            <button type="button" className={tab === 'avg' ? 'on' : ''} onClick={() => setTab('avg')}>平均点</button>
            <button type="button" className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>個人成績表</button>
          </div>
          <span className="ms-muted">全校舎の受験者 {stats.entered}人（3教科そろった人 {stats.complete}人）</span>
        </div>
        {tab === 'rank' && <RankTab stats={stats} campus={campus} />}
        {tab === 'avg' && <AvgTab stats={stats} />}
        {tab === 'cards' && (
          <CardsTab
            stats={stats} statsList={statsList} campus={campus} kenitsu={NO_KEN}
            sheet={(row) => <JuniorReportSheet stats={stats} statsList={statsList} row={row} devs3={devs3} refRates={refRates} />}
          />
        )}
      </div>
    </div>
  );
}
