// 입시 › 생기부 진단 › 진단 결과표 3종(학부모용·선생님용·관리자용) — 원본 생기부분석 viewResult(7f88baf index.html 1408~1531)·xShow·downloadPdf. 6-4.
// 주소: #/<작업공간>/admission/<학생 id>/report/<진단 번호>/<parent|teacher|admin>
// 글자·순서·쪽은 원본과 같게(52번 4-2). 값은 서버 admReport 가 보기마다 고른 것만 온다(선생님용에는 30항목 점수·배점 숫자가 없다, P-1·D-12).
// 화면이 하는 계산은 막대 길이·% 와 점수 링 그리기뿐(원본과 같음). 고정 문구(감점 주의 2줄·안내 문장)는 원본 화면에 박힌 글 그대로.
// 인쇄·PDF 는 학부모용만(원본과 같음). PDF 는 외부 도구 없이(shared/core/pdf.ts) 원본과 같은 규칙으로 자른다: A4 폭 184mm, 쪽 높이 271mm,
//   상자(조언·카드·칸·문단 등) 경계에서 자르고 제목 바로 뒤에서는 자르지 않음, 3배 해상도, JPEG 92%.
import { html, nothing, type TemplateResult } from "lit-html";
import { numText as nt } from "../../shared/core/numtext";
import { api } from "../../shared/core/api";
import { pct0 } from "../../shared/core/round1";
import { brandSettled } from "../../shared/core/brand";
import { download, jpegOf, pageImage, pdfOfJpegs, safeName } from "../../shared/core/pdf";
import { admHref } from "../../shared/core/route";
import { ask, errMsg, every, openDialog, toast } from "../../shared/ui/ui";
import { marginBoxes } from "../../shared/ui/paper";
import { failHere } from "../../shared/ui/net";
import { type App, can, centersOf } from "../../shell/app";
import { head } from "../../shell/layout";
import { printAs } from "./print";
import { GATE_BLANK, gateOf, type Job, label, noTermList, sch, type Stage, TERM_UP } from "./state";
import { askNote } from "./owner"; import "./report.css";
import CSS from "./report.css?inline";
import { admCrumb } from "./crumb";
import { swapTo } from "./bigview";
import { dgHead, dgStu, noPicDeep, TERM_CHECKS } from "./dgframe"; import { cameBack, newSeen } from "../../shell/fresh";
import { basisPart, missBox, overallBox, type PaperItem } from "./dgbasis";

export type Mode = "parent" | "teacher" | "admin";
const MODE_KO: Record<Mode, string> = { parent: "학부모용", teacher: "선생님용", admin: "관리자용" };
/** 원본 TERM_KO */
const TERM_KO: Record<Stage, string> = { A: "1학년 2학기", B: "2학년 1학기", C: "2학년 2학기", ALL: "3학년 1학기" }; // ALL = 3-1까지(생기부 전체, 항목 116 고칠 것 3)
const AREA_KO = ["학업역량", "진로적합성", "인성"];
/** 남은 학기 최대 도달 숫자 아래 한 줄(원장님 12-22 17번): 더해지는 점수는 거의 개수로 세는 항목(활동 수 등)에서 나온다 — 셈은 옛 계산 그대로 */ const BEST_NOTE = "활동 개수를 늘렸을 때";
/** 감점 주의 고정 문구(원본 penaltyLines — AI 문장이 아니라 화면에 박힌 글). 24번·30번 항목이 있을 때 */
const PENALTY: [number, string][] = [
  [24, "무단(미인정) 결석·지각·조퇴가 생기지 않도록 출결을 관리하십시오."],
  [30, "학교폭력·징계 관련 기록이나 인성 결함을 지적하는 표현(예: 이기적, 산만함, '~하려는 노력이 필요함')이 생기부에 기재되지 않도록 학교생활을 관리하십시오."],
];

interface Cell { no: number; title: string; status: string; xp: boolean; current?: number; max?: number; pct?: number | null }
type Act = string | { what: string; why?: string; how: string };
interface Rep {
  mode: Mode;
  scores: { currentTotal: number; bestCaseTotal: number; targetScore: number; gapToTarget: number; bestCaseBand: string; areaCurrent: number[]; areaMax: number[]; areaRemaining: number[] };
  gate: { status: "pass" | "warn" | "fail"; message: string; counted: number; belowA: string[]; remainingTerms: string[]; sum: string } | null;
  items: Cell[] | null;
  advice: { summary: string; items: { no: number | null; title: string; right: string; advice: string; examples: string[] }[]; shortage: string[] } | null;
  roadmap: { kind: "new"; tasks: { what: string; term: string; how: string; why: string }[]; finalChecks: string[] }
    | { kind: "old"; terms: { term: string; focus: string; actions: Act[]; checks: string[] }[] } | { kind: "none" };
  penalty: Record<"24" | "30", boolean>; overall: string; basis: PaperItem[];
}
interface Resp {
  student: { id: string; name: string; name_no: number; same_tag?: string; center_id: number | null; center?: string; school_name: string };
  diagnosis: { id: number; stage: Stage; created_at: string; record_file_id: number | null; has_file: boolean; has_advice: boolean; owner_ask?: boolean; no_terms?: string[] };
  report: Rep;
}

