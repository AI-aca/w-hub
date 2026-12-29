// 이름 칸에는 이름만: 학생 목록의 최근 연도 · 상태, 센터 목록의 구분, 한꺼번에 확정의 학년이 저마다 제 칸에 나온다(원장님 결정). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { execFileSync } from "node:child_process";
import { expect as base, type Locator, type Page, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = base.configure({ timeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
test.beforeEach(() => { test.setTimeout(120_000); });
test.beforeAll(() => {
  test.setTimeout(240_000);
  resetDb();
  sql(`
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가상한빛대학교사범대학부속중', '중'), ('weiz', ${CA}, '가상갑중', '중');
    insert into org.centers (workspace_id, name, kind, sort) values ('weiz', '가상옛센터', 'past', 90);
    insert into people.students (workspace_id, name, center_id, school_name, entry_year, status, created_by, updated_by) values
      ('weiz', '가상칸하나', ${CA}, '가상한빛대학교사범대학부속중', 2025, 'active', 'test', 'test'), ('weiz', '가상칸둘', ${CA}, '가상갑중', 2024, 'archived', 'test', 'test'), ('weiz', '가상칸셋', ${CA}, '', 2026, 'active', 'test', 'test');
    insert into class.courses (workspace_id, name) values ('weiz', '2028 가상반');
    insert into class.enrollments (course_id, student_id) select c.id, s.id from class.courses c, people.students s where c.name = '2028 가상반' and s.name in ('가상칸하나', '가상칸둘');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values ('weiz', 'naesin', 2025, ${CA}, 1, '중간', '수학', 'naesin.results:가상칸');
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, '가상나래', s.id, s.name, v.g, 80, 'legacy', 'nc' || v.g from (values ('중3'), ('중2')) v(g), assess.assessments a, org.schools s where a.legacy_ref = 'naesin.results:가상칸' and s.workspace_id = 'weiz' and s.name = '가상갑중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|가상나래|0|' || v.g, jsonb_build_object('kind', 'q_a3', 'rows', 1), '{}', 'r' from (values (2023), (2024)) v(g);
  `);
});

const open = async (page: Page, to: string) => { await page.setViewportSize({ width: 1707, height: 897 }); await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장"); await page.goto(`/#/weiz/${to}`); };
const shot = async (page: Page, n: string) => {
  await expect(page.locator(".loading, main.main[aria-busy=true], .net-bar")).toHaveCount(0, { timeout: 30_000 });
  for (const w of [1280, 1707]) { await page.setViewportSize({ width: w, height: 897 }); await page.waitForTimeout(400); await page.screenshot({ path: `test-results/shots/name_cells/${n}_${w}.png` }); }
};
const heads = async (t: Locator) => (await t.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]+$/, "").trim());
/** 머리글 이름으로 그 칸의 글을 위에서 아래로 */
const col = async (t: Locator, h: string) => { const i = (await heads(t)).indexOf(h); return (await t.locator("tbody tr").evaluateAll((l, k) => l.map((x) => (x.children[k] as HTMLElement | undefined)?.innerText.trim() ?? ""), i)); };
/** 1280 · 1707 에서 표가 상자 안에 들고 글이 칸 밖으로 나가지 않음 */
async function fits(page: Page, t: Locator): Promise<void> {
  for (const width of [1280, 1707]) {
    await page.setViewportSize({ width, height: 897 }); await page.waitForTimeout(300);
    const m = await t.evaluate((x) => { const b = x.closest<HTMLElement>(".tbox")!; return { over: b.scrollWidth - b.clientWidth, cut: [...x.querySelectorAll<HTMLElement>("th,td")].filter((y) => y.scrollWidth > y.clientWidth + 1).map((y) => y.innerText.trim()) }; });
    expect.soft(m.over, `${width}: 표가 상자 안`).toBeLessThanOrEqual(1); expect.soft(m.cut, `${width}: 잘린 글`).toEqual([]);
  }
}

test("학생 목록: 최근 연도는 검색 중에만, 상태는 [명단에서 뺀 학생도 보기]를 켰을 때만 제 칸에", async ({ page }) => {
  await open(page, "students");
  const t = page.locator(".main table").first(), search = page.getByLabel("학생 검색"), arch = page.getByRole("checkbox", { name: "명단에서 뺀 학생도 보기" });
  await expect(t.locator("tbody tr")).toHaveCount(2);
  expect(await heads(t)).toEqual(["이름", "센터", "학교", "중1 입학", "구분", "마지막 수정"]);
  await search.fill("가상칸");
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await shot(page, "1_학생목록_검색중");
  expect.soft(await heads(t)).toEqual(["이름", "센터", "학교", "중1 입학", "구분", "최근 연도", "마지막 수정"]);
  await arch.check();
  await expect(t.locator("tbody tr")).toHaveCount(3);
  await shot(page, "2_학생목록_검색중_보관보기");
  expect.soft((await col(t, "이름")).sort()).toEqual(["가상칸둘", "가상칸셋", "가상칸하나"]);
  expect(await heads(t)).toEqual(["이름", "센터", "학교", "중1 입학", "구분", "최근 연도", "상태", "마지막 수정"]);
  await expect(t.locator("tbody tr", { hasText: "가상칸셋" }).locator("td").nth(2), "학교가 없으면 -").toHaveText("-");
  await fits(page, t);
  // 정렬: 최근 연도가 없는 학생("-")은 오름차순에서 맨 아래 · 내림차순에서 맨 위(공용 표와 같음), 상태는 가나다
  const press = (h: string) => t.locator("thead th", { hasText: h }).click();
  const Y = expect.stringMatching(/^\d{4}년$/);
  await press("최근 연도"); expect(await col(t, "최근 연도")).toEqual([Y, Y, "-"]);
  await press("최근 연도"); expect(await col(t, "최근 연도")).toEqual(["-", Y, Y]);
  await press("상태"); expect(await col(t, "상태")).toEqual(["명단에 있음", "명단에 있음", "명단에서 뺌"]);
  await press("상태"); expect(await col(t, "상태")).toEqual(["명단에서 뺌", "명단에 있음", "명단에 있음"]);
  expect((await col(t, "이름"))[2]).toBe("가상칸둘");
  await search.fill("");
  await expect(t.locator("thead")).not.toContainText("최근 연도");
  await shot(page, "3_학생목록_보관보기");
  expect(await heads(t)).toEqual(["이름", "센터", "학교", "중1 입학", "구분", "상태", "마지막 수정"]);
});

test("센터 목록: 과거 자료용은 구분 칸에", async ({ page }) => {
  await open(page, "admin/org");
  const t = page.locator("[data-org=center] table"), old = t.locator("tbody tr", { hasText: "가상옛센터" });
  await expect(old).toHaveCount(1);
  await shot(page, "4_센터목록");
  expect(await heads(t)).toEqual(["센터", "구분", "사용", "고치기"]);
  await expect(old.locator("td").nth(0)).toHaveText("가상옛센터");
  await expect(old.locator("td").nth(1)).toHaveText("과거 자료용");
  expect(await col(t, "구분")).toContain("운영");
  await fits(page, t);
  // 보통 길이의 글은 한 줄, 여덟 글자가 넘는 이름은 두 줄까지(센터 · 학교 표 모두, 선생님이 없어 카드 셋이 나란한 때). wide = 글자 폭이 1할 넓은 글꼴의 컴퓨터
  await expect(page.locator("[data-org=school] td", { hasText: "가상한빛대학교사범대학부속중" }).first()).toBeVisible();
  for (const wide of [false, true]) for (const width of [1280, 1440, 1599, 1600, 1699, 1700, 1707, 1920]) {
    await page.locator(".org-grid").evaluate((e, on) => e.querySelectorAll<HTMLElement>("th,td").forEach((x) => { x.style.letterSpacing = on ? ".09em" : ""; }), wide);
    await page.setViewportSize({ width, height: 897 }); await page.waitForTimeout(400);
    const two = await page.locator(".org-grid table").evaluateAll((l) => l.flatMap((x) => [...x.querySelectorAll("th,td")].filter((c) => !c.querySelector("button")).flatMap((c) => {
      const r = document.createRange(); r.selectNodeContents(c);
      return new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round((q.top + q.bottom) / 2 / 8))).size > ((c as HTMLElement).innerText.trim().length > 8 ? 2 : 1) ? [(c as HTMLElement).innerText] : [];
    })));
    const over = await page.locator(".org-grid .tbox").evaluateAll((l) => l.map((b) => b.scrollWidth - b.clientWidth).filter((x) => x > 1));
    expect.soft(two, `${width}${wide ? " 넓은 글꼴" : ""}: 꺾인 글`).toEqual([]); expect.soft(over, `${width}${wide ? " 넓은 글꼴" : ""}: 표가 카드 안`).toEqual([]);
  }
});

test("한꺼번에 확정: 학년은 학교 옆 제 칸에, 머리글을 누르면 학년 차례로", async ({ page }) => {
  await open(page, "admin/merge");
  const t = page.getByTestId("mq-grp").locator("table");
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await shot(page, "5_한꺼번에확정");
  expect(await heads(t)).toEqual([expect.any(String), "이름", "학교", "학년", "기록 기간", "견준 상대", "확정하면"]);
  expect(new Set(await col(t, "이름"))).toEqual(new Set(["가상나래"]));
  const g = t.locator("thead th", { hasText: "학년" });
  await g.click(); const up = await col(t, "학년");
  await g.click(); const down = await col(t, "학년");
  expect(new Set(up).size).toBe(2); expect(down).toEqual([...up].reverse());
  await fits(page, t);
});
