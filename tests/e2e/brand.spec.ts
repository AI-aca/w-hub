// 작업공간 로고(덧붙임 8-3, docs/화면_기준.md 4-9): 관리 › 관리 설정 '로고' 묶음에서 자리마다 올리기·삭제, 위 띠·로그인·탭 그림에 보임.
//   로고는 시험 안에서 만든 뜻 없는 모양 PNG(가로로 긴 것·세로로 긴 것·잡음)만 쓴다 — 실제 로고 파일은 쓰지 않는다.
//   ① 로고가 없으면 글자 표시(W + W-HUB) ② PNG 받음 · 긴 변을 자리 크기로 줄여 보냄 · 비율 그대로 자리 안에
//   ③ SVG·JPEG·줄여도 400KB 넘는 그림 거절 ④ 작업공간을 바꾸면 위 띠 로고도 바뀜 ⑤ 로그인 화면은 작업공간들의 큰 로고를 나란히
//   ⑥ 로그인 없이 brandGet 은 로고 칸만 ⑦ 원장 아닌 계정은 관리 설정에 못 들어감(서버 거절은 tests/server/brand_test.ts)
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

/** 뜻 없는 모양 PNG(RGBA). px(x, y) = [r, g, b, a] */
function png(w: number, h: number, px: (x: number, y: number) => number[]): Buffer {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const WIDE = png(800, 160, (x, y) => ((x >> 4) + (y >> 4)) % 2 ? [40, 120, 200, 255] : [230, 180, 40, 255]); // 가로 5:1 바둑판
const TALL = png(120, 360, (x, y) => (y < 180 ? [200, 60, 60, 255] : [60, 160, 90, x % 20 < 10 ? 255 : 120])); // 세로 1:3
const SQUARE = png(256, 256, (x, y) => (Math.hypot(x - 128, y - 128) < 100 ? [20, 40, 90, 255] : [0, 0, 0, 0]));
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 255;
const NOISE = png(1200, 1200, () => [rnd(), rnd(), rnd(), 255]); // 줄여도(1200) 400KB 를 넘는 잡음
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, ...new Array(64).fill(3), 0xff, 0xd9]);

const slot = (page: Page, ws: string, s: string) => page.locator(`.brand-ws[data-ws="${ws}"] .brand-slot[data-slot="${s}"]`);
async function put(page: Page, ws: string, s: string, name: string, mimeType: string, buffer: Buffer) {
  await slot(page, ws, s).locator("input[type=file]").setInputFiles({ name, mimeType, buffer });
}

test("로고 없음 → 글자 표시 · 관리 설정은 왼쪽 아래 칸 · 자리 넷(성적표 배너 포함) × 작업공간", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await expect(page.locator(".gatebox .mark")).toHaveText("W"); // 로그인 화면: 로고가 없으면 글자
  await loginAs(page, "owner@test.kr", "원장");
  // 위 띠: 작업공간 A 는 올린 로고가 없으면 저장소의 기본 그림(원 + W, 항목 117 공용 틀) — 글자 W 는 다른 작업공간만
  await expect(page.locator(".top .logo i")).toHaveCount(0);
  await expect(page.locator(".top .logo img.brand-top")).toHaveAttribute("src", /brand\/a-mark-h40\.png$/);
  await page.goto("/#/weiz/admin/users");
  const nav = page.getByRole("navigation", { name: "관리 화면" });
  await nav.locator(".s3").getByRole("link", { name: "관리 설정" }).click();
  await expect(page.locator(".head h1")).toHaveText("관리 설정");
  await expect(page.locator(".brand-ws")).toHaveCount(2);
  await expect(page.locator(".brand-slot")).toHaveCount(8);
  await expect(page.locator(".brand-slot .chip", { hasText: "글자 표시" })).toHaveCount(5);
  await expect(slot(page, "weiz", "top").locator(".chip")).toHaveText("기본 그림"); // 작업공간 A 위 띠는 올린 것이 없으면 기본 그림
  await expect(page.locator('.brand-slot[data-slot="banner"] .chip', { hasText: "없음" })).toHaveCount(2); // 배너는 없으면 아무것도 안 붙음(글자 표시 아님)
  await expect(slot(page, "weiz", "banner")).toContainText("온라인 진단 성적표 인쇄 쪽마다 오른쪽 아래");
  await expect(slot(page, "weiz", "top").getByRole("button", { name: "삭제" })).toBeDisabled();
  await shot(page, "lg_관리설정_로고없음_1440");
});

