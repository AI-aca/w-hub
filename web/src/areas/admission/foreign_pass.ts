// 지원·합격 › 합격·링크 목록 — 작업공간 B(외고·국제고). 7단계 PR 7-B(54번 E-9·E-10, 원본 옛 외고 사이트 대시보드).
//   과학고 쪽(scilist.ts)과 같은 동작(합불 고르면 바로 저장·링크·문자·입시 정보)을 쓰되 칸이 다르다:
//   센터 칸 없음 · 학급 · 지원학교(미정이면 빨간 '미지정') · 합불 2칸(서류 전형 = result_1st, 최종 합격 = result_final — 2차 칸은 서버 연쇄용) · 담당 강사 1칸.
//   서류 전형이 '불'이면 최종 합격은 '불'로 잠긴다(서버 passCascade 와 같은 규칙).
//   [입시 정보]: 지원학교(고르기, 비우면 미정)·담당 강사·학급·참고용(입력 이상), 입시 학년도·끝내기·새 링크(관리).
//     지원학교를 바꾸면 서버가 자소서 상태를 새 학교 글 기준으로 다시 계산하고 최종 제출을 푼다(같은 트랜잭션) — 저장 전에 공용 확인 창으로 알린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import type { Col } from "../../shared/ui/table";
import { admYearSel } from "../../shared/ui/admyear";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { L, label, loadList, regSaved, reloadAfter, type Row, sch, SHOWN, shownIn } from "./state";
import { askSwap, copyLink, copySms, copyRenewed, editStudentBtn, hideNote, linkOf, movedRow, noLink, picked, pickPass, seePass } from "./scilist";
import { CLASSES, foTarget } from "./fowords";
import { targetAdd } from "./wide";
import { classCell, targetCell } from "./foreign_list";
import { refBlank } from "./work";
import { refPick } from "../../shared/ui/ref_student";
import { josa } from "../../shared/core/josa";
import { copyTurn } from "../../shared/core/copyturn";
import { passWord } from "../../shared/ui/adm_school";
import { leftPick } from "../../shared/ui/pick_seen";

type Key = "result_1st" | "result_final";
const KO: Record<Key, string> = { result_1st: "서류 전형", result_final: "최종 합격" };
const CLS: Record<string, string> = { 합: "chip ok", 불: "chip bad" };
const stop = (e: Event) => e.stopPropagation();
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;
/** 앞 단계가 '불'이라 잠긴 칸 */
const locked = (r: Row, k: Key) => k === "result_final" && (r.result_1st === "불" || r.result_2nd === "불");
const shown = (r: Row, k: Key) => (locked(r, k) ? "불" : r[k] || "대기");

function passCell(app: App, r: Row, k: Key): TemplateResult {
  const v = locked(r, k) ? "불" : picked(r, k) ?? shown(r, k);
  if (!can(app, "admission", "editor")) return html`<span class=${CLS[v] ?? "chip"}>${passWord(v)}</span>`;
  return html`<select class="sel pass" style="width:96px;margin-inline:auto;text-align-last:center" aria-label=${`${label(r)} ${KO[k]} 합불`} ?disabled=${locked(r, k)} @click=${stop}
    @mousedown=${(e: Event) => seePass(e, r, k)} @keydown=${(e: Event) => seePass(e, r, k)} @blur=${leftPick} @change=${(e: Event) => pickPass(app, r, k, (e.target as HTMLSelectElement).value)}>
    ${["대기", "합", "불"].map((o) => html`<option value=${o} .selected=${live(v === o)}>${passWord(o)}</option>`)}</select>`;
}

