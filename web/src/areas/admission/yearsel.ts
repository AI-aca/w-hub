// 입시 학년도 고르기(조건 줄 — 목록 · 한 학년도 화면 같은 자리, 뼈대 확정 2절 · 설계 8-2 · 검수 Rv162 ③⑥ · 총괄 msg_4e09e65cf885 4).
//   입시 네 메뉴가 같이 쓰는 값 하나(L.year, '' = 입시가 안 끝난 학생 모두). 한 학년도만 보는 화면(작업공간 B 면접 › 모의면접 일정 · 공통과제)도 화면 안에 따로 고르기를 두지 않고 이 값을 따른다(항목 117 E5).
//   그 화면이 고를 수 있던 학년도(공용 범위 admYears + 그 화면 자료의 학년도)는 그 화면을 연 동안 이 고르기에 더한다(yearScreen).
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { nextAdmYear } from "../../shared/core/grade";
import type { App } from "../../shell/app";
import { cf, condBar } from "../../shell/layout";
import { L } from "./state";

/** 고른 뒤 할 일(view.ts — 기억·주소 적기) */
let pick: (app: App, y: string) => void = () => undefined;
export const onYearPick = (f: (app: App, y: string) => void): void => { pick = f; };
/** 지금 화면이 더하는 학년도 · 바꾸기 전에 물을 것(고친 것이 있는 화면). 화면을 그릴 때마다 다시 정한다(view.ts 가 먼저 비움) */
let extra: string[] = [];
let guard: (() => Promise<boolean>) | null = null;
export function yearScreen(o: { extra?: string[]; guard?: () => Promise<boolean> } = {}): void { extra = o.extra ?? []; guard = o.guard ?? null; }

/** 한 학년도만 보는 화면의 학년도: 왼쪽에서 고른 값. '입시가 안 끝난 학생 모두'면 학생이 있는 가장 최근 학년도(없으면 다음 학년도) */
export const oneYear = (): string => L.year || String(L.data?.years[0]?.school_year ?? nextAdmYear());
/** 그 학년도가 정해졌는가: 주소에 해가 없으면 목록을 받아야 정해진다 — 그 전에 그리면 다른 해 것을 보이다 바뀐다(틀65). 목록을 못 받으면 그대로 연다 */
export const oneYearReady = (): boolean => !!(L.year || L.data || L.err);
/** 그 화면 조건 줄에 보일 글 */
/** 학년도를 고르지 않은 값의 이름 */
export const ALL_OPEN = "입시가 안 끝난 학생 모두";
export const oneYearText = (): string => `${ALL_OPEN} — 가장 최근 ${oneYear()}학년도 입시를 봅니다`;

/** 학년도 바꾸기(고르기 칸 · 빈 화면의 'n학년도 보기' 단추). 고친 것이 있으면 묻고, 그만두면 false */
export async function setYear(app: App, y: string): Promise<boolean> {
  if (guard && !await guard()) return false;
  L.year = y; pick(app, y);
  return true;
}
/** 불러오는 동안 숫자 자리는 '…'. 고른 값은 사람마다 기억 */
export function yearSel(app: App): TemplateResult {
  const ys = L.data?.years ?? [];
  const more = [...extra, L.year].filter((y) => y && !ys.some((x) => String(x.school_year) === y));
  // 학생 수는 적지 않는다(목록의 알약 '전체'에 있음 — 같은 수 한 곳, 항목 117 총괄 12-19)
  const all = [...ys.map((y) => ({ y: String(y.school_year) })), ...[...new Set(more)].map((y) => ({ y }))]
    .sort((a, b) => b.y.localeCompare(a.y));
  return html`<select class="sel" aria-label="입시 학년도" .value=${live(L.year)} @change=${async (e: Event) => {
    await setYear(app, (e.target as HTMLSelectElement).value); app.redraw();
  }}>
        <option value="" ?selected=${!L.year}>${L.withDone ? "전체 학년도" : ALL_OPEN}</option>
        ${all.map((o) => html`<option value=${o.y} ?selected=${L.year === o.y}>${o.y}학년도 입시</option>`)}
      </select>`;
}
/** 한 학년도만 보는 화면(작업공간 B 모의면접 일정 · 공통과제)의 조건 줄: 목록 화면과 같은 자리에 같은 학년도 고르기(총괄 msg_4e09e65cf885 4).
 *  '입시가 안 끝난 학생 모두'를 고르면 가장 최근 학년도를 본다는 글을 옆에.
 *  옆 글이 없을 때는 고르기를 앞 칸(first)이 아닌 본문으로 — 앞 칸의 오른쪽 가름 줄이 뒤에 아무것도 없이 상자 끝에 홀로 남던 것(총괄 msg_cdcceec10c69 2) */
export function oneYearCond(app: App): TemplateResult {
  const y = cf(yearSel(app), "학년도"), summary = `${oneYear()}학년도 입시`;
  return condBar(app, L.year ? { summary, body: y } : { summary, first: y, body: html`<span class="note" data-testid="one-year">${oneYearText()}</span>` });
}
