// 인쇄물 점검(인쇄 미리보기 A4): [인쇄] · [PDF] 를 누른 뒤 종이가 있는 동안 부른다(인쇄를 끝내지는 않음 — 끝은 부른 쪽이 afterprint 로).
//   ① 인쇄 모양(print 매체)에서 종이 밖 화면 · 종이 안 화면용 단추 · 입력 칸이 찍히는지
//   ② 종이 폭을 넘는 칸(머리 선 밖으로 나감) · 종이 높이를 넘어 잘린 쪽(paper.ts markOver 의 .over)
//   ③ 표 줄이 쪽 나눔에서 잘리지 않게 줄마다 break-inside:avoid 인지
//   ④ 실제 A4 PDF(Chrome 인쇄와 같은 길): 쪽 수 · 빈 쪽 · 쪽 밖으로 나간 글자
//   ⑤ 미리보기 사진 한 장 = 그 PDF 를 pdf.js 로 그린 쪽들(위에서 아래로, 최대 6쪽)
//   자료에는 작업공간 이름이 들어가므로 사진에서 가린다(종이 머리 · 꼬리 · 쪽 여백 칸 글은 PDF 로 그리기 전에 바꿔 둔다).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Locator, type Page } from "@playwright/test";

export interface PrintAudit {
  name: string; pages: number; blank: number[]; outside: string[]; controls: string[]; wide: string[]; over: number; rowsLoose: number; clipped: string[];
}
const req = createRequire(import.meta.url);
const PDFJS = req.resolve("pdfjs-dist/build/pdf.min.mjs").replace(/[\\/]pdf\.min\.mjs$/, "");

/** 시험 DB 의 센터 이름(사진에서 가릴 것 — 씨앗 자료의 이름이 실제처럼 보일 수 있어 모두 가린다). 한 번만 읽는다 */
let centers: string[] | null = null;
async function centerNames(): Promise<string[]> {
  if (centers) return centers;
  const { testDb } = await import("./test_db");
  const db = testDb();
  try { centers = (await db`select name from org.centers`).map((r) => String(r.name)).filter((x) => x.length > 1); } finally { await db.end({ timeout: 1 }); }
  return centers;
}

/** 이름 가리기: 작업공간 이름(종이 머리 · 꼬리 · 위 띠 탭)과 센터 이름이 든 글을 사진에서 바꿔 보인다.
 *  화면 틀(lit)이 그린 글은 건드리지 않고(글을 바꾸면 다음 그리기가 깨짐) 그 요소를 글꼴 크기 0 + ::after(바꾼 글)로 보인다. 쪽 여백 칸(@page 글)은 글을 바꾼다 */
async function mask(page: Page): Promise<void> {
  const cs = await centerNames();
  await page.evaluate((cs) => {
    const S = ".paper-org, .paper-f > span:last-child, .dg-org, .top .ws-switch [role=tab]";
    const ws = [...new Set([...document.querySelectorAll(S)].map((e) => (e.textContent ?? "").trim()).filter((x) => x.length > 1))];
    const rep: [string, string][] = [...ws.map((n): [string, string] => [n, "작업공간 X"]), ...cs.map((n): [string, string] => [n, "센터 X"])].sort((a, b) => b[0].length - a[0].length);
    const swap = (t: string) => rep.reduce((x, [n, to]) => x.split(n).join(to), t);
    const st = document.createElement("style");
    st.textContent = "[data-mtx]{font-size:0!important}[data-mtx]::after{content:attr(data-mtx);font-size:var(--mfs)}";
    st.dataset.mask = "1";
    document.head.appendChild(st);
    const hit = new Set<HTMLElement>();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const t = n.textContent ?? ""; if (rep.some(([x]) => t.includes(x)) && n.parentElement) hit.add(n.parentElement); }
    for (const e of hit) { e.style.setProperty("--mfs", getComputedStyle(e).fontSize); e.dataset.mtx = swap((e.textContent ?? "").replace(/\s+/g, " ").trim()); }
    for (const x of document.querySelectorAll("head style:not([data-mask])")) if (x.textContent && rep.some(([n]) => x.textContent!.includes(n))) x.textContent = swap(x.textContent);
  }, cs);
}
async function unmask(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelector("style[data-mask]")?.remove();
    for (const e of document.querySelectorAll<HTMLElement>("[data-mtx]")) { delete e.dataset.mtx; e.style.removeProperty("--mfs"); }
  });
}

