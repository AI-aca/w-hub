// 3차 모의고사 화면 시험: 조건 줄 공유(주소에 남고 화면을 옮겨도 이어짐, 계산은 늘 전체) · 모의고사 설정 칸 자동 저장과 거절 세 가지 ·
// 두 브라우저 동시 수정 충돌 창(점수 칸·설정 칸) · 성적표 이미지(JPG 2장)·일괄 이미지 (ZIP) · 권한 없는 주소·다른 센터 줄 ·
// [바뀐 내역] 옆 창(거르기·옛 주소·가져오기 되돌리기) · 넓은(1260~1440)·좁은(340~390) 화면 넘침 회귀 + 화면 캡처.
// 자료는 모두 가상(학생 가명, 시험 센터 가명). MOCK_SHOTS 가 있으면 7화면 × 3폭 + 옆 창·충돌 창·이미지 캡처를 그 폴더에 남긴다.
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Download, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { prPhoto } from "./pr_photo";

// deno-lint-ignore no-explicit-any
type J = any;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = process.env.MOCK_SHOTS ?? process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const snap = async (page: Page, name: string, full = false) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
// 시험 DB 의 가명 센터(tests/local/test_centers.sql). 공개 저장소라 실제 센터 이름을 쓰지 않는다.
const C1 = "달빛(지역)", C2 = "물빛(지역)";
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function raw(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  return (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await raw(rq, tk, action, body);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const isAction = (a: string) => (r: { method(): string; postDataJSON(): unknown }) => r.method() === "POST" && (r.postDataJSON() as J | null)?.action === a;
const NAMES = ["가람", "나래", "다솜", "라온", "마루", "바다", "사랑", "아라"].map((n) => `시험${n}`);
const nav = (page: Page) => page.getByRole("navigation", { name: "모의고사 화면" });
const SCREENS: [string, string][] = [["input", "성적 입력"], ["total", "종합성적"], ["rank", "순위별 정리"], ["report", "성적표"], ["trend", "성적 추이"], ["manage", "시험 목록"], ["settings", "모의고사 설정"]];
async function relogin(page: Page, who: string, name: string): Promise<void> {
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  await loginAs(page, who, name);
}
async function open(page: Page, who: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who, name);
  await page.goto(path);
}

test("준비: 영역 켜기·계정(관리·입력·열람)·학생 8명(두 센터)·시험 2개·점수·보존용 기록 1줄", async ({ request }) => {
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  sql(`insert into org.centers (workspace_id, name, kind) values ('weiz', '가상과거', 'past') on conflict (workspace_id, name) do nothing`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  for (const [e, role] of [["ui-ed@test.kr", "editor"], ["ui-vw@test.kr", "viewer"]] as const) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role }] });
  }
  S.ed = await token(request, "ui-ed@test.kr");
  S.ids = [];
  for (const [i, n] of NAMES.entries()) S.ids.push((await call(request, S.owner, "studentSave", { name: n, center_id: cid(i < 4 ? C1 : C2) })).id);
  for (const round of [1, 2]) {
    const id = (await call(request, S.owner, "mockCreate", { school_year: 2028, round, title: `가상 ${round}차 모의고사` })).id;
    S[`e${round}`] = id;
    let g = await call(request, S.owner, "mockGet", { id });
    const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
    g = await call(request, S.owner, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "",
      areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it([["1", "대수", 10], ["2", "기하", 10], ["3", "조합", 10]]), sci: it([["1", "물리", 10], ["2", "화학", 10]]) },
      cutoffs: [{ name: "가상 영재학교", math: 30, sci: 20, grp: null }] });
    g = await call(request, S.owner, "mockTakerAdd", { id, student_ids: S.ids });
    for (const [k, t] of g.takers.entries()) await call(request, S.owner, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: k % 2 ? "중1" : "중2" });
    // 센터 1 학생이 위(1등은 센터 1) — 센터 2만 골라도 기준 순위는 전체 기준이라 1부터 시작하지 않는다
    const cells = g.takers.flatMap((t: J) => { const k = S.ids.indexOf(t.student_id); return [...g.items.math, ...g.items.sci].map((x: J) => ({ attempt_id: t.id, item_id: x.id, value: Math.max(0, 10 - k), from: null })); });
    await call(request, S.owner, "mockPaste", { id, cells });
  }
  // 보존용 기록(과거 자료용 센터의 옛 응시자) 1줄 — 관리만 고친다
  sql(`insert into assess.attempts (assessment_id, center_id, taker_name) values (${S.e1}, (select id from org.centers where name = '가상과거'), '옛응시자')`);
});

