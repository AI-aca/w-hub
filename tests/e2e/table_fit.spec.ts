// 표가 제 상자(카드) 밖으로 나가지 않음(원장님 12-27 — 시간표 › 선생님별 한눈표). 회차 4 · 30 · 60 × 반 1 · 4 · 8, 폭 1707 · 1280.
//   칸이 많아 다 들어가지 않으면 상자 안에서 옆으로 넘기고 첫 칸(반 · 날짜)은 붙어 있다. 같은 흠이 있던 수업 현황 · 시간표 요일별 시간표도 반 8개로 잰다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { OWNER, seedBase, type J, sql, token, call } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {}, CLS = [1, 4, 8], SES = [4, 30, 60];
test.beforeEach(({ page }) => { test.setTimeout(400_000); page.setDefaultTimeout(90_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  S.ws = (me.workspaces as J[])[0].id;
  // 과정 셋(반 1 · 4 · 8) × 학기 셋(회차 4 · 30 · 60). 선생님 한 명이 반을 돌아가며 맡고, 회차 6번에 하나는 휴강 없이 모두 수업
  sql(`with t as (insert into org.staff (workspace_id, name) values ('${S.ws}', '가상표선생') returning id),
      c as (insert into class.courses (workspace_id, name) select '${S.ws}', '가상표 과정' || n from unnest(array[${CLS}]) n returning id, substr(name, 7)::int as n)
    insert into class.subjects (course_id, name, category, sort) select c.id, x.name, x.cat, x.s from c cross join (values ('대수', '수학', 1), ('생명과학', '과학', 2)) x(name, cat, s) cross join t;
    insert into class.classes (course_id, name, sort) select c.id, 'W' || g || '반', g from class.courses c cross join lateral generate_series(1, substr(c.name, 7)::int) g where c.name like '가상표 과정%';
    insert into class.terms (course_id, name, starts_on, ends_on) select c.id, '회차 ' || n, current_date - 10, current_date + 80 from class.courses c cross join unnest(array[${SES}]) n where c.name like '가상표 과정%';
    insert into class.sessions (term_id, on_date, start_t, end_t, week_label) select t.id, current_date - 10 + g, '18:30', '21:30', g || '주' from class.terms t cross join lateral generate_series(1, substr(t.name, 4)::int) g where t.name like '회차 %';
    insert into class.session_cells (session_id, class_id, subject_id, staff_id)
      select s.id, k.id, (select id from class.subjects b where b.course_id = t.course_id order by (b.sort + k.sort + s.id) % 2, b.sort limit 1), (select id from org.staff where name = '가상표선생')
      from class.sessions s join class.terms t on t.id = s.term_id join class.classes k on k.course_id = t.course_id where t.name like '회차 %';
    insert into class.slots (term_id, weekday, start_t, end_t) select t.id, d, '18:30', '21:30' from class.terms t cross join generate_series(5, 6) d where t.name like '회차 %';
    insert into class.slot_cells (slot_id, class_id, subject_id, staff_id)
      select s.id, k.id, (select id from class.subjects b where b.course_id = t.course_id order by (b.sort + k.sort) % 2 limit 1), (select id from org.staff where name = '가상표선생')
      from class.slots s join class.terms t on t.id = s.term_id join class.classes k on k.course_id = t.course_id where t.name like '회차 %';
    insert into class.subjects (course_id, name, category, sort) select c.id, x.name, x.cat, x.s from class.courses c cross join (values ('기하', '수학', 3), ('조합', '수학', 4), ('확률', '수학', 5), ('물리', '과학', 6), ('화학', '과학', 7), ('지구과학', '과학', 8)) x(name, cat, s) where c.name = '가상표 과정8';
    insert into people.students (workspace_id, name, center_id, school_name, entry_year) select '${S.ws}', '가상표학생' || g, (select min(id) from org.centers where workspace_id = '${S.ws}'), '가상중학교', extract(year from current_date)::int - 1 from generate_series(1, 6) g;
    insert into class.enrollments (course_id, student_id, class_id) select k.course_id, s.id, k.id from people.students s join class.classes k on k.name = 'W1반' join class.courses c on c.id = k.course_id and c.name = '가상표 과정8' where s.name like '가상표학생%';
    insert into class.records (session_id, class_id, student_id, test) select x.id, k.id, e.student_id, 66.5 from class.enrollments e join class.classes k on k.id = e.class_id join class.sessions x on x.on_date < current_date join class.terms t on t.id = x.term_id and t.course_id = k.course_id and t.name = '회차 60' join people.students s on s.id = e.student_id and s.name like '가상표학생%';
    insert into class.weeks (term_id, category, no, label) select t.id, '수학', g, g || '주차' from class.terms t cross join generate_series(1, 8) g where t.name like '회차 %';
    analyze`);
  const o = await token(request, OWNER.email, OWNER.email), m = await call(request, o, "classMeta", {}, S.ws);
  S.courses = m.courses; S.terms = m.terms; S.owner = owner;
  S.mock = (await call(request, o, "mockCreate", { school_year: new Date().getFullYear(), round: 1, title: "가상표 모의고사" }, S.ws)).id;
});
async function login(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.email);
}
const term = (cls: number, ses: number) => (S.terms as J[]).find((t) => t.name === `회차 ${ses}` && t.course_id === (S.courses as J[]).find((c) => c.name === `가상표 과정${cls}`)!.id)!.id;
/** 표마다: 보이는 오른쪽 끝(미는 상자에서 잘린 자리)이 카드 밖 · 본문이 옆으로 밀림 · 첫 칸 글이 꺾임 */
const bad = (page: Page) => page.evaluate(() => {
  const out: string[] = [], c = document.querySelector<HTMLElement>("main.main>.content")!;
  if (c.scrollWidth > c.clientWidth + 1) out.push(`본문이 옆으로 ${c.scrollWidth - c.clientWidth}px`);
  for (const t of c.querySelectorAll("table")) {
    if (!t.getClientRects().length) continue;
    const box = t.closest(".card, .gridwrap, .content")!;
    let right = t.getBoundingClientRect().right;
    for (let p = t.parentElement; p; p = p.parentElement) { if (getComputedStyle(p).overflowX !== "visible") right = Math.min(right, p.getBoundingClientRect().right); if (p === box) break; }
    const over = Math.round(right - box.getBoundingClientRect().right);
    if (over > 1) out.push(`${t.getAttribute("aria-label") ?? "표"} 상자 밖 ${over}px`);
    for (const td of t.querySelectorAll("tbody tr>td:first-child")) { const r = document.createRange(); r.selectNodeContents(td); if (/^W\d반$/.test(td.textContent!.trim()) && new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > 1) { out.push(`${td.textContent!.trim()} 꺾임`); break; } }
    for (const td of t.querySelectorAll("tbody td.num")) { const r = document.createRange(); r.selectNodeContents(td); if (/^[\d.]+$/.test(td.textContent!.trim()) && new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > 1) { out.push(`숫자 ${td.textContent!.trim()} 꺾임`); break; } }
  }
  return out;
});
const shotOf = async (page: Page, name: string) => { await expect(page.locator("main.main[aria-busy], main.main[data-net]")).toHaveCount(0); await page.waitForTimeout(300); await page.screenshot({ path: `test-results/shots/table_fit/${name}.png` }); };

