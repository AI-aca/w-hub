// 시험지로 AI 분석(항목 150) — 시작 창: ① 시험 정보(학년도 포함, 처음 값 = 조건 줄)·파일 고르기(쪽 작은 그림·순서·90° 돌리기) → ② 확인("맞습니까?") → 중복 경고 → 올리기.
//   30초 안에 끝나는 일이라 창(뼈대 9절). 올린 뒤에는 창을 닫고 문항 입력 화면의 진행 카드(ai_view.ts)가 이어 보인다.
//   스캔 PDF 는 쪽 그림 없이 PDF 원본만 올린다(서버 '스캔 PDF 바로 분석': pages 없음 → ① 쪽 방향 건너뜀 → ② AI 가 PDF 를 직접 읽음, 한 개 18MB 까지).
//   PDF 와 JPG·PNG 는 한 번에 섞어 올리지 않는다(서버는 파일이 모두 PDF 일 때만 바로 분석).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError, isDupUpload, putFile } from "../../shared/core/api";
import { clientKey } from "../../shared/core/resend";
import { href, withQ } from "../../shared/core/route";
import { filePick } from "../../shared/ui/file_pick";
import { type DialogHandle, openDialog } from "../../shared/ui/dialog";
import { errMsg, openChoice, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, activeSubjects, schoolsOf, yearOptions } from "./state";
import { asFile, type Deg, kindOf, type PageImages, pageImages, readImage } from "./ai_image";
import { follow } from "./ai_state";
import { estimate } from "./ai_view";

