// 학생 한 명 › [학생 정보] 탭의 칸과 학생 등록(한 명) 칸.
// 고치기는 자동 저장(docs/화면_기준.md 4-5): 칸을 고치고 벗어나면(change) 저장하고, 머리 오른쪽 끝 공용 저장 표시(saveState)에 저장 중… · 저장됨 · 저장 안 됨(눌러서 다시).
// 서버가 답하기 전에는 '저장됨'이라 하지 않는다. 보내는 사이 또 고치면 앞 저장이 끝난 뒤 한 번 더 보낸다(같은 학생 저장은 한 번에 하나).
// 동시 수정(studentSave 409 conflict, 5-3): 알림만 띄우지 않고 [최신 불러오기] / [내 내용 유지]를 고르게 한다 — 고른 것 말고는 덮어쓰지 않는다.
// 등록(새 학생)은 등록 화면이라 [저장] 단추를 그대로 둔다(4-5 예외).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { dt, errMsg, leavingPage, personName, toast, ymdhm } from "../../shared/ui/ui";
import { saveState } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import type { App } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { changed, COL_KO, COLS, type Detail, dropSaved, keepDraft, loadList, S, same, type Student, toList, toOne } from "./state";
import { inPick, inYear, tracksIn } from "./tracks";

addEventListener("beforeunload", (e) => {
  if (leavingPage()) return;
  if (S.saveBusy || (S.detail && changed(S.form, S.detail.student).length)) { e.preventDefault(); e.returnValue = ""; }
});

/** 고친 사람 이름. 옛 자료를 옮긴 시스템 계정(migrate:…)은 안쪽 글자 대신 '옛 자료 옮김'(뼈대 확정 3절) */
export function who(app: App, email: string | null | undefined, name?: string | null): string {
  return email?.startsWith("migrate:") && !name ? "옛 자료 옮김" : personName(email, name, app.me.user);
}

/** 머리 오른쪽 끝 저장 표시(공용 부품 하나). 동시 수정 안내가 떠 있으면 다시 보내기 대신 그 안내에서 고른다 */
export function saveView(app: App): TemplateResult | typeof nothing {
  return saveState(S.saveSt, { retry: S.conflict ? undefined : () => void autoSave(app), detail: S.saveErr });
}

/** 칸을 고친 뒤(벗어날 때) 저장. 고친 칸이 없으면 보내지 않는다 */
export async function autoSave(app: App): Promise<void> {
  const d = S.detail;
  if (!d || S.conflict || !can(app, "students", "editor")) return;
  if (S.saveBusy) { S.savePending = true; return; }
  const base = d.student, id = base.id;
  const sent = { ...S.form };
  const cols = changed(sent, base);
  if (!cols.length) { if (S.saveSt === "failed") { S.saveSt = "saved"; S.saveErr = ""; app.redraw(); } return; }
  S.saveBusy = true; S.saveSt = "saving"; S.saveErr = ""; app.redraw();
  try {
    const r = await api<{ id: string; ver: number }>("studentSave", { ...sent, id, ver: base.ver });
    for (const k of COLS) (base as unknown as Record<string, unknown>)[k] = sent[k];
    base.ver = r.ver;
    // 보내는 사이 그 학생을 떠났어도: 맡아 둔 칸 중 저장된 칸은 빼고(유령 칸 방지), 목록에 보이는 칸이 바뀌었으면 목록을 새로
    dropSaved(id, sent);
    if (S.detailId === id) { S.saveSt = "saved"; void refresh(app, id, r.ver, sent); }
    if (cols.some((k) => k !== "memo" && k !== "student_phone" && k !== "parent_phone") && S.ws === app.ws) void loadList(app);
  } catch (e) {
    if (S.detailId !== id) { keepDraft(id, sent, base, true); toast(`저장하지 못했습니다: ${errMsg(e)} 그 학생을 다시 열면 고친 칸이 채워져 있습니다.`, "bad"); }
    else if (e instanceof ApiError && e.code === "conflict") await openConflict(id);
    else { S.saveSt = "failed"; S.saveErr = errMsg(e); toast(`저장하지 못했습니다: ${errMsg(e)}`, "bad"); }
  } finally {
    S.saveBusy = false;
    if (S.savePending && S.detailId === id) { S.savePending = false; void autoSave(app); }
    app.redraw();
  }
}

/** 저장 뒤 새로 받아 바뀐 내역·서버가 정리한 값(연락처 형식·학교 이름)을 보인다. 그사이 다른 분이 또 저장했으면(번호가 다르면) 건드리지 않는다 */
async function refresh(app: App, id: string, ver: number, sent: Partial<Student>): Promise<void> {
  try {
    const d = await api<Detail>("studentGet", { id });
    if (S.detailId !== id || !S.detail || S.detail.student.ver !== ver || d.student.ver !== ver) return;
    const f = (S.form ??= {}) as Record<string, unknown>;
    for (const k of COLS) if (same(f[k], sent[k])) f[k] = d.student[k];
    S.detail = d;
    app.redraw();
  } catch { /* 새로 받지 못해도 저장은 끝남 — 다음에 열 때 보임 */ }
}

