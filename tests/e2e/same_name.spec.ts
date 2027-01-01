// 이름이 같은 학생 둘을 화면마다 번호로 가를 수 있는지 실제로 눌러 본다(틀24). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { seedReport } from "./report_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
/** 고치기 전 사진(BEFORE=1)에서는 틀린 곳마다 오래 기다리지 않는다 */
const SOFT = { timeout: process.env.BEFORE ? 1_000 : 45_000 };
const c = (page: Page, action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const m = await q("classMeta");
  S.course = m.courses[0].id;
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2");
  [S.c1, S.c2] = m.classes.map((k: J) => k.id); S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  // 같은 이름 두 쌍(가1반) — 가상동명 = 학교 · 센터까지 같음(번호로만 갈림), 가상한이름 = 학교가 다름(번호 없음). 점수는 낮게(관리 대상에 오르게)
  S.twin = [];
  const cen = (me.centers as J[]).filter((x) => x.workspace_id === S.wsA).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  S.cen = [cen[0].name, cen[1].name];
  const t = await q("classTerm", { term_id: S.term });
  const s1 = t.sessions.filter((x: J) => x.cells.some((y: J) => y.class_id === S.c1 && y.subject_id === S.alg))[0];
  for (const [no, body] of [[1, { name: "가상동명", name_no: 1 }], [2, { name: "가상동명", name_no: 2 }], [3, { name: "가상한이름", school_name: "가상갑중학교" }], [4, { name: "가상한이름", school_name: "가상을중학교" }],
    // 학교까지 같고 센터만 다른 두 학생
    [5, { name: "가상센터쌍", school_name: "가상병중학교", center_id: cen[0].id }], [6, { name: "가상센터쌍", school_name: "가상병중학교", center_id: cen[1].id }]] as [number, J][]) {
    const id = (await q("studentSave", body)).id;
    await q("rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = (await q("rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === id);
    await q("rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.c1 });
    await q("recordsPaste", { session_id: s1.id, class_id: S.c1, field: "test", rows: [{ student_id: id, value: no }] });
    await q("recordsPaste", { session_id: s1.id, class_id: S.c1, field: "att", rows: [{ student_id: id, value: "출석" }] });
    S.twin.push(id);
  }
  // 모의고사 첫 회 점수도 넣는다(반 평균 가까이 — 많이 낮으면 관리 대상에 모의고사 경보 줄이 더 생긴다) — 볼 자료가 없는 학생은 리포트가 없어 발송 기록에 [보낸 날] 칸이 없다
  const aid = (await q("evalRounds", { term_id: S.term })).rounds.find((r: J) => r.no === 1).assessment_id;
  const g = await q("mockTakerAdd", { id: aid, student_ids: S.twin });
  await q("mockPaste", { id: aid, cells: g.takers.filter((t: J) => S.twin.includes(t.student_id)).flatMap((t: J) => [["math", 50], ["sci", 60]].map(([k, value]) => ({ attempt_id: t.id, item_id: g.items[k][0].id, value, from: null }))) });
  S.rep = await seedReport(q, S.term, { name: "같은 이름" }); // 리포트의 학생은 만들 때 정해지므로 학생을 다 넣은 뒤에 만든다
});

async function open(page: Page, path: string, email = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await expect(page.locator(".loading, main.main[aria-busy=true], main.main[data-net], .net-bar")).toHaveCount(0, { timeout: 30_000 }); // 다 그린 뒤 찍음
    await page.screenshot({ path: `test-results/shots/same_name/${n}_${w}.png` });
  }
};
const dlg = (page: Page) => page.locator("dialog[open]").last();

/** 구별돼 보여야 하는 글: [둘째 번호, 학교 갑, 학교 을, 첫째 번호(첫째에도 붙인다 — 총괄 12-28)] */
// 학교 이름은 서버가 저장할 때 줄인다(가상갑중학교 → 가상갑중)
const WANT = ["가상동명 (2)", "가상한이름 (가상갑중)", "가상한이름 (가상을중)", "가상동명 (1)"];

