// 5-C 화면 시험: 성적 › 내신 결과 탭 — 통계(담당자별은 관리만), 학교별 추이, 학생별 추이(학교 표 → 한 학생), 우수자 이미지(이름 가림·실제 이름은 관리만),
// 이미지 저장(흰·검은 배경 2장, 파일 이름·PNG 배경색·2배 크기), 사용법 안내. 값 하나하나의 원본 대조는 naesin_compare.spec.ts.
// scores_naesin 영역은 운영에서 꺼져 있고(ready=false) 이 시험에서만 켠다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { expect, test, type APIRequestContext, type Download, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, tab: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/weiz/naesin/${tab}`);
  await page.getByLabel("센터").selectOption({ label: "송도" });
}
/** PNG 의 너비·높이·왼쪽 아래 점 색·가운데 세로줄의 서로 다른 색 수(빈 그림이면 1)(RGBA 8비트, 캔버스가 내는 형식). 검은 배경 종이는 왼쪽 위·오른쪽 아래에 원본의 은은한 빛이 있어 왼쪽 아래를 본다 */
function pngInfo(file: string): { w: number; h: number; rgb: string; colors: number } {
  const b = readFileSync(file);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  const idat: Buffer[] = [];
  for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o), t = b.toString("ascii", o + 4, o + 8); if (t === "IDAT") idat.push(b.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(idat)), st = w * 4;
  let prev = new Uint8Array(st), cur = new Uint8Array(st);
  const seen = new Set<string>();
  for (let y = 0; y < h; y++) { // 줄마다 거르기(filter) 풀기
    const f = raw[y * (st + 1)], row = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1));
    for (let i = 0; i < st; i++) {
      const a = i >= 4 ? cur[i - 4] : 0, b = prev[i], c = i >= 4 ? prev[i - 4] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const add = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      cur[i] = (row[i] + add) & 255;
    }
    seen.add(cur.subarray((w >> 1) * 4, (w >> 1) * 4 + 3).join(","));
    [prev, cur] = [cur, prev];
  }
  return { w, h, colors: seen.size, rgb: "#" + [prev[0], prev[1], prev[2]].map((x) => x.toString(16).padStart(2, "0")).join("") };
}

test("준비: 영역 켜기·계정(관리·열람)·과목·학교·학생·두 학년도 내신 줄", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, role] of [["nr-adm@test.kr", "admin"], ["nr-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role, center_ids: null }] });
  }
  const cid = S.c["weiz:송도"];
  await call(request, S.owner, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '결과중', '중'), ('weiz', ${cid}, '결과고', '고')`);
  const stu: string[] = [];
  for (const n of ["결과가", "결과나", "결과다", "결과라"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: cid })).id);
  const ex = async (y: number, sem: number, per: string) => (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: y, semester: sem, period: per, subject: "수학" })).id;
  const e0 = await ex(year - 1, 2, "기말"), e1 = await ex(year, 1, "중간");
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name) values
    (${e0}, '${stu[0]}', ${cid}, ${sid("결과중")}, '중1', 70, '정상', '담당A'),
    (${e0}, '${stu[1]}', ${cid}, ${sid("결과중")}, '중1', 90, '정상', '담당A'),
    (${e1}, '${stu[0]}', ${cid}, ${sid("결과중")}, '중2', 100, '정상', '담당A'),
    (${e1}, '${stu[1]}', ${cid}, ${sid("결과중")}, '중2', 85, '정상', '담당A'),
    (${e1}, '${stu[2]}', ${cid}, ${sid("결과고")}, '고1', 93.5, '정상', '담당B'),
    (${e1}, '${stu[3]}', ${cid}, ${sid("결과고")}, '고1', 98, '특강신청', '')`);
});

