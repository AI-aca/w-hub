// 화면 점검 도구(tools/live-check/ui.mjs)의 브라우저 안 장치 시험(검수 K7 PR #79 높음 3·4) — 실제 사이트·서버를 쓰지 않는다.
// 가짜 출처(http://lc.test)를 경로 처리로 만들어 그 위에서 ① 요청 막기(installGuard: fetch 감싸기 + Node 경로 막기)가
// 이 점검이 만들지 않은 대상으로 가는 요청을 서버에 한 번도 닿지 않게 하는지(가짜 서버가 받은 요청을 센다),
// ② 사진 전 가리기(maskInPage)가 영문 이름·AI 지시문 칸·계정 이름·실제 자료 화면을 불투명하게 덮는지 본다. 자료는 모두 지어낸 것.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { emptyOwn, installGuard, maskInPage, PREFIX, READ, unmaskPage } from "../../tools/live-check/ui_lib.mjs";

const RUN = "T9", PFX = `${PREFIX}${RUN}-`, YEAR = 2099, ORIGIN = "http://lc.test";
const MINE = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const cfg = { prefix: PFX, year: YEAR, read: READ, reuse: "" };
const PAGE = "<!doctype html><html><head><meta charset=utf-8></head><body><main class=main></main></body></html>";

/** 가짜 서버: 받은 요청을 hits 에 적고 동작마다 정한 답을 준다. 막기보다 먼저 걸어야 막기가 앞에서 본다(나중에 건 경로 처리가 먼저 돈다) */
async function fakeServer(ctx: BrowserContext, hits: string[]) {
  await ctx.route(`${ORIGIN}/**`, async (route) => {
    const r = route.request();
    if (r.method() === "GET") return route.fulfill({ contentType: "text/html", body: PAGE });
    if (r.method() === "PUT") { hits.push(`PUT ${new URL(r.url()).search}`); return route.fulfill({ status: 200, body: "" }); }
    let b: Record<string, unknown> = {};
    try { b = JSON.parse(r.postData() ?? "{}"); } catch { b = { action: `글자:${r.postData()}` }; }
    hits.push(`${b.action}${b.school_year ? `:${b.school_year}` : ""}${b.ping !== undefined ? `:ping=${b.ping}` : ""}`);
    const reply: Record<string, unknown> = {
      studentSave: { ok: true, id: MINE },
      admStudent: { ok: true, student: { id: b.student_id }, regs: [{ id: 7, school_year: YEAR }], files: [], diagnoses: [], job_id: null },
      admUploadUrl: { ok: true, path: `${MINE}/B_1.pdf`, url: `${ORIGIN}/put?t=mine` },
      // 실제 자료의 끝나지 않은 작업(남의 것) — 화면은 이 번호로 작업을 이어 가려 한다(exemplars.ts:60 · bulk.ts:64)
      admExFiles: { ok: true, files: [{ id: 1, name: "합격사례 원본(가짜)", job_id: "job-real", job_kind: "ex_parse" }, { id: 2, name: "끝난 것", job_id: null }] },
      admPending: { ok: true, items: [{ student_id: OTHER, job_id: "job-real2", job_kind: "record_diag" }] },
    };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(reply[String(b.action)] ?? { ok: true }) });
  });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async (b) => {
  const r = await fetch("/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  return `${r.status} ${(await r.json()).code ?? ""}`.trim();
}, body);