test("조건 줄: 센터·학년이 주소에 남고 화면을 옮겨도·새로 고쳐도 이어짐, 순위·백분위는 늘 전체 기준", async ({ page }) => {
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/total`);
  await expect(page.locator("table.res tbody tr")).toHaveCount(8);
  await page.getByLabel("센터", { exact: true }).selectOption(C2);
  await expect.poll(() => decodeURIComponent(page.url())).toContain(`c=${C2}`);
  await expect(page.locator("table.res tbody tr")).toHaveCount(4);
  await nav(page).getByRole("link", { name: "순위별 정리", exact: true }).click();
  await expect(page.getByLabel("센터", { exact: true })).toHaveValue(C2);
  await expect(page.locator("table.res tbody tr")).toHaveCount(4);
  await expect(page.locator("table.res tbody tr").first().locator("td").first()).toHaveText("5"); // 센터 2 첫 학생 = 전체 5등(계산은 전 센터)
  await page.getByLabel("학년", { exact: true }).selectOption("중1");
  await expect(page).toHaveURL(/[?&]g=%EC%A4%911/);
  await page.reload();
  await expect(page.getByLabel("센터", { exact: true })).toHaveValue(C2);
  await expect(page.getByLabel("학년", { exact: true })).toHaveValue("중1");
  await expect(page.locator("table.res tbody tr")).toHaveCount(2);
  for (const [, label] of SCREENS.filter(([k]) => ["input", "report"].includes(k))) {
    await nav(page).getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByLabel("센터", { exact: true }), label).toHaveValue(C2);
  }
  // 성적표: 학생 목록은 조건(센터 2·중1) 안, 조건 줄 끝은 이름 찾기 하나(학생 고르기 칸 없음 — 줄을 누르면 보기 창)
  await expect(page.locator(".main select[aria-label='학생']")).toHaveCount(0);
  await expect(page.locator(".main select[aria-label='센터']")).toHaveCount(1);
  await expect(page.getByLabel("학생 이름 검색", { exact: true })).toHaveCount(1);
  await expect(page.locator(".mk-rp-list tbody tr")).toHaveCount(2);
  // 성적 추이: 시험 칸 없음, 시행 칩 없음
  await nav(page).getByRole("link", { name: "성적 추이", exact: true }).click();
  await expect(page.getByLabel("시험", { exact: true })).toHaveCount(0);
  await expect(page.locator(".head .chip", { hasText: "시행" })).toHaveCount(0);
  // 시험 목록: 조건 줄 없음
  await nav(page).getByRole("link", { name: "시험 목록", exact: true }).click();
  await expect(page.locator(".cond")).toHaveCount(0);
});

test("모의고사 설정: 칸마다 자동 저장 + 거절 세 가지(배점 줄여 넘침·학년도·차수 겹침·점수 있는 문항 삭제는 확인 창)", async ({ page, request }) => {
  test.setTimeout(90_000);
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e2}/settings`);
  const toasts = page.locator("#toasts");
  // ① 배점을 넣은 점수(10)보다 작게 → 넘는 점수를 보이고 물음. [취소]면 깎지 않음(맞추고 저장하는 길은 mock_cap)
  await page.getByLabel("수학 1번 배점").fill("5"); await page.getByLabel("수학 1번 배점").blur();
  const over = page.getByRole("dialog", { name: "배점보다 큰 점수" });
  await expect(over).toContainText("배점을 넘습니다");
  await over.getByRole("button", { name: "취소", exact: true }).click();
  await expect(over).toHaveCount(0);
  await expect(page.getByLabel("수학 1번 배점")).toHaveValue("10");
  expect((await call(request, S.owner, "mockGet", { id: S.e2 })).items.math[0].max).toBe(10);
  // ② 차수를 다른 시험(1차)과 같게 → 거절, 칸은 원래 값
  await page.getByLabel("차수", { exact: true }).fill("1"); await page.getByLabel("차수", { exact: true }).blur();
  await expect(toasts).toContainText("1차");
  await expect(page.getByLabel("차수", { exact: true })).toHaveValue("2");
  // 저장되는 칸: 메모(글 칸은 손잡이 없음)
  await page.getByLabel("메모", { exact: true }).fill("가상 메모"); await page.getByLabel("메모", { exact: true }).blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).exam.memo).toBe("가상 메모");
  expect(await page.getByLabel("메모", { exact: true }).evaluate((e) => getComputedStyle(e).resize)).toBe("none");
  // ③ 점수가 있는 문항 삭제 → 확인 창(점수 개수·바뀐 내역) → 삭제
  await page.getByRole("button", { name: "수학 3번 문항 삭제" }).click();
  const dlg = page.locator("dialog[open]");
  await expect(dlg).toContainText("삭제하면 이 문항의 점수 8개도 함께 삭제됩니다. 삭제한 점수는 [바뀐 내역]에 남습니다.");
  await snap(page, "c09_시험설정_점수있는문항_삭제확인");
  await dlg.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(toasts).toContainText("점수 8개를 삭제했습니다");
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.math.length).toBe(2);
  // + 문항·↑↓·커트라인 새 줄
  await page.locator(".card", { has: page.locator("h3", { hasText: "과학 문항" }) }).getByRole("button", { name: "+ 문항" }).click();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.sci.map((x: J) => x.no).join(",")).toBe("1,2,3");
  await page.getByRole("button", { name: "과학 3번 위로" }).click();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.sci.map((x: J) => x.no).join(",")).toBe("1,3,2");
  await page.locator(".card", { hasText: "학교별 합격 커트라인" }).getByRole("button", { name: "+ 커트라인" }).click();
  await page.getByLabel("새 커트라인 줄 이름").fill("가상 과학고"); await page.getByLabel("새 커트라인 줄 이름").blur();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).cutoffs.map((c: J) => c.name).join(",")).toBe("가상 영재학교,가상 과학고");
  await expect(page.getByRole("button", { name: "설정 저장" })).toHaveCount(0);
  // ④ 다른 분이 방금(5초 확인 전) 점수를 넣은 문항 삭제 → 확인 창·알림의 개수는 서버 기준(화면 자료로는 0개)
  await page.route((u) => u.href.endsWith("/api"), (route) => (isAction("mockRev")(route.request()) || isAction("mockChanged")(route.request()) ? route.abort("failed") : route.fallback()));
  const g2 = await call(request, S.owner, "mockGet", { id: S.e2 });
  const it3 = g2.items.sci.find((x: J) => x.no === "3");
  await call(request, S.owner, "mockPaste", { id: S.e2, cells: g2.takers.slice(0, 2).map((t: J) => ({ attempt_id: t.id, item_id: it3.id, value: 4, from: null })) });
  await page.getByRole("button", { name: "과학 3번 문항 삭제" }).click();
  await expect(dlg).toContainText("삭제하면 이 문항의 점수 2개도 함께 삭제됩니다.");
  await page.unrouteAll({ behavior: "ignoreErrors" }); // 확인 창까지는 5초 확인을 막아 둠(화면 자료는 옛 것)
  await dlg.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(toasts).toContainText("과학 3번 문항과 점수 2개를 삭제했습니다");
  // ⑤ 저장 안 한 커트라인 새 줄은 시험을 바꾸면 사라짐(다른 모의고사 설정에 따라가지 않음)
  await page.locator(".card", { hasText: "학교별 합격 커트라인" }).getByRole("button", { name: "+ 커트라인" }).click();
  await expect(page.locator("tr.mk-new")).toHaveCount(1);
  await page.goto(`/#/weiz/mock/${S.e1}/settings`);
  await expect(page.getByLabel("시험 이름", { exact: true })).toHaveValue("가상 1차 모의고사");
  await expect(page.locator("tr.mk-new")).toHaveCount(0);
});

