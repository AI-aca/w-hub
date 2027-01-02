// 입시 › 학생 목록 › [예상질문] 표 보기(원본 과학고 사이트 '면접 연습' 칸: 생기부 기반 연습 · 자소서 기반 연습 = '미생성' / '답 확인'). 6-10.
//   목록은 하나(6-8) — 같은 학생 줄에 예상질문 칸만 바꿔 보인다. 칸 값은 admIqList 를 따로 받아 등록 줄 번호로 붙인다.
//   원본의 목록 [생성] 단추처럼 처음 만들기 · 다시 만들기를 목록에서 바로 한다(까닭이 있으면 알리고 멈춤 → 확인 창 → 만드는 중, 52번 4-10 I-2 · 작업공간 B 는 처음 만들기만). 학생 화면에서도 됨.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { ask, errMsg, every, toast } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { centersOf } from "../../shell/app";
import { label, type Row, sch, shownIn } from "./state";
import { BASIS_KO, blockedBy, IQ_KO, type IqBasis, type IqJob, type IqKind, type IqResp, makeAsk, openKind, Q, sameTab } from "./iqstate";
import type { QChip } from "../../shared/ui/qchips";
import { accessOf, can } from "../../shell/app";
import { admSchoolCell, admSchoolText } from "../../shared/ui/adm_school";
import { SL, sliceSchool, sliceSchoolCell } from "./kindslice";
import { refBlank, refOff } from "./work";

/** 묶음 열쇠(서버 admIqList): 'ps' · 'record'(작업공간 A 과학고용 · 작업공간 B) · 'record_gifted'(작업공간 A 영재학교용, 항목 116 (나)) */
export interface IqRowL { track_id: number; sets: Partial<Record<string, { count: number; at: string }>> | null; answered: Partial<Record<string, number>> | null; running: string[] | null; review_wait?: boolean }
// ws·done = 부른 열쇠 · seq = 요청 번호(자소서 칸 essaylist EL 과 같은 꼴 — 검수 Es150)
export const IL = { ws: "", done: false, seen: -1, data: null as Map<number, IqRowL> | null, loading: false, err: "", seq: 0 };

export async function loadIqList(app: App, withDone: boolean): Promise<void> {
  const my = ++IL.seq;
  if (IL.ws !== app.ws || IL.done !== withDone) IL.data = null;
  IL.ws = app.ws; IL.done = withDone; IL.loading = true;
  try {
    const r = await api<{ rows: IqRowL[] }>("admIqList", { include_done: withDone });
    if (my !== IL.seq) return;
    IL.data = new Map(r.rows.map((x) => [x.track_id, x])); IL.err = "";
  } catch (e) { if (my !== IL.seq) return; IL.err = errMsg(e); }
  IL.loading = false;
  app.redraw();
}
const of = (r: Row) => IL.data?.get(r.track_id);
/** 그 종류의 묶음 열쇠들(영재학교용 먼저). 자소서 기반 'ps_gifted' = 두 학교 학생의 영재학교 자소서 묶음(항목 116) */
const keysOf = (k: IqKind): { key: string; b: IqBasis }[] => [{ key: `${k}_gifted`, b: "gifted" }, { key: k, b: "" }];
/** 영재학교·과학고 자소서를 둘 다 쓰는 학생(작업공간 A) — 자소서 기반이 학교마다 나뉨 */
const twoSchools = (app: App, r: Row): boolean => app.ws !== "yonsei" && !!r.gifted_school.trim() && !!r.target_school && r.gifted_school.trim() !== r.target_school;
const has = (r: Row, k: IqKind) => keysOf(k).some((x) => !!of(r)?.sets?.[x.key]);
const ansOf = (r: Row, k: IqKind) => keysOf(k).reduce((n, x) => n + (of(r)?.sets?.[x.key] ? of(r)?.answered?.[x.key] ?? 0 : 0), 0);
const countOf = (r: Row, k: IqKind) => keysOf(k).reduce((n, x) => n + (of(r)?.sets?.[x.key]?.count ?? 0), 0);

