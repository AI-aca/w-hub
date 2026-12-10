#!/usr/bin/env node
// 실제 사이트 화면 점검(원장님 12-09 "UI, UX단까지 반드시 확인") — 화면을 실제로 열고 눌러 '가상시험<점검 번호>-' 학생으로 한 바퀴 돈다.
// admission.ts(서버 동작만 부름)와 같은 차례를 화면으로: 단계마다 통과/실패/막음/건너뜀 · 걸린 시간 · 넓은 화면·좁은 화면 사진 · 화면 오류 알림 ·
// 콘솔 오류 · 서버 오류 응답(동작 이름·응답 코드만) · 막은 요청을 적는다. 실패해도 다음 단계로 가고 끝에 요약(report.json · report.md).
//
//   점검: node tools/live-check/ui.mjs [--web=<사이트 주소>] [--run=<점검 번호>] [--year=2099] [--out=<폴더>] [--open-closed] [--ai]
//                                       [--only=<단계,…>] [--skip=<단계,…>] [--reuse=<가상 학생 번호>] [--headed] [--browser=<chromium 실행 파일>]
//         --year: 2090~2100 만(실제 학년도 오타 막기). --reuse: 같은 --run·--out 의 기록 파일에 있는 학생만, 서버가 돌려준 이름이 이 점검 이름일 때만 씀
//         --browser: 설치된 playwright 브라우저 판이 패키지와 다를 때 이미 있는 chromium 을 씀(브라우저를 새로 받지 않음)
//         세션 글자는 환경 변수 WHUB_LIVE_SESSION(이름은 --session-env=로 바꿈)에서만 읽는다(admission.ts --make-session · session.sql).
//         화면이 로그인으로 인정하는 자리(localStorage 'whub_token')에 브라우저 시작 전에 넣어 구글 로그인 없이 들어간다. 세션 글자는 기록·사진·출력에 남기지 않는다.
//   지우기: 만든 학생 번호는 <폴더>/live-check-<점검 번호>.json 에 바로바로 적는다(앞 실행이 적은 번호와 합침 — 덮어쓰지 않음) →
//         deno run -A tools/live-check/admission.ts --cleanup --run=<점검 번호> --out=<폴더>  로 지우기 SQL(cleanup.sql 규칙: 이름·별칭·모의고사 응시 검사)을 만든다.
//
// 실제 자료를 건드리지 않는 장치(ui_lib.mjs, 검수 K7 PR #79):
//   요청 막기 — 점검 브라우저의 모든 서버 요청을 두 번 본다(브라우저 안 fetch 감싸기 + Node 경로 막기, 같은 decideRequest).
//     읽기만 하는 동작(READ, 서버 코드 확인)과 '이 점검이 만든 학생·입시 등록·생기부·진단·작업'을 대상으로 한 동작만 보내고 나머지는 모두 막는다.
//     그래서 입시 › 일괄·합격 사례 화면이 열릴 때 실제 학생의 끝나지 않은 작업을 이어 가려 해도(bulk.ts·exemplars.ts 자동 이어 가기) 요청이 서버에 닿지 않는다.
//     막은 요청은 단계 결과 '막음'과 기록의 '막은 요청' 칸에 남는다(끝 코드 1).
//   가리기 — 사진 전 가상 학생 글이 없는 칸을 불투명하게 덮는다(글자 종류와 관계없이·입력 칸·계정 이름). 실제 자료 화면은 제목만 남기고 모두 덮는다.
// 꺼진 입시 영역(--open-closed): 서버는 원장에게 꺼진 영역도 허용하지만(lib/registry.ts) 화면 메뉴는 숨긴다(shell/layout.ts visibleMenus).
//   이 선택을 주면 이 점검 브라우저 안에서만 'me' 응답의 입시 영역을 켜진 것으로 바꿔 메뉴·화면을 연다(서버·다른 사람 화면 변화 0, 배포 없음).
// AI(--ai): 생기부 올리기·진단·AI 도움받기·예상질문 만들기는 AI 요금이 들어 --ai 를 줄 때만 누른다(없으면 '건너뜀 — AI 미점검'으로 따로 센다).
// 엑셀 백업은 화면 단추가 모든 학년도를 받으므로, 이 브라우저의 그 요청에만 학년도(--year)를 넣어 가상 학생만 받는다(Node 막기가 학년도를 다시 확인).
// 로컬 시험: 시험 DB·tests/local/serve.ts(API) 위에, 화면은 vite build(VITE_API_URL=http://127.0.0.1:8710/api) 뒤 vite preview --host 127.0.0.1 로 띄워
//   --web=http://127.0.0.1:5299/ 로 돌린다. 끝나면 브라우저·서버를 바로 끈다.
import { chromium } from "playwright";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runSteps } from "./ui_steps.mjs";
import { emptyOwn, installGuard, isMain, maskInPage, mdReport, mergeIds, NARROW, openClosedArea, PREFIX, READ, RUN_ID,
  scrub, stampOf, STEPS, unmaskPage, UUID, WIDE, YEAR_MAX, YEAR_MIN, yearOk } from "./ui_lib.mjs";

