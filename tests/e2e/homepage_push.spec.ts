// [홈페이지로 보내기](항목 99) 화면 시험: 기출 분석 › 문항 리포트 · 내신 › 우수자 이미지.
//   단추는 작업공간 A 의 관리 권한만 보인다(입력 권한은 안 보임). 주 단추(.btn.pri)는 화면마다 하나 그대로.
//   리포트: 확인 창(요약·안내) → 시험 서버는 홈페이지 설정이 없어 503 안내 → 서버 응답을 흉내 내(page.route) 완료·중복 안내.
//   우수자: 실제 이름 확인을 켜도 보내는 그림은 가명(화면 밖 무대의 글자로 확인) · 미리 보기 · 동의 체크 전 [보내기] 막힘 → 체크 뒤 보냄(보낸 칸 확인).
//   1440·390px 모두 창이 화면 안에 든다. 센터는 이름을 적지 않고 me 의 첫 센터(번호)로 고른다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 이 동작만 흉내 낸 응답으로(나머지는 시험 서버로). 받은 본문은 sent 에 모은다 */
async function fakeAction(page: Page, action: string, reply: () => J, sent: J[] = []): Promise<J[]> {
  await page.route(API, async (r: Route) => {
    const b = r.request().method() === "POST" ? r.request().postDataJSON() as J : null;
    if (b?.action !== action) return r.fallback();
    sent.push(b);
    await r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": WEB }, body: JSON.stringify({ ok: true, ...reply() }) });
  });
  return sent;
}
async function openReport(page: Page, email: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto("/#/weiz/analysis/report");
  await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "홈가중" }).getAttribute("value"))!);
  await page.getByRole("group", { name: "학년", exact: true }).getByRole("button", { name: "2학년" }).click();
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
}
async function openHonor(page: Page, email: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto("/#/weiz/naesin/honor");
  await page.getByLabel("센터").selectOption(String(S.cid));
}
/** 창이 화면 가로 안에 드는지 */
async function fits(page: Page) {
  const w = page.viewportSize()!.width, box = (await page.locator("dialog[open]").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(w + 1);
}

test("준비: 두 영역 켜기·계정(관리·입력)·과목·학교·선택 목록·기출 시험·내신 성적", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, S.owner, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  const both = (role: string) => ["analysis", "scores_naesin"].map((area) => ({ workspace_id: "weiz", area, role, center_ids: null }));
  for (const [e, role] of [["hp-adm@test.kr", "admin"], ["hp-ed@test.kr", "editor"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: both(role) });
  }
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '홈가중', '중'), ('weiz', ${S.cid}, '홈가고', '고')`);
  const boot = await call(request, S.owner, "naesinPick", { area: "analysis" });
  S.school = (boot.schools as J[]).find((s) => s.name === "홈가중")!.id;
  await call(request, S.owner, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  const q = (no: string, difficulty: string) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "[중2] 일차함수 (22개정)", difficulty, variant: "", content: "", note: "" });
  await call(request, S.owner, "anaSave", { school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간",
    comment: "기본 개념 위주의 시험이었습니다.", questions: [q("1", "상"), q("2", "중"), q("3", "하")] });
  const stu: string[] = [];
  for (const n of ["푸른솔", "하늘빛", "바다별"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: S.cid })).id);
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${ex}, '${stu[0]}', ${S.cid}, ${sid("홈가중")}, '중2', 100, '정상', '담당A'),
    (${ex}, '${stu[1]}', ${S.cid}, ${sid("홈가중")}, '중2', 95, '정상', '담당A'),
    (${ex}, '${stu[2]}', ${S.cid}, ${sid("홈가고")}, '고1', 92, '정상', '담당B')`);
});

test("기출 분석 리포트(입력 권한): [홈페이지로 보내기] 단추가 없음", async ({ page }) => {
  await openReport(page, "hp-ed@test.kr");
  const tools = page.locator(".main .an-tools");
  await expect(tools.getByRole("button", { name: "PDF로 저장" })).toBeVisible();
  await expect(tools.getByRole("button", { name: "홈페이지로 보내기" })).toHaveCount(0);
});

