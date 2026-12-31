// 학생 · 반편성(실전특강)이 좁은 노트북 화면(1280 · 1366)에서도 옆으로 밀지 않고 상태 · 반 휴회 · 그만둠까지 보이는지(총괄 12-28). 자료는 모두 가상.
//   메모를 쓸 때 남은 글자 수가 학생 칸을 가리지 않는지 · 학생 넣기에서 일부만 들어가면 알림이 한 번만 나오는지도 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 60_000 }, N = 24;
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("roster_width");
const open = (p: Page) => openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/roster`, 60_000);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

test("준비: 가상 과정 · 반 셋 · 선생님 둘 · 학생 24명(점수 · 담임 · 지난 반 · 메모)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 폭 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 폭 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 뒤 학기", starts_on: "2026-07-01", ends_on: "2026-12-31" }); // 담임을 이어받는 학기(이름 앞 ↳)
  for (const name of ["가상1반", "가상2반", "가상3반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  for (const name of ["가상갑", "가상을"]) await call(request, "staffSave", { name, subjects: ["수학"] });
  const m = await call(request, "classMeta");
  [S.term, S.later] = ["가상 폭 학기", "가상 뒤 학기"].map((n) => (m.terms as J[]).find((t) => t.name === n)!.id);
  sql(`insert into people.students (workspace_id, name, school_name, entry_year, center_id) select 'weiz', '가상폭' || lpad(g::text, 2, '0'), '가상한빛중학교', 2024, (select min(id) from org.centers where workspace_id = 'weiz') from generate_series(1, ${N + 3}) g`);
  const all = ((await call(request, "rosterCandidates", { course_id: S.course, q: "가상폭" })).rows as J[]).sort((a, b) => a.name.localeCompare(b.name));
  S.ids = all.map((x) => x.id);
  await call(request, "rosterAdd", { course_id: S.course, student_ids: S.ids.slice(0, N) });
  sql(`with n as (select e.student_id, row_number() over (order by s.name) as i from class.enrollments e join people.students s on s.id = e.student_id where e.course_id = ${S.course})
    update class.enrollments e set class_id = (array[${(m.classes as J[]).map((x) => x.id).join(",")}])[1 + n.i % 3], prev_class = '가상1반', scores = '{"alg": 80.5, "geo": 77.5, "com": 91, "total": 249}',
      homeroom_staff_id = (select id from org.staff where workspace_id = 'weiz' and name = (array['가상갑', '가상을'])[1 + n.i % 2]), note = case when n.i % 3 = 0 then '가상 메모 글입니다' else '' end
    from n where e.course_id = ${S.course} and e.student_id = n.student_id`);
});

test("1280 · 1366 · 1440 · 1707: 옆으로 밀지 않아도 상태 · 반 휴회 · 그만둠이 보이고, 칸의 값이 잘리지 않음(담임을 이어받는 뒤 학기도)", async ({ page }) => {
  await open(page);
  // 1280 · 1707 은 한글 한 글자가 글자 크기만큼 넓은 글꼴(CI)을 흉내 내서도 잰다(class_rank_next.spec.ts 와 같은 방법). 글꼴이 이미 넓은 PC 에서는 그대로만
  const narrow = await page.evaluate(() => { const g = document.createElement("canvas").getContext("2d")!; g.font = `100px ${getComputedStyle(document.body).fontFamily}`; return g.measureText("가").width < 97; });
  for (const term of ["이번 학기", "뒤 학기"]) for (const [w, wide] of [[1280, false], [1366, false], [1440, false], [1707, false], ...(narrow ? [[1280, true], [1707, true]] : [])] as [number, boolean][]) {
    const at = `${term} ${w}${wide ? " 넓은 글꼴" : ""}`, later = term === "뒤 학기";
    if (later && w === 1280 && !wide) await page.goto(`/#/weiz/class/${S.later}/roster`);
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 768 });
    const t = page.getByRole("table", { name: "학생·반편성 표" });
    await expect(t.locator("tbody tr")).toHaveCount(N, long);
    if (later) await expect(t.locator("tbody tr").first().getByLabel(/담임$/).locator("option:checked")).toHaveText(/^↳ /, long);
    await t.evaluate((el, on) => el.querySelectorAll<HTMLElement>("*").forEach((x) => { x.style.letterSpacing = on ? ".09em" : ""; }), wide);
    await page.waitForTimeout(500);
    await shot(page, `표_${at.replaceAll(" ", "_")}`);
    const m = await t.evaluate((el) => {
      const wrap = el.closest(".gridwrap")!, b = wrap.getBoundingClientRect(), cv = document.createElement("canvas").getContext("2d")!, cut: string[] = [];
      const row = el.querySelector("tbody tr")!, tds = [...row.children].slice(-3).map((x) => x.getBoundingClientRect());
      for (const s of row.querySelectorAll<HTMLSelectElement | HTMLInputElement>("select, input")) {
        const c = getComputedStyle(s), txt = s instanceof HTMLSelectElement ? s.selectedOptions[0].text : s.value, room = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight);
        cv.font = c.font;
        if (!/메모$/.test(s.getAttribute("aria-label") ?? "") && (cv.measureText(txt).width > room + 1 || (s instanceof HTMLInputElement && s.scrollWidth > s.clientWidth + 1))) cut.push(`${s.getAttribute("aria-label")} '${txt}' 글 ${Math.round(cv.measureText(txt).width)} > 칸 ${Math.round(room)}`);
      }
      for (const x of row.querySelectorAll("button, .chip")) { const r = x.getBoundingClientRect(), c = x.closest("td")!.getBoundingClientRect(); if (r.left < c.left - 1 || r.right > c.right + 1) cut.push(`${x.textContent} 단추가 칸을 넘음`); }
      return { over: wrap.scrollWidth - wrap.clientWidth, out: tds.filter((r) => r.right > b.left + wrap.clientWidth + 2 || r.left < b.left).length, cut, cols: [...row.children].map((x) => Math.round(x.getBoundingClientRect().width)).join(" ") };
    });
    console.log(at, JSON.stringify(m));
    expect.soft(m.out, `${at}: 보이지 않는 오른쪽 세 칸`).toBe(0);
    expect.soft(m.over, `${at}: 표가 상자를 넘은 폭`).toBeLessThanOrEqual(1);
    expect.soft(m.cut, `${at}: 잘린 값`).toEqual([]);
  }
});

