// 실전특강 평가 계산(순수 함수, DB 없음). 셈 방식은 둘이고 과정마다 고른다(class.rules).
//   ① 기본(규칙 줄이 없는 과정, 아래 RULES_DEF) = 지금 쓰시는 사이트 · 구성 정리 문서(원장님 결정 12-24, 항목 186): 모의 50 · 테스트 20 · 과제 10 · 출결 5 · 교재 5 · 태도 5 · 적극성 5,
//      모의 = 과목마다, 적극성 = 발표 1회 5점, 테스트 = 위클리테스트 평균, 노트 미흡 1회 −2.
//      빈 테스트 · 모의(등급이면 적극성도)는 빼고 남은 비율로 셈하고(빈 과제는 B — lib/week_default.ts 가 셈 전에 채움. 그 수업에 아무 기록도 없으면 빼고 셈), 넣은 값이 하나도 없는 과목은 과목째 뺀다(발표 횟수는 비어도 0점).
//   ② 엑셀 기록표 방식(sheetWay — 셈 방식 셋이 모두 avg · grade · review) = 원장님 기록표(화면 짜임 '실전특강' 7절, D1~D10): 빈 항목은 0점(테스트 · 과제는 아님, 아래). 시험 대조 = tests/server/class_sheet_compare_test.ts.
// 학생 × 과목마다 항목 점수를 내고 비율(평가 설정에서 바꿈)로 더한다.
//   출결 = max(0, 100 − 5×결석 수업 − 2×지각 수업) · 교재 = max(0, 100 − 5×미지참 수업) — 수업마다 셈(한 주에 같은 과목 수업이 둘이고 둘 다 결석이면 두 번. 원장님 결정 12-28) · 태도 = max(0, 100 − 3×지적 횟수)(총괄 결정 12-20 — 짜임 8-2 D3 '한 주 한 과목 1회'를 바꿈)
//   과제 = 넣은 칸의 A5·B3·C1·D0 평균 × 20 · 적극성 = 넣은 칸의 0~5점(전에 든 A5·B3·C1) 평균 × 20(D1) · 테스트 = 그 과목 복습 테스트(class.review_scores, D2)와 수업마다 테스트 점수(records.test)를 한 번씩 같은 무게로 평균(원장님 답 12-31)
//     — 세 항목 모두 lib/week_score.ts(주간 기록 화면과 같은 함수, 화면끼리 숫자가 같게).
//   모의 = 시험 회차마다 환산 ÷ 그 회 만점 × 100(만점 200 이면 ÷ 2)의 평균을 세 과목에 같게(D4·D5)
// 과정 설정 셈 방식(총괄 결정 12-19): mock_mode subject = 과목마다 그 과목 칸(모의고사 과목 칸 이름 = 과목 이름) 원점수 ÷ 만점 × 100 의 본 회 평균,
//   act_mode count = 발표 횟수(records.act) × 5, 최대 100, test_mode week = 수업마다 테스트 칸(records.test, 0~100) 가운데 넣은 칸 평균(빈칸 = 안 봄 — 평균에서 뺌).
//   과제 환산은 평가 설정 hw_scale(기본 A 100 · B 60 · C 20 · D 0 = 기록표 A5 · B3 · C1 × 20).
//   **빈 항목은 0점**(② 에서만 — D6, 기록표 IFERROR(...,0)). 둘은 다르다: 과제는 석차에 드는 학생이면 B(총괄 결정 01-01), 테스트는 그 과목에 본 점수가 하나도 없으면 0점이 아니라 그 몫을 빼고 남은 비율로(①과 같음, 원장님 12-31 '아예 안 본 것으로', 총괄 결정 01-01 — 기록표와 일부러 다름).
//   '빼기' 표시한 회(복습 테스트 회·시험 회)는 평균에서 뺀다. 남는 테스트가 없으면 안 본 것과 같다.
//   비율 합이 100 이 아니면(설정에서 바꾼 경우) 넣은 비율 합으로 나눠 100점 기준으로 맞춘다.
//   결석 5 · 지각 2 · 교재 5 · 태도 3 · 발표 5 는 기본값이고 과정 · 학기마다 바꿀 수 있다(points, 0048).
//   노트 감점 = 설정값 × 노트 미흡 횟수(기록표에 없음 — 기본 2).
// 최종 = 수학 과목 종합 평균(과학 과목 점수가 있으면 수학:과학 비율). 석차 = 같은 점수 같은 석차(D8).
// 옮겨 온 횟수(class.carried_counts, 0051): 날짜를 모르는 지난 결석 · 지각 · 교재 미지참 · 태도 지적 — 위 횟수에 더해 셈한다(기록 엑셀의 출결 · 교재 · 태도 점수 식과 같음. 총괄 결정 12-28). 경보에는 넣지 않는다.
// 주(주차) = 같은 주차 이름의 수업들(비면 날짜) — 노트 미흡의 주별 합과 경보(lib/weekly_alerts.ts)의 주에 쓴다. 출결·교재·태도는 주가 아니라 수업마다 센다.

