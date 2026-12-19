// 실전특강 › 주간 기록(짜임 문서 docs/화면짜임/실전특강.md 1절 · 부록 A1~A3): 과목 선생님이 수업 뒤 내 반 · 내 과목 학생의 이번 주 기록을 넣는다.
//   보기 셋(조건 줄 맨 앞 탭 — 내신 시험 탭과 같은 자리, 거르는 곳 한 줄): 이번 주(학생 × 항목, weekSheet) · 항목별(학생 × 주차 + 학기 점수, weekItemGrid) · 입력 현황(주차 × 반·과목 n/m, weekStatus).
//   칸을 바꾸면 그 칸만 바로 저장(recordSave · reviewSave) — 연결이 끊겨도 쓴 값은 화면에 두고 보관했다가 다시 보낸다(shared/ui/cell_queue, 옛 성적 입력과 같은 장치).
//   주된 단추 없음(쓰면 바로 저장되는 화면 — 총괄 결정: 화면 종류 '칸 넣기'). 머리 오른쪽에 저장 표시 · [엑셀에서 붙여넣기] · [바뀐 내역].
// 주소: #/<작업공간>/class/<학기>/week/<보기 now|item|fill>/<반>/<과목>/<주차 id | 항목 | mine·all>
//   옛 주소 input/<회차>/<반> 은 그 회차가 든 주의 이번 주 보기로, status 는 입력 현황으로 보낸다(view.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { go, href, replaceHash } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { saveState } from "../../shared/ui/save_state";
import { mdw, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classCond } from "./cond";
import { classLogButton, NOT_MINE } from "./log";
import { className, S, staffName, subjName } from "./state";
import { AREA, D, firstCol, gridKey, held, heldTip, type Item, ITEMS, KO, loadGrid, loadSheet, loadStatus, mark, nowWeek, type Pick, qKey, refresh, type Row, RQ, send, type Sheet, sheetKey, shown, status, type Status, toHref, UI, VIEWS, type View, W, weeklyDirty, weekOfSession, who, type Wk, type Field } from "./week_state";
import { fillCond, fillView, itemView, pasteDialog } from "./week_more";

export { clearWeekQueue } from "./week_state";

