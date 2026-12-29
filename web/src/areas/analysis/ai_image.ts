// 시험지 사진·PDF 올려 분석(항목 150) — 브라우저에서 쪽 그림 만들기. 서버는 그림을 만들거나 돌리지 않는다(lib/exam_ai_store.ts).
//   JPG·PNG 는 createImageBitmap(imageOrientation from-image)으로 사진의 EXIF 방향을 반영해 읽고, 사람이 고른 90° 돌림을 더해
//   쪽 그림(긴 변 PAGE_PX 2400px, JPEG 0.9)·작은 그림(긴 변 THUMB_PX 768px — ① 쪽 방향 확인에 씀. 360px 에서는 손글씨가 많은 누운·뒤집힌 쪽 방향을 자주 틀림: 실제 AI 시험 360px 23/32 · 768px 30/32)을 JPEG 로 만든다. PDF 는 브라우저가 쪽마다 pdf.js 로 그려 같은 쪽 그림으로 만든다(ai_pdfpage.ts renderPdf — 총괄 결정 2).
//   해상도(PAGE_PX 2400, 총괄 결정 2 — 작은 글자·아래첨자): A4 긴 변 297mm 를 2400px 로 그리면 약 205dpi.
//     본문 9pt(약 3.2mm) 글자 높이 ≈ 26px, 아래첨자(본문의 약 60%) ≈ 15px — 읽힌다. 2000px(약 170dpi)이면 아래첨자 ≈ 13px 로 경계.
//     더 키우면(3000px↑) 올리는 크기·AI 그림 토큰만 늘고 읽기는 거의 나아지지 않는다. 휴대폰 사진도 같은 크기로 맞춘다.
//   MAIN_PX 2000 은 옛 스캔 PDF 바로 분석의 문항 그림 자르기(ai_pdfpage.ts pdfCropper — 그때 AI 가 본 쪽 크기)에만 남긴다.
//   회전 보정(서버 상태 rotate): 서버가 준 보기 주소의 본 그림을 <img>(crossOrigin)로 읽어 돌린 뒤 같은 모양으로 올린다(fetch 는 api.ts 만).

import { after } from "../../shared/ui/ui";
export const MAIN_PX = 2000, PAGE_PX = 2400, THUMB_PX = 768;
export type Deg = 0 | 90 | 180 | 270;

/** 그림 원본(비트맵 또는 img) + 돌림 → JPEG 바이트(긴 변 maxPx 까지 줄임) */
async function toJpeg(src: CanvasImageSource & { width: number; height: number }, deg: Deg, maxPx: number, quality = 0.85): Promise<{ blob: Blob; w: number; h: number }> {
  const scale = Math.min(1, maxPx / Math.max(src.width, src.height));
  const sw = Math.max(1, Math.round(src.width * scale)), sh = Math.max(1, Math.round(src.height * scale));
  const side = deg === 90 || deg === 270;
  const c = document.createElement("canvas");
  c.width = side ? sh : sw; c.height = side ? sw : sh;
  const g = c.getContext("2d");
  if (!g) throw new Error("이 브라우저에서는 그림을 만들 수 없습니다. 최신 크롬이나 엣지로 열어 주세요.");
  g.fillStyle = "white"; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2);
  g.rotate((deg * Math.PI) / 180);
  g.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("쪽 그림을 만들지 못했습니다.");
  return { blob, w: c.width, h: c.height };
}

/** 고른 사진 파일 하나를 읽는다(EXIF 방향 반영) */
export async function readImage(f: File): Promise<ImageBitmap> {
  try { return await createImageBitmap(f, { imageOrientation: "from-image" }); } catch {
    throw new Error(`${f.name}: 그림을 읽지 못했습니다. JPG·PNG 파일인지 확인해 주세요.`);
  }
}