import { R9, rankAmong as rankOf } from "./round1.ts";
import { CAR_FILLED, FILLED, REV_FILLED } from "./week_has.ts";
import { actPoint, actScore, hwScore, reviewScore } from "./week_score.ts";

/** 규칙 줄(class.rules)이 없는 과정의 기본값 = 구성 정리 문서(항목 186). 줄은 평가 설정에서 [저장]할 때 모든 칸을 적어 생긴다(DB 칸 기본값은 옛 값이지만 쓰이지 않음) */
export const RULES_DEF = {
  mock_default: {} as Record<string, number>, cat_weights: { 수학: 60, 과학: 40 }, weights: { att: 5, book: 5, beh: 5, hw: 10, act: 5, test: 20, mock: 50 },
  hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, points: { abs: 5, late: 2, book: 5, beh: 3, act: 5 }, review_n: 2, mock_mode: "subject", act_mode: "count", test_mode: "week", alert: { drop: 15, gap: 20, rep: 2, days: 7 },
};
/** 감점 · 가점(0048): 정하지 않은 칸은 고정값(RULES_DEF.points) — 결석 · 지각 · 교재 미지참은 수업 1번, 태도 지적 1회, 발표 1회 */
export function pointsOf(p: unknown): Points {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(RULES_DEF.points).map(([k, d]) => [k, o[k] == null || o[k] === "" ? d : Number(o[k])])) as Points;
}
export type Points = typeof RULES_DEF.points;
/** 셈 방식 셋이 모두 엑셀 기록표 방식인가(빈 발표 · 모의 0점). 하나라도 바꾸면 빈 항목은 빼고 셈한다. 본 점수가 없는 테스트는 어느 쪽이든 뺀다 */
export const sheetWay = (r: { mock_mode?: string; act_mode?: string; test_mode?: string }): boolean => r.mock_mode !== "subject" && r.act_mode !== "count" && r.test_mode !== "week";

/** 화면 · 리포트 글의 테스트 이름 */
export const testWord = (r: { test_mode?: string }): string => r.test_mode === "week" ? "위클리테스트" : "테스트"; // 뒤쪽은 복습 테스트와 수업마다 점수를 함께 평균한 값이라 '복습 테스트'로 적지 않는다