test("PNG 올리기: 긴 변을 자리 크기로 줄여 보냄 · 비율 그대로 자리 안 · 위 띠·탭 그림에 바로 보임", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  const sent: number[] = [];
  page.on("request", (r) => { const j = r.postDataJSON?.() as { action?: string; data?: string } | null; if (j?.action === "brandSave" && j.data) sent.push(Buffer.from(j.data, "base64").length); });
  await put(page, "weiz", "top", "wide.png", "image/png", WIDE);
  await expect(slot(page, "weiz", "top").locator(".chip", { hasText: "올림" })).toBeVisible();
  // 서버에 간 그림의 가로 = 400(긴 변 줄임), 위 띠 로고는 비율(5:1) 그대로 30×120 칸 안
  const top = page.locator(".top .logo img.brand-top");
  await expect(top).toBeVisible();
  const m = await top.evaluate((i: HTMLImageElement) => ({ nw: i.naturalWidth, nh: i.naturalHeight, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height }));
  expect([m.nw, m.nh]).toEqual([400, 80]);
  expect(m.w).toBeLessThanOrEqual(120.5); expect(m.h).toBeLessThanOrEqual(30.5);
  expect(Math.abs(m.w / m.h - 5)).toBeLessThan(0.1);
  await expect(page.locator(".top .logo")).toContainText("W-HUB");
  await put(page, "weiz", "doc", "tall.png", "image/png", TALL); // 세로로 긴 것도 비율 그대로 + 머리에서 좁게 보인다는 알림(화면 검수 낮음 3)
  await expect(page.locator(".toast").last()).toContainText("세로로 긴 그림이라");
  const doc = slot(page, "weiz", "doc").locator("img");
  await expect(doc).toBeVisible();
  const d = await doc.evaluate((i: HTMLImageElement) => { const r = i.getBoundingClientRect(), p = i.parentElement!.getBoundingClientRect(); return { ratio: r.height / r.width, inside: r.top >= p.top - 0.5 && r.bottom <= p.bottom + 0.5 && r.left >= p.left - 0.5 && r.right <= p.right + 0.5 }; });
  expect(Math.abs(d.ratio - 3)).toBeLessThan(0.05);
  expect(d.inside).toBe(true);
  await put(page, "weiz", "icon", "icon.png", "image/png", SQUARE);
  await expect(page.locator("link[rel=icon]")).toHaveAttribute("href", /^data:image\/png;base64,/);
  expect(sent.length).toBe(3);
  await shot(page, "lg_관리설정_로고있음_1440");
  // 새로 고쳐도(기억한 것 + 판 견주기) 그대로
  await page.reload();
  await expect(page.locator(".top .logo img.brand-top")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "lg_관리설정_390");
});

test("거절: SVG(이름이 .png 여도)·JPEG·줄여도 400KB 넘는 그림 — 서버로 보내지 않음, 있던 로고 그대로", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  let saves = 0;
  page.on("request", (r) => { if ((r.postDataJSON?.() as { action?: string } | null)?.action === "brandSave") saves++; });
  await put(page, "weiz", "top", "logo.png", "image/png", SVG);
  await expect(page.locator(".toast", { hasText: "PNG·WebP 그림만" }).last()).toBeVisible();
  await put(page, "weiz", "top", "logo.jpg", "image/jpeg", JPEG);
  await expect(page.locator(".toast", { hasText: "PNG·WebP 그림만" }).last()).toBeVisible();
  await put(page, "yonsei", "doc", "noise.png", "image/png", NOISE);
  await expect(page.locator(".toast", { hasText: "400KB 까지" }).last()).toBeVisible({ timeout: 20_000 });
  expect(saves).toBe(0);
  await expect(slot(page, "weiz", "top").locator(".chip", { hasText: "올림" })).toBeVisible();
  await expect(slot(page, "yonsei", "doc").locator(".chip", { hasText: "글자 표시" })).toBeVisible();
});