/** 두 브라우저: a 는 5초 확인(mockRev)을 막아 옛 화면을 들고 있고, b 가 먼저 같은 칸을 바꾼다 */
async function twoPages(browser: Browser, path: string, aWho: [string, string], bWho: [string, string]): Promise<[Page, Page, () => Promise<void>]> {
  const ca = await browser.newContext({ viewport: { width: 1360, height: 860 }, locale: "ko-KR" }), cb = await browser.newContext({ viewport: { width: 1360, height: 860 }, locale: "ko-KR" });
  const a = await ca.newPage(), b = await cb.newPage();
  await a.route((u) => u.href.endsWith("/api"), (route) => (isAction("mockRev")(route.request()) ? route.abort("failed") : route.fallback()));
  await open(a, aWho[0], aWho[1], path);
  await open(b, bWho[0], bWho[1], path);
  return [a, b, async () => { await ca.close(); await cb.close(); }];
}

/** 고르는 창의 단추: 390 에서는 위아래로 놓여 모두 창 안(높이 44 이상), 1280 · 1707 은 세로로 놓는 규칙이 없을 때와 한 픽셀도 다르지 않음 */
async function pickFits(page: Page): Promise<void> {
  const was = page.viewportSize()!, dlg = page.locator("dialog[open]"), row = dlg.locator(".df");
  /** 다 뜬 창의 사진: 이어서 찍은 둘이 같을 때의 것(폭을 바꾼 바로 뒤의 그리는 도중을 견주지 않게) */
  const still = async () => { let a = await dlg.screenshot({ animations: "disabled", caret: "hide" }); await expect.poll(async () => { const b = await dlg.screenshot({ animations: "disabled", caret: "hide" }), same = b.equals(a); a = b; return same; }).toBe(true); return a; };
  for (const w of [390, 1280, 1707]) {
    await page.setViewportSize({ width: w, height: 844 });
    const box = await dlg.evaluate((d) => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, b: [...d.querySelectorAll(".df .btn")].map((x) => { const q = x.getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom }; }) }; });
    expect(box.b).toHaveLength(2);
    for (const q of box.b) { expect(q.l).toBeGreaterThanOrEqual(Math.max(0, box.l)); expect(q.r).toBeLessThanOrEqual(Math.min(w, box.r)); }
    await snap(page, `c10_고르는창_${w}`);
    if (w === 390) { expect(box.b[1].t).toBeGreaterThanOrEqual(box.b[0].b); for (const q of box.b) expect(q.b - q.t).toBeGreaterThanOrEqual(43.5); continue; } // 높이 44px(재는 값의 소수점 차이만큼 0.5px 여유)
    const now = await still();
    await row.evaluate((e) => e.classList.remove("df-pick"));
    const plain = await still();
    await row.evaluate((e) => e.classList.add("df-pick"));
    expect(now.equals(plain)).toBe(true);
  }
  await page.setViewportSize(was);
}
test("두 브라우저 동시 수정: 점수 칸·설정 칸 충돌 창 [내 값으로 바꾸기]·[그대로 두기]", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const [a, b, done] = await twoPages(browser, `/#/weiz/mock/${S.e1}/input`, ["ui-ed@test.kr", "입력선생"], ["owner@test.kr", "원장"]);
  const cell = (p: Page) => p.getByLabel(`${NAMES[0]} 수학 2번`);
  await expect(cell(a)).toHaveValue("10");
  await cell(b).fill("7"); await cell(b).blur();
  await expect(b.locator(".hsave .savest")).toHaveText("저장됨");
  await cell(a).fill("8"); await cell(a).blur();
  const dlg = a.locator("dialog[open]");
  await expect(dlg).toContainText("다른 분이 먼저 바꿨습니다");
  await expect(dlg).toContainText("다른 분이 넣은 값: 7");
  await snap(a, "c10_충돌창_점수칸");
  await pickFits(a);
  await dlg.getByRole("button", { name: "내 값(8)으로 바꾸기" }).click();
  const sv = async () => (await call(request, S.owner, "mockGet", { id: S.e1 })).takers.find((t: J) => t.student_id === S.ids[0]).m[1];
  await expect.poll(sv).toBe(8);
  // 다시: b 가 6 → a 가 5 → [그대로 두기] = 6
  await b.reload(); await cell(b).fill("6"); await cell(b).blur();
  await expect.poll(sv).toBe(6);
  await cell(a).fill("5"); await cell(a).blur();
  await a.locator("dialog[open]").getByRole("button", { name: "다른 분 값(6) 그대로 두기" }).click();
  await expect(cell(a)).toHaveValue("6");
  expect(await sv()).toBe(6);
  await done();
  // 설정 칸: 시험 이름
  const [c, d, done2] = await twoPages(browser, `/#/weiz/mock/${S.e1}/settings`, ["owner@test.kr", "원장"], ["owner@test.kr", "원장"]);
  await d.getByLabel("시험 이름", { exact: true }).fill("가상 이름 B"); await d.getByLabel("시험 이름", { exact: true }).blur();
  await expect(d.locator(".hsave .savest")).toHaveText("저장됨");
  await c.getByLabel("시험 이름", { exact: true }).fill("가상 이름 A"); await c.getByLabel("시험 이름", { exact: true }).blur();
  const dlg2 = c.locator("dialog[open]");
  await expect(dlg2).toContainText("가상 이름 B");
  await snap(c, "c11_충돌창_설정칸");
  await dlg2.getByRole("button", { name: "다른 분 값(가상 이름 B) 그대로 두기" }).click();
  await expect(c.getByLabel("시험 이름", { exact: true })).toHaveValue("가상 이름 B");
  expect((await call(request, S.owner, "mockGet", { id: S.e1 })).exam.title).toBe("가상 이름 B");
  await call(request, S.owner, "mockExamCell", { id: S.e1, field: "title", value: "가상 1차 모의고사", from: "가상 이름 B" });
  await done2();
});

