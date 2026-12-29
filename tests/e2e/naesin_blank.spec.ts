// 내신 화면에 자료가 없을 때의 모습(원장님 12-24 "이거 디자인은 왜 이래요? 그리고 왜 문항 리포트는 안나오죠?"):
//   문항 없는 시험의 문항 리포트 = 까닭 한 줄 + [문항 입력으로 가기](고른 학교 · 학년 · 시험 · 과목 그대로) · 만들 것이 없어 꺼진 단추의 까닭이 글로 보임 · '우리 학생 점수' 상자 안쪽 여백 · 넘침 없음.
//   내신 화면 전부를 자료 없이 열어 상자 안쪽 여백 없음 · 넘침 · 빈 상자 높이를 잰다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, test, type Page } from "@playwright/test";
import { apiCall, type J, shooter, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";

const OWNER = "owner@test.kr", EDITOR = "blank-ed@test.kr", VIEWER = "blank-vw@test.kr";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("blank");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const S: J = {};
let hide: string[] = [];

test.beforeEach(() => test.setTimeout(180_000)); // 화면 여럿을 차례로 엶
test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_naesin', 'analysis')`);
  const o = await token(request, OWNER), rq = (a: string, b: J) => apiCall(request, a, b, o, "weiz");
  const centers = ((await rq("me", {})).centers as J[]).filter((c) => c.workspace_id === "weiz");
  hide = centers.map((c) => String(c.name)).sort((a, b) => b.length - a.length);
  const cid = S.cid = centers[0].id;
  for (const [email, role] of [[EDITOR, "editor"], [VIEWER, "viewer"]]) {
    await token(request, email);
    await rq("userSave", { email, status: "approved", memberships: ["scores_naesin", "analysis"].map((area) => ({ workspace_id: "weiz", area, role, center_ids: null })) });
  }
  await rq("naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '가상중', '중'), ('weiz', ${cid}, '가상이중', '중'), ('weiz', ${cid}, '가상고', '고')`);
  S.school = ((await rq("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상중")!.id;
  // 2학기 기말에만 성적이 있고, 문항(시험지)은 한 건도 없음 — 원장님 사진과 같은 자료
  const ex = await rq("naesinExamEnsure", { center_id: cid, school_year: year, semester: 2, period: "기말", subject: "수학" });
  for (const [name, score] of [["가상하나", 96], ["가상둘", 84.5], ["가상셋", 71]] as [string, number][]) {
    const { id } = await rq("studentSave", { name, center_id: cid });
    sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, detail_subject) values (${ex.id}, '${id}', ${cid}, ${S.school}, '중2', ${score}, '정상', '', '')`);
  }
  await rq("anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
});
/** 리포트가 있는 시험 둘(가상중 1학년 2학기 중간 1문항 · 2학년 1학기 중간 3문항)을 한 번만 넣는다('가상이중' · '가상고'는 늘 없음). 자료 없는 화면을 보는 시험은 모두 이 앞에 둔다 */
async function papers(request: APIRequestContext): Promise<void> {
  if (S.papers) return;
  S.papers = true;
  const o = await token(request, OWNER);
  const one = (no: string) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "[중2] 일차함수 (22개정)", difficulty: "중", variant: "", content: "", note: "" });
  for (const [grade, semester, n] of [[1, 2, 1], [2, 1, 3]]) {
    await apiCall(request, "anaSave", { school_id: S.school, school_year: year, subject: "수학", grade, semester, period: "중간", comment: "", questions: Array.from({ length: n }, (_, i) => one(String(i + 1))) }, o, "weiz");
  }
}

const q = (e: string) => `?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent(e)}`;
async function login(page: Page, email: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await homepageOn(page);
  await page.goto("/");
  await loginAs(page, email, email);
}
/** 같은 창에서 계정 바꾸기 */
async function login2(page: Page, email: string): Promise<void> {
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  await page.goto("about:blank");
  await page.goto("/");
  await loginAs(page, email, email);
}
async function open(page: Page, key: string, e: string): Promise<void> {
  await page.goto(`/#/weiz/naesin/${key}${e ? q(e) : ""}`);
  await page.waitForTimeout(350);
  await expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
}
/** 사진(작업공간 · 센터 이름은 화면에서만 가림) */
async function snap(page: Page, name: string): Promise<void> {
  await page.addStyleTag({ content: ".top .ws-switch, .top .chip.wsname { visibility: hidden }" });
  await page.evaluate((names) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const h of names) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join("센터 1"); }, hide);
  await shot(page, name);
}
/** 상자마다: 글 · 단추 · 카드가 상자 가장자리에 붙거나(8px 안쪽, 상자 폭을 채우는 표 · 머리는 빼고) 상자 밖으로 나간 것 */
const boxFaults = (page: Page): Promise<string[]> => page.evaluate(() => {
  const out: string[] = [];
  // 상자 폭을 채우는 글 줄은 자기 안쪽 여백까지 더해 글이 놓인 자리로 잰다(단추 · 칸은 테두리가 보이므로 상자 그대로)
  const pad = (el: HTMLElement, side: "Left" | "Top" | "Bottom") => (el.matches("p, h3, h4, .note") ? parseFloat(getComputedStyle(el)[`padding${side}`]) : 0);
  for (const box of document.querySelectorAll<HTMLElement>("main.main :is(.card, .rs-card, .rp-panel)")) {
    const b = box.getBoundingClientRect(), name = (box.getAttribute("aria-label") ?? box.innerText).trim().slice(0, 18);
    if (!b.width) continue;
    for (const el of box.querySelectorAll<HTMLElement>("h3, h4, p, .note, .btn, .kpi, .empty, input, select, textarea")) {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest(".tbox")) continue;
      if (r.right > b.right + 1 || r.left < b.left - 1) out.push(`넘침 [${name}] ${el.className || el.tagName} ${Math.round(r.right - b.right)}px`);
      else if (!el.matches(".empty") && (r.left + pad(el, "Left") - b.left < 8 || r.top + pad(el, "Top") - b.top < 8 || b.bottom - r.bottom + pad(el, "Bottom") < 8)) out.push(`여백 없음 [${name}] ${el.className || el.tagName}`);
    }
  }
  return out;
});
const SCREENS = ["input", "stats", "school", "student", "honor", "qinput", "qreport", "qstats", "qlist", "qsettings"];

