// 학생(화면 하나라 왼쪽 목록 없음, docs/화면_기준.md 3-0): 조건 줄 = 연도·구분(작업공간 A)·센터·검색·보관 학생, 본문 = 학생 표.
// 한 학생을 열면 = 학생 한 명 화면(사이트에 하나 — 어느 메뉴에서 열어도 이 화면, 주소 #/…/<켜진 탭의 메뉴>/<학생>, shared/core/sturoute.ts).
//   왼쪽 = [← ○○ 목록] + 처음 연 목록의 명단(한 줄, 칩 없음 — 뼈대 확정 3절, shell/stuslot.ts origin). 학생 목록에서 열었거나 새로 고쳤으면 학생 목록(같은 조건).
//   본문 = 그 학생(detail.ts — 탭 = 위 띠 메뉴).
// 고른 조건은 주소(?y=&k=&c=&q=&ar=)에 남아 목록 ↔ 학생을 오가도 이어진다.
// 연도(두 작업공간 같음, 설계 60번): 처음에는 올해 학생. 지난 해·연도 없음·전체는 고를 때만. 검색은 연도·구분과 상관없이 명부 전체에서 찾는다.
// 구분은 명단·표·건수·학생 상세 머리·구분 카드 머리 모두 '고른 연도의 구분' 한 가지로 보인다(검수 M-3).
// 센터가 하나뿐인 작업공간(작업공간 B)은 센터 고르기를 보이지 않는다(57번 4절).
import { namedAs } from "../../shared/core/same_name";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { markQ, parseRoute, qChanged, replaceHash } from "../../shared/core/route";
import { MENUS } from "../../shared/core/menu";
import { stuTabOf } from "../../shared/core/sturoute";
import { stuSlot, type StuItem } from "../../shell/stuslot";
import { nw, toast, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Col, soleCenter, table } from "../../shared/ui/table";
import type { App, View } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { centerPick, cf, condBar, head } from "../../shell/layout";
import "./sheet"; // 학생 요약 옆 창을 shell/studentreg.ts 자리에 걸어 둔다(다른 메뉴 표의 학생 이름, 항목 117)
import "./regdlg"; // [학생 등록] 창을 shell/studentreg.ts 자리에 걸어 둔다(학생 목록·입시 왼쪽 위 칸·옛 등록 주소가 부름, 항목 117)
import { studentReg } from "../../shell/studentreg";
import { detailMain } from "./detail";
import { stuBack } from "./stutabs";
import { cameBackStale } from "../../shell/fresh";
import { byCenter, centerName, defaultPicks, dropList, inYearRows, label, leaveDetail, LIST, loadDetail, loadList, qOf, refreshSummary, type Row, S, shownIn, staleOne, toList, toOne, toTab } from "./state";
import "../../shared/ui/qchips.css";
import { countPicks, countYears, inPick, TRACKS, TRACKS_SHOWN, lastYear, type Pick, pickLabel, pickSelect, savePick, specialParts, tracksIn, trackChips, yearLabel, type YearPick, yearSelect } from "./tracks";
import { qtip } from "../../shared/ui/qtip";
import { stuName } from "../../shared/ui/stuname";
import { josa } from "../../shared/core/josa";

function applyQ(app: App, q: Record<string, string>, list: boolean): void {
  // 등록 직후 이번만 넘어간 명단(regDone): 조건 없는 목록 주소(위 띠 [학생])로 다시 오면 기본(올해 · 기억한 구분)으로. 그사이 사람이 바꾼 조건은 그대로
  if (list && S.loaded && S.once && !Object.keys(q).length) {
    if (S.once === `${S.year}|${S.pick}`) { defaultPicks(app); markQ("students", qOf()); }
    S.once = "";
  }
  if (!S.loaded || !Object.keys(q).length || !qChanged("students", q)) return;
  if (q.y) S.year = q.y as YearPick;
  // 아는 구분만(예전 주소의 'sci' 등은 무시하고 지금 고른 구분 그대로 — 빈 목록이 되지 않게)
  if (q.k && S.tracked && ([...TRACKS, "none", "all"] as string[]).includes(q.k)) S.pick = q.k as Pick;
  S.center = q.c ?? "";
  S.q = q.q ?? "";
  if ((q.ar === "1") !== S.archived) { S.archived = q.ar === "1"; void loadList(app); }
}

