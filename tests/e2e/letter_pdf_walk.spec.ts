// 327 학부모 안내장: 받는 분 없는 공용 PDF — 모든 반 공용(옛 '3개 반 공용 PDF') · 한 반 공용. [인쇄]가 연 인쇄 종이로 진짜 PDF 를 만들어 쪽 수 · 쪽 번호 · 반 이름 · 날짜 줄을 읽는다.
//   있던 시험(class_175a)은 한 반 공용의 종이 글만 본다. 자료는 모두 가상: 반 셋 · 학생 넷 · 회차 30날(두 쪽으로 넘어가게) · 안내 글.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "default", timeout: 150_000 });
const OWNER = "owner@test.kr", WS = "weiz", S: J = {}, one = shooter("letter_pdf"), OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/letter_pdf`;
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const md = (d: string) => d.slice(5).replace("-", "/");
const CLS = ["가상일반", "가상이반", "가상삼반"], KIDS: [string, number][] = [["가상하나", 0], ["가상두리", 0], ["가상세찬", 1], ["가상네모", 2]];
const DAYS = Array.from({ length: 30 }, (_, i) => day(-14 + i * 3));

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  mkdirSync(OUT, { recursive: true });
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, WS);
  await call("classSetup", { kind: "course", name: "가상 안내장과정" });
  const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "가상학기", starts_on: day(-20), ends_on: day(90) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"], ["화학", "과학"]]) await call("classSetup", { kind: "subject", course_id, name, category });
  for (const name of CLS) await call("classSetup", { kind: "class", course_id, name });
  await call("staffSave", { name: "가상갑쌤" });
  const m = await call("classMeta");
  S.term = m.terms[0].id; S.cls = CLS.map((n) => (m.classes as J[]).find((x) => x.name === n)!.id);
  const sub = (n: string) => (m.subjects as J[]).find((x) => x.name === n)!.id, staff_id = m.staff[0].id;
  for (const [i, on_date] of DAYS.entries()) await call("sessionSave", { term_id: S.term, on_date, start_t: "10:00", end_t: "12:00", week_label: `${Math.floor(i / 2) + 1}주차`,
    cells: [{ class_id: S.cls[0], subject_id: sub("대수"), staff_id }, { class_id: S.cls[1], subject_id: sub("물리") }, { class_id: S.cls[2], subject_id: sub("화학") }] });
  for (const [name, k] of KIDS) {
    const student_id = (await call("studentSave", { name, school_name: "가상중" })).id;
    await call("rosterAdd", { course_id, student_ids: [student_id] });
    const r = ((await call("rosterList", { course_id })).rows as J[]).find((x) => x.student_id === student_id)!;
    await call("rosterSave", { course_id, student_id, ver: r.ver, class_id: S.cls[k] });
  }
  for (const [part, value] of [["overview", "가상 개요 글"], ["rules", "가상 원칙 글"], ["notice", "가상 안내 글"]]) await call("letterTextSave", { course_id, part, value, from: "" });
  for (const n of ["대수", "물리", "화학"]) await call("syllabusSave", { term_id: S.term, subject_id: sub(n), field: "summary", value: `${n} 가상 요약`, from: "" });
});

/** [인쇄]를 누르고, 붙은 종이로 PDF 를 만들어 쪽마다 글을 돌려준다(쪽 그림도 남김) */
async function pdfOf(page: Page, name: string, btn = "인쇄"): Promise<{ title: string; pages: string[] }> {
  const W = () => page.evaluate(() => (window as unknown as { __t: string[] }).__t), n = (await W()).length;
  await page.getByRole("button", { name: btn, exact: true }).click();
  if (btn !== "인쇄") await expect(page.locator("#toasts")).toContainText("학생마다 새 쪽에서 시작해 한 파일로 저장됩니다.");
  await expect.poll(async () => (await W()).length, { timeout: 15_000 }).toBe(n + 1);
  expect(await page.locator("dialog[open]").count(), "다 채운 안내장은 묻지 않음").toBe(0);
  const title = (await W())[n]!, pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }), lib = `${import.meta.dirname}/../../node_modules/pdfjs-dist/legacy/build`;
  writeFileSync(`${OUT}/${name}.pdf`, pdf);
  const p = await page.context().newPage();
  await p.route("http://pdf.test/**", (r) => { const f = new URL(r.request().url()).pathname.slice(1); return f ? r.fulfill({ contentType: "text/javascript", body: readFileSync(`${lib}/${f}`, "utf8") }) : r.fulfill({ contentType: "text/html", body: "<body style='margin:0'></body>" }); });
  await p.goto("http://pdf.test/");
  const pages = await p.evaluate(async (b64) => {
    const at = "http://pdf.test/pdf.min.mjs", lib = await import(at), out: string[] = [];
    lib.GlobalWorkerOptions.workerSrc = "http://pdf.test/pdf.worker.min.mjs";
    const doc = await lib.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise;
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), v = pg.getViewport({ scale: 1.5 }), c = document.createElement("canvas");
      c.width = v.width; c.height = v.height; c.style.display = "block"; document.body.append(c); await pg.render({ canvas: c, viewport: v }).promise;
      out.push(((await pg.getTextContent()).items as { str?: string; hasEOL?: boolean }[]).map((x) => (x.str ?? "") + (x.hasEOL ? "\n" : "")).join(""));
    }
    return out;
  }, pdf.toString("base64"));
  for (let i = 0; i < pages.length; i++) await p.locator("canvas").nth(i).screenshot({ path: `${OUT}/${name}_${i + 1}쪽.png` });
  await p.close();
  return { title, pages };
}
/** 누르면 저장되는 PDF 파일: 이름과 쪽 수(파일은 사진 폴더에 남김) */
async function savedPdf(page: Page, name: string, btn = page.locator(".head").getByRole("button", { name: "PDF로 저장", exact: true })): Promise<{ file: string; pages: number }> {
  const dl = page.waitForEvent("download", { timeout: 60_000 });
  await btn.click();
  const f = await dl, b = readFileSync((await f.path())!);
  writeFileSync(`${OUT}/${name}.pdf`, b);
  return { file: f.suggestedFilename(), pages: b.toString("latin1").split("/Type /Page ").length - 1 };
}
const tight = (s: string) => s.replace(/\s+/g, "");

test("327 받는 분 없는 공용 PDF: 모든 반 공용은 세 반이 모두 · 한 반 공용은 그 반만 — 쪽 번호와 쪽 수가 맞고 날짜가 빠지거나 겹치지 않음", async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { print: () => void; __t: string[] }; w.__t = []; w.print = () => { w.__t.push(document.title); }; });
  await openAs(page, OWNER, `/#/${WS}/class/${S.term}/letter/letter/0`);
  const cond = page.locator(".head .cond"), art = page.locator('article[aria-label="학부모 안내장"]');
  await expect(cond.getByLabel("받는 분", { exact: true }).locator("option")).toHaveCount(5); // 이름 없이 한 장 + 넷
  await expect(cond.getByLabel("받는 분", { exact: true })).toHaveValue("");
  await expect(art).toContainText("가상 개요 글");
  await one(page, "모든반_화면");
  const look = (r: { pages: string[] }, info: string, has: string[], not: string[]) => {
    const all = tight(r.pages.join("\n"));
    expect(all).toContain(tight(info));
    for (const x of [...has, "가상 개요 글", "가상 원칙 글", "가상 안내 글"]) expect(all, x).toContain(tight(x));
    for (const x of [...not, ...KIDS.map(([n]) => n), "학부모님께", "아직", "설정에서"]) expect(all, x).not.toContain(tight(x));
    for (const d of DAYS) expect(all.split(`${md(d)}(`).length - 1, `${md(d)} 줄은 하나`).toBe(1);
    r.pages.forEach((t, i) => { expect(tight(t), `${i + 1}쪽 번호`).toContain(`${i + 1}/${r.pages.length}`); expect(tight(t).length, `${i + 1}쪽이 비지 않음`).toBeGreaterThan(120); });
  };
  const every = await pdfOf(page, "모든반_공용");
  console.log("모든 반", every.title, every.pages.length, "쪽");
  expect(every.title).toBe("가상 안내장과정 통합 안내장");
  expect(every.pages.length).toBe(2);
  look(every, "모든 반 공용", ["가상일반 2명", "가상이반 1명", "가상삼반 1명", "대수 가상 요약", "물리 가상 요약", "화학 가상 요약", "대수 (가상갑쌤)", "대수, 물리, 화학"], []);
  // 한 반 공용
  await cond.getByLabel("반", { exact: true }).selectOption(String(S.cls[1]));
  await expect(page).toHaveURL(new RegExp(`/letter/letter/${S.cls[1]}`));
  await expect(art).not.toContainText("가상일반");
  const single = await pdfOf(page, "한반_공용");
  console.log("한 반", single.title, single.pages.length, "쪽");
  expect(single.title).toBe("가상 안내장과정 가상이반 안내장");
  look(single, "가상이반 공용", ["가상이반 1명", "물리 가상 요약", "10:00 물리"], ["가상일반", "가상삼반", "대수", "화학"]);
});

