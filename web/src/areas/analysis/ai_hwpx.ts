// 문항 입력 › [한글 파일로 내려받기](.hwpx)(항목 150): 저장된 문항으로 시험지 한글 파일을 브라우저에서 바로 만든다(shared/core/hwpx buildExamHwpx — 만든 뒤 스스로 검사).
//   작성기는 처음 누를 때만 불러온다(첫 화면 묶음 크기를 늘리지 않게). 기관 이름은 코드에 적지 않고 서버에서 받은 센터 표시 이름을 쓴다.
//   문항 그림(검수 Rv267 3차): 서버 anaAiFigures(열람)가 확정 때 이어 둔 그림을 '내용이 그대로인 문항 줄(id)'에만 준다(번호 글자로 잇지 않음 — lib/exam_ai_fig.ts).
//   쪽 그림(회전 보정본, 없으면 본 그림)에서 box([위, 왼쪽, 아래, 오른쪽] 0~1000) 영역을 Canvas 로 잘라 PNG 로 그 문항 뒤에 넣는다.
//   스캔 PDF 로 올린 쪽(쪽 그림 없음, pdf_no)은 PDF 원본의 그 쪽을 pdf.js 로 그려 자른다(ai_pdfpage.ts — 그런 쪽이 있을 때만 불러옴).
//   넣지 못한 그림은 까닭별 개수로 알린다(번호로 못 이음·위치 오류·확정 뒤 내용 바뀜·같은 내용 여럿·스캔 PDF 쪽 번호 확인 못 함·쪽 그림 받기 실패·PDF 쪽 그리기 실패·정보 받기 실패).
//   그림은 쪽마다 모아 자른다 — PDF 쪽은 한 장씩 그리고 그 쪽 그림을 다 자르면 놓아준다(메모리). 넣는 차례는 문항 차례 그대로.
//   본문(원장님 지시문 5단계): 서버가 확정 때 이은 원문 문항(docs — 공통 지문·발문·배점·보기·선지·표·그림 자리, 정답 뺌)이 있는 줄은 그 원문으로,
//     없는 줄(잇지 못함·그 전에 확정한 분석·손으로 넣은 시험)은 저장된 세부 내용(content)으로 만든다. 단원·난이도 표시는 [단원·난이도 표시]를 켰을 때만.
//     영어(출처·유형형) 시험지는 $ 를 수식으로 읽지 않는다(돈 표시). 작성기 오류가 나면 문항마다 다시 만들어 걸린 문항만 저장된 내용으로 바꿔 만들고 그 번호를 알린다.
//     저장된 내용으로도 만들지 못한 문항이 있으면 내려받지 않고 그 번호와 까닭을 알린다(원장님 지시문 5단계 — 작성기 오류는 해당 문항과 함께).
//   내려받기 전에 알림(독립 점검 Rvk98 좋은 7): 넣지 못한 그림 · 원문과 잇지 못해 저장된 내용으로 넣은 문항 · 바꾸지 못해 원래 글($…$)로 남긴 수식(문항 번호와 명령)이
//     있으면 파일을 만든 뒤 내려받기 전에 창으로 보여 주고 [그래도 내려받기]를 눌렀을 때만 내려받는다. 없으면 바로 내려받는다.
//   한글 변환 전용(총괄 결정 1 — downloadRunHwpx): 확정한 시험 없이 검수 중인 분석의 원문(anaAiHwpx — 같은 모양의 docs·그림 위치)으로 같은 작성기를 쓴다.
//     줄은 원문 문항 차례(numbers), 단원·난이도 표시는 없다(분석 전).
import { publicContent } from "../../shared/core/paper_calc";
import { html } from "lit-html";
import { api } from "../../shared/core/api";
import type { HwpxBlock, HwpxIssue, HwpxQuestion, QDoc } from "../../shared/core/hwpx";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { type Press, pressAgain, pressSent } from "../../shared/ui/leave_wait";
import type { App } from "../../shell/app";
import { A, centerName, keyArgs, layoutOf, schoolOf } from "./state";
import { E } from "./editor";
import { outReady } from "./out_ready";
import { cropPng } from "./ai_image";

