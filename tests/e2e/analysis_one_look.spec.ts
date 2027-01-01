// 문항 리포트 · 출제 통계: 화면 · [보기·인쇄] · 저장한 그림이 한 모양(원장님 12-29 "다 따로 노네요").
//   셋의 구역 이름 · 차례 · 항목 · 개수 · % · 조각 색이 같고, 저장한 그림(PNG 2배)은 보기 창의 그 종이와 화소로 견줘 같다. 작업공간 A(수학) · B(영어 고등 = 변형 유무).
//   긴 시험(문항 60 · 긴 총평)은 장마다 같은 머리 · 꼬리(n / 전체)와 표 머리, 문항과 총평이 빠짐없이 한 번씩, 그림은 장마다 하나, PDF 는 같은 장 수.
// 자료는 모두 가상. 사진 · 저장된 파일은 SHOTS_DIR 아래 one_look/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Download, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { near } from "./paper_near";
import { prPhoto } from "./pr_photo";
import { calYear } from "./naesin_year";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial", timeout: 120_000 });
// 저장한 그림과 보기 창의 종이를 화소로 견주므로 둘을 같은 조건으로 그린다: 2배로 찍고, 글자 자리 맞춤(hinting)을 끈다.
//   Linux 의 창 없는 브라우저는 화면 글자의 너비를 정수 화소로 맞추는데 저장한 그림(2배로 늘린 SVG)은 맞추지 않아, 같은 줄이 화면 548 · 그림 536 화소로 달랐다(2배로 찍기만 해서는 그대로). args 는 기본 설정의 것을 갈아 치우므로 회색 다듬기도 함께 적는다
test.use({ viewport: { width: 1707, height: 897 }, deviceScaleFactor: 2, launchOptions: { args: ["--disable-lcd-text", "--font-render-hinting=none"] } });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/one_look`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ scale: "css", path: `${OUT}/${name}.png` }); };
/** PR 사진(docs/화면_기준.md 'PR 사진'). 작업공간 이름은 준비 시험에서 이미 가상 이름 */
const prShot = (page: Page, name: string) => page.screenshot({ scale: "css", path: `${OUT}/../pr/830/${name}.png` });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const year = calYear;
const S: J = {};
const call = (rq: APIRequestContext, ws: string, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, ws);
const url = (ws: string, view: string, g: number, e: string) => `/#/${ws}/naesin/${view}?c=${ws === "weiz" ? S.a : S.b}&y=${year}&s=${encodeURIComponent(ws === "weiz" ? "수학" : "영어")}&l=${encodeURIComponent(ws === "weiz" ? "중" : "고")}&sc=${ws === "weiz" ? S.sm : S.sh}&g=${g}&e=${encodeURIComponent(e)}`;
const LONG = Array.from({ length: 70 }, (_, i) => `${i + 1}. 가상 총평입니다. 앞 단원의 개념을 묻는 문항과 그래프를 읽는 문항이 고르게 나왔고, 서술형은 풀이 과정을 끝까지 적어야 점수를 받을 수 있었습니다.${i % 9 === 8 ? "\n" : ""}`).join("\n");

