// 위 띠 [학생]을 선생님이 하는 일 차례로 화면에서 끝까지 걷는다(PC 1707, 작업공간 A · B) — 걸음마다 누른 수 · 새로 고친 뒤 값 · 손 계산 대조.
//   A: 등록(한 명 · 여러 명) → 찾기 · 거르기(센터 · 구분 · 연도) → 학생 한 명 › [정보 고치기](학교 · 센터 옮기기 · 연락처) → 새로 고침 · 목록 센터 거르기
//      → 실전특강 › 학생·반편성(학생 넣기 · 반 넣기 · 반 옮기기 · 그만둠 · 다시 수강) → 학생 한 명 › [실전특강] 탭 · 머리 [바뀐 내역]이 같은 값
//      → [보관] → 목록에서 빠짐 · '보관한 학생도 보기' → [보관 풀기] → 홈 '기록 학생' = 학생 목록 수.
//   B: 등록(센터 하나 — 고르기 없음) → 찾기 → [정보 고치기] → 보관 · 풀기 → 홈 '기록 학생'.
// 준비(다른 메뉴의 일)만 서버 기능으로: 실전특강 과정 · 학기 · 반 둘(실전특강 설정). 학생은 모두 화면에서 넣는다.
// 자료는 모두 가상(가명 학생 · 가명 학교 · 가명 센터 '달빛(지역)' · '물빛(지역)'). 사진은 SHOTS_DIR 아래 stu_walk/(작업공간 이름 가림).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/stu_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const YEAR = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
/** 학년이 걸린 해(3월에 오름 — web/src/shared/core/grade.ts gradeYear 와 같은 셈). 중1 입학 연도 = 학년 해 − 학년 + 1 */
const GY = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", month: "numeric" }).format(new Date())) >= 3 ? YEAR : YEAR - 1;
const COURSE = "가상 걷기과정", TERM = "가상 걷기학기", CLS = ["가상걷기1반", "가상걷기2반"];

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
const FLAWS: string[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string } | { index: number }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/steps.json`, JSON.stringify({ steps, flaws: FLAWS }, null, 1)); };
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true }); await page.addStyleTag({ content: MASK });
  // 시험 DB 의 씨앗 센터 이름은 사진에서 가린다(가상 센터 달빛 · 물빛만 보이게). 이름은 코드에 적지 않고 준비에서 서버로 받은 것(S.hide)
  await page.evaluate((hide: string[]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) for (const h of hide) if (n.nodeValue?.includes(h)) n.nodeValue = n.nodeValue.split(h).join("센터(가림)"); }, (S.hide ?? []) as string[]);
  await page.mouse.move(1, 1); await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}
const dlg = (page: Page) => page.locator("dialog[open]").last();
const idle = (page: Page) => expect(page.locator("main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 30_000 });
const list = (page: Page) => page.locator("main table").first().locator("tbody tr");
const rowOf = (page: Page, name: string) => list(page).filter({ has: page.getByRole("link", { name, exact: true }) });
const cells = async (r: Locator) => (await r.locator("td").allInnerTexts()).map((t) => t.trim());
const search = (page: Page) => page.getByRole("searchbox", { name: "학생 검색" });
const info = (page: Page) => page.getByTestId("stu-info");
const head = (page: Page) => page.locator("main .head");

async function open(page: Page): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}

test.beforeAll(() => { resetDb(); mkdirSync(OUT, { recursive: true }); });

test("준비(다른 메뉴의 일): 영역 켜기 · 실전특강 과정 · 학기 · 반 둘", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`);
  const me = await call(request, "me");
  S.hide = (me.centers as J[]).map((c) => String(c.name)).filter((n) => !/달빛|물빛/.test(n));
  S.c = Object.fromEntries((me.centers as J[]).filter((c) => c.workspace_id === "weiz").map((c) => [c.name, c.id]));
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: `${YEAR}-03-01`, ends_on: `${YEAR}-12-31` });
  for (const n of CLS) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
});

