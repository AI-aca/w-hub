// 받아 둔 명단이 다른 화면의 저장을 따라가는지(web/src/shell/fresh.ts — 학생 · 홈 · 관리 걷기 12-25): 입시 목록 넷과 학생 목록을 열어 둔 채
//   학생 한 명 화면도 같다: 다른 메뉴에서 바뀐 뒤 같은 학생으로 돌아오면 탭 줄이 새 값이다.
//   [학생]에서 등록 · 보관하고 새로 고침 없이 돌아오면 네 목록에 나타나고 빠진다. 두 작업공간 · 가상 학생.
//   입시 네 목록도 학생 목록도 저장이 없어도 돌아올 때마다 뒤에서 새로 받아 다른 분이 바꾼 것이 보인다: 받는 동안 보이던 줄이 비지 않고, 찾던 글 · 보던 자리가 남고, 창이 열려 있으면 닫은 뒤에 갈아 끼운다(할 일 목록 123 · 126번, 학생 쪽은 student_back_fresh.spec.ts).
import { expect as base, test, type Page, type Request } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { calYear } from "./naesin_year";

const expect = base.configure({ timeout: 20_000 }), db = testDb(), OW = "owner@test.kr";
const LISTS = ["생기부", "자소서", "면접", "지원·합격"], NEW = "가상새얼굴", OLD = "가상먼저";
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => { resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`; });
test.afterAll(() => db.end());

const idle = (p: Page) => expect(p.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0);
/** 오가는 중인 물음이 없을 때까지. 같은 물음이 아직 오가는 중이면 화면은 새로 보내지 않고 그 답을 같이 쓴다(shared/core/api.ts inFlight) — 사람보다 빨리 옮기면 '돌아올 때마다 한 번'이 그만큼 덜 세어진다 */
const live = new WeakMap<Page, Set<Request>>();
test.beforeEach(({ page: p }) => {
  const on = new Set<Request>(); live.set(p, on);
  p.on("request", (r) => { if (r.url().endsWith("/api") && r.method() === "POST") on.add(r); });
  for (const e of ["requestfinished", "requestfailed"] as const) p.on(e as "requestfinished", (r) => { on.delete(r); });
});
const quiet = (p: Page) => expect.poll(() => live.get(p)!.size, "오가는 물음이 끝남").toBe(0);
/** held = 목록 답을 붙들어 둔 채 옮김: 받는 동안은 본문이 내내 '불러오는 중'(aria-busy)이므로 그것이 꺼지기를 기다리지 않는다 */
async function top(p: Page, name: string, held = false): Promise<void> {
  const a = p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true });
  await a.click();
  await expect(a, "화면이 바뀐 뒤에 본다(앞 화면의 표를 보지 않게)").toHaveAttribute("aria-current", "page");
  if (!held) { await idle(p); await quiet(p); }
}
const row = (p: Page, name: string) => p.locator(".content table tbody tr").filter({ hasText: name });

for (const ws of ["weiz", "yonsei"]) test(`다른 화면에서 등록 · 보관 → 새로 고침 없이 입시 목록 넷 · 학생 목록이 따라옴 (${ws === "weiz" ? "작업공간 A" : "작업공간 B"})`, async ({ page: p, request: rq }) => {
  test.setTimeout(180_000);
  const tk = await token(rq, OW), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, year = calYear + 1;
  const add = async (name: string) => {
    const id = (await call("studentSave", { name, center_id: cid, school_name: "가상중학교" })).id as string;
    await call("studentTrackSave", { student_id: id, school_year: year });
    return id;
  };
  await add(OLD);
  const calls: string[] = [];
  p.on("request", (r) => { if (r.url().endsWith("/api") && r.method() === "POST") calls.push(String((r.postDataJSON() as J | null)?.action)); });
  await openAs(p, OW, `/#/${ws}/record?y=all`, 30_000);
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, OLD), m).toHaveCount(1); }
  // 저장이 없어도 돌아올 때마다 뒤에서 한 번씩(다른 분이 바꾼 것이 보이게 — 할 일 목록 123 · 126번)
  calls.length = 0;
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, OLD), m).toHaveCount(1); }
  expect(calls.filter((a) => a === "studentList").length, "학생 목록은 돌아올 때 한 번").toBe(1);
  expect(calls.filter((a) => a === "admList").length, "입시 목록은 연 목록마다 한 번").toBe(LISTS.length);
  // [학생]에서 등록(입시 등록까지 함께)
  await p.locator("main.main").getByRole("button", { name: "+ 학생 등록" }).click();
  const d = p.getByRole("dialog", { name: "학생 등록" });
  await d.getByLabel("1번째 줄 이름").fill(NEW);
  await d.getByLabel("1번째 줄 학년").selectOption({ label: "중3" });
  await d.getByLabel(/입시 등록까지 함께/).check();
  // 등록 뒤 학생 명단을 다시 읽는 사이 다른 메뉴로 가도 그 메뉴의 조건이 바뀌지 않아야 한다(명단 답을 1초 늦춤)
  await p.route((u) => u.pathname.endsWith("/api"), async (rt) => { if ((rt.request().postDataJSON() as J | null)?.action === "studentList") await new Promise((ok) => setTimeout(ok, 1000)); await rt.fallback(); });
  await d.getByRole("button", { name: "등록", exact: true }).click();
  await expect(d).toHaveCount(0);
  await top(p, LISTS[0]);
  await p.waitForTimeout(1500); // 늦은 명단 답이 온 뒤
  expect(p.url(), "생기부 주소에 학생 메뉴의 조건이 없음").not.toContain("k=");
  for (const m of LISTS) { await top(p, m); await expect(row(p, NEW), `등록 뒤 ${m}`).toHaveCount(1); }
  // 보관
  const id = (await db`select id::text as id from people.students where workspace_id = ${ws} and name = ${NEW}`)[0].id as string;
  await p.goto(`/#/${ws}/students/${id}`);
  await idle(p);
  await p.locator("main.main").getByRole("button", { name: "명단에서 빼기", exact: true }).click();
  await p.locator("dialog[open]").getByRole("button", { name: "명단에서 빼기", exact: true }).click();
  await expect(p.locator("dialog[open]")).toHaveCount(0);
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, NEW), `보관 뒤 ${m}`).toHaveCount(0); await expect(row(p, OLD), m).toHaveCount(1); }
});

