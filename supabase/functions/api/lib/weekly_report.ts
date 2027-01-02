// 학생 리포트·모의고사 성적표 계산(순수 함수, DB 없음). 참고사이트 strengths·actionPlan·summaryText·mockStats·mockReportTable·fuSummary 와
// 같은 규칙·같은 문구 — 문서 50 대조표. 원본의 하드코딩(교사 이름·과목 7개·모의 11회)만 W-HUB 자료(과목·시간표 담당)로 바꿨다.
import { type Adm, schoolOf } from "./weekly_admit.ts";
import { mean, type Row, RULES_DEF, type Subject, type Trend } from "./weekly_eval.ts";
import { roundsLabel, type Win } from "./weekly_focus.ts";
import { EV } from "./class_words.ts";
import { fix1 as f1, lineGap, R9, rankAmong, sign1 as sg } from "./round1.ts";
import { FULL, fullShort, fullWord, LINE_WHY } from "./mock_full.ts";
// '모의'(mock) 이름의 칸·함수는 모두 [수업]의 실전특강 평가(EV)다. 작업공간 A 모의고사(성적 › 모의고사)와는 다른 시험(문서 61).

export interface Stats {
  n: number; sub: Record<number, number | null>; math: number | null; sci: number | null; final: number | null; mockMath: number | null; mockSci: number | null;
  mockRecent: number | null; note: number | null; ntM: number | null; ntS: number | null; test: number | null; hw: number | null; act: number | null; att: number | null;
  round: Record<number, { comp: number; math: number | null; sci: number | null }>;
  /** 과제 등급 → 점수(평가 설정). 없으면 처음 값(A 100 · B 60 · C 20) */ hw_scale?: Record<string, number>;
}

export { f1, sg };

/* ───────── 강점 · 보완할 점 (원본 strengths + GOALS) ───────── */
export interface Sw {
  d: number; t: string; s: string; g?: string; k?: string; sub?: number; cur?: number; avg?: number;
  first?: Trend; last?: Trend; n?: number; nm?: number; ns?: number;
}
/** 과제 평균 → 등급 글자의 아래 끝 점수. 리포트 표의 글자(hwLetter)와 총평 목표(GOALS.hw)가 같이 쓴다.
 *  설정한 등급 점수 사이의 같은 자리에서 가른다: A 는 B~A 의 가운데, B 는 C~B 의 4분의 3, C 는 C 점수. 처음 값(100 · 60 · 20)이면 80 · 50 · 20 그대로 */
const hwMin = (s: Record<string, number> = RULES_DEF.hw_scale) => ({ A: s.B + (s.A - s.B) / 2, B: s.C + (s.B - s.C) * 0.75, C: s.C });
/** B 등급 한 칸의 점수(A 100 · B 60 · C 20): 0~5점으로 넣는 학기의 발표 총평 목표(3점 = 60)와 실행 계획의 과제 목표 점수 */
const B_PT = 60;
/** 지금 평균이 B 의 아래 끝(min)보다 낮으면 '올리는 것', 이상이면 '유지하는 것' */
const keepB = (cur: number, min: number) => `B 이상으로 ${R9(cur) >= R9(min) ? "유지하는" : "올리는"} 것`;
const GOALS = {
  sub: (s: string) => `${s} 종합을 반 평균 이상으로 올리는 것`,
  mm: () => `${EV} 수학을 반 평균 이상으로 올리는 것`,
  ms: () => `${EV} 과학을 반 평균 이상으로 올리는 것`,
  tr: () => `${EV} 하락 흐름을 되돌리는 것`,
  ts: (w: string) => `${w} 평균을 반 평균 이상으로 올리는 것`,
  hw: (cur: number, scale?: Record<string, number>) => `과제 등급을 ${keepB(cur, hwMin(scale).B)}`,
  nt: () => "오답노트·이론노트 정리를 빠짐없이 하는 것",
  ac: (byCount: boolean, cur: number) => byCount ? "수업마다 한 번 이상 발표하는 것" : `발표 점수를 ${B_PT}점 이상으로 ${R9(cur) >= B_PT ? "유지하는" : "올리는"} 것`,
};

/** rn: 회차 이름(11월 진단 '11월 1차' — 없으면 'n회', 바꾸기 전과 같음). tw: 테스트 이름(셈 방식에 따라 위클리테스트 · 테스트).
 *  byCount: 발표를 횟수로 세는 과정(act_mode count)인가 — 발표 글로(per = 발표 1회 점수, 기본 5). 아니면 0~5점 평균(이름은 같은 '발표') */
