// 온라인 진단 › 성적표 종이의 자료 꼴 · 화면 상태 · 종이에 보일 줄(셈은 서버 값 그대로, 여기서는 반올림해 보이기만). 종이 = report_sheet.ts.
//   영역별 한 줄 평 = 정해진 문장 틀(AI 부름 없음): 앞 문장 = 평균 대비(만점의 5% 안이면 '비슷'), 뒤 문장 = 정답률 구간(90 · 70 · 50 · 30). 종이에 보이는 숫자로만 가른다.
import type { AvgSet } from "../../shared/core/diag_calc";
import { pct0, round1 } from "../../shared/core/round1";
import type { AiBlock } from "../../shared/ui/ai_block";
import { pt } from "./common";

export interface Comment { kind: string; section: string; body: string; source: string; ver: number }
export interface Item { no: number; section: string; difficulty: string; score: number | null; max: number; correct: boolean | null }
export interface Rep {
  attempt: { id: number; paper_title: string; taker_name: string; grade: string; class_name: string; grade_status: string; total: number | null; max: number | null; test_date: string | null; is_overtime: boolean; ver: number };
  overall: { pct: number; level: string; label: string; population: number };
  sections: { key: string; ko: string; s: number; m: number; pct: number; level: string }[];
  difficulties: { key: string; s: number; m: number }[];
  recommend: string | null; chosen: string; classes: string[]; class_avg: AvgSet | null; all_avg: AvgSet; lowest: boolean; comments: Comment[]; items: Item[];
  /** 코멘트를 AI 로 만들 수 없는 까닭(서버 판정, 없으면 null) */
  comment_ai?: AiBlock | null;
}
export type AvgMode = "all" | "overall" | "class";
/** 성적표 화면 상태(보기 창을 닫아도 남는 고르기): 평균 보이기 · 최저학급 · 가로 인쇄 · 문항별 정답표 */
export const V = { mode: "all" as AvgMode, lowest: false, land: false, qtable: true };

/** 셋째 코멘트 칸(kind note)의 이름 — 종이 제목 · 고치는 칸 이름 한곳(원본 이름 '기타사항', 원장님 12-24) */
export const NOTE_KO = "선생님 한마디";
/** 첫째 코멘트 칸(kind overall)의 이름 — 종이 제목 · 고치는 칸 · 안내 글 한곳(원본 이름 '종합 코멘트', 원장님 12-24) */
export const OVERALL_KO = "학습 TIP";
export const commentOf = (r: Rep, kind: string, section = "") => r.comments.find((c) => c.kind === kind && c.section === section);
export const pctText = (p: number) => `상위 ${pt(round1(p))}%`;
const r1 = (v: number | null | undefined) => (v == null ? null : round1(v));
/** 표·그래프에 보일 평균 갈래(학급만인데 학급 평균이 없으면 전체 평균 — 원본 updateSectionHeaders) */
export function avgCols(r: Rep): { all: boolean; cls: boolean } {
  const has = !!r.class_avg;
  if (V.mode === "overall") return { all: true, cls: false };
  if (V.mode === "class") return { all: !has, cls: has };
  return { all: true, cls: has };
}
/** 학급 평균 이름(표 머리·범례) */
export const clsLabel = (r: Rep) => (r.lowest ? "최저학급 평균" : "학급 평균");

/** 종이에 보일 한 줄(영역 또는 합계). all·cls = 고른 평균만(안 보이면 undefined, 값이 없으면 null), rate = 정답률 정수 % */
export interface Line { key: string; ko: string; s: number | null; m: number; rate: number | null; pct: number; level: string; all?: number | null; cls?: number | null }
/** 시험지에 있는 영역만(만점 0 인 영역은 뺀다) */
export function lines(r: Rep): Line[] {
  const c = avgCols(r);
  return r.sections.filter((s) => s.m > 0).map((s) => ({ key: s.key, ko: s.ko, s: s.s, m: s.m, rate: pct0(s.s, s.m), pct: s.pct, level: s.level,
    ...(c.all ? { all: r1(r.all_avg[s.key as keyof AvgSet]) } : {}), ...(c.cls ? { cls: r1(r.class_avg?.[s.key as keyof AvgSet]) } : {}) }));
}
export function totalLine(r: Rep): Line {
  const a = r.attempt, c = avgCols(r), m = a.max ?? 0;
  return { key: "total", ko: "합계", s: a.total, m, rate: m ? pct0(a.total ?? 0, m) : null, pct: r.overall.pct, level: r.overall.level,
    ...(c.all ? { all: r1(r.all_avg.total) } : {}), ...(c.cls ? { cls: r1(r.class_avg?.total) } : {}) };
}

const BANDS: [number, string][] = [
  [90, "거의 다 맞혔습니다. 한 단계 어려운 문제로 넓혀 갈 때입니다."],
  [70, "잘 이해하고 있습니다. 틀린 문항만 골라 다시 보면 됩니다."],
  [50, "기본은 갖추었습니다. 자주 틀리는 유형을 연습할 때입니다."],
  [30, "흔들리는 부분이 많습니다. 기본 개념부터 다져야 합니다."],
  [0, "기초를 새로 세울 영역입니다. 쉬운 문제부터 시작합니다."],
];
/** 영역별 한 줄 평 — 그 영역의 코멘트(AI · 선생님)가 없을 때만 대신 쓴다(report_parts.ts says) */
export function say(l: Line, clsName: string): string {
  if (l.s == null || l.rate == null) return "";
  const [name, avg] = l.all != null ? ["전체 평균", l.all] : [clsName, l.cls];
  const gap = avg == null ? null : l.s - avg;
  const than = gap == null ? "" : Math.abs(gap) < l.m * 0.05 ? `${name}과 비슷합니다. ` : `${name}보다 ${gap > 0 ? "높습니다" : "낮습니다"}. `;
  return than + BANDS.find(([p]) => l.rate! >= p)![1];
}
