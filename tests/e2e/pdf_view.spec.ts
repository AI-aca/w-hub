// 창 안 PDF 공용 부품(shared/ui/pdf_view): ① 글꼴을 넣지 않은 한글 PDF 의 글자가 보임(글자표를 그때만 받음) ② 영문 PDF 는 글자표를 받지 않음
//   ③ 새 기능이 없는 브라우저 흉내에서도 그림 ④ 못 그리는 파일은 까닭과 [새 창으로 열기]. 쓰는 화면 하나(생기부 원본 창)로 본다 — 다른 화면의 시험은 저마다(admission_excases · admission_sci · admission_student).
//   저장소 응답은 가짜, 자료는 모두 가상. 사진은 SHOTS_DIR 아래 pdf_view/.
import { mkdirSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { fakeKoPdf, fakePdf } from "./fake_pdf";
import { testDb } from "./test_db";
import { API, WEB } from "./urls";

const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/pdf_view`;
const db = testDb();
test.beforeAll(async () => {
  resetDb();
  await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  const [c] = await db`select id from org.centers where workspace_id = 'weiz' order by id limit 1`;
  const [s] = await db`insert into people.students (workspace_id, name, center_id, school_name) values ('weiz', '가상원본', ${c.id}, '가상중학교') returning id`;
  await db`insert into people.student_tracks (student_id, track, school_year) values (${s.id}, 'sci', 2028)`;
  await db`insert into admission.record_files (student_id, stage, file_name, storage_bucket, storage_path, file_size, parsed_text, parsed_at) values (${s.id}, 'ALL', '가상.pdf', 'records', 'virtual/a.pdf', 1000, '가상 생기부 글 가상원본 가상중학교', now())`;
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size) values ('weiz', 'guide', '가상과학고', '2028 가상 요강.pdf', 'materials', 'guide/virtual.pdf', 1000)`;
});
test.afterAll(() => db.end());

/** 생기부 원본 창을 연다. got = 받은 글자표 이름들 */
async function openPdf(page: Page, body: Buffer | string, size = { width: 1707, height: 897 }) {
  const got: string[] = [];
  page.on("request", (r) => { const m = /\/((?:KSC|UniKS|Adobe-Korea1)[\w-]*?)(?:\.bcmap|-[\w-]{8}\.js)/.exec(r.url()); if (m) got.push(m[1]); });
  await prepare(page);
  await page.setViewportSize(size);
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body }));
  await page.route(API, (r: Route) => ((r.request().postData() ?? "").includes('"admRecordUrl"') ? r.fulfill({ json: { ok: true, url: `${WEB}/__fake_pdf/a.pdf` } }) : r.continue()));
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record");
  await page.locator(".content table.t tbody tr").filter({ hasText: "가상원본" }).locator('[data-act="record-file"]').click();
  const doc = page.getByRole("dialog").getByRole("document", { name: /생기부 원본$/ });
  return { doc, got };
}
/** 첫 쪽에 그려진 짙은 점 수(0 = 빈 쪽) */
const ink = (page: Page) => page.locator(".pdfv-page").first().evaluate((e) => {
  const c = e as HTMLCanvasElement, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] < 128) n++;
  return n;
});
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: `${OUT}/${name}.png` }); };

for (const size of [{ width: 1707, height: 897 }, { width: 1280, height: 800 }]) {
  test(`글꼴을 넣지 않은 한글 PDF: 글자가 보임 · 필요한 글자표만 받음(${size.width})`, async ({ page }) => {
    const { doc, got } = await openPdf(page, fakeKoPdf(), size);
    await expect(doc.getByRole("img", { name: "1쪽 / 1쪽" })).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
    await shot(page, `한글PDF_${size.width}`);
    expect(await ink(page), "글자가 그려짐").toBeGreaterThan(500);
    expect(got).toContain("KSCms-UHC-H");
    expect(got.length, `받은 글자표 ${got.join(", ")}`).toBeLessThanOrEqual(3);
  });
}

test("입학요강 [보기] 창: 글꼴을 넣지 않은 한글 PDF 의 글자가 보임(1707 · 1280)", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakeKoPdf() }));
  await page.route(API, (r: Route) => ((r.request().postData() ?? "").includes('"admMatUrl"') ? r.fulfill({ json: { ok: true, url: `${WEB}/__fake_pdf/mat.pdf`, seconds: 600 } }) : r.continue()));
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/apply/materials");
  await page.getByLabel("입학요강 목록").locator("tbody tr").first().getByRole("button", { name: /보기$/ }).click();
  const img = page.getByRole("dialog").getByRole("document", { name: "2028 가상 요강.pdf" }).getByRole("img", { name: "1쪽 / 1쪽" });
  for (const [width, height] of [[1707, 897], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await expect(img).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
    await expect.poll(() => ink(page), { message: "글자가 그려짐" }).toBeGreaterThan(500);
    await shot(page, `입학요강_한글PDF_${width}`);
  }
});

test("영문 · 글꼴을 넣은 PDF 는 글자표를 받지 않음", async ({ page }) => {
  const { doc, got } = await openPdf(page, fakePdf(1));
  await expect(doc.getByRole("img")).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
  expect(await ink(page)).toBeGreaterThan(500);
  expect(got).toEqual([]);
});

// 기본 묶음이 기대던 새 기능을 화면과 일꾼(worker) 양쪽에서 지우고 연다
for (const gone of ["Map.prototype.getOrInsertComputed", "Promise.try", "Uint8Array.prototype.toHex", "Math.sumPrecise"]) {
  test(`오래된 브라우저 흉내(${gone} 없음): 한글 PDF 가 그려짐`, async ({ page }) => {
    const cut = `{const p=${JSON.stringify(gone.split("."))};const l=p.pop();let o=globalThis;for(const x of p)o=o[x];delete o[l];}`;
    await page.addInitScript(cut);
    let cuts = 0;
    await page.route(/pdf\.worker/, async (r) => { const a = await r.fetch(), t = await a.text(); if (t.length < 10_000) return r.fulfill({ response: a }); cuts++; return r.fulfill({ response: a, body: cut + t }); });
    const { doc } = await openPdf(page, fakeKoPdf());
    await expect(doc.getByRole("img")).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
    expect(cuts, "일꾼에서도 지움").toBe(1);
    expect(await ink(page), "글자가 그려짐").toBeGreaterThan(500);
  });
}

test("못 그리는 파일: 쉬운 까닭과 [새 창으로 열기]", async ({ page }) => {
  const { doc } = await openPdf(page, "PDF 가 아닌 가상 글");
  await expect(doc.getByRole("alert")).toHaveText("원본을 창 안에 그리지 못했습니다. 새 창으로 열기", { timeout: 15_000 });
  await expect(doc.getByRole("alert").getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", `${WEB}/__fake_pdf/a.pdf`);
});
