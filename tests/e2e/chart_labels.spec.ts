// 성적 화면의 작은 고침 셋(총괄 결정 01-01). 1: 그래프의 왼쪽 눈금 숫자가 첫 회차의 값 글자 · 맨 아래 회차 이름과 겹치지 않고, 꺾은선이 값 글자를 지나가지 않고, 글자가 13px 보다 작아지지 않는지 화면에서 잰다.
//   모의고사 성적 추이(학생 · 반 · 센터) · 내신 학교별 / 학생별 점수 변화 · 실전특강 평가 자세히. 모두 가상 자료, 폭 1707 과 1280.
// 2: 모의고사에서 시험에 없는 과목은 점수 · 석차 · 상위 % 가 모두 "-", 있는 과목을 안 본 학생은 "미응시"(종합성적 · 엑셀 · 순위별 정리 · 성적 추이).
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { labelSpots, textW } from "../../web/src/areas/scores/trend_label";

const S: J = {};
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 897 } });

test("준비: 모의고사 세 회차 · 내신 세 회차", async ({ request }) => {
  test.setTimeout(120_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.ws = S.wsA; S.c = S.cA;
  const mocks = (await call(request, owner, "mockList", {}, S.ws)).rows as J[];
  // 셋째 회차(대수 · 물리만 문항이 있음)에서 가상학생12 의 물리를 비움 + 넷째 회차는 수학만 있는 시험
  const c = (a: string, b: J) => call(request, owner, a, b, S.ws);
  const last = mocks.filter((x) => x.school_year === 2095).sort((a, b) => a.round - b.round).at(-1)!;
  let g = await c("mockGet", { id: last.id });
  const t = (g.takers as J[]).find((x) => x.name === "가상학생12")!, it = g.items.sci[0].id;
  sql(`delete from assess.item_scores where attempt_id = ${t.id} and item_id = ${it}`);
  S.only = (await c("mockCreate", { school_year: 2095, round: 4, title: "가상 수학만 모의" })).id;
  g = await c("mockGet", { id: S.only });
  await c("mockConfigSave", { id: S.only, ver: g.exam.ver, revs: g.exam.revs, school_year: 2095, round: 4, title: g.exam.title, date: null, conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 50 }], sci: [] }, cutoffs: [] });
  g = await c("mockTakerAdd", { id: S.only, student_ids: S.ids });
  await c("mockPaste", { id: S.only, cells: (g.takers as J[]).map((x, i) => ({ attempt_id: x.id, item_id: g.items.math[0].id, value: 45 - i * 3, from: null })) });
  S.mock = last.id;
  S.cls = (await call(request, owner, "classMeta", {}, S.ws)).classes[0].id;
  const one = `(select a.id from assess.assessments a where a.workspace_id = '${S.ws}' and a.kind = 'naesin' order by a.school_year desc limit 1)`; // 가장 최근 시험(1학기 중간)
  const e = (await call(request, owner, "naesinExamEnsure", { center_id: S.c, school_year: naesinYear - 1, semester: 1, period: "기말", subject: "수학" }, S.ws)).id;
  // 첫 회차가 맨 위(100점)와 맨 아래 눈금에 가까운 두 학교
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    select ${e}, student_id, center_id, school_id, '중1', 51, '정상', '담당A', 'owner@test.kr' from assess.attempts where assessment_id = ${one} and student_id is not null and grade_at = '중2'`);
});

/** 보이는 그림마다: 왼쪽 눈금(끝 맞춤 글자)과 나머지 글자의 잉크 자리가 겹친 짝. 글자 상자는 줄 높이라 위아래를 조금 줄여 잉크만 본다 */
const clash = (page: Page, box: string) => page.locator(box).evaluateAll((svgs) => {
  const out: string[] = []; let n = 0, near = 1e9;
  for (const s of svgs) {
    const all = [...s.querySelectorAll("text")].filter((t) => t.textContent?.trim()).map((t) => { const r = t.getBoundingClientRect(); return { t: t.textContent!.trim(), end: t.getAttribute("text-anchor") === "end", x0: r.left, x1: r.right, y0: r.top + r.height * 0.24, y1: r.bottom - r.height * 0.22 }; });
    for (const a of all.filter((x) => x.end)) for (const b of all.filter((x) => !x.end)) {
      n++;
      const gx = Math.max(a.x0 - b.x1, b.x0 - a.x1), gy = Math.max(a.y0 - b.y1, b.y0 - a.y1);
      near = Math.min(near, Math.max(gx, gy));
      if (gx < 1 && gy < 1) out.push(`눈금 ${a.t} ↔ ${b.t}`);
    }
  }
  return { out, n, near: Math.round(near * 10) / 10 };
});
/** 꺾은선이 지나가는 값 글자(잉크만, 점에서 난 글자끼리 겹친 것도) · 화면에서 가장 작은 글자 크기(그림이 줄면 글자도 줄므로 줄인 만큼 곱한 px) */
const lined = (page: Page, box: string) => page.locator(box).evaluateAll((svgs) => {
  const out: string[] = []; let n = 0, small = 1e9;
  for (const s of svgs as SVGSVGElement[]) {
    const m = s.getScreenCTM()!, texts = [...s.querySelectorAll("text")].filter((t) => t.textContent?.trim());
    for (const t of texts) small = Math.min(small, parseFloat(getComputedStyle(t).fontSize) * m.a);
    const vals = texts.filter((t) => t.classList.contains("tr-val")).map((t) => { const r = t.getBoundingClientRect(), h = r.height; return { t: t.textContent!.trim(), x0: r.left + 0.5, x1: r.right - 0.5, y0: r.top + h * 0.24, y1: r.bottom - h * 0.24 }; });
    n += vals.length;
    for (const p of [...s.querySelectorAll<SVGPathElement>('path[fill="none"]')]) for (let i = 0, len = p.getTotalLength(); i <= len; i += 0.5) {
      const q = p.getPointAtLength(i).matrixTransform(m), v = vals.find((x) => q.x > x.x0 && q.x < x.x1 && q.y > x.y0 && q.y < x.y1);
      if (v && !out.includes(`선 ↔ ${v.t}`)) out.push(`선 ↔ ${v.t}`);
    }
    vals.forEach((a, i) => { for (const b of vals.slice(i + 1)) if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) out.push(`${a.t} ↔ ${b.t}`); });
  }
  return { out, n, small: Math.round(small * 10) / 10 };
});
async function look(page: Page, name: string, box: string, count: number): Promise<void> {
  const bad: string[] = [];
  for (const w of [1707, 1280] as const) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await expect(page.locator(box).first()).toBeVisible();
    expect(await page.locator(box).count(), `${name} 그림 수`).toBeGreaterThanOrEqual(count);
    await page.waitForTimeout(400);
    const c = await clash(page, box);
    expect(c.n, `${name}: 견줄 글자가 있음`).toBeGreaterThan(0);
    console.log(`${name} ${w}: 짝 ${c.n} · 겹침 ${c.out.length} · 가장 가까운 틈 ${c.near}px ${c.out.slice(0, 6).join(" / ")}`);
    bad.push(...c.out.map((x) => `${w} ${x}`));
    const l = await lined(page, box);
    console.log(`${name} ${w}: 값 글자 ${l.n} · 선이 지나거나 서로 겹침 ${l.out.length} ${l.out.slice(0, 6).join(" / ")} · 가장 작은 글자 ${l.small}px`);
    bad.push(...l.out.map((x) => `${w} ${x}`));
    if (name !== "class-detail") expect.soft(l.small, `${name} ${w}: 화면의 가장 작은 글자 13px`).toBeGreaterThanOrEqual(12.95);
    await page.locator(box).first().scrollIntoViewIfNeeded();
    await prPhoto(page, 0, `chart-${name}${w === 1280 ? "-1280" : ""}`, w);
  }
  expect.soft(bad, `${name}: 눈금 · 선과 겹친 글자`).toEqual([]);
}

test("왼쪽 눈금 숫자가 첫 회차 글자와 겹치지 않음", async ({ page }) => {
  test.setTimeout(150_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  for (const [name, m, n] of [["mock-student", "", 12], ["mock-class", "?m=class", 2], ["mock-center", "?m=center", 2]] as [string, string, number][]) {
    await page.goto(`/#/${S.ws}/mock/${S.mock}/trend${m}`); await page.reload();
    await look(page, name, ".mtrend .trbox svg", n);
  }
  const q = `c=${S.c}&y=${naesinYear}&s=${encodeURIComponent("수학")}`;
  await page.goto(`/#/${S.ws}/naesin/school?${q}`); await page.reload();
  await look(page, "naesin-school", ".nr-line svg[role=img]", 2);
  await page.goto(`/#/${S.ws}/naesin/student?${q}`); await page.reload();
  const box = page.getByRole("combobox", { name: "학생 이름 검색" });
  await box.fill("가상학생11"); await box.press("Enter");
  await look(page, "naesin-student", ".nr-line svg[role=img]", 1);
  await page.goto(`/#/${S.ws}/class/${S.term}/dash/${S.cls}/${S.ids[0]}`); await page.reload();
  await look(page, "class-detail", ".two svg[role=img]", 2);
});

