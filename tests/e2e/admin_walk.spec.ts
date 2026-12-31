// 관리를 원장이 하는 일 순서로 화면에서 끝까지(PC 1707) — 걸음마다 누른 수 · 새로 고쳐도 값이 남는지 · 권한 낮은 계정이 막히는지.
//   센터 · 학교 · 강사 추가·고치기 → 계정 만들기 · 권한 바꾸기 → 권한 낮은 계정으로 들어가 막히는지(관리 · 모의고사 설정 · 입력)
//   → 권한을 낮추면 그 계정 화면이 따라오는지 → 관리 설정(로고) 바꾸기.
//   누른 수 = 단추·링크·탭·고르기 한 번(글자 넣기는 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
// 자료는 모두 가상(센터·학교·강사·계정 이름). 사진은 SHOTS_DIR 아래 admin_walk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admin_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const CEN = "가상걸음센터", SCH = "가상걸음고등학교", STAFF = "가상걸음강사", LOW = "walk-low@test.kr", LOWN = "가상낮은선생";

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
});

interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const top = (page: Page, name: string) => page.locator(".top").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "관리 화면" }).getByRole("link", { name, exact: true });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
/** 작업공간 이름(시험 DB 값 — 코드에 적지 않고 화면에서 받아 옴)을 사진에서만 '작업공간 A/B' 로 바꾼다. 위 띠 탭은 CSS 로 가림 */
let WSN: string[] = [];
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1);
  if (WSN.length) await page.evaluate((ns) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) ns.forEach((x, i) => { if (x && n!.nodeValue!.includes(x)) n!.nodeValue = n!.nodeValue!.split(x).join(`작업공간 ${"AB"[i] ?? i}`); });
  }, WSN);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
const toastHas = (page: Page, t: string) => expect(page.locator("#toasts")).toContainText(t);

