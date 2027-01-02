// 평가 결과 자료 모양과 '강점·보완할 점' 문구(참고사이트 strengths 와 같은 기준: 반 평균과 ±3점). 칸 이름 mock = 실전특강 평가(문서 61).
import { html, nothing, type TemplateResult } from "lit-html";
import { EV } from "../../shared/core/class_words";
import { fix1 as f1, lineGap, R9, sign1 as sg } from "../../shared/core/round1";
import { FULL, fullShort } from "../../shared/core/mock_full";
export interface Comp { attendance: number; textbook: number; attitude: number; activity: number; homework: number | null; test: number | null; mock: number | null; nt: number; ded: number; total: number; actN: number;
  /** 옮겨 온 횟수(날짜를 모르는 지난 결석 · 지각 · 교재 미지참 · 태도 지적). 0 이 아닐 때만 옴 — 위 점수에 이미 더해져 있다 */
  car?: Car }
export interface Car { abs: number; late: number; book: number; beh: number }
export const CAR_KO: [keyof Car, string][] = [["abs", "결석"], ["late", "지각"], ["book", "교재 미지참"], ["beh", "태도 지적"]];
/** '결석 2 · 지각 1'(0 은 뺌) */
export const carText = (c: Partial<Car>): string => CAR_KO.filter(([k]) => (c[k] ?? 0) > 0).map(([k, l]) => `${l} ${c[k]}번`).join(" · ");
/** 학부모께 나가는 리포트 종이의 글(그대로 둔다): 결석 3 · 지각 1 */
export const carPaper = (c: Partial<Car>): string => CAR_KO.filter(([k]) => (c[k] ?? 0) > 0).map(([k, l]) => `${l} ${c[k]}`).join(" · ");
/** part: 그 회차에 안 본 과목 이름(0점으로 센 값 — '일부 과목') */
export interface Trend { round: number; math: number | null; sci: number | null; comp: number; part?: string[]; full?: number }
/** 커트라인 판단(그룹마다): 학생 최근 실전특강 평가 3회 평균 − 그룹 안전선 평균 */
export interface Adm { gi: number; gname: string; cut: number | null; stu: number | null; m: number | null; pv: string | null; rounds?: number[]; part?: number[]; /** 판단에 쓴 회의 환산 만점(200 이 아닐 때만) */ full?: number; /** 총점은 넘었는데 수학 환산이 모자라 '안전'이 아닌 때만 */ math?: { cut: number; stu: number; m: number } }
export interface EvRow {
  student_id: string; name: string; name_no: number; comp: Record<string, Comp>; sub: Record<string, number>;
  math: number | null; sci: number | null; final: number | null; weak: number | null; rank: number; class_id?: number | null;
  /** 반 명단 '전체'에서만: 반 석차(rank 는 표에 나온 학생 모두 가운데 석차) */
  crank?: number;
  note: number; ntM: number; ntS: number; ntBy: { m: Record<string, number>; s: Record<string, number> };
  agg: { att: number | null; hw: number | null; test: number | null; act: number };
  trend: Trend[]; mockMath: number | null; mockSci: number | null; mockRecent: number | null;
  /** 성적표에 싣는 회(본 회 + 환산 비율이 잘못돼 환산만 없는 회) */
  raw?: Record<string, unknown>;
  /** 휴회로 안 본 회(시험 날 휴회 중 — 셈에서 뺌). 없으면 안 옴 */
  pause?: number[];
  /** 최근 3회 중 '일부 과목' 회차 */
  mockPart?: number[];
  hope1: string; hope2: string; adm: Adm[]; h1: Adm | null; rec: Adm | null;
  /** 그 학기 주간 기록 줄 수(서버 lib/weekly_eval.ts). 0 = 기록 없음 — 석차 · 반 통계에서 빠짐. 옛 서버(칸 없음)는 기록 있음으로 본다 */
  nrec?: number;
}
/** 주간 기록이 하나도 없는 학생: 점수(감점식이라 빈 학생도 20.0 이 나옴) 대신 '기록 없음', 석차 '-'(총괄 12-23) */
export const noRec = (r: EvRow): boolean => r.nrec === 0;
export interface EvStats {
  n: number; sub: Record<string, number | null>; math: number | null; sci: number | null; final: number | null; mockMath: number | null; mockSci: number | null;
  mockRecent: number | null; note: number | null; ntM: number | null; ntS: number | null; test: number | null; hw: number | null; act: number | null; att: number | null;
  round: Record<string, { comp: number; math: number | null; sci: number | null }>;
}
export interface EvWeek { no: number; label: string; from: string; to: string; mock: boolean; round: number | null }
/** 실전특강 평가 시험 회차(DB 0038 eval_rounds — 수업과 따로). 커트라인은 이 번호에 붙는다 */
export interface EvRound { round: number; id: number; name: string; date: string; has: boolean; /** 잘못 저장된 환산 비율 글(이 회는 환산 · 석차를 내지 않음 — 비율 오류) */ bad?: string[]; /** 환산 만점이 200 이 아닌 회에만 */ full?: number }
/** 회차 → 환산 만점(보통 200) */
export const fullIn = (rounds?: { round: number; full?: number }[]) => (m: number): number => rounds?.find((x) => x.round === m)?.full ?? FULL;
/** 점수가 있는 회 수(위 카드 · 표 이름의 회 수) */
export const scoredN = (rounds: { has: boolean }[]): number => rounds.filter((x) => x.has).length;
/** 이 학기 기간(시작 날 ~ 끝 날)에 본 모의고사가 있는가: 점수가 있거나 시험 날이 지난 회(앞날로 잡아 둔 시험은 아직 본 것이 아님). 서버 weekly/dashboard.ts exam.none 과 같은 규칙 */
export const anyMock = (rounds: { has: boolean; date: string }[], today: string): boolean => rounds.some((x) => x.has || (!!x.date && x.date <= today));
/** 한 회도 없을 때의 글 */
export const NO_MOCK = `이 학기 기간에 본 ${EV}가 아직 없습니다`;
/** 그때 모의고사 몫을 어떻게 셈하는지(평가 학생 창 · 리포트 종이가 같이 쓰는 글) */
export const MOCK_OFF = `본 ${EV}가 없어 ${EV} 몫은 빼고 남은 비율로 셈합니다`;
/** 모의고사 빼기(그 회를 그 학생 셈에서 뺌) · 까닭 한 줄(옛 기록은 "") · 뺀 때 · 뺀 분(계정 이름) */
export interface EvSkip { mock_id: number; student_id: string; reason: string; at: string; by_name: string }
export interface EvSubject { id: number; name: string; category: string; sort: number }
export type Cut = Record<string, Record<string, number | null>>;
export interface EvResp {
  /** st = 표에 나온 학생의 평균. class_st = '전체'에서만: 반마다의 평균(학생 상세의 '반 평균') */
  rows: EvRow[]; st: EvStats; class_st?: Record<string, EvStats>; weeks: EvWeek[]; rounds: EvRound[]; subjects: EvSubject[]; cat_weights: Record<string, number>; weights: Record<string, number>;
  cut: Cut; groups: string[]; schools: [string, number][];
  /** 모의 몫 셈 방식(avg = 회 환산 평균 · subject = 과목마다) */
  mock_mode: string; skips: EvSkip[];
  /** 발표(count = 횟수 · grade = 0~5점) · 테스트(week = 위클리테스트 · review = 복습 테스트와 함께) 셈 방식 */
  act_mode?: string; test_mode?: string;
  /** 감점 · 가점(0048): 결석 abs · 지각 late · 교재 book · 태도 beh · 발표 act. 옛 응답에는 없음 = 고정값 */
  points?: Points;
  /** 모의 몫이 과목마다인데 이은 모의고사에 같은 이름의 칸이 없는 과목 */
  mock_miss?: string[];
}

