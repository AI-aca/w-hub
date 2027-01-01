// 내신 성적 입력: 아직 저장되지 않은 새 줄에 여러 칸 붙여넣기(전에는 '90 85 70' 이 한 칸에 몰리고, 이름과 점수를 같이 붙이면 한 이름이 됐다) ·
// 저장이 끝나기 전에 결과 화면으로 옮겨도 고친 점수로 셈한 결과. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = naesinYear;
async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const saved = async (rq: APIRequestContext) => {
  const id = (await call(rq, "naesinExamList", { center_id: S.c, school_year: year })).exams[0]?.id;
  return id ? ((await call(rq, "naesinExamGet", { id })).rows as J[]).map((r) => [r.name, r.score, r.status || "정상", r.teacher_name, r.memo]).sort() : [];
};
const col = (page: Page, lab: string) => page.getByLabel(`새 줄 ${lab}`).evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value));
/** 커서가 있는 칸에 표를 붙여넣기. 화면이 직접 처리했으면 true */
const paste = (page: Page, text: string) => page.evaluate((t) => {
  const dt = new DataTransfer(); dt.setData("text/plain", t);
  return !document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);
const said = (page: Page) => page.locator("#toasts");
async function open(page: Page): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/input?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-중간`);
  await expect(page.getByRole("table", { name: "내신 성적" })).toBeVisible({ timeout: 20_000 }); // 갓 켠 시험 서버의 첫 답은 늦다
}
const school = async (page: Page) => { await page.getByLabel("학교", { exact: true }).selectOption({ index: 1 }); await page.getByLabel("학년", { exact: true }).selectOption("2"); };

test("준비", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'scores_naesin'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  S.c = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c}, '소라중', '중')`);
  for (const n of ["새줄가", "새줄나", "새줄다", "새줄라", "새줄마", "새줄바", "새줄사"]) await call(request, "studentSave", { name: n, center_id: S.c, school_name: "소라중", entry_year: year - 1 });
});

test("이름 · 점수 · 상태 · 담당을 한꺼번에: 줄마다 나뉘고, 모자란 줄은 더 만들고, 이름을 고르면 저장됨", async ({ page, request }) => {
  await open(page); await school(page);
  await expect(page.getByLabel("새 줄 점수")).toHaveCount(5);
  await page.getByLabel("새 줄 이름").first().click();
  expect(await paste(page, "새줄가\t90\t정상\t김 담당\r\n새줄나\t85.5\t\t\r\n새줄다\t\t미응시\t\r\n새줄라\t0\t\t\r\n새줄마\t100\t\t\r\n새줄바\t77\t\t박담당\r\n")).toBe(true);
  await expect(page.getByLabel("새 줄 점수")).toHaveCount(6);
  expect(await col(page, "점수")).toEqual(["90", "85.5", "", "0", "100", "77"]);
  expect(await col(page, "이름")).toEqual(["새줄가", "새줄나", "새줄다", "새줄라", "새줄마", "새줄바"]);
  expect(await col(page, "상태")).toEqual(["정상", "정상", "미응시", "정상", "정상", "정상"]);
  expect((await col(page, "담당 선생님"))[0]).toBe("김담당");
  await expect(said(page)).toContainText("6줄은 이름을 목록에서 고르면 저장됩니다");
  await expect(page.getByText("목록에서 골라 주세요")).toHaveCount(5); // 첫 줄은 커서가 있어 목록이 열려 있다
  expect(await saved(request)).toEqual([]); // 학생은 저절로 고르지 않는다
  await prPhoto(page, 0, "paste-new-rows", 1707);
  await prPhoto(page, 0, "paste-new-rows-1280", 1280);
  for (const n of ["새줄가", "새줄나", "새줄다", "새줄라", "새줄마", "새줄바"]) {
    const slow = n === "새줄나" ? 1500 : 0; // 답이 늦을 때: 명부에 있는 학생을 '없습니다 · 새 학생으로 만들기'로 보이지 않는다
    if (slow) await page.route(API, async (r) => { if (r.request().method() === "POST" && r.request().postDataJSON()?.action === "naesinStudents") await new Promise((ok) => setTimeout(ok, slow)); await r.fallback(); });
    await page.getByLabel("새 줄 이름").first().click();
    const list = page.locator("[role=listbox]");
    if (slow) { await expect(list).toContainText("명부에서 찾는 중입니다"); await expect(list.locator("[role=option]")).toHaveCount(0); }
    await list.locator("[role=option]").filter({ hasText: n }).filter({ hasNotText: "새 학생으로 만들기" }).first().click();
    if (slow) await page.unroute(API);
    await expect(page.getByLabel(`소라중 중2 ${n} 점수`)).toBeVisible();
  }
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  expect((await saved(request)).map((r) => r.slice(0, 3))).toEqual([["새줄가", 90, "정상"], ["새줄나", 85.5, "정상"], ["새줄다", null, "미응시"], ["새줄라", 0, "정상"], ["새줄마", 100, "정상"], ["새줄바", 77, "정상"]]);
});

