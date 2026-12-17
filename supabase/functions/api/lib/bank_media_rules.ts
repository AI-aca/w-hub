// 문제은행 그림·소리 파일의 받는 규칙(크기 한도·종류·머리 바이트로 본 실제 종류). DB·저장소에 닿지 않는 순수 조각.
// 서버(lib/bank_media.ts — 화면에서 올릴 때)와 옛 진단 미디어 옮기기(tools/migrate/diag_media.ts)가 같은 규칙을 쓰게 한 곳에 둔다.
export const MEDIA_BUCKET = {
  id: "bank-media",
  maxBytes: 30 * 1024 * 1024,
  mime: ["image/png", "image/jpeg", "image/gif", "image/webp", "audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg"],
};
export const VIEW_SECONDS = 600;
export const KIND_MIME: Record<"image" | "audio", string[]> = {
  image: ["image/png", "image/jpeg", "image/gif", "image/webp"],
  audio: ["audio/mpeg", "audio/mp4", "audio/wav", "audio/ogg"],
};
export const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav", "audio/ogg": "ogg",
};
export const extOf = (mime: string): string => EXT[mime] ?? "";

/** 머리 바이트로 본 실제 종류(모르면 ""). 화면이 알린 종류와 다르면 받지 않는다 */
export function sniff(b: Uint8Array): string {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b.length >= 8 && b[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (at(0, "GIF8")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(0, "RIFF") && at(8, "WAVE")) return "audio/wav";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "ID3") || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (at(4, "ftyp")) return "audio/mp4";
  return "";
}