export interface Rules {
  weights: Record<string, number>; hw_scale: Record<string, number>; note_penalty: number; cat_weights: Record<string, number>;
  mock_mode?: string; act_mode?: string; test_mode?: string;
  /** 감점 · 가점(없으면 고정값) */
  points?: Partial<Points> | null;
}
export interface Subject { id: number; name: string; category: string; sort: number }
export interface Session { id: number; on_date: string; start_t: string; week_label: string }
export interface Rec {
  session_id: number; student_id: string; subject_id: number | null;
  att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act_g: string | null;
  /** 발표(act_mode count = 횟수 · grade = 0~5점) · 수업마다 테스트 점수 */
  act?: number | null; test?: number | null;
  /** 기록 줄이 없어 기본값(과제 B)으로만 든 줄(lib/week_default.ts) — 점수에는 들지만 기록 수(nrec) · 기록 있음(noWeek)에는 세지 않는다 */
  auto?: boolean;
}
/** 복습 테스트 한 칸(점수 셈은 week_score.ts reviewScore — 적은 점수만, 비었거나 전에 빼기 · 미응시로 둔 칸은 안 본 것, 셀 것이 없으면 null) */
export interface Review { student_id: string; subject_id: number; no: number; score: number | null; state: string }
/** 시험 회차의 학생 값(lib/exam_calc.ts examOf): 'skip' = 빼기 회, null = 안 본 회 */
export interface ExamIn { rounds: number[]; of: (round: number, studentId: string) => { math: number | null; sci: number | null; comp: number; part?: string[] | null; areas?: Record<string, number>; even?: number; full?: number } | "skip" | null;
  /** 이 학기 기간에 본 모의고사가 한 회도 없음 — 기록표 방식(빈 항목 0점)이어도 모의 몫을 빼고 셈(원장님 12-31) */
  none?: boolean;
  /** 봤지만 환산 비율이 잘못돼 환산이 없는 회(비율 오류) */
  badOf?: (round: number, studentId: string) => boolean;
  /** 환산이 없는 회(수학을 아무도 넣기 전)의 과목 칸 100점 — mock_mode subject 만 읽는다 */
  areasOf?: (round: number, studentId: string) => Record<string, number> | null }
/** 옮겨 온 횟수 한 줄(학생 × 과목) */
export interface Carried { student_id: string; subject_id: number; abs: number; late: number; book: number; beh: number }
export interface Input {
  rules: Rules; subjects: Subject[]; sessions: Session[]; students: { student_id: string; name: string; name_no: number }[];
  records: Rec[]; reviews: Review[]; exam: ExamIn;
  /** 옮겨 온 횟수(없으면 안 보냄) */
  carried?: Carried[];
  /** 학생이 듣는 과목(그 학생이 있었던 반의 시간표 칸). 기록이 하나도 없어도 이 과목들은 0점 항목으로 계산한다(기록표의 과목 시트) */
  subjectsOf: (studentId: string) => number[];
}

export interface Comp {
  attendance: number; textbook: number; attitude: number; activity: number | null; homework: number | null; test: number | null; mock: number | null;
  /** behN = 태도 지적 횟수(점수에서 되돌려 세지 않게 횟수 그대로 — 1회에 빼는 점수는 기준마다 다름) */
  nt: number; ded: number; total: number; actN: number; behN: number;
  /** 옮겨 온 횟수(0 이 아닐 때만). 위 점수와 behN 에 이미 더해져 있다 */
  car?: { abs: number; late: number; book: number; beh: number };
  /** 비율에서 뺀 항목(값이 없는 항목). 엑셀 기록표 방식에서는 본 점수가 없는 테스트와, 학기에 시험이 없을 때의 모의뿐 */
  off: string[];
}
/** round = 시험 회차 번호. math·sci = 그 회 수학·과학 백분율, comp = 환산(200). part = 빈 칸(미응시·빈칸) 이름 · full = 그 회 환산 만점(200 이 아닐 때만) */
export interface Trend { round: number; math: number | null; sci: number | null; comp: number; part?: string[]; full?: number }
export interface Row {
  student_id: string; name: string; name_no: number; comp: Record<number, Comp>; sub: Record<number, number>;
  math: number | null; sci: number | null; final: number | null; weak: number | null; rank: number;
  note: number; ntM: number; ntS: number; ntBy: { m: Record<number, number>; s: Record<number, number> };
  /** act = 과목 적극성 점수(0~100) 평균 */
  agg: { att: number | null; hw: number | null; test: number | null; act: number };
  trend: Trend[]; raw: Record<number, Record<number, number>>; mockMath: number | null; mockSci: number | null; mockRecent: number | null;
  /** 모의 몫(100점 기준 회 평균, 세 과목 공통) */
  mock100: number;
  mockPart: number[];
  /** 그 학기(upto 까지) 이 학생이 넣은 기록 수 = 주간 기록 줄(셈에 들어간 줄 — 출석만 넣은 줄도 셈) + 복습 테스트 칸 + 옮겨 온 횟수 줄 + 본 모의고사 회(빼기 회 제외). 0 = 기록 없음:
   *  점수는 그대로 셈하지만 석차 · 반 통계(list · st)에서 빠지고 화면은 '기록 없음'(총괄 12-23 — 감점식이라 빈 학생이 20.0 으로 보이던 것) */
  nrec: number;
}
export interface Week { no: number; label: string; from: string; to: string }

