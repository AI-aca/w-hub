// 입시(작업공간 A) 학생 구분 — '입시 관리' 표시 하나(0025 · 항목 116, 원장님 바로잡음 12-15). 화면 이름·표시·머리의 켜고 끄기를 이 파일 한 곳에 둔다.
//   생기부(올리기·진단·진단 결과표·점수 근거)는 입시 등록 학생 모두의 것 — 끄는 표시 없음.
//   입시 관리 켬 = 생기부 + 자소서 + 면접 + 합불·학생 링크 / 끔 = 생기부 진단만: [자소서]·[면접] 목록·합격·링크 보기에서 빠지고 자소서·면접 탭이 없다.
//   바꾸기 = 학생 한 명 머리(입력 이상, 관리 중 등록 줄만) → 서버 admProfileSave 의 work_manage 갈래(입시 칸 번호 ver 로 동시 수정 막음).
//   끄는 것은 자료를 지우지 않는다. 자료가 있으면 'n건은 그대로 남고 목록에서만 빠진다·학생 링크도 닫힌다'를 묻는다. 작업공간 B 는 이 표시를 쓰지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, href, onlyHere } from "../../shared/core/route";
import { head } from "../../shell/layout";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { refused, saveState, type SaveSt } from "../../shared/ui/save_state";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { D, L, label, loadList, loadStudent, openStudent, type Reg, regSaved, type Row, type WorkCounts } from "./state";
import { foTarget } from "./fowords";
import { resultDone } from "./sciwords";
import { admCrumb } from "./crumb";
import { stuDrop, stuSlot } from "../../shell/stuslot";
import { REF_MSG, refDash, refUses } from "../../shared/ui/ref_student";
import type { Col } from "../../shared/ui/table";

/** 화면 이름(입시·학생 메뉴 모두 같은 말) */
/** 바꾸는 단추 이름(지금 값의 반대쪽) */
export const WORK_BTN = (on: boolean): string => (on ? "생기부 진단만 하기" : "자소서 · 면접도 쓰기");
export const WORK_KO = { manage: "입시 관리", record: "생기부 진단만" } as const;
/** 입시 관리까지 하는 줄인지(값이 없으면 = 켬: 작업공간 B·입시 칸이 없는 줄) */
export const isManage = (r: { work_manage?: boolean } | undefined): boolean => r?.work_manage !== false;
/** 진단 전 = 생기부 파일을 올렸는데 진단이 없는 학생 / 생기부 없음 = 올린 파일도 없음(검수 높음 1). 끝낸 학생 · 최종 결과가 정해진 학생은 할 일이 아니라 뺀다(총괄 결정 12-25).
 *  작업공간 B 는 파일과 상관없이 진단이 없는 학생. 홈 '생기부 · 진단할 학생'(서버 core/home.ts admission)과 같은 조건 — 홈의 수 = 간 목록의 줄 수 */
export const waiting = (r: Row): boolean => { const fo = r.class_group !== undefined; return !r.last && (fo || r.files > 0) && r.track_status === "active" && r.student_status === "active" && !resultDone(r, foTarget(r.target_school), fo); };
export const noFile = (r: Row): boolean => !r.last && !r.files;
/** 참고용 학생 줄: 자소서 · 예상질문 · 링크 · 문자를 쓰지 않는다(작업공간 B 는 합격 결과 · 모의면접도) — 칸은 '-', 그 거름 칩에도 세지 않음(홈 할 일도 같음) */
export const refOff = (r: Row): boolean => r.is_reference;
/** 쓰지 않는 칸: 참고용 학생 줄만 '-'(정렬에서도 빈 값) */
export const refBlank = (c: Col<Row>): Col<Row> => ({ ...c, value: (r) => (refOff(r) ? null : c.value(r)), cell: (r) => (refOff(r) ? refDash() : c.cell ? c.cell(r) : String(c.value(r) ?? "")) });
/** 목록 표 위 한 줄: 참고용 학생이 그 표에 있을 때만('-' 의 까닭 — 손가락으로는 올려 볼 수 없으므로) */
export const refNote = (app: App, rows: Row[]): TemplateResult | typeof nothing => (rows.some(refOff)
  ? html`<p class="note" data-ref-note style="margin:0 0 8px">참고용 학생은 ${refUses(app.ws === "yonsei")} 쓰지 않습니다.</p>` : nothing);
/** 줄·머리에 붙이는 구분 표 */
export const workChip = (r: { work_manage?: boolean }): TemplateResult => (isManage(r)
  ? html`<span class="chip info" title="생기부 + 자소서·면접·합불·학생 링크">${WORK_KO.manage}</span>`
  : html`<span class="chip" title="자소서·면접·합불·학생 링크는 하지 않음">${WORK_KO.record}</span>`);

/** 학생 한 명 화면의 기준 등록 줄: 주소의 등록 줄(자소서·면접 탭) → 관리 중 등록 → 가장 최근 등록 */
export function regOf(sid: string, tid?: number): Reg | undefined {
  const regs = D.id === sid ? D.data?.regs ?? [] : [];
  return (tid ? regs.find((r) => r.id === tid) : undefined) ?? regs.find((r) => r.status === "active") ?? regs[0];
}

