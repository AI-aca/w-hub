// 내신 › 학교별 점수 변화: 학교 8곳 + 센터 전체를 한 그림에 그릴 때 두 학교가 같은 표시(선 모양 · 점 모양)가 되지 않는다 — 두 그래프와 이름표 모두 · 두 작업공간.
// 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 naesin_eight/.
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const TAG = process.env.TAG ?? "후";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/naesin_eight`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${TAG}_${name}.png` }); };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const SPACES = [["weiz", "A"], ["yonsei", "B"]] as const;
const SCHOOLS = ["가람고", "나래고", "다솜고", "라온고", "마루고", "바다고", "사랑고", "아름고"];
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const center: Record<string, number> = {};

async function owner(rq: APIRequestContext): Promise<(ws: string, action: string, body?: J) => Promise<J>> {
  const cred = await (await rq.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("원장")}`)).text();
  const token = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  return async (ws, action, body = {}) => {
    const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws, ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
}

test("준비: 두 작업공간에 가상 학교 8곳 · 과학 시험 네 번 · 학교마다 학생 넷", async ({ request }) => {
  const call = await owner(request);
  for (const [ws] of SPACES) {
    await db`update core.workspace_areas set ready = true where workspace_id = ${ws} and area = 'scores_naesin'`;
    const [c] = await db`select id::int as id from org.centers where workspace_id = ${ws} order by id limit 1`;
    center[ws] = c.id;
    await call(ws, "naesinSubjectSave", { center_id: c.id, name: "과학", layout: "basic" });
    const ex: number[] = [];
    for (const [y, sem, period] of [[year - 1, 1, "기말"], [year - 1, 2, "중간"], [year - 1, 2, "기말"], [year, 1, "중간"]] as [number, number, string][]) {
      ex.push((await call(ws, "naesinExamEnsure", { center_id: c.id, school_year: y, semester: sem, period, subject: "과학" })).id);
    }
    for (const [k, name] of SCHOOLS.entries()) {
      const [sc] = await db`insert into org.schools (workspace_id, center_id, name, level) values (${ws}, ${c.id}, ${name}, '고') returning id::int as id`;
      for (const n of [0, 1, 2, 3]) {
        const id = (await call(ws, "studentSave", { name: `가상${name.slice(0, 2)}${["하나", "둘", "셋", "넷"][n]}`, center_id: c.id })).id as string;
        for (const [i, a] of ex.entries()) {
          await db`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, detail_subject, score, status)
            values (${a}, ${id}, ${c.id}, ${sc.id}, ${i < 3 ? "고1" : "고2"}, '', ${Math.min(100, 98 - k * 2 - n * 4 + ((i * 3 + k) % 4) * 2)}, '정상')`;
        }
      }
    }
  }
});

/** 선 하나의 표시: 선 모양 + 점의 꼴(크기 · 자리는 빼고 요소와 채움만). 색은 넣지 않는다 — 색만으로 가르면 안 되므로 */
const looks = (card: Locator) => card.evaluate((el) => {
  const y = (d: string, c: string) => Number(new RegExp(`${c}[\\d.]+,([\\d.]+)`).exec(d)![1]);
  const kind = (m: Element) => { const d = m.getAttribute("d") ?? ""; return `${m.tagName}/${d && d.replace(/[-\d.,\s]+/g, "") + (y(d, "L") > y(d, "M") ? "↓" : "↑")}/${(m as SVGElement).style.fill.includes("paper") ? "빈" : "찬"}`; };
  const key = [...el.querySelectorAll(".nr-legend li")].map((li) => ({ name: li.textContent!.trim(), dash: li.querySelector("line")!.getAttribute("stroke-dasharray"), mark: kind(li.querySelector("svg")!.lastElementChild!) }));
  const draw = [...el.querySelectorAll('.nr-line > svg > path[fill="none"]')].map((p) => ({ name: p.nextElementSibling!.querySelector("title")!.textContent!.replace(/ \S+ \S+: .*$/, "").trim(), dash: p.getAttribute("stroke-dasharray"), mark: kind(p.nextElementSibling!) }));
  return { key, draw };
});

for (const [ws, no] of SPACES) test(`작업공간 ${no}: 학교 8곳의 선 모양 · 점 모양이 모두 다르고 이름표와 그래프가 같음`, async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${ws}/naesin/school?c=${center[ws]}&y=${year}&s=${encodeURIComponent("과학")}`);
  const cards = page.locator(".main .card", { has: page.getByRole("img", { name: "점수 변화 그래프" }) });
  await expect(cards).toHaveCount(2, { timeout: 20_000 });
  await expect(cards.first().locator(".nr-legend li")).toHaveCount(9);
  await shot(page, `작업공간${no}_학교8곳`);
  if (TAG === "전") return;
  for (const [i, n] of [[0, 9], [1, 8]]) {
    const { key, draw } = await looks(cards.nth(i));
    expect(key.map((x) => x.name).filter((x) => x !== "센터 전체").sort()).toEqual([...SCHOOLS].sort());
    expect(new Set(key.map((x) => x.dash)).size, `선 모양 ${JSON.stringify(key)}`).toBe(n);
    expect(new Set(key.map((x) => x.mark)).size, `점 모양 ${JSON.stringify(key)}`).toBe(n);
    expect(draw.map(({ dash, mark }) => ({ dash, mark }))).toEqual(key.map(({ dash, mark }) => ({ dash, mark })));
  }
});