const R = { key: "", data: null as Resp | null, err: "", busy: "", stop: null as (() => void) | null, seen: newSeen() };
async function load(app: App, did: number, mode: Mode): Promise<void> {
  const key = `${did}/${mode}`;
  try { const d = noPicDeep(await api<Resp>("admReport", { diagnosis_id: did, mode })); if (R.key === key) { R.data = d; R.err = ""; } } catch (e) { if (R.key === key) R.err = errMsg(e); }
  app.redraw();
}

/** 진단 결과표 큰 창(목록 위, bigview.ts) 한 벌: 제목·종류 탭·단추·종이. modeHref = 종류 탭 주소(창 주소), 점수 근거 탭은 부르는 쪽이 basisHref 로 */
export function reportDialog(app: App, did0: string, mode0: string, o: { modeHref: (m: Mode) => string; basisHref: string; editHref: string }):
  { title: string | TemplateResult; tabs?: TemplateResult; actions?: TemplateResult; body: TemplateResult } {
  const did = Number(did0), mode: Mode = mode0 === "teacher" || mode0 === "admin" ? mode0 : "parent";
  ensure(app, did, mode);
  if (R.err) return { title: "진단 결과표를 열 수 없습니다", body: html`<div class="card"><div class="empty" role="alert">${R.err}
    <div style="margin-top:12px"><button class="btn pri" @click=${() => { R.key = ""; R.err = ""; app.redraw(); }}>다시 시도</button></div></div></div>` };
  const d = R.data;
  if (!d) return { title: "진단 결과표", body: html`<div class="loading" role="status" aria-live="polite">진단 결과표 불러오는 중…</div>` };
  const s = d.student, a = d.diagnosis, par = mode === "parent", name = label(s), fname = fileName(s, a.stage, mode);
  const isAdmin = can(app, "admission", "admin");
  const tab = (m: Mode) => m === "admin" && !isAdmin ? nothing
    : html`<a role="tab" aria-selected=${m === mode} class=${m === mode ? "on" : ""} href=${o.modeHref(m)} @click=${swapTo(o.modeHref(m))}>${MODE_KO[m]}</a>`;
  return {
    title: html`${name} 진단 결과표 <span class="chip">반영 학기 ${TERM_UP[a.stage]}</span>`,
    tabs: html`<div class="dg-tabs" role="tablist" aria-label="진단 결과표 종류">${tab("parent")}${tab("teacher")}${tab("admin")}
      <a role="tab" aria-selected="false" href=${o.basisHref} @click=${swapTo(o.basisHref)}>점수 근거</a></div>`,
    actions: html`${par ? html`<button class="btn sm" @click=${() => printIt(fname)}>인쇄</button>
        <button class="btn sm" @click=${(e: Event) => pdf(e.currentTarget as HTMLButtonElement, fname)}>PDF로 저장</button>` : nothing}
      <a class="btn sm" href=${o.editHref}>고치러 가기</a>`,
    body: dgPaper(app, d, mode),
  };
}
const fileName = (s: Resp["student"], stage: Stage, mode: Mode) => `[진단 결과표] ${label(s)} ${sch(s.school_name)} ${TERM_KO[stage]}까지${mode === "teacher" ? " 선생님용" : ""}`.replace(/\s+/g, " ");
/** 지금 열쇠(진단·종류)의 결과표를 부른다(바뀌면 앞 요청을 기다리지 않음 — 늦게 온 앞 응답은 load 가 버림) */
const NO_ADMIN = "관리자용 진단 결과표는 관리 권한이 있어야 볼 수 있습니다. 관리자에게 권한을 요청하세요.";
function ensure(app: App, did: number, mode: Mode): void {
  const key = `${did}/${mode}`, back = cameBack(R.seen);
  if (R.key === key) { if (back && R.data) void load(app, did, mode); return; } // 다시 열면 보이던 것은 둔 채 새로 받음
  R.stop?.(); Object.assign(R, { key, data: null, err: "", busy: "", stop: null });
  // 관리자용은 관리 권한만 — 서버도 같은 말로 막지만 요청을 보내기 전에 화면이 먼저 알린다
  if (mode === "admin" && !can(app, "admission", "admin")) { R.err = NO_ADMIN; return; }
  void load(app, did, mode);
}
/** 결과표 종이(종류 경고 + 쪽들) — 화면(reportMain)과 큰 창이 같이 쓴다 */
function dgPaper(app: App, d: Resp, mode: Mode): TemplateResult {
  const s = d.student, a = d.diagnosis, par = mode === "parent", adm = mode === "admin";
  const center = s.center || (centersOf(app).find((c) => c.id === s.center_id)?.name ?? ""); // 서버가 준 이름(지난 센터 포함) 먼저
  return html`<div class=${`dg${par ? "" : " lock"}`}>
    ${a.owner_ask ? askNote() : nothing}${adm ? html`<div class="dg-warn">관리자 전용 보기 · 항목별 점수·배점 포함 · 학부모에게 제공하지 마세요</div>`
      : mode === "teacher" ? html`<div class="dg-warn">선생님용 보기 · 인쇄·PDF 불가 · 학부모에게 제공하지 마세요</div>` : nothing}
    ${par ? nothing : html`${a.no_terms?.length ? html`<div class="dg-warn" aria-label="성적 누락 안내">${noTermList(a.no_terms)} 성적이 생기부 파일에 없어 그 학기는 만점으로 셈했습니다</div>` : nothing}<div class="dg-pnote">선생님용·관리자용 화면은 인쇄할 수 없습니다. 학부모용 탭에서 인쇄해 주세요.</div>`}
    ${pages(app, d.report, { name: label(s), school: s.school_name, center, center_id: s.center_id, stage: a.stage, did: a.id, no_terms: par ? a.no_terms : [] })}</div>`;
}

