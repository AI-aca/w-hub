// 명부 학생과 이은 응시의 이름을 다른 사람으로 고칠 때 묻기(응시 기록 [고치기] · 점수 직접 넣기 [고치기] 공용).
//   이음을 두면 앞 학생 화면에 그 점수가 그대로 남는다. 오타를 고치는 때도 있어 저절로 풀지 않는다. 판단은 서버(lib/diag_rename.ts): 물을 때만 ask_link 가 온다.
import { html } from "lit-html";
import { josa } from "../../shared/core/josa";
import { openChoice } from "../../shared/ui/ui";

export interface LinkAsk { name: string; name_no: number }
type Link = "ask" | "cut" | "keep";

function choose(s: LinkAsk, to: string): Promise<Exclude<Link, "ask"> | null> {
  const who = `${s.name}${s.name_no || ""}`
  return new Promise((done) => openChoice("명부 학생과 이은 응시입니다", (close) => { const pick = (x: "cut" | "keep" | null) => () => { done(x); close(); }; return html`<div class="db">이 응시는 명부 학생 <b>${who}</b>에게 이어져 있어 그 학생 화면에 점수가 보입니다.<br>
      이름을 <b>${to}</b>${josa(to, "으로").slice(to.length)} 고치면서 이음도 풀까요?<br>다른 사람의 응시이면 풀고, 오타를 고치는 것이면 그대로 두세요.</div>
    <div class="df"><button class="btn" data-testid="diag-link-cancel" @click=${pick(null)}>취소</button><div class="sp"></div>
      <button class="btn" data-testid="diag-link-keep" @click=${pick("keep")}>그대로 두기</button>
      <button class="btn pri" data-testid="diag-link-cut" @click=${pick("cut")}>이음 풀기</button></div>`; }, { leave: null, onClose: () => done(null) }));
}

/** 이름이 든 저장 보내기. 서버가 물으면 묻고 고른 대로 다시 보낸다. 취소하면 undefined(저장하지 않음 — 고친 칸은 그대로) */
export async function sendRename<T extends { ask_link?: LinkAsk }>(to: string, send: (link: Link) => Promise<T | undefined>): Promise<T | undefined> {
  const r = await send("ask");
  if (!r?.ask_link) return r;
  const how = await choose(r.ask_link, to);
  return how ? await send(how) : undefined;
}
