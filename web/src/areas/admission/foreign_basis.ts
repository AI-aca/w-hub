// 입시 › 학생 한 명 › [생기부 진단] 탭 — 작업공간 B(외고·국제고). 7단계 PR 7-B(54번 E-1·E-2·E-3, D-12, 원본 옛 외고 사이트 점수 근거 카드).
//   400점 진단·진단 결과표·내신 관문은 없다(작업공간 A 전용). 대신 160점 채점 결과 + 점수 근거 카드 4장(영어 내신 · 출결 감점 · 동점자 순서 · 학폭 특기사항).
//   보이는 것은 서버가 권한마다 거른다: 관리 = 점수·배점·설명까지, 그 밖(열람·입력) = 근거 문장만(원본 교사 보기).
//   채점 입력(관리): 영어·국어·사회 4학기(2-1·2-2·3-1·3-2) 성취도 · 미인정 결석·지각·조퇴·결과 · 학폭 특기사항 · 메모 → [채점 저장] — 점수는 서버가 다시 계산한다.
//     저장은 지난 결과를 지우지 않고 새 줄로 쌓인다(채점 이력). 열어 둔 사이 다른 선생님이 새로 채점했으면 저장 전에 알리고 고르게 한다(덮어쓰기 대신 확인).
//     실패하면 입력은 칸에 그대로 두고 머리 오른쪽 '저장 안 됨'을 눌러 다시 보낸다.
//   7-D: '올린 생기부' 카드(foreign_record.ts) — 업로드·원본 보기·읽은 글 보기·AI 자동 채점. AI 채점이 끝나면 점수·카드를 새 결과로 다시 읽고,
//     채점 입력 칸은 저장하지 않은 고침이 없을 때만 새로 채운다(있으면 '새 AI 진단 결과가 있습니다' + [불러오기], 검수 L-5).
//   총평(메모 report_md)은 점수 근거 카드 아래 읽기 칸으로 열람 이상 모두에게 보인다(원본 점수 근거 창 'AI 종합 평가 리포트', 검수 M-2). 없으면 칸이 없다.
//   성적 누락 안내(원본 backend_logic.js 642~651 보고서 머리 경고): AI 채점이 2-1·2-2·3-1 성적 칸을 못 찾았으면(missing_terms) 점수 카드 아래 안내 · 점수 기록의 '빠진 학기' 칸에 '있음'.
import { html, nothing, type TemplateResult } from "lit-html";
import { NO_BASIS, NO_PT } from "../../shared/core/adm_pt";
import type { StuPart } from "../../shell/stuslot";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { sendKeys } from "../../shared/core/resend";
import { parseRoute } from "../../shared/core/route";
import { guardLeave } from "../../shared/ui/dialog";

import { ask, dt, dtcell, errMsg, toast, ymdhm } from "../../shared/ui/ui";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { cameBack, newSeen } from "../../shell/fresh";
import { grow } from "../../shared/ui/textbox";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import { D, L, label, loadList, sch } from "./state";
import { foPt, foTie, scoreSay, SEMS, TIE, tieTitle } from "./fowords";
import { foRecordCard } from "./foreign_record";
import { admCrumb } from "./crumb";
import { telLine } from "./tel";
import { hideBtn } from "./diaghidden";
import { hideDiag } from "./hiddencard";
import { FO_FILL } from "./nograde";
import { jobBusy } from "./recview";
import { noPic, noPicText } from "./nopic";
import { askChip, askNote } from "./owner";
import { sortTh } from "../../shared/ui/sort_th";
import { sortRows, type TableState } from "../../shared/ui/table";
import { josa } from "../../shared/core/josa";

interface Card { key: string; range: string; title: string; quote: string[]; max?: number; desc?: string; score?: number }
interface Hist { id: number; total: number | null; tb_string: string; alert: boolean; missing_terms?: boolean; created_at: string; by_name: string; text: string; ai?: boolean; owner_ask?: boolean }
type Grades = Record<string, string>;
interface Input { englishGrades?: Grades; koreanGrades?: Grades; socialGrades?: Grades; attendance?: Record<string, number>; schoolViolence?: string }
interface Resp { list: Hist[]; admin?: boolean; /** 학생 연락처 — [연락처] 표를 볼 수 있는 권한에만 옴 */ student_phone?: string; basis: null | { id: number; created_at: string; total: number | null; tb_string: string; alert: boolean; missing_terms?: boolean; owner_ask?: boolean; cards: Card[]; input?: Input; report: string } }

