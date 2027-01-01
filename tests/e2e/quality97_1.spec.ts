// 품질 97 재검수 1차 묶음 화면 시험(가짜 자료, 실제 학생 아님):
//   1-1 수업 성적 입력(지금은 주간 기록 › 주간 입력 — 점수 칸은 테스트) — 연결이 끊기거나 서버 오류(500)가 나도 표와 쓴 값이 남고, 다시 이어지면 보낸다 · 틀린 값(101점)은 누구 칸인지 알림
//   6-1 계정·권한 — 두 창에서 같은 계정을 저장하면 뒤 창은 덮지 않고 '다른 창이 먼저 바꿈' + [다시 불러오기]
//   X-2·1-5 권한 없는·없는 주소 — 말없이 돌려보내지 않고 까닭과 갈 곳을 보인다
// 파일마다 DB 를 비우고(resetDb) 스스로 과정·학생·계정을 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
/** 넓은 폭(1440)·좁은 폭(390) 사진 둘 다 */
async function shot2(page: Page, name: string) {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 }); await shot(page, `${name}_1440`);
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, `${name}_390`);
  if (vp) await page.setViewportSize(vp);
}
type J = Record<string, any>;
const S: J = {};
const isAction = (name: string) => (body: string | null) => { try { return (JSON.parse(body ?? "{}") as J).action === name; } catch { return false; } };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function as(page: Page, email: string, name = "") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
}
// 칸 이름은 한국어(학생명 항목명, 4회차 PR 4-B) — 시험은 짧은 열쇠로 부른다. 주간 기록의 점수 칸 = 테스트(그 수업 날짜가 붙은 복습 점수도 이 칸에 보이고 여기서 고친다 — recordSave)
const KO: Record<string, string> = { test: "테스트" };
const cell = (page: Page, who: string, label: string) => page.locator("table.wk tbody tr", { hasText: who }).getByLabel(KO[label] ?? label);
// 저장 상태 = 머리 오른쪽 공용 저장 표시(보이는 말 + 마우스를 올리면 보이는 자세한 말)
/** 서버의 주간 입력 표 · 그 학생 복습 1차 점수 */
const sheet = (rq: APIRequestContext) => call(rq, "weekSheet", { term_id: S.term, class_id: S.cls, subject_id: S.sub, week_id: S.wk });
const rev = (sh: J, n: string) => sh.review.find((x: J) => x.no === 1)?.rows.find((x: J) => x.student_id === S.stu[n])?.score ?? null;
const status = async (page: Page) => { const el = page.locator(".hsave .savest"); return (await el.count()) ? `${await el.textContent()} ${await el.getAttribute("title") ?? ""}` : ""; };

test("준비: 과정·학기·반·회차·수강생 2명, 수업 보기만 선생님·관리 없는 선생님", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "품질97 시험과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 97" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.sub = m.subjects[0].id; S.cls = m.classes[0].id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: S.sub }] });
  S.sess = (await call(request, "classTerm", { term_id: S.term })).sessions[0].id;
  // 주간 기록의 주(수학 주차 이름 = 회차 week_label)
  S.wk = (await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" })).weeks.find((x: J) => x.label === "1주차").id;
  S.stu = {};
  for (const name of ["가상하나", "가상두리"]) {
    const st = await call(request, "studentSave", { name });
    S.stu[name] = st.id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.cls });
    // 이 수업 날 본 복습 1차(테스트 칸에 보임)
    await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: st.id, no: 1, score: 50, session_id: S.sess });
  }
  // 수업·평가 보기만 선생님(평가 설정·설정은 관리 권한이 있어야 함)
  await call(request, "userSave", { email: "viewer97@test.kr", name: "가상보기", status: "approved", memberships: [
    { workspace_id: "weiz", area: "class", role: "viewer" }, { workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  // 권한을 고칠 대상 계정
  await call(request, "userSave", { email: "target97@test.kr", name: "가상대상", status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "viewer" }] });
});