test("A 1. 학생 등록: 한 명 · 여러 명 → 목록 줄(센터 · 학교 · 중1 입학 = 손 계산)", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await page.goto("/#/weiz/students");
  await idle(page);
  // 한 명
  await press(page.locator("main").getByRole("button", { name: "+ 학생 등록" }));
  let d = page.getByRole("dialog", { name: "학생 등록" });
  await type(d.getByLabel("1번째 줄 이름"), "가상걷기갑");
  await type(d.getByLabel("1번째 줄 학교"), "가상걷기중학교");
  await pick(d.getByLabel("1번째 줄 학년"), { label: "중2" });
  await pick(d.getByLabel("센터"), { label: "달빛(지역)" });
  await type(d.getByLabel("학생 연락처"), "010-0000-1111");
  await press(d.getByRole("button", { name: "등록", exact: true }));
  await expect(d).toHaveCount(0);
  await expect(rowOf(page, "가상걷기갑")).toHaveCount(1);
  done("A1-1. 한 명 등록", "-");
  // 여러 명
  await press(page.locator("main").getByRole("button", { name: "+ 학생 등록" }));
  d = page.getByRole("dialog", { name: "학생 등록" });
  await press(d.getByRole("tab", { name: "여러 명" }));
  await shot(page, "A01_등록_여러명_빈창");
  writeFileSync(`${OUT}/A01_여러명.yml`, await d.ariaSnapshot());
  for (const [i, [n, g]] of [["가상걷기을", "중1"], ["가상걷기병", "중3"]].entries()) {
    await type(d.getByLabel(`${i + 1}번째 줄 이름`), n);
    await type(d.getByLabel(`${i + 1}번째 줄 학교`), "가상걷기중학교");
    await pick(d.getByLabel(`${i + 1}번째 줄 학년`), { label: g });
  }
  writeFileSync(`${OUT}/A01_여러명_채움.yml`, await d.ariaSnapshot());
  // 기본 센터는 비어 있고(센터가 여럿인 계정), 고르지 않으면 넣지 않음
  await expect(d.getByLabel("모두 이 센터로")).toHaveValue("");
  await press(d.getByRole("button", { name: /등록/ }).last());
  await expect(d.getByRole("status").filter({ hasText: "센터를 고르세요" })).toBeVisible();
  await shot(page, "A02a_등록_여러명_기본센터_안고름");
  // 고르기: 0 '고르세요' · 1 '(센터 없음)' · 2 첫 센터(씨앗 — 이름은 코드에 적지 않음). 을 · 병은 달빛 · 물빛이 아닌 센터
  await pick(d.getByLabel("모두 이 센터로"), { index: 2 });
  await shot(page, "A02_등록_여러명_채움");
  await press(d.getByRole("button", { name: /등록/ }).last());
  await expect(d).toHaveCount(0);
  await idle(page);
  await shot(page, "A03_등록뒤_목록");
  writeFileSync(`${OUT}/A03_목록.yml`, await page.locator("main").ariaSnapshot());
  done("A1-2. 여러 명 등록", "-");
});

/** 반 옮기기 창: 고른 반(2반)이 채워져 있음 → 까닭 승급 → [옮기기] */
async function clickReason(mv: Locator) {
  await expect(mv.getByLabel("옮길 반").locator("option:checked"), "표에서 고른 반이 채워져 열림").toHaveText(CLS[1]);
  await press(mv.getByRole("radiogroup", { name: "까닭" }).getByLabel("승급"));
  await press(mv.getByRole("button", { name: "옮기기", exact: true }));
}

/** 학생 정보 카드(읽는 모양)의 칸 → 값 */
const kv = (page: Page) => info(page).locator("dl.kv").evaluate((dl) => {
  const o: Record<string, string> = {};
  for (const dt of dl.querySelectorAll("dt")) o[dt.textContent!.trim()] = (dt.nextElementSibling?.textContent ?? "").replace(/\s+/g, " ").trim();
  return o;
});
const toast = (page: Page) => page.locator("#toasts .toast").last();
/** 학생 목록 — 모든 연도 · 모든 구분(실전특강에 넣으면 구분이 생겨 '구분 없음'에서 빠지므로) */
async function toList(page: Page) { await page.goto("/#/weiz/students?y=all&k=all"); await idle(page); }
const names = async (page: Page) => (await list(page).locator("td:first-child a").allInnerTexts()).map((t) => t.trim()).sort();
/** 보관한 학생 줄의 칩(이름 칸) */
const archivedChip = (page: Page, name: string) => rowOf(page, name).locator("td", { hasText: /^명단에서 뺌$/ });

