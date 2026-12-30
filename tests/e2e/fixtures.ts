// 가짜 구글 로그인 도구: 버튼을 누르면 window.__email 계정으로 서명된 토큰을 콜백에 넘긴다.
import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { API, SIGN } from "./urls";

/** 시험 파일마다 처음에 DB 를 비운다(test.beforeAll). 다시 시도·--repeat-each 도 같은 상태에서 시작하게. */
export function resetDb(): void {
  execFileSync("bash", [`${import.meta.dirname}/../local/db_reset.sh`], { stdio: "inherit" });
}

const FAKE_GIS = `
window.google = { accounts: { id: {
  initialize(o) { window.__gisCb = o.callback; },
  renderButton(el) {
    const b = document.createElement('button');
    b.textContent = 'Google 계정으로 로그인'; b.className = 'fake-gis';
    b.onclick = async () => {
      const t = await fetch('${SIGN}?email=' + encodeURIComponent(window.__email) + '&name=' + encodeURIComponent(window.__name || ''))
        .then(r => r.text());
      window.__gisCb({ credential: t });
    };
    el.appendChild(b);
  },
  disableAutoSelect() {},
} } };`;

// 느린 서버 흉내(흔들림 찾기용): E2E_API_DELAY_MS=800 이면 서버 응답마다 0~800ms 무작위로 늦춘다.
//   예) E2E_API_DELAY_MS=800 npx playwright test -c tests/e2e/playwright.config.ts --repeat-each 20 -g "진도"
const DELAY = Number(process.env.E2E_API_DELAY_MS ?? 0);

