// 로그인 · 승인 대기 · 차단 화면
import { html, render } from "lit-html";
import { renderGoogleButton } from "../shared/core/google";
import { errMsg } from "../shared/ui/ui";
import { logosOf } from "../shared/core/brand";

/** 로그인 화면 머리: 작업공간을 아직 모르므로 로고가 있는 작업공간들의 큰 로고(doc)를 나란히, 하나도 없으면 글자 표시(W) */
function marks() {
  const ls = logosOf("doc");
  return ls.length ? html`<div class="gate-logos">${ls.map((l) => html`<img class="brand-doc" src=${l.url} alt="" data-ws=${l.ws}>`)}</div>` : html`<div class="mark">W</div>`;
}

export type GateState = { kind: "boot" } | { kind: "login" } | { kind: "pending"; email: string } | { kind: "blocked"; email: string } | { kind: "noarea"; email: string } | { kind: "error"; msg: string };

export function renderGate(root: HTMLElement, st: GateState, clientId: string, onCredential: (c: string) => void, onBack: () => void): void {
  const box = (h: string, p: unknown, extra: unknown = "") => html`<div class="gatepage"><div class="gatebox">
    ${marks()}<h1>${h}</h1><p>${p}</p>${extra}</div></div>`;
  // 시작 화면: 시작 요청(config·me)을 기다리는 동안 빈 화면 대신(항목 117 #11). 8초 넘으면 공용 안내(net.ts), 실패하면 아래 '연결 오류'
  if (st.kind === "boot") {
    render(html`<div class="gatepage" aria-busy="true"><div class="gatebox">${marks()}<h1>불러오는 중</h1><p class="loading">서버 응답을 기다리는 중입니다.</p></div></div>`, root);
  } else if (st.kind === "login") {
    render(box("로그인", html`선생님용 통합 사이트입니다.<br>학원 구글 계정으로 로그인하세요.`, html`<div class="gbtn" id="gbtn"></div>`), root);
    const el = root.querySelector<HTMLElement>("#gbtn")!;
    renderGoogleButton(el, clientId, onCredential).catch((e) => { el.textContent = errMsg(e); });
  } else if (st.kind === "pending") {
    render(box("승인 대기 중", html`<b>${st.email}</b><br>원장님이 승인하면 바로 쓸 수 있습니다.`,
      html`<button class="btn" @click=${onBack}>다른 계정으로 로그인</button>`), root);
  } else if (st.kind === "blocked") {
    render(box("사용할 수 없는 계정", html`<b>${st.email}</b><br>원장님께 문의하세요.`,
      html`<button class="btn" @click=${onBack}>다른 계정으로 로그인</button>`), root);
  } else if (st.kind === "noarea") {
    render(box("아직 맡은 업무가 없습니다", html`<b>${st.email}</b><br>원장님이 쓸 영역(학생·성적·수업…)을 정해 주면 메뉴가 나타납니다.`,
      html`<button class="btn" @click=${onBack}>로그아웃</button>`), root);
  } else {
    render(box("연결 오류", st.msg, html`<button class="btn" @click=${() => location.reload()}>다시 시도</button>`), root);
  }
}
