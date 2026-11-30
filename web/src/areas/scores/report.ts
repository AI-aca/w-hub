// 성적 › 모의고사 › 성적표(원본 성적표 출력 탭 L1678~L1784): 학생 1명 = A4 2쪽. 이름 검색(전체 센터) · 센터 · 학년 · 학생 · ◀ ▶ · 평균 칩 · 인쇄 · PDF · 일괄 PDF(ZIP).
// 숫자·글자는 report_view.ts(원본과 같은 구조), 계산은 계산 파일. 보존용 기록·과거 자료용 센터 줄은 '과거 자료용 센터 보기'를 켤 때만 목록에 나온다(57번 5절).
// 평균을 직접 고르면 고른 평균이 모든 학생·일괄 PDF 에 똑같이 들어간다(C-15). 화면을 새로 열면 기본값으로 돌아간다(원본과 같음).
// PDF·ZIP 은 브라우저에서 만든다(외부 도구 없이 shared/core/pdf.ts·xlsx.ts 의 zip). PDF 글꼴은 컴퓨터 글꼴(그림 안에서 웹 글꼴을 받지 않음).
import { html, nothing, render, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { avgList, type Calc, GRADES, type MockExam } from "../../shared/core/mock_calc";
import { download, jpegOf, pageImage, pdfOfJpegs, safeName } from "../../shared/core/pdf";
import { zip } from "../../shared/core/xlsx";
import { ask, errMsg, openDialog, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { calcOf, labelOf, M, type Sheet, toCalc, visible } from "./state";
import { avgBar, avgMsg, fitPages, reportPages, type Who } from "./report_view";
import "./report.css";
import CSS from "./report.css?inline";

const R = { examId: 0, stu: 0, center: "", grade: "", mode: "default" as "default" | "pick", sel: [] as string[], q: "", busy: false };
const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));

export interface Pick { i: number; label: string; center: string }
/** 고른 센터·학년의 학생(가나다순). 보존용 기록은 '과거 자료용 센터 보기'일 때만 */
function people(s: Sheet, k: Calc, center: string, grade: string): Pick[] {
  return s.takers.map((t, i) => ({ t, i })).filter(({ t, i }) => visible(t) && (!center || t.center === center)
    && (!grade || (grade === "none" ? !k.rows[i].grade : k.rows[i].grade === grade)))
    .map(({ t, i }) => ({ i, label: `${labelOf(t)} (${t.center})`, center: t.center })).sort((a, b) => a.label.localeCompare(b.label, "ko"));
}
const whoOf = (s: Sheet, i: number): Who => ({ year: s.exam.school_year, round: s.exam.round, title: s.exam.title, name: labelOf(s.takers[i]), center: s.takers[i].center });
const pdfName = (s: Sheet, i: number) => safeName(`${s.exam.title} [${s.exam.round}차] 결과표 [${s.takers[i].center}] ${labelOf(s.takers[i])}.pdf`);

/** 학생 한 명 성적표 → PDF 내용. 화면 밖 자리에 그려 A4 크기(794×1123)로 쪽마다 그림을 찍는다 */
async function pdfOf(ex: MockExam, k: Calc, s: Sheet, i: number): Promise<Uint8Array> {
  const stage = document.createElement("div");
  stage.className = "mrp-stage";
  document.body.appendChild(stage);
  try {
    render(reportPages(ex, k, i, avgList(ex, k, i, R.mode, R.sel), whoOf(s, i)), stage);
    await frame();
    fitPages(stage);
    const jpgs: Uint8Array[] = [];
    for (const el of stage.querySelectorAll<HTMLElement>(".mrp")) jpgs.push(await jpegOf(await pageImage(el, CSS, 794, 1123)));
    return pdfOfJpegs(jpgs);
  } finally { stage.remove(); }
}

function print(app: App): void {
  const done = () => { document.body.classList.remove("pr-mock"); removeEventListener("afterprint", done); app.redraw(); };
  addEventListener("afterprint", done);
  document.body.classList.add("pr-mock");
  window.print();
}

