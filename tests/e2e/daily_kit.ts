// 일일보고 화면 시험(daily_day · daily_range)이 같이 쓰는 도움 함수. 자료는 모두 가상.
import { mkdirSync } from "node:fs";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
export type J = Record<string, any>;

/** 가짜 구글 로그인 → 사이트 토큰(승인 대기 계정은 토큰 없이 undefined).
 *  로그인 자체가 지면(토큰도 승인 대기도 없음) 여기서 까닭과 함께 던진다 — 빈 토큰으로 다음 요청이 '로그인이 필요합니다'로 지면 까닭이 가려진다. */
export async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  const res = await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } });
  const j = await res.json();
  if (!j.token && !j.state) throw new Error(`login(${email}): ${res.status()} ${j.code ?? "-"} ${j.error ?? ""}`);
  return j.token;
}
/** 서버 동작 하나 부르기(실패면 던짐) */
export async function apiCall(rq: APIRequestContext, action: string, body: J, tk: string, ws: string): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 로그인해서 주소를 열고 '불러오는 중'이 사라질 때까지 */
export async function openAs(page: Page, email: string, path: string, timeout = 15_000): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout });
}
/** 창 · 알림이 다 뜬 뒤(움직임이 끝날 때까지). 뜨는 도중에 찍으면 창이 반쯤 비쳐 뒤 글이 겹쳐 보인다. 끝없이 도는 움직임은 기다리지 않음 */
export const settled = (page: Page) => page.evaluate(() => Promise.race([
  Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime as number)).map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 1500))]).then(() => undefined));
/** 다 뜬 창은 뒤가 비치지 않음(창 위에 뜬 창도) */
export async function solid(page: Page, dialog: Locator): Promise<void> {
  await settled(page);
  expect(await dialog.evaluate((x) => { const c = getComputedStyle(x); return [c.opacity, /^rgb\(/.test(c.backgroundColor)]; }), "다 뜬 창은 불투명").toEqual(["1", true]);
}
/** 사진 찍기(SHOTS_DIR 아래 dir/). full = 긴 화면을 이어 붙여 끝까지 — 창이 떠 있는 사진은 false(이어 붙이면 창 뒤의 막이 화면 높이까지만 덮인 것처럼 찍힌다) */
export function shooter(dir: string, full = true): (page: Page, name: string) => Promise<void> {
  const out = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/${dir}`;
  return async (page, name) => { mkdirSync(out, { recursive: true }); await page.mouse.move(1, 1); await settled(page); await page.screenshot({ path: `${out}/${name}.png`, fullPage: full }); };
}
/** 두 너비(1440·390)에서 화면 기준 검사 0건 + 사진. rowsSel 이 있으면 그 표가 보이게 굴린 사진도 한 장(찍은 뒤 맨 위로). 끝나면 기본 너비로 */
export async function widthsCheck(page: Page, where: string, name: string, shot: (p: Page, n: string) => Promise<void>, rowsSel?: string): Promise<void> {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => { for (const el of document.querySelectorAll(".content")) el.scrollTop = 0; scrollTo(0, 0); }); // 사진은 화면 맨 위부터
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${where} ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await shot(page, `${name}_${w}`);
    if (!rowsSel) continue;
    // 본문은 안에서 굴러가므로 표가 보이게 굴린 사진도 한 장 — 다음 너비의 검사는 처음 자리(맨 위)에서(굴린 채로 재면 고정 칸이 머리 밑에 깔린 것으로 잡힌다)
    await page.locator(rowsSel).first().scrollIntoViewIfNeeded();
    await shot(page, `${name}_${w}_rows`);
    await page.evaluate((sel) => { for (let el: Element | null = document.querySelector(sel); el; el = el.parentElement) el.scrollTop = 0; scrollTo(0, 0); }, rowsSel);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
}
/** 보고 표(학생수 덩어리)의 정규·특강·별도·계 */
export async function repCounts(page: Page, label: string): Promise<number[]> {
  const t = page.getByRole("table", { name: label, exact: true });
  return (await t.locator("tbody tr td:nth-child(2)").allInnerTexts()).map((s) => Number(s.replace(/,/g, "")));
}
/** 날짜 칸에 이어 칠 숫자. 칸 차례가 브라우저 말에 따라 달라(한국어 = 연월일, GitHub 검사의 영어 = 월일연) 빈 쪽의 날짜 칸에 먼저 쳐 보고 맞춘다.
 *  사이트 안에 칸을 만들어 쳐 보면 날짜 칸 지킴이(dateguard.ts)가 '1112년은 넣을 수 없습니다'를 알려 그 알림이 시험에 남는다 */
export async function digits(p: Page, y: string, md: string): Promise<string> {
  const q = await p.context().newPage(), i = q.locator("input");
  await q.setContent('<input type="date" max="9999-12-31">');
  await i.focus();
  await q.keyboard.type("20261112");
  const ymd = (await i.inputValue()) === "2026-11-12";
  await q.close();
  return ymd ? y + md : md + y;
}
