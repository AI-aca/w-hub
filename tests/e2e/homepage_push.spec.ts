// [홈페이지로 보내기](항목 99) 화면 시험: 기출 분석 › 문항 리포트 · 내신 › 우수자 명단의 명단 보내기(그림 만들기·보내기는 그만둠, 2026-12-14).
//   단추는 작업공간 A 에서 모두에게 보이고, 홈페이지 보내기 권한(homepage_push, 원장님 12-24)이 없으면 꺼지고 까닭이 글로 나온다. 주 단추(.btn.pri)는 화면마다 하나 그대로.
//   리포트: 확인 창(요약·안내) → 시험 서버는 홈페이지 설정이 없어 503 안내 → 서버 응답을 흉내 내(page.route) 완료·중복 안내.
//   우수자 명단: 실제 이름 확인을 켜도 미리 보기는 가린 이름 · 동의 체크 전 [보내기] 막힘 → 체크 뒤 보냄(보낸 칸 확인). 그림 보내기 단추는 없다.
//   기준 점수를 규격(90 · 만점) 밖으로 넣으면 보내기 단추가 막힌다.
//   1440·390px 모두 창이 화면 안에 든다. 센터는 이름을 적지 않고 me 의 첫 센터(번호)로 고른다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { homepageOn } from "./homepage_on";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
/** 사진(작업공간 · 센터 이름은 화면에서만 가림 — 저장소가 공개라 이름을 남기지 않게) */
const hide: [string, string][] = [];
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.evaluate((names) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const [a, b] of names) if (x.nodeValue?.includes(a)) x.nodeValue = x.nodeValue.split(a).join(b); }, hide);
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = calYear;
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
  await homepageOn(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto("/#/weiz/analysis/report");
  await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "홈가중" }).getAttribute("value"))!);
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
}
async function openHonor(page: Page, email: string) {
  await prepare(page);
  await homepageOn(page);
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
  const me = await call(request, S.owner, "me");
  S.cid = (me.centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  hide.push(...(me.workspaces as J[]).map((w, i): [string, string] => [String(w.name), `작업공간 ${"AB"[i] ?? i + 1}`]), ...(me.centers as J[]).map((c, i): [string, string] => [String(c.name), `센터 ${i + 1}`]));
  hide.sort((a, b) => b[0].length - a[0].length);
  const both = (role: string) => ["analysis", "scores_naesin"].map((area) => ({ workspace_id: "weiz", area, role, center_ids: null }));
  for (const [e, role] of [["hp-adm@test.kr", "admin"], ["hp-ed@test.kr", "editor"], ["hp-old@test.kr", "admin"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: e === "hp-adm@test.kr" ? [...both(role), { workspace_id: "weiz", area: "homepage_push", role: "admin", center_ids: null }] : both(role) });
  }
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '홈가중', '중'), ('weiz', ${S.cid}, '홈가고', '고')`);
  const boot = await call(request, S.owner, "naesinPick", { area: "analysis" });
  S.school = (boot.schools as J[]).find((s) => s.name === "홈가중")!.id;
  await call(request, S.owner, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  const q = (no: string, difficulty: string) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "[중2] 일차함수 (22개정)", difficulty, variant: "", content: "", note: "" });
  await call(request, S.owner, "anaSave", { school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간",
    comment: "기본 개념 위주의 시험이었습니다.\n[메모] 총평 아래 내부 글", questions: [q("1", "상"), q("2", "중"), q("3", "하")] });
  const stu: string[] = [];
  for (const n of ["푸른솔", "하늘빛", "바다별"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: S.cid })).id);
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: S.cid, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${ex}, '${stu[0]}', ${S.cid}, ${sid("홈가중")}, '중2', 100, '정상', '담당A'),
    (${ex}, '${stu[1]}', ${S.cid}, ${sid("홈가중")}, '중2', 95, '정상', '담당A'),
    (${ex}, '${stu[2]}', ${S.cid}, ${sid("홈가고")}, '고1', 92, '정상', '담당B')`);
});

