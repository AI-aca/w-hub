// 누름 점검·찾기 시험 도구의 자기 시험(항목 117 도구 고침 B): 도구가 재는 방법을 작은 가짜 화면에서 잰다. 시험 DB·서버·실제 화면은 쓰지 않는다.
//   ① 늦은 응답 덮음(audit_lib raceCheck): 앞 응답이 늦게 와 본문을 덮는 화면은 잡고(양성), 요청 번호를 대조하는 화면은 통과(음성)
//   ② 주기 작업 표시(audit_lib RECORDER·markBg): 2초 타이머가 보낸 요청은 bg, 누른 단추의 요청은 그대로
//   ③ 찾기 도구 reach(find_audit_lib): 고른 탭을 기억하는 화면의 서랍 상태도 돌아가 읽어, 목표까지 3번 길을 찾는다
//   ④ 자리 값(tests/local/slot.sh · urls.ts): 값 없이 부르면 멈춤, CI 표시가 있으면 돎
//   ⑤ 남은 것 끄기(slot.sh slot_left_pids): netstat 견본에서 이 자리 포트를 듣는 것과 이 PC 주소로 화면 포트에 붙은 것만 고름
//   ⑥ 누를 링크 다시 찾기(audit_lib pickLive): 주소 → 모양(번호만 다름) → 이름이 하나뿐인 링크. 번호 마디가 나중에 붙는 왼쪽 줄도 이름으로 닿음
// 평소 전체 시험에서는 건너뛴다. 돌리기: AUDIT_SELF=1 WHUB_TEST_SLOT=<자리> npx playwright test -c tests/e2e/playwright.config.ts audit_tool_self.spec.ts
import { spawnSync } from "node:child_process";
import { expect, test, type Page, type Route } from "@playwright/test";
import { markBg, pickLive, raceCheck, readBg, RECORDER } from "./audit_lib";
import { explore } from "./find_audit_lib";

test.skip(!process.env.AUDIT_SELF, "AUDIT_SELF=1 일 때만(도구 자기 시험)");

const ORIGIN = "http://audit.test";
const API_URL = `${ORIGIN}/api`;
/** 가짜 화면 하나를 띄운다: 쪽 글(html) + /api(answer 가 응답 본문을 만들고, slow 가 참이면 3초 늦춤) */
async function fake(page: Page, html: string, answer: (body: Record<string, unknown>) => unknown = () => ({ ok: true }), slow: () => boolean = () => false) {
  await page.route(`${ORIGIN}/**`, async (route: Route) => {
    const r = route.request();
    if (r.url() === API_URL) {
      const late = slow();
      const body = JSON.parse(r.postData() ?? "{}") as Record<string, unknown>;
      if (late) await new Promise((ok) => setTimeout(ok, 3000));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer(body)) }).catch(() => {});
    }
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="ko"><head><meta charset="utf-8"></head><body>${html}</body></html>` });
  });
  await page.goto(`${ORIGIN}/`);
}
/** /api 요청 기록(누름 점검 Tracker 와 같은 방법: 본문에서 token·action 을 뺀 글) */
function track(page: Page) {
  const t = { inflight: 0, last: Date.now(), reqs: [] as { action: string; body: string; bg?: boolean }[] };
  page.on("request", (r) => {
    if (r.url() !== API_URL) return;
    const j = JSON.parse(r.postData() ?? "{}") as Record<string, unknown>;
    const action = String(j.action ?? "?"); delete j.token; delete j.action;
    t.reqs.push({ action, body: JSON.stringify(j) }); t.inflight++; t.last = Date.now();
  });
  const end = (r: { url: () => string }) => { if (r.url() === API_URL) { t.inflight--; t.last = Date.now(); } };
  page.on("requestfinished", end); page.on("requestfailed", end);
  // 누름 점검 settle 과 같이: 누른 뒤 요청이 나갈 틈(150ms)을 먼저 준다
  const quiet = async (max: number) => { await page.waitForTimeout(150); const s = Date.now(); while (Date.now() - s < max && !(t.inflight <= 0 && Date.now() - t.last >= 400)) await page.waitForTimeout(100); };
  return { t, quiet };
}

// ---------- ① 늦은 응답 덮음: 양성·음성 짝 ----------
/** 왼쪽 두 줄(가·나). 주소가 바뀌면 그 건을 받아 본문에 그린다. guard = 마지막 요청의 응답만 그림(요청 번호 대조) */
const raceHtml = (guard: boolean) => `
<aside><a href="#/w/x/1">가</a> <a href="#/w/x/2">나</a></aside><main><h1>처음</h1></main>
<script>
  let serial = 0;
  const show = () => {
    const id = location.hash.split("/").pop();
    if (!id || id === "0") { document.querySelector("main").innerHTML = "<h1>처음</h1>"; return; }
    const my = ++serial;
    document.querySelector("main").innerHTML = '<h1>불러오는 중</h1><div class="loading">…</div>';
    fetch("/api", { method: "POST", body: JSON.stringify({ action: "get", id }) }).then((r) => r.json()).then((j) => {
      if (${guard} && my !== serial) return;
      document.querySelector("main").innerHTML = "<h1>건 " + j.id + "</h1><p>건 " + j.id + " 의 내용</p>";
    });
  };
  addEventListener("hashchange", show); show();
