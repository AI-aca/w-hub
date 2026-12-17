// 문제은행 그림·소리 파일: 비공개 저장소 bank-media(처음 쓸 때 서버가 비공개로 만든다 — lib/storage.ts ensureBucket) + 줄(bank.media).
// 올리기는 다른 영역과 같은 세 걸음: ① bankMediaUploadUrl(위치·올릴 주소) → ② 브라우저가 저장소에 바로 올림 → ③ bankMediaAdd(서버가 내려받아
// 크기·머리 바이트(종류)·sha256 을 재고 줄을 넣음). 보기는 서버가 권한을 본 뒤 10분 주소로만(bankMediaUrl).
// 원본은 구글 드라이브 '이미지창고·오디오창고'에 링크 보기 권한으로 두었다(대조표 55번 7-1). W-HUB 는 주소만 알아서는 받을 수 없게 한다.
import { db } from "./db.ts";
import { log } from "./audit.ts";
import { BANK } from "./bank_data.ts";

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
const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav", "audio/ogg": "ogg",
};
/** 저장소 위치: '<작업공간>/<시험지>/<종류>/<시각>_<난수12>.<확장자>' (서버가 만든 모양만 받음 — 사람 이름·파일 이름이 위치에 들어가지 않게) */
export const MEDIA_PATH_RE = /^[a-z0-9_-]{1,20}\/\d{1,12}\/(image|audio)\/\d{10,16}_[0-9a-f]{12}\.(png|jpg|gif|webp|mp3|m4a|wav|ogg)$/;
export function mediaPath(ws: string, paperId: number, kind: "image" | "audio", mime: string): string {
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => x.toString(16).padStart(2, "0")).join("");
  return `${ws}/${paperId}/${kind}/${Date.now()}_${rnd}.${EXT[mime]}`;
}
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

/** 줄 넣기(같은 위치를 다시 넣으면 = 응답만 끊긴 경우, 새 줄 없이 앞 줄 번호) */
export async function registerMedia(ws: string, by: string, p: { paper_id: number; kind: string; path: string; mime: string; bytes: number; sha256: string; file_name: string }) {
  return await db(async (tx) => {
    const [had] = await tx`select id::int as id from bank.media where storage_path = ${p.path}`;
    if (had) return { id: had.id as number, again: true };
    const [r] = await tx`insert into bank.media (workspace_id, paper_id, kind, storage_path, mime, bytes, sha256, file_name, created_by)
      values (${ws}, ${p.paper_id}, ${p.kind}, ${p.path}, ${p.mime}, ${p.bytes}, ${p.sha256}, ${p.file_name}, ${by})
      on conflict (storage_path) do nothing returning id::int as id`;
    if (!r) {
      const [x] = await tx`select id::int as id from bank.media where storage_path = ${p.path}`;
      return { id: x.id as number, again: true };
    }
    await log(tx, by, "문제은행 파일 올리기", { id: r.id, paper_id: p.paper_id, kind: p.kind, bytes: p.bytes }, ws, BANK);
    return { id: r.id as number, again: false };
  });
}
