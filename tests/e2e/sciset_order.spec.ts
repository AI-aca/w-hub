// 입시 › 자소서 설정 › 문항 순서 바꾸기(옛 과학고 · 외고 사이트 설정의 끌어 옮기기 — 두 작업공간 모두): 번호를 끌거나 [위로] · [아래로] → 저장 → 새로 고친 뒤 · 학생 자소서 화면도 같은 차례 · 다른 학교로는 옮겨지지 않음 ·
//   이미 쓴 글은 제 문항에 그대로. 자료는 모두 가상
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb(), OWNER = "owner@test.kr", S: J = {};
/** 두 작업공간: 창 이름에 쓰는 학교 낱말 · 가상 학교 둘 */
const PLACES = [{ ws: "weiz", kind: "과학고", A: "가상갑과고", B: "가상을과고" }, { ws: "yonsei", kind: "학교", A: "가상갑외고", B: "가상을외고" }] as const;
test.afterAll(() => db.end());
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/sciset_order`;
const shot = async (page: Page, n: string) => { mkdirSync(OUT, { recursive: true }); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w!, height: h! }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}_${w}.png` }); } };
const order = async (ws: string, school: string) => (await db`select q.label from admission.essay_questions q join admission.essay_schools s on s.id = q.school_id where s.workspace_id = ${ws} and s.school_name = ${school} order by q.sort, q.id`).map((x) => x.label as string);
/** 문항 이름이 이 차례가 될 때까지 기다려 봄 — 창이 막 열렸거나 막 옮긴 때 한 번만 읽으면 아직 그리기 전이다(1045 검사에서 한 번 짐) */
const names = (box: Locator, want: string[], why = "문항 차례") => expect.poll(() => box.getByLabel(/번 문항 이름$/).evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value)), why).toEqual(want);
const grip = (box: Locator, i: number) => box.locator(".sci-grip").nth(i), card = (box: Locator, i: number) => box.locator(".sci-q").nth(i);
const q = (label: string, details: J[] = []) => ({ label, content: `${label} 물음`, limit_chars: 500, details });