/** 409: 최신 학생을 받아 두고 고르게 한다(저장 표시는 '저장 안 됨') */
async function openConflict(id: string): Promise<void> {
  try {
    const d = await api<Detail>("studentGet", { id });
    if (S.detailId !== id) return;
    S.conflict = d.student;
    S.saveSt = "failed"; S.saveErr = "다른 분이 먼저 고쳤습니다. 아래에서 고르세요.";
  } catch (e) { S.saveSt = "failed"; S.saveErr = errMsg(e); toast(errMsg(e), "bad"); }
}

/** [최신 불러오기]: 다른 분이 저장한 내용으로 바꾸고 내가 고친 칸은 버린다 */
async function takeLatest(app: App): Promise<void> {
  const id = S.detailId;
  try {
    const d = await api<Detail>("studentGet", { id });
    if (S.detailId !== id) return;
    Object.assign(S, { detail: d, form: { ...d.student }, conflict: null, saveSt: "", saveErr: "" });
    toast("최신 내용을 불러왔습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}

/** [내 내용 유지]: 내가 고친 칸만 내 내용으로, 나머지 칸은 다른 분이 저장한 최신 값으로 다시 저장한다 */
async function keepMine(app: App): Promise<void> {
  const d = S.detail, latest = S.conflict;
  if (!d || !latest) return;
  const mine = changed(S.form, d.student);
  const form: Partial<Student> = { ...latest };
  for (const k of mine) (form as Record<string, unknown>)[k] = S.form?.[k];
  d.student = { ...latest };
  S.form = form; S.conflict = null;
  await autoSave(app);
}

const show = (v: unknown) => (String(v ?? "").trim() ? String(v) : "(빈칸)");
/** 동시 수정 고르기 상자. 어느 탭에 있든 본문 맨 위에 보인다(머리의 '저장 안 됨'과 함께) */
export function conflictBox(app: App): TemplateResult | typeof nothing {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "(센터 없음)";
  const latest = S.conflict, base = S.detail?.student;
  if (!latest || !base) return nothing;
  const val = (k: string, v: unknown) => (k === "center_id" ? cn(v == null || v === "" ? null : Number(v)) : show(v));
  const mine = changed(S.form, base), theirs = changed(latest, base);
  return html`<div class="card" role="alert" data-testid="stu-conflict" style="max-width:820px;border-color:var(--warn);margin-bottom:14px"><div class="cb">
    <p style="margin:0 0 8px"><b>다른 분이 이 학생 정보를 먼저 고쳤습니다.</b> 내가 고친 칸은 아직 저장되지 않았습니다. 어느 쪽으로 할지 고르세요.</p>
    <ul style="margin:0 0 10px;padding-left:18px">
      ${theirs.map((k) => html`<li>다른 분이 바꾼 칸 — ${COL_KO[k]}: ${val(k, base[k])} → <b>${val(k, latest[k])}</b>${latest.updated_by ? html` <span class="note">(${who(app, latest.updated_by, latest.updated_by_name)})</span>` : nothing}</li>`)}
      ${mine.map((k) => html`<li>내가 고친 칸 — ${COL_KO[k]}: <b>${val(k, S.form?.[k])}</b></li>`)}
    </ul>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn" @click=${() => void takeLatest(app)}>최신 불러오기</button>
      <button class="btn" @click=${() => void keepMine(app)}>내 내용 유지</button>
      <span class="note">최신 불러오기 = 다른 분 내용으로 바꾸고 내가 고친 칸은 버림 · 내 내용 유지 = 내가 고친 칸만 내 내용으로 저장(나머지는 다른 분 내용)</span>
    </div></div></div>`;
}

/** 학생 정보 칸(s = 고치는 학생, null = 새 학생 등록) */
export function formBody(app: App, s: Student | null): TemplateResult {
  const f = S.form ?? {};
  const ro = !can(app, "students", "editor");
  const set = (k: keyof Student) => (e: Event) => { (f as Record<string, unknown>)[k] = (e.target as HTMLInputElement).value; };
  // 고친 칸을 벗어나면(change) 저장. 등록 화면은 [저장] 단추로만
  const commit = () => { if (s) void autoSave(app); };
  const cens = myCenters(app, "students");
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "(센터 없음)";
  // 센터가 하나뿐이면 고르기 없이 보여 주기만(작업공간 B). 새 학생은 그 센터로 정해져 있고, 표시는 저장될 값(f.center_id) 그대로.
  const center = centersOf(app).length <= 1
    ? html`<label class="fld"><span>센터</span><input aria-label="센터" .value=${live(cn(f.center_id ?? null))} disabled></label>`
    : html`<label class="fld"><span>센터</span><select name="center_id" ?disabled=${ro} @change=${(e: Event) => { set("center_id")(e); commit(); }}>
        ${cens.length === centersOf(app).length ? html`<option value="" ?selected=${f.center_id == null || String(f.center_id) === ""}>(센터 없음)</option>` : nothing}
        ${cens.map((c) => html`<option value=${String(c.id)} ?selected=${String(f.center_id ?? "") === String(c.id)}>${c.name}</option>`)}</select></label>`;
  return html`<div class="card" style="max-width:820px"><div class="cb">
    <form class="form" @submit=${(e: Event) => { e.preventDefault(); if (s) void autoSave(app); else void saveNew(app); }}>
      <label class="fld"><span>이름</span><input name="name" required maxlength="40" .value=${live(String(f.name ?? ""))} ?disabled=${ro} @input=${set("name")} @change=${commit}></label>
      <label class="fld"><span>동명 번호 <small class="note">같은 이름이 있을 때만</small></span><input name="name_no" type="number" min="0" max="99" .value=${live(String(f.name_no ?? 0))} ?disabled=${ro} @input=${set("name_no")} @change=${commit}></label>
      ${center}
      <label class="fld"><span>학교</span><input name="school_name" maxlength="40" .value=${live(String(f.school_name ?? ""))} ?disabled=${ro} @input=${set("school_name")} @change=${commit}></label>
      <label class="fld"><span>중1 입학 연도</span><input name="entry_year" type="number" min="2000" max="2100" .value=${live(f.entry_year == null ? "" : String(f.entry_year))} ?disabled=${ro} @input=${set("entry_year")} @change=${commit}></label>
      <label class="fld"><span>학생 연락처</span><input name="student_phone" maxlength="30" .value=${live(String(f.student_phone ?? ""))} ?disabled=${ro} @input=${set("student_phone")} @change=${commit}></label>
      <label class="fld"><span>학부모 연락처</span><input name="parent_phone" maxlength="30" .value=${live(String(f.parent_phone ?? ""))} ?disabled=${ro} @input=${set("parent_phone")} @change=${commit}></label>
      <label class="fld full"><span>메모</span><textarea ${grow()} name="memo" maxlength="2000" .value=${live(String(f.memo ?? ""))} ?disabled=${ro} @input=${set("memo")} @change=${commit}></textarea></label>
      ${s ? html`<div class="full note" data-testid="stu-last">${ro ? "" : "칸을 고치고 다른 칸으로 옮기면 저절로 저장됩니다(저장 상태는 머리 오른쪽). "}마지막 수정 ${dt(ymdhm(s.updated_at))} · ${who(app, s.updated_by, s.updated_by_name)}</div>`
        : ro ? nothing : html`<div class="full" style="display:flex;gap:8px;align-items:center">
        <button class="btn pri" type="submit" ?disabled=${S.saving}>${S.saving ? "저장 중…" : "저장"}</button>
        <a class="btn" href=${toList(app)}>취소</a></div>`}
    </form></div></div>`;
}

/** 새 학생 등록([저장] 단추) */
async function saveNew(app: App): Promise<void> {
  if (S.saving) return;
  S.saving = true; app.redraw();
  try {
    const r = await api<{ id: string }>("studentSave", { ...S.form });
    await loadList(app);
    // 새로 등록한 학생은 자료가 없어 고른 연도·구분 명단에 안 보인다.
    // 헷갈리지 않게 이번만 '연도 없음'(또는 '전체' 연도에서는 '구분 없음') 명단으로 넘기고 알린다(고른 구분 기억은 바꾸지 않음).
    const row = S.rows.find((x) => x.id === r.id);
    if (row && !S.q.trim() && !inYear(row, S.year)) {
      S.year = "none"; S.yearNote = "";
      if (S.tracked) S.pick = "none";
      toast("등록했습니다. 새 학생은 수업·성적·입시 관리 자료가 생기기 전까지 '연도 없음' 명단에 있어 명단을 '연도 없음'으로 바꿨습니다.", "ok");
    } else if (S.tracked && S.pick && row && !S.q.trim() && !inPick({ ...row, tracks: tracksIn(row, S.year) }, S.pick)) {
      S.pick = "none";
      toast("등록했습니다. 새 학생은 반 등록·입시 관리·내신 자료가 생기기 전까지 구분이 없어 명단을 '구분 없음'으로 바꿨습니다.", "ok");
    } else toast("저장했습니다.", "ok");
    S.detailId = "";
    location.hash = toOne(app, r.id);
  } catch (e) { toast(errMsg(e), "bad"); }
  S.saving = false; app.redraw();
}