/** 종이(paper = 종이 고르개, 기본은 공용 인쇄 자리의 종이)를 점검하고 미리보기 사진을 out/name.png 로. 흠이 있으면 실패 */
export async function auditPrint(page: Page, out: string, name: string, o: { paper?: string; land?: boolean; allowPages?: number } = {}): Promise<PrintAudit> {
  const sel = o.paper ?? "#paper-print .paper, #paper-print .mrp";
  await expect(page.locator(sel).first()).toBeAttached({ timeout: 20_000 });
  // 공용 인쇄(paper.ts printPapers)는 종이를 그리고 한 프레임 뒤에 인쇄 모양(body.pr-paper = 종이 밖 숨김 · 쪽 꾸밈)을 입힌 다음 바로 window.print 를 부른다.
  //   종이만 보고 재면 그 한 프레임 사이가 걸려 '종이 밖 화면'으로 잘못 잡힌다 — 인쇄 창이 열리는 때와 같은 상태가 된 뒤에 잰다(이름 가리기도 쪽 꾸밈 뒤라야 여백 칸까지 가린다)
  if (await page.locator("#paper-print").count()) await expect(page.locator("body"), `${name}: 인쇄 모양(pr-paper)을 입지 않음`).toHaveClass(/(^|\s)pr-paper(\s|$)/);
  await mask(page);
  await page.emulateMedia({ media: "print" });
  const dom = await page.evaluate((sel) => {
    const papers = [...document.querySelectorAll<HTMLElement>(sel)];
    const shown = (e: Element) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const tag = (e: Element) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}「${(e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 24)}」`;
    const inPaper = (e: Element) => papers.some((p) => p.contains(e));
    // ① 종이 밖: 공용 인쇄 자리를 쓰는 종이는 body 아래 다른 것이 안 보여야 · 화면에 그대로 찍는 종이(.dg 등)는 단추 · 입력 칸만 본다
    const pp = document.getElementById("paper-print");
    const outside = pp ? [...document.body.children].filter((e) => e !== pp && shown(e)).map(tag) : [];
    //   화면에 그대로 찍는 종이도: 종이 밖 고정 자리 요소(닫히는 창의 판 · 알림 등)가 보이면 쪽마다 찍힌다
    for (const e of document.querySelectorAll("body *")) if (!inPaper(e) && !e.closest("#paper-print") && getComputedStyle(e).position === "fixed" && shown(e) && !outside.includes(tag(e))) outside.push(tag(e));
    const ctl = [...document.querySelectorAll("button, input:not([type=hidden]), select, textarea, .btn")].filter((e) => shown(e) && (pp ? inPaper(e) : true)).map(tag);
    // ② 종이 폭을 넘는 칸: 종이 안쪽(안 여백 뺀) 오른쪽보다 1px 넘게 나간 것 — 맨 바깥 것만
    const wide: string[] = [];
    for (const p of papers) {
      const r = p.getBoundingClientRect(), cs = getComputedStyle(p);
      const L = r.left + parseFloat(cs.paddingLeft) - 1, R = r.right - parseFloat(cs.paddingRight) + 1;
      const bad = [...p.querySelectorAll<HTMLElement>("*")].filter((e) => { if (!shown(e)) return false; const b = e.getBoundingClientRect(); return b.right > R || b.left < L; });
      for (const e of bad) if (!bad.some((x) => x !== e && x.contains(e))) wide.push(`${tag(e)} ${Math.round(e.getBoundingClientRect().right - R)}px`);
    }
    const over = papers.filter((p) => p.classList.contains("over")).length;
    // ③ 표 줄 쪽 나눔
    const rowsLoose = papers.flatMap((p) => [...p.querySelectorAll("tr")]).filter((t) => shown(t) && !/avoid/.test(getComputedStyle(t).breakInside)).length;
    return { outside, ctl, wide: wide.slice(0, 12), over, rowsLoose };
  }, sel);
  // ④ A4 PDF
  const pdf = await page.pdf({ format: "A4", landscape: !!o.land, printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: null });
  await unmask(page);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const d = await pdfjs.getDocument({ data: new Uint8Array(pdf), isEvalSupported: false, verbosity: 0 }).promise;
  const blank: number[] = [], clipped: string[] = [];
  for (let i = 1; i <= d.numPages; i++) {
    const pg = await d.getPage(i), [, , w, h] = pg.view;
    const items = (await pg.getTextContent()).items.filter((t) => "str" in t && t.str.trim()) as { str: string; transform: number[]; width: number }[];
    const ops = (await pg.getOperatorList()).fnArray.length;
    if (!items.length && ops < 12) blank.push(i);
    for (const t of items) {
      const x = t.transform[4], y = t.transform[5];
      if (x < -1 || x + t.width > w + 1 || y < -1 || y > h + 1) clipped.push(`${i}쪽「${t.str.slice(0, 16)}」`);
    }
  }
  // ⑤ 미리보기: pdf.js 로 쪽을 그려 한 장
  mkdirSync(out, { recursive: true });
  const v = await page.context().newPage();
  await v.route("http://pdfjs.test/**", (r) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (f === "view.html") return r.fulfill({ contentType: "text/html", body: "<!doctype html><body style='margin:0;background:#9aa3ad'><div id=p style='display:flex;flex-direction:column;align-items:center;gap:14px;padding:14px'></div></body>" });
    return r.fulfill({ contentType: "text/javascript", body: readFileSync(`${PDFJS}/${f}`) });
  });
  await v.goto("http://pdfjs.test/view.html");
  const n = await v.evaluate(async (b64) => {
    const lib = await import("http://pdfjs.test/pdf.min.mjs" as string);
    lib.GlobalWorkerOptions.workerSrc = "http://pdfjs.test/pdf.worker.min.mjs";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const doc = await lib.getDocument({ data: bytes }).promise;
    for (let i = 1; i <= Math.min(6, doc.numPages); i++) {
      const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 96 / 72 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; c.style.boxShadow = "0 1px 4px #0006"; c.style.background = "#fff";
      document.getElementById("p")!.appendChild(c);
      await pg.render({ canvasContext: c.getContext("2d")!, viewport: vp, canvas: c }).promise;
    }
    return doc.numPages as number;
  }, Buffer.from(pdf).toString("base64"));
  await v.setViewportSize({ width: o.land ? 1180 : 830, height: 900 });
  await v.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  await v.close();
  const res: PrintAudit = { name, pages: n, blank, outside: dom.outside, controls: dom.ctl, wide: dom.wide, over: dom.over, rowsLoose: dom.rowsLoose, clipped: clipped.slice(0, 12) };
  writeFileSync(`${out}/${name}.json`, JSON.stringify(res, null, 1));
  console.log(`[인쇄물] ${name} 쪽 ${n} · 빈 쪽 ${blank.length} · 밖 ${res.outside.length} · 단추 ${res.controls.length} · 넘침 ${res.wide.length} · 잘린 쪽 ${res.over} · 느슨한 줄 ${res.rowsLoose} · 쪽 밖 글자 ${res.clipped.length}`);
  expect.soft(res.blank, `${name}: 빈 쪽`).toEqual([]);
  expect.soft(res.outside, `${name}: 종이 밖 화면이 찍힘`).toEqual([]);
  expect.soft(res.controls, `${name}: 화면용 단추 · 입력 칸이 찍힘`).toEqual([]);
  expect.soft(res.wide, `${name}: 종이 폭을 넘음`).toEqual([]);
  expect.soft(res.over, `${name}: 종이 높이를 넘어 잘림`).toBe(0);
  expect.soft(res.rowsLoose, `${name}: 쪽 나눔에서 잘릴 수 있는 표 줄`).toBe(0);
  expect.soft(res.clipped, `${name}: 쪽 밖으로 나간 글자`).toEqual([]);
  if (o.allowPages) expect.soft(n, `${name}: 쪽 수`).toBeLessThanOrEqual(o.allowPages);
  return res;
}

/** 그림으로 만든 PDF 파일(생기부 진단 결과표 [PDF로 저장] — 쪽마다 JPEG 한 장) 점검: 쪽 수 · A4 크기 · 빈 쪽(그림에 글자색 점이 거의 없음)
 *  · 쪽 사이 잘림(이어지는 쪽의 그림 위 끝(위 여백 14mm) 바로 아래 줄에 진한 점 = 글자가 쪽 경계에서 잘림. 새 종이로 시작하는 쪽은 뺌) + 미리보기 사진. 글자 층이 없어 글로는 못 본다 */
export async function auditPdfFile(page: Page, out: string, name: string, bytes: Uint8Array, o: { minPages?: number; maxPages?: number; topMm?: number; /** PR 사진으로도 남김(PR 번호/영문 이름) */ photo?: string } = {}): Promise<{ pages: number; blank: number[]; cut: number[]; a4: boolean }> {
  mkdirSync(out, { recursive: true });
  const v = await page.context().newPage();
  await v.route("http://pdfjs.test/**", (r) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (f === "view.html") return r.fulfill({ contentType: "text/html", body: "<!doctype html><body style='margin:0;background:#9aa3ad'><div id=p style='display:flex;flex-direction:column;align-items:center;gap:14px;padding:14px'></div></body>" });
    return r.fulfill({ contentType: "text/javascript", body: readFileSync(`${PDFJS}/${f}`) });
  });
  await v.goto("http://pdfjs.test/view.html");
  const r = await v.evaluate(async ([b64, topMm]) => {
    const lib = await import("http://pdfjs.test/pdf.min.mjs" as string);
    lib.GlobalWorkerOptions.workerSrc = "http://pdfjs.test/pdf.worker.min.mjs";
    const bytes = Uint8Array.from(atob(b64 as string), (c) => c.charCodeAt(0));
    const doc = await lib.getDocument({ data: bytes }).promise;
    const blank: number[] = [], cut: number[] = [];
    let a4 = true;
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), [, , w, h] = pg.view as number[];
      if (Math.abs(w - 595.28) > 2 || Math.abs(h - 841.89) > 2) a4 = false;
      const vp = pg.getViewport({ scale: 96 / 72 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; c.style.boxShadow = "0 1px 4px #0006";
      if (i <= 6) document.getElementById("p")!.appendChild(c);
      await pg.render({ canvasContext: c.getContext("2d")!, viewport: vp, canvas: c }).promise;
      const g = c.getContext("2d")!, img = g.getImageData(0, 0, c.width, c.height).data;
      const dark = (y: number) => { let n = 0; for (let x = 0; x < c.width; x++) { const k = (y * c.width + x) * 4; if (0.3 * img[k] + 0.59 * img[k + 1] + 0.11 * img[k + 2] < 110) n++; } return n; };
      let ink = 0; for (let y = 0; y < c.height; y += 2) ink += dark(y);
      if (ink < 200) blank.push(i);
      // 새 종이(머리 제목 + 아래 긴 진한 선)로 시작하는 쪽은 경계가 아니다 — 위 70px 안에 폭 60% 넘는 진한 줄이 있으면 건너뜀
      if (i > 1) {
        const y0 = Math.ceil(c.height * (topMm as number) / 297) + 1;
        let head = false; for (let y = y0; y < y0 + 70; y++) if (dark(y) > c.width * 0.6) { head = true; break; }
        if (!head && dark(y0) + dark(y0 + 1) > 6) cut.push(i);
      }
    }
    return { pages: doc.numPages as number, blank, cut, a4 };
  }, [Buffer.from(bytes).toString("base64"), o.topMm ?? 14] as const);
  await v.setViewportSize({ width: 830, height: 900 });
  await v.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  if (o.photo) { // 누구나 받는 사진이라 작업공간 이름 자리(첫 쪽 머리 왼쪽 · 쪽마다 아래 오른쪽)는 흰 칸으로 덮는다
    await v.evaluate(() => [...document.querySelectorAll("canvas")].forEach((c, i) => {
      const g = c.getContext("2d")!, k = c.width / 794;
      g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#fff";
      if (!i) g.fillRect(85 * k, 50 * k, 250 * k, 45 * k);
      g.fillRect(560 * k, 1080 * k, 220 * k, 40 * k);
    }));
    await v.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/pr/${o.photo}.png`, fullPage: true });
  }
  await v.close();
  writeFileSync(`${out}/${name}.json`, JSON.stringify(r, null, 1));
  console.log(`[PDF 파일] ${name} 쪽 ${r.pages} · A4 ${r.a4 ? "예" : "아니오"} · 빈 쪽 ${r.blank.length} · 쪽 사이 잘림 ${r.cut.length}`);
  expect.soft(r.a4, `${name}: A4 크기`).toBe(true);
  expect.soft(r.blank, `${name}: 빈 쪽`).toEqual([]);
  expect.soft(r.cut, `${name}: 쪽 경계에서 잘린 글자`).toEqual([]);
  if (o.minPages) expect.soft(r.pages, `${name}: 쪽 수(아래)`).toBeGreaterThanOrEqual(o.minPages);
  if (o.maxPages) expect.soft(r.pages, `${name}: 쪽 수(위)`).toBeLessThanOrEqual(o.maxPages);
  return r;
}

