// 입시 › 생기부 › 올리기·진단 기록(항목 169, 왼쪽 목록 '여러 명 한꺼번에' 한 줄 · 보기 전용 · 입력 이상, 작업공간 A). 짜임 docs/화면짜임/생기부_합격사례.md 3-1절.
//   옛 생기부 사이트의 '업로드 로그'·'추출 로그'는 화면 상자에만 있어 새로 고치면 사라졌다. 여기서는 이미 저장된 줄(올린 생기부 파일 · AI 작업 줄)을 읽어
//   지난 올리기·글자로 바꾸기·진단·조언·합격 사례 뽑기를 다시 본다(서버 admRecLog — 새 표 없음). 기간·실패만·학생 이름으로 거른다.
//   진단 이력·진행 표시는 이미 학생 화면에 있어 옮기지 않는다. 센터 제한이면 맡은 센터 학생 줄만(서버가 거름).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { dtcell, errMsg } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { deniedMain } from "../../shell/denied";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { label } from "./state";

interface LRow { at: string; what: string; label: string; status: string; error: string; student_id: string | null; name: string | null; name_no: number | null; file_name: string; by_name: string }
const DAYS = [7, 30, 90, 365];
const G = { ws: "", rows: null as LRow[] | null, more: false, err: "", loading: false, seq: 0, days: 30, failed: false, q: "" };

async function load(app: App): Promise<void> {
  const my = ++G.seq;
  G.loading = true;
  try {
    const r = await api<{ rows: LRow[]; more: boolean }>("admRecLog", { days: G.days, failed: G.failed });
    if (my !== G.seq) return;
    G.rows = r.rows; G.more = r.more; G.err = "";
  } catch (e) { if (my === G.seq) G.err = errMsg(e); }
  G.loading = false;
  app.redraw();
}
const again = (app: App) => { G.rows = null; void load(app); };
function result(r: LRow): TemplateResult {
  if (r.status === "failed") return html`<span style="color:var(--bad)">실패</span>${r.error ? html` <span class="note">— ${r.error}</span>` : nothing}`;
  if (r.status === "done") return html`완료`;
  return html`<span class="note">진행 중</span>`;
}

export function recLogMain(app: App): TemplateResult {
  if (!can(app, "admission", "editor")) return deniedMain({ kind: "perm", msg: "‘올리기·진단 기록’은 입시 입력 권한이 있는 분만 볼 수 있습니다.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  if (G.ws !== app.ws) { Object.assign(G, { ws: app.ws, rows: null, err: "", loading: false }); G.seq++; }
  if (!G.rows && !G.err && !G.loading) void load(app);
  const q = G.q.trim();
  const rows = (G.rows ?? []).filter((r) => !q || (r.name ?? "").includes(q));
  const cond = html`<div class="cond" role="group" aria-label="기록 거르기" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
    <label class="note" style="display:flex;gap:6px;align-items:center"><span class="nw">기간</span><select class="sel" style="width:auto" aria-label="기간" @change=${(e: Event) => { G.days = Number((e.target as HTMLSelectElement).value); again(app); }}>
      ${DAYS.map((d) => html`<option value=${d} ?selected=${G.days === d}>${d === 365 ? "1년" : `${d}일`}</option>`)}</select></label>
    <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${live(G.failed)} @change=${(e: Event) => { G.failed = (e.target as HTMLInputElement).checked; again(app); }}> 실패만</label>
    <input class="sel" type="search" aria-label="학생 이름 찾기" placeholder="학생 이름" .value=${live(G.q)} @input=${(e: Event) => { G.q = (e.target as HTMLInputElement).value; app.redraw(); }}>
  </div>`;
  const body = G.err ? failHere(G.err, () => { G.err = ""; void load(app); }) : !G.rows ? html`<div class="loading" role="status">불러오는 중…</div>` : html`
    <p class="note" style="margin:0 0 10px">올린 생기부와 AI 작업(글자로 바꾸기·진단·조언·합격 사례 뽑기)의 기록입니다. 학생별 진단 이력은 학생 화면에 있습니다. 최근 것부터 300줄까지 보입니다.</p>
    <div class="card"><div class="cb"><div class="tbox"><table class="t" style="width:100%" aria-label="올리기·진단 기록"><thead><tr><th>때</th><th>학생</th><th>무엇</th><th>결과</th><th>누가</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td>${dtcell(r.at)}</td>
        <td>${r.student_id && r.name ? html`<a href=${admHref(app.ws, r.student_id)}>${label({ name: r.name, name_no: r.name_no ?? 0 })}</a>` : html`<span class="note">—</span>`}</td>
        <td>${r.label}${r.file_name ? html` <span class="note">${r.file_name}</span>` : nothing}</td><td>${result(r)}</td><td>${r.by_name || html`<span class="note">—</span>`}</td></tr>`)}
      ${rows.length ? nothing : html`<tr><td colspan="5" class="empty">${G.failed ? "이 기간에 실패한 기록이 없습니다." : "이 기간의 기록이 없습니다."}</td></tr>`}
    </tbody></table></div>${G.more ? html`<p class="note" style="margin:8px 0 0">300줄이 넘어 앞의 것만 보입니다. 기간을 줄이거나 '실패만'으로 거르세요.</p>` : nothing}</div></div>`;
  return html`${head({ title: "올리기·진단 기록", cond })}<div class="content">${body}</div>`;
}