test("점수만 세로로 · 빈칸 · 숫자 아닌 글자 · 넘친 칸 · 이미 적은 값", async ({ page }) => {
  await open(page); await school(page);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "5줄" }).click();
  const first = page.getByLabel("새 줄 점수").first();
  await first.click();
  expect(await paste(page, "90\n\n70\n")).toBe(true);
  expect(await col(page, "점수")).toEqual(["90", "", "70", "", ""]); // 가운데 빈칸은 그 줄의 것
  // 틀린 글자가 하나라도 있으면 아무것도 넣지 않는다
  await page.getByLabel("새 줄 점수").nth(3).click();
  for (const [t, w] of [["60\n결시", "2번째 줄 점수(결시)"], ["101\n50", "1번째 줄 점수(101)"], ["60\n９５", "2번째 줄 점수(９５)"], ["60\t결석", "1번째 줄 상태(결석)"]]) {
    await paste(page, t);
    await expect(said(page)).toContainText(w);
    expect(await col(page, "점수")).toEqual(["90", "", "70", "", ""]);
  }
  // 적은 값이 바뀌면 묻고, 빈칸은 있던 값 그대로
  await first.click();
  await paste(page, "91\n88\n\n");
  const ask = page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" });
  await expect(ask).toContainText("1번째 줄 점수 90 → 91");
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await col(page, "점수")).toEqual(["90", "", "70", "", ""]);
  await first.click();
  await paste(page, "91\n88\n\n66\n");
  await ask.getByRole("button", { name: "계속" }).click();
  await expect.poll(() => col(page, "점수")).toEqual(["91", "88", "70", "66", ""]);
  await expect(said(page)).toContainText("빈칸 1개는 있던 값을 그대로");
  // 표 오른쪽으로 넘친 칸은 알린다
  await page.getByLabel("새 줄 비고").nth(4).click();
  await paste(page, "메모\t넘침");
  await expect(said(page)).toContainText("표 밖으로 넘친 1칸은 넣지 않았습니다");
  expect((await col(page, "비고"))[4]).toBe("메모");
  // 한 칸짜리는 평소 붙여넣기 그대로
  expect(await paste(page, "한 칸")).toBe(false);
});

test("저장된 줄의 이름 칸에는 여러 칸을 넣지 않는다", async ({ page }) => {
  await open(page);
  const name = page.getByLabel(/소라중 중2 새줄가 이름/);
  await name.click();
  expect(await paste(page, "새줄사\t50\n새줄나\t60\n")).toBe(true);
  await expect(said(page)).toContainText("저장된 줄의 이름은 한 명씩 목록에서 고릅니다");
  await expect(name).toHaveValue("새줄가");
});

test("저장이 끝나기 전에 결과 화면으로 옮겨도 고친 점수로 셈한다", async ({ page }) => {
  await open(page);
  let slow = true;
  await page.route(API, async (r) => {
    const a = r.request().method() === "POST" ? (r.request().postDataJSON() as J | null)?.action : "";
    if (slow && a === "naesinCell") await new Promise((ok) => setTimeout(ok, 1500));
    await r.fallback();
  });
  const nav = page.getByRole("navigation", { name: "내신 화면" });
  for (const [v, to, want] of [["80", "성적 통계", "68.5"], ["95", "성적 통계", "71.5"]]) { // (점수 + 85.5 + 0 + 100 + 77) / 5
    await page.getByLabel("소라중 중2 새줄가 점수").fill(v);
    await nav.getByRole("link", { name: to, exact: true }).click();
    await expect(page.locator(".main .content")).toContainText(want, { timeout: 10_000 });
    await nav.getByRole("link", { name: "성적 입력", exact: true }).click();
    await expect(page.getByLabel("소라중 중2 새줄가 점수")).toHaveValue(v);
  }
  slow = false;
});

test("문항 순서를 되돌린 기록도 '줄 순서 이동'으로 보인다(안 번호를 보이지 않음)", async ({ page, request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis'`);
  const sc = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "소라중")!.id;
  const id = (await call(request, "anaEnsure", { school_id: sc, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" })).id;
  for (const n of ["1", "2"]) await call(request, "anaRowAdd", { id, values: { no: n, content: `가상 문항 ${n}` }, client_key: `order-log-${n}` });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/qinput?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-중간&l=중&sc=${sc}&g=2`);
  await page.getByRole("button", { name: "2번째 줄 위로" }).click();
  await expect(page.getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 문항 2");
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const top = page.getByRole("dialog").getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first();
  await expect(top).toContainText("줄 순서 이동");
  await top.getByRole("button", { name: "되돌리기" }).click();
  await page.getByRole("dialog").last().getByRole("button", { name: "되돌리기", exact: true }).last().click();
  await expect(said(page)).toContainText("되돌렸습니다");
  await expect(top.locator("td, th").nth(2)).toHaveText("되돌리기");
  await expect(top).toContainText("줄 순서 이동");
});

test("기록 가져오기 미리 보기: 명부에 없는 학교의 줄은 '목록에 없는 값'으로 세지 않는다", async ({ page, request }) => {
  for (const [kind, name] of [["form", "객관식"], ["difficulty", "중"]]) await call(request, "anaCodesSave", { kind, subject: "수학", level: "중", names: [name] });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/qsettings?c=${S.c}`);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: /^기록 가져오기/ }) });
  const csv = ["학교,학기,중간/기말,학년,번호,형태,난이도,세부 내용", ...["소라중", "없는가상중"].map((s) => `${s},${year - 1}학년도 2학기,기말,1,1,객관식,${s === "소라중" ? "아주셈" : "중"},가상 문항`)].join("\n");
  await card.locator("input[type=file]").setInputFiles({ name: "가상 수학 문항.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
  await card.getByRole("button", { name: "미리 보기" }).click();
  await expect(card).toContainText("학교 명부에 없는 학교 1곳(없는가상중)");
  await expect(page.getByTestId("im-added")).toContainText("값 1개"); // 소라중의 '아주셈' 하나만
  await expect(page.getByTestId("im-added")).not.toContainText("객관식");
});