test("이름이 긴 반 · 담임이라 1280 에서 표가 넘쳐도 상태 · 반 휴회 · 그만둠은 오른쪽에 붙어 보이고 눌림", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  sql("update org.staff set name = '가상이름이아주긴담임선생님' where name = '가상갑'");
  await open(page);
  const t = page.getByRole("table", { name: "학생·반편성 표" });
  await expect(t.locator("tbody tr")).toHaveCount(N, long);
  expect(await t.evaluate((el) => el.closest(".gridwrap")!.scrollWidth - el.closest(".gridwrap")!.clientWidth), "시험이 뜻이 있으려면 표가 넘쳐야 함").toBeGreaterThan(10);
  await shot(page, "넘침_1280");
  const hit = () => t.evaluate((el) => {
    const wrap = el.closest(".gridwrap")!, b = wrap.getBoundingClientRect();
    return [...el.querySelector("tbody tr:nth-child(3)")!.children].slice(-3).map((td) => { const r = td.getBoundingClientRect(), x = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return r.right <= b.left + wrap.clientWidth + 2 && !!x && td.contains(x); });
  });
  expect(await hit()).toEqual([true, true, true]);
  await t.evaluate((el) => { el.closest(".gridwrap")!.scrollLeft = 9999; });
  expect(await hit(), "끝까지 밀어도").toEqual([true, true, true]);
  sql("update org.staff set name = '가상갑' where name = '가상이름이아주긴담임선생님'");
});

