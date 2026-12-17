// 시험지로 AI 분석(항목 150) — 문항 입력 화면 안의 카드: 진행 표시(① 쪽 방향 → ② 글자 읽기 → ③ 문항 분석 → ④ 총평, 실패하면 [다시 하기])
//   · 검수(AI 초안을 공용 입력 표와 같은 칸 구성 fieldsOf 로 고치기, 고친 것은 anaAiDraft 로 자동 저장) · 확정(anaAiConfirm = 기존 writePaper).
//   확정하면 보통 문항 입력 표로 돌아오고, [문항 리포트]·[홈페이지로 보내기]는 지금 그대로 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type CodeKind, FIELD_LABEL, fieldsOf, type QField, type Question, unitOptions } from "../../shared/core/paper_calc";
import { go } from "../../shared/core/route";
import { openDialog } from "../../shared/ui/dialog";
import { grow } from "../../shared/ui/textbox";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { codesOf, loadList, loadMarks, subjectsOf } from "./state";
import { openEditor } from "./editor";
import { act, AIS, type Draft, type GetRes, type Job, resetAi, retryRotate, rotateUp, type Run, tick, upStalled } from "./ai_state";
import type { Deg } from "./ai_image";
import { openTranscript } from "./ai_text";
import { META_KO, metaTable, openMeta } from "./ai_meta";

const STEPS = ["① 쪽 방향 확인", "② 시험지 글자 읽기", "③ 문항 분석", "④ 총평 쓰기"];
const CODE: Partial<Record<QField, CodeKind>> = { form: "form", source: "source", qtype: "qtype", unit: "unit", difficulty: "difficulty", variant: "variant" };
/** 칸 폭(문항 입력 표 input.ts 와 같은 값) */
const COL_W: Record<QField, string> = {
  no: "width:72px", form: "width:118px", source: "width:118px", qtype: "width:118px",
  unit: "width:210px", difficulty: "width:96px", variant: "width:96px", content: "min-width:240px", note: "min-width:120px",
};
const blankQ = (): Question => ({ no: "", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "", note: "" });

/** 지금 몇 번째 단계인지(0~3, 4 = 끝) */
function stepOf(r: Run, j: Job | null): number {
  if (["uploading", "orienting", "rotate"].includes(r.status)) return 0;
  if (r.status === "reading" || r.status === "meta") return 1;
  if (r.status === "analyzing") return j?.kind === "exam_analyze" && j.step >= 1 ? 3 : 2;
  return 4;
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
  const at = stepOf(r, j), failed = rotBad || upBad || j?.status === "failed" || (!!r.error && !(j && ["queued", "running"].includes(j.status)));
  const pages = AIS.got?.pages ?? [], read = pages.filter((p) => p.status === "read").length;
  const s = secs(r, j);
  return html`<div class="card ai-card" role="region" aria-label="AI 분석 진행"><div class="ch"><h3>AI 분석 진행 · ${title(r)}</h3>
    <span class="note" role="timer">걸린 시간 ${mmss(s)} · ${r.status === "meta" ? "시험 정보 확인을 기다립니다" : `예상 약 ${estimate(pages.length)} · 다른 화면으로 가도 계속됩니다`}</span></div>
    <div class="cb"><ol class="ai-steps">${STEPS.map((t, i) => html`<li class=${i < at ? "done" : i === at ? failed ? "bad" : "now" : ""}>
      ${t}${i === 1 && pages.length ? html` <span class="note">(쪽 ${read}/${pages.length})</span>` : nothing}${i < at ? " ✓" : ""}</li>`)}</ol>
    ${j?.message && !failed ? html`<p class="note" role="status">${j.message}</p>` : nothing}
    ${failed ? html`<p class="ai-warn" role="alert">${upBad ? UP_STALL_MSG : rotBad ? AIS.rotateErr : r.error || j?.error || "분석이 멈췄습니다."}</p>` : nothing}
    ${AIS.err ? html`<p class="note ai-warn">${AIS.err}</p>` : nothing}
    ${ed ? html`<div class="an-tools" style="margin:8px 0 0">
      ${failed && !upBad ? html`<button class="btn pri" @click=${() => rotBad ? retryRotate(app) : void act(app, "anaAiRedo", { what: what(r) }, "다시 시작했습니다.")}>다시 하기</button>` : nothing}
      ${r.status === "meta" ? html`<button class="btn pri" @click=${() => openMeta(app)}>시험 정보 확인</button>` : nothing}
      <button class="btn" @click=${() => void cancel(app)}>분석 취소</button></div>` : nothing}</div></div>`;
}