/** 쪽 본 그림 긴 변 2000px ≈ A4 긴 변 → 원래 크기에 가깝게(작성기가 단 폭으로 줄인다) */
const PAGE_DPI = 170;
type Lost = { nolink: number; bad: number; changed: number; same: number; pdfno: number };
interface FigRes {
  run: boolean; old?: boolean; total?: number; lost?: Lost; figs?: { row_id: number; page: string; box: number[] }[]; urls?: Record<string, string>; pdf_no?: Record<string, number>;
  /** 원문 본문(확정 q_map v3 만) · 원문 문항이 없어졌거나 번호가 달라 본문을 주지 못한 줄 수 */
  docs?: QDoc[]; src_lost?: number;
  /** 원문으로 만들 때 알릴 것(붙일 문항을 못 찾은 공통 자료 · 문항마다 자른 것·선지 기호를 바꾼 것) */
  src_notes?: string[];
  /** 한글 변환 전용: 원문 문항 차례(줄 번호 → 문항 번호) */ numbers?: { row_id: number; no: string }[];
}
type Figs = { blocks: Map<number, HwpxBlock[]>; docs: Map<number, QDoc>; cut: Map<number, HwpxBlock>; note: string; src: boolean; srcLost: number; v2: boolean; srcNotes: string[]; numbers: { row_id: number; no: string }[] };
/** 한글 파일 고르기(이 화면에 머무는 동안): 단원·난이도 표시(원장님 지시문 5단계 — 켰을 때만) */
export const HX = { tags: false };
const WHY: [keyof Lost | "fail" | "pdf", string][] = [
  ["nolink", "확정 때 어느 문항인지 번호로 잇지 못함"], ["bad", "그림 위치가 올바르지 않음"], ["changed", "확정 뒤 세부 내용이 바뀌거나 지워짐"],
  ["same", "같은 내용의 문항이 여럿"], ["pdfno", "스캔 PDF 쪽 번호를 확인하지 못함"], ["fail", "쪽 그림을 받거나 자르지 못함"], ["pdf", "스캔 PDF 쪽을 그리지 못함"],
];

const saved = () => api<FigRes>("anaAiFigures", keyArgs());
/** 줄 번호(id) → 넣을 그림(본문이 없는 줄용) · 원문 본문(docs) · 그림 차례 번호 → 자른 그림 + 안내 글(빈 글 = 알릴 것 없음) */
async function figureBlocks(get: () => Promise<FigRes>): Promise<Figs> {
  const blocks = new Map<number, HwpxBlock[]>(), docs = new Map<number, QDoc>(), cut = new Map<number, HwpxBlock>();
  let v2 = false, srcNotes: string[] = [], numbers: { row_id: number; no: string }[] = [];
  const out = (note: string, src = false, srcLost = 0): Figs => ({ blocks, docs, cut, note, src, srcLost, v2, srcNotes, numbers });
  let f: FigRes;
  try { f = await get(); } catch (e) {
    if (get !== saved) throw e; // 한글 변환 전용은 원문이 전부 — 받지 못하면 만들지 않는다
    return out("문항 원문·그림 정보를 받지 못해 본문은 저장된 세부 내용으로, 그림은 빼고 만들었습니다."); }
  if (!f.run) return out("");
  if (f.old) return out("이 시험은 문항 그림을 잇기 전에 확정한 분석이라 본문은 저장된 세부 내용으로, 그림은 빼고 만들었습니다.");
  for (const d of f.docs ?? []) docs.set(d.row_id, d);
  const src = Array.isArray(f.docs), srcLost = f.src_lost ?? 0;
  srcNotes = Array.isArray(f.src_notes) ? f.src_notes : [];
  numbers = Array.isArray(f.numbers) ? f.numbers : [];
  v2 = !src; // 원문 본문을 잇기 전(q_map v2)에 확정한 분석
  const total = f.total ?? 0;
  if (!total) return out("", src, srcLost);
  const lost: Record<string, number> = { ...(f.lost ?? {}), fail: 0, pdf: 0 };
  const pdfNo = f.pdf_no ?? {};
  // PDF 쪽이 있을 때만 pdf.js 를 불러옴. 불러오기 실패도 그 그림만 빼고 셈(내려받기는 계속)
  let pdfLoadBad = false;
  const pdf = Object.keys(pdfNo).length ? await import("./ai_pdfpage").then((m) => m.pdfCropper(), () => { pdfLoadBad = true; return null; }) : null;
  // 쪽마다 모아 자른다(PDF 쪽은 한 쪽씩 그려 그 쪽 그림을 다 자른 뒤 놓아줌 — 검수 Rv273 중간). 넣는 차례는 받은 차례(문항 차례) 그대로
  const figs = f.figs ?? [], got: (HwpxBlock | null)[] = figs.map(() => null), byPage = new Map<string, number[]>();
  figs.forEach((x, i) => byPage.set(x.page, [...(byPage.get(x.page) ?? []), i]));
  try {
    for (const [page, idx] of byPage) {
      const url = f.urls?.[page], no = pdfNo[page];
      for (const i of idx) {
        try {
          if (!url) throw new Error("no url");
          const c = no === undefined ? await cropPng(url, figs[i].box) : pdf ? await pdf.crop(url, no, figs[i].box) : null;
          if (!c) throw new Error("no pdf.js");
          got[i] = { type: "figure", png: c.png, w: c.w, h: c.h, dpi: PAGE_DPI * c.scale, name: `q${figs[i].row_id}_${page}.png` };
        } catch { lost[no === undefined ? "fail" : "pdf"]++; }
      }
      pdf?.release();
    }
  } finally { pdf?.close(); }
  figs.forEach((x, i) => { const b = got[i]; if (!b) return; cut.set(i, b); if (!docs.has(x.row_id)) blocks.set(x.row_id, [...(blocks.get(x.row_id) ?? []), b]); });
  const put = cut.size;
  if (put === total) return out("", src, srcLost);
  const why = WHY.filter(([k]) => lost[k] > 0).map(([k, t]) => `${t} ${lost[k]}개`).join(", ");
  // pdf.js 를 못 불러온 것은 대개 새 판으로 바뀐 뒤 옛 화면에서 누른 경우 — 새로 고침을 알린다(검수 Rv273 7)
  return out(`문항 그림 ${total}개 중 ${put}개를 넣었습니다(못 넣음: ${why}).${pdfLoadBad ? " 화면을 새로 고친 뒤 다시 내려받아 보세요." : ""}`, src, srcLost);
}

