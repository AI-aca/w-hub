// [홈페이지로 보내기] 확인 창의 문항별 표(할 일 140번): 서버 설정으로 문항별 분석을 켰을 때만, 나갈 표를 서버가 조립한 그대로 창에서 읽고 보낸다.
//   진짜 서버 함수 → 가짜 홈페이지(tests/local/serve.ts 의 /homepage — 서명 · 보내기 번호 검사)로 끝까지. 학생 이름 · 학교는 지어낸 것.
//   ① 켬: 창의 표 = 나간 표, 누르기 전에는 안 나감 ② 본 뒤에 바뀌면 멈춤 ③ 이름이 든 칸을 알리고 창을 열지 않음 ④ 끔: 표가 없고 나가는 글에도 없음 · 총평의 이름은 막음
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear as year } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { SIGN } from "./urls";

const HOMEPAGE = SIGN.replace(/\/sign$/, "/homepage"), OWNER = "owner@test.kr", S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (page: Page, action: string, body: J = {}) => apiCall(page.request, action, body, S.tk, "weiz");
const q = (no: string, o: J = {}) => ({ no, form: "객관식", source: "가상 출처", qtype: "계산", unit: "[중2] 일차함수", difficulty: "중", variant: "", content: "", note: "", ...o });
const ROWS = [q("1", { content: "가상 기울기 구하기\n[메모] 안쪽 글" }), q("2", { difficulty: "상", qtype: "추론", content: "가상 그래프를 읽고\n두 직선이 만나는 점을 찾는 문항" }), q("서술형 1", { form: "서술형", unit: "[중2] 연립방정식" })];
const save = (page: Page, questions: J[] = ROWS, comment = "가상 총평입니다.") =>
  call(page, "anaSave", { school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간", force: true, memo_ok: true, comment, questions });
const turn = async (page: Page, detail: boolean) => expect(await (await page.request.post(`${HOMEPAGE}?center=${S.cid}${detail ? "&detail=on" : ""}`)).json()).toEqual({ on: true });
const got = async (page: Page) => await (await page.request.get(HOMEPAGE)).json() as J[];
const btn = (page: Page) => page.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" });
const dlg = (page: Page) => page.getByRole("dialog", { name: "홈페이지로 보내기" });
const table = (page: Page) => dlg(page).getByRole("region", { name: "함께 나갈 문항별 표" });
async function open(page: Page) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, OWNER, "원장");
  await page.goto(`/#/weiz/naesin/qreport?c=${S.cid}`);
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  await page.getByLabel("학교", { exact: true }).selectOption(String(S.school));
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  await expect(btn(page)).toBeEnabled();
}

