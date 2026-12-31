// 관리 화면 다시 만들기(PR 5-C) 시험 — 가짜 자료만(시험 DB). 실제 학생·실제 계정 없음.
//   계정·권한: 주 단추 자리 · 표 위 안내 없음(사용 안내에 현행 메뉴 이름) · 마지막 승인 원장 보호(SV6) · 원장 아닌 계정 차단
//   센터·학교·강사: 넓은 화면 3열 / 390px 1열 · 이관 시절 문구 없음 · 동시 수정 [다시 불러오기](SV2) · 내신 거절(409)은 일반 안내 · 칸별 거절(SV5·이름 겹침)
//   변경 기록: 한국어 검색은 서버 한 번(terms) · 100건씩 [이전 기록 더 보기](before_id·with_actions:false) · 작업공간·기간 조건 · 계정 이메일·내용 글자는 .note 밖
// 캡처: SHOTS_DIR 이 있으면 그 폴더에 1440px·390px 로 남긴다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";
import { BY_MENU } from "../../web/src/shell/guide/content";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const OWN = `${shots ?? `${import.meta.dirname}/../../test-results/shots`}/admin${process.env.BEFORE ? "/고치기전" : ""}`;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
async function shot2(page: Page, name: string) {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 }); await shot(page, `${name}_1440`);
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, `${name}_390`);
  if (vp) await page.setViewportSize(vp);
}
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>;
const S: J = {};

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
const card = (page: Page, h: string) => page.locator(".card").filter({ has: page.getByRole("heading", { name: h, exact: true }) });
/** 본문이 옆으로 밀리지 않는다 */
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("준비: 원장 토큰 · 가상 계정(선생님·선생님 연결용·두 번째 원장)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "userSave", { email: "adm-t@test.kr", name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
  await call(request, "userSave", { email: "adm-link@test.kr", name: "가상연결", status: "approved", memberships: [] });
  await call(request, "userSave", { email: "adm-own2@test.kr", name: "가상원장둘", status: "approved", is_owner: true, memberships: [] });
});