export function reportMain(app: App, sid: string, did0: string, mode0: string): TemplateResult {
  const did = Number(did0), mode: Mode = mode0 === "teacher" || mode0 === "admin" ? mode0 : "parent";
  ensure(app, did, mode);
  const back = admHref(app.ws, sid);
  if (R.err) return html`${head({ crumb: admCrumb(app), title: "진단 결과표를 열 수 없습니다" })}<div class="content">${R.err === NO_ADMIN ? nothing : failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); })}<div class="card"><div class="empty">${R.err === NO_ADMIN ? R.err : nothing}
    <div style="margin-top:12px"><a class="btn" href=${back}>학생 화면으로</a></div></div></div></div>`;
  const d = R.data;
  if (!d) return html`<div class="loading">불러오는 중…</div>`;
  const s = d.student, a = d.diagnosis, par = mode === "parent";
  const name = label(s);
  const fname = fileName(s, a.stage, mode);
  const isAdmin = can(app, "admission", "admin");
  const tab = (m: Mode) => m === "admin" && !isAdmin
    ? html`<a role="tab" aria-selected="false" @click=${() => toast(NO_ADMIN, "bad")}>${MODE_KO[m]}</a>`
    : html`<a role="tab" aria-selected=${m === mode} class=${m === mode ? "on" : ""} href=${admHref(app.ws, sid, "report", String(a.id), m)}>${MODE_KO[m]}</a>`;
  return html`${head({ crumb: admCrumb(app), title: html`${name} 진단 결과표`, chips: html`<span class="chip info">${MODE_KO[mode]}</span><span class="chip">반영 학기 ${TERM_UP[a.stage]}</span>` })}
  <div class="content"><div class="dg-wrap">
    <div class="dg-bar noprint"><a href=${back}>← ${name} 학생</a><span class="sp"></span>
      ${a.has_file && a.record_file_id ? html`<button class="btn" @click=${() => openOriginal(a.record_file_id!)}>원본 생기부 PDF 열기</button>` : nothing}
      ${a.has_advice && isAdmin ? html`<button class="btn" ?disabled=${!!R.busy} @click=${() => void redo(app, a.id)}>${R.busy || "조언 다시 만들기"}</button>` : nothing}
      ${par ? html`<button class="btn pri" id="pdfdl" @click=${(e: Event) => pdf(e.currentTarget as HTMLButtonElement, fname)}>PDF로 저장</button>
        <button class="btn" @click=${() => printIt(fname)}>인쇄</button>` : nothing}
    </div>
    <div class="dg-tabs noprint" role="tablist" aria-label="진단 결과표 종류">${tab("parent")}${tab("teacher")}${tab("admin")}</div>
    ${dgPaper(app, d, mode)}
  </div></div>`;
}

