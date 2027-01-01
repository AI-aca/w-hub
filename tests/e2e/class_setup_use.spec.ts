// 실전특강 설정 › 반 표: '쓰임' 한 칸에 넷이 들어 있던 것을 칸마다 숫자 하나로(원장님 "한 열에 여러개 들어 있는건 열 구분" — 총괄 12-29). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { sql } from "./click_audit_seed";
import { resetDb } from "./fixtures";
import { prShot } from "./pr_shot";

const expect = baseExpect.configure({ timeout: 45_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeAll(resetDb);
const S: J = {}, shot = shooter("class_setup_use");

test("준비: 반 셋 · 학생 셋 · 수업과 기록 하나", async ({ request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  await call("classSetup", { kind: "course", name: "가상 쓰임 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 쓰임 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  for (const name of ["가상쓰임1반", "가상쓰임2반", "가상쓰임3반"]) await call("classSetup", { kind: "class", course_id: course, name });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  const m = await call("classMeta");
  Object.assign(S, { course, term: m.terms[0].id, cls: m.classes.map((k: J) => k.id) });
  const ids: string[] = [];
  for (const name of ["가상쓰임하나", "가상쓰임둘", "가상쓰임셋"]) ids.push((await call("studentSave", { name })).id);
  await call("rosterAdd", { course_id: course, student_ids: ids });
  for (const r of (await call("rosterList", { course_id: course })).rows as J[]) await call("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: S.cls[0] });
  const x = (await call("sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "10:00", end_t: "11:00", week_label: "1주차", cells: [{ class_id: S.cls[0], subject_id: m.subjects[0].id, staff_id: null, note: "" }] })).sessions as J[];
  await call("recordSave", { session_id: x[0].id, class_id: S.cls[0], student_id: ids[0], field: "att", value: "출석" });
});
/** 서버가 준 묶인 수(시험마다 새로 연결 — 앞 시험의 연결은 닫힌다) */
const usageNow = async (rq: APIRequestContext): Promise<J[]> => (await apiCall(rq, "classUsage", { course_id: S.course }, await token(rq, "owner@test.kr", "원장"), "weiz")).usage as J[];

const KEYS: Record<string, (u: J) => number> = { 학생: (u) => u.students, 그만둔: (u) => u.left, 시간표: (u) => u.slots + u.sessions, 진도: (u) => u.curriculum, 성적: (u) => u.records, 조치: (u) => u.followups };
const HEAD: Record<string, string> = { 학생: "학생(명)", 그만둔: "그만둔 학생(명)", 시간표: "시간표(칸)", 진도: "진도(칸)", 성적: "성적(건)", 조치: "조치(건)" };
/** 머리 두 줄 · 칸마다 숫자 하나(서버가 준 수 그대로) · 가운데 · 표가 상자를 넘지 않음 */
async function check(page: Page, cols: string[], usage: J[]): Promise<void> {
  const t = page.getByRole("table", { name: "반 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(3);
  await expect(t.locator("thead tr").first().locator("th")).toHaveText(["반", "짧은 이름", "딸린 기록", "반 담임", "정원", "같이 석차 낼 반", "고치기", "위로", "아래로"]);
  await expect(t.locator("thead tr").nth(1).locator("th")).toHaveText(cols.map((c) => HEAD[c]));
  expect(new Set((await t.locator("thead tr").nth(1).locator("th").evaluateAll((xs) => xs.map((x) => getComputedStyle(x).borderRightWidth)))), "머리 둘째 줄도 칸마다 세로 선(끝 칸 옆에 두 줄짜리 칸이 이어짐)").toEqual(new Set(["1px"]));
  for (const [i, id] of (S.cls as number[]).entries()) {
    const u = usage.find((x) => x.id === id)!;
    await expect(t.locator("tbody tr").nth(i).locator("[data-use]")).toHaveText(cols.map((c) => String(KEYS[c](u))));
  }
  const g = await t.evaluate((e) => {
    const box = e.closest(".tbox")!, mid = (x: Element) => { const r = x.getBoundingClientRect(); return r.left + r.width / 2; }, tr = e.querySelector("tbody tr")!, h2 = [...e.querySelectorAll("thead tr:nth-child(2) th")];
    return { over: box.scrollWidth - box.clientWidth, page: document.documentElement.scrollWidth - innerWidth, align: [...new Set([...tr.querySelectorAll("[data-use]")].map((x) => getComputedStyle(x).textAlign))],
      off: Math.max(...[...tr.querySelectorAll("[data-use]")].map((x, i) => Math.abs(mid(x) - mid(h2[i])))), cells: tr.children.length, left: Math.round(box.getBoundingClientRect().right - tr.lastElementChild!.getBoundingClientRect().right) <= 2 };
  });
  expect(g, "넘침 없음 · 가운데 정렬 · 머리와 칸이 같은 자리 · 오른쪽이 비지 않고 카드 폭을 채움").toEqual({ over: 0, page: 0, align: ["center"], off: 0, cells: 8 + cols.length, left: true });
}
async function open(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`, 60_000);
  const t = page.getByRole("table", { name: "반 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(3);
  await expect(t.locator("tbody tr").first()).toContainText("3"); // 묶인 수가 온 뒤
  await t.scrollIntoViewIfNeeded();
}
for (const [w, h] of [[1707, 897], [1280, 768]]) {
  test(`${w}: 쓰임이 학생 · 시간표 · 진도 · 성적 네 칸, 칸마다 숫자 하나(0 은 0)`, async ({ page, request }) => {
    await open(page, w, h);
    await shot(page, `반표_${w}`);
    await prShot(page, 920, `class-head-${w}`, w);
    const usage = await usageNow(request);
    expect([usage.find((u: J) => u.id === S.cls[0]).students, usage.find((u: J) => u.id === S.cls[1]).students]).toEqual([3, 0]);
    await check(page, ["학생", "시간표", "진도", "성적"], usage);
  });
}
test("그만둔 학생 · 조치 기록이 있는 반이 있으면 그 칸도 나옴(수가 사라지지 않음) · 큰 수여도 1280 에서 넘치지 않음", async ({ page, request }) => {
  sql("update class.enrollments set status = 'left' where student_id = (select id from people.students where name = '가상쓰임셋')");
  const real = await usageNow(request);
  expect(real.find((u) => u.id === S.cls[0])).toMatchObject({ students: 2, left: 1 });
  const big = real.map((u, i) => i ? u : { ...u, students: 3, left: 12, sessions: 1234, curriculum: 456, records: 12345, followups: 78 });
  await page.route("**/api", async (r) => {
    if (!(r.request().postData() ?? "").includes('"classUsage"')) return r.fallback();
    const res = await r.fetch(), j = await res.json();
    return r.fulfill({ response: res, json: { ...j, usage: big } });
  });
  await open(page, 1280, 768);
  await shot(page, "반표_1280_여섯칸");
  await check(page, ["학생", "그만둔", "시간표", "진도", "성적", "조치"], big);
});

test("순서를 바꾼 뒤 새로 넣은 반은 맨 끝 · 거절된 창을 닫으면 '저장 안 됨'이 남지 않음 · [삭제]를 빠르게 두 번 눌러도 물음 창은 하나", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/setup`, 60_000);
  const t = page.getByRole("table", { name: "반 목록" }), names = async () => (await t.locator("tbody tr td:first-child").allInnerTexts()).map((x) => x.trim());
  await t.getByRole("button", { name: "가상쓰임3반 위로", exact: true }).click();
  await expect.poll(names).toEqual(["가상쓰임1반", "가상쓰임3반", "가상쓰임2반"]);
  await page.getByRole("button", { name: "+ 반 추가" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("이름", { exact: true }).fill("가상쓰임새반");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(names).toEqual(["가상쓰임1반", "가상쓰임3반", "가상쓰임2반", "가상쓰임새반"]);
  await shot(page, "새반_맨끝_1707");
  await page.setViewportSize({ width: 1280, height: 768 });
  await shot(page, "새반_맨끝_1280");
  const edit = () => t.getByRole("button", { name: "가상쓰임새반 고치기", exact: true }).click(), said = page.locator(".head .hsave");
  // 거절된 창을 버리고 닫으면 머리에 '저장 안 됨'이 남지 않는다
  await edit();
  await d.getByLabel("이름", { exact: true }).fill("가상쓰임1반");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(said).toHaveText("저장 안 됨");
  await d.getByRole("button", { name: "취소", exact: true }).click();
  await d.last().getByRole("button", { name: "버리고 닫기" }).click();
  await expect(d).toHaveCount(0);
  await expect(said).toHaveText("쓰는 대로 저장됩니다");
  await edit();
  await page.route("**/api", async (r) => { if (String(r.request().postData()).includes('"classUsage"')) await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });
  await d.getByRole("button", { name: "삭제", exact: true }).dblclick();
  await expect(d).toHaveCount(2);
  await page.waitForTimeout(1500); // 두 번째 누름의 물음 창이 늦게 겹쳐 뜨지 않는지
  await expect(d).toHaveCount(2);
  await d.last().getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(names).toEqual(["가상쓰임1반", "가상쓰임3반", "가상쓰임2반"]);
});