test("1-1 주간 기록: 연결이 끊겨도 표와 쓴 값이 남고(빨간 테두리·안내), 다시 이어지면 보낸다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.cls}`);
  await expect(cell(page, "가상하나", "test")).toBeEditable();
  // 서버와 연결이 모두 끊김(저장도, 표 다시 받기도 실패)
  let down = true;
  await page.route((u) => u.href === API, (route) => (down ? route.abort("failed") : route.fallback()));
  await cell(page, "가상하나", "test").fill("77"); await cell(page, "가상하나", "test").blur();
  await cell(page, "가상두리", "test").fill("64.5"); await cell(page, "가상두리", "test").blur();
  await cell(page, "가상하나", "출결").selectOption("지각");
  await expect(page.locator(".toast").filter({ hasText: "화면에 남겨 두고" }).first()).toBeVisible();
  // 표가 사라지지 않고, 쓴 값이 그대로 + 저장 안 된 칸 표시
  await expect(page.locator("table.wk")).toBeVisible();
  await expect(cell(page, "가상하나", "test")).toHaveValue("77");
  await expect(cell(page, "가상두리", "test")).toHaveValue("64.5");
  await expect(cell(page, "가상하나", "test")).toHaveAttribute("aria-invalid", "true");
  await expect(cell(page, "가상하나", "출결")).toHaveValue("지각");
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 3개");
  await expect(page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" })).toBeVisible();
  await shot2(page, "Q97_1-1_끊김_보관");
  // 다시 이어짐 → [지금 다시 보내기]
  down = false;
  await page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  await expect.poll(() => status(page)).toContain("저장됨");
  await expect(page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" })).toHaveCount(0);
  await expect(cell(page, "가상하나", "test")).toHaveAttribute("aria-invalid", "false");
  const sh = await sheet(request);
  expect(rev(sh, "가상하나")).toBe(77);
  expect(rev(sh, "가상두리")).toBe(64.5);
  expect(sh.rows.find((r: J) => r.student.id === S.stu["가상하나"]).att).toBe("지각");
  await page.unroute((u) => u.href === API);
});

test("1-1 주간 기록: 서버 오류(500)가 나도 값이 되돌아가지 않고 보관했다가 저절로 다시 보낸다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.cls}`);
  await expect(cell(page, "가상하나", "test")).toBeEditable();
  const was = await cell(page, "가상하나", "test").inputValue();
  expect(was).not.toBe("81");
  let fails = 1;
  await page.route((u) => u.href === API, (route) => {
    if (fails > 0 && isAction("recordSave")(route.request().postData())) { fails--; return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "서버 오류가 발생했습니다." }) }); }
    return route.fallback();
  });
  await cell(page, "가상하나", "test").fill("81"); await cell(page, "가상하나", "test").blur();
  await expect.poll(() => status(page)).toContain("저장 안 된 칸 1개");
  await expect(cell(page, "가상하나", "test")).toHaveValue("81"); // 옛 값으로 돌아가지 않음
  // 5초마다 저절로 다시 보냄
  await expect.poll(() => status(page), { timeout: 15_000 }).toContain("저장됨");
  await expect(cell(page, "가상하나", "test")).toHaveValue("81");
  expect(rev(await sheet(request), "가상하나")).toBe(81);
  await page.unroute((u) => u.href === API);
});

test("1-1 주간 기록: 틀린 값(101점·횟수 2.5)은 보내지 않고 누구의 어느 칸인지 쉬운 말로 알린다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  const sent: J[] = [];
  page.on("request", (r) => { if (r.url() === API && isAction("recordSave")(r.postData())) sent.push(JSON.parse(r.postData()!)); });
  await page.goto(`/#/weiz/class/${S.term}/input/${S.sess}/${S.cls}`);
  await expect(cell(page, "가상하나", "test")).toBeEditable();
  const was = await cell(page, "가상하나", "test").inputValue();
  await cell(page, "가상하나", "test").fill("101"); await cell(page, "가상하나", "test").blur();
  await expect(page.locator(".toast").last()).toHaveText("가상하나 테스트: 0~100 점입니다. 저장하지 않았습니다.");
  await expect(cell(page, "가상하나", "test")).toHaveValue(was);
  await shot(page, "Q97_1-1_틀린값_101");
  // 횟수 칸(노트 미흡)은 고르기 칸이라 2.5 같은 값을 넣을 수 없다(— · 1~5회)
  expect(sent).toEqual([]);
  expect(String(rev(await sheet(request), "가상하나") ?? "")).toBe(was);
});

