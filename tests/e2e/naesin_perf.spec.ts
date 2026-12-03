// 5-B 검수 M-1 속도 재기: 내신 한 시험 457줄(옛 자료 가장 큰 시험, 53번 §2)·1,000줄 입력표. 검수와 같은 모양의 자료
//   (센터 학교 15곳, 중·고 섞임 → 고등 열이 보임, 학년 1~3, 담당자·상세 과목).
//   잰 것: 처음 그리기 · 칸 저장 · 글자 하나 · 다른 분 입력 반영 · 다른 메뉴에 0.3초/6.5초 갔다 오기 · 바꾼 칸에 커서를 둔 채 다른 메뉴로 가기(화면 오류 0)
//   · 그동안 가장 긴 화면 멈춤(longtask). 평소 시험에서도 돈다(457줄, 한도를 넘으면 실패). NAESIN_ROWS=1000 으로 줄 수를 바꾼다.
//   주의(검수 M-1 원인): Playwright 의 getByText(…) 기다리기를 2만 칸 화면에 한 번 쓰면 그 창의 그 뒤 화면 만들기가 10배 넘게 느려진다(importNode 안).
//   사람이 쓰는 브라우저에는 없는 시험 도구 쪽 일이라, 이 시험은 글자 찾기 대신 화면 글자(innerText)·칸 값으로 기다린다.
//   결과는 console 과 test-results/naesin_perf.json 에 남긴다. 숫자는 이 PC·로컬 서버 기준.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const ROWS = Number(process.env.NAESIN_ROWS ?? 457);
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const out: Record<string, number | string> = { rows: ROWS };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
/** 화면이 할 일을 다 마칠 때까지(두 번의 그림 틀) */
const settle = (page: Page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
async function watchLong(page: Page) {
  await page.evaluate(() => { const w = window as unknown as { __lt: number[] }; w.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__lt.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: false }); });
}
const maxLong = async (page: Page) => Math.max(0, ...(await page.evaluate(() => (window as unknown as { __lt: number[] }).__lt)));
const scoreCount = (page: Page) => page.evaluate(() => document.querySelectorAll('input[aria-label$=" 점수"]').length);
const hasText = (page: Page, t: string) => page.evaluate((x) => document.body.innerText.includes(x), t);
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const cred = await (await rq.get(`${SIGN}?email=owner@test.kr`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test(`내신 ${ROWS}줄 입력표: 처음 그리기·칸 저장·다른 분 반영·다른 메뉴 다녀오기`, async ({ page, request }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin';
    insert into exam_analysis.subjects (workspace_id, center_id, name, layout) select 'weiz', id, '수학', 'basic' from org.centers where workspace_id = 'weiz' and name = '송도';
    insert into org.schools (workspace_id, center_id, name, level) select 'weiz', c.id, '속도' || g || (case when g <= 12 then '중' else '고' end), case when g <= 12 then '중' else '고' end
      from org.centers c, generate_series(1, 15) g where c.workspace_id = 'weiz' and c.name = '송도';
    insert into people.students (workspace_id, name, center_id) select 'weiz', '속도' || lpad(g::text, 4, '0'), c.id from org.centers c, generate_series(1, ${ROWS}) g where c.workspace_id = 'weiz' and c.name = '송도';
    insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) select 'weiz', 'naesin', ${year}, '속도', id, 1, '중간', '수학' from org.centers where workspace_id = 'weiz' and name = '송도';
    insert into assess.attempts (assessment_id, center_id, student_id, school_id, school_name_at, grade_at, score, teacher_name, detail_subject)
      select a.id, a.center_id, s.id, sc.id, sc.name, sc.level || (1 + (s.n % 3)), (s.n * 7) % 101, '담당' || (s.n % 5), case when sc.level = '고' then '수학' || (s.n % 2) else '' end
      from assess.assessments a, (select id, row_number() over (order by name) n from people.students where name like '속도%') s
      join (select id, name, level, row_number() over (order by id) - 1 k from org.schools where name like '속도%') sc on sc.k = s.n % 15 where a.title = '속도';`);
  const ex = (await call(request, "naesinExamGet", { center_id: (await call(request, "naesinBoot")).centers.find((c: J) => c.name === "송도").id, school_year: year, semester: 1, period: "중간", subject: "수학" })).exam.id;
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".main")).toBeVisible();
  // 처음 그리기
  await watchLong(page);
  let t0 = Date.now();
  await page.goto("/#/weiz/scores/naesin");
  await expect(page.getByLabel("학년도")).toBeVisible();
  const c = page.getByLabel("센터");
  if (await c.count()) await c.selectOption({ label: "송도" });
  await expect.poll(() => scoreCount(page), { timeout: 120_000 }).toBe(ROWS);
  await settle(page);
  out.open_ms = Date.now() - t0; out.open_long_ms = await maxLong(page);
  const scores = page.locator('input[aria-label$=" 점수"]');
  // 칸 하나 저장 뒤 다시 그리기
  await scores.nth(4).fill("77.5");
  await watchLong(page);
  t0 = Date.now();
  const done = page.waitForResponse((res) => res.request().postDataJSON()?.action === "naesinCell");
  await scores.nth(4).blur();
  await done;
  await settle(page);
  out.save_ms = Date.now() - t0; out.save_long_ms = await maxLong(page);
  // 글자 하나(점수 범위가 바로 바뀌는 다시 그리기)
  await watchLong(page);
  t0 = Date.now();
  await scores.nth(6).fill("9");
  await settle(page);
  out.type_ms = Date.now() - t0; out.type_long_ms = await maxLong(page);
  await scores.nth(6).blur();
  // 다른 분 입력 반영(5초 확인)
  const r = (await call(request, "naesinExamGet", { id: ex })).rows[Math.min(300, ROWS - 1)];
  await watchLong(page);
  t0 = Date.now();
  await call(request, "naesinCell", { id: ex, attempt_id: r.id, field: "memo", value: "다른분", from: r.memo });
  await expect.poll(() => hasText(page, "다른 분이 입력한 내용을 반영했습니다"), { timeout: 20_000 }).toBe(true);
  out.other_ms = Date.now() - t0; out.other_long_ms = await maxLong(page);
  // 다른 메뉴에 0.3초·6.5초 갔다 오기(검수 M-1 에서 12~14초로 잰 길)
  for (const [k, wait] of [["back_quick", 300], ["back_long", 6500]] as [string, number][]) {
    await page.goto("/#/weiz/home");
    await expect.poll(() => scoreCount(page)).toBe(0);
    await page.waitForTimeout(wait);
    await watchLong(page);
    t0 = Date.now();
    await page.goto("/#/weiz/scores/naesin");
    await expect.poll(() => scoreCount(page), { timeout: 120_000 }).toBe(ROWS);
    await settle(page);
    await page.waitForTimeout(300); await settle(page); // 돌아온 뒤 이어지는 그리기까지
    out[`${k}_ms`] = Date.now() - t0; out[`${k}_long_ms`] = await maxLong(page);
  }
  // 바꾼 칸에 커서를 둔 채 다른 메뉴로(지우는 칸의 change → 저장·다시 그리기가 그리는 도중에 일어남) → 화면 오류 없이 돌아옴
  await scores.nth(8).click();
  await page.keyboard.type("55");
  await page.goto("/#/weiz/home");
  await expect.poll(() => scoreCount(page)).toBe(0);
  await page.goto("/#/weiz/scores/naesin");
  await expect.poll(() => scoreCount(page), { timeout: 120_000 }).toBe(ROWS);
  await settle(page);
  out.page_errors = errors.length;
  console.log("[내신 속도]", JSON.stringify(out));
  mkdirSync(`${import.meta.dirname}/../../test-results`, { recursive: true });
  writeFileSync(`${import.meta.dirname}/../../test-results/naesin_perf${ROWS === 457 ? "" : "_" + ROWS}.json`, JSON.stringify(out, null, 1));
  expect(errors, errors.join("\n")).toEqual([]);
  // 한도(이 PC 측정의 몇 배 — 느린 CI 에서도 넘지 않을 값). 검수에서 잰 12초 멈춤이 다시 생기면 잡힌다.
  const lim = ROWS <= 500 ? 1 : 2.5;
  for (const k of ["open", "back_quick", "back_long", "other"]) expect(out[`${k}_long_ms`] as number, k).toBeLessThan(3000 * lim);
  expect(out.save_long_ms as number).toBeLessThan(1500 * lim);
  expect(out.type_long_ms as number).toBeLessThan(800 * lim);
});
