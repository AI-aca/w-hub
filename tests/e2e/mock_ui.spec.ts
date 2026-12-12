// 3차 모의고사 화면 시험: 조건 줄 공유(주소에 남고 화면을 옮겨도 이어짐, 계산은 늘 전체) · 시험 설정 칸 자동 저장과 거절 세 가지 ·
// 두 브라우저 동시 수정 충돌 창(점수 칸·설정 칸) · 성적표 이미지(JPG 2장)·일괄 ZIP 이미지 · 권한 없는 주소·다른 센터 줄 ·
// [바뀐 내역] 옆 창(거르기·옛 주소·가져오기 되돌리기) · 넓은(1260~1440)·좁은(340~390) 화면 넘침 회귀 + 화면 캡처.
// 자료는 모두 가상(학생 가명, 시험 센터 가명). MOCK_SHOTS 가 있으면 7화면 × 3폭 + 옆 창·충돌 창·이미지 캡처를 그 폴더에 남긴다.
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type Download, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
type J = any;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = process.env.MOCK_SHOTS ?? process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const snap = async (page: Page, name: string, full = false) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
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
const SCREENS: [string, string][] = [["input", "성적 입력"], ["total", "종합성적"], ["rank", "순위별 정리"], ["report", "성적표"], ["trend", "성적 추이"], ["manage", "시험 목록"], ["settings", "시험 설정"]];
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
  sql(`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past') on conflict (workspace_id, name) do nothing`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  for (const [e, role] of [["ui-ed@test.kr", "editor"], ["ui-vw@test.kr", "viewer"]] as const) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role }] });
  }
  S.ed = await token(request, "ui-ed@test.kr");
  S.ids = [];
  for (const [i, n] of NAMES.entries()) S.ids.push((await call(request, S.owner, "studentSave", { name: n, center_id: cid(i < 4 ? "송도" : "청라") })).id);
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
    // 송도 학생이 위(1등은 송도) — 청라만 골라도 기준 순위는 전체 기준이라 1부터 시작하지 않는다
    const cells = g.takers.flatMap((t: J) => { const k = S.ids.indexOf(t.student_id); return [...g.items.math, ...g.items.sci].map((x: J) => ({ attempt_id: t.id, item_id: x.id, value: Math.max(0, 10 - k), from: null })); });
    await call(request, S.owner, "mockPaste", { id, cells });
  }
  // 보존용 기록(과거 자료용 센터의 옛 응시자) 1줄 — 관리만 고친다
  sql(`insert into assess.attempts (assessment_id, center_id, taker_name) values (${S.e1}, (select id from org.centers where name = '대치'), '옛응시자')`);
});

