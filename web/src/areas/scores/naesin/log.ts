// 내신 › 변경 기록(원본 V-14, 화면 L2828~L2842): 그 시험의 최근 300건 — 시각·입력자(계정)·동작·학생·칸·이전→이후 + 되돌리기/되살리기(B-66).
// 보기 = 열람, 되돌리기 = 입력(Q-03). 되돌리기는 그 줄(칸)의 가장 최근 기록부터만(서버가 막음, C-13).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../../shared/core/api";
import { ask, dtcell, errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { examId, loadSheet } from "./state";
import { FIELD_KO, type Field } from "./save";

interface Log {
  id: number; at: string; email: string; by_name: string; legacy_by: string; action: string; field: string; before: unknown; after: unknown;
  attempt_id: number | null; school_name: string; grade_at: string; name: string; name_no: number; deleted: boolean;
}
const ACT: Record<string, string> = { add: "추가", edit: "수정", paste: "붙여넣기", delete: "삭제", restore: "복구", undo: "되돌리기" };
const L = { exam: 0, rows: null as Log[] | null, err: "" };
const val = (v: unknown): string => (v == null ? "" : typeof v === "object" ? ("name" in (v as object) ? String((v as { name: unknown }).name) : "") : String(v));

async function load(app: App): Promise<void> {
  const id = examId();
  L.exam = id; L.rows = null; L.err = "";
  try { const r = await api<{ rows: Log[] }>("naesinLog", { id }); if (L.exam === id) L.rows = r.rows; } catch (e) { L.err = errMsg(e); L.rows = []; }
  app.redraw();
}

export function logMain(app: App): TemplateResult {
  const id = examId();
  if (!id) return html`<div class="content"><div class="card"><div class="empty">이 시험에 입력된 성적이 없어 기록도 없습니다.</div></div></div>`;
  if (L.exam !== id) { void load(app); return html`<div class="loading">불러오는 중…</div>`; }
  if (!L.rows) return html`<div class="loading">불러오는 중…</div>`;
  const ed = can(app, "scores_naesin", "editor");
  const undo = async (l: Log) => {
    const what = l.action === "delete" || (l.field === "" && (l.after as { deleted?: boolean } | null)?.deleted) ? "되살리기" : "되돌리기";
    if (!(await ask(what, `${l.school_name} ${l.grade_at} ${l.name}${l.name_no || ""} — 이 변경을 ${what === "되살리기" ? "되살릴" : "되돌릴"}까요?`, what))) return;
    try { await api("naesinUndo", { id, log_id: l.id }); toast(`${what === "되살리기" ? "되살렸" : "되돌렸"}습니다.`, "ok"); await loadSheet(app, true); await load(app); }
    catch (e) { toast(errMsg(e), "bad"); }
  };
  return html`<div class="content">
    ${L.err ? html`<div class="card"><div class="empty">${L.err}</div></div>` : nothing}
    <div class="gridwrap tbox"><table class="g" aria-label="변경 기록" style="width:100%">
      <thead><tr><th>시각</th><th>입력자</th><th>동작</th><th>학생</th><th>칸</th><th>이전 → 이후</th><th></th></tr></thead>
      <tbody>${L.rows.length ? L.rows.map((l) => {
        const deleted = l.action === "delete" || (l.field === "" && (l.after as { deleted?: boolean } | null)?.deleted);
        return html`<tr>
        <td class="c">${dtcell(l.at)}</td><td>${l.legacy_by || l.by_name || l.email.split("@")[0]}</td><td class="c">${ACT[l.action] ?? l.action}</td>
        <td>${l.school_name} ${l.grade_at} ${l.name}${l.name_no || ""}${l.deleted ? html` <small class="note">(삭제됨)</small>` : nothing}</td>
        <td class="c">${FIELD_KO[l.field as Field] ?? ""}</td>
        <td>${l.field ? `${val(l.before) || "빈칸"} → ${val(l.after) || "빈칸"}` : ""}</td>
        <td class="c">${ed && l.attempt_id && ACT[l.action] ? html`<button class="btn sm" @click=${() => undo(l)}>${deleted ? "되살리기" : "되돌리기"}</button>` : nothing}</td></tr>`;
      }) : html`<tr><td colspan="7" class="note" style="padding:24px;text-align:center">기록이 없습니다</td></tr>`}</tbody></table></div>
    <p class="note" style="margin-top:8px">최근 300건. 되돌리기는 그 학생 줄(칸)의 가장 최근 기록부터 됩니다. 되돌린 것도 기록에 남고 다시 되돌릴 수 있습니다.</p>
  </div>`;
}