async function cancel(app: App): Promise<void> {
  if (!(await ask("분석 취소", "이 AI 분석을 취소할까요? 올린 시험지는 남지만 분석은 다시 처음부터 해야 합니다.", "분석 취소", "돌아가기"))) return;
  if (await act(app, "anaAiCancel", {}, "분석을 취소했습니다.")) resetAi();
  app.redraw();
}

// ---- 검수 ----
let saveChain: Promise<unknown> = Promise.resolve();
/** 기다리는 저장 수: 앞 저장이 끝나도 뒤 저장이 남았으면 '저장 중' 을 끄지 않는다(검수 Rv267Km6) */
let pendingSaves = 0;
/** 남은 초안 저장이 다 끝나기를 기다린다(한글 파일·확정 전에) */
export const draftSaved = (): Promise<unknown> => saveChain;
/** 초안 자동 저장(차례대로). 다른 분이 먼저 고쳤으면 그 초안으로 바꾸고 알린다 */
function saveDraft(app: App): void {
  const id = AIS.runId;
  AIS.saving = true; pendingSaves++; app.redraw();
  saveChain = saveChain.then(async () => {
    const d = AIS.draft;
    if (!d || AIS.runId !== id) return;
    try {
      const r = await api<{ draft_ver: number; conflict?: boolean; draft?: Draft }>("anaAiDraft", { run_id: id, draft_ver: AIS.draftVer, ...d });
      if (r.conflict) { AIS.draft = r.draft ? structuredClone(r.draft) : AIS.draft; toast("다른 분이 먼저 고친 초안을 불러왔습니다. 다시 확인해 주세요.", "bad"); }
      AIS.draftVer = r.draft_ver;
      // 확인 거리(총평 낡음·문항 수 등)는 표에 따라 바뀜 — 검수 중에는 진행 확인이 쉬므로 저장 뒤 다시 받는다
      const g = await api<GetRes>("anaAiGet", { run_id: id });
      if (AIS.runId === id && AIS.got) AIS.got = { ...AIS.got, checks: g.checks, ai: g.ai };
    } catch (e) { toast(`초안을 저장하지 못했습니다: ${errMsg(e)}`, "bad"); }
  }).finally(() => { if (--pendingSaves <= 0) { pendingSaves = 0; AIS.saving = false; } app.redraw(); });
}

function cell(app: App, r: Run, q: Question, i: number, f: QField, ro: boolean): TemplateResult {
  const v = q[f] ?? "", lab = `${i + 1}번째 줄 ${FIELD_LABEL[f]}`, code = CODE[f];
  const set = (nv: string) => { q[f] = nv; saveDraft(app); };
  if (code) {
    const base = codesOf(code, r.subject, r.level);
    const opts = code === "unit" ? unitOptions(base, r.level, r.grade, r.school_year, "") : base;
    const out = !!v && !opts.includes(v);
    return html`<td class="inp sel3 l ${out ? "ai-out" : ""}"><select aria-label=${lab} ?disabled=${ro} title=${out ? "선택 목록에 없는 값입니다. 목록에서 고르세요." : ""}
      @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}><option value="" ?selected=${!v}></option>
      ${out ? html`<option selected>${v}</option>` : nothing}${opts.map((o) => html`<option ?selected=${o === v}>${o}</option>`)}</select></td>`;
  }
  return html`<td class="inp ${f === "no" ? "" : "l"}"><input aria-label=${lab} ?disabled=${ro} .value=${live(v)} @change=${(e: Event) => set((e.target as HTMLInputElement).value)}></td>`;
}

