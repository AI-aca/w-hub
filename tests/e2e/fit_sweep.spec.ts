// 사이트 전체 훑기: 아래 잘림 · 겹친 굴림(원장님 말씀 12-23 "아래가 짤린 듯한 느낌이 또 있을 거예요"). 원장님 노트북 크롬의 실제 보이는 넓이 1707×897.
//   화면 목록은 손으로 적지 않고 찾아 간다: 위 띠 메뉴 → 왼쪽 목록의 모든 줄 → 머리 탭, 학생 한 명 화면의 탭, 작업공간 A · B.
//   화면마다 잰다(아래 RULES):
//     겹친굴림  본문(main.main>.content)도 굴러가고 그 안의 상자도 굴러감 — 두 번 내려야 끝이 보임
//     붙박이잘림  붙박이(sticky · fixed) 칸이 본문을 끝까지 내려도 창 아래로 나감
//     문서굴림  창 자체(document)가 굴러감 — 이 사이트는 본문 상자만 굴러가야 함
//     단추둘째줄  머리의 주된 단추가 제목 줄 아래로 내려감
//     표가로넘침  표 상자(.tbox)가 옆으로 넘쳐 오른쪽 칸이 가려짐(1707 에서)
//     창잘림  머리 · 본문의 창 여는 단추(＋ · 추가 · 붙여넣기 · 바뀐 내역 등 — 지우기 · 저장 · AI 는 누르지 않음)로 연 창의 아래 끝 · 아래 단추가 창 밖, 창 본문 안에 굴림 상자가 또 있음
//   긴 목록 화면이 본문째 굴러가는 것은 흠이 아니다(안쪽 굴림과 겹칠 때만). 걸린 화면은 897 사진. 결과 표 = OUT/sweep.md · sweep.json.
//   자료: 시험 DB 기본 자료 + 가상 학생 45명(달빛) · 입시 · 모의고사 한 회 · 실전특강 반 — 많은 경우. 적은 경우는 작업공간 B(기본 자료만).
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/fit_sweep`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const W = 1707, H = 897;
const S: J = {};
const kstDay = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: string, k: number) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
const year = new Date().getFullYear();

/** 창 여는 단추로 볼 이름 · 누르지 않을 이름 */
const OPEN = /^(\+|＋)|추가$|붙여넣기|바뀐 내역|학생 넣기|학생 등록|여러 명|정보 고치기|사용 안내|과목 설정|반 설정|기록 보기$/;
const NEVER = /삭제|지우|초기화|끝내기|저장|보내기|복사|잠금|반려|진단|만들기|내보내기|엑셀 받기|다운|로그아웃|확정|되돌리|빼기|취소/;

/** 훑은 화면 수 아래 끝(12-23 잰 값 A 65 · B 54 에서 여유) · 옆으로 넘치는 것을 두는 넓은 표 화면(모의고사 성적 입력 · 종합성적 — 과목 칸이 많음, 판단 표) */
const MIN_SCREENS: Record<string, number> = { weiz: 58, yonsei: 48 };
const WIDE_OK = /^#\/weiz\/mock(\/\d+\/(input|total))?$/;

interface Row { ws: string; route: string; title: string; hits: string[]; detail: string[] }
const rows: Row[] = [];
const opened: string[] = []; // 연 창(창 시험을 실제로 했는지)

const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}" });
let shotN = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  shotN++;
  await maskWs(page);
  // 시드 센터 이름은 실제 이름처럼 보여 사진에서 가린다(가상 센터 달빛 · 물빛만 보이게)
  await page.evaluate((hide: string[]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) for (const h of hide) if (t.nodeValue?.includes(h)) t.nodeValue = t.nodeValue.split(h).join("센터"); }, (S.hide ?? []) as string[]);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${String(shotN).padStart(3, "0")}_${name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60)}.png` });
}
const idle = async (page: Page) => {
  await expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};