const jpegSize = (b: Buffer) => { for (let p = 2; p < b.length;) { const m = b[p + 1], len = b.readUInt16BE(p + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; p += 2 + len; } return [0, 0]; };
test("성적표 이미지: 이 학생 JPG 2장(1389×1965, 한 장 296,960바이트 이하) · 일괄 이미지 (ZIP)(학생마다 2장, 이름 규칙)", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/report`);
  await page.locator(".mk-rp-list").getByRole("button", { name: `${NAMES[4]} 성적표 보기`, exact: true }).click();
  await expect(page.locator("dialog.pv .mrp")).toHaveCount(2);
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await page.locator("dialog.pv").getByRole("button", { name: "이미지로 저장" }).click();
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(2);
  await expect(page.locator("#toasts")).toContainText(`${NAMES[4]} 학생 성적표 이미지 2장을 내려받았습니다`);
  expect(got.map((d) => d.suggestedFilename())).toEqual([1, 2].map((n) => `가상 1차 모의고사 [1차] 결과표 [${C2}] ${NAMES[4]}_${n}쪽.jpg`));
  for (const d of got) {
    const b = readFileSync((await d.path())!);
    expect(b[0] === 0xff && b[1] === 0xd8, "JPEG").toBeTruthy();
    expect(b.length).toBeLessThanOrEqual(296960);
    expect(jpegSize(b)).toEqual([1389, 1965]);
    if (OUT) await d.saveAs(`${OUT}/c12_성적표이미지_${d.suggestedFilename().endsWith("1쪽.jpg") ? 1 : 2}쪽.jpg`);
  }
  page.removeAllListeners("download");
  await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByLabel("센터", { exact: true }).selectOption(C2);
  await page.getByRole("button", { name: "모두 이미지로 받기" }).click();
  await expect(page.locator("dialog[open]")).toContainText(`${C2} 학생 4명의 문자·카톡용 이미지(학생마다 JPG 2장: 1쪽·2쪽)`);
  const [zd] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator("dialog[open]").getByRole("button", { name: "만들기" }).click()]);
  expect(zd.suggestedFilename()).toBe(`2028학년도 1차 성적표이미지_${C2}_4명.zip`);
  const z = readFileSync((await zd.path())!);
  const names: string[] = [];
  for (let p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); p >= 0; p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), p + 4)) names.push(z.subarray(p + 46, p + 46 + z.readUInt16LE(p + 28)).toString("utf8"));
  expect(names.length).toBe(8);
  expect(names.filter((n) => n.endsWith("_1쪽.jpg")).length).toBe(4);
  await expect(page.locator("#toasts")).toContainText("4명 성적표 이미지를 내려받았습니다");
});

test("권한 없는 주소는 까닭과 갈 곳 · 보존용 기록 줄은 관리만(입력 계정은 칸이 잠기고 서버도 거절)", async ({ page, request }) => {
  await open(page, "ui-vw@test.kr", "열람선생", `/#/weiz/mock/${S.e1}/settings`);
  const card = page.getByTestId("denied");
  await expect(card).toHaveAttribute("data-kind", "perm");
  await expect(card).toContainText("입력 권한");
  await snap(page, "c13_권한없음_시험설정");
  await card.getByRole("link", { name: "‘종합성적’ 화면으로 가기" }).click(); // 열람의 메뉴 첫 화면
  await expect(page).toHaveURL(/\/total/);
  await page.goto(`/#/weiz/mock/${S.e1}/log`);
  await expect(page.getByTestId("denied")).toContainText("입력 권한");
  // 모의고사 영역은 센터 범위를 쓰지 않는다(core.workspace_areas.uses_centers = false) — 다른 센터 줄 대신 보존용 기록 줄로 잠김을 본다
  await relogin(page, "ui-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.e1}/input?p=1`);
  const keep = page.locator("table.mki tbody tr", { hasText: "보존용" });
  await expect(keep).toHaveCount(1);
  await expect(keep.locator("td.inp input").first()).toBeDisabled();
  await expect(keep.getByRole("button", { name: /응시자 삭제/ })).toHaveCount(0);
  await expect(page.getByLabel(`${NAMES[5]} 수학 1번`)).toBeEnabled();
  const g = await call(request, S.owner, "mockGet", { id: S.e1 });
  const t = g.takers.find((x: J) => x.keep);
  const r = await raw(request, S.ed, "mockCell", { id: S.e1, attempt_id: t.id, item_id: g.items.math[0].id, value: 1, from: null });
  expect([r.ok, r.code]).toEqual([false, "forbidden"]);
});

test("[바뀐 내역] 옆 창: 머리 보조 단추·거르기·옛 주소 …/log · 엑셀 가져오기 기록 되돌리기", async ({ page, request }) => {
  // 가져오기로 한 학생 점수 하나를 바꾼다(되돌릴 수 있는 기록)
  const g = await call(request, S.owner, "mockGet", { id: S.e1 });
  const t = g.takers.find((x: J) => x.student_id === S.ids[7]);
  const body = { file: "가상.xlsx", school_year: 2028, round: 1, title: g.exam.title, items: { math: g.items.math.map((x: J) => ({ no: x.no, area: x.area, max: x.max })), sci: g.items.sci.map((x: J) => ({ no: x.no, area: x.area, max: x.max })) },
    cutoffs: [], rows: [{ name: NAMES[7], center: C2, m: [9, t.m[1], t.m[2]], s: t.s }] };
  const c = await call(request, S.owner, "mockImportCheck", body);
  await call(request, S.owner, "mockImport", { ...body, expect: { exists: c.exists, exam_id: c.exam_id, ver: c.ver, revs: c.revs } });
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/log`);
  const dr = page.locator("dialog.drawer[open]");
  await expect(dr).toBeVisible();
  await expect(page.locator(".head h1")).toHaveText("성적 입력"); // 옛 주소 = 성적 입력 + 옆 창
  await expect(dr.locator("tbody tr").first()).toContainText("학생 1줄 · 바뀐 칸 1"); // 가져오기 요약 줄
  await expect(dr.locator("tbody tr").first()).not.toContainText("빈칸 →");
  await expect(dr.locator("tbody tr", { hasText: NAMES[7] }).first()).toContainText("3 → 9");
  await snap(page, "c14_바뀐내역_옆창");
  await dr.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "모의고사 설정" }).click();
  await expect(dr.locator("tbody")).not.toContainText(NAMES[7]);
  await dr.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "점수" }).click();
  const row = dr.locator("tbody tr", { hasText: NAMES[7] }).first();
  await expect(row).toContainText("→ 9");
  await row.getByRole("button", { name: "되돌리기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e1 })).takers.find((x: J) => x.student_id === S.ids[7]).m[0]).toBe(t.m[0]);
  await dr.getByRole("button", { name: "닫기", exact: true }).click();
  // 옛 주소는 열 때 …/input 으로 바뀜 → 닫은 뒤 조건 줄을 바꿔도 옆 창이 다시 열리지 않음
  await expect(page).toHaveURL(/\/input/);
  await page.getByLabel("학년", { exact: true }).selectOption("중1");
  await expect(page).toHaveURL(/[?&]g=/);
  await page.waitForTimeout(300);
  await expect(page.locator("dialog.drawer[open]")).toHaveCount(0);
  await page.getByLabel("학년", { exact: true }).selectOption("");
  // 모의고사 설정 머리에도 [바뀐 내역]
  await nav(page).getByRole("link", { name: "모의고사 설정", exact: true }).click();
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer[open]")).toBeVisible();
});

test("성적 추이: 회차가 둘이면 센터 추이도 그래프 없이 표와 안내 한 줄", async ({ page }) => {
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/trend?m=center`);
  // 회차가 둘이면 센터 추이도 표만(학생 추이는 mock_report.spec.ts)
  await expect(page.getByTestId("mk-few")).toHaveText("회차가 3개 이상이면 그래프가 함께 나옵니다(지금 2회).");
  await expect(page.locator(".mtrend table.mk-tr tbody tr")).toHaveCount(2);
  await expect(page.locator(".mtrend .trc")).toHaveCount(0);
});

