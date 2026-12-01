// 成績管理「成績表・面談」マニュアルの写真用の架空のデータ（実在の生徒ではない）を .data/moshi.json に作る。
//   node --experimental-strip-types docs/manual/seiseki/report-seed.mjs（配点・参考データは lib/moshi から読む）
// 回：2026 本番レベル模試 7月・11月（5教科とも入力済み）、県一斉模試 2026年10月（取り込み済みの想定）。
// 名簿：4校舎 × 6人（氏名は架空）。日野校 0006 は11月を受験していない（未受験の見え方）。
// 11月の回には、参考データ（第2回 長崎県一斉模試 2026年10月）の平均点・標準偏差・判定基準と、過去の実施データを結んでおく。
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_BELONGINGS, DEFAULT_JUDGE_OPTIONS, DEFAULT_NOTES, DEFAULT_SCHEDULE, DEFAULT_SUBJECTS, STAT_KEYS, SUBJECT_KEYS, emptyOutside } from '../../../lib/moshi/model.ts';
import { REFERENCES } from '../../../lib/moshi/reference.ts';

const REF = REFERENCES[0];
const CHOICES = ['518-01', '520-01', '519-02', '519-01', '588-30'];
const CAP = { '518-01': 280, '520-01': 240, '519-02': 80, '519-01': 200, '588-30': 80 };
const judges = CHOICES.map((code) => {
  const s = REF.schools.find((x) => x.ref === code);
  return { code, ref: s.ref, refName: s.name, rule: s.rule, bDev: s.bDev, bScore: s.bScore, capacity: CAP[code] };
});

const base = (id, name, date) => ({
  id, name, grade: '中3', date,
  subjects: DEFAULT_SUBJECTS, schedule: DEFAULT_SCHEDULE, belongings: DEFAULT_BELONGINGS, notes: DEFAULT_NOTES, venues: {},
  outside: emptyOutside(), judges: [], judgeOptions: { ...DEFAULT_JUDGE_OPTIONS },
  createdAt: '2026/06/20 09:00', createdBy: '智翔 花子', updatedAt: '', updatedBy: '',
});
const jul = base('exam-2026-07', '2026 本番レベル模試 7月', '2026-07-19');
jul.outside = { source: REF.label, n: 1800, mean: { ...REF.mean }, sd: { ...REF.sd } };
jul.judges = judges;
const nov = base('exam-2026-11', '2026 本番レベル模試 11月', '2026-11-22');
nov.outside = { source: '長崎県統一模試 秋期模試 2023年10月（全県）', n: 1000, mean: { ja: 55.4, en: 54.5, ma: 36.3, so: 51.8, sc: 46.7, k3: 145.9, k5: 244.8 }, sd: { ja: 18.2, en: 21.7, ma: 15.0, so: 17.2, sc: 18.0, k3: 48.6, k5: 79.3 }, ref: 'shuki-2023-10' };
nov.judges = judges;

const CAMPUSES = ['日野校', '大野校', '日宇校', '駅前校'];
const GIVEN = [
  ['一郎', '二葉', '三郎', '四季', '五月', '六花'],
  ['春斗', '夏美', '秋人', '冬花', '朝陽', '夕奈'],
  ['大地', '空', '海斗', '凪', '陽向', '紬'],
  ['蓮', '葵', '湊', '結衣', '颯', '心春'],
];
let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const qScore = (max, a) => clamp(Math.round(max * (a + (rnd() - 0.5) * 0.35)), 0, max);

const results = [];
const kenitsu = [];
CAMPUSES.forEach((campus, ci) => {
  GIVEN[ci].forEach((g, i) => {
    const examNo = String(i + 1).padStart(4, '0');
    const name = `智翔　${g}`;
    const gender = i % 2 ? '女' : '男';
    const ability = 0.28 + rnd() * 0.5;
    const tilt = Object.fromEntries(SUBJECT_KEYS.map((k) => [k, (rnd() - 0.5) * 0.2]));
    const ch = [CHOICES[Math.floor(clamp(ability < 0.48 ? 3 + rnd() * 2 : ability < 0.63 ? 1 + rnd() * 2 : rnd() * 2, 0, 4.99))], CHOICES[4], '', ''];
    if (ch[0] === ch[1]) ch[1] = CHOICES[3];
    for (const [exam, grow, absent] of [[jul, -0.06, false], [nov, 0, campus === '日野校' && i === 5]]) {
      const scores = {};
      for (const k of SUBJECT_KEYS) {
        const qs = exam.subjects.find((s) => s.key === k).questions;
        scores[k] = qs.map((q) => (absent ? null : qScore(q.max, clamp(ability + tilt[k] + grow, 0.05, 0.98))));
      }
      results.push({
        id: `manual-${exam.id}-${campus}-${examNo}`, examId: exam.id, campus, examNo, name, gender,
        choices: ch, scores, comment: '', absent,
        createdAt: '2026/07/01 09:00', createdBy: '智翔 花子', updatedAt: '', updatedBy: '',
      });
    }
    // 県一斉模試 2026年10月（業者の値の想定：偏差値・県内順位は県全体）
    const stats = {};
    let k3 = 0; let k5 = 0;
    for (const k of SUBJECT_KEYS) {
      const s = clamp(Math.round(100 * (ability + tilt[k] - 0.03 + (rnd() - 0.5) * 0.12)), 0, 100);
      stats[k] = { score: s };
      k5 += s; if (k === 'ja' || k === 'en' || k === 'ma') k3 += s;
    }
    stats.k3 = { score: k3 }; stats.k5 = { score: k5 };
    for (const k of STAT_KEYS) {
      const dev = Math.round(clamp(50 + (10 * (stats[k].score - REF.mean[k])) / REF.sd[k], 25, 75) * 10) / 10;
      const z = (dev - 50) / 10;
      const rank = Math.max(1, Math.round(4200 * (1 - 1 / (1 + Math.exp(-1.7 * z)))));
      stats[k] = { score: stats[k].score, dev, rank };
    }
    const d5 = stats.k5.dev;
    const judgeFor = (code) => {
      const s = REF.schools.find((x) => x.ref === code);
      const diff = d5 - s.bDev;
      const j = diff >= 3 ? 'A' : diff >= 0 ? 'B' : diff >= -3 ? 'C' : diff >= -6 ? 'D' : 'E';
      const prob = { A: '80%', B: '65%', C: '50%', D: '35%', E: '20%' }[j];
      return { code, name: s.name, judge: j, prob };
    };
    kenitsu.push({
      examId: 'ken-2026-10-18', examName: '長崎県一斉模試 2026年10月', date: '2026-10-18', campus, examNo, gender,
      naishin: String(clamp(Math.round(20 + ability * 22), 15, 45)),
      stats,
      choices: [judgeFor(ch[0]), judgeFor(ch[1]), { code: '', name: '', judge: '', prob: '' }, { code: '', name: '', judge: '', prob: '' }],
    });
  });
});

mkdirSync('.data', { recursive: true });
writeFileSync('.data/moshi.json', JSON.stringify({ exams: [jul, nov], results, kenitsu }, null, 2));
console.log('exams 2, results', results.length, 'kenitsu', kenitsu.length);
