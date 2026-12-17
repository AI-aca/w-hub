// 한글 파일 문항 그림 — 스캔 PDF 로 올린 시험지(쪽 그림 없음)의 쪽을 브라우저에서 그려 자른다(pdf.js, 조사서 길 A).
//   이 파일은 [한글 파일로 내려받기]에서 PDF 쪽 그림이 있을 때만 불러온다(import()) — pdf.js·worker 가 첫 화면 묶음에 들어가지 않는다.
//   worker 는 빌드가 같은 주소(assets/)에 내놓은 파일(?url). 쪽은 /Rotate 를 반영한 보이는 모양으로 긴 변 2000px 쯤 그린다(AI 가 본 쪽 모양 — 쪽 그림과 같은 크기).
//   상자는 [위, 왼쪽, 아래, 오른쪽] 0~1000(보이는 쪽 기준). 그리기에 실패하면 예외 → 부르는 쪽이 그 그림만 빼고 센다.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { type Cropped, cropFrom, MAIN_PX } from "./ai_image";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** 한 번 내려받기 안에서: PDF 주소마다 문서 하나, 쪽마다 그린 Canvas 하나 */
export function pdfCropper() {
  const docs = new Map<string, ReturnType<typeof pdfjs.getDocument>>(), pages = new Map<string, Promise<HTMLCanvasElement>>();
  const docOf = (url: string) => {
    if (!docs.has(url)) docs.set(url, pdfjs.getDocument({ url }));
    return docs.get(url)!.promise;
  };
  const pageOf = (url: string, no: number) => {
    const k = `${url}#${no}`;
    if (!pages.has(k)) {
      pages.set(k, (async () => {
        const doc = await docOf(url);
        if (!Number.isInteger(no) || no < 1 || no > doc.numPages) throw new Error("PDF 에 없는 쪽입니다.");
        const page = await doc.getPage(no);
        const one = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: MAIN_PX / Math.max(one.width, one.height) });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        await page.render({ canvas: c, viewport: vp, background: "white" }).promise;
        return c;
      })());
    }
    return pages.get(k)!;
  };
  return {
    crop: async (url: string, no: number, box: readonly number[]): Promise<Cropped> => {
      const c = await pageOf(url, no);
      return cropFrom(c, c.width, c.height, box);
    },
    close: () => { for (const t of docs.values()) void t.destroy(); },
  };
}