test("학생 한 명: 같은 학생 확인에서 진단을 잇고 되돌린 뒤 돌아오면 [온라인 진단] 탭 줄이 따라옴 · 탭 사이는 다시 받지 않음 (작업공간 B)", async ({ page: p }) => {
  test.setTimeout(120_000);
  await db`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area in ('bank', 'scores_diag', 'scores_naesin')`;
  const [s] = await db`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by)
    values ('yonsei', '가상이음', (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by sort, id limit 1), '가상중', 2025, 'test', 'test') returning id::text as id`;
  const [a] = await db`insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', 2025) returning id`;
  await db`insert into bank.papers (workspace_id, assessment_id, name) values ('yonsei', ${a.id}, '가상 진단지')`;
  await db`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, grade_status) values (${a.id}, '가상이음', '중1', '2025-05-01', 'submitted', 'legacy', 7, 10, 'confirmed')`;
  const calls: string[] = [];
  p.on("request", (r) => { if (r.url().endsWith("/api") && r.method() === "POST") calls.push(String((r.postDataJSON() as J | null)?.action)); });
  const tab = p.getByRole("tab", { name: /온라인 진단/ }), slot = p.locator(".mq-slot"), go = async (h: string) => { await p.goto(h); await idle(p); };
  await openAs(p, OW, `/#/yonsei/students/${s.id}`, 30_000);
  await expect(tab).toContainText("기록 없음");
  calls.length = 0;
  await p.getByRole("tab", { name: /내신/ }).click(); await idle(p);
  await tab.click(); await idle(p);
  expect(calls.filter((x) => x === "studentGet"), "탭 사이는 다시 받지 않음").toEqual([]);
  await go("/#/yonsei/admin/merge?s=diag");
  await p.getByRole("button", { name: "같은 이름 검색" }).click();
  await p.getByTestId("mq-bulk").getByRole("button", { name: "고른 1건 합치기" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "합치기", exact: true }).click();
  await expect(slot).toContainText("1건을 합쳤습니다.");
  await go(`/#/yonsei/students/${s.id}`);
  await expect(tab, "합친 뒤").toContainText("1회");
  await go("/#/yonsei/admin/merge?s=diag");
  await p.getByRole("button", { name: /이미 정한 것 1건/ }).click();
  await p.locator(".mq-list a").filter({ hasText: "가상이음" }).click();
  await p.locator(".mq-card[data-item]").getByRole("button", { name: /^이 결정 되돌리기/ }).click();
  await expect(slot).toContainText("되돌렸습니다.");
  await go(`/#/yonsei/students/${s.id}`);
  await expect(tab, "되돌린 뒤").toContainText("기록 없음");
});