test("327 옆 단추 [모든 학생 인쇄]: 학생마다 새 쪽에서 시작하고 쪽마다 그 학생 이름만 · 쪽 번호와 겹친 작은 머리글 없음", async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { print: () => void; __t: string[] }; w.__t = []; w.print = () => { w.__t.push(document.title); }; });
  await openAs(page, OWNER, `/#/${WS}/class/${S.term}/letter/letter/0`);
  await expect(page.locator('article[aria-label="학부모 안내장"]')).toContainText("가상 개요 글");
  const r = await pdfOf(page, "모든학생", `모든 학생 인쇄 (${KIDS.length}명)`), P = r.pages.map(tight);
  expect(P.length).toBe(KIDS.length * 2);
  for (const [n, k] of KIDS) {
    const at = P.findIndex((t) => t.includes(`${n}학생학부모님께`));
    expect(P[at], n).toContain(CLS[k]);
    expect(P[at], `${n} 첫 쪽`).toContain("반배정안내");
    for (const [x] of KIDS) if (x !== n) for (const t of [P[at]!, P[at + 1]!]) expect(t).not.toContain(x);
  }
  P.forEach((t, i) => {
    const n = tight(KIDS.find(([x]) => t.includes(x))?.[0] ?? "이름 없음");
    expect(t, `${i + 1}쪽: 쪽 번호 없음`).not.toMatch(/\d\/8(?!\d)/);
    expect(t.split(`${n}학생학부모님께·`).length - 1, `${i + 1}쪽: 꼬리에 누구 것인지(첫 쪽은 머리에도 한 번)`).toBe(t.includes("반배정안내") ? 2 : 1);
  });
});

