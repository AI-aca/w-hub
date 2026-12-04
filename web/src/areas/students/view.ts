// 학생: 왼쪽 = 구분(와이즈만)·범위(센터)·검색·명단, 오른쪽 = 한 학생(기본 정보·구분·성적·수업·입시·변경 기록)
// 와이즈만은 처음 열면 고른 구분의 지금 학생만 보인다(57번 5절). 검색은 구분과 상관없이 명부 전체에서 찾는다.
// 센터가 하나뿐인 작업공간(연세국제)은 센터 고르기를 보이지 않는다(57번 4절).
// 수강 중(0015): 두 작업공간 모두 처음에는 수강 중 학생만. 수강 안 함은 '찾을 때만' 고르기·검색으로. 표에서 여러 명 골라 한꺼번에 바꾼다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { go, href } from "../../shared/core/route";
import { ask, errMsg, toast, ymd, ymdhm } from "../../shared/ui/ui";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App, View } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { head } from "../../shell/layout";
import { countPicks, enrollSelect, firstPick, inPick, isEnrolled, leftChip, type Pick, pickLabel, pickSelect, savedPick, savePick, trackCard, trackChips, type TrackDetail, type TrackRow } from "./tracks";

interface Row extends TrackRow { id: string; name: string; name_no: number; center_id: number | null; school_name: string; entry_year: number | null; status: string; updated_at: string }
interface Student extends Row { student_phone: string; parent_phone: string; memo: string; ver: number; created_at: string; created_by: string; updated_by: string }
interface Detail { student: Student; aliases: { source: string; source_key: string }[]; history: { at: string; email: string; action: string; detail: Record<string, unknown> }[]; tracks: TrackDetail | null }

const S = {
  ws: "", rows: [] as Row[], loaded: false, loading: false, err: "",
  center: "", q: "", archived: false,
  tracked: false, pick: "" as Pick | "", trackBusy: false,
  sel: new Set<string>(), enrollBusy: false,
  tbl: { sort: "name", desc: false } as TableState,
  detailId: "", detail: null as Detail | null, form: null as Partial<Student> | null, saving: false,
};

async function loadList(app: App): Promise<void> {
  S.loading = true;
  try {
    const r = await api<{ rows: Row[]; counts: Record<string, number> | null }>("studentList", { include_archived: S.archived });
    S.rows = r.rows;
    S.tracked = r.counts != null;
    if (S.tracked && !S.pick) S.pick = savedPick(app.me.user.email, app.ws) || firstPick(countPicks(S.rows));
    if (!S.tracked && !S.pick) S.pick = "cur";
    const ids = new Set(S.rows.map((r) => r.id));
    for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
    S.loaded = true; S.err = "";
  } catch (e) { S.err = errMsg(e); }
  S.loading = false;
  app.redraw();
}
async function loadDetail(app: App, id: string): Promise<void> {
  S.detailId = id; S.detail = null;
  try {
    S.detail = await api<Detail>("studentGet", { id });
    S.form = { ...S.detail.student };
  } catch (e) { toast(errMsg(e), "bad"); go(app.ws, "students"); }
  app.redraw();
}

const label = (r: Row) => r.name + (r.name_no ? ` (${r.name_no})` : "");
const byCenter = (r: Row) => !S.center || String(r.center_id ?? "") === S.center;

/** 검색어가 있으면 구분과 상관없이 전체에서, 없으면 고른 구분만 */
function filtered(): Row[] {
  const q = S.q.trim();
  if (q) return S.rows.filter((r) => byCenter(r) && (r.name.includes(q) || r.school_name.includes(q)));
  return S.rows.filter((r) => byCenter(r) && (!S.pick || inPick(r, S.pick)));
}

