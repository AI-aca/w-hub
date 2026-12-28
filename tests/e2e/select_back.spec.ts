// 실전특강 밖 모든 영역: 브라우저 [뒤로] · [앞으로] 뒤에 고르기 칸이 주소 · 화면과 같은 것을 가리키는지(실전특강은 class_back.spec.ts).
//   모의고사 [시험] 을 1차 → 2차 → 4차로 바꾸고 [뒤로] 하면 화면은 2차인데 칸은 4차로 남던 것. 사람이 한 번 고른 칸은 selected 속성만 바꿔서는 움직이지 않는다.
//   모의고사는 뒤로 온 자리에서 넣은 점수가 칸에 보이는 시험에만 들어가는지도 서버에서 확인. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { type Call, seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const ME = "owner@test.kr", long = { timeout: 45_000 };
const S: J = { mock: {}, c: {} };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const api = (rq: APIRequestContext, ws: string): Call => (action, body) => apiCall(rq, action, body, S.owner, ws);
const pick = (p: Page, ko: string) => p.locator(".head").getByLabel(ko, { exact: true });

/** 주소 a 를 열고 그 칸을 손으로 b 로 바꾼 뒤, a 주소를 다시 열고 → 뒤로(b) → 앞으로(a). 칸이 늘 주소를 따라가야 한다 */
async function walk(p: Page, url: (v: string) => string, ko: string, a: string, b: string, key: string): Promise<void> {
  const box = pick(p, ko), at = async (v: string, why: string) => {
    await expect.poll(() => new URLSearchParams(p.url().split("?")[1] ?? "").get(key) ?? "", { ...long, message: `${ko} 주소: ${why}` }).toBe(v);
    await expect(box, `${ko} 칸: ${why}`).toHaveValue(v, long);
  };
  await p.goto(url(a)); await at(a, "처음");
  await box.selectOption(b); await at(b, "손으로 고름");
  await p.goto(url(a)); await at(a, "다른 주소로 옮김");
  await p.goBack(); await at(b, "뒤로");
  await p.goForward(); await at(a, "앞으로");
}

test("준비: 영역 켜기 · 가상 학생 · 모의고사 네 번(두 학년도) · 학교 · 과목", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz', 'yonsei');
    insert into exam_analysis.subjects (workspace_id, center_id, name, layout) select 'weiz', id, '수학', 'basic' from org.centers where workspace_id = 'weiz' on conflict do nothing;
    insert into org.schools (workspace_id, center_id, name, level) select 'weiz', id, '가상뒤로중', '중' from org.centers where workspace_id = 'weiz';
    insert into org.schools (workspace_id, center_id, name, level) select 'weiz', id, '가상뒤로고', '고' from org.centers where workspace_id = 'weiz';`);
  S.owner = await token(request, ME, "원장");
  for (const ws of ["weiz", "yonsei"]) S.c[ws] = ((await api(request, ws)("me", {})).centers as J[]).filter((c) => c.workspace_id === ws && c.active !== false && c.kind !== "past").map((c) => String(c.id));
  const call = api(request, "weiz");
  S.stu = (await call("studentSave", { name: "가상뒤로일", center_id: Number(S.c.weiz[0]), school_name: "가상뒤로중" })).id;
  for (const ws of ["weiz", "yonsei"]) for (const [n, y] of [["가상뒤로이", 2027], ["가상뒤로삼", 2028]] as const) {
    const id = (await api(request, ws)("studentSave", { name: n, center_id: Number(S.c[ws][0]), school_name: "가상뒤로중" })).id;
    await api(request, ws)("studentTrackSave", { student_id: id, school_year: y });
  }
  for (const [year, round, m] of [[2028, 1, 10], [2028, 2, 20], [2028, 4, 40], [2027, 1, 70]]) {
    S.mock[`${year}-${round}`] = (await seedTermMock(call, { term_id: 0, link: false, school_year: year, round, date: `${year - 1}-0${round + 2}-10`, mathMax: 100, sciMax: 100, rows: [{ student_id: S.stu, m, s: m }] })).aid;
  }
});

test("모의고사 성적 입력: 1차 → 2차 → 4차 → 뒤로 · 앞으로 → 칸 · 점수 · 주소가 같음 · 넣은 점수는 보이는 시험에만", async ({ page, request }) => {
  const id = (r: number) => S.mock[`2028-${r}`] as number, cell = page.getByLabel("가상뒤로일 수학 1번", { exact: true });
  const at = async (r: number, v: string) => {
    await expect(page).toHaveURL(new RegExp(`/mock/${id(r)}/input`), long);
    await expect(cell).toHaveValue(v, long);
    await expect(pick(page, "시험")).toHaveValue(String(id(r)));
  };
  await openAs(page, ME, `/#/weiz/mock/${id(1)}/input`, 45_000);
  await at(1, "10");
  await pick(page, "시험").selectOption(String(id(2))); await at(2, "20");
  await pick(page, "시험").selectOption(String(id(4))); await at(4, "40");
  await page.goBack(); await at(2, "20");
  await cell.fill("25"); await cell.press("Tab");
  const saved = async (r: number) => Number(Object.values(((await api(request, "weiz")("mockGet", { id: id(r) })).takers as J[]).find((t) => t.student_id === S.stu)!.m)[0]);
  await expect.poll(() => saved(2), long).toBe(25);
  expect(await saved(4), "4차는 그대로").toBe(40);
  expect(await saved(1), "1차는 그대로").toBe(10);
  await page.goBack(); await at(1, "10");
  await page.goForward(); await at(2, "25");
  await page.goForward(); await at(4, "40");
});

