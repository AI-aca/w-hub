// 모의고사 › 성적 입력 › [점수 되돌리기]: 한 과목(수학 또는 과학)의 점수를 고른 시점으로(옛 '저장 기록' 되돌리기).
// 1) 과목과 시점을 고른다(같은 분이 이어 넣은 것은 한 줄) → 2) 바뀌는 칸을 보고 되돌린다. 다른 분이 넣은 칸이 덮이면 그 칸을 먼저, 따로 알린다.
// 확인한 뒤 그 칸이 또 바뀌면 서버가 거절하고 다시 보여 준다(sig). 되돌린 것도 기록에 남아 같은 창에서 다시 되돌릴 수 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { failHere } from "../../shared/ui/net";
import { dtcell, errMsg, openDialog, personName, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { loadList, M, saving, type Subj, SUBJ_KO, syncSheet } from "./state";

interface Point { id: number; at: string; email: string; by_name: string; cells: number; removed: number }
interface Cell { a: number; i: number; who: string; no: string; now: number | null; to: number | null; email: string; by_name: string; other: boolean }
interface Plan { total: number; others: number; cells: Cell[]; back: { name: string; center: string; scores: number }[]; over: string[]; locked: number; gone: number; sig: string }
const v = (n: number | null) => (n == null ? "빈칸" : String(n));

export function openRestore(app: App): void {
  if (!can(app, "scores_mock", "editor") || !M.sheet) return;
  const ex = M.sheet.exam, id = ex.id;
  const st = { subj: (M.view === "sci" ? "sci" : "math") as Subj, rows: null as Point[] | null, more: false, err: "", pick: null as { id: number; at: string | null } | null, plan: null as Plan | null, perr: "", note: "", busy: false };
  let run = 0;
  const load = async () => {
    const me = ++run;
    Object.assign(st, { rows: null, err: "", pick: null, plan: null, perr: "", note: "" }); d.redraw();
    try { const r = await api<{ rows: Point[]; more: boolean }>("mockLog", { id, restore: "points", subj: st.subj }); if (me !== run) return; st.rows = r.rows; st.more = r.more; } catch (e) { if (me !== run) return; st.err = errMsg(e); }
    d.redraw();
  };
  const look = async (p: { id: number; at: string | null }, note = "") => {
    const me = ++run;
    Object.assign(st, { pick: p, plan: null, perr: "", note }); d.redraw();
    try { const r = await api<Plan>("mockLog", { id, restore: "preview", subj: st.subj, log_id: p.id }); if (me !== run) return; st.plan = r; } catch (e) { if (me !== run) return; st.perr = errMsg(e); }
    d.redraw();
  };
  const go = async (close: () => void) => {
    const p = st.pick, plan = st.plan;
    if (!p || !plan || st.busy) return;
    st.busy = true; d.redraw();
    try {
      const r = await saving(app, () => api<{ changed: number; back: number }>("mockRevert", { id, subj: st.subj, log_id: p.id, sig: plan.sig }));
      st.busy = false; close();
      toast(`${SUBJ_KO[st.subj]} 점수 ${r.changed}칸을 되돌렸습니다.${r.back ? ` 응시자 ${r.back}명을 다시 넣었습니다.` : ""}`, "ok");
      if (M.id === id) await syncSheet(app, id); // 곧바로 다시 받음(5초 확인을 기다리면 옛 점수가 남아 보이고, 내가 한 일을 '다른 분이 입력한 내용'으로 알림)
      if (r.back) void loadList(app);
    } catch (e) {
      st.busy = false;
      if (e instanceof ApiError && e.code === "stale") { void look(p, errMsg(e)); return; }
      st.note = errMsg(e); d.redraw();
    }
  };
  const list = (): TemplateResult => html`
    <div class="seg" role="group" aria-label="되돌릴 과목" style="margin-bottom:10px;width:fit-content">${(["math", "sci"] as Subj[]).map((s) =>
      html`<button class=${st.subj === s ? "on" : ""} aria-pressed=${st.subj === s ? "true" : "false"} @click=${() => { if (st.subj !== s) { st.subj = s; void load(); } }}>${SUBJ_KO[s]}</button>`)}</div>
    <p class="note" style="margin:0 0 8px">고른 줄까지 넣은 점수는 그대로 두고, 그 뒤에 바뀐 ${SUBJ_KO[st.subj]} 점수를 그때 값으로 되돌립니다. ${SUBJ_KO[st.subj === "math" ? "sci" : "math"]} 점수는 그대로입니다. 누르면 바뀌는 칸을 먼저 보여 줍니다.</p>
    ${st.err ? failHere(st.err, () => void load()) : !st.rows ? html`<div class="loading">불러오는 중…</div>`
      : !st.rows.length ? html`<div class="empty">되돌릴 ${SUBJ_KO[st.subj]} 점수 기록이 없습니다.</div>` : html`
      <div class="tbox" style="max-height:420px;overflow:auto"><table class="t" aria-label="되돌아갈 시점">
        <thead><tr><th>언제</th><th>누가</th><th>한 일</th><th>되돌리기</th></tr></thead>
        <tbody>${st.rows.map((p, n) => html`<tr><td>${dtcell(p.at)}</td><td>${personName(p.email, p.by_name, app.me.user)}</td>
          <td>${[p.cells ? `점수 ${p.cells}칸` : "", p.removed ? `응시자 ${p.removed}명 삭제` : ""].filter(Boolean).join(" · ")}</td>
          <td>${n === 0 ? html`<span class="note">지금 상태</span>` : html`<button class="btn sm" @click=${() => void look({ id: p.id, at: p.at })}>이때로</button>`}</td></tr>`)}
          ${st.more ? nothing : html`<tr><td colspan="3">맨 처음(위 기록들이 있기 전)</td><td><button class="btn sm" @click=${() => void look({ id: 0, at: null })}>이때로</button></td></tr>`}</tbody></table></div>
      ${st.more ? html`<p class="note" style="margin:8px 0 0">최근 ${st.rows.length}번까지 보입니다. 더 앞의 칸은 [바뀐 내역]에서 하나씩 되돌릴 수 있습니다.</p>` : nothing}`}`;
  const plan = (p: Plan): TemplateResult => html`
    <p style="margin:0 0 8px"><b>${SUBJ_KO[st.subj]} 점수 ${p.total}칸이 바뀝니다.</b>${p.back.length ? html` 그 뒤에 삭제한 응시자 ${p.back.length}명(${p.back.map((b) => b.name).join(", ")})을 삭제할 때의 두 과목 점수와 함께 다시 넣습니다.` : nothing}</p>
    ${p.others ? html`<div class="callout al-in" role="note" data-testid="restore-others" style="margin:0 0 8px"><span><b>다른 분이 그 뒤에 넣은 ${p.others}칸이 덮입니다.</b> 아래 표 맨 위에 있습니다.</span></div>` : nothing}
    ${p.cells.length ? html`<div class="tbox" style="max-height:340px;overflow:auto"><table class="t" aria-label="바뀌는 칸">
      <thead><tr><th>학생</th><th>문항</th><th>지금 → 되돌린 뒤</th><th>지금 값을 넣은 분</th></tr></thead>
      <tbody>${p.cells.map((c) => html`<tr><td>${c.who}</td><td>${c.no}번</td><td>${v(c.now)} → <b>${v(c.to)}</b></td><td>${personName(c.email, c.by_name, app.me.user)}${c.other ? html` <span class="chip warn">다른 분</span>` : nothing}</td></tr>`)}</tbody></table></div>` : nothing}
    ${p.total > p.cells.length ? html`<p class="note" style="margin:8px 0 0">${p.cells.length}칸까지 적었습니다. 나머지 ${p.total - p.cells.length}칸도 함께 바뀝니다.</p>` : nothing}
    ${p.over.length ? html`<p class="note" style="margin:8px 0 0">그때 점수가 지금 배점보다 커서 그대로 두는 칸 ${p.over.length}개: ${p.over.slice(0, 20).join(", ")}${p.over.length > 20 ? " …" : ""}</p>` : nothing}
    ${p.locked ? html`<p class="note" style="margin:8px 0 0">고칠 권한이 없는 칸 · 응시자 ${p.locked}개는 그대로 둡니다.</p>` : nothing}
    ${p.gone ? html`<p class="note" style="margin:8px 0 0">그 뒤에 삭제한 응시자 가운데 명부에 없는 ${p.gone}명은 다시 넣지 못합니다.</p>` : nothing}
    <p class="note" style="margin:8px 0 0">삭제한 문항과 문항 설정은 되돌리지 않습니다. 지금 점수도 기록에 남아, 이 창에서 다시 되돌릴 수 있습니다.</p>`;
  const d = openDialog("점수 되돌리기", (close, _redraw, cancel) => html`<div class="db">
      <p class="note" style="margin:0 0 8px">${ex.school_year}학년도 ${ex.round}차 · ${ex.title}</p>
      ${!st.pick ? list() : html`<p style="margin:0 0 8px">되돌아갈 때: <b>${st.pick.at ? dtcell(st.pick.at) : "맨 처음"}</b></p>
        ${st.note ? html`<div class="note" role="alert" style="color:var(--bad);margin:0 0 8px"><b>${st.note}</b></div>` : nothing}
        ${st.perr ? failHere(st.perr, () => void look(st.pick!)) : st.plan ? plan(st.plan) : html`<div class="loading">바뀌는 칸을 찾는 중…</div>`}`}
    </div>
    <div class="df">${st.pick ? html`<button class="btn" ?disabled=${st.busy} @click=${() => void load()}>시점 다시 고르기</button>` : nothing}
      <button class="btn" @click=${cancel}>닫기</button>
      ${st.pick ? html`<button class="btn pri" ?disabled=${st.busy || !st.plan || !(st.plan.total + st.plan.back.length)} @click=${() => void go(close)}>${st.busy ? "되돌리는 중…" : "되돌리기"}</button>` : nothing}</div>`,
  { size: "l", leave: savingLeave(() => st.busy), dirty: () => false });
  void load();
}