export function studentsView(app: App): View {
  if (S.ws !== app.ws) Object.assign(S, { ws: app.ws, rows: [], loaded: false, center: "", q: "", pick: "", tracked: false, detailId: "", detail: null, form: null, sel: new Set<string>() });
  if (!S.loaded && !S.loading && !S.err) void loadList(app);
  const sel = app.route.parts[0] ?? "";
  if (sel && sel !== "new" && sel !== S.detailId) void loadDetail(app, sel);
  if (sel === "new" && S.detailId !== "new") { S.detailId = "new"; S.detail = null; S.form = { name: "", name_no: 0, center_id: myCenters(app, "students")[0]?.id ?? null, school_name: "", entry_year: null, student_phone: "", parent_phone: "", memo: "" }; }
  if (!sel) { S.detailId = ""; S.detail = null; }

  const cens = myCenters(app, "students");
  const oneCenter = centersOf(app).length <= 1;
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
  const list = filtered();
  const searching = !!S.q.trim();
  const pick = S.pick || "all";
  const grp = searching ? `검색 결과 ${list.length}명 (${S.tracked ? "구분" : "수강"}과 상관없이)` : `${pickLabel(pick)} ${list.length}명`;
  const onPick = (p: Pick) => { S.pick = p; if (S.tracked) savePick(app.me.user.email, app.ws, p); app.redraw(); };
  const side = html`
    <div class="s1">
      ${S.tracked ? pickSelect(pick, countPicks(S.rows.filter(byCenter)), onPick) : enrollSelect(pick, countPicks(S.rows.filter(byCenter)), onPick)}
      ${oneCenter ? nothing : html`<div class="lab">센터</div>
      <select class="sel" aria-label="센터" .value=${S.center} @change=${(e: Event) => { S.center = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="">${cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"}</option>
        ${cens.map((c) => html`<option value=${String(c.id)}>${c.name}</option>`)}
      </select>`}
      <input class="sel" type="search" placeholder="이름·학교 검색(전체에서)" aria-label="학생 검색" .value=${S.q} @input=${(e: Event) => { S.q = (e.target as HTMLInputElement).value; app.redraw(); }}>
    </div>
    <div class="s2" aria-label="학생 명단">
      <div class="grp">${grp}</div>
      ${list.slice(0, 400).map((r) => html`<a class="item ${r.id === sel ? "on" : ""}" href=${href(app.ws, "students", r.id)}>
        ${label(r)}${S.tracked ? trackChips(r, true, searching) : nothing}${leftChip(r)}${r.status === "archived" ? html`<span class="chip">보관</span>` : nothing}<small>${r.school_name || cn(r.center_id)}</small></a>`)}
      ${list.length > 400 ? html`<div class="note" style="padding:8px">앞의 400명만 보입니다. 검색으로 좁혀 주세요.</div>` : nothing}
      ${S.tracked && !searching && S.loaded && !list.length ? html`<div class="note" style="padding:8px">${pick === "naesin" ? "5단계(내신) 자료가 들어오면 보입니다." : "이 구분의 지금 학생이 없습니다. 다른 학생은 검색하거나 '구분 없음'·'수강 안 함'·'전체'를 고르세요."}</div>` : nothing}
    </div>
    <div class="s3">
      ${can(app, "students", "editor") ? html`<a class="btn pri wide" href=${href(app.ws, "students", "new")}>+ 학생 등록</a>` : nothing}
      <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${S.archived}
        @change=${(e: Event) => { S.archived = (e.target as HTMLInputElement).checked; void loadList(app); }}>보관한 학생도 보기</label>
    </div>`;

  let main: TemplateResult;
  if (S.err) main = html`${head({ title: "학생" })}<div class="content"><div class="empty">${S.err}</div></div>`;
  else if (!sel) main = listMain(app, list, cn, searching ? "검색 결과" : pickLabel(pick));
  else if (sel === "new") main = formMain(app, null);
  else if (!S.detail) main = html`<div class="loading">불러오는 중…</div>`;
  else main = detailMain(app, cn);
  return { side, main };
}

function listMain(app: App, list: Row[], cn: (id: number | null) => string, what: string): TemplateResult {
  const ed = can(app, "students", "editor");
  // 여러 명 고르기: 지금 보이는 줄 가운데 고른 학생만(구분·검색을 바꾸면 안 보이는 학생은 빠진다)
  const picked = list.filter((r) => S.sel.has(r.id));
  const tick = (r: Row) => html`<input type="checkbox" aria-label=${`${label(r)} 고르기`} .checked=${live(S.sel.has(r.id))}
    @click=${(e: Event) => e.stopPropagation()} @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) S.sel.add(r.id); else S.sel.delete(r.id); app.redraw(); }}>`;
  const cols: Col<Row>[] = [
    ...(ed ? [{ key: "pick", label: "고름", value: (r: Row) => (S.sel.has(r.id) ? 0 : 1), cell: tick } as Col<Row>] : []),
    { key: "name", label: "이름", value: label, cell: (r) => html`<b>${label(r)}</b>${leftChip(r)}` },
    ...(S.tracked ? [{ key: "tracks", label: "구분", value: (r: Row) => (r.tracks ?? []).join(","), cell: (r: Row) => html`${trackChips(r, false, true)}` } as Col<Row>] : []),
    { key: "center", label: "센터", value: (r) => cn(r.center_id) },
    { key: "school", label: "학교", value: (r) => r.school_name },
    { key: "entry", label: "중1 입학", value: (r) => r.entry_year, num: true },
    { key: "upd", label: "마지막 수정", value: (r) => r.updated_at, cell: (r) => ymd(r.updated_at) },
  ];
  return html`${head({ title: "학생", chips: html`${what ? html`<span class="chip info">${what}</span>` : nothing}<span class="chip">${list.length}명</span>` })}
    <div class="content">${ed && list.length ? bulkBar(app, list, picked) : nothing}<div class="card" style="overflow:auto">
      ${S.loading && !S.loaded ? html`<div class="loading">불러오는 중…</div>` : table(list, cols, S.tbl, { redraw: app.redraw, onRow: (r) => go(app.ws, "students", r.id), empty: "학생이 없습니다." })}
    </div></div>`;
}

/** 표 위 '여러 명 한꺼번에': 보이는 학생 모두 고르기·고름 지우기·수강 끝냄·다시 수강 */
function bulkBar(app: App, list: Row[], picked: Row[]): TemplateResult {
  const n = picked.length;
  const live2 = list.filter((r) => r.status === "active");
  return html`<div class="card" style="margin-bottom:8px" aria-label="여러 명 한꺼번에"><div class="cb" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <b>${n}명 고름</b>
    <button class="btn sm" @click=${() => { for (const r of live2) S.sel.add(r.id); app.redraw(); }}>보이는 학생 모두 고르기(${live2.length})</button>
    ${n ? html`<button class="btn sm" @click=${() => { S.sel.clear(); app.redraw(); }}>고름 지우기</button>` : nothing}
    <span class="sp" style="flex:1"></span>
    <button class="btn sm" ?disabled=${!n || S.enrollBusy} @click=${() => setEnrolled(app, picked, false)}>수강 끝냄</button>
    <button class="btn sm" ?disabled=${!n || S.enrollBusy} @click=${() => setEnrolled(app, picked, true)}>다시 수강</button>
    <span class="note" style="flex-basis:100%">수강 끝냄 = 그만둔 학생. 지우지 않고 처음 화면에서만 빠집니다(검색·'수강 안 함'으로 찾음). 수업 반·성적은 그대로입니다.</span>
  </div></div>`;
}

async function setEnrolled(app: App, rows: Row[], enrolled: boolean): Promise<void> {
  if (S.enrollBusy || !rows.length) return;
  const who = rows.length === 1 ? `${label(rows[0])} 학생` : `${rows.length}명`;
  if (!enrolled && !(await ask("수강 끝냄", `${who}을(를) 수강 안 함으로 바꿀까요? 지우지 않고 처음 화면에서만 빠집니다. 수업 반·성적은 그대로입니다.`, "수강 끝냄"))) return;
  S.enrollBusy = true; app.redraw();
  try {
    const r = await api<{ changed: number; same: number }>("studentEnroll", { ids: rows.map((x) => x.id), enrolled });
    toast(`${enrolled ? "수강 중" : "수강 안 함"}으로 ${r.changed}명 바꿨습니다.${r.same ? ` (이미 그 상태 ${r.same}명)` : ""}`, "ok");
    S.sel.clear();
    await loadList(app);
    if (S.detailId && rows.some((x) => x.id === S.detailId)) await loadDetail(app, S.detailId);
  } catch (e) { toast(errMsg(e), "bad"); }
  S.enrollBusy = false; app.redraw();
}

function detailMain(app: App, cn: (id: number | null) => string): TemplateResult {
  const d = S.detail!;
  const s = d.student;
  const tab = app.route.parts[1] ?? "info";
  const base = (t: string) => href(app.ws, "students", s.id, t);
  const isWeiz = app.ws === "weiz";
  const tabs = [
    { key: "info", label: "기본 정보", href: base("info") },
    { key: "scores", label: "성적", off: true },
    ...(isWeiz ? [{ key: "class", label: "수업", off: true }] : []),
    { key: "admission", label: "입시", off: true },
    { key: "history", label: "변경 기록", href: base("history") },
  ];
  const tracks = d.tracks
    ? trackCard(d.tracks, {
      studentId: s.id, admin: can(app, "students", "admin"), busy: S.trackBusy,
      setBusy: (b) => { S.trackBusy = b; app.redraw(); },
      done: (t) => { d.tracks = t; void loadList(app); void loadDetail(app, s.id); },
    })
    : nothing;
  const body = tab === "history"
    ? html`<div class="card"><div class="cb">${d.history.length ? html`<ul class="tl">${d.history.map((h) => html`<li><div class="d">${ymdhm(h.at)}</div>
        <div class="t"><b>${h.action}</b> · ${h.email}${h.detail.changes ? html`<div class="note">${Object.entries(h.detail.changes as Record<string, [unknown, unknown]>).map(([k, [a, b]]) => html`${k}: ${String(a ?? "") || "(없음)"} → ${String(b ?? "") || "(없음)"}<br>`)}</div>` : nothing}</div></li>`)}</ul>` : html`<div class="empty">기록이 없습니다.</div>`}</div></div>`
    : html`${tracks}${formBody(app, s)}`;
  return html`${head({
    crumb: `학생 › ${cn(s.center_id)}`,
    title: html`${label(s)}`,
    chips: html`${d.tracks ? trackChips({ tracks: d.tracks.list, status: s.status, enrolled: s.enrolled }, false, true) : nothing}${leftChip(s)}${s.school_name ? html`<span class="chip">${s.school_name}</span>` : nothing}${s.status === "archived" ? html`<span class="chip warn">보관됨</span>` : nothing}`,
    actions: can(app, "students", "editor") ? html`
      ${can(app, "students", "editor") && s.status === "active" ? html`<button class="btn sm" ?disabled=${S.enrollBusy} @click=${() => setEnrolled(app, [s], !isEnrolled(s))}>${isEnrolled(s) ? "수강 끝냄" : "다시 수강"}</button>` : nothing}
      ${can(app, "students", "admin") ? html`<button class="btn sm" @click=${() => archive(app, s, s.status !== "archived")}>${s.status === "archived" ? "보관 해제" : "보관"}</button>` : nothing}` : undefined,
    tabs, tab,
  })}<div class="content">${body}</div>`;
}

function formMain(app: App, _s: Student | null): TemplateResult {
  return html`${head({ crumb: "학생", title: "학생 등록" })}<div class="content">${formBody(app, null)}</div>`;
}

function formBody(app: App, s: Student | null): TemplateResult {
  const f = S.form ?? {};
  const ro = !can(app, "students", "editor");
  const set = (k: keyof Student) => (e: Event) => { (f as Record<string, unknown>)[k] = (e.target as HTMLInputElement).value; };
  const cens = myCenters(app, "students");
  // 센터가 하나뿐이면 고르기 없이 보여 주기만(연세국제). 새 학생은 그 센터로 정해져 있고, 표시는 저장될 값(f.center_id) 그대로.
  const center = centersOf(app).length <= 1
    ? html`<label class="fld"><span>센터</span><input aria-label="센터" .value=${live(centersOf(app).find((c) => c.id === f.center_id)?.name ?? "(센터 없음)")} disabled></label>`
    : html`<label class="fld"><span>센터</span><select name="center_id" ?disabled=${ro} @change=${set("center_id")}>
        ${cens.length === centersOf(app).length ? html`<option value="" ?selected=${f.center_id == null}>(센터 없음)</option>` : nothing}
        ${cens.map((c) => html`<option value=${String(c.id)} ?selected=${f.center_id === c.id}>${c.name}</option>`)}</select></label>`;
  return html`<div class="card" style="max-width:820px"><div class="cb">
    <form class="form" @submit=${(e: Event) => { e.preventDefault(); void save(app, s); }}>
      <label class="fld"><span>이름</span><input name="name" required maxlength="40" .value=${live(f.name ?? "")} ?disabled=${ro} @input=${set("name")}></label>
      <label class="fld"><span>동명 번호 <small class="note">같은 이름이 있을 때만</small></span><input name="name_no" type="number" min="0" max="99" .value=${live(String(f.name_no ?? 0))} ?disabled=${ro} @input=${set("name_no")}></label>
      ${center}
      <label class="fld"><span>학교</span><input name="school_name" maxlength="40" .value=${live(f.school_name ?? "")} ?disabled=${ro} @input=${set("school_name")}></label>
      <label class="fld"><span>중1 입학 연도</span><input name="entry_year" type="number" min="2000" max="2100" .value=${live(f.entry_year == null ? "" : String(f.entry_year))} ?disabled=${ro} @input=${set("entry_year")}></label>
      <div></div>
      <label class="fld"><span>학생 연락처</span><input name="student_phone" maxlength="30" .value=${live(f.student_phone ?? "")} ?disabled=${ro} @input=${set("student_phone")}></label>
      <label class="fld"><span>학부모 연락처</span><input name="parent_phone" maxlength="30" .value=${live(f.parent_phone ?? "")} ?disabled=${ro} @input=${set("parent_phone")}></label>
      <label class="fld full"><span>메모</span><textarea name="memo" maxlength="2000" .value=${live(f.memo ?? "")} ?disabled=${ro} @input=${set("memo")}></textarea></label>
      ${ro ? nothing : html`<div class="full" style="display:flex;gap:8px;align-items:center">
        <button class="btn pri" type="submit" ?disabled=${S.saving}>${S.saving ? "저장 중…" : "저장"}</button>
        ${s ? html`<span class="note">마지막 수정 ${ymdhm(s.updated_at)} · ${s.updated_by}</span>` : html`<a class="btn" href=${href(app.ws, "students")}>취소</a>`}</div>`}
    </form></div></div>`;
}

async function save(app: App, s: Student | null): Promise<void> {
  if (S.saving) return;
  S.saving = true; app.redraw();
  try {
    const r = await api<{ id: string }>("studentSave", { ...S.form, id: s?.id, ver: s?.ver });
    await loadList(app);
    // 새로 등록한 학생은 지금 구분이 없어(수강 등록·입시 관리 등록 전) 고른 구분 명단에 안 보인다.
    // 헷갈리지 않게 이번만 '구분 없음' 명단으로 넘기고 알린다(고른 구분 기억은 바꾸지 않음).
    const row = S.rows.find((x) => x.id === r.id);
    if (!s && S.tracked && S.pick && row && !S.q.trim() && !inPick(row, S.pick)) {
      S.pick = "none";
      toast("등록했습니다. 새 학생은 수강 등록 전까지 '구분 없음' 명단에 있어 명단을 '구분 없음'으로 바꿨습니다.", "ok");
    } else toast("저장했습니다.", "ok");
    S.detailId = "";
    go(app.ws, "students", r.id);
  } catch (e) { toast(errMsg(e), "bad"); }
  S.saving = false; app.redraw();
}

async function archive(app: App, s: Student, archived: boolean): Promise<void> {
  if (archived && !(await ask("학생 보관", `${s.name} 학생을 보관할까요? 성적·기록은 그대로 남고 명단에서만 빠집니다.`, "보관"))) return;
  try {
    await api("studentArchive", { id: s.id, archived });
    toast(archived ? "보관했습니다." : "보관을 해제했습니다.", "ok");
    await loadList(app);
    await loadDetail(app, s.id);
  } catch (e) { toast(errMsg(e), "bad"); }
}