function review(app: App, r: Run, ed: boolean): TemplateResult {
  const d = AIS.draft ?? { questions: [], comment: "", author: "" };
  const cols = fieldsOf(layoutOfRun(r), r.level);
  const info = AIS.got?.ai?.info ?? [];
  // AI 메모는 줄마다 AI 문항 id 로 찾는다(초안 ids). ids 가 없는 옛 초안만 줄 차례로(줄을 지우면 어긋남 — 검수 Rv267Km6)
  const memoOf = (i: number) => (d.ids ? info.find((n) => !!d.ids![i] && n.id === d.ids![i]) : info[i]);
  const memoText = (i: number) => { const n = memoOf(i); if (!n) return "";
    const unc = n.uncertain?.length ? (n.uncertain.includes("*") ? "확인 필요" : `확인 필요: ${n.uncertain.join(", ")}`) : "";
    return [n.category ? `[${n.category}]` : "", n.difficulty_reason, n.note, unc].filter(Boolean).join(" · "); };
  const unknown = (r.meta_check?.unknown ?? []).map((f) => META_KO[f] ?? f);
  const outs = d.questions.reduce((n, q) => n + cols.filter((f) => CODE[f] && q[f] && !(CODE[f] === "unit" ? unitOptions(codesOf("unit", r.subject, r.level), r.level, r.grade, r.school_year, "") : codesOf(CODE[f]!, r.subject, r.level)).includes(q[f])).length, 0);
  const ro = !ed;
  return html`<div class="card ai-card" role="region" aria-label="AI 분석 검수"><div class="ch"><h3>AI 분석 검수 · ${title(r)}</h3>
    <span class="note">${AIS.saving ? "초안 저장 중…" : "고친 것은 초안으로 자동 저장됩니다 · 확정해야 문항 입력에 들어갑니다"}</span></div>
    <div class="cb">
    ${unknown.length ? html`<p class="note">시험지에서 확인 못 한 정보: ${unknown.join(", ")}</p>` : nothing}
    ${gapNotes().map((g) => html`<p class="ai-warn" role="alert">${g}</p>`)}
    ${checkNotes(r).map((g) => html`<p class=${g.warn ? "ai-warn" : "note"} role=${g.warn ? "alert" : "status"} data-testid="ai-check">${g.t}</p>`)}
    ${AIS.got?.checks?.summary_stale && ed ? html`<p class="ai-warn" role="alert">총평을 쓴 뒤에 문항 표를 고쳤습니다. 고친 표로 총평을 다시 쓰려면 <button class="btn sm" @click=${() => void redo(app, "summary")}>총평 다시</button></p>` : nothing}
    ${(AIS.got?.checks?.orient ?? []).map((o) => html`<p class="note" role="status">${o.page} 쪽: AI 가 방향을 정하지 못했습니다${o.note ? `(${o.note})` : ""}. [쪽 그림 보기]로 확인해 주세요.</p>`)}
    ${AIS.got?.checks?.stale && ed ? html`<p class="ai-warn" role="alert">분석한 뒤에 시험지 원문을 고쳤습니다. 고친 원문으로 다시 분석하려면 <button class="btn sm" @click=${() => void redo(app, "analyze")}>분석 다시</button></p>` : nothing}
    ${outs ? html`<p class="ai-warn" role="alert">선택 목록에 없는 값 ${outs}칸(빨간 칸) — 목록에서 고른 뒤 확정할 수 있습니다.</p>` : nothing}
    <div class="gridwrap tbox"><table class="g full" aria-label="AI 분석 초안" style="min-width:1180px">
      <colgroup><col style="width:44px">${cols.map((c) => html`<col style=${COL_W[c]}>`)}<col style="width:200px"><col style="width:44px"></colgroup><thead><tr><th>순서</th>${cols.map((c) => html`<th>${FIELD_LABEL[c]}</th>`)}<th>AI 메모</th><th></th></tr></thead>
      <tbody>${d.questions.map((q, i) => { const memo = memoText(i);
        return html`<tr><td class="c note">${i + 1}</td>${cols.map((c) => cell(app, r, q, i, c, ro))}<td class="note ai-memo">${memo}</td>
        <td class="act">${ro ? nothing : html`<button class="btn sm" aria-label=${`${i + 1}번째 줄 삭제`} title="삭제" @click=${() => void delRow(app, d, i)}>✕</button>`}</td></tr>`; })}</tbody></table></div>
    ${ro ? nothing : html`<div class="an-tools" style="margin-top:8px"><button class="btn" @click=${() => { d.questions.push(blankQ()); d.ids?.push(""); saveDraft(app); }}>+ 1문항</button></div>`}
    <div class="an-text" style="margin-top:12px">
      <label class="fld"><span>총평 작성자</span><input aria-label="초안 총평 작성자" maxlength="40" ?disabled=${ro} .value=${live(d.author)} @change=${(e: Event) => { d.author = (e.target as HTMLInputElement).value; saveDraft(app); }}></label>
      <label class="fld full"><span>문항 분석 총평(AI 초안)</span><textarea ${grow()} aria-label="초안 문항 분석 총평" ?disabled=${ro} .value=${live(d.comment)}
        @change=${(e: Event) => { d.comment = (e.target as HTMLTextAreaElement).value; saveDraft(app); }}></textarea></label></div>
    ${ed ? todoList(app) : nothing}
    ${ed ? html`<div class="an-tools" style="margin-top:12px">
      <button class="btn" @click=${() => void pages()}>쪽 그림 보기</button>
      <button class="btn" @click=${() => void openTranscript(app)}>원문 보기·고치기</button>
      <button class="btn" @click=${() => void redo(app, "analyze")}>분석 다시</button>
      <button class="btn" @click=${() => void redo(app, "summary")}>총평 다시</button>
      <button class="btn" @click=${() => void cancel(app)}>분석 취소</button><span class="sp"></span>
      <button class="btn pri" ?disabled=${AIS.saving || AIS.confirming || outs > 0 || !d.questions.length || todoLeft() > 0} @click=${() => void confirmRun(app)}>${AIS.confirming ? "확정하는 중…" : "확정 저장"}</button></div>` : nothing}
    </div></div>`;
}
/** 확정 전 확인(서버 todo): 하나씩 확인했다고 눌러야 [확정 저장]이 켜진다(총괄 ㉰ · 독립 점검 Rvk98 꼭 고칠 것 5) */
const todoOf = () => AIS.got?.checks?.todo ?? [];
const todoLeft = () => todoOf().filter((t) => !AIS.acks.has(t.key)).length;
function todoList(app: App): TemplateResult {
  const ts = todoOf();
  if (!ts.length) return html``;
  return html`<fieldset class="ai-todo" style="margin-top:12px" data-testid="ai-todo"><legend>확정 전에 확인할 것 ${ts.length - todoLeft()}/${ts.length}</legend>
    ${ts.map((t) => html`<label class="ck" style="display:block"><input type="checkbox" .checked=${live(AIS.acks.has(t.key))}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) AIS.acks.add(t.key); else AIS.acks.delete(t.key); app.redraw(); }}> 확인함 — ${t.text}</label>`)}</fieldset>`;
}
/** 쪽 방향 확인(상태 rotate): AI 가 고른 각도(못 정한 쪽은 0 + 표시)를 선생님이 보고 고친 뒤 [이 방향으로 읽기] — 자동으로 돌리지 않는다(총괄 ㉳ · 독립 점검 Rvk98 꼭 고칠 것 8).
 *  그림은 지금 각도만큼 돌려 보여 준다(바로 선 모양이 되면 맞음) */