test("조건 줄: 센터·학년이 주소에 남고 화면을 옮겨도·새로 고쳐도 이어짐, 순위·백분위는 늘 전체 기준", async ({ page }) => {
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/total`);
  await expect(page.locator("table.res tbody tr")).toHaveCount(8);
  await page.getByLabel("센터", { exact: true }).selectOption("청라");
  await expect(page).toHaveURL(/[?&]c=%EC%B2%AD%EB%9D%BC/);
  await expect(page.locator("table.res tbody tr")).toHaveCount(4);
  await nav(page).getByRole("link", { name: "순위별 정리", exact: true }).click();
  await expect(page.getByLabel("센터", { exact: true })).toHaveValue("청라");
  await expect(page.locator("table.res tbody tr")).toHaveCount(4);
  await expect(page.locator("table.res tbody tr").first().locator("td").first()).toHaveText("5"); // 청라 첫 학생 = 전체 5등(계산은 전 센터)
  await page.getByLabel("학년", { exact: true }).selectOption("중1");
  await expect(page).toHaveURL(/[?&]g=%EC%A4%911/);
  await page.reload();
  await expect(page.getByLabel("센터", { exact: true })).toHaveValue("청라");
  await expect(page.getByLabel("학년", { exact: true })).toHaveValue("중1");
  await expect(page.locator("table.res tbody tr")).toHaveCount(2);
  for (const [, label] of SCREENS.filter(([k]) => ["input", "report"].includes(k))) {
    await nav(page).getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByLabel("센터", { exact: true }), label).toHaveValue("청라");
  }
  // 성적표: 학생 고르기는 조건 줄 끝 하나(본문에 겹치는 고르기 칸 없음), 목록은 조건(청라·중1) 안
  await expect(page.locator(".main select[aria-label='학생']")).toHaveCount(1);
  await expect(page.locator(".main select[aria-label='센터']")).toHaveCount(1);
  await expect(page.getByLabel("학생", { exact: true }).locator("option")).toHaveCount(2);
  // 성적 추이: 시험 칸 없음, 시행 칩 없음
  await nav(page).getByRole("link", { name: "성적 추이", exact: true }).click();
  await expect(page.getByLabel("시험", { exact: true })).toHaveCount(0);
  await expect(page.locator(".head .chip", { hasText: "시행" })).toHaveCount(0);
  // 시험 목록: 조건 줄 없음
  await nav(page).getByRole("link", { name: "시험 목록", exact: true }).click();
  await expect(page.locator(".cond")).toHaveCount(0);
});

test("시험 설정: 칸마다 자동 저장 + 거절 세 가지(배점 줄여 넘침·학년도·차수 겹침·점수 있는 문항 삭제는 확인 창)", async ({ page, request }) => {
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e2}/settings`);
  const toasts = page.locator("#toasts");
  // ① 배점을 넣은 점수(10)보다 작게 → 그 칸만 거절, 깎지 않음
  await page.getByLabel("수학 1번 배점").fill("5"); await page.getByLabel("수학 1번 배점").blur();
  await expect(toasts).toContainText("넘");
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
  await expect(dlg).toContainText("삭제하면 이 문항의 점수 8개도 함께 지워집니다. 지운 점수는 [바뀐 내역]에 남습니다.");
  await snap(page, "c09_시험설정_점수있는문항_삭제확인");
  await dlg.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(toasts).toContainText("점수 8개를 삭제했습니다");
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.math.length).toBe(2);
  // + 1줄·↑↓·커트라인 새 줄
  await page.locator(".card", { has: page.locator("h3", { hasText: "과학 문항" }) }).getByRole("button", { name: "+ 1줄" }).click();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.sci.map((x: J) => x.no).join(",")).toBe("1,2,3");
  await page.getByRole("button", { name: "과학 3번 위로" }).click();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).items.sci.map((x: J) => x.no).join(",")).toBe("1,3,2");
  await page.locator(".card", { hasText: "학교별 합격 커트라인" }).getByRole("button", { name: "+ 1줄" }).click();
  await page.getByLabel("새 커트라인 줄 이름").fill("가상 과학고"); await page.getByLabel("새 커트라인 줄 이름").blur();
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e2 })).cutoffs.map((c: J) => c.name).join(",")).toBe("가상 영재학교,가상 과학고");
  await expect(page.getByRole("button", { name: "시험 설정 저장" })).toHaveCount(0);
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
  await expect(dlg).toContainText("\"7\"");
  await snap(a, "c10_충돌창_점수칸");
  await dlg.getByRole("button", { name: "내 값(8)으로 바꾸기" }).click();
  const sv = async () => (await call(request, S.owner, "mockGet", { id: S.e1 })).takers.find((t: J) => t.student_id === S.ids[0]).m[1];
  await expect.poll(sv).toBe(8);
  // 다시: b 가 6 → a 가 5 → [그대로 두기] = 6
  await b.reload(); await cell(b).fill("6"); await cell(b).blur();
  await expect.poll(sv).toBe(6);
  await cell(a).fill("5"); await cell(a).blur();
  await a.locator("dialog[open]").getByRole("button", { name: "6 그대로 두기" }).click();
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
  await dlg2.getByRole("button", { name: "가상 이름 B 그대로 두기" }).click();
  await expect(c.getByLabel("시험 이름", { exact: true })).toHaveValue("가상 이름 B");
  expect((await call(request, S.owner, "mockGet", { id: S.e1 })).exam.title).toBe("가상 이름 B");
  await call(request, S.owner, "mockExamCell", { id: S.e1, field: "title", value: "가상 1차 모의고사", from: "가상 이름 B" });
  await done2();
});