</script>`;
async function runRace(page: Page, guard: boolean) {
  let until = 0;
  await page.addInitScript(RECORDER);
  await fake(page, raceHtml(guard), (b) => ({ id: b.id }), () => Date.now() < until);
  const { quiet } = track(page);
  const go = async (h: string) => { await page.evaluate((x) => { location.hash = x; }, h); await quiet(5000); };
  const press = (h: string) => async () => page.locator(`aside a[href="${h}"]`).click({ timeout: 3000 }).then(() => true, () => false);
  return raceCheck(page, {
    start: async () => { await go("#/w/x/0"); return true; },
    pressA: press("#/w/x/1"), pressB: press("#/w/x/2"),
    slow: () => { until = Number.MAX_SAFE_INTEGER; }, unslow: () => { until = Date.now(); }, normal: () => { until = 0; }, quiet,
  });
}
test("늦은 응답 덮음 — 덮는 화면은 잡는다(양성)", async ({ page }) => {
  const r = await runRace(page, false);
  expect(r.skip).toBe("");
  expect(r.got?.h1).toBe("건 1"); // 앞(가)의 늦은 응답이 나중(나)을 덮음
  expect(r.want?.h1).toBe("건 2");
  expect(r.ok).toBe(false);
});
test("늦은 응답 덮음 — 요청 번호를 대조하는 화면은 통과(음성)", async ({ page }) => {
  const r = await runRace(page, true);
  expect(r.skip).toBe("");
  expect(r.got?.h1).toBe("건 2");
  expect(r.ok).toBe(true);
});

// ---------- ② 주기 작업 표시 ----------
test("주기 작업 표시 — 2초 타이머의 요청은 bg, 누른 단추의 요청은 그대로", async ({ page }) => {
  await page.addInitScript(RECORDER);
  await fake(page, `
<main><h1>주기 확인 화면</h1><button id="go">보기</button><p id="out"></p></main>
<script>
  // 앱의 every()(web/src/shared/ui/ui.ts)와 같은 모양: 2초마다 곧바로 서버 확인
  const tick = async () => { await fetch("/api", { method: "POST", body: JSON.stringify({ action: "bgPoll" }) }); setTimeout(tick, 2000); };
  setTimeout(tick, 2000);
  document.getElementById("go").addEventListener("click", () => fetch("/api", { method: "POST", body: JSON.stringify({ action: "doIt", n: 1 }) }).then(() => { document.getElementById("out").textContent = "됨"; }));