export function weekMain(app: App, parts: string[]): TemplateResult {
  if (W.skey !== String(S.termId)) void loadStatus(app, S.termId);
  const st = W.st;
  const shell = (body: TemplateResult, o: { cond?: TemplateResult; actions?: TemplateResult } = {}) =>
    html`${head({ title: "주간 기록", cond: o.cond ?? classCond(app), actions: o.actions,
      save: saveState(UI.pend ? "saving" : UI.failed || RQ.size ? "failed" : W.saved ? "saved" : "", { detail: UI.pend ? "" : W.saved, retry: RQ.size ? () => void RQ.retryNow().then(() => { status(); app.redraw(); }) : undefined, auto: true }) })}
    <div class="content">${body}</div>`;
  if (W.serr) return shell(html`<div class="card"><div class="empty">${W.serr}<br><button class="btn" style="margin-top:var(--sp-3)" @click=${() => loadStatus(app, S.termId)}>다시 불러오기</button></div></div>`);
  if (!st) return shell(html`<div class="loading">불러오는 중…</div>`);
  if (!st.weeks.length) {
    return shell(html`<div class="card"><div class="empty">이 학기에 아직 주차가 없습니다. 진도에서 주차를 만들면 시간표 수업이 같은 이름의 주차에 붙습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "math")}>진도로 가기</a></div>` : nothing}</div></div>`);
  }
  if (!st.cols.length) {
    return shell(html`<div class="card"><div class="empty">이 학기에 수업 칸(반 · 과목)이 없습니다. 시간표에서 수업을 먼저 넣습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>시간표로 가기</a></div>` : nothing}</div></div>`);
  }
  // 주소 읽기 · 빈 칸 채우기(바꾸면 주소를 고쳐 쓴다 — 새로 고쳐도 같은 표)
  const [v0, c0, s0, x0] = parts;
  const view: View = VIEWS.some(([k]) => k === v0) ? v0 as View : "now";
  const fc = firstCol(st)!;
  let cls = Number(c0) || 0, sub = Number(s0) || 0;
  if (!st.cols.some((c) => c.class_id === cls)) { cls = fc.class_id; sub = fc.subject_id; }
  if (!st.cols.some((c) => c.class_id === cls && c.subject_id === sub)) sub = st.cols.find((c) => c.class_id === cls)!.subject_id;
  let x = x0 ?? "";
  if (view === "now") {
    const old = /^s(\d+)$/.exec(x)?.[1];
    const w = (old ? weekOfSession(st, Number(old)) : st.weeks.find((k) => k.id === Number(x))) ?? nowWeek(st.weeks)!;
    x = String(w.id);
  } else if (view === "item") x = ITEMS.some(([k]) => k === x) ? x : "att";
  else x = x === "all" || x === "mine" ? x : st.me_staff && st.cols.some((c) => c.staff_id === st.me_staff) ? "mine" : "all";
  const p: Pick = { view, cls, sub, x };
  if (v0 !== view || Number(c0) !== cls || Number(s0) !== sub || x0 !== x) { replaceHash(toHref(app, p)); return html`<div class="loading">불러오는 중…</div>`; }

  // 보기 탭(이번 주 · 항목별 · 입력 현황): 조건 줄 맨 앞(lead). 반 · 과목은 보기를 바꿔도 그대로
  const vt = html`<div class="seg" role="tablist" aria-label="보기">${VIEWS.map(([k, l]) => html`<button role="tab" class=${k === view ? "on" : ""} aria-selected=${k === view ? "true" : "false"}
    @click=${() => { location.hash = toHref(app, { view: k, cls, sub, x: k === view ? x : "" }); }}>${l}</button>`)}</div>`;
  if (view === "fill") return shell(fillView(app, st, p), { cond: fillCond(app, p, vt) });
  const cond = pickCond(app, st, p, vt);
  if (view === "item") {
    if (W.gkey !== gridKey(cls, sub, x as Item)) void loadGrid(app, cls, sub, x as Item);
    const g = W.gkey === gridKey(cls, sub, x as Item) ? W.grid : null;
    return shell(W.gerr ? retryCard(W.gerr, () => loadGrid(app, cls, sub, x as Item)) : !g ? html`<div class="loading">불러오는 중…</div>` : itemView(app, g, p),
      { cond, actions: logBtn(app, null, cls) });
  }
  const wk = Number(x);
  if (W.key !== sheetKey(cls, sub, wk)) void loadSheet(app, cls, sub, wk);
  const sh = W.key === sheetKey(cls, sub, wk) ? W.sheet : null;
  const ed = !!sh?.can_edit;
  return shell(W.err ? retryCard(W.err, () => loadSheet(app, cls, sub, wk)) : !sh ? html`<div class="loading">불러오는 중…</div>` : nowView(app, sh, p),
    { cond,
      actions: html`${ed && sh?.cell && sh.rows.length ? html`<button class="btn" @click=${() => pasteDialog(app, sh, cls)}>엑셀에서 붙여넣기</button>` : nothing}${logBtn(app, sh?.cell?.session_id ?? null, cls)}` });
}

const retryCard = (msg: string, again: () => void) => html`<div class="card"><div class="empty">${msg}<br><button class="btn" style="margin-top:var(--sp-3)" @click=${again}>다시 불러오기</button></div></div>`;
const logBtn = (app: App, sid: number | null, cls: number) => classLogButton(app, "weekly", () => { weeklyDirty.n++; refresh(app); },
  sid ? { session_id: sid, class_id: cls, extra: className(cls) } : { class_id: cls, extra: className(cls) });