test("준비: 가상 시험 넷(문항 24 · 문항 2 · 문항 60 과 긴 총평 · 영어 고등)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis');
       update core.workspaces set name = case when id = 'weiz' then '작업공간 A' else '작업공간 B' end;
       update org.centers set aliases = '{}';
       with o as (select id, row_number() over (partition by workspace_id order by sort, id) as r from org.centers) update org.centers c set name = '센터 ' || o.r from o where o.id = c.id`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "weiz", "me")).centers as J[];
  S.a = centers.find((c) => c.workspace_id === "weiz" && c.name === "센터 1")!.id;
  S.b = centers.find((c) => c.workspace_id === "yonsei")!.id;
  await call(request, "weiz", "naesinSubjectSave", { center_id: S.a, name: "수학", layout: "basic", sort: 10 });
  await call(request, "yonsei", "naesinSubjectSave", { center_id: S.b, name: "영어", layout: "english", sort: 10 });
  await call(request, "weiz", "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["특상", "상", "중", "하"] });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.a}, '가상한모양중', '중'), ('yonsei', ${S.b}, '가상한모양고', '고')`);
  const idOf = async (ws: string, name: string) => ((await call(request, ws, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === name)!.id;
  S.sm = await idOf("weiz", "가상한모양중"); S.sh = await idOf("yonsei", "가상한모양고");
  const units = ["수와 식의 계산", "일차부등식", "연립일차방정식", "일차함수와 그래프", "일차함수와 일차방정식의 관계", "삼각형의 성질", "사각형의 성질", "도형의 닮음", "피타고라스 정리", "경우의 수", "확률", "산포도와 상관관계"].map((u) => `[중2] ${u} (22개정)`);
  const math = (n: number) => Array.from({ length: n }, (_, i) => ({ no: i === 1 && n > 20 ? "서답형 1" : String(i + 1), form: ["객관식", "객관식", "서술형", "단답형"][i % 4], qtype: ["계산", "개념 이해", "그래프 해석", "문장제 활용", "추론", "증명", "도형 응용"][(i * 3) % 7],
    unit: units[(i * i + i) % (n > 40 ? 12 : 8)], difficulty: i === 5 ? "" : ["중", "하", "상", "중", "특상", "중", "하", "상"][i % 8], content: `가상 문항 ${i + 1} 의 세부 내용${i % 5 === 2 ? " — 두 직선의 교점과 기울기로 삼각형의 넓이를 구하고 그 과정을 적는 문제(부분 점수 있음)" : ""}` }));
  const base = { school_year: year, semester: 1, base: 0 };
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 2, period: "중간", author: "김T", comment: "기본 개념을 묻는 문항이 많았습니다.\n서술형은 그래프 해석이 갈랐습니다.", questions: math(24) });
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 2, period: "기말", comment: LONG, questions: math(60) });
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 3, period: "중간", comment: "", questions: math(2) });
  // 단원 90 · 유형 14: '그 외' 목록이 여러 장으로 이어지는 시험
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 1, period: "기말", comment: "", questions: Array.from({ length: 130 }, (_, i) => ({ no: String(i + 1), form: "객관식", qtype: `가상 유형 ${i % 14 + 1}`, unit: `[중1] 가상 단원 ${i % 90 + 1} 이름이 조금 긴 단원의 성질과 활용 (22개정)`, difficulty: "중", content: `가상 문항 ${i + 1}` })) });
  await call(request, "yonsei", "anaSave", { ...base, school_id: S.sh, subject: "영어", grade: 2, period: "중간", comment: "변형 지문이 많았습니다.", questions: Array.from({ length: 28 }, (_, i) => ({ no: String(i + 1), form: i % 4 ? "객관식" : "서술형", source: ["교과서", "모의고사", "부교재", "외부 지문"][i % 4], qtype: ["빈칸 추론", "어법", "순서 배열", "주제", "문장 삽입"][i % 5],
    variant: i === 3 ? "" : i % 3 ? "유(변형)" : "무", content: `가상 지문 ${i + 1}` })) });
});

/** 원형 그래프 칸마다: 제목 · 가운데 수 · 항목(이름 · 개수 · % · 색) · 조각 수 · 기준 줄. 원형이 보이지 않으면 던진다 */
const panels = (page: Page, sel: string) => page.locator(sel).evaluateAll((ps) => ps.map((p) => {
  const svg = p.querySelector("svg")!;
  if (svg.getBoundingClientRect().width < 60) throw new Error("원형 그래프가 안 보임");
  return { title: p.querySelector(".rp-sec")!.textContent, sum: svg.querySelector("text")!.textContent,
    items: [...p.querySelectorAll(".lg span")].map((s) => [s.querySelector("em")!.textContent, s.querySelector("b")!.textContent, s.querySelector("small")!.textContent, getComputedStyle(s.querySelector("i")!).backgroundColor]),
    arcs: [...svg.querySelectorAll("g circle")].slice(1).map((c) => getComputedStyle(c).stroke), base: p.querySelector(".rp-base")?.textContent ?? "" };
}));
/** '그 외' 목록: 제목(이어짐 뗌) · 항목(이름 · 개수 · %). 장이 나뉘어도 차례대로 */
const rests = (page: Page, sel: string) => page.locator(`${sel} .rp-rest`).evaluateAll((ps) => ps.flatMap((p) => [...p.querySelectorAll(".rl span")].map((s) => [p.querySelector("h5")!.textContent!.replace(" (이어짐)", ""), ...["em", "b", "small"].map((t) => s.querySelector(t)!.textContent!)])));
const words = (s: string | null) => (s ?? "").replace(/\s+/g, "");
async function openPv(page: Page) {
  await page.locator(".head").getByRole("button", { name: "보기·인쇄", exact: true }).click();
  const pv = page.locator("dialog.pv");
  await expect(pv.locator(".paper").first()).toBeVisible();
  await expect(pv.locator(".paper.over"), "잘린 종이 없음").toHaveCount(0);
  return pv;
}
const closePv = async (page: Page) => { await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click(); await expect(page.locator("dialog.pv")).toHaveCount(0); };
/** 머리의 저장 단추 → 내려받은 파일들(배경을 묻는 창 없이 바로) */
async function save(page: Page, name: string, n: number, keep: string): Promise<Download[]> {
  const got: Download[] = [], on = (d: Download) => { got.push(d); };
  page.on("download", on);
  await page.locator(".head").getByRole("button", { name, exact: true }).click();
  await expect.poll(() => got.length, { timeout: 60_000 }).toBe(n);
  await expect(page.locator("dialog[open]"), "배경을 묻지 않음").toHaveCount(0);
  page.off("download", on);
  mkdirSync(OUT, { recursive: true });
  for (const [i, d] of got.entries()) await d.saveAs(`${OUT}/${keep}${n > 1 ? `_${i + 1}` : ""}.${d.suggestedFilename().split(".").pop()}`);
  return got;
}

