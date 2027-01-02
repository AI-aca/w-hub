// 시험지 사진·PDF 올려 분석(항목 150) — 문항 입력 화면 안의 카드: 진행 표시(① 쪽 방향 → ② 글자 읽기 → ③ 문항 분석, 실패하면 [다시 하기])
//   · 검수(AI 초안을 공용 입력 표와 같은 칸 구성 fieldsOf 로 고치기, 고친 것은 anaAiDraft 로 자동 저장) · 확정(anaAiConfirm = 기존 writePaper).
//   ④ 총평은 원장님 프롬프트 순서대로 확정한 문항으로 쓴다: 확정하면 문항 입력 표로 돌아오고 '총평 쓰는 중' 카드를 보이다가 끝나면 표를 다시 불러 총평 칸을 보인다
//   (실패하면 [총평 다시]). [문항 리포트]·[홈페이지로 보내기]는 지금 그대로 쓴다(총평을 쓰는 동안 홈페이지 보내기는 서버가 409).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type CodeKind, FIELD_LABEL, fieldsOf, type QField, type Question, unitOptions } from "../../shared/core/paper_calc";
import { href, withQ } from "../../shared/core/route";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, toast, clearToast } from "../../shared/ui/ui";
import { pressAgain, pressSent } from "../../shared/ui/leave_wait";
import { can, type App } from "../../shell/app";
import { codesOf, loadList, loadMarks, subjectsOf } from "./state";
import { openEditor } from "./editor";
import { withMemoAsk } from "./memo_ask";
import { act, AIS, type Draft, follow, type GetRes, type Job, resetAi, retryRotate, rotateUp, type Run, tick, upStalled } from "./ai_state";
import type { Deg } from "./ai_image";
import { openTranscript } from "./ai_text";
import { META_KO, metaTable, openMeta } from "./ai_meta";
import { checkNotes, gapNotes, pages, todoLeft, todoList, unitGap } from "./ai_checks";
import { orientLine } from "./ai_words";
import { hxReview } from "./ai_hxview";

const STEPS = ["① 쪽 방향 확인", "② 시험지 글자 읽기", "③ 문항 분석", "④ 총평(확정 뒤)"];
/** 한글 변환 전용(총괄 결정 1): ①② 뒤 ⑤ 검수(원문)에서 한글 파일 */
const HX_STEPS = ["① 쪽 방향 확인", "② 시험지 글자 읽기", "⑤ 원문 확인·한글 파일"];
/** 문항 범주(서버 lib/exam_ai.ts CATEGORIES — 확정 때 paper_questions.category) */
const CATS = ["일반/교과", "신경향", "융합"];
const CODE: Partial<Record<QField, CodeKind>> = { form: "form", source: "source", qtype: "qtype", unit: "unit", difficulty: "difficulty", variant: "variant" };
/** 칸 폭(문항 입력 표 input.ts 와 같은 값) */
const COL_W: Record<QField, string> = {
  no: "width:72px", form: "width:118px", source: "width:118px", qtype: "width:118px",
  // 단원 칸은 긴 이름('[중3] 다항식의 곱셈과 인수분해 (15개정)')이 잘리지 않게 넓힘(항목 150 실제 AI 확인 12-22)
  unit: "width:330px", difficulty: "width:96px", variant: "width:96px", content: "min-width:240px", note: "",
};
const blankQ = (): Question => ({ no: "", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "", note: "" });

