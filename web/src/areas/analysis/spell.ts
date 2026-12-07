// 저장 전 존칭·오타 분석 창(원본 spellThenSave·spApply L1272~L1322, V-19·B-26).
// 대상 = 보이는 칸의 문항 내용·비고 + 총평(존칭도) + 비고(메모) 중 한글이 있고 이번에 이미 점검한 글이 아닌 것(spellTargets, 원본과 대조).
// 서버(anaSpell)가 키·모델이 없다고 하면(disabled) 분석 없이 저장한다. 분석이 실패해도 [분석 없이 저장]은 늘 된다.
// 저장할 때마다 먼저 분석 함수에 빈 목록을 보내 키·모델이 있는지 묻는다(서버는 빈 목록이면 바깥 AI 를 부르지 않고 한도·기록에도 넣지 않음).
// 실제 분석과 같은 함수·같은 판정(앞뒤 빈칸 지우고 봄)이라, 화면을 열어 둔 채 키를 새로 넣거나 지워도 새로고침 없이 맞게 간다(검수 낮음 2·3).
// 키가 없으면 분석 창을 띄우지 않고 바로 저장하고, 저장 알림에 '건너뜀'을 적는다(품질 5-D E1: 큰 시험에서 '분석을 하지 못했습니다 · 잠시 뒤 다시'가
// 매번 떠 실패처럼 보이던 것). 묻기에 실패하면 전처럼 글을 보내 묻는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { applyFix, fieldsOf, spellCtx, spellTargets, type SpellTarget } from "../../shared/core/paper_calc";
import { errMsg, openDialog, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { E } from "./editor";
import { A } from "./state";

interface Fix { id: string; wrong: string; right: string; reason: string; choice?: "fix" | "keep" }
const spellOk = new Set<string>(); // 이미 점검을 마친 글(다시 묻지 않음)

const get = (id: string): string => (id === "comment" ? E.comment : id === "memo" ? E.memo : String(E.rows[Number(id.slice(1, id.indexOf(".")))]?.[id.slice(id.indexOf(".") + 1) as "content" | "note"] ?? ""));
function set(id: string, v: string): void {
  if (id === "comment") E.comment = v;
  else if (id === "memo") E.memo = v;
  else { const r = E.rows[Number(id.slice(1, id.indexOf(".")))]; if (r) r[id.slice(id.indexOf(".") + 1) as "content" | "note"] = v; }
}
const ctx = (text: string, wrong: string, right: string): TemplateResult => {
  const c = spellCtx(text, wrong);
  if (!c.found) return html`${wrong}`;
  return html`${c.more0 ? "…" : ""}${c.pre}<del>${wrong}</del> → <ins>${right}</ins>${c.post}${c.more1 ? "…" : ""}`;
};

export async function spellThenSave(app: App, save: (fixed: number, skipped?: boolean) => Promise<void>): Promise<void> {
  const targets: SpellTarget[] = spellTargets(E.rows, fieldsOf(E.layout, E.level), E.comment, E.memo, spellOk);
  if (!targets.length) return save(0);
  try {
    const p = await api<{ disabled?: boolean }>("anaSpell", { items: [] });
    A.ai = !p.disabled; // 설정 화면의 '키 설정됨' 표시도 같이 맞춤
    if (p.disabled) return save(0, true);
  } catch { /* 확인 못 하면 아래에서 글을 보내 다시 묻는다 */ }
  const st = { phase: "wait" as "wait" | "err" | "list", err: "", fixes: [] as Fix[], cancelled: false, done: false };
  const byId = new Map(targets.map((t) => [t.id, t]));
  const finish = (close: () => void, fixed: number | null, skipped = false) => {
    if (st.done) return; st.done = true; st.cancelled = true; close();
    if (fixed !== null) void save(fixed, skipped);
  };
  const apply = (close: () => void) => {
    let n = 0;
    for (const f of st.fixes) if (f.choice === "fix") { const v = applyFix(get(f.id), f.wrong, f.right); if (v !== null) { set(f.id, v); n++; } }
    for (const t of targets) spellOk.add(get(t.id));
    if (n) { E.dirty = true; app.redraw(); }
    finish(close, n);
  };
  const honorN = () => st.fixes.filter((f) => /존칭/.test(f.reason)).length;
  const d = openDialog("존칭 및 오타 분석", (close, redraw) => {
    const left = st.fixes.filter((f) => !f.choice).length;
    const btns = html`<div class="df"><button class="btn" @click=${() => finish(close, null)}>취소</button>
      <button class="btn ${st.phase === "err" ? "pri" : ""}" @click=${() => finish(close, 0)}>분석 없이 저장</button>
      ${st.phase === "list" ? html`<button class="btn pri" @click=${() => { st.fixes.forEach((f) => { f.choice = "fix"; }); apply(close); }}>모두 정정하고 저장</button>` : nothing}</div>`;
    if (st.phase === "wait") return html`<div class="db">존칭 및 오타를 분석 중입니다… (문항 내용·총평·비고 ${targets.length}칸 · 총평은 존칭도 분석)</div>${btns}`;
    if (st.phase === "err") return html`<div class="db"><b>존칭 및 오타 분석을 하지 못했습니다</b><br>${st.err}<br>분석 없이 저장하거나, 잠시 뒤 다시 저장을 눌러 주세요.</div>${btns}`;
    return html`<div class="db" style="max-width:640px">
      <p>고칠 곳이 <b>${st.fixes.length}곳</b> 있습니다 (존칭 <b>${honorN()}곳</b> · 오타 <b>${st.fixes.length - honorN()}곳</b>). 항목마다 <b>[정정]</b> 또는 <b>[그대로 두기]</b>를 누르세요. 모두 확인하면 바로 저장됩니다.</p>
      <p class="note">${left ? html`남은 확인 <b>${left}곳</b> · 모두 확인하면 바로 저장됩니다.` : "모든 항목을 확인했습니다. 저장합니다…"}</p>
      ${st.fixes.map((f) => html`<div class="an-spit ${f.choice ?? ""}"><div class="loc">${byId.get(f.id)?.label}</div>
        <div class="ctx">${ctx(byId.get(f.id)?.text ?? "", f.wrong, f.right)}</div>
        <div class="loc">${/존칭/.test(f.reason) ? "존칭 · 반말 → 존댓말" : `오타${f.reason ? " · " + f.reason : ""}`}</div>
        <div class="acts">${(["fix", "keep"] as const).map((c) => html`<button class="btn sm ${f.choice === c ? "on" : ""}" @click=${() => {
          f.choice = c; redraw();
          if (st.fixes.every((x) => x.choice)) apply(close);
        }}>${c === "fix" ? "정정" : "그대로 두기"}</button>`)}</div></div>`)}
    </div>${btns}`;
  });
  try {
    const r = await api<{ disabled?: boolean; fixes: Fix[] }>("anaSpell", { items: targets.map((t) => ({ id: t.id, text: t.text, honor: !!t.honor })) });
    if (st.cancelled) return;
    const fixes = (r.fixes || []).filter((f) => byId.has(f.id));
    if (r.disabled || !fixes.length) {
      for (const t of targets) spellOk.add(t.text);
      if (!r.disabled) toast("고칠 존칭·오타가 없습니다.");
      else A.ai = false; // 연 뒤에 키가 지워진 경우: 다음 저장부터는 창 없이
      finish(d.close, 0, !!r.disabled); return;
    }
    st.fixes = fixes.map((f) => ({ ...f, reason: f.reason || "" })); st.phase = "list"; d.redraw();
  } catch (e) {
    if (st.cancelled) return;
    st.phase = "err"; st.err = errMsg(e); d.redraw();
  }
}
