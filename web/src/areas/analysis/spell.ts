// 기출 분석 › 존칭·오타 검사 창(머리 보조 단추 [존칭·오타 검사]로 실행, docs/내신화면_서버.md anaSpell + anaCells(why: "spell")).
// 검사가 도는 동안 E.busy 로 삭제·되돌리기·올리기 단추를 잠근다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { applyFix, fieldsOf, spellCtx, spellTargets, type SpellTarget } from "../../shared/core/paper_calc";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { leftScreen } from "../../shared/ui/leave_wait";
import type { App } from "../../shell/app";
import { applySheetRes, E, ensurePaper, onPaper, openEditor, paperHere, type PaperRow, type SheetQ } from "./editor";
import { A } from "./state";

interface Fix { id: string; wrong: string; right: string; reason: string; choice?: "fix" | "keep" }
const spellOk = new Set<string>();

const ctx = (text: string, wrong: string, right: string): TemplateResult => {
  const c = spellCtx(text, wrong);
  if (!c.found) return html`${wrong}`;
  return html`${c.more0 ? "…" : ""}${c.pre}<del>${wrong}</del> → <ins>${right}</ins>${c.post}${c.more1 ? "…" : ""}`;
};

export async function spellCheck(app: App): Promise<void> {
  if (E.busy) return;
  const at = paperHere(); // 검사한 시험(고친 것은 이 시험에 저장)
  const savedRows = E.rows.filter((r) => r.id > 0);
  const targets: SpellTarget[] = spellTargets(savedRows, fieldsOf(E.layout, E.level), E.comment, E.memo, spellOk);
  if (!targets.length) { toast("검사할 세부 내용·총평·비고가 없거나 이미 확인했습니다."); return; }
  E.busy = true; app.redraw();
  // 이 검사가 켠 E.busy 만 한 번 푼다(두 번 풀어 그사이 다른 작업이 켠 잠금까지 풀지 않게).
  let released = false;
  const release = () => { if (released) return; released = true; E.busy = false; app.redraw(); };
  try {
    const p = await api<{ disabled?: boolean }>("anaSpell", { items: [] });
    A.ai = !p.disabled;
    if (p.disabled) { toast("AI 키가 설정되지 않아 존칭·오타 검사를 할 수 없습니다."); release(); return; }
  } catch { /* 아래 본 호출에서 처리 */ }

  if (leftScreen("save")) { release(); return; }
  if (!onPaper(at)) { release(); toast(`[${at.name}] 다른 시험을 고르셔서 존칭·오타 검사를 하지 않았습니다.`); return; }
  const st = { phase: "wait" as "wait" | "err" | "list", err: "", fixes: [] as Fix[], cancelled: false, applying: false };
  const byId = new Map(targets.map((t) => [t.id, t]));
  const doneClose = (close: () => void) => { st.cancelled = true; close(); release(); };

  const applyAll = async (close: () => void) => {
    if (st.applying) return;
    st.applying = true; st.err = ""; d.redraw();
    const nextText = new Map<string, string>();
    for (const f of st.fixes) {
      if (f.choice !== "fix") continue;
      const base = nextText.get(f.id) ?? byId.get(f.id)?.text ?? "";
      const v = applyFix(base, f.wrong, f.right);
      if (v !== null) nextText.set(f.id, v);
    }
    const cells: { q_id?: number; field: string; value: string; from: string }[] = [];
    for (const [id, val] of nextText) {
      const from = byId.get(id)?.text ?? "";
      if (val === from) continue;
      if (id === "comment" || id === "memo") cells.push({ field: id, value: val, from });
      else {
        const dot = id.indexOf(".");
        const r = savedRows[Number(id.slice(1, dot))];
        const field = id.slice(dot + 1);
        if (r?.id) cells.push({ q_id: r.id, field, value: val, from });
      }
    }
    const seen = () => { for (const t of targets) spellOk.add(nextText.get(t.id) ?? t.text); };
    if (!cells.length) { seen(); doneClose(close); toast("고친 것이 없습니다."); return; }
    try {
      const pid = await ensurePaper(app, at);
      const r = await api<{ paper: PaperRow | null; questions: SheetQ[]; ver: number; changed: number }>("anaCells", { ws: at.ws, id: pid, cells, why: "spell" });
      if (onPaper(at)) { applySheetRes(r); E.saved = `자동 저장됨 ${new Date().toTimeString().slice(0, 5)}`; E.failed = false; }
      seen();
      toast(`존칭·오타 ${cells.length}곳을 고쳐 저장했습니다.`, "ok");
    } catch (e) {
      // 저장이 안 됐으면 창을 닫지 않는다(고른 것이 사라지고 AI 검사를 처음부터 다시 해야 했다). 다른 분이 고친 칸이면 새로 받고 닫는다
      if (!(e instanceof ApiError && e.code === "cell_conflict")) { st.applying = false; st.err = errMsg(e); d.redraw(); return; }
      toast(errMsg(e), "bad");
      await openEditor(app, true);
    }
    doneClose(close);
  };

  const honorN = () => st.fixes.filter((f) => /존칭/.test(f.reason)).length;
  const d = openDialog("존칭·오타 검사", (close, redraw) => {
    const left = st.fixes.filter((f) => !f.choice).length;
    const btns = html`<div class="df"><button class="btn" ?disabled=${st.applying} @click=${() => doneClose(close)}>닫기</button>
      ${st.phase === "list" ? html`<button class="btn pri" ?disabled=${st.applying} @click=${() => { st.fixes.forEach((f) => { f.choice = "fix"; }); void applyAll(close); }}>모두 고치기</button>` : nothing}</div>`;
    if (st.phase === "wait") return html`<div class="db">존칭·오타를 검사 중입니다… (세부 내용·총평·비고 ${targets.length}칸 · 총평은 존칭도 검사)</div>${btns}`;
    if (st.phase === "err") return html`<div class="db"><b>존칭·오타 검사를 하지 못했습니다</b><br>${st.err}</div>${btns}`;
    return html`<div class="db" style="max-width:640px">
      <p>고칠 곳이 <b>${st.fixes.length}곳</b> 있습니다 (존칭 <b>${honorN()}곳</b> · 오타 <b>${st.fixes.length - honorN()}곳</b>). 항목마다 <b>[고치기]</b> 또는 <b>[그대로 두기]</b>를 누르세요. 모두 고르면 바로 반영됩니다.</p>
      ${st.err ? html`<p class="ai-warn" role="alert">고친 것을 저장하지 못했습니다: ${st.err} <button class="btn sm" @click=${() => void applyAll(close)}>다시 저장</button></p>`
        : html`<p class="note">${left ? html`남은 확인 <b>${left}곳</b>` : "반영 중…"}</p>`}
      ${st.fixes.map((f) => html`<div class="an-spit ${f.choice ?? ""}"><div class="loc">${byId.get(f.id)?.label}</div>
        <div class="ctx">${ctx(byId.get(f.id)?.text ?? "", f.wrong, f.right)}</div>
        <div class="loc">${/존칭/.test(f.reason) ? "존칭 · 반말 → 존댓말" : `오타${f.reason ? " · " + f.reason : ""}`}</div>
        <div class="acts">${(["fix", "keep"] as const).map((c) => html`<button class="btn sm ${f.choice === c ? "on" : ""}" ?disabled=${st.applying} @click=${() => {
          f.choice = c; redraw();
          if (st.fixes.every((x) => x.choice)) void applyAll(close);
        }}>${c === "fix" ? "고치기" : "그대로 두기"}</button>`)}</div></div>`)}
    </div>${btns}`;
  }, { leave: savingLeave(() => st.applying), onClose: () => { st.cancelled = true; if (!st.applying) release(); } }); // 반영 중이면 applyAll 끝의 doneClose 가 푼다

  try {
    const r = await api<{ disabled?: boolean; fixes: Fix[] }>("anaSpell", { items: targets.map((t) => ({ id: t.id, text: t.text, honor: !!t.honor })) });
    if (st.cancelled) return;
    const fixes = (r.fixes || []).filter((f) => byId.has(f.id));
    if (r.disabled || !fixes.length) {
      for (const t of targets) spellOk.add(t.text);
      toast(r.disabled ? "AI 키가 설정되지 않아 존칭·오타 검사를 건너뛰었습니다." : "고칠 존칭·오타가 없습니다.", r.disabled ? "" : "ok");
      if (r.disabled) A.ai = false;
      doneClose(d.close); return;
    }
    st.fixes = fixes.map((f) => ({ ...f, reason: f.reason || "" })); st.phase = "list"; d.redraw();
  } catch (e) {
    if (st.cancelled) return;
    st.phase = "err"; st.err = errMsg(e); d.redraw();
  }
}