/** 다시 보내기 열쇠(항목 128, shared/core/resend) */
const KEYS = sendKeys();
const SUBJ = [["englishGrades", "영어"], ["koreanGrades", "국어"], ["socialGrades", "사회"]] as const;
/** 학기 칸 이름: 점수 근거 카드와 같은 글('2-1' → '2학년 1학기') */
const semKo = (s: string) => `${s[0]}학년 ${s[2]}학기`;
const ATT = [["unexcusedAbsences", "미인정 결석"], ["unexcusedLates", "미인정 지각"], ["unexcusedEarlyLeaves", "미인정 조퇴"], ["unexcusedResults", "미인정 결과"]] as const;
const B = {
  /** 보는 학생 · 고른 채점 · 요청 번호(늦게 온 앞 학생 응답은 버림 — 검수 Es150, 예전에는 앞 학생 자료가 새 학생 화면을 덮을 수 있었음) */
  sid: "", pick: 0, data: null as Resp | null, err: "", seq: 0,
  form: null as null | { g: Record<string, Grades>; att: Record<string, string>; sv: string; report: string },
  st: "" as SaveSt, msg: "", busy: false,
  /** 채점 입력 칸에 저장하지 않은 고침이 있음 · 그 사이 새 AI 채점 결과가 있음(칸은 그대로 두고 [불러오기]) */
  dirty: false, fresh: false,
  /** 이미 반영한 AI 자동 채점 작업(끝난 작업마다 한 번만 다시 읽는다) */
  doneJob: "",
  /** 앞서 본 진단 번호들: 진단을 숨기거나 다시 보이면 달라진다 */
  ids: "",
  /** 점수 넣기 칸을 채운 때(또는 내가 저장한 때) 가장 최근이던 진단. 고치는 사이 목록만 새로 받아도 그대로 둔다 — 저장할 때 이보다 새 진단이 있으면 묻는다 */
  seen: null as null | { id: number; created_at: string },
};
/** a 가 b 보다 나중에 넣은 진단인가: 서버 목록의 차례(created_at, 같으면 번호)와 같다. 옮겨 온 진단은 번호가 크고 날짜가 옛날일 수 있어 번호만으로 견주지 않는다 */
const newer = (a: { id: number; created_at: string }, b: { id: number; created_at: string } | null) =>
  !b || (a.id !== b.id && (a.created_at > b.created_at || (a.created_at === b.created_at && a.id > b.id)));
// 채점 입력 칸에 저장하지 않은 고침을 두고 다른 학생으로 옮기면(왼쪽 명단·다른 메뉴 — 학생 한 명 화면이 하나가 되며 쉬워짐) 먼저 묻는다(#193 검수 4 답).
//   같은 학생의 다른 탭으로 옮기는 것은 고친 칸이 그대로 남으니 묻지 않는다
guardLeave({
  dirty: () => !!B.sid && B.dirty,
  leaves: (_old, now) => parseRoute(now).parts[0] !== B.sid,
  discard: () => { B.dirty = false; B.form = null; },
  msg: "점수 넣기에 저장하지 않은 고침이 있습니다. 다른 학생으로 옮기면 고친 내용이 없어집니다.",
});
const SEEN = newSeen();
const emptyForm = (src?: Input, report = "") => ({
  g: Object.fromEntries(SUBJ.map(([k]) => [k, { ...((src?.[k] as Grades | undefined) ?? {}) }])),
  att: Object.fromEntries(ATT.map(([k]) => [k, String(src?.attendance?.[k] ?? "")])),
  sv: src?.schoolViolence && src.schoolViolence !== "없음" ? src.schoolViolence : "", report,
});