test("통계: 요약·점수 범위(개수)·학교·학년별, 담당자별 표는 관리 권한만", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "stats");
  await expect(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "통계", exact: true })).toBeVisible();
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("통계");
  await expect(main.locator(".kpis")).toContainText("응시 인원 (입력 4명)");
  await expect(main.locator(".kpis")).toContainText("92.8"); // (100+85+93.5)/3, 특강신청 98 은 빠짐
  await expect(main.locator(".nr-legend")).toContainText("90점대 1명");
  await expect(main.getByRole("heading", { name: "담당자별" })).toHaveCount(0);
  await shot(page, "74_내신_통계_열람");
});

test("통계(관리 권한): 담당자별 표가 보임", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "stats");
  const main = page.locator(".main");
  await expect(main.getByRole("heading", { name: "담당자별" })).toBeVisible();
  await expect(main.locator(".card", { hasText: "담당자별" }).locator("tbody tr")).toHaveCount(3);
  await shot(page, "75_내신_통계_관리_담당자별");
});

test("학교별 추이: 두 그래프(평균·90점 이상 비율)와 회차별 표(전 학년도)", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "school");
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("학교별 추이");
  await expect(main.getByRole("img", { name: "추이 그래프" })).toHaveCount(2);
  const rows = main.locator(".card", { hasText: "회차별 표" }).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`${year - 1}학년도 2학기 기말고사`);
  await expect(main.locator(".nr-legend").first()).toContainText("센터 전체");
  await shot(page, "76_내신_학교별추이");
});

test("학생별 추이: 학교를 고르면 학생 표 → 이름을 누르면 한 학생(작년 중1 → 올해 중2 한 줄)", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "student");
  const main = page.locator(".main");
  await expect(main).toContainText("학교를 고르면");
  const sel = page.getByLabel("학교", { exact: true });
  await sel.selectOption((await sel.locator("option", { hasText: "결과중" }).getAttribute("value"))!);
  const t = main.locator("table").first();
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await shot(page, "77_내신_학생별추이_학교표");
  await t.getByText("결과가").click();
  await expect(main.locator(".ch h3")).toHaveText("결과가");
  await expect(main.locator(".card table tbody tr")).toHaveCount(2);
  await expect(main.locator(".card table tbody tr").nth(1)).toContainText("100");
  await page.getByRole("button", { name: "다음 학생" }).click();
  await expect(main.locator(".ch h3")).toHaveText("결과나");
  // 360px 에서 ◀·▶ 단추가 같은 줄에 붙음(검수 낮음-2)
  await page.setViewportSize({ width: 360, height: 800 });
  const [y1, y2] = await Promise.all([
    page.getByRole("button", { name: "앞 학생" }).boundingBox().then((b) => Math.round(b!.y)),
    page.getByRole("button", { name: "다음 학생" }).boundingBox().then((b) => Math.round(b!.y)),
  ]);
  expect(Math.abs(y1 - y2)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 1360, height: 860 });
  await shot(page, "78_내신_학생별추이_한학생");
});

test("우수자 이미지(열람): 이름은 가림, 특강신청 빠짐, 실제 이름 확인 없음", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "honor");
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("우수자 이미지");
  await expect(main.getByLabel("묶음 고등학교")).toBeVisible();
  const paper = main.locator(".hof");
  await expect(paper).toContainText("결O가");
  await expect(paper).toContainText("결O다");
  await expect(paper).not.toContainText("결과가");
  await expect(paper).not.toContainText("결O라"); // 특강신청은 대상 아님
  await expect(main.getByLabel("실제 이름 확인")).toHaveCount(0);
  await shot(page, "79_내신_우수자_열람_이름가림");
});