/** 지금 몇 번째 단계인지(0~2, 3 = 검수 — ④ 총평은 확정 뒤라 진행 카드에서는 늘 남은 단계) */
function stepOf(r: Run): number {
  if (["uploading", "orienting", "rotate"].includes(r.status)) return 0;
  if (r.status === "reading" || r.status === "meta") return 1;
  if (r.status === "analyzing") return 2;
  return 3;
}
/** 걸린 시간(초): 분석을 만든 때부터 — 단계마다 새로 세지 않는다(둘러보기 Wk150). 지금 시각은 서버 시각(작업이 있으면), 없으면 이 브라우저 시각 */
const secs = (r: Run, j: Job | null) => { const t0 = Date.parse(r.created_at), now = j?.now ? Date.parse(j.now) : Date.now(); return Number.isFinite(t0) ? Math.max(0, Math.round((now - t0) / 1000)) : 0; };
const mmss = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`);
/** 예상 시간(쪽 수로 — 독립 점검 Rvk98 좋은 11): 쪽 4장씩 읽는 단계마다 약 30초 + 방향·분석·총평 약 1분. 대강의 값이라 '약' 을 붙여 보인다 */
export const estimate = (pages: number): string => mmss(60 + Math.max(1, Math.ceil(pages / 4)) * 30);
/** 서버 anaAiRedo 의 단계(회전 보정 rotate 는 서버 작업이 아니라 화면이 다시 올린다 — retryRotate) */
const what = (r: Run): string => (r.status === "orienting" ? "orient" : r.status === "reading" ? "read" : "analyze");
const UP_STALL_MSG = "시험지 올리기가 끝나지 않았습니다(올리는 창을 닫았거나 연결이 끊겼습니다). [분석 취소]를 누른 뒤 다시 올려 주세요.";
const title = (r: Run) => `${r.school} ${r.grade}학년 ${r.semester}학기 ${r.period} ${r.subject}`;

function progress(app: App, r: Run, j: Job | null, ed: boolean): TemplateResult {
  const rotBad = r.status === "rotate" && !!AIS.rotateErr, upBad = upStalled(r);
  const at = stepOf(r), failed = rotBad || upBad || j?.status === "failed" || (!!r.error && !(j && ["queued", "running"].includes(j.status)));
  const pages = AIS.got?.pages ?? [], read = pages.filter((p) => p.status === "read").length;
  const s = secs(r, j);
  const steps = r.mode === "hwpx" ? HX_STEPS : STEPS;
  return html`<div class="card ai-card" role="region" aria-label="AI 분석 진행"><div class="ch"><h3>${r.mode === "hwpx" ? "한글 변환 진행" : "AI 분석 진행"} · ${title(r)}</h3>
    <span class="note" role="timer">걸린 시간 ${mmss(s)} · ${r.status === "meta" ? "시험 정보 확인을 기다립니다" : `예상 약 ${estimate(pages.length)} · 다른 화면으로 가도 계속됩니다`}</span></div>
    <div class="cb"><ol class="ai-steps">${steps.map((t, i) => html`<li class=${i < at ? "done" : i === at ? failed ? "bad" : "now" : ""}>
      ${t}${i === 1 && pages.length ? html` <span class="note">(쪽 ${read}/${pages.length})</span>` : nothing}${i < at ? html` <span class="chip ok">끝남</span>` : nothing}</li>`)}</ol>
    ${j?.message && !failed ? html`<p class="note" role="status">${j.message}</p>` : nothing}
    ${failed ? html`<p class="ai-warn" role="alert">${upBad ? UP_STALL_MSG : rotBad ? AIS.rotateErr : r.error || j?.error || "분석이 멈췄습니다."}</p>` : nothing}
    ${AIS.err ? html`<p class="note ai-warn">${AIS.err}</p>` : nothing}
    ${ed ? html`<div class="an-tools" style="margin:8px 0 0">
      ${failed && !upBad ? html`<button class="btn pri" ?disabled=${AIS.acting || AIS.confirming} @click=${() => rotBad ? retryRotate(app) : void act(app, "anaAiRedo", { what: what(r) }, "다시 시작했습니다.")}>다시 하기</button>` : nothing}
      ${r.status === "meta" ? html`<button class="btn pri" @click=${() => openMeta(app)}>시험 정보 확인</button>` : nothing}
      <button class="btn" ?disabled=${AIS.acting || AIS.confirming} @click=${() => void cancelRun(app)}>분석 취소</button></div>` : nothing}</div></div>`;
}

export async function cancelRun(app: App): Promise<void> {
  if (AIS.acting || AIS.confirming) return;
  if (!(await ask("분석 취소", "이 AI 분석을 취소할까요? 올린 시험지는 남지만 분석은 다시 처음부터 해야 합니다.", "분석 취소", "돌아가기"))) return;
  const id = AIS.runId;
  if (await act(app, "anaAiCancel", {}, "분석을 취소했습니다.") && AIS.runId === id) resetAi(); // 그사이 옮긴 시험의 카드를 지우지 않는다
  app.redraw();
}

// ---- 검수 ----
let saveChain: Promise<unknown> = Promise.resolve();
/** 기다리는 저장 수: 앞 저장이 끝나도 뒤 저장이 남았으면 '저장 중' 을 끄지 않는다(검수 Rv267Km6) */
let pendingSaves = 0;
/** 남은 초안 저장이 다 끝나기를 기다린다(한글 파일·확정 전에) */
export const draftSaved = (): Promise<unknown> => saveChain;
/** 초안 자동 저장(차례대로). 다른 분이 먼저 고쳤으면 그 초안으로 바꾸고 알린다 */
/** 초안마다: 마지막 저장의 끝(bad = 못 보냄, 고친 것은 화면에만 있음 · clash = 다른 분 초안으로 바뀜)과 서버 초안 번호. 화면이 아니라 초안에 묶는다 —
 *  앞 저장을 기다리는 사이 다른 시험을 열면 AIS 는 그 시험의 것이라, 보낼 때 읽으면 둘째로 고친 글을 버리거나 옮긴 시험이 확정됐다(틀113 · 116) */
const ends = new WeakMap<Draft, "" | "bad" | "clash">(), vers = new WeakMap<Draft, number>();
const draftEnd = (d = AIS.draft) => (d && ends.get(d)) || "";
/** 못 보낸 초안(다시 보내는 중이면 빼고): 다른 시험을 열면 사라지므로 leave.ts 가 먼저 묻는다(틀120) */
/** 검수 표에 치는 중인 칸(칸을 벗어나면 저장). was = 치기 전 글 */
let typing: { q: Question; f: QField; was: string } | null = null;
const typed = (): boolean => !!typing && !!AIS.draft?.questions.includes(typing.q) && (typing.q[typing.f] ?? "") !== typing.was;
/** 보내는 중인 초안의 답(보내는 것이 없으면 null). 창을 닫거나 로그아웃할 때만 기다린다(leave.ts) */
export const draftGoing = (): Promise<boolean> | null => (pendingSaves ? (async () => { const d = AIS.draft; while (pendingSaves) await saveChain; return draftEnd(d) !== "bad"; })() : null);
/** closing = 창을 닫거나 로그아웃할 때(아직 칸을 벗어나지 않은 글도 셈) */
export const draftLeft = (closing = false): string[] => ((closing && typed() || draftEnd() === "bad" && !AIS.saving) && AIS.got ? [`${title(AIS.got.run)} AI 분석 검수 초안`] : []);
export const dropDraft = (): void => { if (AIS.draft) ends.delete(AIS.draft); typing = null; };
/** 누른 때 보던 분석. name = 알림에 붙일 시험 이름 */
interface RunAt { id: number; ws: string; draft: Draft | null; ver: number; name: string }
const runHere = (app: App): RunAt => ({ id: AIS.runId, ws: app.ws, draft: AIS.draft, ver: AIS.draftVer, name: AIS.got ? title(AIS.got.run) : "" });
/** 그 분석을 떠났으면 알림 앞에 시험 이름을 붙인다 */
const away = (at: RunAt): string => (AIS.runId === at.id ? "" : `[${at.name}] `);
function saveDraft(app: App, at = runHere(app)): void {
  const { id, draft: d } = at;
  if (!d) return;
  typing = null;
  if (AIS.draft === d) vers.set(d, AIS.draftVer);
  AIS.saving = true; pendingSaves++; app.redraw();
  saveChain = saveChain.then(async () => {
    if (draftEnd(d) === "clash") return; // 다른 분 초안으로 바뀐 뒤 — 옛 초안으로 덮지 않는다
    try {
      const r = await api<{ draft_ver: number; conflict?: boolean; draft?: Draft }>("anaAiDraft", { ws: at.ws, run_id: id, draft_ver: vers.get(d), ...d });
      ends.set(d, r.conflict ? "clash" : ""); vers.set(d, r.draft_ver);
      if (r.conflict) toast(saidAs(`${away(at)}다른 분이 먼저 고친 초안${AIS.draft === d ? "을 불러왔습니다. 다시 확인해 주세요." : "이 있어 고친 것을 저장하지 않았습니다. 그 시험을 열어 확인해 주세요."}`, { of: ["run_id"] }), "bad");
      if (AIS.draft === d) { AIS.draftVer = r.draft_ver; if (r.conflict && r.draft) AIS.draft = structuredClone(r.draft); else ends.set(d, ""); }
      // 확인 거리(총평 낡음·문항 수 등)는 표에 따라 바뀜 — 검수 중에는 진행 확인이 쉬므로 저장 뒤 다시 받는다
      if (AIS.runId !== id) return;
      const g = await api<GetRes>("anaAiGet", { run_id: id });
      if (AIS.runId === id && AIS.got) AIS.got = { ...AIS.got, checks: g.checks, ai: g.ai };
    } catch (e) { ends.set(d, "bad"); toast(`${away(at)}초안을 저장하지 못했습니다: ${errMsg(e)}`, "bad"); }
  }).finally(() => { if (--pendingSaves <= 0) { pendingSaves = 0; AIS.saving = false; } app.redraw(); });
}

function cell(app: App, r: Run, q: Question, i: number, f: QField, ro: boolean): TemplateResult {
  const v = q[f] ?? "", lab = `${i + 1}번째 줄 ${FIELD_LABEL[f]}`, code = CODE[f];
  const set = (nv: string) => { q[f] = nv; saveDraft(app); };
  if (code) {
    const base = codesOf(code, r.subject, r.level);
    const opts = code === "unit" ? unitOptions(base, r.level, r.grade, r.school_year, "") : base;
    const out = !!v && !opts.includes(v);
    return html`<td class="inp sel3 l ${f === "unit" ? "ai-unit" : "ai-fit"} ${out ? "ai-out" : ""}"><select aria-label=${lab} ?disabled=${ro} title=${out ? "선택 목록에 없는 값입니다. 목록에서 고르세요." : v}
      @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}><option value="" .selected=${live(!v)}></option>
      ${out ? html`<option .selected=${live(true)}>${v}</option>` : nothing}${opts.map((o) => html`<option .selected=${live(o === v)}>${o}</option>`)}</select></td>`;
  }
  // 쓰는 중에도 초안 사본에 바로 적는다(앞 저장 뒤 다시 받기가 끝나 화면을 다시 그려도 live 가 쓰던 글을 되돌리지 않게) — 저장은 칸을 벗어날 때
  return html`<td class="inp ${f === "no" ? "q-no" : "l"}"><input aria-label=${lab} ?disabled=${ro} .value=${live(v)} @input=${(e: Event) => { if (typing?.q !== q || typing.f !== f) typing = { q, f, was: q[f] ?? "" }; q[f] = (e.target as HTMLInputElement).value; }}
    @change=${(e: Event) => set((e.target as HTMLInputElement).value)}></td>`;
}

function review(app: App, r: Run, ed: boolean): TemplateResult {
  const d = AIS.draft ?? { questions: [], comment: "", author: "" };
  const cols = fieldsOf(layoutOfRun(r), r.level);
  // 범주(일반/교과·신경향·융합)는 수학·과학 지시문의 값 — 영어 검수 표에는 칸을 두지 않는다(저장된 값 · 초안 cats 는 그대로, 총괄 지시 12-22)
  const withCat = layoutOfRun(r) !== "english";
  const info = AIS.got?.ai?.info ?? [];
  // AI 메모는 줄마다 AI 문항 id 로 찾는다(초안 ids). ids 가 없는 옛 초안만 줄 차례로(줄을 지우면 어긋남 — 검수 Rv267Km6)
  const memoOf = (i: number) => (d.ids ? info.find((n) => !!d.ids![i] && n.id === d.ids![i]) : info[i]);
  const memoText = (i: number) => { const n = memoOf(i); if (!n) return "";
    const unc = n.uncertain?.length ? (n.uncertain.includes("*") ? "확인 필요" : `확인 필요: ${n.uncertain.join(", ")}`) : "";
    return [n.difficulty_reason, n.note, unc].filter(Boolean).join(" · "); };
  const unknown = (r.meta_check?.unknown ?? []).map((f) => META_KO[f] ?? f);
  const outs = d.questions.reduce((n, q) => n + cols.filter((f) => CODE[f] && q[f] && !(CODE[f] === "unit" ? unitOptions(codesOf("unit", r.subject, r.level), r.level, r.grade, r.school_year, "") : codesOf(CODE[f]!, r.subject, r.level)).includes(q[f])).length, 0);
  const noUnit = cols.includes("unit") ? unitGap(r.subject, r.level, r.grade, r.school_year) : "";
  const ro = !ed, j = AIS.got?.job, jobBusy = !!j && ["queued", "running"].includes(j.status);
  return html`<div class="card ai-card" role="region" aria-label="AI 분석 검수"><div class="ch"><h3>AI 분석 검수 · ${title(r)}</h3>
    <span class="note">${AIS.saving ? "초안 저장 중…" : draftEnd() === "bad" ? html`<span class="ai-warn" role="alert">저장 안 됨 <button class="btn sm" @click=${() => saveDraft(app)}>다시 저장</button></span>` : "고친 것은 초안으로 자동 저장됩니다 · 확정해야 문항 입력에 들어갑니다"}</span></div>
    <div class="cb">
    ${unknown.length ? html`<p class="note">시험지에서 확인 못 한 정보: ${unknown.join(", ")}</p>` : nothing}
    ${noUnit ? html`<p class="ai-warn" role="alert" data-testid="ai-unit-empty">${noUnit}</p>` : nothing}
    ${gapNotes().map((g) => html`<p class="ai-warn" role="alert">${g}</p>`)}
    ${checkNotes(r).map((g) => html`<p class=${g.warn ? "ai-warn" : "note"} role=${g.warn ? "alert" : "status"} data-testid="ai-check">${g.t}</p>`)}
    ${orientLine() ? html`<p class="note" role="status" data-testid="ai-orient">${orientLine()}</p>` : nothing}
    ${AIS.got?.checks?.stale && ed ? html`<p class="ai-warn" role="alert">분석한 뒤에 시험지 원문을 고쳤습니다. 고친 원문으로 다시 분석하려면 <button class="btn sm" ?disabled=${AIS.acting || AIS.confirming} @click=${() => void redo(app, "analyze")}>분석 다시</button></p>` : nothing}
    ${outs ? html`<p class="ai-warn" role="alert">선택 목록에 없는 값 ${outs}칸(빨간 칸) — 목록에서 고른 뒤 확정할 수 있습니다.</p>` : nothing}
    <div class="gridwrap tbox"><table class="g full" aria-label="AI 분석 초안" style="min-width:1300px">
      <colgroup><col style="width:44px">${cols.map((c) => html`<col style=${COL_W[c]}>`)}${withCat ? html`<col style="width:110px">` : nothing}<col style="width:200px">${ro ? nothing : html`<col style="width:72px">`}</colgroup><thead><tr><th>순서</th>${cols.map((c) => html`<th class=${c === "content" || c === "note" ? "l" : ""}>${FIELD_LABEL[c]}</th>`)}${withCat ? html`<th>범주</th>` : nothing}<th>AI 메모</th>${ro ? nothing : html`<th>삭제</th>`}</tr></thead>
      <tbody>${d.questions.map((q, i) => { const memo = memoText(i);
        return html`<tr><td class="c note">${i + 1}</td>${cols.map((c) => cell(app, r, q, i, c, ro))}${withCat ? catCell(app, d, i, ro) : nothing}<td class="note ai-memo">${memo}</td>
        ${ro ? nothing : html`<td class="act"><button class="btn sm bad" aria-label=${`${i + 1}번째 줄 삭제`} @click=${() => void delRow(app, d, i)}>삭제</button></td>`}</tr>`; })}</tbody></table></div>
    ${ro ? nothing : html`<div class="an-tools" style="margin-top:8px"><button class="btn" @click=${() => { d.questions.push(blankQ()); d.ids?.push(""); d.cats?.push(""); saveDraft(app); }}>+ 1문항</button></div>`}
    <div class="an-text" style="margin-top:12px">
      <label class="fld"><span>총평 작성자</span><input aria-label="초안 총평 작성자" data-testid="ai-author" readonly value="AI 초안"></label>
      <p class="note" data-testid="ai-sum-later">문항 분석 총평은 확정한 문항으로 AI 가 씁니다. 확정 뒤 문항 입력의 총평 칸에 들어갑니다. 총평 작성자는 확정하면 확정한 분 이름이 됩니다.</p></div>
    ${ed ? todoList(app) : nothing}
    ${ed ? html`<div class="an-tools" style="margin-top:12px">
      <button class="btn" @click=${() => void pages()}>쪽 그림 보기</button>
      <button class="btn" @click=${() => void openTranscript(app)}>원문 보기·고치기</button>
      <button class="btn" ?disabled=${AIS.acting || AIS.confirming} @click=${() => void redo(app, "analyze")}>분석 다시</button>
      <button class="btn" ?disabled=${AIS.acting || AIS.confirming} @click=${() => void cancelRun(app)}>분석 취소</button><span class="sp"></span>
      <button class="btn pri" ?disabled=${AIS.saving || AIS.confirming || AIS.acting || jobBusy || outs > 0 || !d.questions.length || todoLeft() > 0} title=${jobBusy ? "AI 가 아직 분석을 다시 하고 있습니다. 끝난 뒤 확정할 수 있습니다." : ""}
        @click=${() => void confirmRun(app)}>${AIS.confirming ? "확정하는 중…" : jobBusy ? "AI 작업 중…" : "확정 저장"}</button></div>` : nothing}
    </div></div>`;
}
/** 쪽 방향 확인(상태 rotate): AI 가 고른 각도(못 정한 쪽은 0 + 표시)를 선생님이 보고 고친 뒤 [이 방향으로 읽기] — 자동으로 돌리지 않는다(총괄 ㉳ · 독립 점검 Rvk98 꼭 고칠 것 8).
 *  그림은 지금 각도만큼 돌려 보여 준다(바로 선 모양이 되면 맞음). 못 받은 그림은 NO_PIC 로 두고 [다시 불러오기] — '불러오는 중'이 끝없이 남지 않게 */
const NO_PIC = "!";
const DEGS: Deg[] = [0, 90, 180, 270];
function rotateCard(app: App, ed: boolean): TemplateResult {
  const ps = AIS.got?.pages ?? [], id = AIS.runId;
  const noPic = (k: string): void => { if (AIS.runId === id) { AIS.thumbs[k] = NO_PIC; app.redraw(); } };
  for (const p of ps) if (!(p.page_key in AIS.thumbs)) {
    AIS.thumbs[p.page_key] = "";
    void api<{ url: string }>("anaAiImage", { run_id: id, page_key: p.page_key, which: "thumb" }).then((x) => { if (AIS.runId === id) { AIS.thumbs[p.page_key] = x.url; app.redraw(); } }, () => noPic(p.page_key));
  }
  const busy = AIS.rotating === id;
  return html`<div class="card ai-card" role="region" aria-label="쪽 방향 확인"><div class="ch"><h3>쪽 방향 확인</h3>
    <span class="note">그림이 바로 서 보이면 맞습니다. 누운 쪽은 각도를 고른 뒤 [이 방향으로 읽기]를 눌러 주세요.</span></div>
    <div class="cb"><div class="ai-rot">${ps.map((p) => { const d = AIS.rotPick[p.page_key] ?? 0, u = AIS.thumbs[p.page_key];
      return html`<figure data-testid="ai-rot-page"><div class="ai-rot-img">${u === NO_PIC ? html`<div style="display:grid;gap:8px;justify-items:center"><span class="note">그림을 받지 못했습니다</span>
          <button class="btn" aria-label=${`${p.seq}쪽 그림 다시 불러오기`} @click=${() => { delete AIS.thumbs[p.page_key]; app.redraw(); }}>다시 불러오기</button></div>`
        : u ? html`<img src=${u} alt=${`${p.seq}쪽`} style=${`transform:rotate(${d}deg)`} @error=${() => noPic(p.page_key)}>` : html`<span class="note">불러오는 중…</span>`}</div>
        <figcaption>${p.seq}쪽${p.rotate_cw === null ? html` <span class="chip bad">AI 가 방향을 정하지 못함</span>` : nothing}
        <select aria-label=${`${p.seq}쪽 돌릴 각도`} ?disabled=${!ed || busy} @change=${(e: Event) => { AIS.rotPick[p.page_key] = Number((e.target as HTMLSelectElement).value) as Deg; app.redraw(); }}>
          ${DEGS.map((x) => html`<option value=${x} .selected=${live(x === d)}>${x ? `시계 방향 ${x}°` : "그대로"}</option>`)}</select></figcaption></figure>`; })}</div>
    ${ed ? html`<div class="an-tools" style="margin-top:8px"><button class="btn pri" ?disabled=${busy} @click=${() => void rotateUp(app, id)}>${busy ? "돌린 그림 올리는 중…" : "이 방향으로 읽기"}</button></div>` : nothing}</div></div>`;
}
/** 범주 칸(일반/교과·신경향·융합 — AI 값이 처음 값, 확정 때 저장) */
function catCell(app: App, d: Draft, i: number, ro: boolean): TemplateResult {
  const v = d.cats?.[i] ?? "";
  return html`<td class="inp sel3 l ai-fit"><select aria-label=${`${i + 1}번째 줄 범주`} ?disabled=${ro} @change=${(e: Event) => {
    d.cats ??= d.questions.map(() => ""); d.cats[i] = (e.target as HTMLSelectElement).value; saveDraft(app); }}>
    <option value="" .selected=${live(!v)}></option>${CATS.map((c) => html`<option .selected=${live(c === v)}>${c}</option>`)}</select></td>`;
}
/** 줄 삭제: 한 번 묻는다(되돌리기 없음 — 검수 Rv267Km6). AI 문항 id 도 같이 뺀다 */
async function delRow(app: App, d: Draft, i: number): Promise<void> {
  const no = d.questions[i]?.no;
  if (!(await ask("줄 삭제", `${i + 1}번째 줄${no ? `(${no}번)` : ""}을 초안에서 뺄까요? 다시 넣으려면 [+ 1문항]으로 직접 적어야 합니다.`, "삭제", "돌아가기"))) return;
  if (AIS.draft !== d) return;
  d.questions.splice(i, 1); d.ids?.splice(i, 1); d.cats?.splice(i, 1); saveDraft(app);
}
/** 분석의 과목 형식(서버 run 에는 없음 — 이 센터 과목 목록에서, 영어 = 출처·유형형) */
const layoutOfRun = (r: Run): string => subjectsOf(r.center_id).find((s) => s.name === r.subject)?.layout ?? "basic";

async function redo(app: App, w: "analyze" | "summary"): Promise<void> {
  const msg = w === "analyze" ? "문항 분석을 AI 로 다시 합니다. 지금 고친 초안은 새 초안으로 바뀝니다. AI 요금이 다시 듭니다."
    : "확정한 문항으로 총평을 AI 로 다시 씁니다. 총평 칸이 비었거나 AI 가 쓴 그대로일 때만 바꿉니다(직접 고친 총평은 그대로). AI 요금이 조금 듭니다.";
  if (AIS.acting || AIS.confirming) return;
  const at = runHere(app);
  if (!(await ask(w === "analyze" ? "분석 다시" : "총평 다시", msg, "다시 하기"))) return;
  await saveChain;
  if (AIS.acting || AIS.confirming || AIS.runId !== at.id) return; // 기다리는 사이 다른 시험으로 옮겼으면 그 시험의 분석을 다시 시작하지 않는다
  if (w === "analyze") AIS.draft = null;
  else AIS.sumWait = AIS.runId;
  await act(app, "anaAiRedo", { what: w }, "다시 시작했습니다.");
}

/** 다른 분이 고친 초안(서버 초안 번호가 다름)을 불러와 화면 사본을 바꾼다 */
async function reloadDraft(app: App): Promise<void> {
  const id = AIS.runId;
  const g = await api<GetRes>("anaAiGet", { run_id: id });
  if (AIS.runId !== id) return;
  AIS.got = g;
  if (g.run.draft) { AIS.draft = structuredClone(g.run.draft); AIS.draftVer = g.run.draft_ver; }
  app.redraw();
}

type ConfirmRes = { paper_id?: number; n?: number; conflict?: boolean; draft?: boolean; exists?: boolean; by?: string; again?: boolean; need_ack?: boolean; todo?: { key: string; text: string }[] };
async function confirmRun(app: App): Promise<void> {
  if (AIS.confirming || AIS.acting) return;
  AIS.confirming = true; app.redraw();
  try { await confirmOnce(app, false, { ...runHere(app), acks: [...AIS.acks] }); } finally { AIS.confirming = false; app.redraw(); }
}
/** at = [확정 저장]을 누른 때의 분석. 앞 저장을 기다리는 사이 다른 시험으로 옮겨도 이 분석을 확정한다(틀113) */
async function confirmOnce(app: App, force: boolean, at: RunAt & { acks: string[] }): Promise<void> {
  const from = pressSent();
  await saveChain;
  // 못 보낸 고침이 있으면 먼저 보낸다. 서버는 제 초안을 확정하므로, 그냥 확정하면 화면에서 고친 것이 말없이 빠진다(저장 걷기 12-24)
  const d = at.draft;
  if (draftEnd(d) === "bad") { saveDraft(app, at); await saveChain; }
  if (draftEnd(d)) return;
  pressAgain(from); // 앞 저장을 기다리는 사이 화면을 옮겼으면 뒤의 물음을 띄우지 않는다
  try {
    const ver = AIS.draft === d ? AIS.draftVer : (d && vers.get(d)) ?? at.ver; // 이 초안의 번호(옮겼으면 옮긴 시험의 것이 아니라)
    const r = await withMemoAsk((memo_ok) => api<ConfirmRes>("anaAiConfirm", { ws: at.ws, run_id: at.id, draft_ver: ver, force, acks: at.acks, memo_ok }));
    if (!r) return;
    if (AIS.runId !== at.id) { // 이미 다른 시험을 보고 있다: 결과만 알리고 지금 화면은 그대로
      if (r.need_ack || r.conflict) toast(`${away(at)}확정하지 못했습니다(${r.need_ack ? "확인할 것이 남음" : "다른 분이 먼저 고침"}). 그 시험을 열어 다시 확인해 주세요.`, "bad", { keep: true });
      else { toast(`${away(at)}확정했습니다(문항 ${r.n ?? ""}개).`, "ok"); void loadList(app, true, false); void loadMarks(app, true); }
      return;
    }
    if (r.need_ack) {
      // 그사이 확인 거리가 바뀜(다른 분이 원문·표를 고침 등) — 새 목록을 받아 다시 확인받는다
      const said = saidAs(`확인할 것이 ${r.todo?.length ?? ""}개 남았습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.`);
      await reloadDraft(app);
      toast(said, "bad");
      return;
    }
    if (r.conflict && r.draft) {
      // 초안 번호가 다름 = 다른 분이 검수 초안을 먼저 고침. '다른 길 저장'이 아니므로 덮어쓰기를 묻지 않고 새 초안을 불러와 다시 확인받는다
      const said = saidAs("다른 분이 먼저 고친 초안을 불러왔습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.");
      await reloadDraft(app);
      toast(said, "bad");
      return;
    }
    if (r.conflict) {
      if (force) { toast(saidAs("확정하지 못했습니다. 다시 시도해 주세요."), "bad"); return; }
      if (!(await ask("다른 분이 먼저 저장했습니다", `분석을 시작한 뒤 이 시험을 ${r.by ? `${r.by}님이 ` : ""}다른 길로 저장했습니다. 그래도 AI 분석 내용으로 바꿀까요? 지금 내용은 이전 버전으로 보관됩니다.`, "그래도 확정"))) return;
      if (AIS.runId === at.id) await confirmOnce(app, true, at);
      return;
    }
    // 확정한 분석은 ④ 총평 작업이 끝날 때까지 따라 본다(카드 '총평 쓰는 중' → 끝나면 onSummary 가 표를 다시 불러옴)
    const id = at.id;
    resetAi();
    await openEditor(app);
    void loadList(app, true, false); void loadMarks(app, true);
    follow(app, id); AIS.sumWait = id;
    toast(`확정했습니다(문항 ${r.n ?? ""}개). 확정한 문항으로 총평을 쓰고 있습니다.`, "ok");
  } catch (e) { toast(`${away(at)}${errMsg(e)}`, "bad"); }
}

/** 문항 입력 화면 위 카드(따라 보는 분석이 있을 때만) */
export function aiCard(app: App): TemplateResult {
  const g = AIS.got;
  if (!AIS.runId || !g) return AIS.runId && AIS.err ? html`<div class="card"><div class="empty ai-warn">${AIS.err}</div></div>` : nothing as unknown as TemplateResult;
  const r = g.run, ed = can(app, "analysis", "editor");
  if (r.status === "confirmed") return sumCard(app, r, g.job, ed);
  if (r.status === "cancelled") return html``;
  if (r.status === "review") return r.mode === "hwpx" ? hxReview(app, r, ed) : review(app, r, ed);
  if (r.status === "rotate") return html`${progress(app, r, g.job, ed)}${rotateCard(app, ed)}`;
  return html`${progress(app, r, g.job, ed)}${r.status === "meta" && r.meta_check ? html`<div class="card ai-card"><div class="cb">${metaTable(r.meta_check)}</div></div>` : nothing}`;
}
/** 확정 뒤 ④ 총평 카드: 쓰는 중 · 실패([총평 다시]). 끝났으면 카드 없음 */
function sumCard(app: App, r: Run, j: Job | null, ed: boolean): TemplateResult {
  const busy = !!j && ["queued", "running"].includes(j.status), bad = !busy && j?.status === "failed";
  if (!busy && !bad) return html``;
  return html`<div class="card ai-card" role="region" aria-label="AI 총평"><div class="ch"><h3>④ 총평 · ${title(r)}</h3></div><div class="cb">
    ${busy ? html`<p class="note" role="status">확정한 문항으로 총평을 쓰고 있습니다. 끝나면 총평 칸에 들어갑니다${app.ws === "weiz" ? "(그동안 홈페이지로 보내기는 기다려 주세요)" : ""}.</p>`
      : html`<p class="ai-warn" role="alert">총평을 쓰지 못했습니다: ${j?.error || r.error || "알 수 없는 까닭"}</p>`}
    ${bad && ed ? html`<div class="an-tools"><button class="btn pri" ?disabled=${AIS.acting} @click=${() => void redo(app, "summary")}>총평 다시</button>
      <button class="btn" @click=${() => { resetAi(); app.redraw(); }}>닫기</button></div>` : nothing}</div></div>`;
}
/** ④ 총평 작업이 끝남(ai_state tick): 잘 끝났으면 문항 입력을 다시 불러 총평 칸을 보이고, 실패면 카드에 [총평 다시] */
function summaryDone(app: App, g: GetRes): void {
  if (g.job?.status === "failed") { toast("총평을 쓰지 못했습니다", "bad"); return; /* 카드의 같은 글이 보이면 알림은 뜨지 않음(ui.ts) */ }
  clearToast("총평을 쓰지 못했습니다"); // [총평 다시]가 성공하면 앞의 실패 알림을 접음
  resetAi();
  void loadList(app, true); void loadMarks(app, true); // 확정 때 받은 기출 시험 목록에는 총평이 아직 없음
  void openEditor(app).then(() => app.redraw());
  // 알림이 떠 있는 동안 다른 시험을 골라도 총평을 쓴 그 시험의 리포트로
  const r = g.run, to = withQ(href(app.ws, "naesin", "qreport"), { c: r.center_id, y: r.school_year, s: r.subject, l: r.level, sc: r.school_id, g: r.grade, e: `${r.semester}-${r.period}` });
  toast(g.job?.message || "총평을 썼습니다.", "ok", { act: { label: "문항 리포트 보기", run: () => { location.hash = to; } } });
}
AIS.onMeta = openMeta;
AIS.onSummary = summaryDone;
export const refreshAi = (app: App) => tick(app);