</script>`);
  const { t } = track(page);
  await page.waitForTimeout(2500); // 주기 확인이 한 번은 돈 뒤
  await page.evaluate(() => (window as unknown as { __ca: { arm: () => void } }).__ca.arm());
  const n0 = t.reqs.length;
  await page.locator("#go").click();
  await page.waitForTimeout(2600); // 누른 뒤에도 주기 확인이 한 번 넘게 나가게
  const reqs = markBg(t.reqs.slice(n0), await readBg(page));
  expect(reqs.filter((q) => !q.bg).map((q) => q.action)).toEqual(["doIt"]);
  expect(reqs.filter((q) => q.bg).map((q) => q.action).length).toBeGreaterThan(0);
  expect(reqs.filter((q) => q.bg).every((q) => q.action === "bgPoll")).toBe(true);
});

// ---------- ③ 찾기 도구: 탭을 기억하는 화면의 서랍 ----------
test("찾기 도구 — 고른 탭을 기억하는 화면에서도 서랍 상태로 돌아가 목표까지 3번", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fake(page, `
<style>.side.mini{display:none}</style>
<header><nav><a href="#/w/home">홈</a> <a href="#/w/mock">모의고사</a></nav></header>
<div class="body"><aside class="side mini"><a class="item" href="#/w/mock/target">목표 화면</a></aside><main></main></div>
<script>
  // 모의고사 첫 화면: 탭 둘(고른 탭을 기억 — 새로 열어도 마지막 탭) + [화면 목록] 서랍(좁은 화면). 서랍 안에 목표 화면 줄
  let open = false;
  const render = () => {
    const p = location.hash.replace(/^#\\/w\\/?/, ""), side = document.querySelector("aside");
    side.className = "side " + (p === "mock" && open ? "" : "mini");
    const m = document.querySelector("main");
    if (p === "mock") {
      const tab = localStorage.getItem("tab") || "전체";
      m.innerHTML = (open ? "" : '<button class="sidebtn">화면 목록</button>') + '<div role="tablist">' + ["전체", "수학만"].map((x) => '<button role="tab" aria-selected="' + (x === tab) + '">' + x + "</button>").join("") + "</div><h1>모의고사 " + tab + "</h1>";
      m.querySelectorAll("[role=tab]").forEach((b) => b.addEventListener("click", () => { localStorage.setItem("tab", b.textContent); open = false; render(); }));
      m.querySelector(".sidebtn")?.addEventListener("click", () => { open = true; render(); });
    } else m.innerHTML = "<h1>" + (p === "mock/target" ? "목표" : "홈") + "</h1>";
  };
  addEventListener("hashchange", () => { open = false; render(); });
  if (!location.hash) location.hash = "#/w/home"; render();
</script>`);
  await page.evaluate(() => localStorage.clear());
  const g = await explore(page, "#/w/home", 4);
  // 홈에서 목표(mock/target)까지 가장 짧은 누름 수(넓이 우선)
  const dist = new Map([[g.start, 0]]), q = [g.start];
  while (q.length) { const k = q.shift()!; for (const e of g.edges.get(k) ?? []) if (!dist.has(e.to)) { dist.set(e.to, dist.get(k)! + 1); q.push(e.to); } }
  const goal = [...g.nodes.values()].find((n) => n.path === "mock/target");
  expect(goal, "목표 화면에 닿지 못함").toBeTruthy();
  expect(g.skipped, "돌아가지 못해 건너뛴 상태").toEqual([]);
  expect(dist.get(goal!.key)).toBe(3); // 모의고사 → 화면 목록 → 목표 화면
});

// ④ 자리 값: 자리·CI·포트 값을 모두 뺀 환경에서 부른다
const ROOT = `${import.meta.dirname}/../..`;
function bare(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ["WHUB_TEST_SLOT", "CI", "PGPORT", "SUPABASE_DB_URL", "E2E_API_PORT", "E2E_SIGN_PORT", "E2E_JWKS_PORT", "E2E_WEB_PORT"]) delete e[k];
  return { ...e, ...extra };
}
const sh = (cmd: string, env: NodeJS.ProcessEnv, input = "") => spawnSync("bash", ["-c", cmd], { cwd: ROOT, env, input, encoding: "utf8" });
const urlsTs = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, ["-e", "import('./tests/e2e/urls.ts').then((m) => console.log(m.API), (e) => { console.error(e.message); process.exit(1); })"], { cwd: ROOT, env, encoding: "utf8" });

test("자리 값 — 값 없이 부르면 멈춤(slot.sh · urls.ts)", () => {
  const a = sh("source tests/local/slot.sh; echo 지나감", bare({ WHUB_SLOT_NO_DB: "1" }));
  expect(a.status).toBe(1);
  expect(a.stderr).toContain("자리 값이 없습니다");
  expect(a.stdout).not.toContain("지나감");
  const b = urlsTs(bare());
  expect(b.status).toBe(1);
  expect(b.stderr).toContain("자리 값이 없습니다");
});

test("자리 값 — CI 표시가 있으면 값 없이 자리 0 으로 돎", () => {
  const a = sh("source tests/local/slot.sh && echo \"$WHUB_TEST_SLOT $E2E_WEB_PORT\"", bare({ CI: "true", WHUB_SLOT_NO_DB: "1" }));
  expect(a.status, a.stderr).toBe(0);
  expect(a.stdout.trim()).toBe("0 5199");
  const b = urlsTs(bare({ CI: "true" }));
  expect(b.status, b.stderr).toBe(0);
  expect(b.stdout.trim()).toBe("http://localhost:8000/api");
});

test("남은 것 끄기 — 바깥 주소의 같은 포트 줄은 고르지 않음(netstat 견본)", () => {
  const sample = [
    "  TCP    127.0.0.1:5399         0.0.0.0:0              LISTENING       111",
    "  TCP    127.0.0.1:50001        127.0.0.1:5399         ESTABLISHED     222",
    "  TCP    [::1]:50002            [::1]:5399             ESTABLISHED     333",
    "  TCP    192.168.0.5:50003      203.0.113.7:5399       ESTABLISHED     444", // 바깥 서버의 같은 번호 포트 — 고르지 않음
    "  TCP    0.0.0.0:8200           0.0.0.0:0              LISTENING       555",
    "  TCP    127.0.0.1:50004        127.0.0.1:5633         ESTABLISHED     666", // 화면 포트가 아님 — 고르지 않음
    "",
  ].join("\r\n");
  const r = sh("source tests/local/slot.sh && slot_left_pids", bare({ WHUB_TEST_SLOT: "1", WHUB_SLOT_NO_DB: "1" }), sample);
  expect(r.status, r.stderr).toBe(0);
  expect(r.stdout.trim().split(/\s+/)).toEqual(["111", "222", "333", "555"]);
});

test("누를 링크 다시 찾기 — 같은 주소 · 같은 모양 · 같은 이름(하나뿐일 때만)", () => {
  const key = (h: string) => h.split("/").map((x) => /^\d+$/.test(x) ? ":n" : x).join("/");
  const links = [{ href: "#/w/class/7/weekly/3", text: "성적 입력" }, { href: "#/w/class/7/status", text: "미입력 현황" }, { href: "#/w/class/7/a", text: "같은 이름" }, { href: "#/w/class/7/b", text: "같은 이름" }];
  expect(pickLive(links, "#/w/class/7/status", "미입력 현황", key)).toBe("#/w/class/7/status");
  expect(pickLive(links, "#/w/class/5/status", undefined, key)).toBe("#/w/class/7/status"); // 번호만 다름
  expect(pickLive(links, "#/w/class/5/weekly", "성적 입력", key)).toBe("#/w/class/7/weekly/3"); // 반 번호 마디가 나중에 붙음 — 이름으로
  expect(pickLive(links, "#/w/class/5/weekly", undefined, key)).toBeNull();
  expect(pickLive(links, "#/w/class/5/c", "같은 이름", key)).toBeNull(); // 이름이 둘이면 고르지 않음
  expect(pickLive(links, "#/w/class/5/x", "없는 이름", key)).toBeNull();
});