test("화면 점검 요청 막기: 이 점검이 만들지 않은 대상으로 가는 요청은 서버에 닿지 않는다", async ({ browser }) => {
  const ctx = await browser.newContext();
  const hits: string[] = [], blocked: { a: string; why: string; layer?: string }[] = [];
  await fakeServer(ctx, hits);
  const own = emptyOwn();
  await installGuard(ctx, { cfg, own, ws: "weiz", open: false, onBlocked: (x: { a: string; why: string; layer?: string }) => blocked.push(x) });
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/`);

  // 실제 학생의 끝나지 않은 작업 이어 가기·접속 표시 쓰기·실제 이름 학생 만들기·남의 학생 입시 등록 — 모두 막힘, 서버가 받은 요청 0
  for (const b of [{ action: "admJobGet", job_id: "job-real" }, { action: "admExJobGet", job_id: "job-real" },
    { action: "studentSave", name: "Kim Minsu" }, { action: "studentTrackSave", student_id: OTHER, school_year: YEAR }, { action: "admPromptSave", kind: "x" }]) {
    expect(await call(page, b), String(b.action)).toBe("403 live_check_blocked");
  }
  expect(hits).toEqual([]);

  // 이번 점검 이름의 새 학생 → 응답 번호를 배워 그 학생의 입시 등록만 보냄. 백업은 점검 학년도로 바뀌어 감
  expect(await call(page, { action: "studentSave", name: `${PFX}1` })).toBe("200");
  expect(await call(page, { action: "studentTrackSave", student_id: MINE, school_year: YEAR })).toBe("200");
  expect(await call(page, { action: "studentTrackSave", student_id: MINE, school_year: 2027 })).toBe("403 live_check_blocked");
  expect(await call(page, { action: "admBackup" })).toBe("200");
  expect(own.students).toEqual([MINE]); // Node 막기도 같은 번호를 앎

  // 새로 고침해도 배운 번호가 남음(같은 탭) · 내 학생 화면에서 입시 등록 번호를 배움
  await page.reload();
  expect(await call(page, { action: "admStudent", student_id: MINE })).toBe("200");
  expect(await call(page, { action: "admPassSave", track_id: 7 })).toBe("200");
  expect(await call(page, { action: "admPassSave", track_id: 8 })).toBe("403 live_check_blocked");

  // 올리기(PUT)는 서버가 준 주소만
  const put = (q: string) => page.evaluate((u) => fetch(u, { method: "PUT", body: "%PDF-" }).then((r) => r.status), `${ORIGIN}/put?t=${q}`);
  expect(await put("mine")).toBe(403);
  expect(await call(page, { action: "admUploadUrl", student_id: MINE })).toBe("200");
  expect(await put("mine")).toBe(200);
  expect(await put("other")).toBe(403);

  // fetch 를 거치지 않는 길: XMLHttpRequest·sendBeacon(브라우저 안에서 막음) · 일꾼(worker)의 fetch·양식 보내기(Node 경로 막기가 막음)
  expect(await page.evaluate(() => { const x = new XMLHttpRequest(); x.open("POST", "/api"); try { x.send("{}"); return "sent"; } catch { return "blocked"; } })).toBe("blocked");
  expect(await page.evaluate(() => navigator.sendBeacon("/api", JSON.stringify({ action: "admJobGet", job_id: "job-real" })))).toBe(false);
  const worker = await page.evaluate(() => new Promise<string>((ok) => {
    const src = `fetch("${location.origin}/api", { method: "POST", body: JSON.stringify({ action: "admJobGet", job_id: "job-real" }) }).then((r) => postMessage(String(r.status)), () => postMessage("error"))`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    w.onmessage = (e) => ok(String(e.data));
  }));
  expect(worker).toBe("403");
  await page.evaluate(() => {
    const f = document.createElement("form");
    f.method = "post"; f.action = "/api";
    f.innerHTML = '<input name="action" value="admJobGet">';
    document.body.append(f);
    f.submit();
  });
  await expect.poll(() => blocked.filter((x) => x.layer === "Node").map((x) => x.a)).toEqual(["admJobGet", "POST"]);

  expect(hits).toEqual(["studentSave", "studentTrackSave:2099", "admBackup:2099", "admStudent", "admPassSave", "admUploadUrl", "PUT ?t=mine"]);
  await ctx.close();
});

const MASK_HTML = `
<header class="top"><div class="me"><button>Kim Teacher</button></div></header>
<aside class="side"><div class="s0"><button>화면 목록 접기</button></div><nav class="s2"><div class="item" id="a-real">Park Jisoo</div><div class="item" id="a-mine">${PFX}1</div></nav></aside>
<main class="main"><div class="head"><div class="crumb">입시</div><div class="hrow"><h1 class="title">생기부 진단</h1><span class="chip" id="chip">함께 보는 중 Lee Teacher</span></div>
<div class="cond" role="group" aria-label="조건"><button class="cond-sum" id="csum-real"><span class="cond-v">2099학년도 · 실제학교</span><b>바꾸기</b></button>
<button class="cond-sum" id="csum-mine"><span class="cond-v">2099학년도 · 검색: ${PFX}</span><b>바꾸기</b></button>
<div class="cond-f"><select id="cond-sel"><option selected>실제학교</option></select></div></div></div>
<div class="content"><div class="tbox"><table class="t"><tbody><tr id="r-en"><td>Kim Minsu</td></tr><tr id="r-ko"><td>홍길동</td></tr><tr id="r-mine"><td>${PFX}1</td></tr><tr id="r-num"><td>2099</td></tr></tbody></table></div>
<textarea id="prompt">AI 지시문 원문(가짜): 다음 생기부를 읽고 ...</textarea><textarea id="my-ta">${PFX} 가상 시험 글입니다.</textarea>
<input id="search" value="${PFX}"><input id="year" value="2099"><div contenteditable="true" id="ce">Real memo</div></div></main>`;

test("화면 점검 가리기: 글자 종류와 관계없이 불투명하게 · 입력 칸 · 계정 이름 · 실제 자료 화면은 예외 없이", async ({ browser }) => {
  const ctx = await browser.newContext();
  await fakeServer(ctx, []);
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/`);
  await page.evaluate((h) => { document.body.innerHTML = h; }, MASK_HTML);
  const hidden = async (id: string) => page.locator(id).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return el.closest(".__lcm") !== null && s.color === "rgba(0, 0, 0, 0)" && s.backgroundColor === "rgb(91, 97, 112)";
  });
  const check = async (want: Record<string, boolean>) => { for (const [id, v] of Object.entries(want)) expect(await hidden(id), id).toBe(v); };

  // 가상 학생만 보이게 좁힌 화면: 이번 점검 머리가 없는 줄·칸·조건 요약만(영문·한글 모두), 글자가 든 입력 칸, 계정 이름
  expect(await page.evaluate(maskInPage, [PFX, "virtual"])).toBeGreaterThan(0);
  await check({ "header.top .me": true, "#a-real": true, "#a-mine": false, "#r-en": true, "#r-ko": true, "#r-mine": false, "#r-num": false,
    "#csum-real": true, "#csum-mine": false, "#cond-sel": true,
    "#prompt": true, "#my-ta": false, "#search": false, "#year": false, "#ce": true, "#chip": true, "h1": false });
  await page.evaluate(unmaskPage);
  expect(await page.locator(".__lcm").count()).toBe(0);

  // 실제 자료 화면: 제목·경로만 남기고 본문·조건 줄·왼쪽 목록 전부(가상 학생 줄도 예외 없음)·머리 칩(함께 보는 중 이름)·계정 이름
  await page.evaluate(maskInPage, [PFX, "strict"]);
  await check({ "header.top .me": true, "#a-real": true, "#a-mine": true, "#chip": true, "#csum-real": true, "#csum-mine": true, "#cond-sel": true,
    "#r-mine": true, "#my-ta": true, "#prompt": true, "h1": false, ".crumb": false });
  // 덮은 칸은 흐림이 아니라 불투명한 한 색(글자를 되살릴 수 없게)
  expect(await page.locator("#r-en").evaluate((el) => getComputedStyle(el).filter)).toBe("none");
  await ctx.close();
});