// ── 할 일 목록 123번: 다른 분이 바꾼 것 ──
const MANY = 45, NO = (i: number) => String(i).padStart(2, "0"), KID = (i: number) => `가상자리${NO(i)}`;
for (const ws of ["weiz", "yonsei"]) test(`입시 네 목록: 다른 분이 바꾼 것이 돌아오면 보이고, 받는 동안 줄 · 찾던 글 · 보던 자리가 남고, 창이 열려 있으면 닫은 뒤에 바뀜 (${ws === "weiz" ? "작업공간 A" : "작업공간 B"})`, async ({ page: p, request: rq }) => {
  test.setTimeout(240_000);
  const tk = await token(rq, OW), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws), cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, year = calYear + 1;
  for (let i = 0; i < MANY; i++) { const id = (await call("studentSave", { name: KID(i), center_id: cid, school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: id, school_year: year }); }
  const name = (from: string, to: string) => db`update people.students set name = ${to} where workspace_id = ${ws} and name = ${from}`;
  /** 표가 놓인, 실제로 밀리는 상자의 자리 */
  const spot = (y?: number) => p.locator(".content .adm-list").evaluate((el, to) => { let x: Element | null = el.querySelector("table"); while (x && !(x.scrollHeight > x.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(x).overflowY))) x = x.parentElement; x ??= document.scrollingElement!; if (to !== undefined) x.scrollTop = to; return Math.round(x.scrollTop); }, y);
  /** 눈에 보이는 자리: 표 머리 바로 아래 첫 줄의 이름과 그 높이. 굴린 값(spot)으로 견주면 위쪽 줄 하나가 아래로 옮겨 갔을 때 보이는 줄은 그대로인데 한 줄만큼 달라진다 */
  const seen = () => p.locator(".content .adm-list table").first().evaluate((t) => { let x: Element | null = t; while (x && !(x.scrollHeight > x.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(x).overflowY))) x = x.parentElement; const y = Math.max(x ? x.getBoundingClientRect().top : 0, [...(t as HTMLTableElement).tHead!.rows].at(-1)!.cells[0].getBoundingClientRect().bottom) - 1.5 /* 밀리는 상자의 위 끝과 머리 칸(붙어 있으면) 가운데 아래쪽 */, tr = [...(t as HTMLTableElement).tBodies[0].rows].find((x) => x.getBoundingClientRect().top >= y)!; return `${/가상자리\d+/.exec(tr.textContent ?? "")?.[0]} ${Math.round(tr.getBoundingClientRect().top)}`; });
  await openAs(p, OW, `/#/${ws}/record?y=all`, 30_000);
  for (const [k, m] of LISTS.entries()) await test.step(m, async () => {
    /* 번호를 두 자리로 맞춤: 한글 이름의 차례는 DB 정렬 규칙에 따라 로컬과 CI 가 달라(CI 는 번호부터 견줌) 한 자리면 CI 에서만 줄이 아래로 옮겨 갔다 */ const a = KID(k), b = `가상바뀜${NO(k)}`, c = `가상또바뀜${NO(k)}`, find = p.getByLabel("학생 검색", { exact: true }), last = row(p, KID(MANY - 1));
    await top(p, m); await expect(row(p, a), m).toHaveCount(1); await top(p, "학생"); await name(a, b);
    // 받는 동안: 앞 줄이 그대로, 그사이 자리를 옮기고 줄에 표시를 해 둠
    const h = await holdNext(p, "admList"); await top(p, m, true); await expect.poll(h.held, `${m}: 돌아오면 새로 받음`).toBe(true); await expect(row(p, a), `${m}: 받는 동안 보이던 줄`).toHaveCount(1); await expect(last).toHaveCount(1);
    await last.evaluate((x) => { (x as HTMLElement).dataset.mark = "1"; }); await spot(400); await p.waitForTimeout(900); expect(await spot(), "밀린 자리").toBeGreaterThan(0); const y = await seen(); expect(y).toContain("가상자리"); // 멈추면 줄 머리에 맞춰 조금 옮겨 감(row_stop.ts) — 옮긴 뒤의 자리
    h.free(); await expect(row(p, b), `${m}: 다른 분이 바꾼 이름`).toHaveCount(1); await expect(row(p, a)).toHaveCount(0);
    expect(await seen(), `${m}: 보던 자리`).toBe(y); await expect(p.locator("tr[data-mark='1']"), `${m}: 그 줄은 새로 그리지 않음`).toContainText(KID(MANY - 1));
    // 찾던 글 · 열어 둔 창에 쓰던 글: 창이 열려 있는 동안은 뒤 목록이 그대로, 닫으면 바뀜
    await top(p, "학생"); await name(b, c); const g = await holdNext(p, "admList"); await top(p, m, true); await expect.poll(g.held).toBe(true); await find.fill("가상"); await expect(row(p, b)).toHaveCount(1);
    await p.locator("main.main").getByRole("button", { name: "+ 학생 등록" }).click(); const d = p.locator("dialog[open]"), box = d.getByRole("textbox", { disabled: false }).first(); await box.fill("쓰던가상글"); /* 센터가 하나면 센터 칸은 꺼져 있음 */ g.free(); await p.waitForTimeout(1200);
    await expect(box, `${m}: 창에 쓰던 글`).toHaveValue("쓰던가상글"); await expect(row(p, b), `${m}: 창이 열린 동안은 그대로`).toHaveCount(1);
    await p.keyboard.press("Escape"); const q = p.locator("dialog[open]").getByRole("button", { name: /^(버리고 닫기|닫기|확인)$/ }).last(); if (await q.isVisible().catch(() => false)) await q.click(); await expect(d).toHaveCount(0);
    await expect(row(p, c), `${m}: 닫은 뒤 바뀜`).toHaveCount(1); await expect(find, `${m}: 찾던 글`).toHaveValue("가상"); await find.fill("");
  });
});