const DENIED = "홈페이지 보내기 권한이 있는 계정만 보낼 수 있습니다";
for (const [who, email] of [["입력 권한", "hp-ed@test.kr"], ["내신 · 분석 관리 권한뿐", "hp-old@test.kr"]]) {
  test(`기출 분석 리포트(${who}): [홈페이지로 보내기]가 꺼지고 까닭이 보임`, async ({ page }) => {
    await page.setViewportSize({ width: 1707, height: 897 });
    await openReport(page, email);
    const tools = page.locator("main .head"); // 리포트 단추는 머리(항목 117 짜임 글 5)
    await expect(tools.getByRole("button", { name: "PDF로 저장" })).toBeEnabled();
    const b = tools.getByRole("button", { name: "홈페이지로 보내기" });
    await expect(b).toBeDisabled();
    await expect(b).toHaveAccessibleDescription(new RegExp(DENIED));
    await expect(page.locator("main").getByText(DENIED)).toBeVisible();
    await shot(page, "99_보내기권한없음_리포트");
  });
}

test("기출 분석 리포트(관리 권한): 확인 창 → 설정 없음 안내 → 보냄·중복 안내, 1440·390px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openReport(page, "hp-adm@test.kr");
  const tools = page.locator("main .head"), btn = tools.getByRole("button", { name: "홈페이지로 보내기" });
  await expect(btn).toBeEnabled();
  await expect(btn).not.toHaveClass(/pri/);
  await expect(tools.locator(".btn.pri")).toHaveCount(1);
  await shot(page, "hp_01_분석리포트_단추_1440");
  // 총평도 세부 내용처럼 '[메모]' 줄부터는 리포트 · 보기·인쇄 · 보내기 창에 나오지 않는다(총괄 결정 01-01)
  await expect(page.locator(".rs-comment")).toContainText("기본 개념 위주의 시험이었습니다.");
  await expect(page.locator("main")).not.toContainText("총평 아래 내부 글");
  await tools.getByRole("button", { name: "보기·인쇄" }).click();
  await expect(page.locator("dialog[open] .rp-comment")).toContainText("기본 개념 위주의 시험이었습니다.");
  await expect(page.locator("dialog[open]")).not.toContainText("총평 아래 내부 글");
  await page.locator("dialog[open]").getByRole("button", { name: "닫기", exact: true }).last().click();
  await btn.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg).toContainText("기본 개념 위주의 시험이었습니다.");
  await expect(dlg).not.toContainText("총평 아래 내부 글");
  await expect(dlg.getByRole("heading", { name: "홈페이지로 보내기" })).toBeVisible();
  await expect(dlg).toContainText("홈가중");
  await expect(dlg).toContainText("2학년"); // 화면 표기는 다른 곳과 같이 "2학년"(보내는 값은 열쇠 그대로)
  await expect(dlg).toContainText(`${year}학년도 1학기 중간고사`);
  await expect(dlg).toContainText("3문항");
  await expect(dlg).toContainText("학생 개인정보와 비고는 포함되지 않습니다.");
  await fits(page);
  expect(new Set((await dlg.locator("table th").evaluateAll((xs) => xs.map((x) => getComputedStyle(x).borderRightWidth)))), "맨 위 정보 표: 항목과 값 사이 세로 선").toEqual(new Set(["1px"]));
  await prShot(page, 920, "push-info");
  await shot(page, "hp_02_분석리포트_확인창_1440");
  // 시험 서버에는 홈페이지 설정이 없다(단추만 homepageOn 으로 켬) → 503 안내(창은 그대로, 다시 누를 수 있음)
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