export const mean = (a: number[]): number | null => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const nums = (a: (number | null)[]): number[] => a.filter((v): v is number => v != null);
const MATH = "수학", SCI = "과학";
/** 비율을 더하는 차례 = 기록표 과목종합 산식 차례(출결·교재·태도·과제·적극성·복습·모의) — 같은 차례여야 소수 끝자리까지 같다 */
const ORDER: [keyof Comp, string][] = [["attendance", "att"], ["textbook", "book"], ["attitude", "beh"], ["homework", "hw"], ["activity", "act"], ["test", "test"], ["mock", "mock"]];

/** 같은 점수 같은 석차(1,1,3) */
export { rankOf };

/** 학기 수업을 주차로 묶는다. 주차 이름이 같으면 한 주, 비어 있으면 날짜마다 한 주. 날짜 순. */
export function weeksOf(sessions: Session[]): { weeks: Week[]; weekOf: Map<number, number> } {
  const byKey = new Map<string, Session[]>();
  for (const s of [...sessions].sort((a, b) => (a.on_date + a.start_t).localeCompare(b.on_date + b.start_t))) {
    const k = s.week_label.trim() || s.on_date;
    byKey.set(k, [...(byKey.get(k) ?? []), s]);
  }
  const weeks: Week[] = [], weekOf = new Map<number, number>();
  let no = 0;
  for (const [k, ss] of byKey) {
    no++;
    weeks.push({ no, label: k, from: ss[0].on_date, to: ss[ss.length - 1].on_date });
    for (const s of ss) weekOf.set(s.id, no);
  }
  return { weeks, weekOf };
}

/** attBy · bookBy 의 열쇠 = 수업(session_id) */
interface Acc { attBy: Map<number, number>; bookBy: Set<number>; beh: number; nt: number; ntBy: Map<number, number>; act: number[]; hw: string[]; actCnt: number; tests: number[]; car: Carried | null; any: boolean; /** 넣은 기록이 있음(기본값만 있는 줄은 아님) */ typed: boolean }
const newAcc = (): Acc => ({ attBy: new Map(), bookBy: new Set(), beh: 0, nt: 0, ntBy: new Map(), act: [], hw: [], actCnt: 0, tests: [], car: null, any: false, typed: false });