/** 쪽들(원본 viewResult 의 section.page 들). 화면 시험이 원본과 글자를 대조한다 */
function pages(app: App, r: Rep, w: { name: string; school: string; center: string; center_id: number | null; stage: Stage; did: number; no_terms?: string[] }): TemplateResult {
  const s = r.scores, g = r.gate, par = r.mode === "parent", adm = r.mode === "admin", blank = !!g && gateOf(g) === "blank"; // blank: 반영할 성적이 한 과목도 없으면 통과가 아니라 '성적 없음'
  // 3학년 1학기까지(생기부 전체, 항목 116 고칠 것 3): 남은 학기가 없다 — '남은 학기(…)'·'+0점' 대신 끝난 생기부라고 쓴다(원본에 없던 단계라 원본 글과 대조하지 않음)
  const fin = w.stage === "ALL";
  const FIN_GATE = { fail: "3학년 1학기까지 반영한 내신 기준으로는 서류 평가에서 불리한 상태입니다. 남은 학기가 없어 내신은 이대로 반영되니, 서류·면접 준비에 집중하세요.",
    warn: "3학년 1학기까지 반영한 내신에 B가 2개 있습니다. 남은 학기가 없어 내신은 이대로 반영됩니다.", pass: "3학년 1학기까지 반영한 내신 기준이 안정적입니다." } as const;
  const head3 = dgHead(app, "생기부 진단 결과표", w.center_id, w.center); // 머리 로고 차례는 dgframe.ts(총괄 결정 2)
  const foot = html`<div class="dg-pf"><span>생기부 진단 · ${w.name}</span><span></span></div>`;
  const bar = (b: { name: string; cur: number; max: number; rem: number }, tot = false) => {
    // 배점(max)이 없는 진단(점수 칸이 빈 옛 자료)은 0% — NaN 이 글·막대 폭에 나오지 않게(총괄 msg_6534f48c2746 1)
    const c = Math.max(0, b.cur), p1 = b.max > 0 ? c / b.max * 100 : 0, p2 = b.max > 0 ? Math.max(0, Math.min(b.rem, b.max - c)) / b.max * 100 : 0;
    return html`<div class=${`dg-ar${tot ? " tot" : ""}`}><div class="dg-arh"><b>${b.name}</b><span class="dg-arn"><em>${nt(b.cur)}</em> / ${nt(b.max)}점</span></div>
      <div class="dg-trk"><i class="a" style=${`width:${p1}%`}></i><i class="b" style=${`left:${p1}%;width:${p2}%`}></i></div>
      <div class="dg-arf"><span>달성 ${pct0(c, b.max)}%</span><span>${fin ? "남은 학기 없음" : `남은 학기에 최대 +${nt(b.rem)}점`}</span><span>만점까지 ${nt(b.max - c)}점</span></div></div>`;
  };
  const gateHtml = g ? html`<div class=${`dg-gate ${blank ? "warn" : g.status}`}><b class="t">${blank ? "성적 없음" : g.status === "fail" ? "위기" : g.status === "warn" ? "주의 (B 2개)" : "현재 통과"}</b>
    <div>${blank ? GATE_BLANK : fin ? FIN_GATE[g.status] : g.status === "fail" ? "내신 기준에서 위기 단계입니다. 남은 학기 성취도 관리가 가장 중요합니다." : g.message}</div>
    <div class="dg-muted s">반영 과목 ${g.counted}개</div>
    ${blank ? nothing : html`<div class="s"><b>B 이하 과목:</b> ${g.belowA.length ? g.belowA.join(", ") : "없음 (전 과목 A)"}</div>`}
    ${g.sum ? html`<ul><li>${g.sum}</li></ul>` : nothing}</div>` : nothing;
  // 점수 링: 현재(진한 색) + 남은 학기 최대(연한 색) + 목표 눈금(원본 R=78, 188×188)
  const RR = 78, C = 2 * Math.PI * RR, pc = Math.max(0, s.currentTotal) / 400, pb = Math.max(pc, Math.min(1, s.bestCaseTotal / 400)), tg = Math.min(1, s.targetScore / 400);
  const ta = tg * 2 * Math.PI, tx1 = 94 + (RR - 9) * Math.cos(ta), ty1 = 94 + (RR - 9) * Math.sin(ta), tx2 = 94 + (RR + 9) * Math.cos(ta), ty2 = 94 + (RR + 9) * Math.sin(ta);
  const ring = html`<div class="dg-ring"><svg viewBox="0 0 188 188" aria-hidden="true">
    <circle class="trk0" cx="94" cy="94" r=${RR} fill="none" stroke-width="15"/>
    <circle class="best" cx="94" cy="94" r=${RR} fill="none" stroke-width="15" stroke-dasharray=${`${pb * C} ${C}`} stroke-linecap="round"/>
    <circle class="cur" cx="94" cy="94" r=${RR} fill="none" stroke-width="15" stroke-dasharray=${`${pc * C} ${C}`} stroke-linecap="round"/>
    <line class="tick" x1=${tx1} y1=${ty1} x2=${tx2} y2=${ty2} stroke-width="3" stroke-linecap="round"/></svg>
    <div class="c"><span>현재 점수</span><b>${nt(s.currentTotal)}</b><span>/ 400점</span></div></div>`;
  const hero = html`<div class="dg-hero">${ring}<div class="dg-hs">
      <div><span>목표 ${s.targetScore}점까지 <small>(3-1학기 생기부 기준)</small></span><b>${s.gapToTarget > 0 ? nt(s.gapToTarget) + "점 부족" : "달성"}</b></div>
      <div><span>${fin ? "최종 반영 점수(남은 학기 없음)" : "남은 학기 최대 도달"}</span><b>${nt(s.bestCaseTotal)}점</b>${fin ? nothing : html`<small class="hs-note" data-testid="dg-best-note">${BEST_NOTE}</small>`}</div>
      <div><span>반영 학기</span><b class="sm">${TERM_KO[w.stage]}까지 반영</b></div>
      <div><span>최대 도달 시 지원 구간</span><b class="sm">${s.bestCaseBand}</b></div></div></div>
    <div class="dg-lg hero"><span><i class="k-cur"></i>현재 점수</span>${fin ? nothing : html`<span><i class="k-best"></i>남은 학기 최대 도달</span>`}<span><i class="k-tick"></i>목표 점수 위치</span></div>`;
  const rows = [0, 1, 2].map((i) => ({ name: `영역 ${i + 1} · ${AREA_KO[i]}`, cur: s.areaCurrent[i], max: s.areaMax[i], rem: s.areaRemaining[i] }));

  // ④ 30개 항목(선생님용·관리자용만 — 학부모용은 서버가 항목 값을 보내지 않는다)
  // 합격자 근거 창에 사례가 없을 때 관리에게만 [합격 사례] 탭으로 가는 길(6-6)
  const exHref = can(app, "admission", "admin") ? admHref(app.ws, "exemplars") : "";
  const cell = (i: Cell) => {
    const mx = i.no === 30 ? 0 : i.max ?? 0;
    const pct = adm ? (mx > 0 ? Math.max(0, i.current ?? 0) / mx * 100 : 0) : (i.pct ?? 0);
    const cv = adm ? html`<b>${i.current}</b><span>${i.no === 30 ? "점 (감점)" : "/ " + mx + "점"}</span>`
      : i.pct != null ? html`<b>${pct.toFixed(1)}</b><span>%</span>` : html`<b class="sm">${i.status === "penalized" ? "감점 발생" : "감점 없음"}</b>`;
    return html`<div class=${`dg-cell ${i.status}${i.xp ? " xp" : ""}`} data-no=${i.no} role=${i.xp ? "button" : nothing} tabindex=${i.xp ? "0" : nothing}
      @click=${i.xp ? () => xShow(i.no, i.title, exHref) : nothing} @keydown=${i.xp ? (e: KeyboardEvent) => { if (e.key === "Enter") xShow(i.no, i.title, exHref); } : nothing}>
      <div class="ct">${i.no}. ${i.title}</div><div class="cv">${cv}</div><div class="mb"><i style=${`width:${pct}%`}></i></div></div>`;
  };
  const grp = (r.items ?? []).length ? [[1, 12, 0], [13, 18, 1], [19, 30, 2]].map(([lo, hi, ai]) => html`<div class="dg-grp"><div class="dg-sub"><b>영역 ${ai + 1} · ${AREA_KO[ai]}</b>
      <span>${nt(s.areaCurrent[ai])} / ${nt(s.areaMax[ai])}점</span></div><div class="dg-cells">${r.items!.filter((x) => x.no >= lo && x.no <= hi).map(cell)}</div></div>`) : nothing;

  const adv = r.advice;
  const adviceItems = adv ? html`
    <div class="dg-sum">${adv.summary}</div>
    ${adv.items.length ? html`<div class="dg-sub"><b>우선 보완 항목별 방법</b><small>우선순위 순</small></div>` : nothing}
    ${adv.items.map((x) => html`<div class="dg-adv"><div class="dg-ar2"><b>${x.no != null ? `${x.no}. ` : ""}${x.title}</b>${x.right ? html`<span class="dg-w">${x.right}</span>` : nothing}</div><div>${x.advice}</div>
      ${x.examples.length ? html`<div class="dg-ex"><b>합격자 기록 사례</b><div class="dg-chips">${x.examples.map((e) => html`<span>${e}</span>`)}</div></div>` : nothing}</div>`)}`
    : html`<p class="dg-muted">조언을 만들지 못했습니다. ${can(app, "admission", "admin") ? html`<button class="btn sm noprint" ?disabled=${!!R.busy} @click=${() => void redo(app, w.did)}>다시 만들기</button>` : nothing}</p>`;

  // 실행 계획(새 형식 = 우선순위 목록 한 쪽, 옛 형식 = 학기 카드 쪽마다)
  const rm = r.roadmap, newRm = rm.kind === "new";
  const penaltyLines = PENALTY.filter(([no]) => r.penalty[String(no) as "24" | "30"]).map(([, t]) => t);
  const blk = (title: string, small: string, lines: string[]) => (lines.length ? html`<div class="dg-sub"><b>${title}</b><small>${small}</small></div><ul class="dg-wn">${lines.map((t) => html`<li>${t}</li>`)}</ul>` : nothing);
  const rmNote = html`<p class="dg-muted" style="margin:2px 0 8px;font-size:13px">대회·활동 이름은 예시이며 학교마다 개설 여부가 다릅니다. 합격을 보장하지 않습니다.</p>`;
  const gateNote = !g ? nothing : fin || !g.remainingTerms.length
    ? html`<div class=${`dg-gate ${g.status} first`}><b>남은 학기 없음</b><br>3학년 1학기까지 생기부 전체를 반영한 진단입니다. 생기부 점수는 이대로 반영되니, 아래 할 일은 서류·면접에서 기록을 설명하는 데 씁니다.</div>`
    : html`<div class=${`dg-gate ${g.status} first`}><b>가장 먼저: 남은 학기 전 과목 올A 관리</b><br>남은 학기(${g.remainingTerms.join(", ")})는 수학·과학 B 1개도 안 되고, 그 외 과목도 B 3개 이상 또는 C 1개 이상이면 서류 평가에서 불리해질 가능성이 높습니다.</div>`;
  const rmHead = html`<div class="dg-sec t0">${par ? "⑤" : "⑥"} ${fin ? "서류·면접 준비 점검 (남은 학기 없음)" : newRm ? "남은 학기 실행 계획 (우선순위 순)" : "남은 학기별 실행 계획 추천"}</div>${rmNote}${newRm && !fin
    ? html`<p class="dg-muted" style="margin:0 0 8px;font-size:13px">권장 학기는 점수가 반영되는 학기 안에서 앞 학기부터 배정했습니다. 순서대로 실행하되, 학교 일정에 맞춰 같은 학기 안에서 조정해도 됩니다.</p>` : nothing}${gateNote}`;
  const task = (t: { what: string; term: string; how: string; why: string }, i: number) => html`<div class="dg-ac"><div class="n">${i + 1}</div><div><div class="dg-ar2"><b>${t.what}</b><span class="terms">${t.term === "매 학기"
    ? html`<span class="dg-w">매 학기</span>` : String(t.term).split(" · ").map((x) => html`<span class="dg-w">권장 ${x}</span>`)}</span></div>${t.how ? html`<div class="h">${t.how}</div>` : nothing}${t.why ? html`<div class="h why">${t.why}</div>` : nothing}</div></div>`;
  const act = (t: Act, i: number) => typeof t === "string"
    ? html`<div class="dg-ac"><div class="n">${i + 1}</div><div><b>${t}</b></div></div>`
    : html`<div class="dg-ac"><div class="n">${i + 1}</div><div><div class="dg-ar2"><b>${t.what}</b>${t.why ? html`<span class="dg-w">${t.why}</span>` : nothing}</div>${t.how ? html`<div class="h">${t.how}</div>` : nothing}</div></div>`;
  const chk = (checks: string[]) => (checks.length ? html`<div class="dg-sub"><b>학기 말 점검</b></div><ul class="dg-wn">${checks.map((c) => html`<li>${c}</li>`)}</ul>` : nothing);
  const page = (body: unknown) => html`<section class="dg-page">${head3}${body}${foot}</section>`;
  const rmPages = rm.kind === "new"
    // 남은 학기가 없으면 '매 학기 내신 방어' 할 일은 뺀다(더 반영될 학기가 없음)
    ? page(html`${rmHead}<div class="dg-rt2">${(fin ? rm.tasks.filter((t) => t.term !== "매 학기") : rm.tasks).map(task)}</div>${blk("전체 점검 및 감점 주의", fin ? "지켜야 할 점수" : "실행 계획을 마친 뒤 확인 · 지켜야 할 점수", [...(fin ? rm.finalChecks.filter((c) => !TERM_CHECKS.includes(c)) : rm.finalChecks), ...penaltyLines])}`)
    : rm.kind === "old"
    ? rm.terms.map((t, i) => page(html`${i === 0 ? rmHead : nothing}<div class="dg-rt"><div class="dg-rth"><span class="dg-pill">${t.term}학기</span>${t.focus ? html`<span class="f">${t.focus}</span>` : nothing}</div>${t.actions.map(act)}</div>${chk(t.checks)}${i === rm.terms.length - 1 ? blk("감점 주의", "지켜야 할 점수", penaltyLines) : nothing}`))
    : page(html`${rmHead}<p class="dg-muted">실행 계획이 아직 없습니다.</p>${blk("감점 주의", "지켜야 할 점수", penaltyLines)}`);

  return html`
    ${page(html`
      ${dgStu(w.name, [[sch(w.school) || "학교 미입력"], [w.center], [`반영 학기 ${TERM_UP[w.stage]}`, true]])}${missBox(w.no_terms)}
      ${g ? html`<div class="dg-sec t0">① 내신(성취도) 관문 <small>※ 내신 등급 산정에서 음악·미술·체육 등의 과목은 제외됩니다.</small></div>` : nothing}
      ${gateHtml}
      <div class="dg-sec">② 생기부 총점 <small>내신 관문 통과 후 평가</small></div>
      ${hero}
      <div class="dg-sec">③ 영역별 현황</div>
      <div class="dg-lg"><span><i class="k-bar"></i>현재 점수</span>${fin ? nothing : html`<span><i class="k-add"></i>남은 학기에 더 얻을 수 있는 점수</span>`}<span><i class="k-rest"></i>${fin ? "얻지 못한 점수" : "올리기 어려운 부분"}</span></div>
      ${rows.map((x) => bar(x))}
      ${bar({ name: "전체 합계", cur: s.currentTotal, max: 400, rem: s.bestCaseTotal - s.currentTotal }, true)}`)}
    ${par ? nothing : page(html`
      <div class="dg-sec t0">④ 30개 항목 한눈에</div>
      <div class="dg-lg dg-lg3"><span><i class="improvable"></i>보완하면 더 얻을 수 있는 항목</span><span><i class="pending"></i>현재 감점이 없는 감점형 항목</span><span><i class="penalized"></i>현재 감점이 발생한 감점형 항목</span><span><i class="locked"></i>더 올릴 수 없는 항목</span></div>
      ${grp}`)}
    ${page(html`
      <div class="dg-sec t0">${par ? "④" : "⑤"} 총평</div>
      ${overallBox(r.overall)}${adviceItems}
      ${adm && adv && adv.shortage.length ? html`<p class="dg-muted" style="font-size:12.5px;margin-top:8px"><b>사례 부족 분류(관리자 전용):</b> ${adv.shortage.join(" · ")} — 합격 사례를 더 뽑으면 채워집니다.</p>` : nothing}`)}
    ${rmPages}${r.basis.length ? page(basisPart(r.basis, par ? "⑥" : "⑦", AREA_KO, fin)) : nothing}`;
}