const DEGS: Deg[] = [0, 90, 180, 270];
function rotateCard(app: App, ed: boolean): TemplateResult {
  const ps = AIS.got?.pages ?? [], id = AIS.runId;
  for (const p of ps) if (!(p.page_key in AIS.thumbs)) {
    AIS.thumbs[p.page_key] = "";
    void api<{ url: string }>("anaAiImage", { run_id: id, page_key: p.page_key, which: "thumb" }).then((x) => { if (AIS.runId === id) { AIS.thumbs[p.page_key] = x.url; app.redraw(); } }, () => {});
  }
  const busy = AIS.rotating === id;
  return html`<div class="card ai-card" role="region" aria-label="쪽 방향 확인"><div class="ch"><h3>쪽 방향 확인</h3>
    <span class="note">그림이 바로 서 보이면 맞습니다. 누운 쪽은 각도를 고른 뒤 [이 방향으로 읽기]를 눌러 주세요.</span></div>
    <div class="cb"><div class="ai-rot">${ps.map((p) => { const d = AIS.rotPick[p.page_key] ?? 0, u = AIS.thumbs[p.page_key];
      return html`<figure data-testid="ai-rot-page"><div class="ai-rot-img">${u ? html`<img src=${u} alt=${`${p.seq}쪽`} style=${`transform:rotate(${d}deg)`}>` : html`<span class="note">불러오는 중…</span>`}</div>
        <figcaption>${p.seq}쪽${p.rotate_cw === null ? html` <span class="chip bad">AI 가 방향을 정하지 못함</span>` : nothing}
        <select aria-label=${`${p.seq}쪽 돌릴 각도`} ?disabled=${!ed || busy} @change=${(e: Event) => { AIS.rotPick[p.page_key] = Number((e.target as HTMLSelectElement).value) as Deg; app.redraw(); }}>
          ${DEGS.map((x) => html`<option value=${x} ?selected=${x === d}>${x ? `시계 방향 ${x}°` : "그대로"}</option>`)}</select></figcaption></figure>`; })}</div>
    ${ed ? html`<div class="an-tools" style="margin-top:8px"><button class="btn pri" ?disabled=${busy} @click=${() => void rotateUp(app, id)}>${busy ? "돌린 그림 올리는 중…" : "이 방향으로 읽기"}</button></div>` : nothing}</div></div>`;
}
/** 줄 삭제: 한 번 묻는다(되돌리기 없음 — 검수 Rv267Km6). AI 문항 id 도 같이 뺀다 */
async function delRow(app: App, d: Draft, i: number): Promise<void> {
  const no = d.questions[i]?.no;
  if (!(await ask("줄 삭제", `${i + 1}번째 줄${no ? `(${no}번)` : ""}을 초안에서 뺄까요? 다시 넣으려면 [+ 1문항]으로 직접 적어야 합니다.`, "삭제", "돌아가기"))) return;
  if (AIS.draft !== d) return;
  d.questions.splice(i, 1); d.ids?.splice(i, 1); saveDraft(app);
}
/** 앱 점검(서버 checksOf) · AI 의 과목 확인: 배점 합계와 배점 미확인 · 분석 빠짐/겹침/목록에 없음 · 원문 응답 점검 · 과목 불일치.
 *  warn = 빨간 줄(확정 전에 보아야 함) */
