// 학생 목록 칸 폭(원장님 12-29 "정렬 할 때마다 표 너비가 달라지는데요?"): 정렬 · 거르기 · 검색 · 굴림으로 보이는 줄이 바뀌어도 칸 폭이 그대로.
//   같은 표 도우미(table.ts · table_fit.ts)를 쓰는 다른 목록은 정렬만 본다(입시 목록). 자료는 모두 지어낸 가상 학생 300명(학교 빈칸 · 긴 학교 이름 · 구분 0~1개).
import { expect, test, type Page } from "@playwright/test";
import { OWNER, seedBase, sql, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

const S: J = {}, YEAR = calYear;
test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  resetDb();
  const { me } = await seedBase(request);
  const ws = (me.workspaces as J[]).map((w) => w.id as string);
  Object.assign(S, { A: ws[0], B: ws[1] });
  for (const w of ws.slice(0, 2)) {
    const c = (me.centers as J[]).filter((x) => x.workspace_id === w).map((x) => x.id as number);
    // 학교가 빈 학생 70명과 긴 이름 · 긴 학교 몇 명 — 정렬에 따라 앞 60줄의 글 길이가 크게 달라진다
    sql(`insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${w}', case when g % 40 = 0 then '가상긴이름학생' || g else '가상' || g end, (array[${c}]::int[])[1 + g % ${c.length}],
        case when g <= 70 then '' when g % 9 = 0 then '가상국제고등학교부설중학교' else '가상중' end, ${YEAR - 1} from generate_series(1, 300) g;`);
  }
  sql(`insert into people.student_tracks (student_id, track, school_year, status) select id, 'sci', ${YEAR + 2}, 'active' from people.students where workspace_id = '${S.A}' and entry_year = ${YEAR - 1} and (school_name <> '' or name like '%0'); analyze`);
});
const widths = (page: Page): Promise<number[]> => page.evaluate(async () => {
  for (let i = 0; i < 4; i++) await new Promise((ok) => requestAnimationFrame(ok)); // 폭 맞춤(table_fit.ts)은 그린 다음 그림 차례에
  return [...document.querySelectorAll(".content table.t thead th")].map((h) => Math.round(h.getBoundingClientRect().width));
});
const heads = (page: Page) => page.locator(".content table.t thead th");
async function open(page: Page, w: number, url: string): Promise<void> {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(url);
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect.poll(() => page.locator(".content tbody tr").count()).toBeGreaterThan(60);
}
/** 머리마다 두 번씩(오름 · 내림) 눌러 처음 폭과 견준다 */
async function sorted(page: Page, first: number[], where: string): Promise<void> {
  for (let i = 0; i < first.length; i++) for (const d of ["오름", "내림"]) {
    await heads(page).nth(i).click();
    expect(await widths(page), `${where} ${i + 1}째 칸 ${d}`).toEqual(first);
  }
}

for (const w of [1707, 1280]) for (const k of ["A", "B"]) {
  test(`학생 목록 작업공간 ${k} ${w}: 정렬 · 굴림 · 거르기 · 검색을 바꿔도 칸 폭이 그대로`, async ({ page }) => {
    await open(page, w, `/#/${S[k]}/students?y=all&k=all`);
    const first = await widths(page), where = `${k} ${w}`;
    await sorted(page, first, where);
    await page.locator(".content").evaluate((e) => { e.scrollTop = 6000; });
    expect(await widths(page), `${where} 굴림`).toEqual(first);
    // 글이 칸 밖으로 나가지 않음(긴 이름 · 긴 학교는 꺾인다)
    expect(await page.locator(".content table.t :is(th,td)").evaluateAll((x) => x.filter((c) => c.scrollWidth > c.clientWidth + 1).length), `${where} 칸 밖으로 나간 글`).toBe(0);
    // 검색하면 [최근 연도] 칸이 하나 더 나온다: 이름 · 센터 · 마지막 수정 칸은 그대로, 글자를 더 쳐도 그대로
    const keep = async (): Promise<number[]> => { const h = (await heads(page).allInnerTexts()).map((x) => x.replace(/[▲▼\s]/g, "")), x = await widths(page); return ["이름", "센터", "중1입학", "마지막수정"].map((n) => x[h.indexOf(n)]); };
    const box = page.getByLabel("학생 검색"), base = await keep();
    for (const q of ["가상긴", "가상1", "가상12"]) { await box.fill(q); expect(await keep(), `${where} 검색 ${q}`).toEqual(base); }
    await box.fill("없는이름"); expect(await keep(), `${where} 검색 결과 없음`).toEqual(base);
    await box.fill("");
    expect(await widths(page), `${where} 검색을 지움`).toEqual(first);
    if (k === "A") {
      await page.goto(`/#/${S.A}/students?y=all&k=none`);
      await expect.poll(() => page.locator(".content tbody tr").count()).toBeLessThan(120);
      expect(await widths(page), `${where} 구분 거르기`).toEqual(first);
    }
  });
}

test("입시 목록(폭을 자료에 맞추는 표)도 정렬을 바꿀 때 칸 폭이 그대로", async ({ page }) => {
  await open(page, 1707, `/#/${S.A}/record?sy=${YEAR + 2}`);
  await sorted(page, await widths(page), "입시 목록");
});