const jpegSize = (b: Buffer) => { for (let p = 2; p < b.length;) { const m = b[p + 1], len = b.readUInt16BE(p + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; p += 2 + len; } return [0, 0]; };
test("성적표 이미지: 이 학생 JPG 2장(1389×1965, 한 장 296,960바이트 이하) · 일괄 ZIP 이미지(학생마다 2장, 이름 규칙)", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr", "원장", `/#/weiz/mock/${S.e1}/report`);
  await expect(page.locator(".mrp")).toHaveCount(2);
  await page.getByLabel("학생", { exact: true }).selectOption({ label: `${NAMES[4]} (청라)` });
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await page.getByRole("button", { name: "이미지로 저장" }).click();
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(2);
  await expect(page.locator("#toasts")).toContainText(`${NAMES[4]} 학생 성적표 이미지 2장을 내려받았습니다`);
  expect(got.map((d) => d.suggestedFilename())).toEqual([1, 2].map((n) => `가상 1차 모의고사 [1차] 결과표 [청라] ${NAMES[4]}_${n}쪽.jpg`));
  for (const d of got) {
    const b = readFileSync((await d.path())!);
    expect(b[0] === 0xff && b[1] === 0xd8, "JPEG").toBeTruthy();
    expect(b.length).toBeLessThanOrEqual(296960);
    expect(jpegSize(b)).toEqual([1389, 1965]);
    if (OUT) await d.saveAs(`${OUT}/c12_성적표이미지_${d.suggestedFilename().endsWith("1쪽.jpg") ? 1 : 2}쪽.jpg`);
  }
  page.removeAllListeners("download");
  await page.getByLabel("센터", { exact: true }).selectOption("청라");
  await page.getByRole("button", { name: "일괄 ZIP 이미지" }).click();
  await expect(page.locator("dialog[open]")).toContainText("청라 학생 4명의 문자·카톡용 이미지(학생마다 JPG 2장: 1쪽·2쪽)");
  const [zd] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator("dialog[open]").getByRole("button", { name: "만들기" }).click()]);
  expect(zd.suggestedFilename()).toBe("2028학년도 1차 성적표이미지_청라_4명.zip");
  const z = readFileSync((await zd.path())!);
  const names: string[] = [];
  for (let p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); p >= 0; p = z.indexOf(Buffer.from([0x50, 0x4b, 1, 2]), p + 4)) names.push(z.subarray(p + 46, p + 46 + z.readUInt16LE(p + 28)).toString("utf8"));
  expect(names.length).toBe(8);
  expect(names.filter((n) => n.endsWith("_1쪽.jpg")).length).toBe(4);
  await expect(page.locator("#toasts")).toContainText("4명 성적표 이미지를 내려받았습니다");
});

test("권한 없는 주소는 까닭과 갈 곳 · 보존용 기록 줄은 관리만(입력 계정은 칸이 잠기고 서버도 거절)", async ({ page, request }) => {
  await open(page, "ui-ed@test.kr", "입력선생", `/#/weiz/mock/${S.e1}/settings`);
  const card = page.getByTestId("denied");
  await expect(card).toHaveAttribute("data-kind", "perm");
  await expect(card).toContainText("관리 권한");
  await snap(page, "c13_권한없음_시험설정");
  await card.getByRole("link", { name: "‘성적 입력’ 화면으로 가기" }).click();
  await expect(page).toHaveURL(/\/input/);
  await relogin(page, "ui-vw@test.kr", "열람선생");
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
    cutoffs: [], rows: [{ name: NAMES[7], center: "청라", m: [9, t.m[1], t.m[2]], s: t.s }] };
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
  await dr.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "시험 설정" }).click();
  await expect(dr.locator("tbody")).not.toContainText(NAMES[7]);
  await dr.getByRole("group", { name: "바뀐 내역 거르기" }).getByRole("button", { name: "점수" }).click();
  const row = dr.locator("tbody tr", { hasText: NAMES[7] }).first();
  await expect(row).toContainText("→ 9");
  await row.getByRole("button", { name: "되돌리기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await expect.poll(async () => (await call(request, S.owner, "mockGet", { id: S.e1 })).takers.find((x: J) => x.student_id === S.ids[7]).m[0]).toBe(t.m[0]);
  await dr.getByRole("button", { name: "닫기" }).click();
  // 시험 설정 머리에도 [바뀐 내역]
  await nav(page).getByRole("link", { name: "시험 설정", exact: true }).click();
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.locator("dialog.drawer[open]")).toBeVisible();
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
      if (key === "report") await expect(page.locator(".mrp")).toHaveCount(2);
      if (key === "trend") await expect(page.locator(".mtrend table.mk-tr")).toBeVisible();
      if (key === "input") await expect(page.locator("table.mki")).toBeVisible();
      await page.waitForTimeout(150);
      await noOverflow(page, `${label} ${w}px`);
      if (w !== 340) await snap(page, `c0${n + 1}_${label.replace(/ /g, "")}_${w}`);
    }
  }
});