test("값 글자의 자리 고르기: 골짜기는 점 아래 · 무작위 그래프에서 선 · 글자 · 회차 이름에 거의 닿지 않음", () => {
  const room = { x0: 38, x1: 285, y0: 1, y1: 173 }, at = (ys: number[]) => ys.map((y, j) => ({ x: 62 + (198 * j) / (ys.length - 1), y }));
  const v = at([24, 130, 24]), sv = labelSpots(v, ["1등", "5등", "1등"], room);
  expect([sv[0]!.y < v[0].y, sv[1]!.y > v[1].y, sv[1]!.x === v[1].x, sv[2]!.y < v[2].y], "골짜기만 아래, 가운데 맞춤").toEqual([true, true, true, true]);
  const low = labelSpots(at([24, 168, 24]), ["1등", "6등", "1등"], room)[1]!;
  expect([low.y <= 171, low.x !== 161], "맨 아래 골짜기는 회차 이름에 닿지 않게 옆으로").toEqual([true, true]);
  // 글꼴이 넓은 PC(굵은 숫자 9px · % 13px): 그 폭으로 재면 골짜기의 100.0% 를 두 선이 지나지 않는다(어림값으로는 닿았다)
  const big = (t: string) => [...t].reduce((w, c) => w + (c === "." ? 5 : c === "%" ? 13 : 9.05), 0), deep = [62, 128, 194, 260].map((x, i) => ({ x, y: i === 2 ? 168 : 48 })), p3 = labelSpots(deep, ["16.7%", "16.7%", "100.0%", "16.7%"], room, big)[2]!;
  const cut = (q: { x: number; y: number }, r: { x: number; y: number }) => Array.from({ length: 301 }, (_, k) => ({ x: q.x + ((r.x - q.x) * k) / 300, y: q.y + ((r.y - q.y) * k) / 300 })).some((c) => Math.abs(c.x - p3.x) < big("100.0%") / 2 - 0.5 && c.y > p3.y - 9.6 && c.y < p3.y + 0.9);
  expect([cut(deep[1], deep[2]), cut(deep[2], deep[3])], "글꼴이 넓어도 골짜기 글자에 선이 닿지 않음").toEqual([false, false]);
  let seed = 7, all = 0, bad = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let t = 0; t < 1200; t++) {
    const p = at(Array.from({ length: 3 + (t % 4) }, () => 24 + 144 * rnd())), tx = p.map((q) => `${(100 - (q.y - 24) / 1.44).toFixed(1)}${t % 3 ? "" : "%"}`), s = labelSpots(p, tx, room);
    s.forEach((c, i) => {
      all++;
      const w = textW(tx[i]) / 2; let hit = c!.y > 171 || c!.x - w < 38 || c!.x + w > 285;
      for (let j = 0; j + 1 < p.length; j++) for (let k = 0; k <= 200; k++) { const x = p[j].x + ((p[j + 1].x - p[j].x) * k) / 200, y = p[j].y + ((p[j + 1].y - p[j].y) * k) / 200; if (Math.abs(x - c!.x) < w && y > c!.y - 10 && y < c!.y + 2) hit = true; }
      if (hit) bad++;
    });
  }
  expect(bad / all, `${all}개 가운데 ${bad}개 닿음`).toBeLessThan(0.01);
});