test("관리 걷기(1707)", async ({ browser }) => {
  test.setTimeout(600_000);
  const oc = await browser.newContext({ viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await oc.newPage();
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await idle(page);
  WSN = (await page.locator(".top .ws-switch [role=tab]").allInnerTexts()).map((x) => x.trim());

  // 1. 센터 추가: 위 띠 [관리] → [센터·학교·강사] → 센터 [+ 추가] → 이름 → [저장]
  await press(top(page, "관리"));
  await idle(page);
  await shot(page, "01_관리_첫화면");
  await press(side(page, "센터·학교·선생님"));
  await idle(page);
  const card = (k: string) => page.locator(`[data-org=${k}]`);
  await press(card("center").getByRole("button", { name: "+ 추가" }));
  let dlg = page.getByRole("dialog", { name: "센터 추가" });
  await type(dlg.getByLabel("이름 (40자까지)"), CEN);
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "저장했습니다.");
  await expect(card("center").locator("tbody tr").filter({ hasText: CEN })).toHaveCount(1);
  done("1. 센터 추가", "-");

  // 2. 학교 추가: 학교 [+ 추가] → 이름 · 학교급(고 기본) · 센터 → [저장]
  await press(card("school").getByRole("button", { name: "+ 추가" }));
  dlg = page.getByRole("dialog", { name: "학교 추가" });
  await type(dlg.getByLabel("이름 (40자까지)"), SCH);
  await pick(dlg.getByLabel("센터"), { label: CEN });
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "저장했습니다.");
  await expect(card("school").locator("tbody tr").filter({ hasText: SCH })).toContainText(CEN);
  done("2. 학교 추가", "-");

  // 3. 강사 추가: 강사 [+ 추가] → 이름 · 소속 센터 · 과목 → [저장]
  await press(card("staff").getByRole("button", { name: "+ 선생님 추가" }));
  dlg = page.getByRole("dialog", { name: "선생님 추가" });
  await type(dlg.getByLabel("이름 (40자까지)"), STAFF);
  await pick(dlg.getByLabel("소속 센터"), { label: CEN });
  await type(dlg.getByLabel(/과목/), "수학, 물리");
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "저장했습니다.");
  await expect(card("staff").locator("tbody tr").filter({ hasText: STAFF })).toContainText("수학·물리");
  await shot(page, "02_센터학교강사_추가뒤");
  done("3. 선생님 추가", "-");

  // 4. 강사 고치기: [고치기] → 과목에 화학 더함 → [저장] → 새로 고침
  await press(card("staff").getByRole("button", { name: `${STAFF} 고치기` }));
  dlg = page.getByRole("dialog", { name: "선생님 고치기" });
  await expect(dlg.getByLabel(/과목/)).toHaveValue("수학, 물리");
  await type(dlg.getByLabel(/과목/), "수학, 물리, 화학");
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "저장했습니다.");
  await page.reload(); await idle(page);
  await expect(card("center").locator("tbody tr").filter({ hasText: CEN })).toHaveCount(1);
  await expect(card("school").locator("tbody tr").filter({ hasText: SCH })).toContainText(CEN);
  await expect(card("staff").locator("tbody tr").filter({ hasText: STAFF })).toContainText("수학·물리·화학");
  await expect(card("staff").locator("tbody tr").filter({ hasText: STAFF })).toContainText(CEN);
  done("4. 선생님 고치기", "남음(센터·학교·학교 센터·선생님 센터·과목)");

  // 5. 계정 만들기: [계정·권한] → [+ 계정 추가] → 이메일 · 이름 · (작업공간 A) 모의고사 = 입력 · 학생 = 열람 → [저장]
  //   고침 확인: 계정 목록을 받기 전에는 [+ 계정 추가]가 잠겨 있다(전에는 눌러도 아무 일 없었음) — 목록 받기를 2초 늦춰 본다
  const slow = async (route: import("@playwright/test").Route) => {
    if ((route.request().postDataJSON() as { action?: string } | null)?.action !== "userList") return route.fallback();
    const res = await route.fetch();
    await new Promise((ok) => setTimeout(ok, 2000));
    await route.fulfill({ response: res });
  };
  await page.route((u) => u.href.endsWith("/api"), slow);
  await press(side(page, "계정·권한"));
  await expect(page.getByRole("button", { name: "+ 계정 추가" })).toBeDisabled();
  await expect(page.locator(".content tbody tr").filter({ hasText: "owner@test.kr" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "+ 계정 추가" })).toBeEnabled();
  await page.unroute((u) => u.href.endsWith("/api"), slow);
  await idle(page);
  await press(page.getByRole("button", { name: "+ 계정 추가" }));
  dlg = page.getByRole("dialog", { name: "계정 추가" });
  await type(dlg.locator("[data-f=email]"), LOW);
  await type(dlg.locator("[data-f=name]"), LOWN);
  const ws1 = dlg.locator(".perm-ws").first();
  const role = (ws: Locator, area: string, r: string) => ws.locator(".perm-row").filter({ has: page.locator(`b:text-is("${area}")`) }).getByRole("button", { name: r, exact: true });
  await press(role(ws1, "모의고사", "입력"));
  await press(role(ws1, "학생", "열람"));
  await shot(page, "03_계정추가_창");
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "저장했습니다.");
  const urow = page.locator(".content tbody tr").filter({ hasText: LOW });
  await expect(urow).toContainText("승인");
  await expect(urow).toContainText("입력 1곳 · 열람 1곳");
  await page.reload(); await idle(page);
  await expect(urow).toContainText("입력 1곳 · 열람 1곳");
  await shot(page, "04_계정목록");
  done("5. 계정 만들기", "남음(상태 승인 · 입력 1곳 · 열람 1곳)");

  // 6. 권한 낮은 계정으로 들어가기(다른 브라우저): 위 띠 메뉴 · 관리 주소 · 모의고사 설정 주소 · 시험 만들기 단추
  const lc = await browser.newContext({ viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const lp = await lc.newPage();
  await prepare(lp);
  await lp.goto("/");
  await loginAs(lp, LOW, LOWN);
  await idle(lp);
  const menus = (await lp.locator(".top .menu a").allInnerTexts()).map((x) => x.trim());
  await shot(lp, "05_낮은계정_첫화면");
  expect(menus, "위 띠 = 홈 · 학생 · 모의고사만").toEqual(["홈", "학생", "모의고사"]);
  await expect(top(lp, "관리"), "관리 메뉴 없음").toHaveCount(0);
  await lp.goto("/#/weiz/admin/users");
  await idle(lp);
  await expect(lp.locator("main, .content").first()).not.toContainText(LOW);
  const adminBody = (await lp.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300);
  await shot(lp, "06_낮은계정_관리주소");
  await lp.goto("/#/weiz/mock");
  await idle(lp);
  await expect(lp.getByRole("button", { name: "+ 새 시험 만들기" }), "입력 권한도 시험을 만듦(옛 사이트처럼)").toBeVisible();
  await expect(lp.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정" })).toBeVisible();
  await lp.goto("/#/weiz/mock/0/settings");
  await idle(lp);
  const mockBody = (await lp.locator(".content, main").first().innerText()).replace(/\s+/g, " ").slice(0, 300);
  await shot(lp, "07_낮은계정_모의고사설정주소");
  done("6. 권한 낮은 계정(입력)으로 막히는지", "-", `관리 주소: "${adminBody.slice(0, 120)}" · 모의고사 설정 주소: "${mockBody.slice(0, 120)}"`);

  // 7. 권한 낮추기: 원장이 모의고사 입력 → 열람, 학생 열람 → 없음 → 낮은 계정이 새로 고치면 따라오는지
  await press(page.getByRole("button", { name: `${LOWN} 고치기` }));
  dlg = page.getByRole("dialog", { name: "계정 고치기" });
  const ws1e = dlg.locator(".perm-ws").first();
  await press(role(ws1e, "모의고사", "열람"));
  await press(role(ws1e, "학생", "없음"));
  await press(dlg.getByRole("button", { name: "저장" }));
  await toastHas(page, "바뀐 권한은 바로 적용됩니다");
  await expect(urow).toContainText("모의고사 열람");
  await lp.goto("/#/weiz/home");
  await lp.reload(); await idle(lp);
  const menus2 = (await lp.locator(".top .menu a").allInnerTexts()).map((x) => x.trim());
  await shot(lp, "08_낮춘뒤_새로고침");
  done("7. 권한 낮추기(입력 → 열람, 학생 → 없음)", menus2.includes("학생") ? "낮은 계정이 새로 고쳐도 학생 메뉴 남음" : "낮은 계정이 새로 고치면 바로 따라옴", `새로 고친 뒤 위 띠: ${menus2.join(" · ")}`);

  // 8. 관리 설정(로고): [관리 설정] → 작업공간 A 위 띠 로고 [올리기](PNG) → 위 띠에 보임 → 새로 고침 → 남음
  await press(page.getByRole("navigation", { name: "관리 화면" }).getByRole("link", { name: "관리 설정" }));
  await idle(page);
  await shot(page, "09_관리설정");
  const png = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 120; c.height = 40; const g = c.getContext("2d")!; g.fillStyle = "#2a7"; g.fillRect(0, 0, 120, 40); g.fillStyle = "#fff"; g.fillRect(10, 10, 30, 20); return c.toDataURL("image/png").split(",")[1]; }), "base64");
  const slotA = page.locator(".brand-ws").first().locator("[data-slot=top]");
  clicks++;
  await slotA.locator("input[type=file]").setInputFiles({ name: "walk.png", mimeType: "image/png", buffer: png });
  await toastHas(page, "로고를 올렸습니다");
  await expect(slotA.getByText("올림")).toBeVisible();
  await expect(page.locator(".top img").first()).toBeVisible();
  await page.reload(); await idle(page);
  await expect(page.locator(".brand-ws").first().locator("[data-slot=top]").getByText("올림")).toBeVisible();
  await shot(page, "10_로고_올린뒤");
  done("8. 관리 설정(위 띠 로고 올리기)", "남음(올림 표시 · 위 띠 그림)");

  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  await lc.close(); await oc.close();
});