/** 검색어가 있으면 연도·구분과 상관없이 전체에서, 없으면 고른 연도 안의 고른 구분만 */
function filtered(): Row[] {
  const q = S.q.trim();
  // 구분 칩 = 줄에 붙는 해(그 학생의 가장 최근 연도)의 구분 — 고른 연도에 구분이 없는 학생도 칩이 보이게(둘러보기 1)
  if (q) return S.rows.filter((r) => byCenter(r) && (r.name.includes(q) || r.school_name.includes(q) || namedAs(q, r))).map((r) => ({ ...r, tracks: tracksIn(r, lastYear(r) || "none") }));
  return inYearRows(S.rows.filter(byCenter)).filter((r) => !S.tracked || !S.pick || inPick(r, S.pick));
}

export function studentsView(app: App): View {
  if (S.ws !== app.ws) {
    dropList();
    Object.assign(S, { ws: app.ws, rows: [], loaded: false, center: "", q: "", pick: "", year: "", yearNote: "", once: "", tracked: false, detailId: "", detail: null, form: null, conflict: null, saveBusy: false });
  }
  if (!S.loaded && !S.loading && !S.err) void loadList(app);
  else if (!app.route.parts[0] && app.route.menu === "students" && cameBackStale(LIST) && S.loaded && !S.loading) void loadList(app); // 다른 메뉴에서 바꾸고 돌아옴
  stuSlot.changed = (id) => { if (id === S.detailId) void refreshSummary(app, id); };
  const sel = app.route.parts[0] ?? "";
  if (sel && sel !== "new" && (sel !== S.detailId || staleOne())) void loadDetail(app, sel);
  if ((!sel || sel === "new") && S.detailId) leaveDetail();
  // 옛 등록 주소(students/new · students/new/many): 목록 위에 [학생 등록] 창을 그 탭으로 연다(화면은 목록 — 뼈대 9절). 닫으면 목록 주소로
  if (sel === "new") openNewFromUrl(app); else regAt = "";
  // 주소 조건은 학생 메뉴 주소일 때만 읽는다(다른 메뉴의 학생 주소에 붙은 그 메뉴 조건 — 예: 입시 목록의 q 검색 — 이 학생 목록을 바꾸지 않게)
  // 다른 메뉴의 학생 주소는 학생 화면이 만든 주소(표시 sl=1 — state.ts toTab)일 때만 읽는다(#193 검수 3)
  if (app.route.menu === "students" || app.route.q.sl === "1") applyQ(app, app.route.q, !sel);

  const cens = myCenters(app, "students");
  const oneCenter = centersOf(app).length <= 1;
  const cn = (id: number | null) => centerName(app, id);
  const list = filtered();
  const searching = !!S.q.trim();
  const pick = S.pick || "all";
  // 명단이 비었을 때: 그 연도에 학생은 있는데 고른 구분에만 없으면 그렇게 알린다(예: '아직 자료 없음'은 구분이 없는 새 학생뿐이라 '실전특강'으로는 0명)
  const pc = countPicks(inYearRows(S.rows.filter(byCenter)), S.archived);
  const emptyMsg = !S.rows.length ? (can(app, "students", "editor") ? "명단에 학생이 없습니다. 오른쪽 위 [+ 학생 등록]으로 넣으세요." : "명단에 학생이 없습니다. 학생은 입력 권한이 있는 선생님이 넣습니다.")
    : S.tracked && pick !== "all" && pc.all > 0
    ? `'${yearLabel(S.year)}' 명단에 '${pickLabel(pick)}' 학생이 없습니다. 위 구분을 ${josa(`'${pc.all === pc.none ? "구분 없음" : "모든 구분"}'`, "으로")} 바꾸면 ${pc.all}명이 보입니다.`
    : S.tracked && pick === "naesin" ? "이 연도에 내신 성적이 있는 학생이 없습니다. 다른 연도를 고르거나 검색하세요." : "이 연도에는 학생이 없습니다. 다른 연도나 '모든 연도'를 고르거나 검색하세요.";
  // 명단을 받기 전에는 수를 그리지 않는다(전에는 '년 학생 0명'·'2026년(올해) 0'이 불러오는 동안 보였다 — 누름 점검 중간 결과, #161)
  const grp = !S.loaded ? (S.err ? "학생 명단을 받지 못했습니다" : "학생 …") : searching ? `검색 결과 ${list.length}명 (연도·구분과 상관없이)` : S.year === "all" && (!S.tracked || pick === "all") ? `학생 ${list.length}명` : !S.tracked ? `${yearLabel(S.year)} 학생 ${list.length}명` : `${yearLabel(S.year)} · ${pickLabel(pick)} ${list.length}명`;
  const redraw = () => { markQ("students", qOf()); app.redraw(); };
  // 센터는 거름 줄이 아니라 제목 옆(centerPick — 입시 목록과 같은 규칙, 항목 117 점검 1·28): 여럿 보면 고르기, 하나면 이름만. 센터가 하나뿐인 작업공간은 두지 않음
  const center = oneCenter ? undefined : cens.length > 1
    ? centerPick({ name: "", value: S.center, options: [["", cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"], ...cens.map((c): [string, string] => [String(c.id), c.name])],
      onPick: (v) => { S.center = v; redraw(); } })
    : centerPick({ name: cens[0]?.name ?? "" });
  const cond = condBar(app, { center, summary: [searching ? `검색: ${S.q.trim()}` : yearLabel(S.year), S.tracked && !searching ? pickLabel(pick) : "", oneCenter ? "" : cens.find((c) => String(c.id) === S.center)?.name ?? "", S.archived ? "명단에서 뺀 학생 포함" : ""].filter(Boolean).join(" · "), body: html`
    ${cf(yearSelect(S.year, countYears(S.rows.filter(byCenter), S.archived), (y) => { S.year = y; S.yearNote = ""; redraw(); }, S.loaded || (S.err ? "fail" : false)))}
    ${S.tracked ? cf(pickSelect(pick, pc, (p) => { S.pick = p; savePick(app.me.user.email, app.ws, p); redraw(); })) : nothing}
    ${cf(html`<input class="sel" type="search" placeholder="이름 · 학교로 검색" title="이름 · 학교로 검색: 고른 연도 · 구분과 상관없이 모든 학생에서 찾습니다" aria-label="학생 검색" .value=${S.q} @input=${(e: Event) => { S.q = (e.target as HTMLInputElement).value; redraw(); }}>`)}
    ${cf(html`<label class="chk"><input type="checkbox" .checked=${S.archived}
        @change=${(e: Event) => { S.archived = (e.target as HTMLInputElement).checked; markQ("students", qOf()); void loadList(app); }}>명단에서 뺀 학생도 보기</label>`)}
    ${S.yearNote ? html`<span class="note" role="status">${S.yearNote}</span>` : nothing}` });
  // 한 학생을 열었으면 왼쪽 = 처음 연 목록(sideOne)
  const side = sel && sel !== "new" ? sideOne(app, sel, list.map((r) => ({ id: r.id, name: label(r), note: r.school_name || cn(r.center_id), archived: r.status === "archived" })), grp, emptyMsg) : undefined;
  if (S.loaded && app.route.menu === "students") markQ("students", qOf());

  let main: TemplateResult;
  if (S.err) main = html`${head({ title: "학생" })}<div class="content">${failHere(S.err, () => { S.err = ""; app.redraw(); })}</div>`;
  else if (!sel || sel === "new") {
    const more = searching || !S.loaded ? nothing : moreLine(app, pick, pc);
    // 아래 '다른 구분에 N명' 칩 줄이 같은 말을 하므로 표 빈 글은 한 줄만(왼쪽 명단에는 칩 줄이 없어 emptyMsg 그대로)
    main = listMain(app, list, cn, cond, grp, searching ? "학생이 없습니다." : more !== nothing ? "고른 구분에 학생이 없습니다." : emptyMsg, more, pick === "special" && !searching && S.loaded ? specialLine(list) : nothing);
  }
  // 한 건 화면(상세)은 목록용 조건 줄을 두지 않는다. 고른 조건은 주소(?…)에 남아 [← 목록으로]·경로로 돌아가면 그대로(미리 훑기 ③)
  else if (!S.detail && S.detailErr) main = html`${head({ crumb: html`<a href=${toList(app)}>학생</a>`, title: "학생" })}<div class="content">${failHere(S.detailErr, () => void loadDetail(app, sel))}</div>`;
  else if (!S.detail) main = html`<div class="loading">불러오는 중…</div>`;
  else main = detailMain(app); // 고른 연도는 주소에 남아 구분 머리·왼쪽 명단을 정한다
  return { side, main, solo: !side };
}

/** 학생 한 명 화면의 왼쪽: [← ○○ 목록](처음 연 목록으로) + 그 목록의 명단(이름 · 학교 한 줄, 칩 없음). 찾기 칸은 이 명단 안에서만.
 *  명단의 학생을 누르면 지금 켜진 탭 그대로 그 학생으로. own = 학생 목록(같은 조건)의 명단 */
const roster = { hash: "", tag: "" }; // 왼쪽 명단에서 고른 상태('' = 목록 거름 그대로, '*' = 상태 전체, 그 밖 = 칩 열쇠)
function sideOne(app: App, sel: string, own: StuItem[], grp: string, empty: string): TemplateResult {
  const tab = stuTabOf(app.route) ?? "info";
  const o = stuSlot.origin, fromList = !!o && o.menu !== "students";
  const name = fromList ? MENUS.find((m) => m.key === o.menu)?.name ?? "" : "학생";
  // 목록이 거름을 같이 넘겼으면(입시 목록 — stuslot.ts StuListMeta) 명단 위에 상태 고르기 하나(첫 값 = 목록의 거름). 바꾼 값은 이 명단에만(처음 연 목록이 바뀌면 처음 거름으로).
  //   명단 머리는 수만(고르기와 같은 말을 두 번 쓰지 않게, 총괄 msg_13ddb8dc9814 1)
  const meta = fromList && o.list?.all ? o.list : null;
  if (roster.hash !== (o?.hash ?? "")) Object.assign(roster, { hash: o?.hash ?? "", tag: "" });
  const items0 = !meta ? (fromList && o.list ? o.list : own) : roster.tag === "" ? meta : roster.tag === "*" ? meta.all! : meta.all!.filter((r) => r.tags?.includes(roster.tag));
  // 다른 메뉴의 목록이 이름만 넘겼는데 같은 이름이 둘 이상이면 학생 목록의 구별 글(학교 · 센터 · 번호)을 붙인다 — 다른 학생을 고르지 않게
  const twins = new Set(items0.map((r) => r.name).filter((n, i, l) => l.indexOf(n) !== i));
  const items = !twins.size ? items0 : items0.map((r) => { const s = twins.has(r.name) ? S.rows.find((x) => x.id === r.id) : undefined; return s ? { ...r, name: label(s) } : r; });
  const grpLine = !meta ? (fromList && o.list ? `${name} 명단 ${items.length}명` : grp) : `명단 ${items.length}명`;
  const metaBar = meta ? html`<div class="s1 stu-flt">
      <select class="sel" data-roster aria-label="명단 상태" .value=${live(roster.tag)} @change=${(e: Event) => { roster.tag = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="" ?selected=${roster.tag === ""}>${meta.cond ? `${meta.cond}만 보는 중` : "목록에 있던 학생"} · ${meta.length}명</option>
        <option value="*" ?selected=${roster.tag === "*"}>모든 상태 · ${meta.all!.length}명</option>
        ${(meta.tags ?? []).map((t) => html`<option value=${t.key} ?selected=${roster.tag === t.key}>${t.label} · ${meta.all!.filter((r) => r.tags?.includes(t.key)).length}명</option>`)}</select></div>` : nothing;
  // 고른 거름에 지금 학생이 없으면 명단 맨 위에 그 학생 줄을 따로(어디 있는지 잃지 않게, 총괄 msg_13ddb8dc9814 2)
  const cur = meta && !items.some((r) => r.id === sel) ? [...meta.all!, ...meta, ...own].find((r) => r.id === sel) : undefined;
  const back = stuBack(app); // 입시 화면(자소서·면접) 머리와 같은 곳에서(stutabs.ts)
  const f = S.find.trim();
  const row = (r: StuItem) => html`<a class="item stu ${r.id === sel ? "on" : ""}" href=${toTab(app, r.id, tab)} aria-current=${r.id === sel ? "page" : "false"}>${r.name}${r.archived ? html` <span class="note stu-arch">명단에서 뺌</span>` : nothing}${r.note ? html`<small>${r.note}</small>` : nothing}</a>`;
  const near = f ? items.filter((r) => r.name.includes(f) || (r.note ?? "").includes(f)) : items;
  return html`
    <div class="s1"><a class="btn wide" href=${back.href}>${back.label}</a>
      <input class="sel" type="search" data-find placeholder="명단에서 검색" aria-label="명단에서 검색" .value=${S.find} @input=${(e: Event) => { S.find = (e.target as HTMLInputElement).value; app.redraw(); }}></div>
    ${metaBar}
    <nav class="s2" aria-label="학생 명단">
      ${cur ? html`<div class="grp">지금 학생 · 이 명단 밖</div>${row(cur)}` : nothing}
      <div class="grp">${grpLine}</div>
      ${near.slice(0, 400).map(row)}
      ${near.length > 400 ? html`<div class="note side-empty">앞의 400명만 보입니다. 검색으로 좁혀 주세요.</div>` : nothing}
      ${!near.length && (S.loaded || fromList) ? html`<div class="note side-empty">${f ? "찾는 학생이 없습니다." : empty}</div>` : nothing}
    </nav>`;
}

/** 목록 아래 한 줄: 고른 구분 밖에 그 연도 학생이 더 있으면 수와 구분마다 바로 바꾸는 칩(둘러보기 1 — 처음 구분은 하나라 다른 학생이 숨음).
 *  학생은 구분이 여럿일 수 있어 칩의 수를 더하면 '더 있음'보다 클 수 있다 */
function moreLine(app: App, pick: Pick, pc: Record<Pick, number>): TemplateResult | typeof nothing {
  const rest = pick === "all" || !S.tracked ? 0 : pc.all - pc[pick];
  if (rest <= 0) return nothing;
  const go = (p: Pick) => { S.pick = p; savePick(app.me.user.email, app.ws, p); markQ("students", qOf()); app.redraw(); };
  const ks: Pick[] = [...TRACKS_SHOWN.filter((t) => t !== pick && pc[t] > 0), ...(pc.none > 0 && pick !== "none" ? ["none" as Pick] : [])];
  return html`<div class="qchips stu-more" style="margin-top:var(--sp-3)" role="group" aria-label="다른 구분" data-testid="stu-more"><span class="qc-note">다른 구분에 ${rest}명이 더 있습니다</span>
    ${ks.map((k) => html`<button type="button" class="qc" @click=${() => go(k)}>${pickLabel(k)}<b>${pc[k]}</b></button>`)}
    <button type="button" class="qc" @click=${() => go("all")}>모든 구분<b>${pc.all}</b></button></div>`;
}

/** '실전특강 N명'의 속(수 옆 한 줄): 휴회 · 그만둔 학생이 섞였을 때만 — 실전특강 화면의 반 명단 수와 왜 다른지(원장님 01-01) */
function specialLine(list: Row[]): TemplateResult | typeof nothing {
  const p = specialParts(new Set(list.map((r) => r.id)), S.rows);
  if (!p.paused && !p.past) return nothing;
  return html`<span class="note" data-testid="stu-special">지금 수강 중 ${p.on}명${p.paused ? ` · 휴회 ${p.paused}명` : ""}${p.past ? ` · 그만둠 ${p.past}명` : ""} ${qtip(`모든 과정을 합해 학생마다 한 번 셉니다. 실전특강의 [학생·반편성]은 과정 하나만 세고, 휴회한 학생도 들어 있습니다.${p.past ? " 그만둠에는 닫은 과정에만 있던 학생도 들어갑니다." : ""}`)}</span>`;
}

function listMain(app: App, list: Row[], cn: (id: number | null) => string, cond: TemplateResult, what: string, empty: string, more: TemplateResult | typeof nothing = nothing, parts: TemplateResult | typeof nothing = nothing): TemplateResult {
  const searching = !!S.q.trim();
  // 칸 몫(%): 정렬 · 거르기 · 검색을 바꿔도 칸 폭이 그대로(원장님 12-29). 남는 폭은 구분 칸(작업공간 B 는 학교 칸)이 받고, 검색 · 보관 때 덧붙는 칸도 그 칸의 자리를 나눠 쓴다 — 나머지 칸은 움직이지 않게
  const [wName, wCenter, wSchool, wEntry, wUpd] = S.tracked ? (soleCenter() ? [17, 0, 24, 16, 17] : [14, 14, 20, 13, 14]) : soleCenter() ? [24, 0, 0, 19, 21] : [20, 18, 0, 16, 18];
  const cols: Col<Row>[] = [
    // 이름 칸에는 이름만. 최근 연도(검색 중)와 상태(보관한 학생도 보기)는 필요할 때만 나오는 칸(원장님 결정 12-29)
    { key: "name", label: "이름", w: wName, left: true, value: label, cell: (r) => stuName(shownIn(r, { school: r.school_name, center: cn(r.center_id) }), toOne(app, r.id)) },
    { key: "center", label: "센터", w: wCenter, center: true, value: (r) => cn(r.center_id) }, // 칸 차례 이름 → 센터 → 학교 → 학년(중1 입학) → 그 밖(구분·마지막 수정) — 학생 줄 표 공통(항목 117 점검 1)
    { key: "school", label: "학교", w: wSchool, left: true, value: (r) => r.school_name, cell: (r) => r.school_name || "-" },
    { key: "entry", label: "중1 입학", w: wEntry, value: (r) => r.entry_year, num: true, cell: (r) => String(r.entry_year ?? "-") },
    ...(S.tracked ? [{ key: "tracks", label: "구분", value: (r: Row) => (r.tracks ?? []).join(","), cell: (r: Row) => html`${trackChips(r, true)}` } as Col<Row>] : []),
    ...(searching ? [{ key: "last", label: "최근 연도", w: 8, value: (r: Row) => lastYear(r) || null, cell: (r: Row) => (lastYear(r) ? nw(`${lastYear(r)}년`) : "-") } as Col<Row>] : []),
    ...(S.archived ? [{ key: "status", label: "상태", w: 9, value: (r: Row) => (r.status === "archived" ? "명단에서 뺌" : "명단에 있음"), cell: (r: Row) => (r.status === "archived" ? html`<span class="chip">명단에서 뺌</span>` : "명단에 있음") } as Col<Row>] : []),
    { key: "upd", label: "마지막 수정", w: wUpd, value: (r) => r.updated_at, cell: (r) => nw(ymd(r.updated_at)) },
  ];
  return html`${head({ title: "학생", chips: html`<span class="chip info" data-testid="stu-what">${what}</span>${parts}`, cond,
    primary: can(app, "students", "editor") ? html`<button class="btn pri" @click=${() => openReg(app, "one")}>+ 학생 등록</button>` : undefined })}
    <div class="content"><div class="card">
      ${S.loading && !S.loaded ? html`<div class="loading">불러오는 중…</div>` : table(list, cols, S.tbl, { redraw: app.redraw, onRow: (r) => { location.hash = toOne(app, r.id); }, empty, wide: true })}
    </div>${more}</div>`;
}

/** [학생 등록] 창(입시와 같은 창 하나 — regdlg.ts). 등록하면 보던 목록 그대로 명단만 새로 읽고, 새 학생 줄이 보이게 명단을 맞춘다 */
function openReg(app: App, tab: "one" | "many", closed?: () => void): void {
  studentReg.open?.(app, { tab, done: (_n, sci) => void regDone(app, sci), closed });
}

/** 옛 등록 주소로 들어왔을 때 창을 한 번만 연다(다시 그릴 때마다 열지 않게). 등록 권한이 없으면 목록 + 알림(서버도 저장을 막음 — 첫 점검 M13) */
//   열었는지는 주소의 경로로 본다(목록 조건 ?y=… 가 주소에 붙어도 다시 열지 않게)
let regAt = "";
function openNewFromUrl(app: App): void {
  const at = `${app.ws}/${app.route.parts.join("/")}`;
  if (regAt === at || !S.loaded) return;
  regAt = at;
  const here = () => { const r = parseRoute(); return `${r.ws}/${r.parts.join("/")}` === at && r.menu === "students"; };
  const back = () => { if (regAt === at) regAt = ""; if (here()) replaceHash(toList(app)); };
  if (!can(app, "students", "editor")) { toast("학생 등록 권한이 없습니다. 관리자에게 요청하세요.", "bad"); back(); return; }
  queueMicrotask(() => openReg(app, app.route.parts[1] === "many" ? "many" : "one", back));
}

/** 등록 뒤: 명단을 새로 읽고, 새 학생이 지금 명단에 안 보이면(자료가 없어 고른 연도·구분 밖) 이번만 '연도 없음'(구분 없음)으로 바꿔 알린다(고른 구분 기억은 그대로) */
async function regDone(app: App, sci: boolean): Promise<void> {
  await loadList(app);
  // 그사이 다른 메뉴로 갔으면 주소에 적지 않는다 — 학생 조건(k=all)이 생기부 목록 주소에 적혀 그 목록이 비었음(걷기 12-25)
  const mark = () => { const at = parseRoute(); if (at.menu === "students" && !at.parts.length) markQ("students", qOf()); };
  if (S.q.trim()) return;
  if (!sci && S.year !== "none" && S.year !== "all") { S.year = "none"; S.yearNote = "새 학생은 수업·성적·입시 관리 자료가 생기기 전까지 '아직 자료 없음'에 있어 명단을 바꿨습니다."; if (S.tracked) S.pick = "none"; }
  else if (!sci && S.tracked && S.pick && S.pick !== "none" && S.pick !== "all") { S.pick = "none"; S.yearNote = "새 학생은 구분이 없어 명단을 '구분 없음'으로 바꿨습니다."; }
  else if (sci && S.tracked) S.pick = "all";
  else { mark(); app.redraw(); return; }
  S.once = `${S.year}|${S.pick}`;
  mark();
  app.redraw();
}
