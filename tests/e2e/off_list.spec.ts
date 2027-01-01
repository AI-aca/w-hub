// 선택 목록에 없는 값이 말없이 들어가는 길을 알린다(고칠 것 틀56, 12-28): 문항 입력 여러 칸 붙여넣기 · 기록 가져오기 · 문항 리포트. 새 과목 칸(틀53)도 여기서 본다.
//   막지는 않는다: 넣기 전에 한 번 묻고, 넣은 칸은 빨간 칸으로 남는다. 자료는 모두 지어낸 가상 자료(시험 DB). 사진은 SHOTS_DIR 아래 off_list/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, YEAR = 2026, SCH = "가상목록중";
const WS = [["yonsei", "B"], ["weiz", "A"]] as const;
const shot = shooter("off_list");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: Parameters<typeof apiCall>[0], a: string, b: J, ws: string) => apiCall(rq, a, b, S.T, ws);
const load = async (page: Page, path: string) => { await openAs(page, OWNER, path, 90_000); await page.setViewportSize({ width: 1707, height: 897 }); };
const pick = async (page: Page, ws: string) => {
  const ct = page.getByLabel("센터", { exact: true }); // 센터가 하나뿐인 작업공간에는 센터 고르기가 없음(없는 칸을 기다리면 시험이 멈춘다)
  await expect(page.getByLabel("학년도", { exact: true })).toBeVisible();
  if (await ct.count()) await ct.selectOption({ label: S[ws].name });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(YEAR));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: SCH }).getAttribute("value"))!);
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
};
const paste = (page: Page, text: string) => page.evaluate((t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);

test.beforeAll(async () => {
  test.setTimeout(300_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area in ('analysis', 'scores_naesin')`);
  const rq = await rqNew.newContext();
  S.T = await token(rq, OWNER, "원장");
  for (const [ws] of WS) {
    const c = ((await call(rq, "me", {}, ws)).centers as J[]).find((x) => x.workspace_id === ws)!;
    S[ws] = { cid: c.id, name: c.name };
    await call(rq, "naesinSubjectSave", { center_id: c.id, name: "수학", layout: "basic", sort: 10 }, ws);
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c.id}, '${SCH}', '중')`);
    for (const [kind, names] of [["difficulty", ["상", "중", "하"]], ["form", ["객관식", "서답형"]]] as const) await call(rq, "anaCodesSave", { kind, subject: "수학", level: "중", names }, ws);
    const school = ((await call(rq, "naesinPick", { area: "analysis" }, ws)).schools as J[]).find((s) => s.name === SCH)!.id;
    S[ws].school = school;
    const id = S[ws].paper = (await call(rq, "anaEnsure", { school_id: school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" }, ws)).id;
    for (const n of [1, 2, 3]) await call(rq, "anaRowAdd", { id, values: { no: String(n), form: "객관식", difficulty: "중", content: `가상 문항 ${n}` }, client_key: `off-${ws}-${n}` }, ws);
  }
  await rq.dispose();
});

for (const [ws, nm] of WS) test(`여러 칸 붙여넣기 · 문항 리포트(작업공간 ${nm}): 목록에 없는 값은 어느 줄인지 보이고 묻고, 넣으면 빨간 칸 · 있는 값만이면 묻지 않음`, async ({ page }) => {
  await load(page, `/#/${ws}/naesin/qinput`);
  await pick(page, ws);
  const at = (i: number) => page.locator(`select[data-gr="${i}"][aria-label*="난이도"]`);
  // 붙여넣기는 글 칸(번호)에서 시작한다(고르기 칸은 붙여넣기를 받지 않음 — 전과 같음). 가운데 빈칸은 있던 값 그대로
  const put = async (v: string[]) => {
    const no = page.locator('input[data-gr="0"][data-f="no"]'), c = Number(await at(0).getAttribute("data-gc")) - Number(await no.getAttribute("data-gc"));
    await no.focus(); await paste(page, v.map((x, i) => `${i + 1}${"\t".repeat(c)}${x}`).join("\n"));
  };
  const ask = page.getByRole("dialog", { name: "목록에 없는 값이 있습니다" }), out = page.locator("td.ai-out");
  await expect(at(2)).toHaveValue("중"); await expect(out).toHaveCount(0);
  // 원래 되던 길: 목록에 있는 값만이면 묻지 않고 바로 들어감
  await put(["상", "하", "상"]);
  await expect(at(1)).toHaveValue("하"); await expect(page.getByText(/칸을 붙여넣어 저장했습니다/)).toBeVisible(); await expect(ask).toHaveCount(0);
  // 목록에 없는 값: 취소면 하나도 안 들어감
  await put(["중", "아주어려움", "7.5점"]);
  await expect(ask).toContainText("칸 가운데 2칸은 선택 목록에 없는 값");
  await expect(page.getByTestId("paste-odd")).toContainText("2번째 줄 난이도 ‘아주어려움’"); await expect(page.getByTestId("paste-odd")).toContainText("3번째 줄 난이도 ‘7.5점’");
  await shot(page, `붙여넣기_묻기_${nm}`);
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  await expect(ask).toHaveCount(0); await expect(at(0)).toHaveValue("상"); await expect(at(1)).toHaveValue("하"); await expect(out).toHaveCount(0);
  // 그래도 넣기: 적힌 그대로 들어가고 그 칸만 빨갛게, 새로 고쳐도 남음
  await put(["중", "아주어려움", "7.5점"]);
  await ask.getByRole("button", { name: "그래도 넣기" }).click();
  await expect(at(1)).toHaveValue("아주어려움"); await expect(at(2)).toHaveValue("7.5점"); await expect(at(0)).toHaveValue("중"); await expect(out).toHaveCount(2);
  await shot(page, `붙여넣기_빨간칸_${nm}`);
  await page.reload(); await expect(at(1)).toHaveValue("아주어려움"); await expect(out).toHaveCount(2);
  // 문항 리포트: 목록에 없는 값이 든 문항 수(종이에는 없음)
  await page.goto(`/#/${ws}/naesin/qreport`);
  await expect(page.getByTestId("rep-odd")).toContainText("목록에 없는 값이 든 문항 2개");
  await shot(page, `리포트_알림_${nm}`);
  // 목록에 있는 값으로 고치면 빨간 칸과 알림이 없어짐
  await page.goto(`/#/${ws}/naesin/qinput`);
  const put1 = async (i: number, v: string, n: number) => {
    const got = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"anaCell"'));
    await at(i).selectOption(v); await got; await expect(out).toHaveCount(n);
  };
  await put1(1, "상", 1); await put1(2, "하", 0);
  await page.goto(`/#/${ws}/naesin/qreport`);
  await expect(page.getByTestId("rep-what")).toBeVisible(); await expect(page.getByTestId("rep-odd")).toHaveCount(0);
});

for (const [ws, nm] of WS) test(`기록 가져오기(작업공간 ${nm}): 선택 목록에 새로 더해지는 값을 미리 보기와 확인 창에 보임 · 취소면 그대로 · 실행하면 목록에 더해짐(전과 같음)`, async ({ page }) => {
  await load(page, `/#/${ws}/naesin/qsettings`);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) }), run = card.getByRole("button", { name: "가져오기 실행" }), d = page.getByRole("dialog", { name: "가져오기 실행" }), added = page.getByTestId("im-added");
  const put = async (diffs: string[]) => {
    const csv = [["학교", "학기", "중간/기말", "학년", "번호", "형태", "난이도", "문항 내용"], ...diffs.map((x, i) => [SCH, `${YEAR}학년도 1학기`, "기말", "2", String(i + 1), "객관식", x, `가상 기록 ${i + 1}`])].map((r) => r.join(",")).join("\n");
    await card.locator("input[type=file]").setInputFiles({ name: "가상 수학 기록.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
    await card.getByRole("button", { name: "미리 보기" }).click();
    await expect(run).toBeEnabled();
  };
  const codes = async () => ((await call(page.request, "anaCodes", {}, ws)).codes as J[]).filter((c) => c.kind === "difficulty" && c.subject === "수학" && c.level === "중").map((c) => c.name).sort();
  await expect(card).toBeVisible({ timeout: 45_000 });
  await put(["상", "매우어려움", "매우어려움"]);
  await expect(added).toContainText("선택 목록에 새로 더해지는 값 1개"); await expect(added).toContainText("수학 중 난이도 ‘매우어려움’");
  await card.scrollIntoViewIfNeeded(); await shot(page, `가져오기_미리보기_${nm}`);
  await run.click(); await expect(d).toContainText("선택 목록에 새로 더해지는 값 1개: 수학 중 난이도 ‘매우어려움’");
  await shot(page, `가져오기_확인창_${nm}`);
  await d.getByRole("button", { name: "취소", exact: true }).click();
  expect(await codes()).toEqual(["상", "중", "하"].sort());
  await run.click(); await d.getByRole("button", { name: "가져오기", exact: true }).click();
  await expect(card).toContainText("완료: 시험 1개, 문항 3개");
  expect(await codes()).toEqual(["매우어려움", "상", "중", "하"].sort());
  // 원래 되던 길: 목록에 있는 값만이면 알림이 없음(방금 더해진 값도 이제 목록에 있음)
  await put(["상", "매우어려움"]); await expect(added).toHaveCount(0);
  await run.click(); await expect(d).not.toContainText("새로 더해지는"); await d.getByRole("button", { name: "취소", exact: true }).click();
});

for (const [ws, nm] of WS) test(`기출 엑셀 올리기(작업공간 ${nm}): 난이도 선택 목록이 비어 있어도 '7.5점'은 미리 보기에 알림 · '상'은 알리지 않음 · 넣으면 빨간 칸`, async ({ page }) => {
  await call(page.request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: [] }, ws);
  await load(page, `/#/${ws}/naesin/qinput`);
  await pick(page, ws);
  await expect(page.getByRole("table", { name: "문항 입력 표" })).toBeVisible();
  const box = page.getByRole("dialog", { name: "엑셀로 넣기" }), odd = page.getByTestId("up-odd");
  const up = async (diffs: string[]) => {
    const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
    await fc.setFiles({ name: "가상문항.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(xlsxBytes([{ name: "문항", rows: [["학교", "학기", "중간/기말", "학년", "번호", "형태", "유형", "단원", "난이도", "문항 내용"], ...diffs.map((x, i) => [SCH, `${YEAR}학년도 1학기`, "중간", "2", String(i + 1), "객관식", "", "", x, `가상 올림 ${i + 1}`])] }])) });
    await expect(page.getByTestId("up-count")).toBeVisible();
  };
  await up(["상", "하"]);
  await expect(odd).toHaveCount(0);
  await box.locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(box).toHaveCount(0);
  await up(["상", "7.5점"]);
  await page.waitForTimeout(400); await shot(page, `엑셀_빈난이도목록_${nm}`);
  await expect(odd).toContainText("목록에 없는 값 1칸"); await expect(odd).toContainText("3줄 난이도 ‘7.5점’");
  await box.getByRole("button", { name: "적용" }).click(); await expect(box).toHaveCount(0);
  await expect(page.locator("td.ai-out")).toHaveCount(1);
});

// 전에는 '특별' 한 칸을 '목록에 없는 값 2칸 — 적힌 그대로 넣습니다'로 적고 '특상'으로 바꿔 넣었다
for (const [ws, nm] of WS) test(`기출 엑셀 올리기(작업공간 ${nm}): 바꿔 넣는 값(특별 → 특상)은 따로 한 줄 · 한 칸은 한 번만 셈 · 미리 보기 글과 들어간 값이 같음`, async ({ page }) => {
  const has = nm === "A"; // A 는 '특상'이 선택 목록에 있고 B 는 없다
  await call(page.request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하", ...(has ? ["특상"] : [])] }, ws);
  await load(page, `/#/${ws}/naesin/qinput`);
  await pick(page, ws);
  await expect(page.getByRole("table", { name: "문항 입력 표" })).toBeVisible();
  const box = page.getByRole("dialog", { name: "엑셀로 넣기" }), off = page.getByTestId("up-odd"), swap = page.getByTestId("up-swap");
  const diffs = ["상", "특별", "7.5점", "특별", "하"];
  const csv = [["학교", "학기", "중간/기말", "학년", "번호", "형태", "유형", "단원", "난이도", "문항 내용"], ...diffs.map((x, i) => [SCH, `${YEAR}학년도 1학기`, "중간", "2", String(i + 1), "객관식", "", "", x, `가상 바꿈 ${i + 1}`])].map((r) => r.join(",")).join("\n");
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
  await fc.setFiles({ name: "가상문항.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
  await expect(off.locator("b")).toHaveText("목록에 없는 값 1칸"); await expect(off.locator("div")).toHaveText(["4줄 난이도 ‘7.5점’"]);
  const tail = has ? "" : "(선택 목록에 없는 값)";
  await expect(swap.locator("b")).toHaveText("바꿔 넣는 값 2칸"); await expect(swap.locator("div")).toHaveText([`3줄 난이도 ‘특별’ → ‘특상’${tail}`, `5줄 난이도 ‘특별’ → ‘특상’${tail}`]);
  // 미리 보기가 말한 값(줄 → 값). 적지 않은 줄은 엑셀에 적힌 그대로여야 한다
  const said = [...diffs];
  for (const t of [...await off.locator("div").allTextContents(), ...await swap.locator("div").allTextContents()]) said[Number(t.split("줄")[0]) - 2] = [...t.matchAll(/‘([^’]*)’/g)].at(-1)![1];
  await prPhoto(page, 0, `swap-${nm.toLowerCase()}`); await prPhoto(page, 0, `swap-${nm.toLowerCase()}-1280`, 1280);
  await box.getByRole("button", { name: "적용" }).click(); await expect(box).toHaveCount(0);
  await expect(page.getByLabel("5번째 줄 세부 내용")).toHaveValue("가상 바꿈 5");
  const got = ((await call(page.request, "anaSheet", { school_id: S[ws].school, school_year: YEAR, subject: "수학", grade: 2, semester: 1, period: "중간" }, ws)).questions as J[]).map((q) => q.difficulty);
  expect(got, "미리 보기 글 = 들어간 값").toEqual(said);
  await expect(page.locator("td.ai-out"), "목록에 없는 칸만 빨간 칸").toHaveCount(has ? 1 : 3);
});

test("새 과목 추가(틀53): 저장하는 동안 쓴 다음 과목 이름이 남고, 바로 이어서 추가 · 이어 쓰지 않으면 칸이 비워짐", async ({ page }) => {
  await load(page, "/#/weiz/naesin/qsettings");
  const box = page.getByLabel("새 과목 이름"), add = page.getByRole("button", { name: "+ 과목 추가" }), subj = async () => ((await call(page.request, "naesinPick", { area: "analysis" }, "weiz")).subjects as J[]).map((x) => x.name);
  await box.fill("가상국어");
  await page.route("**/api", async (r) => { if (r.request().postData()?.includes("naesinSubjectSave")) await new Promise((z) => setTimeout(z, 1500)); await r.continue(); });
  await add.click(); await expect(add).toBeDisabled();
  await box.fill(""); await box.pressSequentially("가상사회", { delay: 60 });
  await expect(add).toBeEnabled({ timeout: 15_000 }); await expect(box, "이어 쓴 이름이 남음").toHaveValue("가상사회");
  await shot(page, "과목_이어쓰기");
  await add.click(); await expect(box).toHaveValue("", { timeout: 15_000 });
  await expect.poll(subj).toEqual(expect.arrayContaining(["가상국어", "가상사회"]));
  // 20자를 넘긴 이름은 자르지 않고 알리고 남긴다
  await box.fill("가상과목가상과목가상과목가상과목가상과목가상과목"); await add.click();
  await expect(page.locator("#toasts")).toContainText("과목 이름은 20자까지입니다"); await expect(box).toHaveValue("가상과목가상과목가상과목가상과목가상과목가상과목");
});