export { maskInPage, mdReport, openClosedArea, PREFIX, RUN_ID, STEPS, unmaskPage, WIDE, NARROW };
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k) => process.argv.includes(`--${k}`);
const p2 = (n) => String(n).padStart(2, "0");
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function run(o) {
  const ws = o.ws ?? "weiz", year = o.year ?? 2099, stamp = stampOf(), runId = o.runId ?? stamp.replace("-", "").slice(0, 10), prefix = `${PREFIX}${runId}-`;
  if (!RUN_ID.test(runId)) throw new Error("점검 번호는 영문·숫자 20자 이하입니다.");
  if (!yearOk(year)) throw new Error(`점검 학년도는 ${YEAR_MIN}~${YEAR_MAX} 입니다(실제 학년도 오타 막기).`);
  const out = o.out ?? mkdtempSync(join(tmpdir(), "live-check-ui-"));
  const shotDir = join(out, `shots-${runId}-${stamp}`);
  mkdirSync(shotDir, { recursive: true });
  const idFile = join(out, `live-check-${runId}.json`);
  const readIds = () => (existsSync(idFile) ? JSON.parse(readFileSync(idFile, "utf8")) : null);
  const prev = readIds();
  mergeIds(prev, runId, [], []); // 다른 점검 번호의 파일이면 여기서 멈춤(아무것도 열지 않음)
  if (o.reuse && (!UUID.test(o.reuse) || !(prev?.students ?? []).includes(o.reuse))) throw new Error("--reuse 는 같은 --run·--out 의 기록 파일에 있는 가상 학생 번호만 됩니다.");
  const web = o.web.endsWith("/") ? o.web : o.web + "/";
  const say = (s) => { if (!o.quiet) console.log(scrub(s, o.session)); };
  const rep = { run_id: runId, stamp, web: new URL(web).host, year, area_ready: null, area_opened_in_browser: false, ai: null, steps: [], students: [], files: [], blocked_outside: [], halted: "", ai_unchecked: 0 };
  const saveIds = () => writeFileSync(idFile, JSON.stringify(mergeIds(readIds(), runId, rep.students, rep.files), null, 1));
  const S = { center: null, sid: o.reuse ?? null, track: null, diag: null, school: null, me: null, essay: false };
  saveIds();

  const cfg = { prefix, year, read: READ, reuse: o.reuse ?? "" };
  const own = emptyOwn();
  const browser = await chromium.launch({ headless: !o.headed, ...(o.browser ? { executablePath: o.browser } : {}) });
  const ctx = await browser.newContext({ viewport: WIDE, locale: "ko-KR", acceptDownloads: true, serviceWorkers: "block" });
  let cur = null;
  const blockedNote = (x) => { const t = scrub(`${x.a}: ${x.why}${x.layer ? ` (${x.layer})` : ""}`, o.session).slice(0, 160); const to = cur ? cur.blocked : rep.blocked_outside; if (to.length < 20) to.push(t); };
  const noteOf = (x) => { if (!cur) return; const t = scrub(`${x.a}: ${x.what}`, o.session).slice(0, 160); if (!cur.notes.includes(t) && cur.notes.length < 20) cur.notes.push(t); };
  // 폭주 멈추개가 걸리면(같은 요청 되풀이 등): 그 뒤 모든 요청은 installGuard 가 막고, 여기서 화면을 바로 닫고 남은 단계를 돌리지 않는다
  let trip = null;
  const tripped = new Promise((ok) => { trip = ok; });
  const onTrip = (why) => { rep.halted = scrub(why, o.session); trip(why); void page?.close().catch(() => {}); };
  await installGuard(ctx, { cfg, own, ws, open: o.openClosed, onBlocked: blockedNote, onNote: noteOf, onTrip, limits: o.limits });
  // 세션 글자: 화면이 읽는 자리에 처음 한 번만(화면이 로그아웃·만료로 지우면 다시 넣지 않음 — 그 상황이 그대로 보이게)
  await ctx.addInitScript(([k, t]) => { try { if (!sessionStorage.getItem("__lc")) { localStorage.setItem(k, t); sessionStorage.setItem("__lc", "1"); } } catch { /* 저장 불가 */ } },
    ["whub_token", o.session]);
  let page = null;
  page = await ctx.newPage();
  page.setDefaultTimeout(60_000); // 느린 PC·바쁜 서버에서도 한 동작에 60초까지

  // 단계마다 모으는 것: 콘솔 오류 · 화면 오류 · 서버 오류 응답(동작 이름·코드) · 오류 알림
  const note = (k, v) => { if (cur && cur[k].length < 20) cur[k].push(scrub(v, o.session).slice(0, 200)); };
  page.on("console", (m) => { if (m.type() === "error") note("console", m.text()); });
  page.on("pageerror", (e) => note("pageerror", e.message));
  const actionOf = (req) => { try { return req.method() === "POST" ? String(JSON.parse(req.postData() ?? "{}").action ?? "") : ""; } catch { return ""; } };
  page.on("response", async (res) => {
    const a = actionOf(res.request());
    if (!a) return;
    let j = null;
    try { j = await res.json(); } catch { /* 본문 없음 */ }
    if (res.status() !== 200 || j?.ok === false) note("api", `${a} ${res.status()}${j?.code ? " " + j.code : ""}`);
    if (a !== "me" || !j) return;
    const area = (j.areas ?? []).find((x) => x.workspace_id === ws && x.area === "admission");
    rep.area_ready = area ? !!area.ready : null;
    if (o.openClosed) { const r = openClosedArea(j, ws); if (r.changed) rep.area_opened_in_browser = true; j = r.me; }
    S.me = j;
  });

  const url = (...p) => `${web}#/${[ws, ...p].join("/")}`;
  const settle = async () => {
    await page.waitForLoadState("domcontentloaded");
    await page.locator(".loading").first().waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
    await sleep(300);
  };
  const goto = async (...p) => { await page.goto(url(...p), { waitUntil: "domcontentloaded" }); await settle(); };
  /** 화면이 받아 둔 자료를 다시 받게 그 주소를 새로 연다(같은 주소면 화면이 다시 묻지 않으므로) */
  const fresh = async (...p) => { await page.goto(url(...p), { waitUntil: "domcontentloaded" }); await page.reload({ waitUntil: "domcontentloaded" }); await settle(); };
  /** 넓은·좁은 화면 사진(가린 뒤 찍고 되돌림). 이름 = 단계 번호_이름 */
  async function shoot(name, mode = "virtual") {
    const files = [];
    for (const [tag, vp] of [["넓은", WIDE], ["좁은", NARROW]]) {
      await page.setViewportSize(vp);
      await sleep(400);
      await page.mouse.move(1, 1);
      const n = await page.evaluate(maskInPage, [prefix, mode]);
      const f = `${p2(cur.no)}_${name}_${tag}.png`;
      await page.screenshot({ path: join(shotDir, f), fullPage: true });
      await page.evaluate(unmaskPage);
      files.push(f + (n ? ` (가림 ${n})` : ""));
    }
    await page.setViewportSize(WIDE);
    cur.shots.push(...files);
  }
  class Skip extends Error { constructor(m, ai = false) { super(m); this.ai = ai; } }
  const need = (v, why, ai = false) => { if (!v) throw new Skip(why, ai); };
  const toastBad = async () => (await page.locator(".toast.bad").allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  /** 그 동작의 응답을 기다리며 누른다(응답 본문). 서버가 실패로 답하면(막은 요청 포함) 바로 예외 */
  async function act(action, fn, timeout = 30_000) {
    // fn 이 오래 걸리거나 실패해도 기다림의 실패가 "처리 안 된 실패"로 프로그램을 끝내지 않게 결과로 받는다
    const wait = page.waitForResponse((r) => actionOf(r.request()) === action, { timeout }).then((r) => ({ r }), (e) => ({ e }));
    await fn();
    const w = await wait;
    if (w.e) throw w.e;
    let j = null;
    try { j = await w.r.json(); } catch { /* 빈 본문 */ }
    if (w.r.status() !== 200 || j?.ok === false) throw new Error(`${action} 응답 ${w.r.status()}${j?.code ? " " + j.code : ""}`);
    return j;
  }
  /** 화면 글이 나올 때까지(여럿 중 먼저). 시간이 지나면 "timeout" — 기다림의 실패가 프로그램을 끝내지 않게 모두 결과로 받는다 */
  const first = (m, ms) => Promise.race(Object.entries(m).map(([k, l]) => l.waitFor({ timeout: ms }).then(() => k, () => "timeout")));
  const only = o.only ? new Set(o.only) : null, skip = new Set(o.skip ?? []);
  async function step(key, name, fn) {
    if ((only && !only.has(key)) || skip.has(key) || rep.halted) return;
    const t0 = Date.now();
    cur = { no: rep.steps.length + 1, key, name, result: "통과", ms: 0, note: "", shots: [], console: [], pageerror: [], api: [], toasts: [], blocked: [], notes: [] };
    try {
      const run1 = fn();
      run1.catch(() => {}); // 멈춘 뒤 닫힌 화면에서 나는 실패는 버린다(이미 '멈춤'으로 적음)
      cur.note = (await Promise.race([run1, tripped.then((why) => { throw new Error(`도구가 스스로 멈춤(${why})`); })])) ?? "";
    } catch (e) {
      if (e instanceof Skip) { cur.result = "건너뜀"; cur.note = e.message; if (e.ai) cur.ai_unchecked = true; } else {
        cur.result = "실패"; cur.note = String(e?.message ?? e).split("\n")[0].slice(0, 200);
        // 화면이 서버에 닿지 못한 경우(연결 오류 화면)는 화면 고장이 아니라 연결 문제로 따로 적는다
        if (!rep.halted && await page.getByRole("heading", { name: "연결 오류" }).count().catch(() => 0)) cur.note = "서버 연결 오류 화면(네트워크·서버 문제) — " + cur.note;
        if (!rep.halted) try { await shoot("실패", "strict"); } catch { /* 사진 실패 */ }
      }
    }
    if (!rep.halted) await sleep(300); // 화면을 떠나기 전 늦게 오는 요청도 막은 요청 칸에 들어가게
    if (cur.blocked.length && cur.result === "통과") cur.result = "막음";
    cur.toasts = rep.halted ? [] : await toastBad().catch(() => []);
    cur.ms = Date.now() - t0;
    cur.note = scrub(cur.note, o.session);
    rep.steps.push(cur);
    const errs = cur.console.length + cur.pageerror.length + cur.api.length + cur.toasts.length;
    say(`${p2(cur.no)} ${cur.result} ${name} (${(cur.ms / 1000).toFixed(1)}초)${cur.note ? ` — ${cur.note}` : ""}${errs ? ` · 오류 ${errs}` : ""}${cur.blocked.length ? ` · 막음 ${cur.blocked.length}` : ""}`);
    cur = null;
  }
  say(`점검 번호 ${runId} · 사이트 ${rep.web} · 학년도 ${year}${o.ai ? " · AI 단계 누름" : " · AI 단계 건너뜀"}${o.openClosed ? " · 꺼진 입시 영역은 이 브라우저에서만 엶" : ""}`);
  try {
    await runSteps({ page, o, S, rep, ws, web, year, prefix, runId, out, stamp, say, step, act, goto, fresh, settle, shoot, need, Skip, first, saveIds, actionOf });
  } finally {
    saveIds();
    rep.ai_unchecked = rep.steps.filter((s) => s.ai_unchecked).length;
    const n = (r) => rep.steps.filter((s) => s.result === r).length;
    rep.summary = { 통과: n("통과"), 실패: n("실패"), 막음: n("막음") + (rep.blocked_outside.length ? 1 : 0), 건너뜀: n("건너뜀"), AI_미점검: rep.ai_unchecked, 멈춤: rep.halted ? 1 : 0 };
    const base = join(out, `live-check-ui-${runId}-${stamp}-report`);
    writeFileSync(`${base}.json`, scrub(JSON.stringify(rep, null, 1), o.session));
    writeFileSync(`${base}.md`, scrub(mdReport(rep), o.session));
    await browser.close();
    say(`\n통과 ${rep.summary.통과} · 실패 ${rep.summary.실패} · 막음 ${rep.summary.막음} · 건너뜀 ${rep.summary.건너뜀}(AI 미점검 ${rep.ai_unchecked}) · 사진 ${shotDir}`);
    if (rep.halted) say(`도구가 스스로 멈춤: ${rep.halted}`);
    say(`기록: ${base}.md`);
    if (rep.students.length || prev?.students?.length) say(`지우기: npx deno run -A tools/live-check/admission.ts --cleanup --run=${runId} --out=${out}`);
  }
  return rep;
}

if (isMain(import.meta.url, process.argv[1])) {
  const web = arg("web") ?? "https://ai-aca.github.io/w-hub/";
  const envName = arg("session-env") ?? "WHUB_LIVE_SESSION";
  const session = process.env[envName] ?? "";
  if (!session) { console.error(`세션 글자를 환경 변수 ${envName} 에 넣어 주세요(명령 줄에 쓰지 않음).`); process.exit(2); }
  const list = (k) => arg(k)?.split(",").map((x) => x.trim()).filter(Boolean);
  const bad = [...(list("only") ?? []), ...(list("skip") ?? [])].filter((k) => !STEPS.includes(k));
  if (bad.length) { console.error(`모르는 단계: ${bad.join(", ")} (있는 단계: ${STEPS.join(", ")})`); process.exit(2); }
  const year = arg("year") ? Number(arg("year")) : 2099;
  if (!yearOk(year)) { console.error(`--year 는 ${YEAR_MIN}~${YEAR_MAX} 정수입니다(실제 학년도 오타 막기).`); process.exit(2); }
  try {
    const rep = await run({ web, session, runId: arg("run"), year, out: arg("out"), ai: flag("ai"), openClosed: flag("open-closed"),
      only: list("only"), skip: list("skip"), reuse: arg("reuse"), headed: flag("headed"), browser: arg("browser") });
    if (rep.steps.some((s) => s.result === "실패" || s.result === "막음") || rep.blocked_outside.length || rep.halted) process.exitCode = 1;
  } catch (e) { console.error(scrub(String(e?.message ?? e), session)); process.exit(2); }
}