/** 조건 줄(이번 주 · 항목별): 보기 탭(lead) · 주 또는 항목 · 반 · 과목(고르기 칸 — 좁은 화면은 '바꾸기' 안) */
function pickCond(app: App, st: Status, p: Pick, vt: TemplateResult): TemplateResult {
  const to = (q: Partial<Pick>) => go(app.ws, "class", String(S.termId), "week", q.view ?? p.view, String(q.cls ?? p.cls), String(q.sub ?? p.sub), q.x ?? p.x);
  const clsIds = [...new Set(st.cols.map((c) => c.class_id))];
  const subs = st.cols.filter((c) => c.class_id === p.cls);
  // 반을 바꾸면 같은 과목(그 반에 없으면 그 반의 첫 과목)
  const toCls = (c: number) => to({ cls: c, sub: st.cols.some((k) => k.class_id === c && k.subject_id === p.sub) ? p.sub : st.cols.find((k) => k.class_id === c)!.subject_id });
  const pickOne = (label: string, items: [number, string][], cur: number, on: (v: number) => void) => cf(html`<select class="sel" aria-label=${label} @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${items.map(([v, l]) => html`<option value=${String(v)} ?selected=${v === cur}>${l}</option>`)}</select>`, label);
  let first: TemplateResult, sum: string;
  if (p.view === "now") {
    const w = st.weeks.find((k) => k.id === Number(p.x))!;
    const lab = (k: Wk) => `${k.label}${k.from ? ` · ${mdw(k.from)}` : ""}`;
    first = cf(html`<select class="sel" aria-label="주" @change=${(e: Event) => to({ x: (e.target as HTMLSelectElement).value })}>
        ${st.weeks.map((k) => html`<option value=${String(k.id)} ?selected=${k.id === w.id}>${lab(k)}</option>`)}</select>`, "주");
    sum = `${lab(w)} · ${className(p.cls)} · ${subjName(p.sub)}`;
  } else {
    first = cf(html`<select class="sel" aria-label="항목" @change=${(e: Event) => to({ x: (e.target as HTMLSelectElement).value })}>
      ${ITEMS.map(([k, l]) => html`<option value=${k} ?selected=${k === p.x}>${l}</option>`)}</select>`, "항목");
    sum = `${ITEMS.find(([k]) => k === p.x)?.[1] ?? ""} · ${className(p.cls)} · ${subjName(p.sub)}`;
  }
  return classCond(app, { summary: sum, lead: vt, body: html`${first}
    ${pickOne("반", clsIds.map((c) => [c, className(c)]), p.cls, toCls)}
    ${pickOne("과목", subs.map((c) => [c.subject_id, `${subjName(c.subject_id)}${staffName(c.staff_id) ? ` · ${staffName(c.staff_id)}` : ""}`]), p.sub, (s) => to({ sub: s }))}` });
}

