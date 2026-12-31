// 입시 엑셀 백업의 학생 시트에 학생 · 학부모 연락처(원장님 12-28): 두 작업공간에서 받는 창의 안내 한 줄 → 받은 파일의 칸이 글자 그대로(빈 값 · 한쪽만 · 0 으로 시작하는 번호).
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 backup_contact/. BEFORE=1 이면 고치기 전 화면에서 같은 순서로 사진만 찍는다.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const BEFORE = !!process.env.BEFORE;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/backup_contact${BEFORE ? "/고치기전" : ""}`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
/** 이름 · 학생 연락처 · 학부모 연락처(가상) */
const ROWS = [["가상가온", "01000001111", "010-0000-2222"], ["가상나래", "", ""], ["가상다솜", "010-0000-3333", ""], ["가상라온", "", "0320004444"]];
const LINE = "연락처(학생 · 학부모)가 들어 있는 파일입니다";
let token = "";
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission'`);
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=${encodeURIComponent("원장")}`)).text();
  token = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "me")).centers as { workspace_id: string; id: number }[];
  for (const ws of ["weiz", "yonsei"]) for (const [name, a, b] of ROWS) {
    const id = (await call(request, "studentSave", { name, center_id: centers.find((c) => c.workspace_id === ws)!.id, school_name: "가상중학교" }, ws)).id as string;
    await call(request, "studentTrackSave", { student_id: id, school_year: 2028 }, ws);
    sql(`update people.students set student_phone = '${a}', parent_phone = '${b}' where id = '${id}'`);
  }
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission'`));

for (const [ws, ko] of [["weiz", "작업공간A"], ["yonsei", "작업공간B"]]) {
  test(`${ko}: 받는 창에 연락처 안내 → 학생 시트에 연락처 두 칸(글자 그대로)`, async ({ page }) => {
    test.setTimeout(180_000);
    await prepare(page);
    await page.setViewportSize({ width: 1707, height: 897 });
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/apply/settings`);
    const card = page.getByLabel("엑셀로 내보내기", { exact: true });
    await expect(card).toBeVisible({ timeout: 30_000 });
    if (!BEFORE) await expect(card).toContainText(LINE);
    await shot(page, `${ko}_1_설정칸`);
    await card.getByRole("button", { name: "엑셀로 내보내기" }).click();
    const d = page.getByRole("dialog", { name: "엑셀로 내보내기" });
    if (!BEFORE) await expect(d).toContainText(LINE);
    await shot(page, `${ko}_2_받는창`);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), d.getByRole("button", { name: "내려받기" }).click()]);
    const file = readFileSync(await dl.path()), [head, ...rows] = (await readXlsx(new Uint8Array(file)))[0].rows as unknown[][];
    writeFileSync(`${OUT}/${ko}_받은파일.xlsx`, file); // 사진 폴더에 같이 둔다(가상 자료)
    if (BEFORE) { expect(head).not.toContain("학생 연락처"); return; }
    const at = head.indexOf("학생 연락처"); // 작업공간 B 의 학생 시트에는 센터 칸이 없다
    expect(head.slice(0, at + 2)).toEqual([...(ws === "weiz" ? ["학생", "센터", "학교"] : ["학생", "학교"]), "학생 연락처", "학부모 연락처"]);
    for (const [name, a, b] of ROWS) expect(rows.find((r) => r[0] === name)!.slice(at, at + 2).map((x) => x ?? ""), name).toEqual([a, b]);
    // 엑셀에서 숫자로 읽혀 앞 0 이 사라지지 않게: 파일 안에서 글자 칸(inlineStr)
    expect(file.toString("utf8")).toMatch(/<c r="[CD]\d+"[^>]*t="inlineStr"><is><t[^>]*>01000001111</);
  });
}
