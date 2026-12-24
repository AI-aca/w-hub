// 기출 분석 › 설정 › 기록 가져오기 두 창 시험(가짜 자료): 미리 보기 뒤 다른 분이 고친 시험은 그 시험만 빼고 가져옴 · 빠진 시험 표시 · 알림 하나
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const OWNER = "owner@test.kr", SCH = "가상두창중";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const key = (grade: number) => ({ school_id: S.school, school_year: year, subject: "수학", grade, semester: 1, period: "중간" });
const contents = async (rq: APIRequestContext, grade: number) => ((await call(rq, "anaGet", key(grade))).questions as J[]).map((q) => q.content);

test("준비: 분석 영역 · 과목 · 학교 · 이미 있는 시험 하나(2학년)", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`], { stdio: "inherit" });
  S.owner = await token(request, OWNER, "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  await db`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, ${SCH}, '중')`;
  S.school = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === SCH)!.id;
  S.paper = (await call(request, "anaEnsure", key(2))).id;
  await call(request, "anaRowAdd", { id: S.paper, values: { no: "1", content: "가상 옛 문항" }, client_key: "imp-two-1" });
});

test("두 창: 미리 보기 뒤 다른 분이 고친 시험만 막고 나머지는 저장 · 표시 · 알림 하나, 다시 미리 보기하면 들어감", async ({ page, request }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings");
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) });
  const run = card.getByRole("button", { name: "가져오기 실행" }), ask = page.getByRole("dialog", { name: "가져오기 실행" });
  const go = async () => { await run.click(); await ask.getByRole("button", { name: "가져오기", exact: true }).click(); };
  const see = async () => { await card.getByRole("button", { name: "미리 보기" }).click(); await expect(card).toContainText("수학 시험 2개·문항 2개"); await expect(run).toBeEnabled(); };
  const csv = [["학교", "학기", "중간/기말", "학년", "번호", "문항 내용"], ...[2, 3].map((g) => [SCH, `${year}학년도 1학기`, "중간", String(g), "1", `가상 가져온 ${g}학년 문항`])].map((r) => r.join(",")).join("\n");
  await expect(card).toBeVisible({ timeout: 45_000 });
  await card.locator("input[type=file]").setInputFiles({ name: "가상 수학 기록.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
  await see();
  await call(request, "anaRowAdd", { id: S.paper, values: { no: "2", content: "가상 다른 분이 넣은 문항" }, client_key: "imp-two-2" }); // 미리 보기 뒤 다른 창
  await go();
  await expect.poll(() => contents(request, 3), { timeout: 15_000 }).toEqual(["가상 가져온 3학년 문항"]);
  expect(await contents(request, 2), "다른 분이 고친 시험은 그대로").toEqual(["가상 옛 문항", "가상 다른 분이 넣은 문항"]);
  await expect(page.getByText("1개 시험은 그사이 다른 분이 고쳐 가져오지 않았습니다")).toHaveCount(1);
  await expect(card).toContainText("그사이 다른 분이 고쳐 가져오지 않은 시험");
  await expect(card).toContainText(`수학 ${SCH} ${year % 100}년 1학기 중간 2학년`);
  await expect(run).toBeDisabled();
  await see(); // 지금 내용을 보고 다시 미리 보기 → 이번에는 들어간다
  await expect(card).not.toContainText("그사이 다른 분이 고쳐 가져오지 않은 시험");
  await go();
  await expect.poll(() => contents(request, 2), { timeout: 15_000 }).toEqual(["가상 가져온 2학년 문항"]);
});

test("끝: 시험 DB 분석 영역 다시 끄기", async () => { await db`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`; });