async function load(app: App, sid: string, pick = 0, again = false): Promise<void> {
  const my = ++B.seq;
  B.sid = sid; B.pick = pick;
  try {
    const d = await api<Resp>("admForeignGet", { student_id: sid, ...(pick ? { diagnosis_id: pick } : {}) });
    if (my !== B.seq) return;
    // 다시 열어 새로 받는 사이 칸을 고치기 시작했으면 받은 것을 쓰지 않는다 — 화면의 기록 번호가 그대로라야 저장할 때 '다른 점수 기록이 있습니다'를 묻는다
    if (again && B.dirty) return;
    B.data = d; B.err = "";
    if (!B.form || again) { B.form = emptyForm(B.data.basis?.input, B.data.basis?.report ?? ""); B.dirty = false; B.fresh = false; B.seen = d.list[0] ?? null; }
  } catch (e) { if (my !== B.seq) return; B.err = errMsg(e); }
  app.redraw();
}

/** 작업공간 B 학생 한 명 화면(student.ts 가 부른다 — 학생 권한이 없는 입시 계정). tabs = 생기부 진단 · 자소서 · 예상질문 */
export function foStudentMain(app: App, id: string, tabs: { key: string; label: string; href: string }[]): TemplateResult {
  const p = foPart(app, id), s = D.data!.student;
  return html`${head({
    crumb: admCrumb(app), title: label(s),
    chips: html`${s.school_name ? html`<span class="chip">${sch(s.school_name)}</span>` : nothing}${p.chips ?? nothing}`,
    tabs, tab: "record", save: p.save, primary: p.primary, actions: p.actions,
  })}<div class="content">${p.body}</div>`;
}

/** 작업공간 B [생기부] 본문(머리 없이) — 학생 한 명 화면(사이트에 하나)의 생기부 탭과 위 foStudentMain 이 같이 쓴다. D.data 를 받은 뒤 부른다 */
export function foPart(app: App, id: string): StuPart {
  const back = cameBack(SEEN, id); // 떠났다가 다시 열면 새로 받는다(다른 분이 새로 넣은 점수 대신 앞서 본 점수가 남아 있었다). 고치던 칸이 있으면 그대로 둔다
  if (B.sid !== id) { Object.assign(B, { sid: id, data: null, err: "", form: null, st: "", msg: "", doneJob: "", dirty: false, fresh: false, ids: "", seen: null }); void load(app, id); }
  else if (back && B.data && !B.dirty && (!B.busy || !B.form)) void load(app, id, 0, true); // 저장 중이라도 버리고 돌아와 칸이 없으면 받는다(칸이 사라진 채로 있었다)
  // AI 자동 채점이 끝나면 새 채점(가장 최근)을 읽는다. 채점 입력 칸은 고친 것이 없으면 AI 가 뽑은 값으로 바꾸고, 있으면 그대로 두고 알린다
  if (D.job?.kind === "record_fo" && D.job.status === "done" && B.doneJob !== D.job.id) {
    B.doneJob = D.job.id;
    if (B.dirty) B.fresh = true; else B.form = null;
    void load(app, id);
    if (L.data) void loadList(app);
  }
  const d = D.data!, s = d.student, admin = can(app, "admission", "admin");
  // 진단을 숨기거나 다시 보이면 점수 · 근거 · 점수 기록을 새로 받는다(고치던 점수 칸은 그대로)
  const ids = d.diagnoses.map((x) => x.id).join() || "-";
  if (B.data && B.ids && B.ids !== ids) void load(app, id, 0, !B.dirty);
  if (B.data) B.ids = ids;
  const cur = B.data?.basis;
  return {
    chips: html`${d.regs.map((r) => html`<span class=${r.status === "active" ? "chip info" : "chip"}>${r.school_year}학년도 입시${r.status === "done" ? " · 끝냄" : ""}</span>`)}`,
    save: admin ? saveState(B.st, { detail: B.msg, retry: B.st === "failed" ? () => void save(app, id) : undefined }) : undefined,
    actions: hideBtn(app, id), // 보조 단추: 생기부 목록에서만 숨기기 ↔ 다시 보이기(B 도 생기부 목록·홈이 숨긴 줄을 뺌 — PR #195 검수 10)
    primary: admin ? html`<button class="btn pri" ?disabled=${B.busy || !B.form} @click=${() => save(app, id)}>${B.busy ? "저장 중…" : "점수 저장"}</button>` : undefined,
    body: html`
    ${B.err ? html`<div class="card"><div class="empty" role="alert">${B.err}<div style="margin-top:12px"><button class="btn" @click=${() => { B.err = ""; void load(app, id, B.pick); app.redraw(); }}>다시 시도</button></div></div></div>`
      : !B.data ? html`<div class="loading" role="status" aria-live="polite">${label(s)} · 생기부 진단 불러오는 중…</div>` : html`
      <div class="card" style="margin-bottom:12px" aria-label="지금 점수"><div class="cb">
        <h2 style="margin:0;font-size:var(--fs-l)">${cur ? html`${cur.total == null ? html`생기부 <b>${NO_PT}</b>` : html`생기부 점수 <b>${foPt(cur.total)}</b>`}${B.data.list.find((x) => x.id === cur.id)?.alert ? html` ${ALERT} <span class="note" style="font-weight:400">${ALERT_WHY}</span>` : nothing}` : "아직 점수 기록이 없습니다"}
          <span class="note" style="font-weight:400"> · 160점 만점 · 2~3학년 네 학기 성적${cur ? html` · ${dt(ymdhm(cur.created_at))} 기록${cur.tb_string ? html` · ${TIE} <span class="nw" title=${tieTitle(cur.tb_string)}>${foTie(cur.tb_string)}</span>` : nothing}` : nothing}</span></h2>
        ${cur ? telLine(B.data.student_phone) : nothing}</div></div>
      ${cur?.owner_ask ? askNote() : nothing}
      ${cur?.missing_terms ? missingNote() : nothing}
      ${foRecordCard(app, id)}
      ${!cur ? nothing : cur.cards.length ? cardsView(cur.cards, B.data.admin === true) : html`<div class="card" style="margin-bottom:12px"><div class="empty">${NO_BASIS}</div></div>`}
      ${cur?.report ? reportCard(cur.report) : nothing}
      ${histCard(app, id)}
      ${admin && B.form ? formCard(app, id) : nothing}`}
  `,
  };
}