/** 원본 PDF: 서버가 10분짜리 주소를 만들면 새 창으로 연다(열람 기록은 서버가 남김) */
async function openOriginal(fid: number): Promise<void> {
  const w = window.open("", "_blank");
  try {
    const r = await api<{ url: string }>("admRecordUrl", { record_file_id: fid });
    if (w) { w.opener = null; w.location.href = r.url; } else toast("새 창이 막혀 있습니다. 브라우저의 팝업 허용을 켜 주세요.", "bad");
  } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}

/** 합격자 근거 창(원본 xShow): 저장된 사례 중 겹침 없이 무작위 7개, 7개보다 많으면 [다른 사례 보기].
 *  사례는 [합격 사례] 탭(6-6)에서 추출해 저장한 것(admission.exemplars). exHref = 관리에게만 그 탭 주소 */
async function xShow(no: number, title: string, exHref = ""): Promise<void> {
  let pool: string[];
  try { pool = noPicDeep((await api<{ items: string[] }>("admExemplars", { no })).items); } catch (e) { toast(errMsg(e), "bad"); return; }
  const pick = () => pool.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).slice(0, 7).map((x) => x[1]);
  let shown = pick();
  const name = `${no}. ${title} · 합격자 근거`;
  const dlg = openDialog(name, () => html`<div class="db">${pool.length ? html`<div class="dg-xq"><ul>${shown.map((v) => html`<li>${v}</li>`)}</ul></div>`
      : html`<p class="dg-muted">이 항목에 저장된 합격 사례가 아직 없습니다.${exHref ? html` <a href=${exHref} @click=${() => dlg.close()}>합격 사례 탭에서 뽑기</a>` : nothing}</p>`}
    <div class="dg-xf"><span>저장된 합격 사례 중 무작위 ${Math.min(7, pool.length)}개</span>${pool.length > 7 ? html`<button class="btn sm" @click=${() => { shown = pick(); dlg.redraw(); }}>다른 사례 보기</button>` : nothing}</div></div>`, { leave: null });
  // 바깥(어두운 곳)을 누르면 닫힘(원본과 같음). Esc 는 공용 대화상자가 닫는다
  const el = [...document.querySelectorAll("dialog")].find((d) => d.getAttribute("aria-label") === name);
  el?.addEventListener("click", (e) => { if (e.target === el) dlg.close(); });
}

