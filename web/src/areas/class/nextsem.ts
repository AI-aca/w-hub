// 실전특강 › 학생·반편성 › 새 학기 반 나누기(짜임 글 5절 · 부록 A6, 총괄 승인 12-25 — 원장님 기록표 '새학기 반편성' 시트).
//   왼쪽 = 이번 학기 합친 석차순 명단, 오른쪽 = 다음 학기 반 칸(인원/정원, 넘으면 빨강). 줄을 반 칸으로 끌어 놓거나 줄의 [새 학기 반] 칸에서 고른다.
//   [저장] = 예정만(nextPlace) · [새 학기에 넣기] = 무엇이 바뀌는지 보고(nextPreview) 다음 학기 시작일부터 수강 등록에 옮김(nextApply). 셈 · 막기는 모두 서버.
// 주소: #/<ws>/class/<학기>/roster/next/<다음 학기 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { go, href, onlyHere } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { behind } from "../../shared/ui/behind";
import { guardLeave } from "../../shared/ui/dialog";
import { leftScreen, saveWait } from "../../shared/ui/leave_wait";
import { failHere } from "../../shared/ui/net";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { refused } from "../../shared/ui/save_state";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { deniedMain } from "../../shell/denied";
import { type Follow, followText } from "../../shell/record_follow";
import { cf, head } from "../../shell/layout";
import { cameBack, newSeen } from "../../shell/fresh";
import { stuSees } from "../../shell/studentreg";
import { classCond, setupGo } from "./cond";
import { f1 } from "./evaltext";
import { saveOnce, saveView } from "./log";
import { rankGroups } from "./rank";
import { SAME, twoClass } from "../../shared/core/two_class";
import { classCols, classes, className, dupName, S, splitOn, subjects, type Term } from "./state";
import { kidCol, kidOrder, kidView, schoolTd } from "./kid_name";
import { nextWaitLine } from "./next_wait";
import { SEL_FIT } from "./syllabus";
import { BOX_SEL } from "./week_state";

interface Row { student: { id: string; name: string; name_no: number; center_id: number | null }; now_class: number | null; rank: number | null; sub: Record<string, number | null>; sci100: number | null; final: number | null;
  paused: boolean; next_class: number | null; next_paused: boolean; next_note: string; applied: boolean;
  /** 과학 반(비면 수학 반과 같음) — 이번 학기 · 다음 학기 예정 */ now_sci_class?: number | null; next_sci_class?: number | null }
interface KBox { id: number; name: string; cap: number | null; count: number }
interface Board { from: string; target: { course_id: number; term_id: number; classes: KBox[]; /** 다음 학기 과정이 수학 반과 과학 반을 따로 두는가 */ split_sci?: boolean }; rows: Row[]; /** 수강생 모두(서버가 아직 안 보내면 없음) */ total?: number }
interface Plan { cls: number | null; paused: boolean; sci: number | null }
interface Change { student_id: string; name: string; action: string; from_class: number | null; to_class: number | null; pause: boolean; why: string; from_sci?: number | null; to_sci?: number | null; /** 예정이 있지만 그만둔 학생 */ quit?: boolean; /** 반이 바뀌는데 새 학기 기록이 이미 있음 */ has?: true }
/** 예정이 없는 학생: drop 적용하면 새 학기에서 빠짐 · keep 그대로 둠 · out 다른 과정이라 바꾸는 것 없음 · quit 예정이 있지만 그만둬서 넣지 않음(서버 lib/class_drop.ts) */
interface Unplanned { student_id: string; name: string; what: "drop" | "keep" | "out" | "quit"; class_id: number | null; /** 과학 반이 수학 반과 다를 때만 */ sci_class_id?: number | null; /** 빠지는데 새 학기 기록이 이미 있음 */ has?: true }
interface Preview { /** 적용할 것의 지문([적용]에 seen 으로 되보냄). 옛 서버는 안 보낸다 */ print?: string; starts_on: string; can_apply: boolean; unplanned?: Unplanned[]; changes: Change[]; summary: { made: number; moved: number; paused: number; same: number; skipped: number; quit?: number } }

/** edit = 저장하지 않은 고침(학생 → 배정 반 · 휴회). late = 저장하는 사이 다른 분이 바꾼 학생 이름 */
const N = { key: "", data: null as Board | null, err: "", seq: 0, edit: new Map<string, Plan>(), busy: false, late: "", over: null as number | null };
const SW = saveWait();
const isNext = (h: string) => /\/roster\/next(\/|\?|$)/.test(h);
guardLeave({
  dirty: () => N.edit.size > 0, leaves: (old, now) => isNext(old) && old.split("?")[0] !== now.split("?")[0], discard: () => { N.edit.clear(); SW.drop(); }, saving: SW.now,
  msg: "저장하지 않은 새 학기 반 배정이 있습니다. 옮기면 고친 내용이 없어집니다.",
});