interface Item { file: File; kind: "jpg" | "png"; bmp: ImageBitmap; deg: Deg; img: PageImages }
const SD = {
  step: "pick" as "pick" | "confirm", school: 0, year: 0, grade: 1, sem: 1, period: "중간", subject: "",
  items: [] as Item[], note: "", busy: false, msg: "",
  /** 스캔 PDF(쪽 그림 없이 원본만) — 있으면 items 는 비어 있다 */ pdfs: [] as File[],
  /** 올리기 요청 열쇠와 그 분석 — 중간에 실패해 다시 누르면 같은 열쇠로 같은 분석·새 올릴 주소를 받아 이어 올린다(고른 것을 바꾸면 새로) */
  ck: "", runId: 0,
};
let dlg: DialogHandle | null = null;
const MAX = 60, MAX_FILES = 20;
/** 스캔 PDF 바로 분석 한도(서버 lib/exam_ai_store.ts PDF_DIRECT_MAX 와 같은 값) */
export const PDF_MAX = 18 * 1024 * 1024;
const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`);
const redraw = (app: App) => { dlg?.redraw(); app.redraw(); };
const schoolName = () => schoolsOf().find((s) => s.id === SD.school)?.name ?? "";
const keyOf = () => ({ school_id: SD.school, school_year: SD.year, subject: SD.subject, grade: SD.grade, semester: SD.sem, period: SD.period });
const free = () => { for (const it of SD.items) { URL.revokeObjectURL(it.img.thumbUrl); it.bmp.close(); } SD.items = []; SD.pdfs = []; };
/** 고른 것이 바뀌면 새 분석(열쇠를 버림) */
const changed = () => { SD.ck = ""; SD.runId = 0; };

/** [시험지로 AI 분석] — 조건 줄 값으로 미리 채워 연다 */
export function openAiStart(app: App): void {
  if (dlg) return;
  free();
  Object.assign(SD, { step: "pick", school: A.school, year: A.year, grade: A.grade || 1, sem: A.sem || 1, period: A.period || "중간", subject: A.subject, note: "", busy: false, msg: "", ck: "", runId: 0 });
  dlg = openDialog("시험지로 AI 분석", () => body(app), {
    size: "l", leave: savingLeave(() => SD.busy),
    dirty: () => !SD.busy && (SD.items.length > 0 || SD.pdfs.length > 0),
    onClose: () => { dlg = null; free(); app.redraw(); },
  });
}

async function addFiles(app: App, files: File[]): Promise<void> {
  const pdfs = files.filter((f) => kindOf(f) === "pdf");
  if (pdfs.length) { addPdfs(app, pdfs, files.length - pdfs.length); return; }
  if (SD.pdfs.length) { SD.note = "PDF 와 JPG·PNG 그림은 함께 올릴 수 없습니다. 한 가지만 골라 주세요."; redraw(app); return; }
  const bad = files.filter((f) => kindOf(f) !== "jpg" && kindOf(f) !== "png");
  SD.note = bad.length ? `JPG·PNG 그림이나 PDF 만 올릴 수 있습니다(${bad.map((f) => f.name).join(", ")} 제외).` : "";
  SD.busy = true; changed(); redraw(app);
  try {
    for (const f of files.filter((x) => !bad.includes(x))) {
      if (SD.items.length >= MAX) { SD.note = `시험지 쪽은 ${MAX}장까지입니다.`; break; }
      const bmp = await readImage(f);
      SD.items.push({ file: f, kind: kindOf(f) as "jpg" | "png", bmp, deg: 0, img: await pageImages(bmp, 0) });
      redraw(app);
    }
  } catch (e) { SD.note = errMsg(e); } finally { SD.busy = false; redraw(app); }
}
/** 스캔 PDF 고르기: 그림과 섞지 않고, 한 개 18MB 까지 */
function addPdfs(app: App, pdfs: File[], others: number): void {
  const notes: string[] = [];
  if (others || SD.items.length) notes.push("PDF 와 JPG·PNG 그림은 함께 올릴 수 없습니다. 한 가지만 골라 주세요.");
  else {
    for (const f of pdfs) {
      if (f.size > PDF_MAX) { notes.push(`${f.name}: ${mb(f.size)} — PDF 는 한 개 18MB 까지 바로 분석할 수 있습니다. 쪽을 나누거나 용량을 줄여 주세요.`); continue; }
      if (SD.pdfs.length >= MAX_FILES) { notes.push(`파일은 ${MAX_FILES}개까지입니다.`); break; }
      SD.pdfs.push(f);
    }
    changed();
  }
  SD.note = notes.join(" "); redraw(app);
}
function dropPdf(app: App, i: number): void { SD.pdfs.splice(i, 1); changed(); redraw(app); }
async function turn(app: App, i: number): Promise<void> {
  const it = SD.items[i];
  SD.busy = true; changed(); redraw(app);
  try {
    const deg = ((it.deg + 90) % 360) as Deg, img = await pageImages(it.bmp, deg);
    URL.revokeObjectURL(it.img.thumbUrl); it.deg = deg; it.img = img;
  } catch (e) { SD.note = errMsg(e); } finally { SD.busy = false; redraw(app); }
}
function move(app: App, i: number, d: -1 | 1): void {
  const j = i + d;
  if (j < 0 || j >= SD.items.length) return;
  [SD.items[i], SD.items[j]] = [SD.items[j], SD.items[i]]; changed(); redraw(app);
}
function drop(app: App, i: number): void { const [it] = SD.items.splice(i, 1); URL.revokeObjectURL(it.img.thumbUrl); it.bmp.close(); changed(); redraw(app); }

const summary = () => `${SD.year}학년도 ${schoolName()} ${SD.grade}학년 ${SD.sem}학기 ${SD.period} ${SD.subject}`;

function body(app: App): TemplateResult {
  if (SD.step === "confirm") {
    const pdf = SD.pdfs.length > 0;
    return html`<div class="db"><p class="ai-sum">${summary()}, 시험지 ${pdf ? `PDF ${SD.pdfs.length}개` : `${SD.items.length}쪽`} — 맞습니까?</p>
      <p class="note">올린 뒤 AI 가 ${pdf ? "" : "쪽 방향 확인 → "}시험지 글자 읽기 → 문항 분석 → 총평 순서로 진행합니다(${pdf ? "PDF 쪽 수에 따라 몇 분" : `약 ${estimate(SD.items.length)}`}). 다른 화면으로 가도 계속됩니다.</p>
      ${SD.msg ? html`<p class="note" role="status">${SD.msg}</p>` : nothing}</div>
      <div class="df"><button class="btn" ?disabled=${SD.busy} @click=${() => { SD.step = "pick"; redraw(app); }}>고치기</button>
        <button class="btn pri" ?disabled=${SD.busy} @click=${() => void upload(app)}>맞습니다, 올리기</button></div>`;
  }
  const sel = (label: string, cur: string | number, opts: [string | number, string][], set: (v: string) => void) => html`<label>${label}<select class="sel" aria-label=${label}
    ?disabled=${SD.busy} @change=${(e: Event) => { set((e.target as HTMLSelectElement).value); changed(); redraw(app); }}>${opts.map(([v, l]) => html`<option value=${v} ?selected=${String(v) === String(cur)}>${l}</option>`)}</select></label>`;
  const schools = schoolsOf().filter((s) => s.active || s.id === SD.school);
  return html`<div class="db">
    <div class="an-filters">
      ${sel("학년도", SD.year, yearOptions().map((y) => [y, `${y}학년도`] as [number, string]), (v) => { SD.year = Number(v); })}
      ${sel("학교", SD.school, [[0, "학교를 고르세요"], ...schools.map((s) => [s.id, s.name] as [number, string])], (v) => { SD.school = Number(v); })}
      ${sel("학년", SD.grade, [1, 2, 3].map((g) => [g, `${g}학년`] as [number, string]), (v) => { SD.grade = Number(v); })}
      ${sel("학기", SD.sem, [[1, "1학기"], [2, "2학기"]], (v) => { SD.sem = Number(v); })}
      ${sel("시험", SD.period, [["중간", "중간"], ["기말", "기말"]], (v) => { SD.period = v; })}
      ${sel("과목", SD.subject, activeSubjects().map((s) => [s.name, s.name] as [string, string]), (v) => { SD.subject = v; })}
    </div>
    <div class="an-tools">${filePick({ label: "시험지 그림 고르기", name: "시험지 그림 파일", accept: ".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf", multiple: true,
      disabled: SD.busy, hint: "JPG·PNG 여러 장(쪽 순서대로) 또는 스캔 PDF(한 개 18MB 까지) · 휴대폰 사진은 방향을 맞춰 읽습니다", onFiles: (fs) => addFiles(app, fs) })}</div>
    ${SD.note ? html`<p class="note ai-warn" role="alert">${SD.note}</p>` : nothing}
    ${SD.items.length ? html`<ol class="ai-thumbs" aria-label="올릴 쪽">${SD.items.map((it, i) => html`<li>
      <img src=${it.img.thumbUrl} alt=${`${i + 1}쪽 작은 그림`}>
      <span class="note">${i + 1}쪽</span>
      <span class="ai-tbtn"><button class="btn sm" ?disabled=${SD.busy || i === 0} aria-label=${`${i + 1}쪽 앞으로`} title="앞으로" @click=${() => move(app, i, -1)}>↑</button>
        <button class="btn sm" ?disabled=${SD.busy || i === SD.items.length - 1} aria-label=${`${i + 1}쪽 뒤로`} title="뒤로" @click=${() => move(app, i, 1)}>↓</button>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${i + 1}쪽 오른쪽으로 돌리기`} title="오른쪽으로 90° 돌리기" @click=${() => void turn(app, i)}>↻</button>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${i + 1}쪽 빼기`} title="빼기" @click=${() => drop(app, i)}>✕</button></span></li>`)}</ol>`
    : SD.pdfs.length ? html`<ol class="ai-pdfs" aria-label="올릴 PDF">${SD.pdfs.map((f, i) => html`<li><span>${f.name}</span> <span class="note">${mb(f.size)}</span>
        <button class="btn sm" ?disabled=${SD.busy} aria-label=${`${f.name} 빼기`} title="빼기" @click=${() => dropPdf(app, i)}>✕</button></li>`)}</ol>`
    : html`<p class="note">아직 고른 쪽이 없습니다.</p>`}</div>
    <div class="df"><button class="btn pri" ?disabled=${SD.busy || !(SD.items.length || SD.pdfs.length) || !SD.school || !SD.subject}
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
interface CheckRes { paper: { n: number; at: string; by: string } | null; open_run: { id: number; created_by: string } | null; block: { msg: string } | null }
/** 같은 열쇠 확인 → 이어 갈지. 돌려줌: 'new' 새로 분석 · 'dup' 저장된 시험이 있어도 새로 · '' 그만 */
async function guard(app: App): Promise<"new" | "dup" | ""> {
  const c = await api<CheckRes>("anaAiCheck", keyOf());
  if (c.block) { toast(c.block.msg, "bad"); return ""; }
  // 지난번 누름이 올리는 중에 끊긴 자기 분석이면 같은 열쇠로 이어 올린다(다른 분의 분석으로 보지 않음)
  if (c.open_run && SD.ck && c.open_run.id === SD.runId) return "new";
  if (c.open_run) {
    const v = await choose("다른 분이 분석 중", `이 시험(${summary()})은 이미 AI 로 분석하고 있습니다. 그 분석을 열어 이어 가거나, 그 분석을 취소한 뒤 다시 해 주세요.`,
      [["", "닫기"], ["open", "그 분석 보기", true]]);
    if (v === "open") { closeAndGo(app); follow(app, c.open_run.id); }
    return "";
  }
  if (c.paper && c.paper.n > 0) {
    const v = await choose("이미 등록된 시험입니다", `이미 분석 자료가 있습니다(문항 ${c.paper.n}개, 마지막 저장 ${String(c.paper.at ?? "").slice(0, 10)}${c.paper.by ? `, ${c.paper.by}님` : ""}).
새로 분석해 확정하면 지금 내용은 직전 저장본으로 보관됩니다.`, [["", "취소"], ["open", "기존 것 열기"], ["dup", "그래도 새로 분석", true]]);
    if (v === "open") { closeAndGo(app); return ""; }
    return v === "dup" ? "dup" : "";
  }
  return "new";
}
/** 창을 닫고 조건 줄을 이 시험으로(문항 입력 화면이 그 시험을 연다) */
function closeAndGo(app: App): void {
  const s = schoolsOf().find((x) => x.id === SD.school);
  const q = { c: A.center, y: SD.year, s: SD.subject, l: s?.level ?? A.level, sc: SD.school, g: SD.grade, e: `${SD.sem}-${SD.period}` };
  const d = dlg; dlg = null; free(); d?.close();
  location.hash = withQ(href(app.ws, "naesin", "qinput"), q);
}

