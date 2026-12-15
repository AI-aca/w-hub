// 입시(영역 admission, 작업공간 A = 영재학교·과학고 입시) — 학생 목록 → 학생 한 명의 [생기부 진단] 탭. 6-3.
// 왼쪽 = 화면 목록 6개(tabs.ts), 조건 줄 = 입시 학년도·센터·지원학교·검색·내신 관문·반영 학기·끝낸 학생, 본문 = 통계 5칸 + 목록 표(원본 생기부분석 초기 화면 viewList).
// 한 학생을 열면 왼쪽 = [목록으로] + 같은 조건의 학생 명단(찾기 칸). 고른 조건은 주소(?y=&c=&sc=&q=&g=&t=&done=)에 남는다(docs/화면_기준.md 3-0).
// 6-8: 목록은 하나 — 표 위 [생기부 진단 | 합격·링크] 로 칸만 바꾼다(합격·링크 = 원본 과학고 대시보드 칸, scilist.ts). 왼쪽 목록에 [입학요강·기출](materials.ts).
// 6-9: 표 보기에 [자소서](essaylist.ts) — 학생 한 명 › 자소서 탭 = 편집창(essayedit.ts), 뷰어·PDF(essayview.ts). 주소 …/admission/<학생 id>/essay/<등록 줄 번호>[/view].
// 6-10: 표 보기에 [예상질문](iqlist.ts) — 학생 한 명 › 예상질문 탭(iqview.ts, 주소 …/<학생 id>/interview/<등록 줄 번호>) · 채점 근거 탭(basis.ts, …/<학생 id>/basis[/<결과 번호>]).
// 주소: #/<작업공간>/admission(목록) · #/<작업공간>/admission/<학생 id>(학생 한 명, 탭 하나: 생기부 진단)
//       · #/<작업공간>/admission/<학생 id>/report/<진단 번호>/<parent|teacher|admin>(진단지 3종, 6-4).
// 영역이 꺼져 있으면(ready=false) 메뉴에 나오지 않는다(운영 화면 변화 없음). 작업공간 B(외고·국제고) 입시는 통합 구조 안에 넣을 때(계획서 14장).
import { html, nothing, type TemplateResult } from "lit-html";
import { admGo, admHref, href, markQ, qChanged, withQ } from "../../shared/core/route";
import { admInner, isAdmMenu } from "../../shared/core/admroute";
import { nw, ymd } from "../../shared/ui/ui";
import { type Col, table } from "../../shared/ui/table";
import type { App, View } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { cf, condBar, head } from "../../shell/layout";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { GATE_CLS, GATE_KO, L, label, loadList, type Row, sch, TERM_UP } from "./state";
import { studentMain } from "./student";
import { reportMain } from "./report";
import { bulkForget, bulkMain } from "./bulk";
import { settingsMain } from "./settings";
import { guideMain } from "./guide";
import { exemplarsMain } from "./exemplars";
import { materialsMain } from "./materials";
import { passSave, schoolOf, sciCols } from "./scilist";
import { giftedPassed, KIND_KO } from "./sciwords";
import { admNav, LIST_PAGES, PAGES } from "./tabs";
import { essayMain } from "./essayedit";
import { essayViewMain } from "./essayview";
import { E } from "./essaystate";
import { EL, essayCols, essayKpis, loadEssayList } from "./essaylist";
import { iqMain } from "./iqview";
import { basisMain } from "./basis";
import { IL, iqCols, iqKpis, loadIqList } from "./iqlist";
import { Q } from "./iqstate";
import { AL, classLine, foDiagCols, foDiagKpis, foIqCols, foNote, foPassKpis, loadAsgList } from "./foreign_list";
import { foSciCols } from "./foreign_pass";
import { mockMain } from "./mock_iv";
import { CLASSES, foTarget, isFo } from "./fowords";
import { ciqViewDialog } from "./common_iq";
import { isManage, WORK_KO, workChip } from "./work";

/** 이 목록에서 [학생 여러 명 등록]으로 넣는 학생의 구분(입시 화면에서 손으로 넣을 때 그 자리가 미리 고름, 항목 116):
 *  [생기부] 목록 = 생기부 분석만 · [자소서]·[면접] 목록·합격·링크·자소서·면접 보기 = 입시 관리 · (없앤 전체 목록) 생기부 보기 = 구분 거름 값(없으면 입시 관리) */