const nameOf = (r: Row) => dupName({ ...r.student, student_id: r.student.id });
const kidOf = (r: Row, to?: string | null) => kidView({ ...r.student, student_id: r.student.id }, to);
/** 표의 이름 칸(학교는 바로 옆 칸 — 원장님 12-29) */
const kidIn = (r: Row, to: string | null) => kidCol({ ...r.student, student_id: r.student.id }, to);
const saved = (r: Row): Plan => ({ cls: r.next_class, paused: r.next_paused, sci: r.next_sci_class ?? null });
const planOf = (r: Row): Plan => N.edit.get(r.student.id) ?? saved(r);
function setPlan(r: Row, p0: Plan): void {
  const s = saved(r), p = p0.cls == null || p0.sci === p0.cls ? { ...p0, sci: null } : p0; // 과학 반은 수학 반이 있을 때만, 같으면 비움
  if (s.cls === p.cls && s.paused === p.paused && s.sci === p.sci) N.edit.delete(r.student.id); else N.edit.set(r.student.id, p);
}
/** 석차 묶음이 둘 이상이면 묶음 차례 → 석차 차례(서로 다른 묶음의 1위가 섞이지 않게). 하나면 서버가 준 석차 차례 그대로 */
function byGroup(d: Board): { rows: Row[]; name: ((r: Row) => string) | null } {
  const gs = rankGroups(classes(true)), at = (r: Row) => gs.findIndex((g) => g.classes.some((k) => k.id === r.now_class));
  const many = new Set(d.rows.filter((r) => r.now_class != null).map(at)).size > 1, ord = (r: Row) => { const i = at(r); return i < 0 ? 1e9 : i; }; // 반 없는 학생은 맨 뒤
  return { rows: many ? [...d.rows].sort((a, b) => ord(a) - ord(b)) : d.rows, name: many ? (r) => { const g = gs[at(r)]; return g ? g.grp || g.classes[0].name : "-"; } : null };
}
/** 반 칸의 지금 인원 = 서버가 센 예정 인원 − 저장된 배정 + 화면의 배정(이 명단에 없는 학생의 예정도 그대로 셈) */
const countOf = (d: Board, k: KBox): number => k.count + d.rows.reduce((n, r) => n + (planOf(r).cls === k.id ? 1 : 0) - (r.next_class === k.id ? 1 : 0), 0);

/** 반을 글로: 과학 반이 따로 있을 때만 '수학 W1 · 과학 W2' */
const names = (math: number | null, sci?: number | null): string => twoClass(className(math), className(sci ?? null));

/** 이번 학기보다 뒤에 시작하는 학기인가. 아니면(지난 학기 · 시작일 없음) 저장도 적용도 하지 않는다 — 서버(next.ts notNext)와 같은 규칙 */
const isLater = (t: Term, cur: Term): boolean => !!t.starts_on && t.starts_on > (cur.starts_on ?? "");
/** 고를 수 있는 다음 학기(이번 학기 빼고 모든 과정) · 기본 = 이번 학기 뒤에 시작하는 가장 가까운 학기(같은 과정 먼저). 뒤에 시작하는 학기가 없으면 아무것도 고르지 않는다 */
export function nextTerms(all: Term[], cur: Term): { list: Term[]; def: Term | undefined } {
  const list = all.filter((t) => t.id !== cur.id);
  const later = list.filter((t) => isLater(t, cur)).sort((a, b) => a.starts_on!.localeCompare(b.starts_on!));
  return { list, def: later.find((t) => t.course_id === cur.course_id) ?? later[0] };
}

/** key = '이번 학기:다음 학기'. 부를 학기도 key 에서 읽는다(답을 기다리는 동안 왼쪽에서 학기를 바꿔도 앞 학기 자리에 다른 학기 것이 들어가지 않게) */
async function load(app: App, key: string, next: number): Promise<void> {
  const my = ++N.seq;
  if (N.key !== key) { N.data = null; N.edit.clear(); N.late = ""; SENT.clear(); }
  N.key = key; N.err = "";
  try {
    const d = await api<Board>("classBoard", { term_id: Number(key.split(":")[0]), view: "next", next_term_id: next });
    if (N.seq === my) N.data = d;
  } catch (e) { if (N.seq === my) N.err = errMsg(e); }
  if (N.seq === my) app.redraw();
}

const SEEN = newSeen();
/** 다시 들어왔을 때: 보이던 표를 둔 채 새로 받는다. 받는 사이 반을 골랐거나 저장했으면 받은 것을 버린다 — 새 지문을 쥐면 못 본 배정을 말없이 덮는다(옛 지문이면 서버가 알려 준다)
 *  차례 번호는 올리지 않는다: 저장 뒤 다시 받는 중(load)에 나갔다 오면 그 답이 버려져 저장하기 전 반이 남았다 */
async function freshBoard(app: App, key: string, next: number): Promise<void> {
  const my = N.seq, was = N.data;
  const d = await behind(() => api<Board>("classBoard", { term_id: Number(key.split(":")[0]), view: "next", next_term_id: next }), () => N.seq === my && N.data === was && !N.edit.size && !N.busy);
  if (d) { N.data = d; app.redraw(); }
}