/** 작업공간 A 면접 목록(항목 170 — 왼쪽 종류 SL.iq × 위 탭 학교 SL.kind)의 묶음 열쇠·기준.
 *  생기부 기반 = 영재학교 탭 record_gifted(2-2까지) · 과학고 탭 record(3-1까지). 자소서 기반 = 학교가 나뉜 학생만 영재학교 탭 ps_gifted, 그 밖은 ps(기준 없음) */
function sliceKey(r: Row): { key: string; b: IqBasis | null } {
  const g = SL.kind === "gifted";
  if (SL.iq === "record") return { key: g ? "record_gifted" : "record", b: g ? "gifted" : "" };
  const split = (!!r.gifted_school.trim() && !!r.target_school && r.gifted_school.trim() !== r.target_school) || !!of(r)?.sets?.ps_gifted;
  return split ? { key: g ? "ps_gifted" : "ps", b: g ? "gifted" : "" } : { key: "ps", b: null };
}
const sliceSet = (r: Row) => of(r)?.sets?.[sliceKey(r).key];
/** 목록 줄을 누르면 그 학생 면접 화면을 지금 목록의 종류·학교로 연다(작업공간 A).
 *  줄 누름(force 아님)은 이 목록의 묶음이 없고 다른 묶음에 질문이 있으면 질문이 있는 쪽으로 연다(찾기 시험 A32 — 빈 [생기부 기반]이 열려 질문이 없는 줄 앎).
 *  [답 확인] · [생기부 필요]는 누른 종류 그대로(force) */
export function openSlice(r: Row, force = false): void {
  if (!SL.iq) return;
  const sets = of(r)?.sets ?? {};
  if (!force && !sliceSet(r)) {
    // 같은 학교 묶음을 먼저(영재학교 탭 = 영재학교용 생기부 · 영재학교 자소서), 없으면 다른 학교
    const order = SL.kind === "gifted" ? ["record_gifted", "ps_gifted", "ps", "record"] : ["record", "ps", "record_gifted", "ps_gifted"];
    const k = order.find((x) => !!sets[x]?.count);
    if (k) { openKind(r.track_id, k.startsWith("record") ? "record" : "ps", k.endsWith("_gifted") ? "gifted" : k === "record" ? "" : null); return; }
  }
  openKind(r.track_id, SL.iq, sliceKey(r).b);
}
/** 작업공간 A 면접 목록의 그 묶음 하나(왼쪽 종류 · 위 탭 학교). 한 칸에는 한 종류 단추만 · 칸 제목 '할 일' 없음(원장님 12-19, 총괄 msg_4dddd61655c8):
 *  part "q" = [생기부 질문 · 자소서 질문] 칸(관리만, 아니면 '-'): 만들기 전 [질문 만들기](확인 창 → 목록에서 바로 만듦, 원본 [생성]) · 만든 뒤 [다시 만들기](확인 창 → 서버가 다시 만듦) · 만드는 중이면 그 표시(원장님 확정 12-19, 총괄 msg_224bb1dc4d1b)
 *    학생 답이 있으면 원장만 [다시 만들기](확인 창에 답 수), 다른 계정은 까닭 한 줄(서버 startIq 도 막음, 총괄 msg_fea2cdb2e323)
 *  part "n" = [질문 수] 칸 · part "an" = [답 수] 칸 · part "a" = [생기부 답 · 자소서 답] 칸: [답 확인]만 — 글과 단추를 한 칸에 두지 않음(총괄 msg_6c7ae424412a 나). 묶음이 없으면 빈칸 */
