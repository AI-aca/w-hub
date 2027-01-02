// 수업: 진도(수학/과학). 과목별 보기 = 주차 × 반, 반별 보기 = 주차 × 과목. 칸을 벗어나면 그 칸만 저장.
// 보기(과목별/학급별)·대상은 조건 줄(화면_기준 3-0). 칸 저장은 currSave 칸 길(field·value·from) — 공용 칸 저장 줄(log.ts cellSave: 연결 끊김 보관·충돌 창·저장 표시).
// 표는 공용 입력 표(shared/ui/grid inputGrid + gridMove): Enter·↓ 아래 칸, ↑ 위 칸(글 칸 안에서 줄을 옮길 수 있으면 그쪽이 먼저), Shift+Enter 줄바꿈.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { josa } from "../../shared/core/josa";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { lostOr } from "./rowbase";
import { ask, busyFlag, mdw, openDialog, savingLeave } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, type Curr, loadTerm, myCells, planEdit, S, subjects, teachersOf, termCall, today, type Week } from "./state";
import { classCond, setupGo } from "./cond";
import { drafts } from "../../shared/ui/drafts";
import { grow } from "../../shared/ui/textbox";
import { planTabs } from "./inner";
import { SEL_FIT, SEL_W } from "./syllabus";
import { href } from "../../shared/core/route";
import { catSpans, nowOf, wordOf } from "./open_at";
import { mockDays, weekSplit } from "./tt_more";
import { cellSave, classLogButton, heldInv, heldRaw, isCode, keptNote, saveOnce, saveView, sendingCell } from "./log";

type Cat = "수학" | "과학";
/** 보기는 수학 · 과학이 같이 쓰고, 고른 과목 · 반은 따로 기억한다 */
const V = { mode: "subject" as "subject" | "class", pick: { 수학: 0, 과학: 0 } as Record<Cat, number>, /** 고른 과정 · 보던 과목과 반의 이름(사라진 뒤 알림에 씀) */ course: 0, names: new Map<string, string>() };
const D = drafts(); // 고치는 중인 칸의 글(shared/ui/drafts.ts)

const key = (w: number, s: number, c: number) => `${w}:${s}:${c}`;
const qk = (w: number, s: number, c: number, f: "content") => `plan:${key(w, s, c)}:${f}`;
const find = (w: number, s: number, c: number): Curr | undefined => S.term!.curriculum.find((x) => x.week_id === w && x.subject_id === s && x.class_id === c);
interface CurrResp { ok: boolean; conflict?: boolean; ver: number; value: unknown }

/** 화면 자료의 그 칸에 값을 넣는다(없으면 줄을 만든다) */
function put(w: number, s: number, c: number, patch: Partial<Curr>): void {
  if (!S.term?.weeks.some((x) => x.id === w)) return; // 다른 학기로 옮긴 뒤 끝난 저장(자료를 아직 받는 중일 수도 있음)
  planEdit.n++;
  const cur = find(w, s, c);
  if (cur) Object.assign(cur, patch);
  else S.term.curriculum.push({ week_id: w, subject_id: s, class_id: c, content: "", important: false, ver: 0, updated_at: "", ...patch });
}

