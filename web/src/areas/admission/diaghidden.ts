// 입시 › 생기부 설정 › 숨긴 학생(항목 116 전수 대조 71·25·92 — 옛 생기부분석 설정의 숨긴 학생 표와 [복구], 문서 52 202줄).
//   생기부 목록에서만 숨긴 등록 줄(0030 admission.profiles.diag_hidden_at — 서버 diaghide.ts)을 보이고 [다시 보이기]로 되돌린다.
//   숨긴 줄은 생기부 목록·일괄 올리기·일괄 진단 대상·홈 '진단 전'에서만 빠진다. 자소서·면접·지원·합격 목록과 학생 링크는 그대로다.
//   요청 번호(seq): 작업공간을 바꾸거나 다시 부르면 늦게 온 앞 응답은 버린다. 다시 보이기가 409(그새 다른 선생님이 입시 칸을 고침)면 표를 다시 읽고 알린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { ask, dtcell, errMsg, toast } from "../../shared/ui/ui";
import { type App, can, centersOf } from "../../shell/app";
import { D, L, label, type Reg } from "./state";

interface HRow { track_id: number; student_id: string; name: string; name_no: number; center_id: number | null; school_year: number; track_status: string; student_status: string; ver: number; hidden_at: string }
const H = { ws: "", rows: null as HRow[] | null, err: "", busy: 0, seq: 0, loading: false };
/** 생기부 설정을 새로 열 때마다 다시 읽게(다른 화면에서 숨긴 학생이 바로 보이게) — settings.ts 가 갈래를 바꿀 때 부름 */
export function hiddenReset(): void { Object.assign(H, { rows: null, err: "", busy: 0, loading: false }); H.seq++; }

async function load(app: App): Promise<void> {
  const my = ++H.seq;
  H.loading = true;
  try {
    const r = await api<{ rows: HRow[] }>("admRecordListHidden");
    if (my !== H.seq) return;
    H.rows = r.rows; H.err = "";
  } catch (e) { if (my !== H.seq) return; H.err = errMsg(e); }
  H.loading = false;
  app.redraw();
}

async function show(app: App, r: HRow): Promise<void> {
  H.busy = r.track_id; app.redraw();
  try {
    await api("admRecordListHide", { track_id: r.track_id, hidden: false, ver: r.ver });
    L.data = null; // 입시 목록(받아 둔 것)을 다음에 열 때 새로 읽게 — 다시 보인 학생이 생기부 목록에 바로 나오도록
    toast(`${label(r)} 학생을 생기부 목록에 다시 보이게 했습니다.`, "ok");
  } catch (e) {
    toast((e as ApiError).status === 409 ? "그사이 다른 선생님이 이 학생의 입시 정보를 고쳤습니다. 표를 다시 불러왔으니 확인한 뒤 다시 누르세요." : errMsg(e), "bad");
  }
  H.busy = 0;
  await load(app);
}

/** 생기부 설정 카드(관리 화면 — 설정 화면 자체가 관리 권한) */
export function hiddenStudentsCard(app: App): TemplateResult {
  if (H.ws !== app.ws) { hiddenReset(); H.ws = app.ws; }
  if (!H.rows && !H.err && !H.loading) void load(app);
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
  const st = (r: HRow) => (r.student_status !== "active" ? html` <span class="chip">보관</span>` : r.track_status !== "active" ? html` <span class="chip">끝냄</span>` : nothing);
  return html`<div class="card" style="margin-top:14px" aria-label="숨긴 학생"><div class="cb">
    <h2 style="font-size:14px;margin:0 0 6px">숨긴 학생</h2>
    <p class="note" style="margin:0 0 10px">생기부 목록에서만 숨긴 학생입니다. 자소서·면접·지원·합격 목록과 학생 링크는 그대로입니다. [다시 보이기]를 누르면 생기부 목록에 다시 나옵니다.</p>
    ${H.err ? html`<div class="callout al-in" role="alert">${H.err} <button class="btn sm" @click=${() => void load(app)}>다시 시도</button></div>`
      : !H.rows ? html`<div class="loading">불러오는 중…</div>`
      : html`<div class="tbox"><table class="t" aria-label="숨긴 학생 목록">
        <thead><tr><th>센터</th><th>학생</th><th>입시 학년도</th><th>숨긴 때</th><th></th></tr></thead><tbody>
        ${H.rows.map((r) => html`<tr><td>${cn(r.center_id)}</td><td><b>${label(r)}</b>${st(r)}</td><td>${r.school_year}</td><td>${dtcell(r.hidden_at)}</td>
          <td style="text-align:right"><button class="btn sm" ?disabled=${!!H.busy} aria-label=${`${label(r)} 다시 보이기`} @click=${() => void show(app, r)}>${H.busy === r.track_id ? "바꾸는 중…" : "다시 보이기"}</button></td></tr>`)}
        ${H.rows.length ? nothing : html`<tr><td colspan="5" class="empty">숨긴 학생이 없습니다.</td></tr>`}
      </tbody></table></div>`}
  </div></div>`;
}

/** 학생 화면 [생기부] 탭 머리의 보조 단추(옛 생기부분석 '이 학생 목록에서 숨기기', 항목 116 71번): 생기부 목록에서만 숨기기 ↔ 다시 보이기.
 *  작업공간 A · 입력 이상 · 진행 중인 등록 줄만(끝낸 줄은 서버가 409 done). 숨기기만 묻는다(다시 보이기는 바로). */
const HB = { busy: false };
export function hideBtn(app: App, sid: string): TemplateResult | undefined {
  if (app.ws !== "weiz" || !can(app, "admission", "editor") || D.id !== sid) return undefined;
  const reg = D.data?.regs.find((r) => r.status === "active");
  if (!reg) return undefined;
  return html`<button class="btn" ?disabled=${HB.busy} @click=${() => void toggle(app, sid, reg)}>${reg.diag_hidden ? "생기부 목록에 다시 보이기" : "생기부 목록에서 숨기기"}</button>`;
}
async function toggle(app: App, sid: string, reg: Reg): Promise<void> {
  const hide = !reg.diag_hidden, who = D.data?.student ? label(D.data.student) : "이 학생";
  if (hide && !await ask("생기부 목록에서 숨기기", `${who} 학생을 생기부 목록·일괄 올리기·일괄 진단·홈 '진단 전'에서만 뺍니다. 자소서·면접·지원·합격과 학생 링크, 진단 기록은 그대로입니다. 생기부 설정 › 숨긴 학생에서 다시 보이게 할 수 있습니다.`, "숨기기")) return;
  HB.busy = true; app.redraw();
  try {
    const r = await api<{ ver: number; hidden: boolean }>("admRecordListHide", { track_id: reg.id, hidden: hide, ver: reg.ver ?? 0 });
    if (D.id === sid) Object.assign(reg, { ver: r.ver, diag_hidden: r.hidden });
    L.data = null; hiddenReset(); // 생기부 목록·숨긴 학생 표를 다음에 열 때 새로 읽게
    toast(hide ? `${who} 학생을 생기부 목록에서 숨겼습니다.` : `${who} 학생을 생기부 목록에 다시 보이게 했습니다.`, "ok");
  } catch (e) {
    toast((e as ApiError).status === 409 ? "그사이 다른 선생님이 이 학생의 입시 정보를 고쳤거나 입시가 끝났습니다. 화면을 새로 고친 뒤 다시 누르세요." : errMsg(e), "bad");
  }
  HB.busy = false; app.redraw();
}