function sliceCell(app: App, r: Row, part: "q" | "n" | "an" | "a"): TemplateResult {
  if (!IL.data) return html`<span class="note">${IL.err ? "?" : "…"}</span>`;
  const x = of(r), { key } = sliceKey(r), set = x?.sets?.[key], run = !!x?.running?.includes(`iq_${key}`);
  const go = admHref(app.ws, r.student_id, "interview", String(r.track_id));
  const open = (e: Event) => { e.stopPropagation(); if (sameTab(e)) openSlice(r, true); };
  // 이 묶음이 없어도 다른 묶음(다른 종류 · 다른 학교 기준)에 질문이 있으면 그 수를 적는다 — "-"만 보고 질문이 없는 줄 알던 것(찾기 시험 A32). 줄을 누르면 질문이 있는 쪽이 열린다(openSlice)
  //   '다른 종류 2문항'은 무엇이 있다는 것인지 읽히지 않아 '자소서 질문 2개'처럼 이름을 적는다(찾기 시험 넷째 A32). 같은 종류의 다른 학교 기준이면 기준 이름까지
  const others = set ? [] : Object.entries(x?.sets ?? {}).filter(([k, v]) => k !== key && (v?.count ?? 0) > 0).map(([k, v]) => {
    const kind: IqKind = k.startsWith("ps") ? "ps" : "record";
    return `${IQ_KO[kind]} 질문${kind === SL.iq ? `(${BASIS_KO[k.endsWith("_gifted") ? "gifted" : ""]})` : ""} ${v!.count}개`;
  });
  if (part === "n") return set ? html`<span data-act="iq-count">${set.count}개</span>` : others.length ? html`<span class="note" data-act="iq-elsewhere" title="줄을 누르면 질문이 있는 쪽을 엽니다">${others.join(" · ")}</span>` : DASH;
  if (part === "an") return set ? html`<span data-act="iq-answered">${x?.answered?.[key] ?? 0}개</span>` : DASH;
  if (part === "a") return set ? html`<a class="btn sm" data-act="iq-answers" href=${go} @click=${open}>${x?.answered?.[key] ? "답 확인" : "질문 보기"}</a>` : DASH;
  // 관리가 아닌 계정: 단추 대신 뜻(만듦 · 아직 없음 — 만들기는 관리). 전에는 "-"만 보여 질문이 없는 줄로 읽혔다(찾기 시험 A32)
  return run ? html`<span class="chip info">만드는 중</span>` : !can(app, "admission", "admin") ? (set ? html`<span class="note" data-act="iq-made">만듦</span>` : html`<span class="note" data-act="iq-none" title="예상질문은 입시 관리 권한이 있는 분이 만듭니다">${others.length ? `${IQ_KO[SL.iq || "record"]} 질문만 없음` : "아직 없음 · 관리가 만듦"}</span>`)
    : set && (x?.answered?.[key] ?? 0) > 0 && accessOf(app, "admission")?.role !== "owner" ? html`<span class="note" data-act="iq-redo-blocked">학생 답이 있어 원장님만 다시 만들 수 있습니다</span>`
    : set ? html`<button class="btn sm" data-act="iq-redo" ?disabled=${busy === r.track_id} @click=${(e: Event) => { e.stopPropagation(); void redo(app, r); }}>다시 만들기</button>`
    : makeCell(app, r, SL.iq || "record", sliceKey(r).b, open);
}
/** 아직 없는 묶음 칸(관리): [질문 만들기]. 생기부 파일이 없으면 들어가도 만들 수 없으므로 까닭을 먼저 적는다(찾기 시험 A33). 그 글을 누르면 그 학생 면접 화면 */
const makeCell = (app: App, r: Row, k: IqKind, b: IqBasis | null, open: (e: Event) => void): TemplateResult => (k === "record" && !r.files
  ? html`<a class="note" data-act="iq-need-rec" data-kind=${k} href=${admHref(app.ws, r.student_id, "interview", String(r.track_id))} @click=${open} title="생기부를 올리면 질문을 만들 수 있습니다">생기부 필요</a>`
  : html`<button class="btn sm" data-act="iq-make" data-kind=${k} ?disabled=${busy === r.track_id} @click=${(e: Event) => { e.stopPropagation(); void make(app, r, k, b); }}>질문 만들기</button>`);
let busy = 0;
/** [질문 만들기](원본 runSingleAIQuestions): 만들 수 없는 까닭이 있으면 그 글만 알리고 멈춤 → 학생 화면과 같은 확인 창 → 만들기 → 목록에 '만드는 중'.
 *  까닭 · 기준 · 학교 이름은 누를 때 서버에서 새로 받는다(admIqGet) — 목록 자료는 연 지 오래되었을 수 있다 */