/** 인쇄(학부모용만): 확인 → 문서 제목을 파일 이름으로 잠깐 바꿔 브라우저 인쇄(원본과 같음) */
async function printIt(fname: string): Promise<void> {
  if (!(await ask("인쇄", "학부모용 진단 결과표입니다. 인쇄하시겠습니까?", "인쇄"))) return;
  // 쪽 꼬리(생기부 진단 · 이름)와 쪽 번호는 쪽 여백 칸에 — 그때만 종이 안 꼬리를 숨김(body.dg-mbox, report.css). 인쇄가 끝나면 지움.
  //   여백 칸을 못 그리는 브라우저(paper.ts marginBoxes)는 종이 안 꼬리 그대로
  if (marginBoxes()) {
    const who = document.querySelector(".dg .dg-pf span")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const st = document.createElement("style");
    st.textContent = `@media print{@page dg{@bottom-left{content:${JSON.stringify(who)};font-size:var(--fs-s);color:var(--mute)}@bottom-right{content:counter(page) " / " counter(pages);font-size:var(--fs-s);color:var(--mute)}}}`;
    document.head.appendChild(st);
    document.body.classList.add("dg-mbox");
    addEventListener("afterprint", () => { st.remove(); document.body.classList.remove("dg-mbox"); }, { once: true });
  }
  await printAs(fname); // 로고를 받는 중이면 받은 뒤 인쇄(print.ts — 글자 상자로 찍히지 않게)
}

