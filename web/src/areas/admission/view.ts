// 입시(영역 admission, 작업공간 A = 영재학교·과학고 입시) — 학생 목록 → 학생 한 명의 [생기부 진단] 탭. 6-3.
// 왼쪽 = 화면 목록 6개(tabs.ts), 조건 줄 = 입시 학년도·센터·지원학교·검색·내신 관문·반영 학기·끝낸 학생, 본문 = 통계 5칸 + 목록 표(원본 생기부분석 초기 화면 viewList).
// 한 학생을 열면 왼쪽 = [목록으로] + 같은 조건의 학생 명단(찾기 칸). 고른 조건은 주소(?y=&c=&sc=&q=&g=&t=&done=)에 남는다(docs/화면_기준.md 3-0).
// 6-8: 목록은 하나 — 표 위 [생기부 진단 | 합격·링크] 로 칸만 바꾼다(합격·링크 = 원본 과학고 대시보드 칸, scilist.ts). 왼쪽 목록에 [입학요강·기출](materials.ts).
// 6-9: 표 보기에 [자소서](essaylist.ts) — 학생 한 명 › 자소서 탭 = 편집창(essayedit.ts), 뷰어·PDF(essayview.ts). 주소 …/admission/<학생 id>/essay/<등록 줄 번호>[/view].
// 6-10: 표 보기에 [예상질문](iqlist.ts) — 학생 한 명 › 예상질문 탭(iqview.ts, 주소 …/<학생 id>/interview/<등록 줄 번호>) · 점수 근거 탭(basis.ts, …/<학생 id>/basis[/<결과 번호>]).
// 주소: #/<작업공간>/admission(목록) · #/<작업공간>/admission/<학생 id>(학생 한 명, 탭 하나: 생기부 진단) · #/<작업공간>/admission/<학생 id>/report/<진단 번호>/<parent|teacher|admin>(진단 결과표 3종, 6-4).
// 영역이 꺼져 있으면(ready=false) 메뉴에 나오지 않는다(운영 화면 변화 없음). 작업공간 B(외고·국제고) 입시는 통합 구조 안에 넣을 때(계획서 14장).
import { numText as nt } from "../../shared/core/numtext";
import { html, nothing, type TemplateResult } from "lit-html";
import { admGo, admHref, forgetQ, href, markQ, qChanged, replaceHash, withQ } from "../../shared/core/route";
import { admInner, admOuter, isAdmMenu } from "../../shared/core/admroute";
import { isStuId } from "../../shared/core/sturoute";
import { nw, ymd } from "../../shared/ui/ui";
import { type Col, sortRows, table } from "../../shared/ui/table";
import { byChip, type QChip, qchips } from "../../shared/ui/qchips";
import { type App, can, centersOf, myCenters, type View } from "../../shell/app";
import { cf, centerPick, condBar, head } from "../../shell/layout";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { GATE_CLS, GATE_KO, L, label, loadList, namedAs, type Row, sch, shownIn, staleList, TERM_UP } from "./state";
import { noStudentView } from "./loading";
import { offerList, studentMain } from "./stupart"; // stupart = 학생 한 명 화면(사이트에 하나)의 [생기부] 탭 본문·왼쪽 명단을 자리(shell/stuslot.ts)에 건다
import { reportDialog, reportMain } from "./report";
import { basisBody, basisMain } from "./basis"; import { askChip } from "./owner";
import { recordDialog } from "./recdlg";
import { bigView, closeTo, markOpen } from "./bigview";
import { newRegOk, studentReg } from "../../shell/studentreg";
import { bulkForget, bulkMain } from "./bulk";
import { openCiqTab, settingsMain } from "./settings";
import { guideMain } from "./guide";
import { exCasesMain, exemplarsMain, recLogMain } from "./excases"; // 생기부 › 합격 사례 묶음 세 화면(excases.ts 가 함께 내보냄 — view.ts 400줄)
import { materialsMain } from "./materials";
import { autoSciKind, giftedOnly, kindForOne, kindSeg, passSave, schoolOf, sciCols } from "./scilist";
import { infoBar, infoCols, infoMode } from "./infolist";
import { giftedPassed, KIND_KO, kindKeys, passOpen } from "./sciwords";
import { admNav, LIST_PAGES, listLabel, PAGES } from "./tabs"; import { chipsInSide, midChips, sideChips } from "./chipside"; // 생기부 진단의 빠른 거름 = 왼쪽 목록 안(요구 22)
import { enterSlice, inSlice, SL, autoKind, slicedAway, sliceSchool, sliceTabs, slicing } from "./kindslice";
import { essayMain } from "./essayedit";
import { essayDialog, essayViewMain } from "./essayview";
import { E, preferKind } from "./essaystate";
import { EL, essayChips, essayCols, loadEssayList } from "./essaylist";
import { iqMain } from "./iqview";
import { IL, iqChips, iqCols, loadIqList, openSlice } from "./iqlist";
import { Q } from "./iqstate";
import { AL, asgChip, asgErr, classLine, foChips, foDiagCols, foIqCols, loadAsgList } from "./foreign_list";
import { foSciCols } from "./foreign_pass";
import { mockMain } from "./mock_iv";
import { asgMain } from "./assignments";
import { CLASSES, foTarget, isFo } from "./fowords";
import { ciqViewDialog } from "./common_iq";
import { isManage, noFile, refNote, refOff, waiting, WORK_KO } from "./work"; import { listAway, otherYears } from "./emptyyear";
import { autoYear, defaultYear, firstYear, openCount, saveYear } from "./yearpick";
import { ALL_OPEN, onYearPick, yearScreen, yearSel } from "./yearsel";
import { diagMainBtn, reupLink } from "./upload";
import { aiWhy } from "./ailock";

/** 이 목록에서 [학생 여러 명 등록]으로 넣는 학생의 구분(입시 화면에서 손으로 넣을 때 그 자리가 미리 고름, 항목 116): [생기부] 목록 = 생기부 진단만 · [자소서]·[면접] 목록·합격·링크·자소서·면접 보기 = 입시 관리 · (없앤 전체 목록) 생기부 보기 = 구분 거름 값(없으면 입시 관리) */
const addWork = (): "manage" | "record" => (page0 === "record" ? "record" : page0 || L.view !== "diag" ? "manage" : L.work || "manage");

/** 학생 한 명 주소(#/<작업공간>/admission/<학생 id>/<여기>)에 올 수 있는 세부 이름과 진단 결과표 2종 */
const SUBS = new Set(["report", "basis", "essay", "interview"]), MODES = new Set(["parent", "teacher"]);