async function make(app: App, r: Row, k: IqKind, b: IqBasis | null): Promise<void> {
  const ws = app.ws;
  if (busy) return;
  busy = r.track_id; app.redraw();
  try {
    const d = await api<IqResp>("admIqGet", { track_id: r.track_id });
    if (app.ws !== ws) return;
    const base = d.bases && (k === "record" || d.bases.ps_split) ? b ?? d.bases.default : null, same = (x: { kind: IqKind; basis: IqBasis }) => x.kind === k && (x.basis ?? "") === (base ?? "");
    const why = blockedBy(d, k, base), ko = base === null ? IQ_KO[k] : `${IQ_KO[k]}(${BASIS_KO[base]})`;
    if (d.sets.some(same) || d.jobs.some(same)) toast(`${label(r)} · ${ko} 예상질문을 그사이 다른 분이 ${d.sets.some(same) ? "만들었습니다" : "만들고 있습니다"}.`, "ok");
    else if (why) toast(`${label(r)} · ${why}`, "bad");
    else {
      if (!(await ask(`${ko} 예상질문 만들기`, `${label(r)} 학생 · ${makeAsk(d, k, base)}`, "만들기"))) return;
      await send(app, r, k, base, ko, false);
    }
  } catch (e) { toast(errMsg(e), "bad"); } finally { busy = 0; app.redraw(); }
  await loadIqList(app, IL.done);
}
/** 서버에 만들기를 보내고, 끝나면 알리고 목록을 새로 받는다(목록에 '만드는 중'이 남지 않게) */
async function send(app: App, r: Row, k: IqKind, b: IqBasis | null, ko: string, redo: boolean, seen?: string): Promise<void> {
  const ws = app.ws, { job_id: id } = await api<{ job_id: string }>("admIqAi", { track_id: r.track_id, kind: k, ...(b === null ? {} : { basis: b }), req: crypto.randomUUID(), redo, ...(seen ? { seen_at: seen } : {}) });
  toast(`${label(r)} · ${ko} 예상질문을 ${redo ? "다시 " : ""}만드는 중입니다.`, "ok");
  every(3000, async () => {
    // 작업공간을 옮겼거나, 그 학생 화면이 같은 작업을 보고 있으면(거기서 알림) 그만 본다
    if (app.ws !== ws || Object.values(Q.jobs).some((j) => j?.id === id)) return false;
    const { job: j } = await api<{ job: IqJob }>("admIqAiJob", { track_id: r.track_id, job_id: id });
    if (["queued", "running"].includes(j.status)) return true;
    if (j.status === "done") toast(`${label(r)} · ${ko} 예상질문 ${j.count ?? ""}개를 만들었습니다.`, "ok"); else toast(`${label(r)} · ${j.error || "AI 결과를 받지 못했습니다."}`, "bad");
    await loadIqList(app, IL.done);
    return false;
  });
}
/** [다시 만들기]: 학생 면접 화면의 만들기와 같은 확인 창(기존 질문이 바뀜 · 되돌릴 수 없음 · 요금 한 번 더) → 서버 admIqAi(redo) → 목록을 다시 불러 '만드는 중' */
async function redo(app: App, r: Row): Promise<void> {
  const k = SL.iq, { key, b } = sliceKey(r), set = of(r)?.sets?.[key];
  if (!k || !set || busy) return;
  const ko = b === null ? IQ_KO[k] : `${IQ_KO[k]}(${BASIS_KO[b]})`, n = of(r)?.answered?.[key] ?? 0;
  if (!(await ask(`${ko} 예상질문 다시 만들기`, `${n ? `학생 답 ${n}개가 있습니다. ` : ""}${label(r)} 학생은 이미 ${ko} 예상질문이 ${set.count}개 있습니다. 다시 만들면 기존 질문이 새 질문으로 바뀌고 되돌릴 수 없습니다. AI 요금도 한 번 더 듭니다. 학생이 쓴 답은 삭제하지 않지만, 질문 제목이 바뀌면 새 질문 옆에는 나오지 않습니다. 그래도 다시 만드시겠습니까?`, "다시 만들기"))) return;
  busy = r.track_id; app.redraw();
  try { await send(app, r, k, b, ko, true, set.at); } catch (e) { toast(errMsg(e), "bad"); } finally { busy = 0; }
  await loadIqList(app, IL.done);
}
const DASH = html``; // 해당 없는 칸은 빈칸(12-30)