test("작업공간을 바꾸면 위 띠 로고도 바뀜(B 는 로고 없음 → 글자) · 로그인 화면은 작업공간들의 큰 로고를 나란히", async ({ page, browser }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".top .logo img.brand-top")).toBeVisible();
  await shot(page, "lg_위띠_A_로고있음");
  await page.locator(".ws-switch").getByRole("tab").nth(1).click();
  await expect(page).toHaveURL(/#\/yonsei\//);
  await expect(page.locator(".top .logo img")).toHaveCount(0);
  await expect(page.locator(".top .logo i")).toHaveText("W");
  await shot(page, "lg_위띠_B_로고없음");
  // B 에도 큰 로고를 올리면 로그인 화면에 둘이 나란히
  await page.goto("/#/yonsei/admin/settings");
  await put(page, "yonsei", "doc", "wide.png", "image/png", WIDE);
  await expect(slot(page, "yonsei", "doc").locator(".chip", { hasText: "올림" })).toBeVisible();
  const fresh = await browser.newPage();
  await prepare(fresh);
  await fresh.goto("/");
  const logos = fresh.locator(".gate-logos img.brand-doc");
  await expect(logos).toHaveCount(2);
  const boxes = await logos.evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { mid: r.top + r.height / 2, h: r.height, w: r.width }; }));
  expect(Math.abs(boxes[0].mid - boxes[1].mid)).toBeLessThan(1); // 나란히(한 줄, 가운데 맞춤)
  for (const b of boxes) { expect(b.h).toBeLessThanOrEqual(64.5); expect(b.w).toBeLessThanOrEqual(220.5); }
  await shot(fresh, "lg_로그인_두로고");
  await fresh.close();
});

test("로그인 없이 brandGet: 로그인 화면 자리(doc)의 로고 칸(작업공간 id·자리·판·종류·가로·세로·내용)만", async ({ request }) => {
  const j = await (await request.post(API, { headers: { origin: WEB }, data: { action: "brandGet" } })).json();
  expect(Object.keys(j).sort()).toEqual(["items", "ok"]);
  expect(j.items.map((x: { slot: string }) => x.slot), "로그인 없이는 로그인 화면 자리만(위 띠·탭 그림은 로그인 뒤, #158 검수 낮음 1)").toEqual(["doc", "doc"]);
  for (const it of j.items) expect(Object.keys(it).sort()).toEqual(["b64", "h", "mime", "slot", "v", "w", "ws"]);
  expect(JSON.stringify(j)).not.toContain("owner@test.kr");
});

