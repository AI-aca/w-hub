// 내신 처음부터 끝까지 걷기(12-25)에서 고친 것을 화면으로 본다.
//   ① 성적 입력을 '전체 학년'으로 보다 [문항 입력]으로 가면 학년 칸이 첫 학년을 고른 것처럼 보였다(값은 비어 있음) → "고르세요"에 막힘
//   ② 출제 통계를 '전체 학년'으로 보다 [기출 시험 목록]으로 가면 그 학교 기록이 있는데도 "기록이 없습니다"
//   ③ 영어 문항의 새 줄이 앞 줄의 출처 · 변형 유무를 복사하지 않음(대조표 53 §3-1 '새 줄' — 원본은 복사)
// 자료는 모두 가상(가상 학교 · 가상 문항). 두 영역은 이 시험 DB 에만 켠다.
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const S: J = {};
const call = (rq: APIRequestContext, ws: string, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, ws);
const SCH = "가상갈래중", HIGH = "가상갈래고";
const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name, exact: true }).click();
const shown = (page: Page, label: string) => page.getByLabel(label, { exact: true }).evaluate((e) => (e as HTMLSelectElement).selectedOptions[0]?.text ?? "");
const cellOf = (page: Page, row: number, name: string) => page.getByLabel(`${row}번째 줄 ${name}`, { exact: true });

test("준비: 두 작업공간 내신 켜기 · 과목 · 가상 학교 · 문항(작업공간 A 수학 2·3학년 · 작업공간 B 영어 중·고)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "weiz", "me")).centers as J[];
  S.a = centers.find((c) => c.workspace_id === "weiz")!.id;
  S.b = centers.find((c) => c.workspace_id === "yonsei")!.id;
  await call(request, "weiz", "naesinSubjectSave", { center_id: S.a, name: "수학", layout: "basic", sort: 10 });
  await call(request, "yonsei", "naesinSubjectSave", { center_id: S.b, name: "영어", layout: "english", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.a}, '${SCH}', '중'), ('yonsei', ${S.b}, '${SCH}', '중'), ('yonsei', ${S.b}, '${HIGH}', '고')`);
  const idOf = async (ws: string, name: string) => ((await call(request, ws, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === name)!.id;
  S.sa = await idOf("weiz", SCH); S.sb = await idOf("yonsei", SCH); S.sh = await idOf("yonsei", HIGH);
  for (const grade of [2, 3]) {
    await call(request, "weiz", "anaSave", { school_id: S.sa, school_year: year, subject: "수학", grade, semester: 1, period: "중간", base: 0, comment: "", questions: [{ no: "1", form: "객관식", content: `가상 ${grade}학년` }] });
  }
  for (const level of ["중", "고"]) {
    for (const [kind, names] of [["form", ["객관식"]], ["source", ["교과서", "모의고사"]], ["qtype", ["어법"]], ["difficulty", ["중"]], ["variant", ["유", "무"]]] as [string, string[]][]) {
      await call(request, "yonsei", "anaCodesSave", { kind, subject: "영어", level, names });
    }
  }
  const q = { no: "1", form: "객관식", source: "모의고사", qtype: "어법", content: "가상 영어" };
  await call(request, "yonsei", "anaSave", { school_id: S.sb, school_year: year, subject: "영어", grade: 2, semester: 1, period: "중간", base: 0, comment: "", questions: [{ ...q, difficulty: "중" }] });
  await call(request, "yonsei", "anaSave", { school_id: S.sh, school_year: year, subject: "영어", grade: 2, semester: 1, period: "중간", base: 0, comment: "", questions: [{ ...q, variant: "유" }] });
});

test("① 성적 입력(전체 학년) → 문항 입력: 학년 칸은 '학년을 고르세요' · 고르면 문항 표가 열리고 빈 줄은 사라짐", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin?c=${S.a}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  await expect(page.locator(".main h1")).toHaveText("성적 입력");
  await nav(page, "문항 입력");
  await expect(page.locator(".main h1")).toHaveText("문항 입력");
  await page.getByLabel("학교", { exact: true }).selectOption({ label: SCH });
  await expect(page.getByText("조건 줄에서 학교·학년·시험을 고르세요.")).toBeVisible();
  await expect.poll(() => shown(page, "학년"), { message: "아직 안 고른 학년이 고른 것처럼 보이지 않음" }).toBe("학년을 고르세요");
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await expect(cellOf(page, 1, "문항 내용")).toHaveValue("가상 2학년");
  await expect(page.getByLabel("학년", { exact: true }).locator("option")).toHaveCount(3);
});

test("② 출제 통계(전체 학년) → 기출 시험 목록: 고른 학교의 모든 학년이 보임 · 학년을 고르면 그 학년만", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/naesin/qstats?c=${S.a}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.sa}&g=0&e=${encodeURIComponent("1-중간")}`);
  await expect(page.locator(".main h1")).toHaveText("출제 통계");
  await nav(page, "기출 시험 목록");
  await expect(page.locator(".main h1")).toHaveText("기출 시험 목록");
  await page.getByLabel("범위", { exact: true }).selectOption({ label: "고른 학교·학년" });
  const rows = page.locator(".main table.t tbody tr");
  await expect.poll(() => shown(page, "학년")).toBe("전체 학년");
  await expect(rows.filter({ hasText: SCH })).toHaveCount(2);
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "3학년" });
  await expect(rows.filter({ hasText: SCH })).toHaveCount(1);
  await expect(rows.first()).toContainText("3학년");
});

for (const [level, key, last] of [["중", "sb", ["난이도", "중"]], ["고", "sh", ["변형 유무", "유"]]] as [string, string, [string, string]][]) {
  test(`③ 작업공간 B 영어(${level}): [+ 1문항] 새 줄이 앞 줄의 출처 · ${last[0]}까지 복사 · 내용을 넣으면 그대로 저장됨`, async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/yonsei/naesin/qinput?c=${S.b}&y=${year}&s=${encodeURIComponent("영어")}&l=${encodeURIComponent(level)}&sc=${S[key]}&g=2&e=${encodeURIComponent("1-중간")}`);
    await expect(cellOf(page, 1, "문항 내용")).toHaveValue("가상 영어");
    await page.getByRole("button", { name: "+ 1문항" }).click();
    const want: [string, string][] = [["번호", "2"], ["형태", "객관식"], ["출처", "모의고사"], ["유형", "어법"], last];
    for (const [name, v] of want) await expect(cellOf(page, 2, name), `새 줄 ${name}`).toHaveValue(v);
    await cellOf(page, 2, "문항 내용").fill("가상 둘째");
    await cellOf(page, 2, "문항 내용").blur();
    await expect(page.locator(".head .chip").filter({ hasText: "문항" })).toHaveText("2문항");
    await page.reload();
    for (const [name, v] of [...want, ["문항 내용", "가상 둘째"] as [string, string]]) await expect(cellOf(page, 2, name), `새로 고친 뒤 ${name}`).toHaveValue(v);
  });
}
