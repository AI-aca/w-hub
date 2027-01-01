// 표 한 칸에 단추 하나(요구 63 · 30): 합격 사례 ③ 보관된 원본 PDF · 실전특강 [반 · 휴회] 창의 휴회 표 · 입학요강 올리기에 실패한 줄.
//   칸마다 보이는 단추는 많아야 하나 · 단추는 칸 가운데 · 줄의 칸 수 = 머리 칸 수 · 1280 과 1707 에서 표가 상자 안. 자료는 모두 지어낸 가상 자료. 사진은 button_cells/.
import { execFileSync } from "node:child_process";
import { expect as base, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", KID = "가상휴회학생", db = testDb(), shot = shooter("button_cells");
test.beforeAll(() => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz'"], { stdio: "inherit" });
});
test.afterAll(() => db.end());

/** 두 폭에서: 칸마다 단추 하나 · 가운데 · 칸 수가 머리와 같음 · 표가 상자 안 */
async function oneEach(page: Page, t: Locator, name: string): Promise<void> {
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await t.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600); // 표 폭 맞춤
    await shot(page, `${name}_${w}`);
    const r = await t.evaluate((x) => {
      const tb = x as HTMLTableElement, heads = [...tb.tHead!.rows[0].cells].map((c) => c.innerText.trim()), many: string[] = [], off: string[] = [], cols: number[] = [];
      for (const row of tb.tBodies[0].rows) {
        cols.push(row.cells.length);
        for (const [i, c] of [...row.cells].entries()) {
          const b = [...c.querySelectorAll("button")].filter((e) => e.offsetWidth > 0), q = c.getBoundingClientRect();
          if (b.length > 1) many.push(`${heads[i]}: ${b.map((e) => e.innerText.trim()).join(" · ")}`);
          for (const e of b) { const p = e.getBoundingClientRect(), d = Math.round((p.left + p.right - q.left - q.right) / 2); if (Math.abs(d) > 2) off.push(`${heads[i]}: ${e.innerText.trim()} ${d}px`); }
        }
      }
      return { heads, many, off, cols: [...new Set(cols)], over: Math.round(tb.getBoundingClientRect().right - tb.closest(".tbox")!.getBoundingClientRect().right) };
    });
    console.log("단추 칸", name, w, JSON.stringify(r));
    expect.soft(r.many, `${name} ${w}: 단추가 둘 넘게 든 칸`).toEqual([]);
    expect.soft(r.off, `${name} ${w}: 가운데가 아닌 단추`).toEqual([]);
    expect.soft(r.cols, `${name} ${w}: 줄의 칸 수 = 머리 칸 수`).toEqual([r.heads.length]);
    expect.soft(r.over, `${name} ${w}: 표가 상자 안`).toBeLessThanOrEqual(1);
  }
}