/** 합격 사례 화면처럼 움직이는 가짜 화면: 목록을 읽고, 끝나지 않은 작업을 이어 가려다 실패하면 목록을 다시 부른다(exemplars.ts:60 의 되풀이) */
const exemplarsLike = (page: Page, max: number) => page.evaluate(async (max) => {
  const post = (b: Record<string, unknown>) => fetch("/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  for (let n = 0; n < max; n++) {
    let again = false;
    try {
      const j = await (await post({ action: "admExFiles" })).json();
      for (const f of j.files ?? []) if (f.job_id) { const g = await post({ action: "admExJobGet", job_id: f.job_id }); if (!g.ok) again = true; }
    } catch { again = true; }
    if (!again) return `멈춤 ${n + 1}번`;
  }
  return "끝없이 되풀이";
}, max);

test("화면 점검 되풀이 막기(검수 M4 높음): 남의 끝나지 않은 작업은 화면에서 숨겨 이어 가지 않는다 · 한도를 넘으면 도구가 멈춘다", async ({ browser }) => {
  // ① 숨김: 화면이 목록을 한 번만 부르고 멈춤 — 막힌 작업 조회 때문에 목록을 다시 부르지 않음
  {
    const ctx = await browser.newContext();
    const hits: string[] = [], notes: { a: string; what: string }[] = [];
    await fakeServer(ctx, hits);
    await installGuard(ctx, { cfg, own: emptyOwn(), ws: "weiz", open: false, onBlocked: () => {}, onNote: (x: { a: string; what: string }) => notes.push(x) });
    const page = await ctx.newPage();
    await page.goto(`${ORIGIN}/`);
    expect(await exemplarsLike(page, 50)).toBe("멈춤 1번");
    const pending = await page.evaluate(async () => (await (await fetch("/api", { method: "POST", body: JSON.stringify({ action: "admPending" }) })).json()).items);
    expect(pending).toEqual([{ student_id: "22222222-2222-4222-8222-222222222222", job_id: null, job_kind: null }]);
    expect(hits).toEqual(["admExFiles", "admPending"]);
    await expect.poll(() => notes.map((x) => x.a)).toEqual(["admExFiles", "admPending"]);
    await ctx.close();
  }
  // ② 숨김을 빠져나간 되풀이(어떤 까닭이든): 같은 요청이 한도를 넘으면 도구가 멈추고 그 뒤 요청은 서버에 닿지 않는다
  {
    const ctx = await browser.newContext();
    const hits: string[] = [], trips: string[] = [];
    await fakeServer(ctx, hits);
    await installGuard(ctx, { cfg, own: emptyOwn(), ws: "weiz", open: false, onBlocked: () => {}, onTrip: (w: string) => trips.push(w), limits: { windowMs: 10_000, perAction: 5, total: 20 } });
    const page = await ctx.newPage();
    await page.goto(`${ORIGIN}/`);
    const codes = await page.evaluate(async () => {
      const out: number[] = [];
      for (let i = 0; i < 40; i++) out.push((await fetch("/api", { method: "POST", body: JSON.stringify({ action: "admList" }) })).status);
      return out;
    });
    expect(codes.filter((c) => c === 200).length).toBe(5);
    expect(hits).toEqual(Array(5).fill("admList"));
    expect(trips.length).toBe(1);
    expect(trips[0]).toContain("admList");
    expect(await page.goto(`${ORIGIN}/again`).then(() => "열림", () => "막힘")).toBe("막힘");
    expect(hits.length).toBe(5);
    await ctx.close();
  }
});