test.beforeAll(async ({ request }) => {
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')");
  S.tk = await token(request, OWNER, "원장");
  const go = (a: string, b: J = {}) => apiCall(request, a, b, S.tk, "weiz");
  S.cid = ((await go("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await go("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상홈중', '중')`);
  S.school = ((await go("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상홈중")!.id;
  await go("studentSave", { name: "가상새봄이", center_id: S.cid });
});
// 중간에 져도 끔 — 켜진 채면 '설정 없음' 안내를 보는 homepage_push.spec 이 틀어진다
test.afterAll(async () => {
  await fetch(HOMEPAGE, { method: "DELETE" });
  sql("update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')");
});

test("켰을 때: 나갈 문항별 표를 창에서 읽고, 읽은 그대로 나간다", async ({ page }) => {
  await save(page); await turn(page, true); await open(page);
  await btn(page).click();
  await expect(dlg(page)).toContainText("문항별 표 3문항이 함께 나갑니다.");
  const cells = await table(page).locator("tbody tr").evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent)));
  expect(cells).toEqual([["1", "중", "객관식", "계산", "일차함수", "가상 기울기 구하기"], ["2", "상", "객관식", "추론", "일차함수", "가상 그래프를 읽고\n두 직선이 만나는 점을 찾는 문항"], ["서술형 1", "중", "서술형", "계산", "연립방정식", "-"]]);
  await expect(dlg(page)).not.toContainText("안쪽 글");
  expect(await got(page), "누르기 전에는 나가지 않음").toHaveLength(0);
  for (const w of [1707, 1280, 390] as const) {
    await prPhoto(page, 9012, `rows-${w}`, w);
    await page.setViewportSize({ width: w, height: 844 });
    const box = (await dlg(page).boundingBox())!;
    expect(box.x, `${w}`).toBeGreaterThanOrEqual(0); expect(box.x + box.width, `${w}`).toBeLessThanOrEqual(w + 1);
    await expect(dlg(page).getByRole("button", { name: "보내기", exact: true })).toBeInViewport();
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  await dlg(page).getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg(page)).toContainText("홈페이지 검토 대기로 보냈습니다.");
  const sent = await got(page);
  expect(sent).toHaveLength(1);
  expect((sent[0].analysis.questions as J[]).map((r) => [r.no, r.difficulty, r.form, r.type, r.unit, r.note ?? "-"])).toEqual(cells);
});

test("켰을 때: 짧은 칸은 가운데 · 긴 글(세부 내용)만 왼쪽, 휴대폰 폭에서는 옆으로 밀지 않고 다 읽힌다", async ({ page }) => {
  const long = "가상 그래프 두 개를 견주어 만나는 점을 찾고\n그 뜻을 글로 풀어 쓰는 문항";
  await save(page, [...ROWS, q("서술형 10", { form: "서술형", difficulty: "최상", qtype: "그래프 해석과 활용", unit: "[중2] 일차함수와 일차방정식의 관계", content: long })]);
  await turn(page, true); await open(page);
  await btn(page).click(); await expect(table(page)).toContainText("풀어 쓰는 문항");
  const box = table(page).locator(".tbox");
  const look = () => box.evaluate((b) => ({
    over: b.scrollWidth - b.clientWidth,
    align: [...b.querySelectorAll("tbody td")].map((c) => [getComputedStyle(c).textAlign, (c as HTMLElement).innerText]),
    cut: [...b.querySelectorAll("th, td")].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent),
    head: [...b.querySelectorAll("th")].map((c) => getComputedStyle(c).textAlign),
  }));
  for (const w of [1707, 1280, 768, 390, 360]) {
    await page.setViewportSize({ width: w, height: 844 });
    await expect.poll(async () => (await look()).over, { message: `폭 ${w}: 표가 상자 밖으로 넘친 px` }).toBeLessThanOrEqual(0);
    const r = await look();
    expect(r.cut, `폭 ${w}: 칸 밖으로 나간 글`).toEqual([]);
    expect(new Set(r.head), `폭 ${w}: 머리`).toEqual(new Set(["center"]));
    const left = r.align.filter(([a]) => a !== "center");
    expect(left.map(([a]) => a), `폭 ${w}: 왼쪽은 세부 내용 네 칸뿐`).toEqual(["left", "left", "left", "left"]);
    expect(left[3][1], `폭 ${w}: 세부 내용의 줄바꿈 그대로`).toContain(long);
    await expect(table(page).getByText("세부 내용").first(), `폭 ${w}`).toBeVisible();
  }
  // 글자가 이 기기보다 넓은 글꼴로 그려지는 휴대폰: 글자마다 2px 씩 넓혀도 옆으로 넘치지 않는다(1170 의 GitHub 검사에서 폭 360 이 7px 넘침)
  await box.evaluate((b) => { (b as HTMLElement).style.letterSpacing = "2px"; });
  for (const w of [390, 360]) {
    await page.setViewportSize({ width: w, height: 844 });
    await expect.poll(async () => (await look()).over, { message: `넓은 글꼴 · 폭 ${w}: 표가 상자 밖으로 넘친 px` }).toBeLessThanOrEqual(0); expect((await look()).cut, `넓은 글꼴 · 폭 ${w}: 칸 밖으로 나간 글`).toEqual([]);
  }
  await box.evaluate((b) => { (b as HTMLElement).style.letterSpacing = ""; });
  for (const w of [1707, 1280, 390] as const) await prPhoto(page, 9013, `align-${w}`, w);
});

test("켰을 때: 창을 연 뒤 다른 분이 문항을 고치면 보내지 않고, 다시 열면 고친 표가 보인다", async ({ page }) => {
  await save(page); await turn(page, true); await open(page);
  await btn(page).click(); await expect(table(page)).toContainText("가상 기울기 구하기");
  await save(page, [q("1", { content: "가상 고친 글" })]);
  await dlg(page).getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg(page).getByRole("alert")).toContainText("본 뒤에 내용이 바뀌었습니다");
  expect(await got(page)).toHaveLength(0);
  await dlg(page).getByRole("button", { name: "취소" }).click();
  await btn(page).click(); await expect(table(page)).toContainText("가상 고친 글");
  await dlg(page).getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg(page)).toContainText("홈페이지 검토 대기로 보냈습니다.");
  expect(await got(page)).toHaveLength(1);
});

test("켰을 때: 유형 칸에 학생 이름이 있으면 어느 칸인지 알리고 창을 열지 않는다", async ({ page }) => {
  await save(page, [q("1"), q("2", { qtype: "가상새봄이 오답" })]); await turn(page, true); await open(page);
  await btn(page).click();
  await expect(page.getByText("학생 이름과 같은 글자가 있어 보내지 않았습니다(문항 2의 유형)")).toBeVisible();
  await expect(dlg(page)).toHaveCount(0);
  expect(await got(page)).toHaveLength(0);
});

test("껐을 때: 창에 문항별 표가 없고 나가는 글에도 없다 · 총평의 학생 이름은 막는다", async ({ page }) => {
  await save(page); await turn(page, false); await open(page);
  await btn(page).click();
  await expect(dlg(page)).toContainText("3문항");
  await expect(dlg(page)).not.toContainText("문항별 표"); await expect(table(page)).toHaveCount(0);
  await prPhoto(page, 9012, "off-1707", 1707);
  await dlg(page).getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg(page)).toContainText("홈페이지 검토 대기로 보냈습니다.");
  expect(Object.keys((await got(page))[0].analysis)).not.toContain("questions");
  await dlg(page).getByRole("button", { name: "닫기", exact: true }).last().click();
  await save(page, ROWS, "가상 총평\n가상새봄이 이야기");
  await btn(page).click(); await dlg(page).getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg(page).getByRole("alert")).toContainText("(총평 2번째 줄)");
  expect(await got(page)).toHaveLength(1);
});