for (const [ws, view, g, e, name] of [["weiz", "qstats", 0, "1-중간", "A_출제통계"], ["weiz", "qreport", 2, "1-중간", "A_리포트"], ["weiz", "qreport", 3, "1-중간", "A_리포트_두문항"], ["yonsei", "qstats", 2, "1-중간", "B_출제통계"], ["yonsei", "qreport", 2, "1-중간", "B_리포트"]] as const) {
  test(`${name}: 화면 · 보기·인쇄 · 저장한 그림이 같은 구역 · 항목 · 색 · %`, async ({ page }) => {
    await openAs(page, "owner@test.kr", url(ws, view, g, e));
    const main = page.locator("main.main");
    await expect(main.locator(".rs .dn").first()).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, `${name}_1화면`);
    const pr = name === "A_출제통계" ? "qstats" : name === "A_리포트" ? "qreport" : "";
    if (pr) {
      await prShot(page, pr);
      await page.setViewportSize({ width: 1280, height: 800 });
      await prShot(page, `${pr}-1280`); // 머리의 단추가 한 줄에 드는지
      await page.setViewportSize({ width: 1707, height: 897 });
    }
    const acts = (await page.locator(".head .hrow button").allTextContents()).map((x) => x.trim()), trio = view === "qreport" ? ["보기·인쇄", "PDF로 저장", "이미지로 저장"] : ["보기·인쇄", "이미지로 저장"];
    expect(acts.slice(-trio.length), "어느 화면 머리든 같은 차례로 붙어 있음").toEqual(trio);
    await expect(page.locator(".head .btn.pri"), "주 단추는 [보기·인쇄] 하나").toHaveText(["보기·인쇄"]);
    if (pr) {
      await prPhoto(page, 0, pr); await prPhoto(page, 0, `${pr}-1280`, 1280); await prPhoto(page, 0, `${pr}-390`, 390);
      // 단추 묶음: 폭마다 한 줄에 그 차례로 화면 안에, 휴대폰(390) 머리는 200px 안(head_390.spec.ts 와 같은 한도 — 거기서는 고른 시험이 없어 단추 셋을 못 잰다).
      // 글꼴 폭이 PC 마다 달라 글자 사이를 넓힌 것(.08em)으로도 잰다. 휴대폰의 단추 줄은 옆으로 미는 줄이라 넓힌 390 에서는 [보기·인쇄]만 화면 안인지 본다
      for (const wide of [false, true]) {
        const st = await page.addStyleTag({ content: wide ? "*{letter-spacing:.08em}" : ":root{}" });
        for (const width of [1707, 1280, 390]) {
          await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(400);
          const at = `${width}${wide ? " 넓은 글꼴" : ""}`;
          // 요약 상자의 이름("문항 형태")과 값 하나하나("단답형 6")는 가운데서 갈리지 않음 · 휴대폰의 접은 조건은 두 줄이 되어도 글이 알약 안(위아래 3px 넘게 남음)
          const wrap = await page.evaluate(() => {
            const rows = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].map((x) => Math.round(x.bottom))).size; };
            const c = document.querySelector(".cond-sum")!, cv = c.querySelector(".cond-v")!, g = document.createRange(); g.selectNodeContents(cv);
            const a = c.getBoundingClientRect(), b = g.getBoundingClientRect(), box = document.querySelector(".rs-sum");
            return { split: [...document.querySelectorAll(".rs-sum dt, .rs-sum dd span")].filter((e) => rows(e) > 1).map((e) => e.textContent), names: document.querySelectorAll(".rs-sum dt").length,
              over: box ? box.scrollWidth - box.clientWidth : 0, room: a.height ? Math.round(Math.min(b.top - a.top, a.bottom - b.bottom)) : null, rows: a.height ? rows(cv) : 0 };
          });
          console.log(`${pr} ${at}`, JSON.stringify(wrap));
          expect.soft(wrap.split, `${at}: 요약 상자에서 갈린 낱말`).toEqual([]);
          expect.soft(wrap.names, `${at}: 요약 상자 이름`).toBe(pr === "qreport" ? 3 : 0);
          expect.soft(wrap.over, `${at}: 요약 상자 넘침`).toBeLessThanOrEqual(0);
          if (width === 390) expect.soft(wrap.room, `${at}: 접은 조건 글과 테두리 사이`).toBeGreaterThanOrEqual(3);
          const m = await page.locator(".head .hrow").evaluate((h) => ({ btns: [...h.querySelectorAll("button")].filter((x) => ["보기·인쇄", "PDF로 저장", "이미지로 저장"].includes(x.textContent!.trim())).map((x) => { const r = x.getBoundingClientRect(); return { x: r.left, end: r.right, y: Math.round(r.top) }; }),
            title: h.querySelector("h1")!.getBoundingClientRect().bottom, head: document.querySelector("main.main > .content")!.getBoundingClientRect().top - h.getBoundingClientRect().top }));
          console.log(`${pr} ${at}: 머리 ${Math.round(m.head)}px`);
          expect(new Set(m.btns.map((x) => x.y)).size, `${at}: 단추가 한 줄`).toBe(1);
          expect(m.btns.map((x) => x.x), `${at}: 차례대로`).toEqual(m.btns.map((x) => x.x).sort((x, y) => x - y));
          expect(wide && width === 390 ? m.btns[0]!.end : Math.max(...m.btns.map((x) => x.end)), `${at}: 화면 안`).toBeLessThanOrEqual(width);
          if (width === 390) expect(m.head, `${at}: 머리 높이`).toBeLessThanOrEqual(200);
          else expect(m.btns[0]!.y, `${at}: 제목과 같은 줄`).toBeLessThan(m.title);
        }
        await st.evaluate((e) => (e as Element).remove());
      }
      await page.setViewportSize({ width: 1707, height: 897 }); await page.waitForTimeout(400);
    }
    const scr = await panels(page, view === "qstats" ? "main.main .rp-panel" : "main.main .rs-ch");
    expect(scr.map((p) => p.title)).toEqual(view === "qstats" ? ["문항 형태", ws === "weiz" ? "단원 구성" : "출처", ws === "weiz" ? "난이도 분포" : "변형 유무 분포", "유형"] : ws === "weiz" ? ["난이도 분포", "단원 구성", "유형"] : ["변형 유무 분포", "유형", "출처"]);
    expect(JSON.stringify(scr), "단원은 학년 머리 [중2] 와 (22개정) 을 떼고 보임(저장된 값은 그대로 — 할 일 27번 ①)").not.toMatch(/\[중2\]|개정\)/);
    for (const p of scr) { expect(p.arcs, `${p.title} 조각 색 = 목록 색`).toEqual(p.items.map((x) => x[3])); expect(new Set(p.arcs).size, `${p.title} 색이 겹치지 않음`).toBe(p.arcs.length); expect(p.items.every((x) => /^\d+%$/.test(x[2]!)), "소수점 없는 %").toBe(true); }
    const kpi = view === "qstats" ? await main.locator(".kpi").evaluateAll((ks) => ks.map((k) => [k.querySelector(".k")!.textContent, k.querySelector(".v")!.textContent])) : null;
    const pv = await openPv(page);
    await page.waitForTimeout(400);
    await shot(page, `${name}_2보기`);
    if (pr) await prShot(page, `${pr}-print`);
    expect(await panels(page, "dialog.pv .rp-panel"), "종이 = 화면").toEqual(scr);
    const rest = await rests(page, "main.main");
    expect(await rests(page, "dialog.pv"), "'그 외' 목록도 종이 = 화면").toEqual(rest);
    for (const p of scr) expect(rest.filter((x) => x[0].startsWith(`${p.title} — `)).reduce((t, x) => t + Number(x[2]), 0), `${p.title} '그 외' 합`).toBe(Number(p.items.find((x) => x[0] === "그 외")?.[1] ?? 0));
    if (kpi) expect((await pv.locator(".rp-kpi").evaluateAll((ks) => ks.map((k) => [k.querySelector("span")!.textContent, k.querySelector("b")!.textContent]))).map((x) => x.map(words)), "요약 네 칸").toEqual(kpi.map((x) => x.map(words)));
    await page.setViewportSize({ width: 1707, height: 1600 }); // 종이 한 장이 창 안에 다 들게
    await page.waitForTimeout(300);
    await pv.locator(".pv-pages").evaluate((e: HTMLElement) => e.style.setProperty("zoom", "")); // 보기 창은 종이를 창 폭에 맞춰 키워 보인다 — 저장한 그림과는 종이(A4) 크기로 견줌
    const sheets: Buffer[] = [];
    for (const p of await pv.locator(".paper").all()) sheets.push(await p.screenshot());
    if (view === "qstats" || name.endsWith("두문항")) expect(sheets.length, "한 장").toBe(1);
    await page.setViewportSize({ width: 1707, height: 897 });
    await closePv(page);
    const files = await save(page, "이미지로 저장", sheets.length, `${name}_3그림`);
    for (const [i, d] of files.entries()) {
      expect(d.suggestedFilename()).toMatch(new RegExp(`_${view === "qstats" ? "출제통계" : ws === "weiz" ? "수학" : "영어"}${files.length > 1 ? `_${i + 1}쪽` : ""}\\.png$`));
      const cmp = await near(page, readFileSync((await d.path())!), sheets[i]);
      expect(cmp, `저장한 그림 = 보기 창의 종이 ${JSON.stringify(cmp)}`).toMatchObject({ w: 1588, h: 2246 });
      expect(cmp.off, "많이 다른 화소(%)").toBeLessThan(1);
    }
  });
}