/** 파일을 내려받는 순간(그림을 찍은 종이가 아직 화면 밖에 있음) 그 종이에서 ① 안쪽 폭을 넘은 것 ② 서로 겹친 표를 센다.
 *  파일에는 쪽마다 그림 한 장뿐이라 파일만으로는 표가 겹치거나 오른쪽 칸이 잘린 것을 알 수 없다(일별 · 주별 · 월별 보고가 '잘림 0'으로 통과했던 까닭) */
async function watchPaper(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __flaws: string[] | null; __made?: typeof URL.createObjectURL };
    const make = w.__made ??= URL.createObjectURL.bind(URL);
    w.__flaws = null;
    URL.createObjectURL = (b: Blob) => {
      const root = [...document.body.children].map((e) => e.shadowRoot?.querySelector(".paper-shot")).find(Boolean);
      if (root) {
        const out: string[] = [], say = (e: Element) => `${e.tagName.toLowerCase()}「${(e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 24)}」`;
        for (const p of root.querySelectorAll<HTMLElement>(".paper")) {
          const r = p.getBoundingClientRect(), cs = getComputedStyle(p), L = r.left + parseFloat(cs.paddingLeft) - 1, R = r.right - parseFloat(cs.paddingRight) + 1;
          const bad = [...p.querySelectorAll("*")].filter((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height > 0 && !e.parentElement?.closest("svg") && (x.right > R || x.left < L); });
          for (const e of bad) if (!bad.some((x) => x !== e && x.contains(e))) out.push(`폭 넘음 ${say(e)} ${Math.round(e.getBoundingClientRect().right - R)}px`);
          const ts = [...p.querySelectorAll("table")].map((e) => [e, e.getBoundingClientRect()] as const).filter(([, x]) => x.width > 0 && x.height > 0);
          ts.forEach(([a, x], i) => { for (const [b, y] of ts.slice(i + 1)) if (!a.contains(b) && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) out.push(`겹침 ${say(a)} × ${say(b)}`); });
        }
        w.__flaws = out.slice(0, 12);
      }
      return make(b);
    };
  });
}