test("좁은 화면(390·360): 성적표 보기 창은 화면 가득 · 종이는 폭에 맞춰 줄여 다 보임(잘리지 않음), 성적 추이 그래프는 한 줄에 하나", async ({ page, request }) => {
  // 추이 그래프는 회차 셋부터 — 3차(1차를 복사)를 넣고 본 뒤 끝에 지운다
  const e3 = (await call(request, S.owner, "mockCreate", { school_year: 2028, round: 3, title: "가상 3차 모의고사", copy_from: S.e1 })).id;
  await call(request, S.owner, "mockTakerAdd", { id: e3, student_ids: S.ids });
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/report`);
  for (const w of [390, 360]) {
    await page.setViewportSize({ width: w, height: 844 });
    await page.goto(`/#/weiz/mock/${S.e1}/report`);
    await page.locator(".mk-rp-list button.pv-open").first().click();
    await expect(page.locator("dialog.pv .mrp")).toHaveCount(2);
    await expect.poll(async () => (await page.locator("dialog.pv").boundingBox())?.width ?? 0, { message: `보기 창 ${w}px 화면 가득` }).toBeGreaterThanOrEqual(w - 1); // 여는 움직임이 끝난 뒤
    await expect.poll(async () => { const b = await page.locator("dialog.pv .mrp").first().boundingBox(); return b ? b.x + b.width : 9999; }, { message: `성적표 ${w}px 폭에 맞춤` }).toBeLessThanOrEqual(w + 1);
    const b = (await page.locator("dialog.pv .mrp").first().boundingBox())!;
    expect(b.x, `성적표 ${w}px 왼쪽 잘림`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `성적표 ${w}px 오른쪽 잘림`).toBeLessThanOrEqual(w + 1);
    await snap(page, `f02_성적표_${w}`);
    await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
    await page.goto(`/#/weiz/mock/${S.e1}/trend`);
    await expect(page.locator(".mtrend .trc").first()).toBeVisible();
    const tw = await page.locator(".mtrend .trc").evaluateAll((l) => l.map((e) => e.getBoundingClientRect().width));
    expect(Math.min(...tw), `성적 추이 ${w}px 그래프 너비`).toBeGreaterThanOrEqual(280);
    await snap(page, `f03_성적추이_${w}`, true);
  }
  await call(request, S.owner, "mockDelete", { id: e3, ver: (await call(request, S.owner, "mockGet", { id: e3 })).exam.ver });
});

