// 로그인 · 승인 대기 · 차단 화면
import { html, nothing, render } from "lit-html";
import { renderGoogleButton } from "../shared/core/google";
import { errMsg } from "../shared/ui/ui";
import { logosOf } from "../shared/core/brand";

/** 로그인 화면 머리: 작업공간을 아직 모르므로 로고가 있는 작업공간들의 큰 로고(doc)를 나란히, 하나도 없으면 글자 표시(W) */
function marks() {
  const ls = logosOf("doc");
  return ls.length ? html`<div class="gate-logos">${ls.map((l) => html`<img class="brand-doc" src=${l.url} alt="" data-ws=${l.ws}>`)}</div>` : html`<div class="mark">W</div>`;
}

export type GateState = { kind: "boot" } | { kind: "login" } | { kind: "pending"; email: string; checked?: string; expired?: true } | { kind: "blocked"; email: string } | { kind: "noarea"; email: string } | { kind: "error"; msg: string };

export function renderGate(root: HTMLElement, st: GateState, clientId: string, onCredential: (c: string) => void, onBack: () => void, onRecheck: () => void = () => {}): void {
  const box = (h: string, p: unknown, extra: unknown = "") => html`<div class="gatepage"><div class="gatebox">
    ${marks()}<h1>${h}</h1><p>${p}</p>${extra}</div></div>`;
  // 시작 화면: 시작 요청(config·me)을 기다리는 동안 빈 화면 대신(항목 117 #11). 8초 넘으면 공용 안내(net.ts), 실패하면 아래 '연결 오류'
  if (st.kind === "boot") {
    render(html`<div class="gatepage" aria-busy="true"><div class="gatebox">${marks()}<h1>불러오는 중</h1><p class="loading">서버 응답을 기다리는 중입니다.</p></div></div>`, root);
  } else if (st.kind === "login") {
    // 처음 온 선생님이 '로그인 → 원장님 승인 → 다시 로그인' 차례를 화면에서 알게(처음 들어오는 길 둘러보기)
    render(box("로그인", html`선생님용 통합 사이트입니다.<br>학원 구글 계정으로 로그인하세요.<br><span class="note">처음이면 로그인한 뒤 원장님 승인을 받아야 쓸 수 있습니다.</span>`, html`<div class="gbtn" id="gbtn"></div>`), root);
    const el = root.querySelector<HTMLElement>("#gbtn")!;
    renderGoogleButton(el, clientId, onCredential).catch((e) => { el.textContent = errMsg(e); });
  } else if (st.kind === "pending") {
    // 이 화면이 30초마다 스스로 승인을 다시 확인한다(shell/pendwatch.ts, 총괄 결정 D1). 대기에는 로그인 토큰이 없어 창을 닫거나 새로 고치면 다시 로그인해야 한다.
    //   아직이면 알림 창 없이 아래 한 줄만 바꾼다. 구글 토큰이 끝나(약 1시간) 확인을 멈추면 다시 로그인하라고 쓴다.
    const now = st.expired ? "확인할 수 있는 시간이 지났습니다. 승인된 뒤 다시 로그인하세요."
      : st.checked ? `${st.checked}에 확인했습니다 — 아직 승인 전입니다.` : "이 화면이 30초마다 승인을 확인합니다.";
    render(box("승인 대기 중", html`<b>${st.email}</b><br>관리자에게 이 이메일을 알리고 승인을 요청하세요.<br>승인되면 이 화면에서 바로 들어갑니다.<br>창을 닫았으면 다시 로그인하세요.<br><span class="note" data-testid="pending-check">${now}</span>`,
      html`${st.expired ? nothing : html`<button class="btn" @click=${onRecheck}>다시 확인</button> `}<button class="btn" @click=${onBack}>로그인 화면으로</button>`), root);
  } else if (st.kind === "blocked") {
    render(box("사용할 수 없는 계정", html`<b>${st.email}</b><br>이 계정은 차단되었습니다.<br>다시 쓰려면 관리자에게 요청하세요.`,
      html`<button class="btn" @click=${onBack}>다른 계정으로 로그인</button>`), root);
  } else if (st.kind === "noarea") {
    render(box("아직 맡은 업무가 없습니다", html`<b>${st.email}</b><br>관리자에게 쓸 영역(학생·모의고사·내신·실전특강…)을 정해 달라고 요청하세요.<br>정해지면 이 화면이 30초마다 확인해 바로 메뉴가 나타납니다.`,
      html`<button class="btn" @click=${onBack}>로그아웃</button>`), root);
  } else {
    render(box("연결 오류", st.msg, html`<button class="btn" @click=${() => location.reload()}>다시 시도</button>`), root);
  }
}