/** 보기 창 [PDF로 저장](shared/ui/paper_pdf.ts): 인쇄 창을 열지 않고 파일이 바로 저장됨 · 파일 이름 · 저장된 파일 점검(A4 · 빈 쪽 · 쪽 경계 잘림) · 종이 폭을 넘거나 겹친 표 없음(paperFlaws) · 그림 폭 = A4 288dpi · 화면 밖에 그린 종이를 치움 */
export async function savedPdf(page: Page, btn: Locator, out: string, name: string, file: string | RegExp, o: { minPages?: number; maxPages?: number; photo?: string } = {}): Promise<void> {
  await page.evaluate(() => { const w = window as unknown as { __pr: number }; w.__pr = 0; window.print = () => { w.__pr++; }; });
  await watchPaper(page);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), btn.click()]);
  const flaws = await page.evaluate(() => (window as unknown as { __flaws: string[] | null }).__flaws);
  if (typeof file === "string") expect(dl.suggestedFilename()).toBe(file); else expect(dl.suggestedFilename()).toMatch(file);
  const bytes = readFileSync((await dl.path())!);
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(await page.evaluate(() => (window as unknown as { __pr: number }).__pr), `${name}: 인쇄 창을 열지 않음`).toBe(0);
  const widths = [...bytes.toString("latin1").matchAll(/\/Width (\d+)/g)].map((m) => Number(m[1]));
  // 알림은 몇 초 뒤 사라지므로 파일을 훑기 전에 먼저 봄(쪽마다 그림 한 장이라 그림 수 = 쪽 수, 아래에서 다시 맞춰 봄)
  await expect(page.locator("#toasts .toast").filter({ hasText: `PDF를 저장했습니다. (${widths.length}쪽)` }).last()).toBeVisible();
  expect.soft(flaws, `${name}: 저장한 종이에서 폭을 넘거나 겹친 것(null = 종이를 못 찾음)`).toEqual([]);
  const { pages } = await auditPdfFile(page, out, `${name}_PDF파일`, bytes, o);
  expect(widths, `${name}: 쪽마다 그림 한 장 · 폭 794px 의 3배`).toEqual(Array.from({ length: pages }, () => 2382));
  await expect(page.locator(".paper-shot")).toHaveCount(0);
}
