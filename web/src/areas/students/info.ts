// 학생 한 명 › [학생 정보] 탭의 정보 카드와 [학생 정보 고치기] 창.
// 학생 정보는 읽는 모양으로 열고, 고치기는 [정보 고치기] 창에서 [저장](뼈대 확정 3절 · 원장님 결정 — 화면_기준 4-5 자동 저장 대신 창 [저장], 9절 창 안 주 단추).
//   창은 공용 dialog.ts: 고친 칸이 있으면 닫기·뒤로 가기·다른 화면으로 옮기기·로그아웃 전에 먼저 묻는다(dirty).
//   저장 응답을 기다리는 동안 칸·단추를 막는다(그사이 친 글이 저장된 값으로 덮이지 않게). 서버가 답하기 전에는 '저장했습니다'라 하지 않는다.
// 동시 수정(studentSave 409 conflict, 5-3): 창 안에 [다른 분 내용으로] / [내가 고친 칸만 내 내용으로]를 고르게 한다 — 고른 것 말고는 덮어쓰지 않는다(전과 같은 처리).
// 창은 학생 화면을 열지 않고도 연다(입시 정보 창 등 — shell/studentreg.ts studentEdit, 뼈대 9절: 화면을 옮기지 않음). 창이 고치는 학생은 cur 하나(학생 화면에서 열면 그 화면의 S.detail 그 자체).
// 새 학생 등록은 [학생 등록] 창(regdlg.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { dt, errMsg, openDialog, personName, toast, ymdhm } from "../../shared/ui/ui";
import { grow } from "../../shared/ui/textbox";
import type { App } from "../../shell/app";
import { centersOf, myCenters } from "../../shell/app";
import { studentEdit, type StudentEditOpt } from "../../shell/studentreg";
import { parseRoute } from "../../shared/core/route";
import { stuTabOf } from "../../shared/core/sturoute";
import { gradeYear } from "../../shared/core/grade";
import { entryOf, GRADES } from "./bulkadd";
import { changed, COL_KO, COLS, type Detail, loadList, S, shownIn, type Student, toOne } from "./state";

/** 고친 사람 이름. 옛 자료를 옮긴 시스템 계정(migrate:…)은 안쪽 글자 대신 '처음 옮겨 온 자료'(뼈대 확정 3절) */
export function who(app: App, email: string | null | undefined, name?: string | null): string {
  return email?.startsWith("migrate:") && !name ? "처음 옮겨 온 자료" : personName(email, name, app.me.user);
}

