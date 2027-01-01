// 창 안 PDF 보기(공용): 브라우저 PDF 보기(object·embed 태그)에 기대지 않고 pdf.js 로 쪽마다 그린다.
//   까닭(#169 일 2, 원장님 PC 에서 '창 안에 PDF 를 보일 수 없습니다'만 나옴): <object type="application/pdf"> 는
//   ① 브라우저에 PDF 보기가 꺼져 있으면(크롬 설정 'PDF 를 다운로드' · navigator.pdfViewerEnabled 거짓) ② 파일 응답이 틀 안 보이기를 막으면(X-Frame-Options·frame-ancestors)
//   대체 글만 보인다(로컬 Chromium 확인: 화면 있는 크롬은 ②에서, 화면 없는 크롬은 늘 대체 글). pdf.js 는 파일을 받아(저장소는 CORS 허용) 직접 그리므로 둘 다 상관없다.
//   pdf.js·worker 는 처음 열 때만 불러온다(import()) — 첫 화면 묶음에 넣지 않는다. 쪽은 화면에 들어올 때 그린다(큰 생기부도 메모리를 한꺼번에 쓰지 않음).
//   legacy 묶음을 쓴다: 기본 묶음은 나온 지 얼마 안 된 브라우저 기능(Promise.try · Map.getOrInsertComputed · Uint8Array.toHex …)에 기대어, 그것이 없는 브라우저에서
//   '원본 여는 중…'에 멈췄다. 같은 꾸러미의 legacy 는 그 기능을 스스로 채운다. 글꼴을 넣지 않은 한글 PDF 는 글자표(pdf_cmaps.ts)를 그때만 받아 그린다(없으면 빈 쪽).
//   pdf.js(Apache-2.0) 고지: web/public/third-party-licenses.txt.
import { html, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";

/** pdf.js 가 글자표를 찾을 때 부른다(글꼴을 넣지 않은 한글 PDF 만). 다른 것(표준 글꼴 · wasm)은 전처럼 주지 않는다. 창 안 보기 말고 PDF 를 여는 곳(analysis/ai_pdfpage · admission/termcheck)도 이것과 legacy 묶음으로 연다 */
export class Tables {
  fetch = async ({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> => {
    if (kind !== "cMapUrl") throw new Error(`싣지 않은 자료: ${filename}`);
    return (await import("./pdf_cmaps")).cmapBytes(filename);
  };
}
const drawn = new WeakMap<Element, string>(); // 상자마다 그리고 있는 주소(주소가 바뀌면 새로)

/** url = 서명된 파일 주소, label = 화면 읽기 이름, open = 그리지 못했을 때 [새 창으로 열기] 주소 */
export function pdfView(url: string, label: string, open = url): TemplateResult {
  return html`<div class="pdfv" role="document" aria-label=${label} aria-busy="true" ${ref((el) => {
    if (el && drawn.get(el) !== url) { drawn.set(el, url); void draw(el as HTMLElement, url, open); }
  })}><div class="loading" role="status" aria-live="polite">원본 여는 중…</div></div>`;
}

async function draw(box: HTMLElement, url: string, open: string): Promise<void> {
  const still = () => drawn.get(box) === url && box.isConnected;
  try {
    const [pdfjs, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ url, BinaryDataFactory: Tables });
    const doc = await task.promise;
    if (!still()) { void task.destroy(); return; }
    const width = Math.max(320, box.clientWidth || 800);
    const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
    const pages: HTMLCanvasElement[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
      const c = document.createElement("canvas");
      c.className = "pdfv-page";
      c.dataset.page = String(i);
      c.setAttribute("role", "img");
      c.setAttribute("aria-label", `${i}쪽 / ${doc.numPages}쪽`);
      c.width = Math.round(width * ratio);
      c.height = Math.round((width * vp.height / vp.width) * ratio);
      pages.push(c);
    }
    if (!still()) { void task.destroy(); return; }
    box.replaceChildren(...pages);
    box.setAttribute("aria-busy", "false");
    box.dataset.pages = String(doc.numPages);
    const paint = async (c: HTMLCanvasElement) => {
      if (c.dataset.done) return;
      c.dataset.done = "1";
      const pg = await doc.getPage(Number(c.dataset.page));
      const vp = pg.getViewport({ scale: c.width / pg.getViewport({ scale: 1 }).width });
      await pg.render({ canvasContext: c.getContext("2d")!, viewport: vp, canvas: c }).promise;
      pg.cleanup();
      c.dataset.drawn = "1";
    };
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) void paint(e.target as HTMLCanvasElement); }, { rootMargin: "600px 0px" });
    pages.forEach((c) => io.observe(c));
  } catch (e) {
    if (!still()) return;
    const msg = document.createElement("div");
    msg.className = "empty";
    msg.setAttribute("role", "alert");
    // 선생님께는 쉬운 글과 [새 창으로 열기]만. 영어 오류 글은 콘솔에만(총괄 msg_2628382c5163 2)
    console.error("원본 PDF 를 창 안에 그리지 못함:", e);
    msg.append("원본을 창 안에 그리지 못했습니다. ");
    const a = document.createElement("a");
    a.href = open; a.target = "_blank"; a.rel = "noopener"; a.textContent = "새 창으로 열기";
    msg.append(a);
    box.replaceChildren(msg);
    box.setAttribute("aria-busy", "false");
  }
}