interface StartRes { run_id: number; again: boolean; status: string; files: { seq: number; url: string }[]; pages: { page_key: string; thumb_url: string; image_url: string }[] }
async function upload(app: App): Promise<void> {
  if (SD.busy) return;
  SD.busy = true; SD.msg = "같은 시험이 있는지 확인하는 중…"; redraw(app);
  try {
    const g = await guard(app);
    if (!g) return;
    SD.msg = "올리기 시작하는 중…"; redraw(app);
    SD.ck ||= clientKey();
    const r = await api<StartRes>("anaAiStart", { ...keyOf(), dup_ok: g === "dup", client_key: SD.ck,
      ...(SD.pdfs.length ? { files: SD.pdfs.map((f) => ({ kind: "pdf", size: f.size })) }
        : { files: SD.items.map((it) => ({ kind: it.kind, size: it.file.size })), pages: SD.items.map((it, i) => ({ file: i + 1, width: it.img.w, height: it.img.h })) }) });
    SD.runId = r.run_id;
    const total = r.files.length + r.pages.length * 2;
    let n = 0;
    const step = () => { n++; SD.msg = `올리는 중 ${n}/${total}`; redraw(app); };
    // 이어 올리기(again)면 지난번에 다 올라간 파일은 저장소가 '이미 있음'(409, 또는 400 + 본문 409·Duplicate — isDupUpload)으로 거절한다 — 올라간 것으로 보고 넘어간다(크기는 anaAiUploaded 가 확인)
    const put = async (url: string, f: File) => {
      try { await putFile(url, f); } catch (e) { if (!(r.again && isDupUpload(e))) throw e; }
      step();
    };
    for (const f of r.files) await put(f.url, SD.pdfs.length ? SD.pdfs[f.seq - 1] : SD.items[f.seq - 1].file);
    for (const [i, p] of r.pages.entries()) {
      await put(p.thumb_url, asFile(SD.items[i].img.thumb, `${p.page_key}_t.jpg`));
      await put(p.image_url, asFile(SD.items[i].img.main, `${p.page_key}.jpg`));
    }
    await api("anaAiUploaded", { run_id: r.run_id });
    SD.busy = false;
    closeAndGo(app);
    follow(app, r.run_id);
    toast("시험지를 올렸습니다. AI 분석이 진행됩니다.", "ok");
  } catch (e) {
    if (e instanceof ApiError && e.code === "run_cancelled") changed(); // 취소된 분석은 잇지 않음 — 다음 [올리기]는 새로 시작(검수 Rv267Fn2)
    SD.msg = SD.runId ? "올리기가 중간에 멈췄습니다. [맞습니다, 올리기]를 다시 누르면 이어서 올립니다." : "";
    toast(e instanceof ApiError && e.code === "duplicate" ? "이미 등록된 시험입니다. 다시 확인해 주세요." : errMsg(e), "bad");
  } finally { SD.busy = false; redraw(app); }
}