/** 임시 저장의 다시 보내기 열쇠 · 답을 못 받은 저장에 넣었던 학생 */
const LOST = lostKeys(sendKeys()), SENT = new Set<string>(), samePlan = (a: Plan, b: Plan): boolean => a.cls === b.cls && a.paused === b.paused && a.sci === b.sci;
async function save(app: App, key: string, next: number): Promise<void> {
  const d = N.data;
  if (!d || !N.edit.size || N.busy) return;
  const mine = new Map(N.edit), old = new Map(d.rows.map((r) => [r.student.id, saved(r)]));
  N.busy = true; N.late = "";
  const done = SW.start(), wait = SW.now();
  // 답을 잃은 앞 저장에 넣었던 학생은 그 뒤 처음 반으로 되돌렸어도 같이 보낸다(앞 저장이 들어갔으면 그 반으로 남는다)
  const body = { term_id: S.termId, next_term_id: next, from: d.from, rows: d.rows.filter((r) => mine.has(r.student.id) || SENT.has(r.student.id)).map((r) => { const p = mine.get(r.student.id) ?? saved(r); return { student_id: r.student.id, class_id: p.cls, paused: p.paused, note: r.next_note, ...(d.target.split_sci ? { sci_class_id: p.sci } : {}) }; }) };
  try {
    const x = await saveOnce(app, "roster", () => api<{ conflict?: boolean; warnings?: unknown[] }>("nextPlace", { ...body, ...LOST.of(body) }), true);
    LOST.done(body); SENT.clear();
    if (!x.conflict) for (const [id, p] of mine) if (N.edit.get(id) === p) N.edit.delete(id);
    const left = SW.now() !== wait; // 답을 기다리지 않고 [그래도 옮기기]로 떠남 — 고친 것은 그때 버렸다
    done(!x.conflict);
    // 같은 배정을 다시 저장하면 거두는 알림(다시 읽기 전에 이어 둔다). 고친 학생 줄만 보내는 저장이라 대상 칸(of)은 적지 않음 — 다른 학생이 저장됐다고 걷히면 안 된다
    const said = x.conflict && left ? saidAs("다른 분이 먼저 저장해 새 학기 반 배정이 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 배정해 주세요.") : "";
    // 기다리는 사이 다른 학기 표로 옮겼으면 앞 학기 표를 다시 받지 않는다(보던 표가 비었다가 또 받아짐). 넣을 학기가 같으면 그 표의 예정도 달라졌으므로 보고 있는 표를 다시 받는다(고르던 것은 그대로)
    if (N.key.endsWith(`:${next}`)) await load(app, N.key, next);
    if (said) toast(said, "bad", { away: true });
    else if (x.conflict) {
      // 다른 분이 먼저 저장함: 새로 받은 배정 위에 내가 고친 것은 그대로 두고, 둘이 같이 고친 학생을 알린다. 한 번 더 [저장]하면 내 것으로
      //   지금 값이 내가 고친 값 그대로인 학생은 빼고(고를 것이 없음)
      const both = (N.data?.rows ?? []).filter((r) => mine.has(r.student.id) && !samePlan(saved(r), mine.get(r.student.id)!) && (old.get(r.student.id)?.cls !== r.next_class || old.get(r.student.id)?.paused !== r.next_paused || old.get(r.student.id)?.sci !== (r.next_sci_class ?? null)));
      N.late = `다른 분이 먼저 저장해 다시 불러왔습니다. 고친 것은 아직 저장되지 않았습니다.${both.length ? ` 두 분이 같이 고친 학생: ${both.map((r) => `${nameOf(r)}(다른 분: ${r.next_class ? names(r.next_class, r.next_sci_class) : "미배정"})`).join(" · ")}.` : ""} 확인하고 [임시 저장]을 다시 눌러 주세요.`;
    } else toast(x.warnings?.length ? "저장했습니다. 정원을 넘은 반이 있습니다." : "저장했습니다.", "ok");
  } catch (e) { LOST.lost(body, refused(e)); if (!refused(e) && N.key === key) for (const r of body.rows) SENT.add(r.student_id); toast(errMsg(e), "bad", { away: true }); }
  done(false); N.busy = false; app.redraw();
}

/** [새 학기에 넣기] 창의 '반 예정이 없는 학생' 한 칸: 어떻게 되는지 + 이름 목록(펼치지 않아도 보임 — 잘못 빠뜨린 학생을 찾게) + 할 일 한 줄. 막지는 않는다 */
function unplannedBox(L: Unplanned[], what: TemplateResult, todo: string, id: Unplanned["what"], term = ""): TemplateResult | typeof nothing {
  if (!L.length) return nothing;
  return html`<div class="callout" role="status" data-testid=${`next-${id}`} style="margin-bottom:var(--sp-3)">${what}
    <div style="display:flex;flex-wrap:wrap;gap:var(--sp-1);margin:var(--sp-1) 0;max-height:160px;overflow:auto">${L.map((x) => html`<span class="chip">${kidView(x)}${id === "out" ? "" : ` · ${names(x.class_id, x.sci_class_id) || "반 없음"}`}${x.has ? html` · <b data-has>${term} 기록 있음</b>` : nothing}</span>`)}</div>${todo}</div>`;
}

