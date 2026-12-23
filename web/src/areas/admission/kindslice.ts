// 작업공간 A 자소서·면접 목록을 학교 구분 하나로 나눠 보기(항목 170, 입시 목록 짜임 문서 4절 — PR #312).
//   자소서 = 왼쪽 [영재학교 자소서] · [과학고 자소서] 두 목록. 면접 = 왼쪽 [생기부 기반 질문] · [자소서 기반 질문] + 목록 위 탭 [영재학교 | 과학고](주소 ?kind=gifted|sci).
//   목록에 나오는 학생: 그 구분의 지원학교가 있는 학생 + 학교 미정 학생(두 학교 다 비어 있음 — 두 목록 모두에 '학교 미정'으로, 총괄 결정).
//   그래서 예전 한 목록에 보이던 학생은 새 두 목록 중 적어도 하나에 나온다. 작업공간 B 목록은 나누지 않는다(kind = '').
import { html, type TemplateResult } from "lit-html";
import { withQ } from "../../shared/core/route";
import type { Tab } from "../../shell/layout";
import { L, type Row } from "./state";
import { KIND_KO } from "./essayschools";

export type SliceKind = "gifted" | "sci";
/** kind = 지금 목록의 학교 구분('' = 나누지 않음) · iq = 면접 목록의 종류(생기부 기반 record · 자소서 기반 ps, '' = 면접 목록 아님) */
export const SL = { kind: "" as "" | SliceKind, iq: "" as "" | "record" | "ps", /** 마지막으로 연 입시 목록(안쪽 꼴 이름 — 머리 경로가 그 목록으로) */ page: "",
  /** 면접 목록을 주소 ?kind 도 앞 탭도 없이 열어 영재학교 탭이 저절로 골라졌나 — 목록이 오면 그 탭이 비었고 과학고 탭에 학생이 있으면 과학고로(view.ts, 찾기 시험 A32) */
  auto: false };

const t = (s: string | null | undefined) => (s ?? "").trim();
/** 영재학교·과학고 지원학교가 둘 다 비었는가 */
export const undecided = (r: Row): boolean => !t(r.gifted_school) && !t(r.target_school);
/** 지금 목록(구분)에 나오는 줄인가 */
export const inSlice = (r: Row): boolean => !SL.kind || undecided(r) || !!t(SL.kind === "gifted" ? r.gifted_school : r.target_school);
/** 그 구분의 지원학교(거르기 칸 값) */
export const sliceSchool = (r: Row): string => t(SL.kind === "gifted" ? r.gifted_school : r.target_school);
/** 지원학교 칸: 그 구분의 학교 하나, 학교 미정이면 '학교 미정' 표시 */
export const sliceSchoolCell = (r: Row): TemplateResult => (undecided(r)
  ? html`<span class="chip warn" title="영재학교·과학고 지원학교가 아직 없어 두 목록에 다 나옵니다">학교 미정</span>`
  : html`${sliceSchool(r)}`);

/** 목록을 열 때 정한다: 자소서는 목록이 곧 구분, 면접은 주소 ?kind=. 주소에 없으면 바로 앞 면접 목록의 탭(왼쪽 두 줄을 오가도 학교가 그대로),
 *  그것도 없으면 영재학교(먼저 보는 학교, 원장님 12-08). 작업공간 B 는 나누지 않음 */
export function enterSlice(page: string, lp: { iq?: "record" | "ps"; kind?: SliceKind }, fo: boolean, qKind: string | undefined): void {
  const was = SL.iq ? SL.kind : "", wasAuto = SL.auto && SL.page === page; // 화면을 다시 그릴 때마다 불림 — 목록이 오기 전에 저절로 고른 표시를 지우지 않게
  SL.page = page;
  SL.iq = !fo && lp.iq ? lp.iq : "";
  const asked = qKind === "sci" || qKind === "gifted";
  SL.kind = fo ? "" : lp.iq ? (asked ? qKind : was || "gifted") : lp.kind ?? "";
  SL.auto = !fo && !!lp.iq && !asked && (wasAuto || !was);
}
/** 지금 자소서·면접 목록이 학교 구분 하나로 나뉘어 있나(작업공간 A) */
export const slicing = (): boolean => !!SL.kind && (L.view === "essay" || L.view === "iq");
/** 학교 구분 하나로 나뉜 목록이 비었는데 다른 구분에 학생이 있으면 그쪽을 알려 준다(걸음 시험 — 과학고만 지원한 학생이
 *  [영재학교] 탭에서 '입시 학생이 없습니다 … 등록하세요'로 보였다). count = 학교 구분을 빼고 센 학생 수(비었을 때만 셈) */
export function slicedAway(count: () => number): string {
  if (!slicing()) return "";
  const n = count();
  if (!n || !SL.kind) return "";
  const other = SL.kind === "gifted" ? "sci" : "gifted";
  return `${KIND_KO[SL.kind]} 지원 학생이 없습니다. ${SL.iq ? `위 [${KIND_KO[other]}] 탭` : `왼쪽 [${KIND_KO[other]} 자소서] 목록`}에 ${n}명이 있습니다.`;
}
/** 면접 두 목록 위 탭 [영재학교 | 과학고](공용 머리 탭 꼴 — 주소 ?kind=, 다른 조건(학급 k 등)은 그대로 가져감). 면접 목록이 아니면 없음 */
export const sliceTabs = (list: string, q: Record<string, string | number>): Tab[] | undefined =>
  (SL.iq ? (["gifted", "sci"] as const).map((k) => ({ key: k, label: KIND_KO[k], href: withQ(list, { ...q, kind: k }) })) : undefined);
/** 저절로 고를 면접 탭(면접 목록을 ?kind · 앞 탭 없이 열 때 — 위 메뉴 · 홈 · 왼쪽 목록 첫 진입): 그 학교 지원학교가 정해진 학생이 있는 탭.
 *  학교 미정 학생은 두 탭 다 나와 견줄 때 빼고 센다(찾기 시험 A32 재시험: 영재학교 탭에 학교 미정 학생만 있어 비지 않았다고 보고 영재학교로 열었다).
 *  정해진 학생이 둘 다 있으면 영재학교, 둘 다 없으면 목록이 있는 탭, 그것도 없으면 영재학교. rows = 지금 SL.kind 로 거른 목록 */
export function autoKind(rows: () => Row[]): SliceKind {
  const seen = (k: SliceKind) => { SL.kind = k; const l = rows(); return { all: l.length, set: l.filter((r) => !undecided(r)).length }; };
  const g = seen("gifted"), c = seen("sci");
  return g.set ? "gifted" : c.set ? "sci" : g.all ? "gifted" : c.all ? "sci" : "gifted";
}