export function strengths(r: Row, st: Stats, subjects: Subject[], rn?: (m: number) => string, tw = "테스트", byCount = false, per: number = RULES_DEF.points.act, full: (m: number) => number = () => FULL): { good: Sw[]; bad: Sw[] } {
  const RN = rn ?? ((m: number) => `${m}회`);
  const G: Sw[] = [], B: Sw[] = [];
  const push = (d: number, t: string, s: string, g: string, k: Partial<Sw>) => {
    if (R9(d) >= 3) G.push({ d, t, s, ...k }); // 딱 3점 차이가 소수 끝자리 때문에 빠지거나 들지 않게(석차와 같은 견줌)
    if (R9(d) <= -3) B.push({ d: -d, t, s, g, ...k });
  };
  for (const sb of subjects) {
    const v = r.sub[sb.id], a = st.sub[sb.id];
    if (v == null || a == null) continue;
    const d = v - a;
    push(d, `${sb.name} 종합 ${f1(v)}점, 반 평균 ${f1(a)}보다 ${sg(d)}`, `${sb.name}(반 평균 ${sg(d)})`, GOALS.sub(sb.name), { k: "sub", sub: sb.id, cur: v, avg: a });
  }
  if (r.mockMath != null && st.mockMath != null) { const d = r.mockMath - st.mockMath; push(d, `${EV} 수학 평균 ${f1(r.mockMath)}점, 반 평균 ${f1(st.mockMath)}보다 ${sg(d)}`, `${EV} 수학(${sg(d)})`, GOALS.mm(), { k: "mm", cur: r.mockMath, avg: st.mockMath }); }
  if (r.mockSci != null && st.mockSci != null) { const d = r.mockSci - st.mockSci; push(d, `${EV} 과학 평균 ${f1(r.mockSci)}점, 반 평균 ${f1(st.mockSci)}보다 ${sg(d)}`, `${EV} 과학(${sg(d)})`, GOALS.ms(), { k: "ms", cur: r.mockSci, avg: st.mockSci }); }
  if (r.trend.length >= 2) {
    const a = r.trend[0], b = r.trend[r.trend.length - 1], d = b.comp - a.comp;
    // 만점이 다른 두 회는 점수를 그대로 견줄 수 없어 흐름 글(과 그 목표 · 계획)을 내지 않는다
    if (R9(Math.abs(d)) >= 6 && full(a.round) === full(b.round)) push(d / 2, `${EV} 종합 ${RN(a.round)} ${f1(a.comp)} → ${RN(b.round)} ${f1(b.comp)} (${sg(d)}, ${fullShort([a.round, b.round], full, "점")})`, d > 0 ? `${EV} 상승 흐름(${sg(d)})` : `${EV} 하락 흐름(${sg(d)})`, GOALS.tr(), { k: "tr", first: a, last: b });
  }
  if (r.agg.test != null && st.test != null) { const d = r.agg.test - st.test; push(d, `${tw} 평균 ${f1(r.agg.test)}점, 반 평균 ${f1(st.test)}보다 ${sg(d)}`, `${tw}(${sg(d)})`, GOALS.ts(tw), { k: "ts", cur: r.agg.test, avg: st.test }); }
  if (r.agg.hw != null && st.hw != null) { const d = (r.agg.hw - st.hw) / 3; push(d, `과제 평균 ${f1(r.agg.hw)}점, 반 평균 ${f1(st.hw)}`, "과제 성실도", GOALS.hw(r.agg.hw, st.hw_scale), { k: "hw", cur: r.agg.hw, avg: st.hw }); }
  if (r.note >= 2) B.push({ d: 2 * r.note, t: `노트정리 미흡 ${r.note}회 (오답노트 ${r.ntM} · 이론노트 ${r.ntS})`, s: "노트정리", g: GOALS.nt(), k: "nt", n: r.note, nm: r.ntM, ns: r.ntS });
  else if (r.note === 0 && st.note != null && R9(st.note) >= 1.5) G.push({ d: st.note * 2, t: `노트정리 미흡 0회 (반 평균 ${f1(st.note)}회)`, s: "노트정리 성실도" });
  if (st.act != null) {
    const d = r.agg.act - st.act;
    if (R9(Math.abs(d)) >= R9(Math.max(3, st.act * 0.2))) push(Math.sign(d) * Math.max(3, Math.abs(d) / 3), byCount ? `발표 점수 ${f1(r.agg.act)}점, 반 평균 ${f1(st.act)}점보다 ${sg(d)} (발표 1회 ${per}점)` : `발표 점수 ${f1(r.agg.act)}점, 반 평균 ${f1(st.act)}점보다 ${sg(d)}`, "수업 발표", GOALS.ac(byCount, r.agg.act), { k: "ac", cur: r.agg.act, avg: st.act });
  }
  G.sort((a, b) => R9(b.d) - R9(a.d)); B.sort((a, b) => R9(b.d) - R9(a.d));
  return { good: G.slice(0, 3), bad: B.slice(0, 3) };
}