/** '학교' 칸: 머리글 하나 · 이름이 같은 줄마다 학교가 맞음 · 학교까지 같으면 이름 뒤 센터 · 번호로 갈림. 이름 → [이름 칸 글, 학교 칸 글] */
async function cols(page: Page, name: string): Promise<void> {
  const tb = page.locator("main table").first();
  await expect(tb.locator("thead th", { hasText: /^학교/ }), `${name}: 학교 칸 하나`).toHaveCount(1);
  const got = await tb.locator("tbody tr", { hasText: /가상(동명|한이름|센터쌍)/ }).evaluateAll((l) => l.map((x) => { const td = x.querySelector("[data-school]")!; return [[...x.children].find((y) => /가상(동명|한이름|센터쌍)/.test(y.textContent!))!.textContent!, td.textContent!].map((y) => y.replace(/\s+/g, " ").trim()).join(" / "); }).sort());
  // 관리 대상은 한 학생이 까닭마다 여러 줄이고 하위 다섯 명만 나오므로(가1반은 여섯 쌍 가운데 일부) 같은 줄은 하나로 치고, 나온 것이 모두 맞는지 봄
  if (name.includes("관리대상")) {
    const all = ["가상동명 (1) / -", "가상동명 (2) / -", "가상한이름 / 가상갑중", "가상한이름 / 가상을중", ...S.cen.map((x: string) => `가상센터쌍 (${x}) / 가상병중`)];
    expect.soft(got.filter((x) => !all.includes(x)), `${name}: 이름 칸에 학교가 없음`).toEqual([]);
    for (const x of all.slice(0, 4)) expect.soft(got, name).toContain(x);
    return;
  }
  expect.soft(got, name).toEqual(["가상동명 (1) / -", "가상동명 (2) / -", "가상한이름 / 가상갑중", "가상한이름 / 가상을중", ...S.cen.map((x: string) => `가상센터쌍 (${x}) / 가상병중`)].sort());
}
/** 줄 수(글이 몇 줄로 꺾였나) · 상자 밖으로 나간 폭 */
const fit = (page: Page) => page.locator("main table").first().evaluate((t) => {
  const lines = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); const s: number[] = []; for (const q of g.getClientRects()) if (q.width && !s.some((y) => Math.abs(y - q.top) < 8)) s.push(q.top); return s.length; };
  const box = t.closest<HTMLElement>(".tbox")!;
  return { over: box.scrollWidth - box.clientWidth, cut: [...t.querySelectorAll<HTMLElement>("th,td")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.innerText.trim().slice(0, 20)), school: Math.max(...[...t.querySelectorAll("[data-school]")].map(lines)), short: [...t.querySelectorAll("[data-school]")].filter((x) => x.textContent!.trim().length <= 7 && lines(x) > 1).map((x) => x.textContent!.trim()) };
});

/** 가상한이름 둘째의 학교를 바꾼다. 시험마다 처음 학교로 되돌린다 — 긴 이름이 남으면 다음 시험의 첫 번이 늘 틀렸다(다시 돌 때만 자료를 새로 넣어 통과) */
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const school = (n: string) => sql(`update people.students set school_name = '${n}' where id = '${S.twin[3]}'`);
test.afterEach(() => { school("가상을중"); sql("delete from class.incidents where body like '가상 특이사항 _ 수업 뒤%'"); }); // 학교 칸 시험이 넣은 특이사항도 지움