async function zipAll(app: App, s: Sheet, ex: MockExam, k: Calc, list: Pick[]): Promise<void> {
  if (!list.length || R.busy) return;
  const g = R.grade ? ` · ${R.grade === "none" ? "학년 미입력" : R.grade}` : "";
  const avgTxt = R.mode === "default" ? "평균: 기본값(학생마다 자기 학년 평균 + 윗학년 평균, 학년이 없으면 전체 평균)" : "평균(직접 선택): " + avgMsg(avgList(ex, k, list[0].i, R.mode, R.sel));
  if (!(await ask("일괄 PDF (ZIP)", `${R.center || "전체 센터"}${g} 학생 ${list.length}명의 성적표 PDF를 만들어 ZIP 파일로 내려받습니다. ${avgTxt}. 만드는 동안 화면을 닫지 마세요.`, "만들기"))) return;
  R.busy = true;
  let n = 0;
  const dlg = openDialog("성적표 만드는 중", () => html`<div class="db"><p>성적표 만드는 중… (${n}/${list.length})</p><progress max=${list.length} .value=${n} style="width:100%"></progress></div>`);
  try {
    const files: { name: string; data: Uint8Array }[] = [];
    for (const p of list) {
      let fn = pdfName(s, p.i);
      for (let d = 2; files.some((f) => f.name === fn); d++) fn = pdfName(s, p.i).replace(/\.pdf$/, ` (${d}).pdf`); // 같은 파일 이름이면 덮어쓰지 않음
      files.push({ name: fn, data: await pdfOf(ex, k, s, p.i) });
      n++; dlg.redraw();
    }
    download(zip(files), safeName(`${s.exam.school_year}학년도 ${s.exam.round}차 성적표_${R.center || "전체"}${R.grade ? `_${R.grade === "none" ? "학년미입력" : R.grade}` : ""}_${list.length}명.zip`), "application/zip");
    toast(`${list.length}명 성적표를 내려받았습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { R.busy = false; dlg.close(); app.redraw(); }
}

export function reportMain(app: App, s: Sheet): TemplateResult {
  if (R.examId !== s.exam.id) Object.assign(R, { examId: s.exam.id, stu: 0, mode: "default", sel: [] }); // 다른 시험을 열면 평균은 기본값으로(원본도 화면을 새로 열면 기본값)
  const k = calcOf(s), ex = toCalc(s);
  if (!k.N) return html`<div class="content"><div class="card"><div class="empty">입력된 학생이 없습니다.</div></div></div>`;
  const grs = GRADES.filter((g) => k.rows.some((r) => r.grade === g));
  if (R.grade && R.grade !== "none" && !grs.includes(R.grade)) R.grade = "";
  const centers = [...new Set(s.takers.filter(visible).map((t) => t.center).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  if (R.center && !centers.includes(R.center)) R.center = "";
  const list = people(s, k, R.center, R.grade), all = people(s, k, "", "");
  let cur = list.find((p) => s.takers[p.i].id === R.stu);
  if (!cur) { cur = list[0]; R.stu = cur ? s.takers[cur.i].id : 0; }
  const goTo = (p: Pick | undefined) => { if (p) { R.stu = s.takers[p.i].id; app.redraw(); } };
  const step = (d: number) => { const j = list.findIndex((p) => p === cur) + d; if (list[j]) goTo(list[j]); else toast(`${R.center ? `${R.center} 센터의 ` : ""}${d < 0 ? "첫 번째" : "마지막"} 학생입니다.`); };
  const search = (e: Event) => {
    const q = (e.target as HTMLInputElement).value.trim(); if (!q) return;
    const hit = all.filter((o) => o.label === q || o.label.split(" (")[0] === q);
    if (hit.length === 1) { if (R.center && R.center !== hit[0].center) R.center = hit[0].center; if (R.grade && k.rows[hit[0].i].grade !== R.grade) R.grade = ""; goTo(hit[0]); (e.target as HTMLInputElement).value = ""; }
    else if (hit.length > 1) toast(`${q} 학생이 ${hit.length}명입니다. 목록에서 센터까지 골라 주세요.`);
    else toast("해당 이름의 학생이 없습니다.");
  };
  const pastOn = s.takers.some((t) => t.keep || t.center_kind === "past");
  const bar = html`<div class="mk-pbar no-print">
      <input class="sel" style="width:210px" list="mk-rp-names" placeholder="학생 이름 검색 (전체 센터)" aria-label="학생 이름 검색" @change=${search}>
      <datalist id="mk-rp-names">${all.map((o) => html`<option value=${o.label}></option>`)}</datalist>
      <select class="sel" style="width:auto" aria-label="센터" @change=${(e: Event) => { R.center = (e.target as HTMLSelectElement).value; R.stu = 0; app.redraw(); }}>
        <option value="">전체 센터</option>${centers.map((c) => html`<option ?selected=${c === R.center}>${c}</option>`)}</select>
      <select class="sel" style="width:auto" aria-label="학년" @change=${(e: Event) => { R.grade = (e.target as HTMLSelectElement).value; R.stu = 0; app.redraw(); }}>
        <option value="">전체 학년</option>${grs.map((g) => html`<option ?selected=${g === R.grade}>${g}</option>`)}<option value="none" ?selected=${R.grade === "none"}>학년 미입력</option></select>
      <span class="note">학생</span>
      <select class="sel" style="width:auto;min-width:170px" aria-label="학생" @change=${(e: Event) => goTo(list.find((p) => String(p.i) === (e.target as HTMLSelectElement).value))}>
        ${list.map((p) => html`<option value=${String(p.i)} ?selected=${p === cur}>${p.label}</option>`)}</select>
      <button class="btn sm" aria-label="앞 학생" @click=${() => step(-1)}>◀</button><button class="btn sm" aria-label="다음 학생" @click=${() => step(1)}>▶</button>
      ${pastOn ? html`<label class="note" style="display:flex;gap:4px;align-items:center"><input type="checkbox" .checked=${M.showPast} @change=${(e: Event) => { M.showPast = (e.target as HTMLInputElement).checked; app.redraw(); }}> 과거 자료용 센터 보기</label>` : nothing}
      <div class="sp"></div>
      <button class="btn" ?disabled=${!cur} @click=${() => print(app)}>인쇄</button>
      <button class="btn" ?disabled=${!cur || R.busy} @click=${async () => {
        if (!cur) return;
        R.busy = true; app.redraw();
        try { download(await pdfOf(ex, k, s, cur.i), pdfName(s, cur.i), "application/pdf"); } catch (e) { toast(errMsg(e), "bad"); } finally { R.busy = false; app.redraw(); }
      }}>PDF로 저장</button>
      <button class="btn pri" ?disabled=${!list.length || R.busy} @click=${() => zipAll(app, s, ex, k, list)}>일괄 PDF (ZIP)</button>
    </div>`;
  if (!cur) return html`<div class="content">${bar}<div class="card"><div class="empty">고른 센터·학년에 해당하는 학생이 없습니다.</div></div></div>`;
  const onPick = async (key: string, e: Event) => {
    const cb = e.target as HTMLInputElement;
    if (key === "default") { // 기본값으로 되돌리기
      if (R.mode === "default") { cb.checked = true; return; }
      R.mode = "default"; toast("기본값으로 돌아갔습니다."); app.redraw(); return;
    }
    const box = cb.closest(".avgbar")!;
    const sel = [...box.querySelectorAll<HTMLInputElement>("input[data-avg]:checked")].map((x) => x.dataset.avg!).filter((x) => x !== "default");
    if (!sel.length) { cb.checked = true; toast("평균은 하나 이상 골라야 합니다."); return; }
    if (R.mode === "default") {
      cb.checked = !cb.checked; // 확인 전에는 그대로
      if (!(await ask("평균 직접 고르기", "기본값은 학생마다 '자기 학년 평균 + 윗학년 평균'이 자동으로 들어갑니다(학년이 없으면 전체 평균). 평균을 직접 고르면 고른 평균이 모든 학생 성적표에 똑같이 들어갑니다(일괄 PDF 포함). 직접 고르시겠습니까? [기본값]을 누르면 언제든 되돌릴 수 있습니다.", "직접 고르기"))) return;
      R.mode = "pick";
    }
    R.sel = sel; app.redraw();
  };
  const AVS = avgList(ex, k, cur.i, R.mode, R.sel);
  return html`<div class="content">${bar}
    ${avgBar(ex, k, cur.i, { mode: R.mode, sel: R.sel }, onPick)}
    <p class="note no-print" style="margin:0 0 8px">백분위는 석차 ÷ 응시자 수입니다(작을수록 상위, 예: 3.0% = 상위 3%). 석차·백분위·평균은 이 시험 응시자 전체(전 센터) 기준입니다.</p>
    <div class="mrp-wrap" ${ref((el) => { if (el) void frame().then(() => fitPages(el as HTMLElement)); })}>${reportPages(ex, k, cur.i, AVS, whoOf(s, cur.i))}</div>
  </div>`;
}
