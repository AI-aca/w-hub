// 저장 걷기 — 내신 기출 분석 문항 입력의 줄 삭제 · 줄 위로 · 시험 삭제(anaRowDelete · anaRowMove · anaDelete — 화면으로 한 번도 눌러 보지 않던 것).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 성공 없음 + 그대로 · 빠르게 두 번 눌러 한 번.
//   이미 다른 시험이 보는 것: 칸 자동 저장·충돌 창·끊김·3번 실패·새 줄·엑셀 올리기·존칭·오타 검사(analysis.spec).
//   자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { between, countSent, failAction, lastToast, lostReply, noFalseSaved, sent, shot, shotNames } from "./save_walk_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const key = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
const sheet = async (rq: APIRequestContext) => await call(rq, "anaSheet", key());
const contents = async (rq: APIRequestContext) => ((await sheet(rq)).questions as J[]).map((q) => q.content);
const main = (page: Page) => page.locator(".main");
const cell = (page: Page, i: number) => main(page).getByLabel(`${i}번째 줄 세부 내용`);
const confirm = (page: Page, name: string) => page.getByRole("dialog", { name }).getByRole("button", { name: "삭제", exact: true });

/** 고르기(센터 · 학년도 · 학교 · 학년 · 1학기 중간) — 새로 고친 뒤에도 같은 순서로 */
async function pick(page: Page): Promise<void> {
  await page.getByLabel("센터", { exact: true }).selectOption({ label: S.cname }, { timeout: 60_000 });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "걷기분석중" }).getAttribute("value"))!);
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  await expect(cell(page, 1)).toBeVisible({ timeout: 30_000 });
}
async function open(page: Page): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "owner@test.kr");
  await page.goto("/#/weiz/analysis/input");
  await pick(page);
}
async function reload(page: Page): Promise<void> {
  await page.reload();
  await pick(page);
}
/** 화면 줄 차례대로 문항 내용(값이 있는 줄만 · 앞 n 줄까지 — 줄이 그보다 적어도 기다리지 않음) */
async function shown(page: Page, n: number): Promise<string[]> {
  const v = await main(page).getByLabel(/^\d+번째 줄 세부 내용$/).evaluateAll((es) => es.map((e) => (e as HTMLTextAreaElement).value));
  return v.slice(0, n).filter(Boolean);
}