/** PDF로 저장(학부모용만, 원본 downloadPdf 와 같은 자르기 규칙. 단추 이름은 화면_기준 2-2 표준) */
async function pdf(btn: HTMLButtonElement, fname: string): Promise<void> {
  if (!(await ask("PDF로 저장", "학부모용 진단 결과표입니다. PDF로 저장하시겠습니까?", "PDF로 저장"))) return;
  const lab = btn.textContent;
  btn.disabled = true; btn.textContent = "PDF 만드는 중…";
  try {
    download(await pdfBytes(), safeName(fname + ".pdf"), "application/pdf");
  } catch { toast("PDF를 만들지 못했습니다. 인쇄 단추로 PDF 저장을 이용해 주세요.", "bad"); }
  finally { btn.disabled = false; btn.textContent = lab; }
}

/** 인쇄 규칙(@media print 안의 '.dg …')을 PDF 용('.dg-pdf …')으로 바꾼 글 + 쓰는 색 토큰 값(그림 안에는 화면의 :root 가 없음) */
function pdfCss(): string {
  const sh = new CSSStyleSheet();
  sh.replaceSync(CSS);
  let extra = "";
  for (const m of sh.cssRules) {
    if (!(m instanceof CSSMediaRule) || !/print/.test(m.media.mediaText)) continue;
    for (const q of m.cssRules) {
      if (!(q instanceof CSSStyleRule)) continue;
      const sel = q.selectorText.split(",").map((x) => x.trim()).filter((x) => /^\.dg\s/.test(x)).map((x) => x.replace(/^\.dg\s+/, ".dg-pdf ")).join(",");
      if (sel) extra += `${sel}{${q.style.cssText}}`;
    }
  }
  const cs = getComputedStyle(document.documentElement);
  const vars = [...new Set([...CSS.matchAll(/var\((--[\w-]+)\)/g)].map((x) => x[1]))].map((v) => `${v}:${cs.getPropertyValue(v).trim()}`).join(";");
  // 글꼴은 화면 body 와 같게 적는다 — 그림 안에는 body 규칙이 없어 기본 글꼴로 그려지면 쪽을 자를 자리(화면에서 잰 높이)와 그림 속 줄 높이가 어긋나 줄이 쪽 사이에서 잘림(총괄 msg_13ddb8dc9814 3)
  const font = getComputedStyle(document.body).fontFamily.replace(/[{}<]/g, "");
  return `.dg-pdf{${vars};font-family:${font};color:var(--p-ink);font-size:14px;line-height:1.5;background:var(--p-paper);word-break:keep-all;overflow-wrap:break-word}${CSS.replace(/@media print\{[\s\S]*$/, "")}${extra}.dg-pdf .dg-page{border:0;border-radius:0;padding:0;margin:0}`;
}