/** [새 학기에 넣기] 창: 무엇이 바뀌는지 → [적용]. 시작일 전이면 [적용]을 잠그고 까닭을 적는다 */
async function applyDialog(app: App, key: string, nt: Term): Promise<void> {
  const from = S.termId, now2 = splitOn(); // 누른 때의 학기: 미리 본 것과 [적용]이 같은 학기다(틀296)
  const here = onlyHere(); // 기다리는 사이 학기 · 화면을 옮겼으면 다른 표 위에 앞 학기의 창을 열지 않는다
  let p: Preview;
  try { p = await api<Preview>("nextPreview", { term_id: from, next_term_id: nt.id }); } catch (e) { if (here()) toast(errMsg(e), "bad"); return; }
  if (leftScreen("save")) return;
  if (!here()) return;
  // 이름 차례는 여기서 정한다(가나다 → 학교 → 번호) — 서버가 준 차례는 DB 의 글자 정렬 설정을 따라 기계마다 다르다
  const byName = kidOrder<{ student_id: string; name: string }>({ by: "name", desc: false }, (x) => ({ id: x.student_id, name: x.name }));
  const show = (x: Preview) => { p = x; p.changes.sort(byName); p.unplanned?.sort(byName); };
  show(p);
  const st = { busy: false, stale: false }, cn = (id: number | null) => className(id) || "미배정", new2 = splitOn(nt.course_id);
  // 창 뒤의 배정 표를 새로 받는다. 그사이 다른 학기 표로 옮겼으면 그 표를(고치던 배정은 그대로 둠)
  const again = (): Promise<void> => { const k = N.key || key; return load(app, k, Number(k.split(":")[1])); };
  const curName = S.meta?.terms.find((t) => t.id === from)?.name ?? "이번 학기";
  const nextName = nt.course_id === S.meta?.terms.find((t) => t.id === from)?.course_id ? nt.name : `${S.meta?.courses.find((c) => c.id === nt.course_id)?.name ?? ""} · ${nt.name}`;
  openDialog(`${nt.name} 반 적용`, (close, redraw) => {
    const s = p.summary, Q = p.changes.filter((c) => c.quit), L = p.changes.filter((c) => c.action !== "그대로" && !c.quit), of = (w: Unplanned["what"]) => (p.unplanned ?? []).filter((x) => x.what === w);
    return html`<div class="db">
    ${st.stale ? html`<div class="callout al-in" role="alert" id="next-stale" data-testid="next-stale" style="margin-bottom:var(--sp-3)">미리 본 뒤에 반 예정이나 지금 반이 달라져 적용하지 않았습니다. 아래는 지금 값으로 다시 만든 미리 보기입니다. 확인하고 다시 적용하세요.</div>` : nothing}
    <p style="margin:0 0 var(--sp-2)" data-testid="next-sum">새로 등록 ${s.made}명 · 반 바꿈 ${s.moved}명 · 휴회 ${s.paused}명 · 그대로 ${s.same}명${of("drop").length ? ` · 빠짐 ${of("drop").length}명` : ""}${Q.length ? ` · 그만둔 학생 ${Q.length}명` : ""}${s.skipped ? ` · 건너뜀 ${s.skipped}명` : ""}</p>
    ${p.can_apply ? html`<p class="note" style="margin:0 0 var(--sp-3)">적용하면 ${p.starts_on} 날짜로 수강 등록과 반 옮긴 기록에 들어갑니다. 여러 번 눌러도 바뀐 것만 들어갑니다.</p>`
      : html`<div class="callout" role="status" data-testid="next-wait" style="margin-bottom:var(--sp-3)">다음 학기 시작일(${p.starts_on})부터 적용할 수 있습니다. 그 전에는 배정을 저장해 두고 고칠 수 있습니다.</div>`}
    ${unplannedBox(of("drop"), html`<b>${nextName} 반 예정이 없는 학생 ${of("drop").length}명 — ${nextName}에서 빠집니다</b>(${curName} 기록 · 평가 · 리포트는 그대로 남습니다)`, "잘못 빠진 학생이 있으면 닫고 반을 넣으세요.", "drop", nt.name)}
    ${unplannedBox(Q.map((c) => ({ student_id: c.student_id, name: c.name, what: "quit", class_id: c.to_class, sci_class_id: c.to_sci })), html`<b>그만둔 학생 ${Q.length}명 — 반 예정이 있지만 넣지 않습니다</b>(이름 옆은 예정한 반)`, "다시 받으려면 [지금 반]에서 [다시 수강]을 먼저 누른 뒤 여기서 적용하세요. 반 예정은 그대로 남아 있습니다.", "quit")}
    ${unplannedBox(of("out"), html`<b>${nextName} 반 예정이 없는 학생 ${of("out").length}명</b> — ${nextName}에 나오지 않습니다(지금 과정에서 바뀌는 것은 없습니다)`, "새 과정을 듣는 학생이 있으면 닫고 반을 넣으세요.", "out")}
    ${unplannedBox(of("keep"), html`예정은 없지만 이미 ${nextName}에 들어와 있는 학생 ${of("keep").length}명 — 지금 반 그대로 둡니다`, "", "keep")}
    ${L.length ? html`<div class="tbox" style="max-height:360px;overflow:auto"><table class="t" aria-label="적용하면 바뀌는 것"><thead><tr><th class="l">학생</th><th>하는 일</th>${now2 ? html`<th>지금 수학 반</th><th>지금 과학 반</th>` : html`<th>지금 반</th>`}${new2 ? html`<th>새 수학 반</th><th>새 과학 반</th>` : html`<th>새 반</th>`}<th class="l">비고</th></tr></thead>
      <tbody>${L.map((c) => html`<tr><td class="l">${kidView(c)}</td><td>${c.action}</td>${[c.from_class, ...(now2 ? [c.from_sci ?? c.from_class] : [])].map((x) => html`<td>${x == null ? "-" : cn(x)}</td>`)}${[c.to_class, ...(new2 ? [c.to_sci ?? c.to_class] : [])].map((x) => html`<td>${c.action === "건너뜀" ? "-" : cn(x)}</td>`)}<td class="l" data-wrap>${[c.why, !c.why && c.pause ? "쉬면서 시작" : "", c.has ? `${nt.name} 기록 있음` : ""].filter(Boolean).join(" · ") || "-"}</td></tr>`)}</tbody></table></div>`
      : of("drop").length || Q.length ? nothing : html`<div class="empty">${p.changes.length ? "바뀌는 학생이 없습니다." : "저장한 예정이 없습니다. 닫고 [새 학기 반] 칸을 고른 뒤 [임시 저장]을 누르세요."}</div>`}
  </div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>닫기</button>
    <button class="btn pri" ?disabled=${!p.can_apply || !(of("drop").length || L.some((c) => c.action !== "건너뜀")) || st.busy} @click=${async () => {
      st.busy = true; redraw();
      try {
        const r = await saveOnce(app, "roster", () => api<(Preview & { stale: true }) | { stale?: false; made: number; moved: number; paused: number; dropped?: number; quit?: number; records?: Follow }>("nextApply", { term_id: from, next_term_id: nt.id, seen: p.print }));
        st.busy = false;
        if (r.stale) { // 쓰지 않음: 새 미리 보기를 보이고 다시 누르게 한다. 창 뒤의 배정 표도 새로 받는다
          show(r); st.stale = true; redraw(); document.getElementById("next-stale")?.scrollIntoView({ block: "nearest" });
          void again(); return;
        }
        toast(`적용했습니다(새로 등록 ${r.made}명 · 반 바꿈 ${r.moved}명 · 휴회 ${r.paused}명${r.dropped ? ` · 빠짐 ${r.dropped}명` : ""}).${r.quit ? ` 그만둔 학생 ${r.quit}명은 넣지 않았습니다.` : ""}${followText(r.records)}`, "ok");
        S.rosterCourse = 0; close(); await again();
      } catch (e) { st.busy = false; toast(errMsg(e), "bad"); redraw(); }
    }}>${st.busy ? "적용 중…" : "적용"}</button></div>`;
  }, { size: "l", leave: savingLeave(() => st.busy), lock: () => st.busy });
}