test("X-2: 권한 없는 메뉴·없는 주소·관리 메뉴를 직접 열면 까닭과 갈 곳을 보인다(주소는 그대로)", async ({ page }) => {
  await as(page, "viewer97@test.kr", "가상보기");
  await page.goto("/#/weiz/admin/users");
  const card = page.getByTestId("denied");
  await expect(card).toHaveAttribute("data-kind", "perm");
  await expect(page.getByRole("heading", { name: "이 화면을 볼 권한이 없습니다" })).toBeVisible();
  await expect(card).toContainText("이 화면은 원장님 계정만 씁니다. 권한 단계의 관리와는 다른 것입니다.");
  await expect(page).toHaveURL(/#\/weiz\/admin\/users$/);
  await shot2(page, "Q97_X-2_관리_권한없음");
  await page.goto("/#/weiz/naesin/qinput");
  await expect(card).toContainText("이 계정에는 ‘내신’ 화면을 쓸 권한이 없습니다");
  await page.goto("/#/weiz/nothing/here");
  await expect(card).toHaveAttribute("data-kind", "missing");
  await expect(page.getByRole("heading", { name: "찾는 화면이 없습니다" })).toBeVisible();
  await shot2(page, "Q97_X-2_없는주소");
  // 갈 곳: [홈으로 가기]
  await card.getByRole("link", { name: "홈으로 가기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/home$/);
  await expect(page.getByTestId("denied")).toHaveCount(0);
  // 쓰지 못하는 작업공간 주소: 처음 화면으로 옮기며 알림
  await page.goto("/#/yonsei/students");
  await expect(page.locator(".toast").last()).toContainText("그 주소의 작업공간을 쓸 권한이 없어");
  await expect(page).toHaveURL(/#\/weiz\/home$/);
});

test("1-5: 수업의 관리 화면(평가 설정)을 보기만 선생님이 직접 열면 안내 + 쓸 수 있는 첫 화면으로 가는 단추", async ({ page }) => {
  await as(page, "viewer97@test.kr", "가상보기");
  await page.goto(`/#/weiz/class/${S.term}/rules`);
  const card = page.getByTestId("denied");
  await expect(card).toContainText("‘평가·경보 기준’ 화면은 ‘성적·실전특강’ 관리 권한이 있는 분만 볼 수 있습니다."); // 어느 영역 권한인지(PR #80 검수 R-11)
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/rules$`));
  await shot2(page, "Q97_1-5_수업_평가설정_권한없음");
  await page.goto(`/#/weiz/class/${S.term}/nothing`);
  await expect(card).toHaveAttribute("data-kind", "missing");
  await card.getByRole("link", { name: "‘수업 현황’ 화면으로 가기" }).click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/overview$`));
  await expect(page.getByTestId("denied")).toHaveCount(0);
  // 학기 없이 들어와도(학기 번호를 고르는 사이에) 안내가 사라지지 않음
  await page.goto("/#/weiz/class/0/setup");
  await expect(page.getByTestId("denied")).toContainText("‘과정·반’ 화면은 ‘수업’ 관리 권한이 있는 분만 볼 수 있습니다.");
  // 학기 번호를 고친 주소는 기록을 바꿔 넣어(replace) [이전 화면으로]가 같은 안내로 되돌아오지 않는다(PR #80 검수 R-7)
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/setup$`));
  await page.getByTestId("denied").getByRole("button", { name: "이전 화면으로" }).click();
  await expect(page).toHaveURL(new RegExp(`#/weiz/class/${S.term}/overview$`));
  await expect(page.getByTestId("denied")).toHaveCount(0);
});

test("6-1: 두 창에서 같은 계정 권한을 저장하면 뒤 창은 덮지 않고 알림 → [다시 불러오기]로 지금 값을 다시 연다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  const b = await page.context().newPage();
  await prepare(b);
  const open = async (p: Page) => {
    await p.goto("/#/weiz/admin/users");
    await p.getByRole("row", { name: /target97@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
    return p.getByRole("dialog", { name: "계정 고치기" });
  };
  const da = await open(page), db = await open(b);
  const row = (d: ReturnType<Page["getByRole"]>) => d.locator('.perm-ws[data-ws="weiz"] .perm-row[data-area="students"]');
  await row(da).getByRole("button", { name: "입력" }).click();
  await da.getByRole("button", { name: "저장" }).click();
  await expect(da).toBeHidden();
  await row(db).getByRole("button", { name: "관리" }).click();
  await db.getByRole("button", { name: "저장" }).click();
  await expect(db.getByTestId("user-changed")).toContainText("다른 창(또는 다른 분)이 이 계정을 먼저 바꿨습니다");
  await expect(db).toBeVisible();
  await shot2(b, "Q97_6-1_두창_덮지않음");
  const u = (await call(request, "userList")).users.find((x: J) => x.email === "target97@test.kr");
  expect(u.memberships.map((m: J) => m.role)).toEqual(["editor"]);
  // [다시 불러오기] → 창 A 가 저장한 값(입력)으로 다시 열림 → 고쳐 저장하면 됨
  await db.getByRole("button", { name: "다시 불러오기" }).click();
  const db2 = b.getByRole("dialog", { name: "계정 고치기" });
  await expect(row(db2).locator(".seg button.on")).toHaveText("입력");
  await row(db2).getByRole("button", { name: "관리" }).click();
  await db2.getByRole("button", { name: "저장" }).click();
  await expect(db2).toBeHidden();
  const u2 = (await call(request, "userList")).users.find((x: J) => x.email === "target97@test.kr");
  expect(u2.memberships.map((m: J) => m.role)).toEqual(["admin"]);
  await b.close();
});

test("6-6: 긴 이름은 잘라 저장하지 않고 몇 자까지인지 알린다", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /target97@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(d.getByText("이름 (60자까지)")).toBeVisible(); // 한도를 미리 알림(PR #80 검수 R-14)
  await d.getByLabel("이름").fill("가".repeat(70));
  await d.getByRole("button", { name: "저장" }).click();
  // 알림(toast)은 열린 창 뒤에 가려지므로 창 안, 그 칸 바로 아래에 까닭을 보이고 칸을 빨갛게(PR #80 검수 R-2)
  const err = d.getByTestId("form-error");
  await expect(err).toHaveText("이름은 60자까지입니다(지금 70자). 줄여서 다시 저장해 주세요.");
  await expect(err).toBeInViewport();
  await expect(err).toHaveAttribute("data-field", "name");
  await expect(d.getByLabel("이름")).toHaveAttribute("aria-invalid", "true");
  await expect(d).toBeVisible();
  await shot2(page, "Q97_R-2_긴이름_창안");
  const u = (await call(request, "userList")).users.find((x: J) => x.email === "target97@test.kr");
  expect(u.name).toBe("가상대상");
});
