// 입시 › 학생 한 명 › [생기부 진단] 탭(원본 생기부분석 viewStudent). 6-3.
//   학생 정보 = [학생] 것을 읽기만(고치기는 [학생]에서, 두 곳에서 따로 고치지 않게) · 지금 반영 학기·점수 + 생기부 올리기 · 진행 중인 작업
//   · 올린 생기부(표는 recfiles.ts — A·B 같은 꼴) · 진단 이력(직전 대비 변화) · 고른 진단의 결과 요약.
//   진단 이력 '결과표' 칸 = 글 링크 하나(목록과 같음 — 학부모용·선생님용·점수 근거(관리 권한만)는 결과표 창 맨 위 탭, 항목 170 · 총괄 msg_6193d5f6fc2e).
//   진단일 = 아래 결과 요약 열기 글 링크(예전의 줄 누르기). 표 칸은 한 칸 한 종류, 긴 안내 문장 없음.
//   품질 1차: 원본의 진단 삭제·원본 PDF 삭제·목록에서 삭제 = 지우지 않는 [숨기기](관리만) + '숨긴 생기부·진단' 카드의 [다시 보이기](서버 hide.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { admHref, href } from "../../shared/core/route";
import { dtcell, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { head } from "../../shell/layout";
import { canBasis, seesBasis, D, type DiagRow, type FileRow, GATE_CLS, GATE_KO, label, loadDiag, loadStudent, noTermText, openStudent, sch, TERM_UP } from "./state";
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
import { hiddenCard, hideDiag, hideFile, reread } from "./hiddencard";
import { aiWhy, blockOf } from "./ailock";
import { stuSlot, type StuPart } from "../../shell/stuslot";
import { studentEdit } from "../../shell/studentreg";
import { bigHref, openBig, stuBig } from "./stubig";
import { askChip } from "./owner";
import { sortTh } from "../../shared/ui/sort_th";
import { sortRows, type TableState } from "../../shared/ui/table";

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
    : [{ key: "record", label: "생기부 진단", href: admHref(app.ws, id) }, ...(canBasis(app) ? [{ key: "basis", label: "점수 근거", href: admHref(app.ws, id, "basis") }] : [])];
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
    <div style="margin-top:12px"><button class="btn" @click=${() => { D.err = ""; void loadStudent(app, id); app.redraw(); }}>다시 시도</button></div></div></div>` };
  const d = D.data;
  if (!d || d.student.id !== id) return { body: html`<div class="loading" role="status" aria-live="polite">생기부 불러오는 중…</div>` };
  if (app.ws === "yonsei") return foPart(app, id);
  if (d.job_id && D.job?.id !== d.job_id) watchJob(app, d.job_id);
  const last = d.diagnoses[0];
  // 진단 없이 올린 생기부만 있으면 주된 단추 = [진단하기](그 파일로 바로), 다시 올리기는 보조(검수 Rv162 ② — 목록 줄과 같은 나눔)
  const ready = last ? undefined : d.files.filter((f) => f.has_text && !f.diagnosed).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
  // 잠금 = 서버 판정(ready: PDF 읽기 · 진단). 옛 서버는 ai 만(지금처럼) — ailock.ts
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
    ${hiddenCard(app, id, d.hidden)}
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
    ${filesTable(app, files, { stage: true, name: D.data?.student.name ?? "", school: D.data?.student.school_name ?? "", own: (f) => void ownFile(app, f), diag: (f) => void startDiag(app, f, true), reparse: (f) => void startDiag(app, f, false), hide: (f) => void hideFile(app, f), reread: () => reread(app),
      diagOff: !!blockOf(rd && [rd.diag], ai), upOff: !!blockOf(rd && [rd.parse], ai) })}</div>`;
}

/** 진단 결과표 열기 단추(학부모용·선생님용) + 관리 권한은 [점수 근거](30개 항목 카드 — 새 진단·옮겨 온 결과도, 항목 116 고칠 것 2).
 *  옛 과학고 채점 결과는 진단 결과표 대신 [점수 근거]만(6-10, 52번 P-3) — 관리가 아니어도 열고, 점수 · 배점만 빠진다(원장님 12-29) */
export function reportLinks(app: App, sid: string, a: { id: number; engine: string }): TemplateResult {
  // 화면을 옮기지 않고 큰 겹침으로 연다(입시 목록과 같은 bigView — stubig.ts). 새 탭으로 열면 같은 겹침이 뜬 학생 화면
  const basis = !seesBasis(app, a.engine) ? nothing : html`<a class="btn sm" href=${bigHref(app, "b", sid, a.id)} @click=${openBig}>점수 근거</a>`;
  if (a.engine === "sci") return html`${basis}`;
  if (a.engine !== "record") return html`<span class="note">-</span>`;
  const go = (m: string, t: string) => html`<a class="btn sm" href=${bigHref(app, "r", sid, a.id, m)} @click=${openBig}>${t}</a>`;
  return html`<span style="display:inline-flex;gap:4px;flex-wrap:wrap">${go("parent", "학부모용")}${go("teacher", "선생님용")}${basis}</span>`;
}

