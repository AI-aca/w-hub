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
 *  기다리지 않으면 뒤이은 page.goto·클릭이 로그인 도중에 끼어들어 느린 PC 에서 순서가 뒤바뀐다. */
export async function loginAs(page: Page, email: string, name = ""): Promise<void> {
  // 계정은 다시 불러와도 남게 init 스크립트로도 넣는다(vite 가 새 모듈을 처음 묶을 때 열린 화면을 새로 고친다 → 빈 이메일로 로그인되던 흔들림).
  const set = ([e, n]: string[]) => { (window as any).__email = e; (window as any).__name = n; };
  await page.addInitScript(set, [email, name]);
  await page.evaluate(set, [email, name]);
  await page.getByRole("button", { name: "Google 계정으로 로그인" }).click();
  await expect(page.getByRole("heading", { name: "로그인", exact: true })).toHaveCount(0);
}

/** 왼쪽 학생 명단 줄(학생·입시 A·B 가 같이 쓰는 .item.stu)은 이름 한 줄 높이로 고르게(PR #143 채점 E3).
 *  학생 링크 화면 CSS 의 .stu(아래 여백 40px)가 명단 줄에도 걸려 줄마다 약 60px 이던 것을 막는다(이름은 .stu-wrap 으로 바꿈). */
export async function rosterOneLine(page: Page): Promise<void> {
  const items = page.getByRole("navigation", { name: "학생 명단" }).locator(".item.stu");
  await expect(items.first()).toBeVisible();
  const hs = await items.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.max(...hs), `명단 줄 높이(px) ${hs.join(",")}: 이름 한 줄 높이`).toBeLessThanOrEqual(40);
  expect(Math.max(...hs) - Math.min(...hs), `명단 줄 높이(px) ${hs.join(",")}: 고르게`).toBeLessThanOrEqual(2);
}