export function evaluate(inp: Input) {
  const { rules, subjects } = inp;
  const { weeks, weekOf } = weeksOf(inp.sessions);
  const subj = new Map(subjects.map((s) => [s.id, s]));
  const ids = new Set(inp.students.map((s) => s.student_id));
  const acc = new Map<string, Map<number, Acc>>();
  const take = (sid: string, sub: number) => {
    const bySub = acc.get(sid) ?? new Map<number, Acc>();
    acc.set(sid, bySub);
    const a = bySub.get(sub) ?? newAcc();
    bySub.set(sub, a);
    return a;
  };
  const recN = new Map<string, number>();
  for (const r of inp.records) {
    if (!ids.has(r.student_id) || r.subject_id == null || !subj.has(r.subject_id) || !weekOf.has(r.session_id)) continue;
    const n = weekOf.get(r.session_id)!, a = take(r.student_id, r.subject_id);
    if (!r.auto && FILLED(r)) recN.set(r.student_id, (recN.get(r.student_id) ?? 0) + 1); // 넣었다가 모두 비운 빈 줄은 기록이 아니다(lib/week_has.ts)
    if (r.att != null || r.book === true || r.beh != null || r.nt != null || r.hw != null || r.act_g != null || r.act != null || r.test != null) { a.any = true; if (!r.auto) a.typed = true; }
    if (r.att != null) a.attBy.set(r.session_id, Math.max(a.attBy.get(r.session_id) ?? 0, r.att === "결석" ? 2 : r.att === "지각" ? 1 : 0));
    if (r.book === true) a.bookBy.add(r.session_id);
    if (r.beh != null && r.beh > 0) a.beh += Number(r.beh);
    if (r.nt != null && r.nt > 0) { a.nt += r.nt; a.ntBy.set(n, (a.ntBy.get(n) ?? 0) + r.nt); }
    const pt5 = actPoint(r.act_g, r.act);
    if (pt5 != null) a.act.push(pt5);
    if (r.hw != null && ["A", "B", "C", "D"].includes(r.hw)) a.hw.push(r.hw);
    if (r.act != null && Number(r.act) > 0) a.actCnt += Number(r.act);
    if (r.test != null) a.tests.push(Number(r.test));
  }
  for (const x of inp.carried ?? []) {
    if (!ids.has(x.student_id) || !subj.has(x.subject_id) || !CAR_FILLED(x)) continue;
    const a = take(x.student_id, x.subject_id);
    a.car = x; a.any = a.typed = true;
    recN.set(x.student_id, (recN.get(x.student_id) ?? 0) + 1);
  }
  const rev = new Map<string, Review[]>();
  for (const x of inp.reviews) if (ids.has(x.student_id) && subj.has(x.subject_id)) {
    const k = `${x.student_id}|${x.subject_id}`;
    rev.set(k, [...(rev.get(k) ?? []), x]);
    if (REV_FILLED(x)) recN.set(x.student_id, (recN.get(x.student_id) ?? 0) + 1); // 지운 복습 점수(점수 없이 응시)도 기록이 아니다
  }
  const W = Object.fromEntries(Object.entries(rules.weights).map(([k, v]) => [k, Number(v)]));
  const cw = { m: Number(rules.cat_weights[MATH] ?? 60), s: Number(rules.cat_weights[SCI] ?? 40) };
  const fm = cw.m / (cw.m + cw.s), fs = cw.s / (cw.m + cw.s);
  const ordered = [...subjects].sort((a, b) => a.sort - b.sort || a.id - b.id);
  const sheet = sheetWay(rules), bySubj = rules.mock_mode === "subject", byWeek = rules.test_mode === "week", byCount = rules.act_mode === "count", pt = pointsOf(rules.points);
  const rows: Row[] = inp.students.map((s) => {
    const r: Row = { student_id: s.student_id, name: s.name, name_no: s.name_no, comp: {}, sub: {}, math: null, sci: null, final: null, weak: null, rank: 0,
      note: 0, ntM: 0, ntS: 0, ntBy: { m: {}, s: {} }, agg: { att: null, hw: null, test: null, act: 0 }, trend: [], raw: {}, mockMath: null, mockSci: null,
      mockRecent: null, mock100: 0, mockPart: [], nrec: recN.get(s.student_id) ?? 0 };
    // 시험: 회마다 환산(만점이 200 이 아닌 회는 200 으로 바꾼 값 even). 모의 몫 = 본 회 환산 합 ÷ 2 ÷ 본 회 수(기록표 산식 차례 그대로). 빼기 회는 건너뜀, 본 회가 없으면 0
    let sum = 0, n = 0, only = 0, bad = 0;
    const areaBy: Record<string, number>[] = []; // 본 회마다 과목 칸 → 100점(mock_mode subject)
    for (const no of inp.exam.rounds) {
      const o = inp.exam.of(no, s.student_id);
      if (o === "skip") continue;
      if (!o && inp.exam.badOf?.(no, s.student_id)) { r.raw[no] = {}; bad++; } // 비율 오류: 원점수는 성적표에 싣고 추이 · 평균에는 넣지 않음
      if (!o) { const ar = bySubj ? inp.exam.areasOf?.(no, s.student_id) : null; if (ar && Object.keys(ar).length) { areaBy.push(ar); only++; } continue; }
      r.trend.push({ round: no, math: o.math, sci: o.sci, comp: o.comp, ...(o.part ? { part: o.part } : {}), ...(o.full ? { full: o.full } : {}) });
      r.raw[no] = {};
      areaBy.push(o.areas ?? {});
      sum += o.even ?? o.comp; n++;
    }
    r.mock100 = n ? sum / 2 / n : 0;
    r.nrec += n + only;
    // 석차에 드는 학생은 기록이 없다는 까닭만으로 과제가 0점이 되지 않는다(총괄 결정 01-01) — 셀 수업이 없는 과목은 B 한 번으로. 기록도 점수도 없는 학생은 그대로
    const ranked = r.nrec > 0, bOnce = (hw: string[]) => (!hw.length && ranked ? ["B"] : hw);
    const att: number[] = [], hw: number[] = [], test: number[] = [], act: number[] = [];
    const mine = new Set([...inp.subjectsOf(s.student_id), ...(acc.get(s.student_id)?.keys() ?? [])]);
    for (const sb of ordered) {
      if (!mine.has(sb.id)) continue;
      const a = acc.get(s.student_id)?.get(sb.id) ?? newAcc();
      const car = a.car, abs = [...a.attBy.values()].filter((w) => w === 2).length + (car?.abs ?? 0), late = [...a.attBy.values()].filter((w) => w === 1).length + (car?.late ?? 0);
      const book = a.bookBy.size + (car?.book ?? 0), beh = a.beh + (car?.beh ?? 0);
      const rv = rev.get(`${s.student_id}|${sb.id}`) ?? [];
      const rvs = [...[...rv].sort((x, y) => x.no - y.no).map((x) => ({ score: x.score == null ? null : Number(x.score), state: x.state })), ...a.tests.map((score) => ({ score, state: "응시" }))];
      const testV = byWeek ? mean(a.tests) : reviewScore(rvs), rvAny = !byWeek && testV != null; // 본 점수가 하나도 없으면 null = 그 몫을 뺌
      const subMock = bySubj ? mean(nums(areaBy.map((x) => x[sb.name] ?? null))) : null;
      if (!sheet && !a.any && !rvAny && subMock == null) continue; // 이 과목에 넣은 값이 하나도 없음 — 과목째 뺌(옛 판과 같음)
      const c: Comp = {
        attendance: Math.max(0, 100 - pt.abs * abs - pt.late * late), textbook: Math.max(0, 100 - pt.book * book), attitude: Math.max(0, 100 - pt.beh * beh) /* 태도 지적은 횟수대로(원장님 확정 12-20 — 2회면 6점) */,
        homework: sheet ? hwScore(bOnce(a.hw), rules.hw_scale) : a.hw.length ? hwScore(a.hw, rules.hw_scale) : null, activity: byCount ? Math.min(100, pt.act * a.actCnt) : sheet || a.act.length ? actScore(a.act) : null, test: testV,
        mock: bySubj ? subMock : n || (sheet && !bad && !inp.exam.none) ? r.mock100 : null /* 학기에 시험이 없거나 비율 오류 회만 봤으면 0점이 아니라 모의 몫을 뺌 */,
        nt: a.nt, ded: 0, total: 0, actN: byCount ? a.actCnt : a.act.length, behN: beh, ...(car ? { car: { abs: car.abs, late: car.late, book: car.book, beh: car.beh } } : {}), off: [],
      };
      // 기록표 과목종합 = D×0.05 + F×0.05 + H×0.1 + S×0.15 + AD×0.05 + AG×0.25 + AJ×0.35 — 비율 합이 100 이고 뺀 항목이 없으면 같은 식·같은 차례
      let sw = 0, sv = 0;
      for (const [k, key] of ORDER) {
        const v = c[k] as number | null;
        if (v == null) { c.off.push(key); continue; }
        const w = W[key] ?? 0;
        sw += w; sv += v * (w / 100);
      }
      if (!sw) continue;
      const base = sw === 100 ? sv : sv * 100 / sw;
      c.ded = rules.note_penalty * a.nt;
      c.total = Math.max(0, base - c.ded);
      r.comp[sb.id] = c;
      r.sub[sb.id] = c.total;
      const ar = sb.category === MATH ? "m" : sb.category === SCI ? "s" : null;
      if (ar === "m") r.ntM += a.nt; else if (ar === "s") r.ntS += a.nt;
      if (ar) for (const [wk, k] of a.ntBy) r.ntBy[ar][wk] = (r.ntBy[ar][wk] ?? 0) + k;
      att.push(c.attendance); if (a.hw.length || (sheet && recN.has(s.student_id))) hw.push(c.homework!); if (testV != null) test.push(testV); if (sheet || c.activity != null) act.push(c.activity ?? 0);
    }
    r.note = r.ntM + r.ntS;
    r.agg.att = mean(att); r.agg.hw = mean(hw); r.agg.test = mean(test); r.agg.act = mean(act) ?? 0;
    const catMean = (cat: string) => { const xs = ordered.filter((x) => x.category === cat && r.sub[x.id] != null).map((x) => r.sub[x.id]); return xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : null; };
    r.math = catMean(MATH); r.sci = catMean(SCI);
    r.final = r.math != null && r.sci != null ? r.math * fm + r.sci * fs : (r.math ?? r.sci);
    if (r.final == null) r.nrec = 0; // 넣은 값이 있는 과목이 없음(값을 모두 지운 줄만 있음) = 기록 없음
    const av = ordered.filter((x) => r.sub[x.id] != null);
    r.weak = av.length ? av.reduce((p, q) => R9(r.sub[p.id]) <= R9(r.sub[q.id]) ? p : q).id : null;
    r.mockMath = mean(nums(r.trend.map((t) => t.math))); r.mockSci = mean(nums(r.trend.map((t) => t.sci)));
    r.mockRecent = mean(r.trend.slice(-3).map((t) => t.comp)); r.mockPart = r.trend.slice(-3).filter((t) => t.part).map((t) => t.round);
    return r;
  });
  const list = rows.filter((r) => r.final != null && r.nrec > 0).sort((a, b) => R9(b.final!) - R9(a.final!));
  const finals = list.map((r) => r.final!);
  for (const r of list) r.rank = rankOf(finals, r.final!);
  const avg = (f: (r: Row) => number | null, of = list) => mean(of.map(f).filter((v): v is number => v != null));
  // 모의고사 회 평균은 본 학생 모두로 — 과목 칸 이름이 과정 과목과 달라 최종이 없는 학생도(모의 몫이 과목마다일 때만 생김)
  const took = sheet ? list : rows.filter((r) => r.trend.length > 0 || (r.final != null && r.nrec > 0));
  const st = {
    n: list.length, sub: Object.fromEntries(ordered.map((x) => [x.id, avg((r) => r.sub[x.id] ?? null)])) as Record<number, number | null>,
    math: avg((r) => r.math), sci: avg((r) => r.sci), final: avg((r) => r.final), mockMath: avg((r) => r.mockMath, took), mockSci: avg((r) => r.mockSci, took),
    mockRecent: avg((r) => r.mockRecent, took), note: avg((r) => r.note), ntM: avg((r) => r.ntM), ntS: avg((r) => r.ntS),
    test: avg((r) => r.agg.test), hw: avg((r) => r.agg.hw), act: avg((r) => r.agg.act), att: avg((r) => r.agg.att),
    round: {} as Record<number, { comp: number; math: number | null; sci: number | null }>,
  };
  for (const no of inp.exam.rounds) {
    const v = took.map((r) => r.trend.find((t) => t.round === no)).filter((t): t is Trend => !!t);
    if (v.length) st.round[no] = { comp: mean(v.map((t) => t.comp))!, math: mean(nums(v.map((t) => t.math))), sci: mean(nums(v.map((t) => t.sci))) };
  }
  // 주간 기록(주간 기록 칸 · 복습 테스트 · 옮겨 온 횟수)이 하나도 없는 학생 — 모의고사만 본 학생도 들어간다(nrec 은 모의고사 회도 셈). 셈에는 쓰지 않고 리포트가 '기록 없음'으로 적는 데만 쓴다
  const noWeek = new Set(inp.students.map((s) => s.student_id).filter((id) => ![...(acc.get(id)?.values() ?? [])].some((a) => a.typed) && !subjects.some((x) => rev.has(`${id}|${x.id}`))));
  return { rows, list, st, weeks, subjects: ordered, noWeek };
}
