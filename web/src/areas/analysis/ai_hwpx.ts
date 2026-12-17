// 문항 입력 › [한글 파일로 내려받기](.hwpx)(항목 150): 저장된 문항으로 시험지 한글 파일을 브라우저에서 바로 만든다(shared/core/hwpx buildExamHwpx — 만든 뒤 스스로 검사).
//   작성기는 처음 누를 때만 불러온다(첫 화면 묶음 크기를 늘리지 않게). 기관 이름은 코드에 적지 않고 서버에서 받은 센터 표시 이름을 쓴다.
//   문항 그림(검수 Rv267 3차): 서버 anaAiFigures(열람)가 확정 때 이어 둔 그림을 '내용이 그대로인 문항 줄(id)'에만 준다(번호 글자로 잇지 않음 — lib/exam_ai_fig.ts).
//   쪽 그림(회전 보정본, 없으면 본 그림)에서 box([위, 왼쪽, 아래, 오른쪽] 0~1000) 영역을 Canvas 로 잘라 PNG 로 그 문항 뒤에 넣는다.
//   스캔 PDF 로 올린 쪽(쪽 그림 없음, pdf_no)은 PDF 원본의 그 쪽을 pdf.js 로 그려 자른다(ai_pdfpage.ts — 그런 쪽이 있을 때만 불러옴).
//   넣지 못한 그림은 까닭별 개수로 알린다(번호로 못 이음·위치 오류·확정 뒤 내용 바뀜·같은 내용 여럿·스캔 PDF 쪽 번호 확인 못 함·쪽 그림 받기 실패·PDF 쪽 그리기 실패·정보 받기 실패).
//   그림은 쪽마다 모아 자른다 — PDF 쪽은 한 장씩 그리고 그 쪽 그림을 다 자르면 놓아준다(메모리). 넣는 차례는 문항 차례 그대로.
import { api } from "../../shared/core/api";
import type { HwpxBlock } from "../../shared/core/hwpx";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, centerName, keyArgs, schoolOf } from "./state";
import { E } from "./editor";
import { cropPng } from "./ai_image";

/** 쪽 본 그림 긴 변 2000px ≈ A4 긴 변 → 원래 크기에 가깝게(작성기가 단 폭으로 줄인다) */
const PAGE_DPI = 170;
type Lost = { nolink: number; bad: number; changed: number; same: number; pdfno: number };
interface FigRes {
  run: boolean; old?: boolean; total?: number; lost?: Lost; figs?: { row_id: number; page: string; box: number[] }[]; urls?: Record<string, string>; pdf_no?: Record<string, number>;
}
const WHY: [keyof Lost | "fail" | "pdf", string][] = [
  ["nolink", "확정 때 어느 문항인지 번호로 잇지 못함"], ["bad", "그림 위치가 올바르지 않음"], ["changed", "확정 뒤 문항 내용이 바뀌거나 지워짐"],
  ["same", "같은 내용의 문항이 여럿"], ["pdfno", "스캔 PDF 쪽 번호를 확인하지 못함"], ["fail", "쪽 그림을 받거나 자르지 못함"], ["pdf", "스캔 PDF 쪽을 그리지 못함"],
];

/** 줄 번호(id) → 넣을 그림 + 안내 글(빈 글 = 알릴 것 없음) */
async function figureBlocks(): Promise<{ blocks: Map<number, HwpxBlock[]>; note: string }> {
  const blocks = new Map<number, HwpxBlock[]>();
  let f: FigRes;
  try { f = await api<FigRes>("anaAiFigures", keyArgs()); } catch { return { blocks, note: "문항 그림 정보를 받지 못해 그림은 빼고 만들었습니다." }; }
  if (!f.run) return { blocks, note: "" };
  if (f.old) return { blocks, note: "이 시험은 문항 그림을 잇기 전에 확정한 분석이라 그림은 빼고 만들었습니다." };
  const total = f.total ?? 0;
  if (!total) return { blocks, note: "" };
  const lost: Record<string, number> = { ...(f.lost ?? {}), fail: 0, pdf: 0 };
  const pdfNo = f.pdf_no ?? {};
  // PDF 쪽이 있을 때만 pdf.js 를 불러옴. 불러오기 실패도 그 그림만 빼고 셈(내려받기는 계속)
  const pdf = Object.keys(pdfNo).length ? await import("./ai_pdfpage").then((m) => m.pdfCropper(), () => null) : null;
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
  figs.forEach((x, i) => { const b = got[i]; if (b) blocks.set(x.row_id, [...(blocks.get(x.row_id) ?? []), b]); });
  const put = [...blocks.values()].reduce((n, b) => n + b.length, 0);
  if (put === total) return { blocks, note: "" };
  const why = WHY.filter(([k]) => lost[k] > 0).map(([k, t]) => `${t} ${lost[k]}개`).join(", ");
  return { blocks, note: `문항 그림 ${total}개 중 ${put}개를 넣었습니다(못 넣음: ${why}).` };
}

let lastUrl = "";
export async function downloadHwpx(app: App): Promise<void> {
  const rows = E.rows.filter((r) => r.id > 0);
  if (!rows.length) { toast("저장된 문항이 없습니다.", "bad"); return; }
  if (E.busy) return;
  E.busy = true; app.redraw();
  try {
    const [{ buildExamHwpx }, figs] = await Promise.all([import("../../shared/core/hwpx"), figureBlocks()]);
    const name = `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} ${A.subject}`.trim();
    const bytes = buildExamHwpx({
      title: `${A.year}학년도 ${name}`, brand: centerName() || undefined, columns: 2,
      questions: rows.map((r) => ({
        number: r.no, tag: [r.unit.replace(/^\[[^\]]*\]\s*/, "").replace(/\s*\([^)]*\)$/, ""), r.difficulty ? `난이도 ${r.difficulty}` : ""].filter(Boolean).join(" · "),
        blocks: [{ type: "text", text: r.content || "(문항 내용 없음)" }, ...(figs.blocks.get(r.id) ?? [])],
      })),
    });
    const blob = new Blob([bytes as BlobPart], { type: "application/hwp+zip" });
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    const url = lastUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${A.year} ${name}.hwpx`.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(a); a.click(); a.remove();
    toast(`한글 파일을 내려받았습니다.${figs.note ? ` ${figs.note}` : ""}`, figs.note ? "bad" : "ok");
  } catch (e) { toast(`한글 파일을 만들지 못했습니다: ${errMsg(e)}`, "bad"); } finally { E.busy = false; app.redraw(); }
}