test("기출 시험 목록: '마지막 저장' 칸에는 날짜만, 누가는 '저장한 사람' 칸에 · 1280 에서도 옆으로 넘치지 않음", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("weiz", "qlist", 0, "1-중간"));
  const t = page.locator("main.main table.t");
  await expect(t.locator("tbody tr").first()).toBeVisible();
  const th = (await t.locator("thead th").allTextContents()).map(words), at = th.findIndex((x) => x.startsWith("저장한사람"));
  expect(at, "'저장한 사람' 칸").toBe(th.findIndex((x) => x.startsWith("마지막저장")) + 1);
  await expect(t.locator("tbody tr").first().locator("td").nth(at)).toHaveText("원장");
  await expect(t.locator("tbody tr").first().locator("td").nth(at - 1)).not.toContainText("원장");
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "가로로 넘치지 않음").toBeLessThanOrEqual(0);
  await prPhoto(page, 860, "qlist"); await prPhoto(page, 860, "qlist-1280", 1280);
});

test("긴 시험(문항 60 · 긴 총평): 장마다 같은 머리 · 꼬리 · 표 머리, 문항과 총평이 빠짐없이 한 번씩, 그림 · PDF 장 수가 같음", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("weiz", "qreport", 2, "1-기말"));
  await expect(page.locator("main.main .rs-q tbody tr")).toHaveCount(60);
  const pv = await openPv(page), sheets = pv.locator(".paper"), n = await sheets.count();
  expect(n).toBeGreaterThan(3);
  const got = await sheets.evaluateAll((ps) => ps.map((p) => ({ title: p.querySelector(".paper-title")!.textContent, info: p.querySelector(".paper-info")!.textContent, foot: p.querySelector(".paper-pg")!.textContent,
    nos: [...p.querySelectorAll(".rp-q tbody td.no")].map((t) => t.textContent), th: p.querySelectorAll(".rp-q thead th").length, body: !!p.querySelector(".rp-q"), text: p.querySelector(".rp-comment p")?.textContent ?? "", h: Math.round(p.getBoundingClientRect().height) })));
  expect(got.map((x) => x.foot)).toEqual(got.map((_, i) => `${i + 1} / ${n}`));
  expect(new Set(got.map((x) => `${x.title}|${x.info}|${x.h}`)).size, "장마다 같은 머리 · 크기").toBe(1);
  expect(got.flatMap((x) => x.nos)).toEqual(Array.from({ length: 60 }, (_, i) => (i === 1 ? "서답형 1" : String(i + 1))));
  expect(got.every((x) => !x.body || x.th === 6), "장마다 표 머리").toBe(true);
  expect(got.map((x) => x.text).join(""), "총평이 빠지거나 겹치지 않음").toBe(LONG.trim());
  await pv.locator(".db").evaluate((d) => { d.scrollTop = 1100; });
  await shot(page, "A_긴리포트_2보기");
  await page.evaluate(() => { window.print = () => {}; });
  await pv.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .paper"), "인쇄도 같은 장 수").toHaveCount(n);
  await expect(page.locator("body")).toHaveClass(/pr-paper/); // 인쇄 모양(쪽 꾸밈)까지 끝난 뒤 — 종이는 한 프레임 먼저 붙어, 그 사이에 찍으면 1쪽이 된다
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  expect((pdf.match(/\/Type\s*\/Page(?!s)/g) ?? []).length, "브라우저 인쇄 쪽 수").toBe(n);
  await page.evaluate(() => { dispatchEvent(new Event("afterprint")); });
  await closePv(page);
  const imgs = await save(page, "이미지로 저장", n, "A_긴리포트_3그림");
  expect(imgs.map((d) => d.suggestedFilename().slice(-7))).toEqual(imgs.map((_, i) => `_${i + 1}쪽.png`));
  const [file] = await save(page, "PDF로 저장", 1, "A_긴리포트");
  expect((readFileSync((await file.path())!).toString("latin1").match(/\/Type \/Page /g) ?? []).length, "PDF 쪽 수").toBe(n);
});