test("그만둔 학생의 [다시 수강]: 1280 에서도 단추가 칸을 넘지 않고 글이 잘리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 768 });
  sql("update class.enrollments set status = 'left' where student_id = (select id from people.students where name = '가상폭02')");
  await open(page);
  await page.getByLabel("그만둔 학생도 보기").check();
  const b = page.getByRole("button", { name: "가상폭02 다시 수강" });
  await expect(b).toBeVisible(long);
  await shot(page, "다시수강_1280");
  expect(await b.evaluate((el) => { const r = el.getBoundingClientRect(), c = el.closest("td")!.getBoundingClientRect(); return [r.left >= c.left, r.right <= c.right + 1, r.top >= c.top, r.bottom <= c.bottom + 1, el.scrollWidth <= el.clientWidth + 1, el.scrollHeight <= el.clientHeight + 1]; })).toEqual([true, true, true, true, true, true]);
  // 날짜가 있는 그만둠: 상태 칸의 "(○년 ○월 ○일까지 수강)"이 메모를 가리거나 표를 넘치게 하지 않는다
  sql("insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) select course_id, student_id, '2026-12-16', class_id, null, '그만둠' from class.enrollments where student_id = (select id from people.students where name = '가상폭02')");
  await page.reload();
  await page.getByLabel("그만둔 학생도 보기").check();
  const row = page.locator("main tbody tr", { hasText: "가상폭02" });
  await expect(row.locator("[data-left]")).toHaveText("(2026년 12월 15일까지 수강)", long); // 올해가 아닌 날은 연도까지(class_quit.ts) — 가장 긴 글로 잰다
  // 이 PC 글꼴 그대로 · 한글 한 글자가 글자 크기만큼 넓은 글꼴(CI)을 흉내 내서
  const narrow = await page.evaluate(() => { const g = document.createElement("canvas").getContext("2d")!; g.font = `100px ${getComputedStyle(document.body).fontFamily}`; return g.measureText("가").width < 97; });
  for (const wide of narrow ? [false, true] : [false]) for (const px of [1280, 1366, 1440, 1707]) {
    const w = `${px}${wide ? "_넓은글꼴" : ""}`;
    await page.setViewportSize({ width: px, height: 768 });
    await page.locator("table.roster").evaluate((t, on) => t.querySelectorAll<HTMLElement>("*").forEach((x) => { x.style.letterSpacing = on ? ".09em" : ""; }), wide);
    await page.waitForTimeout(500);
    await shot(page, `그만둔날_${w}`);
    const m = await row.evaluate((el) => { const wrap = el.closest(".gridwrap")!, r = (q: string) => el.querySelector(q)!.getBoundingClientRect(), st = r(".ro-st"), nt = r("[data-left]"); return { over: wrap.scrollWidth - wrap.clientWidth, memo: Math.round(st.left - r('input[aria-label$="메모"]').right), text: nt.left >= st.left - 1 && nt.right <= st.right + 1 }; });
    console.log("그만둔 날", w, JSON.stringify(m));
    // 두 단추의 글은 낱말 사이에서만 갈린다: 1599 아래는 두 줄, 1707 은 한 줄(총괄 12-31)
    const lines = (name: string) => page.getByRole("button", { name, exact: true }).evaluate((el) => {
      const g = document.createRange(), n = [...el.childNodes].find((x) => x.textContent!.trim())!, out: [number, string][] = [];
      [...n.textContent!].forEach((ch, i) => { if (!ch.trim()) return; g.setStart(n, i); g.setEnd(n, i + 1); const y = Math.round(g.getBoundingClientRect().top); if (out.at(-1)?.[0] === y) out.at(-1)![1] += ch; else out.push([y, ch]); });
      return out.map((x) => x[1]);
    });
    expect.soft(await lines("가상폭02 그만둔 날 고치기"), `${w}: [날짜 고치기]`).toEqual(px < 1600 ? ["날짜", "고치기"] : ["날짜고치기"]);
    expect.soft(await lines("반 옮기기·쉬기: 가상폭03"), `${w}: [옮기기·쉬기]`).toEqual(px < 1600 ? ["옮기기·", "쉬기"] : ["옮기기·쉬기"]);
    if (!wide && px !== 1366 && px !== 1440) await prPhoto(page, 952, `quit-row-${px}`, px as 1280 | 1707);
    expect.soft(m.over, `${w}: 표가 상자를 넘은 폭`).toBeLessThanOrEqual(1);
    expect.soft(m.memo, `${w}: 메모 칸과 상태 칸 사이`).toBeGreaterThanOrEqual(0);
    expect.soft(m.text, `${w}: 글이 상태 칸 안`).toBe(true);
  }
  sql("delete from class.class_moves where kind = '그만둠' and student_id = (select id from people.students where name = '가상폭02')");
  sql("update class.enrollments set status = 'active' where student_id = (select id from people.students where name = '가상폭02')");
});

test("메모를 쓰는 동안의 남은 글자 수: 윗줄 학생의 칸을 가리지 않음", async ({ page }) => {
  for (const [w, h] of [[1707, 897], [1280, 768]]) {
    await page.setViewportSize({ width: w, height: h });
    if (w === 1707) await open(page);
    const box = page.getByLabel("가상폭02 메모", { exact: true });
    await expect(box).toBeVisible(long);
    await box.click();
    await expect(page.locator("[data-left]")).toHaveAttribute("data-left", /^남은 글자 \d+ \/ 500자$/);
    await shot(page, `메모_${w}`);
    expect(await page.locator("[data-left]").evaluate((el) => el.tagName), "글자 수는 표 머리의 빈 칸에").toBe("TH");
    await box.blur();
    await expect(page.locator("[data-left]")).toHaveCount(0);
  }
});

test("학생 넣기에서 일부만 들어감: 같은 알림은 한 번만 · 'N명 고름'은 한 줄", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await open(page);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click(long);
  const d = page.getByRole("dialog", { name: "학생 넣기" });
  await d.getByLabel("이름 붙여넣기").fill([1, 2, 3].map((n) => `가상폭${N + n}`).join("\n"));
  await d.getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(d.getByTestId("paste-sum")).toContainText("3명 중 3명 골랐습니다", long);
  let first = true;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "rosterAdd" || !first) return r.fallback();
    first = false;
    return r.continue({ postData: JSON.stringify({ ...b, student_ids: b.student_ids.slice(0, 2) }) });
  });
  await d.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(d.getByTestId("add-left")).toContainText("2명을 넣었습니다. 1명은 아직 들어가지 않았습니다", long);
  expect.soft(await page.getByText("1명은 아직 들어가지 않았습니다").count(), "같은 알림 수(뜨자마자 — 저절로 접히기를 기다리지 않음)").toBe(1);
  await shot(page, "학생넣기_일부만");
  const s = d.getByText("1명 고름", { exact: true });
  expect(await s.evaluate((el) => el.getClientRects().length === 1 && el.getBoundingClientRect().height < 30), "'1명 고름'이 한 줄").toBe(true);
});
