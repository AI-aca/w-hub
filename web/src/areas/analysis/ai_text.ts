// 시험지로 AI 분석 — 원문(② 원문 전사) 보기·고치기 창: 왼쪽 쪽 그림(스캔 PDF 쪽은 PDF 원본 링크) · 오른쪽 그 쪽 원문(문항 번호·배점·글·선지·보기·표).
//   원문이 한글 파일 본문과 ③ 문항 분석의 근거다(총괄 ㉮). 고친 것은 AI 원본과 따로 transcript_edit 에(anaAiPageEdit) — [AI 원본으로]는 고친 것을 지운다.
//   원문을 고치면 검수 화면이 '분석한 뒤 원문을 고쳤음'을 보이고 [분석 다시]를 권한다(서버 checksOf stale · 총괄 ㉯ · 독립 점검 Rvk98 꼭 고칠 것 2).
//   그림 위치(box)는 여기서 고치지 않는다(글자만). 모르는 블록은 글로 보이기만 한다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { grow } from "../../shared/ui/textbox";
import { ask, errMsg, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { AIS, tick } from "./ai_state";

type J = Record<string, unknown>;
interface TPage { page_key: string; seq: number; status: string; transcript?: J | null; transcript_edit?: J | null; edited_by?: string; edited_at?: string | null }
const T = { pages: [] as TPage[], at: 0, work: null as J | null, url: "", pdf: false, busy: false, dirty: false };
let dlg: DialogHandle | null = null;

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const cur = (): TPage | undefined => T.pages[T.at];

/** 지금 쪽의 고칠 사본(고친 것이 있으면 그것, 없으면 AI 원본) */
function pick(i: number): void {
  T.at = i; T.dirty = false; T.url = ""; T.pdf = false;
  const p = cur();
  T.work = p ? structuredClone((p.transcript_edit ?? p.transcript ?? {}) as J) : null;
  const id = AIS.runId;
  if (p) void api<{ url: string; pdf?: boolean }>("anaAiImage", { run_id: id, page_key: p.page_key, which: "fixed" }).then((r) => {
    if (AIS.runId === id && cur()?.page_key === p.page_key) { T.url = r.url; T.pdf = r.pdf === true; dlg?.redraw(); }
  }, () => {});
}

const set = (o: J, k: string, v: unknown) => { o[k] = v; T.dirty = true; };
function area(label: string, v: string, on: (s: string) => void): TemplateResult {
  return html`<textarea ${grow()} aria-label=${label} ?disabled=${T.busy} .value=${live(v)} @input=${(e: Event) => on((e.target as HTMLTextAreaElement).value)}></textarea>`;
}
/** 블록 하나: 글·선지(한 줄에 하나)·보기(제목 + 줄)·표(칸은 탭, 줄은 줄바꿈)·그림(위치만 보임) */
function block(b: J, at: string): TemplateResult {
  const t = str(b.type);
  if (t === "text") return html`<div class="tx-b"><span class="note">글</span>${area(`${at} 글`, str(b.text), (s) => set(b, "text", s))}</div>`;
  if (t === "choices") {
    const labels = arr(b.labels).map(str);
    return html`<div class="tx-b"><span class="note">선지${labels.length ? ` (${labels.join(" ")})` : ""} · 한 줄에 하나</span>
      ${area(`${at} 선지`, arr(b.items).map(str).join("\n"), (s) => set(b, "items", s.split("\n")))}</div>`;
  }
  if (t === "box") return html`<div class="tx-b"><span class="note">보기 상자 · 첫 줄 = 제목</span>
    ${area(`${at} 보기`, [str(b.title), ...arr(b.lines).map(str)].join("\n"), (s) => { const [h, ...ls] = s.split("\n"); set(b, "title", h ?? ""); set(b, "lines", ls); })}</div>`;
  if (t === "table") return html`<div class="tx-b"><span class="note">표 · 칸은 탭, 줄은 줄바꿈</span>
    ${area(`${at} 표`, arr(b.rows).map((r) => arr(r).map(str).join("\t")).join("\n"), (s) => set(b, "rows", s.split("\n").map((r) => r.split("\t"))))}</div>`;
  if (t === "figure") return html`<div class="tx-b note">그림(위치 ${arr(b.box).join(", ") || "없음"}${str(b.choice_label) ? ` · 선지 ${str(b.choice_label)}` : ""})</div>`;
  return html`<div class="tx-b note">${t || "모르는 칸"}: ${JSON.stringify(b).slice(0, 200)}</div>`;
}
function body(): TemplateResult {
  const p = cur(), w = T.work;
  if (!p || !w) return html`<div class="db"><p class="note">읽은 쪽이 없습니다.</p></div>`;
  const qs = arr(w.questions) as J[], sh = arr(w.shared) as J[], rv = arr(w.review) as J[];
  return html`<div class="db tx">
    <div class="an-tools"><label class="note">쪽 <select aria-label="원문 쪽" ?disabled=${T.busy} @change=${(e: Event) => void move(Number((e.target as HTMLSelectElement).value))}>
      ${T.pages.map((x, i) => html`<option value=${i} ?selected=${i === T.at}>${x.seq}쪽 (${x.page_key})${x.transcript_edit ? " · 고침" : ""}</option>`)}</select></label>
      <span class="note">쪽 종류 ${str(w.kind) || "없음"}${p.transcript_edit ? ` · ${p.edited_by ?? ""} 고침` : " · AI 원본"}</span></div>
    <div class="tx-two">
      <div class="tx-img">${!T.url ? html`<span class="note">쪽 그림 불러오는 중…</span>` : T.pdf
        ? html`<a class="btn sm" href=${`${T.url}#page=${Number(p.page_key.match(/p(\d+)$/)?.[1] ?? 1)}`} target="_blank" rel="noopener">PDF 원본에서 이 쪽 열기</a>`
        : html`<img src=${T.url} alt=${`${p.seq}쪽 그림`}>`}</div>
      <div class="tx-text">
        ${rv.length ? html`<p class="ai-warn" role="alert">AI 확인 요청: ${rv.map((r) => `${str(r.number) || "쪽"} ${str(r.location)} ${str(r.reason)}`.trim()).join(" · ")}</p>` : nothing}
        ${sh.map((s, i) => html`<fieldset class="tx-q"><legend>공통 자료 · 적용 <input aria-label=${`공통 자료 ${i + 1} 적용 문항`} style="width:120px" ?disabled=${T.busy} .value=${live(str(s.applies_to))}
          @input=${(e: Event) => set(s, "applies_to", (e.target as HTMLInputElement).value)}></legend>${arr(s.blocks).map((b, k) => block(b as J, `공통 자료 ${i + 1}의 ${k + 1}번째`))}</fieldset>`)}
        ${qs.map((q, i) => html`<fieldset class="tx-q" data-testid="tx-q"><legend>
          문항 <input aria-label=${`${i + 1}번째 문항 번호`} style="width:96px" ?disabled=${T.busy} .value=${live(str(q.number))} @input=${(e: Event) => set(q, "number", (e.target as HTMLInputElement).value)}>
          배점 <input aria-label=${`${i + 1}번째 문항 배점`} style="width:64px" ?disabled=${T.busy} .value=${live(str(q.points))} @input=${(e: Event) => set(q, "points", (e.target as HTMLInputElement).value)}>
          <label class="note"><input type="checkbox" .checked=${live(q.continued === true)} ?disabled=${T.busy} @change=${(e: Event) => set(q, "continued", (e.target as HTMLInputElement).checked)}> 앞 쪽에서 이어짐</label></legend>
          ${arr(q.blocks).map((b, k) => block(b as J, `${str(q.number) || i + 1}번 문항 ${k + 1}번째`))}</fieldset>`)}
        ${!qs.length && !sh.length ? html`<p class="note">이 쪽에는 문항이 없습니다.</p>` : nothing}
      </div></div></div>
    <div class="df">${p.transcript_edit ? html`<button class="btn" ?disabled=${T.busy} @click=${() => void save(true)}>AI 원본으로</button>` : nothing}
      <span class="sp"></span><button class="btn pri" ?disabled=${T.busy || !T.dirty} @click=${() => void save(false)}>${T.busy ? "저장하는 중…" : "이 쪽 원문 저장"}</button></div>`;
}

async function move(i: number): Promise<void> {
  if (T.dirty && !(await ask("저장하지 않은 고침", "이 쪽에서 고친 것을 저장하지 않았습니다. 버리고 다른 쪽으로 갈까요?", "버리고 가기", "돌아가기"))) { dlg?.redraw(); return; }
  pick(i); dlg?.redraw();
}

let appRef: App | null = null;
async function save(reset: boolean): Promise<void> {
  const p = cur();
  if (!p || T.busy) return;
  if (reset && !(await ask("AI 원본으로", "이 쪽에서 사람이 고친 원문을 지우고 AI 가 읽은 원문으로 되돌릴까요?", "되돌리기", "돌아가기"))) return;
  T.busy = true; dlg?.redraw();
  try {
    await api("anaAiPageEdit", { run_id: AIS.runId, page_key: p.page_key, transcript: reset ? null : T.work });
    await load();
    toast(reset ? "AI 원문으로 되돌렸습니다." : "원문을 저장했습니다. 분석에 반영하려면 [분석 다시]를 눌러 주세요.", "ok");
    if (appRef) await tick(appRef);
  } catch (e) { toast(errMsg(e), "bad"); } finally { T.busy = false; dlg?.redraw(); }
}

async function load(): Promise<void> {
  const g = await api<{ pages: TPage[] }>("anaAiGet", { run_id: AIS.runId, with_text: true });
  const key = cur()?.page_key;
  T.pages = g.pages.filter((x) => x.status === "read");
  const i = Math.max(0, T.pages.findIndex((x) => x.page_key === key));
  pick(i);
}

/** [원문 보기·고치기] — 검수 화면에서 */
export async function openTranscript(app: App): Promise<void> {
  appRef = app;
  try { T.pages = []; T.at = 0; await load(); } catch (e) { toast(errMsg(e), "bad"); return; }
  dlg = openDialog("시험지 원문 보기·고치기", body, { size: "l", leave: savingLeave(() => T.busy), onClose: () => { dlg = null; } });
}