export interface Points { abs: number; late: number; book: number; beh: number; act: number }
/** 정하지 않았을 때의 감점 · 가점. 서버 lib/weekly_eval.ts RULES_DEF.points 와 같은 값 */
export const PT_DEF: Points = { abs: 5, late: 2, book: 5, beh: 3, act: 5 };
/** 엑셀 기록표 방식(셈 방식 셋이 모두 기록표 꼴 — 빈 발표 · 모의 0점)인가. 서버 lib/weekly_eval.ts sheetWay 와 같은 규칙 */
export const sheetWay = (r: { mock_mode?: string; act_mode?: string; test_mode?: string }): boolean => r.mock_mode !== "subject" && r.act_mode !== "count" && r.test_mode !== "week";

/** 테스트 이름: 복습 테스트와 수업마다 점수를 함께 평균하는 학기는 '테스트'. 서버 lib/weekly_eval.ts testWord 와 같은 규칙(값이 없는 옛 응답은 기본 셈 이름) */
export const testWord = (r: { test_mode?: string }): string => r.test_mode === "review" ? "테스트" : "위클리테스트";
/** 발표 항목 이름(넣는 값이 횟수든 0~5점이든 하나) */
export const ACT_WORD = "발표 점수";

/** '안 본 과목 있음' 표(검수 M-2. 학부모께 나가는 종이는 word 로 옛 이름 '일부 과목' 그대로): 그 값에 안 본 과목을 0점으로 센 회차가 섞였을 때. 마우스를 올리면 회차를 보인다. 없으면 아무것도 안 그림 */
export function partTag(rounds: number[] | null | undefined, trend?: Trend[], word = "안 본 과목 있음"): TemplateResult | typeof nothing {
  if (!rounds || !rounds.length) return nothing;
  const t = rounds.map((m) => { const x = trend?.find((y) => y.round === m); return `${m}회${x?.part ? `(${x.part.join("·")} 안 봄)` : ""}`; }).join(", ");
  return html` <span class="chip warn" title=${`${t} — 안 본 과목을 0점으로 계산한 회차가 들어 있습니다`}>${word}</span>`;
}

