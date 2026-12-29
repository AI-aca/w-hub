// 고른 입시 학년도에 학생이 없을 때(총괄 결정 12-25): 학년도를 몰래 바꾸지 않고, 빈 자리에 그 말과 학생이 있는 가장 가까운 학년도 하나로 가는 단추를 보인다.
//   네 목록(생기부 · 자소서 · 면접 · 지원·합격)과 한 학년도만 보는 화면(모의면접 일정 · 공통과제)이 같이 쓴다. 두 작업공간 같음.
import { html, nothing, type TemplateResult } from "lit-html";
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
/** 입시 네 목록 위 한 줄(지원·합격은 찾기 시험 다섯째 B22, 자소서 · 생기부 · 면접은 일곱째 — 다른 학년도를 고른 채 옮기면 학생이 없어진 줄 앎): 고른 학년도에 없고 다른 학년도에 등록된 학생 수 + 그 학년도로 가는 단추 — 중2 를 등록하면 다음다음 학년도로 들어가 지금 명단에 안 보이던 것.
 *  rows = 이 명단에 나오는 줄(학년도 밖의 센터 · 검색으로만 거른 것). 가면 센터 · 검색만 남기고 나머지 거르기는 푼다(그 학생이 다시 가려지지 않게) */
export function otherYears(app: App, rows: Row[], mark: () => void): TemplateResult | typeof nothing {
  if (!L.year) return nothing;
  const here = new Set(rows.filter((r) => String(r.school_year) === L.year).map((r) => r.student_id)), by = new Map<number, Map<string, string>>();
  for (const r of rows) if (!here.has(r.student_id)) by.set(r.school_year, (by.get(r.school_year) ?? new Map()).set(r.student_id, r.name));
  if (!by.size) return nothing;
  // 글 사이에 묻혀 못 본 사람이 있어(여섯째 B22) 안내 상자로 · 누구인지 눌러 보기 전에 알게 이름 셋까지
  const who = (s: Map<string, string>) => `${[...s.values()].slice(0, 3).join(" · ")}${s.size > 3 ? ` 외 ${s.size - 3}명` : ""}`;
  return html`<div class="note" role="status" data-testid="other-years" style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span>다른 해에 지원하는 학생은 따로 있습니다</span>
    ${[...by].sort((a, b) => b[0] - a[0]).map(([y, s]) => html`<button class="btn" title=${who(s)} @click=${async () => { if (await setYear(app, String(y))) { Object.assign(L, { school: "", cls: "", chip: "", sid: "", gate: "", stage: "" }); mark(); app.redraw(); } }}>${y}학년도 · ${s.size}명 보기</button><span>${who(s)}</span>`)}</div>`;
}
/** 한 학년도만 보는 화면(센터로 거르지 않음): 그 해에 입시 관리 학생이 없으면 같은 안내. 학생을 등록하기 전에 다음 해 것을 미리 만드는 화면이라 그 화면의 글(만드는 법)은 그대로 두고 아래에 붙인다 */
export const oneYearAway = (app: App, y: string): TemplateResult | null => {
  const t = yearAway(app, y, nearYear((L.data?.rows ?? []).filter(isManage), Number(y)));
  return t && html`<div style="margin-top:20px">${t}</div>`;
};