test("시험에 없는 과목은 세 칸 모두 '-', 안 본 과목은 '미응시'", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.ws}/mock/${S.mock}/total`); await page.reload();
  const table = page.getByRole("table", { name: "종합성적" }), row = table.locator("tbody tr").filter({ hasText: "가상학생12" });
  await expect(row).toHaveCount(1);
  const names = ["기하", "조합", "대수", "수학 합", "물리", "화학", "생명과학", "지구과학", "과학 합"];
  const td = (await row.locator("td").allInnerTexts()).map((x) => x.trim()).slice(6), at = (n: string) => td.slice(names.indexOf(n) * 3, names.indexOf(n) * 3 + 3);
  for (const n of ["기하", "조합", "화학", "생명과학", "지구과학"]) expect.soft(at(n), `종합성적 ${n}(시험에 없음)`).toEqual(["-", "-", "-"]);
  for (const n of ["물리", "과학 합"]) expect.soft(at(n), `종합성적 ${n}(안 봄)`).toEqual(["-", "미응시", "미응시"]);
  expect.soft(at("대수")[1], "본 과목은 석차").toMatch(/^\d+$/);
  await prPhoto(page, 0, "mock-none-subject"); await prPhoto(page, 0, "mock-none-subject-1280", 1280);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
  const x = (await readXlsx(new Uint8Array(readFileSync((await dl.path())!))))[0].rows.map((r) => r.map(String)), h = x[0], me = x.find((r) => r[1].startsWith("가상학생12"))!;
  const cell3 = (n: string) => ["", " 석차", " 상위 %"].map((p) => me[h.indexOf(n + p)]);
  expect.soft(cell3("화학"), "엑셀 화학(시험에 없음)").toEqual(["-", "-", "-"]);
  expect.soft(cell3("물리"), "엑셀 물리(안 봄)").toEqual(["-", "미응시", "미응시"]);
  // 수학만 있는 시험: 순위별 정리의 과학 세 칸 · 성적 추이의 4차 과학 세 칸
  await page.goto(`/#/${S.ws}/mock/${S.only}/rank`); await page.reload();
  const rk = page.getByRole("table", { name: "순위별 정리" }).locator("tbody tr").first();
  await expect(rk).toBeVisible();
  expect.soft((await rk.locator("td").allInnerTexts()).map((v) => v.trim()).slice(9, 12), "순위별 정리 과학").toEqual(["-", "-", "-"]);
  await page.goto(`/#/${S.ws}/mock/${S.only}/trend`); await page.reload();
  const tr = page.locator(".mtrend table.mk-tr tbody tr").last();
  await expect(tr).toContainText("4차");
  expect.soft((await tr.locator("td").allInnerTexts()).map((v) => v.trim()).slice(-3), "성적 추이 4차 과학").toEqual(["-", "-", "-"]);
  // 성적표 1쪽 '성취도 점수'의 상위 % 줄: 수학만 있는 시험의 과학 칸은 '-', 안 본 과목은 '미응시'
  const paperRow = async (id: number, name: string): Promise<Record<string, string>> => {
    await page.goto(`/#/${S.ws}/mock/${id}/report`); await page.reload();
    await page.locator(".mk-rp-list").getByRole("button", { name: `${name} 성적표 보기`, exact: true }).click();
    const t = page.locator("dialog.pv .mrp").first().locator("table").first();
    await expect(t).toBeVisible();
    const h = (await t.locator("thead tr").nth(1).locator("th").allInnerTexts()).map((v) => v.trim()), v = (await t.locator("tbody tr").last().locator("td").allInnerTexts()).map((x) => x.trim());
    return Object.fromEntries(h.map((n, i) => [n, v[i]]));
  };
  const o = await paperRow(S.only, "가상학생11");
  for (const n of ["물리", "화학", "생명과학", "지구과학", "과학 계"]) expect.soft(o[n], `성적표 ${n}(시험에 없음)`).toBe("-");
  expect.soft(o["수학 계"], "성적표 수학 계(봄)").toMatch(/^\d/);
  await page.locator("dialog.pv .mrp").first().locator("table").first().evaluate((e) => e.scrollIntoView({ block: "center" })); // 표가 보이게
  await prPhoto(page, 0, "mock-report-none-subject");
  const m = await paperRow(S.mock, "가상학생12");
  for (const n of ["물리", "과학 계"]) expect.soft(m[n], `성적표 ${n}(안 봄)`).toBe("미응시");
  expect.soft(m["화학"], "성적표 화학(시험에 없음)").toBe("-");
});
