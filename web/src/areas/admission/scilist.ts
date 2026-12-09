// 입시 › 학생 목록의 '합격·링크' 보기(6-8) — 원본 과학고 사이트(eb11e38) 대시보드 칸:
//   학년도·센터·학생·현재 학교·지원학교·1차/2차/최종 합불·링크·문자·관리. 목록은 6-3 학생 목록 하나(view.ts)이고, 이 파일은 그 표의 칸과 [입시 정보] 창만 만든다.
//   학교 구분(W-HUB 더함, 원장님 12-08): [영재학교 | 과학고] 를 고르면 같은 자리의 지원학교·1차·2차·최종이 그 구분의 것으로 바뀐다(L.kind). 최종 칸 옆에 다른 구분의 최종(합·불)을 작게 보인다.
//     영재학교 최종 합격이면 과학고 쪽은 '영재학교 합격 — 과학고 지원 안 함'(고를 수 없음). 이미 있던 과학고 값은 지우지 않고 눈에 띄게(확인) 보인다.
//   합불: 고르면 바로 저장(원본과 같음). 1차 '불'이면 2차·최종은 '불'로 잠기고, 2차 '불'이면 최종이 잠긴다. 앞 단계를 바꾸면 뒤 단계가 따라 바뀐다(서버 passCascade). 영재학교도 같은 규칙.
//   링크·문자: 서버가 링크 값을 주면 화면이 주소(지금 사이트 주소?student=값, 52번 D-20 B안)와 원본 문구를 만들어 복사한다. 참고용 학생·끝낸 학생은 '-'(원본과 같음).
//   [입시 정보]: 지원학교·수학/과학 담당·참고용(입력 이상), 입시 학년도·입시 관리 끝내기/다시 관리·새 링크(관리). 이름·학교·센터·연락처는 [학생]에서 고친다(같은 정보를 두 곳에 두지 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { ask, errMsg, openDialog, toast } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { L, label, loadList, type Row, sch } from "./state";
import { essayLink, giftedPassed, KIND_KO, kindKeys, kindOf, PASS_KEYS, PASS_KO, SCI_SKIPPED, type SciKind, smsText } from "./sciwords";