/** 카드 점수 글자: 소수 한 자리까지(출결 감점 6 × 0.4 가 '-2.4000000000000004점'으로 보이던 것 — 12-22 걷기). 계산 값은 서버 그대로 */
const cardPt = (v: number | undefined): string => String(Number((v ?? 0).toFixed(1)));

/** 점수 근거 카드 4장. 관리 = 점수/배점·설명, 그 밖 = 근거 문장만(서버가 이미 거름) */
function cardsView(cards: Card[], admin: boolean): TemplateResult {
  return html`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px;margin-bottom:12px" aria-label="점수 근거 카드">
    ${cards.map((c) => html`<div class="card fo-card" data-card=${c.key}><div class="cb">
      <div class="note">${noPic(c.range)}</div><h3 style="font-size:var(--fs-l);margin:4px 0 6px">${cardTitle(c.title)}</h3>
      ${admin && c.desc !== undefined ? html`<div class="note" style="margin-bottom:6px">${c.desc}</div>
        ${c.max ? html`<div><b>${cardPt(c.score)}</b> / ${c.max}점</div>` : c.score ? html`<div><b style="color:var(--bad)">${cardPt(c.score)}점</b></div>` : nothing}` : nothing}
      <ul style="margin:6px 0 0;padding-left:18px;line-height:1.7">${c.quote.map(quoteLine)}</ul></div></div>`)}</div>`;
}

