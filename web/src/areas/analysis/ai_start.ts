// 시험지 사진·PDF 올려 분석(항목 150) — 시작 창: ① 시험 정보(학년도 포함, 처음 값 = 조건 줄)·할 일(분석까지 / 한글 변환만)·파일 고르기(쪽 작은 그림·순서·90° 돌리기) → ② 확인("맞습니까?") → 중복 경고 → 올리기.
//   30초 안에 끝나는 일이라 창(뼈대 9절). 올린 뒤에는 창을 닫고 문항 입력 화면의 진행 카드(ai_view.ts)가 이어 보인다.
//   스캔 PDF(총괄 결정 2): 브라우저가 쪽마다 pdf.js 로 그려 쪽 그림으로 만들어 사진과 같은 길로 올린다(① 쪽 방향 · 회전 보정 · ② 쪽마다 읽기 · 실패한 쪽만 다시).
//     PDF 원본도 함께 올려 보관한다(파일 한 개 30MB 까지). 쪽 번호(no)는 PDF 안의 실제 쪽 — 서버 쪽 열쇠 f<파일>p<쪽>. PDF 와 사진을 섞어 골라도 된다.
//     그리는 동안 n/N 쪽과 남은 시간을 보이고, 확인 단계에서 쪽 수에 따른 분석 예상 시간을 보인다. 해상도 까닭은 ai_image.ts PAGE_PX.
//   할 일(총괄 결정 1): 한글 변환만 = ① 방향 · ② 글자 읽기 · ⑤ 검수(원문) 뒤 한글 파일. 같은 원문으로 나중에 ③④(분석·총평)를 이어 할 수 있다.
//   AI 대상 과목이 아니면(총괄 결정 11) 분석까지는 까닭을 보이고 [다음]을 끈다 — 한글 변환만은 대상 과목과 상관없이 된다(검수 Rv286 2차 7).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, isDupUpload, putFile } from "../../shared/core/api";
import { kstDay } from "../../shared/core/kst";
import { gradeYear } from "../../shared/core/grade";
import { clientKey } from "../../shared/core/resend";
import { href, onlyHere, withQ } from "../../shared/core/route";
import { filePick } from "../../shared/ui/file_pick";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, openChoice, savingLeave, toast } from "../../shared/ui/ui";
import { leftScreen } from "../../shared/ui/leave_wait";
import type { App } from "../../shell/app";
import { A, activeSubjects, keyStr, layoutOf, schoolsOf, yearOptions } from "./state";
import { unitGap } from "./ai_checks";
import { asFile, type Deg, kindOf, type PageImages, pageImages, readImage } from "./ai_image";
import { AIS, follow, subjectOff } from "./ai_state";
import { estimate } from "./ai_view";

