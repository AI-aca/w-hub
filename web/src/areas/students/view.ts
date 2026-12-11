// 학생(화면 하나라 왼쪽 목록 없음, docs/화면_기준.md 3-0): 조건 줄 = 연도·구분(작업공간 A)·센터·검색·보관 학생, 본문 = 학생 표.
// 한 학생을 열면(#/…/students/<id>) 왼쪽 = [목록으로] + 같은 조건의 학생 명단(찾기 칸), 본문 = 그 학생(기본 정보·구분·변경 기록).
// 고른 조건은 주소(?y=&k=&c=&q=&ar=)에 남아 목록 ↔ 학생을 오가도 이어진다.
// 연도(두 작업공간 같음, 설계 60번): 처음에는 올해 학생. 지난 해·연도 없음·전체는 고를 때만. 검색은 연도·구분과 상관없이 명부 전체에서 찾는다.
// 구분은 명단·표·건수·학생 상세 머리·구분 카드 머리 모두 '고른 연도의 구분' 한 가지로 보인다(검수 M-3).
// 센터가 하나뿐인 작업공간(작업공간 B)은 센터 고르기를 보이지 않는다(57번 4절).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { go, href, markQ, qChanged, withQ } from "../../shared/core/route";
import { ask, errMsg, nw, personName, toast, ymd, ymdhm } from "../../shared/ui/ui";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App, View } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { cf, condBar, head } from "../../shell/layout";
import { bulkForm } from "./bulkadd";
import { countPicks, countYears, firstPick, firstYear, inPick, inYear, lastYear, type Pick, pickLabel, pickSelect, savedPick, savePick, thisYear, type Track, trackCard, trackChips, type TrackDetail, tracksIn, type TrackRow, yearLabel, type YearPick, yearsCard, yearSelect, yearTrackChips } from "./tracks";
import { grow } from "../../shared/ui/textbox";

interface Row extends TrackRow { id: string; name: string; name_no: number; center_id: number | null; school_name: string; entry_year: number | null; status: string; updated_at: string }
/** updated_by_name: 서버가 아직 주지 않는 칸(이름). 생기면 이메일 대신 이름이 보인다(보고서 — 서버 변경은 총괄) */
interface Student extends Row { student_phone: string; parent_phone: string; memo: string; ver: number; created_at: string; created_by: string; updated_by: string; updated_by_name?: string }
interface Detail { student: Student; aliases: { source: string; source_key: string }[]; history: { at: string; email: string; name?: string; action: string; detail: Record<string, unknown> }[]; years?: Record<string, Track[]>; tracks: TrackDetail | null }

const S = {
  ws: "", rows: [] as Row[], loaded: false, loading: false, err: "",
  center: "", q: "", archived: false, find: "",
  tracked: false, pick: "" as Pick | "", trackBusy: false,
  year: "" as YearPick, yearNote: "",
  tbl: { sort: "name", desc: false } as TableState,
  detailId: "", detail: null as Detail | null, form: null as Partial<Student> | null, saving: false,
};

