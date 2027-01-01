// 관리 메뉴 걷기 — 다른 걸음 시험이 작업공간 A 로만 본 일을 작업공간 B 의 것으로. 자료는 모두 가상(지어낸 센터 · 학교 · 계정, 뜻 없는 그림).
//   318 메뉴마다 권한 · 담당 센터 · 317 계정 추가 · 승인 · 차단 · 319 계정 삭제 · 320 센터 · 학교 · 선생님 추가 · 고치기 · 321 바뀐 내역 찾기(작업공간 · 사람 · 기간) ·
//   325 로고 네 자리 올리기 · 삭제(작업공간 A 의 큰 로고 · 탭 그림 삭제도) · 326 메뉴 끄고 켜기 — 바꾼 것이 작업공간 A 에는 번지지 않는지도 봄
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { slow } from "./class_walk_kit";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 120_000 });
const OWNER = "owner@test.kr", A = "weiz", B = "yonsei", TEA = "ab-tea@test.kr", TEAN = "가상비선생", S: J = {}, shot = shooter("admin_b");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let on: (ws: string, a: string, b?: J) => Promise<J>, as: (email: string, ws: string, a: string, b?: J) => Promise<J>;
const users = async () => (await on(B, "userList")).users as J[];
const mine = async () => ((await users()).find((u) => u.email === TEA)?.memberships ?? []) as J[];
const save = (page: Page, title: string) => page.getByRole("dialog", { name: title }).getByRole("button", { name: "저장", exact: true }).click();
/** 다른 브라우저로 그 선생님이 되어 봄 */
async function asTeacher(browser: Browser, fn: (p: Page) => Promise<void>): Promise<void> {
  const cx = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul" }), p = await cx.newPage();
  await prepare(p);
  await p.goto("/");
  await loginAs(p, TEA, TEAN);
  await fn(p);
  await cx.close();
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'scores_naesin')");
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  on = (ws, a, b = {}) => apiCall(rq, a, b, tk, ws);
  as = async (email, ws, a, b = {}) => apiCall(rq, a, b, await token(rq, email, email), ws);
  S.c1 = ((await on(B, "me")).centers as J[]).find((c) => c.workspace_id === B)!;
  await on(B, "centerSave", { name: "가상둘째센터", sort: 90, active: true });
  S.c2 = ((await on(B, "orgList")).centers as J[]).find((c) => c.name === "가상둘째센터")!;
  await on(B, "studentSave", { name: "가상첫센터이", center_id: S.c1.id, school_name: "가상중" });
  await on(B, "studentSave", { name: "가상둘센터이", center_id: S.c2.id, school_name: "가상중" });
  await on(A, "studentSave", { name: "가상에이이", center_id: ((await on(A, "me")).centers as J[]).find((c) => c.workspace_id === A)!.id, school_name: "가상중" });
});