/** 입시 관리를 끈 학생(생기부 진단만)의 자소서·면접 주소를 직접 열었을 때 — 편집창 대신 안내와 [학생 화면으로]만(검수 중간 1).
 *  주소의 등록 줄이 학생 정보에 있고 그 줄이 꺼져 있을 때만(학생 정보를 아직 못 받았으면 null — 받으면 다시 그림). 서버도 쓰기·AI 를 409 로 막는다. */
export const WORK_OFF_MSG = "생기부 진단만 하는 학생입니다. 학생 화면 위쪽의 [자소서 · 면접도 쓰기]를 누르면 쓸 수 있습니다.";
export function workOffPage(app: App, sid: string, tid: number): TemplateResult | null {
  const ref = refOffPage(app, sid, tid);
  if (ref || app.ws !== "weiz") return ref;
  openStudent(app, sid);
  const reg = D.id === sid ? D.data?.regs.find((r) => r.id === tid) : undefined;
  if (!reg || isManage(reg)) return null;
  return html`${head({ crumb: admCrumb(app), title: D.data ? label(D.data.student) : "입시 학생", chips: workChip(reg) })}
    <div class="content"><div class="card"><div class="empty" role="status">${WORK_OFF_MSG}
      <div style="margin-top:12px"><a class="btn pri" href=${href(app.ws, "record", sid)}>학생 화면으로</a></div></div></div></div>`;
}

/** 참고용 학생의 자소서 · 면접 주소를 직접 열었을 때 — 편집창 · 보기 대신 까닭과 [학생 화면으로]. 서버도 쓰기 · AI 를 409 로 막는다 */
export function refOffPage(app: App, sid: string, tid: number): TemplateResult | null {
  openStudent(app, sid);
  if (D.id !== sid || !D.data?.regs.find((r) => r.id === tid)?.is_reference) return null;
  return html`${head({ crumb: admCrumb(app), title: label(D.data.student), chips: html`<span class="chip">참고용</span>` })}
    <div class="content"><div class="card"><div class="empty" role="status">${REF_MSG}. 이미 있는 자료는 그대로 있습니다. 지원·합격 표의 [고치기]에서 '참고용 학생' 표시를 풀면 다시 씁니다.
      <div style="margin-top:12px"><a class="btn pri" href=${href(app.ws, "record", sid)}>학생 화면으로</a></div></div></div></div>`;
}

// want = 저장 중인 등록 줄과 바라는 값(저장하는 동안 칸이 옛 값으로 되돌아가 보이지 않게)
const W = { st: "" as SaveSt, err: "", busy: false, retry: null as null | (() => void), want: null as null | { id: number; on: boolean } };
const n = (c: WorkCounts) => c.essays + c.interviews + c.answers + c.targets + c.results;
/** 끌 때 확인 글: 자료 n건(무엇이 몇 건) + 학생 링크 */
//   학생 링크는 그 학생의 관리 중 등록 줄 가운데 가장 늦은 입시 학년도 줄을 따른다(서버 lib/admission_studentlink.ts ③) — 그 줄을 끌 때만 링크가 닫힌다.
//   같은 말을 학생 화면(students/tracks.ts linkOff)도 쓴다(영역끼리 가져다 쓰지 않으므로 두 곳 — 바꾸면 같이)
export function linkOff(reg: Reg, regs: Reg[]): string {
  const act = regs.filter((r) => r.status === "active");
  const latest = Math.max(...act.map((r) => r.school_year));
  if (reg.status !== "active" || reg.school_year !== latest) return "학생 링크는 가장 늦은 입시 학년도 줄을 따르므로 이 줄을 꺼도 닫히지 않습니다.";
  const otherOn = act.some((r) => r.id !== reg.id && isManage(r));
  return `학생 링크도 닫힙니다(다시 켜면 같은 링크가 열립니다).${otherOn ? " 이 학생의 학생 링크는 가장 늦은 입시 학년도 줄을 따릅니다 — 이 줄을 끄면 앞 해가 켜져 있어도 링크가 닫힙니다." : ""}`;
}
export function offMessage(c: WorkCounts | undefined, link = "학생 링크도 닫힙니다(다시 켜면 같은 링크가 열립니다)."): string {
  const parts = c ? [c.essays && `자소서 ${c.essays}문항`, c.interviews && `예상질문 ${c.interviews}묶음`, c.answers && `학생 답 ${c.answers}건`,
    c.targets && `지원학교 ${c.targets}곳`, c.results && `합불 ${c.results}칸`].filter(Boolean) : [];
  const data = c && n(c) ? `자료 ${n(c)}건(${parts.join(" · ")})은 그대로 남고 [자소서]·[면접] 목록과 지원 결과 보기에서만 빠집니다.` : "[자소서]·[면접] 목록과 지원 결과 보기에서 빠집니다.";
  return `이 학생을 '${WORK_KO.record}' 학생으로 바꿀까요? ${data} ${link} 생기부 진단·점수 근거는 그대로 씁니다.`;
}

