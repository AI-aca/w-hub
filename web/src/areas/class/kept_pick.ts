// 보던 반 · 리포트가 새로 받은 목록에서 빠졌을 때(다른 분이 삭제하거나 끄거나 받을 반을 바꿈) 다른 것으로 넘어가지 않고 그 자리에 머무름(할 일 목록 143번).
//   전에는 말없이 목록의 첫 반 · 맨 앞 리포트로 넘어가, 거기 보이는 학생에게 보낸 날이나 총평을 적게 되었다.
//   쓰는 곳: 평가 기록 대시보드(dash.ts) · 여러 반 석차(rank.ts) · 학생 리포트와 보낸 날 적기(report.ts)
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { cf } from "../../shell/layout";
import { EVC } from "./cond";
import { type Klass, S } from "./state";
import { SEL_FIT } from "./syllabus";

/** 이 창에서 본 반 이름(삭제된 반은 새 목록에 이름이 없다) */
const NAMES = new Map<number, string>();
type One = Pick<Klass, "id" | "name">;
/** 이 과정에서 꺼졌거나 삭제된 반이면 그 반. 다른 과정의 반이면 null — 과정을 바꾼 것이라 그 과정의 첫 반을 연다 */
export function lostClass(id: number): One | null {
  if (!Number.isInteger(id) || id <= 0 || !S.meta) return null;
  const c = S.meta.classes.find((x) => x.id === id);
  return !c ? { id, name: NAMES.get(id) ?? "" } : c.course_id === S.courseId && !c.active ? c : null;
}
export const seeClass = (c: One): void => { NAMES.set(c.id, c.name); };

/** 어느 리포트(at = 학기:번호)의 어느 반을 보고 있었는지 */
const HELD = { at: "", c: null as One | null };
/** 리포트에서 볼 반. why = 그 자리에 머무는 까닭: off 꺼졌거나 삭제됨 · out 이 리포트를 받는 반에서 빠짐. ready = 그 리포트의 받는 반(cls)을 아는지.
 *  다른 리포트를 골라 그 반이 없는 것은 넘어가도 된다(고른 리포트의 첫 반) — 같은 리포트를 보던 중에 빠진 것만 머문다 */
export function reportClass(cls: Klass[], cPart: string | undefined, at: string, ready: boolean): { c: One; why: "" | "off" | "out" } | null {
  const want = Number(cPart) || EVC.cls, hit = cls.find((x) => x.id === want), off = hit ? null : lostClass(want);
  if (off) return { c: off, why: "off" };
  if (!hit && HELD.at === at && HELD.c?.id === want) return { c: HELD.c, why: "out" };
  const c = hit ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  if (!c) return null;
  seeClass(c); if (ready) { HELD.at = at; HELD.c = c; }
  return { c, why: "" };
}
/** 보낸 날 적기를 리포트 번호 없는 주소로 열었을 때 볼 리포트: 처음 연 때의 맨 앞 것. 그사이 다른 분이 새로 만들거나 삭제해 맨 앞이 바뀌어도 그대로 둔다 */
const FIRST = { term: 0, no: 0 };
export function firstReport(sets: { term_id: number; no: number }[] | undefined, back: boolean): number {
  if (back || FIRST.term !== S.termId) { FIRST.term = S.termId; FIRST.no = 0; }
  return FIRST.no ||= sets?.find((s) => s.term_id === S.termId)?.no ?? 0;
}

const NOTE = { off: ["보던 반", "이 삭제되었거나 꺼졌습니다"], out: ["보던 반", "이 이 리포트에서 빠졌습니다"], grp: ["보던 '같이 석차 낼 반'", "이 삭제되었거나 바뀌었습니다"] } as const;
export const lostNote = (c: { name: string }, why: keyof typeof NOTE): TemplateResult => html`<div class="card"><div class="empty" role="alert" data-testid="rp-nocls">${NOTE[why][0]}${c.name ? `(${c.name})` : ""}${NOTE[why][1]}. 다시 골라 주세요.</div></div>`;
/** 반 고르기에 보던 반을 남긴다: 없으면 브라우저가 첫 반 이름을 보여, 그 반을 보는 것으로 읽힌다 */
export const withLost = (list: One[], c: One): One[] => list.some((x) => x.id === c.id) ? list : [...list, { id: c.id, name: c.name || "없는 반" }];
/** 반 고르기(조건 줄 — 보기 탭과 모양이 겹치지 않게 고르기) */
export const clsSelect = (list: One[], c: One, on: (id: number) => void, label?: string): TemplateResult => cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${withLost(list, c).map((x) => html`<option value=${String(x.id)} .selected=${live(x.id === c.id)}>${x.name}</option>`)}</select>`, label);