test("A 2. 찾기 · 거르기: 이름 찾기 · 센터 거르기 → 줄 수 = 손 계산", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await toList(page);
  S.all = await names(page);
  expect(S.all, "연도 없음 · 구분 없음 = 이 시험에서 넣은 셋").toEqual(["가상걷기갑", "가상걷기병", "가상걷기을"]);
  await type(search(page), "가상걷기을");
  await expect(list(page)).toHaveCount(1);
  await expect(rowOf(page, "가상걷기을")).toHaveCount(1);
  await type(search(page), "");
  await expect(list(page)).toHaveCount(3);
  await pick(page.locator("main").getByRole("combobox", { name: "센터" }), { label: "달빛(지역)" });
  await idle(page);
  await expect.poll(() => names(page), { message: "달빛(지역) = 갑 한 명(을 · 병은 여러 명 등록의 기본 센터)" }).toEqual(["가상걷기갑"]);
  await shot(page, "A04_센터거르기_달빛");
  await pick(page.locator("main").getByRole("combobox", { name: "센터" }), { label: "전체 센터" });
  await idle(page);
  await expect(list(page)).toHaveCount(3);
  // 처음 들어오는 목록(조건 없음)은 새 학생이 보이는지
  await page.goto("/#/weiz/students"); await idle(page);
  S.firstList = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300);
  console.log("FIRST", S.firstList);
  done("A2. 찾기 · 센터 거르기", "-", S.firstList.slice(0, 120));
});