/** 보기 탭(조건 줄 맨 앞 한 줄): 지금 반 | 담임 | 새 학기 반. 새 학기는 석차가 본체라 성적 보기 권한이 있을 때만 */
export function rosterViews(app: App, cur: "now" | "home" | "next"): TemplateResult {
  const v: [string, string, string][] = [["now", "지금 반", href(app.ws, "class", String(S.termId), "roster")], ["home", "담임", href(app.ws, "class", String(S.termId), "roster", "homeroom")],
    ...(can(app, "scores_weekly", "viewer") ? [["next", "새 학기 반", href(app.ws, "class", String(S.termId), "roster", "next")] as [string, string, string]] : [])];
  return html`<div class="seg" role="tablist" aria-label="보기">${v.map(([k, l, h]) => html`<button role="tab" class=${k === cur ? "on" : ""} aria-selected=${k === cur ? "true" : "false"} data-view=${k}
    @click=${() => { if (k !== cur) location.hash = h; }}>${l}</button>`)}</div>`;
}

/** 이 화면이 마지막으로 보인 다음 학기. bare = 주소에 번호가 없을 때 보인 것(직접 고른 뒤 뒤로 가면 고른 것이 아니라 이것으로 돌아간다), told = 그것이 없어졌다고 알렸는가(다시 고르면 잊는다) */
const LAST = { cur: 0, id: 0, name: "", bare: 0, bareName: "", told: false };
/** 보던 다음 학기의 번호: 주소에 적힌 것, 없으면 번호 없이 마지막에 보인 것. 그사이 더 가까운 학기가 생겨도 처음 학기를 다시 세어 옮겨 가지 않는다 */
const seenTerm = (cur: Term, part?: string): number => Number(part) || (LAST.cur === cur.id ? LAST.bare : 0);
/** 보던 다음 학기가 목록에서 빠졌으면 그 이름. 다른 학기의 표를 대신 열면 그 학기에 반을 정하게 된다 */
function goneTerm(list: Term[], cur: Term, part?: string): string {
  const id = seenTerm(cur, part);
  return !id || id === cur.id || list.some((t) => t.id === id) ? "" : (LAST.id === id && LAST.name) || (LAST.bare === id && LAST.bareName) || `번호 ${id}`;
}

