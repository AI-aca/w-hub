// 온라인 진단 › 문항 관리의 그림·소리 파일(비공개 저장소 bank-media). 세 걸음은 lib/bank_media.ts 머리 주석.
// 권한: 올리기 = 문제은행 편집 · 보기 주소 = 문제은행·성적 온라인 진단 보기(8-B 응시·채점 화면도 같은 동작을 쓴다).
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn, str } from "../../lib/util.ts";
import { download, ensureBucket, fileSize, safePath, sha256Bytes, signUpload, signView } from "../../lib/storage.ts";
import { BANK, oneOf, paperOf, VIEW_AREAS } from "../../lib/bank_data.ts";
import { extOf, KIND_MIME, MEDIA_BUCKET, MEDIA_PATH_RE, mediaPath, registerMedia, sniff, VIEW_SECONDS } from "../../lib/bank_media.ts";

const KINDS = ["image", "audio"] as const;
const MB = Math.round(MEDIA_BUCKET.maxBytes / 1024 / 1024);
/** 보이는 파일 이름(경로 글자·못 쓰는 글자 빼고 200자까지) */
const nameIn = (v: unknown): string => str(v, 200).replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim();

export default [
  /** 올릴 위치·주소: { paper_id, kind, mime, size } */
  defineAction({
    name: "bankMediaUploadUrl", who: { area: BANK, need: "editor" },
    run: async ({ tx, ws, body: b }) => {
      const p = await paperOf(tx, ws, b.paper_id);
      const kind = oneOf(b.kind, KINDS, "파일 종류");
      const mime = String(b.mime ?? "");
      if (!KIND_MIME[kind].includes(mime)) fail(kind === "image" ? "그림은 PNG·JPG·GIF·WebP 파일만 올릴 수 있습니다." : "소리는 MP3·M4A·WAV·OGG 파일만 올릴 수 있습니다.");
      const size = Number(b.size);
      if (!Number.isFinite(size) || size <= 0) fail("파일을 고르세요.");
      if (size > MEDIA_BUCKET.maxBytes) fail(`파일이 ${MB}MB를 넘습니다. 용량을 줄여 주세요.`);
      return { path: mediaPath(ws, p.id, kind, mime) };
    },
    after: async (prep) => {
      const p = prep as { path: string };
      await ensureBucket(MEDIA_BUCKET);
      return { ok: true, path: p.path, url: await signUpload(MEDIA_BUCKET.id, p.path) };
    },
  }),

  /** 올린 파일 등록: { paper_id, kind, path, file_name } → { id } (같은 위치를 다시 보내면 앞 번호, again) */
  defineAction({
    name: "bankMediaAdd", who: { area: BANK, need: "editor" },
    run: async ({ tx, ws, body: b }) => {
      const p = await paperOf(tx, ws, b.paper_id);
      const kind = oneOf(b.kind, KINDS, "파일 종류");
      const path = str(b.path, 300);
      if (!safePath(path) || !MEDIA_PATH_RE.test(path) || !path.startsWith(`${ws}/${p.id}/${kind}/`)) fail("파일 위치가 올바르지 않습니다. 다시 올려 주세요.");
      return { paper_id: p.id, kind, path, file_name: nameIn(b.file_name) };
    },
    after: async (prep, { ws, me }) => {
      const p = prep as { paper_id: number; kind: "image" | "audio"; path: string; file_name: string };
      const size = await fileSize(MEDIA_BUCKET.id, p.path);
      if (size == null) fail("올린 파일을 찾지 못했습니다. 다시 올려 주세요.", 404, "not_found");
      if (size! > MEDIA_BUCKET.maxBytes) fail(`파일이 ${MB}MB를 넘습니다. 용량을 줄여 주세요.`);
      const bytes = await download(MEDIA_BUCKET.id, p.path, MEDIA_BUCKET.maxBytes);
      const mime = sniff(bytes);
      if (!KIND_MIME[p.kind].includes(mime) || extOf(mime) !== p.path.split(".").pop()) {
        fail(p.kind === "image" ? "그림 파일이 아닙니다(PNG·JPG·GIF·WebP 만). 파일을 확인해 주세요." : "소리 파일이 아닙니다(MP3·M4A·WAV·OGG 만). 파일을 확인해 주세요.");
      }
      const r = await registerMedia(ws, me.email, { ...p, mime, bytes: bytes.length, sha256: await sha256Bytes(bytes) });
      return { ok: true, ...r };
    },
  }),

  /** 보기 주소(10분): { ids: [파일 번호…] } → { urls: { 번호: 주소 }, seconds }. 이 작업공간 파일만, 한 번에 60개까지 */
  defineAction({
    name: "bankMediaUrl", who: { area: VIEW_AREAS, need: "viewer" },
    run: async ({ tx, ws, body: b }) => {
      if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 60) fail("파일을 1개부터 60개까지 고르세요.");
      const ids = [...new Set((b.ids as unknown[]).map((x) => numIn(x, "파일 번호")))];
      const rows = await tx`select id::int as id, storage_path from bank.media where workspace_id = ${ws} and id = any(${ids}::bigint[])`;
      if (rows.length !== ids.length) fail("없는 파일이 있습니다. 새로 불러온 뒤 다시 하세요.", 404, "not_found");
      return rows.map((r) => ({ id: r.id as number, path: r.storage_path as string }));
    },
    after: async (prep) => {
      const list = prep as { id: number; path: string }[];
      const urls: Record<number, string> = {};
      for (const m of list) urls[m.id] = await signView(MEDIA_BUCKET.id, m.path, VIEW_SECONDS);
      return { ok: true, urls, seconds: VIEW_SECONDS };
    },
  }),
];
