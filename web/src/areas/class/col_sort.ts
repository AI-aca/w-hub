// 실전특강에서 따로 짠 표의 '칸 머리를 눌러 정렬'(관리 대상 · 학생별 담임 · 학생 리포트 목록 · 발송 기록이 같이 씀). 빈 값은 어느 쪽이든 맨 아래(shared/core/blank_last.ts).
// by "" = 처음 차례(화면이 원래 보여 주던 차례). home 이면 같은 칸을 세 번째 누를 때 처음 차례로 돌아간다.
import { html, nothing, type TemplateResult } from "lit-html";
import { blankLast } from "../../shared/core/blank_last";
import { type ColSort, nextSort } from "../../shared/core/col_order";
import { kidOrder } from "./kid_name";

export { heldOrder } from "../../shared/core/col_order";
export type { ColSort };
type Val = string | number | null | undefined;
export const colTh = (v: ColSort, by: string, label: string | TemplateResult, redraw: () => void, cls = "", high = false): TemplateResult =>
  html`<th class=${`${cls} sort`.trim()} @click=${() => { nextSort(v, by, high); redraw(); }}>${label}${v.by === by ? html` <span class="sort-ar">${v.desc ? "▼" : "▲"}</span>` : nothing}</th>`;
/** 줄 차례. rows 는 처음 차례로 온 것 — 값이 같으면 그 차례 그대로. 'name' · 'school' 은 학생 · 학교 차례(같은 이름도 늘 같은 차례) */
export function colSorted<T extends { student_id: string; name: string }>(v: ColSort, rows: T[], value: (r: T, by: string) => Val): T[] {
  if (!v.by) return rows;
  const kid = v.by === "name" || v.by === "school" ? kidOrder<T>({ by: v.by, desc: v.desc }, (r) => ({ id: r.student_id, name: r.name })) : null;
  return [...rows].sort(kid ?? ((a, b) => blankLast(value(a, v.by), value(b, v.by), v.desc)));
}