test("선생님별 한눈표: 회차 4 · 30 · 60 × 반 1 · 4 · 8 이 상자 안 · 반 이름 한 줄 · 넘치면 옆으로 넘기고 첫 칸은 붙음", async ({ page }) => {
  await login(page);
  const all: string[] = [];
  for (const c of CLS) for (const s of SES) {
    await page.goto(`/#/${S.ws}/class/${term(c, s)}/byteacher`);
    const t = page.getByRole("table", { name: "날짜별로 맡은 과목" });
    await expect(t.locator("thead th")).toHaveCount(s + 1); await expect(t.locator("tbody tr")).toHaveCount(c);
    for (const w of [1707, 1280]) {
      await page.setViewportSize({ width: w, height: 897 }); await page.waitForTimeout(400);
      await t.evaluate((e) => e.closest(".card")!.scrollIntoView({ block: "end" }));
      await shotOf(page, `한눈표_반${c}_회차${s}_${w}`);
      all.push(...(await bad(page)).map((x) => `반${c} 회차${s} ${w}: ${x}`));
      const m = await t.evaluate((e) => {
        const b = e.parentElement!, f = e.querySelector("tbody td")!, x0 = f.getBoundingClientRect().left;
        b.scrollLeft = 9999; const moved = b.scrollLeft, dx = Math.round(f.getBoundingClientRect().left - x0), end = Math.round(e.getBoundingClientRect().right - b.getBoundingClientRect().right);
        const cards = [...document.querySelectorAll(".content .card")].map((k) => Math.round(k.getBoundingClientRect().right));
        return { roll: b.scrollWidth > b.clientWidth + 1, moved, dx, end, cards: new Set(cards).size };
      });
      if (m.roll && (!m.moved || m.dx || Math.abs(m.end) > 1)) all.push(`반${c} 회차${s} ${w}: 끝까지 넘어가지 않거나 첫 칸이 움직임 ${JSON.stringify(m)}`);
      if (m.cards !== 1) all.push(`반${c} 회차${s} ${w}: 위아래 상자의 오른쪽 끝이 다름`);
    }
    await page.setViewportSize({ width: 1707, height: 897 });
  }
  expect(all).toEqual([]);
});