/** 칸 하나 저장(진도 글). before = 그 칸을 고치기 전에 본 값. 중요 표시(important)는 화면에서 뺐다(원장님 12-27 항목 208) — DB 의 값은 그대로 둔다 */
function saveField(app: App, w: Week, s: number, c: number, name: string, value: string, before: string, done: { ok: () => void; drop: (sent?: string) => void }): void {
  void cellSave({
    app, screen: "plan", key: qk(w.id, s, c, "content"), label: `${w.label} ${name} 진도`,
    raw: value, before,
    put: async (from) => {
      const r = await api<CurrResp>("currSave", { week_id: w.id, subject_id: s, class_id: c, field: "content", value, from });
      if (r.conflict) return { conflict: r.value };
      put(w.id, s, c, { content: String(r.value ?? ""), ver: r.ver });
      return { value: r.value };
    },
    show: (v) => String(v ?? ""),
    set: (v) => put(w.id, s, c, { content: String(v ?? "") }),
    ok: done.ok, drop: done.drop, keep: true, again: (at) => { if (at.term === S.termId) void loadTerm(app, at.term); }, // 거절돼도 쓴 글을 남긴다(1,000자를 넘긴 글 등)
  });
}
/** 칸 글 저장(change): 저장이 끝나면 그 칸의 보관 글을 정리한다 */
function saveText(app: App, w: Week, s: number, c: number, name: string, el: HTMLTextAreaElement): void {
  const k = key(w.id, s, c), v = el.value, before = D.from(k) ?? find(w.id, s, c)?.content ?? ""; // 쓰기 시작할 때 보이던 글: 쓰는 사이 학기를 새로 받아 다른 분의 글이 실려 왔어도 묻고 덮는다
  D.sending(k);
  saveField(app, w, s, c, name, v, before, { ok: () => D.saved(k, v), drop: (sent) => D.drop(k, sent) });
}