const addWork = (): "manage" | "record" => (page0 === "record" ? "record" : page0 || L.view !== "diag" ? "manage" : L.work || "manage");

/** 학생 한 명 주소(#/<작업공간>/admission/<학생 id>/<여기>)에 올 수 있는 세부 이름과 진단지 3종 */
const SUBS = new Set(["report", "basis", "essay", "interview"]);
const MODES = new Set(["parent", "teacher", "admin"]);

export function admissionView(app: App): View {
  // 입시는 작업공간 A(영재학교·과학고)와 B(외고·국제고, 7단계)만 — 그 밖은 공용 안내(까닭 + 갈 곳, 화면_기준 5-4)
  if (app.ws !== "weiz" && app.ws !== "yonsei") return { main: deniedMain({ kind: "soon", msg: "이 작업공간에는 입시 화면이 없습니다.", go: { href: href(app.ws, "home"), label: "홈으로 가기" } }) };
  // 작업공간을 바꾸면 앞 작업공간 목록 요청은 버리고(번호 올림) 바로 새로 부른다
  if (L.ws !== app.ws) Object.assign(L, { ws: app.ws, data: null, err: "", year: "", center: "", q: "", gate: "", stage: "", school: "", cls: "", work: "", loading: false, seq: L.seq + 1 });
  if (!L.data && !L.loading && !L.err) void loadList(app);
  // 주소는 입시 네 메뉴(생기부·자소서·면접·지원·합격, shared/core/admroute.ts) — 이 화면 코드는 안쪽 꼴(예전 한 메뉴 시절의 세부 주소)로 고른다
  const p = isAdmMenu(app.route.menu) ? admInner(app.route.menu, app.route.parts) : app.route.parts;
  const sel = p[0] ?? "";
  // 작업공간마다 없는 화면(B: 일괄 진단·합격 사례 / A: 모의면접 일정)은 모르는 화면 안내
  if ((isFo(app.ws) ? ["bulk", "exemplars"] : ["mock"]).includes(sel)) return { main: unknownScreen("입시", sel, [], { href: admHref(app.ws), label: "생기부 목록으로" })! };
  if (sel !== "bulk") bulkForget();
  // 왼쪽 [생기부]·[자소서]·[면접](원장님 12-14): 입시 목록을 그 보기로 고정해 연다
  if (Object.hasOwn(LIST_PAGES, sel) && p.length === 1) {
    L.view = LIST_PAGES[sel].view;
    page0 = sel;
    if (L.data) { applyQ(app, app.route.q); markQ("admission", qOf()); }
    return { side: admNav(app, sel), main: listMain(app, LIST_PAGES[sel].label) };
  }
  if (!sel) page0 = "";
  const page = PAGES.has(sel) ? (sel === "bulk" ? bulkMain(app) : sel === "exemplars" ? exemplarsMain(app) : sel === "mock" ? mockMain(app) : sel === "materials" ? materialsMain(app) : sel === "settings" ? settingsMain(app) : guideMain(app)) : null;
  // 일괄·합격 사례·입학요강·기출·설정·사용 안내는 학생 거르기와 상관없어 왼쪽 칸을 두지 않는다(PR #55 검수 알림)
  // 자소서 편집창·뷰어도 왼쪽 칸 없이 넓게(다른 학생을 눌러 고친 글을 두고 떠나지 않게)
  const essay = !page && (p[1] === "essay" || p[1] === "interview");
  if (L.data) { applyQ(app, app.route.q); markQ("admission", qOf()); }
  // 자소서·예상질문 주소의 등록 번호가 없거나 숫자가 아니면 서버를 부르지 않고 없는 화면 안내(NaN 이면 400 요청이 끝없이 되풀이됨 — 마지막 검수 낮음-3)
  //   진단지(report)의 진단 번호·채점 근거(basis)의 결과 번호도 같다(basis 는 번호 없이 = 가장 최근). 모르는 세부 이름도 같은 안내(화면_기준 5-4)
  const tid = Number(p[2]), posInt = (s: string | undefined) => !!s && /^[1-9]\d*$/.test(s);
  const badSub = !page && !!sel && (p[1] !== undefined && !SUBS.has(p[1])
    || (essay && !(Number.isInteger(tid) && tid > 0))
    || (p[1] === "report" && (!posInt(p[2]) || (p[3] !== undefined && !MODES.has(p[3]))))
    || (p[1] === "basis" && p[2] !== undefined && !posInt(p[2])));
  if (badSub) return { main: unknownScreen("입시", p.slice(1).join("/"), [], { href: admHref(app.ws, sel), label: "학생 화면으로" })! };
  return { side: page ? admNav(app, sel) : essay ? undefined : sel ? side(app, sel) : admNav(app, "list"), main: page ?? (!sel ? listMain(app) : p[1] === "report" ? reportMain(app, sel, p[2] ?? "", p[3] ?? "")
    : p[1] === "interview" ? iqMain(app, sel, Number(p[2])) : p[1] === "basis" ? basisMain(app, sel, Number(p[2] ?? 0))
    : essay ? (p[3] === "view" ? essayViewMain(app, sel, Number(p[2])) : essayMain(app, sel, Number(p[2]))) : studentMain(app, sel)) };
}

