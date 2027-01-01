// 한글 파일 문항 그림 — 스캔 PDF 로 올린 시험지(쪽 그림 없음)의 쪽을 브라우저에서 그려 자른다(pdf.js, 조사서 길 A).
//   이 파일은 [한글 파일로 내려받기]에서 PDF 쪽 그림이 있을 때만 불러온다(import()) — pdf.js·worker 가 첫 화면 묶음에 들어가지 않는다.
//   worker 는 빌드가 같은 주소(assets/)에 내놓은 파일(?url). 쪽은 /Rotate 를 반영한 보이는 모양으로 긴 변 2000px 쯤 그린다(AI 가 본 쪽 모양 — 쪽 그림과 같은 크기).
//   상자는 [위, 왼쪽, 아래, 오른쪽] 0~1000(보이는 쪽 기준). 그리기에 실패하면 예외 → 부르는 쪽이 그 그림만 빼고 센다.
//   메모리(검수 Rv273 중간): 그린 쪽은 한 장만 들고 있다 — 다른 쪽을 그리거나 release() 하면 앞 쪽 Canvas·pdf.js 쪽 자원을 바로 놓아준다.
//   부르는 쪽(ai_hwpx.ts)은 같은 쪽 그림을 모아 자른 뒤 release() 한다. pdf.js(Apache-2.0) 고지: web/public/third-party-licenses.txt.
//   renderPdf(총괄 결정 2): 시작 창(ai_start.ts)이 고른 PDF 를 쪽마다 그려 쪽 그림(JPEG)으로 만든다 — 그 뒤는 사진과 같은 길(① 방향 · 회전 보정 · ② 쪽마다 읽기 · 실패한 쪽만 다시).
//     한 쪽씩 그리고 JPEG 로 바꾼 뒤 Canvas 를 바로 놓아준다(60쪽이어도 Canvas 는 한 장).
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { Tables } from "../../shared/ui/pdf_view";
import { type Cropped, cropFrom, MAIN_PX, PAGE_PX, type PageImages, pageImages } from "./ai_image";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Doc = ReturnType<typeof pdfjs.getDocument>;
type Page = Awaited<ReturnType<Awaited<Doc["promise"]>["getPage"]>>;

/** 한 번 내려받기 안에서: PDF 주소마다 문서 하나, 그린 쪽은 지금 쪽 하나 */
export function pdfCropper() {
  const docs = new Map<string, Doc>();
  let cur: { k: string; c: Promise<HTMLCanvasElement>; page: Page | null } | null = null;
  const docOf = (url: string) => {
    if (!docs.has(url)) docs.set(url, pdfjs.getDocument({ url, BinaryDataFactory: Tables }));
    return docs.get(url)!.promise;
  };
  /** 지금 쪽을 놓아줌(Canvas 크기 0 → 브라우저가 메모리를 바로 돌려받음, pdf.js 쪽 자원 정리) */
  const release = () => {
    const was = cur;
    cur = null;
    if (!was) return;
    void was.c.then((c) => { c.width = 0; c.height = 0; }, () => {});
    was.page?.cleanup();
  };
  const pageOf = (url: string, no: number): Promise<HTMLCanvasElement> => {
    const k = `${url}#${no}`;
    if (cur?.k === k) return cur.c;
    release();
    const me: { k: string; c: Promise<HTMLCanvasElement>; page: Page | null } = { k, c: Promise.resolve(document.createElement("canvas")), page: null };
    me.c = (async () => {
      const doc = await docOf(url);
      if (!Number.isInteger(no) || no < 1 || no > doc.numPages) throw new Error("PDF 에 없는 쪽입니다.");
      const page = me.page = await doc.getPage(no);
      const one = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: MAIN_PX / Math.max(one.width, one.height) });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvas: c, viewport: vp, background: "white" }).promise;
      return c;
    })();
    cur = me;
    return me.c;
  };
  return {
    crop: async (url: string, no: number, box: readonly number[]): Promise<Cropped> => {
      const c = await pageOf(url, no);
      return cropFrom(c, c.width, c.height, box);
    },
    /** 지금 쪽 놓아주기(다음 쪽으로 넘어갈 때) */
    release,
    /** 끝: 쪽·문서 모두 놓아줌 */
    close: () => { release(); for (const t of docs.values()) void t.destroy(); docs.clear(); },
    /** 시험용: 지금 들고 있는 쪽 수(0 또는 1) */
    held: () => (cur ? 1 : 0),
  };
}

/** 한 쪽을 쪽 그림으로(그린 Canvas 는 바로 놓아줌) */
async function drawPage(doc: Awaited<Doc["promise"]>, no: number): Promise<PageImages> {
  const page = await doc.getPage(no);
  const c = document.createElement("canvas");
  try {
    const one = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: PAGE_PX / Math.max(one.width, one.height) });
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvas: c, viewport: vp, background: "white" }).promise;
    return await pageImages(c, 0);
  } finally { c.width = 0; c.height = 0; page.cleanup(); }
}

/** PDF 하나를 쪽 그림으로: onPage(쪽 번호, 그림) 를 쪽마다 부른다(false 를 돌려주면 멈춤 — 쪽 수 한도). 쪽 수를 먼저 알린다(onCount).
 *  한 쪽을 그리지 못하면 그 쪽만 건너뛰고 onFail(쪽 번호)로 알린 뒤 다음 쪽을 그린다(검수 Rv286 2차 4 — 앞 쪽만 남고 어느 쪽이 빠졌는지 모르던 것) */
export async function renderPdf(data: ArrayBuffer, onCount: (n: number) => void, onPage: (no: number, img: PageImages) => boolean | Promise<boolean>,
  onFail: (no: number) => void = () => {}): Promise<void> {
  const task = pdfjs.getDocument({ data, BinaryDataFactory: Tables });
  let doc: Awaited<Doc["promise"]>;
  try { doc = await task.promise; } catch {
    void task.destroy();
    throw new Error("PDF 를 열지 못했습니다. 암호가 걸렸거나 손상된 파일인지 확인해 주세요.");
  }
  try {
    onCount(doc.numPages);
    for (let no = 1; no <= doc.numPages; no++) {
      let img: PageImages;
      try { img = await drawPage(doc, no); } catch { onFail(no); continue; }
      if (!(await onPage(no, img))) break;
    }
  } finally { void task.destroy(); }
}
