// 입시 › 자소서: 쓰던 글인데 지금 문항 목록에 없는 것 — 창을 연 뒤에 지원학교나 문항이 바뀌면 생긴다(서버는 그 문항으로 저장하지 않음, 409).
//   말없이 사라지지 않게 까닭과 글을 보이고 [복사]해 새 문항에 옮기게 한다. 선생님 편집창(essayedit)과 학생 링크 자소서(stuedit)가 같이 쓴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, toast } from "../../shared/ui/ui";
import { SPLIT_MARK } from "./essaywords";

/** what = 글이 아니라 선생님 피드백이면 "피드백" */
export interface Left { key: string; text: string; what?: string }
const plain = (t: string): string => t.split(SPLIT_MARK).join("\n\n").trim();
/** 지금 문항(items)에 없는 쓰던 글(빈 글은 뺌) */
export const leftOf = (items: readonly { key: string }[], texts: Record<string, string>, what?: string): Left[] =>
  Object.keys(texts).filter((k) => plain(texts[k]) !== "" && !items.some((i) => i.key === k)).map((key) => ({ key, text: plain(texts[key]), what }));

async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast("쓰던 글을 복사했습니다. 새 문항에 붙여 넣으세요.", "ok"); } catch { toast("복사하지 못했습니다. 글을 골라 Ctrl+C 로 복사해 주세요.", "bad"); }
}
/** 상자 하나: 까닭 · 문항마다 쓰던 글 · [복사] [삭제](묻고) */
export function leftBox(list: readonly Left[], drop: (x: Left) => void): TemplateResult | typeof nothing {
  if (!list.length) return nothing;
  return html`<div class="card" role="alert" aria-label="저장하지 못한 글" style="margin-bottom:12px"><div class="cb">
    <p style="margin-top:0"><b>저장하지 못한 글이 있습니다.</b> 이 화면을 연 뒤에 지원학교나 문항이 바뀌어 아래 글을 저장할 문항이 없습니다. 복사해서 새 문항에 붙여 넣으세요.</p>
    ${list.map((x) => { const [school, ...l] = x.key.split("|"); return html`<div style="margin-top:12px">
      <div class="ps-row"><b>[${school}] ${l.join("|")}${x.what ? ` ${x.what}` : ""}</b><span class="sp"></span>
        <button class="btn sm" @click=${() => void copy(x.text)}>복사</button>
        <button class="btn sm bad" @click=${async () => { if (await ask("쓰던 글 삭제", "저장하지 못한 이 글을 삭제하시겠습니까? 되돌릴 수 없습니다.", "삭제")) drop(x); }}>삭제</button></div>
      <div class="ps-read">${x.text}</div></div>`; })}
  </div></div>`;
}
