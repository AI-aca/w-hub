// 문항·묶음 창의 그림·듣기 파일 칸: 고르기 → 서버가 정한 위치로 바로 올리기(비공개 저장소) → 등록 → 미리보기.
// 서버: bankMediaUploadUrl(올릴 주소) → 브라우저가 PUT → bankMediaAdd(머리 바이트로 종류 확인·등록). 보기 주소는 bankMediaUrl(10분).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, putFile } from "../../../shared/core/api";
import { filePick } from "../../../shared/ui/file_pick";
import { errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { type Media, needUrls, S } from "./state";

const ACCEPT = { image: "image/png,image/jpeg,image/gif,image/webp", audio: "audio/mpeg,audio/mp4,audio/wav,audio/x-wav,audio/ogg" } as const;
const MAX = 30 * 1024 * 1024;
const MIME_FIX: Record<string, string> = { "audio/x-wav": "audio/wav", "audio/mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4" };

/** 파일 하나를 올려 등록하고 번호를 돌려준다(실패하면 알리고 null) */
export async function uploadMedia(paperId: number, kind: "image" | "audio", file: File): Promise<number | null> {
  const mime = MIME_FIX[file.type] ?? file.type;
  if (!(ACCEPT[kind] as string).split(",").includes(mime)) { toast(kind === "image" ? "그림은 PNG·JPG·GIF·WEBP 만 올릴 수 있습니다." : "소리는 MP3·M4A·WAV·OGG 만 올릴 수 있습니다.", "bad"); return null; }
  if (file.size > MAX) { toast("파일이 30MB 보다 큽니다. 줄여서 다시 올려 주세요.", "bad"); return null; }
  try {
    const u = await api<{ url: string; path: string }>("bankMediaUploadUrl", { paper_id: paperId, kind, mime, size: file.size });
    await putFile(u.url, new File([file], file.name, { type: mime }));
    const r = await api<{ id: number }>("bankMediaAdd", { paper_id: paperId, kind, path: u.path, file_name: file.name.slice(0, 200) });
    const m: Media = { id: r.id, kind, mime, bytes: file.size, file_name: file.name };
    if (S.parts && !S.parts.media.some((x) => x.id === r.id)) S.parts.media.push(m);
    S.urls.delete(r.id);
    return r.id;
  } catch (e) {
    toast(errMsg(e), "bad");
    return null;
  }
}

/** 파일 칸 하나: 지금 파일(미리보기·이름) + [고르기]·[빼기]. 빼도 올린 파일은 남는다(다른 문항·복사본이 같은 파일을 가리킬 수 있음) */
export function mediaField(app: App, o: { paperId: number; kind: "image" | "audio"; label: string; id: number | null; disabled: boolean; set: (id: number | null) => void; redraw: () => void }): TemplateResult {
  const m = o.id ? S.parts?.media.find((x) => x.id === o.id) : undefined;
  const url = o.id ? S.urls.get(o.id) : undefined;
  if (o.id && !url) void needUrls(app, [o.id], o.redraw);
  return html`<div class="fld full diag-media"><span>${o.label}</span>
    ${o.id ? html`<div class="diag-media-now">
      ${o.kind === "image" ? (url ? html`<img src=${url} alt=${m?.file_name ?? o.label}>` : html`<span class="note">불러오는 중…</span>`)
        : url ? html`<audio controls preload="none" src=${url}></audio>` : html`<span class="note">불러오는 중…</span>`}
      <span class="note">${m?.file_name ?? ""}</span></div>` : html`<span class="note">없음</span>`}
    <div class="diag-media-act">${filePick({ name: `${o.label} 파일`, label: o.id ? "다른 파일 고르기" : "파일 고르기", accept: ACCEPT[o.kind], disabled: o.disabled,
      hint: o.kind === "image" ? "PNG·JPG·GIF·WEBP, 30MB 까지" : "MP3·M4A·WAV·OGG, 30MB 까지",
      onFiles: async (fs) => { const id = await uploadMedia(o.paperId, o.kind, fs[0]); if (id) o.set(id); o.redraw(); } })}
      ${o.id && !o.disabled ? html`<button type="button" class="btn sm" @click=${() => { o.set(null); o.redraw(); }}>빼기</button>` : nothing}</div></div>`;
}