/** 지금 연 목록 화면(왼쪽 [생기부]·[자소서]·[면접] = record·essays·interviews, '' = 옛 전체 목록 주소) — 일 기준 목록은 그 일을 하는 학생만 */
let page0 = "";
/** 이 목록에 나오는 줄인지(작업공간 A 학생 구분, 0025 · 항목 116):
 *  [자소서]·[면접] 목록과 합격·링크·자소서·면접 표 보기 = 입시 관리 학생만(생기부 분석만 학생은 그 일을 하지 않음).
 *  [생기부] 목록 = 입시 등록 학생 모두(생기부는 모두의 것). 옛 전체 목록 = 모두 + 조건 줄의 구분 거름 */
const inWork = (r: Row) => (L.view !== "diag" && !isManage(r) ? false
  : page0 === "record" && L.work ? (L.work === "manage") === isManage(r) : true);
const cn = (app: App, id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
/** 끝나지 않은 작업 표시(재검수 낮음 3): 진단 중 / 진단 대기(창이 닫혀 다음 단계에서 쉬는 중 — 학생 화면을 열면 이어짐) */
const jobChip = (r: Row) => (r.job === "running" ? html`<span class="chip info">진단 중</span>`
  : r.job === "queued" ? html`<span class="chip warn" title="이 학생 화면을 열면 이어집니다">진단 대기</span>` : nothing);
/** 학년도·센터·끝낸 학생 고르기까지(통계 5칸의 바탕).
 *  학년도를 고르지 않으면 학생마다 한 줄(가장 큰 입시 학년도 줄) — 두 학년도에 등록된 학생을 두 번 세지 않게(진단은 학생 단위, 검수 낮음 2) */
function base(): Row[] {
  const seen = new Set<string>();
  return (L.data?.rows ?? []).filter((r) => (!L.year || String(r.school_year) === L.year) && (!L.center || String(r.center_id ?? "") === L.center) && inWork(r))
    .filter((r) => L.year !== "" || (!seen.has(r.student_id) && !!seen.add(r.student_id)));
}
/** 거르기에 쓰는 지원학교: 합격·링크 보기에서는 고른 학교 구분(영재학교|과학고)의 것, 다른 보기는 과학고 것(자소서·예상질문이 과학고 지원학교 기준) */
const schoolFor = (r: Row) => (r.class_group !== undefined ? foTarget(r.target_school) : L.view === "sci" ? schoolOf(r) : r.target_school);
/** 진단 전 = 생기부 파일을 올렸는데 진단이 없는 학생 / 생기부 없음 = 올린 파일도 없음(검수 높음 1 — 첫 화면 '진단 전 입시 학생'과 같은 조건).
 *  작업공간 B 는 첫 화면 카드와 같이 진단이 없는 학생 모두(서버 core/home.ts admission) — 카드의 수 = 카드로 간 목록의 줄 수 */
const waiting = (r: Row) => !r.last && (isFo(L.ws) || r.files > 0);
const noFile = (r: Row) => !r.last && !r.files;
/** 지원학교·검색·내신 관문·반영 학기까지(원본 draw · 과학고 대시보드의 지원학교 거르기) */
function filtered(): Row[] {
  const q = L.q.trim();
  return base().filter((r) => (!L.school || (L.school === "-" ? !schoolFor(r) : schoolFor(r) === L.school))
    && (!q || (r.name + r.school_name + sch(r.school_name)).includes(q))
    && (!L.cls || (L.cls === "-" ? !r.class_group : r.class_group === L.cls))
    && (!L.gate || (L.gate === "none" ? waiting(r) : L.gate === "nofile" ? noFile(r) : r.last?.gate === L.gate))
    && (!L.stage || (L.stage === "none" ? waiting(r) : L.stage === "nofile" ? noFile(r) : r.last?.stage === L.stage)));
}

/** 주소 조건 ↔ 상태 */
const qOf = () => ({ y: L.year, c: L.center, sc: L.school, q: L.q.trim(), g: L.gate, t: L.stage, k: L.cls, w: L.work, done: L.withDone ? 1 : 0 });
function applyQ(app: App, q: Record<string, string>): void {
  if (!Object.keys(q).length || !qChanged("admission", q)) return;
  Object.assign(L, { year: q.y ?? "", center: q.c ?? "", school: q.sc ?? "", q: q.q ?? "", gate: q.g ?? "", stage: q.t ?? "", cls: q.k ?? "",
    work: q.w === "manage" || q.w === "record" ? q.w : "" });
  if ((q.done === "1") !== L.withDone) { L.withDone = q.done === "1"; L.data = null; void loadList(app); }
}
/** [← 목록으로] = 지금 켜진 입시 메뉴의 목록(학생 한 명은 연 메뉴가 켜진 채 열린다) */
const toList = (app: App) => withQ(href(app.ws, isAdmMenu(app.route.menu) ? app.route.menu : "record"), qOf());

/** 한 학생을 열었을 때 왼쪽: 목록으로 + 같은 조건의 명단(찾기 칸은 이 명단 안에서만) */
let find = "";
function side(app: App, sel: string): TemplateResult {
  const f = find.trim();
  const list = filtered().filter((r) => !f || (r.name + r.school_name).includes(f));
  return html`
    <div class="s1"><a class="btn wide" href=${toList(app)}>← 목록으로</a>
      <input class="sel" type="search" data-find placeholder="명단에서 찾기" aria-label="명단에서 찾기" .value=${find} @input=${(e: Event) => { find = (e.target as HTMLInputElement).value; app.redraw(); }}></div>
    <nav class="s2" aria-label="학생 명단">
      <div class="grp">학생 ${list.length}명</div>
      ${list.slice(0, 400).map((r) => html`<a class="item stu ${r.student_id === sel ? "on" : ""}" href=${withQ(admHref(app.ws, r.student_id), qOf())} aria-current=${r.student_id === sel ? "page" : "false"}>
        ${label(r)}${r.track_status === "done" ? html`<span class="chip">끝냄</span>` : nothing}${jobChip(r)}<small>${sch(r.school_name) || cn(app, r.center_id)}</small></a>`)}
    </nav>`;
}

/** 조건 줄(입시 목록) */
function cond(app: App): TemplateResult {
  const ys = L.data?.years ?? [];
  const cens = myCenters(app, "admission");
  const fo = isFo(app.ws);
  const set = (k: "year" | "center" | "gate" | "stage" | "school" | "cls" | "work") => (e: Event) => { (L as Record<string, unknown>)[k] = (e.target as HTMLSelectElement).value; markQ("admission", qOf()); app.redraw(); };
  // 구분 거름(작업공간 A 옛 전체 목록만 — 일 기준 목록은 이미 그 일의 학생만). 숫자 = 지금 학년도·센터 조건의 학생 수
  const wk = (L.data?.rows ?? []).filter((r) => (!L.year || String(r.school_year) === L.year) && (!L.center || String(r.center_id ?? "") === L.center));
  const wn = (m: boolean) => new Set(wk.filter((r) => isManage(r) === m).map((r) => r.student_id)).size;
  const sum = [L.year ? `입시 ${L.year}학년도` : L.withDone ? "전체 학년도" : "관리 중 전체", cens.find((c) => String(c.id) === L.center)?.name ?? "", L.school === "-" ? "지원학교 미정" : L.school,
    L.q.trim() ? `검색: ${L.q.trim()}` : "", L.gate === "none" ? "진단 전" : L.gate === "nofile" ? "생기부 없음" : L.gate ? "내신 관문 거름" : "", L.stage ? "반영 학기 거름" : "", L.cls ? (L.cls === "-" ? "학급 미정" : L.cls) : "",
    !fo && page0 === "record" && L.work ? WORK_KO[L.work] : ""].filter(Boolean).join(" · ");
  return condBar(app, { summary: sum, body: html`
      ${cf(html`<select class="sel" aria-label="입시 학년도" .value=${L.year} @change=${set("year")}>
        <option value="" ?selected=${!L.year}>${L.withDone ? "전체" : "관리 중 전체"} ${new Set((L.data?.rows ?? []).map((r) => r.student_id)).size}</option>
        ${ys.map((y) => html`<option value=${String(y.school_year)} ?selected=${L.year === String(y.school_year)}>입시 ${y.school_year}학년도 ${L.withDone ? y.all : y.active}</option>`)}
      </select>`)}
      ${centersOf(app).length > 1 && !fo ? cf(html`<select class="sel" aria-label="센터" .value=${L.center} @change=${set("center")}>
          <option value="">${cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"}</option>
          ${cens.map((c) => html`<option value=${String(c.id)}>${c.name}</option>`)}</select>`) : nothing}
      ${cf(html`<select class="sel" aria-label="지원학교" .value=${L.school} @change=${set("school")}>
        <option value="">지원학교 전체${L.view === "sci" && !fo ? ` (${KIND_KO[L.kind]})` : ""}</option>
        ${[...new Set([...(L.data?.schools ?? []), ...(L.data?.rows ?? []).map(schoolFor).filter(Boolean)])].map((s) => html`<option value=${s}>${s}</option>`)}
        <option value="-">미정</option></select>`)}
      ${cf(html`<input class="sel" type="search" placeholder="학생 이름·학교 검색" aria-label="학생 검색" .value=${L.q} @input=${(e: Event) => { L.q = (e.target as HTMLInputElement).value; markQ("admission", qOf()); app.redraw(); }}>`)}
      ${!fo && page0 === "record" ? cf(html`<select class="sel" aria-label="학생 구분" title="입시 관리 = 생기부 + 자소서·면접·합불·링크 / 생기부 분석만 = 생기부 진단만" .value=${L.work} @change=${set("work")}>
        <option value="" ?selected=${!L.work}>구분 전체</option>
        <option value="manage" ?selected=${L.work === "manage"}>${WORK_KO.manage} ${wn(true)}</option>
        <option value="record" ?selected=${L.work === "record"}>${WORK_KO.record} ${wn(false)}</option></select>`) : nothing}
      ${fo ? cf(html`<select class="sel" aria-label="학급" .value=${L.cls} @change=${set("cls")}>
        <option value="">학급 전체</option>${CLASSES.map((c) => html`<option value=${c}>${c}</option>`)}<option value="-">학급 미정</option></select>`) : nothing}
      ${fo ? cf(html`<select class="sel" aria-label="진단 상태" .value=${L.gate} @change=${set("gate")}>
        <option value="">진단 상태 전체</option><option value="none">진단 전</option></select>`) : nothing}
      ${fo ? nothing : cf(html`<select class="sel" aria-label="내신 관문" .value=${L.gate} @change=${set("gate")}>
        <option value="">내신 관문 전체</option><option value="pass">통과</option><option value="warn">주의</option><option value="fail">위기</option><option value="none">진단 전</option><option value="nofile">생기부 없음</option></select>`)}
      ${fo ? nothing : cf(html`<select class="sel" aria-label="반영 학기" .value=${L.stage} @change=${set("stage")}>
        <option value="">반영 학기 전체</option><option value="A">1-2까지</option><option value="B">2-1까지</option><option value="C">2-2까지</option><option value="ALL">3-1까지</option><option value="none">진단 전</option><option value="nofile">생기부 없음</option></select>`)}
      ${cf(html`<label class="chk"><input type="checkbox" .checked=${L.withDone}
        @change=${(e: Event) => { L.withDone = (e.target as HTMLInputElement).checked; L.data = null; markQ("admission", qOf()); void loadList(app); }}>끝낸(지난 학년도) 학생도 보기</label>`)}
      ${narrowed() ? cf(html`<button class="btn sm" @click=${() => { Object.assign(L, { gate: "", stage: "", school: "", q: "", cls: "", work: "" }); markQ("admission", qOf()); app.redraw(); }}>거르기 풀기</button>`) : nothing}` });
}
/** 학년도·센터 밖의 거르기(검색·지원학교·학급·구분·내신 관문·반영 학기)가 하나라도 걸렸나 — 걸렸으면 조건 줄에 [거르기 풀기] */
const narrowed = () => !!(L.gate || L.stage || L.school || L.q.trim() || L.cls || L.work);

type Kpi = (k: string, v: number, s?: string) => TemplateResult;
/** 학교 구분 고르기(합격·링크 보기). 영재학교가 먼저(시험이 먼저 — 떨어지면 과학고에 지원, 원장님 12-08). 지금 보는 구분이 늘 보인다 */
function kindSeg(app: App): TemplateResult {
  return html`<div class="kindbar"><span class="note">학교 구분</span><div class="seg" role="tablist" aria-label="학교 구분">${(["gifted", "sci"] as const).map((k) =>
    html`<button role="tab" aria-selected=${L.kind === k ? "true" : "false"} class=${L.kind === k ? "on" : ""}
      @click=${() => { L.kind = k; L.school = ""; L.tbl.sort = ""; app.redraw(); }}>${KIND_KO[k]}</button>`)}</div>
    <span class="chip info" aria-live="polite">지금 보는 것: ${KIND_KO[L.kind]}</span></div>`;
}
/** 합격 현황 숫자. 영재학교·과학고 최종 합격은 따로, 합계는 둘 다 합격한 학생을 한 번만 센다.
 *  영재학교 최종 합격 학생은 과학고에 지원하지 않으므로 과학고 지원·1차·2차 숫자에 넣지 않는다(원장님 12-08) */
function sciKpis(all: Row[], kpi: Kpi): TemplateResult {
  const n = (f: (r: Row) => boolean, rows = all) => rows.filter(f).length;
  const sciRows = all.filter((r) => !giftedPassed(r)), skipped = all.length - sciRows.length;
  const mine = L.kind === "gifted" ? all.filter((r) => !r.gifted_school) : sciRows.filter((r) => !r.target_school);
  return html`<div class="kpis k6" aria-label="합격 현황">
    ${kpi("전체 학생", all.length)}
    ${kpi("영재학교 최종 합격", n((r) => r.gifted_final === "합"), `1차 합 ${n((r) => r.gifted_1st === "합")} · 2차 합 ${n((r) => r.gifted_2nd === "합")}`)}
    ${kpi("과학고 최종 합격", n((r) => r.result_final === "합", sciRows), `1차 합 ${n((r) => r.result_1st === "합", sciRows)} · 2차 합 ${n((r) => r.result_2nd === "합", sciRows)}`)}
    ${kpi("합격 합계", n((r) => r.gifted_final === "합" || r.result_final === "합"), "둘 다 합격해도 한 명")}
    ${kpi("과학고 지원", sciRows.length, skipped ? `영재 합격 ${skipped}명 뺌` : "")}
    ${kpi("지원학교 미정", mine.length, KIND_KO[L.kind])}
  </div>`;
}

/** only = 왼쪽 [생기부]·[자소서]·[면접]으로 연 목록의 이름(표 보기 줄 없이 그 보기만) */
function listMain(app: App, only = ""): TemplateResult {
  if (L.err) return html`${head({ title: only || "생기부 진단" })}<div class="content"><div class="card"><div class="empty">${L.err}</div></div></div>`;
  if (!L.data) return html`<div class="loading">불러오는 중…</div>`;
  const all = base(), done = all.filter((r) => r.last), list = filtered(), target = L.data.target;
  const kpi = (k: string, v: number, s = "") => html`<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div>${s ? html`<div class="s">${s}</div>` : nothing}</div>`;
  const sci = L.view === "sci", es = L.view === "essay", iq = L.view === "iq";
  // 자소서·예상질문 칸: 열쇠(작업공간·끝낸 학생 보기·불러온 횟수)가 바뀌면 앞 요청을 기다리지 않고 바로 부른다(열쇠는 부를 때 적음 — 같은 열쇠는 두 번 부르지 않음)
  if (es && (EL.ws !== app.ws || EL.done !== L.withDone || EL.seen !== E.loads || (!EL.data && !EL.loading)) && !EL.err) { EL.seen = E.loads; void loadEssayList(app, L.withDone); }
  if (iq && (IL.ws !== app.ws || IL.done !== L.withDone || IL.seen !== Q.loads || (!IL.data && !IL.loading)) && !IL.err) { IL.seen = Q.loads; void loadIqList(app, L.withDone); }
  // 작업공간 B(외고·국제고, 7단계): 칸·숫자·안내가 다르다(foreign_list.ts·foreign_pass.ts). [면접] 보기는 공통과제 상태도 받는다
  const fo = isFo(app.ws);
  if (fo && iq && (AL.ws !== app.ws || AL.seen !== Q.loads || (!AL.data && !AL.loading)) && !AL.err) { AL.seen = Q.loads; void loadAsgList(app); }
  const cols: Col<Row>[] = iq ? (fo ? foIqCols(app) : iqCols(app)) : es ? essayCols(app) : sci ? (fo ? foSciCols(app) : sciCols(app)) : fo ? foDiagCols(all) : [
    { key: "c", label: "센터", value: (r) => cn(app, r.center_id) },
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => html`<b>${label(r)}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing} ${jobChip(r)}` },
    // 줄마다 학생 구분(입시 관리 / 생기부 분석만, 0025) — 옛 전체 목록에서만(일 기준 목록은 모두 같은 구분)
    ...(page0 !== "record" ? [] : [{ key: "w", label: "구분", value: (r: Row) => (isManage(r) ? 0 : 1), cell: (r: Row) => workChip(r) }]),
    { key: "s", label: "학교", value: (r) => sch(r.school_name) },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "t", label: "반영 학기", value: (r) => (r.last ? ({ A: 1, B: 2, C: 3, ALL: 4 })[r.last.stage] : null), cell: (r) => (r.last ? html`<span class="chip">${TERM_UP[r.last.stage]}</span>` : html`<span class="note">-</span>`) },
    { key: "p", label: "점수", num: true, value: (r) => r.last?.total ?? null,
      cell: (r) => (r.last?.total != null ? html`<b style=${r.last.total >= target ? "color:var(--ok)" : ""}>${r.last.total}</b>` : html`<span class="note">-</span>`) },
    { key: "g", label: "내신 관문", value: (r) => (r.last?.gate ? ({ fail: 0, warn: 1, pass: 2 })[r.last.gate] : null),
      cell: (r) => (r.last?.gate ? html`<span class=${GATE_CLS[r.last.gate]}>${GATE_KO[r.last.gate]}</span>` : r.last || r.files ? html`<span class="chip">진단 전</span>` : html`<span class="chip" title="올린 생기부 파일이 없습니다">생기부 없음</span>`) },
    { key: "d", label: "진단일", value: (r) => r.last?.created_at ?? null, cell: (r) => (r.last ? nw(ymd(r.last.created_at)) : html`<span class="note">미진단</span>`) },
  ];
  const what = L.year ? `입시 ${L.year}학년도` : L.withDone ? "전체 학년도(끝낸 학생 포함)" : "관리 중 전체";
  return html`${head({ title: only, chips: html`<span class="chip info">${what}</span><span class="chip">${list.length}명</span>`, cond: cond(app),
    // 합격·링크 보기: 합불은 고르면 바로 저장 — 머리 오른쪽 공용 저장 표시(화면_기준 4-5)
    save: sci ? passSave() : undefined,
    // 새 학생 여러 명을 한 번에(학생 › 학생 등록 › 여러 명, 입시 등록까지 함께 — 원본 생기부분석 '학생 등록(여러 명)')
    // 작업공간 B: 공통면접질문 보기(입력 권한 이상, 54번 E-11)
    actions: html`${fo && can(app, "admission", "editor") ? html`<button class="btn" @click=${() => ciqViewDialog()}>공통면접질문</button>` : nothing}
      ${can(app, "students", "editor") ? html`<a class="btn" href=${fo ? href(app.ws, "students", "new", "many") : withQ(href(app.ws, "students", "new", "many"), { w: addWork() })}>학생 여러 명 등록</a>` : nothing}` })}
    <div class="content">
      ${fo ? foNote(app, iq, es, sci) : html`<p class="note" style="margin:0 0 4px">영재학교·과학고 입시 관리 학생(학생 › 구분에서 등록한 학생)${iq ? "의 AI 예상 면접 질문 현황입니다. [답변 확인]을 누르면 질문과 학생 답을 봅니다. 만들기·다시 만들기는 학생 한 명 › 면접 탭에서 합니다." : es ? "의 자소서 현황입니다. 줄을 누르면 자소서 편집창이 열립니다." : sci ? "의 합격 결과와 학생 링크입니다. 영재학교·과학고 중 고른 쪽의 지원학교와 합불이 보입니다. 합불은 고르면 바로 저장됩니다." : html`의 생기부 진단 현황입니다. 점수가 목표(${target}점) 이상이면 초록색입니다.`}
        새 학생은 <a href=${href(app.ws, "students")}>학생</a> › 학생 한 명 › 구분에서 '영재학교·과학고'로 등록합니다(막 만든 학생이 학생 첫 목록에 없으면 학생 화면 조건 줄의 검색 칸에 이름을 넣어 찾습니다).</p>`}

      ${sci && !fo ? kindSeg(app) : nothing}
      ${fo ? classLine(all) : nothing}
      ${fo ? (iq ? iqKpis(all, kpi) : es ? essayKpis(all, kpi) : sci ? foPassKpis(all, kpi) : foDiagKpis(all, kpi)) : iq ? iqKpis(all, kpi) : es ? essayKpis(all, kpi) : sci ? sciKpis(all, kpi) : html`<div class="kpis k5" aria-label="진단 현황">
        ${kpi("전체 학생", all.length)}${kpi("진단 완료", done.length)}${kpi("진단 전", all.filter(waiting).length, all.some(noFile) ? `생기부 없음 ${all.filter(noFile).length}명 따로` : "")}
        ${kpi("내신 위기", done.filter((r) => r.last!.gate === "fail").length)}${kpi("내신 주의", done.filter((r) => r.last!.gate === "warn").length)}
      </div>`}
      ${all.some((r) => r.job === "queued") ? html`<div class="callout al-in" role="status">'진단 대기' 학생은 창이 닫혀 진단이 다음 단계에서 쉬고 있습니다. 그 학생 화면을 열면 이어집니다.</div>` : nothing}
      ${L.data.ai || es || iq || fo ? nothing : html`<div class="callout al-in" role="status">AI 키가 아직 없어 생기부 업로드·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.</div>`}
      ${iq && IL.err ? html`<div class="callout al-in" role="status">${IL.err}</div>` : nothing}
      ${fo && iq && AL.err ? html`<div class="callout al-in" role="status">${AL.err}</div>` : nothing}
      ${es && EL.err ? html`<div class="callout al-in" role="status">${EL.err}</div>` : nothing}
      <div class="card adm-list">
        ${table(sci || es || iq ? [...list].sort((a, b) => Number(a.is_reference) - Number(b.is_reference)) : list, cols, L.tbl, { redraw: app.redraw, onRow: (r) => (iq ? admGo(app.ws, r.student_id, "interview", String(r.track_id)) : es ? admGo(app.ws, r.student_id, "essay", String(r.track_id)) : void (location.hash = withQ(admHref(app.ws, r.student_id), qOf()))),
          empty: all.length ? "조건에 맞는 학생이 없습니다." : `입시 관리 학생이 없습니다. 학생 › 학생 한 명 › 구분에서 '${fo ? "외고·국제고" : "영재학교·과학고"}' 입시 관리 대상으로 등록하세요.` })}
      </div>
    </div>`;
}