for (const [view, top] of [["qstats", 9], ["qreport", 5]] as const) {
  test(`단원 90개(${view}): '그 외'로 묶인 단원이 화면 · 보기·인쇄에 하나씩 빠짐없이, 종이는 잘리지 않고 다음 장으로, 그림도 같은 장 수`, async ({ page }) => {
    await openAs(page, "owner@test.kr", url("weiz", view, 1, "1-기말"));
    await expect(page.locator("main.main .rs .dn").first()).toBeVisible();
    const scr = await rests(page, "main.main"), unit = scr.filter((x) => x[0] === `단원 구성 — 그 외 ${90 - top}개`);
    expect(new Set(unit.map((x) => x[1])).size).toBe(90 - top);
    expect(unit.reduce((t, x) => t + Number(x[2]), 0)).toBe(130 - top * 2); // 앞의 40개 단원은 두 문항씩
    expect(unit.every((x) => /^가상 단원 \d+ 이름이 조금 긴 단원의 성질과 활용$/.test(String(x[1]))), `'그 외' 단원도 줄인 이름: ${unit[0]?.[1]}`).toBe(true);
    expect(scr.length - unit.length, "유형의 '그 외'").toBe(14 - top);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "가로로 넘치지 않음").toBeLessThanOrEqual(0);
    await shot(page, `A_단원많음_${view}_1화면`);
    const pv = await openPv(page), n = await pv.locator(".paper").count();
    expect(await rests(page, "dialog.pv")).toEqual(scr);
    expect(await pv.locator(".paper-b").evaluateAll((bs) => bs.map((b) => [...b.children].every((c) => c.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1))), "장마다 칸 안에").toEqual(Array(n).fill(true));
    if (view === "qreport") expect(await pv.locator(".rp-q tbody td.no").allTextContents()).toEqual(Array.from({ length: 130 }, (_, i) => String(i + 1)));
    await shot(page, `A_단원많음_${view}_2보기`);
    await closePv(page);
    await save(page, "이미지로 저장", n, `A_단원많음_${view}_3그림`);
  });
}

