// 수업: 진도(수학/과학). 과목별 보기 = 주차 × 반, 학급별 보기 = 주차 × 과목. 칸을 벗어나면 그 칸만 저장.
// 보기(과목별/학급별)·대상은 조건 줄(화면_기준 3-0). 칸 저장은 currSave 칸 길(field·value·from) — 공용 칸 저장 줄(log.ts cellSave: 연결 끊김 보관·충돌 창·저장 표시).
// 표는 공용 입력 표(shared/ui/grid inputGrid + gridMove): Enter·↓ 아래 칸, ↑ 위 칸(글 칸 안에서 줄을 옮길 수 있으면 그쪽이 먼저), Shift+Enter 줄바꿈.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { ask, busyFlag, mdw, openDialog, savingLeave } from "../../shared/ui/ui";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, type Curr, loadTerm, S, staffName, subjects, termCall, type Week } from "./state";
import { EV } from "../../shared/core/class_words";
import { mockDays, teacherCounts, weekSplit } from "./tt_more";
import { classCond, setupGo } from "./cond";
import { drafts } from "../../shared/ui/drafts";
import { grow } from "../../shared/ui/textbox";
import { viewTabs } from "./inner";
import { SEL_W } from "./syllabus";
import { href } from "../../shared/core/route";
import { cellSave, classLogButton, heldRaw, saveOnce, saveView, sendingCell } from "./log";

type Cat = "수학" | "과학";
const V: Record<Cat, { mode: "subject" | "class"; pick: number }> = { 수학: { mode: "subject", pick: 0 }, 과학: { mode: "subject", pick: 0 } };
const D = drafts(); // 고치는 중인 칸의 글(shared/ui/drafts.ts)

const key = (w: number, s: number, c: number) => `${w}:${s}:${c}`;
const qk = (w: number, s: number, c: number, f: "content" | "important") => `plan:${key(w, s, c)}:${f}`;
const find = (w: number, s: number, c: number): Curr | undefined => S.term!.curriculum.find((x) => x.week_id === w && x.subject_id === s && x.class_id === c);
interface CurrResp { ok: boolean; conflict?: boolean; ver: number; value: unknown }

/** 화면 자료의 그 칸에 값을 넣는다(없으면 줄을 만든다) */
function put(w: number, s: number, c: number, patch: Partial<Curr>): void {
  const cur = find(w, s, c);
  if (cur) Object.assign(cur, patch);
  else S.term!.curriculum.push({ week_id: w, subject_id: s, class_id: c, content: "", important: false, ver: 0, updated_at: "", updated_by: "", ...patch });
}

/** 칸 하나 저장(진도 글 또는 중요 표시). before = 그 칸을 고치기 전에 본 값 */
function saveField(app: App, w: Week, s: number, c: number, name: string, f: "content" | "important", value: string | boolean, before: string | boolean, done?: { ok: () => void; drop: () => void }): void {
  void cellSave({
    app, screen: "plan", key: qk(w.id, s, c, f), label: `${w.label} ${name} ${f === "content" ? "진도" : "중요 표시"}`,
    raw: f === "content" ? String(value) : value ? "중요" : "", before,
    put: async (from) => {
      const r = await api<CurrResp>("currSave", { week_id: w.id, subject_id: s, class_id: c, field: f, value, from });
      if (r.conflict) return { conflict: r.value };
      put(w.id, s, c, { [f]: r.value, ver: r.ver });
      return { value: r.value };
    },
    show: (v) => (f === "content" ? String(v ?? "") : v === true || v === "중요" ? "중요 표시" : "표시 없음"),
    set: (v) => put(w.id, s, c, { [f]: f === "content" ? String(v ?? "") : v === true }),
    ok: done?.ok, drop: done?.drop,
  });
}
/** 칸 글 저장(change): 저장이 끝나면 그 칸의 보관 글을 정리한다 */
function saveText(app: App, w: Week, s: number, c: number, name: string, el: HTMLTextAreaElement): void {
  const k = key(w.id, s, c), v = el.value;
  D.sending(k);
  saveField(app, w, s, c, name, "content", v, find(w.id, s, c)?.content ?? "", { ok: () => D.saved(k, v), drop: () => D.drop(k) });
}

