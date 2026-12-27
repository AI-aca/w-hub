// 문항·묶음 창의 그림·듣기 파일 칸: 고르기 → 서버가 정한 위치로 바로 올리기(비공개 저장소) → 등록 → 미리보기.
// 서버: bankMediaUploadUrl(올릴 주소) → 브라우저가 PUT → bankMediaAdd(머리 바이트로 종류 확인·등록). 보기 주소는 bankMediaUrl(10분).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, putFile } from "../../../shared/core/api";
import { filePick } from "../../../shared/ui/file_pick";
import { errMsg, savingLeave, toast } from "../../../shared/ui/ui";
import type { Leave } from "../../../shared/ui/dialog";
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

/** 이 창에서 지금 올리는 중인 파일 칸 이름들. 하나라도 있으면 창의 저장 단추를 막는다 — 다 올라가기 전에 저장하면 '저장했습니다'인데 파일이 빠졌다(고칠 것 35번) */
export type Uploading = Set<string>;
/** 저장 단추 줄의 알림(왜 저장이 막혔는지) */
export const upNote = (up: Uploading): TemplateResult | typeof nothing => up.size ? html`<span class="note" role="status" data-testid="diag-uploading">파일을 올리는 중입니다. 다 올라가면 저장할 수 있습니다.</span>` : nothing;
/** 저장하는 창의 닫기 물음 + 올리는 중에 닫으면 그 파일이 붙지 않는다고 묻기 */
export const upLeave = (up: Uploading, busy: () => boolean): Leave => (how) => (up.size
  ? { msg: `파일을 올리는 중입니다. 지금 ${how === "close" ? "닫으면" : "옮기면"} 이 파일은 붙지 않습니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : savingLeave(busy)(how));

/** 파일 칸 하나: 지금 파일(미리보기·이름) + [고르기]·[빼기]. 빼도 올린 파일은 남는다(다른 문항·복사본이 같은 파일을 가리킬 수 있음) */
export function mediaField(app: App, o: { paperId: number; kind: "image" | "audio"; label: string; id: number | null; disabled: boolean; up: Uploading; set: (id: number | null) => void; redraw: () => void }): TemplateResult {
  const m = o.id ? S.parts?.media.find((x) => x.id === o.id) : undefined;
  const url = o.id ? S.urls.get(o.id) : undefined;
  if (o.id && !url) void needUrls(app, [o.id], o.redraw);
  const ing = o.up.has(o.label), off = o.disabled || ing;
  return html`<div class="fld full diag-media"><span>${o.label}</span>
    ${o.id ? html`<div class="diag-media-now">
      ${o.kind === "image" ? (url ? html`<img src=${url} alt=${m?.file_name ?? o.label}>` : html`<span class="note">불러오는 중…</span>`)
        : url ? html`<audio controls preload="none" src=${url}></audio>` : html`<span class="note">불러오는 중…</span>`}
      <span class="note">${m?.file_name ?? ""}</span></div>` : ing ? nothing : html`<span class="note">없음</span>`}
    ${ing ? html`<span class="note" role="status">올리는 중…</span>` : nothing}
    <div class="diag-media-act">${filePick({ name: `${o.label} 파일`, label: o.id ? "다른 파일 고르기" : "파일 고르기", accept: ACCEPT[o.kind], disabled: off,
      hint: o.kind === "image" ? "PNG·JPG·GIF·WEBP, 30MB 까지" : "MP3·M4A·WAV·OGG, 30MB 까지",
      onFiles: async (fs) => {
        o.up.add(o.label); o.redraw();
        try { const id = await uploadMedia(o.paperId, o.kind, fs[0]); if (id) o.set(id); } finally { o.up.delete(o.label); o.redraw(); }
      } })}
      ${o.id && !off ? html`<button type="button" class="btn sm" @click=${() => { o.set(null); o.redraw(); }}>빼기</button>` : nothing}</div></div>`;
}