/** 쪽 하나: file = 원본 파일 순번(SD.files) · no = PDF 안 쪽 번호 · src = 사진 비트맵 또는 PDF 를 그린 돌리기 전 쪽 그림(JPEG — 비트맵을 들고 있지 않아 메모리가 적음) */
interface Item { file: number; no: number | null; src: ImageBitmap | Blob; deg: Deg; img: PageImages }
interface Src { file: File; kind: "jpg" | "png" | "pdf" }
type Mode = "full" | "hwpx";
/** 창 하나의 값. 창을 열 때마다 새로 만든다 — 올리거나 쪽을 만드는 동안 창을 닫고 다시 열어도, 앞 일은 제 것(s)만 읽고 쓴다(전에는 다시 고른 시험의 쪽이 앞 시험의 분석에 올라갔다) */
const fresh = () => ({
  step: "pick" as "pick" | "confirm", school: 0, year: 0, grade: 1, sem: 1, period: "중간", subject: "", mode: "full" as Mode,
  files: [] as Src[], items: [] as Item[], note: "", busy: false, msg: "",
  /** PDF 쪽 그림 만들기 진행(n/N · 남은 시간) */ render: "",
  /** 올리기 요청 열쇠와 그 분석 — 중간에 실패해 다시 누르면 같은 열쇠로 같은 분석·새 올릴 주소를 받아 이어 올린다(고른 것을 바꾸면 새로) */
  ck: "", runId: 0,
});
type Sd = ReturnType<typeof fresh>;
let SD: Sd = fresh();
let dlg: DialogHandle | null = null;
const MAX = 60, MAX_FILES = 20;
/** 파일 한 개 한도(서버 저장소 EXAM_BUCKET.maxBytes 와 같은 값) */
export const FILE_MAX = 30 * 1024 * 1024;
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`);
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : `${Math.max(1, Math.round(s))}초`);
const redraw = (app: App) => { dlg?.redraw(); app.redraw(); };
const schoolName = (s: Sd) => schoolsOf().find((x) => x.id === s.school)?.name ?? "";
const keyOf = (s: Sd) => ({ school_id: s.school, school_year: s.year, subject: s.subject, grade: s.grade, semester: s.sem, period: s.period });
/** 그 일을 시작한 창이 아직 열려 있는가 */
const mine = (s: Sd): boolean => SD === s && !!dlg;
const close1 = (it: Item) => { URL.revokeObjectURL(it.img.thumbUrl); if (!(it.src instanceof Blob)) it.src.close(); };
const free = (s = SD) => { for (const it of s.items) close1(it); s.items = []; s.files = []; };
/** 고른 것이 바뀌면 새 분석(열쇠를 버림) */
const changed = (s = SD) => { s.ck = ""; s.runId = 0; };
/** 이 과목 형식·할 일로 시작할 수 없는 까닭(분석까지: AI 대상 과목 · AI 키·지시문 / 한글 변환만: AI 키·지시문 — 대상 과목 제한 없음, 검수 Rv286 2차 7) */
const modeBlock = (m: Mode) => (m === "full" ? subjectOff(SD.subject) : null) ?? (AIS.ready ? (m === "hwpx" ? AIS.ready.hwpx : AIS.ready[layoutOf(SD.subject) === "english" ? "english" : "basic"]) : null);

/** [시험지 사진·PDF 올려 분석] — 조건 줄 값으로 미리 채워 연다. 학년도만은 올해가 기본(조건 줄이 지난 해를 보고 있어도 — 새 해 시험지를 지난 해로 넣지 않게, 12-23). 학교 학년도는 3월에 넘어가므로 1 · 2월에는 앞 해 */
export function openAiStart(app: App): void {
  if (dlg) return;
  free();
  SD = Object.assign(fresh(), { step: "pick", school: A.school, year: Math.max(gradeYear(), A.year), grade: A.grade || 1, sem: A.sem || 1, period: A.period || "중간", subject: A.subject, note: "", busy: false, msg: "", render: "", ck: "", runId: 0 });
  SD.mode = modeBlock("full") && !modeBlock("hwpx") ? "hwpx" : "full";
  dlg = openDialog("시험지 사진·PDF 올려 분석", () => body(app), {
    size: "l", leave: savingLeave(() => SD.busy),
    dirty: () => !SD.busy && SD.items.length > 0,
    onClose: () => { dlg = null; free(); app.redraw(); },
  });
}

async function addFiles(app: App, files: File[]): Promise<void> {
  const notes: string[] = [], s = SD;
  s.busy = true; changed(s); redraw(app);
  try {
    for (const f of files) {
      const kind = kindOf(f);
      if (!kind) { notes.push(`${f.name}: JPG·PNG 그림이나 PDF 만 올릴 수 있습니다.`); continue; }
      if (f.size > FILE_MAX) { notes.push(`${f.name}: ${mb(f.size)} — 파일 한 개는 30MB 까지입니다. 쪽을 나누거나 용량을 줄여 주세요.`); continue; }
      if (s.items.length >= MAX) { notes.push(`시험지 쪽은 ${MAX}장까지입니다.`); break; }
      if (s.files.length >= MAX_FILES) { notes.push(`파일은 ${MAX_FILES}개까지입니다.`); break; }
      const fi = s.files.push({ file: f, kind }) - 1;
      if (kind === "pdf") await addPdf(app, f, fi, notes, s);
      else { const bmp = await readImage(f); s.items.push({ file: fi, no: null, src: bmp, deg: 0, img: await pageImages(bmp, 0) }); }
      redraw(app);
    }
  } catch (e) { notes.push(errMsg(e)); } finally { s.busy = false; s.render = ""; if (mine(s)) prune(s); else free(s); s.note = notes.join(" "); redraw(app); }
}
/** PDF 를 쪽마다 그려 쪽 그림으로(pdf.js 는 이때 처음 불러온다 — 첫 화면 묶음에 넣지 않음) */
async function addPdf(app: App, f: File, fi: number, notes: string[], s: Sd): Promise<void> {
  const { renderPdf } = await import("./ai_pdfpage");
  const t0 = performance.now();
  let total = 0, done = 0;
  const bad: number[] = [];
  await renderPdf(await f.arrayBuffer(), (n) => { total = n; }, (no, img) => {
    if (!mine(s)) { URL.revokeObjectURL(img.thumbUrl); return false; } // 창을 닫음: 남은 쪽은 만들지 않는다
    if (s.items.length >= MAX) { URL.revokeObjectURL(img.thumbUrl); notes.push(`시험지 쪽은 ${MAX}장까지입니다(${f.name} ${no}쪽부터 뺌).`); return false; }
    s.items.push({ file: fi, no, src: img.main, deg: 0, img });
    done++;
    const left = ((performance.now() - t0) / done) * (total - done) / 1000;
    s.render = `${f.name}: 쪽 그림 만드는 중 ${done}/${total}${done < total ? ` · 남은 시간 약 ${secs(left)}` : ""}`;
    redraw(app);
    return true;
  }, (no) => { bad.push(no); done++; });
  // 그리지 못한 쪽은 빼고 쪽 번호를 알린다(남은 쪽은 실제 쪽 번호 그대로 — 빠진 번호가 보임). 서버는 PDF 전체 쪽 수를 모르므로 여기서 알린다(검수 Rv286 2차 4)
  if (bad.length) notes.push(`${f.name}: ${bad.join(", ")}쪽을 그림으로 바꾸지 못해 뺐습니다(전체 ${total}쪽). 그 쪽 문항이 빠지니 PDF 를 다시 저장하거나 그 쪽을 사진으로 더해 주세요.`);
}
/** 쪽이 하나도 남지 않은 파일은 뺀다(쪽의 파일 순번을 당김) */
function prune(s = SD): void {
  const used = s.files.map((_, i) => s.items.some((it) => it.file === i));
  const at = used.map((_, i) => used.slice(0, i).filter(Boolean).length);
  s.files = s.files.filter((_, i) => used[i]);
  for (const it of s.items) it.file = at[it.file];
}
async function turn(app: App, i: number): Promise<void> {
  const s = SD, it = s.items[i];
  s.busy = true; changed(s); redraw(app);
  try {
    const deg = ((it.deg + 90) % 360) as Deg, bmp = it.src instanceof Blob ? await createImageBitmap(it.src) : it.src;
    try { const img = await pageImages(bmp, deg); URL.revokeObjectURL(it.img.thumbUrl); it.deg = deg; it.img = img; } finally { if (it.src instanceof Blob) bmp.close(); }
  } catch (e) { s.note = errMsg(e); } finally { s.busy = false; redraw(app); }
}
function move(app: App, i: number, d: -1 | 1): void {
  const j = i + d;
  if (j < 0 || j >= SD.items.length) return;
  [SD.items[i], SD.items[j]] = [SD.items[j], SD.items[i]]; changed(); redraw(app);
}
function drop(app: App, i: number): void { const [it] = SD.items.splice(i, 1); close1(it); prune(); changed(); redraw(app); }
/** 서버에 보낼 쪽: 한 파일 안에서 쪽 번호가 늘어나는 차례면 실제 쪽 번호(no), 선생님이 차례를 바꿨으면 그 파일은 번호 없이(서버가 차례대로 매김) */
function pagesBody(s: Sd): { file: number; width: number; height: number; no?: number }[] {
  const ok = s.files.map((_, fi) => {
    const ns = s.items.filter((it) => it.file === fi).map((it) => it.no);
    return ns.every((n, k) => n !== null && (k === 0 || n > (ns[k - 1] as number)));
  });
  return s.items.map((it) => ({ file: it.file + 1, width: it.img.w, height: it.img.h, ...(ok[it.file] && it.no !== null ? { no: it.no } : {}) }));
}
const label = (it: Item, i: number) => (it.no !== null ? `${i + 1}쪽(PDF ${it.no}쪽)` : `${i + 1}쪽`);

const summary = (s: Sd) => `${s.year}학년도 ${schoolName(s)} ${s.grade}학년 ${s.sem}학기 ${s.period} ${s.subject}`;

/** 원본 파일 하나를 빼기(그 파일의 쪽 모두) */
function dropFile(app: App, fi: number): void {
  for (const it of SD.items.filter((x) => x.file === fi)) close1(it);
  SD.items = SD.items.filter((x) => x.file !== fi); prune(); changed(); redraw(app);
}

function body(app: App): TemplateResult {
  const hx = SD.mode === "hwpx";
  if (SD.step === "confirm") {
    const n = SD.items.length, pdfN = SD.files.filter((x) => x.kind === "pdf").length;
    return html`<div class="db"><p class="ai-sum">${summary(SD)}, 시험지 ${n}쪽${pdfN ? ` (PDF ${pdfN}개 포함)` : ""} — 맞습니까?</p>
      <p class="note">${hx ? html`한글 변환만: 올린 뒤 AI 가 쪽 방향 확인 → 시험지 글자 읽기까지 하고 멈춥니다. 원문을 확인한 뒤 한글 파일로 받습니다(저장된 시험은 바꾸지 않음). 나중에 같은 원문으로 분석·총평을 이어 할 수 있습니다(약 ${estimate(n)} 안쪽).`
        : html`올린 뒤 AI 가 쪽 방향 확인 → 시험지 글자 읽기 → 문항 분석까지 하고, 검수해 확정하면 확정한 문항으로 총평을 씁니다(${n}쪽 — 약 ${estimate(n)}).`} 다른 화면으로 가도 계속됩니다.</p>
      ${SD.msg ? html`<p class="note" role="status">${SD.msg}</p>` : nothing}</div>
      <div class="df"><button class="btn" ?disabled=${SD.busy} @click=${() => { SD.step = "pick"; redraw(app); }}>고치기</button>
        <button class="btn pri" ?disabled=${SD.busy} @click=${() => void upload(app)}>맞습니다, 올리기</button></div>`;
  }
  const sel = (label: string, cur: string | number, opts: [string | number, string][], set: (v: string) => void) => html`<label>${label}<select class="sel" aria-label=${label}
    ?disabled=${SD.busy} @change=${(e: Event) => { set((e.target as HTMLSelectElement).value); changed(); redraw(app); }}>${opts.map(([v, l]) => html`<option value=${v} .selected=${live(String(v) === String(cur))}>${l}</option>`)}</select></label>`;
  const schools = schoolsOf().filter((s) => s.active || s.id === SD.school);
  const blk = modeBlock(SD.mode);
  // 분석까지(기본 형식 — 단원 칸 있음)인데 이 시험 학년·개정 단원 목록이 비면 시작 전에 알림(결함 4 — 막지는 않음. 알림 줄 role=alert 는 하나만 두려고 status)
  const lv = schoolsOf().find((s) => s.id === SD.school)?.level ?? "";
  const noUnit = SD.mode === "full" && !blk && layoutOf(SD.subject) !== "english" ? unitGap(SD.subject, lv, SD.grade, SD.year) : "";
  const radio = (m: Mode, l: string, hint: string) => { const b = modeBlock(m); return html`<label class="chk" title=${b?.msg ?? hint}><input type="radio" name="ai-mode" .checked=${live(SD.mode === m)} ?disabled=${SD.busy || !!b}
    @change=${() => { SD.mode = m; changed(); redraw(app); }}> ${l}</label>`; };
  return html`<div class="db">
    <div class="an-filters">
      ${sel("학년도", SD.year, yearOptions().map((y) => [y, `${y}학년도`] as [number, string]), (v) => { SD.year = Number(v); })}
      ${sel("학교", SD.school, [[0, "학교를 고르세요"], ...schools.map((s) => [s.id, s.name] as [number, string])], (v) => { SD.school = Number(v); })}
      ${sel("학년", SD.grade, [1, 2, 3].map((g) => [g, `${g}학년`] as [number, string]), (v) => { SD.grade = Number(v); })}
      ${sel("학기", SD.sem, [[1, "1학기"], [2, "2학기"]], (v) => { SD.sem = Number(v); })}
      ${sel("시험", SD.period, [["중간", "중간"], ["기말", "기말"]], (v) => { SD.period = v; })}
      ${sel("과목", SD.subject, activeSubjects().map((s) => [s.name, s.name] as [string, string]), (v) => { SD.subject = v; })}
    </div>
    <div class="an-filters" role="radiogroup" aria-label="할 일">${radio("full", "분석까지(문항 분석·총평)", "시험지 글자를 읽고 문항 분석까지 합니다. 총평은 확정한 문항으로 씁니다")}
      ${radio("hwpx", "한글 변환만(글자 읽기까지)", "시험지 글자만 읽어 한글 파일로 받습니다. 분석·총평은 나중에 이어 할 수 있습니다")}</div>
    ${blk ? html`<p class="note ai-warn" role="alert" data-testid="ai-start-block">${blk.msg}</p>` : nothing}
    ${noUnit ? html`<p class="note ai-warn" role="status" data-testid="ai-unit-empty">${noUnit}</p>` : nothing}
    <div class="an-tools">${filePick({ label: "시험지 그림 고르기", name: "시험지 그림 파일", accept: ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf", multiple: true,
      disabled: SD.busy, hint: "JPG·PNG 여러 장(쪽 순서대로)이나 PDF(한 개 30MB 까지 — 쪽마다 그림으로 바꿔 올림) · 휴대폰 사진은 방향을 맞춰 읽습니다", onFiles: (fs) => addFiles(app, fs) })}</div>
    ${SD.render ? html`<p class="note" role="status" data-testid="ai-render">${SD.render}</p>` : nothing}
    ${SD.note ? html`<p class="note ai-warn" role="alert">${SD.note}</p>` : nothing}
    ${SD.items.length ? html`<ol class="ai-thumbs" aria-label="올릴 쪽">${SD.items.map((it, i) => html`<li>
      <img src=${it.img.thumbUrl} alt=${`${i + 1}쪽 작은 그림`}>
      <span class="note">${label(it, i)}</span>
      <span class="ai-tbtn"><button class="btn sm" ?disabled=${SD.busy || i === 0} aria-label=${`${i + 1}쪽 위로`} @click=${() => move(app, i, -1)}>위로</button>
        <button class="btn sm" ?disabled=${SD.busy || i === SD.items.length - 1} aria-label=${`${i + 1}쪽 아래로`} @click=${() => move(app, i, 1)}>아래로</button>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${i + 1}쪽 오른쪽으로 돌리기`} title="오른쪽으로 90° 돌리기" @click=${() => void turn(app, i)}>↻</button>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${i + 1}쪽 빼기`} @click=${() => drop(app, i)}>빼기</button></span></li>`)}</ol>
      ${SD.files.some((x) => x.kind === "pdf") ? html`<ol class="ai-pdfs" aria-label="올릴 원본 파일">${SD.files.map((x, fi) => x.kind !== "pdf" ? nothing : html`<li><span>${x.file.name}</span>
        <span class="note">${mb(x.file.size)} · ${SD.items.filter((it) => it.file === fi).length}쪽 · 원본도 보관</span>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${x.file.name} 빼기`} title="이 파일의 쪽 모두 빼기" @click=${() => dropFile(app, fi)}>빼기</button></li>`)}</ol>` : nothing}`
    : html`<p class="note">아직 고른 쪽이 없습니다.</p>`}</div>
    <div class="df"><button class="btn pri" ?disabled=${SD.busy || !SD.items.length || !SD.school || !SD.subject || !!blk}
      @click=${() => { SD.step = "confirm"; SD.msg = ""; redraw(app); }}>다음</button></div>`;
}