test("A 3. 학생 한 명 › [정보 고치기]: 학교 · 센터 옮기기 · 학년 · 연락처 → 새로 고침 뒤 카드 · 목록 = 고친 값", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await toList(page);
  await press(rowOf(page, "가상걷기갑").getByRole("link", { name: "가상걷기갑" }));
  await idle(page);
  S.gapUrl = page.url().replace(/^[^#]*/, "");
  const before = await kv(page);
  console.log("KV0", JSON.stringify(before));
  expect(before["센터"]).toBe("달빛(지역)");
  expect(before["중1 입학 연도"]).toBe(String(GY - 1)); // 중2 → 학년 해 − 1
  expect(before["학생 연락처"]).toBe("010-0000-1111");
  await press(head(page).getByRole("button", { name: "정보 고치기" }));
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  writeFileSync(`${OUT}/A05_고치기창.yml`, await d.ariaSnapshot());
  await type(d.getByLabel("학교", { exact: true }), "가상새걸음중학교");
  await pick(d.getByRole("combobox", { name: "센터", exact: true }), { label: "물빛(지역)" });
  await pick(d.getByRole("combobox", { name: "학년", exact: true }), { label: "중3" });
  await type(d.getByLabel("학부모 연락처", { exact: true }), "010-0000-2222");
  await shot(page, "A05_정보고치기_채움");
  await press(d.getByRole("button", { name: "저장", exact: true }));
  await expect(d).toHaveCount(0);
  await expect(toast(page)).toContainText(/저장/);
  await page.reload(); await idle(page);
  const after = await kv(page);
  console.log("KV1", JSON.stringify(after));
  expect(after["센터"]).toBe("물빛(지역)");
  expect(after["학교"]).toBe("가상새걸음중"); // 학교 이름은 줄인 이름으로 저장(등록 때 가상걷기중학교 → 가상걷기중과 같음)
  expect(after["중1 입학 연도"]).toBe(String(GY - 2)); // 중3 → 학년 해 − 2
  expect(after["학부모 연락처"]).toBe("010-0000-2222");
  expect(after["학생 연락처"]).toBe("010-0000-1111"); // 고치지 않은 칸은 그대로
  await expect(page.getByTestId("stu-facts")).toContainText("물빛(지역)");
  await shot(page, "A06_고친뒤_새로고침");
  // [바뀐 내역]: 고친 칸마다 한 줄
  await press(head(page).getByRole("button", { name: "바뀐 내역" }));
  const dr = page.getByRole("dialog", { name: /바뀐 내역/ });
  await expect(dr).toBeVisible();
  await expect(dr).not.toContainText("불러오는 중", { timeout: 30_000 });
  S.hist1 = (await dr.innerText()).replace(/\s+/g, " ");
  console.log("HIST1", S.hist1.slice(0, 600));
  // 센터 칸은 이름으로(번호 '3 → 5'로 보이던 것을 고침)
  expect(S.hist1).toContain("센터 달빛(지역) → 물빛(지역)");
  expect(S.hist1, "칸 이름은 정보 카드와 같은 '중1 입학 연도'").toContain("중1 입학 연도 " + (GY - 1) + " → " + (GY - 2));
  writeFileSync(`${OUT}/A07_바뀐내역.yml`, await dr.ariaSnapshot());
  await shot(page, "A07_바뀐내역_정보");
  await page.keyboard.press("Escape");
  // 목록: 물빛(지역) 거르기에 갑이 있고 학교는 줄인 이름
  await toList(page);
  await pick(page.locator("main").getByRole("combobox", { name: "센터" }), { label: "물빛(지역)" });
  await idle(page);
  await expect.poll(() => names(page)).toEqual(["가상걷기갑"]);
  const c = await cells(rowOf(page, "가상걷기갑"));
  console.log("ROW", JSON.stringify(c));
  expect(c[1]).toBe("물빛(지역)");
  expect(c[3]).toBe(String(GY - 2));
  done("A3. 정보 고치기(학교 · 센터 · 학년 · 연락처)", "새로 고침 뒤 그대로", c.join(" | "));
});

test("A 4. 실전특강 › 학생·반편성: 넣기 · 반 넣기 · 반 옮기기 · 그만둠 · 다시 수강 → 학생 [실전특강] 탭 · [바뀐 내역]", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  await page.goto(`/#/weiz/class/${S.term}/roster`); await idle(page);
  writeFileSync(`${OUT}/A08_반편성_처음.yml`, await page.locator("main").ariaSnapshot());
  await press(page.locator("main").getByRole("button", { name: "+ 학생 넣기" }));
  const d = page.getByRole("dialog", { name: "학생 넣기" });
  await type(d.getByLabel("학생 검색"), "가상걷기");
  await press(d.getByRole("button", { name: "검색", exact: true }));
  await expect(d.locator("label.item")).toHaveCount(3);
  for (const n of ["가상걷기갑", "가상걷기을"]) await press(d.locator("label.item", { hasText: n }).getByRole("checkbox"));
  await expect(d).toContainText("2명 고름");
  await press(d.getByRole("button", { name: "넣기", exact: true }));
  await expect(d).toHaveCount(0);
  await idle(page);
  const sel = (n: string) => page.locator("main").getByLabel(`${n} 반`, { exact: true });
  await expect(sel("가상걷기갑")).toBeVisible();
  // 반 넣기 · 옮기기
  await pick(sel("가상걷기갑"), { label: CLS[0] });
  await pick(sel("가상걷기을"), { label: CLS[0] });
  await expect(page.locator("main")).not.toContainText("저장 중");
  await page.waitForTimeout(1500);
  // 반이 있는 학생을 다른 반으로: 날짜 · 까닭을 묻는 [반 옮기기 · 휴회] 창을 거친다(첫 반 넣기는 바로 저장)
  await pick(sel("가상걷기갑"), { label: CLS[1] });
  const mv = page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
  await clickReason(mv);
  await expect(mv).toHaveCount(0);
  await idle(page);
  // 그만둠 → 다시 수강(을)
  await press(page.locator("main").getByRole("button", { name: "가상걷기을 그만둠" }));
  await press(page.getByRole("dialog").getByRole("button", { name: "그만둠", exact: true }));
  // 그만둔 학생은 기본으로 숨는다 → '그만둔 학생도 보기'
  await expect(page.locator("main").getByRole("button", { name: "가상걷기을 그만둠" })).toHaveCount(0);
  await page.reload(); await idle(page);
  S.kpiOff = (await page.locator("main .kpis").innerText()).replace(/\s+/g, " ");
  // 손 계산: 갑 2반 · 을 그만둠 → 1반 0명 · 2반 1명 · 미배정 0명
  expect(S.kpiOff).toMatch(new RegExp(`${CLS[0]} 0명.*${CLS[1]} 1명.*미배정 0명`));
  clicks++; await page.getByRole("checkbox", { name: "그만둔 학생도 보기" }).check();
  S.kpiOn = (await page.locator("main .kpis").innerText()).replace(/\s+/g, " ");
  console.log("KPIOFF", S.kpiOff, "| KPION", S.kpiOn);
  await expect(page.locator("main").getByRole("button", { name: "가상걷기을 다시 수강" })).toBeVisible();
  writeFileSync(`${OUT}/A09_반편성_뒤.yml`, await page.locator("main").ariaSnapshot());
  await expect(sel("가상걷기갑")).toHaveValue(/.+/);
  S.gapCls = await sel("가상걷기갑").locator("option:checked").innerText();
  S.eulCls = await sel("가상걷기을").locator("option:checked").innerText();
  console.log("CLS", S.gapCls, S.eulCls);
  expect(S.gapCls.trim()).toBe(CLS[1]);
  await shot(page, "A09_반편성_옮김_그만둠");
  const kpi = (await page.locator("main .kpis").innerText()).replace(/\s+/g, " ");
  console.log("KPI", kpi);
  S.kpi = kpi;
  // 학생 한 명 › [실전특강] 탭
  await page.goto(S.gapUrl); await idle(page);
  await press(page.getByRole("tab", { name: "실전특강" }));
  await idle(page);
  const card = page.getByTestId("stu-course");
  await expect(card).toHaveCount(1);
  S.gapTab = (await card.innerText()).replace(/\s+/g, " ");
  console.log("GAPTAB", S.gapTab);
  expect(S.gapTab).toContain(COURSE);
  expect(S.gapTab).toContain(CLS[1]);
  await shot(page, "A10_갑_실전특강탭");
  await press(head(page).getByRole("button", { name: "바뀐 내역" }));
  const dr = page.getByRole("dialog", { name: /바뀐 내역/ });
  await expect(dr).not.toContainText("불러오는 중", { timeout: 30_000 });
  S.hist2 = (await dr.innerText()).replace(/\s+/g, " ");
  console.log("HIST2", S.hist2.slice(0, 800));
  writeFileSync(`${OUT}/A11_바뀐내역_실전특강.yml`, await dr.ariaSnapshot());
  expect(S.hist2).toContain(CLS[0]);
  expect(S.hist2).toContain(CLS[1]);
  await shot(page, "A11_바뀐내역_반옮김");
  await page.keyboard.press("Escape");
  // 을: 그만둠 → 다시 수강 → 탭에 수강 중
  await page.goto(`/#/weiz/class/${S.term}/roster`); await idle(page);
  clicks++; await page.getByRole("checkbox", { name: "그만둔 학생도 보기" }).check();
  await press(page.locator("main").getByRole("button", { name: "가상걷기을 다시 수강" }));
  await press(page.getByRole("dialog").getByRole("button", { name: "다시 수강", exact: true }));
  await expect(page.locator("main").getByRole("button", { name: "가상걷기을 그만둠" })).toBeVisible();
  await page.reload(); await idle(page);
  await expect(page.locator("main").getByRole("button", { name: "가상걷기을 그만둠" })).toBeVisible();
  done("A4. 학생·반편성: 넣기 · 반 · 옮기기 · 그만둠 · 다시 수강", "새로 고침 뒤 그대로", `${S.kpi}`);
});

