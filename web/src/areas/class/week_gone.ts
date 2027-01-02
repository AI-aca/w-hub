// 실전특강 › 주간 기록: 보던 반 · 과목 / 주 / 수업 / 항목이 새로 받은 목록에서 빠졌을 때(다른 분이 시간표에서 지움 · 방식을 바꿈 — 목록 143번).
//   칸을 치면 바로 저장되는 화면이라, 첫 반이나 다른 주로 넘어가면 그대로 친 값이 다른 수업에 들어간다. 넘어가지 않고 그 자리에 머물며 칠 칸 없이 알리고, 남은 것을 고르게 한다.
//   주소에 번호가 없는 것(왼쪽 메뉴로 들어옴)은 여기서 보지 않는다 — week.ts 가 처음 볼 것을 정한다.
import { html, nothing, type TemplateResult } from "lit-html";
import { josa } from "../../shared/core/josa";
import { mdw } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { className, loadTerm, S, subjName } from "./state";
import { itemsOf, lessonDays, type Pick, type Sheet, sheetKey, type Status, toHref, W, weekOfSession } from "./week_state";

/** 다시 고를 것: 글 · 갈 곳 */
type Go = [string, Partial<Pick>];
const card = (app: App, p: Pick, what: string, name: string, list: Go[]): TemplateResult => html`<div class="card"><div class="empty" role="alert" data-testid="pick-gone">보던 ${josa(name ? `${what}(${name})` : what, "이")} 삭제되었거나 꺼졌습니다. 다시 골라 주세요.
  ${list.length ? html`<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:var(--sp-2);margin-top:var(--sp-3)">${list.map(([l, q]) => html`<a class="btn" href=${toHref(app, { ...p, ...q })}>${l}</a>`)}</div>` : nothing}</div></div>`;
/** 본 주차의 이름(지워진 뒤에는 목록에 없다) · 새로 받아 본 회차 */
const LABEL = new Map<number, string>(), TRIED = new Set<string>();

/** 주소의 반 · 과목 · 주 · 항목이 목록에 없으면 알림 카드, 모두 있으면 null. 목록을 새로 받는 중이면 '불러오는 중'(새로 생긴 것을 가리키는 주소일 수 있다) */
export function goneOf(app: App, st: Status, view: "now" | "item", c0: string | undefined, s0: string | undefined, x: string): TemplateResult | null {
  for (const w of st.weeks) LABEL.set(w.id, w.label);
  const cls = Number(c0) || 0, sub = Number(s0) || 0, p: Pick = { view, cls, sub, x }, wait = html`<div class="loading">불러오는 중…</div>`;
  const items = itemsOf(st.modes), m = /^(\d+)(?:\.\d+)?$/.exec(x), old = Number(/^s(\d+)$/.exec(x)?.[1] ?? 0), wk = Number(m?.[1] ?? 0), week = old ? weekOfSession(st, old) : st.weeks.find((w) => w.id === wk);
  if (cls && !st.cols.some((c) => c.class_id === cls && (!sub || c.subject_id === sub))) {
    const keep = view === "item" ? (items.some(([k]) => k === x) ? x : "att") : week ? String(week.id) : "";
    return W.sbusy ? wait : card(app, p, "반 · 과목", [className(cls), subjName(sub)].filter(Boolean).join(" · "), st.cols.map((c) => [`${className(c.class_id)} · ${subjName(c.subject_id)}`, { cls: c.class_id, sub: c.subject_id, x: keep }]));
  }
  if (!cls || !sub) return null;
  if (view === "item") return !x || items.some(([k]) => k === x) ? null : card(app, p, "항목", x === "review" ? "복습 테스트" : "", items.map(([k, l]) => [l, { x: k }]));
  if (week || (!old && !wk)) return null;
  // 회차 주소는 받아 둔 시간표에서 찾는다: 그 뒤에 만든 회차일 수 있으므로 한 번은 새로 받아 본다
  const t = `${S.termId}:${old}`;
  if (old && !TRIED.has(t)) { TRIED.add(t); void loadTerm(app, S.termId); return wait; }
  if (W.sbusy || (old && S.termLoading)) return wait;
  return card(app, p, old ? "수업" : "주", LABEL.get(wk) ?? "", st.weeks.map((w) => { const d = lessonDays(st, w, cls, sub); return [`${w.label}${d.length ? ` · ${d.slice(0, 2).map(mdw).join(", ")}` : ""}`, { x: String(w.id) }]; }));
}

/** 마지막에 본 수업(열쇠 = 표): 한 주에 수업이 둘일 때 보던 수업이 지워지면 서버는 남은 첫 수업의 표를 준다 */
const SHOWN = { k: "", sid: 0, name: "" };
/** 주를 고르지 않고 들어옴(왼쪽 메뉴): 앞에 본 수업과 견주지 않는다 */
export const freshWeek = (): void => { SHOWN.k = ""; };
const nameOf = (s: { on_date: string; start_t: string }): string => `${mdw(s.on_date)}${s.start_t ? ` ${s.start_t}` : ""}`;
/** 그 주의 첫 수업이라 주소에서 번호를 뗄 때(week.ts): 이제 이 수업이 보던 수업이다. 적어 두지 않으면 앞에 지워진 수업과 견주어, 알림에서 남은 수업을 골라도 알림이 그대로였다 */
export const pickedFirst = (cls: number, sub: number, wk: number, sid: number): void => { const s = S.term?.sessions.find((x) => x.id === sid); Object.assign(SHOWN, { k: sheetKey(cls, sub, wk, 0), sid, name: s ? nameOf(s) : "" }); };
/** 받은 표가 보던 수업의 표가 아니면 알림 카드 */
export function goneSession(app: App, sh: Sheet, p: Pick, wk: number, sid: number): TemplateResult | null {
  const k = sheetKey(p.cls, p.sub, wk, sid), want = sid || (SHOWN.k === k ? SHOWN.sid : 0);
  if (!sh.cell || !sh.sessions) return null; // 남은 수업이 없으면 '수업이 없습니다' 글이 나온다
  if (!want || sh.sessions.some((s) => s.session_id === want)) { Object.assign(SHOWN, { k, sid: sh.cell.session_id, name: nameOf(sh.cell) }); return null; }
  return card(app, p, "수업", SHOWN.sid === want ? SHOWN.name : "", sh.sessions.map((s) => [nameOf(s), { x: `${wk}.${s.session_id}` }]));
}