/** 넘침 검사: 페이지·본문이 옆으로 밀리지 않고, 제목은 한 줄, 조건 줄 칸은 화면 안, 주 단추는 화면에 하나 이하 */
async function noOverflow(page: Page, what: string): Promise<void> {
  const r = await page.evaluate(() => {
    const de = document.documentElement, c = document.querySelector<HTMLElement>(".content"), h1 = document.querySelector<HTMLElement>(".head h1");
    const lh = h1 ? parseFloat(getComputedStyle(h1).lineHeight) || parseFloat(getComputedStyle(h1).fontSize) * 1.4 : 0;
    const out = [...document.querySelectorAll<HTMLElement>(".cond .cf")].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).length;
    return { page: de.scrollWidth - innerWidth, body: c ? c.scrollWidth - c.clientWidth : 0, h1: h1 ? h1.getBoundingClientRect().height / lh : 0, out, pri: document.querySelectorAll(".main .btn.pri").length };
  });
  expect(r.page, `${what} 페이지 가로 넘침`).toBeLessThanOrEqual(1);
  expect(r.body, `${what} 본문 가로 넘침`).toBeLessThanOrEqual(1);
  expect(r.h1, `${what} 제목 줄바꿈`).toBeLessThan(1.6);
  expect(r.out, `${what} 조건 줄 칸이 화면 밖`).toBe(0);
  expect(r.pri, `${what} 주 단추 수`).toBeLessThanOrEqual(1);
}