/* ───────── 다음 리포트까지 실행 계획 (원본 actionPlan) ───────── */
export interface Plan { t: string; tag: string; a: string; h: string; goal: string }
/** tch: 그 반·과목 담당 선생님 이름(원본은 하드코딩, W-HUB 는 시간표 담당). hope1: 1지망 학교 이름 */
/** o.rn: 회차 이름(11월 진단 — 없으면 'n회'), o.keep: 할 일이 없을 때 목표(없으면 '최종 종합 n 이상 유지' — 바꾸기 전과 같음) */
export function actionPlan(r: Row, st: Stats, adm: Adm[], subjects: Subject[], hope1: string, tch: (subjectId: number) => string, o: { rn?: (m: number) => string; keep?: string; tw?: string; byCount?: boolean; per?: number; full?: (m: number) => number } = {}): Plan[] {
  const tw = o.tw ?? "테스트", per = o.per ?? RULES_DEF.points.act, sw = strengths(r, st, subjects, o.rn, tw, o.byCount, per, o.full), hwB = (st.hw_scale ?? RULES_DEF.hw_scale).B;
  const RN = o.rn ?? ((m: number) => `${m}회`);
  const tg = (c: number, a: number) => Math.ceil(Math.max(a, c + 3));
  const nameOf = (id?: number) => subjects.find((s) => s.id === id)?.name ?? "";
  const out: Plan[] = [];
  for (const b of sw.bad) {
    let x: Plan | null = null;
    const cur = b.cur as number, avg = b.avg as number;
    if (b.k === "sub" && subjects.find((s) => s.id === b.sub)?.category === "수학") {
      const n = nameOf(b.sub);
      x = { t: `${n} 보강`, tag: "학원 + 가정", a: `${tw}와 ${EV}의 ${n} 오답을 유형별로 다시 풀고, 풀이를 끝까지 식으로 써서 ${tch(b.sub!)} 선생님께 확인받습니다. 수업 시간에 ${n} 오답을 먼저 정리합니다.`, h: `주 2회, 30분씩 ${n} 오답노트를 함께 보며 왜 틀렸는지 한 줄로 말해 보게 해 주세요.`, goal: `${n} 종합 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "sub") {
      const n = nameOf(b.sub);
      x = { t: `${n} 개념 다지기`, tag: "학원 + 가정", a: `${n} 수업 뒤 이론노트에 핵심 개념을 그림과 식으로 정리하고, ${tw} 오답에는 개념 근거를 한 줄씩 더 써서 ${tch(b.sub!)} 선생님께 다시 확인받습니다.`, h: `${n} 이론노트를 주 1회 함께 넘겨 보며, 정리한 개념을 말로 설명할 수 있는지 확인해 주세요.`, goal: `${n} 종합 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "mm") {
      x = { t: `${EV} 수학`, tag: "학원", a: `${EV} 다음 회차 해설 수업에서 틀린 문항을 다시 풀고, 수업 시간에 문항별로 개념 부족, 계산 실수, 시간 부족 중 무엇이 원인인지 표시합니다. 시험 시간 배분도 함께 점검합니다.`, h: `${EV} 결과에서 수학 과목별 점수를 같이 보고, 가장 낮은 과목 하나를 2주 목표로 정해 주세요.`, goal: `${EV} 수학 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "ms") {
      x = { t: `${EV} 과학`, tag: "학원", a: `과학 서술 문항은 답만 쓰지 않고 개념 근거를 한 줄 더 쓰는 연습을 합니다. ${EV} 오답은 이론노트의 해당 단원에 옮겨 적어 다시 봅니다.`, h: "과학 과목 가운데 점수가 가장 낮은 과목의 이론노트를 매주 함께 확인해 주세요.", goal: `${EV} 과학 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "tr") {
      x = { t: `${EV} 흐름 회복`, tag: "학원 + 가정", a: `최근 ${EV} 오답을 유형별로 나누어 하락 원인(개념, 계산, 시간)을 찾고, 담당 선생님과 원인별 보완 과제를 정합니다.`, h: "최근 학교 일정이나 컨디션 변화가 있었는지 살펴봐 주시고, 학원과 함께 나눠 주세요.", goal: `다음 ${EV} 종합 ${f1(b.last!.comp)} → ${f1(Math.ceil(b.first!.comp))}점 이상 회복 (${RN(b.first!.round)} 수준)` };
    } else if (b.k === "ts") {
      x = { t: tw, tag: "학원 + 가정", a: `${tw} 전날 그 주 수업 내용을 20분 복습하고, 틀린 문항은 다음 주 오답노트에 반드시 넣어 다시 풉니다.`, h: `${tw} 전날 20분 복습 시간을 일정에 고정해 주세요.`, goal: `${tw} 평균 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "hw") {
      x = { t: "과제 성실도", tag: "학원 + 가정", a: "과제는 수업 전날까지 끝내고, 모르는 문항은 표시해서 수업 시간에 질문으로 가져옵니다.", h: "과제 마감 요일을 달력에 표시하고, 전날 밤 완료 여부만 확인해 주세요.", goal: R9(cur) >= R9(hwB) ? `과제 평균 B 이상 유지 (현재 ${f1(cur)}점 · 반 평균 ${f1(avg)})` : `과제 평균 ${f1(cur)} → ${f1(Math.ceil(Math.max(hwB, avg)))}점 이상 (반 평균 ${f1(avg)})` };
    } else if (b.k === "nt") {
      x = { t: "오답노트 · 이론노트 정리", tag: "학원 + 가정", a: `수학 오답노트와 과학 이론노트를 매주 완성해 담당 선생님께 확인받습니다. ${EV} 주에는 수업 시간에 함께 점검합니다.`, h: "수업 뒤 노트를 사진으로 함께 확인해 주세요. 빠진 회차가 있으면 다음 주에 보충합니다.", goal: `노트정리 미흡 0회 (이번까지 ${b.n}회)` };
    } else if (b.k === "ac" && o.byCount) {
      const to = tg(cur, avg); // 발표 1회 = per 점(weekly_eval.ts points.act)이라 모자란 점수를 과목마다 더 할 횟수로 적는다
      x = { t: "수업 발표", tag: "학원 + 가정", a: "수업마다 1회 이상 풀이를 발표하는 것을 목표로, 발표할 문항을 미리 정해 옵니다.", h: "집에서 문제 하나를 부모님께 설명해 보는 연습을 주 1회 해 주세요.", goal: `${per > 0 ? `과목마다 발표 ${Math.ceil((to - cur) / per)}회 더 · ` : ""}발표 점수 ${f1(cur)} → ${f1(to)}점 이상 (1회 ${per}점 · 반 평균 ${f1(avg)})` };
    } else if (b.k === "ac") {
      x = { t: "수업 발표", tag: "학원 + 가정", a: "수업마다 1회 이상 풀이를 발표하거나 질문하는 것을 목표로, 발표할 문항을 미리 정해 옵니다.", h: "집에서 문제 하나를 부모님께 설명해 보는 연습을 주 1회 해 주세요.", goal: `발표 점수 ${f1(cur)} → ${f1(tg(cur, avg))}점 이상 (반 평균 ${f1(avg)})` };
    }
    if (x) out.push(x);
  }
  const g1 = schoolOf(hope1), h1 = g1 != null ? adm[g1] : null;
  if (out.length < 3 && h1 && h1.m != null && (h1.m < 0 || h1.math)) {
    const q = h1.math; // 총점은 넘었는데 수학 환산만 모자라면 목표도 수학으로
    out.push({ t: `1지망 ${hope1} 안전선`, tag: "학원", a: `${EV} 과목별로 반 평균과 차이가 가장 큰 과목부터 보강하고, 매 회 오답노트 정리로 같은 유형을 두 번 틀리지 않도록 합니다.`, h: `${EV}가 끝날 때마다 안전선과의 차이를 함께 확인해 주세요.`, goal: `${EV} ${q ? "수학 환산" : "종합"} ${f1((q ?? h1).stu)} → 안전선 ${f1((q ?? h1).cut)} 이상${none0((q ?? h1).m!) ? "" : ` (차이 ${lineGap((q ?? h1).m)})`}` });
  }
  if (!out.length) {
    const g = sw.good[0];
    out.push({ t: "지금의 흐름 유지", tag: "학원", a: `${g ? g.s.replace(/\(.*\)/, "") + " 등 " : ""}현재 강점을 유지하면서, ${EV}마다 가장 낮았던 과목 하나를 골라 오답노트를 먼저 정리합니다.`, h: `${EV} 결과를 함께 보고 잘한 점을 먼저 짚어 주세요.`, goal: h1 && h1.m != null ? (none0(h1.m) ? "1지망 안전선 이상 유지" : `1지망 안전선 대비 ${sg(h1.m)} 이상 유지`) : o.keep ?? `최종 종합 ${f1(r.final)} 이상 유지` });
  }
  return out.slice(0, 3);
}

/* ───────── 견줌 글(총평 · 차트 아래 글 · 목표) ───────── */
/** 화면에 0.0 으로 보이는 차이 */
const none0 = (d: number) => f1(Math.abs(d)) === "0.0";
/** '반 평균 131.3점보다 2.0점 높습니다' — 차이가 0.0 으로 보이면 '0.0점 높습니다'가 아니라 '반 평균 131.3점과 같습니다'(반올림한 두 값이 달라 보이면 '거의 같습니다') */
export function vsAvg(x: number | null, y: number | null): string {
  const d = (x ?? 0) - (y ?? 0); // 원본은 null 을 0 으로 계산
  return none0(d) ? `반 평균 ${f1(y)}점과 ${f1(x) === f1(y) ? "" : "거의 "}같습니다` : `반 평균 ${f1(y)}점보다 ${f1(Math.abs(d))}점 ${d > 0 ? "높습니다" : "낮습니다"}`;
}
/** 차트 아래 글 끝의 1지망 안전선 한 줄(견줄 것이 없으면 빈 글) */
export const vsCut = (h1: Adm | null, hope1: string): string => h1 == null || h1.m == null ? ""
  : ` 1지망 ${hope1}의 합격 안전선(${LINE_WHY})${none0(h1.m) ? (R9(h1.m) === 0 ? "과 같습니다." : h1.m > 0 ? " 바로 위입니다." : " 바로 아래입니다.") : `과의 차이는 ${lineGap(h1.m)}점입니다.`}${h1.math ? ` 수학 환산은 안전선 ${f1(h1.math.cut)}점보다 ${lack(h1.math.m)} 모자랍니다.` : ""}`;
/** 모자란 점수 글: '6.0점' · 0.0 으로 보이면 '0.1점 미만' */
const lack = (m: number): string => none0(m) ? "0.1점 미만" : `${lineGap(m).slice(1)}점`;

/* ───────── 총평 자동 문안 (원본 summaryText) ───────── */
/** RR: 이 기간에 넣은 회차 번호(lib/report_periods.ts roundsOf · 만든 리포트의 고른 시험) — 부르는 곳이 꼭 넘긴다 */
export function summaryText(r: Row, st: Stats, adm: Adm[], k: number, subjects: Subject[], hope1: string, RR: number[], name?: string, tw?: string, byCount?: boolean, full: (m: number) => number = () => FULL): string {
  const rs = r.trend.filter((t) => RR.includes(t.round));
  const x = mean(rs.map((t) => t.comp)), y = mean(rs.map((t) => st.round[t.round] && st.round[t.round].comp).filter((v): v is number => v != null));
  const sw = strengths(r, st, subjects, undefined, tw, byCount, undefined, full);
  const nm = name ?? `${k}차`, lead = nm.includes("리포트") ? nm : `리포트 ${nm}`; // '3번째 리포트'처럼 이름에 이미 있으면 겹쳐 쓰지 않는다
  let s = rs.length ? `${r.name} 학생은 ${lead} 기간(${EV} ${roundsLabel(RR)}회) ${EV} 종합 평균 ${f1(x)}점(${fullWord(rs.map((t) => t.round), full)})으로 ${vsAvg(x, y)}. `
    : `${r.name} 학생은 ${lead} 기간 최종 종합점수 ${f1(r.final)}점(100점 만점)으로 ${vsAvg(r.final, st.final)}. `; // 이 기간에 넣은 모의고사가 없거나 안 봄(고른 범위의 리포트)
  if (sw.good[0]) s += `가장 큰 강점은 ${sw.good[0].s}이고, `;
  if (sw.bad[0]) s += `${sw.bad[0].s} 부분은 보완이 필요합니다. `; else if (sw.good[0]) s += "뚜렷한 약점 없이 고르게 유지되고 있습니다. ";
  const h = hope1 && schoolOf(hope1) != null ? adm[schoolOf(hope1)!] : null;
  if (h?.math) s += `1지망(${hope1})은 환산 총점으로는 합격 안전선을 넘었지만 수학 환산이 ${lack(h.math.m)} 모자라 '${h.pv}' 구간입니다. `;
  else if (h && h.m != null) s += none0(h.m) ? `1지망(${hope1})은 합격 안전선${R9(h.m) === 0 ? "과 같아 '안전'" : h.m > 0 ? " 바로 위로 '안전'" : ` 바로 아래로 '${h.pv}'`} 구간입니다. ` : h.m >= 0 ? `1지망(${hope1})은 합격 안전선보다 ${f1(Math.abs(h.m))}점 높아 '안전' 구간입니다. ` : `1지망(${hope1})은 합격 안전선까지 ${lineGap(h.m).slice(1)}점 남아 '${h.pv}' 구간입니다. `;
  s += `다음 리포트까지 ${sw.bad[0] ? sw.bad[0].g : "지금의 흐름을 유지하는 것"}이 목표입니다.`;
  return s;
}

/* ───────── 모의고사 성적표 (원본 mockStats·pctOf·mockReportTable) ───────── */
/** 상위 %: 석차(1 + 나보다 높은 학생 수, 같은 점수는 같은 석차) ÷ 그 칸 점수가 있는 학생 수 × 100, 소수 첫째 자리. 작을수록 잘함.
 *  성적 › 모의고사 백분위(석차 ÷ 응시자 수, lib/mock_calc.ts)와 같은 식 — 두 시험이 같은 뜻으로 읽히게(문서 61 1-5).
 *  참고사이트 pctOf(나보다 낮은 학생 비율, 클수록 잘함)와 일부러 다름(문서 50 4절). 비교 도구는 원본 자료의 석차로 이 값을 확인한다.
 *  석차와 같은 셈(rankAmong)을 쓴다 — 셈 차례가 달라 끝자리만 다른 같은 점수를 '나보다 높은 점수'로 세면 석차는 같은데 상위 %만 다르게 나온다 */
export const pctOf = (vals: number[], v: number): number | null =>
  vals.length ? Math.round(rankAmong(vals, v) / vals.length * 1000) / 10 : null;

export interface MockSum {
  ms?: number; ss?: number; tot?: number; cm?: number; cs?: number; conv?: number;
  /** 이 학생의 수학·과학 만점 합(자기 반이 본 과목) — 반마다 과목이 다른 회차에서 학생마다 다를 수 있다 */
  mx?: number | null; sx?: number | null;
  /** 만점 대비 백분율(합계 ÷ 자기 만점 × 100). 반마다 과목이 다른 회차의 상위 %는 이것으로 견준다 */
  pm?: number; ps?: number; pt?: number;
  /** 본 과목의 만점 합(총점 칸의 만점). 총점이 있고 만점이 다 있을 때 */
  tx?: number;
  /** 반이 본 과목 중 이 학생이 **결석**(그 기록 줄 출결 '결석')으로 안 본 과목 번호 — 있으면 '일부 과목'(본 과목만으로 합계·환산, 문서 61 1-3-3). part 는 갈래마다 결석 과목이 있는지 */
  miss?: number[]; part?: { m: boolean; s: boolean };
  /** 결석이 아닌데 점수가 빈 과목 번호('입력 전', 검수 M-1) — 있으면 그 갈래 합계와 총점·환산·석차를 채워질 때까지 내지 않는다 */
  wait?: number[];
  /** 안 봐서 0점으로 센 과목 번호(시험 계산 exam_calc.ts, 원장님 결정 12-29). 과목 칸(o[번호])은 비어 있다 — 엑셀 백업에서 안 본 것과 0점을 가를 수 있게. 셈에는 markOf 로 읽는다 */
  zero?: number[];
  [subjectId: number]: number;
}
/** 셈에 쓰는 과목 점수: 안 봐서 0점으로 센 과목은 0, 아직 넣기 전이면 undefined */
export const markOf = (o: MockSum, key: number): number | undefined => o[key] ?? (o.zero?.includes(key) ? 0 : undefined);
export interface MockStat { avg: number | null; vals: number[] }
export interface MockS {
  /** 환산 만점이 200 이 아닌 회에만(lib/mock_full.ts) */
  full?: number;
  /** 평균 · 석차 · 상위 %의 기준 인원: 특강 수강생 · 응시자 전체(회차 칸 rank_basis). 시험 계산(exam_calc.ts)만 싣는다 */
  basis?: "course" | "all";
  max: Record<number, number | null>; mx: number | null; sx: number | null; by: Record<string, MockSum>;
  sub: Record<number, MockStat>; ms: MockStat; ss: MockStat; tot: MockStat; conv: MockStat; cm: MockStat; cs: MockStat; cnt: number; /** 환산 비율이 잘못 저장된 회(비율 오류) */ bad?: boolean; rank: (v: number) => number;
  /** 이 회차에 누군가 본 과목 번호(모든 반의 합) — 성적표 열·리포트 줄도 이것을 쓴다 */
  used: number[];
  /** 학생 한 명의 합계 과목 번호(그 학생의 반이 본 과목, roundSubjects) — 리포트 줄은 이것을 쓴다 */
  of: (studentId: string) => number[];
  /** 반마다 본 과목이 다른 회차인지(수학·과학 따로). 다르면 합계 평균은 비우고, 합계 상위 %는 백분율로 견준다 */
  mixed: { m: boolean; s: boolean };
  /** 반(묶음)마다 본 과목 번호 — 화면 안내 한 줄용. 반 정보가 없으면 묶음 하나("") */
  groups: { key: string; ids: number[] }[];
  /** 만점 대비 백분율 모음(반마다 과목이 다른 회차의 상위 %용) */
  pm: MockStat; ps: MockStat; pt: MockStat;
  /** '입력 전' 학생(결석이 아닌데 반이 본 과목 점수가 빔): 학생 번호와 빈 과목. 점수가 하나도 없는 학생도 들어간다(성적표 줄은 없음). 석차·인원에서 빠진다 */
  wait: { student_id: string; ids: number[] }[];
}

export interface RoundSubj {
  /** 이 회차에 누군가 본 과목(모든 반의 합) */
  used: Subject[];
  /** 학생 한 명의 합계 과목 = 그 학생의 반이 이 회차에 본 과목 */
  of: (studentId: string) => Subject[];
  /** 그 학생의 반이 이 회차에 본 과목이 있는지(그 반에 점수가 하나라도 있음) */
  has: (studentId: string) => boolean;
  groups: { key: string; ids: number[] }[];
  mixed: { m: boolean; s: boolean };
}

/** 회차마다·반마다 다른 과목('정수'처럼 어떤 반만 보는 과목)의 규칙 — 이 함수 한 곳에만 둔다(문서 61 1-3, 원장님 답 2026-12-06).
 *  학생의 합계 과목 = **그 학생의 반**에서 이 회차에 한 명이라도 점수가 있는 과목. 그중 학생이 안 본 과목은 빼고 본 과목만으로 합계를 낸다(mockStats, 문서 61 1-3-3).
 *  그래서 W1반만 정수를 본 회차에도 W2반 학생은 대수만으로 수학 합계·만점·환산이 나온다(빈칸 없음).
 *  반 정보(cls)를 주지 않거나 모든 반이 같은 과목을 본 회차는 '회차에 누군가 본 과목' 하나로 계산되어 전과 값이 같다. */
export function roundSubjects(subjects: Subject[], got: Record<string, Record<number, number>>, cls: Record<string, string | number | null | undefined> = {}): RoundSubj {
  const keyOf = (sid: string) => String(cls[sid] ?? "");
  const sets = new Map<string, Set<number>>();
  for (const [sid, o] of Object.entries(got)) {
    const k = keyOf(sid), set = sets.get(k) ?? new Set<number>();
    for (const id of Object.keys(o)) set.add(Number(id));
    sets.set(k, set);
  }
  const all = new Set([...sets.values()].flatMap((s) => [...s]));
  const used = subjects.filter((s) => all.has(s.id));
  const byKey = new Map([...sets].map(([k, set]) => [k, subjects.filter((s) => set.has(s.id))]));
  const groups = [...byKey].map(([key, xs]) => ({ key, ids: xs.map((s) => s.id) })).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  // 과목 구성이 다른지: 그 갈래(수학·과학) 점수가 아직 하나도 없는 반(입력 중)은 견주지 않는다 — 입력 중에 '반마다 다름'이 잠깐 뜨지 않게(검수 L-1)
  const sig = (cat: string) => new Set(groups.map((g) => g.ids.filter((id) => subjects.find((s) => s.id === id)?.category === cat).join(",")).filter((x) => x !== "")).size > 1;
  return { used, of: (sid) => byKey.get(keyOf(sid)) ?? used, has: (sid) => byKey.has(keyOf(sid)), groups, mixed: { m: sig("수학"), s: sig("과학") } };
}

/** 이 합계(수학·과학·총점)에 학생이 결석한 과목이 있는지 — 있으면 원점수 대신 백분율로 견주고, 평균(다 본 학생끼리)은 그 칸에 보이지 않는다 */
export const partOf = (o: MockSum, k: "ms" | "ss" | "tot"): boolean => !!o.part && (k === "ms" ? o.part.m : k === "ss" ? o.part.s : true);

/** 합계 칸의 상위 %: 일부 과목만 본 학생도 백분율로. 반마다 과목이 다른 회차는 만점 대비 백분율로 견준다(원점수 합은 만점이 달라 견줄 수 없음). 모든 반이 같으면 원점수 그대로(전과 같음). */
export function sumPct(S: MockS, o: MockSum, k: "ms" | "ss" | "tot"): number | null {
  const mix = (k === "ms" ? S.mixed.m : k === "ss" ? S.mixed.s : S.mixed.m || S.mixed.s) || partOf(o, k);
  const v = o[k];
  if (v == null) return null;
  if (!mix) return pctOf(S[k].vals, v);
  const pk = k === "ms" ? "pm" : k === "ss" ? "ps" : "pt";
  return o[pk] != null ? pctOf(S[pk].vals, o[pk]!) : null;
}

/** 한 평가 회차: 학생마다 과목 원점수 → 수학·과학 합계·환산(수학 100 환산 × 비율 + 과학 100 환산 × 비율 = 200점).
 *  합계에 넣는 과목 = 그 학생의 반이 그 회차에 본 과목(roundSubjects) 중 학생이 실제로 본 과목. 만점도 학생마다 그 과목들의 합.
 *  일부 과목을 **결석**한 학생(그 기록 줄 출결 '결석', abs)도 본 과목만으로 합계·환산을 내고 석차에 넣는다(원장님 답 2026-12-06). 모든 과목을 결석한 학생만 비운다.
 *  결석이 아닌데 점수가 빈 과목은 '입력 전'(검수 M-1): 그 갈래 합계와 총점·환산·석차를 채워질 때까지 내지 않고(전 규칙과 같음), S.wait 에 모은다.
 *  abs 를 주지 않으면 빈칸은 모두 '입력 전' — 바꾸기 전(원본) 규칙과 값이 똑같다.
 *  평가 대시보드·리포트·집중관리·성적표·엑셀 백업이 모두 이 함수 하나를 쓴다(dashboard.ts mockWorld).
 *  석차는 그 회차를 본 학생 모두 기준 그대로, 환산 총점(백분율을 비율로 더한 값)으로 매기므로 반마다 과목 구성이 달라도 견줄 수 있다.
 *  원본은 과정 과목 전부가 있어야 했다 — 그 회차·그 반에서 아무도 안 본 과목을 빼는 것이 일부러 다름(문서 61 1-3). */
export function mockStats(p: {
  students: Iterable<string>; subjects: Subject[]; recs: { student_id: string; subject_id: number; value: number }[];
  max: Record<number, number | null>; cw: { m: number; s: number };
  /** 학생 → 반 번호. 없으면 모두 한 묶음(전과 같음) */
  cls?: Record<string, string | number | null | undefined>;
  /** 결석 표시: 그 회차 그 과목 기록 줄의 출결이 '결석'이고 점수가 없는 (학생, 과목) */
  abs?: { student_id: string; subject_id: number }[];
}): MockS {
  const order = [...p.students]; // 합산 순서 = 수강생 순서(원본은 입력 순서라 실자료에서 완전히 같을 수는 없고, 같은 순서를 주면 같은 글자가 나온다)
  const ids = new Set(order);
  const known = new Set(p.subjects.map((s) => s.id));
  const got: MockS["by"] = {};
  for (const x of p.recs) if (ids.has(x.student_id) && known.has(x.subject_id) && Number.isFinite(x.value)) (got[x.student_id] = got[x.student_id] ?? {} as MockSum)[x.subject_id] = x.value;
  // 반 과목 = 그 반에 점수 **또는 결석 표시**가 하나라도 있는 과목(결석 표시도 그 반이 그 과목을 봤다는 근거 — 반 전체가 결석해도 그 과목은 '안 봄')
  const seen: Record<string, Record<number, number>> = {};
  for (const [sid, o] of Object.entries(got)) seen[sid] = { ...o };
  for (const x of p.abs ?? []) if (ids.has(x.student_id) && known.has(x.subject_id)) (seen[x.student_id] = seen[x.student_id] ?? {})[x.subject_id] = seen[x.student_id][x.subject_id] ?? 0;
  const R = roundSubjects(p.subjects, seen, p.cls);
  const by: MockS["by"] = {};
  for (const sid of order) if (got[sid]) by[sid] = got[sid];
  const sumMax = (xs: Subject[]) => xs.every((s) => p.max[s.id] != null) ? xs.reduce((a, s) => a + p.max[s.id]!, 0) : null;
  const mx = sumMax(R.used.filter((s) => s.category === "수학")), sx = sumMax(R.used.filter((s) => s.category === "과학"));
  const fm = 2 * p.cw.m / (p.cw.m + p.cw.s), fs = 2 * p.cw.s / (p.cw.m + p.cw.s);
  const absent = new Set((p.abs ?? []).map((x) => `${x.student_id}:${x.subject_id}`));
  const wait: MockS["wait"] = [];
  for (const [sid, o] of Object.entries(by)) {
    const mine = R.of(sid), math = mine.filter((s) => s.category === "수학"), sci = mine.filter((s) => s.category === "과학");
    // 본 과목만(원장님 답 2026-12-06): 반이 본 과목 중 이 학생이 실제로 본 과목으로 합계·만점·환산을 낸다. 빈 과목은 결석이면 '안 봄', 아니면 '입력 전'(검수 M-1)
    const tm = math.filter((s) => o[s.id] != null), ts = sci.filter((s) => o[s.id] != null);
    const off = (s: Subject) => o[s.id] == null && absent.has(`${sid}:${s.id}`), wt = (s: Subject) => o[s.id] == null && !absent.has(`${sid}:${s.id}`);
    const wm = math.some(wt), ws = sci.some(wt);
    const cmx = sumMax(math), csx = sumMax(sci); // 반 과목 전체의 만점 — 하나라도 만점이 없으면 null(지금 규칙 그대로: 백분율·환산 빈칸)
    const omx = tm.length && !wm ? sumMax(tm) : cmx, osx = ts.length && !ws ? sumMax(ts) : csx; // 입력 전 과목이 있는 갈래는 반 과목 전체 만점(전과 같음)
    o.mx = omx; o.sx = osx;
    const miss = mine.filter(off).map((s) => s.id), w = mine.filter(wt).map((s) => s.id);
    if (miss.length) { o.miss = miss; o.part = { m: math.some(off), s: sci.some(off) }; }
    if (w.length) { o.wait = w; wait.push({ student_id: sid, ids: w }); }
    if (tm.length && !wm) o.ms = tm.reduce((a, s) => a + o[s.id], 0);
    if (ts.length && !ws) o.ss = ts.reduce((a, s) => a + o[s.id], 0);
    if (o.ms != null && cmx != null && omx) o.pm = o.ms / omx * 100;
    if (o.ss != null && csx != null && osx) o.ps = o.ss / osx * 100;
    if (w.length) continue; // 입력 전 과목이 있으면 총점·환산·석차는 채워질 때까지 내지 않는다
    if (o.ms == null && o.ss == null) continue;
    if (!math.length || !sci.length) continue; // 반이 수학·과학 중 한 갈래만 본 회차는 총점·환산을 비운다(전과 같음)
    o.tot = (o.ms ?? 0) + (o.ss ?? 0);
    const tmx = o.ms != null ? omx : 0, tsx = o.ss != null ? osx : 0;
    if (tmx != null && tsx != null) o.tx = tmx + tsx;
    // 환산 총점(200): 반이 수학·과학을 모두 봤고 만점이 다 있을 때(지금 규칙). 학생이 한 갈래를 통째로 안 봤으면 본 갈래의 백분율 × 2(문서 61 1-3-3)
    if (!cmx || !csx) continue;
    if (o.pm != null && o.ps != null) { o.cm = o.ms! / omx! * 100 * fm; o.cs = o.ss! / osx! * 100 * fs; o.conv = o.cm + o.cs; }
    else if (o.pm != null) { o.cm = o.ms! / omx! * 100 * fm; o.conv = o.pm * (fm + fs); }
    else if (o.ps != null) { o.cs = o.ss! / osx! * 100 * fs; o.conv = o.ps * (fm + fs); }
    if (o.conv != null) o.pt = o.tot / o.tx! * 100;
  }
  // 점수가 하나도 없는 수강생: 반이 이 회차를 봤고(그 반에 점수가 있음) 모든 과목이 결석이 아니면 '입력 전'(줄은 없음). 모두 결석이면 안 본 학생(전 과목 결시)
  for (const sid of order) if (!got[sid] && R.has(sid)) {
    const w = R.of(sid).filter((s) => !absent.has(`${sid}:${s.id}`)).map((s) => s.id);
    if (w.length) wait.push({ student_id: sid, ids: w });
  }
  // 합계 원점수의 평균·상위 %는 그 갈래 과목을 다 본 학생끼리만 견준다(과목 수가 다르면 원점수는 견줄 수 없음). 일부 과목만 본 학생은 백분율로 견준다(sumPct)
  const col = (k: string | number, ok: (o: MockSum) => boolean = () => true) => Object.values(by).filter(ok).map((o) => (o as Record<string | number, number>)[k]).filter((v) => v != null);
  const stat = (k: string | number, blank = false): MockStat => { const v = col(k); return { avg: blank ? null : mean(v), vals: v }; };
  const sumStat = (k: "ms" | "ss" | "tot", blank: boolean): MockStat => { const v = col(k, (o) => !partOf(o, k)); return { avg: blank ? null : mean(v), vals: v }; };
  const mix = R.mixed;
  const S: MockS = {
    max: p.max, mx, sx, by, sub: {}, ms: sumStat("ms", mix.m), ss: sumStat("ss", mix.s), tot: sumStat("tot", mix.m || mix.s), conv: stat("conv"), cm: stat("cm"), cs: stat("cs"),
    cnt: 0, rank: (_v: number) => 0, used: R.used.map((s) => s.id), of: (sid) => R.of(sid).map((s) => s.id), mixed: mix, groups: R.groups, pm: stat("pm"), ps: stat("ps"), pt: stat("pt"), wait,
  };
  for (const s of p.subjects) S.sub[s.id] = stat(s.id);
  const rk = [...col("conv")].sort((a, b) => b - a);
  S.rank = (v: number) => rk.indexOf(v) + 1; S.cnt = rk.length;
  return S;
}

export interface MockCell { v: number | null; max: number | null; avg: number | null; pct: number | null }
/** miss: 그 회차에 이 학생이 안 본 과목 이름(반이 본 과목 중) — 있으면 화면이 '일부 과목'으로 알린다 */
export interface MockTable { round: number; date: string; rows: { label: string; sum: boolean; c: MockCell }[]; conv: MockCell; miss: string[] | null; /** 환산 비율이 잘못돼 환산을 내지 않은 회 */ bad?: boolean; /** 그 회차 평균 · 상위 %의 기준 인원(종이의 풀이 글) */ basis?: MockS["basis"] }
/** 리포트용 학생 한 명의 모의고사 성적표(원본 mockReportTable): 원점수가 있는 회차만 */
/** a · b: 기간 첫 · 끝 회차, R: 기간 회차 목록(리포트 기간 설정 — 주면 a · b 대신, 이어지지 않아도 됨) */
export function mockTable(r: Row, a: number, b: number, subjects: Subject[], byRound: (m: number) => MockS, dateOf: (m: number) => string, R?: number[]): MockTable[] {
  const out: MockTable[] = [];
  const ms: number[] = [];
  if (R) { for (const m of [...R].sort((x, y) => x - y)) if (r.raw && r.raw[m]) ms.push(m); }
  else for (let m = a; m <= b; m++) if (r.raw && r.raw[m]) ms.push(m);
  // 줄 = 표에 놓인 회차 중 어느 회차에든 이 학생의 반이 본 과목(그 기간에 그 반에서 아무도 안 본 '정수' 같은 과목 줄은 뺀다, 문서 61 1-3)
  const seen = (s: Subject) => ms.some((m) => byRound(m).of(r.student_id).includes(s.id));
  const math = subjects.filter((s) => s.category === "수학" && seen(s)), sci = subjects.filter((s) => s.category === "과학" && seen(s));
  for (const m of ms) {
    const S = byRound(m), o = S.by[r.student_id] ?? {} as MockSum;
    const cell = (v: number | undefined, mx: number | null, st: MockStat): MockCell => v == null ? { v: null, max: mx, avg: null, pct: null } : { v, max: mx, avg: st.avg, pct: pctOf(st.vals, v) };
    // 합계 칸: 만점은 이 학생의 반이 본 과목 합, 상위 %는 반마다 과목이 다르면 백분율로(sumPct)
    const sumCell = (k: "ms" | "ss" | "tot", mx: number | null, st: MockStat): MockCell => o[k] == null ? { v: null, max: mx, avg: null, pct: null } : { v: o[k]!, max: mx, avg: partOf(o, k) && !o.zero ? null : st.avg, pct: sumPct(S, o, k) };
    const rows: MockTable["rows"] = [
      ...math.map((s) => ({ label: s.name, sum: false, c: cell(markOf(o, s.id), S.max[s.id] ?? null, S.sub[s.id]) })),
      { label: "수학 합계", sum: true, c: sumCell("ms", o.mx ?? S.mx, S.ms) },
      ...sci.map((s) => ({ label: s.name, sum: false, c: cell(markOf(o, s.id), S.max[s.id] ?? null, S.sub[s.id]) })),
      { label: "과학 합계", sum: true, c: sumCell("ss", o.sx ?? S.sx, S.ss) },
      { label: "총점", sum: true, c: sumCell("tot", o.tx != null ? o.tx : (o.mx ?? S.mx) != null && (o.sx ?? S.sx) != null ? (o.mx ?? S.mx)! + (o.sx ?? S.sx)! : null, S.tot) },
    ];
    const miss = o.miss ? o.miss.map((id) => subjects.find((s) => s.id === id)?.name ?? "") : null;
    out.push({ round: m, date: dateOf(m), rows, conv: o.conv != null ? { v: o.conv, max: S.full ?? FULL, avg: S.conv.avg, pct: pctOf(S.conv.vals, o.conv) } : { v: null, max: S.full ?? FULL, avg: null, pct: null }, miss, ...(S.bad ? { bad: true } : {}), ...(S.basis ? { basis: S.basis } : {}) });
  }
  return out;
}

/* ───────── 사후관리 한 줄 (원본 fuSummary) ───────── */
export const FOLLOW_KINDS = ["보충수업", "학생 상담", "학부모 상담", "과제 재제출", "기타"];
/** k차 리포트: 지난 리포트(k−1차) 뒤 기간의 그 학생 조치 기록 종류별 횟수. 1차이거나 기록이 없으면 null. */
export function fuSummary(studentId: string, k: number, wins: Win[], follows: { student_id: string; on_date: string; kind: string }[]): string | null {
  if (k < 2) return null;
  const w = wins.find((x) => x.k === k - 1);
  if (!w) return null;
  const L = follows.filter((f) => f.student_id === studentId && f.on_date >= w.from && f.on_date < w.to);
  if (!L.length) return null;
  const c: Record<string, number> = {};
  for (const f of L) c[f.kind] = (c[f.kind] ?? 0) + 1;
  return `지난 리포트 이후(${w.label}) 학원에서 ${FOLLOW_KINDS.filter((t) => c[t]).map((t) => `${t} ${c[t]}회`).join(", ")}를 진행했습니다.`;
}

/** 과제 평균 → 등급 글자(원본 hwL). scale = 평가 설정의 과제 등급 점수(없으면 처음 값) */
export function hwLetter(v: number | null, scale?: Record<string, number>): string {
  const m = hwMin(scale), up = (min: number) => R9(v!) >= R9(min); // 평균이 딱 그 점수인데 소수 끝자리 때문에 한 등급 낮게 적히지 않게
  return v == null ? "-" : up(m.A) ? "A" : up(m.B) ? "B" : up(m.C) ? "C" : "D";
}

/** 차트 아래 설명 문장(원본 chartNote) */
export function chartNote(r: Row, st: Stats, h1: Adm | null, hope1: string, RR: number[]): string {
  const rs = r.trend.filter((t) => RR.includes(t.round));
  const pm = mean(rs.map((t) => t.comp)), cAvg = mean(rs.map((t) => st.round[t.round] && st.round[t.round].comp).filter((v): v is number => v != null));
  if (!rs.length) return RR.length ? `이 기간의 ${EV}(${roundsLabel(RR)}회) 점수가 없습니다.` : `이 리포트에는 ${EV}를 넣지 않았습니다.`;
  return `${roundsLabel(RR)}회 ${EV} 환산 총점은 ${rs.map((t) => f1(t.comp)).join(" → ")}점이고, 기간 평균 ${f1(pm)}점은 ${vsAvg(pm, cAvg)}.${vsCut(h1, hope1)}`;
}