for (const [ws, W] of [["weiz", "A"], ["yonsei", "B"]] as const) test(`${W} 줄이면 이름이 같아지는 단원(15개정 · 22개정 / 학년 머리만 다름)만 저장된 이름 그대로, 나머지는 줄임 — 그림 · 표 · 보기 · 저장한 그림, 항목 수 · 문항 수는 그대로`, async ({ page, request }) => {
  test.setTimeout(180_000);
  let school = S.sm;
  if (ws === "yonsei") { // 작업공간 B 는 위 시험들이 단원 없는 영어만 본다 — 수학 과목과 중학교 하나를 더함
    await call(request, ws, "naesinSubjectSave", { center_id: S.b, name: "수학", layout: "basic", sort: 20 });
    await call(request, ws, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["특상", "상", "중", "하"] });
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('yonsei', ${S.b}, '가상두모양중', '중')`);
    school = ((await call(request, ws, "naesinPick", { area: "analysis" })).schools as J[]).find((x) => x.name === "가상두모양중")!.id;
  }
  const at = (view: string) => `/#/${ws}/naesin/${view}?c=${ws === "weiz" ? S.a : S.b}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${school}&g=3&e=${encodeURIComponent("1-기말")}`, tag = ws === "weiz" ? "" : "-b";
  const u = "이차함수의 그래프", put: [string, number][] = [[`[중3] ${u} (22개정)`, 4], [`[중3] ${u} (15개정)`, 3], [`[중2] ${u} (22개정)`, 2], ["[중3] 삼각비 (22개정)", 1]];
  const qs = put.flatMap(([unit, n]) => Array.from({ length: n }, () => unit)).map((unit, i) => ({ no: String(i + 1), form: "객관식", qtype: "계산", unit, difficulty: "중", content: `가상 문항 ${i + 1}` }));
  await call(request, ws, "anaSave", { school_year: year, semester: 1, base: 0, school_id: school, subject: "수학", grade: 3, period: "기말", comment: "", questions: qs });
  for (const view of ["qreport", "qstats"]) {
    if (view === "qreport") await openAs(page, "owner@test.kr", at(view)); else await page.goto(at(view)); // 로그인은 한 번만
    const sel = view === "qstats" ? "main.main .rp-panel" : "main.main .rs-ch";
    await expect(page.locator(`${sel} .dn`).first()).toBeVisible();
    const one = (await panels(page, sel)).find((p) => p.title === "단원 구성")!;
    expect(one.items.map((x) => x.slice(0, 3)), view).toEqual([...put.slice(0, 3).map(([k, n]) => [k, String(n), `${n * 10}%`]), ["삼각비", "1", "10%"]]);
    const cells = [...put.slice(0, 3).flatMap(([k, n]) => Array.from({ length: n }, () => k)), "삼각비"];
    if (view === "qreport") expect(await page.locator("main.main .rs-q tbody td.u").allTextContents(), "문항 표").toEqual(cells);
    await prPhoto(page, 0, `unit-same${tag}-${view}`); await prPhoto(page, 0, `unit-same${tag}-${view}-1280`, 1280);
    const pv = await openPv(page);
    expect((await panels(page, "dialog.pv .rp-panel")).find((p) => p.title === "단원 구성"), `${view} 종이 = 화면`).toEqual(one);
    if (view === "qreport") expect(await page.locator("dialog.pv .rp-q tbody td.u").allTextContents(), "종이의 문항 표").toEqual(cells);
    await page.setViewportSize({ width: 1707, height: 1600 }); // 종이 한 장이 창 안에 다 들게
    await page.waitForTimeout(300);
    await pv.locator(".pv-pages").evaluate((e: HTMLElement) => e.style.setProperty("zoom", "")); // 저장한 그림과는 종이(A4) 크기로 견줌
    await expect(pv.locator(".paper")).toHaveCount(1);
    const sheet = await pv.locator(".paper").screenshot();
    await page.setViewportSize({ width: 1707, height: 897 });
    await closePv(page);
    const [d] = await save(page, "이미지로 저장", 1, `${W}_같은단원_${view}_3그림`), cmp = await near(page, readFileSync((await d.path())!), sheet);
    expect(cmp, `${view} 저장한 그림 = 종이 ${JSON.stringify(cmp)}`).toMatchObject({ w: 1588, h: 2246 });
    expect(cmp.off, "많이 다른 화소(%)").toBeLessThan(1);
  }
});