async function pdfBytes(): Promise<Uint8Array> {
  const css = pdfCss(), st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);
  const PW = 726, H = Math.floor(PW * 271 / 184), K = 3, MM = PW / 184 * K;
  const ATOM = ".dg-adv,.dg-rt,.dg-ac,.dg-cell,.dg-gate,.dg-sum,.dg-hero,.dg-ar,.dg-lg,.dg-sub,.dg-pf,.dg-sec,.dg-rh,.dg-stu,li,h2,h3,p";
  const collect = (el: Element, out: Element[]) => { for (const c of el.children) { if (c.matches(ATOM) || !c.children.length) out.push(c); else collect(c, out); } };
  const jpgs: Uint8Array[] = [];
  try {
    // 로고를 아직 받는 중이면 기다린 뒤(글자 상자로 저장되지 않게) 화면이 새 로고로 다시 그려질 때까지(brand.ts brandSettled 한 자리)
    await brandSettled();
    if (document.fonts?.ready) await document.fonts.ready;
    for (const src of document.querySelectorAll<HTMLElement>(".dg .dg-page")) {
      const box = document.createElement("div");
      box.className = "dg-pdf"; box.style.cssText = `position:absolute;left:-10000px;top:0;width:${PW}px`;
      box.appendChild(src.cloneNode(true));
      for (const x of box.querySelectorAll(".noprint, .no-print")) x.remove(); // 화면 전용(조언 [다시 만들기] 등)은 그림 PDF 에서도 뺀다: body:has(.dg) 로 시작하는 인쇄 규칙은 pdfCss 로 옮겨지지 않아 단추가 찍혔다(인쇄물 점검 12-23)
      document.body.appendChild(box);
      try {
        const sec = box.firstElementChild as HTMLElement, base = sec.getBoundingClientRect().top, total = Math.ceil(sec.getBoundingClientRect().height);
        const atoms: Element[] = [];
        collect(sec, atoms);
        const T = atoms.filter((x) => !x.matches(".dg-pf")).map((x) => ({ t: x.getBoundingClientRect().top - base, h: x.matches(".dg-sec,.dg-sub,.dg-bt") }));
        const cuts = [0];
        let y0 = 0;
        while (total - y0 > H + 30) {
          let cand = -1;
          for (let i = 0; i < T.length; i++) if (T[i].t > y0 + 4 && T[i].t <= y0 + H) cand = i;
          let c = y0 + H;
          if (cand >= 0) { let i = cand; while (i > 0 && T[i - 1].h && T[i - 1].t > y0 + 4) i--; c = Math.max(y0 + 5, T[i].t - 12); } // 덩어리 위 12px 에서 자름 — 큰 숫자 글자는 줄 상자 위로 삐져나와 덩어리 맨 위에서 자르면 윗부분이 앞 쪽에 남음(총괄 msg_13ddb8dc9814 3)
          cuts.push(c); y0 = c;
        }
        cuts.push(total);
        // 그림에는 화면 밖으로 치운 위치(left:-10000px)를 빼고 넣는다(그대로 넣으면 그림 안에서도 밖으로 나가 빈 쪽이 됨)
        const pic = box.cloneNode(true) as HTMLElement;
        pic.style.cssText = `width:${PW}px`;
        const cv = await pageImage(pic, css, PW, total, K);
        for (let i = 0; i < cuts.length - 1; i++) {
          const sy = Math.round(cuts[i] * K), sh = Math.max(1, Math.round((cuts[i + 1] - cuts[i]) * K));
          const pg = document.createElement("canvas");
          pg.width = Math.round(210 * MM); pg.height = Math.round(297 * MM);
          const g = pg.getContext("2d")!;
          g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--panel").trim() || "white";
          g.fillRect(0, 0, pg.width, pg.height);
          g.drawImage(cv, 0, sy, cv.width, sh, Math.round(13 * MM), Math.round(14 * MM), cv.width, sh);
          jpgs.push(await jpegOf(pg, 0.92));
        }
      } finally { box.remove(); }
    }
  } finally { st.remove(); }
  if (!jpgs.length) throw new Error("no page");
  return pdfOfJpegs(jpgs);
}

/** 조언 다시 만들기(관리, 원본 reAdv2): 확인 → 작업 시작 → 3초마다 진행 확인 → 끝나면 진단 결과표를 새로 읽음 */
async function redo(app: App, did: number): Promise<void> {
  if (R.busy) return;
  if (!(await ask("조언 다시 만들기", "조언(보완 방법·실행 계획)만 새로 만듭니다. 점수는 바뀌지 않습니다.", "다시 만들기"))) return;
  if (R.busy) return;
  const key = R.key;
  // 보내기 전에 바쁨을 켠다(응답을 기다리는 동안 다시 누르면 같은 작업이 두 번 시작됨). 시작하지 못했으면 finally 에서 끈다
  R.busy = "만드는 중… (몇 분 걸릴 수 있습니다)"; app.redraw();
  let started = false;
  try {
    const { job_id } = await api<{ job_id: string }>("admAdviceRedo", { diagnosis_id: did });
    if (R.key !== key) return; // 그사이 다른 결과표로 옮김(바쁨은 load 가 이미 비움)
    started = true;
    R.stop = every(3000, async () => {
      if (R.key !== key) return false;
      const j = (await api<{ job: Job }>("admJobGet", { job_id })).job;
      if (j.status === "done" || j.status === "failed" || j.status === "stopped") {
        R.busy = ""; R.stop = null;
        if (j.status === "done") toast(j.message, "ok"); else toast(j.error || j.message, "bad");
        const [d, m] = key.split("/");
        await load(app, Number(d), m as Mode);
        return false;
      }
      return true;
    });
  } catch (e) { toast(errMsg(e), "bad"); } finally {
    if (!started && R.key === key) { R.busy = ""; app.redraw(); }
  }
}