test("삭제하면 기본으로 돌아감(작업공간 A 위 띠는 기본 그림) · 원장 아닌 계정은 관리 설정에 못 들어감", async ({ page, browser }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  await slot(page, "weiz", "top").getByRole("button", { name: "삭제" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await expect(slot(page, "weiz", "top").locator(".chip", { hasText: "기본 그림" })).toBeVisible();
  await expect(page.locator(".top .logo i")).toHaveCount(0);
  await expect(page.locator(".top .logo img.brand-top")).toHaveAttribute("src", /brand\/a-mark-h40\.png$/);
  const other = await browser.newPage();
  await prepare(other);
  await other.goto("/");
  await loginAs(other, "brand-t@test.kr", "가상선생");
  await other.goto("/#/weiz/admin/settings");
  await expect(other.locator(".brand-slot")).toHaveCount(0);
  await other.close();
});

// 성적표 배너(0036): 다른 로고와 같은 올리기·삭제 · 미리 보기 · 삭제 창은 '배너를 붙이지 않음' · 다른 자리는 그대로(위 띠·탭 그림 바뀌지 않음)
test("성적표 배너: 올리기 → 미리 보기 · 위 띠는 그대로 · 삭제하면 '없음'", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  const topBefore = await page.locator(".top .logo").innerHTML();
  await put(page, "weiz", "banner", "wide.png", "image/png", WIDE);
  const b = slot(page, "weiz", "banner");
  await expect(b.locator(".chip", { hasText: "올림" })).toBeVisible();
  await expect(b.locator(".bpv-banner img")).toHaveCount(1);
  expect(await page.locator(".top .logo").innerHTML(), "위 띠 로고는 배너 때문에 바뀌지 않음").toBe(topBefore);
  await expect(slot(page, "yonsei", "banner").locator(".chip", { hasText: "없음" })).toBeVisible();
  await shot(page, "lg_성적표배너_1440");
  await b.getByRole("button", { name: "삭제" }).click();
  await expect(page.locator("dialog[open]")).toContainText("성적표에 배너를 붙이지 않습니다");
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await expect(b.locator(".chip", { hasText: "없음" })).toBeVisible();
  await expect(b.locator(".bpv-banner img")).toHaveCount(0);
});

// 센터별 출력물 로고(항목 117 총괄 결정 2, 0029): 큰 로고 아래 센터마다 올리기·삭제·미리 보기. 없으면 큰 로고(공통)를 씀.
test("센터별 출력물 로고: 없으면 큰 로고 씀 · 센터에 올리면 그 센터만 올림 · 삭제하면 다시 큰 로고", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  const cs = page.locator('.brand-ws[data-ws="weiz"] .brand-centers .brand-cslot');
  await expect(cs.first()).toBeVisible();
  const n = await cs.count();
  expect(n, "작업공간 A 의 시험 센터 수만큼").toBeGreaterThan(1);
  await expect(cs.locator(".chip", { hasText: "공통 로고 씀" }), "앞 시험에서 올린 큰 로고(공통)를 씀").toHaveCount(n);
  await expect(cs.locator("img.brand-inherit")).toHaveCount(n);
  await expect(page.locator(".brand-slot"), "기존 자리 수는 그대로").toHaveCount(8);
  const sent: { center?: number; slot?: string }[] = [];
  page.on("request", (r) => { const j = r.postDataJSON?.() as { action?: string; center?: number; slot?: string } | null; if (j?.action === "brandSave") sent.push({ center: j.center, slot: j.slot }); });
  const one = cs.first(), cid = Number(await one.getAttribute("data-center"));
  await one.locator("input[type=file]").setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: WIDE });
  await expect(one.locator(".chip", { hasText: "올림" })).toBeVisible();
  expect(sent).toEqual([{ center: cid, slot: "doc" }]);
  await expect(one.locator("img.brand-doc:not(.brand-inherit)")).toBeVisible();
  await expect(cs.locator(".chip", { hasText: "공통 로고 씀" }), "다른 센터는 그대로").toHaveCount(n - 1);
  await expect(slot(page, "weiz", "doc").locator(".chip", { hasText: "올림" }), "큰 로고는 그대로").toBeVisible();
  await shot(page, "lg_센터로고_1440");
  await page.reload();
  await expect(cs.first().locator(".chip", { hasText: "올림" }), "새로 고쳐도 그대로").toBeVisible();
  await cs.first().getByRole("button", { name: "삭제" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await expect(cs.locator(".chip", { hasText: "공통 로고 씀" })).toHaveCount(n);
  await expect(slot(page, "weiz", "doc").locator(".chip", { hasText: "올림" })).toBeVisible();
});