test("계정·권한: 이름 칸에는 이름만 · 원장 줄의 권한 칸은 '원장'(설명 = 모든 권한)", async ({ page }) => {
  test.setTimeout(120_000);
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  const own = page.locator(".content table.t tbody tr").filter({ hasText: "adm-own2@test.kr" }), tea = page.locator(".content table.t tbody tr").filter({ hasText: "adm-t@test.kr" });
  await expect(own).toHaveCount(1);
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(500);
    mkdirSync(OWN, { recursive: true });
    await page.screenshot({ path: `${OWN}/계정권한_${w}.png` });
    if (process.env.BEFORE) continue;
    const heads = (await page.locator(".content table.t thead th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]+$/u, "").trim());
    const at = (k: RegExp) => heads.flatMap((h, i) => (k.test(h) ? [i] : []));
    await expect(own.locator("td").nth(at(/^이름$/)[0]), "이름만").toHaveText("가상원장둘");
    const perm = at(/ 권한$/);
    expect(perm.length).toBeGreaterThan(0);
    for (const i of perm) {
      await expect(own.locator("td").nth(i)).toHaveText("원장");
      await expect(own.locator("td").nth(i).getByTitle("원장 계정은 모든 권한이 있습니다")).toBeVisible();
      await expect(tea.locator("td").nth(i), "원장이 아닌 줄은 그대로").not.toContainText("원장");
    }
    expect(await page.locator(".content .tbox").first().evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("계정·권한: 주 단추는 머리 주 단추 자리 하나 · 표 위 안내 글 없음(사용 안내 a-users 로, 현행 메뉴 이름)", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await expect(page.getByRole("row", { name: /adm-t@test.kr/ })).toBeVisible();
  const pri = page.locator(".head .btn.pri");
  await expect(pri).toHaveCount(1);
  await expect(pri).toHaveText("+ 계정 추가");
  await expect(page.locator("main .btn.pri")).toHaveCount(1);
  // 표 위 두 문장 안내는 사용 안내 a-users 와 같은 말이라 뺐다(항목 117 흠 5). 영역 예시는 a-users 글에 현행 메뉴 이름으로
  await expect(page.locator(".content > p.note")).toHaveCount(0);
  const aUsers = BY_MENU.admin.tasks.find((t) => t.id === "a-users")!.steps.map((s) => s.text).join(" ");
  expect(aUsers).toContain("모의고사·내신·실전특강");
  expect(aUsers).not.toContain("성적·수업");
  await shot2(page, "c01_계정권한");
});

test("계정·권한 SV6: 내 계정은 원장 해제·삭제 전에 안내, 거절돼도 창이 남는다", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /owner@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  const g = d.getByTestId("owner-guard");
  await expect(g).toContainText("내 계정입니다");
  await expect(g).toHaveAttribute("data-risky", "false");
  await d.getByLabel("원장 권한").uncheck();
  await expect(g).toHaveAttribute("data-risky", "true");
  await expect(g).toContainText("이대로 저장하면 거절됩니다");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d.getByTestId("form-error")).toContainText("자기 자신의 원장 권한");
  await expect(d).toBeVisible(); // 창을 닫지 않음
  // 거절 까닭은 원장 보호 안내 카드 하나에 합쳐 보인다(빨간 카드 두 개를 쌓지 않음, 검수 낮음 2)
  await expect(d.locator("[role=alert]")).toHaveCount(1);
  await expect(g.getByTestId("form-error")).toHaveCount(1);
  // 390px: 권한 줄(단계 고르기)이 창 오른쪽 밖으로 잘리지 않는다(검수 참고 1). 내 계정은 원장이라 권한 줄이 없어 원장 칸을 끈 지금 본다
  await page.setViewportSize({ width: 390, height: 844 });
  const cut = await d.evaluate((dl) => {
    const box = dl.getBoundingClientRect();
    return [...dl.querySelectorAll(".perm-row .seg, .perm-row .cens")].filter((e) => e.getBoundingClientRect().width > 0)
      .map((e) => Math.round(e.getBoundingClientRect().right - box.right)).filter((x) => x > 0);
  });
  expect(await d.locator(".perm-row .seg").count()).toBeGreaterThan(0);
  expect(cut).toEqual([]);
  await page.setViewportSize({ width: 1360, height: 860 });
  await shot2(page, "c02_원장보호_거절");
  // 삭제: 확인 창 없이 창 안에서 까닭
  await d.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("dialog", { name: "계정 삭제" })).toHaveCount(0);
  await expect(d.getByTestId("form-error")).toContainText("삭제할 수 없습니다");
  await expect(d.locator("[role=alert]")).toHaveCount(1);
  expect((await g.innerText()).split("내 계정입니다").length - 1).toBe(1); // 같은 문장이 두 번 나오지 않음
  await d.getByRole("button", { name: "취소" }).click();
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); // 고친 채 [취소] → 공용 창이 묻는다(화면_기준 4-6)
  // 원장 권한은 그대로
  expect((await call(page.request, "userList")).users.find((u: J) => u.email === "owner@test.kr").is_owner).toBe(true);
});

test("계정·권한 SV6: 거절 글을 보자마자(0.3초 안) [삭제]를 눌러도 붉은 안내는 하나 — 이미 보인 앞 까닭을 실패 띠가 또 알리지 않음", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /owner@test.kr/ }).getByRole("button", { name: /고치기$/ }).click();
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  await d.getByLabel("원장 권한").uncheck();
  // 거절 글이 그려지는 대로 곧바로 누른다(사람 손 · 빠른 시험에서 나던 틈을 늘 똑같이)
  await d.evaluate((el) => {
    const o = new MutationObserver(() => {
      if (!el.querySelector("[data-testid=form-error]")) return;
      o.disconnect();
      setTimeout(() => [...el.querySelectorAll<HTMLButtonElement>(".df button")].find((b) => b.textContent === "삭제")!.click(), 50);
    });
    o.observe(el, { childList: true, subtree: true });
  });
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d.getByTestId("form-error")).toContainText("삭제할 수 없습니다");
  await page.waitForTimeout(600); // 실패 띠는 0.3초 뒤에 뜬다
  await expect(d.locator("[role=alert]")).toHaveCount(1);
  await expect(page.locator(".net-band")).toHaveCount(0);
});

