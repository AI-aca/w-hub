// 모의고사 › 성적 입력 › [점수 되돌리기]: 한 과목(수학 또는 과학)의 점수를 고른 시점으로(옛 '저장 기록' 되돌리기).
// 1) 과목과 시점을 고른다(같은 분이 이어 넣은 것은 한 줄) → 2) 바뀌는 칸을 보고 되돌린다. 다른 분이 넣은 칸이 덮이면 그 칸을 먼저, 따로 알린다.
// 그 뒤에 삭제한 문항도 점수와 함께 다시 넣는다(어디에 몇 번으로 들어가는지 적음). 그 뒤 바뀐 문항 설정(번호·영역·배점·차례)은 따로 보이고, 고를 때만 되돌린다.
// 확인한 뒤 그 칸이 또 바뀌면 서버가 거절하고 다시 보여 준다(sig). 되돌린 것도 기록에 남아 같은 창에서 다시 되돌릴 수 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { failHere } from "../../shared/ui/net";
import { dtcell, errMsg, openDialog, personName, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { loadList, M, nameIn, saving, type Subj, SUBJ_KO, syncSheet } from "./state";

interface Point { id: number; at: string; email: string; by_name: string; cells: number; removed: number; items: number; revived: number; by?: string }
interface Cell { a: number; i: number; who: string; no: string; now: number | null; to: number | null; email: string; by_name: string; other: boolean }
interface Item { no: string; area: string; max: number; after: string; dup: boolean; exact: boolean; scores: number }
interface Change { no: string; what: string; now: string | number; to: string | number }
interface Plan { items: Item[]; changes: Change[]; kept: string[]; many: number; later: number; lost: number; full: [number, number]; total: number; others: number; cells: Cell[]; back: { name: string; center: string; scores: number }[]; over: string[]; locked: number; gone: number; sig: string }
/** 한 일 앞에 붙는 말: 손으로 친 것은 '점수' */
const BY: Record<string, string> = { paste: "붙여넣기", import: "엑셀 가져오기", revert: "되돌리기" };
const v = (n: number | null) => (n == null ? "빈칸" : String(n));

export function openRestore(app: App): void {
  if (!can(app, "scores_mock", "editor") || !M.sheet) return;
  const ex = M.sheet.exam, id = ex.id;
  const st = { subj: (M.view === "sci" ? "sci" : "math") as Subj, rows: null as Point[] | null, more: false, err: "", pick: null as { id: number; at: string | null } | null, plan: null as Plan | null, perr: "", note: "", busy: false, setup: false };
  let run = 0;
  const load = async () => {
    const me = ++run;
    Object.assign(st, { rows: null, err: "", pick: null, plan: null, perr: "", note: "", setup: false }); d.redraw();
    try { const r = await api<{ rows: Point[]; more: boolean }>("mockLog", { id, restore: "points", subj: st.subj }); if (me !== run) return; st.rows = r.rows; st.more = r.more; } catch (e) { if (me !== run) return; st.err = errMsg(e); }
    d.redraw();
  };
  const look = async (p: { id: number; at: string | null }, note = "") => {
    const me = ++run;
    Object.assign(st, { pick: p, plan: null, perr: "", note }); d.redraw();
    try { const r = await api<Plan>("mockLog", { id, restore: "preview", subj: st.subj, log_id: p.id, setup: st.setup }); if (me !== run) return; st.plan = r; } catch (e) { if (me !== run) return; st.perr = errMsg(e); }
    d.redraw();
  };
  const go = async (close: () => void) => {
    const p = st.pick, plan = st.plan;
    if (!p || !plan || st.busy) return;
    st.busy = true; d.redraw();
    try {
      const r = await saving(app, () => api<{ changed: number; back: number; items: number; setup: number }>("mockRevert", { id, subj: st.subj, log_id: p.id, sig: plan.sig, setup: st.setup }));
      st.busy = false; close();
      toast(`${SUBJ_KO[st.subj]} 점수 ${r.changed}칸을 되돌렸습니다.${r.items ? ` 문항 ${r.items}개를 다시 넣었습니다.` : ""}${r.setup ? ` 문항 설정 ${r.setup}칸을 되돌렸습니다.` : ""}${r.back ? ` 응시자 ${r.back}명을 다시 넣었습니다.` : ""}`, "ok");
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
    <p class="note" style="margin:0 0 8px">고른 줄까지 넣은 점수는 그대로 두고, 그 뒤에 바뀐 ${SUBJ_KO[st.subj]} 점수를 그때 값으로 되돌립니다. 그 뒤에 삭제한 문항도 다시 넣습니다. ${SUBJ_KO[st.subj === "math" ? "sci" : "math"]} 점수는 그대로입니다. 누르면 바뀌는 칸을 먼저 보여 줍니다.</p>
    ${st.err ? failHere(st.err, () => void load()) : !st.rows ? html`<div class="loading">불러오는 중…</div>`
      : !st.rows.length ? html`<div class="empty">되돌릴 ${SUBJ_KO[st.subj]} 점수 기록이 없습니다.</div>` : html`
      <div class="tbox" style="max-height:420px;overflow:auto"><table class="t" aria-label="되돌아갈 때">
        <thead><tr><th>언제</th><th>누가</th><th>한 일</th><th>되돌리기</th></tr></thead>
        <tbody>${st.rows.map((p, n) => html`<tr><td>${dtcell(p.at)}</td><td>${personName(p.email, p.by_name, app.me.user)}</td>
          <td>${[p.cells ? `${BY[p.by ?? ""] ?? "점수"} ${p.cells}칸` : "", p.items ? `문항 ${p.items}개 삭제` : "", p.revived ? `문항 ${p.revived}개 되살림` : "", p.removed ? `응시자 ${p.removed}명 삭제` : ""].filter(Boolean).join(" · ")}</td>
          <td>${n === 0 ? html`<span class="note">지금 상태</span>` : html`<button class="btn sm" @click=${() => void look({ id: p.id, at: p.at })}>이때 점수로 되돌리기</button>`}</td></tr>`)}
          ${st.more ? nothing : html`<tr><td colspan="3">맨 처음(위 기록들이 있기 전)</td><td><button class="btn sm" @click=${() => void look({ id: 0, at: null })}>이때 점수로 되돌리기</button></td></tr>`}</tbody></table></div>
      ${st.more ? html`<p class="note" style="margin:8px 0 0">최근 ${st.rows.length}번까지 보입니다. 더 앞의 칸은 [바뀐 내역]에서 하나씩 되돌릴 수 있습니다.</p>` : nothing}`}`;
  const plan = (p: Plan): TemplateResult => html`
    <p style="margin:0 0 8px"><b>${SUBJ_KO[st.subj]} 점수 ${p.total}칸이 바뀝니다.</b>${p.back.length ? html` 그 뒤에 삭제한 응시자 ${p.back.length}명(${p.back.map((b) => b.name).join(", ")})을 삭제할 때의 두 과목 점수와 함께 다시 넣습니다.` : nothing}</p>
    ${p.items.length ? html`<div data-testid="restore-items" style="margin:0 0 8px"><p style="margin:0 0 4px"><b>그 뒤 삭제한 문항 ${p.items.length}개를 점수와 함께 다시 넣습니다.</b>${p.full[0] !== p.full[1] ? ` ${SUBJ_KO[st.subj]} 만점은 ${p.full[0]}점에서 ${p.full[1]}점이 됩니다.` : nothing}</p>
      <div class="tbox" style="max-height:200px;overflow:auto"><table class="t" aria-label="다시 넣는 문항"><thead><tr><th>문항</th><th>영역</th><th>배점</th><th>들어가는 자리</th><th>점수</th></tr></thead>
        <tbody>${p.items.map((x) => html`<tr><td>${x.no}번${x.dup ? html` <span class="chip warn">번호 겹침</span>` : nothing}</td><td>${x.area || "없음"}</td><td>${x.max}점</td><td>${x.after ? `${x.after}번 다음` : "맨 앞"}</td>
          <td>${x.scores}칸 · ${x.exact ? "고른 때의 점수" : "삭제할 때의 점수"}</td></tr>`)}</tbody></table></div>
      ${p.items.some((x) => x.dup) ? html`<p class="note" style="margin:4px 0 0">지금 문항에 같은 번호가 있어 그 번호가 둘이 됩니다. 되돌린 뒤 [모의고사 설정]에서 번호를 고쳐 주세요.</p>` : nothing}</div>` : nothing}
    ${p.changes.length ? html`<div data-testid="restore-setup" style="margin:0 0 8px"><label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" .checked=${live(st.setup)} ?disabled=${st.busy} @change=${(e: Event) => { st.setup = (e.target as HTMLInputElement).checked; void look(st.pick!); }}><b>그 뒤 바뀐 문항 설정 ${p.changes.length}칸도 되돌리기</b></label>
      <p class="note" style="margin:4px 0 0">${p.changes.slice(0, 20).map((c) => `${c.no ? `${c.no}번 ` : ""}${c.what} ${c.now === "" ? "빈칸" : c.now} → ${c.to === "" ? "빈칸" : c.to}`).join(" / ")}${p.changes.length > 20 ? " …" : ""}${st.setup ? "" : " (고르지 않으면 지금 설정 그대로 둡니다)"}</p></div>` : nothing}
    ${p.others ? html`<div class="callout al-in" role="note" data-testid="restore-others" style="margin:0 0 8px"><span><b>다른 분이 그 뒤에 넣은 ${p.others}칸이 덮입니다.</b> 아래 표 맨 위에 있습니다.</span></div>` : nothing}
    ${p.cells.length ? html`<div class="tbox" style="max-height:340px;overflow:auto"><table class="t" aria-label="바뀌는 칸">
      <thead><tr><th>학생</th><th>학교</th><th>문항</th><th>지금 → 되돌린 뒤</th><th>지금 값을 넣은 분</th></tr></thead>
      <tbody>${p.cells.map((c) => { const t = M.sheet?.exam.id === id ? M.sheet.takers.find((x) => x.id === c.a) : undefined; return html`<tr><td>${t ? nameIn(t) : c.who}</td><td>${t?.school || "-"}</td><td>${c.no}번</td><td>${v(c.now)} → <b>${v(c.to)}</b></td><td>${personName(c.email, c.by_name, app.me.user)}${c.other ? html` <span class="chip warn">다른 분</span>` : nothing}</td></tr>`; })}</tbody></table></div>` : nothing}
    ${p.total > p.cells.length ? html`<p class="note" style="margin:8px 0 0">${p.cells.length}칸까지 적었습니다. 나머지 ${p.total - p.cells.length}칸도 함께 바뀝니다.</p>` : nothing}
    ${p.over.length ? html`<p class="note" style="margin:8px 0 0">그때 점수가 지금 배점보다 커서 그대로 두는 칸 ${p.over.length}개: ${p.over.slice(0, 20).join(", ")}${p.over.length > 20 ? " …" : ""}</p>` : nothing}
    ${p.kept.length ? html`<p class="note" style="margin:8px 0 0">그때 배점보다 큰 점수가 남아 배점을 그대로 두는 문항: ${p.kept.join(", ")}</p>` : nothing}
    ${p.many ? html`<p class="note" style="margin:8px 0 0">그 뒤 삭제한 문항 ${p.many}개는 다시 넣으면 200문항을 넘어 넣지 못합니다.</p>` : nothing}
    ${p.lost ? html`<p class="note" style="margin:8px 0 0">삭제한 응시자의 점수 가운데 ${p.lost}칸은 그 뒤 삭제한 문항의 점수라 넣지 못합니다.</p>` : nothing}
    ${p.later ? html`<p class="note" style="margin:8px 0 0">그 뒤에 넣은 문항 ${p.later}개는 그대로 있고 점수만 빈칸이 됩니다.</p>` : nothing}
    ${p.locked ? html`<p class="note" style="margin:8px 0 0">고칠 권한이 없는 칸 · 응시자 · 문항 ${p.locked}개는 그대로 둡니다.</p>` : nothing}
    ${p.gone ? html`<p class="note" style="margin:8px 0 0">그 뒤에 삭제한 응시자 가운데 명부에 없는 ${p.gone}명은 다시 넣지 못합니다.</p>` : nothing}
    <p class="note" style="margin:8px 0 0">지금 점수도 기록에 남아, 이 창에서 다시 되돌릴 수 있습니다.</p>`;
  const d = openDialog("점수 한꺼번에 되돌리기", (close, _redraw, cancel) => html`<div class="db">
      <p class="note" style="margin:0 0 8px">${ex.school_year}학년도 ${ex.round}차 · ${ex.title}</p>
      ${!st.pick ? list() : html`<p style="margin:0 0 8px">되돌아갈 때: <b>${st.pick.at ? dtcell(st.pick.at) : "맨 처음"}</b></p>
        ${st.note ? html`<div class="note" role="alert" style="color:var(--bad);margin:0 0 8px"><b>${st.note}</b></div>` : nothing}
        ${st.perr ? failHere(st.perr, () => void look(st.pick!)) : st.plan ? plan(st.plan) : html`<div class="loading">바뀌는 칸을 찾는 중…</div>`}`}
    </div>
    <div class="df">${st.pick ? html`<button class="btn" ?disabled=${st.busy} @click=${() => void load()}>다른 때 고르기</button>` : nothing}
      <button class="btn" @click=${cancel}>닫기</button>
      ${st.pick ? html`<button class="btn pri" ?disabled=${st.busy || !st.plan || !(st.plan.total + st.plan.back.length + st.plan.items.length + (st.setup ? st.plan.changes.length : 0))} @click=${() => void go(close)}>${st.busy ? "되돌리는 중…" : "되돌리기"}</button>` : nothing}</div>`,
  { size: "l", leave: savingLeave(() => st.busy), dirty: () => false });
  void load();
}