export function nextMain(app: App, part?: string): TemplateResult {
  if (!can(app, "scores_weekly", "viewer")) {
    return deniedMain({ kind: "perm", msg: "새 학기 반은 성적을 보며 정하는 화면이라 ‘성적·실전특강’ 열람 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 요청하세요.", go: { href: href(app.ws, "class", String(S.termId), "roster"), label: "‘학생·반편성’ 화면으로 가기" } });
  }
  const ts = S.meta?.terms ?? [], cur = ts.find((t) => t.id === S.termId)!;
  const { list, def } = nextTerms(ts, cur);
  const was = goneTerm(list, cur, part), nt = was ? undefined : list.find((t) => t.id === seenTerm(cur, part)) ?? def;
  const course = (id: number) => S.meta?.courses.find((c) => c.id === id)?.name ?? "";
  const lab = (t: Term) => (t.course_id === cur.course_id ? t.name : `${course(t.course_id)} · ${t.name}`);
  const lead = rosterViews(app, "next");
  const termSel = cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="다음 학기" @change=${(e: Event) => go(app.ws, "class", String(cur.id), "roster", "next", (e.target as HTMLSelectElement).value)}>
    ${nt ? nothing : html`<option value="" .selected=${live(true)}>고르지 않음</option>`}${list.map((t) => html`<option value=${String(t.id)} .selected=${live(t.id === nt?.id)}>${lab(t)}</option>`)}</select>`, "다음 학기");
  const okTerm = !!nt && isLater(nt, cur), admin = can(app, "class", "admin");
  if (was && !Number(part)) LAST.told = true;
  if (was) return html`${head({ cond: classCond(app, { summary: "다음 학기 다시 고르기", lead, body: list.length ? termSel : undefined }), title: "학생·반편성" })}<div class="content"><div class="card"><div class="empty" role="status" data-testid="next-gone">보던 학기(${was})가 삭제되었거나 꺼졌습니다. 다시 골라 주세요.${list.length ? nothing : setupGo(app, "다음 학기")}</div></div></div>`;
  if (!Number(part)) { LAST.bare = nt?.id ?? 0; LAST.bareName = nt ? lab(nt) : ""; }
  else if (LAST.cur !== cur.id || LAST.told) LAST.bare = 0;
  LAST.told = false;
  LAST.id = nt?.id ?? 0; LAST.cur = cur.id; LAST.name = nt ? lab(nt) : "";
  if (!nt) {
    return html`${head({ cond: classCond(app, { summary: "다음 학기 없음", lead, body: list.length ? termSel : undefined }), title: "학생·반편성",
      primary: admin ? html`<button class="btn" disabled>새 학기에 넣기</button>` : undefined })}<div class="content">${nextWaitLine(app, "roster")}<div class="card"><div class="empty" data-testid="next-none">이번 학기보다 뒤에 시작하는 학기가 없습니다. 다음 학기를 먼저 만드세요.${setupGo(app, "다음 학기")}</div></div></div>`;
  }
  const key = `${cur.id}:${nt.id}`;
  if (cameBack(SEEN) ? true : N.key !== key) void (N.key === key && N.data ? freshBoard(app, key, nt.id) : load(app, key, nt.id)); // 다시 들어올 때마다: 그사이 다른 분이 정한 배정
  const d = N.key === key ? N.data : null, ed = admin && okTerm, n = N.edit.size;
  const cond = classCond(app, { summary: `다음 학기 ${lab(nt)}`, lead, body: termSel });
  const hd = head({ cond, title: "학생·반편성", save: saveView(app, "roster"),
    // 하는 차례대로 [임시 저장] → [새 학기에 넣기], 둘의 뜻은 단추 바로 옆 한 줄(총괄 12-25)
    actions: ed && d ? html`<span class="note" data-testid="next-how">임시 저장한 반은 [새 학기에 넣기]를 눌러야 다음 학기 명단에 들어갑니다(다음 학기 시작일부터)</span>` : undefined,
    primary: ed && d ? html`<button class="btn pri" ?disabled=${!n || N.busy} @click=${() => void save(app, key, nt.id)}>${N.busy ? "저장 중…" : n ? `임시 저장 (${n}명)` : "임시 저장"}</button>
      <button class="btn" ?disabled=${n > 0 || N.busy} title=${n ? "고친 것을 먼저 [임시 저장]하세요" : ""} @click=${() => void applyDialog(app, key, nt)}>새 학기에 넣기</button>` : admin && d ? html`<button class="btn" disabled>새 학기에 넣기</button>` : undefined });
  if (N.err && !d) return html`${hd}<div class="content">${failHere(N.err, () => { N.key = ""; app.redraw(); })}</div>`;
  if (!d) return html`${hd}<div class="content"><div class="loading">계산 중…</div></div>`;
  const ks = d.target.classes;
  return html`${hd}<div class="content">${nextWaitLine(app, "roster")}
    ${okTerm ? nothing : html`<div class="callout al-in" role="alert" data-testid="next-past" style="margin-bottom:var(--sp-3)">${nt.starts_on ? `이 학기는 ${nt.starts_on}에 시작해 이번 학기보다 뒤가 아닙니다.` : "이 학기는 시작일이 없습니다."} 반 배정을 저장하거나 적용할 수 없습니다. 다음 학기를 먼저 만드세요.${setupGo(app, "다음 학기")}</div>`}
    ${N.late ? html`<div class="callout al-in" role="alert" data-testid="next-late" style="margin-bottom:var(--sp-3)">${N.late}</div>` : nothing}
    ${!ks.length ? html`<div class="callout" role="status" style="margin-bottom:var(--sp-3)">다음 학기 과정에 반이 없습니다.${setupGo(app, "반")}</div>` : nothing}
    ${d.rows.length ? html`<div class="nx">${table(app, d, ed)}${boxes(app, d, ed)}</div>` : html`<div class="card"><div class="empty">수강생이 없습니다. [지금 반]에서 학생을 먼저 넣으세요.</div></div>`}
    <p class="note" style="margin-top:var(--sp-2)">${ed ? `이름 줄을 그 반 상자로 끌어 놓거나 ${d.target.split_sci ? "[수학 반]" : "[새 학기 반]"} 칸에서 고릅니다.${d.target.split_sci ? " 과학 반이 다른 학생만 [과학 반]을 고릅니다." : ""} 정원을 넘어도 저장은 됩니다.` : admin ? "보기 전용입니다. 이번 학기보다 뒤에 시작하는 학기에만 배정합니다." : "보기 전용입니다. 배정은 수업 관리 권한이 있는 분이 합니다."}
      석차는 이번 학기 석차입니다(같이 석차 낼 반을 정했으면 그 반끼리 한 석차입니다).</p></div>`;
}

function table(app: App, d: Board, ed: boolean): TemplateResult {
  const subs = subjects().filter((s) => d.rows.some((r) => r.sub[s.id] != null)), toStudent = can(app, "students", "viewer");
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
  const sp = d.target.split_sci === true, NW = "white-space:nowrap", { rows, name: grp } = byGroup(d);
  return html`<div class="card"><div class="ch"><b>이번 학기 명단</b><span class="note" data-testid="next-count">${d.total == null ? `${d.rows.length}명` : d.total > d.rows.length ? `수강생 ${d.total}명 중 반이 있는 ${d.rows.length}명` : `수강생 ${d.rows.length}명 모두`} · ${grp ? "같이 석차 낼 반마다 석차순" : "석차순"}</span></div>
    <div class="tbox"><table class=${subs.length + (sp ? 2 : 0) > 4 ? "t nx-t nx-many" : "t nx-t"} aria-label="새 학기 반 나누기 명단"><thead><tr>${grp ? html`<th>같이 석차 낼 반</th>` : nothing}<th class="num">석차</th><th class="l">학생</th><th>학교</th><th>센터</th><th>${sp ? "수학 반" : "새 학기 반"}</th>${sp ? html`<th>과학 반</th>` : nothing}<th>쉬면서 시작</th>${classCols().map((c) => html`<th>지금 ${c.label}</th>`)}<th>휴회</th>${subs.map((s) => html`<th class="num">${s.name}</th>`)}<th class="num">${EV} 과학 평균</th><th class="num">최종</th></tr></thead>
    <tbody>${repeat(rows, (r) => r.student.id, (r) => {
      const p = planOf(r), id = r.student.id;
      return html`<tr data-sid=${id} draggable=${ed ? "true" : "false"} style=${ed ? "cursor:grab" : ""} @dragstart=${(e: DragEvent) => { e.dataTransfer?.setData("text/plain", id); }}>
        ${grp ? html`<td style=${NW}>${grp(r)}</td>` : nothing}<td class="num"><b>${r.rank ?? "-"}</b></td><td class="l" style=${NW}><b>${kidIn(r, toStudent && stuSees(app, r.student.center_id) ? stuHref(app.ws, "class", id) : null)}</b></td>${schoolTd(id)}<td style=${NW}>${cn(r.student.center_id)}</td>
        <td><select class="sel" style=${`${BOX_SEL};min-width:96px${N.edit.has(id) ? ";border-color:var(--brand)" : ""}`} aria-label=${`${nameOf(r)} ${sp ? "수학 반" : "새 학기 반"}`} ?disabled=${!ed || N.busy} .value=${live(p.cls == null ? "" : String(p.cls))}
          @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; setPlan(r, { ...p, cls: v ? Number(v) : null }); app.redraw(); }}>
          <option value="" ?selected=${p.cls == null}>미배정</option>${d.target.classes.map((k) => html`<option value=${String(k.id)} ?selected=${k.id === p.cls}>${k.name}</option>`)}</select></td>${sp ? html`<td><select class="sel" style=${`${BOX_SEL};min-width:96px${N.edit.has(id) && p.sci !== saved(r).sci ? ";border-color:var(--brand)" : ""}`} aria-label=${`${nameOf(r)} 과학 반`} ?disabled=${!ed || N.busy || p.cls == null} title=${p.cls == null ? "수학 반을 먼저 정하세요" : nothing} .value=${live(p.sci == null ? "" : String(p.sci))}
          @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; setPlan(r, { ...p, sci: v ? Number(v) : null }); app.redraw(); }}>
          <option value="" ?selected=${p.sci == null}>${SAME}</option>${d.target.classes.filter((k) => k.id !== p.cls).map((k) => html`<option value=${String(k.id)} ?selected=${k.id === p.sci}>${k.name}</option>`)}</select></td>` : nothing}
        <td><input type="checkbox" aria-label=${`${nameOf(r)} 쉬면서 시작`} ?disabled=${!ed || N.busy} .checked=${live(p.paused)} @change=${(e: Event) => { setPlan(r, { ...p, paused: (e.target as HTMLInputElement).checked }); app.redraw(); }}></td>
        ${classCols().map((c) => html`<td style=${NW}>${c.text({ class_id: r.now_class, sci_class_id: r.now_sci_class }) || "-"}</td>`)}<td>${r.paused ? html`<span class="chip">휴회</span>` : "-"}</td>${subs.map((s) => html`<td class="num">${f1(r.sub[s.id])}</td>`)}<td class="num">${f1(r.sci100)}</td><td class="num"><b>${f1(r.final)}</b></td></tr>`;
    })}</tbody></table></div></div>`;
}

/** 반 상자(끌어 놓는 자리 — 넓은 화면은 표 오른쪽, 1280 은 표 위): 인원/정원 · 배정한 학생 이름(석차 차례) + 미배정 칸 */
function boxes(app: App, d: Board, ed: boolean): TemplateResult {
  const box = (id: number, name: string, L: Row[], cnt: number, cap: number | null) => {
    const over = cap != null && cnt > cap, other = cnt - L.length;
    return html`<div class="card" data-next-cls=${id || "none"} data-over=${over ? "1" : "0"} style=${`margin-bottom:var(--sp-3)${N.over === id ? ";outline:2px solid var(--brand)" : ""}`}
      @dragover=${(e: DragEvent) => { if (!ed || N.busy) return; e.preventDefault(); if (N.over !== id) { N.over = id; app.redraw(); } }}
      @dragleave=${(e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) { N.over = null; app.redraw(); } }}
      @drop=${(e: DragEvent) => { e.preventDefault(); N.over = null; const r = ed && !N.busy ? d.rows.find((x) => x.student.id === e.dataTransfer?.getData("text/plain")) : undefined; if (r) setPlan(r, { ...planOf(r), cls: id || null }); app.redraw(); }}>
      <div class="ch"><b>${name}</b><span class="note" style=${over ? "color:var(--bad);font-weight:700" : ""}>${cnt}명${cap != null ? ` / 정원 ${cap}` : id ? " · 정원 없음" : ""}${over ? ` · ${cnt - cap!}명 넘음` : ""}</span></div>
      <div class="cb" style="display:flex;flex-wrap:wrap;gap:var(--sp-1)">${L.map((r) => html`<span class="chip" data-chip=${r.student.id} draggable=${ed ? "true" : "false"} style=${ed ? "cursor:grab" : ""}
        @dragstart=${(e: DragEvent) => { e.dataTransfer?.setData("text/plain", r.student.id); }}>${kidOf(r)}${planOf(r).sci == null ? "" : ` · 과학 ${className(planOf(r).sci)}`}${planOf(r).paused ? " · 휴회" : ""}</span>`)}
        ${other > 0 ? html`<span class="note">이 명단에 없는 학생 ${other}명</span>` : nothing}${cnt ? nothing : html`<span class="note">${id && ed ? "여기로 끌어 놓으세요" : "없음"}</span>`}</div></div>`;
  };
  const none = d.rows.filter((r) => planOf(r).cls == null);
  // 명단이 길어도 반 칸이 화면에 남아 끌어 놓을 수 있게 붙여 둔다(칸이 많으면 그 안에서 굴림)
  return html`<div role="group" aria-label="다음 학기 반" class="nx-box">${d.target.classes.map((k) => box(k.id, k.name, d.rows.filter((r) => planOf(r).cls === k.id), countOf(d, k), k.cap))}${box(0, "미배정", none, none.length, null)}</div>`;
}