test("반 8개: 수업 현황 · 요일별 시간표 · 날짜별 수업 · 진도 · 평가(과목 8개) 표도 상자 안 · 숫자는 꺾이지 않음(1707 · 1280)", async ({ page }) => {
  await login(page);
  const all: string[] = [];
  for (const k of ["overview", "summary", "detail", "math", "dash"]) {
    await page.goto(`/#/${S.ws}/class/${term(8, 60)}/${k}`);
    await expect(page.locator(".main table").first()).toBeVisible();
    for (const w of [1707, 1280]) {
      await page.setViewportSize({ width: w, height: 897 }); await page.waitForTimeout(600);
      await shotOf(page, `${k}_반8_${w}`);
      all.push(...(await bad(page)).map((x) => `${k} ${w}: ${x}`));
      if (k === "math") for (const at of [0, 9999]) { // 맨 왼쪽 주차 이름(누르면 이름 바꾸기 · 삭제)은 옆으로 넘기지 않아도 다 보이고 눌린다
        const b = page.getByRole("button", { name: "1주차 이름 바꾸기 · 삭제", exact: true });
        await b.evaluate((e, x) => { e.closest("table")!.parentElement!.scrollLeft = x; }, at); await page.waitForTimeout(200);
        const seen = await b.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left + 2, r.right - 2].every((x) => e.contains(document.elementFromPoint(x, r.top + r.height / 2))) && r.right <= e.closest("table")!.parentElement!.getBoundingClientRect().right + 1; });
        if (!seen) all.push(`진도 ${w}: 주차 이름이 가려짐(옆으로 ${at})`);
      }
    }
  }
  expect(all).toEqual([]);
});

test("[설명] 풍선이 화면 오른쪽 밖으로 나가지 않음(모의고사 설정 1280)", async ({ page }) => {
  await login(page); await page.setViewportSize({ width: 1280, height: 897 });
  await page.goto(`/#/${S.ws}/mock/${S.mock}/settings`);
  const tips = page.locator(".main details.qtip:visible > summary");
  await expect(tips.first()).toBeVisible();
  for (let i = 0; i < await tips.count(); i++) {
    await tips.nth(i).click(); await page.waitForTimeout(200);
    const b = await page.locator(".main details.qtip[open] .qtip-b").first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
    expect(b[1], `${i + 1}번째 [설명]`).toBeLessThanOrEqual(b[2]); expect(b[0]).toBeGreaterThan(0);
    if (!i) await shotOf(page, "설명풍선_1280");
    await tips.nth(i).click();
  }
});

test("진도 표: [중요] 칸 · 단추 없음 · 바뀐 내역에도 안 보임 · DB 의 값은 진도 글을 고쳐도 그대로", async ({ page, request }) => {
  const id = term(4, 30), t = await call(request, S.owner, "classTerm", { term_id: id }, S.ws), w = (t.weeks as J[]).find((x) => x.label === "1주차")!;
  const m = await call(request, S.owner, "classMeta", {}, S.ws), course = (S.terms as J[]).find((x) => x.id === id)!.course_id;
  const at = { week_id: w.id, subject_id: (m.subjects as J[]).find((x) => x.course_id === course && x.name === "대수")!.id, class_id: (m.classes as J[]).find((x) => x.course_id === course && x.name === "W1반")!.id };
  await call(request, S.owner, "currSave", { ...at, field: "content", value: "가상 진도", from: "" }, S.ws);
  await call(request, S.owner, "currSave", { ...at, field: "important", value: true, from: false }, S.ws);
  await login(page);
  await page.goto(`/#/${S.ws}/class/${id}/math`);
  const c = page.getByLabel("1주차 W1반", { exact: true });
  await expect(c).toHaveValue("가상 진도");
  await expect(page.locator(".main")).not.toContainText("중요");
  await shotOf(page, "진도_반4_1707");
  await c.fill("가상 진도 고침"); await c.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.reload(); await expect(c).toHaveValue("가상 진도 고침");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(d).toContainText("가상 진도 고침"); await expect(d).not.toContainText("중요");
  const back = ((await call(request, S.owner, "classTerm", { term_id: id }, S.ws)).curriculum as J[]).find((x) => x.week_id === at.week_id && x.class_id === at.class_id && x.subject_id === at.subject_id)!;
  expect([back.content, back.important]).toEqual(["가상 진도 고침", true]);
});