test("A 5. [보관] → 목록에서 빠짐 · '보관한 학생도 보기' → [보관 해제] · 홈 '기록 학생' = 목록 수", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  await page.goto("/#/weiz/home"); await idle(page);
  S.home0 = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const m0 = /기록 학생\s*(\d+)\s*명/.exec(S.home0);
  console.log("HOME0", m0?.[0], S.home0.slice(0, 200));
  await page.goto(S.gapUrl); await idle(page);
  await press(head(page).getByRole("button", { name: "명단에서 빼기", exact: true }));
  const d = page.getByRole("dialog", { name: "명단에서 빼기" });
  S.archTxt = (await d.innerText()).replace(/\s+/g, " ");
  console.log("ARCH", S.archTxt);
  expect(S.archTxt).toContain("실전특강 반 1곳");
  await shot(page, "A12_보관_확인창");
  await press(d.getByRole("button", { name: "명단에서 빼기", exact: true }));
  await expect(d).toHaveCount(0);
  await expect(head(page)).toContainText("명단에서 뺌");
  await toList(page);
  await expect.poll(() => names(page)).toEqual(["가상걷기병", "가상걷기을"]);
  clicks++; await page.getByRole("checkbox", { name: "명단에서 뺀 학생도 보기" }).check();
  await idle(page);
  await expect.poll(() => names(page)).toEqual(["가상걷기갑", "가상걷기병", "가상걷기을"]);
  await expect(archivedChip(page, "가상걷기갑")).toContainText("명단에서 뺌");
  await shot(page, "A13_보관한학생도보기");
  await page.goto("/#/weiz/home"); await idle(page);
  const m1 = /기록 학생\s*(\d+)\s*명/.exec((await page.locator("main").innerText()).replace(/\s+/g, " "));
  console.log("HOME1", m1?.[0]);
  if (m0 && m1) expect(Number(m1[1]), "보관하면 기록 학생이 한 명 줄어든다").toBe(Number(m0[1]) - 1);
  await page.goto(S.gapUrl); await idle(page);
  await press(head(page).getByRole("button", { name: "명단에 다시 넣기" }));
  await expect(head(page)).not.toContainText("명단에서 뺌");
  await toList(page);
  await expect.poll(() => names(page)).toEqual(["가상걷기갑", "가상걷기병", "가상걷기을"]);
  // 홈 기록 학생 = 학생 목록(전체 센터 · 모든 연도 · 모든 구분 · 보관 빼고) 수: 서버로 센다
  const st = await call(page.request, "studentList", {});
  const n = Array.isArray(st.rows) ? st.rows.filter((r: J) => r.status !== "archived").length : -1;
  await page.goto("/#/weiz/home"); await idle(page);
  const m2 = /기록 학생\s*(\d+)\s*명/.exec((await page.locator("main").innerText()).replace(/\s+/g, " "));
  console.log("HOME2", m2?.[0], "list", n, Object.keys(st));
  expect(Number(m2?.[1]), "홈 기록 학생 = 학생 목록(보관 빼고) 수").toBe(n);
  await shot(page, "A14_홈_기록학생");
  done("A5. 보관 → 빠짐 → 보관 해제 · 홈 기록 학생", "새로 고침 뒤 그대로", `홈 ${m0?.[1]}→${m1?.[1]}→${m2?.[1]} · 목록 ${n}`);
});