test("우수자 이미지(관리 권한): 실제 이름 확인(화면만), 배경 보기, 저장 PNG 2장은 늘 이름 가림", async ({ page }) => {
  await open(page, "nr-adm@test.kr", "honor");
  const main = page.locator(".main"), paper = main.locator(".hof");
  await main.getByLabel("실제 이름 확인").check();
  await expect(paper).toContainText("결과가");
  await shot(page, "80_내신_우수자_관리_실제이름");
  await main.getByLabel("실제 이름 확인").check(); // 켠 채로 저장해도 저장 그림은 가림
  await main.getByRole("tab", { name: "흰 배경 보기" }).click();
  await expect(paper).toHaveClass(/light/);
  await shot(page, "81_내신_우수자_흰배경");
  await main.getByRole("tab", { name: "검은 배경 보기" }).click();
  await expect(paper).toHaveClass(/dark/);
  await shot(page, "82_내신_우수자_검은배경");
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  const offText = page.waitForFunction(() => document.querySelector(".nr-off .hof")?.textContent ?? "");
  await main.getByRole("button", { name: "이미지로 저장" }).click();
  await expect.poll(() => got.length, { timeout: 20_000 }).toBe(2);
  const saved = await (await offText).jsonValue();
  expect(saved).toContain("결O가"); // 화면은 실제 이름이어도 저장 그림은 가림
  expect(saved).not.toContain("결과가");
  await expect(paper).toContainText("결과가");
  const base = `${year}학년도_1학기_중간_내신우수_수학`;
  expect(got.map((d) => d.suggestedFilename())).toEqual([`${base}_흰배경.png`, `${base}_검은배경.png`]);
  const box = await paper.boundingBox();
  for (const [d, bg] of [[got[0], "#ffffff"], [got[1], "#0b0f1a"]] as [Download, string][]) {
    const p = `${test.info().outputDir}/${d.suggestedFilename()}`;
    await d.saveAs(p);
    const i = pngInfo(p);
    expect(i.rgb).toBe(bg);
    expect(Math.abs(i.w - Math.ceil(box!.width) * 2)).toBeLessThanOrEqual(2);
    if (shots) await d.saveAs(`${shots}/${d.suggestedFilename().includes("흰") ? "83_내신_우수자_저장_흰배경" : "84_내신_우수자_저장_검은배경"}.png`);
  }
  await expect(page.locator(".nr-off")).toHaveCount(0);
});