function checkNotes(r: Run): { t: string; warn: boolean }[] {
  const c = AIS.got?.checks, out: { t: string; warn: boolean }[] = [];
  const sc = AIS.got?.ai?.subject_check ?? "";
  if (sc === "mismatch") out.push({ t: `AI 가 시험지 과목이 '${r.subject}' 와 다르다고 했습니다. 시험지가 맞는지 [쪽 그림 보기]로 확인해 주세요.`, warn: true });
  else if (sc === "unknown") out.push({ t: "AI 가 시험지 과목을 확인하지 못했습니다.", warn: false });
  if (!c) return out;
  const p = c.points;
  if (p.n) out.push({ t: `시험지 문항 ${p.n}개 · 배점 합계 ${Math.round(p.sum * 100) / 100}점${p.missing.length ? ` · 배점을 읽지 못한 문항 ${p.missing.length}개: ${p.missing.slice(0, 20).join(", ")}${p.missing.length > 20 ? " …" : ""}` : ""}`, warn: p.missing.length > 0 });
  const is = c.issues, list = (a: string[]) => `${a.slice(0, 20).join(", ")}${a.length > 20 ? " …" : ""}`;
  if (is?.missing.length) out.push({ t: `AI 분석에서 빠진 문항: ${list(is.missing)} — [+ 1문항]으로 넣거나 [분석 다시]를 눌러 주세요.`, warn: true });
  if (is?.dup.length) out.push({ t: `AI 분석에 두 번 들어간 문항: ${list(is.dup)} — 한 줄을 지워 주세요.`, warn: true });
  if (is?.extra.length) out.push({ t: `시험지 원문에 없는 문항 번호: ${list(is.extra)} — 번호를 확인해 주세요.`, warn: true });
  if (c.read.length) out.push({ t: `시험지 원문 점검: ${c.read.slice(0, 8).map((x) => `${x.page}${x.number ? ` ${x.number}번` : ""} ${x.reason}`).join(" · ")}${c.read.length > 8 ? ` 외 ${c.read.length - 8}건` : ""}`, warn: false });
  return out;
}
/** 스캔 PDF: AI 가 읽지 않은 쪽(그 쪽 문항이 통째로 빠졌을 수 있음) · 쪽 번호를 확인하지 못한 파일(그 파일 문항 그림은 한글 파일에 넣지 않음) */
function gapNotes(): string[] {
  const gs = AIS.got?.pdf_gaps ?? [], many = new Set(gs.map((g) => g.file)).size > 1 || (AIS.got?.pages ?? []).some((p) => !p.page_key.startsWith("f1p"));
  return gs.map((g) => {
    const f = many ? `PDF ${g.file}번 파일: ` : "PDF: ";
    if (g.untrusted) return `${f}AI 가 쪽 번호를 바르게 적지 않아 어느 쪽인지 확인하지 못했습니다. 문항이 빠졌는지 [쪽 그림 보기]로 확인해 주세요(이 파일의 문항 그림은 한글 파일에 넣지 않습니다).`;
    return `${f}AI 가 ${g.missing.join(", ")}쪽을 읽지 않았습니다${g.pages ? `(전체 ${g.pages}쪽)` : ""}. 그 쪽 문항이 빠졌을 수 있으니 PDF 원본과 견주어 확인해 주세요.`;
  });
}
/** 분석의 과목 형식(서버 run 에는 없음 — 이 센터 과목 목록에서, 영어 = 출처·유형형) */
const layoutOfRun = (r: Run): string => subjectsOf(r.center_id).find((s) => s.name === r.subject)?.layout ?? "basic";