const show = (v: unknown) => (String(v ?? "").trim() ? String(v) : "빈칸");
const cnOf = (app: App) => (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "빈칸";

/** 이름 뒤 구별 번호: 명단 · 제목에 보이는 그 번호(저장된 동명 번호는 0 · 1 이라 하나씩 어긋난다). 이름 · 학교 · 센터가 모두 같은 학생이 없으면 빈 글 */
const sameNo = (app: App, s: Student): string =>
  /(?:\(| · )(\d+)\)$/.exec(shownIn(s, { school: s.school_name, center: centersOf(app).find((c) => c.id === s.center_id)?.name ?? "" }))?.[1] ?? "";

/** [학생 정보] 탭의 정보 카드(읽는 모양) + [정보 고치기](입력 권한) */
export function infoCard(app: App, s: Student): TemplateResult {
  if (reopenFor?.id === s.id && !S.editing) { const f = reopenFor.form; reopenFor = null; queueMicrotask(() => openEdit(app, f)); }
  const cn = cnOf(app);
  const v = (x: unknown) => (String(x ?? "").trim() ? String(x) : html`<span class="note">-</span>`);
  return html`<div class="card stu-card" data-testid="stu-info"><div class="ch"><h3>학생 정보</h3></div>
    <div class="cb"><dl class="kv">
      <dt>이름</dt><dd>${s.name}${sameNo(app, s) ? html` <span class="note">(같은 이름 구별 번호 ${sameNo(app, s)})</span>` : nothing}</dd>
      <dt>센터</dt><dd>${cn(s.center_id ?? null)}</dd>
      <dt>학교</dt><dd>${v(s.school_name)}</dd>
      <dt>중1 입학 연도</dt><dd>${v(s.entry_year)}</dd>
      <dt>학생 연락처</dt><dd>${v(s.student_phone)}</dd>
      <dt>학부모 연락처</dt><dd>${v(s.parent_phone)}</dd>
      <dt>메모</dt><dd style="white-space:pre-wrap">${v(s.memo)}</dd>
    </dl>
    <div class="note" style="margin-top:var(--sp-3)" data-testid="stu-last">마지막 수정 ${dt(ymdhm(s.updated_at))} · ${who(app, s.updated_by, s.updated_by_name)}</div></div></div>`;
}

/** 늦게 실패한 저장의 [다시 열기]: 그 학생 화면을 열면 [정보 고치기] 창을 보낸 칸 그대로 다시 연다(쓴 글을 잃지 않게) */
let reopenFor: { id: string; form: Partial<Student> } | null = null;

/** 창이 고치는 학생: 창을 연 때의 값과 판 번호를 따로 쥔다 — 저장 중에 닫고 다시 연 창이 늦게 온 답의 새 판 번호로 옛 칸을 보내지 않게(틀443). 저장한 값은 saveEdit 이 S.detail 에도 넣는다 */
let cur: Detail | null = null;
/** 창을 학생 화면 밖(입시 정보 창 등)에서 열었는가 — 늦게 실패한 저장의 [다시 열기]도 그 자리에서 */
let alone = false;

/** 학생 화면의 [정보 고치기]: 그 화면의 학생으로 창을 연다(start = 그 위에 다시 넣을 칸 — [다시 열기]) */
export function openEdit(app: App, start: Partial<Student> = {}): void {
  if (S.detail) openEditOf(app, S.detail, start, false);
}

/** 받는 중인 요청 번호 — 응답 때 번호가 다르면(그사이 또 눌렀음) 버린다(#199 검수 3) */
let asking = 0;
const pathNow = () => { const r = parseRoute(); return `${r.ws}/${r.menu}/${r.parts.join("/")}`; };
/** 학생 화면을 열지 않고 창만(shell/studentreg.ts studentEdit): 그 학생의 지금 값을 받아 연다.
 *  고치기 창은 한 번에 하나. 받는 동안 경로가 바뀌었거나 다시 눌렀으면 받은 값을 버린다(새 화면·다른 창 위에 뜨지 않게, 검수 3) */
async function editStudent(app: App, id: string, start: Partial<Student> = {}, o: StudentEditOpt = {}): Promise<boolean> {
  if (S.editing) return false;
  const my = ++asking, at = pathNow();
  // 학생 화면이 지금 그 학생을 보이고 있을 때만 받아 둔 값을 쓴다(다른 메뉴로 옮긴 뒤 남은 S.detail 은 옛 값일 수 있어 새로 받음 — #199 검수 '확인 못 한 것')
  const r = parseRoute(), shown = !!stuTabOf(r) && r.parts[0] === id;
  const here = shown && S.detailId === id && S.detail ? S.detail : null;
  let d: Detail;
  if (here) d = here;
  else {
    try { d = await api<Detail>("studentGet", { id }); } catch (e) {
      if (my === asking) { if (o.fail) o.fail(errMsg(e)); else toast(`학생 정보를 받지 못했습니다: ${errMsg(e)}`, "bad"); }
      return false;
    }
    if (my !== asking || pathNow() !== at || S.editing) return false;
  }
  if (o.ready && !o.ready()) return false;
  openEditOf(app, d, start, !here, o.closed);
  return true;
}
studentEdit.open = (app, id, o) => editStudent(app, id, {}, o);

/** [정보 고치기] 창. 열 때 그 학생의 지금 값으로 칸을 채운다 */
function openEditOf(app: App, d: Detail, start: Partial<Student>, out: boolean, closed?: () => void): void {
  const id = d.student.id;
  cur = { ...d, student: { ...d.student } }; alone = out;
  Object.assign(S, { form: { ...d.student, ...start }, conflict: null, saveBusy: false });
  S.editing = id;
  const dirty = () => cur?.student.id === id && changed(S.form, cur.student).length > 0;
  // 저장 응답을 기다리는 동안 닫거나 옮기면: 저장은 끝까지 가고, 결과는 학생 이름을 넣은 알림으로만(M1)
  //   409 로 거절된 뒤 최신 학생을 받는 동안(conflictWait)은 저장 중이 아니다 — 닫으면 고친 것이 없어지므로 '고친 내용이 저장되지 않았습니다'로 묻는다
  const saving = () => S.saveBusy && conflictWait !== id;
  const leave = (how: "close" | "move") => (saving() && S.editing === id
    ? { msg: `저장하는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 저장은 끝까지 됩니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null);
  openDialog("학생 정보 고치기", (close, redraw, cancel) => {
    const go = async () => { if (await saveEdit(app, redraw)) close(); };
    // 충돌 상자가 떠 있으면 칸을 고칠 때마다 다시 그려 '내가 고친 칸' 목록이 지금 칸을 따른다(H1)
    return html`<div class="db">${conflictBox(app, redraw, go)}${fields(app, S.form ?? {}, { busy: S.saveBusy, submit: () => void go(), edit: () => { if (S.conflict) redraw(); }, redraw })}</div>
      <div class="df"><button class="btn" ?disabled=${saving()} @click=${cancel}>취소</button>
        <button class="btn pri" ?disabled=${S.saveBusy || !!S.conflict} @click=${() => void go()}>${saving() ? "저장 중…" : "저장"}</button></div>`;
  }, { dirty, leave, onClose: () => {
    if (S.editing === id) S.editing = "";
    if (cur?.student.id === id) Object.assign(S, { form: { ...cur.student }, conflict: null });
    closed?.();
  } });
}

/** 창의 [저장]. 저장했으면 true(창을 닫음). 409 면 창 안에 고르기 상자를 띄우고 false.
 *  응답 전에 창을 닫거나 다른 학생으로 옮겼으면 결과는 학생 이름을 넣은 알림으로만(다른 창의 오류 줄에 쓰지 않음, M1) */
async function saveEdit(app: App, redraw: () => void): Promise<boolean> {
  const d = cur;
  if (!d || S.saveBusy || S.conflict) return false;
  const base = d.student, id = base.id, name = base.name, sent = { ...S.form };
  const mine = changed(sent, base);
  if (!mine.length) return true; // 고친 칸이 없으면 보내지 않고 닫음
  const here = () => S.editing === id;
  S.saveBusy = true; redraw();
  try {
    const r = await api<{ id: string; ver: number }>("studentSave", { ...sent, id, ver: base.ver });
    for (const k of COLS) (base as unknown as Record<string, unknown>)[k] = sent[k];
    base.ver = r.ver;
    if (S.detailId === id) {
      if (S.detail && S.detail !== d) { for (const k of COLS) (S.detail.student as unknown as Record<string, unknown>)[k] = sent[k]; S.detail.student.ver = r.ver; }
      void refresh(app, id, r.ver);
    }
    if (here()) toast("학생 정보를 저장했습니다.", "ok"); else toast(`${name} 학생 정보를 저장했습니다.`, "ok", { away: true });
    void loadList(app);
    return true;
  } catch (e) {
    if (!here()) {
      const keep = Object.fromEntries(mine.map((k) => [k, sent[k]])) as Partial<Student>, out = alone;
      toast(`${name} 학생 정보를 저장하지 못했습니다: ${errMsg(e)}`, "bad", { away: true, act: { label: "다시 열기", run: () => reopen(app, id, keep, out) } });
    } else if (e instanceof ApiError && e.code === "conflict") await openConflict(id, errMsg(e), redraw);
    else toast(`저장하지 못했습니다: ${errMsg(e)}`, "bad"); // 창 안 오류 줄에도 나옴(dialogError). 고친 칸은 그대로
    return false;
  } finally {
    if (here() || !S.editing) S.saveBusy = false; // 다른 학생 창이 열려 저장 중이면 그 창의 표시는 건드리지 않음
    redraw(); app.redraw();
  }
}

/** [다시 열기]: 그 학생의 학생 정보 화면을 열고 창을 보낸 칸으로 다시 연다(다른 칸은 그때의 최신 값).
 *  학생 화면 밖에서 연 창이었으면 화면을 옮기지 않고 그 자리에서 다시 연다 */
function reopen(app: App, id: string, form: Partial<Student>, out: boolean): void {
  if (S.detailId === id && S.detail) { openEdit(app, form); return; }
  if (out) { void editStudent(app, id, form); return; }
  reopenFor = { id, form };
  location.hash = toOne(app, id);
}

/** 저장 뒤 새로 받아 바뀐 내역·서버가 정리한 값(연락처 형식·학교 이름)을 보인다. 그사이 다른 분이 또 저장했으면(번호가 다르면) 건드리지 않는다 */
async function refresh(app: App, id: string, ver: number): Promise<void> {
  try {
    const d = await api<Detail>("studentGet", { id });
    if (S.detailId !== id || !S.detail || S.detail.student.ver !== ver || d.student.ver !== ver) return;
    S.detail = d;
    app.redraw();
  } catch { /* 새로 받지 못해도 저장은 끝남 — 다음에 열 때 보임 */ }
}

/** 409 때 서버가 준 글. 고르기 상자 첫 줄에 그대로 보인다 — 누름으로 보낸 저장의 실패는 화면 어딘가에 그 글이 있어야 공용 실패 띠(net.ts)가 겹쳐 뜨지 않는다 */
let conflictMsg = "";
/** 409 뒤 최신 학생을 받는 중인 학생 id — 그동안도 창에 그 글을 보인다(받기가 net.ts 의 300ms 확인보다 늦으면 맨 위 빨간 띠가 같은 일을 다른 글로 또 알렸다 — 느린 PC, 12-23 저장 걷기) */
let conflictWait = "";
/** 409: 최신 학생을 받아 두고 고르게 한다 */
async function openConflict(id: string, msg: string, redraw: () => void): Promise<void> {
  conflictMsg = msg; conflictWait = id; redraw();
  try {
    const d = await api<Detail>("studentGet", { id });
    if (cur?.student.id !== id || S.editing !== id) return; // 받는 사이 창을 닫았음
    S.conflict = d.student;
  } catch (e) { toast(errMsg(e), "bad"); } finally { conflictWait = ""; }
}

/** 동시 수정 고르기 상자(창 안 맨 위). [다른 분 내용으로] = 서버에서 다시 받아 그 내용으로 칸을 바꾸고 내가 고친 칸은 버림(저장하지 않음) ·
 *  [내가 고친 칸만 내 내용으로] = 누르는 그때 내가 고친 칸만 내 내용으로, 나머지 칸은 다른 분 내용으로 다시 저장 */
function conflictBox(app: App, redraw: () => void, save: () => Promise<void>): TemplateResult | typeof nothing {
  const cn = cnOf(app);
  const latest = S.conflict, d = cur, base = d?.student;
  if (!latest && d && conflictWait === d.student.id) return html`<div class="callout al-in" role="alert" data-testid="stu-conflict" style="margin-bottom:var(--sp-3)"><b>${conflictMsg}</b> 다른 분이 바꾼 내용을 받는 중입니다…</div>`;
  if (!latest || !d || !base) return nothing;
  const val = (k: string, v: unknown) => (k === "center_id" ? cn(v == null || v === "" ? null : Number(v)) : show(v));
  const mine = changed(S.form, base), theirs = changed(latest, base);
  const takeLatest = async () => {
    try {
      const fresh = await api<Detail>("studentGet", { id: base.id }); // 409 때 받아 둔 값이 아니라 지금 값(그사이 또 바뀌었을 수 있음 — L4). 바뀐 내역도 새로
      if (cur !== d) return;
      if (S.detail && S.detailId === base.id) S.detail = fresh; // 학생 화면에도 바로
      cur = { ...fresh, student: { ...fresh.student } }; S.form = { ...fresh.student }; S.conflict = null;
      toast("최신 내용을 불러왔습니다.", "ok");
    } catch (e) { toast(`최신 내용을 불러오지 못했습니다: ${errMsg(e)}`, "bad"); }
    redraw(); app.redraw();
  };
  const keepMine = () => {
    const form: Partial<Student> = { ...latest };
    for (const k of changed(S.form, base)) (form as Record<string, unknown>)[k] = S.form?.[k]; // 누르는 그때의 칸 값(H1)
    d.student = { ...latest };
    S.form = form; S.conflict = null;
    void save();
  };
  return html`<div class="callout al-in" role="alert" data-testid="stu-conflict" style="margin-bottom:var(--sp-3)"><div>
    <p style="margin:0 0 var(--sp-2)"><b>${conflictMsg}</b> 내가 고친 칸은 아직 저장되지 않았습니다. 아래 두 가지 중에서 고르세요.</p>
    <ul style="margin:0 0 var(--sp-3);padding-left:var(--sp-4)">
      ${latest.status === base.status ? nothing : html`<li data-testid="stu-conflict-status"><b>${latest.status === "active" ? "다른 분이 이 학생을 명단에 다시 넣었습니다." : "다른 분이 이 학생을 명단에서 뺐습니다."}</b> ${latest.status === "active" ? "" : "여기서 저장해도 명단에서 뺀 채로 있습니다."}${latest.updated_by ? html` <span class="note">(${who(app, latest.updated_by, latest.updated_by_name)})</span>` : nothing}</li>`}
      ${theirs.map((k) => html`<li>다른 분이 바꾼 칸 — ${COL_KO[k]}: ${val(k, base[k])} → <b>${val(k, latest[k])}</b>${latest.updated_by ? html` <span class="note">(${who(app, latest.updated_by, latest.updated_by_name)})</span>` : nothing}</li>`)}
      ${mine.map((k) => html`<li>내가 고친 칸 — ${COL_KO[k]}: <b>${val(k, S.form?.[k])}</b></li>`)}
    </ul>
    <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;align-items:center">
      <button class="btn" @click=${() => void takeLatest()}>다른 분 내용으로 (내 것 버림)</button>
      <button class="btn" @click=${keepMine}>내가 고친 칸만 내 내용으로</button>
      <span class="note">내가 고치지 않은 칸은 어느 쪽을 눌러도 다른 분 내용이 됩니다.</span>
    </div></div></div>`;
}

/** [정보 고치기] 창의 학생 정보 칸. busy = 저장 응답을 기다리는 중(칸 막음) · submit = 저장 ·
 *  edit = 칸을 고칠 때마다. 한 줄 칸의 Enter 가 저장(L1 — 메모 여러 줄 칸의 Enter 는 줄바꿈 그대로) */
interface FieldOpt { ro?: boolean; busy: boolean; submit?: () => void; edit?: () => void; redraw?: () => void }
/** 학년 고르기에서 '그 밖(입학 연도 직접)'을 고른 창(그 칸 묶음) — 숫자 칸을 연 채로 둔다 */
const typed = new WeakSet<object>();
/** 저장된 입학 연도 → 등록 창의 학년 값('' = 모름, 'x' = 고르기 범위 밖 — 고·졸업 등). 학년 셈은 grade.ts 한 곳(3월 기준) */
function gradeKey(e: unknown): string {
  if (e == null || String(e).trim() === "") return "";
  const n = Number(e), y = gradeYear();
  return GRADES.find(([k]) => k && entryOf(k, y) === n)?.[0] ?? "x";
}
function fields(app: App, f: Partial<Student>, o: FieldOpt): TemplateResult {
  const ro = !!o.ro, busy = o.busy;
  const set = (k: keyof Student) => (e: Event) => { (f as Record<string, unknown>)[k] = (e.target as HTMLInputElement).value; o.edit?.(); };
  const off = ro || busy;
  const cens = myCenters(app, "students");
  const cn = cnOf(app);
  const enter = (e: KeyboardEvent) => {
    if (!o.submit || e.key !== "Enter" || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault(); o.submit();
  };
  // 센터가 하나뿐이면 고르기 없이 보여 주기만(작업공간 B). 새 학생은 그 센터로 정해져 있고, 표시는 저장될 값(f.center_id) 그대로.
  const center = centersOf(app).length <= 1
    ? html`<label class="fld"><span>센터</span><input aria-label="센터" .value=${live(cn(f.center_id ?? null))} disabled></label>`
    : html`<label class="fld"><span>센터</span><select name="center_id" ?disabled=${off} @change=${set("center_id")}>
        ${cens.length === centersOf(app).length ? html`<option value="" .selected=${live(f.center_id == null || String(f.center_id) === "")}>(센터 없음)</option>` : nothing}
        ${cens.map((c) => html`<option value=${String(c.id)} .selected=${live(String(f.center_id ?? "") === String(c.id))}>${c.name}</option>`)}</select></label>`;
  // 학년: 등록 창과 같은 고르기(저장 값은 그대로 중1 입학 연도 — 둘러보기 3). 고·졸업처럼 고르기 밖이면 '그 밖' + 입학 연도 칸
  const gk = typed.has(f) ? "x" : gradeKey(f.entry_year);
  const onGrade = (e: Event) => {
    const v = (e.target as HTMLSelectElement).value;
    if (v === "x") typed.add(f); else { typed.delete(f); (f as Record<string, unknown>).entry_year = v ? entryOf(v, gradeYear()) : null; }
    o.edit?.(); o.redraw?.();
  };
  const grade = html`<label class="fld"><span>학년 <small class="note">${gradeYear()}년 3월부터 셈</small></span><select class="sel" aria-label="학년" ?disabled=${off} @change=${onGrade}>
        ${GRADES.map(([v, t]) => html`<option value=${v} .selected=${live(gk === v)}>${t}</option>`)}<option value="x" .selected=${live(gk === "x")}>그 밖(입학 연도 직접)</option></select></label>
      ${gk === "x" ? html`<label class="fld"><span>중1 입학 연도</span><input name="entry_year" type="number" min="2000" max="2100" .value=${live(f.entry_year == null ? "" : String(f.entry_year))} ?disabled=${ro} ?readonly=${busy} @input=${set("entry_year")}></label>` : nothing}`;
  return html`<form class="form" @keydown=${enter} @submit=${(e: Event) => { e.preventDefault(); o.submit?.(); }}>
      <label class="fld"><span>이름</span><input name="name" required data-max="40" .value=${live(String(f.name ?? ""))} ?disabled=${ro} ?readonly=${busy} @input=${set("name")}></label>
      <label class="fld"><span>같은 이름 구별 번호 <small class="note">작은 수부터 (1) · (2)로 보임</small></span><input name="name_no" type="number" min="0" max="99" .value=${live(String(f.name_no ?? 0))} ?disabled=${ro} ?readonly=${busy} @input=${set("name_no")}></label>
      ${center}
      <label class="fld"><span>학교</span><input name="school_name" data-max="40" .value=${live(String(f.school_name ?? ""))} ?disabled=${ro} ?readonly=${busy} @input=${set("school_name")}></label>
      ${grade}
      <label class="fld"><span>학생 연락처</span><input name="student_phone" type="tel" placeholder="010-0000-0000" data-max="30" .value=${live(String(f.student_phone ?? ""))} ?disabled=${ro} ?readonly=${busy} @input=${set("student_phone")}></label>
      <label class="fld"><span>학부모 연락처</span><input name="parent_phone" type="tel" placeholder="010-0000-0000" data-max="30" .value=${live(String(f.parent_phone ?? ""))} ?disabled=${ro} ?readonly=${busy} @input=${set("parent_phone")}></label>
      <label class="fld full"><span>메모</span><textarea ${grow()} name="memo" data-max="2000" .value=${live(String(f.memo ?? ""))} ?disabled=${ro} ?readonly=${busy} @input=${set("memo")}></textarea></label>
    </form>`;
}