/** 진단 이력 '결과표' 칸: 글 링크 하나(목록과 같음 · 처음 보는 선생님이 점수 근거도 여기 있음을 알게 둘을 적음, 단추를 늘리지 않음 — 학부모용 · 선생님용 · 점수 근거는 결과표 창 맨 위 탭에서 고름).
 *  옛 과학고 채점 결과(sci)는 결과표가 없어 점수 근거 창으로. 결과표가 있는 진단의 점수 근거는 관리 권한만이라 그 밖은 결과표만 */
function reportLink(app: App, sid: string, a: { id: number; engine: string }): TemplateResult {
  if (a.engine === "sci") return html`<a class="lnk" data-act="diag-report" href=${bigHref(app, "b", sid, a.id)} @click=${openBig}>점수 근거 보기</a>`;
  if (a.engine !== "record") return html`<span class="note">-</span>`;
  return html`<a class="lnk" data-act="diag-report" href=${bigHref(app, "r", sid, a.id, "parent")} @click=${openBig}>결과표 보기</a>`;
}

const HS: TableState = { sort: "", desc: false };
/** 앞 진단과 점수 차(소수 첫째 자리) — 견줄 앞 진단이 없으면 null. 정렬을 바꿔도 늘 바로 앞 날짜의 진단과 견준다 */
const diffOf = (list: DiagRow[]) => new Map(list.map((a, i) => { const p = list[i + 1]; return [a.id, p && a.total != null && p.total != null ? Math.round((a.total - p.total) * 10) / 10 : null]; }));
function historyCard(app: App, sid: string, list: DiagRow[]): TemplateResult {
  const admin = can(app, "admission", "admin"), diff = diffOf(list), th = sortTh(HS, app.redraw);
  const rows = sortRows(list, [{ key: "at", label: "", value: (a) => a.created_at }, { key: "st", label: "", value: (a) => ["A", "B", "C", "ALL"].indexOf(a.stage) }, { key: "p", label: "", value: (a) => a.total ?? null },
    { key: "dv", label: "", value: (a) => diff.get(a.id) ?? null }, { key: "g", label: "", value: (a) => (a.gate ? { blank: -1, fail: 0, warn: 1, pass: 2 }[a.gate] : null) }, { key: "by", label: "", value: (a) => a.by_name || null }], HS);
  return html`<div class="card" style="margin-bottom:12px" aria-label="진단 기록"><div class="ch"><h3>진단 기록</h3></div>
    <div class="tbox rec-t"><table class=${admin ? "t many" : "t"}><thead><tr>${th("at", "진단일")}${th("st", "반영 학기")}${th("p", "점수")}<th>확인</th>${th("dv", "앞 진단과 점수 차")}${th("g", "내신으로 지원")}<th>조언</th>${th("by", "진단한 사람")}<th>결과표</th>${admin ? html`<th>숨기기</th>` : nothing}</tr></thead><tbody>
    ${rows.length ? rows.map((a) => {
      const dv = diff.get(a.id) ?? null;
      // 진단일 = 아래 결과 요약 열기(글 링크 — 예전의 '줄 누르기'를 드러냄). 고른 줄은 칠해 둔다
      return html`<tr class=${a.id === D.diag ? "on" : ""}>
        <td><button class="lnk" data-act="diag-summary" aria-pressed=${a.id === D.diag ? "true" : "false"} aria-label=${`${ymdhm(a.created_at)} 진단 요약 보기`} @click=${() => loadDiag(app, a.id)}>${dtcell(a.created_at)}</button></td>
        <td><span class="chip">${TERM_UP[a.stage]}</span>${a.no_terms?.length ? html` <span class="chip warn" title=${noTermText(a.no_terms)}>${a.no_terms.join(" · ")} 성적 없음</span>` : a.missing_terms ? html` <span class="chip warn" title="성적이 빠진 학기를 만점으로 본 점수입니다">성적 없는 학기 있음(만점으로 침)</span>` : nothing}${a.engine === "sci" ? html` <span class="chip" title="옮겨 온 채점 결과">옮겨 옴</span>` : nothing}</td>
        <td><b>${a.total ?? ""}점</b></td>
        <td>${a.owner_ask ? askChip() : html`<span class="note">-</span>`}</td>
        <td>${dv === null ? html`<span class="note">-</span>` : dv === 0 ? html`<span class="note">변화 없음</span>` : html`<b style=${dv > 0 ? "color:var(--ok)" : "color:var(--bad)"}>${dv > 0 ? "+" : ""}${dv}점</b>`}</td>
        <td>${a.gate ? html`<span class=${GATE_CLS[a.gate]}>${GATE_KO[a.gate]}</span>` : html`<span class="note">-</span>`}</td>
        <td>${a.has_advice ? "있음" : html`<span class="note">없음</span>`}</td><td>${a.by_name || html`<span class="note">이름 없음</span>`}</td>
        <td>${reportLink(app, sid, a)}</td>
        ${admin ? html`<td><button class="btn sm" ?disabled=${jobBusy()} title=${jobBusy() ? "작업이 끝난 뒤 숨길 수 있습니다" : ""} aria-label=${`${ymdhm(a.created_at)} 이 진단 숨기기`} @click=${() => void hideDiag(app, a)}>숨기기</button></td>` : nothing}</tr>`;
    }) : html`<tr><td colspan=${admin ? 10 : 9} class="empty">진단 기록이 없습니다.</td></tr>`}
    </tbody></table></div></div>`;
}