test("우수자 이미지(검수 L-2·L-3): 학생 600명이면 캔버스 한도 안으로 여러 쪽 나눠 저장(빈 그림 없음), 긴 학교 이름은 두 줄", async ({ page, request }) => {
  const cid = S.c["weiz:송도"];
  const ex = (await call(request, S.owner, "naesinExamEnsure", { center_id: cid, school_year: year, semester: 1, period: "기말", subject: "수학" })).id;
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '아주긴이름과학예술영재학교', '고')`);
  sql(`insert into assess.attempts (assessment_id, taker_name, taker_no, center_id, school_id, grade_at, score, status, source)
    select ${ex}, '많은' || i, 0, ${cid}, (select id from org.schools where name = case when i <= 30 then '아주긴이름과학예술영재학교' when i > 560 then '결과중' else '결과고' end), case when i > 560 then '중2' else '고1' end, 90 + (i % 11), '정상', 'legacy'
    from generate_series(1, 600) i`);
  await open(page, "nr-adm@test.kr", "honor");
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }).click();
  const main = page.locator(".main"), paper = main.locator(".hof");
  await expect(main.locator(".chip", { hasText: "600명" })).toBeVisible();
  const long = paper.locator(".gr span:first-child", { hasText: "아주긴이름" }).first();
  await expect(long).toBeVisible();
  // 두 단(중2·고등)이라 학교 칸이 좁음: 두 줄로 다 보임(원본은 한 줄 '…'로 잘림), 칸 밖으로 넘치거나 잘리지 않음
  const lh = await long.evaluate((e) => [e.offsetHeight, parseFloat(getComputedStyle(e).lineHeight), e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]);
  expect(lh[0]).toBeGreaterThan(lh[1] * 1.5);
  expect(lh[2]).toBeLessThanOrEqual(1);
  expect(lh[3]).toBeLessThanOrEqual(1);
  await long.scrollIntoViewIfNeeded();
  await shot(page, "86_내신_우수자_긴학교이름_두줄");
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await main.getByRole("button", { name: "이미지로 저장" }).click();
  await expect(main.getByRole("button", { name: "저장 중…" })).toBeVisible(); // 저장하는 동안 단추가 '저장 중…' — 끝날 때까지 기다림
  await expect(main.getByRole("button", { name: "이미지로 저장" })).toBeEnabled({ timeout: 90_000 });
  const msg = (await page.locator(".toast", { hasText: "쪽으로 나눠" }).textContent()) ?? "";
  const [, pg, total] = /(\d+)쪽으로 나눠 .* (\d+)장을/.exec(msg)!.map(Number);
  expect(total).toBe(pg * 2);
  await expect.poll(() => got.length).toBe(total); // 내려받기 알림은 저장이 끝난 뒤 조금 늦게 올 수 있음
  const pages = pg;
  expect(pages).toBeGreaterThanOrEqual(2);
  const base = `${year}학년도_1학기_기말_내신우수_수학`;
  // 내려받기 알림이 오는 순서는 CI 가 바쁘면 바뀔 수 있음 → 빠진 것·이름만 보고 순서는 따지지 않음(배경·사진도 이름으로 고름)
  expect(got.map((d) => d.suggestedFilename()).sort()).toEqual(Array.from({ length: pages }, (_, i) => [`${base}_${i + 1}쪽_흰배경.png`, `${base}_${i + 1}쪽_검은배경.png`]).flat().sort());
  for (const d of got) {
    const name = d.suggestedFilename();
    const p = `${test.info().outputDir}/${name}`;
    await d.saveAs(p);
    const i = pngInfo(p);
    expect(i.rgb).toBe(name.endsWith("_검은배경.png") ? "#0b0f1a" : "#ffffff");
    expect(i.h).toBeLessThanOrEqual(16384);
    expect(i.w * i.h).toBeLessThanOrEqual(16_000_000);
    expect(i.colors, `${name} 빈 그림 아님`).toBeGreaterThan(20);
    if (shots && name === `${base}_1쪽_흰배경.png`) await d.saveAs(`${shots}/87_내신_우수자_600명_1쪽_흰배경.png`);
  }
  await expect(page.locator(".nr-off")).toHaveCount(0);
});

test("서버 오류 때(품질 5-C D2): 알림과 [다시 불러오기]만 — '0명·기록 없음'을 그리지 않음, 다시 불러오면 결과가 나옴", async ({ page }) => {
  let broken = true;
  await page.route("**/api", async (r) => {
    if (!broken || !String(r.request().postData() ?? "").includes("\"naesinQuery\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.", code: "server" } });
  });
  await open(page, "nr-vw@test.kr", "stats");
  const main = page.locator(".main");
  const alert = main.getByRole("alert");
  await expect(alert).toContainText("결과를 불러오지 못했습니다.");
  await expect(alert).toContainText("잠시 뒤 다시 시도해 주세요.");
  await expect(main.locator(".kpis")).toHaveCount(0);
  await expect(main).not.toContainText("응시 인원");
  await shot(page, "88_내신_결과_서버오류");
  // 다른 탭(학교별·학생별 추이)도 같은 모양. 탭을 옮기면 원자료를 다시 받으므로 그 응답(실패)을 기다린 뒤 본다
  const queried = () => page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"naesinQuery\""));
  let q = queried();
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "학교별 추이", exact: true }).click();
  await q;
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main).not.toContainText("기록이 없습니다");
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "학생별 추이", exact: true }).click();
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main.getByLabel("학생 이름 검색")).toHaveCount(0);
  q = queried();
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "통계", exact: true }).click(); // 고른 학년도로 다시 받음 → 또 실패
  await q;
  await expect(main.getByRole("alert")).toContainText("결과를 불러오지 못했습니다.");
  await expect(main.locator(".kpis")).toHaveCount(0);
  broken = false;
  await main.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(main.getByRole("alert")).toHaveCount(0);
  await expect(main.locator(".kpis")).toContainText("응시 인원 (입력 4명)");
  await page.unroute("**/api");
});

test("사용법 안내: 머리 오른쪽 단추로 창이 열림", async ({ page }) => {
  await open(page, "nr-vw@test.kr", "stats");
  await page.getByRole("button", { name: "사용법 안내" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "85_내신_사용법");
});
