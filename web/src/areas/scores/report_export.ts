// 모의고사 › 성적표 내보내기: 인쇄 · PDF로 저장 · 이미지로 저장(JPG 2장) · 일괄 PDF (ZIP) · 일괄 ZIP 이미지(문서 64 — 원본 1d05daa 와 같은 규칙).
// PDF·이미지·ZIP 은 브라우저에서 만든다(외부 도구 없이 shared/core/pdf.ts·xlsx.ts 의 zip). 그림 글꼴은 컴퓨터 글꼴(Q-12 일부러 다름).
// 이미지: 해상도 1.75배(1389×1965), 흰 바탕, JPEG 화질 0.85 → 0.78 → 0.70 → 0.62 로 낮춰 가며 한 장 296,960바이트 이하가 되면 멈춘다(끝까지 넘으면 마지막 것).
import { html, nothing, render } from "lit-html";
import { type AvgLine, avgList, type Calc, isNum, type MockExam } from "../../shared/core/mock_calc";
import { brandSettled, paperLogo } from "../../shared/core/brand";
import { download, jpegOf, pageImage, pdfOfJpegs, safeName } from "../../shared/core/pdf";
import { zip } from "../../shared/core/xlsx";
import { ask, errMsg, every, openDialog, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { labelOf, M, nameIn, paperSchool, type Sheet } from "./state";
import { avgMsg, fitPages, reportPages, type Who } from "./report_view";
import CSS from "./report.css?inline";

/** 평균 고르기(성적표 화면과 내보내기가 같이 쓴다). 다른 시험을 열면 기본값으로(원본도 화면을 새로 열면 기본값) */
export const RP = { examId: 0, mode: "default" as "default" | "pick", sel: [] as string[], busy: false };
export const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
const pause = (ms: number) => new Promise<void>((res) => { every(ms, () => { res(); return false; }); });
const IMG_MAX = 296960, IMG_Q = [0.85, 0.78, 0.7, 0.62], IMG_SCALE = 1.75;

export const whoOf = (s: Sheet, i: number): Who => ({ year: s.exam.school_year, round: s.exam.round, title: s.exam.title, name: nameIn(s.takers[i]), center: s.takers[i].center, school: paperSchool(s.takers[i]), logo: paperLogo(M.ws, s.takers[i].center_id)?.url, org: M.org });
export const pdfName = (s: Sheet, i: number) => safeName(`${s.exam.title} [${s.exam.round}차] 결과표 [${s.takers[i].center}] ${labelOf(s.takers[i])}.pdf`);
const avsOf = (ex: MockExam, k: Calc, i: number): AvgLine[] => avgList(ex, k, i, RP.mode, RP.sel);

/** 학생 한 명 성적표 → 쪽마다 그림(화면 밖 자리에 그려 A4 크기 794×1123 로 찍는다) */
async function pages<T>(ex: MockExam, k: Calc, s: Sheet, i: number, shot: (el: HTMLElement) => Promise<T>): Promise<T[]> {
  await brandSettled(); // 로고를 받는 중이면 기다린다(글자 상자로 저장되지 않게, brand.ts 한 자리)
  const stage = document.createElement("div");
  stage.className = "mrp-stage";
  document.body.appendChild(stage);
  try {
    render(reportPages(ex, k, i, avsOf(ex, k, i), whoOf(s, i)), stage);
    await frame();
    fitPages(stage);
    const out: T[] = [];
    for (const el of stage.querySelectorAll<HTMLElement>(".mrp")) out.push(await shot(el));
    return out;
  } finally { stage.remove(); }
}
export const pdfOf = async (ex: MockExam, k: Calc, s: Sheet, i: number): Promise<Uint8Array> =>
  pdfOfJpegs(await pages(ex, k, s, i, async (el) => jpegOf(await pageImage(el, CSS, 794, 1123))));
/** 쪽마다 JPG(문자·카톡용) */
export async function imgOf(ex: MockExam, k: Calc, s: Sheet, i: number): Promise<Uint8Array[]> {
  return pages(ex, k, s, i, async (el) => {
    const cv = await pageImage(el, CSS, 794, 1123, IMG_SCALE);
    let jpg: Uint8Array = new Uint8Array();
    for (const q of IMG_Q) { jpg = await jpegOf(cv, q); if (jpg.length <= IMG_MAX) break; }
    return jpg;
  });
}
const jpgName = (s: Sheet, i: number, n: number) => pdfName(s, i).replace(/\.pdf$/, `_${n}쪽.jpg`);

async function busyRun(app: App, fn: () => Promise<void>): Promise<void> {
  if (RP.busy) return;
  RP.busy = true; app.redraw();
  try { await fn(); } catch (e) { toast(errMsg(e), "bad"); } finally { RP.busy = false; app.redraw(); }
}
export const savePdf = (app: App, ex: MockExam, k: Calc, s: Sheet, i: number) => busyRun(app, async () => { download(await pdfOf(ex, k, s, i), pdfName(s, i), "application/pdf"); });
/** 이 학생 이미지: 쪽마다 따로 내려받는다(쪽 사이 0.4초, ZIP 으로 묶지 않음) */
export const saveImages = (app: App, ex: MockExam, k: Calc, s: Sheet, i: number) => busyRun(app, async () => {
  const jpgs = await imgOf(ex, k, s, i);
  for (let n = 0; n < jpgs.length; n++) { if (n) await pause(400); download(jpgs[n], jpgName(s, i, n + 1), "image/jpeg"); }
  toast(`${labelOf(s.takers[i])} 학생 성적표 이미지 ${jpgs.length}장을 내려받았습니다.`, "ok");
});

/** 일괄 ZIP: PDF 또는 이미지(학생마다 JPG 2장). 같은 파일 이름이면 덮어쓰지 않고 ' (2)'.
 *  점수가 하나도 없는 학생은 빼고, 만들기 전에 이름을 보여 준다(원본은 빈 성적표까지 만듦 — 일부러 다름, 총괄 결정 12-25) */
export async function zipAll(app: App, s: Sheet, ex: MockExam, k: Calc, all: number[], kind: "pdf" | "img"): Promise<void> {
  if (!all.length || RP.busy) return;
  const list = all.filter((i) => isNum(k.rows[i].tot)), none = all.filter((i) => !isNum(k.rows[i].tot));
  const left = none.length ? `점수가 없어 뺀 학생 ${none.length}명: ${none.map((i) => labelOf(s.takers[i])).join(", ")}` : "";
  if (!list.length) { toast(`${left}. 내려받을 성적표가 없습니다.`, "bad"); return; }
  const g = M.grade ? ` · ${M.grade === "none" ? "학년 미입력" : M.grade}` : "";
  const avgTxt = RP.mode === "default" ? "평균: 기본값(학생마다 자기 학년 평균 + 윗학년 평균, 학년이 없으면 전체 평균)" : "평균(직접 고름): " + avgMsg(avsOf(ex, k, list[0]));
  const what = kind === "img" ? "문자·카톡용 이미지(학생마다 JPG 2장: 1쪽·2쪽)" : "성적표 PDF";
  if (!(await ask(kind === "img" ? "모두 이미지로 받기" : "모두 PDF로 받기", html`${M.center || "전체 센터"}${g} 학생 ${list.length}명의 ${what}를 만들어 ZIP 파일로 내려받습니다. ${avgTxt}. 만드는 동안 화면을 닫지 마세요.${left ? html`<p style="margin:var(--sp-2) 0 0"><b>${left}</b></p>` : nothing}`, "만들기"))) return;
  let n = 0, packing = false, done = false, stop = false;
  const dlg = openDialog("성적표 만드는 중", () => html`<div class="db"><p>${packing ? "ZIP 파일로 묶는 중…" : `성적표 만드는 중… (${n}/${list.length})`}</p><progress max=${list.length} .value=${n} style="width:100%"></progress></div>`, {
    leave: (how) => (done ? null : { msg: "성적표를 만드는 중입니다. 만들기를 멈출까요? 멈추면 내려받지 않습니다.", go: how === "close" ? "멈추고 닫기" : "멈추고 옮기기", stay: "계속 만들기" }),
    onClose: () => { stop = !done; } });
  await busyRun(app, async () => {
    try {
      const files: { name: string; data: Uint8Array }[] = [];
      const put = (name: string, data: Uint8Array) => {
        let fn = name;
        for (let d = 2; files.some((f) => f.name === fn); d++) fn = name.replace(/(\.pdf|_\d+쪽\.jpg)$/, ` (${d})$1`);
        files.push({ name: fn, data });
      };
      for (const i of list) {
        if (stop) break;
        if (kind === "pdf") put(pdfName(s, i), await pdfOf(ex, k, s, i));
        else { const jpgs = await imgOf(ex, k, s, i); const taken = jpgs.map((_, p) => jpgName(s, i, p + 1)).some((nm) => files.some((f) => f.name === nm));
          jpgs.forEach((j, p) => { const nm = jpgName(s, i, p + 1); if (taken) { let d = 2; while (files.some((f) => f.name === nm.replace(/(_\d+쪽\.jpg)$/, ` (${d})$1`))) d++; files.push({ name: nm.replace(/(_\d+쪽\.jpg)$/, ` (${d})$1`), data: j }); } else files.push({ name: nm, data: j }); }); }
        n++; dlg.redraw();
      }
      if (stop) { toast("성적표 만들기를 멈췄습니다. 내려받지 않았습니다."); return; }
      packing = true; dlg.redraw(); await frame();
      if (stop) { toast("성적표 만들기를 멈췄습니다. 내려받지 않았습니다."); return; }
      const tag = `${M.center || "전체"}${M.grade ? `_${M.grade === "none" ? "학년미입력" : M.grade}` : ""}_${list.length}명`;
      download(zip(files), safeName(`${s.exam.school_year}학년도 ${s.exam.round}차 ${kind === "img" ? "성적표이미지" : "성적표"}_${tag}.zip`), "application/zip");
      toast(`${list.length}명 ${kind === "img" ? "성적표 이미지" : "성적표"}를 내려받았습니다.`, "ok");
    } finally { done = true; dlg.close(); }
  });
}