function editWeek(app: App, cat: Cat, w: Week | null): void {
  const f = { label: w?.label ?? "" };
  const call = (body: Record<string, unknown>, msg: string, sent?: () => void) => termCall(app, "weekSave", body, msg, (fn) => saveOnce(app, "plan", fn, body.remove === true), sent);
  const sv = busyFlag();
  openDialog(w ? "주차 이름 바꾸기" : "주차 추가", (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld full"><span>주차 이름</span><input placeholder="비우면 ‘N주차’" .value=${f.label} @input=${(e: Event) => { f.label = (e.target as HTMLInputElement).value; }}></label>
  </div></div><div class="df">
    ${w ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("주차 삭제", `${w.label} 줄과 그 주 진도${((n) => n ? ` ${n}칸을` : "를")(S.term!.curriculum.filter((x) => x.week_id === w.id && x.content.trim()).length)} 모두 삭제할까요? 지운 진도 글은 [바뀐 내역]의 주차 삭제 줄에 남습니다.`, "삭제") && await sv.run(redraw, (sent) => call({ category: cat, id: w.id, remove: true }, "삭제했습니다.", sent))) close(); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => { if (await sv.run(redraw, (sent) => call({ category: cat, id: w?.id, label: f.label }, "저장했습니다.", sent))) close(); }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}

/** 글 칸 키보드: 글 안에서 위·아래 줄로 옮길 수 있으면 그쪽이 먼저, Shift+Enter 는 줄바꿈. 마지막 줄 Enter 는 칸을 벗어나 저장 */
function move(e: KeyboardEvent, r: number, c: number): void {
  const t = e.target as HTMLTextAreaElement;
  if (e.key === "Enter" && (e.shiftKey || e.isComposing)) return;
  if (e.key === "ArrowUp" && t.value.lastIndexOf("\n", (t.selectionStart ?? 0) - 1) >= 0) return;
  if (e.key === "ArrowDown" && t.value.indexOf("\n", t.selectionEnd ?? 0) >= 0) return;
  gridMove(e, r, c, { onEndEnter: () => t.blur() });
}

/** 그 주차의 수업 날짜: 주차 이름이 같은 수업 회차 가운데 지금 보는 과목(반) 칸이 있는 날(대조표 30줄) */
function weekDates(w: Week, v: { mode: "subject" | "class"; pick: number }, subIds: number[]): string[] {
  return [...new Set(S.term!.sessions.filter((s) => s.kind === "class" && s.week_label === w.label
    && s.cells.some((c) => c.subject_id != null && subIds.includes(c.subject_id) && (v.mode === "subject" ? c.subject_id : c.class_id) === v.pick)).map((s) => s.on_date))].sort();
}

export function planMain(app: App, cat: Cat): TemplateResult {
  const ed = can(app, "class", "editor");
  const v = V[cat];
  const subs = subjects(cat).filter((s) => s.active);
  const cls = classes();
  const opts = v.mode === "subject" ? subs.map((s) => ({ id: s.id, name: `${s.emoji} ${s.name}`.trim() })) : cls.map((c) => ({ id: c.id, name: c.name }));
  if (!opts.some((o) => o.id === v.pick)) v.pick = opts[0]?.id ?? 0;
  const cols = v.mode === "subject" ? cls.map((c) => ({ id: c.id, name: c.name })) : subs.map((s) => ({ id: s.id, name: `${s.emoji} ${s.name}`.trim() }));
  const weeks = S.term!.weeks.filter((w) => w.category === cat);
  const sc = (colId: number) => (v.mode === "subject" ? [v.pick, colId] : [colId, v.pick]) as [number, number];
  const tc = teacherCounts(), subIds = subs.map((s) => s.id);
  const mockWeeks = new Set(weekSplit(mockDays(app)).find((k) => k.name === `${EV}주`)?.weeks.map((ss) => ss[0].week_label));
  /** 머리 칸의 담당 강사(많이 맡은 분이 먼저, 회차가 없으면 요일 틀 — 대조표 31줄) */
  const teacher = (colId: number) => { const [s, k] = sc(colId); return (tc.get(`${k}:${s}`) ?? []).map(([id]) => staffName(id)).filter(Boolean).join(" · "); };
  const when = (w: Week) => {
    const ds = weekDates(w, v, subIds);
    return html`${ds.map((d) => html`<div class="note nw">${mdw(d)}</div>`)}${ds.length && mockWeeks.has(w.label) ? html`<div class="note nw">${EV}주</div>` : nothing}`;
  };
  const pickName = opts.find((o) => o.id === v.pick)?.name ?? "";
  const unit = v.mode === "subject" ? "과목" : "반";
  const cond = classCond(app, {
    summary: [cat, v.mode === "subject" ? "과목별 보기" : "학급별 보기", pickName].filter(Boolean).join(" · "),
    lead: viewTabs(app, "plan", "math"),
    body: cf(html`${html`<select class="sel" style=${SEL_W} aria-label="분야" @change=${(e: Event) => { location.hash = href(app.ws, "class", String(S.termId), (e.target as HTMLSelectElement).value); }}>
        ${(["math", "science"] as const).map((k) => html`<option value=${k} ?selected=${(k === "math") === (cat === "수학")}>${k === "math" ? "수학" : "과학"}</option>`)}</select>`}
      ${html`<select class="sel" style=${SEL_W} aria-label="보기" @change=${(e: Event) => { v.mode = (e.target as HTMLSelectElement).value as typeof v.mode; v.pick = 0; app.redraw(); }}>
        ${(["subject", "class"] as const).map((m) => html`<option value=${m} ?selected=${v.mode === m}>${m === "subject" ? "과목별 보기" : "학급별 보기"}</option>`)}</select>`}
      ${opts.length ? html`<select class="sel" style=${SEL_W} aria-label=${`보기 ${unit}`} @change=${(e: Event) => { v.pick = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        ${opts.map((o) => html`<option value=${String(o.id)} ?selected=${o.id === v.pick}>${o.name}</option>`)}</select>` : html`<span class="note">고를 ${cat} ${unit}이 없습니다</span>`}`),
  });
  const cell = (w: Week, r: number, ci: number, col: { id: number; name: string }) => {
    const [s, k] = sc(col.id);
    const cur = find(w.id, s, k);
    const dk = key(w.id, s, k), saved = heldRaw(qk(w.id, s, k, "content")) ?? cur?.content ?? "";
    const imp = cur?.important ?? false;
    const busy = sendingCell(qk(w.id, s, k, "content")) || sendingCell(qk(w.id, s, k, "important"));
    return html`<td class="txt l ${imp ? "imp" : ""} ${busy ? "saving" : ""}">
      <textarea ${grow()} aria-label=${`${w.label} ${col.name}`} ?readonly=${!ed} data-gr=${r} data-gc=${ci} .value=${live(D.value(dk, saved))}
        @input=${D.input(dk)} @blur=${D.blur(dk, saved)} @keydown=${(e: KeyboardEvent) => move(e, r, ci)}
        @change=${(e: Event) => saveText(app, w, s, k, col.name, e.target as HTMLTextAreaElement)}></textarea>
      </td><td class="c imp-c">${ed ? html`<button class="btn sm" style=${imp ? "background:var(--mock-soft);border-color:currentColor;color:var(--warn)" : ""} aria-label=${`${col.name} ${w.label} 중요`} aria-pressed=${imp ? "true" : "false"}
        @click=${() => saveField(app, w, s, k, col.name, "important", !imp, imp)}>중요</button>` : imp ? "중요" : "-"}</td>`;
  };
  const grid = !weeks.length || !cols.length || !v.pick
    ? html`<div class="card"><div class="empty">${!cols.length || !opts.length ? html`${cat} 과목이나 반이 없습니다.${setupGo(app, "과목·반")}` : `주차가 없습니다. ${ed ? "‘+ 주차 추가’를 누르세요." : ""}`}</div></div>`
    : inputGrid({
      label: `${cat} 진도 표`, cls: "plan", style: "width:100%",
      // 머리 두 줄(rowspan 없이 — 위 줄 빈 칸): 반(과목)마다 진도 · 중요. 주차 [고치기]는 맨 오른쪽(머리 "고치기" — 다른 표와 같은 이름)(짜임 12-20 (1)~(4))
      head: html`<tr><th class="fx" style="left:0;border-bottom:0"></th>${cols.map((c) => html`<th colspan="2">${c.name}${teacher(c.id) ? html`<div class="note">${teacher(c.id)}</div>` : nothing}</th>`)}${ed ? html`<th style="border-bottom:0"></th>` : nothing}</tr>
        <tr><th class="fx" style="left:0;min-width:90px">주차</th>${cols.map(() => html`<th class="l" style="min-width:160px">진도</th><th style="width:1%">중요</th>`)}${ed ? html`<th style="width:1%">고치기</th>` : nothing}</tr>`,
      body: html`${weeks.map((w, r) => html`<tr><td class="fx" style="left:0;text-align:center"><b>${w.label}</b>${when(w)}</td>
        ${cols.map((c, ci) => cell(w, r, ci, c))}${ed ? html`<td class="c"><button class="btn sm" aria-label=${`${w.label} 고치기`} @click=${() => editWeek(app, cat, w)}>고치기</button></td>` : nothing}</tr>`)}`,
    });
  return html`${head({ cond, title: "진도·계획",
    save: saveView(app, "plan", ed),
    // 과목 · 반이 없어 본문이 안내뿐이면 주차를 넣어도 칸이 없다 — 단추를 흐리게(총괄 12-23)
    primary: ed ? html`<button class="btn pri" ?disabled=${!cols.length || !opts.length} title=${!cols.length || !opts.length ? `${cat} 과목 · 반을 먼저 넣으세요` : ""} @click=${() => editWeek(app, cat, null)}>+ 주차 추가</button>` : undefined,
    actions: classLogButton(app, "plan", () => loadTerm(app, S.termId)) })}
  <div class="content">${grid}</div>`;
}