for (const [who, email] of [["원장", OWNER], ["편집", EDITOR], ["보기", VIEWER]] as const) {
  test(`내신 화면 전부를 자료 없이(${who}): 상자 안쪽 여백 · 넘침`, async ({ page }) => {
    await login(page, email);
    const bad: string[] = [];
    for (const e of ["1-중간", "2-기말"]) for (const key of SCREENS) {
      await open(page, key, e);
      for (const f of await boxFaults(page)) bad.push(`${key} ${e}: ${f}`);
      await snap(page, `${who}_${key}_${e}`);
    }
    expect(bad).toEqual([]);
  });
}

const cond = (page: Page) => page.getByRole("group", { name: "조건", exact: true });
/** 조건 줄에 보이는 차례(왼쪽 → 오른쪽, 위 → 아래) */
const order = (page: Page): Promise<string[]> => cond(page).evaluate((c) => [...c.querySelectorAll<HTMLElement>("select, .seg")].filter((e) => e.offsetParent)
  .map((e) => ({ n: e.getAttribute("aria-label") ?? "", b: e.getBoundingClientRect() })).sort((a, b) => Math.abs(a.b.top - b.b.top) > 12 ? a.b.top - b.b.top : a.b.left - b.b.left).map((x) => x.n));

test("문항 없는 시험의 문항 리포트: 까닭 · [문항 입력으로 가기]가 고른 조건 그대로 · 꺼진 단추의 까닭 · 상자 높이는 내용만큼", async ({ page }) => {
  await login(page, OWNER);
  await open(page, "qreport", "2-기말");
  const box = page.getByTestId("ana-blank");
  await expect(box).toContainText("이 시험은 아직 입력된 문항이 없습니다.");
  await expect(box).toContainText("이 학교에는");
  expect((await box.boundingBox())!.height).toBeLessThan(200);
  for (const name of ["PDF로 저장", "이미지로 저장", "보기·인쇄", "홈페이지로 보내기"]) {
    const b = page.getByRole("button", { name, exact: true });
    await expect(b).toBeDisabled();
    await expect(b).toHaveAccessibleDescription(/문항이 없어 만들 것이 없/);
  }
  await box.getByRole("link", { name: "문항 입력으로 가기" }).click();
  await expect(page.locator("main.main h1")).toHaveText("문항 입력");
  await expect(cond(page).getByLabel("학교", { exact: true })).toHaveValue(String(S.school));
  await expect(cond(page).getByLabel("학년", { exact: true })).toHaveValue("2");
  await expect(cond(page).getByLabel("과목", { exact: true })).toHaveValue("수학");
  await expect(cond(page).getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  await login2(page, VIEWER);
  await open(page, "qreport", "2-기말");
  await expect(page.getByTestId("ana-blank")).toContainText("입력 권한이 있는 선생님이 넣습니다");
  await expect(page.getByRole("link", { name: "문항 입력으로 가기" })).toHaveCount(0);
});

test("리포트 있음 표시: 시험 단추 · 학교 · 학년 고르기 · 없는 시험에서 있는 시험 목록을 눌러 그 리포트로", async ({ page, request }) => {
  await papers(request);
  await login(page, OWNER);
  await open(page, "qreport", "2-기말");
  await expect(page.getByTestId("rep-key")).toBeVisible();
  const exam = (name: string) => cond(page).getByRole("button", { name });
  // 직접 고르지 않은 빈 시험은 자료가 있는 시험으로 열린다(12-26) → 빈 시험을 보려면 시험 단추를 누른다. 새로 고쳐도 그대로
  await expect(exam("1학기 중간")).toHaveAttribute("aria-pressed", "true");
  await exam("2학기 기말").click();
  await expect(exam("2학기 기말")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(exam("2학기 기말")).toHaveAttribute("aria-pressed", "true");
  await expect(exam("1학기 중간")).toHaveClass(/(^| )rep( |$)/);
  for (const n of ["1학기 기말", "2학기 중간", "2학기 기말"]) { await expect(exam(n)).toHaveClass(/norep/); await expect(exam(n)).toBeEnabled(); }
  const group = (lab: string, g: string) => cond(page).getByLabel(lab, { exact: true }).locator(`optgroup[label*="${g}"] option`).allTextContents();
  expect(await group("학교", "리포트 있음")).toEqual(["가상중"]);
  expect(await group("학교", "리포트 없음")).toEqual(["가상이중"]); // 학교급 '중' 을 고른 화면
  expect(await group("학년", "리포트 있음")).toEqual(["1학년", "2학년"]);
  expect(await group("학년", "리포트 없음")).toEqual(["3학년"]);
  // 학교 묶음은 고른 학년 것만(원장님 12-29 — 성적 화면의 학교 옆 건수와 같은 뜻)
  await cond(page).getByLabel("학년", { exact: true }).selectOption("3");
  await expect.poll(() => group("학교", "리포트 있음")).toEqual([]);
  expect(await group("학교", "리포트 없음")).toEqual(["가상중", "가상이중"]);
  await cond(page).getByLabel("학년", { exact: true }).selectOption("2");
  await expect.poll(() => group("학교", "리포트 있음")).toEqual(["가상중"]);
  await snap(page, "없는시험_qreport");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await snap(page, "없는시험_qreport_390");
  await page.setViewportSize({ width: 1707, height: 897 });
  const list = page.getByRole("group", { name: "이 학교에서 리포트가 있는 시험" });
  await expect(list.getByRole("link")).toHaveText(["1학년 2학기 중간 · 1문항", "2학년 1학기 중간 · 3문항"]);
  await list.getByRole("link").first().click();
  await expect(page.locator(".rs-q tbody tr")).toHaveCount(1);
  await expect(cond(page).getByLabel("학년", { exact: true })).toHaveValue("1");
  await expect(exam("2학기 중간")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "PDF로 저장" })).toBeEnabled();
  await open(page, "qreport", "1-중간");
  await expect(page.locator(".rs-q tbody tr")).toHaveCount(3);
  await snap(page, "있는시험_qreport");
  // 펼친 고르기 창은 사진에 안 나와(브라우저가 따로 그림) 목록 꼴로 바꿔 찍는다
  await cond(page).evaluate((c) => { for (const n of ["학교", "학년"]) (c.querySelector(`select[aria-label="${n}"]`) as HTMLSelectElement).setAttribute("size", "6"); const x = c.querySelectorAll<HTMLSelectElement>("select[size]"); x.forEach((s) => { s.style.height = "150px"; }); });
  await snap(page, "고르기_펼친_모습_qreport");
});