type PassKey = typeof PASS_KEYS[number];
const cn = (app: App, id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
const stop = (e: Event) => e.stopPropagation();
const PASS_CLS: Record<string, string> = { 합: "chip ok", 불: "chip bad" };
const shown = (v: string) => v || "대기";
/** 앞 단계가 '불'이라 잠긴 칸(원본: 1차 불 → 2차·최종, 2차 불 → 최종). 영재학교·과학고 각각 자기 단계 안에서만 */
const locked = (r: Row, k: PassKey) => {
  const [a, b, c] = kindKeys(kindOf(k));
  return ((k === b || k === c) && r[a] === "불") || (k === c && r[b] === "불");
};
/** 영재학교 최종 합격 → 과학고 지원 안 함(과학고 칸은 고를 수 없음) */
const skipped = (r: Row, k: PassKey) => kindOf(k) === "sci" && giftedPassed(r);
const other = (k: SciKind): SciKind => (k === "gifted" ? "sci" : "gifted");
/** 지금 고른 구분의 지원학교 */
export const schoolOf = (r: Row, k: SciKind = L.kind) => (k === "gifted" ? r.gifted_school : r.target_school);
/** 링크·문자가 없는 학생(원본 '-') */
const noLink = (r: Row) => r.is_reference || r.track_status !== "active" || r.student_status !== "active";

async function savePass(app: App, r: Row, k: PassKey, v: string): Promise<void> {
  try {
    const p = await api<Pick<Row, "ver" | PassKey>>("admPassSave", { track_id: r.track_id, key: k, value: v, ver: r.ver });
    Object.assign(r, p);
  } catch (e) {
    toast(`합불 상태 저장 실패: ${errMsg(e)}`, "bad");
    L.data = null; void loadList(app);
  }
  app.redraw();
}
/** 합불 칸 너비(두 구분에서 같게 — 구분을 바꿔도 표가 출렁이지 않게). 칸 이름 '영재학교 1차'보다 넓다 */
const PASS_W = "width:88px";
/** 꺾이지 않는 글(학년도·센터·학생·현재 학교) */
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;
function passCell(app: App, r: Row, k: PassKey): TemplateResult {
  const kind = kindOf(k), [first, , fin] = kindKeys(kind);
  if (skipped(r, k)) {
    // 영재학교 최종 합격 → 과학고 지원 안 함: 1차 자리에 줄마다 한 번만, 2차·최종 자리까지 이어 한 줄로(칸을 넓히지 않음 — 글은 칸 밖으로 넘쳐 보임).
    //   사람이 넣어 둔 과학고 값(합·불)이 있으면 지우지 않고 한 번만 알린다('대기'는 아직 정하지 않은 값이라 알리지 않음)
    if (k !== first) return html`<div style=${PASS_W}></div>`;
    const kept = kindKeys(kind).filter((x) => r[x] === "합" || r[x] === "불");
    const what = kept.map((x) => `${PASS_KO[x].replace(/^과학고 | 합불$/g, "")} ${r[x]}`).join(" · ");
    return html`<div style="${PASS_W};white-space:nowrap;display:grid;gap:4px;justify-items:start"><span class="chip info">${SCI_SKIPPED}</span>${kept.length
      // 남은 값은 글로 바로 보인다(마우스를 올리지 않아도 — 휴대폰·키보드, 검수 낮음 12-09)
      ? html`<span class="chip warn" aria-label=${`${label(r)} 과학고 칸에 값이 남아 있습니다: ${what}`}>과학고 칸에 값이 남아 있습니다</span>
        <span class="note" aria-hidden="true">남은 값: ${what}</span>`
      : nothing}</div>`;
  }
  // 최종 칸 아래: 다른 구분의 최종(합·불만) — 한 줄에서 두 구분의 최종을 한눈에. 영재학교 합격 학생은 과학고에 지원하지 않으므로 과학고 쪽은 보이지 않음
  const o = other(kind), of = r[kindKeys(o)[2]];
  const side = k === fin && (of === "합" || of === "불") && !(o === "sci" && giftedPassed(r))
    ? html`<span class=${`chip mini ${PASS_CLS[of]}`} title=${`${KIND_KO[o]} 최종`}>${KIND_KO[o]} ${of}</span>` : nothing;
  const v = locked(r, k) ? "불" : shown(r[k]);
  if (!can(app, "admission", "editor")) return html`<div style=${PASS_W}><span class=${PASS_CLS[v] ?? "chip"}>${v}</span> ${side}</div>`;
  return html`<div style=${PASS_W}><select class="sel pass" aria-label=${`${label(r)} ${PASS_KO[k]}`} ?disabled=${locked(r, k)} @click=${stop}
    @change=${(e: Event) => savePass(app, r, k, (e.target as HTMLSelectElement).value)}>
    ${["대기", "합", "불"].map((o) => html`<option value=${o} ?selected=${v === o}>${o}</option>`)}</select>${side}</div>`;
}

/** 서버에서 링크 값 → 주소(지금 사이트 주소 + ?student=값) */
async function linkOf(r: Row, o: { renew?: boolean; sms?: boolean } = {}): Promise<{ url: string; notice: string }> {
  const t = await api<{ token: string; notice: string }>("admLink", { track_id: r.track_id, ...o });
  return { url: essayLink(location.origin + location.pathname, t.token), notice: t.notice };
}
async function copy(text: string, ok: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(ok, "ok"); } catch { toast("복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요.", "bad"); }
}
async function copyLink(r: Row): Promise<void> {
  try { await copy((await linkOf(r)).url, "배포용 개별 링크가 복사되었습니다."); } catch (e) { toast(errMsg(e), "bad"); }
}
async function copySms(app: App, r: Row): Promise<void> {
  try {
    const l = await linkOf(r, { sms: true });
    await copy(smsText(cn(app, r.center_id), r.name, l.url, l.notice), "배포용 문자 내용과 링크가 복사되었습니다. 카카오톡이나 문자 앱에 붙여넣기 하세요.");
  } catch (e) { toast(errMsg(e), "bad"); }
}

