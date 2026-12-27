// 입시 › 자소서 편집창: 두 선생님이 같은 문항 피드백을 겹쳐 썼을 때(고칠 것 30번, 12-27).
//   피드백은 문항마다 한 줄이라 이전 버전이 남지 않는다 → 덮어쓰기만 하는 단추를 두지 않고, 먼저 저장된 글을 그 자리에 보인 뒤 두 글을 합쳐 저장하거나 그만두게 한다.
//   이 창은 서버에 쓰지 않는다: 합친 글을 돌려주면 essaystate.ts save() 가 '먼저 저장된 글을 본 판'으로 다시 보낸다(그사이 또 저장됐으면 다시 이 창).
import { html } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../shared/ui/textbox";
import { dt, openDialog, ymdhm } from "../../shared/ui/ui";

export interface Clash { key: string; name: string; theirs: string; by: string; at: string | null; mine: string }
/** 처음 채워 두는 합친 글: 먼저 저장된 글 아래에 내 글. 한쪽이 다른 쪽을 담고 있으면 긴 쪽 하나 */
export const joined = (theirs: string, mine: string): string => {
  const a = theirs.trim(), b = mine.trim();
  return b.includes(a) ? mine : a.includes(b) ? theirs : `${theirs.trimEnd()}\n\n${mine.trimStart()}`;
};

/** 돌려주는 값 = 문항 열쇠 → 합친 글, 그만두면 null */
export function mergeFeedback(list: Clash[]): Promise<Record<string, string> | null> {
  const out: Record<string, string> = Object.fromEntries(list.map((c) => [c.key, joined(c.theirs, c.mine)]));
  let ok = false;
  return new Promise((done) => openDialog("다른 분이 먼저 저장했습니다", (close, redraw, cancel) => html`<div class="db">
      <p style="margin:0">이 창을 연 뒤에 다른 분이 같은 문항의 피드백을 먼저 저장했습니다. 두 글을 합쳐서 저장하세요.
        <b>저장하면 '합친 글'만 남고, 여기서 뺀 글은 이전 버전에도 남지 않습니다.</b> [취소]를 누르면 저장하지 않고, 쓰던 글은 칸에 그대로 있습니다.</p>
      ${list.map((c) => html`<section class="fb-merge" aria-label=${c.name}>
        <h3>${c.name}</h3>
        <div class="fb-two">
          <div><div class="note">먼저 저장된 글${c.by ? ` · ${c.by}` : ""}${c.at ? html` · ${dt(ymdhm(c.at))}` : ""}</div><div class="ps-read" role="group" aria-label="먼저 저장된 글">${c.theirs.trim() ? c.theirs : "(비어 있음)"}</div></div>
          <div><div class="note">내가 쓴 글</div><div class="ps-read" role="group" aria-label="내가 쓴 글">${c.mine.trim() ? c.mine : "(비어 있음)"}</div></div>
        </div>
        <label>합친 글<textarea ${grow()} class="ps-ta" rows="5" .value=${live(out[c.key])} @input=${(e: Event) => { out[c.key] = (e.target as HTMLTextAreaElement).value; redraw(); }}></textarea></label>
      </section>`)}
    </div>
    <div class="df"><button class="btn" @click=${cancel}>취소</button><button class="btn pri" @click=${() => { ok = true; close(); }}>합쳐서 저장</button></div>`,
  { size: "l", leave: null, onClose: () => done(ok ? out : null) }));
}