test("[PDF로 저장]은 인쇄 창 없이 파일로 · 쪽 수는 인쇄와 같음 · 한 학생 것은 파일 이름에 그 이름 — [종이로 보기] 창 안의 단추도 같음", async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { print: () => void; __t: string[] }; w.__t = []; w.print = () => { w.__t.push(document.title); }; });
  await openAs(page, OWNER, `/#/${WS}/class/${S.term}/letter/letter/0`);
  const to = page.locator(".head .cond").getByLabel("받는 분", { exact: true }), art = page.locator('article[aria-label="학부모 안내장"]');
  await expect(art).toContainText("가상 개요 글");
  await expect(to.locator("option")).toHaveCount(5);
  expect(await savedPdf(page, "저장_모든반"), "모든 반 공용").toEqual({ file: "가상 안내장과정 통합 안내장.pdf", pages: 2 });
  await to.selectOption({ label: "가상하나" });
  await expect(page.getByTestId("letter-to")).toContainText("가상하나 학생 학부모님께");
  const kid = await savedPdf(page, "저장_한학생");
  expect(kid, "한 학생").toEqual({ file: "가상 안내장과정 통합 가상하나 안내장.pdf", pages: 2 });
  await page.getByRole("button", { name: "종이로 보기", exact: true }).click();
  const v = page.locator("dialog.pv"), sheet = v.locator(".paper.lt-page");
  await expect(sheet).toHaveCount(1);
  await expect(sheet).toContainText("가상하나 학생 학부모님께");
  await expect(v.locator(".pv-who")).toHaveText("가상하나 · 모든 반");
  await one(page, "종이로보기_한학생");
  expect(await savedPdf(page, "저장_창안", v.getByRole("button", { name: "PDF로 저장", exact: true })), "창 안의 [PDF로 저장]").toEqual(kid);
  expect(await page.evaluate(() => (window as unknown as { __t: string[] }).__t), "인쇄 창은 열리지 않음").toEqual([]);
  await v.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __t: string[] }).__t.length), "창 안의 [인쇄]").toBe(1);
});