test("우수자 명단(내신 · 분석 관리 권한뿐): 보내기 단추가 꺼지고 까닭이 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openHonor(page, "hp-old@test.kr");
  const bar = page; // 단추 자리(머리·본문)와 상관없이 화면 어디에도 없어야 한다
  await expect(page.getByRole("table", { name: "우수자 명단" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "이미지로 저장" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "홈페이지로 보내기" })).toHaveCount(0);
  const b = bar.getByRole("button", { name: "홈페이지에 명단 보내기" });
  await expect(b).toBeDisabled();
  await expect(b).toHaveAccessibleDescription(new RegExp(DENIED));
  await expect(page.locator("main").getByText(DENIED)).toBeVisible();
  await shot(page, "99_보내기권한없음_우수자");
});

test("우수자 명단(관리 권한): 실제 이름을 켜도 가린 이름 미리 보기 · 동의 전 막힘 · 시험 서버 503 안내 · 보냄(이름·점수는 보내지 않음), 1440·390px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHonor(page, "hp-adm@test.kr");
  const main = page.locator(".main"), bar = page.locator(".head"), btn = bar.getByRole("button", { name: "홈페이지에 명단 보내기" }); // 머리 주된 단추(항목 117)
  await main.getByLabel("이름 다 보기").check();
  await expect(main.getByRole("table", { name: "우수자 명단" })).toContainText("푸른솔");
  await expect(btn).toBeEnabled();
  await expect(btn).toHaveClass(/pri/); // 이 화면에서 끝내는 일 하나 = 머리 주된 단추
  await expect(page.locator(".main .btn.pri")).toHaveCount(1); // 주된 단추는 이것 하나
  await btn.click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByRole("heading", { name: "홈페이지로 명단 보내기" })).toBeVisible();
  const prev = dlg.getByRole("region", { name: "보낼 명단 미리 보기" });
  expect(await prev.evaluate((e) => getComputedStyle(e).overflowY), "명단은 창 본문 하나로 굴러감(굴림 안에 굴림 없음)").toBe("visible");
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
  await main.locator("[data-cut=full]").click(); // [만점만] 하나(총괄 판정 076d8e)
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

test("우수자(관리 권한): 홈페이지로는 명단 단추만(그림 보내기·저장 단추 없음, 그만둔 유형) · 기준 점수가 규격 밖이면 막힘 · 받는 쪽이 막으면 어느 묶음 몇째 줄인지 안내, 1440px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHonor(page, "hp-adm@test.kr");
  const main = page.locator(".main"), bar = page.locator(".head");
  await expect(bar.getByRole("button", { name: "홈페이지에 명단 보내기" })).toBeEnabled();
  await expect(bar.getByRole("button", { name: "홈페이지로 보내기", exact: true })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "이미지로 저장" })).toHaveCount(0);
  await shot(page, "hp_06_우수자_명단단추만_1440");
  // 기준 점수 95(규격 밖) → 보내기 막힘, 90 으로 돌리면 다시 됨
  await main.getByLabel("기준 점수").fill("95");
  await main.getByLabel("기준 점수").press("Tab");
  await expect(bar.getByRole("button", { name: "홈페이지에 명단 보내기" })).toBeDisabled();
  await main.locator("[data-cut=full]").click(); // 만점 → 다시 누르면 90점 이상(95 는 먼저 만점으로)
  await main.locator("[data-cut=full]").click();
  await expect(bar.getByRole("button", { name: "홈페이지에 명단 보내기" })).toBeEnabled();
  // 서버가 받는 쪽 422 를 묶음·줄·칸·규칙 안내로 바꿔 돌려준다(서버 시험 명단 ⑤) — 화면은 그 글을 그대로 창 안 경고로 보여 준다
  const why = "홈페이지 검사에 걸려 받지 않았습니다 (guard_blocked). 걸린 곳: 고등 묶음 1번째 줄 학교 — 학교 이름 꼴이 아님(bad_row_school_form). 해당 내용을 고친 뒤 다시 보내 주세요.";
  await page.route(API, async (r: Route) => {
    const b = r.request().method() === "POST" ? r.request().postDataJSON() as J : null;
    if (b?.action !== "naesinPushHonorsList") return r.fallback();
    await r.fulfill({ status: 502, contentType: "application/json", headers: { "Access-Control-Allow-Origin": WEB }, body: JSON.stringify({ ok: false, error: why, code: "homepage_rejected" }) });
  });
  await bar.getByRole("button", { name: "홈페이지에 명단 보내기" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByRole("checkbox").check();
  await dlg.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(dlg.getByRole("alert")).toHaveText(why);
  await fits(page);
  await shot(page, "hp_07_우수자명단_막힘안내_1440");
  // 옛 화면이 그림 보내기를 불러도 서버가 410 으로 명단 보내기를 안내(아무것도 보내지 않음)
  const r = await page.evaluate(async ([api, cid]) => {
    const tk = localStorage.getItem("whub_token") ?? "";
    const res = await fetch(api as string, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "naesinPushHonors", token: tk, ws: "weiz", center_id: cid }) });
    return { status: res.status, j: await res.json() };
  }, [API, S.cid]);
  expect([r.status, r.j.code]).toEqual([410, "kind_retired"]);
});