/** 주차를 지우면 '주차 없음'으로 남는 그 주의 수업 회차 수. 회차는 이름으로 수학 주차에 붙는다(같은 이름이 둘이면 앞 줄 — 서버 timetable.ts fillWeekId 와 같은 셈), 과학 주차에는 붙지 않는다 */
function leftOf(cat: Cat, w: Week): string {
  const t = S.term!, own = cat === "수학" && !!w.label && t.weeks.find((x) => x.category === "수학" && x.label === w.label)?.id === w.id;
  const n = own ? t.sessions.filter((s) => s.kind === "class" && s.week_label === w.label).length : 0;
  return n ? ` 이 주의 수업 ${n}회와 거기에 적힌 점수는 삭제되지 않고 '주차 없음'으로 남습니다. 시간표의 [고치기]에서 주차를 다시 정할 수 있습니다.` : "";
}
const KEYS = sendKeys();
function editWeek(app: App, cat: Cat, w: Week | null): void {
  // 새 주차의 열쇠는 창을 열 때 보이던 주차까지 넣어 정한다 — 이름을 비운 추가는 내용이 늘 같아, 앞 주차를 본 뒤 하나 더 넣는 것까지 '이미 넣은 것'이 되지 않게
  const f = { label: w?.label ?? "" }, keys = lostKeys(KEYS), seen = S.term!.weeks.map((x) => x.id).join();
  let from = w?.label ?? "", clash = false; // from = 이 창이 보던 이름
  const call = (body: Record<string, unknown>, msg: string | ((r: Record<string, unknown>) => string), sent?: () => void, lost?: (e: unknown) => void) => termCall(app, "weekSave", body, msg, (fn) => saveOnce(app, "plan", fn, body.remove === true), sent, (e) => { lost?.(e); return false; });
  const save = async (sent: () => void): Promise<boolean> => {
    const b = { category: cat, id: w?.id, label: f.label, ...(w ? { from } : {}) }, k = w ? b : { ...b, seen };
    const ok = await call({ ...b, ...keys.of(k) }, (r) => (Number(r.renamed) ? `저장했습니다. 이 주차의 회차 ${r.renamed}개도 ${josa(`'${f.label.trim()}'`, "으로")} 바꿨습니다.` : "저장했습니다."), sent, (e) => { lostOr(keys, k, e); clash = isCode(e, "conflict"); });
    if (ok) keys.done(k);
    else if (w && clash) { from = S.term?.weeks.find((x) => x.id === w.id)?.label ?? from; clash = false; } // 알림에 지금 이름이 나왔으므로, 한 번 더 누르면 그 이름 위에 바꾼다
    return ok;
  };
  const sv = busyFlag(), L = longCells("week", { label: ["주차 이름은", 30] });
  /** 주차 삭제: 물을 때 보인 이름 · 글을 함께 보내, 그사이 다른 분이 쓴 글이 있으면 지우지 않고 알린다. 다시 누르면 새로 받은 칸 수로 묻는다 */
  const drop = async (w: Week, redraw: () => void): Promise<boolean> => {
    const at = S.term!.weeks.find((x) => x.id === w.id) ?? w, had = S.term!.curriculum.filter((x) => x.week_id === w.id && x.content);
    return await ask("주차 삭제", `${at.label} 줄과 그 주 진도${had.length ? ` ${had.length}칸을` : "를"} 모두 삭제할까요? 화면에서 고른 반 · 과목과 상관없이 이 주차의 모든 반 · 과목 진도가 삭제됩니다.${leftOf(cat, at)} 삭제한 진도 글은 [바뀐 내역]의 주차 삭제 줄에 남습니다.`, "삭제")
      && !!await sv.run(redraw, (sent) => call({ category: cat, id: w.id, remove: true, from: at.label, seen: had.map((x) => `${x.class_id}:${x.subject_id}:${x.ver}`) }, "삭제했습니다.", sent));
  };
  openDialog(w ? "주차 이름 바꾸기" : "주차 추가", (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld full"><span>주차 이름</span><input placeholder="비우면 ‘N주차’" aria-invalid=${L.bad("label")} .value=${f.label} @input=${(e: Event) => { f.label = (e.target as HTMLInputElement).value; L.input("label", f.label, redraw); }}>${L.why("label")}</label>
  </div></div><div class="df">
    ${w ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await drop(w, redraw)) close(); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => { if (L.stop()) return; if (await sv.run(redraw, save)) close(); }}>저장</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
}

/** 글 칸 키보드: 글 안에서 위·아래 줄로 옮길 수 있으면 그쪽이 먼저, Shift+Enter 는 줄바꿈. 마지막 줄 Enter 는 칸을 벗어나 저장 */
function move(e: KeyboardEvent, r: number, c: number): void {
  const t = e.target as HTMLTextAreaElement;
  if (e.key === "Enter" && (e.shiftKey || e.isComposing)) return;
  if (e.key === "ArrowUp" && t.value.lastIndexOf("\n", (t.selectionStart ?? 0) - 1) >= 0) return;
  if (e.key === "ArrowDown" && t.value.indexOf("\n", t.selectionEnd ?? 0) >= 0) return;
  gridMove(e, r, c, { onEndEnter: () => t.blur() });
}

/** 진도를 처음 열거나 학기 · 분야를 바꾸면 지금 주가 보이는 자리로 한 번만 내려간다(적는 동안 다시 그릴 때는 그대로) */
let rolled = "";
function rollTo(key: string): void {
  if (rolled === key && document.querySelector("main table.plan")) return;
  rolled = key;
  requestAnimationFrame(() => document.querySelector("main table.plan tr[data-now]")?.scrollIntoView({ block: "center" }));
}

/** 지금 보는 과목(반)의 수업 날을 주차 이름마다(옛 사이트 진도 표의 날짜 칸을 되살림 — 총괄 결정 2027-01-01). 주차 이름은 앞뒤 빈칸을 빼고 견준다 */
function datesOf(cat: Cat, mode: "subject" | "class", pick: number): Map<string, string[]> {
  const ids = new Set(subjects(cat).map((s) => s.id)), m = new Map<string, Set<string>>();
  for (const s of S.term!.sessions) if (s.kind === "class" && s.cells.some((c) => c.subject_id != null && ids.has(c.subject_id) && (mode === "subject" ? c.subject_id : c.class_id) === pick)) {
    const k = s.week_label.trim();
    m.set(k, (m.get(k) ?? new Set()).add(s.on_date));
  }
  return new Map([...m].map(([k, v]) => [k, [...v].sort()]));
}

export function planMain(app: App, cat: Cat): TemplateResult {
  const ed = can(app, "class", "editor");
  if (V.course !== S.courseId) { V.course = S.courseId; V.pick = { 수학: 0, 과학: 0 }; }
  const v = { mode: V.mode, pick: V.pick[cat] };
  const subs = subjects(cat).filter((s) => s.active);
  const cls = classes();
  const opts = v.mode === "subject" ? subs.map((s) => ({ id: s.id, name: s.name })) : cls.map((c) => ({ id: c.id, name: c.name }));
  if (!v.pick) v.pick = V.pick[cat] = opts[0]?.id ?? 0;
  for (const o of opts) V.names.set(`${v.mode}:${o.id}`, o.name);
  // 보던 과목 · 반을 다른 분이 삭제하거나 껐으면(다시 들어와 새로 받은 뒤) 첫 것으로 넘어가지 않고 보던 표를 잠근 채 알린다 — 넘어가면 이어서 친 진도가 다른 과목 · 반에 들어간다
  const gone = !!v.pick && !opts.some((o) => o.id === v.pick);
  // 과목별 보기는 네 과목을 한 고르기에 다 넣는다(수학/과학을 따로 고르지 않음). 반별 보기는 주차가 수학 · 과학 따로라 [수학/과학]이 남는다
  const all = v.mode === "subject" ? (["수학", "과학"] as const).flatMap((c) => subjects(c).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, cat: c as Cat }))) : opts.map((o) => ({ ...o, cat }));
  const toCat = (c: Cat) => { if (c === cat) app.redraw(); else location.hash = href(app.ws, "class", String(S.termId), c === "수학" ? "math" : "science"); };
  const cols = v.mode === "subject" ? cls.map((c) => ({ id: c.id, name: c.name })) : subs.map((s) => ({ id: s.id, name: s.name }));
  const weeks = S.term!.weeks.filter((w) => w.category === cat);
  // 지금 주: 고른 분야의 수업 날로만 찾는다(셈은 입력 현황과 같음) — 이번 주에 과학 수업만 있으면 수학 진도에는 '이번 주'가 붙지 않는다. 끝난 학기는 마지막 수업 주에 표시만 하고 내려가지는 않는다
  const catIds = new Set(subjects(cat).map((s) => s.id)), spans = new Map(weeks.map((w) => [w.id, catSpans(w.label, S.term!.sessions, (id) => catIds.has(id))])), spanOf = (w: Week) => spans.get(w.id) ?? [];
  const now = nowOf(weeks, spanOf, today()), nowWord = now ? wordOf(spanOf(now), today()) : "";
  if (nowWord && S.term!.sessions.some((s) => s.on_date >= today())) rollTo(`${S.termId}:${cat}`);
  // 수업 날짜 · 주 종류(시간표 아래 '보통 주 / 모의고사 보는 주'와 같은 나눔 — 학기에 이은 모의고사가 없으면 칸을 두지 않는다)
  const days = datesOf(cat, v.mode, v.pick), known = new Set(weeks.map((w) => w.label.trim())), lost = [...days].filter(([k]) => !known.has(k));
  const mk = mockDays(app), kindOf = new Map(mk.length ? weekSplit(mk).flatMap((k) => k.weeks.map((ss) => [ss[0].week_label.trim(), k] as const)) : []);
  const when = (w: Week) => { const d = days.get(w.label.trim()); return d ? d.map((x) => html`<div class="nw">${mdw(x)}</div>`) : days.size ? html`<span class="note" title="시간표의 날짜별 수업에 이 주차 이름으로 적힌 수업이 없습니다">시간표에 없음</span>` : "-"; };
  const kind = (w: Week) => { const k = days.has(w.label.trim()) ? kindOf.get(w.label.trim()) : undefined; return !k ? "-" : k.mock ? html`<span class="chip">${k.name}</span>` : k.name; };
  const sc = (colId: number) => (v.mode === "subject" ? [v.pick, colId] : [colId, v.pick]) as [number, number];
  const pickName = opts.find((o) => o.id === v.pick)?.name ?? "";
  const unit = v.mode === "subject" ? "과목" : "반";
  const cond = classCond(app, {
    summary: [cat, v.mode === "subject" ? "과목별 보기" : "반별 보기", pickName].filter(Boolean).join(" · "),
    lead: planTabs(app, "math"),
    body: cf(html`<select class="sel" style=${SEL_W} aria-label="보기" @change=${(e: Event) => { V.mode = (e.target as HTMLSelectElement).value as typeof V.mode; V.pick = { 수학: 0, 과학: 0 }; app.redraw(); }}>
        ${(["subject", "class"] as const).map((m) => html`<option value=${m} .selected=${live(v.mode === m)}>${m === "subject" ? "과목별 보기" : "반별 보기"}</option>`)}</select>
      ${v.mode === "class" ? html`<select class="sel" style=${SEL_W} aria-label="수학/과학" @change=${(e: Event) => { const c = (e.target as HTMLSelectElement).value as Cat; V.pick[c] = v.pick; toCat(c); }}>
        ${(["수학", "과학"] as const).map((c) => html`<option value=${c} .selected=${live(c === cat)}>${c}</option>`)}</select>` : nothing}
      ${all.length ? html`<select class="sel fit" style=${SEL_FIT} aria-label=${`보기 ${unit}`} @change=${(e: Event) => { const o = all.find((x) => String(x.id) === (e.target as HTMLSelectElement).value); if (o) { V.pick[o.cat] = o.id; toCat(o.cat); } }}>
        ${opts.length && !gone ? nothing : html`<option value="" .selected=${live(true)}>${gone ? `${josa(unit, "을")} 고르세요` : `${unit} 고르기`}</option>`}${all.map((o) => html`<option value=${String(o.id)} .selected=${live(o.id === v.pick)}>${o.name}</option>`)}</select>` : html`<span class="note">고를 ${cat} ${unit}이 없습니다</span>`}`),
  });
  // 담당 선생님은 맡은 반·과목 칸만(주간 기록과 같음): 남의 칸은 처음부터 잠근다. 머리의 담당 선생님 이름은 모든 계정에 보인다(옛 사이트처럼 — 총괄 결정 2027-01-01)
  const mine = ed ? myCells(app) : null;
  const canCol = (colId: number) => { const [s, k] = sc(colId); return ed && (!mine || mine.has(`${k}:${s}`)); };
  const who = (colId: number) => { const [s, k] = sc(colId); return teachersOf(k, s) || "정하지 않음"; };
  const cell = (w: Week, r: number, ci: number, col: { id: number; name: string }) => {
    const [s, k] = sc(col.id), can1 = canCol(col.id);
    const cur = find(w.id, s, k);
    const dk = key(w.id, s, k), saved = heldRaw(qk(w.id, s, k, "content")) ?? cur?.content ?? "";
    const busy = sendingCell(qk(w.id, s, k, "content"));
    return html`<td class="txt l ${busy ? "saving" : ""}" style=${mine && !can1 ? "background:var(--neutral-soft)" : nothing}>
      <textarea ${grow()} aria-label=${`${w.label} ${col.name}`} aria-invalid=${heldInv(qk(w.id, s, k, "content"))} ?readonly=${!can1} title=${ed && !can1 ? `담당 ${who(col.id)}` : nothing} data-gr=${r} data-gc=${ci} .value=${live(D.value(dk, saved))}
        @input=${D.input(dk)} @blur=${D.blur(dk, saved)} @keydown=${(e: KeyboardEvent) => move(e, r, ci)}
        @change=${(e: Event) => saveText(app, w, s, k, col.name, e.target as HTMLTextAreaElement)}></textarea>${keptNote(qk(w.id, s, k, "content"))}
      </td>`;
  };
  const grid = !weeks.length || !cols.length || !v.pick
    ? html`<div class="card"><div class="empty">${!cols.length || !opts.length ? html`${cat} 과목이나 반이 없습니다.${setupGo(app, "과목·반")}` : `주차가 없습니다. ${ed ? "‘+ 주차 추가’를 누르세요." : ""}`}</div></div>`
    : inputGrid({
      label: `${cat} 진도 표`, cls: "plan", style: "width:100%",
      // 머리 한 줄: 반(과목) 이름마다 진도 글 칸 하나([중요] 칸은 뺌 — 원장님 12-27 항목 208). 주차 이름 바꾸기 · 삭제는 맨 왼쪽 주차 이름을 눌러서(맨 오른쪽 [고치기] 칸은 없앰 — 원장님 12-29)
      head: html`<tr><th class="fx" style="left:0;min-width:90px">주차</th><th style="width:1%">수업 날짜</th>${kindOf.size ? html`<th style="width:1%">주 종류</th>` : nothing}${cols.map((c) => html`<th style="min-width:160px">${c.name}<div class="note">담당 ${who(c.id)}</div></th>`)}</tr>`,
      body: html`${weeks.map((w, r) => html`<tr ?data-now=${!!nowWord && w.id === now!.id}><td class="fx" style="left:0;text-align:center"><div style="display:flex;gap:6px;align-items:center;justify-content:center;width:max-content;min-width:100%;max-width:220px">${ed ? html`<button class="lnk" style="white-space:normal" title="이름 바꾸기 · 삭제" aria-label=${`${w.label} 이름 바꾸기 · 삭제`} @click=${() => editWeek(app, cat, w)}>${w.label}</button>` : html`<b>${w.label}</b>`}${nowWord && w.id === now!.id ? html`<span class="chip info" style="flex:none">${nowWord}</span>` : nothing}</div></td>
        <td class="c">${when(w)}</td>${kindOf.size ? html`<td class="c nw">${kind(w)}</td>` : nothing}${cols.map((c, ci) => cell(w, r, ci, c))}</tr>`)}`,
    });
  return html`${head({ cond, title: "진도·계획",
    save: saveView(app, "plan", ed),
    // 과목 · 반이 없어 본문이 안내뿐이면 주차를 넣어도 칸이 없다 — 단추를 흐리게(총괄 12-23)
    primary: ed && !gone ? html`<button class="btn pri" ?disabled=${!cols.length || !opts.length} title=${!cols.length || !opts.length ? `${cat} 과목 · 반을 먼저 넣으세요` : ""} @click=${() => editWeek(app, cat, null)}>+ 주차 추가</button>` : undefined,
    actions: classLogButton(app, "plan", () => loadTerm(app, S.termId)) })}
  <div class="content">${mine && weeks.length ? html`<div class="note" role="note" data-testid="plan-own" style="margin:0 0 8px"><b>담당하신 반·과목의 칸만 고칠 수 있습니다.</b> 다른 칸은 그 칸 담당 선생님이 넣습니다.</div>` : nothing}${weeks.length && cols.length && lost.length ? html`<div class="note" role="note" data-testid="plan-lost" style="margin:0 0 8px"><b>시간표에는 있는데 이 표에 없는 주차 이름:</b> ${lost.slice(0, 5).map(([k, d]) => `${k || "주차 없음"}(${d.slice(0, 3).map(mdw).join(" · ")}${d.length > 3 ? ` 외 ${d.length - 3}일` : ""})`).join(", ")}${lost.length > 5 ? ` 외 ${lost.length - 5}개` : ""}. 두 곳의 주차 이름을 같게 적으면 수업 날짜가 나옵니다.</div>` : nothing}${gone ? html`<div class="callout al-in" role="alert" data-testid="pick-gone" style="margin-bottom:var(--sp-3)">보던 ${unit}(${V.names.get(`${v.mode}:${v.pick}`) ?? ""})이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.</div><div inert>${grid}</div>` : grid}</div>`;
}