async function save(app: App, sid: string, reg: Reg, on: boolean, here: string): Promise<void> {
  if (W.busy) return;
  if (!on && !await ask("입시 관리 끄기", offMessage(D.data?.work?.[reg.id], linkOff(reg, D.data?.regs ?? [reg])), "생기부 진단만으로")) { app.redraw(); return; }
  const at = onlyHere();
  W.busy = true; W.st = "saving"; W.err = ""; W.retry = null; W.want = { id: reg.id, on }; app.redraw();
  try {
    const r = await api<{ ver: number; work_manage: boolean; counts?: WorkCounts }>("admProfileSave", { track_id: reg.id, ver: reg.ver ?? 0, work_manage: on });
    Object.assign(reg, { ver: r.ver, work_manage: r.work_manage }); regSaved(app, sid, [{ id: reg.id, ver: r.ver, work_manage: r.work_manage }]);
    if (r.counts && D.data) D.data.work = { ...D.data.work, [reg.id]: r.counts };
    // 목록의 같은 줄도 바로 바꾼다(입시 칸 번호도 같이 — 합불·입시 정보 고치기가 같은 번호를 씀)
    for (const x of L.data?.rows ?? []) if (x.track_id === reg.id) { x.work_manage = r.work_manage; x.ver = r.ver; }
    W.st = "saved";
    toast(on ? `${WORK_KO.manage}를 켰습니다. 자소서·면접 탭과 학생 링크를 다시 씁니다.` : `'${WORK_KO.record}'으로 바꿨습니다. 자료는 그대로 있습니다.`, "ok");
    // 자소서·면접 탭에서 껐으면 그 탭이 없어지므로 생기부 진단 탭으로
    if (!on && (here === "essay" || here === "interview")) at(() => go(app.ws, "record", sid)); // 학생 화면 [생기부] 탭(essay/<학생> 은 이제 학생 화면 [자소서] 탭 — #193 검수 5)
    if (L.data) void loadList(app);
    // 관리 중인 다른 입시 관리 줄이 없으면 자소서·면접·지원·합격 목록에서 빠진다 — 그 목록에서 열었으면 왼쪽 명단에서도 뺀다(셋째 찾기 시험 A27)
    if (!on && !(D.data?.regs ?? []).some((x) => x.id !== reg.id && x.status === "active" && x.work_manage !== false)) stuDrop(sid, ["essay", "interview", "apply"]);
    stuSlot.changed?.(sid); // 학생 한 명 화면(사이트에 하나)의 자소서·면접 탭 '대상 아님' 등을 새로
  } catch (e) {
    W.err = errMsg(e);
    toast(W.err, "bad");
    // 막힌 켜기 · 끄기는 저장할 것이 없다 — 옛 번호로 다시 보내도 늘 막히므로 지금 값을 새로 받아 보인다
    if (refused(e)) { W.st = ""; await loadStudent(app, sid); }
    else { W.st = "failed"; W.retry = () => void save(app, sid, reg, on, here); }
  }
  W.busy = false; W.want = null; app.redraw();
}

/** 학생 한 명 머리(제목 옆)의 구분: 입력 이상 + 관리 중 등록 줄이면 켜고 끄는 칸, 그 밖은 표만. here = 지금 탭(record·basis·essay·interview).
 *  저장 표시는 머리에 저장 표시가 따로 없는 탭(생기부 진단·점수 근거)에서만 함께 낸다(자소서·면접은 그 화면 저장 표시가 머리 오른쪽에 있어 둘이 되지 않게 — 결과는 알림 글로) */
export function workCtl(app: App, sid: string, here: string, tid?: number): TemplateResult | typeof nothing {
  if (app.ws !== "weiz") return nothing;
  const reg = regOf(sid, tid);
  if (!reg) return nothing;
  const edit = can(app, "admission", "editor") && reg.status === "active";
  if (!edit) return workChip(reg);
  const on = W.want?.id === reg.id ? W.want.on : isManage(reg);
  return html`${workChip({ ...reg, work_manage: on })}<button type="button" class="btn sm" data-act="work" aria-label=${`${reg.school_year}학년도 ${WORK_BTN(on)}`} ?disabled=${W.busy}
      title=${on ? "자소서·면접·지원·합격 목록에서 빠지고 학생 링크가 닫힙니다. 자료는 삭제하지 않습니다." : "자소서·면접 탭과 학생 링크를 씁니다."} @click=${() => void save(app, sid, reg, !on, here)}>${WORK_BTN(on)}</button>
    ${here !== "record" && here !== "basis" && W.busy ? html`<span class="note" role="status">바꾸는 중…</span>` : nothing}`;
}
/** 생기부 진단·점수 근거 탭 머리 오른쪽의 공용 저장 표시(화면_기준 4-5 — 그 탭에는 다른 저장 표시가 없음) */
export const workSave = (): TemplateResult | typeof nothing => saveState(W.st, { retry: W.retry ?? undefined, detail: W.err });
