// 입시 › 생기부 설정 › 숨긴 학생(항목 116 전수 대조 71·25·92 — 옛 생기부분석 설정의 숨긴 학생 표와 [복구], 문서 52 202줄).
//   생기부 목록에서만 숨긴 등록 줄(0030 admission.profiles.diag_hidden_at — 서버 diaghide.ts)을 보이고 [다시 보이기]로 되돌린다.
//   숨긴 줄은 생기부 목록·일괄 올리기·일괄 진단 대상·홈 '진단할 학생'에서만 빠진다. 자소서·면접·지원·합격 목록과 학생 링크는 그대로다.
//   요청 번호(seq): 작업공간을 바꾸거나 다시 부르면 늦게 온 앞 응답은 버린다. 다시 보이기가 409(그새 다른 선생님이 입시 칸을 고침)면 표를 다시 읽고 알린다.
//   숨기기·다시 보이기는 학생 단위(PR #195 검수 1): 두 학년도에 관리 중인 학생은 그 줄 모두를 한 번에(서버가 한 트랜잭션, 하나라도 409 면 모두 되돌림).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { ask, dtcell, errMsg, toast } from "../../shared/ui/ui";
import { soleCenter } from "../../shared/ui/table";
import { failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { type App, can, centersOf } from "../../shell/app";
import { D, L, label, type Reg, regSaved, sch, shownIn } from "./state";
import { stuDrop } from "../../shell/stuslot";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";

interface HRow { track_id: number; student_id: string; name: string; name_no: number; same_tag?: string; center_id: number | null; school_name: string; school_year: number; track_status: string; student_status: string; ver: number; hidden_at: string }
const H = { ws: "", rows: null as HRow[] | null, err: "", busy: 0, seq: 0, loading: false };
/** 생기부 설정을 새로 열 때마다 다시 읽게(다른 화면에서 숨긴 학생이 바로 보이게) — settings.ts 가 갈래를 바꿀 때 부름 */
export function hiddenReset(): void { Object.assign(H, { rows: null, err: "", busy: 0, loading: false }); H.seq++; }

async function load(app: App): Promise<void> {
  if (H.ws !== app.ws) { hiddenReset(); return; } // 저장 답을 기다리는 사이 작업공간을 옮김: 돌아올 때 새로 받는다(틀299)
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
    // 그 학생의 숨긴 줄 모두(학년도가 둘이면 둘 다 — 하나만 보이면 다른 줄이 여전히 숨어 있어 학생이 목록에 반쯤만 돌아옴)
    const mine = (H.rows ?? []).filter((x) => x.student_id === r.student_id);
    await api("admRecordListHide", { hidden: false, tracks: mine.map((x) => ({ track_id: x.track_id, ver: x.ver })) });
    L.data = null; // 입시 목록(받아 둔 것)을 다음에 열 때 새로 읽게 — 다시 보인 학생이 생기부 목록에 바로 나오도록
    toast(`${label(r)} 학생을 생기부 목록에 다시 보이게 했습니다.`, "ok");
  } catch (e) {
    toast((e as ApiError).status === 409 ? saidAs("그사이 다른 분이 이 학생의 입시 정보를 고쳤습니다. 표를 다시 불러왔으니 확인한 뒤 다시 누르세요.", { why: errMsg(e) }) : errMsg(e), "bad");
  }
  H.busy = 0;
  await load(app);
}