// ---- 이번 주 ----
function nowView(app: App, sh: Sheet, p: Pick): TemplateResult {
  const ed = sh.can_edit;
  if (!sh.cell) {
    return html`<div class="card"><div class="empty">이 반에 이 주 ${subjName(p.sub)} 수업이 없습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>수업 칸 고치기</a></div>` : nothing}</div></div>`;
  }
  if (!sh.rows.length) {
    return html`<div class="card"><div class="empty">이 주에 ${className(p.cls)} 학생이 없습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "roster")}>학생 넣기</a></div>` : nothing}</div></div>`;
  }
  const c = sh.cell, sid = c.session_id, cls = p.cls;
  const lock = !ed && can(app, AREA, "editor") && !sh.mine ? `이 칸(${className(cls)} ${subjName(p.sub)})의 담당은 ${staffName(c.staff_id) || "아직 정하지 않은 선생님"}입니다. ${NOT_MINE}` : "";
  const toStudent = can(app, "students", "viewer");
  const k = (st: string, f: Field) => qKey("rec", sid, cls, st, f);
  const save = (r: Row, f: Field, raw: string) => void send(app, { t: "rec", sid, cid: cls, sub: p.sub, st: r.student.id, f, no: 0, raw, label: `${who(r.student)} ${KO[f]}`, before: r[f] });
  const mv = (ri: number, ci: number) => (e: KeyboardEvent) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "checkbox" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const next = document.querySelector<HTMLElement>(`[data-gr="${ri}"][data-gc="${ci + (e.key === "ArrowLeft" ? -1 : 1)}"]`);
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    gridMove(e, ri, ci);
  };
  const dis = (r: Row) => !ed || r.paused;
  const sel = (r: Row, ri: number, ci: number, f: Field, opts: [string, string][], cur: string) => html`<td class="inp sel3"><select .value=${live(cur)} ?disabled=${dis(r)}
    style=${mark(k(r.student.id, f))} title=${held(k(r.student.id, f)) ? heldTip : ""} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-gr=${ri} data-gc=${ci}
    @keydown=${mv(ri, ci)} @change=${(e: Event) => save(r, f, (e.target as HTMLSelectElement).value)}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${cur === v}>${l}</option>`)}</select></td>`;
  const chk = (r: Row, ri: number, ci: number, f: "book" | "beh", on: boolean) => html`<td class="c"><input type="checkbox" .checked=${live(on)} ?disabled=${dis(r)} style=${mark(k(r.student.id, f))}
    title=${held(k(r.student.id, f)) ? heldTip : ""} aria-label=${`${who(r.student)} ${KO[f]}`} data-k=${k(r.student.id, f)} data-gr=${ri} data-gc=${ci} @keydown=${mv(ri, ci)}
    @change=${(e: Event) => save(r, f, f === "book" ? String((e.target as HTMLInputElement).checked) : (e.target as HTMLInputElement).checked ? "1" : "")}></td>`;
  const num = (r: Row, ri: number, ci: number) => {
    const key = k(r.student.id, "nt"), saved = r.nt == null ? "" : String(r.nt);
    return html`<td class="inp"><input type="number" min="0" max="50" step="1" inputmode="numeric" placeholder="—" style=${mark(key)} title=${held(key) ? heldTip : ""} ?disabled=${dis(r)}
      .value=${live(held(key) ? RQ.get(key)!.raw : D.value(key, saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)} aria-label=${`${who(r.student)} ${KO.nt}`} data-k=${key} data-gr=${ri} data-gc=${ci}
      @keydown=${mv(ri, ci)} @change=${(e: Event) => {
        const v = (e.target as HTMLInputElement).value.trim();
        if (v !== "" && !(/^\d+$/.test(v) && Number(v) <= 50)) { D.drop(key); (e.target as HTMLInputElement).value = saved; toast(`${who(r.student)} ${KO.nt}: 0~50 사이의 횟수입니다(넣은 값 ${v}). 저장하지 않았습니다.`, "bad"); return; }
        save(r, "nt", v);
      }}></td>`;
  };
  // 복습 n차(이 수업 칸이 본 날인 차수만): 점수 칸 하나(응시 표시는 항목별 › 복습 테스트에서)
  const rev = (r: Row, ri: number, ci: number, no: number) => {
    const m = sh.review.find((x) => x.no === no)?.rows.find((x) => x.student_id === r.student.id);
    const key = qKey("rev", no, cls, r.student.id, "score"), saved = m?.score == null ? "" : String(m.score);
    return html`<td class="inp"><input type="number" min="0" max="100" step="0.1" inputmode="decimal" style=${mark(key)} ?disabled=${dis(r)}
      .value=${live(held(key) ? RQ.get(key)!.raw : D.value(key, saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)} aria-label=${`${who(r.student)} 복습 ${no}차`} data-k=${key} data-gr=${ri} data-gc=${ci}
      @keydown=${mv(ri, ci)} @change=${(e: Event) => {
        const v = (e.target as HTMLInputElement).value.trim();
        if (v !== "" && !(Number(v) >= 0 && Number(v) <= 100)) { D.drop(key); (e.target as HTMLInputElement).value = saved; toast(`${who(r.student)} 복습 ${no}차: 0~100 점입니다. 저장하지 않았습니다.`, "bad"); return; }
        void send(app, { t: "rev", sid, cid: cls, sub: p.sub, st: r.student.id, f: "score", no, raw: v, label: `${who(r.student)} 복습 ${no}차`, before: { score: m?.score ?? null, state: m?.state ?? "응시" } });
      }}></td>`;
  };
  const nos = sh.review.map((x) => x.no);
  const moved = sh.rows.some((r) => r.from_week != null), paused = sh.rows.some((r) => r.paused);
  const ncol = 7 + (moved ? 1 : 0) + (paused ? 1 : 0) + nos.length;
  const wkLabel = (no: number) => (W.st?.weeks.find((w) => w.no === no)?.label ?? `${no}주차`);
  return html`${lock ? html`<div class="callout warn" style="margin-bottom:var(--sp-3)">${lock}</div>` : nothing}
  ${inputGrid({
    label: `${className(cls)} ${subjName(p.sub)} 주간 기록 표`, cls: "wk full",
    // 칸 폭을 고르게(공용 틀 목록 표와 같은 규칙 — 남는 폭을 칸마다 나눔, 학생 이름 칸만 두 몫). 좁은 화면은 한 몫이 96px 아래로 줄지 않고 상자 안에서 옆으로 민다
    cols: html`${Array.from({ length: ncol }, (_, i) => html`<col style=${`width:${(i ? 100 : 200) / (ncol + 1)}%`}>`)}`, style: `min-width:${(ncol + 1) * 96}px;table-layout:fixed`,
    head: html`<tr><th class="fx" style="left:0">학생</th>${moved ? html`<th>옮겨 온 주</th>` : nothing}${paused ? html`<th>상태</th>` : nothing}
      <th>출결</th><th>교재 미지참</th><th>태도 지적</th><th>노트 미흡</th><th>과제</th><th>수업 참여</th>${nos.map((no) => html`<th>복습 ${no}차</th>`)}</tr>`,
    body: html`${sh.rows.map((r, ri) => {
      const id = r.student.id;
      return html`<tr class=${r.att === "결석" ? "abs" : ""}>
        <td class="fx c" style="left:0"><b>${toStudent ? html`<a href=${stuHref(app.ws, "class", id)} data-sheet=${id}>${r.student.name}</a>` : r.student.name}</b>${r.student.name_no > 1 ? html`<small class="note"> (${r.student.name_no})</small>` : nothing}</td>
        ${moved ? html`<td class="note">${r.from_week != null ? `${wkLabel(r.from_week)}부터` : "-"}</td>` : nothing}
        ${paused ? html`<td>${r.paused ? html`<span class="chip">휴회</span>` : html`<span class="note">-</span>`}</td>` : nothing}
        ${sel(r, ri, 0, "att", [["", "출석"], ["지각", "지각"], ["결석", "결석"]], shown(k(id, "att"), r.att === "출석" ? "" : r.att))}
        ${chk(r, ri, 1, "book", shown(k(id, "book"), r.book === true) === "true")}
        ${chk(r, ri, 2, "beh", shown(k(id, "beh"), r.beh === 1 ? "1" : "") === "1")}
        ${num(r, ri, 3)}
        ${sel(r, ri, 4, "hw", ["", "A", "B", "C", "D"].map((o) => [o, o || "—"]), shown(k(id, "hw"), r.hw))}
        ${sel(r, ri, 5, "act_g", ["", "A", "B", "C"].map((o) => [o, o || "—"]), shown(k(id, "act_g"), r.act_g))}
        ${nos.map((no, j) => rev(r, ri, 6 + j, no))}
      </tr>`;
    })}`,
    viewOnly: ed ? undefined : "기록은",
    note: html`${sh.fill.done}/${sh.fill.total}명 입력(휴회 학생은 빼고 셈).${ed ? " 칸을 바꾸면 바로 저장됩니다. Enter·화살표로 칸을 옮깁니다. 빈 칸은 출석 · 지참 · 지적 없음으로 봅니다." : ""}`,
  })}`;
}