test("넓은(1440·1280)·좁은(390·340) 화면: 7화면 넘침·줄바꿈 회귀 + 캡처", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/input`);
  for (const w of [1440, 1280, 390, 340]) {
    await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
    for (const [n, [key, label]] of SCREENS.entries()) {
      await page.goto(`/#/weiz/mock/${S.e1}/${key}`);
      await expect(page.locator(".head h1")).toHaveText(label);
      if (key === "report") await expect(page.locator(".mk-rp-list")).toBeVisible();
      if (key === "trend") await expect(page.locator(".mtrend table.mk-tr")).toBeVisible();
      if (key === "input") await expect(page.locator("table.mki")).toBeVisible();
      await page.waitForTimeout(150);
      await noOverflow(page, `${label} ${w}px`);
      if (key === "input" && w === 1440) { // 표가 카드 너비를 다 씀(오른쪽 빈 공백 없음)
        const [tw, cw] = await page.locator("table.mki").evaluate((t) => [t.getBoundingClientRect().width, (t.closest(".gridwrap") as HTMLElement).clientWidth]);
        expect(tw, "성적 입력 표 너비").toBeGreaterThanOrEqual(cw - 2);
      }
      if (key === "settings" && w === 1280) { // 영역 고르기 칸 글자가 잘리지 않을 너비
        const ws = await page.locator("table.mk-items select").evaluateAll((l) => l.map((e) => e.getBoundingClientRect().width));
        expect(ws.length).toBeGreaterThan(0);
        expect(Math.min(...ws), "영역 칸 너비").toBeGreaterThanOrEqual(88);
      }
      if (w !== 340) await snap(page, `c0${n + 1}_${label.replace(/ /g, "")}_${w}`);
      if (key === "input" && w === 1440) await snap(page, `f01_${label.replace(/ /g, "")}_${w}`);
      if (key === "settings" && w === 1280) { await page.locator("table.mk-items").first().scrollIntoViewIfNeeded(); await snap(page, `f04_${label.replace(/ /g, "")}_${w}`); }
    }
  }
});