async function loadList(app: App): Promise<void> {
  S.loading = true;
  try {
    const r = await api<{ rows: Row[]; counts: Record<string, number> | null }>("studentList", { include_archived: S.archived });
    S.rows = r.rows;
    S.tracked = r.counts != null;
    if (!S.year) ({ year: S.year, note: S.yearNote } = firstYear(countYears(S.rows)));
    if (S.tracked && !S.pick) S.pick = savedPick(app.me.user.email, app.ws) || firstPick(countPicks(inYearRows(S.rows)));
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
/** 고른 연도의 학생만, 구분은 그 연도의 구분으로 바꿔서(구분 건수·명단·표가 모두 같은 값을 씀) */
const inYearRows = (rows: Row[]): Row[] => rows.filter((r) => inYear(r, S.year)).map((r) => ({ ...r, tracks: tracksIn(r, S.year) }));

/** 주소 조건 ↔ 상태(y 연도 · k 구분 · c 센터 · q 검색 · ar 보관 학생도) */
const qOf = () => ({ y: S.year, k: S.pick, c: S.center, q: S.q.trim(), ar: S.archived ? 1 : 0 });
function applyQ(app: App, q: Record<string, string>): void {
  if (!S.loaded || !Object.keys(q).length || !qChanged("students", q)) return;
  if (q.y) S.year = q.y as YearPick;
  if (q.k && S.tracked) S.pick = q.k as Pick;
  S.center = q.c ?? "";
  S.q = q.q ?? "";
  if ((q.ar === "1") !== S.archived) { S.archived = q.ar === "1"; void loadList(app); }
}
const toList = (app: App) => withQ(href(app.ws, "students"), qOf());
const toOne = (app: App, id: string, ...more: string[]) => withQ(href(app.ws, "students", id, ...more), qOf());

/** 검색어가 있으면 연도·구분과 상관없이 전체에서, 없으면 고른 연도 안의 고른 구분만 */
function filtered(): Row[] {
  const q = S.q.trim();
  if (q) return S.rows.filter((r) => byCenter(r) && (r.name.includes(q) || r.school_name.includes(q))).map((r) => ({ ...r, tracks: tracksIn(r, S.year) }));
  return inYearRows(S.rows.filter(byCenter)).filter((r) => !S.tracked || !S.pick || inPick(r, S.pick));
}

export function studentsView(app: App): View {
  if (S.ws !== app.ws) Object.assign(S, { ws: app.ws, rows: [], loaded: false, center: "", q: "", pick: "", year: "", yearNote: "", tracked: false, detailId: "", detail: null, form: null });
  if (!S.loaded && !S.loading && !S.err) void loadList(app);
  const sel = app.route.parts[0] ?? "";
  if (sel && sel !== "new" && sel !== S.detailId) void loadDetail(app, sel);
  if (sel === "new" && S.detailId !== "new") { S.detailId = "new"; S.detail = null; S.form = { name: "", name_no: 0, center_id: myCenters(app, "students")[0]?.id ?? null, school_name: "", entry_year: null, student_phone: "", parent_phone: "", memo: "" }; }
  if (!sel) { S.detailId = ""; S.detail = null; }
  applyQ(app, app.route.q);

  const cens = myCenters(app, "students");
  const oneCenter = centersOf(app).length <= 1;
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
  const list = filtered();
  const searching = !!S.q.trim();
  const pick = S.pick || "all";
  // 명단이 비었을 때: 그 연도에 학생은 있는데 고른 구분에만 없으면 그렇게 알린다(예: '연도 없음'은 구분이 없는 새 학생뿐이라 '실전특강'으로는 0명)
  const pc = countPicks(inYearRows(S.rows.filter(byCenter)), S.archived);
  const emptyMsg = S.tracked && pick !== "all" && pc.all > 0
    ? `'${yearLabel(S.year)}' 명단에 '${pickLabel(pick)}' 학생이 없습니다. 위 구분을 '${pc.all === pc.none ? "구분 없음" : "전체"}'(으)로 바꾸면 ${pc.all}명이 보입니다.`
    : S.tracked && pick === "naesin" ? "이 연도에 내신 성적이 있는 학생이 없습니다. 다른 연도를 고르거나 검색하세요." : "이 연도에는 학생이 없습니다. 다른 연도·'전체'를 고르거나 검색하세요.";
  const grp = searching ? `검색 결과 ${list.length}명 (연도·구분과 상관없이)` : !S.tracked ? `${yearLabel(S.year)} 학생 ${list.length}명` : `${yearLabel(S.year)} · ${pickLabel(pick)} ${list.length}명`;
  const redraw = () => { markQ("students", qOf()); app.redraw(); };
  const cond = condBar(app, { summary: [searching ? `검색: ${S.q.trim()}` : yearLabel(S.year), S.tracked && !searching ? pickLabel(pick) : "", oneCenter ? "" : cens.find((c) => String(c.id) === S.center)?.name ?? "", S.archived ? "보관 포함" : ""].filter(Boolean).join(" · "), body: html`
    ${cf(yearSelect(S.year, countYears(S.rows.filter(byCenter), S.archived), (y) => { S.year = y; S.yearNote = ""; redraw(); }))}
    ${S.tracked ? cf(pickSelect(pick, pc, (p) => { S.pick = p; savePick(app.me.user.email, app.ws, p); redraw(); })) : nothing}
    ${oneCenter ? nothing : cf(html`<select class="sel" aria-label="센터" .value=${S.center} @change=${(e: Event) => { S.center = (e.target as HTMLSelectElement).value; redraw(); }}>
        <option value="">${cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"}</option>
        ${cens.map((c) => html`<option value=${String(c.id)}>${c.name}</option>`)}</select>`)}
    ${cf(html`<input class="sel" type="search" placeholder="이름·학교 검색(전체에서)" aria-label="학생 검색" .value=${S.q} @input=${(e: Event) => { S.q = (e.target as HTMLInputElement).value; redraw(); }}>`)}
    ${cf(html`<label class="chk"><input type="checkbox" .checked=${S.archived}
        @change=${(e: Event) => { S.archived = (e.target as HTMLInputElement).checked; markQ("students", qOf()); void loadList(app); }}>보관한 학생도 보기</label>`)}
    ${S.yearNote ? html`<span class="note" role="status">${S.yearNote}</span>` : nothing}` });
  // 한 학생을 열었을 때만 왼쪽 = 목록으로 + 같은 조건의 명단(찾기 칸은 이 명단 안에서만 찾음). 등록 화면은 ← 목록으로만(미리 훑기 ④)
  const f = S.find.trim();
  const near = f ? list.filter((r) => r.name.includes(f) || r.school_name.includes(f)) : list;
  const side = sel === "new" ? html`<div class="s1"><a class="btn wide" href=${toList(app)}>← 목록으로</a></div>` : sel ? html`
    <div class="s1"><a class="btn wide" href=${toList(app)}>← 목록으로</a>
      <input class="sel" type="search" data-find placeholder="명단에서 찾기" aria-label="명단에서 찾기" .value=${S.find} @input=${(e: Event) => { S.find = (e.target as HTMLInputElement).value; app.redraw(); }}></div>
    <nav class="s2" aria-label="학생 명단">
      <div class="grp">${grp}</div>
      ${near.slice(0, 400).map((r) => html`<a class="item stu ${r.id === sel ? "on" : ""}" href=${toOne(app, r.id)} aria-current=${r.id === sel ? "page" : "false"}>
        ${label(r)}${S.tracked && !searching && r.tracks?.length ? html`<span class="tags">${trackChips(r)}</span>` : nothing}${searching ? html`<span class="chip" title="그 학생의 가장 최근 연도">${lastYear(r) ? `${lastYear(r)}년` : "연도 없음"}</span>` : nothing}${r.status === "archived" ? html`<span class="chip">보관</span>` : nothing}<small>${r.school_name || cn(r.center_id)}</small></a>`)}
      ${near.length > 400 ? html`<div class="note side-empty">앞의 400명만 보입니다. 찾기로 좁혀 주세요.</div>` : nothing}
      ${!near.length && S.loaded ? html`<div class="note side-empty">${f ? "찾는 학생이 없습니다." : emptyMsg}</div>` : nothing}
    </nav>` : undefined;
  if (S.loaded) markQ("students", qOf());

  let main: TemplateResult;
  if (S.err) main = html`${head({ title: "학생" })}<div class="content"><div class="empty">${S.err}</div></div>`;
  else if (!sel) main = listMain(app, list, cn, cond, grp, searching ? "학생이 없습니다." : emptyMsg);
  // 주소(#/…/students/new)로 들어와도 입력 권한이 없으면 빈 등록 칸을 보이지 않는다(첫 점검 M13, 서버도 저장을 막음)
  // 한 건 화면(상세·등록)은 목록용 조건 줄을 두지 않는다. 고른 조건은 주소(?…)에 남아 [← 목록으로]·경로로 돌아가면 그대로(미리 훑기 ③④)
  else if (sel === "new") main = can(app, "students", "editor") ? formMain(app)
    : html`${head({ crumb: html`<a href=${toList(app)}>학생</a>`, title: "학생 등록" })}<div class="content"><div class="empty">학생 등록 권한이 없습니다. 원장님께 요청하세요.</div></div>`;
  else if (!S.detail) main = html`<div class="loading">불러오는 중…</div>`;
  else main = detailMain(app, cn); // 고른 연도는 주소에 남아 구분 머리·왼쪽 명단을 정한다
  return { side, main };
}

function listMain(app: App, list: Row[], cn: (id: number | null) => string, cond: TemplateResult, what: string, empty: string): TemplateResult {
  const searching = !!S.q.trim();
  const cols: Col<Row>[] = [
    // 검색 중이면 그 학생의 가장 최근 연도, 보관한 학생은 '보관'(옛 왼쪽 명단에 있던 표시)
    { key: "name", label: "이름", value: label, cell: (r) => html`<b>${label(r)}</b>${searching ? html` <span class="chip" title="그 학생의 가장 최근 연도">${lastYear(r) ? `${lastYear(r)}년` : "연도 없음"}</span>` : nothing}${r.status === "archived" ? html` <span class="chip">보관</span>` : nothing}` },
    ...(S.tracked ? [{ key: "tracks", label: "구분", wrap: true, value: (r: Row) => (r.tracks ?? []).join(","), cell: (r: Row) => html`${trackChips(r, true)}` } as Col<Row>] : []),
    { key: "center", label: "센터", value: (r) => cn(r.center_id) },
    { key: "school", label: "학교", value: (r) => r.school_name },
    { key: "entry", label: "중1 입학", value: (r) => r.entry_year, num: true },
    { key: "upd", label: "마지막 수정", value: (r) => r.updated_at, cell: (r) => nw(ymd(r.updated_at)) },
  ];
  return html`${head({ title: "학생", chips: html`<span class="chip info" data-testid="stu-what">${what}</span>`, cond,
    primary: can(app, "students", "editor") ? html`<a class="btn pri" href=${toOne(app, "new")}>+ 학생 등록</a>` : undefined })}
    <div class="content"><div class="card" style="overflow:auto">
      ${S.loading && !S.loaded ? html`<div class="loading">불러오는 중…</div>` : table(list, cols, S.tbl, { redraw: app.redraw, onRow: (r) => { location.hash = toOne(app, r.id); }, empty })}
    </div></div>`;
}

function detailMain(app: App, cn: (id: number | null) => string): TemplateResult {
  const d = S.detail!;
  const s = d.student;
  const tab = app.route.parts[1] ?? "info";
  const base = (t: string) => toOne(app, s.id, t);
  const tabs = [
    { key: "info", label: "기본 정보", href: base("info") },
    { key: "history", label: "변경 기록", href: base("history") },
  ];
  const yr = S.year || thisYear(), years = d.years ?? {};
  const tracks = d.tracks
    ? trackCard(d.tracks, years, yr, {
      studentId: s.id, admin: can(app, "students", "admin"), busy: S.trackBusy, me: app.me.user,
      setBusy: (b) => { S.trackBusy = b; app.redraw(); },
      done: (t) => { d.tracks = t; void loadList(app); void loadDetail(app, s.id); },
    })
    : yearsCard(years);
  const body = tab === "history"
    ? html`<div class="card"><div class="cb">${d.history.length ? html`<ul class="tl">${d.history.map((h) => html`<li><div class="d">${ymdhm(h.at)}</div>
        <div class="t"><b>${h.action}</b> · ${personName(h.email, h.name, app.me.user)}${h.detail.changes ? html`<div class="note">${Object.entries(h.detail.changes as Record<string, [unknown, unknown]>).map(([k, [a, b]]) => html`${k}: ${String(a ?? "") || "(없음)"} → ${String(b ?? "") || "(없음)"}<br>`)}</div>` : nothing}</div></li>`)}</ul>` : html`<div class="empty">기록이 없습니다.</div>`}</div></div>`
    : html`${tracks}${formBody(app, s)}`;
  return html`${head({
    crumb: html`<a href=${toList(app)}>학생</a>`, // 한 건을 연 화면: 경로 = 목록 화면(눌러서 돌아감), 제목 = 그 학생(화면_기준 3장 3번)
    title: html`${label(s)}`,
    chips: html`${s.center_id != null ? html`<span class="chip">${cn(s.center_id)}</span>` : nothing}${d.tracks ? yearTrackChips(years, yr) : nothing}${s.school_name ? html`<span class="chip">${s.school_name}</span>` : nothing}${s.status === "archived" ? html`<span class="chip warn">보관됨</span>` : nothing}`,
    actions: can(app, "students", "admin") ? html`<button class="btn sm" @click=${() => archive(app, s, s.status !== "archived")}>${s.status === "archived" ? "보관 해제" : "보관"}</button>` : undefined,
    tabs, tab,
  })}<div class="content">${body}</div>`;
}

function formMain(app: App): TemplateResult {
  // 한 명 · 여러 명(원본 생기부분석 '학생 등록(여러 명)' — bulkadd.ts)
  const many = app.route.parts[1] === "many";
  const tabs = [{ key: "one", label: "한 명", href: toOne(app, "new") }, { key: "many", label: "여러 명", href: toOne(app, "new", "many") }];
  return html`${head({ crumb: html`<a href=${toList(app)}>학생</a>`, title: "학생 등록", tabs, tab: many ? "many" : "one" })}<div class="content">${many ? bulkForm(app, (_n, sci, finished) => void bulkDone(app, sci, finished)) : formBody(app, null)}</div>`;
}

/** 여러 명 등록 뒤: 명단을 새로 불러오고, 표가 다 비었으면 명단으로. 입시 등록을 하지 않은 새 학생은 자료가 없어 '연도 없음' 명단으로 넘긴다(한 명 등록과 같음) */
async function bulkDone(app: App, sci: boolean, finished: boolean): Promise<void> {
  await loadList(app);
  if (!finished) return;
  if (!sci && !S.q.trim()) { S.year = "none"; S.yearNote = ""; if (S.tracked) S.pick = "none"; }
  else if (sci && S.tracked) S.pick = "all";
  location.hash = toList(app);
}

function formBody(app: App, s: Student | null): TemplateResult {
  const f = S.form ?? {};
  const ro = !can(app, "students", "editor");
  const set = (k: keyof Student) => (e: Event) => { (f as Record<string, unknown>)[k] = (e.target as HTMLInputElement).value; };
  const cens = myCenters(app, "students");
  // 센터가 하나뿐이면 고르기 없이 보여 주기만(작업공간 B). 새 학생은 그 센터로 정해져 있고, 표시는 저장될 값(f.center_id) 그대로.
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
      <label class="fld full"><span>메모</span><textarea ${grow()} name="memo" maxlength="2000" .value=${live(f.memo ?? "")} ?disabled=${ro} @input=${set("memo")}></textarea></label>
      ${ro ? nothing : html`<div class="full" style="display:flex;gap:8px;align-items:center">
        <button class="btn pri" type="submit" ?disabled=${S.saving}>${S.saving ? "저장 중…" : "저장"}</button>
        ${s ? html`<span class="note">마지막 수정 ${ymdhm(s.updated_at)} · ${personName(s.updated_by, s.updated_by_name, app.me.user)}</span>` : html`<a class="btn" href=${toList(app)}>취소</a>`}</div>`}
    </form></div></div>`;
}

async function save(app: App, s: Student | null): Promise<void> {
  if (S.saving) return;
  S.saving = true; app.redraw();
  try {
    const r = await api<{ id: string }>("studentSave", { ...S.form, id: s?.id, ver: s?.ver });
    await loadList(app);
    // 새로 등록한 학생은 자료가 없어 고른 연도·구분 명단에 안 보인다.
    // 헷갈리지 않게 이번만 '연도 없음'(또는 '전체' 연도에서는 '구분 없음') 명단으로 넘기고 알린다(고른 구분 기억은 바꾸지 않음).
    const row = S.rows.find((x) => x.id === r.id);
    if (!s && row && !S.q.trim() && !inYear(row, S.year)) {
      S.year = "none"; S.yearNote = "";
      if (S.tracked) S.pick = "none";
      toast("등록했습니다. 새 학생은 수업·성적·입시 관리 자료가 생기기 전까지 '연도 없음' 명단에 있어 명단을 '연도 없음'으로 바꿨습니다.", "ok");
    } else if (!s && S.tracked && S.pick && row && !S.q.trim() && !inPick({ ...row, tracks: tracksIn(row, S.year) }, S.pick)) {
      S.pick = "none";
      toast("등록했습니다. 새 학생은 반 등록·입시 관리·내신 자료가 생기기 전까지 구분이 없어 명단을 '구분 없음'으로 바꿨습니다.", "ok");
    } else toast("저장했습니다.", "ok");
    S.detailId = "";
    location.hash = toOne(app, r.id);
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