test("준비: 입시 켜기", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'admission'`], { stdio: "inherit" }); S.tk = await token(request, OWNER, "원장");
});

for (const { ws, kind, A, B } of PLACES) {
test(`${ws} 준비: 가상 학교 둘(문항 셋 · 둘) · 첫째 문항에 글을 쓴 가상 학생과 링크`, async ({ request }) => {
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.tk, ws);
  await call("admEssaySchoolSave", { school_name: A, school_year: null, include_spaces: true, questions: [q("가상 동기"), q("가상 탐구", [{ title: "가상 작은 문항", limit_chars: 200 }]), q("가상 계획")] });
  await call("admEssaySchoolSave", { school_name: B, school_year: null, include_spaces: true, questions: [q("가상 을하나"), q("가상 을둘")] });
  const c = ((await call("me")).centers as J[]).find((x) => x.workspace_id === ws)!.id, id = (await call("studentSave", { name: "가상차례", center_id: c, school_name: "가상중학교" })).id;
  await call("studentTrackSave", { student_id: id, school_year: 2028 });
  const t = ((await call("admList")).rows as J[]).find((r) => r.student_id === id)!.track_id; await call("admProfileSave", { track_id: t, ver: 0, target_school: A });
  await call("admEssaySave", { track_id: t, base: (await call("admEssayGet", { track_id: t })).base, items: [{ school: A, label: "가상 동기", content: "가상 학생이 동기에 쓴 글" }] });
  S[ws] = (await call("admLink", { track_id: t })).token;
});

test(`${ws} 여러 학교 한 번에: 번호를 끌어 셋째를 맨 위로 · 다른 학교로는 안 옮겨짐 · 다른 학교는 [아래로] → 한 번에 저장 → 새로 고쳐도 그 차례`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/essay/settings`); const btn = page.getByRole("button", { name: `여러 ${kind} 한 번에 고치기` }), all = page.getByRole("dialog", { name: `여러 ${kind} 한 번에 고치기` });
  await btn.click(); const a = all.locator(`[data-school="${A} 기본"]`), b = all.locator(`[data-school="${B} 기본"]`), save = all.getByRole("button", { name: "바뀐 학교 모두 저장" });
  await a.locator("summary").click(); await b.locator("summary").click();
  await expect(a.getByLabel(`${A} 기본 1번 문항 위로`)).toBeDisabled(); await expect(a.getByLabel(`${A} 기본 3번 문항 아래로`)).toBeDisabled();
  await grip(a, 0).dragTo(card(b, 0)); await names(a, ["가상 동기", "가상 탐구", "가상 계획"], "다른 학교에 놓으면 그대로"); await names(b, ["가상 을하나", "가상 을둘"], "다른 학교에 놓으면 그대로"); await expect(save).toBeDisabled();
  // 끌 것과 놓을 자리가 함께 보이게 굴린 뒤 사람처럼 끔(창이 낮아 셋째를 잡으면 첫째가 위로 가려짐)
  await page.setViewportSize({ width: 1707, height: 897 }); await card(a, 0).evaluate((el) => el.scrollIntoView({ block: "start" })); await page.waitForTimeout(300);
  await expect(card(a, 0)).toBeInViewport({ ratio: 0.9 }); await expect(grip(a, 2)).toBeInViewport({ ratio: 0.9 });
  const from = (await grip(a, 2).boundingBox())!, to = (await card(a, 0).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down(); await page.mouse.move(from.x + 30, from.y - 10, { steps: 3 }); await page.mouse.move(to.x + 200, to.y + 30, { steps: 10 });
  await page.mouse.move(to.x + 230, to.y + 34, { steps: 3 }); // 시험 도구는 그 자리 안에서 더 움직여야 dragover 를 보냄(사람의 브라우저는 멈춰 있어도 계속 보냄)
  await expect(card(a, 0), "놓을 자리에 줄이 보임").toHaveClass(/drop/); await page.screenshot({ path: (mkdirSync(OUT, { recursive: true }), `${OUT}/${ws}_01_끄는_중.png`) }); await page.mouse.up();
  await names(a, ["가상 계획", "가상 동기", "가상 탐구"]); await expect(all.locator(".drop")).toHaveCount(0); await expect(a.getByLabel(`${A} 기본 3번 작은 문항 1 제목`), "작은 문항도 따라감").toHaveValue("가상 작은 문항");
  await b.getByLabel(`${B} 기본 1번 문항 아래로`).click(); await names(b, ["가상 을둘", "가상 을하나"]);
  await expect(all.getByRole("status").filter({ hasText: "고친 학교" })).toHaveText("고친 학교 2곳"); await shot(page, `${ws}_02_순서_바꿈`);
  await save.click(); await expect(all, "문항 이름이 그대로라 이름 확인 창은 안 나옴").toHaveCount(0);
  expect([await order(ws, A), await order(ws, B)]).toEqual([["가상 계획", "가상 동기", "가상 탐구"], ["가상 을둘", "가상 을하나"]]);
  await page.reload(); await btn.click(); await a.locator("summary").click(); await names(a, ["가상 계획", "가상 동기", "가상 탐구"]);
});

test(`${ws} 학생 자소서 화면: 쓰는 칸의 문항 고르기와 보기 창이 바꾼 차례 · 쓴 글은 제 문항에 그대로`, async ({ page }) => {
  await prepare(page); await page.setViewportSize({ width: 1707, height: 897 }); await page.goto(`/?student=${S[ws]}`);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click(); const sel = page.locator("select").filter({ has: page.locator("option", { hasText: "가상 계획" }) }).first();
  await expect(sel.locator("option")).toHaveText(["가상 계획", "가상 동기", "가상 탐구"]);
  await sel.selectOption({ label: "가상 동기" }); await expect(page.getByLabel("자소서 글")).toHaveValue("가상 학생이 동기에 쓴 글"); await shot(page, `${ws}_03_학생_자소서`);
});

test(`${ws} 학교 하나 고치기 창에서도: [위로] 두 번 → 저장 → 다시 열어도 그 차례 · 옮겼다가 되돌리면 고친 것이 없어 닫을 때 묻지 않음`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/essay/settings`); const open = page.getByRole("button", { name: `${A} 기본 고치기` }), d = page.getByRole("dialog", { name: "자소서 문항 고치기" });
  await open.click(); await d.getByLabel("3번 문항 위로").click(); await d.getByLabel("2번 문항 위로").click(); await names(d, ["가상 탐구", "가상 계획", "가상 동기"]); await shot(page, `${ws}_04_학교_하나`);
  await d.getByRole("button", { name: "자소서 문항 저장" }).click(); await expect(d).toHaveCount(0); expect(await order(ws, A)).toEqual(["가상 탐구", "가상 계획", "가상 동기"]);
  await open.click(); await names(d, ["가상 탐구", "가상 계획", "가상 동기"]); await d.getByLabel("1번 문항 아래로").click(); await d.getByLabel("2번 문항 위로").click(); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0);
});
}
