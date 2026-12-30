// 관리 걷기 2(PC 1707) — 앞 걷기(admin_walk.spec.ts: 센터·학교·강사 추가 · 계정 만들기 · 권한 낮추기 · 로고)가 걷지 않은 곳을 원장 일 차례로.
//   처음 온 선생님 승인(승인 대기 화면 → [다시 확인]으로 들어옴) · 거절(차단) → 권한 주기(센터 하나만) → 넓히기(전체 센터) → 빼기
//   → 바꾼 직후 그 계정의 화면(창으로 돌아올 때 · 403 때 권한을 다시 읽음 — 총괄 결정 12-23)과 서버(그 계정 토큰으로 부른 결과)가 따라오는지
//   → 영역 닫기(확인 창) · 다시 열기 → 모두 빼기
//   → 기준 자료(센터 사용 안 함 · 학교 이름 고치기) → 변경 기록에 남는지.
// 자료는 모두 가상(계정 · 센터 · 학교 · 학생). 작업공간 · 씨앗 센터 이름은 사진에서 가린다(코드 · 기록에 적지 않음). 사진은 SHOTS_DIR 아래 admin_walk2/.
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admin_walk2`;
const NEW = "walk2-new@test.kr", NEWN = "가상새선생", BAD = "walk2-no@test.kr", BADN = "가상거절선생";
const CA = "가상걸음센터갑", CB = "가상걸음센터을", SA = "가상갑학생", SB = "가상을학생", SCH = "가상걸음중학교", SCH2 = "가상걸음중학교(새 이름)";
const S: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<J> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred }, timeout: 60_000 })).json()) as J;
}
async function raw(rq: APIRequestContext, action: string, body: J, tk: string): Promise<{ status: number; j: J }> {
  const r = await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body }, timeout: 60_000 });
  return { status: r.status(), j: await r.json().catch(() => ({})) as J };
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const { j } = await raw(rq, action, body, S.owner);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "관리 화면" }).getByRole("link", { name, exact: true });
const toastHas = (page: Page, t: string, timeout = 5_000) => expect(page.locator("#toasts")).toContainText(t, { timeout });
const ctxOpt = { viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" };

/** 사진: 작업공간 이름(위 띠 탭 · 표 머리 · 창 제목)과 씨앗 센터 이름이 든 칸은 칠해서 가린다(시험 DB 값 — 실제처럼 보일 수 있음). 화면 글은 건드리지 않음 */
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.mouse.move(1, 1);
  const hide = [...S.wsNames, ...S.seedCenters] as string[];
  const mask = [page.locator(".top .ws-switch"), ...hide.map((n) => page.locator("th, td, button, b, h3, h4, span.chip, option, .note, label").filter({ hasText: n }))];
  await page.screenshot({ path: `${OUT}/${name}.png`, mask, maskColor: "#c9d1dd" });
}

test("준비: 원장 토큰 · 가상 센터 둘(갑 · 을) · 센터마다 가상 학생 하나 · 가상 학교 하나", async ({ request }) => {
  S.owner = (await token(request, "owner@test.kr", "원장")).token;
  const me = await call(request, "me");
  S.wsNames = (me.workspaces as J[]).map((w) => String(w.name)).filter((x) => x.length > 1);
  S.seedCenters = (me.centers as J[]).map((c) => String(c.name)).filter((x) => x.length > 1);
  for (const n of [CA, CB]) await call(request, "centerSave", { name: n, active: true });
  const org = await call(request, "orgList");
  S.cA = (org.centers as J[]).find((c) => c.name === CA)!.id; S.cB = (org.centers as J[]).find((c) => c.name === CB)!.id;
  await call(request, "studentSave", { name: SA, center_id: S.cA, school_name: "가상갑중학교" });
  await call(request, "studentSave", { name: SB, center_id: S.cB, school_name: "가상을중학교" });
  await call(request, "schoolSave", { name: SCH, level: "중", center_id: S.cA, active: true });
});

/** 그 계정 토큰으로 학생 목록을 부른 결과(서버가 따라오는지): 상태 코드 · 보이는 가상 학생 이름들 */
async function serverSees(rq: APIRequestContext, tk: string): Promise<{ status: number; names: string[] }> {
  const { status, j } = await raw(rq, "studentList", {}, tk);
  const txt = JSON.stringify(j);
  return { status, names: [SA, SB].filter((n) => txt.includes(n)) };
}
/** 그 계정 창으로 돌아온 것처럼(focus) 알리기를 되풀이해 화면이 권한을 다시 읽을 때까지 기다린다(창 돌아오기 확인은 15초에 한 번 — shell/permwatch.ts) */
async function backTo(p: Page, n: () => Promise<number>, msg: string): Promise<void> {
  await expect.poll(async () => { await p.evaluate(() => dispatchEvent(new Event("focus"))); return await n(); }, { message: msg, timeout: 40_000, intervals: [2_000] }).toBeGreaterThan(0);
}
/** 학생 목록: 처음 뜰 때 구분은 '전체'(구분 없는 가상 학생도 보임 — 총괄 결정 12-23) */
async function stuAll(p: Page): Promise<void> {
  await p.goto("/#/weiz/students"); await idle(p);
  await idle(p);
  await expect(p.getByRole("group", { name: "조건" }).getByLabel("구분"), "처음 뜰 때 구분은 전체").toHaveValue("all");
  await expect(p.getByRole("group", { name: "조건" }).getByLabel("구분").locator("option[value=none]"), "구분 없는 학생만 거르는 고르기").toHaveCount(1);
}
async function open(browser: Browser, email: string, name: string): Promise<Page> {
  const p = await (await browser.newContext(ctxOpt)).newPage();
  await prepare(p);
  await p.goto("/");
  await loginAs(p, email, name);
  return p;
}

test("관리 걷기 2(1707): 승인 · 거절 · 권한 주기(센터) · 넓히기 · 빼기 · 영역 닫기 · 기준 자료 · 변경 기록", async ({ browser, request }) => {
  test.setTimeout(600_000);
  // 처음 온 선생님 둘이 로그인 → 승인 대기 화면
  const np = await open(browser, NEW, NEWN);
  await expect(np.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
  await shot(np, "01_새선생_승인대기");
  const bp = await open(browser, BAD, BADN);
  await expect(bp.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();

  const page = await (await browser.newContext(ctxOpt)).newPage();
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await idle(page);

  // 1. 승인: 위 띠 [관리] → [계정·권한](대기 수 배지) → 새 선생님 [고치기] → 상태 '승인'(대기 계정은 창을 열면 승인으로 놓임) · 학생 = 열람 · 센터 갑만 → [저장]
  await press(page.locator(".top").getByRole("link", { name: "관리", exact: true }));
  await idle(page);
  await expect(side(page, "계정·권한"), "왼쪽 목록에 승인 대기 2").toContainText("2");
  const row = (e: string) => page.locator(".content tbody tr").filter({ hasText: e });
  await expect(row(NEW)).toContainText("승인 대기");
  await shot(page, "02_계정목록_승인대기");
  await press(page.getByRole("button", { name: `${NEWN} 고치기` }));
  let dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(dlg.getByLabel("상태")).toHaveValue("approved");
  const ws1 = dlg.locator(".perm-ws").first();
  const prow = (area: string) => ws1.locator(".perm-row").filter({ has: page.locator(`b:text-is("${area}")`) });
  await press(prow("학생").getByRole("button", { name: "열람", exact: true }));
  await press(prow("학생").locator(".cens").getByRole("button", { name: CA, exact: true }));
  await expect(prow("학생").locator(".cens button.on")).toHaveText([CA]);
  await shot(page, "03_승인_학생열람_센터갑");
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  S.toastSave = (await page.locator("#toasts").innerText()).replace(/\s+/g, " ").trim();
  expect(S.toastSave, "저장 알림은 바로 적용된다고 알림(서버가 바로 따름 — 아래 3 · 4 걸음)").toContain("바뀐 권한은 바로 적용됩니다");
  await expect(row(NEW)).toContainText("승인");
  await expect(side(page, "계정·권한")).toContainText("1");
  done("1. 승인(학생 열람 · 센터 갑만)", "-", `저장 알림: ${S.toastSave}`);

  // 새 선생님: 승인 대기 화면에서 [다시 확인] → 바로 들어옴 → 학생 목록에 갑 센터 학생만
  await np.getByRole("button", { name: "다시 확인" }).click();
  await expect(np.locator("header.top")).toBeVisible({ timeout: 20_000 });
  await stuAll(np);
  await expect(np.locator(".content")).toContainText(SA);
  await expect(np.locator(".content")).not.toContainText(SB);
  await shot(np, "04_새선생_들어옴_학생목록_갑만");
  S.newTk = (await token(request, NEW, NEWN)).token;
  const s1 = await serverSees(request, S.newTk);
  expect(s1, "서버도 갑 센터 학생만").toEqual({ status: 200, names: [SA] });
  done("1-2. 새 선생님: [다시 확인] → 들어옴 · 학생 목록 갑만(화면 · 서버)", "-");

  // 2. 거절: 다른 대기 계정 [고치기] → 상태 '차단' → [저장] → 그 사람이 [다시 확인]하면 '사용할 수 없는 계정'
  await press(page.getByRole("button", { name: `${BADN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  clicks++; await dlg.getByLabel("상태").selectOption("blocked");
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  await expect(row(BAD)).toContainText("차단");
  await expect(side(page, "계정·권한")).not.toContainText(/\d/);
  await bp.getByRole("button", { name: "다시 확인" }).click();
  await expect(bp.getByRole("heading", { name: "사용할 수 없는 계정" }), "[다시 확인] → 차단 화면").toBeVisible({ timeout: 20_000 });
  const bpHead = await bp.locator(".gatebox h1").innerText();
  await shot(bp, "05_거절계정_다시확인");
  const blockedTk = await token(request, BAD, BADN);
  expect(blockedTk.token ?? null, "차단 계정은 토큰을 못 받음").toBeNull();
  done("2. 거절(차단)", "-", `차단 계정이 승인 대기 화면에서 [다시 확인] 뒤 제목: ${bpHead || "(바뀌지 않음)"}`);

  // 3. 넓히기: 새 선생님 학생 권한 센터 갑 → 전체 센터. 그 계정은 새로 고침 없이 창으로 돌아오면(focus) 을 센터 학생도 보임(총괄 결정 12-23)
  await press(page.getByRole("button", { name: `${NEWN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await press(prow("학생").locator(".cens").getByRole("button", { name: "전체 센터", exact: true }));
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  const s2 = await serverSees(request, S.newTk);
  expect(s2, "바꾼 직후 그 계정(바꾸기 전에 받은 토큰)이 부르면 서버는 두 센터 다").toEqual({ status: 200, names: [SA, SB] });
  await backTo(np, () => np.locator(".content").filter({ hasText: SB }).count(), "새로 고침 없이 창으로 돌아오면 을 센터 학생도");
  await expect(np.locator(".content")).toContainText(SA);
  await shot(np, "06_넓힌뒤_창으로돌아옴_학생목록_둘");
  done("3. 넓히기(센터 갑 → 전체 센터)", "-", "새로 고침 없이 창으로 돌아오면 을 센터 학생도 보임(화면이 권한을 다시 읽음)");

  // 4. 빼기: 학생 → 없음, 대신 수업 = 열람(실전특강 메뉴). 그 계정이 새로 고침 없이 학생을 누르면 서버 403 → 권한을 다시 읽고 안내와 함께 홈으로 · 메뉴도 바뀜
  await press(page.getByRole("button", { name: `${NEWN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await press(prow("학생").getByRole("button", { name: "없음", exact: true }));
  await press(prow("실전특강 · 수업").getByRole("button", { name: "열람", exact: true }));
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  const s3 = await serverSees(request, S.newTk);
  expect(s3.names, "권한을 뺀 직후 서버는 학생을 주지 않음").toEqual([]);
  expect(s3.status, "거절 코드").toBe(403);
  await expect(np.locator(".content"), "누르기 전에는 앞서 받은 목록").toContainText(SA);
  await np.locator(".content tbody tr").filter({ hasText: SA }).first().getByText(SA, { exact: true }).click();
  await expect(np, "403 → 권한을 다시 읽어 홈으로").toHaveURL(/#\/weiz\/home/, { timeout: 20_000 });
  await toastHas(np, "권한이 바뀌어 이 화면을 더 볼 수 없습니다", 45_000); // 화면을 다시 불러온 뒤에 뜬다(받아 둔 자료 비우기 — shell main.ts dropStale)
  const menu = np.getByRole("navigation", { name: "메뉴" });
  await expect(menu).toContainText("실전특강");
  await expect(menu.getByRole("link", { name: "학생", exact: true })).toHaveCount(0);
  await shot(np, "07_뺀직후_학생누름_403_홈으로");
  done("4. 빼기(학생 → 없음 · 수업 열람)", "-", `서버 ${s3.status} · 새로 고침 없이 학생을 누르면 안내와 함께 홈으로, 위 띠에서 학생 빠지고 실전특강 생김`);

  // 4-2. 영역 닫기 · 다시 열기: [관리] › [메뉴 켜기·끄기] → 작업공간 A '수업' [닫기] → 확인 창(가려지는 것) → 닫음. 실전특강 화면에 있던 선생님은 창으로 돌아오면 홈으로
  await np.goto("/#/weiz/class"); await idle(np);
  await press(side(page, "메뉴 켜기·끄기"));
  await idle(page);
  const arow = page.locator(".area-card").first().locator("tbody tr").filter({ has: page.locator("td", { hasText: /^실전특강 · 수업$/ }) });
  await expect(arow).toContainText("켜짐");
  await expect(page.locator(".area-card td", { hasText: /^일정$/ })).toHaveCount(0); // 위 띠 메뉴가 없는 일정은 목록에 없음(총괄 결정 12-23)
  await shot(page, "08_영역열기닫기_목록");
  await press(arow.getByRole("button", { name: /이 메뉴 끄기$/ }));
  const ask = page.getByRole("dialog", { name: "이 메뉴를 끌까요?" });
  await expect(ask).toContainText("실전특강");
  await expect(ask).toContainText("명은 이 화면과 자료를 바로 볼 수 없습니다");
  await expect(ask).toContainText("[이 메뉴 켜기]를 누르면 그대로 돌아옵니다");
  S.closeAsk = (await ask.innerText()).replace(/\s+/g, " ").trim();
  await shot(page, "09_영역닫기_확인창");
  await press(ask.getByRole("button", { name: "이 메뉴 끄기", exact: true }));
  await toastHas(page, "메뉴를 껐습니다");
  await expect(arow).toContainText("꺼짐");
  await expect(np.locator("#toasts")).not.toContainText("권한이 바뀌어", { timeout: 20_000 }); // 앞 걸음(4)의 알림이 사라진 뒤
  await backTo(np, async () => (/#\/weiz\/home/.test(np.url()) ? 1 : 0), "닫힌 영역 화면에 있던 선생님 → 창으로 돌아오면 홈으로");
  await toastHas(np, "권한이 바뀌어 이 화면을 더 볼 수 없습니다", 45_000); // 화면을 다시 불러온 뒤에 뜬다(받아 둔 자료 비우기 — shell main.ts dropStale)
  await expect(np.getByRole("navigation", { name: "메뉴" })).not.toContainText("실전특강");
  await shot(np, "10_영역닫힘_선생님_홈으로");
  // [열기]도 [닫기]와 같은 테두리 단추 — 줄마다 노란 주된 단추가 생기지 않게(총괄 12-23). 화면의 주된 단추는 없음
  await expect(arow.getByRole("button", { name: /이 메뉴 켜기$/ })).not.toHaveClass(/\bpri\b/);
  await expect(page.locator(".main .btn.pri")).toHaveCount(0);
  await press(arow.getByRole("button", { name: /이 메뉴 켜기$/ }));
  await press(page.getByRole("dialog", { name: "이 메뉴를 켤까요?" }).getByRole("button", { name: "이 메뉴 켜기", exact: true }));
  await toastHas(page, "메뉴를 켰습니다");
  await expect(arow).toContainText("켜짐");
  await backTo(np, () => np.getByRole("navigation", { name: "메뉴" }).filter({ hasText: "실전특강" }).count(), "다시 열면 그 선생님 메뉴도 돌아옴(권한 그대로)");
  done("4-2. 영역 닫기 · 다시 열기(작업공간 A 수업)", "다시 열면 권한 그대로", `확인 창: ${S.closeAsk.slice(0, 200)}`);

  // 4-3. 모두 빼기: 수업도 없음 → 그 선생님은 창으로 돌아오면 '아직 맡은 업무가 없습니다'
  await press(side(page, "계정·권한"));
  await idle(page);
  await press(page.getByRole("button", { name: `${NEWN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await press(prow("실전특강 · 수업").getByRole("button", { name: "없음", exact: true }));
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await backTo(np, () => np.getByRole("heading", { name: "아직 맡은 업무가 없습니다" }).count(), "권한을 모두 빼면 창으로 돌아올 때 '맡은 업무 없음'");
  await shot(np, "11_모두뺀뒤_창으로돌아옴");
  done("4-3. 모두 빼기", "-", "새로 고침 없이 창으로 돌아오면 '아직 맡은 업무가 없습니다'");

  // 5. 기준 자료: 센터 을 '사용 안 함' → 계정 창의 센터 고르기에서 빠짐 / 학교 이름 고치기 → 새로 고쳐도 남음
  await press(side(page, "센터·학교·선생님"));
  await idle(page);
  const card = (k: string) => page.locator(`[data-org=${k}]`);
  await press(card("center").getByRole("button", { name: `${CB} 고치기` }));
  dlg = page.getByRole("dialog", { name: "센터 고치기" });
  await press(dlg.locator("label.fld").filter({ has: page.locator("span:text-is('사용')") }).locator("input[type=checkbox]"));
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  await expect(card("center").locator("tbody tr").filter({ hasText: CB })).toContainText("안 씀");
  await press(card("school").getByRole("button", { name: `${SCH} 고치기` }));
  dlg = page.getByRole("dialog", { name: "학교 고치기" });
  await type(dlg.getByLabel("이름 (40자까지)"), SCH2);
  await press(dlg.getByRole("button", { name: "저장" }));
  await expect(dlg, "저장이 끝나 창이 닫힘").toHaveCount(0, { timeout: 20_000 });
  await toastHas(page, "저장했습니다");
  await page.reload(); await idle(page);
  await expect(card("school").locator("tbody tr").filter({ hasText: SCH2 })).toHaveCount(1);
  await expect(card("center").locator("tbody tr").filter({ hasText: CB })).toContainText("안 씀");
  await shot(page, "12_기준자료_센터사용안함_학교이름");
  await press(side(page, "계정·권한"));
  await idle(page);
  await press(page.getByRole("button", { name: `${NEWN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await press(prow("학생").getByRole("button", { name: "열람", exact: true }));
  await expect(prow("학생").locator(".cens").getByRole("button", { name: CA, exact: true })).toBeVisible();
  await expect(prow("학생").locator(".cens").getByRole("button", { name: CB, exact: true }), "사용 안 함 센터는 권한 범위로 못 고름").toHaveCount(0);
  await press(dlg.getByRole("button", { name: "취소" }));
  await press(page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" })); // 고른 권한을 버림(저장 안 함)
  await expect(page.getByRole("dialog")).toHaveCount(0);
  done("5. 기준 자료(센터 사용 안 함 · 학교 이름 고치기)", "남음(사용 안 함 · 새 학교 이름) · 계정 창 센터 고르기에서 빠짐");

  // 6. 변경 기록: 새 선생님 이메일로 찾기 → 승인 · 넓히기 · 빼기 세 번 + 차단 · 센터 · 학교 기록
  await press(side(page, "바뀐 내역"));
  await idle(page);
  await type(page.getByLabel("검색"), NEW);
  await page.getByLabel("검색").press("Enter");
  await idle(page);
  const logRows = page.locator(".content tbody tr").filter({ hasText: NEW });
  await expect.poll(() => logRows.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
  const nLogNew = await logRows.count();
  await shot(page, "13_변경기록_새선생");
  await type(page.getByLabel("검색"), CB);
  await page.getByLabel("검색").press("Enter");
  await idle(page);
  const cenRows = page.locator(".content tbody tr").filter({ hasText: CB });
  await expect.poll(() => cenRows.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const nLogCen = await cenRows.count();
  await type(page.getByLabel("검색"), BAD);
  await page.getByLabel("검색").press("Enter");
  await idle(page);
  const badRows = page.locator(".content tbody tr").filter({ hasText: BAD });
  await expect.poll(() => badRows.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const nLogBad = await badRows.count();
  await type(page.getByLabel("검색"), "");
  await page.getByLabel("검색").press("Enter");
  clicks++; await page.getByLabel("종류").selectOption("영역 닫기");
  await idle(page);
  const areaRows = page.locator(".content tbody tr").filter({ hasText: "영역 닫기" });
  await expect.poll(() => areaRows.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  await expect(areaRows.first(), "닫았는지 열었는지 읽힘('기타 항목: 아니요'로 나오던 것)").toContainText("상태: 꺼짐");
  await expect(areaRows.first()).not.toContainText("기타 항목");
  const nLogArea = await areaRows.count();
  expect(nLogCen, "센터 사용 안 함 기록").toBeGreaterThanOrEqual(1);
  expect(nLogBad, "차단 기록").toBeGreaterThanOrEqual(1);
  done("6. 변경 기록 찾기", "-", `새 선생님 ${nLogNew}줄 · 센터 을 ${nLogCen}줄 · 거절 계정 ${nLogBad}줄 · 영역 닫기 ${nLogArea}줄`);

  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
});