const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 표는 둔 채 뒤에서 새로(그사이 숨기거나 다시 보인 학생) */
async function again(app: App): Promise<void> {
  const seq = H.seq, ws = H.ws;
  const r = await behind(() => api<{ rows: HRow[] }>("admRecordListHidden", { ws }), () => H.seq === seq && H.ws === ws);
  if (r) { H.rows = r.rows; app.redraw(); }
}
/** 생기부 설정 카드(관리 화면 — 설정 화면 자체가 관리 권한) */
export function hiddenStudentsCard(app: App): TemplateResult {
  if (H.ws !== app.ws) { hiddenReset(); H.ws = app.ws; }
  const back = cameBack(SEEN);
  if (back && !H.rows) H.err = "";
  if (!H.rows && !H.err && !H.loading) void load(app);
  else if (back && H.rows && !H.loading && !H.busy) void again(app);
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
  const st = (r: HRow) => (r.student_status !== "active" ? html` <span class="chip">명단에서 뺌</span>` : r.track_status !== "active" ? html` <span class="chip">끝냄</span>` : nothing);
  return html`<div class="card" style="margin-top:14px" aria-label="숨긴 학생"><div class="ch"><h3>숨긴 학생</h3></div><div class="cb">
    <p class="note" style="margin:0 0 10px">생기부 목록에서만 숨긴 학생입니다(자소서·면접·지원·합격 목록과 학생 링크는 그대로).</p>
    ${H.err ? failHere(H.err, () => { H.err = ""; void load(app); })
      : !H.rows ? html`<div class="loading">불러오는 중…</div>`
      // 없으면 빈 머리 줄 표 대신 한 줄(총괄 msg_a4987f725cdb (마))
      : !H.rows.length ? html`<p class="note" role="status" style="margin:0">숨긴 학생이 없습니다.</p>`
      : html`<div class="tbox"><table class="t" aria-label="숨긴 학생 목록">
        <thead><tr><th>학생</th>${soleCenter() ? nothing : html`<th>센터</th>`}<th>학교</th><th>입시 학년도</th><th>숨긴 때</th><th>다시 보이기</th></tr></thead><tbody>
        ${H.rows.map((r) => html`<tr><td class="l"><b>${shownIn(r, { school: r.school_name, center: soleCenter() ? undefined : cn(r.center_id) })}</b>${st(r)}</td>${soleCenter() ? nothing : html`<td>${cn(r.center_id)}</td>`}<td>${sch(r.school_name)}</td><td>${r.school_year}</td><td>${dtcell(r.hidden_at)}</td>
          <td><button class="btn sm" ?disabled=${!!H.busy} aria-label=${`${label(r)} 다시 보이기`} @click=${() => void show(app, r)}>${H.busy === r.track_id ? "바꾸는 중…" : "다시 보이기"}</button></td></tr>`)}
      </tbody></table></div>`}
  </div></div>`;
}

/** 학생 화면 [생기부] 탭 머리의 보조 단추(옛 생기부분석 '이 학생 목록에서 숨기기', 항목 116 71번): 생기부 목록에서만 숨기기 ↔ 다시 보이기.
 *  두 작업공간(B 도 생기부 목록·홈 '진단 전'이 숨긴 줄을 뺀다 — PR #195 검수 10) · 입력 이상 · 관리 중 등록 줄이 있을 때만. 숨기기만 묻는다(다시 보이기는 바로).
 *  학생 단위: 관리 중 줄이 모두 숨었으면 '다시 보이기', 하나라도 보이면 '숨기기'(관리 중 줄 모두를 보냄 — 이미 숨은 줄은 서버가 그대로 둠) */
const HB = { busy: false };
export function hideBtn(app: App, sid: string): TemplateResult | undefined {
  if (!can(app, "admission", "editor") || D.id !== sid) return undefined;
  const act = D.data?.regs.filter((r) => r.status === "active") ?? [];
  if (!act.length) return undefined;
  const hidden = act.every((r) => r.diag_hidden);
  return html`<button class="btn" ?disabled=${HB.busy} @click=${() => void toggle(app, sid, act, !hidden)}>${hidden ? "생기부 목록에 다시 보이기" : "생기부 목록에서 숨기기"}</button>`;
}
async function toggle(app: App, sid: string, act: Reg[], hide: boolean): Promise<void> {
  const who = D.data?.student ? label(D.data.student) : "이 학생";
  if (hide && !await ask("생기부 목록에서 숨기기", `${who} 학생을 생기부 목록·일괄 올리기·일괄 진단·홈 '진단할 학생'에서만 뺍니다. 자소서·면접·지원·합격과 학생 링크, 진단 기록은 그대로입니다. 생기부 설정 › 숨긴 학생에서 다시 보이게 할 수 있습니다.`, "숨기기")) return;
  const send = hide ? act : act.filter((r) => r.diag_hidden);
  HB.busy = true; app.redraw();
  try {
    const r = await api<{ hidden: boolean; tracks: { track_id: number; ver: number }[] }>("admRecordListHide", { hidden: hide, tracks: send.map((x) => ({ track_id: x.id, ver: x.ver ?? 0 })) });
    regSaved(app, sid, r.tracks.map((t) => ({ id: t.track_id, ver: t.ver, diag_hidden: r.hidden })));
    L.data = null; hiddenReset(); // 생기부 목록·숨긴 학생 표를 다음에 열 때 새로 읽게
    if (hide) stuDrop(sid, ["record"]); // 생기부 목록에서 열었으면 왼쪽 명단에서도 바로 뺀다(셋째 찾기 시험 A27 — 다시 보이기는 목록을 다시 열 때 들어옴)
    toast(hide ? `${who} 학생을 생기부 목록에서 숨겼습니다.` : `${who} 학생을 생기부 목록에 다시 보이게 했습니다.`, "ok");
  } catch (e) {
    toast((e as ApiError).status === 409 ? saidAs("그사이 다른 분이 이 학생의 입시 정보나 등록을 고쳤거나 입시가 끝났습니다. 화면을 새로 고친 뒤 다시 누르세요.", { why: errMsg(e) }) : errMsg(e), "bad");
  }
  HB.busy = false; app.redraw();
}