test("관리 › 계정·권한에서 홈페이지 보내기를 켜고 끔: 켜면 그 계정 단추가 켜지고, 끄면 다시 꺼짐 · 메뉴와 메뉴 켜기·끄기에는 나오지 않음", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "owner@test.kr");
  await expect(page.locator(".top nav").first()).toBeVisible();
  await expect(page.locator(".top").getByText("홈페이지 보내기")).toHaveCount(0);
  const other = await browser.newContext(), p2 = await other.newPage();
  const set = async (on: boolean, name: string) => {
    await page.goto("/#/weiz/admin/users");
    const row = page.getByRole("row", { name: /hp-old@test\.kr/ });
    await row.getByRole("button", { name: /고치기/ }).click();
    const perm = page.locator('dialog[open] .perm-ws[data-ws=weiz] .perm-row[data-area=homepage_push]');
    await expect(perm.locator("b")).toHaveText("홈페이지 보내기");
    await expect(perm.locator(".seg button")).toHaveText(["없음", "보낼 수 있음"]); // 보기 · 입력 단계는 뜻이 없어 두지 않음
    await expect(perm.locator(".seg button.on")).toHaveText(on ? "없음" : "보낼 수 있음");
    await expect(page.locator('dialog[open] .perm-ws[data-ws=yonsei] .perm-row[data-area=homepage_push]')).toHaveCount(0);
    await perm.getByRole("button", { name: on ? "보낼 수 있음" : "없음" }).click();
    await perm.scrollIntoViewIfNeeded();
    await shot(page, name);
    await page.locator("dialog[open]").getByRole("button", { name: "저장", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    const sum = expect(row.locator("button.perm-sum"));
    if (on) await sum.toContainText("홈페이지 보내기"); else await sum.not.toContainText("홈페이지 보내기");
  };
  await set(true, "99_계정권한_켜기");
  await page.waitForTimeout(600); // 창 닫히는 움직임이 끝난 뒤
  await shot(page, "99_계정권한_목록");
  await openReport(p2, "hp-old@test.kr");
  await expect(p2.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" })).toBeEnabled();
  await expect(p2.locator("main").getByText(DENIED)).toHaveCount(0);
  await expect(p2.locator(".top").getByText("홈페이지 보내기")).toHaveCount(0);
  await set(false, "99_계정권한_끄기");
  await p2.reload();
  await expect(p2.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" })).toBeDisabled();
  await other.unrouteAll({ behavior: "ignoreErrors" }); // 가던 요청이 남은 채 닫으면 그 답을 못 받아 시험이 진다
  await other.close();
  await page.goto("/#/weiz/admin/areas");
  await expect(page.locator("main table").first()).toBeVisible();
  await expect(page.locator("main").getByText("홈페이지 보내기")).toHaveCount(0);
  await shot(page, "99_영역열기닫기");
});
