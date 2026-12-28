// 입시 › 학생 한 명 › [생기부 진단] 탭(원본 생기부분석 viewStudent). 6-3.
//   학생 정보 = [학생] 것을 읽기만(고치기는 [학생]에서, 두 곳에서 따로 고치지 않게) · 지금 반영 학기·점수 + 생기부 올리기 · 진행 중인 작업
//   · 올린 생기부(표는 recfiles.ts — A·B 같은 꼴) · 진단 이력(직전 대비 변화) · 고른 진단의 결과 요약.
//   진단 이력 '결과표' 칸 = 글 링크 하나(목록과 같음 — 학부모용·선생님용·관리자용·점수 근거는 결과표 창 맨 위 탭, 항목 170 · 총괄 msg_6193d5f6fc2e).
//   진단일 = 아래 결과 요약 열기 글 링크(예전의 줄 누르기). 표 칸은 한 칸 한 종류, 긴 안내 문장 없음.
//   품질 1차: 원본의 진단 삭제·원본 PDF 삭제·목록에서 삭제 = 지우지 않는 [숨기기](관리만) + '숨긴 생기부·진단' 카드의 [다시 보이기](서버 hide.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref, href } from "../../shared/core/route";
import { ask, dtcell, errMsg, nw, toast, ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { head } from "../../shell/layout";
import { D, type DiagRow, type FileRow, GATE_CLS, GATE_KO, L, label, loadDiag, loadList, loadStudent, noTermText, openStudent, sch, STAGE_KO, TERM_UP } from "./state";
import { workCtl, workSave } from "./work";
import { jobCard, openUploadDialog, ownFile, startDiag, watchJob } from "./upload";
import { summaryCard } from "./summary";
import { essayTabs } from "./essayedit";
import { foPart, foStudentMain } from "./foreign_basis";
import { failView, loadingView } from "./loading";
import { jobBusy } from "./recview";
import { filesTable } from "./recfiles";
import { admCrumb } from "./crumb";
import { hideBtn } from "./diaghidden";
import { aiWhy, blockOf } from "./ailock";
import { stuSlot, type StuPart } from "../../shell/stuslot";
import { studentEdit } from "../../shell/studentreg";
import { bigHref, openBig, stuBig } from "./stubig";
import { askChip } from "./owner";
import { josa } from "../../shared/core/josa";

/** 학생 한 명 화면을 연다 — state.ts 한 곳(자소서·면접 탭도 탭 줄·입시 관리 표시 때문에 같이 씀). 여기서 다시 내보냄 */
export { openStudent };
/** 탭 줄: 자소서·예상질문 탭 = 관리 중 입시 등록 줄(없으면 가장 최근 등록 줄). 등록이 없으면(또는 아직 못 받았으면) 그 두 탭은 그리지 않는다.
 *  작업공간 A 의 '생기부 진단만' 학생(입시 관리 끔)은 자소서·면접 탭이 없다(essayTabs) */
export function studentTabs(app: App, id: string) {
  const regs = D.id === id ? D.data?.regs ?? [] : [];
  const reg = regs.find((r) => r.status === "active") ?? regs[0];
  if (reg) return essayTabs(app, id, reg.id);
  // 작업공간 B(외고·국제고)는 [생기부 진단] 하나(옛 과학고 점수 근거 탭 없음)
  return app.ws === "yonsei" ? [{ key: "record", label: "생기부 진단", href: admHref(app.ws, id) }]
    : [{ key: "record", label: "생기부 진단", href: admHref(app.ws, id) }, { key: "basis", label: "점수 근거", href: admHref(app.ws, id, "basis") }];
}

export function studentMain(app: App, id: string): TemplateResult {
  openStudent(app, id);
  if (D.err) return failView(app, "학생을 열 수 없습니다", D.err, () => { D.err = ""; void loadStudent(app, id); app.redraw(); });
  const d = D.data;
  if (!d || d.student.id !== id) return loadingView(app, id, "학생 화면");
  // 작업공간 B(외고·국제고, 7단계): 400점 진단 대신 160점 채점·점수 근거 카드 4장(foreign_basis.ts). 센터 칩 없음(센터 1곳)
  if (app.ws === "yonsei") return foStudentMain(app, id, studentTabs(app, id).map((t) => ({ key: t.key, label: t.label, href: t.href! })));
  const s = d.student, cn = centersOf(app).find((c) => c.id === s.center_id)?.name ?? "";
  const p = recordPart(app, id);
  return html`${head({
    crumb: admCrumb(app), title: label(s),
    chips: html`${s.school_name ? html`<span class="chip">${sch(s.school_name)}</span>` : nothing}${cn ? html`<span class="chip">${cn}</span>` : nothing}${p.chips ?? nothing}`,
    // 목록으로 가는 길은 왼쪽 [← 목록으로]와 경로 둘(머리 오른쪽 단추는 두지 않음, 미리 훑기 ⑤)
    tabs: studentTabs(app, id), tab: "record", save: p.save, actions: p.actions,
  })}<div class="content">${infoCard(app, d.student)}${p.body}</div>${stuBig(app, id)}`;
}

/** [생기부] 본문(머리 없이) — 학생 한 명 화면(사이트에 하나, 학생 영역이 그림 · shell/stuslot.ts)의 생기부 탭과 위 studentMain 이 같이 쓴다.
 *  chips = 입시 등록 칩 + 입시 관리 켜기(작업공간 A), save = 그 저장 표시. 작업공간 B 는 160점 채점(foreign_basis.ts foPart) */
export function recordPart(app: App, id: string): StuPart {
  openStudent(app, id);
  if (D.err) return { body: html`<div class="card"><div class="empty" role="alert">학생을 열 수 없습니다 — ${D.err}
    <div style="margin-top:12px"><button class="btn pri" @click=${() => { D.err = ""; void loadStudent(app, id); app.redraw(); }}>다시 시도</button></div></div></div>` };
  const d = D.data;
  if (!d || d.student.id !== id) return { body: html`<div class="loading" role="status" aria-live="polite">생기부 불러오는 중…</div>` };
  if (app.ws === "yonsei") return foPart(app, id);
  if (d.job_id && D.job?.id !== d.job_id) watchJob(app, d.job_id);
  const last = d.diagnoses[0];
  // 진단 없이 올린 생기부만 있으면 주된 단추 = [진단하기](그 파일로 바로), 다시 올리기는 보조(검수 Rv162 ② — 목록 줄과 같은 나눔)
  const ready = last ? undefined : d.files.filter((f) => f.has_text && !f.diagnosed).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
  // 잠금 = 서버 판정(ready: 글자로 바꾸기 · 진단). 옛 서버는 ai 만(지금처럼) — ailock.ts
  const rd = d.ready, upOff = blockOf(rd && [rd.parse], d.ai), diagOff = blockOf(rd && [rd.diag], d.ai), why = blockOf(rd && [rd.parse, rd.diag], d.ai);
  return {
    chips: html`${d.regs.map((r) => html`<span class=${r.status === "active" ? "chip info" : "chip"}>${r.school_year}학년도 입시${r.status === "done" ? " · 끝냄" : ""}</span>`)}
      ${workCtl(app, id, "record")}`,
    save: workSave(), actions: hideBtn(app, id), // 보조 단추: 생기부 목록에서만 숨기기 ↔ 다시 보이기(항목 116 71번)
    body: html`
    <div class="card" style="margin-bottom:12px" aria-label="생기부 상태"><div class="ch">
      <h2 style="margin:0;font-size:var(--fs-l)">${last ? html`현재 반영 학기 <b>${TERM_UP[last.stage]}</b> · <b>${last.total ?? ""}점</b>` : ready?.check === "ask" ? "올린 생기부의 이름 · 학교 확인이 필요합니다" : ready ? "올린 생기부가 있습니다 · 진단 전" : "아직 진단 기록이 없습니다"}</h2>
      ${!last && !can(app, "admission", "admin") ? html`<span class="note" data-act="diag-who">진단은 관리 권한 선생님이 합니다</span>` : nothing}<div class="sp"></div>
      ${ready && ready.check !== "ask" && can(app, "admission", "admin") && !jobBusy() ? html`<button class="btn sm pri" ?disabled=${!!diagOff} @click=${() => startDiag(app, ready, true)}>진단하기</button>` : nothing}
      ${can(app, "admission", "editor") && !jobBusy() ? html`<button class="btn sm" ?disabled=${!!upOff}
        @click=${() => openUploadDialog(app, id, label(d.student), null, !!(last || ready))}>${last || ready ? "생기부 다시 올리기" : "생기부 올리기"}</button>` : nothing}</div>
      ${why ? html`<div class="cb">${aiWhy(app, why, "AI 키가 아직 없어 올리기·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}</div>` : nothing}
    </div>
    ${D.job ? jobCard(app) : nothing}
    ${filesCard(app, d.files)}
    ${historyCard(app, id, d.diagnoses)}
    ${can(app, "admission", "admin") && (d.hidden || H.open) ? hiddenCard(app, id, d.hidden) : nothing}
    ${D.diag ? summaryCard(app) : nothing}`,
  };
}

/** 학생 화면을 열 수 없는 학생(stuSlot.away)에게 링크 대신 보일 글 — 학생 권한이 아예 없는 것과 학생 권한의 센터 밖인 것을 가린다(작업공간 B 걷기 12-26) */
export const awayWhy = (app: App): string => (can(app, "students", "viewer") ? "담당 센터 밖 학생이라 학생 화면은 열 수 없습니다" : "학생 권한이 없어 학생 화면은 열 수 없습니다. 이름·학교·연락처는 학생 입력 권한이 있으면 여기서 고칩니다");

/** [정보 고치기]: 학생을 받는 중(단추 막음) */
let editWait = false;
async function editHere(app: App, id: string, btn: HTMLElement): Promise<void> {
  if (editWait) return;
  editWait = true; app.redraw();
  await studentEdit.open?.(app, id, { ready: () => btn.isConnected && !document.querySelector("dialog[open]"), closed: () => void loadStudent(app, id) });
  editWait = false; app.redraw();
}

function infoCard(app: App, s: { id: string; name: string; school_name: string; memo: string }): TemplateResult {
  return html`<div class="card" style="margin-bottom:12px" aria-label="학생 정보"><div class="ch"><h3>학생 정보</h3><div class="sp"></div>
      ${can(app, "students", "editor") && studentEdit.open && !stuSlot.away.has(s.id) // 학생 권한의 센터 밖 학생(이 예전 화면으로 온 까닭)은 학생 정보를 받을 수 없어 단추를 두지 않음
        // 화면을 옮기지 않고 같은 [학생 정보 고치기] 창(뼈대 9절). 받는 동안 단추를 막고, 받는 사이 다른 창이 떴으면 열지 않음. 닫히면 이 화면을 새 값으로
        ? html`<button class="btn sm" ?disabled=${editWait} @click=${(e: Event) => void editHere(app, s.id, e.currentTarget as HTMLElement)}>${editWait ? "여는 중…" : "정보 고치기"}</button>`
        : nothing}
      ${stuSlot.away.has(s.id) ? html`<span class="note">${awayWhy(app)}</span>` // 학생 권한의 센터 밖 학생: 학생 화면이 열리지 않음(studentGet 403)
        : can(app, "students", "viewer") ? html`<a class="lnk" href=${href(app.ws, "students", s.id)}>학생 화면에서 보기</a>` : nothing}</div>
    <div class="cb tbox"><table class="t"><tbody>
      <tr><th style="width:120px;text-align:left">메모</th><td style="white-space:pre-wrap">${s.memo || html`<span class="note">없음</span>`}</td></tr>
    </tbody></table></div></div>`;
}

function filesCard(app: App, files: FileRow[]): TemplateResult {
  const rd = D.data?.ready, ai = D.data?.ai;
  return html`<div class="card" style="margin-bottom:12px" aria-label="올린 생기부"><div class="ch"><h3>올린 생기부</h3></div>
    ${filesTable(app, files, { stage: true, name: D.data?.student.name ?? "", school: D.data?.student.school_name ?? "", own: (f) => void ownFile(app, f), diag: (f) => void startDiag(app, f, true), reparse: (f) => void startDiag(app, f, false), hide: (f) => void hideFile(app, f),
      diagOff: !!blockOf(rd && [rd.diag], ai), upOff: !!blockOf(rd && [rd.parse], ai) })}</div>`;
}

/** 진단 결과표 3종 열기 단추(원본 진단 이력의 학부모용·선생님용·관리자용) + [점수 근거](30개 항목 카드 — 새 진단·옮겨 온 결과도, 항목 116 고칠 것 2).
 *  옛 과학고 채점 결과는 진단 결과표 대신 [점수 근거]만(6-10, 52번 P-3) */
export function reportLinks(app: App, sid: string, a: { id: number; engine: string }): TemplateResult {
  // 화면을 옮기지 않고 큰 겹침으로 연다(입시 목록과 같은 bigView — stubig.ts). 새 탭으로 열면 같은 겹침이 뜬 학생 화면
  const basis = html`<a class="btn sm" href=${bigHref(app, "b", sid, a.id)} @click=${openBig}>점수 근거</a>`;
  if (a.engine === "sci") return basis;
  if (a.engine !== "record") return html`<span class="note">-</span>`;
  const go = (m: string, t: string) => html`<a class="btn sm" href=${bigHref(app, "r", sid, a.id, m)} @click=${openBig}>${t}</a>`;
  return html`<span style="display:inline-flex;gap:4px;flex-wrap:wrap">${go("parent", "학부모용")}${go("teacher", "선생님용")}${can(app, "admission", "admin") ? go("admin", "관리자용") : nothing}${basis}</span>`;
}

/** 진단 이력 '결과표' 칸: 글 링크 하나(목록과 같음 · 처음 보는 선생님이 점수 근거도 여기 있음을 알게 둘을 적음, 단추를 늘리지 않음 — 학부모용 · 선생님용 · 관리자용 · 점수 근거는 결과표 창 맨 위 탭에서 고름).
 *  옛 과학고 채점 결과(sci)는 결과표가 없어 점수 근거 창으로 */
function reportLink(app: App, sid: string, a: { id: number; engine: string }): TemplateResult {
  if (a.engine === "sci") return html`<a class="lnk" data-act="diag-report" href=${bigHref(app, "b", sid, a.id)} @click=${openBig}>점수 근거 보기</a>`;
  if (a.engine !== "record") return html`<span class="note">-</span>`;
  return html`<a class="lnk" data-act="diag-report" href=${bigHref(app, "r", sid, a.id, "parent")} @click=${openBig}>결과표 · 점수 근거</a>`;
}

function historyCard(app: App, sid: string, list: DiagRow[]): TemplateResult {
  const admin = can(app, "admission", "admin");
  return html`<div class="card" style="margin-bottom:12px" aria-label="진단 기록"><div class="ch"><h3>진단 기록</h3></div>
    <div class="tbox rec-t"><table class=${admin ? "t many" : "t"}><thead><tr><th>진단일</th><th>반영 학기</th><th>점수</th><th>확인</th><th>변화</th><th>내신 관문</th><th>조언</th><th>진단한 사람</th><th>결과표</th>${admin ? html`<th>숨기기</th>` : nothing}</tr></thead><tbody>
    ${list.length ? list.map((a, i) => {
      const prev = list[i + 1];
      const dv = prev && a.total != null && prev.total != null ? Math.round((a.total - prev.total) * 10) / 10 : null;
      // 진단일 = 아래 결과 요약 열기(글 링크 — 예전의 '줄 누르기'를 드러냄). 고른 줄은 칠해 둔다
      return html`<tr class=${a.id === D.diag ? "on" : ""}>
        <td><button class="lnk" data-act="diag-summary" aria-pressed=${a.id === D.diag ? "true" : "false"} aria-label=${`${ymdhm(a.created_at)} 진단 요약 보기`} @click=${() => loadDiag(app, a.id)}>${dtcell(a.created_at)}</button></td>
        <td><span class="chip">${TERM_UP[a.stage]}</span>${a.no_terms?.length ? html` <span class="chip warn" title=${noTermText(a.no_terms)}>${a.no_terms.join(" · ")} 성적 없음</span>` : a.missing_terms ? html` <span class="chip warn" title="성적이 빠진 학기를 만점으로 본 점수입니다">빠진 학기 있음</span>` : nothing}${a.engine === "sci" ? html` <span class="chip" title="옮겨 온 채점 결과">옮겨 옴</span>` : nothing}</td>
        <td><b>${a.total ?? ""}점</b></td>
        <td>${a.owner_ask ? askChip() : html`<span class="note">-</span>`}</td>
        <td>${dv === null ? html`<span class="note">-</span>` : html`<b style=${dv >= 0 ? "color:var(--ok)" : "color:var(--bad)"}>${dv >= 0 ? "+" : ""}${dv}점</b>`}</td>
        <td>${a.gate ? html`<span class=${GATE_CLS[a.gate]}>${GATE_KO[a.gate]}</span>` : html`<span class="note">-</span>`}</td>
        <td>${a.has_advice ? "있음" : html`<span class="note">없음</span>`}</td><td>${a.by_name || html`<span class="note">이름 없음</span>`}</td>
        <td>${reportLink(app, sid, a)}</td>
        ${admin ? html`<td><button class="btn sm" ?disabled=${jobBusy()} title=${jobBusy() ? "작업이 끝난 뒤 숨길 수 있습니다" : ""} aria-label=${`${ymdhm(a.created_at)} 이 진단 숨기기`} @click=${() => void hideDiag(app, a)}>숨기기</button></td>` : nothing}</tr>`;
    }) : html`<tr><td colspan=${admin ? 10 : 9} class="empty">진단 기록이 없습니다.</td></tr>`}
    </tbody></table></div></div>`;
}

// ── 숨기기(원본 삭제 대신, 관리만). 숨긴 것은 '숨긴 생기부·진단' 카드에서 다시 보이게 할 수 있다 ──
const H = { sid: "", open: false, data: null as null | { files: { id: number; stage: string; file_name: string; uploaded_at: string; diagnosed: number }[];
  diagnoses: { id: number; stage: string; total: number | null; engine: string; created_at: string }[] }, err: "" };

async function hideFile(app: App, f: FileRow): Promise<void> {
  const more = f.diagnosed ? ` 이 파일로 만든 진단 ${f.diagnosed}건은 진단 기록에 그대로 남습니다.` : "";
  if (!await ask("이 파일 숨기기", `${josa(`[${f.file_name}]`, "을")} 숨길까요? 올린 생기부 목록에서 빠지고, 원본 보기·바꾼 글자 보기·다시 진단·예상질문 만들기에 쓰이지 않습니다.${more} 삭제하지는 않으며, 아래 '숨긴 생기부·진단'에서 다시 보이게 할 수 있습니다.`, "이 파일 숨기기")) return;
  await setHidden(app, "admRecordHide", { record_file_id: f.id }, true, "생기부 파일");
}
async function hideDiag(app: App, a: DiagRow): Promise<void> {
  const rest = D.data?.diagnoses.filter((x) => x.id !== a.id) ?? [];
  const now = D.data?.diagnoses[0]?.id === a.id
    ? (rest[0] ? html` 학생 목록의 점수·내신 관문은 바로 앞 진단(${nw(ymdhm(rest[0].created_at))}, ${rest[0].total ?? ""}점)으로 돌아갑니다.` : " 남은 진단이 없어 학생 목록에는 '진단 전'으로 보입니다.") : "";
  // 날짜·시각은 가운데서 꺾이지 않게 nw 로(확인 창 폭에 따라 '날짜 가운데 꺾임' — 화면 기준)
  if (!await ask("이 진단 숨기기", html`${nw(ymdhm(a.created_at))} 진단(${a.total ?? ""}점)을 숨길까요? 진단 기록·진단 결과표에서 빠집니다.${now} 올린 생기부 파일은 남습니다. 삭제하지는 않으며, 아래 '숨긴 생기부·진단'에서 다시 보이게 할 수 있습니다.`, "이 진단 숨기기")) return;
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
  if (D.id) await loadStudent(app, D.id);
  if (H.open) await loadHidden(app);
}
// 늦게 온 앞 요청(다른 학생으로 옮긴 뒤의 앞 학생 목록·다시 부르기 전 것)은 버린다 — 학생과 요청 번호를 대조(항목 117 누름 점검 같은 꼴 3)
let hSeq = 0;
async function loadHidden(app: App): Promise<void> {
  const my = ++hSeq, sid = H.sid;
  try {
    const d = await api<NonNullable<typeof H.data>>("admHiddenList", { student_id: sid });
    if (my !== hSeq || H.sid !== sid) return;
    H.data = d; H.err = "";
  } catch (e) { if (my !== hSeq || H.sid !== sid) return; H.err = errMsg(e); }
  app.redraw();
}
function hiddenCard(app: App, sid: string, n: number): TemplateResult {
  if (H.sid !== sid) Object.assign(H, { sid, open: false, data: null, err: "" });
  const toggle = () => { H.open = !H.open; if (H.open) void loadHidden(app); else app.redraw(); };
  return html`<div class="card" style="margin-bottom:12px" aria-label="숨긴 생기부·진단"><div class="ch"><h3>숨긴 생기부·진단</h3><div class="sp"></div>
      <button class="btn sm" aria-expanded=${H.open} @click=${toggle}>${H.open ? "접기" : `숨긴 것 보기 (${n})`}</button></div>
    ${!H.open ? nothing : H.err ? html`<div class="cb">${failHere(H.err, () => void loadHidden(app))}</div>` : !H.data ? html`<div class="loading">불러오는 중…</div>` : html`<div class="tbox"><table class="t">
      <thead><tr><th>종류</th><th>날짜</th><th>반영 학기</th><th>내용</th><th>다시 보이기</th></tr></thead><tbody>
      ${H.data.files.map((f) => html`<tr><td>생기부</td><td>${dtcell(f.uploaded_at)}</td><td><span class="chip">${STAGE_KO[f.stage as keyof typeof STAGE_KO] ?? f.stage}</span></td><td>${f.file_name}</td>
        <td><button class="btn sm" aria-label=${`${f.file_name} 다시 보이기`} @click=${() => setHidden(app, "admRecordHide", { record_file_id: f.id }, false)}>다시 보이기</button></td></tr>`)}
      ${H.data.diagnoses.map((a) => html`<tr><td>${a.engine === "sci" ? "옮겨 온 채점 결과" : "진단"}</td><td>${dtcell(a.created_at)}</td><td><span class="chip">${TERM_UP[a.stage as keyof typeof TERM_UP] ?? a.stage}</span></td><td>${a.total ?? ""}점</td>
        <td><button class="btn sm" aria-label=${`${ymdhm(a.created_at)} 진단 다시 보이기`} @click=${() => setHidden(app, "admDiagHide", { diagnosis_id: a.id }, false)}>다시 보이기</button></td></tr>`)}
      ${H.data.files.length + H.data.diagnoses.length ? nothing : html`<tr><td colspan="5" class="empty">숨긴 것이 없습니다.</td></tr>`}
    </tbody></table></div>`}</div>`;
}