test("계정·권한 SV6: 승인된 원장이 그 계정 하나뿐이면 미리 안내(다른 원장이 있으면 안내 없음)", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /adm-own2@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  let d = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(d.getByRole("button", { name: "저장" })).toBeVisible();
  await expect(d.getByTestId("owner-guard")).toHaveCount(0); // 내 계정(원장)도 승인돼 있으므로 마지막 원장 아님
  await d.getByRole("button", { name: "취소" }).click();
  // 목록에서 내 계정이 원장이 아닌 것처럼 받으면(다른 창에서 바뀐 상황) 이 계정이 마지막 승인 원장 → 안내
  await page.route((u) => u.href === API, async (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}");
    if (b.action !== "userList") return r.fallback();
    const res = await r.fetch(); const j = await res.json();
    for (const u of j.users) if (u.email === "owner@test.kr") u.is_owner = false;
    await r.fulfill({ response: res, json: j });
  });
  await page.reload();
  await page.getByRole("row", { name: /adm-own2@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  d = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(d.getByTestId("owner-guard")).toContainText("승인된 원장이 이 계정 하나뿐입니다");
  await d.getByLabel("상태").selectOption("blocked");
  await expect(d.getByTestId("owner-guard")).toHaveAttribute("data-risky", "true");
  await shot2(page, "c03_마지막원장_안내");
  await d.getByRole("button", { name: "취소" }).click();
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); // 고친 채 [취소] → 공용 창이 묻는다(화면_기준 4-6)
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("관리는 원장만: 선생님 계정은 주소로 들어와도 막힘", async ({ page }) => {
  await as(page, "adm-t@test.kr", "가상선생");
  for (const k of ["users", "org", "logs"]) {
    await page.goto(`/#/weiz/admin/${k}`);
    await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "perm");
    await expect(page.locator("table.t")).toHaveCount(0);
  }
});

