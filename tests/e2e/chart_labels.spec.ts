// 총괄 결정 01-01: 그래프의 왼쪽 눈금 숫자가 첫 회차의 값 글자 · 맨 아래 회차 이름과 겹치지 않는지 화면에서 잰다.
//   모의고사 성적 추이(학생 · 반 · 센터) · 내신 학교별 / 학생별 점수 변화 · 실전특강 평가 자세히. 모두 가상 자료, 폭 1707 과 1280.
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";

const S: J = {};
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });

test("준비: 모의고사 세 회차 · 내신 세 회차", async ({ request }) => {
  test.setTimeout(120_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.ws = S.wsA; S.c = S.cA;
  const mocks = (await call(request, owner, "mockList", {}, S.ws)).rows as J[];
  // 셋째 회차(대수 · 물리만 문항이 있음)에서 가상학생12 의 물리를 비움 + 넷째 회차는 수학만 있는 시험
  const c = (a: string, b: J) => call(request, owner, a, b, S.ws);
  const last = mocks.filter((x) => x.school_year === 2095).sort((a, b) => a.round - b.round).at(-1)!;
  let g = await c("mockGet", { id: last.id });
  const t = (g.takers as J[]).find((x) => x.name === "가상학생12")!, it = g.items.sci[0].id;
  sql(`delete from assess.item_scores where attempt_id = ${t.id} and item_id = ${it}`);
  S.only = (await c("mockCreate", { school_year: 2095, round: 4, title: "가상 수학만 모의" })).id;
  g = await c("mockGet", { id: S.only });
  await c("mockConfigSave", { id: S.only, ver: g.exam.ver, revs: g.exam.revs, school_year: 2095, round: 4, title: g.exam.title, date: null, conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 50 }], sci: [] }, cutoffs: [] });
  g = await c("mockTakerAdd", { id: S.only, student_ids: S.ids });
  await c("mockPaste", { id: S.only, cells: (g.takers as J[]).map((x, i) => ({ attempt_id: x.id, item_id: g.items.math[0].id, value: 45 - i * 3, from: null })) });
  S.mock = last.id;
  S.cls = (await call(request, owner, "classMeta", {}, S.ws)).classes[0].id;
  const one = `(select a.id from assess.assessments a where a.workspace_id = '${S.ws}' and a.kind = 'naesin' order by a.school_year desc limit 1)`; // 가장 최근 시험(1학기 중간)
  const e = (await call(request, owner, "naesinExamEnsure", { center_id: S.c, school_year: naesinYear - 1, semester: 1, period: "기말", subject: "수학" }, S.ws)).id;
  // 첫 회차가 맨 위(100점)와 맨 아래 눈금에 가까운 두 학교
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    select ${e}, student_id, center_id, school_id, '중1', 51, '정상', '담당A', 'owner@test.kr' from assess.attempts where assessment_id = ${one} and student_id is not null and grade_at = '중2'`);
});

/** 보이는 그림마다: 왼쪽 눈금(끝 맞춤 글자)과 나머지 글자의 잉크 자리가 겹친 짝. 글자 상자는 줄 높이라 위아래를 조금 줄여 잉크만 본다 */
const clash = (page: Page, box: string) => page.locator(box).evaluateAll((svgs) => {
  const out: string[] = []; let n = 0, near = 1e9;
  for (const s of svgs) {
    const all = [...s.querySelectorAll("text")].filter((t) => t.textContent?.trim()).map((t) => { const r = t.getBoundingClientRect(); return { t: t.textContent!.trim(), end: t.getAttribute("text-anchor") === "end", x0: r.left, x1: r.right, y0: r.top + r.height * 0.24, y1: r.bottom - r.height * 0.22 }; });
    for (const a of all.filter((x) => x.end)) for (const b of all.filter((x) => !x.end)) {
      n++;
      const gx = Math.max(a.x0 - b.x1, b.x0 - a.x1), gy = Math.max(a.y0 - b.y1, b.y0 - a.y1);
      near = Math.min(near, Math.max(gx, gy));
      if (gx < 1 && gy < 1) out.push(`눈금 ${a.t} ↔ ${b.t}`);
    }
  }
  return { out, n, near: Math.round(near * 10) / 10 };
});
async function look(page: Page, name: string, box: string, count: number): Promise<void> {
  const bad: string[] = [];
  for (const w of [1707, 1280] as const) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await expect(page.locator(box).first()).toBeVisible();
    expect(await page.locator(box).count(), `${name} 그림 수`).toBeGreaterThanOrEqual(count);
    await page.waitForTimeout(400);
    const c = await clash(page, box);
    expect(c.n, `${name}: 견줄 글자가 있음`).toBeGreaterThan(0);
    console.log(`${name} ${w}: 짝 ${c.n} · 겹침 ${c.out.length} · 가장 가까운 틈 ${c.near}px ${c.out.slice(0, 6).join(" / ")}`);
    bad.push(...c.out.map((x) => `${w} ${x}`));
    await page.locator(box).first().scrollIntoViewIfNeeded();
    await prPhoto(page, 0, `chart-${name}${w === 1280 ? "-1280" : ""}`, w);
  }
  expect.soft(bad, `${name}: 눈금과 겹친 글자`).toEqual([]);
}

test("왼쪽 눈금 숫자가 첫 회차 글자와 겹치지 않음", async ({ page }) => {
  test.setTimeout(150_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  for (const [name, m, n] of [["mock-student", "", 12], ["mock-class", "?m=class", 2], ["mock-center", "?m=center", 2]] as [string, string, number][]) {
    await page.goto(`/#/${S.ws}/mock/${S.mock}/trend${m}`); await page.reload();
    await look(page, name, ".mtrend .trbox svg", n);
  }
  const q = `c=${S.c}&y=${naesinYear}&s=${encodeURIComponent("수학")}`;
  await page.goto(`/#/${S.ws}/naesin/school?${q}`); await page.reload();
  await look(page, "naesin-school", ".nr-line svg[role=img]", 2);
  await page.goto(`/#/${S.ws}/naesin/student?${q}`); await page.reload();
  const box = page.getByRole("combobox", { name: "학생 이름 검색" });
  await box.fill("가상학생11"); await box.press("Enter");
  await look(page, "naesin-student", ".nr-line svg[role=img]", 1);
  await page.goto(`/#/${S.ws}/class/${S.term}/dash/${S.cls}/${S.ids[0]}`); await page.reload();
  await look(page, "class-detail", ".two svg[role=img]", 2);
});
