// 시험지 사진·PDF 올려 분석 — 원문(② 원문 전사) 보기·고치기 창: 왼쪽 쪽 그림(스캔 PDF 쪽은 PDF 원본 링크) · 오른쪽 그 쪽 원문(문항 번호·배점·글·선지·보기·표).
//   원문이 한글 파일 본문과 ③ 문항 분석의 근거다(총괄 ㉮). 고친 것은 AI 원본과 따로 transcript_edit 에(anaAiPageEdit) — [AI 원본으로]는 고친 것을 지운다.
//   원문을 고치면 검수 화면이 '분석한 뒤 원문을 고쳤음'을 보이고 [분석 다시]를 권한다(서버 checksOf stale · 총괄 ㉯ · 독립 점검 Rvk98 꼭 고칠 것 2).
//   그림 위치(box)는 여기서 고치지 않는다(글자만). 모르는 블록은 글로 보이기만 한다.
//   저장은 창을 열 때 받은 그 쪽의 고친 때(ea)를 함께 보낸다 — 그사이 다른 분이 고쳤으면 서버가 쓰지 않고 그분의 원문을 돌려준다(검수 Rv286 꼭 3).
//   [고친 기록](anaAiPageEdits, 0037 ai_page_edits)은 그 쪽의 최근 30판을 보이고, 고른 판을 고칠 사본으로 불러온다(저장해야 반영 — 검수 Rv286 좋은 6).
//     이력은 창 위에 창을 겹치지 않고 같은 창 안에서 원문 자리와 바꿔 보인다([돌아가기]로 원문).
//   칸을 처음 고치는 순간 한 번 다시 그려 [이 쪽 원문 저장]을 켠다 — live() 는 칸의 지금 값과 같으면 손대지 않아 커서가 튀지 않는다.
//   내신 분석 보기 권한(편집 아님)이면 읽기 전용 '시험지 원문 보기': 칸을 잠그고 [AI 원본으로]·[이 쪽 원문 저장]·[이 판 불러오기]를 두지 않으며 저장도 부르지 않는다(서버도 403).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { grow } from "../../shared/ui/textbox";
import { ask, errMsg, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import { askConflict } from "../../shared/ui/conflict";
import { leftScreen } from "../../shared/ui/leave_wait";
import { can, type App } from "../../shell/app";
import { AIS, tick } from "./ai_state";
import { josa } from "../../shared/core/josa";

type J = Record<string, unknown>;
interface TPage { page_key: string; seq: number; status: string; transcript?: J | null; transcript_edit?: J | null; edited_by?: string; edited_at?: string | null; ea?: string }
interface Edit { id: number; at: string; by: string; reset: boolean; transcript: J | null }
/** run = 창을 연 분석. 저장 · 다시 받기는 지금 보는 시험(AIS.runId)이 아니라 이것으로 한다 — 답을 기다리는 사이 옮기면 옮긴 시험의 원문을 덮었다 */
const T = { run: 0, pages: [] as TPage[], at: 0, work: null as J | null, url: "", pdf: false, busy: false, dirty: false, ed: false, hist: null as Edit[] | null };
let dlg: DialogHandle | null = null;

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const cur = (): TPage | undefined => T.pages[T.at];

/** 칸을 잠글 때: 저장하는 중이거나 보기 권한만 있음 */
const lock = (): boolean => T.busy || !T.ed;
/** 지금 쪽의 고칠 사본(고친 것이 있으면 그것, 없으면 AI 원본) */
function pick(i: number): void {
  T.at = i; T.dirty = false; T.url = ""; T.pdf = false; T.hist = null;
  const p = cur();
  T.work = p ? structuredClone((p.transcript_edit ?? p.transcript ?? {}) as J) : null;
  const id = T.run;
  if (p) void api<{ url: string; pdf?: boolean }>("anaAiImage", { run_id: id, page_key: p.page_key, which: "fixed" }).then((r) => {
    if (T.run === id && cur()?.page_key === p.page_key) { T.url = r.url; T.pdf = r.pdf === true; dlg?.redraw(); }
  }, () => {});
}

/** 칸 고침을 사본에 적는다. 처음 고칠 때만 다시 그려 [이 쪽 원문 저장]을 켠다(사본 값 = 칸 값이라 live() 가 칸을 건드리지 않음) */
const set = (o: J, k: string, v: unknown) => { o[k] = v; if (!T.dirty) { T.dirty = true; dlg?.redraw(); } };
function area(label: string, v: string, on: (s: string) => void): TemplateResult {
  return html`<textarea ${grow()} aria-label=${label} ?disabled=${lock()} .value=${live(v)} @input=${(e: Event) => on((e.target as HTMLTextAreaElement).value)}></textarea>`;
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
    ${area(`${at} 보기`, [str(b.title), ...arr(b.lines).map(str)].join("\n"), (s) => { const [h, ...ls] = s.split("\n"); b.title = h ?? ""; set(b, "lines", ls); })}</div>`;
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
    <div class="an-tools"><label class="note">쪽 <select class="sel" style="width:auto" aria-label="원문 쪽" ?disabled=${T.busy} @change=${(e: Event) => void move(Number((e.target as HTMLSelectElement).value))}>
      ${T.pages.map((x, i) => html`<option value=${i} .selected=${live(i === T.at)}>${x.seq}쪽${x.transcript_edit ? " · 고침" : ""}</option>`)}</select></label>
      <span class="note">쪽 종류 ${str(w.kind) || "없음"}${p.transcript_edit ? ` · ${p.edited_by ?? ""} 고침` : " · AI 원본"}</span></div>
    <div class="tx-two">
      <div class="tx-img">${!T.url ? html`<span class="note">쪽 그림 불러오는 중…</span>` : T.pdf
        ? html`<a class="btn sm" href=${`${T.url}#page=${Number(p.page_key.match(/p(\d+)$/)?.[1] ?? 1)}`} target="_blank" rel="noopener">PDF 원본에서 이 쪽 열기</a>`
        : html`<img src=${T.url} alt=${`${p.seq}쪽 그림`}>`}</div>
      <div class="tx-text">${T.hist ? histPanel(p, T.hist) : html`
        ${rv.length ? html`<p class="ai-warn" role="alert">AI 확인 요청: ${rv.map((r) => `${str(r.number) || "쪽"} ${str(r.location)} ${str(r.reason)}`.trim()).join(" · ")}</p>` : nothing}
        ${sh.map((s, i) => html`<fieldset class="tx-q"><legend>공통 자료 · 적용 <input aria-label=${`공통 자료 ${i + 1} 적용 문항`} style="width:120px" ?disabled=${lock()} .value=${live(str(s.applies_to))}
          @input=${(e: Event) => set(s, "applies_to", (e.target as HTMLInputElement).value)}></legend>${arr(s.blocks).map((b, k) => block(b as J, `공통 자료 ${i + 1}의 ${k + 1}번째`))}</fieldset>`)}
        ${qs.map((q, i) => html`<fieldset class="tx-q" data-testid="tx-q"><legend>
          문항 <input aria-label=${`${i + 1}번째 문항 번호`} style="width:96px" ?disabled=${lock()} .value=${live(str(q.number))} @input=${(e: Event) => set(q, "number", (e.target as HTMLInputElement).value)}>
          배점 <input aria-label=${`${i + 1}번째 문항 배점`} style="width:64px" ?disabled=${lock()} .value=${live(str(q.points))} @input=${(e: Event) => set(q, "points", (e.target as HTMLInputElement).value)}>
          <label class="note"><input type="checkbox" .checked=${live(q.continued === true)} ?disabled=${lock()} @change=${(e: Event) => set(q, "continued", (e.target as HTMLInputElement).checked)}> 앞 쪽에서 이어짐</label></legend>
          ${arr(q.blocks).map((b, k) => block(b as J, `${str(q.number) || i + 1}번 문항 ${k + 1}번째`))}</fieldset>`)}
        ${!qs.length && !sh.length ? html`<p class="note">이 쪽에는 문항이 없습니다.</p>` : nothing}`}
      </div></div></div>
    <div class="df">${T.hist ? html`<button class="btn" @click=${() => { T.hist = null; dlg?.redraw(); }}>돌아가기</button>` : html`${T.ed && p.transcript_edit ? html`<button class="btn" ?disabled=${T.busy} @click=${() => void save(true)}>AI 원본으로</button>` : nothing}
      <button class="btn" ?disabled=${T.busy} @click=${() => void history()}>고친 기록</button>
      <span class="sp"></span>${T.ed ? html`<button class="btn pri" ?disabled=${T.busy || !T.dirty} @click=${() => void save(false)}>${T.busy ? "저장하는 중…" : "이 쪽 원문 저장"}</button>`
        : html`<span class="note" data-testid="tx-readonly">열람 권한이라 원문을 고칠 수 없습니다.</span>`}`}</div>`;
}

/** 고친 기록 자리(원문 자리와 바꿔 보임): 최근 판들 — 편집 권한이면 [이 판 불러오기](고칠 사본으로, 저장해야 반영) */
function histPanel(p: TPage, list: Edit[]): TemplateResult {
  const use = (x: Edit) => {
    T.work = structuredClone((x.reset ? p.transcript : x.transcript) ?? {}) as J; T.dirty = true; T.hist = null; dlg?.redraw();
    toast("그 판을 불러왔습니다. [이 쪽 원문 저장]을 눌러야 반영됩니다.", "ok");
  };
  return html`<p class="note"><b>${p.seq}쪽 원문 고친 기록</b> · 최근 판부터</p>${list.length ? html`<div class="tbox"><table class="t" aria-label="원문 고친 기록"><thead><tr><th>고친 때</th><th>고친 사람</th><th>내용</th>${T.ed ? html`<th>불러오기</th>` : nothing}</tr></thead>
    <tbody>${list.map((x) => html`<tr><td>${ymdhm(x.at)}</td><td>${x.by}</td><td class="note">${x.reset ? "AI 원본으로 되돌림" : `문항 ${arr(x.transcript?.questions).length}개`}</td>
      ${T.ed ? html`<td><button class="btn sm" ?disabled=${T.busy} @click=${() => use(x)}>이 판 불러오기</button></td>` : nothing}</tr>`)}</tbody></table></div>`
    : html`<p class="note">이 쪽은 아직 고친 적이 없습니다.</p>`}`;
}

async function move(i: number): Promise<void> {
  if (T.dirty && !(await ask("저장하지 않은 고침", "이 쪽에서 고친 것을 저장하지 않았습니다. 버리고 다른 쪽으로 갈까요?", "버리고 가기", "돌아가기"))) { dlg?.redraw(); return; }
  pick(i); dlg?.redraw();
}

let appRef: App | null = null;
async function save(reset: boolean, over?: string): Promise<void> { // over = 덮겠다고 답한 그 글의 고친 때(묻는 사이 또 고쳤으면 다시 묻는다)
  const p = cur(), id = T.run;
  if (!p || T.busy || !T.ed) return;
  if (reset && !(await ask("AI 원본으로", "이 쪽에서 사람이 고친 원문을 삭제하고 AI 가 읽은 원문으로 되돌릴까요?", "되돌리기", "돌아가기"))) return;
  T.busy = true; dlg?.redraw();
  try {
    const r = await api<{ conflict?: boolean; edited_by?: string; ea?: string }>("anaAiPageEdit", { run_id: id, page_key: p.page_key, transcript: reset ? null : T.work, base: over ?? p.ea ?? "" });
    if (r.conflict) {
      // 다른 분이 먼저 이 쪽을 고침: 그분의 원문을 불러와 보이고, 내 고침은 버린다(다시 고쳐 저장). 내 것이 필요하면 [고친 기록]에서 볼 수 없으므로 먼저 묻는다
      const keep = T.work;
      T.busy = false;
      const mine = await askConflict(`이 쪽 원문을 ${josa(r.edited_by || "다른 분", "이")} 먼저 고쳐 저장했습니다. 그분의 원문을 불러올까요? [내 것으로 바꾸기]를 누르면 그분의 고침 위에 내 고침을 저장합니다(그분의 고침은 [고친 기록]에 남음).`, { mine: "내 것으로 바꾸기", keep: "그분 원문 불러오기" });
      if (T.run !== id) { toast("다른 시험의 원문을 열어 고침을 저장하지 않았습니다. 그 시험의 원문을 다시 열어 고쳐 주세요.", "bad", { keep: true }); return; }
      if (!await load()) return;
      if (mine) { T.work = keep; T.dirty = true; await save(reset, r.ea); }
      return;
    }
    if (T.run === id) await load();
    toast(reset ? "AI 원문으로 되돌렸습니다." : "원문을 저장했습니다. 분석에 반영하려면 [분석 다시]를 눌러 주세요.", "ok");
    if (appRef) await tick(appRef);
  } catch (e) { toast(errMsg(e), "bad"); } finally { T.busy = false; dlg?.redraw(); }
}

/** false = 받는 사이 다른 분석의 원문을 열었음(늦게 온 쪽을 그 창에 넣으면 앞 시험의 글이 그 시험에 저장된다) */
async function load(): Promise<boolean> {
  const id = T.run, g = await api<{ pages: TPage[] }>("anaAiGet", { run_id: id, with_text: true });
  if (T.run !== id) return false;
  const key = cur()?.page_key;
  T.pages = g.pages.filter((x) => x.status === "read");
  const i = Math.max(0, T.pages.findIndex((x) => x.page_key === key));
  pick(i);
  return true;
}

/** [고친 기록]: 이 쪽의 최근 판들을 받아 원문 자리에 보인다(창을 겹치지 않음) */
async function history(): Promise<void> {
  const p = cur(), id = T.run;
  if (!p) return;
  try {
    const list = (await api<{ edits: Edit[] }>("anaAiPageEdits", { run_id: T.run, page_key: p.page_key })).edits;
    if (T.run !== id || cur()?.page_key !== p.page_key) return; // 받는 사이 다른 쪽으로 갔음
    T.hist = list; dlg?.redraw();
  } catch (e) { toast(errMsg(e), "bad"); }
}

/** [원문 보기·고치기] — 검수 화면에서. 보기 권한이면 읽기 전용 '시험지 원문 보기' */
export async function openTranscript(app: App): Promise<void> {
  appRef = app;
  T.ed = can(app, "analysis", "editor");
  const id = AIS.runId;
  // 받는 사이 다른 시험으로 옮겼으면 열지 않는다(창에 시험 이름이 없어 옮긴 시험의 원문인 줄 알고 고치게 된다)
  try { T.run = id; T.pages = []; T.at = 0; if (!await load() || AIS.runId !== id) return; } catch (e) { toast(errMsg(e), "bad"); return; }
  if (leftScreen("view")) return;
  dlg = openDialog(T.ed ? "시험지 원문 보기·고치기" : "시험지 원문 보기", body, { size: "l", leave: savingLeave(() => T.busy), dirty: () => T.ed && T.dirty, onClose: () => { dlg = null; } });
}