test("B 1. 작업공간 B: 등록(센터 하나) → 찾기 → [정보 고치기] → 보관 · 해제", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  await page.goto("/#/yonsei/students"); await idle(page);
  await press(page.locator("main").getByRole("button", { name: "+ 학생 등록" }));
  const d = page.getByRole("dialog", { name: "학생 등록" });
  writeFileSync(`${OUT}/B01_등록창.yml`, await d.ariaSnapshot());
  await type(d.getByLabel("1번째 줄 이름"), "가상걸음정");
  await type(d.getByLabel("1번째 줄 학교"), "가상걸음중학교");
  await pick(d.getByLabel("1번째 줄 학년"), { label: "중1" });
  await shot(page, "B01_등록_센터하나");
  await press(d.getByRole("button", { name: "등록", exact: true }));
  await expect(d).toHaveCount(0);
  await page.goto("/#/yonsei/students?y=none&k=none"); await idle(page);
  await type(search(page), "가상걸음정");
  await expect(list(page)).toHaveCount(1);
  const c0 = await cells(rowOf(page, "가상걸음정"));
  console.log("BROW0", JSON.stringify(c0));
  await expect.poll(async () => (await cells(rowOf(page, "가상걸음정")))[2], { message: "B 목록은 센터 칸 없음(센터 하나) — 이름 · 학교 · 중1 입학 · 마지막 수정" }).toBe(String(GY)); // 중1 → 학년 해
  await press(rowOf(page, "가상걸음정").getByRole("link", { name: "가상걸음정" }));
  await idle(page);
  const bUrl = page.url().replace(/^[^#]*/, "");
  await press(head(page).getByRole("button", { name: "정보 고치기" }));
  const e = page.getByRole("dialog", { name: "학생 정보 고치기" });
  writeFileSync(`${OUT}/B02_고치기창.yml`, await e.ariaSnapshot());
  await type(e.getByLabel("학교", { exact: true }), "가상새걸음중학교");
  await type(e.getByLabel("메모", { exact: true }), "가상 메모 한 줄");
  await press(e.getByRole("button", { name: "저장", exact: true }));
  await expect(e).toHaveCount(0);
  await page.reload(); await idle(page);
  const k = await kv(page);
  console.log("BKV", JSON.stringify(k));
  expect(k["학교"]).toBe("가상새걸음중");
  expect(k["메모"]).toBe("가상 메모 한 줄");
  await shot(page, "B02_고친뒤_새로고침");
  await press(head(page).getByRole("button", { name: "명단에서 빼기", exact: true }));
  await press(page.getByRole("dialog", { name: "명단에서 빼기" }).getByRole("button", { name: "명단에서 빼기", exact: true }));
  await expect(head(page)).toContainText("명단에서 뺌");
  await page.goto("/#/yonsei/students?y=none&k=none"); await idle(page);
  await type(search(page), "가상걸음정");
  await expect(rowOf(page, "가상걸음정")).toHaveCount(0); // 빈 목록은 '학생이 없습니다.' 한 줄
  await page.goto(bUrl); await idle(page);
  await press(head(page).getByRole("button", { name: "명단에 다시 넣기" }));
  await expect(head(page)).not.toContainText("명단에서 뺌");
  done("B1. 등록 · 찾기 · 고치기 · 보관", "새로 고침 뒤 그대로", JSON.stringify(k).slice(0, 120));
});