/** 점수 글자 끝 경광등(원본 🚨) 대신 — 생기부 목록 '주의' 칩과 같은 말·같은 풀이 */
const ALERT_WHY = "영어 B 이하 또는 국어·사회 B 이하";
const ALERT = html`<span class="chip bad" title=${ALERT_WHY}>주의</span>`;
/** 서버가 붙이는 경고 말 둘. 뒤의 것은 서버 함수를 새로 넣기 전까지 오는 옛 말(보이는 것은 늘 앞의 말) */
const RISK = "동점이면 밀릴 수 있음", RISK_IN = [`[${RISK}]`, "[컷오프 위험]"], WEAK = "동점일 때 불리한 요인", WEAK_IN = [`(${WEAK})`, "(컷오프 감점 요인)"];
const cut = (t: string, marks: string[]): string => marks.reduce((s, m) => s.replace(m, ""), t).trim();
/** 카드 제목: 그림 글자를 떼고, '[동점이면 밀릴 수 있음]' 은 칩으로 */
function cardTitle(t: string): TemplateResult {
  const p = noPic(t), risk = RISK_IN.some((m) => p.includes(m));
  if (p.includes("[성적 없음]")) return html`${p.replace("[성적 없음]", "").trim()} <span class="chip warn">성적 없음</span>`;
  return html`${risk ? cut(p, RISK_IN) : p}${risk ? html` <span class="chip bad">${RISK}</span>` : nothing}`;
}
/** 근거 한 줄: 🚨(동점일 때 불리한 요인) → 칩, ⚠️(학폭 기록) → 칩, ✅ 는 뗌 */
function quoteLine(q: string): TemplateResult {
  if (q.includes("🚨")) return html`<li>${cut(noPic(q), WEAK_IN)} <span class="chip bad">${WEAK}</span></li>`;
  if (q.startsWith("⚠️")) return html`<li><span class="chip bad">주의</span> ${noPic(q)}</li>`;
  return html`<li>${noPic(q)}</li>`;
}

/** 성적 누락 안내(원본 보고서 머리 '[주의] 생기부에 성적이 누락된 학기가 감지되어…'): AI 채점이 2-1·2-2·3-1 중 성적을 못 찾은 학기가 있을 때(열람 이상) */
function missingNote(): TemplateResult {
  return html`<div class="callout al-in" role="note" aria-label="성적 누락 안내"><span><b>성적이 빠진 학기가 있습니다.</b>
    AI 진단이 생기부에서 2학년 1학기 · 2학년 2학기 · 3학년 1학기 중 성적을 찾지 못한 학기가 있습니다. ${FO_FILL}
    생기부 PDF 에 그 학기 성적이 있는지 확인해 주세요.</span></div>`;
}

/** 총평 읽기 칸(열람 이상). 그림 글자는 보일 때만 뗌(작업공간 A 점수 근거와 같은 noPicText — 저장된 글과 고치는 칸은 그대로). 글자로만 넣는다(HTML 로 풀지 않음) · 줄바꿈 그대로 · 긴 낱말도 칸 안에서 꺾음 */
function reportCard(text: string): TemplateResult {
  return html`<div class="card" style="margin-bottom:12px" aria-label="총평"><div class="ch"><h3>총평</h3></div>
    <div class="cb"><div style="white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;font-size:var(--fs-m)">${noPicText(text)}</div></div></div>`;
}

const HS: TableState = { sort: "", desc: false };
function histCard(app: App, id: string): TemplateResult {
  const admin = can(app, "admission", "admin");
  const th = sortTh(HS, app.redraw), list = sortRows(B.data!.list, [{ key: "at", label: "", value: (h) => h.created_at }, { key: "p", label: "", value: (h) => h.total }, { key: "by", label: "", value: (h) => h.by_name || null }], HS), on = B.data!.basis?.id;
  if (!list.length) return html`${nothing}`;
  return html`<div class="card" style="margin-bottom:12px" aria-label="점수 기록"><div class="ch"><h3>점수 기록</h3></div>
    <div class="tbox rec-t"><table class="t"><thead><tr>${th("at", "일시")}${th("p", "점수", "", true)}<th>${TIE}</th><th>생기부 확인</th><th>성적 주의</th>${th("by", "넣은 사람")}<th>넣은 방법</th><th>빠진 학기</th>${admin ? html`<th>숨기기</th>` : nothing}</tr></thead><tbody>
      ${list.map((h) => html`<tr class=${h.id === on ? "on" : ""}>
        <td><button class="lnk" data-act="fo-hist" aria-pressed=${h.id === on ? "true" : "false"} aria-label=${`${ymdhm(h.created_at)} 점수 근거 보기`} @click=${() => load(app, id, h.id)}>${dtcell(h.created_at)}</button></td><td>${h.total == null ? nothing : html`<b style=${h.alert ? "color:var(--bad)" : ""}><span style="white-space:nowrap">${foPt(h.total)}</span></b>`}</td><td>${h.tb_string ? html`<span title=${tieTitle(h.tb_string)} style="white-space:nowrap">${foTie(h.tb_string)}</span>` : nothing}</td>
        <td>${h.owner_ask ? askChip() : nothing}</td><td>${h.alert ? ALERT : nothing}</td><td>${h.by_name || html`<span class="note">이름 없음</span>`}</td><td>${h.ai ? "AI" : h.by_name ? "직접" : nothing}</td><td>${h.missing_terms ? html`<span class="chip warn">있음</span>` : nothing}</td>
        ${admin ? html`<td><button class="btn sm" ?disabled=${jobBusy()} title=${jobBusy() ? "작업이 끝난 뒤 숨길 수 있습니다" : ""} aria-label=${`${ymdhm(h.created_at)} 이 진단 숨기기`} @click=${() => void hideDiag(app, h, B.data!.list)}>숨기기</button></td>` : nothing}</tr>`)}
    </tbody></table></div></div>`;
}