test("준비: 분석 영역 켜기 · 과목 · 학교 · 문항 넷(API)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis'`);
  shotNames();
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, "me")).centers as J[];
  const c0 = centers.find((c) => c.workspace_id === "weiz")!; // 시험 DB 의 작업공간 A 첫 센터(이름은 DB 에서)
  const cid = c0.id;
  S.cname = c0.name;
  await call(request, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '걷기분석중', '중')`);
  S.school = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "걷기분석중")!.id;
  S.paper = (await call(request, "anaEnsure", key())).id;
  S.q = [] as number[];
  for (let i = 1; i <= 4; i++) S.q.push((await call(request, "anaRowAdd", { id: S.paper, values: { no: String(i), content: `가상 문항 ${i}` }, client_key: `walk-${i}` })).row.id);
  expect(await contents(request)).toEqual(["가상 문항 1", "가상 문항 2", "가상 문항 3", "가상 문항 4"]);
});

test("다시 열면 새로 받음(12-27): 문항 리포트 · 출제 통계 — 다른 화면에 갔다 오면 다시 부름", async ({ page }) => {
  await open(page);
  const go = (h: string) => page.evaluate((x) => { location.hash = x; }, h);
  for (const [p, act] of [["/weiz/naesin/qreport", "anaGet"], ["/weiz/naesin/qstats", "anaStats"]]) for (const n of [1, 2]) {
    const got = page.waitForRequest((r) => (r.postData() ?? "").includes(`"${act}"`), { timeout: 30_000 });
    await go(p); await got;
    await expect(page.locator(".loading"), `${act} ${n}번째`).toHaveCount(0, { timeout: 30_000 });
    await go("/weiz/students"); await page.waitForTimeout(500);
  }
});

test("줄 삭제: 묻는 사이 다른 창이 그 줄을 고쳤으면 지우지 않고 바뀐 글을 보이며 다시 묻기 → 취소면 그대로", async ({ page, request }) => {
  await open(page);
  const ask = page.getByRole("dialog", { name: "줄 삭제" });
  await between(page, "anaRowDelete", () => call(request, "anaCell", { id: S.paper, q_id: S.q[1], field: "content", value: "다른 창이 고친 문항 2", from: "가상 문항 2" }));
  await main(page).getByRole("button", { name: "2번째 줄 삭제" }).click();
  await confirm(page, "줄 삭제").click();
  await expect(ask).toContainText("그사이 다른 분이 이 줄을 고쳤습니다", { timeout: 15_000 });
  await noFalseSaved(page, /삭제했습니다/);
  await expect(cell(page, 2), "바뀐 글이 보임").toHaveValue("다른 창이 고친 문항 2");
  await shot(page, "기출줄삭제_그사이바뀜");
  await ask.getByRole("button", { name: "취소" }).click();
  expect((await contents(request))[1], "지우지 않음").toBe("다른 창이 고친 문항 2");
  await call(request, "anaCell", { id: S.paper, q_id: S.q[1], field: "content", value: "가상 문항 2", from: "다른 창이 고친 문항 2" });
});

test("줄 삭제: 서버 오류·끊김이면 줄이 남고 '삭제했습니다' 없음 → 답이 끊긴 뒤 다시 눌러도 한 줄만 지움 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await open(page);
  await expect(cell(page, 2)).toHaveValue("가상 문항 2");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaRowDelete", how);
    await main(page).getByRole("button", { name: "2번째 줄 삭제" }).click();
    await confirm(page, "줄 삭제").click();
    await expect.poll(() => f.hit.length, { timeout: 30_000 }).toBe(1);
    f.off();
    await page.unrouteAll({ behavior: "wait" });
    await expect(cell(page, 2), `${how}: 줄이 남음`).toHaveValue("가상 문항 2", { timeout: 30_000 });
    await noFalseSaved(page, /삭제했습니다/);
    expect(await contents(request), `${how}: 서버 그대로`).toHaveLength(4);
  }
  // 서버는 지웠는데 답이 끊김 → 화면이 다시 받거나(줄 사라짐) 줄이 남으면 다시 눌러도 한 줄만
  const lost = await lostReply(page, "anaRowDelete");
  await main(page).getByRole("button", { name: "2번째 줄 삭제" }).click();
  await confirm(page, "줄 삭제").click();
  await expect.poll(() => lost.n, { timeout: 90_000 }).toBe(1);
  await page.unrouteAll({ behavior: "wait" });
  await page.waitForTimeout(1500);
  if ((await cell(page, 2).inputValue()) === "가상 문항 2") {
    console.log("[답 끊긴 뒤] 줄이 화면에 남음 → 다시 누름");
    await main(page).getByRole("button", { name: "2번째 줄 삭제" }).click();
    await confirm(page, "줄 삭제").click();
    await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 30_000 });
  } else console.log("[답 끊긴 뒤] 화면이 새로 받아 줄이 사라짐");
  expect(await contents(request), "한 줄만 지움").toEqual(["가상 문항 1", "가상 문항 3", "가상 문항 4"]);
  await expect.poll(() => shown(page, 3), { timeout: 30_000 }).toEqual(["가상 문항 1", "가상 문항 3", "가상 문항 4"]);
  await reload(page);
  expect(await shown(page, 3), "새로 고쳐도 그대로").toEqual(["가상 문항 1", "가상 문항 3", "가상 문항 4"]);
});

test("줄 위로: 서버 오류·끊김이면 순서 그대로 · 빠르게 두 번 눌러도 한 칸만 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await open(page);
  await expect(cell(page, 2)).toHaveValue("가상 문항 3");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaRowMove", how);
    await main(page).getByRole("button", { name: "2번째 줄 위로" }).click();
    await expect.poll(() => f.hit.length, { timeout: 30_000 }).toBe(1);
    f.off();
    await page.unrouteAll({ behavior: "wait" });
    await expect(cell(page, 2), `${how}: 화면 순서 그대로`).toHaveValue("가상 문항 3", { timeout: 30_000 });
    await noFalseSaved(page, /옮겼습니다/);
    expect(await contents(request), `${how}: 서버 순서 그대로`).toEqual(["가상 문항 1", "가상 문항 3", "가상 문항 4"]);
  }
  const n = countSent(page, "anaRowMove");
  await main(page).getByRole("button", { name: "2번째 줄 위로" }).dblclick();
  await expect(cell(page, 1)).toHaveValue("가상 문항 3", { timeout: 30_000 });
  await page.waitForTimeout(1500);
  console.log(`[줄 위로 두 번 누름] 보냄 ${n.n}번`);
  expect(await contents(request), "한 칸만 올라감").toEqual(["가상 문항 3", "가상 문항 1", "가상 문항 4"]);
  expect(await shown(page, 3)).toEqual(["가상 문항 3", "가상 문항 1", "가상 문항 4"]);
  await reload(page);
  expect(await shown(page, 3), "새로 고쳐도 그대로").toEqual(["가상 문항 3", "가상 문항 1", "가상 문항 4"]);
});

test("두 창: 다른 창이 줄을 지운 뒤 옛 화면에서 [위로] — 보이던 바로 위 줄 위로 올라가고(서버도 그 순서) · 지워진 줄은 30초 확인 때 화면에서 빠짐", async ({ page, request }) => {
  await open(page);
  await expect(cell(page, 3)).toHaveValue("가상 문항 4");
  // 다른 창(같은 원장)이 맨 위 줄(가상 문항 3)을 지움
  const sh = await sheet(request);
  await call(request, "anaRowDelete", { id: sh.paper.id, q_id: (sh.questions as J[])[0].id });
  // 옛 화면: 3번째 줄(가상 문항 4)을 2번째 줄(가상 문항 1) 위로 — 서버에서도 바로 위 줄이므로 맞바꿈
  await sent(page, "anaRowMove", () => main(page).getByRole("button", { name: "3번째 줄 위로" }).click());
  expect(await contents(request), "서버: 다른 창이 지운 줄 빼고 내가 옮긴 순서").toEqual(["가상 문항 4", "가상 문항 1"]);
  // 내 저장의 답이 돌려준 판 번호에 다른 창 삭제가 들어 있어도, 화면은 그 삭제를 아직 모른다 → 30초 확인이 새로 받아야 함
  await expect.poll(() => shown(page, 3), { timeout: 75_000, message: "지워진 줄이 화면에 남음" }).toEqual(["가상 문항 4", "가상 문항 1"]);
  await expect(page.locator("#toasts")).toContainText("다른 분이 고친 내용을 반영했습니다");
});

test("시험 삭제: 다른 창이 고친 뒤 내가 다른 칸을 저장했어도 지우지 않고 안내 · 서버 오류·끊김이면 시험이 남음 → 지우면 새로 고쳐도 없음", async ({ page, request }) => {
  await open(page);
  // 다른 창이 2번째 줄을 고침 → 이 화면은 아직 모름
  const sh = await sheet(request), q2 = (sh.questions as J[])[1];
  await expect(cell(page, 2)).toHaveValue(q2.content);
  await call(request, "anaCell", { id: sh.paper.id, q_id: q2.id, field: "content", value: "다른 창 문항", from: q2.content });
  // 이 화면에서 1번째 줄을 고쳐 저장(답의 판 번호에는 다른 창 고침도 들어 있음)
  await cell(page, 1).fill("내가 고친 문항 4");
  await sent(page, "anaCell", () => cell(page, 1).blur());
  await main(page).getByRole("button", { name: "시험 삭제" }).click();
  await confirm(page, "시험 삭제").click();
  await expect(lastToast(page), "다른 창이 고친 것을 못 본 채 지우지 않음").toContainText("다른 분이 먼저 고쳤습니다", { timeout: 30_000 });
  expect((await sheet(request)).paper, "지우지 않음").toBeTruthy();
  await expect(cell(page, 2), "새로 받은 값").toHaveValue("다른 창 문항", { timeout: 30_000 });
  await expect(cell(page, 1), "내 저장도 그대로").toHaveValue("내가 고친 문항 4");
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaDelete", how);
    await main(page).getByRole("button", { name: "시험 삭제" }).click();
    await confirm(page, "시험 삭제").click();
    await expect.poll(() => f.hit.length, { timeout: 30_000 }).toBe(1);
    f.off();
    await page.unrouteAll({ behavior: "wait" });
    await expect(main(page).getByRole("button", { name: "시험 삭제" }), `${how}: 단추 다시 쓸 수 있음`).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator("#toasts .toast.ok").filter({ hasText: /^삭제했습니다/ }), `${how}: 거짓 성공 없음`).toHaveCount(0);
    expect((await sheet(request)).paper, `${how}: 시험 남음`).toBeTruthy();
    await expect(cell(page, 2)).toHaveValue("다른 창 문항");
  }
  const n = countSent(page, "anaDelete");
  await main(page).getByRole("button", { name: "시험 삭제" }).click();
  await confirm(page, "시험 삭제").click();
  await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 30_000 });
  expect(n.n, "보냄 한 번").toBe(1);
  expect((await sheet(request)).paper, "지워짐").toBeFalsy();
  await reload(page);
  await expect(cell(page, 1), "새로 고쳐도 없음(빈 줄)").toHaveValue("");
  await expect(main(page).getByRole("button", { name: "시험 삭제" })).toHaveCount(0);
});

test("끝: 시험 DB 분석 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`);
});