export interface PageImages { main: Blob; thumb: Blob; w: number; h: number; thumbUrl: string }
/** 쪽 하나(사진·PDF 를 그린 쪽 + 사람이 고른 돌림) → 본 그림·작은 그림 */
export async function pageImages(bmp: CanvasImageSource & { width: number; height: number }, deg: Deg): Promise<PageImages> {
  const m = await toJpeg(bmp, deg, PAGE_PX, 0.9), t = await toJpeg(bmp, deg, THUMB_PX, 0.8);
  return { main: m.blob, thumb: t.blob, w: m.w, h: m.h, thumbUrl: URL.createObjectURL(t.blob) };
}

/** 그림 하나를 받는 데 기다리는 한도(이보다 오래 걸리면 그 그림은 못 받은 것으로 — 한글 파일 만들기가 멈춘 채 남지 않게, 검수 Rv267Cp7) */
const IMG_WAIT_MS = 30_000;
/** 보기 주소의 그림을 읽는다(저장소가 CORS 를 허용 — Supabase Storage·시험의 가짜 저장소) */
function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    const stop = after(IMG_WAIT_MS, () => { im.src = ""; rej(new Error("쪽 그림을 받는 데 너무 오래 걸립니다. 인터넷 연결을 확인해 주세요.")); });
    im.crossOrigin = "anonymous";
    im.onload = () => { stop(); res(im); };
    im.onerror = () => { stop(); rej(new Error("쪽 그림을 받지 못했습니다. 인터넷 연결을 확인해 주세요.")); };
    im.src = url;
  });
}
/** 회전 보정: 보기 주소의 본 그림을 deg 만큼 돌린 JPEG */
export async function rotatedFromUrl(url: string, deg: Deg): Promise<Blob> {
  const im = await loadImg(url);
  return (await toJpeg(im, deg, PAGE_PX, 0.9)).blob;
}

/** 한글 파일 문항 그림: 보기 주소의 쪽 그림에서 box([위, 왼쪽, 아래, 오른쪽], 0~1000 비율) 영역을 잘라 PNG 바이트로(긴 변 maxPx 까지 줄임, scale = 줄인 비율).
 *  위치 검사(0~1000 밖·0.5% 보다 좁음은 넣지 않음)는 서버 lib/exam_ai_fig.ts boxOf 가 한다 */
export async function cropPng(url: string, box: readonly number[], maxPx = 1600): Promise<Cropped> {
  const im = await loadImg(url);
  return cropFrom(im, im.naturalWidth || im.width, im.naturalHeight || im.height, box, maxPx);
}
export interface Cropped { png: Uint8Array; w: number; h: number; scale: number }
/** 그려 둔 쪽(그림·Canvas, 픽셀 W×H)에서 box 영역을 PNG 로 — 쪽 그림(cropPng)과 스캔 PDF 쪽(ai_pdfpage.ts)이 같이 쓴다 */
export async function cropFrom(im: CanvasImageSource, W: number, H: number, box: readonly number[], maxPx = 1600): Promise<Cropped> {
  const [t, l, b, r] = box.map((v) => Math.min(1000, Math.max(0, v)));
  const sx = Math.min(W - 1, Math.floor((l / 1000) * W)), sy = Math.min(H - 1, Math.floor((t / 1000) * H));
  const sw = Math.max(1, Math.min(W - sx, Math.ceil((r / 1000) * W) - sx)), sh = Math.max(1, Math.min(H - sy, Math.ceil((b / 1000) * H) - sy));
  const scale = Math.min(1, maxPx / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
  const g = c.getContext("2d");
  if (!g) throw new Error("이 브라우저에서는 그림을 만들 수 없습니다. 최신 크롬이나 엣지로 열어 주세요.");
  g.fillStyle = "white"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
  if (!blob) throw new Error("문항 그림을 만들지 못했습니다.");
  return { png: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height, scale: c.width / sw };
}

export const asFile = (b: Blob, name: string): File => new File([b], name, { type: b.type || "image/jpeg" });
export const kindOf = (f: File): "jpg" | "png" | "pdf" | "" =>
  /\.pdf$/i.test(f.name) || f.type === "application/pdf" ? "pdf" : /\.png$/i.test(f.name) || f.type === "image/png" ? "png" : /\.jpe?g$/i.test(f.name) || f.type === "image/jpeg" ? "jpg" : "";