/** 종류 하나(생기부 기반 · 자소서 기반)를 세 칸으로(작업공간 B 목록 — 한 칸에 한 종류 단추, 총괄 msg_4dddd61655c8): part "q" = 질문 수(없으면 관리에게 [질문 만들기] — 옛 외고 script.js 998 ~ 1000, 그 밖은 빈칸 · 만드는 중이면 그 표시) ·
 *  part "n" = 답 수(없으면 빈칸) · part "a" = [답 확인](없으면 빈칸). 기준(영재학교용·과학고용)이 둘이면 기준마다 한 줄(한 번에 한 묶음씩 연다). 다시 만들기는 그 학생 면접 화면에서 */
function cell(app: App, r: Row, k: IqKind, part: "q" | "n" | "a"): TemplateResult {
  // 칸 자료를 받기 전·받지 못했을 때 모든 줄이 '미생성'으로 보이지 않게(#161)
  if (!IL.data) return html`<span class="note">${IL.err ? "?" : "…"}</span>`;
  const x = of(r), run = keysOf(k).some((y) => x?.running?.includes(`iq_${y.key}`));
  const go = admHref(app.ws, r.student_id, "interview", String(r.track_id));
  const split = app.ws !== "yonsei" && (k === "record" || twoSchools(app, r) || !!x?.sets?.ps_gifted);
  const open = (b: IqBasis | null) => (e: Event) => { e.stopPropagation(); if (sameTab(e)) openKind(r.track_id, k, b); };
  const sets = keysOf(k).filter((y) => !!x?.sets?.[y.key]);
  if (!sets.length) return part !== "q" ? DASH : run ? html`<span class="chip info">만드는 중</span>` : app.ws === "yonsei" && can(app, "admission", "admin") ? makeCell(app, r, k, null, open(null)) : DASH;
  return html`<span style="display:inline-flex;flex-direction:column;gap:4px;white-space:nowrap">${sets.map((y) => (part === "a"
    ? html`<a class="btn sm" data-act="iq-answers" href=${go} @click=${open(split ? y.b : null)}>${x?.answered?.[y.key] ? "답 확인" : "질문 보기"}</a>`
    : html`<span>${split ? `${BASIS_KO[y.b]} ` : ""}${part === "n" ? x?.answered?.[y.key] ?? 0 : x!.sets![y.key]!.count}개</span>`))}</span>`;
}

