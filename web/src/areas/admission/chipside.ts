// 입시 › 생기부 진단(작업공간 A)의 빠른 거름을 왼쪽 목록 안 '학생 거르기' 상자로(요구 22 — 원장님 "생기부 쪽은 사이드바가 너무 텅 비어보이는데 추가할 만한게 없나요?").
//   같은 거름은 한 화면에 한 곳만: 왼쪽 목록이 펼쳐진 넓은 화면(1100 이상)에서는 여기, 접었거나 좁은 화면에서는 전처럼 조건 줄(view.ts cond).
//   '거름 더 보기'의 내신으로 지원 고르기(지금 가능 · 아슬아슬 · 어려움 · 진단 전 · 생기부 없음)는 이 상자의 줄과 같은 조건이라, 상자가 보이는 동안 두지 않는다.
import { html, type TemplateResult } from "lit-html";
import { type QChip, qchips } from "../../shared/ui/qchips";
import { sideFolded } from "../../shell/layout";
import { L, type Row } from "./state";

const wide = typeof matchMedia === "function" ? matchMedia("(min-width:1100px)") : null;
/** 지금 거름이 왼쪽 목록 안에 있는가(폭이 바뀌거나 접으면 layout.ts 가 다시 그린다) */
export const chipsInSide = (): boolean => L.view === "diag" && L.ws === "weiz" && !!wide?.matches && !sideFolded();
/** 있을 때만 나오는 줄: 진단 중(끝나지 않은 작업이 있는 학생이 있을 때) · 내신 통과(상자가 '거름 더 보기'의 내신으로 지원을 대신할 때) · 성적 없음(그런 진단이 있을 때) */
export const midChips = (rows: Row[]): QChip<Row>[] => [
  ...(rows.some((r) => r.job) || L.chip === "job" ? [{ key: "job", label: "진단 중 · 멈춤", test: (r: Row) => !!r.job, title: "진단이 돌고 있거나, 하다가 창이 닫혀 멈춘 학생" }] : []),
  ...(chipsInSide() || L.chip === "pass" ? [{ key: "pass", label: "내신 지금 가능", test: (r: Row) => r.last?.gate === "pass" }] : []),
  ...(rows.some((r) => r.last?.gate === "blank") || L.chip === "blank" ? [{ key: "blank", label: "성적 없음", test: (r: Row) => r.last?.gate === "blank", tone: "warn", title: "진단한 생기부에서 반영할 과목 성취도를 찾지 못한 학생" } as QChip<Row>] : []),
];
/** 주소 · 홈에서 온 내신으로 지원 값(?g=)과 같은 조건의 줄 */
const OF_GATE: Record<string, string> = { none: "wait", nofile: "nofile", pass: "pass", warn: "warn", fail: "fail", blank: "blank" };

/** rows = 이 거름을 빼고 거른 줄(센터 · 학년도 · 찾기 등은 건 채). 줄을 누르면 그 학생만, 켜진 줄을 다시 누르면 전체 */
export function sideChips<T>(rows: T[], chips: QChip<T>[], set: (k: string) => void): TemplateResult {
  return html`<div class="sgrp side-flt"><div class="grp">학생 거르기</div>${qchips(rows, chips, L.chip || (OF_GATE[L.gate] ?? ""), (k) => { L.gate = ""; set(k); })}</div>`;
}
