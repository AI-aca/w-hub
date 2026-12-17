// 시험지 AI 분석(항목 150) — 파일 저장소 규칙. 저장소(버킷)는 비공개 exam-papers 하나, 서버가 처음 쓸 때 만든다(lib/storage.ts ensureBucket).
//   브라우저는 서버가 준 짧은 올리기 주소로만 올리고(서버 함수 1MB 한도를 거치지 않음), 보기는 서버가 권한을 본 뒤 10분짜리 주소로만 준다.
//   위치는 서버가 정한다(학교·사람 이름이 위치에 들어가지 않게): {작업공간}/{분석 번호}/src/{순서}.{pdf|jpg|png}
//     쪽 그림: …/page/{쪽 순서}_t.jpg(검사용 작은 그림) · …/page/{쪽 순서}.jpg(본 그림) · …/page/{쪽 순서}_r.jpg(회전 보정 그림)
//   쪽 그림은 브라우저가 만든 JPEG 이다(PDF·JPG·PNG 를 브라우저가 쪽마다 그려 올림 — 서버는 그림을 만들거나 돌리지 않는다).
//   예외: 스캔 PDF 바로 분석(아래 PDF_DIRECT_MAX) — 쪽 그림 없이 PDF 원본만 올리고 AI 가 PDF 를 직접 읽는다.
import { type BucketRule, download, fileSize, safePath, signUpload, signView } from "./storage.ts";
import { fail } from "./util.ts";

/** 원본 파일 한 개 한도 30MB(쪽 그림도 같은 저장소 — 쪽 그림은 아래 PAGE_MAX 로 서버가 따로 본다) */
export const EXAM_BUCKET: BucketRule = { id: "exam-papers", maxBytes: 30 * 1024 * 1024, mime: ["application/pdf", "image/jpeg", "image/png"] };
/** 쪽 그림 한 장 한도(AI 에 보내는 그림) */
export const PAGE_MAX = 8 * 1024 * 1024;
/** 보기 주소 유효 시간(초) */
export const VIEW_SECONDS = 600;
export const FILE_KINDS = ["pdf", "jpg", "png"] as const;
export type FileKind = typeof FILE_KINDS[number];
export const MAX_FILES = 20, MAX_PAGES = 60;

const base = (ws: string, runId: number) => `${ws}/${runId}`;
export const srcPath = (ws: string, runId: number, seq: number, kind: FileKind) => `${base(ws, runId)}/src/${seq}.${kind}`;
export const thumbPath = (ws: string, runId: number, seq: number) => `${base(ws, runId)}/page/${seq}_t.jpg`;
export const imagePath = (ws: string, runId: number, seq: number) => `${base(ws, runId)}/page/${seq}.jpg`;
export const fixedPath = (ws: string, runId: number, seq: number) => `${base(ws, runId)}/page/${seq}_r.jpg`;
/** 이 분석의 위치인지(작업공간·분석 번호 아래, 안전한 글자만) */
export const ownPath = (ws: string, runId: number, p: string): boolean => safePath(p) && p.startsWith(`${base(ws, runId)}/`);

/** 올릴 주소 여러 개(위치 순서대로) */
export async function signUploads(paths: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const p of paths) out.push(await signUpload(EXAM_BUCKET.id, p));
  return out;
}

/** 보기 주소(10분) */
export const viewUrl = (p: string): Promise<string> => signView(EXAM_BUCKET.id, p, VIEW_SECONDS);

/** 올렸어야 할 파일이 모두 있는지. 돌려줌 = 위치 → 크기(없으면 missing 에 위치) */
export async function checkUploaded(paths: string[], max: number): Promise<{ sizes: Map<string, number>; missing: string[]; tooBig: string[] }> {
  const sizes = new Map<string, number>(), missing: string[] = [], tooBig: string[] = [];
  for (const p of paths) {
    const n = await fileSize(EXAM_BUCKET.id, p);
    if (n == null || n <= 0) missing.push(p);
    else if (n > max) tooBig.push(p);
    else sizes.set(p, n);
  }
  return { sizes, missing, tooBig };
}

/** PDF 머리: '%PDF-' 다섯 바이트가 파일 앞 1024바이트 안에서 시작해 끝나야 한다(PDF 규격이 머리 앞 쓰레기 바이트를 1024 안에서 허용 — 글자로 바꾸지 않고 바이트로 본다) */
export const PDF_HEAD_WITHIN = 1024;
export function pdfHeadOk(b: Uint8Array): boolean {
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  for (let i = 0; i + sig.length <= Math.min(b.length, PDF_HEAD_WITHIN); i++) if (sig.every((c, k) => b[i + k] === c)) return true;
  return false;
}
const NOT_PDF = "올린 파일이 PDF가 아닙니다. 시험지 PDF 파일을 다시 올려 주세요.";
/** 내용이 정말 PDF 인지(pdfHeadOk) — 저장소 형식 제한은 브라우저가 보낸 표시만 보므로 서버가 확인한다 */
export async function assertPdf(p: string): Promise<void> {
  const buf = await download(EXAM_BUCKET.id, p, EXAM_BUCKET.maxBytes);
  if (!pdfHeadOk(buf)) fail(NOT_PDF);
}

/** 스캔 PDF 바로 분석(쪽 그림 없이 PDF 원본을 AI 에 그대로 — application/pdf): 시작 때 쪽 그림(pages)을 보내지 않고 파일이 모두 PDF 면 이 방식.
 *  ① 쪽 방향은 건너뛰고(AI 가 PDF 쪽을 스스로 읽음) ② 에서 PDF 하나에 쪽 배열을 받아 쪽 줄을 만든다.
 *  그런 쪽 줄의 그림 위치(thumb·image)는 PDF 원본 위치를 그대로 적는다(쪽 그림이 따로 없다는 표시 — directPage). AI 요청 한 번에 실을 수 있는 크기 한도 안이어야 한다 */
export const PDF_DIRECT_MAX = 18 * 1024 * 1024;
export const directPage = (imagePath: string): boolean => /\/src\/\d+\.pdf$/.test(imagePath);

/** PDF 원본 내려받기(바로 분석용 — 크기 한도·'%PDF-' 머리 확인) */
export async function pdfFile(p: string): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await download(EXAM_BUCKET.id, p, PDF_DIRECT_MAX);
  if (!pdfHeadOk(buf)) fail(NOT_PDF);
  return buf;
}

/** 쪽 그림 내려받기(JPEG 인지 첫 바이트 FF D8 FF 로 확인) */
export async function pageImage(p: string): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await download(EXAM_BUCKET.id, p, PAGE_MAX);
  if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) fail("쪽 그림이 JPEG 가 아닙니다. 시험지를 다시 올려 주세요.");
  return buf;
}