export function iqCols(app: App): Col<Row>[] {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
  return [
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => html`<b>${shownIn(r, { school: r.school_name, center: app.ws === "yonsei" ? undefined : cn(r.center_id) })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}` },
    // 작업공간 B(외고·국제고)는 센터 1곳 — 센터 칸 없음(학급·담당·공통과제 칸은 foreign_list.ts foIqCols 가 더함)
    ...(app.ws === "yonsei" ? [] : [{ key: "c", label: "센터", center: true, value: (r: Row) => cn(r.center_id) }]),
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name) },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    // 작업공간 A: 영재학교만 지원한 학생도 '영재 ○○'(항목 116 — 자소서 목록과 같은 규칙, shared/ui/adm_school.ts). 작업공간 B 는 지원학교 하나
    SL.iq ? { key: "t", label: "지원학교", value: (r: Row) => sliceSchool(r), cell: sliceSchoolCell } : { key: "t", label: "지원학교", value: (r) => (app.ws === "yonsei" ? r.target_school || "" : admSchoolText(r.target_school, r.gifted_school)),
      cell: (r) => (app.ws === "yonsei" ? r.target_school || html`<span class="note">미정</span>` : admSchoolCell(r.target_school, r.gifted_school)) },
    // 과목마다 한 칸(한 칸에 한 가지, 12-30 — [연락처] 표와 같은 이름)
    { key: "m", label: "수학 선생님", value: (r) => r.math_teacher || null, cell: (r) => r.math_teacher || html`<span class="note">미정</span>` },
    { key: "m2", label: "과학 선생님", value: (r) => r.science_teacher || null, cell: (r) => r.science_teacher || html`<span class="note">미정</span>` },
    // 칸 이름에 종류를 붙이고 종류마다 색 하나(원장님 12-24 — 두 목록이 같은 학생이라 헷갈림). 색은 iq.css 가 칸 자리로 칠하므로 이 칸들은 늘 표의 맨 뒤에 둔다
    // 작업공간 A(항목 170): 왼쪽에서 고른 종류 · 위 탭 학교의 묶음 한 칸. 작업공간 B 는 두 종류 칸 그대로
    ...((SL.iq ? [{ key: "q", label: `${IQ_KO[SL.iq]} 질문`, value: (r: Row) => sliceSet(r)?.count ?? null, cell: (r: Row) => sliceCell(app, r, "q") },
      { key: "qn", label: "질문 수", value: (r: Row) => sliceSet(r)?.count ?? null, cell: (r: Row) => sliceCell(app, r, "n") },
      { key: "an", label: "답 수", value: (r: Row) => (sliceSet(r) ? of(r)?.answered?.[sliceKey(r).key] ?? 0 : null), cell: (r: Row) => sliceCell(app, r, "an") },
      { key: "qa", label: "학생 답", act: true, value: (r: Row) => (sliceSet(r) ? 1 : 0), cell: (r: Row) => sliceCell(app, r, "a") }] : [
      { key: "rec", label: "생기부 질문", value: (r: Row) => (has(r, "record") ? countOf(r, "record") : null), cell: (r: Row) => cell(app, r, "record", "q") },
      { key: "recn", label: "생기부 답 수", value: (r: Row) => (has(r, "record") ? ansOf(r, "record") : null), cell: (r: Row) => cell(app, r, "record", "n") },
      { key: "reca", label: "생기부 답", act: true, value: (r: Row) => (has(r, "record") ? 1 : 0), cell: (r: Row) => cell(app, r, "record", "a") },
      { key: "ps", label: "자소서 질문", value: (r: Row) => (has(r, "ps") ? countOf(r, "ps") : null), cell: (r: Row) => cell(app, r, "ps", "q") },
      { key: "psn", label: "자소서 답 수", value: (r: Row) => (has(r, "ps") ? ansOf(r, "ps") : null), cell: (r: Row) => cell(app, r, "ps", "n") },
      { key: "psa", label: "자소서 답", act: true, value: (r: Row) => (has(r, "ps") ? 1 : 0), cell: (r: Row) => cell(app, r, "ps", "a") }]) as Col<Row>[]).map(refBlank),
  ];
}

/** 빠른 거름 칩(항목 117 — 통계 상자 대신): 미생성(둘 다 없음) · 생성됨(하나라도) · 답 있음 · 답 확인 대기.
 *  답 확인 대기 = 서버 admIqList 의 review_wait(답 있음 + 마지막 답 뒤 선생님 첨삭 없음) — 홈 할 일 '면접 · 답 확인 대기'와 같은 판정(주소 f=rw) */
export const iqChips = (): QChip<Row>[] => (SL.iq ? [
  // 작업공간 A(항목 170): 지금 칸(종류·학교)의 묶음 하나로 센다. 답 확인 대기는 서버가 학생 단위로만 알려 줌(그 학생의 어느 묶음이든)
  { key: "none", label: "아직 없음", test: (r) => !refOff(r) && !sliceSet(r) },
  { key: "made", label: "만듦", test: (r) => !refOff(r) && !!sliceSet(r) },
  { key: "ans", label: "답 있음", test: (r) => !refOff(r) && (of(r)?.answered?.[sliceKey(r).key] ?? 0) > 0 },
  { key: "rw", label: "내가 볼 답이 있는 학생", test: (r) => !refOff(r) && !!of(r)?.review_wait, title: "학생이 마지막으로 답한 뒤 선생님 첨삭이 없는 학생(이 학교·종류만이 아니라 그 학생의 모든 답 기준, 최종 결과가 정해진 학생은 뺌)" },
] : [
  { key: "none", label: "아직 없음", test: (r) => !refOff(r) && !has(r, "record") && !has(r, "ps") },
  { key: "made", label: "만듦", test: (r) => !refOff(r) && (has(r, "record") || has(r, "ps")) },
  { key: "ans", label: "답 있음", test: (r) => !refOff(r) && Object.values(of(r)?.answered ?? {}).some((n) => (n ?? 0) > 0) },
  { key: "rw", label: "내가 볼 답이 있는 학생", test: (r) => !refOff(r) && !!of(r)?.review_wait, title: "학생이 마지막으로 답한 뒤 선생님 첨삭이 없는 학생(최종 결과가 정해진 학생은 뺌)" },
]);