async function redo(app: App, w: "analyze" | "summary"): Promise<void> {
  const msg = w === "analyze" ? "문항 분석과 총평을 AI 로 다시 합니다. 지금 고친 초안은 새 초안으로 바뀝니다. AI 요금이 다시 듭니다." : "총평만 AI 로 다시 씁니다. AI 요금이 조금 듭니다.";
  if (!(await ask(w === "analyze" ? "분석 다시" : "총평 다시", msg, "다시 하기"))) return;
  await saveChain;
  AIS.draft = null;
  await act(app, "anaAiRedo", { what: w }, "다시 시작했습니다.");
}

/** 쪽 그림 보기. 스캔 PDF 바로 분석의 쪽은 쪽 그림이 없어 서버가 PDF 원본 주소(pdf: true)를 준다 — 그림 대신 그 쪽을 여는 링크.
 *  링크 글의 쪽 번호는 실제로 여는 쪽(쪽 열쇠의 p 뒤 번호) — 받은 차례(seq)를 적으면 AI 가 쪽을 건너뛴 시험지에서 글과 여는 쪽이 어긋난다(둘러보기 Wk150) */
async function pages(): Promise<void> {
  const ps = AIS.got?.pages ?? [], urls: Record<string, { url: string; pdf: boolean }> = {};
  const pdfPage = (key: string) => Number(key.match(/p(\d+)$/)?.[1] ?? 1);
  // 쪽 번호를 믿을 수 없는 PDF 파일(서버 pdf_gaps untrusted): 쪽 열쇠 번호는 받은 차례라 실제 쪽이 아닐 수 있음 — 쪽을 정하지 않고 PDF 처음부터 연다
  const loose = new Set((AIS.got?.pdf_gaps ?? []).filter((g) => g.untrusted).map((g) => g.file));
  const fileOf = (key: string) => Number(key.match(/^f(\d+)p/)?.[1] ?? 0);
  const shown = (p: { page_key: string; seq: number }) => {
    const u = urls[p.page_key];
    if (!u) return html`<span class="note">불러오는 중…</span>`;
    if (u.pdf && loose.has(fileOf(p.page_key))) return html`<a class="btn sm" href=${u.url} target="_blank" rel="noopener">PDF 원본 열기</a> <span class="note">AI 가 ${p.seq}번째로 읽은 쪽(실제 쪽 번호는 확인하지 못함)</span>`;
    return u.pdf ? html`<a class="btn sm" href=${`${u.url}#page=${pdfPage(p.page_key)}`} target="_blank" rel="noopener">PDF 원본에서 ${pdfPage(p.page_key)}쪽 열기</a>`
      : html`<img src=${u.url} alt=${`${p.seq}쪽 그림`}>`;
  };
  const h = openDialog("쪽 그림", () => html`<div class="db ai-pages">${ps.map((p) => html`<figure><figcaption class="note">${p.seq}쪽</figcaption>${shown(p)}</figure>`)}</div>`, { size: "l", leave: null });
  for (const p of ps) {
    try {
      const r = await api<{ url: string; pdf?: boolean }>("anaAiImage", { run_id: AIS.runId, page_key: p.page_key, which: "fixed" });
      urls[p.page_key] = { url: r.url, pdf: r.pdf === true };
    } catch (e) { toast(errMsg(e), "bad"); break; }
    h.redraw();
  }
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
  if (AIS.confirming) return;
  AIS.confirming = true; app.redraw();
  try { await confirmOnce(app, false); } finally { AIS.confirming = false; app.redraw(); }
}
async function confirmOnce(app: App, force: boolean): Promise<void> {
  await saveChain;
  try {
    const r = await api<ConfirmRes>("anaAiConfirm", { run_id: AIS.runId, draft_ver: AIS.draftVer, force, acks: [...AIS.acks] });
    if (r.need_ack) {
      // 그사이 확인 거리가 바뀜(다른 분이 원문·표를 고침 등) — 새 목록을 받아 다시 확인받는다
      await reloadDraft(app);
      toast(`확인할 것이 ${r.todo?.length ?? ""}개 남았습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.`, "bad");
      return;
    }
    if (r.conflict && r.draft) {
      // 초안 번호가 다름 = 다른 분이 검수 초안을 먼저 고침. '다른 길 저장'이 아니므로 덮어쓰기를 묻지 않고 새 초안을 불러와 다시 확인받는다
      await reloadDraft(app);
      toast("다른 분이 먼저 고친 초안을 불러왔습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.", "bad");
      return;
    }
    if (r.conflict) {
      if (force) { toast("확정하지 못했습니다. 다시 시도해 주세요.", "bad"); return; }
      if (!(await ask("다른 분이 먼저 저장했습니다", `분석을 시작한 뒤 이 시험을 ${r.by ? `${r.by}님이 ` : ""}다른 길로 저장했습니다. 그래도 AI 분석 내용으로 바꿀까요? 지금 내용은 직전 저장본으로 보관됩니다.`, "그래도 확정"))) return;
      await confirmOnce(app, true);
      return;
    }
    resetAi();
    await openEditor(app);
    void loadList(app, true, false); void loadMarks(app, true);
    toast(`확정했습니다(문항 ${r.n ?? ""}개).`, "ok", { act: { label: "문항 리포트 보기", run: () => go(app.ws, "naesin", "qreport") } });
  } catch (e) { toast(errMsg(e), "bad"); }
}

/** 문항 입력 화면 위 카드(따라 보는 분석이 있을 때만) */
export function aiCard(app: App): TemplateResult {
  const g = AIS.got;
  if (!AIS.runId || !g) return AIS.runId && AIS.err ? html`<div class="card"><div class="empty ai-warn">${AIS.err}</div></div>` : nothing as unknown as TemplateResult;
  const r = g.run, ed = can(app, "analysis", "editor");
  if (["confirmed", "cancelled"].includes(r.status)) return html``;
  if (r.status === "review") return review(app, r, ed);
  if (r.status === "rotate") return html`${progress(app, r, g.job, ed)}${rotateCard(app, ed)}`;
  return html`${progress(app, r, g.job, ed)}${r.status === "meta" && r.meta_check ? html`<div class="card ai-card"><div class="cb">${metaTable(r.meta_check)}</div></div>` : nothing}`;
}
AIS.onMeta = openMeta;
export const refreshAi = (app: App) => tick(app);
