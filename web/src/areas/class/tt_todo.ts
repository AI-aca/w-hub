// 시간표 › 날짜별 수업의 '정할 것이 남은 수업'(총괄 결정 12-26): 주차에 이어지지 않았거나 과목을 정하지 않은 반 칸이 있는 수업.
//   주소 ?todo=1 이면 그런 수업만 모아 보이고(홈 할 일 · 입력 현황 위 안내에서 옴), &id=<회차> 면 그 줄을 표시한다. 무엇이 비었는지는 줄 안에 '주차 없음' · '과목 없음'으로.
//   규칙은 서버 lib/week_fill.ts pendingSessions 와 같다(휴강 빼고 · 숨긴 반 칸은 보지 않음 · 숨긴 반만 있는 수업 뺌) — 화면 시험이 두 수가 같은지 본다
import { html, nothing, type TemplateResult } from "lit-html";
import { forgetQ, href, parseRoute, qChanged } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { classes, S, type Session } from "./state";

/** 수업의 주차 이름이 진도(수학 줄 = 학기 주차)에 있는가 */
const linked = (s: Session): boolean => !!s.week_label && S.term!.weeks.some((w) => w.category === "수학" && w.label === s.week_label);
/** 정할 것: week = 주차가 이어지지 않음 · cls = 과목을 정하지 않은 반. 없으면 null */
export function missing(s: Session): { week: boolean; cls: Set<number> } | null {
  if (s.kind === "holiday") return null;
  const live = new Set(classes().map((c) => c.id)), mine = s.cells.filter((c) => live.has(c.class_id));
  if (s.cells.length && !mine.length) return null;
  const week = !linked(s), cls = new Set(mine.filter((c) => !c.subject_id).map((c) => c.class_id));
  return week || cls.size ? { week, cls } : null;
}
// 다른 곳에 갔다가 같은 줄로 다시 와도 반 거름을 풀고 그 줄로 굴리게
addEventListener("hashchange", () => forgetQ("class-detail"));
/** 주소가 고른 것(todo = 정할 것만 · id = 표시할 회차). fresh = 이번 그림에서 주소가 바뀜(반 거름을 풀고 그 줄로 굴림) */
export function todoPick(): { todo: boolean; id: number; fresh: boolean } {
  const q = parseRoute().q, id = Number(q.id) || 0, fresh = qChanged("class-detail", { todo: q.todo ?? "", id: q.id ?? "" }) && (q.todo === "1" || !!id);
  if (fresh && id) requestAnimationFrame(() => document.querySelector("main table.tt tbody tr.here")?.scrollIntoView({ block: "center" }));
  return { todo: q.todo === "1", id, fresh };
}
/** 정할 것만 볼 때 표 위 한 줄 */
export function todoLine(app: App, n: number): TemplateResult {
  return html`<div class="callout al-in" role="status" data-testid="tt-todo">${n ? `과목이나 주차가 비어 있는 수업 ${n}개만 보입니다. ‘주차 없음’은 [날짜·시간 고치기]에서 주차 이름을, ‘과목 없음’은 그 반 칸을 눌러 과목을 정합니다.` : "과목이나 주차가 비어 있는 수업이 없습니다."}
    <a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>모든 수업 보기</a></div>`;
}
const chip = (t: string) => html`<span class="chip bad">${t}</span>`;
/** 주차 칸: 한 칸에 하나만 — 이어졌으면 주차 이름, 아니면 '주차 없음'. 이름이 있어도 진도에 그 주차가 없으면(진도에서 지웠거나 이름을 바꿈) 이어지지 않는다. 그 이름은 마우스를 올린 설명과 [고치기] 창에 */
export const weekCell = (s: Session, m: ReturnType<typeof missing>): TemplateResult => (m?.week ? html`<span title=${s.week_label ? `‘${s.week_label}’ 주차가 진도에 없음` : "주차 이름을 정하지 않음"}>${chip("주차 없음")}</span>` : html`${s.week_label || "-"}`);
export const noSubject = chip("과목 없음");
/** 회차 고치기 창: 이름은 있는데 이어지지 않은 까닭과 푸는 법 */
export const unlinkedNote = (s: Session | null): TemplateResult | typeof nothing =>
  s && s.kind === "class" && s.week_label && !linked(s) ? html`<p class="note" data-testid="tt-unlinked" style="margin-top:0">‘${s.week_label}’ 주차가 진도에 없어 주간 기록에 나오지 않습니다. 그대로 [저장]하면 진도에 같은 이름의 주차가 생겨 이어집니다.</p>` : nothing;
