// 이미지 저장 부품: 화면 조각 → PNG(흰 배경) → 내려받기. 일일보고 카드가 쓴다. 종이로 나가는 것(문항 리포트 · 출제 통계 · 성적표)은 종이를 그대로 찍는 shared/core/pdf 의 pageImage 를 쓴다.
//   외부 도구 없음(SVG foreignObject → canvas). 글꼴은 넘겨준 CSS 에 든 것만 쓴다(한글은 shared/core/font_kr 의 krFontCss). 조각 안 그림은 data: 주소여야 한다.
import { safeName } from "../core/pdf";

/** 파일 이름: 바탕 이름_흰배경.png (못 쓰는 글자는 _) */
export const imageName = (base: string): string => safeName(`${base}_흰배경.png`);

/** 브라우저 캔버스 한도(검수 L-2). 크롬은 한 변 32,767px·넓이 약 2억 6천만 화소, 사파리는 넓이 약 1,670만 화소에서 그림이 빈 채로 나옴 —
 *  가장 좁은 쪽(사파리)에 여유를 두고 한 변 16,384px · 넓이 1,600만 화소까지만 그린다. 넘으면 저장을 막는다 */
export const CANVAS_MAX = { side: 16384, area: 16_000_000 };
/** 화면 크기 w×h(px)를 scale 배로 그릴 수 있는지 */
export const canvasFits = (w: number, h: number, scale = 2): boolean =>
  w * scale <= CANVAS_MAX.side && h * scale <= CANVAS_MAX.side && w * h * scale * scale <= CANVAS_MAX.area;
export const TOO_BIG = "그림이 너무 커서 이 브라우저에서 저장할 수 없습니다. 고르는 범위(묶음·대상)를 줄여 다시 저장해 주세요.";

/** el(화면에 그려진 조각)을 그 크기 그대로 캔버스에 그린다. css = 조각의 모양 글자(글꼴 포함), scale = 배수(원본 2배).
 *  캔버스 한도를 넘으면 그리지 않고 TOO_BIG 오류(빈 그림을 조용히 저장하지 않음) */
async function renderCanvas(el: HTMLElement, css: string, scale: number): Promise<HTMLCanvasElement> {
  const w = Math.ceil(el.offsetWidth), h = Math.ceil(el.offsetHeight);
  if (!canvasFits(w, h, scale)) throw new Error(TOO_BIG);
  const xhtml = new XMLSerializer().serializeToString(el);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" lang="ko" style="width:${w}px;height:${h}px"><style>${css.replace(/</g, "\\3c ")}</style>${xhtml}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); // blob: 주소는 그림을 '오염'으로 보고 꺼내지 못하게 막음(pdf.ts 와 같음)
  await img.decode();
  const cv = document.createElement("canvas");
  cv.width = w * scale; cv.height = h * scale;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}
/** 캔버스 → data: 주소. 브라우저가 한도 때문에 못 그리면 'data:,' 만 돌려주므로 TOO_BIG */
function urlOf(cv: HTMLCanvasElement, type: string, quality?: number): string {
  const url = cv.toDataURL(type, quality);
  if (url.length < 64) throw new Error(TOO_BIG);
  return url;
}

/** el 을 PNG data: 주소로(내려받기용, 원본과 같음) */
export async function pngOf(el: HTMLElement, css: string, scale = 2): Promise<string> {
  return urlOf(await renderCanvas(el, css, scale), "image/png");
}

/** data: 주소 내려받기 */
export function downloadUrl(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
}