/** '합격·링크' 보기의 표 칸 */
export function sciCols(app: App): Col<Row>[] {
  const ed = can(app, "admission", "editor");
  const pass = (k: PassKey, lab: string): Col<Row> => ({ key: k, label: lab, value: (r) => (skipped(r, k) ? r[k] || "-" : locked(r, k) ? "불" : shown(r[k])), cell: (r) => passCell(app, r, k) });
  const [k1, k2, kf] = kindKeys(L.kind), ko = KIND_KO[L.kind];
  return [
    { key: "y", label: "학년도", value: (r) => r.school_year, num: true, cell: (r) => one(String(r.school_year)) },
    { key: "c", label: "센터", value: (r) => cn(app, r.center_id) || "—", cell: (r) => one(cn(app, r.center_id) || "—") },
    { key: "n", label: "학생", value: (r) => (r.is_reference ? "1_" : "0_") + label(r),
      cell: (r) => one(html`<b>${r.is_reference ? html`<span class="chip">참고</span> ` : nothing}${label(r)}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    // 지원학교 칸도 너비 고정(칸 이름 '영재학교 지원학교'·'과학고 지원학교'가 달라도 같은 너비, 긴 이름은 칸 안에서 줄바꿈)
    { key: `t_${L.kind}`, label: `${ko} 지원학교`, value: (r) => schoolOf(r) || null, cell: (r) => html`<div style="width:120px">${schoolOf(r) || html`<span class="note">미정</span>`}</div>` },
    pass(k1, `${ko} 1차`), pass(k2, "2차"), pass(kf, "최종"),
    ...(ed ? [
      { key: "lk", label: "링크", value: () => null, cell: (r: Row) => (noLink(r) ? html`<span class="note">-</span>`
        : html`<button class="btn sm" aria-label=${`${label(r)} 링크 복사`} @click=${(e: Event) => { stop(e); void copyLink(r); }}>링크</button>`) },
      { key: "sm", label: "문자", value: () => null, cell: (r: Row) => (noLink(r) ? html`<span class="note">-</span>`
        : html`<button class="btn sm" aria-label=${`${label(r)} 문자 복사`} @click=${(e: Event) => { stop(e); void copySms(app, r); }}>문자</button>`) },
      { key: "m", label: "관리", value: () => null, cell: (r: Row) => html`<button class="btn sm" aria-label=${`${label(r)} 입시 정보`} @click=${(e: Event) => { stop(e); editDialog(app, r); }}>입시 정보</button>` },
    ] as Col<Row>[] : []),
  ];
}

/** [입시 정보] 창 */
export function editDialog(app: App, r: Row): void {
  const admin = can(app, "admission", "admin");
  const f = { gifted: r.gifted_school, target: r.target_school, math: r.math_teacher, sci: r.science_teacher, ref: r.is_reference, year: String(r.school_year), busy: false, err: "" };
  const schools = [...new Set([...(L.data?.schools ?? []), ...[r.gifted_school, r.target_school].filter(Boolean)])];
  const reload = () => { L.data = null; void loadList(app); };
  const run = async (fn: () => Promise<void>, redraw: () => void) => {
    f.busy = true; f.err = ""; redraw();
    try { await fn(); } catch (e) { f.err = errMsg(e); }
    f.busy = false; redraw();
  };
  const inp = (lab: string, v: string, set: (x: string) => void, o: { max?: number; list?: string } = {}) => html`<label class="fld"><span>${lab}</span>
    <input aria-label=${lab} maxlength=${o.max ?? 40} list=${o.list ?? ""} .value=${v} @input=${(e: Event) => set((e.target as HTMLInputElement).value)}></label>`;
  openDialog("입시 정보", (close, redraw) => html`<div class="db" style="display:grid;gap:10px;min-width:min(420px,80vw)">
    <div class="note">${label(r)} · ${sch(r.school_name) || "학교 없음"} · ${cn(app, r.center_id) || "센터 없음"} — 이름·학교·센터·연락처는
      <a href=${href(app.ws, "students", r.student_id)}>학생</a> 화면에서 고칩니다.</div>
    ${inp("영재학교 지원학교", f.gifted, (x) => { f.gifted = x; }, { max: 60, list: "adm-schools" })}
    ${inp("과학고 지원학교", f.target, (x) => { f.target = x; }, { max: 60, list: "adm-schools" })}
    <div class="note">영재학교와 과학고는 시험 기간이 달라 둘 다 지원할 수 있습니다. 영재학교 최종 합격이면 과학고에는 지원하지 않습니다.</div>
    <datalist id="adm-schools">${schools.map((s) => html`<option value=${s}></option>`)}</datalist>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      ${inp("수학 담당 강사", f.math, (x) => { f.math = x; })}${inp("과학 담당 강사", f.sci, (x) => { f.sci = x; })}</div>
    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.ref} @change=${(e: Event) => { f.ref = (e.target as HTMLInputElement).checked; }}>
      참고용 학생(목록 맨 뒤, 링크·문자 없음)</label>
    ${admin ? html`<label class="fld"><span>입시 학년도(관리)</span><input type="number" aria-label="입시 학년도" style="max-width:140px" .value=${f.year}
      @input=${(e: Event) => { f.year = (e.target as HTMLInputElement).value; }}></label>` : nothing}
    ${f.err ? html`<div class="note" role="alert" style="color:var(--bad)">${f.err}</div>` : nothing}
  </div>
  <div class="df" style="flex-wrap:wrap">
    ${admin ? html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async () => {
      const hide = r.track_status === "active";
      const msg = hide ? "이 학생의 입시 관리를 끝내시겠습니까?\n끝내면 학생 링크가 막히고 입시 학생 목록에서 빠집니다('끝냄'). 학생 정보와 입시 자료는 삭제하지 않습니다('끝낸 학생도 보기'로 다시 볼 수 있음)."
        : "이 학생을 다시 관리하시겠습니까?\n다시 목록에 보입니다. 막힌 링크는 되살아나지 않으니 링크를 새로 복사해 보내 주세요.";
      if (!await ask(hide ? "입시 관리 끝내기" : "다시 관리", msg, hide ? "끝내기" : "다시 관리")) return;
      await api("admHide", { track_id: r.track_id, hidden: hide, track_ver: r.track_ver });
      toast("처리되었습니다.", "ok"); close(); reload();
    }, redraw)}>${r.track_status === "active" ? "입시 관리 끝내기" : "다시 관리"}</button>
    ${noLink(r) ? nothing : html`<button class="btn" ?disabled=${f.busy} @click=${() => run(async () => {
      if (!await ask("새 링크 만들기", "새 링크를 만들면 지금까지 보낸 링크는 바로 막힙니다. 새 링크는 복사되니 학생에게 다시 보내 주세요.", "새 링크 만들기")) return;
      await copy((await linkOf(r, { renew: true })).url, "새 링크를 만들어 복사했습니다. 앞 링크는 이제 열리지 않습니다.");
    }, redraw)}>새 링크 만들기</button>`}` : nothing}
    <div class="sp"></div>
    <button class="btn" @click=${close}>닫기</button>
    <button class="btn pri" ?disabled=${f.busy} @click=${() => run(async () => {
      const res = await api<{ unchanged?: boolean }>("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, gifted_school: f.gifted, target_school: f.target, math_teacher: f.math,
        science_teacher: f.sci, is_reference: f.ref, ...(admin ? { school_year: f.year === "" ? r.school_year : Number(f.year) } : {}) });
      toast(res.unchanged ? "바뀐 것이 없습니다." : "저장했습니다.", "ok"); close(); reload();
    }, redraw)}>저장</button>
  </div>`);
}
