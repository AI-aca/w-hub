// 위 띠 메뉴 키 → 화면 코드(shared/core/menu.ts 와 같은 키). 첫 화면이 빨리 뜨게 홈 말고는 그 화면에 처음 들어갈 때 불러온다(덩어리 나누기).
//   · 불러오는 동안은 앞 화면을 그대로 둔다(빈 화면이 번쩍이지 않게). 0.2초 넘게 걸리면 앞 화면을 옅게 한다(주소를 바꾼 읽기와 같은 모양 — net.ts).
//     처음 열 때(새로 고침 · 주소로 바로 들어옴)는 앞 화면이 시작 화면(shell/gate.ts 'boot')이다.
//   · 첫 화면을 그리고 그 자료 받기가 끝난 뒤 이 계정이 여는 메뉴의 화면 코드를 뒤에서 미리 받아 둔다(메뉴를 누를 때 기다리지 않게).
//   · 못 불러오면(연결 끊김 · 사이트가 새로 올라가 옛 파일 이름을 찾음) 쉬운 말과 [새로 고침]. 그 주소를 떠났다 다시 오면 다시 불러 본다
//     (크롬은 한 번 못 받은 화면 파일을 그 페이지가 살아 있는 동안 실패로 기억해 곧바로 같은 안내가 나온다 — 확실한 길은 [새로 고침]).
// 입시 네 메뉴(생기부·자소서·면접·지원·합격)는 한 화면 코드(admissionView)가 메뉴 키로 갈라 그린다(shared/core/admroute.ts)
import { html, nothing, type TemplateResult } from "lit-html";
import type { App, View } from "./app";
import { head } from "./layout";
import { homeView } from "../areas/home/view";
import { after, reloadPage } from "../shared/ui/ui";
import { whenQuiet } from "../shared/ui/net";

type ViewFn = (app: App) => View;
const admission = () => import("../areas/admission/view").then((m) => m.admissionView);
const LOAD: Record<string, () => Promise<ViewFn>> = {
  students: () => import("../areas/students/view").then((m) => m.studentsView),
  mock: () => import("../areas/scores/view").then((m) => m.mockView),
  naesin: () => import("./naesin").then((m) => m.naesinMenu),
  class: () => import("../areas/class/view").then((m) => m.classView),
  record: admission, essay: admission, interview: admission, apply: admission,
  admin: () => import("../areas/admin/view").then((m) => m.adminView),
  daily: () => import("../areas/daily/view").then((m) => m.dailyView),
  diag: () => import("../areas/diag/view").then((m) => m.diagView),
};
// 다른 영역이 부르는 자리(shell/studentreg.ts · shell/stuslot.ts)를 거는 코드. 예전에는 처음부터 다 실려 늘 걸려 있었다 —
//   어느 영역 화면이든 그리기 전에 함께 불러 두어 동작을 그대로 둔다: 학생 영역(요약 옆 창 · 등록 창 · 정보 고치기 창 · 학생 화면 탭과 머리),
//   입시(학생 화면의 생기부 탭)
const HOOKS = (): Promise<unknown> => Promise.all([import("../areas/students/sheet"), import("../areas/students/regdlg"), import("../areas/students/info"),
  import("../areas/students/stutabs"), import("../areas/admission/stupart")]);

const ready: Record<string, ViewFn> = { home: homeView };
const waiting = new Map<string, Promise<void>>();
let hooks: Promise<unknown> | null = null;
/** 못 불러온 화면 → 그때의 주소. 그 주소에 있는 동안만 실패 안내를 그대로 두고, 다른 주소로 가면 잊는다(돌아오면 다시 받아 본다) */
const failed = new Map<string, string>();
if (typeof window !== "undefined") {
  addEventListener("hashchange", () => { for (const [k, at] of failed) if (at !== location.hash) failed.delete(k); });
}

export const hasView = (key: string): boolean => key in ready || key in LOAD;

function loadHooks(): Promise<unknown> {
  hooks ??= HOOKS().catch((e: unknown) => { hooks = null; throw e; });
  return hooks;
}

function load(key: string): Promise<void> {
  let p = waiting.get(key);
  if (!p) {
    p = Promise.all([LOAD[key](), loadHooks()]).then(([f]) => { ready[key] = f; failed.delete(key); })
      .finally(() => waiting.delete(key));
    waiting.set(key, p);
  }
  return p;
}

/** 지금 주소의 화면 코드. "wait" = 받는 중(다 받으면 then 을 부른다 — 앞 화면 그대로) · "fail" = 못 받음(loadFailed 를 그린다) */
export function viewOf(key: string, then: () => void): ViewFn | "wait" | "fail" {
  const f = ready[key];
  if (f) return f;
  const at = failed.get(key);
  if (at !== undefined && at === location.hash) return "fail";
  const main = document.querySelector<HTMLElement>("main.main");
  let dimmed = false;
  const stop = after(200, () => { if (main?.isConnected && !main.hasAttribute("data-net")) { dimmed = true; main.setAttribute("data-net", "load"); main.setAttribute("aria-busy", "true"); } });
  const undim = () => { stop(); if (dimmed) { main?.removeAttribute("data-net"); main?.removeAttribute("aria-busy"); } };
  const hash = location.hash;
  load(key).then(() => { undim(); then(); }, () => { undim(); failed.set(key, hash); then(); });
  return "wait";
}

/** 첫 화면을 그린 뒤: 이 계정이 여는 메뉴의 화면 코드를 하나씩 뒤에서 받아 둔다(실패는 조용히 — 그 메뉴에 들어갈 때 다시 받는다) */
let warmed = false;
export function warmViews(keys: string[]): void {
  if (warmed) return;
  warmed = true;
  const todo = [...new Set(keys.filter((k) => !(k in ready) && k in LOAD))];
  // 첫 화면의 자료 받기가 다 끝나 조용해진 뒤 1초 있다가, 하나씩(첫 화면 자료와 연결을 나눠 쓰지 않게)
  whenQuiet(() => after(1000, () => void (async () => { for (const k of todo) await load(k).catch(() => undefined); })()));
}

/** 화면 코드를 받지 못했을 때(본문 자리) */
export function loadFailed(): View {
  return { main: failMain() };
}
function failMain(): TemplateResult {
  return html`${head({ title: "화면을 불러오지 못했습니다" })}
  <div class="content"><div class="card" role="alert" data-testid="view-load-failed"><div class="cb">
    <p style="margin:0 0 14px">인터넷 연결이 끊겼거나, 사이트가 새로 올라와 화면 파일을 찾지 못했습니다. [새로 고침]을 눌러 주세요.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn pri" @click=${() => reloadPage()}>새로 고침</button>
      ${history.length > 1 ? html`<button class="btn" @click=${() => history.back()}>이전 화면으로</button>` : nothing}
    </div>
  </div></div></div>`;
}