test("모의고사 설정은 시험 하나의 설정(덧붙임 9-2): 제목 옆에 어느 시험인지 · 시험 고르기가 첫 칸 · [시험 목록] 줄마다 [설정]", async ({ page }) => {
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/manage`);
  const row = page.locator("table.t tbody tr", { hasText: "가상 1차 모의고사" });
  await row.getByRole("link", { name: "2028학년도 1차 설정" }).click(); // 화면을 여는 것은 링크(a.btn — 항목 117 표 안 단추 한 모양)
  await expect(page).toHaveURL(new RegExp(`/mock/${S.e1}/settings`));
  await expect(page.locator(".head h1")).toHaveText("모의고사 설정");
  await expect(page.getByTestId("setup-exam")).toHaveText("2028학년도 1차 · 가상 1차 모의고사");
  const first = page.locator(".cond select").first();
  await expect(first).toHaveAttribute("aria-label", "시험");
  // 시험을 바꾸면 제목 옆 글도 그 시험으로
  await first.selectOption(String(S.e2));
  await expect(page.getByTestId("setup-exam")).toHaveText("2028학년도 2차 · 가상 2차 모의고사");
});

test("[시험 목록]의 시행일 칸: 적힌 날은 날짜로, 비면 '정하지 않음' · 1707 과 1280 에서 표가 카드 밖으로 나가지 않음", async ({ page }) => {
  sql(`update assess.assessments set date = null where id = ${S.e2}`);
  try {
    await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/manage`);
    const box = page.locator(".tbox", { has: page.getByRole("columnheader", { name: "시행일", exact: true }) }), row = (t: string) => box.locator("tbody tr", { hasText: t });
    const at = await box.getByRole("columnheader", { name: "시행일", exact: true }).evaluate((h) => (h as HTMLTableCellElement).cellIndex); // 표가 그려지기를 기다린 뒤 칸 자리를 봄
    await expect(row("가상 1차 모의고사").locator("td").nth(at)).toHaveText("2026-11-07");
    await expect(row("가상 2차 모의고사").locator("td").nth(at)).toHaveText("정하지 않음");
    for (const [w, h] of [[1707, 897], [1280, 800]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(500);
      expect(await box.evaluate((b) => [b.scrollWidth - b.clientWidth, b.classList.contains("fit-roll")]), `${w}: 옆으로 밀림`).toEqual([0, false]);
      expect(await row("가상 2차 모의고사").locator("td").nth(at).locator(".nw").evaluate((c) => c.getClientRects().length), `${w}: 시행일이 한 줄`).toBe(1);
      await prPhoto(page, 917, w === 1707 ? "exam-list" : "exam-list-1280", w);
    }
  } finally { sql(`update assess.assessments set date = '2026-11-07' where id = ${S.e2}`); }
});

test("[시험 목록]의 [설정]은 관리만: 입력 계정에는 없음", async ({ page }) => {
  await open(page, "ui-ed@test.kr", "입력", `/#/weiz/mock/${S.e1}/manage`);
  await expect(page.locator("table.t tbody tr").first().getByRole("button", { name: /설정$/ })).toHaveCount(0);
});

test("390: 조건 요약 줄을 열지 않아도 시험 고르기가 보이고 바로 바뀜(덧붙임 9-10) · 나머지 칸은 [바꾸기] 안", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/total`);
  const cond = page.locator(".cond");
  await expect(cond.getByLabel("시험", { exact: true })).toBeVisible();
  await expect(cond.getByLabel("학년도", { exact: true })).toBeHidden();
  await expect(cond.getByRole("button", { name: /바꾸기/ })).toBeVisible();
  await cond.getByLabel("시험", { exact: true }).selectOption(String(S.e2));
  await expect(page).toHaveURL(new RegExp(`/mock/${S.e2}/total`));
  await cond.getByRole("button", { name: /바꾸기/ }).click();
  await expect(cond.getByLabel("학년도", { exact: true })).toBeVisible();
});
