// 입시 › 학생 한 명 › 숨기기 · 숨긴 생기부·진단 카드(두 작업공간 같은 것). 관리만. 완전히 삭제 창은 purge.ts
import { html, nothing, type TemplateResult } from "lit-html";
import { ptText } from "../../shared/core/adm_pt";
import { api } from "../../shared/core/api";
import { ask, dtcell, errMsg, nw, toast, ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { purgeRecord } from "./purge";
import { D, type DiagRow, type FileRow, L, loadList, loadStudent, STAGE_KO, TERM_UP } from "./state";
import { josa } from "../../shared/core/josa";
import { isFo } from "./fowords";
import { cameBack, newSeen } from "../../shell/fresh";

// ── 숨기기(원본 삭제 대신, 관리만). 숨긴 것은 '숨긴 생기부·진단' 카드에서 다시 보이게 할 수 있다 ──
const H = { sid: "", open: false, data: null as null | { files: { id: number; stage: string; file_name: string; uploaded_at: string; diagnosed: number; /** 원본을 완전히 삭제함(진단이 있어 줄만 남음) */ purged?: boolean }[];
  diagnoses: { id: number; stage: string; total: number | null; engine: string; created_at: string }[] }, err: "" };

export async function hideFile(app: App, f: FileRow): Promise<void> {
  const more = f.diagnosed ? ` 이 파일로 만든 진단 ${f.diagnosed}건은 진단 기록에 그대로 남습니다.` : "";
  if (!await ask("이 파일 숨기기", `${josa(`[${f.file_name}]`, "을")} 숨길까요? 올린 생기부 목록에서 빠지고, 원본 보기·읽은 글 보기·다시 진단·예상질문 만들기에 쓰이지 않습니다.${more} 삭제하지는 않으며, 아래 '숨긴 생기부·진단'에서 다시 보이게 할 수 있습니다.`, "이 파일 숨기기")) return;
  await setHidden(app, "admRecordHide", { record_file_id: f.id }, true, "생기부 파일");
}
/** all = 지금 보이는 진단(최근 것부터). 작업공간 B 는 점수 기록 표의 줄(foreign_basis.ts) */
type Shown = Pick<DiagRow, "id" | "created_at" | "total">;
export async function hideDiag(app: App, a: Shown, all: Shown[] = D.data?.diagnoses ?? []): Promise<void> {
  const rest = all.filter((x) => x.id !== a.id), fo = isFo(app.ws);
  const now = all[0]?.id === a.id
    ? (rest[0] ? html` 학생 목록의 점수${fo ? "는" : "와 '내신으로 지원'은"} 바로 앞 진단(${nw(ymdhm(rest[0].created_at))}, ${ptText(rest[0].total)})으로 돌아갑니다.` : " 남은 진단이 없어 학생 목록에는 '진단 전'으로 보입니다.") : "";
  // 날짜·시각은 가운데서 꺾이지 않게 nw 로(확인 창 폭에 따라 '날짜 가운데 꺾임' — 화면 기준)
  if (!await ask("이 진단 숨기기", html`${nw(ymdhm(a.created_at))} 진단(${ptText(a.total)})을 숨길까요? ${fo ? "점수 기록" : "진단 기록·진단 결과표"}에서 빠집니다.${now} 올린 생기부 파일은 남습니다. 삭제하지는 않으며, 아래 '숨긴 생기부·진단'에서 다시 보이게 할 수 있습니다.`, "이 진단 숨기기")) return;
  await setHidden(app, "admDiagHide", { diagnosis_id: a.id }, true, "진단");
}
/** what = 알림에 붙는 대상('생기부 파일'·'진단' — 한 화면의 숨기기 셋을 대상으로 가름, 둘러보기 5) */
async function setHidden(app: App, action: string, body: Record<string, unknown>, hidden: boolean, what = ""): Promise<void> {
  try {
    await api(action, { ...body, hidden });
    toast(hidden ? `${what ? `${josa(what, "을")} ` : ""}숨겼습니다.` : "다시 보이게 했습니다.", "ok");
    if (D.diag && body.diagnosis_id === D.diag) D.diag = 0;
    if (L.data) void loadList(app); // 왼쪽·학생 목록의 '지금 진단' 점수·관문·파일 수를 새로
  } catch (e) { toast(errMsg(e), "bad"); }
  await reread(app);
}
/** 이 학생 화면을 새로 받는다(숨긴 것 카드가 열려 있으면 그것도) */
export async function reread(app: App): Promise<void> {
  if (D.id) await loadStudent(app, D.id);
  if (H.open) await loadHidden(app);
  app.redraw();
}
// 늦게 온 앞 요청(다른 학생으로 옮긴 뒤의 앞 학생 목록·다시 부르기 전 것)은 버린다 — 학생과 요청 번호를 대조(항목 117 누름 점검 같은 꼴 3)
let hSeq = 0;
async function loadHidden(app: App): Promise<void> {
  const my = ++hSeq, sid = H.sid;
  try {
    const d = await api<NonNullable<typeof H.data>>("admHiddenList", { student_id: sid });
    if (my !== hSeq || H.sid !== sid) return;
    H.data = d; H.err = "";
  } catch (e) { if (my !== hSeq || H.sid !== sid) return; if (!H.data) H.err = errMsg(e); }
  app.redraw();
}
const SEEN = newSeen();
/** 관리에게만, 숨긴 것이 있거나 펼쳐 둔 동안 */
export function hiddenCard(app: App, sid: string, n: number): TemplateResult | typeof nothing {
  if (!can(app, "admission", "admin") || !(n || (H.open && H.sid === sid))) return nothing;
  if (H.sid !== sid) Object.assign(H, { sid, open: false, data: null, err: "" });
  if (cameBack(SEEN) && H.open && H.data) void loadHidden(app); // 펼친 채 다른 화면에 다녀옴: 보이던 표는 둔 채 새로
  const toggle = () => { H.open = !H.open; if (H.open) void loadHidden(app); else app.redraw(); };
  return html`<div class="card" style="margin-bottom:12px" aria-label="숨긴 생기부·진단"><div class="ch"><h3>숨긴 생기부·진단</h3><div class="sp"></div>
      <button class="btn sm" aria-expanded=${H.open} @click=${toggle}>${H.open ? "접기" : `숨긴 것 보기 (${n})`}</button></div>
    ${!H.open ? nothing : H.err ? html`<div class="cb">${failHere(H.err, () => void loadHidden(app))}</div>` : !H.data ? html`<div class="loading">불러오는 중…</div>` : html`<div class="tbox"><table class="t">
      <thead><tr><th>종류</th><th>날짜</th><th>반영 학기</th><th>내용</th><th>다시 보이기</th><th>완전히 삭제</th></tr></thead><tbody>
      ${H.data.files.map((f) => html`<tr><td>생기부</td><td>${dtcell(f.uploaded_at)}</td><td><span class="chip">${STAGE_KO[f.stage as keyof typeof STAGE_KO] ?? f.stage}</span></td><td>${f.file_name}${f.purged ? html` <span class="note">원본 삭제됨</span>` : nothing}</td>
        ${f.purged ? html`<td><span class="note">-</span></td><td><span class="note">-</span></td>` : html`<td><button class="btn sm" aria-label=${`${f.file_name} 다시 보이기`} @click=${() => setHidden(app, "admRecordHide", { record_file_id: f.id }, false)}>다시 보이기</button></td>
        <td><button class="btn sm bad" aria-label=${`${f.file_name} 완전히 삭제`} @click=${() => purgeRecord(f, () => reread(app))}>완전히 삭제</button></td>`}</tr>`)}
      ${H.data.diagnoses.map((a) => html`<tr><td>${a.engine === "sci" ? "옮겨 온 채점 결과" : "진단"}</td><td>${dtcell(a.created_at)}</td><td><span class="chip">${TERM_UP[a.stage as keyof typeof TERM_UP] ?? a.stage}</span></td><td>${a.total == null ? nothing : `${a.total}점`}</td>
        <td><button class="btn sm" aria-label=${`${ymdhm(a.created_at)} 진단 다시 보이기`} @click=${() => setHidden(app, "admDiagHide", { diagnosis_id: a.id }, false)}>다시 보이기</button></td><td><span class="note">-</span></td></tr>`)}
      ${H.data.files.length + H.data.diagnoses.length ? nothing : html`<tr><td colspan="6" class="empty">숨긴 것이 없습니다.</td></tr>`}
    </tbody></table></div>`}</div>`;
}