let lastUrl = "";
const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? ` 외 ${a.length - 15}개` : ""}`;
/** 바꾸지 못한 수식 → '3번 \foo · 5번 \mathbb{K}' (같은 문항·같은 명령은 한 번) */
function mathNote(issues: HwpxIssue[]): string {
  const seen = new Set<string>(), out: string[] = [];
  for (const x of issues) for (const w of x.why) { const k = `${x.number || "?"}번 ${w}`; if (!seen.has(k)) { seen.add(k); out.push(k); } }
  return out.length ? `수식 ${issues.length}개를 한글 수식으로 바꾸지 못해 원래 글($…$)로 남겼습니다: ${list(out)}.` : "";
}

type Row = { id: number; no: string; form?: string; content: string; unit: string; qtype: string; difficulty: string };

export async function downloadHwpx(app: App): Promise<void> {
  if (E.busy) return;
  // 문항 칸 저장이 가는 중이면 끝난 뒤에 만들고(늦은 저장이 빠진 한글 파일이 되지 않게 — 검수 Rv267Km6), 저장하지 못한 칸 · 새 줄이 있으면 먼저 묻는다(틀321)
  if (!await outReady("내려받기") || E.busy) return;
  const from = pressSent(), rows = E.rows.filter((r) => r.id > 0); // from = 누른 화면(그림을 자르고 작성기를 불러오는 사이 끊기므로 쥐고 있는다)
  if (!rows.length) { toast("저장된 문항이 없습니다.", "bad"); return; }
  E.busy = true; app.redraw();
  try {
    const name = `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} ${A.subject}`.trim(), o = { year: A.year, name, english: layoutOf() === "english", tags: HX.tags }; // 누른 때의 시험(그림을 받는 사이 다른 시험으로 옮긴다)
    await build(rows, await figureBlocks(saved), o, from);
  } catch (e) { toast(`한글 파일을 만들지 못했습니다: ${errMsg(e)}`, "bad"); } finally { E.busy = false; app.redraw(); }
}

/** 한글 변환 전용 분석(검수 중)의 원문으로 한글 파일 */
export async function downloadRunHwpx(run: { id: number; school: string; school_year: number; grade: number; semester: number; period: string; subject: string }): Promise<void> {
  const from = pressSent(), figs = await figureBlocks(() => api<FigRes>("anaAiHwpx", { run_id: run.id }));
  if (!figs.numbers.length) throw new Error("시험지 원문에서 문항을 찾지 못했습니다. [원문 보기·고치기]로 확인해 주세요.");
  const rows: Row[] = figs.numbers.map((x) => ({ id: x.row_id, no: x.no, content: "", unit: "", qtype: "", difficulty: "" }));
  await build(rows, figs, { year: run.school_year, name: `${run.school} ${run.grade}학년 ${run.semester}학기 ${run.period} ${run.subject}`, english: layoutOf(run.subject) === "english", tags: false }, from);
}

async function build(rows: Row[], figs: Figs, o: { year: number; name: string; english: boolean; tags: boolean }, from: Press | null): Promise<void> {
  {
    const { buildExamHwpxReport, sourceQuestion } = await import("../../shared/core/hwpx");
    const { name, english } = o;
    const tagOf = (r: Row) => (english ? [r.qtype, r.difficulty ? `난이도 ${r.difficulty}` : ""] : [r.unit.replace(/^\[[^\]]*\]\s*/, "").replace(/\s*\([^)]*\)$/, ""), r.difficulty ? `난이도 ${r.difficulty}` : ""]).filter(Boolean).join(" · ");
    const plainQ = (r: Row): HwpxQuestion => ({ number: r.no, form: r.form, tag: tagOf(r), blocks: [{ type: "text", text: publicContent(r.content) || "(세부 내용 없음)" }, ...(figs.blocks.get(r.id) ?? [])] });
    const srcQ = (r: Row): HwpxQuestion => {
      const d = figs.docs.get(r.id);
      return d ? { ...sourceQuestion(d, { number: r.no, tag: tagOf(r) }, (f) => figs.cut.get(f) ?? null), form: r.form } : plainQ(r);
    };
    const doc = (qs: HwpxQuestion[]) => ({ title: `${o.year}학년도 ${name}`, brand: centerName() || undefined, columns: 2, show_tags: o.tags, math: !english, questions: qs });
    const label = (r: Row) => r.no || `${rows.indexOf(r) + 1}번째 줄`;
    let qs = rows.map(srcQ), fell: string[] = [];
    let made: ReturnType<typeof buildExamHwpxReport>;
    try { made = buildExamHwpxReport(doc(qs)); } catch (e0) {
      // 문항마다 따로 만들어 걸린 문항을 찾는다. 원문으로 만든 문항은 저장된 내용으로 바꿔 보고, 그래도 걸리면 내려받지 않고 그 문항을 알린다
      const tryOne = (q: HwpxQuestion) => { try { buildExamHwpxReport(doc([q])); return ""; } catch (e) { return errMsg(e); } };
      const hard: string[] = [];
      qs = rows.map((r, i) => {
        if (!tryOne(qs[i])) return qs[i];
        if (figs.docs.has(r.id)) { const p = plainQ(r), why = tryOne(p); if (!why) { fell.push(label(r)); return p; } hard.push(`${label(r)}번(${why})`); return p; }
        hard.push(`${label(r)}번(${tryOne(qs[i])})`);
        return qs[i];
      });
      if (hard.length) throw new Error(`이 문항에서 만들 수 없습니다 — ${list(hard)}. 세부 내용을 고친 뒤 다시 눌러 주세요.`);
      if (!fell.length) throw e0;
      made = buildExamHwpxReport(doc(qs));
    }
    // 내려받기 전에 알릴 것(있으면 창으로 묻는다)
    const noSrc = figs.src ? rows.filter((r) => !figs.docs.has(r.id)).map(label) : [];
    const notes = [
      figs.note,
      figs.v2 ? "이 시험은 시험지 원문을 잇기 전에 확정한 분석이라 본문은 저장된 세부 내용(분석표의 세부 내용)으로 만들었습니다." : "",
      noSrc.length ? `시험지 원문과 잇지 못해 저장된 세부 내용(분석표의 세부 내용)으로 넣은 문항: ${list(noSrc)}${figs.srcLost ? `(확정 뒤 원문 문항 번호가 바뀐 것 ${figs.srcLost}개 포함)` : ""}.` : "",
      ...figs.srcNotes.map((n) => `시험지 원문 — ${n}`),
      fell.length ? `원문으로 만들지 못해 저장된 세부 내용으로 넣은 문항: ${list(fell)}.` : "",
      mathNote(made.issues),
    ].filter(Boolean);
    pressAgain(from); // 기다리는 사이 화면을 옮겼으면 묻지 않는다
    if (notes.length && !(await ask("한글 파일 확인", html`<div data-testid="hwpx-notes"><p><b>${o.year}학년도 ${name}</b></p>${notes.map((n) => html`<p>${n}</p>`)}<p>그래도 내려받을까요?</p></div>`, "그래도 내려받기", "돌아가기"))) return;
    const blob = new Blob([made.bytes as BlobPart], { type: "application/hwp+zip" });
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    const url = lastUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${o.year} ${name}.hwpx`.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(a); a.click(); a.remove();
    toast(`한글 파일을 내려받았습니다.${notes.length ? ` 알린 것 ${notes.length}가지는 한글에서 확인해 주세요.` : ""}`, notes.length ? "bad" : "ok");
  }
}
