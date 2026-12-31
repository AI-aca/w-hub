// 내신 › 성적 입력: 저장된 줄의 고르기 칸(학교 · 학년 · 상태)은 보기를 칸에 들어갈 때 채운다(shared/ui/lazy_opts).
//   390줄이면 보기만 2만 개가 넘어 화면 요소의 70% 였다. 첫 시험(보기 수)만 고치기 전 코드에서 실패하고,
//   나머지(겉모습 · 마우스 · 키보드 · 붙여넣기 · 저장되는 값 · 다른 분이 고친 값 · 열람)는 고치기 전에도 똑같이 통과해야 하는 '그대로' 시험이다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { okIfAsked } from "./ask_ok";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${email}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const rowOf = async (rq: APIRequestContext, name: string) => ((await call(rq, "naesinExamGet", { id: S.exam })).rows as J[]).find((r) => r.name === name)!;
/** 열람 계정은 메뉴 첫 화면이 성적 통계라 입력 화면 주소로 연다 */
async function open(page: Page, email = "owner@test.kr", name = "원장", path = "/#/weiz/naesin") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
  await page.goto(path);
  await expect(page.getByLabel("학년도")).toBeVisible();
  const c = page.getByLabel("센터");
  if (await c.count()) await c.selectOption({ label: "달빛(지역)" });
  await expect(page.getByLabel("고르가중 중1 고르01 학교")).toBeVisible();
}
/** 화면이 멈춘 뒤의 사진: 0.2초 사이를 두고 두 번 이어 같은 사진이 나올 때까지(불러오는 동안의 흐림 · 테두리 변화가 섞이지 않게) */
async function still(el: Locator): Promise<Buffer> {
  let last = await el.screenshot();
  await expect.poll(async () => { await el.page().waitForTimeout(200); const now = await el.screenshot(), same = now.equals(last); last = now; return same; }, { message: "화면이 멈춤", timeout: 15_000 }).toBe(true);
  return last;
}
/** 두 사진에서 색값이 2 이상 다른 화소의 수와 자리(없으면 null) */
const pixelDiff = (page: Page, a: Buffer, b: Buffer) => page.evaluate(async ([x, y]) => {
  const read = async (t: string) => {
    const m = await createImageBitmap(new Blob([Uint8Array.from(atob(t), (c) => c.charCodeAt(0))], { type: "image/png" }));
    const g = new OffscreenCanvas(m.width, m.height).getContext("2d")!;
    g.drawImage(m, 0, 0);
    return g.getImageData(0, 0, m.width, m.height);
  };
  const p = await read(x), q = await read(y);
  if (p.width !== q.width || p.height !== q.height) return { size: [p.width, p.height, q.width, q.height] };
  let n = 0, x0 = p.width, y0 = p.height, x1 = -1, y1 = -1, most = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const d = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(p.data[i + k] - q.data[i + k])));
    if (d <= 1) continue; // 색값 1(255 단계) 차이는 그리는 때마다 생기는 반올림 — CI 에서 같은 자리 점 3개가 가끔 1 만큼 달라 흔들렸다(12-24). 2 이상은 그대로 잡음
    const cx = (i / 4) % p.width, cy = Math.floor(i / 4 / p.width);
    n++; most = Math.max(most, d); x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
  }
  return n ? { pixels: n, most, box: [x0, y0, x1, y1] } : null;
}, [a.toString("base64"), b.toString("base64")] as const);
/** 저장된 줄의 고르기 칸들 */
const saved = "tr[data-row] td.sel3 select";
const act = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
const cellDone = (page: Page) => page.waitForResponse((r) => r.request().method() === "POST" && r.request().postDataJSON()?.action === "naesinCell");

