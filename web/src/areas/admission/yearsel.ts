// 입시 학년도 고르기(왼쪽 위 칸 · 좁은 화면은 조건 줄 맨 앞, 뼈대 확정 2절 · 설계 8-2 · 검수 Rv162 ③⑥).
//   입시 네 메뉴가 같이 쓰는 값 하나(L.year, '' = 관리 중 전체). 한 학년도만 보는 화면(작업공간 B 면접 › 모의면접 일정 · 공통과제)도 화면 안에 따로 고르기를 두지 않고 이 값을 따른다(항목 117 E5).
//   그 화면이 고를 수 있던 학년도(공용 범위 admYears + 그 화면 자료의 학년도)는 그 화면을 연 동안 이 고르기에 더한다(yearScreen).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { gradeYear } from "../../shared/core/grade";
import type { App } from "../../shell/app";
import { cf } from "../../shell/layout";
import { L } from "./state";

/** 고른 뒤 할 일(view.ts — 기억·주소 적기) */
let pick: (app: App, y: string) => void = () => undefined;
export const onYearPick = (f: (app: App, y: string) => void): void => { pick = f; };
/** 지금 화면이 더하는 학년도 · 바꾸기 전에 물을 것(고친 것이 있는 화면). 화면을 그릴 때마다 다시 정한다(view.ts 가 먼저 비움) */
let extra: string[] = [];
let guard: (() => Promise<boolean>) | null = null;
export function yearScreen(o: { extra?: string[]; guard?: () => Promise<boolean> } = {}): void { extra = o.extra ?? []; guard = o.guard ?? null; }

/** 한 학년도만 보는 화면의 학년도: 왼쪽에서 고른 값. '관리 중 전체'면 학생이 있는 가장 최근 학년도(없으면 다음 학년도) */
export const oneYear = (): string => L.year || String(L.data?.years[0]?.school_year ?? gradeYear() + 1);
/** 그 화면 조건 줄에 보일 글 */
export const oneYearText = (): string => `${oneYear()}학년도 입시${L.year ? "" : " (왼쪽 '관리 중 전체' — 가장 최근 학년도)"}`;

/** 불러오는 동안 숫자 자리는 '…'. 고른 값은 사람마다 기억 */
export function yearSel(app: App): TemplateResult {
  const ys = L.data?.years ?? [];
  const n = (v: number) => (L.data ? v : "…");
  const more = [...extra, L.year].filter((y) => y && !ys.some((x) => String(x.school_year) === y));
  const all = [...ys.map((y) => ({ y: String(y.school_year), c: n(L.withDone ? y.all : y.active) })), ...[...new Set(more)].map((y) => ({ y, c: n(0) }))]
    .sort((a, b) => b.y.localeCompare(a.y));
  return html`<select class="sel" aria-label="입시 학년도" .value=${live(L.year)} @change=${async (e: Event) => {
    const y = (e.target as HTMLSelectElement).value;
    if (guard && !await guard()) { app.redraw(); return; }
    L.year = y; pick(app, y); app.redraw();
  }}>
        <option value="" ?selected=${!L.year}>${L.withDone ? "전체 학년도" : "관리 중 전체"} (${n(new Set((L.data?.rows ?? []).map((r) => r.student_id)).size)}명)</option>
        ${all.map((o) => html`<option value=${o.y} ?selected=${L.year === o.y}>${o.y}학년도 입시 (${o.c}명)</option>`)}
      </select>`;
}
/** 좁은 화면(767px 이하)에서는 왼쪽 칸이 접히므로 학년도를 조건 줄 맨 앞에 둔다 */
const narrowMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let narrowApp: App | null = null;
narrowMq?.addEventListener("change", () => narrowApp?.redraw());
export function yearLead(app: App): TemplateResult | undefined {
  narrowApp = app;
  return narrowMq?.matches ? cf(yearSel(app)) : undefined;
}
/** 한 학년도만 보는 화면의 조건 줄 앞: 지금 학년도 글(좁은 화면은 고르기 + '관리 중 전체'일 때만 글) */
export function oneYearLead(app: App): TemplateResult {
  narrowApp = app;
  const nw = !!narrowMq?.matches;
  return html`${nw ? cf(yearSel(app)) : nothing}${!nw || !L.year ? html`<span class="note" data-testid="one-year">${oneYearText()}</span>` : nothing}`;
}