export async function prepare(page: Page): Promise<void> {
  // 화면의 오류를 시험 기록에 남긴다(조용히 멈춘 흔들림의 원인을 보려고)
  page.on("pageerror", (e) => console.log(`[화면 오류] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") console.log(`[화면 console.error] ${m.text()}`); });
  await page.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({ contentType: "text/javascript", body: FAKE_GIS }));
  await page.route("https://cdn.jsdelivr.net/**", (r) => r.fulfill({ contentType: "text/css", body: "" }));
  if (DELAY > 0) {
    await page.route((u) => u.href === API || u.href.startsWith(SIGN), async (r) => {
      await new Promise((ok) => setTimeout(ok, Math.random() * DELAY));
      await r.continue();
    });
  }
}

/** 로그인 버튼을 누르고, 로그인이 끝나(로그인 화면이 사라져) 다음 화면이 그려질 때까지 기다린다.
 *  기다리지 않으면 뒤이은 page.goto·클릭이 로그인 도중에 끼어들어 느린 PC 에서 순서가 뒤바뀐다.
 *  누른 뒤 화면이 새로 불려(vite 가 새 모듈을 처음 묶을 때) 로그인 화면이 다시 보이면 다시 누른다 — 누름은 3번·한 번에 5초까지, 넘으면 지금처럼 실패.
 *  로그인 요청이 실제로 실패하면(서버 거절 4xx·5xx·연결 실패) 다시 누르지 않고 바로 실패한다(진짜 로그인 고장을 가리지 않게). */
export async function loginAs(page: Page, email: string, name = ""): Promise<void> {
  // 계정은 다시 불러와도 남게 init 스크립트로도 넣는다(vite 가 새 모듈을 처음 묶을 때 열린 화면을 새로 고친다 → 빈 이메일로 로그인되던 흔들림).
  const set = ([e, n]: string[]) => { (window as any).__email = e; (window as any).__name = n; };
  await page.addInitScript(set, [email, name]);
  await page.evaluate(set, [email, name]);
  const heading = page.getByRole("heading", { name: "로그인", exact: true });
  // 끝남 = 로그인 제목이 없고 무엇인가 그려짐(앱 위 띠 또는 승인 대기 등 다른 문 화면) — 새로 불리는 도중의 빈 화면을 끝으로 보지 않게
  const done = async () => (await heading.count()) === 0 && (await page.locator("header.top, .gatepage").count()) > 0;
  type Rq = import("@playwright/test").Request;
  const isLogin = (rq: Rq) => rq.url().startsWith(SIGN) || (rq.url() === API && /"action":"login"/.test(rq.postData() ?? ""));
  let bad = "", loads = 0;
  const onRes = (r: import("@playwright/test").Response) => { if (isLogin(r.request()) && r.status() >= 400) bad ||= `로그인 요청이 거절됨(${r.status()} ${r.url().split("?")[0]})`; };
  // 화면이 새로 불려 끊긴 요청(ERR_ABORTED)은 실패로 치지 않는다(그때는 다시 누름)
  const onFail = (rq: Rq) => { const why = rq.failure()?.errorText ?? ""; if (isLogin(rq) && !/ERR_ABORTED/.test(why)) bad ||= `로그인 요청이 실패함(${why})`; };
  const onLoad = () => { loads++; };
  // 서버 요청(서명·로그인·내 정보·첫 화면 자료)이 도는 동안은 '멈춤'이 아니라 '느림'이다. 5초는 요청이 하나도 돌지 않는 시간으로 잰다.
  //   예전에는 누른 뒤 5초(+1초)를 통째로 쟀다 — 여러 일꾼이 같이 도는 PC 에서 요청 하나가 1~4초 걸리면 서명→로그인→내 정보→첫 화면 사슬이
  //   6초를 넘어, 로그인이 잘 되는 중인데 실패로 끝났다(12-22 분석 화면 시험 '로그인' 이 번갈아 시간 초과한 까닭). 요청이 끝났는데 5초 동안 안 끝나면 지금처럼 실패.
  const live = new Set<Rq>();
  const isApi = (rq: Rq) => rq.url() === API || rq.url().startsWith(SIGN);
  const onReq = (rq: Rq) => { if (isApi(rq)) live.add(rq); };
  const onEnd = (rq: Rq) => { live.delete(rq); };
  page.on("response", onRes); page.on("requestfailed", onFail); page.on("load", onLoad);
  page.on("request", onReq); page.on("requestfinished", onEnd); page.on("requestfailed", onEnd);
  try {
    for (let tries = 1; ; tries++) {
      const seen = loads;
      await page.getByRole("button", { name: "Google 계정으로 로그인" }).click();
      let until = Date.now() + 5_000;
      const cap = Date.now() + 60_000; // 요청이 끝없이 이어져도(되풀이 읽기 등) 1분이면 멈춘다
      while (Date.now() < until && Date.now() < cap && loads === seen) {
        if (live.size > 0) until = Date.now() + 5_000;
        if (bad) throw new Error(bad);
        if (await done()) return;
        await page.waitForTimeout(100);
      }
      if (bad) throw new Error(bad);
      if (loads === seen || tries >= 3) break; // 새로 불리지 않았는데 5초 안에 안 끝남 · 3번 넘음 → 아래에서 지금처럼 실패
      await page.waitForLoadState();
      if (await done()) return; // 새로 불린 뒤 이미 로그인됨
    }
    await expect(heading).toHaveCount(0, { timeout: 1_000 });
  } finally {
    page.off("response", onRes); page.off("requestfailed", onFail); page.off("load", onLoad);
    page.off("request", onReq); page.off("requestfinished", onEnd); page.off("requestfailed", onEnd);
  }
}

/** 자동 저장이 끝나 머리 띠가 '저장됨'이 될 때까지 기다린다. loginAs 와 같은 방식: 5초는 '서버 요청이 하나도 돌지 않는 시간'으로 잰다(1분 상한).
 *  12-22: 새 시험지 만들기 + 첫 줄 저장 두 요청이 바쁜 PC 에서 7초 넘게 걸려, 저장이 잘 되는 중인데 5초 기다림이 끝나 실패했다.
 *  요청이 다 끝났는데 5초 동안 '저장됨'이 아니면 예전처럼 실패(저장이 멈춘 진짜 고장을 가리지 않게). */
export async function expectSaved(page: Page, state = page.locator(".hsave .savest"), text = "저장됨"): Promise<void> {
  type Rq = import("@playwright/test").Request;
  const live = new Set<Rq>();
  const onReq = (rq: Rq) => { if (rq.url() === API) live.add(rq); };
  const onEnd = (rq: Rq) => { live.delete(rq); };
  page.on("request", onReq); page.on("requestfinished", onEnd); page.on("requestfailed", onEnd);
  try {
    let until = Date.now() + 5_000;
    const cap = Date.now() + 60_000;
    while (Date.now() < until && Date.now() < cap) {
      if ((await state.textContent())?.trim() === text) return;
      // 이 함수를 부르기 전에 나간 요청은 위 듣기에 안 잡히므로 화면의 '저장 중'(.ing)도 도는 중으로 본다
      if (live.size > 0 || /\bing\b/.test((await state.getAttribute("class")) ?? "")) until = Date.now() + 5_000;
      await page.waitForTimeout(100);
    }
    await expect(state).toHaveText(text, { timeout: 1_000 });
  } finally {
    page.off("request", onReq); page.off("requestfinished", onEnd); page.off("requestfailed", onEnd);
  }
}

/** 왼쪽 학생 명단 줄(학생·입시 A·B 가 같이 쓰는 .item.stu)은 이름 한 줄 높이로(PR #143 채점 E3).
 *  학생 링크 화면 CSS 의 .stu(아래 여백 40px)가 명단 줄에도 걸려 줄마다 약 60px 이던 것을 막는다(이름은 .stu-wrap 으로 바꿈).
 *  줄끼리 높이를 비교하지 않는다(꼬리표 '끝냄'·'진단 중' 이 붙은 줄은 이름 글자보다 몇 px 높을 수 있다). 줄 하나하나를 잰다:
 *  ① 이름·꼬리표·학교(.tags 빼고 — 설계상 둘째 줄)가 한 줄에 있다 ② 아래 안쪽 여백 = 위 안쪽 여백, 바깥 여백 0
 *  ③ 내용 높이 = 그 한 줄에서 가장 큰 칸(이름 글자 줄·꼬리표·학교) (+ .tags 가 있으면 줄 간격 + .tags) — 빈 여백 없음(반올림 1px) */
export async function rosterOneLine(page: Page): Promise<void> {
  const items = page.getByRole("navigation", { name: "학생 명단", exact: true }).locator(".item.stu");
  await expect(items.first()).toBeVisible();
  const rows = await items.evaluateAll((els) => els.map((e) => {
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    const pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
    const content = r.height - pt - pb - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth);
    const line: { top: number; bottom: number; h: number }[] = [];
    let tags = 0;
    for (const c of [...e.childNodes]) {
      if (c instanceof HTMLElement) {
        if (c.offsetParent === null) continue;
        const b = c.getBoundingClientRect();
        if (c.classList.contains("tags")) tags = b.height; else line.push({ top: b.top, bottom: b.bottom, h: b.height });
      } else if (c.nodeType === Node.TEXT_NODE && (c.textContent ?? "").trim()) {
        // 이름은 글자 마디라 칸이 없다: 자리는 Range 로, 높이(글자 줄 높이)는 같은 글꼴의 보이지 않는 견본(흐름 밖)으로 잰다
        const rg = document.createRange(); rg.selectNodeContents(c);
        const b = rg.getBoundingClientRect();
        const probe = document.createElement("span");
        probe.style.cssText = "position:absolute;visibility:hidden;display:block;white-space:nowrap";
        probe.textContent = (c.textContent ?? "").trim();
        e.appendChild(probe);
        const h = probe.getBoundingClientRect().height;
        probe.remove();
        line.push({ top: b.top, bottom: b.bottom, h });
      }
    }
    const one = line.length ? Math.max(...line.map((k) => k.h)) : 0;
    return {
      name: (e.textContent ?? "").trim().slice(0, 20),
      oneLine: line.length > 0 && Math.max(...line.map((k) => k.top)) < Math.min(...line.map((k) => k.bottom)),
      pad: [pt, pb], margin: [cs.marginTop, cs.marginBottom],
      content: Math.round(content * 10) / 10,
      expect: Math.round((one + (tags ? parseFloat(cs.rowGap) + tags : 0)) * 10) / 10,
    };
  }));
  for (const x of rows) {
    const at = `명단 줄 [${x.name}] ${JSON.stringify(x)}`;
    expect(x.oneLine, `${at}: 이름·꼬리표·학교가 한 줄`).toBe(true);
    expect([x.pad[1], x.margin], `${at}: 아래 안쪽 여백 = 위 안쪽 여백 · 바깥 여백 없음`).toEqual([x.pad[0], ["0px", "0px"]]);
    expect(Math.abs(x.content - x.expect), `${at}: 내용 높이 = 가장 큰 칸(빈 여백 없음)`).toBeLessThanOrEqual(1);
  }
}

/** 시간표 날짜별 회차 · 선생님별: 남은 회차가 있으면 지난 회차를 숨긴 채 열린다 — 지난 줄을 볼 시험은 체크를 끈다 */
export async function showPast(page: Page): Promise<void> {
  const box = page.getByLabel("지난 회차 숨기기");
  await expect(box).toBeVisible({ timeout: 30_000 });
  await box.uncheck(); // 이미 꺼져 있으면 그대로
}

/** 틀린 칸 표시(frame.css '틀린 칸'): aria-invalid="true" 인 칸은 어느 화면에서나 안쪽 2px 빨간(--bad) 바깥선 */
export async function expectBad(cell: import("@playwright/test").Locator): Promise<void> {
  await expect(cell).toHaveAttribute("aria-invalid", "true");
  for (const [k, v] of [["outline-style", "solid"], ["outline-width", "2px"], ["outline-offset", "-2px"], ["outline-color", "rgb(180, 35, 47)"]]) await expect(cell, "틀린 칸 빨간 바깥선").toHaveCSS(k, v);
}