/** 세 갈래 확인 창(중복 경고) */
function choose(title: string, msg: string, btns: [string, string, boolean?][]): Promise<string> {
  return new Promise((ok) => {
    let done = false;
    openChoice(title, (close) => html`<div class="db" style="white-space:pre-line">${msg}</div>
      <div class="df">${btns.map(([v, l, pri]) => html`<button class=${pri ? "btn pri" : "btn"} @click=${() => { done = true; close(); ok(v); }}>${l}</button>`)}</div>`,
    { leave: null, onClose: () => { if (!done) ok(""); } });
  });
}
/** 저장 시각(서버 UTC 시각 글) → 한국 날짜. 앞 10자를 자르면 한국 0~9시에 저장한 것이 전날로 보였다 */
const savedDay = (at: string | null | undefined): string => { const d = new Date(at ?? ""); return Number.isNaN(d.getTime()) ? "" : kstDay(d); };
interface CheckRes { paper: { n: number; at: string; by: string } | null; open_run: { id: number; created_by: string } | null; block: { msg: string } | null }
/** 같은 열쇠 확인 → 이어 갈지. 돌려줌: 'new' 새로 분석 · 'dup' 저장된 시험이 있어도 새로 · '' 그만 */
async function guard(app: App, s: Sd): Promise<"new" | "dup" | ""> {
  const c = await api<CheckRes>("anaAiCheck", { ...keyOf(s), mode: s.mode });
  if (c.block) { toast(c.block.msg, "bad"); return ""; }
  // 지난번 누름이 올리는 중에 끊긴 자기 분석이면 같은 열쇠로 이어 올린다(다른 분의 분석으로 보지 않음)
  if (c.open_run && s.ck && c.open_run.id === s.runId) return "new";
  // 물을 것이 있는데 누른 화면을 떠났으면 묻지 않고 그만둔다(물을 것이 없으면 옮겨도 끝까지 올린다). "옮겨도 저장은 끝까지 됩니다"라고 알린 창이라 [닫기]까지 남는 알림으로
  const asks = c.open_run ? "이미 분석 중인 시험입니다" : c.paper && c.paper.n > 0 && s.mode === "full" ? "이미 분석 자료가 있는 시험입니다" : "";
  if (asks && leftScreen("view")) { toast(`[${summary(s)}] 화면을 옮기셔서 시험지를 올리지 않았습니다(${asks}). 그 시험으로 돌아가 다시 올려 주세요.`, "bad", { away: true, keep: true }); return ""; }
  if (c.open_run) {
    const v = await choose("이미 분석 중인 시험입니다", `이 시험(${summary(s)})은 이미 AI 로 분석하고 있습니다. 그 분석을 열어 이어 가거나, 그 분석을 취소한 뒤 다시 해 주세요.`,
      [["", "닫기"], ["open", "그 분석 보기", true]]);
    if (v === "open") { closeAndGo(app, s); follow(app, c.open_run.id); }
    return "";
  }
  if (c.paper && c.paper.n > 0 && s.mode === "full") {
    const v = await choose("이미 등록된 시험입니다", `이미 분석 자료가 있습니다(문항 ${c.paper.n}개, 마지막 저장 ${savedDay(c.paper.at)}${c.paper.by ? `, ${c.paper.by}님` : ""}).
새로 분석해 확정하면 지금 내용은 이전 버전으로 보관됩니다.`, [["", "취소"], ["open", "기존 것 열기"], ["dup", "그래도 새로 분석", true]]);
    if (v === "open") { closeAndGo(app, s); return ""; }
    return v === "dup" ? "dup" : "";
  }
  return "new";
}
/** 창을 닫고 조건 줄을 이 시험으로(문항 입력 화면이 그 시험을 연다). 그사이 창을 다시 열었으면 새 창은 그대로 둔다 */
function closeAndGo(app: App, s: Sd, here?: ReturnType<typeof onlyHere>): boolean {
  const q = { c: A.center, y: s.year, s: s.subject, l: schoolsOf().find((x) => x.id === s.school)?.level ?? A.level, sc: s.school, g: s.grade, e: `${s.sem}-${s.period}` };
  if (SD === s) { const d = dlg; dlg = null; free(s); d?.close(); } else if (dlg) return false;
  const move = () => { location.hash = withQ(href(app.ws, "naesin", "qinput"), q); };
  if (here) return here(move); // 올리는 사이 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
  move();
  return true;
}