test("센터·학교·선생님: 넓은 화면 3열 · 390px 1열 · 이관 시절 문구 없음", async ({ page }) => {
  await as(page, "owner@test.kr", "원장");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/weiz/admin/org");
  const grid = page.locator(".content.org-grid");
  await expect(grid).toBeVisible();
  expect(await grid.getAttribute("style")).toBeNull(); // 인라인 격자 없음(admin.css)
  const boxes = async () => Promise.all(["센터", "학교", "선생님"].map(async (h) => (await card(page, h).boundingBox())!));
  // 크기를 바꾼(또는 막 연) 바로 뒤 다시 그려지기 전에 재면 흔들린다(항목 117 흔들림 표) — 그 모양이 될 때까지 다시 잰다(고정 시간 기다림 없음)
  const shape = async () => { const b = await boxes(); return { rows: new Set(b.map((x) => Math.round(x.y))).size, cols: new Set(b.map((x) => Math.round(x.x))).size, down: b[1].y > b[0].y && b[2].y > b[1].y }; };
  await expect.poll(shape).toMatchObject({ rows: 1, cols: 3 }); // 한 줄에 셋
  await expect(page.locator("main")).not.toContainText("옮겨 올 때");
  await expect(card(page, "학교")).toContainText("등록된 학교가 없습니다");
  await expect(card(page, "선생님")).toContainText("등록된 선생님이 없습니다");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(shape).toEqual({ rows: 3, cols: 1, down: true }); // 한 열 · 센터 → 학교 → 선생님 차례로 아래로
  await noOverflow(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await shot2(page, "c04_명부_빈");
  // 작업공간 B: 실전특강 말이 나오지 않음
  await page.goto("/#/yonsei/admin/org");
  await expect(page.locator(".content.org-grid")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("실전특강");
});

test("센터·학교·선생님 SV5: 선생님 이메일 겹침·이름 겹침은 그 칸 아래에 · 그 칸에 커서", async ({ page, request }) => {
  await call(request, "staffSave", { name: "가상강사갑", email: "adm-link@test.kr", subjects: ["수학"] });
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/org");
  await card(page, "선생님").getByRole("button", { name: "+ 선생님 추가" }).click();
  const d = page.getByRole("dialog", { name: "선생님 추가" });
  await d.getByLabel("이름 (40자까지)").fill("가상강사을");
  await d.getByLabel("이메일(구글 계정 · 선택)").fill("adm-link@test.kr");
  await expect(d.getByTestId("no-cell-note")).toContainText("이 학기 시간표에 맡은 칸이 하나도 없으면 맡은 반 제한 없이 모든 반을 고칠 수 있습니다.");
  await d.getByRole("button", { name: "저장" }).click();
  const err = d.getByTestId("form-error");
  await expect(err).toHaveText("이미 가상강사갑 선생님에 연결된 계정입니다.");
  await expect(err).toHaveAttribute("data-field", "email");
  await expect(d.locator("[data-f=email]")).toBeFocused();
  await expect(d.locator("[data-f=email]")).toHaveAttribute("aria-invalid", "true");
  await shot2(page, "c05_강사이메일_겹침");
  await d.getByRole("button", { name: "취소" }).click();
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); // 고친 채 [취소] → 공용 창이 묻는다(화면_기준 4-6)
  // 센터 이름 겹침 → 이름 칸
  const first = (await call(request, "orgList")).centers[0].name;
  await card(page, "센터").getByRole("button", { name: "+ 추가" }).click();
  const c = page.getByRole("dialog", { name: "센터 추가" });
  await c.getByLabel("이름 (40자까지)").fill(first);
  await c.getByRole("button", { name: "저장" }).click();
  await expect(c.getByTestId("form-error")).toHaveAttribute("data-field", "name");
  await expect(c.locator("[data-f=name]")).toBeFocused();
  // 다른 센터의 옛 이름(시험 가명 '달빛')과 겹침(서버 centers_alias_clash) → 이름 칸 아래(검수 낮음 1)
  await c.getByLabel("이름 (40자까지)").fill("달빛");
  await c.getByRole("button", { name: "저장" }).click();
  const ae = c.getByTestId("form-error");
  await expect(ae).toContainText("은 다른 센터");
  await expect(ae).toHaveAttribute("data-field", "name");
  await expect(c.locator("[data-f=name]")).toBeFocused();
  await c.getByRole("button", { name: "취소" }).click();
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); // 고친 채 [취소] → 공용 창이 묻는다(화면_기준 4-6)
});

test("센터·학교·선생님 SV2: 창을 연 뒤 다른 창이 바꾸면 [다시 불러오기] → 지금 값으로 다시 열림", async ({ page, request }) => {
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/org");
  await card(page, "선생님").getByRole("button", { name: "가상강사갑 고치기" }).click(); // 명부 표 [고치기](항목 117 짜임 글 27)
  const d = page.getByRole("dialog", { name: "선생님 고치기" });
  await expect(d.getByLabel("이름 (40자까지)")).toHaveValue("가상강사갑");
  // 다른 창이 먼저 연락처를 바꿈(그 창이 받은 지문으로)
  const st = (await call(request, "orgList")).staff.find((s: J) => s.name === "가상강사갑");
  await call(request, "staffSave", { ...st, phone: "010-0000-1111", stamp: st.stamp });
  await d.getByLabel("비고 (500자까지)").fill("가상 메모");
  await d.getByRole("button", { name: "저장" }).click();
  const box = d.getByTestId("org-changed");
  await expect(box).toContainText("다른 창(또는 다른 분)이 이 선생님을 먼저 바꿨습니다");
  await expect(d.getByTestId("form-error")).toHaveCount(0);
  await shot2(page, "c06_명부_동시수정");
  // 저장되지 않음
  expect((await call(request, "orgList")).staff.find((s: J) => s.name === "가상강사갑").memo).toBe("");
  await box.getByRole("button", { name: "다시 불러오기" }).click();
  const d2 = page.getByRole("dialog", { name: "선생님 고치기" });
  await expect(d2.getByLabel("연락처 (30자까지)")).toHaveValue("010-0000-1111");
  await expect(d2.getByTestId("org-changed")).toHaveCount(0);
  await d2.getByLabel("비고 (500자까지)").fill("가상 메모");
  await d2.getByRole("button", { name: "저장" }).click();
  await expect(d2).toBeHidden();
  expect((await call(request, "orgList")).staff.find((s: J) => s.name === "가상강사갑").memo).toBe("가상 메모");
});

