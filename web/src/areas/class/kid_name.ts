// 실전특강 화면의 학생 이름 한 꼴: 이름은 그대로(링크면 파란 글), 같은 이름을 가르는 글('(학교)' · '(1)' · '(2)')만 작은 회색(총괄 12-28).
//   글꼴을 넣을 수 없는 곳(고르기 칸 · 창 제목 · 알림 · 읽어 주는 이름)은 state.ts dupName 의 글을 그대로 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { stuName } from "../../shared/ui/stuname";
import { tagOf } from "../../shared/core/same_name";
import { dupTag, S } from "./state";

/** 이름 뒤 구별 글(없으면 이름만). body = 이름을 그린 것 */
export const withTag = (body: TemplateResult | string, tag: string): TemplateResult | string =>
  tag ? html`${body}<small class="note" data-name-tag style="font-weight:400"> ${tag}</small>` : body;

/** 학생 이름. name 은 이름만이든 dupName 으로 구별 글까지 붙은 것이든 된다. to = 학생 요약 주소(없으면 보통 글) */
export function kidView(x: { student_id: string; name: string }, to?: string | null, tag = dupTag(x.student_id)): TemplateResult | string {
  const plain = tag && x.name.endsWith(` ${tag}`) ? x.name.slice(0, -tag.length - 1) : x.name;
  return withTag(stuName(plain, to, { sheet: x.student_id, label: tag ? `${plain} ${tag}` : undefined }), tag);
}

// ---- '학교' 칸이 따로 있는 표(실전특강의 목록 표 모두 — 원장님 12-29): 이름 칸에는 이름만, 학교는 바로 오른쪽 칸 ----
/** 이름 뒤 구별 글에서 학교를 뺀 것(센터 · 번호) */
export const restTag = (id: string): string => tagOf(S.same, id, S.schools[id] ?? "");
/** 이름 칸(읽어 주는 이름은 학교까지 그대로 — 칸을 따로 듣지 않아도 갈리게) */
export function kidCol(x: { student_id: string; name: string }, to?: string | null): TemplateResult | string {
  const full = dupTag(x.student_id), plain = full && x.name.endsWith(` ${full}`) ? x.name.slice(0, -full.length - 1) : x.name;
  return withTag(stuName(plain, to, { sheet: x.student_id, label: full ? `${plain} ${full}` : undefined }), restTag(x.student_id));
}
/** 학교 이름(없으면 '-') */
export const schoolOf = (id: string): string => S.schools[id] || "-";
/** '학교' 칸: 일곱 글자까지는 늘 한 줄(표가 칸을 좁혀도 글자마다 꺾이지 않게 폭을 지킴), 더 긴 이름은 그 폭에서 꺾음. 1.07 = 글자가 글자 크기보다 조금 넓은 글꼴에서도 일곱 글자가 들게 */
export const schoolTd = (id: string, cls = ""): TemplateResult => html`<td class=${cls} data-school style="white-space:normal">${schoolText(id)}</td>`;
/** 그 칸 속(공용 표 table.ts 의 cell 에는 이것만) */
export const schoolText = (id: string): TemplateResult => {
  const s = schoolOf(id);
  return html`<span style=${`display:inline-block;white-space:normal;min-width:${(Math.min(s.length, 7) * 1.07).toFixed(2)}em;overflow-wrap:anywhere`}>${s}</span>`;
};
/** 좁은 화면 카드: 이름 옆 작은 글의 앞머리(학교가 없으면 빈 글) */
export const schoolLead = (id: string): string => (S.schools[id] ? `${S.schools[id]} · ` : "");
/** 엑셀 이름 칸 글: 이름 + 센터 · 번호(학교는 옆 칸에). name 은 구별 글이 붙은 것이어도 된다 */
export const nameCol = (x: { student_id: string; name: string }): string => {
  const full = dupTag(x.student_id), plain = full && x.name.endsWith(` ${full}`) ? x.name.slice(0, -full.length - 1) : x.name;
  return [plain, restTag(x.student_id)].filter(Boolean).join(" ");
};
/** 학생 · 학교 머리글을 눌러 바꾸는 줄 차례(처음 = 이름 차례) */
export interface KidSort { by: "name" | "school"; desc: boolean }
/** 학교가 빈 학생은 어느 쪽이든 아래. 이름이 같으면 학교 → 센터 · 번호 차례로 늘 같게(화면마다 · 다시 받을 때마다 두 줄이 서로 바뀌지 않게) */
export function kidOrder<T>(v: KidSort, at: (r: T) => { id: string; name: string }): (a: T, b: T) => number {
  return (p, q) => {
    const a = at(p), b = at(q), x = S.schools[a.id] ?? "", y = S.schools[b.id] ?? "", n = a.name.localeCompare(b.name, "ko"), d = v.desc ? -1 : 1;
    const blank = Number(!x) - Number(!y), s = x.localeCompare(y, "ko"), t = dupTag(a.id).localeCompare(dupTag(b.id), "ko", { numeric: true });
    return v.by === "name" ? d * n || blank || s || t : blank || d * s || n || t;
  };
}
export const kidTh = (v: KidSort, by: KidSort["by"], redraw: () => void, fx = false): TemplateResult =>
  html`<th class=${fx ? "sort fx" : "sort"} style=${fx ? "left:0" : ""} @click=${() => { v.desc = v.by === by && !v.desc; v.by = by; redraw(); }}>${by === "name" ? "학생" : "학교"}${v.by === by ? html` <span class="sort-ar">${v.desc ? "▼" : "▲"}</span>` : nothing}</th>`;
/** 주간 기록의 줄 차례(주간 입력 · 항목별 · 붙여넣기가 같이 씀 — 붙여넣기는 보이는 차례대로 들어가야 한다) */
export const WEEK_SORT: KidSort = { by: "name", desc: false };
export const weekOrder = <T extends { student: { id: string; name: string } }>(rows: T[]): T[] => [...rows].sort(kidOrder(WEEK_SORT, (r) => r.student));