/** 지금 화면을 잰다(본문 맨 위에서 한 번, 맨 아래까지 굴린 뒤 한 번) */
async function measure(page: Page): Promise<{ hits: string[]; detail: string[] }> {
  return await page.evaluate(() => {
    const hits = new Set<string>(), detail: string[] = [];
    const vh = innerHeight, c = document.querySelector("main.main>.content") as HTMLElement | null;
    const name = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${[...e.classList].slice(0, 3).map((x) => "." + x).join("")}${e.getAttribute("aria-label") ? `[${e.getAttribute("aria-label")}]` : ""}`;
    const shown = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const doc = document.scrollingElement!;
    if (doc.scrollHeight - vh > 2) { hits.add("문서굴림"); detail.push(`문서 ${doc.scrollHeight}/${vh}`); }
    const cScroll = c ? c.scrollHeight - c.clientHeight : 0;
    // 안쪽 굴림 상자: 세로로 굴러가는 것(글 칸 포함). 높이 40 아래 · 숨은 것은 뺌
    const inner = c ? [...c.querySelectorAll<HTMLElement>("*")].filter((e) => {
      const cs = getComputedStyle(e);
      return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 40 && shown(e);
    }) : [];
    if (cScroll > 2 && inner.length) { hits.add("겹친굴림"); detail.push(`본문 +${cScroll} · 안쪽 ${inner.slice(0, 4).map((e) => `${name(e)}(+${e.scrollHeight - e.clientHeight})`).join(", ")}`); }
    // 머리의 주된 단추가 제목 줄 아래로
    const pri = document.querySelector(".head .hrow .btn.pri"), ti = document.querySelector(".head .hrow>.title");
    if (pri && ti && shown(pri) && pri.getBoundingClientRect().top >= ti.getBoundingClientRect().bottom - 2) { hits.add("단추둘째줄"); detail.push(`주된 단추 ${(pri as HTMLElement).innerText.trim()}`); }
    // 표 가로 넘침
    for (const t of c ? [...c.querySelectorAll<HTMLElement>(".tbox, .gridwrap")] : []) {
      if (shown(t) && t.scrollWidth - t.clientWidth > 2) { hits.add("표가로넘침"); detail.push(`표 ${name(t.querySelector("table") ?? t)} ${t.scrollWidth}/${t.clientWidth}`); }
    }
    // 본문을 끝까지 내린 뒤: 붙박이 칸의 아래 끝
    if (c) c.scrollTop = c.scrollHeight;
    for (const e of [...document.querySelectorAll<HTMLElement>("main.main *, .side *")]) {
      const p = getComputedStyle(e).position;
      if ((p === "sticky" || p === "fixed") && shown(e) && e.getBoundingClientRect().bottom > vh + 1 && e.getBoundingClientRect().height > 60) {
        hits.add("붙박이잘림"); detail.push(`붙박이 ${name(e)} 아래 ${Math.round(e.getBoundingClientRect().bottom)}/${vh}`);
      }
    }
    if (c) c.scrollTop = 0;
    return { hits: [...hits], detail };
  });
}

/** 연 창을 잰다 */
async function measureDialog(page: Page): Promise<{ hits: string[]; detail: string[] }> {
  return await page.evaluate(() => {
    const hits: string[] = [], detail: string[] = [], vh = innerHeight;
    const d = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop();
    if (!d) return { hits, detail };
    const r = d.getBoundingClientRect(), nm = d.querySelector(".dh h2")?.textContent?.trim() ?? "";
    if (r.bottom > vh + 1 || r.top < -1) { hits.push("창잘림"); detail.push(`창 ${nm} ${Math.round(r.top)}~${Math.round(r.bottom)}/${vh}`); }
    const f = d.querySelector(".df");
    if (f && f.getBoundingClientRect().bottom > vh + 1) { hits.push("창잘림"); detail.push(`창 ${nm} 아래 단추 줄이 창 밖`); }
    const db = d.querySelector<HTMLElement>(".db");
    if (db && db.scrollHeight - db.clientHeight > 2) {
      const inner = [...db.querySelectorAll<HTMLElement>("*")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 40);
      if (inner.length) { hits.push("창겹친굴림"); detail.push(`창 ${nm} 본문 +${db.scrollHeight - db.clientHeight} · 안쪽 ${inner.slice(0, 3).map((e) => e.className || e.tagName).join(", ")}`); }
    }
    return { hits, detail };
  });
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 3 && await page.locator("dialog[open]").count(); i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const d = page.locator("dialog[open]").last();
    if (await d.count()) {
      const b = d.getByRole("button", { name: /^(닫기|취소)$/ }).last();
      if (await b.count()) await b.click({ timeout: 2000 }).catch(() => undefined);
      // 고친 것을 버릴지 묻는 창: 버리기
      const lv = page.locator("dialog[open]").last().getByRole("button", { name: /버리|나가기|닫기/ }).last();
      if (await lv.count()) await lv.click({ timeout: 2000 }).catch(() => undefined);
    }
  }
}

const UUID = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;
const STU_MENUS = ["students", "naesin", "mock", "class", "record", "essay", "interview", "apply"];
/** 화면 오류(pageerror) — 난 화면은 걸린 것으로 적고, 다음 화면은 처음부터 다시 불러 연다(앱이 멈춘 채 다음 화면을 재지 않게) */
const errs: string[] = [];
let broken = false;
async function open(page: Page, href: string) {
  if (broken) { await page.goto("about:blank"); broken = false; }
  const before = await page.locator(".head .hrow>.title").first().innerText().catch(() => "");
  await page.goto(`/${href}`);
  // 앞 화면에서 [+ 추가] 등을 눌러 고친 채로 떠나면 화면 안 확인 창(저장하지 않은 … 계속할까요?)이 뜬다 — 닫으면(취소) 앞 화면에 남아 그 뒤를 모두 앞 화면으로 잰다. 떠나기를 누른다
  await page.waitForTimeout(300);
  const leave = page.locator("dialog[open]").filter({ hasText: /저장하지 않은|사라집니다|계속할까요/ }).last();
  if (await leave.count()) await leave.locator(".df .btn.pri").click({ timeout: 2000 }).catch(() => undefined);
  // 같은 틀이면 제목 칸이 그대로 남아 글만 바뀐다 — 제목이 바뀔 때까지(같은 제목인 화면도 있어 8초까지만) 기다린 뒤 잰다(바쁜 PC 에서 앞 화면을 재던 것)
  await page.waitForFunction((b) => (document.querySelector(".head .hrow>.title")?.textContent ?? "") !== b, before, { timeout: 8000 }).catch(() => undefined);
  await idle(page);
  if (await page.locator("dialog[open]").count()) { await closeDialogs(page); await idle(page); } // 떠나기 확인 등
}
const norm = (href: string) => href.replace(/^.*#/, "#").replace(/\?.*$/, "");
async function links(page: Page, sel: string): Promise<string[]> {
  return (await page.locator(sel).evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""))).filter((h) => h.startsWith("#/"));
}

async function sweep(page: Page, ws: string, seeds: string[]) {
  const seen = new Set<string>(), queue: { href: string; depth: number }[] = [];
  const push = (h: string, depth: number, seed = false) => { const k = norm(h); if (!k.startsWith(`#/${ws}/`) || seen.has(k) || (!seed && UUID.test(k))) return; seen.add(k); queue.push({ href: h, depth }); };
  await open(page, `#/${ws}/home`);
  for (const h of await links(page, ".top .menu a[href]")) push(h, 0);
  // 학생 한 명 화면: 명부 첫 학생의 탭 전부(주소 = #/<작업공간>/<탭 메뉴>/<학생>, shared/core/sturoute.ts)
  const sid = S.stu?.[ws] as string | undefined;
  if (sid) for (const m of STU_MENUS) push(`#/${ws}/${m}/${sid}`, 1, true);
  for (const h of seeds) push(h, 0, true);
  while (queue.length && seen.size < 400) {
    const { href, depth } = queue.shift()!;
    await open(page, href);
    // 왼쪽 목록의 학생 이름 줄(학생마다 같은 화면)은 건너뛴다 — 학생 한 명 화면은 씨앗 한 명과 그 탭으로 본다
    const side = await links(page, ".side a[href]"), tabs = await links(page, ".head .tabs a[href], .head [role=tablist] a[href]");
    if (depth < 3) for (const h of [...side, ...tabs]) push(h, depth + 1);
    console.log(`[화면] ${norm(href)} 왼쪽 ${side.length} · 탭 ${tabs.length}`);
    const title = (await page.locator(".head .hrow>.title").first().innerText().catch(() => "")).trim().slice(0, 40);
    const m = await measure(page);
    if (errs.length) { m.hits.push("화면오류"); m.detail.push(...errs.splice(0).map((e) => `오류 ${e}`)); broken = true; }
    // 창 여는 단추(머리 · 본문, 화면마다 넷까지)
    const btns = page.locator(".head button:visible, .content button:visible");
    const names = [...new Set((await btns.allInnerTexts()).map((t) => t.trim()).filter((t) => t && OPEN.test(t) && !NEVER.test(t)))].slice(0, 4);
    for (const nm of names) {
      const b = page.locator(".head, .content").getByRole("button", { name: nm, exact: true }).first();
      if (!(await b.count()) || !(await b.isEnabled().catch(() => false))) continue;
      await b.click({ timeout: 3000 }).catch(() => undefined);
      await page.waitForTimeout(700);
      if (await page.locator("dialog[open]").count()) {
        opened.push(`${norm(href)} [${nm}]`);
        const dm = await measureDialog(page);
        if (dm.hits.length) { m.hits.push(...dm.hits.filter((x) => !m.hits.includes(x))); m.detail.push(...dm.detail.map((x) => `[${nm}] ${x}`)); await shot(page, `${ws}_${title}_${nm}_창`); }
        await closeDialogs(page);
      }
      if (norm(page.url()) !== norm(href)) await open(page, href);
    }
    rows.push({ ws, route: norm(href), title, hits: m.hits, detail: m.detail });
    if (m.hits.length) await shot(page, `${ws}_${title}_${m.hits.join("_")}`);
  }
}

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true`);
});

test("준비: 가상 학생 45명(달빛) · 입시 · 모의고사 한 회 · 실전특강 반(많은 자료)", async ({ request }) => {
  test.setTimeout(600_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.owner, "weiz");
  const cs = ((await call("me")).centers as J[]);
  S.hide = cs.map((c) => String(c.name)).filter((x) => !/달빛|물빛/.test(x));
  const c1 = cs.find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  const ids: string[] = [];
  for (let i = 1; i <= 45; i++) {
    const sid = (await call("studentSave", { name: `가상훑기${String(i).padStart(2, "0")}`, center_id: c1, school_name: "가상훑기중학교", entry_year: year - 1 })).id as string;
    ids.push(sid);
    await call("studentTrackSave", { student_id: sid, school_year: year + 2 });
  }
  S.stu = { weiz: ids[0] };
  // 작업공간 B 학생 하나(학생 한 명 화면 탭을 B 에서도 보려고 — 자료는 기본 그대로)
  const cb = cs.find((c) => c.workspace_id === "yonsei" && c.kind === "current") ?? cs.find((c) => c.workspace_id === "yonsei");
  if (cb) S.stu.yonsei = (await apiCall(request, "studentSave", { name: "가상훑기비", center_id: cb.id, school_name: "가상훑기중학교", entry_year: year - 1 }, S.owner, "yonsei")).id;
  await call("admEssaySchoolSave", { school_name: "가상훑기과고", school_year: "", include_spaces: true, questions: [{ label: "지원 동기", content: "가상 문항", limit_chars: 800, details: [] }] });
  const adm = (await call("admList", { y: "all" })).rows as J[];
  for (const t of adm.filter((x) => ids.includes(x.student_id)).slice(0, 10)) await call("admProfileSave", { track_id: t.track_id, ver: t.ver, target_school: "가상훑기과고" });
  const aid = (await call("mockCreate", { school_year: year + 1, round: 1, title: "가상훑기 모의 1회" })).id as number;
  const g = await call("mockGet", { id: aid });
  await call("mockConfigSave", { id: aid, ver: g.exam.ver, revs: g.exam.revs, school_year: year + 1, round: 1, title: g.exam.title, date: addDays(kstDay(), -3), conv: { math: "120/40", sci: "80/40" }, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: Array.from({ length: 20 }, (_, i) => ({ id: null, no: String(i + 1), area: "대수", max: 2 })), sci: Array.from({ length: 20 }, (_, i) => ({ id: null, no: String(i + 1), area: "물리", max: 2 })) }, cutoffs: [] });
  await call("mockTakerAdd", { id: aid, student_ids: ids });
  await call("classSetup", { kind: "course", name: "가상훑기 과정" });
  let mm = await call("classMeta");
  const course = (mm.courses as J[]).find((x) => x.name === "가상훑기 과정").id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상훑기 학기", starts_on: addDays(kstDay(), -30), ends_on: addDays(kstDay(), 60) });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상훑기반" });
  mm = await call("classMeta", { course_id: course });
  await call("rosterAdd", { course_id: course, student_ids: ids });
});

for (const ws of ["weiz", "yonsei"]) {
  test(`훑기 ${ws === "weiz" ? "작업공간 A(많은 자료)" : "작업공간 B(기본 자료)"} 1707×897`, async ({ page }) => {
    test.setTimeout(3_000_000);
    await prepare(page);
    page.on("dialog", (d) => void d.accept()); // 떠나기 확인(beforeunload)은 떠난다
    page.on("pageerror", (e) => errs.push(e.message.slice(0, 120)));
    await page.setViewportSize({ width: W, height: H });
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await sweep(page, ws, []);
    writeFileSync(`${OUT}/sweep.json`, JSON.stringify(rows, null, 1), "utf8");
    writeFileSync(`${OUT}/opened.txt`, opened.join("\n"), "utf8");
    const md = ["| 작업공간 | 화면 | 제목 | 걸린 것 | 자세히 |", "|---|---|---|---|---|",
      ...rows.map((r) => `| ${r.ws === "weiz" ? "A" : "B"} | ${r.route.replace(/^#\/\w+\//, "")} | ${r.title} | ${r.hits.join(" · ") || "-"} | ${r.detail.join(" / ").replace(/\|/g, "/")} |`)];
    writeFileSync(`${OUT}/sweep.md`, md.join("\n"), "utf8");
    const mine = rows.filter((r) => r.ws === ws);
    console.log(`[훑기] ${ws} 화면 ${mine.length}개 · 걸림 ${mine.filter((r) => r.hits.length).length}개`);
    // 다시 생기면 잡는다(총괄 12-23 "고친 뒤 같은 시험이 통과하게 남겨"):
    //  1) 훑은 화면 수 — 길이 끊겨 몇 화면만 재고 통과하지 않게(12-23 A 65 · B 54)
    expect(mine.length, `${ws} 훑은 화면 수`).toBeGreaterThanOrEqual(MIN_SCREENS[ws]);
    //  2) 제목이 넷 넘게 잇달아 같으면 화면이 안 바뀐 채 잰 것(떠나기 확인 창에 막혔던 B 공통과제 12개). 학생 한 명 화면의 탭들은 제목이 학생 이름이라 뺀다
    let run = 1;
    for (let i = 1; i < mine.length; i++) { if (UUID.test(mine[i].route)) { run = 0; continue; } run = mine[i].title === mine[i - 1].title ? run + 1 : 1; expect(run, `${ws} ${mine[i].route}: 제목 '${mine[i].title}' 이 잇달아 같음(화면이 안 바뀜)`).toBeLessThan(4); }
    //  3) 걸린 것 0 — 표가로넘침만 판단이 갈려(넓은 모의고사 표, 총괄 판단) 아래 화면만 둔다. 다른 화면에서 생기면 걸린다
    const bad = mine.flatMap((r) => r.hits.filter((h) => !(h === "표가로넘침" && WIDE_OK.test(r.route))).map((h) => `${r.route} ${h} ${r.detail.join(" / ")}`));
    expect(bad, `${ws} 걸린 화면(사진: ${OUT})`).toEqual([]);
  });
}