test("기출 분석 리포트(관리 권한): 확인 창 → 설정 없음 안내 → 보냄·중복 안내, 1440·390px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openReport(page, "hp-adm@test.kr");
  const tools = page.locator(".main .an-tools"), btn = tools.getByRole("button", { name: "홈페이지로 보내기" });
  await expect(btn).toBeEnabled();
  await expect(btn).not.toHaveClass(/pri/);
  await expect(tools.locator(".btn.pri")).toHaveCount(1);
  await shot(page, "hp_01_분석리포트_단추_1440");
  await btn.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByRole("heading", { name: "홈페이지로 보내기" })).toBeVisible();
  await expect(dlg).toContainText("홈가중");
  await expect(dlg).toContainText("중2");
  await expect(dlg).toContainText(`${year}학년도 1학기 중간고사`);
  await expect(dlg).toContainText("3문항");
  await expect(dlg).toContainText("학생 개인정보와 내부 메모(비고)는 포함되지 않습니다.");
  await fits(page);
  await shot(page, "hp_02_분석리포트_확인창_1440");
  // 시험 서버에는 홈페이지 설정이 없다 → 503 안내(창은 그대로, 다시 누를 수 있음)
  await dlg.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg.getByRole("alert")).toContainText("홈페이지 전송 설정이 되어 있지 않습니다");
  let dedup = false;
  const sent = await fakeAction(page, "anaPushHomepage", () => ({ deduplicated: dedup, post_id: "p-1", review_url: "https://example.com/review/p-1" }));
  await dlg.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg).toContainText("홈페이지 검토 대기로 보냈습니다.");
  await expect(dlg.getByRole("link", { name: "홈페이지에서 검토하기" })).toHaveAttribute("href", "https://example.com/review/p-1");
  expect(sent.at(-1)).toMatchObject({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
  await shot(page, "hp_03_분석리포트_보냄_1440");
  await dlg.getByRole("button", { name: "닫기", exact: true }).last().click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  dedup = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await btn.click();
  await fits(page);
  await shot(page, "hp_04_분석리포트_확인창_390");
  await page.locator("dialog[open]").getByRole("button", { name: "보내기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toContainText("이미 같은 내용으로 보낸 분석입니다.");
  await fits(page);
  await shot(page, "hp_05_분석리포트_중복안내_390");
});

test("우수자 이미지(입력 권한): [홈페이지로 보내기] 단추가 없음", async ({ page }) => {
  await openHonor(page, "hp-ed@test.kr");
  const bar = page.locator(".main .nr-bar");
  await expect(bar.getByRole("button", { name: "이미지로 저장" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "홈페이지로 보내기" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "명단으로 홈페이지 보내기" })).toHaveCount(0);
});

test("우수자 명단(관리 권한): 실제 이름을 켜도 가린 이름 미리 보기 · 동의 전 막힘 · 시험 서버 503 안내 · 보냄(이름·점수는 보내지 않음), 1440·390px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHonor(page, "hp-adm@test.kr");
  const main = page.locator(".main"), bar = main.locator(".nr-bar"), btn = bar.getByRole("button", { name: "명단으로 홈페이지 보내기" });
  await main.getByLabel("실제 이름 확인").check();
  await expect(main.locator(".hof")).toContainText("푸른솔");
  await expect(btn).toBeEnabled();
  await expect(btn).not.toHaveClass(/pri/);
  await expect(bar.locator(".btn.pri")).toHaveCount(1);
  await btn.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByRole("heading", { name: "홈페이지로 명단 보내기" })).toBeVisible();
  const prev = dlg.getByRole("region", { name: "보낼 명단 미리 보기" });
  await expect(prev).toContainText("푸O솔");
  await expect(prev).toContainText("하O빛");
  await expect(prev).toContainText("바O별");
  await expect(dlg).not.toContainText("푸른솔");
  await expect(prev).toContainText("중2 · 2명");
  await expect(prev).toContainText("고등 · 1명");
  await expect(dlg).toContainText("90점 이상");
  await expect(dlg).toContainText("3명 (중2 2 · 고등 1)");
  await expect(dlg).toContainText("센터 전체");
  const send = dlg.getByRole("button", { name: "보내기", exact: true });
  await expect(send).toBeDisabled();
  await fits(page);
  await shot(page, "hp_11_우수자명단_미리보기_1440");
  await dlg.getByRole("textbox").fill("명단 축하");
  await dlg.getByRole("checkbox").check();
  await expect(send).toBeEnabled();
  // 시험 서버에는 홈페이지 설정이 없다 → 실제 서버 동작이 503 안내(권한·검사는 통과한 뒤)
  await send.click();
  await expect(dlg.getByRole("alert")).toContainText("홈페이지 전송 설정이 되어 있지 않습니다");
  const sent = await fakeAction(page, "naesinPushHonorsList", () => ({ deduplicated: false, post_id: "l-1", review_url: "https://example.com/review/l-1" }));
  await send.click();
  await expect(dlg).toContainText("홈페이지 검토 대기로 보냈습니다.");
  await expect(dlg.getByRole("link", { name: "홈페이지에서 검토하기" })).toHaveAttribute("href", "https://example.com/review/l-1");
  const b = sent.at(-1)!;
  expect(b).toMatchObject({ center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학", cut: 90, groups: ["중2", "고등"], caption: "명단 축하", consent_checked: true });
  const raw = JSON.stringify({ ...b, token: "" });
  for (const bad of ["푸른솔", "푸O솔", "rows", "score", "\"name\""]) expect(raw).not.toContain(bad); // 명단은 서버가 다시 만든다
  await shot(page, "hp_12_우수자명단_보냄_1440");
  await dlg.getByRole("button", { name: "닫기", exact: true }).last().click();
  // 만점만 · 390px
  await page.setViewportSize({ width: 390, height: 844 });
  await main.getByLabel("대상").selectOption("100");
  await btn.click();
  const d2 = page.locator("dialog[open]");
  await expect(d2).toContainText("만점");
  await expect(d2).toContainText("1명 (중2 1)");
  await expect(d2.getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
  await fits(page);
  await shot(page, "hp_13_우수자명단_만점_390");
  await d2.getByRole("checkbox").check();
  await d2.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(d2).toContainText("홈페이지 검토 대기로 보냈습니다.");
  expect(sent.at(-1)).toMatchObject({ cut: 100, groups: ["중2"] });
});

test("우수자 이미지(관리 권한): 실제 이름을 켜도 가명 그림 · 미리 보기 · 동의 전 막힘 · 보냄, 1440·390px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHonor(page, "hp-adm@test.kr");
  const main = page.locator(".main"), bar = main.locator(".nr-bar"), btn = bar.getByRole("button", { name: "홈페이지로 보내기" });
  await main.getByLabel("실제 이름 확인").check();
  await expect(main.locator(".hof")).toContainText("푸른솔");
  await expect(bar.locator(".btn.pri")).toHaveCount(1);
  await expect(btn).not.toHaveClass(/pri/);
  await shot(page, "hp_06_우수자_단추_1440");
  // 화면 밖 무대(.nr-off)에 그린 글자를 모은다 — 보내는 그림이 가명인지
  await page.evaluate(() => {
    const w = window as unknown as { __off: string[] };
    w.__off = [];
    new MutationObserver(() => { for (const el of document.querySelectorAll(".nr-off")) if (el.textContent) w.__off.push(el.textContent); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const sent = await fakeAction(page, "naesinPushHonors", () => ({ deduplicated: false, post_id: "h-1", review_url: null }));
  await btn.click();
  const dlg = page.locator("dialog[open]");
  const img = dlg.getByRole("img", { name: "보낼 이미지 미리 보기(가명)" });
  await expect(img).toBeVisible({ timeout: 20_000 });
  expect(await img.getAttribute("src")).toMatch(/^data:image\/(webp|png|jpeg);base64,/);
  const off = (await page.evaluate(() => (window as unknown as { __off: string[] }).__off)).join(" ");
  expect(off).toContain("푸O솔");
  expect(off).not.toContain("푸른솔");
  await expect(dlg).toContainText("센터 전체");
  await expect(dlg).toContainText("3명");
  await expect(dlg).toContainText("/ 최대 5 MB");
  const send = dlg.getByRole("button", { name: "보내기", exact: true });
  await expect(send).toBeDisabled();
  await fits(page);
  await shot(page, "hp_07_우수자_가명미리보기_1440");
  await dlg.getByRole("textbox").fill("우수자 축하");
  await dlg.getByRole("checkbox").check();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(dlg).toContainText("홈페이지 검토 대기로 보냈습니다.");
  await expect(dlg.getByRole("link")).toHaveCount(0);
  const b = sent.at(-1)!;
  expect(b).toMatchObject({ center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학", school_name: "센터 전체", grade: "전체", caption: "우수자 축하", consent_checked: true });
  expect(["image/webp", "image/png", "image/jpeg"]).toContain(b.image.mime);
  expect(b.image.data_base64.length).toBeGreaterThan(100);
  await shot(page, "hp_08_우수자_보냄_1440");
  await dlg.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await btn.click();
  await expect(page.locator("dialog[open]").getByRole("img", { name: "보낼 이미지 미리 보기(가명)" })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("dialog[open]").getByRole("button", { name: "보내기", exact: true })).toBeDisabled();
  await fits(page);
  await shot(page, "hp_09_우수자_가명미리보기_390");
});

test("우수자 이미지(학생 600명): 여러 쪽이면 보낼 쪽을 고르고, 그 쪽 인원·표기로 보냄", async ({ page, request }) => {
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "기말", subject: "수학" })).id;
  sql(`insert into assess.attempts (assessment_id, taker_name, taker_no, center_id, school_id, grade_at, score, status, source)
    select ${ex}, '많은' || i, 0, ${S.cid}, (select id from org.schools where name = case when i > 560 then '홈가중' else '홈가고' end), case when i > 560 then '중2' else '고1' end, 90 + (i % 11), '정상', 'legacy'
    from generate_series(1, 600) i`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHonor(page, "hp-adm@test.kr");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }).click();
  await expect(page.locator(".main .chip", { hasText: "600명" })).toBeVisible();
  const sent = await fakeAction(page, "naesinPushHonors", () => ({ deduplicated: false, post_id: "h-2", review_url: null }));
  await page.locator(".main .nr-bar").getByRole("button", { name: "홈페이지로 보내기" }).click();
  const pick = page.locator("dialog[open]");
  await expect(pick.getByRole("heading", { name: "보낼 쪽 고르기" })).toBeVisible({ timeout: 30_000 });
  const pages = pick.getByRole("button", { name: /^\d+쪽 \(\d+명\)$/ });
  expect(await pages.count()).toBeGreaterThan(1);
  await shot(page, "hp_10_우수자_쪽고르기_1440");
  const last = (await pages.last().textContent())!, n = Number(/\((\d+)명\)/.exec(last)![1]);
  await pages.last().click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByRole("img", { name: "보낼 이미지 미리 보기(가명)" })).toBeVisible({ timeout: 30_000 });
  await expect(dlg).toContainText(`${n}명`);
  await dlg.getByRole("checkbox").check();
  await dlg.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg).toContainText("홈페이지 검토 대기로 보냈습니다.");
  // 마지막 쪽은 맨 끝 묶음(고등, 학교 하나)만: 학교 이름 그대로, 학년은 고1 하나
  expect(sent.at(-1)).toMatchObject({ period: "기말", school_name: "홈가고", grade: "고1" });
});