/** '합격·링크' 표 칸(작업공간 B) */
export function foSciCols(app: App): Col<Row>[] {
  const ed = can(app, "admission", "editor");
  const pass = (k: Key): Col<Row> => refBlank({ key: k, label: KO[k], value: (r) => shown(r, k), cell: (r) => passCell(app, r, k) });
  return [
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true, cell: (r) => one(String(r.school_year)) },
    { key: "n", label: "학생", value: (r) => (r.is_reference ? "1_" : "0_") + label(r),
      cell: (r) => one(html`<b>${r.is_reference ? html`<span class="chip">참고</span> ` : nothing}${shownIn(r, { school: r.school_name })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school) || null, cell: (r) => one(targetCell(r)) },
    pass("result_1st"), pass("result_final"),
    { key: "tn", label: "담당 선생님", value: (r) => r.teacher_name ?? "", cell: (r) => one(r.teacher_name || html`<span class="note">미정</span>`) },
    ...(ed ? [
      refBlank({ key: "lk", label: "링크 복사", value: () => null, cell: (r: Row) => (noLink(r) ? html``
        : html`<button class="btn sm" aria-label=${`${label(r)} 링크 복사`} @click=${(e: Event) => { stop(e); void copyLink(r, label(r)); }}>링크</button>`) }),
      refBlank({ key: "sm", label: "문자 글", value: () => null, cell: (r: Row) => (noLink(r) ? html``
        : html`<button class="btn sm" aria-label=${`${label(r)} 문자에 붙일 글 복사`} @click=${(e: Event) => { stop(e); void copySms(app, r); }}>문자</button>`) }),
      { key: "m", label: "고치기", value: () => null, cell: (r: Row) => html`<button class="btn sm" aria-label=${`${label(r)} 지원학교 · 담당 고치기`} @click=${(e: Event) => { stop(e); foEditDialog(app, r); }}>고치기</button>` },
    ] as Col<Row>[] : []),
  ];
}

/** 지원학교를 바꿀 때 확인(자소서 상태를 다시 계산 — 최종 제출이 풀림). 바꾸지 않으면 묻지 않음 */
async function askTarget(from: string, to: string): Promise<boolean> {
  if (from === to) return true;
  if (!from) return ask("지원학교 정하기", `지원학교를 ${josa(`'${to}'`, "으로")} 정합니다. 자소서 상태를 ${to} 문항 기준으로 다시 계산합니다. '지원학교 미정'으로 쓴 글은 삭제되지 않고 남아 있습니다(새 문항으로 옮겨 쓰세요).`, "정하기");
  return askSwap("지원학교", from, to, to ? "" : " 미정인 동안에는 최종 제출·AI 의견 받기·AI 점검·자소서로 만드는 예상질문을 할 수 없습니다.");
}

const EDIT_KO = { target: "지원학교", teacher: "담당 선생님", cls: "학급", ref: "참고용 학생", year: "입시 학년도" };
const editAt = (r: Row) => ({ target: foTarget(r.target_school), teacher: r.teacher_name ?? "", cls: r.class_group ?? "", ref: r.is_reference, year: String(r.school_year) });

/** [입시 정보] 창(작업공간 B) */
export function foEditDialog(app: App, r: Row): void {
  const listed = SHOWN.ids().includes(r.track_id); // 창을 열 때 표에 보이던 줄인지(저장 뒤 빠졌으면 알림)
  const admin = can(app, "admission", "admin"), was = () => foTarget(r.target_school); // 막힌 뒤 새 줄로 바뀌므로 부를 때마다 읽는다
  const f = { ...editAt(r), busy: false, saving: false, err: "", kept: false }; // busy = 저장·[정보 고치기] 받기 모두(단추 막기), saving = 저장만(닫기·옮기기 물음)
  const dirty = () => f.target !== was() || f.teacher !== (r.teacher_name ?? "") || f.cls !== (r.class_group ?? "") || f.ref !== r.is_reference || f.year !== String(r.school_year);
  let known: string[] = []; // 저장한 뒤 목록을 새로 받는 동안(L.data 없음)에도 고를 학교가 사라지지 않게 — 사라지면 칸이 고른 학교 대신 '미정'으로 보인다
  const schools = () => [...new Set([...(known = L.data?.schools ?? known), ...[was(), f.target].filter(Boolean)])];
  const reload = () => { L.data = null; void loadList(app); };
  // busy = 단추를 누른 뒤 끝날 때까지(확인 창에 답하는 동안 포함 — 두 번 누름 막기), saving = 서버에 보내는 동안만(send — 닫기·옮기기 물음)
  const run = async (fn: (send: <T>(p: () => Promise<T>) => Promise<T>) => Promise<void>, redraw: () => void) => {
    const send = async <T>(p: () => Promise<T>): Promise<T> => { f.saving = true; redraw(); try { return await p(); } finally { f.saving = false; redraw(); } };
    f.busy = true; f.err = ""; f.kept = false; redraw();
    try { await fn(send); } catch (e) {
      f.err = errMsg(e);
      const m = e instanceof ApiError && e.status === 409 ? await movedRow(app, r, f as ReturnType<typeof editAt>, editAt, EDIT_KO) : null;
      if (m) { r = m.r; f.err = m.err; }
    }
    f.busy = false; redraw();
  };
  const sel = (lab: string, v: string, opts: [string, string][], set: (x: string) => void) => html`<label class="fld"><span>${lab}</span>
    <select class="sel" aria-label=${lab} .value=${v} @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}>${opts.map(([val, t]) => html`<option value=${val} .selected=${live(v === val)}>${t}</option>`)}</select></label>`;
  openDialog("지원학교 · 담당", (close, redraw, cancel) => html`<div class="db" style="display:grid;gap:10px;min-width:min(420px,80vw)">
    <div class="note">${label(r)} · ${sch(r.school_name) || "학교 없음"} — 이름·학교·연락처는 ${editStudentBtn(app, r, { dirty, close, redraw, again: (x) => foEditDialog(app, x), f })}</div>
    ${sel("지원학교", f.target, [["", "미정(아직 정하지 않음)"], ...schools().map((s): [string, string] => [s, s])], (x) => { f.target = x; redraw(); })}
    <div class="note" data-testid="tgt-add">${targetAdd(app)}</div>
    ${f.target !== was() ? html`<div class="callout al-in" role="status">지원학교를 바꾸면 저장할 때 자소서 상태를 새 학교 기준으로 다시 계산합니다(최종 제출이 풀릴 수 있음).</div>` : nothing}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:8px">
      <label class="fld"><span>담당 선생님</span><input aria-label="담당 선생님" data-max="40" .value=${f.teacher} @input=${(e: Event) => { f.teacher = (e.target as HTMLInputElement).value; }}></label>
      ${sel("학급", f.cls, [["", "미정"], ...CLASSES.map((c): [string, string] => [c, c])], (x) => { f.cls = x; })}</div>
    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.ref} @change=${refPick(true, (on) => { f.ref = on; })}>
      참고용 학생(목록 맨 뒤, 링크·문자 없음)</label>
    ${admin ? html`<label class="fld"><span>입시 학년도(관리 권한)</span>${admYearSel({ value: f.year, style: "max-width:140px", have: (L.data?.years ?? []).map((y) => y.school_year), onChange: (v) => { f.year = v; } })}</label>` : nothing}
    ${f.err ? html`<div class="note" role="alert" style="color:var(--bad)">${f.err}</div>` : nothing}${moreNote(f.kept)}
  </div>
  <div class="df" style="flex-wrap:wrap">
    ${admin ? html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async (send) => {
      const hide = r.track_status === "active";
      const msg = hide ? "이 학생의 입시를 끝내시겠습니까?\n끝내면 학생 링크가 막히고 입시 학생 목록에서 빠집니다('끝냄'). 학생 정보와 입시 자료는 삭제하지 않습니다('끝낸 학생도 보기'로 다시 볼 수 있음)."
        : "이 학생을 다시 관리하시겠습니까?\n다시 목록에 보입니다. 막힌 링크는 되살아나지 않으니 링크를 새로 복사해 보내 주세요.";
      if (!await ask(hide ? "입시 끝내기" : "다시 관리", msg, hide ? "끝내기" : "다시 관리")) return;
      const res = await send(() => api<{ links_closed?: number }>("admHide", { track_id: r.track_id, hidden: hide, track_ver: r.track_ver }));
      toast(hideNote(r, hide, Number(res.links_closed ?? 0)), "ok"); close(); reload();
    }, redraw)}>${r.track_status === "active" ? "입시 끝내기(학생이 자소서를 못 열게 됨)" : "다시 관리"}</button>
    ${noLink(r) ? nothing : html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async (send) => {
      if (!await ask("새 링크 만들기", "새 링크를 만들면 지금까지 보낸 링크는 바로 막힙니다. 새 링크는 복사되니 학생에게 다시 보내 주세요.", "새 링크 만들기")) return;
      await copyRenewed(label(r), copyTurn(), await send(() => linkOf(r, { renew: true })));
    }, redraw)}>새 링크 만들기</button>`}` : nothing}
    <div class="sp"></div>
    <button class="btn" @click=${cancel}>닫기</button>
    <button class="btn pri" ?disabled=${f.busy} @click=${() => run(async (send) => {
      if (!await askTarget(was(), f.target)) return;
      const more = typedMore(() => [f.target, f.teacher, f.cls, f.ref, f.year]), sent = { target_school: f.target };
      const res = await send(() => api<{ unchanged?: boolean; ver?: number; track_ver?: number }>("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, ...sent, teacher_name: f.teacher,
        class_group: f.cls, is_reference: f.ref, ...(admin ? { school_year: f.year === "" ? r.school_year : Number(f.year) } : {}) }));
      regSaved(app, r.student_id, [{ id: r.track_id, is_reference: f.ref }]); // 자소서 · 면접 화면의 참고용 막이가 바로 따라오게
      toast(res.unchanged ? "바뀐 것이 없습니다." : "저장했습니다.", "ok"); f.kept = more();
      if (f.kept) r = { ...r, ...sent, ver: res.ver ?? r.ver, track_ver: res.track_ver ?? r.track_ver }; else close(); // 저장하는 동안 더 고친 것이 있으면 닫지 않고 새 판 번호와 보낸 지원학교로 이어 저장(처음 학교로 되돌려도 묻게, 틀444)
      void reloadAfter(app, r.track_id, listed);
    }, redraw)}>저장</button>
  </div>`, { leave: savingLeave(() => f.saving) });
}