function formCard(app: App, id: string): TemplateResult {
  const f = B.form!, touch = () => { B.dirty = true; };
  const gsel = (k: string, sem: string, ko: string) => html`<select class="sel" style="width:76px" aria-label=${`${ko} ${semKo(sem)}`} .value=${live(f.g[k][sem] ?? "")}
    @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) f.g[k][sem] = v; else delete f.g[k][sem]; touch(); }}>
    ${["", "A", "B", "C", "D", "E"].map((v) => html`<option value=${v} ?selected=${(f.g[k][sem] ?? "") === v}>${v || "미정"}</option>`)}</select>`;
  return html`<div class="card" aria-label="점수 넣기"><div class="ch"><h3>점수 넣기</h3></div><div class="cb">
    ${B.fresh ? html`<div class="callout al-in" role="status" style="margin-bottom:10px"><span>새 AI 진단 결과가 있습니다. 칸에는 고치던 값이 그대로 있습니다. [불러오기]를 누르면 고치던 값 대신 새 결과로 바뀝니다.</span>
      <button class="btn sm" @click=${() => { B.form = null; void load(app, id); }}>불러오기</button></div>` : nothing}
    <div class="tbox fo-gradebox"><table class="t fo-grade"><thead><tr><th>과목</th>${SEMS.map((s) => html`<th>${semKo(s)}</th>`)}</tr></thead><tbody>
      ${SUBJ.map(([k, ko]) => html`<tr><td class="l">${ko}</td>${SEMS.map((s) => html`<td>${gsel(k, s, ko)}</td>`)}</tr>`)}
    </tbody></table></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:8px;margin-top:10px">
      ${ATT.map(([k, ko]) => html`<label class="fld"><span>${ko}(회)</span><input type="number" min="0" max="365" aria-label=${ko} .value=${live(f.att[k])}
        @input=${(e: Event) => { f.att[k] = (e.target as HTMLInputElement).value; touch(); }}></label>`)}</div>
    <label class="fld" style="margin-top:10px"><span>학폭 등 특기사항(점수에는 넣지 않음, 없으면 비움)</span>
      <textarea ${grow()} class="adm-ta" aria-label="학폭 등 특기사항" data-max="2000" .value=${live(f.sv)} @input=${(e: Event) => { f.sv = (e.target as HTMLTextAreaElement).value; touch(); }}></textarea></label>
    <label class="fld" style="margin-top:10px"><span>총평(선택)</span><div class="note">열람 권한 이상 모두 읽습니다. AI 진단이면 AI 가 쓴 총평입니다.</div>
      <textarea ${grow()} class="adm-ta adm-ta4" aria-label="총평" data-max="20000" .value=${live(f.report)} @input=${(e: Event) => { f.report = (e.target as HTMLTextAreaElement).value; touch(); }}></textarea></label>
  </div></div>`;
}