/** 판단 글자(안전·근접·소신·도전) → 칩 색 */
export const pvClass = (pv: string | null | undefined) => pv === "안전" ? "ok" : pv === "근접" ? "info" : pv === "소신" ? "warn" : pv === "도전" ? "bad" : "";
export const schoolLabel = (n: string) => (n === "한국과학영재학교" ? n + "(부산)" : n);

export { f1, sg };
/** 차이 칸 · 차이 글 뒤에 붙는 수학의 차이: 총점은 넘었는데 수학만 모자라 '안전'이 아닌 때만 */
export const mathGap = (a: Pick<Adm, "math"> | null | undefined, /** 줄이 꺾이는 좁은 칸은 가운뎃점 없이 */ dot = "· "): TemplateResult | typeof nothing => a?.math ? html` <span class="note nw" data-testid="math-gap">${dot}수학 ${lineGap(a.math.m)}</span>` : nothing;

/** 1지망을 넣지 않은 학생의 한 줄 글(휴대폰 카드 — 표는 세 칸으로 나눔, 원장님 12-31): 지망 없음 · 가장 가까운 학교 (안전선과의 차이). 견줄 모의고사나 안전선이 없으면 '지망 없음'만 */
export const noHope = (r: EvRow): string => { const n = nearOf(r); return n ? `지망 없음 · ${schoolLabel(n.gname)} (${lineGap(n.m)}${n.math ? ` · 수학 ${lineGap(n.math.m)}` : ""})` : "지망 없음"; };
/** 가장 가까운 학교 = 합격선과의 차이가 (넘었든 모자라든) 가장 작은 학교, 같으면 학교 차례. '우리 판단'(rec = 합격선을 넘은 첫 학교)과 다르다 */
export const nearOf = (r: EvRow): Adm | null => r.adm.filter((a) => a.m != null).reduce<Adm | null>((p, a) => (!p || R9(Math.abs(a.m!)) < R9(Math.abs(p.m!)) ? a : p), null);

