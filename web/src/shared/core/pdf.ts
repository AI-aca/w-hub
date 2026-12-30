// 화면 조각 → 그림 → PDF(외부 도구 없이, Q-12 '라이브러리는 저장소에 포함'). 원본은 html-to-image + jsPDF 를 CDN 에서 받아 썼다.
//   pageImage: 조각을 SVG foreignObject 에 넣어 그림(canvas)으로 그린다. 모양은 넘겨준 CSS 글자만 쓴다(조각 안 그림은 data: 주소여야 함).
//              글꼴은 컴퓨터에 있는 글꼴로 그린다(웹 글꼴은 그림 안에서 받지 않음).
//   pdfOfJpegs: JPEG 그림을 A4 한 쪽에 하나씩 꽉 채운 PDF 파일 내용을 만든다.

/** el 을 width × height(px) 그림으로. scale = 해상도 배수(원본 pixelRatio 2) */
export async function pageImage(el: HTMLElement, css: string, width: number, height: number, scale = 2): Promise<HTMLCanvasElement> {
  const xhtml = new XMLSerializer().serializeToString(el);
  // lang="ko": 한글 글꼴(font_kr)은 한국어 글에서 띄어쓰기를 더 넓은 글자로 바꾼다. 그림 안은 화면의 <html lang>을 물려받지 않아, 빼면 저장한 그림만 띄어쓰기가 좁아지고 줄이 다르게 꺾일 수 있다
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" lang="ko" style="width:${width}px;height:${height}px;background:#fff"><style>${css.replace(/</g, "\\3c ")}</style>${xhtml}</div></foreignObject></svg>`;
  // data: 주소로 넣는다(blob: 주소로 넣은 foreignObject 그림은 브라우저가 '오염된 그림'으로 보고 JPEG 로 꺼내지 못하게 막는다)
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const cv = document.createElement("canvas");
  cv.width = width * scale; cv.height = height * scale;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

/** canvas → JPEG 바이트 */
export async function jpegOf(cv: HTMLCanvasElement, quality = 0.92): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("그림을 만들지 못했습니다.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** JPEG 크기(가로·세로 px)를 파일 머리에서 읽는다 */
function jpegSize(b: Uint8Array): { w: number; h: number } {
  let p = 2;
  while (p < b.length) {
    if (b[p] !== 0xff) break;
    const m = b[p + 1], len = (b[p + 2] << 8) | b[p + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[p + 5] << 8) | b[p + 6], w: (b[p + 7] << 8) | b[p + 8] };
    p += 2 + len;
  }
  throw new Error("JPEG 크기를 읽지 못했습니다.");
}

/** JPEG 여러 장 → A4 PDF(한 쪽에 한 장, 여백 없이 꽉 채움). land = 쪽마다 가로 종이인지(없으면 모두 세로) */
export function pdfOfJpegs(pages: Uint8Array[], land: boolean[] = []): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offs: number[] = [];
  let len = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n: number, body: () => void) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  const size = (i: number) => (land[i] ? [841.89, 595.28] : [595.28, 841.89]); // A4(pt)
  const n = pages.length;
  put("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  pages.forEach((jpg, i) => {
    const pg = 3 + i * 3, im = pg + 1, ct = pg + 2, { w, h } = jpegSize(jpg), [W, H] = size(i);
    obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
    obj(im, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); put(jpg); put("\nendstream"); });
    const c = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(ct, () => put(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`));
  });
  const xref = len, total = 3 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let k = 1; k < total; k++) put(`${String(offs[k]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}

let lastUrl = "";
/** 파일 내려받기(브라우저 저장). 직전 주소는 다음 내려받기 때 거둔다(타이머 없이) */
export function download(bytes: Uint8Array, filename: string, type: string): void {
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  const url = lastUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
}
/** 파일 이름에 못 쓰는 글자 바꾸기(원본 safeName L389) */
export const safeName = (s: string): string => String(s).replace(/[\\/:*?"<>|]/g, "_");