test("고르는 순서: 학년도 → 과목 → 학교급 → 학교 → 학년 → 시험(내신 화면 모두) · 1707 에서 한 줄 · 고르기 칸 글이 잘리지 않음", async ({ page, request }) => {
  await papers(request);
  await login(page, OWNER);
  const all = ["학년도", "과목", "학교급", "학교", "학년", "시험"], rows: Record<string, number> = {};
  for (const key of ["input", "stats", "school", "student", "honor", "qinput", "qreport", "qstats", "qlist"]) {
    await open(page, key, "1-중간");
    const o = await order(page);
    expect(o.filter((x) => all.includes(x)), key).toEqual(all.filter((x) => o.includes(x)));
    rows[key] = await cond(page).evaluate((c) => new Set([...c.querySelectorAll<HTMLElement>("select, .seg")].filter((e) => e.offsetParent).map((e) => Math.round((e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2) / 12))).size);
    await snap(page, `순서_${key}`);
  }
  expect(Object.values(rows).every((n) => n === 1), JSON.stringify(rows)).toBe(true);
  // 다른 폭에서도 한 줄(1366 · 1600 근처는 기출 화면의 시험이 둘째 줄로 내려가 재지 않음)
  for (const w of [1920, 1440]) {
    await page.setViewportSize({ width: w, height: 897 });
    const n: Record<string, number> = {};
    for (const key of ["stats", "qreport", "qstats", "qlist"]) { await open(page, key, "1-중간"); n[key] = await cond(page).evaluate((c) => Math.round(c.getBoundingClientRect().height)); }
    expect(Object.values(n).every((h) => h < 70), `${w} ${JSON.stringify(n)}`).toBe(true);
    if (w === 1440) await snap(page, "순서_qlist_1440");
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  // 범위 칸: '고른 학교 전체 학년'이 152px 에 7px 잘리던 것
  const scope = cond(page).getByLabel("범위", { exact: true });
  await scope.selectOption("school_all");
  const cut = await scope.evaluate((s: HTMLSelectElement) => { const c = s.cloneNode(true) as HTMLSelectElement; c.style.cssText = "width:auto;max-width:none;position:absolute"; for (const o of [...c.options]) if (o.value !== "school_all") o.remove(); s.parentElement!.append(c); const d = c.getBoundingClientRect().width - s.getBoundingClientRect().width; c.remove(); return d; });
  expect(cut).toBeLessThanOrEqual(0);
});
