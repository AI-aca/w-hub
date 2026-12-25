// 고른 입시 학년도에 학생이 없을 때(총괄 결정 12-25): 학년도를 몰래 바꾸지 않고, 빈 자리에 그 말과 학생이 있는 가장 가까운 학년도 하나로 가는 단추를 보인다.
//   네 목록(생기부 · 자소서 · 면접 · 지원·합격)과 한 학년도만 보는 화면(모의면접 일정 · 공통과제)이 같이 쓴다. 두 작업공간 같음.
import { html, type TemplateResult } from "lit-html";
import type { App } from "../../shell/app";
import { KIND_KO } from "./essayschools";
import { L, type Row } from "./state";
import { SL, type SliceKind, slicing } from "./kindslice";
import { isManage } from "./work";
import { setYear } from "./yearsel";

/** 학생이 있는 가장 가까운 학년도(같은 거리면 더 최근). rows = 그 화면에 나오는 줄(학년도만 빼고 거른 것) */
export function nearYear(rows: Row[], y: number): { y: number; n: number } | null {
  const by = new Map<number, Set<string>>();
  for (const r of rows) by.set(r.school_year, (by.get(r.school_year) ?? new Set()).add(r.student_id));
  if (!y || by.has(y) || !by.size) return null;
  const near = [...by.keys()].sort((a, b) => Math.abs(a - y) - Math.abs(b - y) || b - a)[0];
  return { y: near, n: by.get(near)!.size };
}
/** 빈 자리의 글과 단추. what = 단추의 학년도 뒤에 붙일 말(다른 학교 구분 목록으로 갈 때 '과학고' 등) · center = 센터 하나로 거른 목록 · after = 학년도를 바꾼 뒤 할 일 */
export function yearAway(app: App, y: string, near: { y: number; n: number } | null, o: { what?: string; center?: boolean; after?: () => void } = {}): TemplateResult | null {
  if (!near) return null;
  return html`<div data-testid="year-empty"><div>${y}학년도에는 ${Number(y) > near.y ? "아직 " : ""}${o.center ? "이 센터 학생이" : "학생이"} 없습니다.</div>
    <div style="margin-top:12px"><button class="btn" @click=${async () => { if (await setYear(app, String(near.y))) { o.after?.(); app.redraw(); } }}>${near.y}학년도 ${o.what ? `${o.what} ` : ""}${near.n}명 보기</button></div></div>`;
}
/** 네 목록: 이 목록에 나오는 학생이 있는 해가 먼저, 없으면 다른 학교 구분 목록에 학생이 있는 해(그 목록으로 함께 감 — jump).
 *  단추의 수와 간 뒤의 줄 수가 같게 센터 · 구분 밖의 거르기는 푼다. rows(false) = 학교 구분을 빼고 센 줄 · mark = 주소 적기 */
export function listAway(app: App, rows: (slice: boolean) => Row[], mark: () => void, jump: (to: SliceKind) => void): TemplateResult | null {
  const free = () => { Object.assign(L, { gate: "", stage: "", school: "", q: "", cls: "", chip: "", sid: "" }); mark(); };
  const y = L.year, center = !!L.center, here = nearYear(rows(true), Number(y));
  if (here || !slicing()) return yearAway(app, y, here, { center, after: free });
  const to: SliceKind = SL.kind === "gifted" ? "sci" : "gifted";
  return yearAway(app, y, nearYear(rows(false), Number(y)), { center, what: KIND_KO[to], after: () => { free(); jump(to); } });
}
/** 한 학년도만 보는 화면(센터로 거르지 않음): 그 해에 입시 관리 학생이 없으면 같은 안내. 학생을 등록하기 전에 다음 해 것을 미리 만드는 화면이라 그 화면의 글(만드는 법)은 그대로 두고 아래에 붙인다 */
export const oneYearAway = (app: App, y: string): TemplateResult | null => {
  const t = yearAway(app, y, nearYear((L.data?.rows ?? []).filter(isManage), Number(y)));
  return t && html`<div style="margin-top:20px">${t}</div>`;
};