/** 줄의 글 + 고르기 칸의 값 */
const shown = (p: Page, name: string) => row(p, name).evaluate((tr) => [tr.textContent, ...[...tr.querySelectorAll("select")].map((x) => x.value)].join("|"));
for (const ws of ["weiz", "yonsei"]) test(`입시 네 목록의 칸: 다른 분이 넣은 생기부 · 자소서 · 예상질문 · 합격이 돌아오면 보임 (${ws === "weiz" ? "작업공간 A" : "작업공간 B"})`, async ({ page: p, request: rq }) => {
  test.setTimeout(120_000); const who = "가상칸보기", tk = await token(rq, OW), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws), cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, sch = ws === "weiz" ? "가상칸과학고" : "가상칸외고";
  await call("admEssaySchoolSave", { school_name: sch, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
  const id = (await call("studentSave", { name: who, center_id: cid, school_name: "가상중학교" })).id; await call("studentTrackSave", { student_id: id, school_year: calYear + 1 });
  const mine = async () => ((await call("admList")).rows as J[]).find((r) => r.student_id === id)!; const r = await mine(); await call("admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: sch });
  const put: Record<string, () => Promise<unknown>> = {
    생기부: () => db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by) values (${id}, ${ws === "yonsei" ? "ALL" : "A"}, ${`${id}/1_e2e.pdf`}, '가상 생기부.pdf', 1000, ${"가상 읽은 글 ".repeat(40)}, now(), ${OW})`,
    자소서: async () => { await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${r.track_id}, ${sch}, '가상 문항', '가상 자소서 글', '학생')`; await db`update admission.profiles set essay_status = '최종제출' where track_id = ${r.track_id}`; },
    면접: () => db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) select ${r.track_id}, k, ${db.json([{ qNum: "1", mainCategory: "가상", subCategory: "가상", subTitle: "가상", mainQuestion: "가상 질문", intention: "가상", tailQuestions: [] }] as never)}, '자소서 최신버전', 'test-model', ${OW} from unnest(array['ps', 'record']) k`,
    "지원·합격": async () => call("admPassSave", { track_id: r.track_id, key: "result_final", value: "합", ver: (await mine()).ver }),
  };
  await openAs(p, OW, `/#/${ws}/record?y=all`, 30_000);
  for (const m of LISTS) await test.step(m, async () => {
    await top(p, m); if (ws === "weiz" && m === "지원·합격") await p.getByRole("tab", { name: "과학고", exact: true }).click(); await expect(row(p, who)).toHaveCount(1); await p.waitForTimeout(600); const was = await shown(p, who);
    await top(p, "학생"); await put[m](); await top(p, m); await expect.poll(() => shown(p, who), `${m}: 다른 분이 넣은 값`).not.toBe(was);
  });
});