test("317 · 318 계정 추가: 작업공간 B 학생 = 입력 · 담당 센터 하나 → 그 선생님은 B 의 그 센터 학생만 봄 · 차단하면 못 들어오고 승인하면 다시", async ({ page, browser }) => {
  await openAs(page, OWNER, `/#/${B}/admin/users`);
  await page.getByRole("button", { name: "+ 계정 추가" }).click();
  let d = page.getByRole("dialog", { name: "계정 추가" });
  const row = (area: string) => d.locator(`.perm-ws[data-ws=${B}] .perm-row[data-area=${area}]`);
  await d.locator("[data-f=email]").fill(TEA);
  await d.locator("[data-f=name]").fill(TEAN);
  await row("students").getByRole("button", { name: "입력", exact: true }).click();
  await row("students").getByRole("button", { name: "가상둘째센터", exact: true }).click();
  await row("scores_naesin").getByRole("button", { name: "열람", exact: true }).click();
  await shot(page, "318_계정추가");
  await save(page, "계정 추가");
  await expect(d).toHaveCount(0);
  const urow = page.locator(".content tbody tr").filter({ hasText: TEA });
  await expect(urow).toContainText("승인");
  await expect(urow).toContainText("입력 1곳 · 열람 1곳");
  const m = await mine();
  expect(m.map((x) => [x.workspace_id, x.area, x.role, x.center_ids]).sort()).toEqual([[B, "scores_naesin", "viewer", null], [B, "students", "editor", [S.c2.id]]]);
  await asTeacher(browser, async (p) => {
    await expect(p.locator(".top .menu a")).toHaveText(["홈", "학생", "내신"].map((x) => new RegExp(`^\\s*${x}`)));
    await p.goto(`/#/${B}/students`);
    await expect(p.locator(".main table tbody tr")).toHaveCount(1);
    await expect(p.locator(".main table tbody")).toContainText("가상둘센터이");
    await shot(p, "318_선생님이_본_학생");
  });
  await expect(as(TEA, B, "studentSave", { name: "가상안될이", center_id: S.c1.id }), "맡지 않은 센터에는 못 넣음").rejects.toThrow();
  await expect(as(TEA, A, "studentList"), "작업공간 A 는 못 봄").rejects.toThrow();
  // 권한 고치기: 입력 → 열람 · 전체 센터
  await page.getByRole("button", { name: `${TEAN} 고치기` }).click();
  d = page.getByRole("dialog", { name: "계정 고치기" });
  await row("students").getByRole("button", { name: "열람", exact: true }).click();
  await row("students").getByRole("button", { name: "전체 센터", exact: true }).click();
  await save(page, "계정 고치기");
  await expect(d).toHaveCount(0);
  expect((await mine()).find((x) => x.area === "students")).toMatchObject({ role: "viewer", center_ids: null });
  expect(((await as(TEA, B, "studentList")).rows as J[]).map((r) => r.name).sort()).toEqual(["가상둘센터이", "가상첫센터이"]);
  await expect(as(TEA, B, "studentSave", { name: "가상안될이", center_id: S.c2.id }), "열람으로 낮추면 못 넣음").rejects.toThrow();
  // 차단 → 승인
  const status = async (v: string) => {
    await page.getByRole("button", { name: `${TEAN} 고치기` }).click();
    await d.getByLabel("상태", { exact: true }).selectOption(v);
    await save(page, "계정 고치기");
    await expect(d).toHaveCount(0);
  };
  await status("blocked");
  await expect(urow).toContainText("차단");
  const cx = await browser.newContext(), p = await cx.newPage();
  await prepare(p);
  await p.goto("/");
  await loginAs(p, TEA, TEAN).catch(() => undefined); // 막힌 계정은 첫 화면까지 가지 않음
  await expect(p.locator(".top .menu a")).toHaveCount(0);
  console.log("[차단]", JSON.stringify((await p.locator("body").innerText()).slice(0, 200)));
  await shot(p, "317_차단된_선생님");
  await cx.close();
  await status("approved");
  await expect(urow).toContainText("승인");
  expect(((await as(TEA, B, "studentList")).rows as J[]).length, "승인하면 앞 권한 그대로").toBe(2);
});

test("319 계정 삭제: 취소하면 그대로 · 삭제하면 목록에서 없어지고 그 계정은 못 들어옴", async ({ page }) => {
  await on(B, "userSave", { email: "ab-del@test.kr", name: "가상지울이", status: "approved", memberships: [{ workspace_id: B, area: "students", role: "viewer", center_ids: null }] });
  await openAs(page, OWNER, `/#/${B}/admin/users`);
  const row = page.locator(".content tbody tr").filter({ hasText: "ab-del@test.kr" }), d = page.getByRole("dialog", { name: "계정 고치기" }), ask = page.getByRole("dialog", { name: "계정 삭제" });
  await page.getByRole("button", { name: "가상지울이 고치기" }).click();
  await d.getByRole("button", { name: "삭제", exact: true }).click();
  await shot(page, "319_묻기");
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  expect((await users()).some((u) => u.email === "ab-del@test.kr")).toBe(true);
  await d.getByRole("button", { name: "삭제", exact: true }).click();
  const q = await slow(page, "userDelete");
  await ask.locator(".df button").last().dblclick(); // 저장이 끝나기 전에 또 누름
  await expect.poll(() => q.sent.length).toBe(1);
  await expect(d).toHaveCount(0);
  await page.waitForTimeout(900); // 늦게 뜨는 물음도 놓치지 않게
  await expect(page.locator("dialog[open]"), "'닫을까요?'가 남지 않음").toHaveCount(0);
  expect(q.sent.length, "한 번만 보냄").toBe(1); q.off();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".content tbody tr").first()).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(as("ab-del@test.kr", B, "studentList")).rejects.toThrow();
});