// #181 검수 2: 받기가 겹칠 때 먼저 보낸 것의 늦은 답이 새 결과를 덮지 않는다 — 화면을 열 때의 받기를 늦춰 두고, 그사이 센터에 올린 뒤(올린 뒤 받기는 바로),
//   늦은 답이 다 온 다음에도 그 센터는 '올림' 그대로
test("겹친 받기: 먼저 보낸 받기의 늦은 답이 방금 올린 센터 로고를 덮지 않음", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  const cs = page.locator('.brand-ws[data-ws="weiz"] .brand-centers .brand-cslot');
  await expect(cs.first()).toBeVisible();
  let hold = true, sent = 0, got = 0;
  const late: Promise<unknown>[] = [];
  const isGet = (r: import("@playwright/test").Request) => (r.postData() ?? "").includes('"brandGet"');
  page.on("request", (r) => { if (isGet(r)) sent++; });
  page.on("requestfinished", (r) => { if (isGet(r)) got++; });
  await page.route(API, async (r) => {
    if (hold && (r.request().postData() ?? "").includes('"brandGet"')) {
      // 서버에는 바로 보내 그때(올리기 전)의 답을 받아 두고, 화면에는 6초 늦게 건넨다 — 먼저 보낸 받기의 늦은 답
      const p = r.fetch().then(async (res) => { await new Promise((ok) => setTimeout(ok, 6000)); await r.fulfill({ response: res }); });
      late.push(p);
      return p;
    }
    return r.continue();
  });
  await page.reload(); // 여는 때의 받기(들)는 늦게 온다
  await expect(cs.first()).toBeVisible();
  await expect.poll(() => late.length, "여는 때의 받기가 붙잡혀 있음").toBeGreaterThan(0);
  hold = false;
  const one = cs.nth(1);
  await one.locator("input[type=file]").setInputFiles({ name: "tall.png", mimeType: "image/png", buffer: TALL });
  await expect(one.locator(".chip", { hasText: "올림" })).toBeVisible();
  const n = late.length;
  await Promise.all(late);
  await expect.poll(() => got - sent, "보낸 받기의 답이 모두 옴").toBe(0);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))); // 답을 반영해 다시 그릴 틈
  await expect(one.locator(".chip", { hasText: "올림" }), `늦은 답 ${n}개가 온 뒤에도 그대로`).toBeVisible();
  await expect(one.locator("img.brand-doc:not(.brand-inherit)")).toBeVisible();
  await page.unroute(API);
  await one.getByRole("button", { name: "삭제" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await expect(one.locator(".chip", { hasText: "올림" })).toHaveCount(0);
});

// #181 검수 5: 지난 센터(운영 중이 아님)는 접힌 '지난 센터' 묶음 — 거기서도 올리기·삭제(옛 결과표처럼 지난 센터 학생에게도 센터 로고)
test("지난 센터: 접힌 묶음에서 로고 올리기·삭제", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/admin/settings");
  const past = page.locator('.brand-ws[data-ws="weiz"] .brand-past');
  sql("insert into org.centers (workspace_id, name, kind) values ('weiz', '가상지난센터', 'past') on conflict (workspace_id, name) do nothing");
  await page.reload();
  await expect(past).toHaveCount(1);
  await expect(past.locator("summary")).toContainText("지난 센터");
  await expect(past).not.toHaveAttribute("open", "");
  await past.locator("summary").click();
  const card = past.locator(".brand-cslot").first();
  await expect(card).toBeVisible();
  await card.locator("input[type=file]").setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: WIDE });
  await expect(card.locator(".chip", { hasText: "올림" })).toBeVisible();
  await shot(page, "lg_지난센터_1440");
  await card.getByRole("button", { name: "삭제" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "삭제" }).click();
  await expect(card.locator(".chip", { hasText: "올림" })).toHaveCount(0);
  sql("delete from org.centers where workspace_id = 'weiz' and name = '가상지난센터'");
});