export function admissionView(app: App): View {
  // 입시는 작업공간 A(영재학교·과학고)와 B(외고·국제고, 7단계)만 — 그 밖은 공용 안내(까닭 + 갈 곳, 화면_기준 5-4)
  if (app.ws !== "weiz" && app.ws !== "yonsei") return { main: deniedMain({ kind: "soon", msg: "이 작업공간에는 입시 화면이 없습니다.", go: { href: href(app.ws, "home"), label: "홈으로 가기" } }) };
  // 작업공간을 바꾸면 앞 작업공간 목록 요청은 버리고(번호 올림) 바로 새로 부른다
  if (L.ws !== app.ws) { forgetQ("admission"); Object.assign(L, { ws: app.ws, data: null, err: "", year: "", center: "", q: "", gate: "", stage: "", school: "", cls: "", work: "", loading: false, seq: L.seq + 1 }); } // 두 작업공간 주소의 조건 글이 같아도 다시 읽게
  if (!L.data && !L.loading && !L.err) void loadList(app);
  // 첫 학년도 = 주소의 y, 없으면 기억한 값 또는 지금 학년도(검수 Rv162 ⑤). 작업공간마다 한 번 — 끝낸 학생 보기로 다시 받아도 고른 값은 그대로. 주소의 y 는 목록을 받기 전부터 쓴다(틀65)
  firstYear(app, app.route.q.y);
  // 주소는 입시 네 메뉴(생기부·자소서·면접·지원·합격, shared/core/admroute.ts) — 이 화면 코드는 안쪽 꼴(예전 한 메뉴 시절의 세부 주소)로 고른다
  const p = isAdmMenu(app.route.menu) ? admInner(app.route.menu, app.route.parts) : app.route.parts;
  const sel = p[0] ?? "";
  // 자소서 목록·자소서 화면 밖으로 나가면 '그 학교 탭으로 열기'는 잊는다(다른 길로 연 자소서는 첫 학교부터, 항목 170)
  if (p[1] !== "essay" && !(Object.hasOwn(LIST_PAGES, sel) && LIST_PAGES[sel].view === "essay")) E.pref = "";
  yearScreen(); // 화면이 더하는 학년도·물음은 그 화면이 그릴 때 다시 정한다(모의면접 일정·공통과제)
  // 작업공간마다 없는 화면(B: 일괄 진단·합격 사례)은 모르는 화면 안내. 모의면접 일정은 두 작업공간 모두(A 는 영재학교 · 과학고 탭, 항목 170 3단계)
  //   작업공간 A 에만 있는 둘째 목록(영재학교 자소서·자소서 기반 질문, 항목 170)도 B 에서는 모르는 화면
  if ((isFo(app.ws) && ["bulk", "exemplars", "cases", "reclog"].includes(sel)) || (isFo(app.ws) && Object.hasOwn(LIST_PAGES, sel) && LIST_PAGES[sel].onlyA)) return { main: unknownScreen("입시", sel, [], { href: admHref(app.ws), label: "생기부 목록으로" })! };
  if (sel !== "bulk") bulkForget();
  // 왼쪽 [생기부]·[자소서]·[면접](원장님 12-14): 입시 목록을 그 보기로 고정해 연다
  if (Object.hasOwn(LIST_PAGES, sel) && p.length === 1) {
    L.view = LIST_PAGES[sel].view; if (staleList()) { EL.seen = IL.seen = AL.seen = -1; void loadList(app); }
    enterSlice(sel, LIST_PAGES[sel], isFo(app.ws), app.route.q.kind); // 작업공간 A 자소서·면접 목록은 학교 구분 하나만(항목 170 — kindslice.ts)
    if (L.view === "essay") E.pref = SL.kind; // 이 목록에서 연 학생(줄·보기·첨삭·큰 창 앞뒤)은 그 학교 탭으로
    // 목록마다 칩이 다르다 — 다른 목록으로 옮기면 칩은 '전체'로(주소에 f 가 있으면 applyQ 가 다시 켬)
    // 옮긴 목록은 주소 조건을 다시 읽는다(forgetQ — 주소가 앞 목록과 같은 조건이어도 f 칩이 켜지게, 홈 [모두 보기] 자소서 f=rw → 면접 f=rw)
    // 그 목록에만 있는 칸(지원학교·구분·내신 관문·반영 학기)은 목록마다 따로 기억한다 — 다른 목록에 칸이 없는 값이 걸리지 않게(검수 Rv162 ①).
    //   네 목록이 같이 쓰는 것은 학년도·센터·학급·검색뿐
    if (page0 !== sel) { mine[page0] = { gate: L.gate, stage: L.stage, work: L.work, school: L.school }; Object.assign(L, mine[sel] ?? { gate: "", stage: "", work: "", school: "" }); L.chip = ""; L.more = false; forgetQ("admission"); }
    page0 = sel;
    L.v = app.route.q.v ?? "";
    // 면접 목록을 탭 없이 열었는데(주소 ?kind · 앞에 고른 탭 없음 — 위 메뉴 · 홈 · 왼쪽 목록 첫 진입) 학생이 있는 탭으로 연다(찾기 시험 A32, autoKind). 둘 다 있으면 영재학교 그대로.
    //   주소에 kind 를 적기(markQ) 전에 정한다 — 적은 뒤에는 주소 값이 이긴다
    if (L.data) { applyQ(app, app.route.q); if (L.view === "sci" && !L.sid && !isFo(app.ws)) autoSciKind(base()); if (SL.auto && L.view === "iq") { SL.auto = false; SL.kind = autoKind(base); } markQ("admission", qOf(true)); }
    offerList(app, filtered, (r) => ({ id: r.student_id, name: label(r), note: sch(r.school_name) || cn(app, r.center_id), archived: r.student_status === "archived", center: r.center_id }), () => ({ all: base(), chips: chipsOf(filtered()), on: L.chip, cond: L.sum }));
    return { side: admNav(app, sel, L.data && chipsInSide() ? sideChips(filtered(false), chipsOf(filtered(false)), setChip(app)) : undefined), main: listMain(app, listLabel(app, sel)) };
  }
  if (!sel) page0 = "";
  // 작업공간 A 모의면접 일정의 학교 탭(?kind=)은 목록 조건이 아니라 이 화면 것 — 주소를 다시 적을 때 지우지 않는다(mock_iv.ts)
  const pageQ: Record<string, string> = sel === "mock" && !isFo(app.ws) && app.route.q.kind ? { kind: app.route.q.kind } : {};
  // 주소 조건은 화면을 그리기 전에 읽는다 — 아래 화면(모의면접 일정 · 공통과제)이 앞 학년도로 그려지면 쓴 글이 다음 그림에서 버려진다(틀65)
  if (L.data) { applyQ(app, app.route.q); markQ("admission", { ...qOf(), ...pageQ }); }
  const page = PAGES.has(sel) ? (sel === "bulk" ? bulkMain(app) : sel === "exemplars" ? exemplarsMain(app) : sel === "cases" ? exCasesMain(app) : sel === "reclog" ? recLogMain(app) : sel === "mock" ? mockMain(app) : sel === "assign" ? asgMain(app) : sel === "materials" ? materialsMain(app) : sel === "settings" ? settingsMain(app) : guideMain(app)) : null;
  // 일괄·합격 사례·입학요강·기출·설정·사용 안내는 학생 거르기와 상관없어 왼쪽 칸을 두지 않는다(PR #55 검수 알림)
  // 자소서 편집창·뷰어도 왼쪽 칸 없이 넓게(다른 학생을 눌러 고친 글을 두고 떠나지 않게)
  const essay = !page && (p[1] === "essay" || p[1] === "interview");
  // 자소서·예상질문 주소의 등록 번호가 없거나 숫자가 아니면 서버를 부르지 않고 없는 화면 안내(NaN 이면 400 요청이 끝없이 되풀이됨 — 마지막 검수 낮음-3)
  //   진단 결과표(report)의 진단 번호·점수 근거(basis)의 결과 번호도 같다(basis 는 번호 없이 = 가장 최근). 모르는 세부 이름도 같은 안내(화면_기준 5-4)
  // 학생 번호 꼴이 틀린 주소(학생을 고르지 않음 · 잘못 적음 — 총괄 msg_632c4e36a0c8 (3)): 서버에 묻지 않고 '학생을 찾을 수 없습니다' + [목록으로](다시 시도는 같은 결과라 두지 않음)
  if (!page && sel && !isStuId(sel)) return { main: noStudentView(app) };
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

/** 지금 연 목록 화면(왼쪽 [생기부]·[자소서]·[면접] = record·essays·interviews) — 일 기준 목록은 그 일을 하는 학생만. '' = 목록 아님(옛 전체 목록 주소는 route.ts legacyRoute 가 생기부 목록으로 넘겨 '' 로 목록을 그리는 길은 없음 — PR #195 검수 9) */
let page0 = "";
const mine: Record<string, { gate: string; stage: string; work: string; school: string }> = {}; // 목록마다 따로 기억하는 거름 값(위 ① 설명)
/** 이 목록에 나오는 줄인지(작업공간 A 학생 구분, 0025 · 항목 116 · 생기부 목록에서 숨긴 줄은 생기부 목록에서만 빠짐 0030):
 *  [자소서]·[면접] 목록과 합격·링크·자소서·면접 표 보기 = 입시 관리 학생만(생기부 진단만 학생은 그 일을 하지 않음).
 *  [생기부] 목록 = 입시 등록 학생 모두(생기부는 모두의 것) − 생기부 목록에서 숨긴 줄. 진단 보기(diag)는 생기부 목록에서만 쓰인다(옛 전체 목록 주소도 생기부 목록으로 감) */
const inWork = (r: Row, slice = true) => (L.view !== "diag" ? isManage(r) : !r.diag_hidden) && (page0 !== "record" || !L.work || (L.work === "manage") === isManage(r)) // 생기부 목록은 숨긴 줄 빼고(0030 · 71번)
  && (!slice || !slicing() || inSlice(r)); // 작업공간 A 자소서·면접 목록은 그 학교 구분 학생 + 학교 미정 학생(항목 170). slice=false = 다른 학교 구분까지(빈 목록 안내의 수)
const cn = (app: App, id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
/** 끝나지 않은 작업 표시(재검수 낮음 3): 진단 중 / 진단 대기(창이 닫혀 다음 단계에서 쉬는 중 — 학생 화면을 열면 이어짐) */
const jobChip = (r: Row) => (r.job === "running" ? html`<span class="chip info">진단 중</span>`
  : r.job === "queued" ? html`<span class="chip warn" title="창이 닫혀 멈췄습니다. 이 학생 화면을 열어 두면 이어집니다">진단하다 멈춤</span>` : nothing);
/** 학년도·센터·끝낸 학생 고르기까지(통계 5칸의 바탕).
 *  학년도를 고르지 않으면 학생마다 한 줄(가장 큰 입시 학년도 줄) — 두 학년도에 등록된 학생을 두 번 세지 않게(진단은 학생 단위, 검수 낮음 2) */
function base(slice = true): Row[] {
  const seen = new Set<string>();
  return (L.data?.rows ?? []).filter((r) => (!L.year || String(r.school_year) === L.year) && (!L.center || String(r.center_id ?? "") === L.center) && inWork(r, slice))
    .filter((r) => L.year !== "" || (!seen.has(r.student_id) && !!seen.add(r.student_id)));
}
/** 거르기에 쓰는 지원학교: 합격·링크 보기에서는 고른 학교 구분(영재학교|과학고)의 것, 다른 보기는 과학고 것(자소서·예상질문이 과학고 지원학교 기준) */
const schoolFor = (r: Row) => (r.class_group !== undefined ? foTarget(r.target_school) : L.view === "sci" ? schoolOf(r) : slicing() ? sliceSchool(r) : r.target_school);
const emptyYear = (app: App) => listAway(app, (slice) => (L.data?.rows ?? []).filter((r) => (!L.center || String(r.center_id ?? "") === L.center) && inWork(r, slice)),
  () => markQ("admission", qOf(true)), (to) => { SL.kind = to; location.hash = withQ(SL.iq ? listHref(app) : admHref(app.ws, to === "sci" ? "essays" : "essays_gifted"), qOf()); }); // 고른 학년도가 비었을 때의 안내
/** 지원학교·검색·내신 관문·반영 학기까지(원본 draw · 과학고 대시보드의 지원학교 거르기). gate=false = 내신 관문은 빼고(왼쪽 거름 상자의 수) */
function filtered(gate = true): Row[] {
  const q = L.q.trim();
  return base().filter((r) => (!L.school || (L.school === "-" ? !schoolFor(r) : schoolFor(r) === L.school))
    && (!q || (r.name + r.school_name + sch(r.school_name)).includes(q) || namedAs(q, r))
    && (!L.cls || (L.cls === "-" ? !r.class_group : r.class_group === L.cls))
    && (!L.sid || r.student_id === L.sid)
    && (L.view !== "diag" || !gate || !L.gate || (L.gate === "none" ? waiting(r) : L.gate === "nofile" ? noFile(r) : r.last?.gate === L.gate))
    && (L.view !== "diag" || !L.stage || (L.stage === "none" ? waiting(r) : L.stage === "nofile" ? noFile(r) : r.last?.stage === L.stage)));
}

/** 주소 조건 ↔ 상태. withV = 목록 위 큰 창 값(v)까지(목록 주소를 다시 적을 때만 — 학생 한 명으로 가는 주소에는 붙이지 않음). 내신 관문·반영 학기·구분은 생기부 목록에만 칸이 있어 그 목록 주소에만 적는다(검수 Rv162 ①).
 *  학년도는 늘 적는다('' = all) — 같은 주소면 누구에게나 같은 목록(확인 검수 Cf162 N1). 주소에 y 가 없을 때만 그 사람의 첫 값(defaultYear) */
const diagQ = (): Record<string, string> => (L.view === "diag" ? { g: L.gate, t: L.stage, w: L.work } : {});
let yDef = "";
const qOf = (withV = false): Record<string, string | number> => ({ y: L.year || "all", c: L.center, sc: L.school, q: L.q.trim(), ...diagQ(), k: L.cls, f: L.chip, s: L.sid, done: L.withDone ? 1 : 0, ...(SL.iq ? { kind: SL.kind } : {}), ...(withV ? { v: L.v } : {}) });
function applyQ(app: App, q: Record<string, string>): void {
  yDef = L.data ? defaultYear(app, L.data.rows) : "";
  if (!Object.keys(q).length || !qChanged("admission", q)) return;
  Object.assign(L, { year: q.y === undefined ? yDef : q.y === "all" ? "" : q.y, center: q.c ?? "", school: q.sc ?? "", q: q.q ?? "", cls: q.k ?? "", chip: q.f ?? "", sid: q.s ?? "",
    ...(L.view === "diag" ? { gate: q.g ?? "", stage: q.t ?? "", work: q.w === "manage" || q.w === "record" ? q.w : "" } : {}) });
  if (L.sid && L.view === "sci" && !isFo(app.ws)) kindForOne();
  if ((q.done === "1") !== L.withDone) { L.withDone = q.done === "1"; L.data = null; void loadList(app); }
}
/** [← 목록으로] = 지금 켜진 입시 메뉴의 목록(학생 한 명은 연 메뉴가 켜진 채 열린다) */
const toList = (app: App) => withQ(listHref(app), qOf());

/** 한 학생을 열었을 때 왼쪽: 목록으로 + 같은 조건의 명단(찾기 칸은 이 명단 안에서만) */
let find = "";
function side(app: App, sel: string): TemplateResult {
  const f = find.trim();
  const list = filtered().filter((r) => !f || (r.name + r.school_name).includes(f)); // 명단을 받기 전·못 받았을 때 '학생 0명'으로 보이지 않게(#161)
  return html`
    <div class="s1"><a class="btn wide" href=${toList(app)}>← ${({ record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격" } as Record<string, string>)[app.route.menu] ?? "생기부"} 목록</a>
      <input class="sel" type="search" data-find placeholder="명단에서 검색" aria-label="명단에서 검색" .value=${find} @input=${(e: Event) => { find = (e.target as HTMLInputElement).value; app.redraw(); }}></div>
    <nav class="s2" aria-label="학생 명단">
      <div class="grp">${L.data ? `학생 ${list.length}명` : L.err ? "학생 명단을 받지 못했습니다" : "학생 …"}</div>
      ${list.slice(0, 400).map((r) => html`<a class="item stu ${r.student_id === sel ? "on" : ""}" href=${withQ(admHref(app.ws, r.student_id), qOf())} aria-current=${r.student_id === sel ? "page" : "false"}>
        ${label(r)}${r.track_status === "done" ? html`<span class="chip">끝냄</span>` : nothing}${jobChip(r)}<small>${sch(r.school_name) || cn(app, r.center_id)}</small></a>`)}
    </nav>`;
}
/** 입시 학년도 고르기(yearsel.ts): 고른 값은 사람마다 기억(검수 Rv162 ⑤)하고 주소에 적는다 */
onYearPick((app, y) => { saveYear(app, y); markQ("admission", qOf(true)); });
const doneChk = (app: App) => html`<label class="chk adm-done"><input type="checkbox" .checked=${L.withDone}
      @change=${(e: Event) => { L.withDone = (e.target as HTMLInputElement).checked; L.data = null; markQ("admission", qOf(true)); void loadList(app); }}>끝낸 학생도 보기</label>`;
const regBtn = (app: App, cls: string) => ((can(app, "students", "editor") || newRegOk(app)) && studentReg.open ? html`<button class=${cls} @click=${() => studentReg.open?.(app, { via: can(app, "admission", "editor") ? "admission" : undefined, sci: true,
  work: isFo(app.ws) ? "manage" : addWork(), year: L.year, schools: L.data?.schools, done: () => { L.data = null; void loadList(app); } })}>+ 학생 등록</button>` : undefined);

/** 조건 줄(머리 3줄째): 그 목록의 거름 2~3칸 + '거름 더 보기'(나머지 칸 — 접혀 있어도 고른 값은 걸리고 단추에 개수가 보임). 학년도·끝낸 학생은 왼쪽 위 칸 */
function cond(app: App, qc: TemplateResult | typeof nothing = nothing, chipLabel = ""): TemplateResult {
  const cens = myCenters(app, "admission");
  const fo = isFo(app.ws), diag = L.view === "diag";
  const set = (k: "center" | "gate" | "stage" | "school" | "cls" | "work") => (e: Event) => { (L as Record<string, unknown>)[k] = (e.target as HTMLSelectElement).value; markQ("admission", qOf(true)); app.redraw(); };
  // 구분 거름(작업공간 A 생기부 목록만 — 다른 목록은 이미 입시 관리 학생만). 숫자 = 지금 학년도·센터 조건의 학생 수
  const wk = (L.data?.rows ?? []).filter((r) => (!L.year || String(r.school_year) === L.year) && (!L.center || String(r.center_id ?? "") === L.center));
  const wn = (m: boolean) => new Set(wk.filter((r) => isManage(r) === m).map((r) => r.student_id)).size;
  const sum = L.sum = [L.chip ? chipLabel : "", cens.find((c) => String(c.id) === L.center)?.name ?? "", L.school === "-" ? "지원학교 미정" : L.school, L.sid ? `학생: ${(() => { const r = L.data?.rows.find((x) => x.student_id === L.sid); return r ? label(r) : "한 명"; })()}` : "",
    L.q.trim() ? `검색: ${L.q.trim()}` : "", !diag ? "" : L.gate === "none" ? "진단할 학생" : L.gate === "nofile" ? "생기부 없음" : L.gate ? `내신 ${GATE_KO[L.gate as keyof typeof GATE_KO] ?? ""}` : "", diag && L.stage && L.stage in TERM_UP ? TERM_UP[L.stage as keyof typeof TERM_UP] : "", L.cls ? (L.cls === "-" ? "학급 미정" : L.cls) : "",
    !fo && diag && L.work ? WORK_KO[L.work] : "", L.withDone ? "끝낸 학생 포함" : ""].filter(Boolean).join(" · ") || "전체 학생"; // 접은 요약(좁은 화면)은 늘 고른 값(총괄 판정 msg_61bd3f17c784 3 — 내신 목록과 같은 모양)
  const search = cf(html`<input class="sel adm-q" type="search" placeholder="학생 이름·학교 검색" aria-label="학생 검색" .value=${L.q} @input=${(e: Event) => { L.q = (e.target as HTMLInputElement).value; markQ("admission", qOf(true)); app.redraw(); }}>`);
  // 센터는 거름 줄이 아니라 화면 제목 옆(centerPick): 여럿 보면 '전체'와 센터를 눌러 바꿈, 하나면 이름만. 작업공간 B 는 두지 않음
  const center = fo ? undefined : cens.length > 1
    ? centerPick({ name: "", value: L.center, options: [["", cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"], ...cens.map((c): [string, string] => [String(c.id), c.name])],
      onPick: (v) => { L.center = v; markQ("admission", qOf(true)); app.redraw(); } })
    : centerPick({ name: cens[0]?.name ?? "" });
  const school = cf(html`<select class="sel fit" aria-label="지원학교" .value=${L.school} @change=${set("school")}>
      <option value="">전체${L.view === "sci" && !fo ? ` (${KIND_KO[L.kind]})` : ""}</option>
      ${[...new Set([...(SL.kind === "gifted" && slicing() ? [] : L.data?.schools ?? []), ...(L.data?.rows ?? []).map(schoolFor).filter(Boolean)])].map((s) => html`<option value=${s}>${s}</option>`)}
      <option value="-">미정</option></select>`, "지원학교");
  const stage = cf(html`<select class="sel" aria-label="반영 학기" .value=${L.stage} @change=${set("stage")}>
      <option value="">전체</option>${(["A", "B", "C", "ALL"] as const).map((k) => html`<option value=${k}>${TERM_UP[k]}</option>`)}<option value="none">진단할 학생</option><option value="nofile">생기부 없음</option></select>`, "반영 학기");
  const cls = cf(html`<select class="sel" aria-label="학급" .value=${L.cls} @change=${set("cls")}>
      <option value="">전체</option>${CLASSES.map((c) => html`<option value=${c}>${c}</option>`)}<option value="-">미정</option></select>`, "학급");
  // 거름 더 보기(작업공간 A 생기부 목록): 반영 학기 · 구분 · 내신 관문(설계 2-2 '한 단계 뒤' — 반영 학기는 알약이 조건 줄에 들어와 자리를 내줌, 117)
  const more: [boolean, TemplateResult][] = !fo && diag ? [
    [!!L.stage, stage], [!!L.work, cf(html`<select class="sel" aria-label="학생 구분" title="입시 관리 = 생기부 + 자소서·면접·합불·링크 / 생기부 진단만 = 자소서·면접·합불·링크 없음" .value=${L.work} @change=${set("work")}>
      <option value="" ?selected=${!L.work}>전체</option>
      <option value="manage" ?selected=${L.work === "manage"}>${WORK_KO.manage} ${wn(true)}</option>
      <option value="record" ?selected=${L.work === "record"}>${WORK_KO.record} ${wn(false)}</option></select>`, "구분")],
    ...(chipsInSide() ? [] : [[!!L.gate, cf(html`<select class="sel" aria-label="내신으로 지원" .value=${L.gate} @change=${set("gate")}>
      <option value="">전체</option><option value="pass">${GATE_KO.pass}</option><option value="warn">${GATE_KO.warn}</option><option value="fail">${GATE_KO.fail}</option>${L.gate === "blank" || L.data?.rows.some((r) => r.last?.gate === "blank") ? html`<option value="blank">성적 없음</option>` : nothing}<option value="none">진단할 학생</option><option value="nofile">생기부 없음</option></select>`, "내신으로 지원")] as [boolean, TemplateResult]]), // 왼쪽 거름 상자와 같은 조건이라 상자가 보이면 두지 않음
  ] : [];
  const on = more.filter(([a]) => a).length;
  // 작업공간 B 생기부 목록: 진단 상태(홈 '진단 전 입시 학생'에서 오면 ?g=none 으로 걸린 채) — 작업공간 A 는 '거름 더 보기'의 내신 관문 칸
  const foWait = fo && diag ? cf(html`<select class="sel" aria-label="진단 상태" .value=${L.gate} @change=${set("gate")}>
      <option value="">전체</option><option value="none">진단할 학생</option></select>`, "진단 상태") : nothing;
  // 거르기가 하나라도 걸리면 [거르기 풀기](두 작업공간 같은 부품). 학년도·끝낸 학생(왼쪽 위 칸)은 그대로
  const clear = narrowed() ? html`<button class="lnk" @click=${() => { Object.assign(L, { gate: "", stage: "", school: "", q: "", cls: "", work: "", center: "", chip: "", sid: "" }); markQ("admission", qOf(true)); app.redraw(); }}>조건 풀기</button>` : nothing;
  // 첫 학년도가 지난 해로 열렸을 때 까닭(확인 검수 Cf162 N2): 그 해에 결과를 적지 않은 입시 관리 학생 수
  const rows = L.data?.rows ?? [], latest = String(Math.max(0, ...rows.map((r) => r.school_year)));
  const why = L.year && L.year !== latest && L.year === autoYear(app, rows) ? `합격 여부를 아직 안 넣은 학생 ${openCount(app, rows, L.year)}명이 있어 이 학년도를 열었습니다` : "";
  // 차례(항목 117 · 총괄 결정 12-24 — 네 목록 · 두 작업공간 같게): 센터 → 입시 학년도 → 지원학교 → (B) 학급 → (B 생기부) 진단 상태 → 검색 → 빠른 거름 → 거름 더 보기. 좁은 화면은 학년도도 접은 줄 안(범위 칸 first), 고른 값은 요약에 — 내신 목록과 같은 꼴(총괄 판정 msg_2925fc00eb13 2)
  const yt = L.year ? `${L.year}학년도 입시` : L.withDone ? "전체 학년도" : ALL_OPEN;
  return condBar(app, { summary: [yt, why, sum].filter(Boolean).join(" · "), center, first: cf(yearSel(app), "학년도"), body: html`
    ${why ? html`<span class="note adm-why">${why}</span>` : nothing}${school}${fo ? cls : nothing}${foWait}${search}${qc}${doneChk(app)}
    ${more.length ? html`<button class="lnk adm-more" aria-expanded=${L.more ? "true" : "false"} @click=${() => { L.more = !L.more; app.redraw(); }}>${L.more ? "접기" : "조건 더 고르기"}${on ? html` <b>${on}</b>` : nothing}</button>
      ${L.more ? more.map(([, t]) => t) : nothing}` : nothing}${clear}` });
}
/** 학년도 밖의 거르기(검색·센터·지원학교·학급·구분·내신 관문·반영 학기·빠른 거름 칩)가 하나라도 걸렸나 */
const narrowed = () => !!((L.view === "diag" && (L.gate || L.stage || L.work)) || L.school || L.q.trim() || L.cls || L.center || L.chip || L.sid);

/** 빠른 거름 칩(작업공간 A, 통계 상자 대신 — 같은 셈, 설계 2-2) */
function chipsOf(rows: Row[]): QChip<Row>[] {
  if (L.view === "essay") return EL.data ? essayChips() : []; // 칸 자료를 받기 전에는 칩 없음(받기 전 수는 모두 '작성전'·'미생성'으로 세어져 틀림, #161)
  if (L.view === "iq") return IL.data ? (isFo(L.ws) ? [...iqChips(), asgChip] : iqChips()) : [];
  // 작업공간 B: 숫자 상자 대신 같은 칩(다섯째 묶음)
  if (isFo(L.ws)) return foChips(L.view === "sci" ? "sci" : "diag");
  if (L.view === "sci") {
    // 영재학교 최종 합격 학생은 과학고에 지원하지 않으므로 과학고 숫자에 넣지 않는다(원장님 12-08). 합계는 둘 다 합격해도 한 명
    return [
      { key: "gf", label: "영재학교 최종 합격", test: (r) => r.gifted_final === "합", tone: "ok" },
      { key: "sf", label: "과학고 최종 합격", test: (r) => !giftedPassed(r) && r.result_final === "합", tone: "ok" },
      { key: "pf", label: "합격한 학생 모두", test: (r) => r.gifted_final === "합" || r.result_final === "합", title: "둘 다 합격해도 한 명" },
      { key: "sa", label: "과학고에 지원할 학생", test: (r) => !giftedPassed(r), title: "영재학교 최종 합격 학생은 뺌" },
      { key: "nd", label: `지원학교 미정(${KIND_KO[L.kind]})`, test: (r) => (L.kind === "gifted" ? !r.gifted_school : !giftedPassed(r) && !r.target_school && !giftedOnly(r)), tone: "warn", ...(L.kind === "sci" ? { title: "영재학교만 지원한 학생은 뺌" } : {}) },
      // 홈 할 일 '지원·합격 · 합불 미입력'과 같은 판정(lib admission_sci passOpen, 주소 f=nr)
      { key: "nr", label: "결과 안 넣은 학생", test: (r) => passOpen(r, foTarget(r.target_school), false), tone: "warn", title: "지원했는데 최종 결과가 아직 없는 학생('발표 전' 포함)" },
    ];
  }
  return [
    { key: "done", label: "진단 끝", test: (r) => !!r.last },
    { key: "wait", label: "진단할 학생", test: waiting, title: "생기부 파일을 올렸는데 아직 진단하지 않은 학생(최종 결과가 정해진 학생은 뺌)" },
    ...midChips(rows),
    { key: "warn", label: `내신 ${GATE_KO.warn}`, test: (r) => r.last?.gate === "warn", tone: "warn" },
    { key: "fail", label: `내신 ${GATE_KO.fail}`, test: (r) => r.last?.gate === "fail", tone: "bad" },
    ...(rows.some(noFile) ? [{ key: "nofile", label: "생기부 없음", test: noFile, title: "올린 생기부 파일이 없는 학생" }] : []),
  ];
}

/** 표 칸 다듬기(두 작업공간 같음): 한 칸에 한 정보(항목 117 원리 14) — 학생 · 센터 · 학교 를 따로 붙여 둔다(학교 칸이 없는 목록은 센터 바로 뒤에 넣음).
 *  입시 학년도 칸은 학년도를 '전체'로 볼 때만 */
const SCHOOL_COL: Col<Row> = { key: "s", label: "학교", fit: true, value: (r) => sch(r.school_name), cell: (r) => sch(r.school_name) || html`<span class="note">미입력</span>` };
function lean(cols: Col<Row>[]): Col<Row>[] {
  // 네 목록(생기부 · 자소서 · 면접 · 지원·합격)의 앞 칸 = 학생 · 센터 · 학교 · (B 는 학급) — 항목 117 점검 1 총괄 결정(앞선 msg_880f9b7b7a47 의 'B 는 학급을 센터 자리'를 바꿈).
  // 까닭: 내신 · 모의고사 입력 표와 실전특강 명단이 이미 이름 바로 뒤 센터이고, 입력 표는 붙여넣기 칸 차례라 옮길 수 없어 사이트 전체를 이 기준 하나로 맞춘다
  const kept = cols.filter((c) => !["s", "c", "cg", "y"].includes(c.key)).map((c) => (c.key !== "n" ? c : { ...c, label: "학생", fit: true, left: true })), sc = cols.find((c) => c.key === "s");
  // 생기부 진단 표의 진단 결과표 칸(v)은 학생 이름 바로 뒤에 붙여 둔다(원장님 결정 12-22 6번 — 가장 많이 누르는 칸). 센터 · 학교는 그 뒤
  const at = kept.findIndex((c) => c.key === "n") + 1 + (kept[kept.findIndex((c) => c.key === "n") + 1]?.key === "v" ? 1 : 0), cc = cols.filter((c) => c.key === "c" || c.key === "cg" || (c.key === "y" && !L.year)); // 센터(B 는 학급) · 입시 학년도(관리 중 전체일 때만, 학교 뒤)
  // 학생 줄 표 공통 차례(항목 117 점검 1): 이름 → 센터 → 학교 → 학년(B 는 학급) → 그 밖. 학급은 센터가 아니므로 학교 뒤
  const cs = cc.filter((c) => c.key === "c"), cg = cc.filter((c) => c.key === "cg"), yr = cc.filter((c) => c.key === "y");
  return [...kept.slice(0, at), ...cs, sc ? { ...sc, label: "학교", fit: true } : SCHOOL_COL, ...cg, ...yr, ...kept.slice(at)];
}
const stop = (e: Event) => e.stopPropagation();
/** 목록 주소(지금 메뉴의, 마지막으로 연 목록 — 영재학교 자소서·자소서 기반 질문이면 그 목록, 항목 170) · 그 위 큰 창 주소(?v=종류.학생.번호…) */
const listHref = (app: App, m = isAdmMenu(app.route.menu) ? app.route.menu : "record") => (Object.hasOwn(LIST_PAGES, page0) && admOuter([page0]).menu === m ? admHref(app.ws, page0) : href(app.ws, m));
const dlgHref = (app: App, ...v: (string | number)[]) => withQ(listHref(app), { ...qOf(), v: v.join(".") });
const openA = (e: Event) => { stop(e); markOpen(); };

// 파일은 있고 진단 전인 줄은 '생기부 올리기' 칸에 [다시 올리기] — '-' 만 있어 옆의 [원본 보기]로 잘못 들어가던 것(찾기 시험 여섯째 A23)
/** 생기부 진단 표 칸(작업공간 A): 학생 · 결과표 · 센터 · 학교 · 진단 · 반영 학기 · 점수 · 내신 관문 · [생기부 올리기] · [진단하기] · 원본 — 거름을 바꿔도 칸은 같다.
 *  한 칸에 한 종류 단추. 할 수 없거나 값이 없으면 빈칸 — '-' 는 없음 · 아직 · 할 수 없음이 같은 표시라 할 일이 안 보였다(낱말 ③) */
function diagCols(app: App, target: number): Col<Row>[] {
  const ed = can(app, "admission", "editor"), D = html``; // 할 일이 남은 칸만 글로, 나머지는 빈칸
  return [
    { key: "n", label: "학생", left: true, value: (r) => label(r), cell: (r) => html`<a class="lnk" href=${withQ(admHref(app.ws, r.student_id), qOf())} @click=${stop}>${shownIn(r, { school: r.school_name, center: cn(app, r.center_id) })}</a>${isManage(r) ? nothing : html` <span class="chip" title="자소서·면접·합불·학생 링크는 하지 않음">${WORK_KO.record}</span>`}${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing} ${jobChip(r)}` },
    // 진단 결과표는 학생 이름 바로 뒤(가장 많이 누르는 칸 — 원장님 결정 12-22 6번)
    { key: "v", label: "진단 결과표", act: true, value: (r) => (r.last ? 1 : 0), cell: (r) => (r.last ? html`<a class="lnk" href=${dlgHref(app, "r", r.student_id, r.last.id, "parent")} @click=${openA}>결과표 보기</a>` : D) },
    { key: "c", label: "센터", center: true, value: (r) => cn(app, r.center_id) }, { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "d", label: "진단", value: (r) => r.last?.created_at ?? (r.files ? "1" : "0"),
      cell: (r) => (r.last ? nw(ymd(r.last.created_at)) : r.files ? html`<span class="note">진단 전</span>` : html`<span class="note" title="올린 생기부 파일이 없습니다">생기부 없음</span>`) },
    { key: "t", label: "반영 학기", value: (r) => (r.last ? ({ A: 1, B: 2, C: 3, ALL: 4 })[r.last.stage] : null), cell: (r) => (r.last ? nw(TERM_UP[r.last.stage]) : D) }, // 한 줄 — '1- / 2까지' 로 끊기지 않게
    { key: "p", label: "생기부 점수", num: true, high: true, value: (r) => r.last?.total ?? null,
      cell: (r) => (r.last?.total != null ? html`<b style=${r.last.total >= target ? "color:var(--ok)" : ""}>${nt(r.last.total)}</b>` : D) },
    { key: "ck", label: "생기부 확인", value: (r) => (r.last?.owner_ask ? 1 : null), cell: (r) => (r.last?.owner_ask ? askChip() : D) }, // 점수 칸에는 점수만 — 한 칸에 한 종류(요구 32)
    { key: "g", label: "내신으로 지원", value: (r) => (r.last?.gate ? ({ blank: -1, fail: 0, warn: 1, pass: 2 })[r.last.gate] : null),
      cell: (r) => (r.last?.gate ? html`<span class=${GATE_CLS[r.last.gate]}>${GATE_KO[r.last.gate]}</span>` : D) },
    { key: "up", label: "생기부 올리기", act: true, value: (r) => r.files, cell: (r) => (!r.files && ed && r.track_status === "active" ? diagMainBtn(app, r) as TemplateResult : r.files && !r.last && ed && r.track_status === "active" ? reupLink(app, r) : D) },
    ...(can(app, "admission", "admin") ? [{ key: "r", label: "진단하기", act: true, value: () => "", cell: (r: Row) => (r.job === "queued" ? html`<a class="btn sm" data-act="diag-resume" href=${withQ(admHref(app.ws, r.student_id), qOf())} @click=${stop}>이어서 진단</a>` : r.files && !r.last && r.track_status === "active" ? diagMainBtn(app, r) as TemplateResult : D) }] : []), // 진단은 관리 권한만 — 아니면 칸을 두지 않음(총괄 결정 12-24)
    { key: "f", label: "생기부 원본", act: true, value: (r) => r.files, cell: (r) => (r.files ? html`<a class="lnk" data-act="record-file" href=${dlgHref(app, "f", r.student_id)} @click=${openA}>원본 보기</a>` : D) },
  ];
}

/** 목록 위 큰 창(주소 ?v=): r = 진단 결과표(학생·진단·종류) · b = 점수 근거(학생·진단) · f = 생기부 보기(학생) · e = 자소서 보기(학생·등록 번호).
 *  앞·뒤 학생 = 표의 지금 차례(칩·거름·정렬 그대로) 가운데 그 창을 열 수 있는 학생 */
function listDialog(app: App, order: Row[]): TemplateResult | typeof nothing {
  if (!L.v) return nothing;
  const [k, sid = "", a = "", b = ""] = L.v.split(".");
  const close = () => closeTo(withQ(listHref(app), qOf()));
  const near = (ok: (r: Row) => boolean, to: (r: Row) => string) => {
    const xs = order.filter(ok), i = xs.findIndex((r) => r.student_id === sid);
    return i < 0 ? undefined : { prev: xs[i - 1] ? to(xs[i - 1]) : undefined, next: xs[i + 1] ? to(xs[i + 1]) : undefined, pos: `${i + 1} / ${xs.length}` };
  };
  const edit = admHref(app.ws, sid);
  if (L.view === "diag" && (k === "r" || k === "b") && sid) {
    const mode = k === "r" ? (b || "parent") : "basis";
    const nav = near((r) => !!r.last, (r) => dlgHref(app, k, r.student_id, r.last!.id, ...(k === "r" ? [mode] : [])));
    if (k === "b") {
      const row = order.find((r) => r.student_id === sid);
      const tabs = html`<div class="dg-tabs" role="tablist" aria-label="진단 결과표 종류">${(["parent", "teacher"] as const).map((m) =>
        html`<a role="tab" aria-selected="false" href=${dlgHref(app, "r", sid, a || row?.last?.id || 0, m)} @click=${(e: Event) => { e.preventDefault(); replaceHash(dlgHref(app, "r", sid, a || row?.last?.id || 0, m)); }}>${({ parent: "학부모용", teacher: "선생님용" })[m]}</a>`)}
        <a role="tab" aria-selected="true" class="on">점수 근거</a></div>`;
      return bigView({ label: "점수 근거", title: html`${row ? label(row) : ""} 점수 근거`, close, nav, tabs,
        actions: html`<a class="btn sm" href=${admHref(app.ws, sid, "basis")}>고치러 가기</a>`,
        body: basisBody(app, sid, Number(a) || 0, (v) => replaceHash(dlgHref(app, "b", sid, v)), true, undefined, true) });
    }
    const p = reportDialog(app, a, mode, { modeHref: (m) => dlgHref(app, "r", sid, a, m), basisHref: dlgHref(app, "b", sid, a), editHref: edit });
    return bigView({ label: "진단 결과표", close, nav, ...p });
  }
  if (L.view === "diag" && k === "f" && sid) {
    const nav = near((r) => r.files > 0, (r) => dlgHref(app, "f", r.student_id));
    return bigView({ label: "생기부 보기", close, nav, ...recordDialog(app, sid, edit) });
  }
  if (L.view === "essay" && k === "e" && sid && /^[1-9]\d*$/.test(a)) {
    const nav = near((r) => !refOff(r), (r) => dlgHref(app, "e", r.student_id, r.track_id));
    return bigView({ label: "자소서 보기", close, nav, ...essayDialog(app, sid, Number(a), admHref(app.ws, sid, "essay", a), (() => { const r = order.find((x) => x.student_id === sid); return r ? label(r) : ""; })()) });
  }
  return nothing;
}

const setChip = (app: App) => (k: string) => { L.chip = k; markQ("admission", qOf(true)); app.redraw(); };
/** only = 왼쪽에서 연 목록의 이름(제목) */
function listMain(app: App, only = ""): TemplateResult {
  if (L.err) return html`${head({ title: only || "생기부 진단" })}<div class="content"><div class="card"><div class="empty" role="alert">${L.err}
    <div style="margin-top:12px"><button class="btn" @click=${() => { L.err = ""; void loadList(app); app.redraw(); }}>다시 시도</button></div></div></div></div>`;
  if (!L.data) return html`<div class="loading" role="status" aria-live="polite">불러오는 중…</div>`;
  const all = base(), list = filtered(), target = L.data.target;
  const sci = L.view === "sci", es = L.view === "essay", iq = L.view === "iq";
  // 자소서·예상질문 칸: 열쇠(작업공간·끝낸 학생 보기·불러온 횟수)가 바뀌면 앞 요청을 기다리지 않고 바로 부른다(열쇠는 부를 때 적음 — 같은 열쇠는 두 번 부르지 않음)
  if (es && (EL.ws !== app.ws || EL.done !== L.withDone || EL.seen !== E.loads || (!EL.data && !EL.loading)) && !EL.err) { EL.seen = E.loads; void loadEssayList(app, L.withDone); }
  if (iq && (IL.ws !== app.ws || IL.done !== L.withDone || IL.seen !== Q.loads || (!IL.data && !IL.loading)) && !IL.err) { IL.seen = Q.loads; void loadIqList(app, L.withDone); }
  // 작업공간 B(외고·국제고, 7단계): 칸·숫자·안내가 다르다(foreign_list.ts·foreign_pass.ts). [면접] 보기는 공통과제 상태도 받는다
  const fo = isFo(app.ws), info = infoMode(app, sci, L.withDone); // info = 지원·합격 [연락처] 표(두 작업공간·입력 이상, 167 — infolist.ts)
  if (fo && iq && (AL.ws !== app.ws || AL.seen !== Q.loads || (!AL.data && !AL.loading)) && !AL.err) { AL.seen = Q.loads; void loadAsgList(app); }
  // 두 작업공간 같은 lean(학생 칸 아래 학교 · 학년도 칸은 '관리 중 전체'일 때만, 다섯째 묶음)
  const cols: Col<Row>[] = fo ? lean(iq ? foIqCols(app) : es ? essayCols(app, (r) => dlgHref(app, "e", r.student_id, r.track_id)) : info ? infoCols(app) : sci ? foSciCols(app)
      : foDiagCols(app, all, (r) => html`<a class="lnk" data-act="record-file" href=${dlgHref(app, "f", r.student_id)} @click=${openA}>원본 보기</a>`))
    : lean(iq ? iqCols(app) : es ? essayCols(app, (r) => dlgHref(app, "e", r.student_id, r.track_id)) : info ? infoCols(app) : sci ? sciCols(app) : diagCols(app, target));
  // 좁은 폭 차례(항목 117 E8): 줄 끝 단추·합불 고르기가 그 줄의 주된 일인 생기부·합격·링크 목록은 좁은 화면에서 학생 바로 뒤에(센터 등은 그 뒤). 자소서·면접 목록도 상태·할 일 칸을 학생 뒤로(PR 315 판)
  //   [연락처·담당]은 학생 → 연락처 둘 → [입시 정보] 차례(그 표를 여는 까닭이 연락처)
  const narrow = info ? ["n", "pp", "sp", "m"] : sci ? ["n", ...(fo ? ["result_1st", "result_final"] : kindKeys(L.kind))] : es ? ["n", "st", "todo", "go"] : iq ? ["n", "q", "qn", "an", "qa", "rec", "recn", "reca", "ps", "psn", "psa"] : ["n", "up", "r", "v", "p"];
  const chips = chipsOf(list);
  const shown = byChip(sci || es || iq ? [...list].sort((a, b) => Number(a.is_reference) - Number(b.is_reference)) : list, chips, L.chip);
  const loadErr = (msg: string, retry: () => void) => html`<div class="callout al-in" role="alert">${msg} <button class="btn sm" @click=${retry}>다시 시도</button></div>`;
  const qc = chips.length && !chipsInSide() ? qchips(list, chips, L.chip, setChip(app)) : nothing; // 거름은 한 줄 한 곳 — 알약도 조건 줄 안. 건수가 알약 '전체'에 있으면 제목 옆엔 안 적음(같은 수 한 곳)
  return html`${head({ title: only, chips: chips.length ? undefined : html`<span class="hcount">${shown.length}명</span>`, cond: cond(app, qc, chips.find((c) => c.key === L.chip)?.label ?? ""), primary: regBtn(app, "btn pri"), tabs: sliceTabs(listHref(app), qOf()), tab: SL.kind, // 작업공간 A 면접 [영재학교 | 과학고]
    // 합격·링크: 합불은 고르면 바로 저장 — 머리 오른쪽 공용 저장 표시(화면_기준 4-5)
    save: sci ? passSave() : undefined,
    // 작업공간 B: 공통면접질문 보기(입력 권한 이상, 54번 E-11) — 면접 목록에만(다섯째 묶음)
    actions: fo && iq && can(app, "admission", "editor") ? html`<button class="btn" @click=${() => ciqViewDialog(can(app, "admission", "admin") ? { href: href(app.ws, "interview", "settings"), go: openCiqTab } : undefined)}>공통면접질문</button>` : undefined })}
    <div class="content">
      ${sci ? infoBar(app, L.withDone, fo ? nothing : kindSeg(app)) : nothing}
      ${all.length ? otherYears(app, (L.data.rows).filter((r) => (!L.center || String(r.center_id ?? "") === L.center) && inWork(r) && (!L.q.trim() || (r.name + r.school_name + sch(r.school_name)).includes(L.q.trim()))), () => markQ("admission", qOf(true))) : nothing}
      ${fo ? classLine(all) : L.view === "diag" ? html`<p class="note" data-testid="adm-score-note" style="margin:0 0 8px">생기부 점수: 400점 만점, 목표 ${target}점. 목표를 채운 점수는 초록으로 보입니다.</p>` : nothing}${es || iq || (sci && !info) ? refNote(app, shown) : nothing}
      ${all.some((r) => r.job === "queued") ? html`<div class="callout al-in" role="status">'진단하다 멈춤' 학생은 창이 닫혀 진단이 멈춰 있습니다. [이어서 진단]으로 그 학생 화면을 열어 두면 이어집니다.</div>` : nothing}
      ${L.data.ai || es || iq || fo || sci ? nothing : aiWhy(app, { code: "ai_off", msg: "" }, "AI 키가 아직 없어 생기부 올리기·진단을 할 수 없습니다. 관리자에게 AI 키를 넣어 달라고 요청하세요.")}
      ${iq && IL.err ? loadErr(IL.err, () => { IL.err = ""; void loadIqList(app, L.withDone); }) : nothing}
      ${fo && iq ? asgErr(app) : nothing}
      ${es && EL.err ? loadErr(EL.err, () => { EL.err = ""; void loadEssayList(app, L.withDone); }) : nothing}
      <div class="lst"><div class=${`card adm-list${iq ? ` iqc-${SL.iq || "both"}` : ""}`}>
        ${table(shown, cols, L.tbl, { redraw: app.redraw, narrow, dense: cols.some((c) => c.key === "ck" || c.key === "of"), rowCls: sci && !fo && L.kind === "sci" ? (r) => (giftedOnly(r) ? "faded" : "") : undefined, onRow: (r) => (iq ? (openSlice(r), admGo(app.ws, r.student_id, "interview", String(r.track_id))) : es ? (preferKind(r.track_id, SL.kind), admGo(app.ws, r.student_id, "essay", String(r.track_id))) : void (location.hash = withQ(admHref(app.ws, r.student_id), qOf()))),
          empty: all.length ? "조건에 맞는 학생이 없습니다." : slicedAway(() => base(false).length) || emptyYear(app) || (!newRegOk(app) ? "입시 학생이 없습니다. 입시 등록은 입시 입력 권한이 있는 선생님이 합니다." : `입시 학생이 없습니다. [+ 학생 등록]으로 '${fo ? "외고·국제고" : "영재학교·과학고"}' 입시 학생을 등록하세요.`) })}
      </div></div>
    </div>${listDialog(app, sortRows(shown, cols, L.tbl))}`;
}