test("모의고사 종합성적 · 순위별 정리 · 성적표 · 성적 추이 · 설정: 시험과 학년도가 뒤로 · 앞으로를 따라감", async ({ page }) => {
  const m = S.mock as Record<string, number>;
  await openAs(page, ME, `/#/weiz/mock/${m["2028-1"]}/total`, 45_000);
  for (const tab of ["total", "rank", "report", "trend", "settings"]) {
    const at = async (key: string, why: string) => {
      await expect(page, `${tab} ${why}`).toHaveURL(new RegExp(`/mock/${m[key]}/${tab}`), long);
      await expect(pick(page, "학년도"), `${tab} ${why}: 학년도`).toHaveValue(key.slice(0, 4), long);
      if (tab !== "trend") await expect(pick(page, "시험"), `${tab} ${why}: 시험`).toHaveValue(String(m[key]), long);
    };
    await page.goto(`/#/weiz/mock/${m["2028-1"]}/${tab}`); await at("2028-1", "처음");
    if (tab !== "trend") {
      await pick(page, "시험").selectOption(String(m["2028-2"])); await at("2028-2", "2차");
      await pick(page, "시험").selectOption(String(m["2028-4"])); await at("2028-4", "4차");
      await page.goBack(); await at("2028-2", "뒤로");
      await page.goForward(); await at("2028-4", "앞으로");
    }
    const from = tab === "trend" ? "2028-1" : "2028-4";
    await pick(page, "학년도").selectOption("2027"); await at("2027-1", "학년도 2027");
    await page.goBack(); await at(from, "학년도 뒤로");
    await page.goForward(); await at("2027-1", "학년도 앞으로");
  }
});

test("내신 성적 통계 · 기출 시험 목록: 학년도 · 센터 · 학교 · 학년이 뒤로 · 앞으로를 따라감", async ({ page, request }) => {
  const [c1, c2] = S.c.weiz as string[];
  const sc = ((await api(request, "weiz")("naesinBoot", {})).schools as J[]).filter((s) => String(s.center_id) === c1 && /^가상뒤로/.test(s.name)).map((s) => String(s.id));
  expect(sc).toHaveLength(2);
  await openAs(page, ME, "/#/weiz/naesin/stats", 45_000);
  for (const scr of ["stats", "qlist"]) {
    const u = (o: J) => `/#/weiz/naesin/${scr}?${new URLSearchParams({ c: c1, y: "2026", s: "수학", sc: "", g: "", e: "1-중간", ...o })}`;
    await walk(page, (v) => u({ y: v }), "학년도", "2026", "2027", "y");
    await walk(page, (v) => u({ sc: v }), "학교", sc[0], sc[1], "sc");
    await walk(page, (v) => u({ sc: sc[0], g: v }), "학년", "1", "2", "g");
    await walk(page, (v) => u({ c: v }), "센터", c1, c2, "c");
  }
});

test("입시(두 작업공간) · 학생(두 작업공간): 학년도 · 센터 · 연도가 뒤로 · 앞으로를 따라감", async ({ page }) => {
  const [c1, c2] = S.c.weiz as string[];
  await openAs(page, ME, "/#/weiz/students", 45_000);
  for (const ws of ["weiz", "yonsei"]) {
    await walk(page, (v) => `/#/${ws}/record?y=${v}`, "입시 학년도", "2028", "2027", "y");
    await walk(page, (v) => `/#/${ws}/students?y=${v}`, "연도", "none", "all", "y");
  }
  await walk(page, (v) => `/#/weiz/record?y=2028&c=${v}`, "센터", c1, c2, "c");
  await walk(page, (v) => `/#/weiz/students?c=${v}`, "센터", c1, c2, "c");
});

test("일일보고(작업공간 B): 날을 옮겨도 줄의 구분 · 유형 · 학년 칸이 그날 것 · 관리 변경 기록: 작업공간", async ({ page, request }) => {
  const call = api(request, "yonsei"), day = ["2026-04-06", "2026-04-07"];
  await call("dailyBaselineSave", { day: "2026-04-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" });
  await call("dailyEntrySave", { day: day[0], values: { type: "new", course: "regular", grade: 1, student_name: "가상뒤로사", amount: 300000 } });
  await call("dailyEntrySave", { day: day[1], values: { type: "re", course: "special", grade: 5, student_name: "가상뒤로오", amount: 200000 } });
  const cell = (f: string) => page.getByLabel(`1번째 줄 ${f}`, { exact: true });
  const at = async (who: string, type: string, course: string, grade: string) => {
    await expect(cell("학생")).toHaveValue(who, long);
    await expect(cell("구분")).toHaveValue(type); await expect(cell("유형")).toHaveValue(course); await expect(cell("학년")).toHaveValue(grade);
  };
  await openAs(page, ME, `/#/yonsei/daily/day?d=${day[0]}`, 45_000);
  await at("가상뒤로사", "new", "regular", "1");
  await cell("학년").selectOption("3"); await expect(page.locator(".savest.ok")).toHaveText("저장됨", long);
  await page.goto(`/#/yonsei/daily/day?d=${day[1]}`); await at("가상뒤로오", "re", "special", "5");
  await page.goBack(); await at("가상뒤로사", "new", "regular", "3");
  await page.goForward(); await at("가상뒤로오", "re", "special", "5");
  await walk(page, (v) => `/#/weiz/admin/logs?w=${v}`, "작업공간", "weiz", "yonsei", "w");
});