test("320 작업공간 B 센터 · 학교 · 선생님 추가하고 고치기 → 새로 고쳐도 그대로 · 작업공간 A 에는 없음", async ({ page }) => {
  await openAs(page, OWNER, `/#/${B}/admin/org`);
  const card = (k: string) => page.locator(`[data-org=${k}]`), row = (k: string, t: string) => card(k).locator("tbody tr").filter({ hasText: t }), name = (t: string) => page.getByRole("dialog", { name: t }).getByLabel(/^이름 \(/);
  for (const [k, add, title, first, second] of [["center", "+ 추가", "센터", "가상셋째센터", "가상셋째센터고침"], ["school", "+ 추가", "학교", "가상셋째고", "가상셋째고고침"], ["staff", "+ 선생님 추가", "선생님", "가상셋째쌤", "가상셋째쌤고침"]] as const) {
    await card(k).getByRole("button", { name: add }).click();
    const d = page.getByRole("dialog", { name: `${title} 추가` });
    await name(`${title} 추가`).fill(first);
    if (k === "school") await d.getByLabel("센터").selectOption({ label: "가상둘째센터" });
    if (k === "staff") await d.getByLabel(/과목/).fill("수학, 영어");
    await save(page, `${title} 추가`);
    await expect(d).toHaveCount(0);
    await expect(row(k, first)).toHaveCount(1);
    await card(k).getByRole("button", { name: `${first} 고치기` }).click();
    await name(`${title} 고치기`).fill(second);
    await save(page, `${title} 고치기`);
    await expect(page.getByRole("dialog", { name: `${title} 고치기` })).toHaveCount(0);
    await expect(row(k, second)).toHaveCount(1);
  }
  await page.reload();
  await expect(row("center", "가상셋째센터고침")).toHaveCount(1);
  await expect(row("school", "가상셋째고고침")).toContainText("가상둘째센터");
  await expect(row("staff", "가상셋째쌤고침")).toContainText("수학·영어");
  await shot(page, "320_센터학교선생님");
  await page.goto(`/#/${A}/admin/org`);
  await expect(card("school").locator("tbody tr").first().or(card("school").getByText("등록된 학교가 없습니다"))).toBeVisible();
  for (const k of ["center", "school", "staff"]) await expect(row(k, "가상셋째"), "작업공간 A 에는 없음").toHaveCount(0);
});

test("321 바뀐 내역: 작업공간 B 만 · 사람(이름) · 기간 — 기간 밖이면 비고, 작업공간 A 의 기록은 섞이지 않음", async ({ page }) => {
  await on(B, "userSave", { email: "ab-log@test.kr", name: "가상기록이", status: "approved", memberships: [{ workspace_id: B, area: "students", role: "editor", center_ids: null }] });
  await as("ab-log@test.kr", B, "studentSave", { name: "가상기록학생", center_id: S.c1.id });
  const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
  await openAs(page, OWNER, `/#/${B}/admin/logs`);
  const rows = page.locator(".log-card tbody tr"), set = async (l: string, v: string) => { await page.getByLabel(l).fill(v); await page.getByLabel(l).dispatchEvent("change"); };
  await page.getByLabel("작업공간", { exact: true }).selectOption(B);
  await expect(rows.filter({ hasText: "가상첫센터이" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "가상에이이" })).toHaveCount(0);
  await page.getByLabel("검색", { exact: true }).fill("가상기록이");
  await page.getByLabel("검색", { exact: true }).dispatchEvent("change");
  await expect(rows.filter({ hasText: "가상첫센터이" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "가상기록학생" })).toHaveCount(1);
  console.log("[사람으로 찾음]", JSON.stringify(await rows.allInnerTexts()));
  await shot(page, "321_사람으로");
  await set("시작 날짜", day(0));
  await expect(rows.filter({ hasText: "가상기록학생" })).toHaveCount(1);
  await set("시작 날짜", "");
  await set("끝 날짜", day(-1));
  await expect(rows.filter({ hasText: "가상기록학생" })).toHaveCount(0);
  await expect(page.getByTestId("log-count")).toHaveText("0건");
  await page.reload();
  await expect(page.getByLabel("끝 날짜"), "고른 조건은 새로 고쳐도 그대로").toHaveValue(day(-1));
  await expect(page.getByTestId("log-count")).toHaveText("0건");
});

/** 뜻 없는 바둑판 PNG */
function png(w: number, h: number): Buffer {
  const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(((x >> 4) + (y >> 4)) % 2 ? [40, 120, 200, 255] : [230, 180, 40, 255], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("325 로고: 작업공간 B 네 자리 올리기 → 새로 고쳐도 '올림' · B 위 띠에 보임 · 하나씩 삭제 — A 는 그대로(A 의 큰 로고 · 탭 그림 삭제도)", async ({ page }) => {
  await openAs(page, OWNER, `/#/${B}/admin/settings`);
  const slot = (ws: string, s: string) => page.locator(`.brand-ws[data-ws="${ws}"] .brand-slot[data-slot="${s}"]`), chip = (ws: string, s: string) => slot(ws, s).locator(".chip").first(), ORDER = ["top", "doc", "icon", "banner"];
  await expect(slot(B, "top")).toBeVisible();
  const before: Record<string, string> = {};
  for (const ws of [A, B]) for (const s of ORDER) before[`${ws} ${s}`] = (await chip(ws, s).innerText()).trim();
  console.log("[처음]", JSON.stringify(before));
  const put = async (ws: string, s: string) => {
    await slot(ws, s).locator("input[type=file]").setInputFiles({ name: `${s}.png`, mimeType: "image/png", buffer: s === "icon" ? png(256, 256) : s === "banner" ? png(1200, 200) : png(800, 160) });
    await expect(slot(ws, s).locator(".chip", { hasText: "올림" })).toBeVisible();
  };
  const del = async (ws: string, s: string) => {
    await slot(ws, s).getByRole("button", { name: "삭제" }).click();
    await page.locator("dialog[open]").getByRole("button", { name: "삭제", exact: true }).click();
    await expect(chip(ws, s)).toHaveText(before[`${ws} ${s}`]);
  };
  for (const s of ORDER) await put(B, s);
  for (const s of ["doc", "icon"]) await put(A, s);
  await expect(page.locator("link[rel=icon]")).toHaveAttribute("href", /^data:image\/png;base64,/);
  await page.reload();
  for (const s of ORDER) await expect(slot(B, s).locator(".chip", { hasText: "올림" })).toBeVisible();
  await expect(chip(A, "banner"), "작업공간 A 의 배너는 그대로").toHaveText(before[`${A} banner`]);
  await expect(page.locator(".top .logo img.brand-top"), "작업공간 B 의 위 띠").toHaveAttribute("src", /^data:image\/png;base64,/);
  await shot(page, "325_네자리");
  for (const s of ORDER) await del(B, s);
  await expect(page.locator(".top .logo img.brand-top")).toHaveCount(0);
  await expect(slot(A, "doc").locator(".chip", { hasText: "올림" }), "B 를 지워도 A 의 것은 남음").toBeVisible();
  for (const s of ["doc", "icon"]) await del(A, s);
  await page.reload();
  for (const ws of [A, B]) for (const s of ORDER) await expect(chip(ws, s)).toHaveText(before[`${ws} ${s}`]);
});

test("326 작업공간 B 메뉴 끄고 켜기: 끄면 원장 메뉴 · 선생님 화면에서 사라지고 A 는 그대로 · 켜면 자료 · 권한 그대로", async ({ page }) => {
  await on(B, "userSave", { email: "ab-nae@test.kr", name: "가상내신쌤", status: "approved", memberships: [{ workspace_id: B, area: "scores_naesin", role: "editor", center_ids: null }] });
  await on(B, "naesinSubjectSave", { center_id: S.c1.id, name: "수학", layout: "basic" });
  await openAs(page, OWNER, `/#/${B}/admin/areas`);
  const cards = page.locator(".area-card"), nameB = await cards.nth(1).locator("h3").innerText(), menu = page.locator(".top .menu a", { hasText: "내신" });
  const line = cards.nth(1).locator("tbody tr").filter({ has: page.getByRole("button", { name: new RegExp(`^${nameB} 내신 · 점수 이 메뉴 (끄기|켜기)$`) }) }), lineA = cards.nth(0).locator("tbody tr", { hasText: "내신" }).first();
  console.log("[메뉴 표]", JSON.stringify(await cards.nth(1).locator("tbody tr").allInnerTexts()));
  await expect(line).toHaveCount(1);
  const wasA = await lineA.innerText();
  await expect(menu).toHaveCount(1);
  await line.getByRole("button", { name: /이 메뉴 끄기$/ }).click();
  const off = page.getByRole("dialog", { name: "이 메뉴를 끌까요?" });
  const n = (await users()).filter((u) => u.status === "approved" && (u.memberships as J[]).some((m) => m.workspace_id === B && m.area === "scores_naesin")).length; // 이 파일을 차례로 다 돌리면 318 이 만든 선생님도 있다
  expect(n).toBeGreaterThan(0); await expect(off).toContainText(`선생님 ${n}명은 이 화면과 자료를 바로 볼 수 없습니다`);
  await shot(page, "326_끄기_묻기");
  await off.getByRole("button", { name: "취소", exact: true }).click();
  await expect(line).toContainText("켜짐");
  await line.getByRole("button", { name: /이 메뉴 끄기$/ }).click();
  await off.getByRole("button", { name: "이 메뉴 끄기", exact: true }).click();
  await expect(line).toContainText("꺼짐");
  await expect(menu).toHaveCount(0);
  expect(await lineA.innerText()).toBe(wasA);
  await expect(as("ab-nae@test.kr", B, "naesinBoot", { center_id: S.c1.id })).rejects.toThrow();
  await line.getByRole("button", { name: /이 메뉴 켜기$/ }).click();
  await page.getByRole("dialog", { name: "이 메뉴를 켤까요?" }).getByRole("button", { name: "이 메뉴 켜기", exact: true }).click();
  await expect(line).toContainText("켜짐");
  await expect(menu).toHaveCount(1);
  expect(JSON.stringify(await as("ab-nae@test.kr", B, "naesinBoot", { center_id: S.c1.id }))).toContain("수학");
});