test("준비: 학교 셋 · 학생 여섯(중학교 넷 · 고등학교 둘)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_naesin';
    insert into exam_analysis.subjects (workspace_id, center_id, name, layout) select 'weiz', id, '수학', 'basic' from org.centers where workspace_id = 'weiz' and name = '달빛(지역)';
    insert into org.schools (workspace_id, center_id, name, level) select 'weiz', c.id, x.n, x.l from org.centers c, (values ('고르가중', '중'), ('고르나중', '중'), ('고르다고', '고')) x(n, l) where c.workspace_id = 'weiz' and c.name = '달빛(지역)';
    insert into people.students (workspace_id, name, center_id) select 'weiz', '고르0' || g, c.id from org.centers c, generate_series(1, 6) g where c.workspace_id = 'weiz' and c.name = '달빛(지역)';
    insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) select 'weiz', 'naesin', ${year}, '고르기', id, 1, '중간', '수학' from org.centers where workspace_id = 'weiz' and name = '달빛(지역)';
    insert into assess.attempts (assessment_id, center_id, student_id, school_id, school_name_at, grade_at, score, status)
      select a.id, a.center_id, s.id, sc.id, sc.name, v.g, v.p, v.st from (values ('고르01', '고르가중', '중1', 81, '정상'), ('고르02', '고르가중', '중1', 82, '정상'), ('고르03', '고르가중', '중2', null, '미응시'),
        ('고르04', '고르나중', '중3', 84, '정상'), ('고르05', '고르다고', '고1', 85, '정상'), ('고르06', '고르다고', '고2', 86, '정상')) v(n, sc, g, p, st)
      join people.students s on s.name = v.n join org.schools sc on sc.name = v.sc join assess.assessments a on a.title = '고르기';`);
  S.owner = await token(request, "owner@test.kr");
  const cid = (await call(request, "naesinBoot")).centers.find((c: J) => c.name === "달빛(지역)").id;
  S.exam = (await call(request, "naesinExamGet", { center_id: cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).exam.id;
  await token(request, "sel-vw@test.kr");
  await call(request, "userSave", { email: "sel-vw@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role: "viewer" }] });
});

test("보기 수: 열었을 때 칸마다 고른 보기 하나뿐 → 누르거나 커서가 들어온 칸만 모두 채움", async ({ page }) => {
  await open(page);
  const counts = () => page.locator(saved).evaluateAll((l) => (l as HTMLSelectElement[]).map((e) => e.options.length));
  expect(await counts(), "저장된 6줄 × 세 칸").toEqual(Array(18).fill(1));
  await page.getByLabel("고르가중 중1 고르01 학교").focus();
  expect((await counts()).filter((n) => n > 1), "커서가 들어온 칸 하나만").toHaveLength(1);
  // 누름: 목록이 펼쳐지는 것은 mousedown 다음이라, 그 일이 끝나기 전에 모두 들어 있어야 한다
  const n = await page.getByLabel("고르가중 중1 고르02 상태").evaluate((el) => {
    let at = 0;
    document.addEventListener("mousedown", () => { at = (el as HTMLSelectElement).options.length; }, { once: true }); // 칸의 처리 뒤(위로 올라온 다음)
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    return at;
  });
  expect(n).toBeGreaterThan(1);
});

test("겉모습 그대로: 채우기 전과 모두 채운 뒤의 표가 화소까지 같고, 고른 글 · 값도 같음", async ({ page }, info) => {
  await open(page);
  const look = () => page.locator(saved).evaluateAll((l) => (l as HTMLSelectElement[]).map((e) => {
    const b = e.getBoundingClientRect();
    return [e.getAttribute("aria-label"), e.value, e.selectedOptions[0]?.text, b.x, b.y, b.width, b.height].join("|");
  }));
  const tb = page.locator("table.g.mk").first();
  await page.mouse.move(0, 0);
  const p0 = await still(tb), l0 = await look();
  expect(l0[0]).toContain("고르가중 중1 고르01 학교|");
  expect(l0.map((x) => x.split("|")[2]).slice(0, 9)).toEqual(["고르가중", "1학년", "정상", "고르가중", "1학년", "정상", "고르가중", "2학년", "미응시"]);
  await page.evaluate((s) => { for (const e of document.querySelectorAll<HTMLElement>(s)) e.focus({ preventScroll: true }); (document.activeElement as HTMLElement).blur(); }, saved);
  expect(await page.locator(saved).first().evaluate((e) => (e as HTMLSelectElement).options.length)).toBeGreaterThan(2);
  expect(await look()).toEqual(l0);
  const p1 = await still(tb), diff = await pixelDiff(page, p0, p1);
  if (diff) for (const [name, body] of [["채우기 전", p0], ["채운 뒤", p1]] as const) await info.attach(name, { body, contentType: "image/png" });
  expect(diff, "화소까지 같음").toBeNull();
});

test("보기의 내용: 학교는 그 센터 학교 모두 · 학년 셋 · 상태(지금 값이 골라져 있음)", async ({ page }) => {
  await open(page);
  const texts = async (lab: string) => {
    const e = page.getByLabel(lab);
    await e.focus();
    return await e.locator("option").allTextContents();
  };
  expect(await texts("고르나중 중3 고르04 학교")).toEqual(["고르다고", "고르가중", "고르나중"]);
  expect(await texts("고르나중 중3 고르04 학년")).toEqual(["1학년", "2학년", "3학년"]);
  const st = await texts("고르가중 중2 고르03 상태");
  expect(st).toContain("정상");
  expect(st).toContain("미응시");
  await expect(page.getByLabel("고르가중 중2 고르03 상태")).toHaveValue("미응시");
  await expect(page.getByLabel("고르나중 중3 고르04 학교").locator("option:checked")).toHaveText("고르나중");
});

test("키보드: 화살표 · Enter 로 칸을 옮겨 다니고, 글자를 쳐서 고르면 저장", async ({ page, request }) => {
  await open(page);
  await page.getByLabel("고르가중 중1 고르01 학교").focus();
  const go = async (k: string, lab: string) => { await page.keyboard.press(k); expect(await act(page), k).toBe(lab); };
  await go("ArrowRight", "고르가중 중1 고르01 학년");
  await go("ArrowDown", "고르가중 중1 고르02 학년");
  await go("Enter", "고르가중 중2 고르03 학년");
  await go("ArrowUp", "고르가중 중1 고르02 학년");
  await go("ArrowRight", "고르가중 중1 고르02 이름");
  await page.getByLabel("고르가중 중1 고르02 점수").focus();
  await page.keyboard.press("End"); // 글 칸은 글 끝에서만 옆 칸으로
  await go("ArrowRight", "고르가중 중1 고르02 상태");
  await go("ArrowDown", "고르가중 중2 고르03 상태");
  await go("ArrowRight", "고르가중 중2 고르03 담당 선생님");
  await go("ArrowLeft", "고르가중 중2 고르03 상태");
  await page.keyboard.press("Tab");
  expect(await act(page)).toBe("고르가중 중2 고르03 담당 선생님");
  await page.keyboard.press("Shift+Tab");
  // 처음 들어온 칸에서 바로 글자로 고르기(보기가 들어올 때 이미 차 있어야 됨)
  await page.getByLabel("고르나중 중3 고르04 학년").focus();
  const done = cellDone(page);
  await page.keyboard.press("2");
  await done;
  await expect(page.getByLabel("고르나중 중2 고르04 학년")).toHaveValue("2");
  expect((await rowOf(request, "고르04")).grade_at).toBe("중2");
});

test("마우스 · 고르기: 학교 · 학년 · 상태가 고른 값 그대로 저장되고, 학교급을 넘어 옮기면 커서가 따라감", async ({ page, request }) => {
  await open(page);
  const pick = async (lab: string, v: { label: string }) => { const e = page.getByLabel(lab); await e.focus(); const d = cellDone(page); await e.selectOption(v); await d; };
  await pick("고르가중 중1 고르01 상태", { label: "미응시" });
  await pick("고르가중 중1 고르02 학년", { label: "3학년" });
  await pick("고르가중 중3 고르02 학교", { label: "고르나중" });
  const a = await rowOf(request, "고르01"), b = await rowOf(request, "고르02");
  expect([a.status, a.school_name, a.grade_at, b.school_name, b.grade_at, b.status]).toEqual(["미응시", "고르가중", "중1", "고르나중", "중3", "정상"]);
  await expect(page.getByLabel("고르나중 중3 고르02 학교")).toHaveValue(String(b.school_id));
  await pick("고르나중 중3 고르02 학교", { label: "고르다고" });
  await expect(page.getByLabel(/^고르다고 고\d 고르02 학년$/)).toBeFocused();
  // 고른 값으로 되돌려 고르기(같은 칸을 두 번 고쳐도 보이는 값 = 저장된 값)
  await pick("고르가중 중1 고르01 상태", { label: "정상" });
  await expect(page.getByLabel("고르가중 중1 고르01 상태")).toHaveValue("정상");
  expect((await rowOf(request, "고르01")).status).toBe("정상");
});

test("붙여넣기: 점수 · 상태 두 칸씩 → 채우지 않은 상태 칸에도 붙인 값이 보이고 그대로 저장", async ({ page, request }) => {
  await open(page);
  await page.getByLabel("고르가중 중1 고르01 점수").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "91\t정상\n93\t정상\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 2000); // 값이 있던 칸이면 확인 창(총괄 12-27)
  await expect(page.getByLabel("고르가중 중2 고르03 점수")).toHaveValue("93");
  await expect(page.getByLabel("고르가중 중2 고르03 상태")).toHaveValue("정상");
  await expect(page.getByLabel("고르가중 중2 고르03 상태").locator("option:checked")).toHaveText("정상");
  const a = await rowOf(request, "고르01"), c = await rowOf(request, "고르03");
  expect([a.score, a.status, c.score, c.status].map(String)).toEqual(["91", "정상", "93", "정상"]);
});

test("다른 분이 고친 값이 채우지 않은 칸 · 채운 칸 모두에 보임", async ({ page, request }) => {
  await open(page);
  await page.getByLabel("고르가중 중1 고르01 상태").focus();
  await page.getByLabel("고르가중 중1 고르01 점수").focus();
  for (const n of ["고르01", "고르03"]) {
    const r = await rowOf(request, n);
    await call(request, "naesinCell", { id: S.exam, attempt_id: r.id, field: "status", value: "미응시", from: r.status });
  }
  await expect(page.getByLabel("고르가중 중1 고르01 상태")).toHaveValue("미응시", { timeout: 20_000 });
  await expect(page.getByLabel("고르가중 중2 고르03 상태")).toHaveValue("미응시", { timeout: 20_000 });
});

test("열람: 고르기 칸은 막혀 있고 저장된 값이 보임", async ({ page }) => {
  await open(page, "sel-vw@test.kr", "열람", "/#/weiz/naesin/input");
  const g = page.getByLabel("고르가중 중2 고르03 학년");
  await expect(g).toBeDisabled();
  await expect(g.locator("option:checked")).toHaveText("2학년");
});
