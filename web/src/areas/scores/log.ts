// 모의고사 › 칸 기록(입력 권한, Q-06): 누가·언제·어느 칸을 이전 → 이후로 바꿨는지(최근 200개). 관리 권한은 칸 하나를 '이전' 값으로 되돌린다.
// 되돌리기는 그 칸이 기록 뒤에 또 바뀌지 않았을 때만 되고, 되돌린 것도 기록에 남는다(다시 되돌릴 수 있음).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { ask, dtcell, errMsg, personName, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { loadSheet, M, type Sheet } from "./state";

interface Row { id: number; field: string; before: number | string | null; after: number | string | null; at: string; email: string; by_name?: string; who: string; no: string; subject: string }
const L = { id: 0, rows: null as Row[] | null, err: "" };
const FIELD: Record<string, string> = { score: "입력", paste: "붙여넣기", revert: "되돌리기", grade: "학년", taker_delete: "응시자 빼기" };
const v = (x: unknown) => (x == null || x === "" ? "빈칸" : String(x));

async function load(app: App, id: number): Promise<void> {
  L.id = id; L.rows = null; L.err = "";
  try { L.rows = (await api<{ rows: Row[] }>("mockLog", { id })).rows; } catch (e) { L.err = errMsg(e); L.rows = []; }
  app.redraw();
}

export function logMain(app: App, s: Sheet): TemplateResult {
  if (L.id !== s.exam.id) void load(app, s.exam.id);
  const adm = can(app, "scores_mock", "admin");
  return html`<div class="content">
    <div class="pickbar"><span class="note">최근 200개. ${adm ? "되돌리기는 그 칸이 그 뒤에 또 바뀌지 않았을 때만 됩니다." : "되돌리기는 관리 권한만 할 수 있습니다."}</span><div class="sp"></div>
      <button class="btn sm" @click=${() => load(app, s.exam.id)}>새로 고침</button></div>
    ${L.err ? html`<div class="card"><div class="empty">${L.err}</div></div>` : !L.rows ? html`<div class="loading">불러오는 중…</div>` : html`<div class="card tbox">
      <table class="t"><thead><tr><th>언제</th><th>누가</th><th>학생</th><th>칸</th><th>무엇</th><th>이전 → 이후</th>${adm ? html`<th></th>` : nothing}</tr></thead><tbody>
      ${L.rows.length ? L.rows.map((r) => html`<tr><td>${dtcell(r.at)}</td><td>${personName(r.email, r.by_name, app.me.user)}</td><td>${r.who}</td><td>${r.subject} ${r.no}${r.no ? "번" : ""}</td>
        <td>${FIELD[r.field] ?? r.field}</td><td class="num">${v(r.before)} → ${v(r.after)}</td>
        ${adm ? html`<td>${["score", "paste", "revert"].includes(r.field) ? html`<button class="btn sm" @click=${async () => {
          if (!(await ask("칸 되돌리기", `${r.who} ${r.subject} ${r.no}번을 ${v(r.after)} → ${v(r.before)}(으)로 되돌릴까요?`, "되돌리기"))) return;
          try { await api("mockRevert", { id: s.exam.id, log_id: r.id }); toast("되돌렸습니다.", "ok"); await loadSheet(app, M.id, true); await load(app, s.exam.id); } catch (e) { toast(errMsg(e), "bad"); }
        }}>되돌리기</button>` : nothing}</td>` : nothing}</tr>`) : html`<tr><td colspan="7" class="empty">아직 기록이 없습니다.</td></tr>`}
      </tbody></table></div>`}
  </div>`;
}