test("학교 칸: 정렬 · 엑셀 · 긴 학교 이름 · 좁은 화면 카드", async ({ page }) => {
  const main = page.locator("main"), w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "1주" && x.category === "수학");
  const P: [string, string][] = [["주간기록", `week/now/${S.c1}/${S.alg}/${w.id}`], ["항목별", `week/item/${S.c1}/${S.alg}/att`], ["합친석차", `rank/${S.c1}`], ["리포트목록", `report/${S.c1}/${S.rep}`]];
  await open(page, `class/${S.term}/rank/${S.c1}`);
  const schools = async () => (await main.locator("tbody [data-school]").allInnerTexts()).map((x) => x.trim());
  // 정렬: 학교 이름 차례 · 한 번 더 누르면 거꾸로 · 학교가 빈 학생은 늘 아래
  for (const [, path] of P) {
    await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
    await expect(main.locator("tr", { hasText: "가상한이름" })).toHaveCount(2);
    for (const desc of [false, true]) {
      await main.locator("thead th", { hasText: /^학교/ }).click();
      await expect(main.locator("thead th", { hasText: /^학교/ })).toContainText(desc ? "▼" : "▲");
      // 리포트 목록은 리포트가 있는 줄이 먼저(전부터 있던 차례) — 두 묶음을 따로 견줌
      const all = await main.locator("tbody tr").evaluateAll((l) => l.map((x) => [x.closest(".rp-list") && !x.querySelector("button.pv-open") ? "뒤" : "앞", x.querySelector("[data-school]")!.textContent!.trim()]));
      expect(new Set(all.map((x) => x[1])).size, path).toBeGreaterThan(3);
      for (const g of ["앞", "뒤"]) {
        const got = all.filter((x) => x[0] === g).map((x) => x[1]), full = got.filter((x) => x !== "-").sort((x, y) => (desc ? -1 : 1) * x.localeCompare(y, "ko"));
        expect(got, `${path} ${g}`).toEqual([...full, ...got.filter((x) => x === "-")]);
      }
    }
  }
  // 주간 입력을 학교 거꾸로 둔 채 [엑셀에서 붙여넣기]: 미리 보기의 줄 차례 = 표에 보이는 차례(다른 학생 줄에 들어가지 않게)
  await page.goto(`/#/${S.wsA}/class/${S.term}/${P[0][1]}`);
  const kid = (x: string) => x.replace(/\s+/g, " ").trim();
  await expect(main.locator("thead th", { hasText: /^학교/ })).toContainText("▼");
  const seen = (await main.locator("tbody td.fx").allInnerTexts()).map(kid), sc = await schools();
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  await dlg(page).getByLabel("붙여넣을 내용").fill(seen.map(() => "A").join("\n"));
  const pv = (await dlg(page).getByRole("table", { name: "넣기 전 미리 보기" }).locator("tbody td:nth-child(2)").allInnerTexts()).map(kid);
  expect(pv.length).toBe(seen.length);
  for (const [i, x] of pv.entries()) { // 미리 보기의 이름은 학교까지 한 글
    expect(x.startsWith(seen[i].replace(/ \(.*$/, "")), `${i + 1}째 줄 ${x} = ${seen[i]}`).toBe(true);
    if (x.startsWith("가상한이름")) expect(x).toContain(sc[i]);
  }
  await dlg(page).getByRole("button", { name: "닫기" }).last().click();
  const drop = page.getByRole("button", { name: /버리|닫기|나가기/ });
  if (await page.locator("dialog[open]").count()) await drop.last().click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await main.locator("thead th", { hasText: /^학생/ }).click();
  // 엑셀: '학교' 칸이 이름 옆에, 화면과 같은 줄 차례
  await page.goto(`/#/${S.wsA}/class/${S.term}/${P[2][1]}`);
  await expect(main.locator("tr", { hasText: "가상한이름" })).toHaveCount(2);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const rows = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows as unknown[][];
  expect(rows[0].slice(0, 4)).toEqual(["석차", "이름", "학교", "반"]);
  expect(rows.slice(1).map((x) => String(x[2] ?? "") || "-")).toEqual(await schools());
  expect(rows.slice(1).filter((x) => String(x[1]).startsWith("가상센터쌍")).map((x) => `${x[1]} ${x[2]}`).sort()).toEqual(S.cen.map((x: string) => `가상센터쌍 (${x}) 가상병중`).sort());
  // 긴 학교 이름: 칸 안에서 두 줄까지, 옆 칸을 덮거나 표가 넘치지 않음
  school("가상한빛대학교사범대학부속중");
  await page.reload(); // 바꾼 학교 이름을 한 번만 새로 받는다
  await expect(main.locator("[data-school]", { hasText: "가상한빛" })).toHaveCount(1);
  for (const [n, path] of P) {
    await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
    await expect(main.locator("[data-school]", { hasText: "가상한빛" })).toHaveCount(1);
    // 이름이 같은 줄은 어느 화면에서나 학교 → 센터 차례(합친 석차는 석차 차례라 뺌)
    if (n !== "합친석차") {
      expect.soft(await main.locator("tbody tr", { hasText: "가상한이름" }).locator("[data-school]").allInnerTexts(), `${n}: 같은 이름 차례`).toEqual(["가상갑중", "가상한빛대학교사범대학부속중"]);
      const pair = await main.locator("tbody tr", { hasText: "가상센터쌍" }).allInnerTexts(), cs = [...S.cen].sort((p: string, q: string) => p.localeCompare(q, "ko"));
      expect.soft(pair.map((x) => cs.findIndex((y) => x.includes(`(${y})`))), `${n}: 센터만 다른 두 줄 차례`).toEqual([0, 1]);
    }
    for (const width of [1280, 1707]) {
      await page.setViewportSize({ width, height: 897 });
      await page.waitForTimeout(500);
      const m = await fit(page);
      console.log("학교 칸", n, width, JSON.stringify(m));
      expect.soft(m.school, `${n} ${width}: 학교는 두 줄까지`).toBeLessThanOrEqual(2);
      expect.soft(m.short, `${n} ${width}: 짧은 학교 이름은 한 줄`).toEqual([]);
      expect.soft(m.cut, `${n} ${width}: 칸 밖으로 나간 글`).toEqual([]);
      if (n !== "항목별") expect.soft(m.over, `${n} ${width}: 표가 상자 안`).toBeLessThanOrEqual(1);
    }
    await shot(page, `8_긴학교_${n}`);
    // 브라우저 인쇄에도 학교 칸이 나옴
    await page.emulateMedia({ media: "print" });
    await expect.soft(main.locator("[data-school]", { hasText: "가상한빛" }), `${n}: 인쇄`).toBeVisible();
    await page.emulateMedia({ media: "screen" });
  }
  // 좁은 화면: 처음 보기는 항목 하나씩 반 전체(항목 218) — 줄마다 이름 옆에 학교, 학교까지 같으면 센터. [한 명씩 넣기]의 카드도 같다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/${S.wsA}/class/${S.term}/${P[0][1]}`);
  await page.reload();
  const li = main.locator(".wkp-list li");
  await expect(li.filter({ hasText: "가상센터쌍" })).toHaveCount(2);
  for (const x of S.cen) await expect(li.filter({ hasText: "가상센터쌍" }).filter({ hasText: `(${x})` })).toContainText("가상병중");
  await expect(li.filter({ hasText: "가상한이름" }).first()).toContainText("가상갑중");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "한 명씩 넣기" }).click();
  const card = main.getByRole("listitem");
  await expect(card.filter({ hasText: "가상센터쌍" })).toHaveCount(2);
  for (const x of S.cen) await expect(card.locator(".ch", { hasText: `(${x})` }).filter({ hasText: "가상센터쌍" })).toContainText("가상병중");
  await expect(card.locator(".ch", { hasText: "가상한이름" }).first()).toContainText("가상갑중");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await card.filter({ hasText: "가상한이름" }).last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/shots/same_name/9_좁은화면_카드.png" });
});