interface Item { d: number; t: string; s: string }
/** 강점·보완할 점 각 3개까지(원본 strengths 와 같은 항목·기준·문구). 리포트(서버 lib/weekly_report.ts strengths)와 같은 견줌 — 딱 3점 · 6점 차이가 소수 끝자리 때문에 한쪽에만 나오지 않게 R9 로 */
export function strengths(r: EvRow, st: EvStats, subjects: EvSubject[], m: { act_mode?: string; test_mode?: string; rounds?: { round: number; full?: number }[] }): { good: Item[]; bad: Item[] } {
  const G: Item[] = [], B: Item[] = [];
  const push = (d: number, t: string, s: string) => { if (R9(d) >= 3) G.push({ d, t, s }); if (R9(d) <= -3) B.push({ d: -d, t, s }); };
  for (const sb of subjects) {
    const v = r.sub[sb.id], a = st.sub[sb.id];
    if (v == null || a == null) continue;
    const d = v - a;
    push(d, `${sb.name} 과목 점수 ${f1(v)}점, 반 평균 ${f1(a)}보다 ${sg(d)}`, `${sb.name}(반 평균 ${sg(d)})`);
  }
  if (r.mockMath != null && st.mockMath != null) { const d = r.mockMath - st.mockMath; push(d, `${EV} 수학 평균 ${f1(r.mockMath)}점, 반 평균 ${f1(st.mockMath)}보다 ${sg(d)}`, `${EV} 수학(${sg(d)})`); }
  if (r.mockSci != null && st.mockSci != null) { const d = r.mockSci - st.mockSci; push(d, `${EV} 과학 평균 ${f1(r.mockSci)}점, 반 평균 ${f1(st.mockSci)}보다 ${sg(d)}`, `${EV} 과학(${sg(d)})`); }
  if (r.trend.length >= 2) {
    const a = r.trend[0], b = r.trend[r.trend.length - 1], d = b.comp - a.comp;
    // 만점이 다른 두 회는 점수를 그대로 견줄 수 없어 흐름 글을 내지 않는다(리포트와 같음)
    if (R9(Math.abs(d)) >= 6 && fullIn(m.rounds)(a.round) === fullIn(m.rounds)(b.round)) push(d / 2, `${EV} 종합 ${a.round}회 ${f1(a.comp)} → ${b.round}회 ${f1(b.comp)} (${sg(d)}, ${fullShort([a.round, b.round], fullIn(m.rounds), "점")})`, d > 0 ? `${EV} 상승 흐름(${sg(d)})` : `${EV} 하락 흐름(${sg(d)})`);
  }
  if (r.agg.test != null && st.test != null) { const d = r.agg.test - st.test; push(d, `${testWord(m)} 평균 ${f1(r.agg.test)}점, 반 평균 ${f1(st.test)}보다 ${sg(d)}`, `테스트(${sg(d)})`); }
  if (r.agg.hw != null && st.hw != null) { const d = (r.agg.hw - st.hw) / 3; push(d, `과제 평균 ${f1(r.agg.hw)}점, 반 평균 ${f1(st.hw)}`, "과제 성실도"); }
  if (r.note >= 2) B.push({ d: 2 * r.note, t: `노트정리 미흡 ${r.note}회 (오답노트 ${r.ntM} · 이론노트 ${r.ntS})`, s: "노트정리" });
  else if (r.note === 0 && st.note != null && R9(st.note) >= 1.5) G.push({ d: st.note * 2, t: `노트정리 미흡 0회 (반 평균 ${f1(st.note)}회)`, s: "노트정리 성실도" });
  if (st.act != null) {
    const d = r.agg.act - st.act;
    if (R9(Math.abs(d)) >= R9(Math.max(3, st.act * 0.2))) push(Math.sign(d) * Math.max(3, Math.abs(d) / 3), `${ACT_WORD} ${f1(r.agg.act)}점, 반 평균 ${f1(st.act)}점보다 ${sg(d)}`, "수업 발표");
  }
  G.sort((a, b) => R9(b.d) - R9(a.d)); B.sort((a, b) => R9(b.d) - R9(a.d));
  return { good: G.slice(0, 3), bad: B.slice(0, 3) };
}
