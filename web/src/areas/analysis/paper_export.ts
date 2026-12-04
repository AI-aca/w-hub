// 문항 리포트·출제 통계 저장(원본 savePaperImage·savePaperPdf L1569~L1635, C-22): 화면 밖에 흰/검은 배경으로 다시 그려 PNG(2배) 또는 A4 PDF.
// PNG·배경 묻기·파일 이름은 5-C 이미지 저장 부품(shared/ui/image_save)을, PDF 묶기는 shared/core/pdf 를 그대로 쓴다. 글꼴 = 저장소 안 Noto Sans KR.
// PDF: 210mm 폭(794px)에 맞춰 긴 리포트를 '표 줄·큰 덩어리 시작' 사이에서 끊어 여러 쪽(쪽마다 30% 넘게 채움), 2쪽부터 위 여백 12mm(45px), 오른쪽 아래 쪽 번호.
//   쪽마다 그 부분만 따로 그린다(한 장으로 다 그리면 긴 리포트가 브라우저 캔버스 한도를 넘음, 5-C 검수 L-2).
import { render, type TemplateResult } from "lit-html";
import { krFontCss } from "../../shared/core/font_kr";
import { download, jpegOf, pdfOfJpegs, safeName } from "../../shared/core/pdf";
import { downloadUrl, imageName, pngOf, type Theme, THEME_BG, THEME_NAME } from "../../shared/ui/image_save";
import ANA_CSS from "./analysis.css?inline";

const PAGE_W = 794, PAGE_H = Math.round(794 * 297 / 210), TOP_PAD = Math.round(794 * 12 / 210), SCALE = 2;
const CUTS = ".rp-q tr, .rp-panels, .rp-kpis, .rp-body, .rp-comment, .rp-comment p, .rp-foot";

/** 화면 밖 무대에 저장용 조각을 그려 fn 을 부른 뒤 치운다 */
async function onStage<T>(t: TemplateResult, theme: Theme, fn: (el: HTMLElement, css: string) => Promise<T>): Promise<T> {
  const stage = document.createElement("div");
  stage.className = "an-stage";
  document.body.appendChild(stage);
  try {
    const css = ANA_CSS + (await krFontCss());
    render(t, stage);
    const el = stage.firstElementChild as HTMLElement;
    el.classList.toggle("light", theme === "light");
    await document.fonts?.ready;
    return await fn(el, css);
  } finally { render("", stage); stage.remove(); }
}

/** 이미지로 저장(PNG 2배). base = 확장자·배경 뺀 파일 이름 */
export async function savePaperPng(t: TemplateResult, theme: Theme, base: string): Promise<void> {
  await onStage(t, theme, async (el, css) => downloadUrl(await pngOf(el, css, theme), imageName(base, theme)));
}

/** 쪽 나누기(원본 그대로): 끊어도 되는 곳 중 쪽 높이 안에서 가장 아래, 단 쪽의 30% 넘게 채운 곳. 없으면 쪽 높이에서 자름 */
export function pageCuts(H: number, cuts: number[], pageH = PAGE_H, topPad = TOP_PAD): [number, number][] {
  const pages: [number, number][] = [];
  let start = 0;
  while (start < H - 2) {
    const room = pages.length ? pageH - topPad : pageH;
    if (H - start <= room) { pages.push([start, H]); break; }
    const ok = cuts.filter((y) => y > start + room * 0.3 && y <= start + room);
    const end = ok.length ? ok[ok.length - 1] : start + room;
    pages.push([start, end]); start = end;
  }
  return pages;
}

const loadImg = async (url: string): Promise<HTMLImageElement> => { const img = new Image(); img.src = url; await img.decode(); return img; };

/** PDF로 저장(A4 여러 쪽). 돌려줌 = 쪽 수 */
export async function savePaperPdf(t: TemplateResult, theme: Theme, base: string): Promise<number> {
  return await onStage(t, theme, async (el, css) => {
    const H = el.offsetHeight, top = el.getBoundingClientRect().top;
    const cuts = [...el.querySelectorAll(CUTS)].map((e) => Math.round(e.getBoundingClientRect().top - top)).filter((y) => y > 0).sort((a, b) => a - b);
    const pages = pageCuts(H, cuts);
    const bg = THEME_BG[theme], jpgs: Uint8Array[] = [];
    const host = el.parentElement!;
    for (const [i, [y0, y1]] of pages.entries()) {
      const box = document.createElement("div");
      box.style.cssText = `width:${PAGE_W}px;height:${y1 - y0}px;overflow:hidden;background:${bg}`;
      const inner = el.cloneNode(true) as HTMLElement;
      inner.style.marginTop = `${-y0}px`;
      box.appendChild(inner); host.appendChild(box);
      try {
        const img = await loadImg(await pngOf(box, css, theme, SCALE));
        const cv = document.createElement("canvas");
        cv.width = PAGE_W * SCALE; cv.height = PAGE_H * SCALE;
        const g = cv.getContext("2d")!;
        g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, (i ? TOP_PAD : 0) * SCALE);
        g.fillStyle = theme === "dark" ? "rgb(140,140,140)" : "rgb(150,150,150)";
        g.font = `${Math.round(10.7 * SCALE)}px sans-serif`; g.textAlign = "right";
        g.fillText(`${i + 1} / ${pages.length}`, Math.round(PAGE_W * 200 / 210) * SCALE, Math.round(PAGE_H * 291 / 297) * SCALE);
        jpgs.push(await jpegOf(cv));
      } finally { box.remove(); }
    }
    download(pdfOfJpegs(jpgs), safeName(`${base}_${THEME_NAME[theme]}.pdf`), "application/pdf");
    return pages.length;
  });
}