interface StartRes { run_id: number; again: boolean; status: string; files: { seq: number; url: string }[]; pages: { page_key: string; thumb_url: string; image_url: string }[] }
async function upload(app: App): Promise<void> {
  const s = SD, { files, items } = s; // 창을 닫으면 s 의 목록은 비워지므로, 올릴 것은 누른 때의 것을 쥐고 있는다
  if (s.busy) return;
  const here = onlyHere(), at = keyStr(), body = { ...keyOf(s), mode: s.mode, files: files.map((x) => ({ kind: x.kind, size: x.file.size })), pages: pagesBody(s) };
  s.busy = true; s.msg = "같은 시험이 있는지 확인하는 중…"; redraw(app);
  try {
    const g = await guard(app, s);
    if (!g) return;
    s.msg = "올리기 시작하는 중…"; redraw(app);
    s.ck ||= clientKey();
    const r = await api<StartRes>("anaAiStart", { ...body, dup_ok: g === "dup", client_key: s.ck });
    s.runId = r.run_id;
    const total = r.files.length + r.pages.length * 2;
    let n = 0;
    const step = () => { n++; s.msg = `올리는 중 ${n}/${total}`; redraw(app); };
    // 이어 올리기(again)면 지난번에 다 올라간 파일은 저장소가 '이미 있음'(409, 또는 400 + 본문 409·Duplicate — isDupUpload)으로 거절한다 — 올라간 것으로 보고 넘어간다(크기는 anaAiUploaded 가 확인)
    const put = async (url: string, f: File) => {
      try { await putFile(url, f); } catch (e) { if (!(r.again && isDupUpload(e))) throw e; }
      step();
    };
    for (const f of r.files) await put(f.url, files[f.seq - 1].file);
    for (const [i, p] of r.pages.entries()) {
      await put(p.thumb_url, asFile(items[i].img.thumb, `${p.page_key}_t.jpg`));
      await put(p.image_url, asFile(items[i].img.main, `${p.page_key}.jpg`));
    }
    await api("anaAiUploaded", { run_id: r.run_id });
    s.busy = false;
    if ((mine(s) || keyStr() === at) && closeAndGo(app, s, here)) follow(app, r.run_id);
    else if (!AIS.runId) AIS.key = ""; // 그 시험을 열면 진행 중 분석을 다시 찾아 보인다
    toast(SD === s ? "시험지를 올렸습니다. AI 분석이 진행됩니다." : `[${summary(s)}] 시험지를 올렸습니다. AI 분석이 진행됩니다.`, "ok");
  } catch (e) {
    if (e instanceof ApiError && e.code === "run_cancelled") changed(s); // 취소된 분석은 잇지 않음 — 다음 [올리기]는 새로 시작(검수 Rv267Fn2)
    s.msg = s.runId ? "올리기가 중간에 멈췄습니다. [맞습니다, 올리기]를 다시 누르면 이어서 올립니다." : "";
    toast(e instanceof ApiError && e.code === "duplicate" ? saidAs("이미 등록된 시험입니다. 다시 확인해 주세요.", { why: errMsg(e) }) : mine(s) ? errMsg(e) : `[${summary(s)}] 시험지를 끝까지 올리지 못했습니다(${errMsg(e)}). 그 시험을 열어 다시 올려 주세요.`, "bad", { keep: !mine(s) });
  } finally { s.busy = false; redraw(app); }
}