test("학교 칸: 관리 대상 · 반 명단 · 담임 목록 · 특이사항 · 발송 기록 — 긴 학교 이름 · 좁은 화면 카드", async ({ page }) => {
  const main = page.locator("main"), LONG = "가상한빛대학교사범대학부속중";
  school(LONG);
  for (const [i, id] of (S.twin as string[]).entries()) await c(page, "incidentSave", { course_id: S.course, client_key: crypto.randomUUID(), on_date: "2026-12-01", kind: "기타", level: "normal", class_id: S.c1, student_id: id, body: `가상 특이사항 ${i + 1} 수업 뒤 상담을 했습니다.` });
  await open(page, `class/${S.term}/care/class/${S.c1}?f=all`);
  const T: [string, string, string][] = [["관리대상", `care/class/${S.c1}?f=all`, "학생"], ["반명단", `dash/${S.c1}`, "이름"], ["담임목록", "roster/homeroom", "학생"], ["특이사항", "incidents", "학생"],
    ["리포트발송기록", `reportsend/${S.c1}/${S.rep}`, "학생"], ["안내장발송기록", `letter/sends/${S.c1}`, "학생"]];
  for (const [n, path, head] of T) {
    await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
    const tb = main.locator("table").first(), rows = tb.locator("tbody tr", { hasText: "가상한이름" });
    await expect(rows.first()).toBeVisible();
    for (const width of [1280, 1707]) {
      await page.setViewportSize({ width, height: 897 });
      await page.waitForTimeout(400);
      const w = await tb.locator("thead th").evaluateAll((l) => l.map((x) => `${x.textContent!.trim()} ${Math.round(x.getBoundingClientRect().width)}`)), m = await fit(page);
      console.log("칸 폭", n, width, w.join(" · "), JSON.stringify(m));
      await rows.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/shots/same_name/10_긴학교_${n}_${width}.png` });
      if (process.env.BEFORE) continue;
      expect.soft([1, 2], `${n} ${width}: 학교는 한 줄이나 두 줄`).toContain(m.school); // 학교 칸을 못 찾으면(−∞) 틀림
      expect.soft(m.short, `${n} ${width}: 짧은 학교 이름은 한 줄`).toEqual([]);
      expect.soft(m.cut, `${n} ${width}: 칸 밖으로 나간 글`).toEqual([]);
      expect.soft(m.over, `${n} ${width}: 표가 상자 안`).toBeLessThanOrEqual(1);
    }
    // 이름 칸에는 이름만, 학교는 바로 오른쪽 칸
    const hd = (await tb.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim()), i = hd.indexOf(head);
    expect.soft(hd[i + 1], `${n}: 이름 바로 옆이 학교 칸`).toBe("학교");
    const got = await rows.evaluateAll((l, k) => l.map((x) => [x.children[k], x.children[k + 1]].map((y) => y.textContent!.replace(/\s+/g, " ").trim()).join(" / ")), i);
    expect.soft([...new Set(got)].sort(), n).toEqual(["가상한이름 / 가상갑중", `가상한이름 / ${LONG}`].sort());
    expect.soft(await tb.locator("tbody tr", { hasText: "가상동명" }).evaluateAll((l, k) => [...new Set(l.map((x) => x.children[k].textContent!.replace(/\s+/g, " ").trim()))].sort(), i), `${n}: 학교까지 같으면 번호`).toEqual(["가상동명 (1)", "가상동명 (2)"]);
  }
  // 반 명단: 학교 차례 정렬(빈 학교는 늘 아래) · 엑셀에도 학교 칸
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.c1}`);
  const ev = main.locator("table.ev");
  await expect(ev.locator("tbody tr", { hasText: "가상한이름" })).toHaveCount(2);
  for (const desc of [false, true]) {
    await ev.locator("thead th", { hasText: /^학교/ }).click(SOFT);
    await expect(ev.locator("thead th", { hasText: /^학교/ })).toContainText(desc ? "▼" : "▲");
    const L = await ev.locator("tbody tr").evaluateAll((l) => l.filter((x) => !x.textContent!.includes("기록 없음")).map((x) => x.querySelector("[data-school]")!.textContent!.trim())), full = L.filter((x) => x !== "-");
    expect(L).toEqual([...[...full].sort((x, y) => (desc ? -1 : 1) * x.localeCompare(y, "ko")), ...L.filter((x) => x === "-")]);
  }
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const xl = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows as unknown[][];
  expect(xl[0].slice(0, 3)).toEqual(["석차", "이름", "학교"]);
  expect(xl.slice(1).filter((x) => x[1] === "가상한이름").map((x) => x[2]).sort()).toEqual(["가상갑중", LONG].sort());
  // 읽어 주는 이름(기록 창 제목)은 학교까지
  await page.goto(`/#/${S.wsA}/class/${S.term}/${T[0][1]}`);
  await main.locator(`tr[data-sid="${S.twin[3]}"]`).first().getByRole("button", { name: "조치 기록 쓰기" }).click();
  await expect(dlg(page)).toHaveAttribute("aria-label", `조치 기록 — 가상한이름 (${LONG})`);
  await dlg(page).getByRole("button", { name: "취소" }).click();
  // 좁은 화면 카드(관리 대상 · 반 명단): 이름 옆에 학교
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [n, path] of T.slice(0, 2)) {
    await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
    const card = main.locator(`[role=listitem][data-sid="${S.twin[3]}"]`).first();
    await expect(card.locator(".ch .note").first()).toContainText(LONG);
    await expect(card.locator(".ch b")).toHaveText(/가상한이름$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), n).toBeLessThanOrEqual(0);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/shots/same_name/11_좁은화면_${n}.png` });
  }
});

test("24 같은 이름: 주간 기록 · 합친 석차 · 반 명단 · 관리 대상 · 리포트 목록 · 발송 기록 · 특이사항 쓰기에서 학교나 번호로 갈림", async ({ page }) => {
  const main = page.locator("main");
  let LOOK = "";
  /** col = '학교' 칸이 따로 있는 표(구별 글에는 학교를 빼고 번호 · 센터만) */
  const see = async (name: string, ready: ReturnType<Page["locator"]>, col = false, box = main) => {
    await expect(ready.first()).toBeVisible();
    await shot(page, name);
    if (!col) for (const w of WANT) await expect.soft(box, `${name}: ${w}`).toContainText(w, SOFT);
    if (col && !process.env.BEFORE) await cols(page, name);
    // 구별 글의 꼴은 화면마다 하나(주간 기록과 같게): 이름 링크 밖 · 작은 회색 보통 글
    if (process.env.BEFORE) return;
    const tags = await box.locator("[data-name-tag]:visible").evaluateAll((l) => l.map((x) => { const v = getComputedStyle(x); return { t: x.textContent!.trim(), look: `${v.color} ${v.fontWeight} ${v.fontSize}`, link: !!x.closest("a") }; }));
    for (const t of ["(1)", "(2)", ...(col ? (name.includes("관리대상") ? [] : S.cen.map((x: string) => `(${x})`)) : ["(가상갑중)", "(가상을중)"])]) expect.soft(tags.map((x) => x.t), `${name}: 구별 글 ${t}`).toContain(t);
    LOOK ||= tags[0]?.look ?? "";
    expect.soft(tags.filter((x) => x.link || x.look !== LOOK), `${name}: 주간 기록과 같은 꼴(${LOOK})`).toEqual([]);
  };
  const w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "1주" && x.category === "수학");
  await open(page, `class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`);
  await see("1_주간기록", main.locator("tr", { hasText: "가상한이름" }), true);
  // 점수 칸의 이름(읽어 주는 이름)도 갈림 — 다른 학생 줄에 넣지 않게
  for (const x of WANT) await expect.soft(page.getByLabel(`${x} 출결`, { exact: true })).toHaveCount(1, SOFT);
  await page.goto(`/#/${S.wsA}/class/${S.term}/rank/${S.c1}`);
  await see("2_합친석차", main.locator("tr", { hasText: "가상한이름" }), true);
  await page.goto(`/#/${S.wsA}/class/${S.term}/dash/${S.c1}`);
  await see("3_반명단", main.getByText(/^가상한이름/), true);
  await page.goto(`/#/${S.wsA}/class/${S.term}/care/class/${S.c1}`);
  await see("4_관리대상", main.locator(`tr[data-sid="${S.twin[1]}"]`), true);
  await page.goto(`/#/${S.wsA}/class/${S.term}/report/${S.c1}/${S.rep}`);
  await see("5_리포트목록", main.locator(`tr[data-stu="${S.twin[1]}"]`), true);
  await expect.soft(main.locator(`tr[data-stu="${S.twin[0]}"]`), "첫째").toContainText("가상동명 (1)", SOFT);
  await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
  await see("5_1_학생반편성", main.locator("tr", { hasText: "가상한이름" }), true);
  // 발송 기록: 표의 이름 · 보낸 날 칸은 갈리고, 학부모께 가는 안내 문구에는 이름만
  await page.goto(`/#/${S.wsA}/class/${S.term}/reportsend/${S.c1}/${S.rep}`);
  await see("5_2_발송기록", main.locator("tr", { hasText: "가상한이름" }), true);
  for (const x of WANT) await expect.soft(page.getByLabel(`${x} 보낸 날`, { exact: true })).toHaveCount(1, SOFT);
  await expect.soft(main.locator(".snd-guide textarea").first()).toHaveValue(/가상/, SOFT);
  for (const t of await main.locator(".snd-guide textarea").evaluateAll((l) => l.map((e) => (e as HTMLTextAreaElement).value))) expect.soft(t, "안내 문구에는 구별 글이 없음").not.toMatch(/가상동명 \(|가상한이름 \(/);
  await page.goto(`/#/${S.wsA}/class/${S.term}/incidents`);
  await page.getByRole("button", { name: /특이사항 쓰기/ }).first().click();
  const pick = dlg(page).locator("label.fld").filter({ has: page.getByText("학생", { exact: true }) }).locator("select");
  await expect(pick.locator("option", { hasText: "가상한이름" })).toHaveCount(2);
  for (const x of WANT) await expect.soft(pick.locator("option", { hasText: x })).toHaveCount(1, SOFT);
  await pick.selectOption(S.twin[3]);
  await dlg(page).getByLabel("내용", { exact: true }).fill("가상 특이사항");
  await shot(page, "6_보고쓰기");
  await dlg(page).getByRole("button", { name: "특이사항 쓰기", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.reload();
  await expect(main.locator("tr", { hasText: "가상한이름" })).toBeVisible();
  await shot(page, "7_특이사항");
  await expect(main.locator("tr", { hasText: "가상한이름" })).toContainText("가상을중");
  if (!process.env.BEFORE) await expect(main.locator("[data-name-tag]", { hasText: "가상" }), "이름 칸에 학교가 없음").toHaveCount(0);
});

test("학생 화면 왼쪽 명단: 실전특강에서 학생을 열면 이름이 같은 학생이 학교나 번호로 갈리고, 누른 학생이 열림", async ({ page }) => {
  const w = (await c(page, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.label === "1주" && x.category === "수학");
  const rail = page.getByRole("navigation", { name: "학생 명단", exact: true }).locator("a.item.stu");
  await open(page, `class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`);
  for (const [n, from] of [["주간기록", `class/${S.term}/week/now/${S.c1}/${S.alg}/${w.id}`], ["반편성", `class/${S.term}/roster`], ["관리대상", `class/${S.term}/care/class/${S.c1}`]]) {
    await page.goto(`/#/${S.wsA}/${from}`);
    await expect(page.locator("main tr", { hasText: "가상한이름" })).toHaveCount(2);
    await page.evaluate((h) => { location.hash = h; }, `#/${S.wsA}/class/${S.twin[0]}`);
    await expect(rail.filter({ hasText: "가상한이름" })).toHaveCount(2);
    await shot(page, `8_왼쪽명단_${n}`);
    const got = (await rail.allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    for (const x of WANT) expect.soft(got.filter((g) => g === x), `${n}: ${x} — ${got.join(" / ")}`).toHaveLength(1);
    expect.soft(got.filter((g, i) => got.indexOf(g) !== i), `${n}: 글이 같은 줄이 없음`).toEqual([]);
  }
  // 누른 학생이 그 학생 — 학교가 을인 쪽
  await rail.filter({ hasText: "가상을중" }).click();
  await expect(page).toHaveURL(new RegExp(S.twin[3]));
  await expect(rail.filter({ hasText: "가상을중" })).toHaveAttribute("aria-current", "page");
});