test("센터·학교·선생님: 내신 성적이 있어 거절된 409 는 [다시 불러오기]가 아니라 일반 안내", async ({ page, request }) => {
  await call(request, "schoolSave", { name: "가상고등학교", level: "고" });
  await as(page, "owner@test.kr", "원장");
  // 서버의 내신 줄 거절(409 conflict)을 그대로 흉내(내신 성적을 시험 DB 에 넣지 않고)
  await page.route((u) => u.href === API, async (r) => {
    if (JSON.parse(r.request().postData() ?? "{}").action !== "schoolSave") return r.fallback();
    await r.fulfill({ status: 409, json: { ok: false, error: "이 학교에 내신 성적 3줄이 있어 센터·학교급을 바꿀 수 없습니다. 이름·순서·사용 여부만 바꿀 수 있습니다.", code: "conflict" } });
  });
  await page.goto("/#/weiz/admin/org");
  await card(page, "학교").getByRole("button", { name: "가상고등학교 고치기" }).click();
  const d = page.getByRole("dialog", { name: "학교 고치기" });
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d.getByTestId("form-error")).toContainText("내신 성적 3줄");
  await expect(d.getByTestId("org-changed")).toHaveCount(0);
  await expect(d).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("바뀐 내역: 100건씩 · [이전 기록 더 보기] · 계정 이메일·내용은 .note 밖", async ({ page }) => {
  // 가상 기록 230줄(시험 DB에만): 1분 간격, 오래된 것부터
  sql(`insert into core.audit_log(at, email, workspace_id, area, action, detail)
    select now() - interval '1 day' - (g || ' minutes')::interval, 'adm-t@test.kr', 'weiz', 'students', '가상 기록', jsonb_build_object('name', '가상' || g)
    from generate_series(1, 230) g`);
  await as(page, "owner@test.kr", "원장");
  const sent: J[] = [];
  page.on("request", (r) => { if (r.url() === API) { const b = JSON.parse(r.postData() ?? "{}"); if (b.action === "logList") sent.push(b); } });
  await page.goto("/#/weiz/admin/logs?k=" + encodeURIComponent("가상 기록"));
  const t = page.locator(".card table.t");
  const more = page.getByTestId("log-more");
  await expect(page.getByTestId("log-count")).toHaveText("100건 보는 중");
  await expect(t.locator("tbody tr")).toHaveCount(100);
  // 누가 = 계정 이름만(이메일은 마우스를 올리면) · .note 없음
  await expect(t.locator(".log-who").first()).toHaveText("가상선생");
  await expect(t.locator(".log-who").first()).toHaveAttribute("title", "adm-t@test.kr");
  await expect(t.locator(".note")).toHaveCount(0);
  await expect(t.locator(".log-detail").first()).toContainText("이름: 가상1");
  await shot2(page, "c07_변경기록");
  for (const w of [1440, 390]) { // 본문 안에서 굴러가므로 [이전 기록 더 보기]까지 내려서 한 장 더
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await more.scrollIntoViewIfNeeded();
    await shot(page, `c07b_더보기단추_${w}`);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await more.click();
  await expect(t.locator("tbody tr")).toHaveCount(200);
  await more.click();
  await expect(t.locator("tbody tr")).toHaveCount(230);
  await expect(more).toHaveCount(0);
  await expect(page.getByTestId("log-count")).toHaveText("230건");
  // 서버 요청: 첫 장은 100건 + 종류 목록, 다음 장은 앞 장 마지막 줄 앞부터(종류 목록 없이)
  expect(sent[0]).toMatchObject({ limit: 100, filter_action: "가상 기록" });
  expect(sent[1]).toMatchObject({ limit: 100, with_actions: false });
  expect(typeof sent[1].before_id).toBe("number");
  const names = await t.locator(".log-detail").allTextContents();
  expect(new Set(names).size).toBe(230); // 겹치거나 빠진 줄 없음
  await shot2(page, "c08_변경기록_더보기끝");
});

test("바뀐 내역: 한국어 검색은 서버 한 번(terms) · 작업공간·기간 조건이 주소에 남는다", async ({ page }) => {
  sql(`insert into core.audit_log(at, email, workspace_id, area, action, detail) values
    ('2026-03-02 10:00+09','owner@test.kr','weiz','analysis','문항 분석 저장','{"key": "가상고Q 1학기 중간", "n": 25}'),
    ('2026-03-05 10:00+09','owner@test.kr','yonsei','naesin','가상 기간','{"memo": "가상B공간"}'),
    ('2026-04-20 10:00+09','owner@test.kr','weiz','naesin','가상 기간','{"memo": "가상A공간4월"}'),
    ('2026-03-10 10:00+09','owner@test.kr','weiz','naesin','가상 기간','{"memo": "가상A공간3월"}')`);
  await as(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/logs");
  const t = page.locator(".card table.t");
  await expect(t).toBeVisible();
  const sent: J[] = [];
  page.on("request", (r) => { if (r.url() === API) { const b = JSON.parse(r.postData() ?? "{}"); if (b.action === "logList") sent.push(b); } });
  const i = page.getByLabel("검색", { exact: true });
  await i.fill("문항 수"); await i.press("Enter");
  await expect(t).toContainText("가상고Q");
  await expect(t).toContainText("문항 수: 25");
  expect(sent).toHaveLength(1); // 예전: 검색어마다 따로(최대 12번)
  expect(sent[0].q).toBe("문항 수");
  expect(sent[0].terms).toContain(`"n":`);
  // 종류 + 작업공간 + 기간
  await i.fill(""); await i.press("Enter");
  await page.getByLabel("종류", { exact: true }).selectOption("가상 기간");
  await expect(t.locator("tbody tr")).toHaveCount(3);
  // 작업공간은 '무엇을'과 다른 칸 · 하나를 고르면 그 칸이 없어짐
  const wsHead = t.locator("thead th", { hasText: "작업공간" });
  await expect(wsHead).toHaveCount(1);
  await expect(t.locator("tbody tr .log-ws")).toHaveCount(3);
  await expect(t.locator("tbody td", { has: page.locator("b", { hasText: "가상 기간" }) }).first()).toHaveText("가상 기간");
  for (const w of [1707, 1280] as const) await prPhoto(page, 922, `change-log-${w}`, w);
  await page.getByLabel("작업공간", { exact: true }).selectOption("weiz");
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await expect(wsHead).toHaveCount(0);
  await expect(t).not.toContainText("가상B공간");
  await page.getByLabel("시작 날짜").fill("2026-03-01");
  await page.getByLabel("시작 날짜").dispatchEvent("change");
  await page.getByLabel("끝 날짜").fill("2026-03-31");
  await page.getByLabel("끝 날짜").dispatchEvent("change");
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(t).toContainText("가상A공간3월");
  await expect(page).toHaveURL(/w=weiz/);
  await expect(page).toHaveURL(/from=2026-03-01/);
  await expect(page).toHaveURL(/to=2026-03-31/);
  const last = sent.at(-1)!;
  expect(last).toMatchObject({ workspace_id: "weiz", from_date: "2026-03-01", to_date: "2026-03-31", filter_action: "가상 기간" });
  await page.reload();
  await expect(page.getByLabel("끝 날짜")).toHaveValue("2026-03-31");
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator(".cond-v")).toContainText("2026-03-01 ~ 2026-03-31");
  await shot2(page, "c09_변경기록_조건");
});