test("합격 사례 ③ 보관된 원본 PDF: 단추마다 제 칸 · PDF 읽기에 실패한 파일 · 숨긴 파일 보기", async ({ page }) => {
  const add = (person: string, school: string, status: string, o: { archived?: boolean; size?: number } = {}) => db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, status)
    values ('weiz', 'sci_final', ${person}, ${school}, 'exemplars', ${`${person}.pdf`}, ${o.size ?? 523456}, ${status}, ${status === "done" ? "가상 합격자 생기부 글 ".repeat(30) : ""}, ${o.archived ? "archived" : "active"})`;
  await add("가상합격하나", "가상중", "done"); await add("가상합격둘", "가상한빛대학교사범대학부속중학교", "done", { size: 15_800_000 }); await add("가상숨김", "가상중", "done", { archived: true });
  await openAs(page, OWNER, "/#/weiz/record/exemplars", 60_000);
  const card = page.getByLabel("보관된 원본 PDF"), t = card.locator("table"), row = (n: string) => t.locator("tbody tr").filter({ hasText: n });
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await oneEach(page, t, "1_합격사례_원본");
  if (!process.env.BEFORE) await expect(t.locator("thead th")).toHaveText(["파일명", "구분", "크기", "올린 날", "문장", /^생기부\s*보기$/, /^다시 모으기 ·\s*다시 읽기$/, /^이름·학교\s*고치기$/, "숨기기", "완전히 삭제"]);
  await add("가상실패", "", "failed");
  await page.reload();
  await expect(row("가상실패").getByRole("button", { name: "PDF 다시 읽기" })).toBeVisible();
  await oneEach(page, t, "2_합격사례_바꾸기실패");
  await card.getByText("숨긴 파일 보기").click();
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(row("가상숨김").getByRole("button", { name: "다시 보이기" })).toBeVisible();
  await oneEach(page, t, "3_합격사례_숨긴파일");
});

test("입학요강 올리기: 실패한 줄의 [다시 보내기]와 [빼기]가 따로 한 칸씩", async ({ page }) => {
  await page.route(API, (r) => ((r.request().postDataJSON() as J).action === "admMatUploadUrl" ? r.fulfill({ json: { ok: false, error: "가상으로 막음" } }) : r.fallback()));
  await openAs(page, OWNER, "/#/weiz/apply/materials", 60_000);
  const card = page.getByLabel("입학요강 올리기"), t = card.locator("table"), pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  await page.getByLabel("입학요강 PDF 고르기").setInputFiles(pdf("2027 가상 요강 하나.pdf"));
  await card.getByRole("button", { name: "1개 올리기" }).click();
  await expect(t).toContainText("실패");
  await page.getByLabel("입학요강 PDF 고르기").setInputFiles(pdf("2027 가상 요강 둘.pdf"));
  await expect(t.locator("tbody tr")).toHaveCount(2);
  await oneEach(page, t, "4_요강올리기_실패");
  await card.getByRole("button", { name: "1번째 파일 빼기" }).click();
  await expect(t.locator("tbody tr")).toHaveCount(1);
});

test("실전특강 [반 · 휴회] 창: 휴회 줄의 [고치기]와 [거두기], 고치는 중의 [저장]과 [취소]가 따로 한 칸씩", async ({ page, request }) => {
  const T = await token(request, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, T, "weiz");
  await call("classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상1반" });
  const m = await call("classMeta"), cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  const s = await call("studentSave", { name: KID, center_id: cid, school_name: "가상중" });
  await call("rosterAdd", { course_id: course, student_ids: [s.id] });
  const r = ((await call("rosterList", { course_id: course })).rows as J[])[0];
  await call("rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: m.classes[0].id });
  await openAs(page, OWNER, `/#/weiz/class/${m.terms[0].id}/roster`, 60_000);
  await page.getByRole("button", { name: `반 옮기기·쉬기: ${KID}` }).click();
  const d = page.getByRole("dialog", { name: "반 옮기기 · 휴회" }), t = d.getByTestId("pause-list");
  await d.getByRole("tab", { name: "휴회 · 복귀" }).click();
  for (const [from, to] of [["2026-03-25", "2026-04-08"], ["2026-05-06", "2026-05-20"]]) {
    await d.getByLabel("휴회 시작 날").fill(from); await d.getByLabel("휴회 복귀 날").fill(to); await d.getByLabel("휴회 메모", { exact: true }).fill("가상 휴회 메모");
    await d.getByRole("button", { name: "휴회 넣기" }).click();
    await expect(t).toContainText(from);
  }
  await oneEach(page, t, "5_휴회표");
  await d.getByRole("button", { name: "2026-03-25 휴회 고치기" }).click();
  await expect(d.getByTestId("pause-edit")).toBeVisible();
  await oneEach(page, t, "6_휴회표_고치는중");
  await d.getByLabel("고칠 휴회 메모").fill("가상 고친 메모");
  await d.getByTestId("pause-edit").getByRole("button", { name: "저장" }).click();
  await expect(t).toContainText("가상 고친 메모");
});