async function save(app: App, id: string): Promise<void> {
  const f = B.form!;
  // 기다리는 사이 다른 학생으로 옮겼으면 새 학생 화면(입력 칸·저장 표시)을 건드리지 않는다(#161 세 번째 확인 검수 L3)
  const gone = () => B.sid !== id;
  // 같은 학생이라도 칸 묶음이 바뀌었으면 고친 것을 버리고 떠났다가 돌아온 것이다(또는 [불러오기]) — 지금 칸은 저장하려던 글이 아니다(틀442)
  const dropped = () => B.sid === id && B.form !== f;
  const stop = (): boolean => {
    if (!gone() && !dropped()) return false;
    if (dropped()) B.st = "";
    toast(gone() ? "다른 학생으로 옮겨 앞 학생의 점수는 저장하지 않았습니다." : "고친 것을 버려 점수를 저장하지 않았습니다.", "bad"); return true;
  };
  let more = () => false;
  B.busy = true; B.st = "saving"; B.msg = ""; app.redraw();
  try {
    // 열어 둔 사이 다른 선생님이 새로 채점했는지 먼저 본다(이력은 쌓이지만, 모르고 다른 값으로 바꾸지 않게)
    const now = await api<Resp>("admForeignGet", { student_id: id });
    const top = now.list[0];
    if (stop()) return;
    if (top && newer(top, B.seen) && !(await ask("다른 점수 기록이 있습니다", `이 화면을 연 뒤 ${josa(top?.by_name || "다른 분", "이")} 새로 점수를 넣었습니다(${top ? scoreSay(top.total, top.tb_string, top.alert) : ""}). 내 입력으로 새 점수를 저장할까요? [취소]를 누르면 내 입력은 칸에 그대로 남습니다.`, "내 입력으로 저장"))) {
      if (!gone()) B.st = "";
      return;
    }
    if (stop()) return;
    const basis = { ...Object.fromEntries(SUBJ.map(([k]) => [k, f.g[k]])), attendance: Object.fromEntries(ATT.map(([k]) => [k, f.att[k] === "" ? 0 : Number(f.att[k])])), schoolViolence: f.sv };
    const b = { student_id: id, basis, report: f.report };
    more = typedMore(() => [f.g, f.att, f.sv, f.report]);
    const r = await api<{ id: number; created_at: string; total: number; tb_string: string; alert: boolean }>("admForeignSave", { ...b, client_key: KEYS.of(b) }); // 다시 보내기 열쇠(항목 128): 응답을 못 받아 다시 저장해도 이력이 한 줄 더 생기지 않는다
    KEYS.done(b);
    if (gone()) { toast(`앞 학생의 점수를 저장했습니다: ${scoreSay(r.total, r.tb_string, r.alert)}`, "ok"); if (L.data) void loadList(app); return; }
    if (dropped()) { // 버리고 돌아옴: 저장한 점수를 칸까지 새로 받는다. 돌아와 새로 고친 것이 있으면 칸도 본 판(seen)도 그대로 — 저장할 때 '다른 점수 기록이 있습니다'를 묻는다
      toast(`점수를 저장했습니다: ${scoreSay(r.total, r.tb_string, r.alert)}`, "ok"); if (L.data) void loadList(app);
      B.st = ""; B.msg = ""; if (!B.dirty) await load(app, id, 0, true);
      return;
    }
    B.seen = { id: r.id, created_at: r.created_at };
    B.st = "saved"; B.msg = `점수를 저장했습니다: ${scoreSay(r.total, r.tb_string, r.alert)}`; toast(`점수를 저장했습니다: ${scoreSay(r.total, r.tb_string, r.alert)}`, "ok");
    if (L.data) void loadList(app);
    B.dirty = more(); B.fresh = false; // 칸의 값 = 방금 저장한 값(저장하는 동안 더 고쳤으면 아직 저장 전)
    if (B.dirty) { B.st = ""; B.msg = MORE; toast(MORE, "warn"); }
    await load(app, id);
  } catch (e) { const m = errMsg(e); if (dropped()) B.st = ""; else if (!gone()) { B.st = "failed"; B.msg = m; } toast(m, "bad"); } finally { B.busy = false; app.redraw(); }
}