test("화면 점검 접속 표시(검수 M4 중간): naesinPing 은 서버에 보내지 않고 빈 답 · mockRev 는 ping 을 끄고 읽기만", async ({ browser }) => {
  const ctx = await browser.newContext();
  const hits: string[] = [], notes: { a: string; what: string }[] = [], blocked: unknown[] = [];
  await fakeServer(ctx, hits);
  await installGuard(ctx, { cfg, own: emptyOwn(), ws: "weiz", open: false, onBlocked: (x: unknown) => blocked.push(x), onNote: (x: { a: string; what: string }) => notes.push(x) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${ORIGIN}/`);
  // 화면의 접속 표시처럼 잡지 않은 채 부름(state.ts:116 'void ping(id)') — 막았다면 처리 안 된 오류가 남
  const viewers = await page.evaluate(async () => {
    const j = await (await fetch("/api", { method: "POST", body: JSON.stringify({ action: "naesinPing", id: 1 }) })).json();
    if (!j.ok) throw new Error("ping 실패");
    return j.viewers;
  });
  expect(viewers).toEqual([]);
  expect(await call(page, { action: "mockRev", id: 3, ping: true })).toBe("200");
  expect(await call(page, { action: "mockRev", id: 3 })).toBe("200");
  expect(hits).toEqual(["mockRev:ping=false", "mockRev"]);
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
  await expect.poll(() => notes.map((x) => x.a)).toEqual(["naesinPing", "mockRev"]);
  await ctx.close();
});
