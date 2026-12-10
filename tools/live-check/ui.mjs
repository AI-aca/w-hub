#!/usr/bin/env node
// 실제 사이트 화면 점검(원장님 12-09 "UI, UX단까지 반드시 확인") — 화면을 실제로 열고 눌러 '가상시험<점검 번호>-' 학생으로 한 바퀴 돈다.
// admission.ts(서버 동작만 부름)와 같은 차례를 화면으로: 단계마다 통과/실패/건너뜀 · 걸린 시간 · 넓은 화면·좁은 화면 사진 · 화면에 뜬 오류 알림 ·
// 콘솔 오류 · 서버 오류 응답(동작 이름·응답 코드만)을 적는다. 실패해도 다음 단계로 가고 끝에 요약(report.json · report.md).
//
//   점검: node tools/live-check/ui.mjs [--web=<사이트 주소>] [--run=<점검 번호>] [--year=2099] [--out=<폴더>] [--open-closed] [--ai]
//                                       [--only=<단계,…>] [--skip=<단계,…>] [--reuse=<가상 학생 번호>] [--headed] [--browser=<chromium 실행 파일>]
//         --browser: 설치된 playwright 브라우저 판이 패키지와 다를 때 이미 있는 chromium 을 씀(브라우저를 새로 받지 않음)
//         세션 글자는 환경 변수 WHUB_LIVE_SESSION(이름은 --session-env=로 바꿈)에서만 읽는다(admission.ts --make-session · session.sql).
//         화면이 로그인으로 인정하는 자리(localStorage 'whub_token', web/src/shared/core/api.ts)에 브라우저 시작 전에 넣어 구글 로그인 없이 들어간다.
//         세션 글자는 기록·사진·출력에 남기지 않는다(남길 글에 섞여 있으면 *** 로 바꾸고, 사진은 화면 글자만 찍힘 — 세션은 화면에 보이지 않음).
//   지우기: 만든 학생 번호는 <폴더>/live-check-<점검 번호>.json 에 바로바로 적는다(admission.ts 와 같은 모양) →
//         deno run -A tools/live-check/admission.ts --cleanup --run=<점검 번호> --out=<폴더>  로 지우기 SQL(cleanup.sql 규칙: 이름·별칭·모의고사 응시 검사)을 만든다.
//
// 꺼진 입시 영역(--open-closed): 서버는 원장에게 꺼진 영역도 허용하지만(lib/registry.ts) 화면 메뉴는 숨긴다(shell/layout.ts visibleMenus).
//   이 선택을 주면 이 점검 브라우저 안에서만 'me' 응답의 입시 영역을 켜진 것으로 바꿔 메뉴·화면을 연다(서버·다른 사람 화면 변화 0, 배포 없음).
//   주지 않으면 영역이 꺼져 있을 때 입시 단계를 건너뛴다. 학생용 자소서 링크 화면은 서버가 영역이 꺼져 있으면 누구에게나 닫으므로 점검하지 않는다.
// AI(--ai): 생기부 올리기·진단·AI 도움받기·예상질문 만들기는 AI 요금이 들어 --ai 를 줄 때만 누른다(없으면 '건너뜀 — AI 미점검'으로 따로 센다).
// 개인정보: 학년도는 기본 2099(실제 학생이 없는 학년도), 입시 목록은 그 학년도 + 점검 번호 검색으로 좁혀 찍는다. 사진을 찍기 전 화면에서
//   가상시험 글이 없는 표 줄·목록 칸·그림 글자를 흐리게 가리고(이미 열린 영역은 머리 아래 본문 전체를 가림), 찍은 뒤 되돌린다.
//   엑셀 백업은 화면 단추가 모든 학년도를 받으므로, 이 브라우저의 그 요청 하나에만 학년도(--year)를 넣어 가상 학생만 받는다.
//   실제 학생 자료는 고치지 않는다(이미 열린 영역은 보기만).
// 로컬 시험: 시험 DB·tests/local/serve.ts(API) 위에, 화면은 vite build(VITE_API_URL=http://127.0.0.1:8710/api) 뒤 vite preview --host 127.0.0.1 로 띄워
//   --web=http://127.0.0.1:5299/ 로 돌린다(개발 서버는 모듈 수백 개를 따로 보내 바쁜 PC 에서 첫 화면이 수십 초 걸림). 끝나면 브라우저·서버를 바로 끈다.
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k) => process.argv.includes(`--${k}`);
const p2 = (n) => String(n).padStart(2, "0");
const nowId = () => { const d = new Date(); return `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}`; };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export const PREFIX = "가상시험";
export const RUN_ID = /^[0-9A-Za-z]{1,20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 화면 크기: 넓은 화면(사무실 PC) · 좁은 화면(휴대폰) */
export const WIDE = { width: 1360, height: 860 }, NARROW = { width: 390, height: 844 };
/** 단계 열쇠(--only·--skip) — 차례대로 */
export const STEPS = ["login", "student", "track", "adm_student", "upload", "report", "school", "essay", "essay_ai", "iq", "pass", "bulk", "lists", "tabs", "backup",
  "v_students", "v_class", "v_weekly", "v_mock", "v_naesin", "v_analysis"];

/** 지어낸 한 쪽 PDF(영어 글 한 줄, admission.ts fakePdf 와 같은 모양). 실제 학생 글 없음 */
export function fakePdf(line) {
  const text = line.replace(/[()\\]/g, " ");
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** 'me' 응답의 입시 영역을 켜진 것으로(이 브라우저 안에서만). 원장이 아니면 바꾸지 않는다(서버가 원장만 허용) */
export function openClosedArea(me, ws = "weiz", area = "admission") {
  if (!me?.user?.is_owner || !Array.isArray(me.areas)) return { me, changed: false };
  let changed = false;
  const areas = me.areas.map((a) => {
    if (a.workspace_id !== ws || a.area !== area || a.ready) return a;
    changed = true;
    return { ...a, ready: true, name: `${a.name} (꺼짐 — 점검 브라우저에서만 보임)` };
  });
  return { me: { ...me, areas }, changed };
}

/** 사진 찍기 전 가리기(브라우저 안에서 돈다). mode: "virtual" = 가상 학생만 보이게 좁힌 화면(가상시험 글이 없는 줄·칸만 가림),
 *  "strict" = 실제 자료가 보이는 화면(머리 아래 본문 전체와 왼쪽 목록을 가림). 되돌리기는 unmaskPage */
export function maskInPage([prefix, mode]) {
  const hangul = /[가-힣]/;
  const hide = (el) => { if (el.dataset.lcMask) return; el.dataset.lcMask = el.style.filter || "-"; el.style.filter = "blur(7px)"; };
  const has = (el) => (el.textContent || "").includes(prefix);
  const sel = "main tbody tr, main li, main .item, aside.side .item, aside.side li, aside.side a, main svg text, [role=dialog] tbody tr, [role=dialog] li, .pop .em";
  for (const el of document.querySelectorAll(sel)) if (!has(el) && hangul.test(el.textContent || "")) hide(el);
  if (mode === "strict") {
    for (const el of document.querySelectorAll("main > *:not(.head), main > .content > *, aside.side .s2, aside.side .s3")) if (!has(el)) hide(el);
  }
  return document.querySelectorAll("[data-lc-mask]").length;
}
export function unmaskPage() {
  for (const el of document.querySelectorAll("[data-lc-mask]")) { el.style.filter = el.dataset.lcMask === "-" ? "" : el.dataset.lcMask; delete el.dataset.lcMask; }
}

/** 남길 글에서 세션 글자를 지운다(혹시 섞여도) */
export const scrub = (s, secret) => (secret && s ? String(s).split(secret).join("***") : String(s ?? ""));

export async function run(o) {
  const ws = o.ws ?? "weiz", year = o.year ?? 2099, runId = o.runId ?? nowId(), prefix = `${PREFIX}${runId}-`;
  if (!RUN_ID.test(runId)) throw new Error("점검 번호는 영문·숫자 20자 이하입니다.");
  const out = o.out ?? mkdtempSync(join(tmpdir(), "live-check-ui-"));
  const shotDir = join(out, `shots-${runId}`);
  mkdirSync(shotDir, { recursive: true });
  const web = o.web.endsWith("/") ? o.web : o.web + "/";
  const say = (s) => { if (!o.quiet) console.log(scrub(s, o.session)); };
  const rep = { run_id: runId, web: new URL(web).host, year, area_ready: null, area_opened_in_browser: false, ai: null, steps: [], students: [], files: [], ai_unchecked: 0 };
  const saveIds = () => writeFileSync(join(out, `live-check-${runId}.json`), JSON.stringify({ run_id: runId, students: rep.students, files: rep.files }, null, 1));
  const S = { center: null, sid: o.reuse ?? null, track: null, diag: null, school: null, me: null };
  if (S.sid) { if (!UUID.test(S.sid)) throw new Error("--reuse 는 학생 번호(uuid)입니다."); rep.students.push(S.sid); }
  saveIds();

  const browser = await chromium.launch({ headless: !o.headed, ...(o.browser ? { executablePath: o.browser } : {}) });
  const ctx = await browser.newContext({ viewport: WIDE, locale: "ko-KR", acceptDownloads: true });
  // 세션 글자: 화면이 읽는 자리에 처음 한 번만(화면이 로그아웃·만료로 지우면 다시 넣지 않음 — 그 상황이 그대로 보이게)
  await ctx.addInitScript(([k, t]) => { try { if (!sessionStorage.getItem("__lc")) { localStorage.setItem(k, t); sessionStorage.setItem("__lc", "1"); } } catch { /* 저장 불가 */ } },
    ["whub_token", o.session]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(60_000); // 느린 PC·바쁜 서버에서도 한 동작에 60초까지

  // 단계마다 모으는 것: 콘솔 오류 · 화면 오류 · 서버 오류 응답(동작 이름·코드) · 오류 알림
  let cur = null;
  const note = (k, v) => { if (cur && cur[k].length < 20) cur[k].push(scrub(v, o.session).slice(0, 200)); };
  page.on("console", (m) => { if (m.type() === "error") note("console", m.text()); });
  page.on("pageerror", (e) => note("pageerror", e.message));
  /** 마지막으로 받은 서버 응답(동작 이름별, 본문 JSON) — 학생 번호·진단 번호 찾기에 씀. 세션·요청 본문은 남기지 않는다 */
  const last = new Map();
  const actionOf = (req) => { try { return req.method() === "POST" ? String(JSON.parse(req.postData() ?? "{}").action ?? "") : ""; } catch { return ""; } };
  page.on("response", async (res) => {
    const a = actionOf(res.request());
    if (!a) return;
    let j = null;
    try { j = await res.json(); } catch { /* 본문 없음 */ }
    if (res.status() !== 200 || j?.ok === false) note("api", `${a} ${res.status()}${j?.code ? " " + j.code : ""}`);
    if (j) last.set(a, j);
  });
  // 'me' 응답 바꾸기(--open-closed) · 엑셀 백업 요청에 학년도 넣기 — 점검 브라우저 안의 fetch 만 감싼다.
  // (page.route + route.fetch 는 요청을 Node 가 대신 보내 느린 PC 에서 수십 초씩 걸려서 쓰지 않는다. 서버·다른 사람 화면은 그대로)
  await ctx.addInitScript({ content: `(() => {
    const open = ${JSON.stringify(!!o.openClosed)}, ws = ${JSON.stringify(ws)}, year = ${JSON.stringify(year)};
    const openClosedArea = ${openClosedArea.toString()};
    const orig = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      let a = "";
      if (init && init.method === "POST" && typeof init.body === "string") { try { a = String(JSON.parse(init.body).action || ""); } catch (e) { a = ""; } }
      if (a === "admBackup") init = { ...init, body: JSON.stringify({ ...JSON.parse(init.body), school_year: year }) };
      const res = await orig(input, init);
      if (a !== "me" || !open) return res;
      let j; try { j = await res.clone().json(); } catch (e) { return res; }
      const r = openClosedArea(j, ws);
      return r.changed ? new Response(JSON.stringify(r.me), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
    };
  })();` });
  page.on("response", async (res) => {
    if (actionOf(res.request()) !== "me") return;
    let j; try { j = await res.json(); } catch { return; }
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
      const n = await page.evaluate(maskInPage, [PREFIX, mode]);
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
  /** 그 동작의 응답을 기다리며 누른다(응답 본문). 서버가 실패로 답하면 예외 */
  async function act(action, fn, timeout = 30_000) {
    // fn 이 오래 걸리거나 실패해도 기다림의 실패가 "처리 안 된 실패"로 프로그램을 끝내지 않게 결과로 받는다
    const wait = page.waitForResponse((r) => actionOf(r.request()) === action, { timeout }).then((r) => ({ r }), (e) => ({ e }));
    await fn();
    const w = await wait;
    if (w.e) throw w.e;
    const res = w.r;
    let j = null;
    try { j = await res.json(); } catch { /* 빈 본문 */ }
    if (res.status() !== 200 || j?.ok === false) throw new Error(`${action} 응답 ${res.status()}${j?.code ? " " + j.code : ""}`);
    return j;
  }
  const only = o.only ? new Set(o.only) : null, skip = new Set(o.skip ?? []);
  async function step(key, name, fn) {
    if ((only && !only.has(key)) || skip.has(key)) return;
    const t0 = Date.now();
    cur = { no: rep.steps.length + 1, key, name, result: "통과", ms: 0, note: "", shots: [], console: [], pageerror: [], api: [], toasts: [] };
    try {
      cur.note = (await fn()) ?? "";
    } catch (e) {
      if (e instanceof Skip) { cur.result = "건너뜀"; cur.note = e.message; if (e.ai) cur.ai_unchecked = true; } else {
        cur.result = "실패"; cur.note = String(e?.message ?? e).split("\n")[0].slice(0, 200);
        // 화면이 서버에 닿지 못한 경우(연결 오류 화면)는 화면 고장이 아니라 연결 문제로 따로 적는다
        if (await page.getByRole("heading", { name: "연결 오류" }).count().catch(() => 0)) cur.note = "서버 연결 오류 화면(네트워크·서버 문제) — " + cur.note;
        try { await shoot("실패", "virtual"); } catch { /* 사진 실패 */ }
      }
    }
    cur.toasts = await toastBad();
    cur.ms = Date.now() - t0;
    cur.note = scrub(cur.note, o.session);
    rep.steps.push(cur);
    const errs = cur.console.length + cur.pageerror.length + cur.api.length + cur.toasts.length;
    say(`${p2(cur.no)} ${cur.result} ${name} (${(cur.ms / 1000).toFixed(1)}초)${cur.note ? ` — ${cur.note}` : ""}${errs ? ` · 오류 ${errs}` : ""}`);
    cur = null;
  }
  const admOn = () => !!S.me?.areas?.find((a) => a.workspace_id === ws && a.area === "admission" && a.ready);
  const needAdm = () => need(admOn(), "입시 영역이 꺼져 있음(--open-closed 를 주면 이 브라우저에서만 열어 점검)");
  const aiOk = () => { need(o.ai, "AI 단계는 --ai 를 줄 때만(요금)", true); need(rep.ai, "AI 꺼짐(서버에 AI 키 없음)", true); };
  /** 입시 목록을 점검 학년도 + 점검 번호로 좁힌다 */
  async function narrowList() {
    await goto("admission");
    await page.getByLabel("입시 학년도", { exact: true }).selectOption(String(year));
    await page.getByLabel("학생 검색").fill(prefix);
    await sleep(300);
  }
  const listView = async (name) => { await page.getByRole("tablist", { name: "표 보기" }).getByRole("tab", { name }).click(); await sleep(300); };
  const myRow = () => page.locator(".content table.t tbody tr").filter({ hasText: `${prefix}1` }).first();
  async function loadStudent() {
    const j = await act("admStudent", () => fresh("admission", S.sid));
    rep.ai = !!j.ai;
    S.track = (j.regs ?? []).find((x) => x.school_year === year)?.id ?? S.track;
    S.diag = (j.diagnoses ?? j.history ?? [])[0]?.id ?? S.diag;
    for (const f of j.files ?? []) if (f.path && !rep.files.includes(f.path)) rep.files.push(f.path);
    saveIds();
    return j;
  }

  say(`점검 번호 ${runId} · 사이트 ${rep.web} · 학년도 ${year}${o.ai ? " · AI 단계 누름" : " · AI 단계 건너뜀"}${o.openClosed ? " · 꺼진 입시 영역은 이 브라우저에서만 엶" : ""}`);
  try {
    await step("login", "세션으로 들어가기·홈", async () => {
      await page.goto(web, { waitUntil: "domcontentloaded" });
      await page.locator("header.top, .gate, h1").first().waitFor({ timeout: 30_000 });
      if (await page.getByRole("heading", { name: "로그인", exact: true }).count()) throw new Error("로그인 화면이 나옴(세션이 인정되지 않음 — 만료·지문 확인)");
      await page.locator("header.top").waitFor();
      await settle();
      need(S.me, "계정 정보(me)를 받지 못함");
      if (!S.me.user?.is_owner) throw new Error("원장 계정 세션이 아님");
      S.center = (S.me.centers ?? []).find((c) => c.workspace_id === ws) ?? null;
      await shoot("홈", "virtual");
      return `입시 영역 ${rep.area_ready ? "켜짐" : "꺼짐"}${rep.area_opened_in_browser ? "(이 브라우저에서만 엶)" : ""}`;
    });
    if (!S.me) { say("들어가지 못해 멈춥니다(아무것도 만들지 않음)."); return rep; }

    await step("student", "학생 등록(학생 › + 학생 등록)", async () => {
      if (o.reuse) throw new Skip("--reuse 로 이미 있는 가상 학생을 씀");
      need(S.center, "쓸 수 있는 센터가 없음");
      await goto("students", "new");
      await page.getByRole("heading", { name: "학생 등록" }).waitFor();
      await page.locator('input[name="name"]').fill(`${prefix}1`);
      const cs = page.locator('select[name="center_id"]');
      if (await cs.count()) await cs.selectOption({ label: S.center.name });
      await page.locator('input[name="school_name"]').fill("가상시험중");
      await shoot("등록_입력");
      const j = await act("studentSave", () => page.getByRole("button", { name: "저장", exact: true }).click());
      if (!UUID.test(String(j.id))) throw new Error("학생 번호를 받지 못함");
      S.sid = String(j.id); rep.students.push(S.sid); saveIds();
      await page.getByRole("heading", { name: `${prefix}1` }).waitFor();
      await shoot("등록_뒤");
    });

    await step("track", `입시 등록(${year}학년도)`, async () => {
      need(S.sid, "학생이 없음");
      await goto("students", S.sid);
      const card = page.getByLabel("학생 구분");
      if (!(await card.textContent()).includes(`입시 ${year}학년도`)) {
        await card.getByLabel("영재학교·과학고 입시 학년도").fill(String(year));
        await act("studentTrackSave", () => card.getByRole("button", { name: "입시 관리 대상으로 등록" }).click());
        await card.getByText(`입시 ${year}학년도`).first().waitFor();
      }
      await shoot("입시등록_뒤");
    });

    await step("adm_student", "입시 › 학생 한 명", async () => {
      needAdm(); need(S.sid, "학생이 없음");
      await loadStudent();
      need(S.track, `${year}학년도 입시 등록 줄이 없음`);
      await page.getByLabel("학생 정보").waitFor();
      await shoot("입시_학생");
      return `AI ${rep.ai ? "켜짐" : "꺼짐"}`;
    });

    await step("upload", "생기부 올리기·진단(AI)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음"); aiOk();
      await goto("admission", S.sid);
      await page.getByRole("button", { name: /^(생기부 업데이트|첫 생기부 업로드)$/ }).click();
      const box = page.getByLabel("생기부 업로드");
      await box.getByLabel("반영 학기").selectOption("B");
      await box.getByLabel("생기부 PDF").setInputFiles({ name: `${prefix}생기부.pdf`, mimeType: "application/pdf", buffer: fakePdf(`Gasang live check record ${runId}`) });
      await shoot("올리기_칸");
      await box.getByRole("button", { name: "업로드하고 진단하기" }).click();
      const job = page.getByLabel("작업 진행");
      await job.waitFor();
      await shoot("진행_표시");
      const end = await Promise.race([job.getByText("끝났습니다").waitFor({ timeout: 15 * 60_000 }).then(() => "done"),
        job.getByText("멈췄습니다").waitFor({ timeout: 15 * 60_000 }).then(() => "stop")]);
      await shoot("진행_끝");
      if (end !== "done") throw new Error("진단 작업이 멈춤(화면 안내 확인)");
      await loadStudent();
      need(S.diag, "진단 이력이 없음");
    });

    await step("report", "진단지 3종(학부모용·교사용·관리자용)", async () => {
      needAdm(); need(S.sid, "학생이 없음");
      if (!S.diag) await loadStudent();
      need(S.diag, "진단이 없음(생기부 올리기·진단을 먼저 — AI 필요)");
      const seen = [];
      for (const [m, t] of [["parent", "학부모용"], ["teacher", "교사용"], ["admin", "관리자용"]]) {
        await act("admReport", () => fresh("admission", S.sid, "report", String(S.diag), m), 60_000);
        await shoot(`진단지_${t}`);
        seen.push(t);
      }
      return seen.join(" · ");
    });

    await step("school", "지원학교 정하기(자소서 문항이 있는 학교)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음");
      const st = await act("admSciSettings", () => fresh("admission", "settings"));
      const sc = (st.schools ?? []).find((x) => (x.school_year == null || x.school_year === year) && (x.questions ?? []).length);
      need(sc, "자소서 문항이 정해진 학교가 없음(설정을 만들지 않음 — 실제 설정을 바꾸지 않으려고)");
      S.school = sc.school_name;
      await narrowList();
      await listView("합격·링크");
      const r = myRow();
      await r.getByRole("button", { name: /입시 정보$/ }).click();
      const d = page.getByRole("dialog", { name: "입시 정보" });
      await d.getByLabel("과학고 지원학교").fill(S.school);
      await shoot("입시정보_창");
      await act("admProfileSave", () => d.getByRole("button", { name: "저장", exact: true }).click());
      await d.waitFor({ state: "detached" });
      await shoot("합격링크_뒤");
    });

    await step("essay", "자소서 쓰기·저장(편집창)", async () => {
      needAdm(); need(S.school, "지원학교가 없음");
      await act("admEssayGet", () => fresh("admission", S.sid, "essay", String(S.track)));
      const tas = page.locator(".ps-main textarea.ps-ta");
      const n = await tas.count();
      need(n, "쓰는 칸이 없음");
      for (let i = 0; i < n; i++) await tas.nth(i).fill(`가상 시험 글입니다 ${runId}. `.repeat(8));
      await shoot("자소서_쓰기");
      await page.getByRole("button", { name: "저장하기" }).click();
      const d = page.getByRole("dialog", { name: "자소서 저장" });
      await act("admEssaySave", () => d.getByRole("button", { name: "저장", exact: true }).click());
      await page.locator(".toast").filter({ hasText: "저장했습니다." }).first().waitFor();
      await shoot("자소서_저장뒤");
      S.essay = true;
    });

    await step("essay_ai", "자소서 AI 도움받기(AI)", async () => {
      needAdm(); need(S.essay, "자소서가 없음"); aiOk();
      await goto("admission", S.sid, "essay", String(S.track));
      await page.getByRole("tablist", { name: "오른쪽 칸" }).getByRole("tab", { name: "AI 도움받기" }).click();
      await page.getByRole("button", { name: "AI 도움받기", exact: true }).click();
      await page.getByLabel(/AI 도움받기 결과|도움받기 결과/).first().waitFor({ timeout: 10 * 60_000 });
      await shoot("AI_도움받기");
    });

    await step("iq", "예상질문 화면(+ 생기부 기반 만들기 — AI)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음");
      await goto("admission", S.sid, "interview", String(S.track));
      await page.getByRole("tablist", { name: "예상질문 종류" }).waitFor();
      await shoot("예상질문");
      if (!o.ai || !rep.ai || !S.diag) return `만들기 안 누름(${!o.ai ? "--ai 없음" : !rep.ai ? "AI 꺼짐" : "생기부 글 없음"})`;
      await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부/ }).click();
      await page.getByRole("button", { name: "만들기", exact: true }).click();
      const dg = page.getByRole("dialog");
      if (await dg.count()) await dg.getByRole("button").last().click();
      await page.getByRole("button", { name: "다시 만들기", exact: true }).waitFor({ timeout: 10 * 60_000 });
      await shoot("예상질문_만든뒤");
      return "생기부 기반 만듦";
    });

    await step("pass", "합불 고르기(합격·링크 › 과학고 1차 합)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음");
      await narrowList();
      await listView("합격·링크");
      const r = myRow();
      await act("admPassSave", () => r.locator("select.pass").first().selectOption("합"));
      await shoot("합불_뒤");
    });

    await step("bulk", "여러 명 등록(3줄 · 입시 등록까지)", async () => {
      need(S.center, "센터가 없음");
      await goto("students", "new");
      await page.locator(".head .tabs a", { hasText: "여러 명" }).click();
      const form = page.getByRole("form").or(page.locator(".content")).first();
      const bc = form.getByLabel("기본 센터");
      if (await bc.count()) await bc.selectOption({ label: S.center.name });
      // 줄마다 붙은 이름표('1번째 줄 이름')로 찾는다(왼쪽 '이름·학교 검색' 칸과 헷갈리지 않게)
      for (let i = 0; i < 3; i++) await page.getByLabel(`${i + 1}번째 줄 이름`, { exact: true }).fill(`${prefix}b${String(i + 1).padStart(3, "0")}`);
      const sci = form.getByLabel("영재학교·과학고 입시 등록까지 함께");
      if (admOn() && await sci.count()) { await sci.check(); await form.getByLabel("입시 학년도").fill(String(year)); }
      await shoot("여러명_입력");
      const j = await act("studentBulkSave", () => form.getByRole("button", { name: "등록", exact: true }).click(), 60_000);
      const list = (Object.values(j).find((v) => Array.isArray(v)) ?? []);
      const saved = list.filter((x) => x.result === "saved" && UUID.test(String(x.id)));
      rep.students.push(...saved.map((x) => String(x.id))); saveIds();
      await settle();
      await shoot("여러명_뒤");
      if (saved.length !== 3) throw new Error(`저장 ${saved.length}/3`);
      return "저장 3";
    });

    await step("lists", `입시 목록 네 보기(${year}학년도 · 점검 번호 검색)`, async () => {
      needAdm();
      await narrowList();
      for (const v of ["생기부 진단", "합격·링크", "자소서", "예상질문"]) { await listView(v); await shoot(`목록_${v}`); }
    });

    await step("tabs", "입시 위쪽 탭(일괄·합격 사례·입학요강·설정·사용 안내)", async () => {
      needAdm();
      const seen = [];
      for (const [p, t] of [["bulk", "일괄"], ["exemplars", "합격사례"], ["materials", "입학요강"], ["settings", "설정"], ["guide", "사용안내"]]) {
        await goto("admission", p);
        await shoot(`탭_${t}`, p === "exemplars" ? "strict" : "virtual"); // 합격 사례는 실제 합격자 이름이 보일 수 있어 가림
        seen.push(t);
      }
      return seen.join(" · ");
    });

    await step("backup", `엑셀 백업(이 브라우저 요청만 ${year}학년도)`, async () => {
      needAdm();
      await goto("admission", "settings");
      await page.getByRole("button", { name: "엑셀로 내보내기 (백업)" }).click();
      const d = page.getByRole("dialog", { name: "엑셀로 내보내기 (백업)" });
      await shoot("백업_확인창");
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), d.getByRole("button", { name: "내려받기" }).click()]);
      const f = join(out, `입시_백업_점검_${runId}.xlsx`);
      await dl.saveAs(f);
      return `파일 ${f}`;
    });

    // 이미 열린 영역: 보기만(실제 자료). 본문은 가리고 찍는다. 화면 주소를 짐작하지 않고 영역 첫 화면·왼쪽 메뉴로 들어가
    // 머리 제목으로 그 화면이 맞는지 본다(맞지 않으면 실패 — 예전에는 없는 주소가 다른 화면으로 넘어가도 통과했음). 영역이 꺼져 있으면 건너뜀
    const areaReady = (a) => !!S.me?.areas?.find((x) => x.workspace_id === ws && x.area === a && x.ready);
    const headText = async () => (await page.locator("main .head").first().innerText({ timeout: 30_000 }).catch(() => "")).replace(/\s+/g, " ");
    const view = (k, name, area, open, title) => step(k, name, async () => {
      need(areaReady(area), `${area} 영역이 꺼져 있음(메뉴에 없음 — 보기 건너뜀)`);
      await open();
      if (await page.getByRole("heading", { name: "로그인", exact: true }).count()) throw new Error("로그인 화면으로 돌아감");
      const h = await headText();
      if (!h.includes(title)) throw new Error(`다른 화면이 열림(머리 제목에 '${title}' 없음)`);
      await shoot(name.replace(/[ ›·]+/g, "_"), "strict");
      return `머리 제목 '${title}' 확인`;
    });
    /** 수업: 영역 첫 화면(화면이 학기를 골라 수업 현황으로 감). 과정·학기가 없으면 설정 화면이 나오므로 건너뜀 */
    const openClass = async () => {
      await goto("class");
      await page.waitForURL(/#\/[^/]+\/class\/\d+\//, { timeout: 15_000 }).catch(() => {});
      await settle();
      need(/#\/[^/]+\/class\/\d+\//.test(page.url()), "수업 과정·학기가 없음(설정 화면 — 보기 건너뜀)");
    };
    await view("v_students", "학생 목록", "students", () => goto("students"), "학생");
    await view("v_class", "수업 현황", "class", openClass, "수업 현황");
    await view("v_weekly", "실전특강 평가 대시보드", "scores_weekly", async () => {
      await openClass();
      await page.locator("aside").getByRole("link", { name: "평가 대시보드" }).first().click();
      await settle();
    }, "평가 대시보드");
    await view("v_mock", "모의고사", "scores_mock", () => goto("scores"), "모의고사");
    await view("v_naesin", "내신", "scores_naesin", () => goto("scores", "naesin"), "내신");
    await view("v_analysis", "분석", "analysis", () => goto("analysis"), "분석");
  } finally {
    saveIds();
    rep.ai_unchecked = rep.steps.filter((s) => s.ai_unchecked).length;
    const n = (r) => rep.steps.filter((s) => s.result === r).length;
    rep.summary = { 통과: n("통과"), 실패: n("실패"), 건너뜀: n("건너뜀"), AI_미점검: rep.ai_unchecked };
    const json = scrub(JSON.stringify(rep, null, 1), o.session);
    writeFileSync(join(out, `live-check-ui-${runId}-report.json`), json);
    writeFileSync(join(out, `live-check-ui-${runId}-report.md`), scrub(mdReport(rep), o.session));
    await browser.close();
    say(`\n통과 ${rep.summary.통과} · 실패 ${rep.summary.실패} · 건너뜀 ${rep.summary.건너뜀}(AI 미점검 ${rep.ai_unchecked}) · 사진 ${shotDir}`);
    say(`기록: ${join(out, `live-check-ui-${runId}-report.md`)}`);
    if (rep.students.length) say(`지우기: npx deno run -A tools/live-check/admission.ts --cleanup --run=${runId} --out=${out}`);
  }
  return rep;
}

/** 사람이 읽는 요약표(단계 · 결과 · 시간 · 오류 · 사진) */
export function mdReport(rep) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [`# 화면 점검 ${rep.run_id}`, "", `사이트 ${rep.web} · 학년도 ${rep.year} · 입시 영역 ${rep.area_ready ? "켜짐" : "꺼짐"}${rep.area_opened_in_browser ? "(점검 브라우저에서만 엶)" : ""} · AI ${rep.ai ? "켜짐" : "꺼짐/미확인"}`, "",
    `통과 ${rep.summary?.통과 ?? 0} · 실패 ${rep.summary?.실패 ?? 0} · 건너뜀 ${rep.summary?.건너뜀 ?? 0}(AI 미점검 ${rep.ai_unchecked}) · 만든 가상 학생 ${rep.students.length}명`, "",
    "| 번호 | 단계 | 결과 | 초 | 메모 | 오류(콘솔·화면·서버·알림) | 사진 |", "|---|---|---|---|---|---|---|"];
  for (const s of rep.steps) {
    const errs = [...s.console.map((x) => `콘솔: ${x}`), ...s.pageerror.map((x) => `화면: ${x}`), ...s.api.map((x) => `서버: ${x}`), ...s.toasts.map((x) => `알림: ${x}`)];
    lines.push(`| ${s.no} | ${esc(s.name)} | ${s.result}${s.ai_unchecked ? "(AI)" : ""} | ${(s.ms / 1000).toFixed(1)} | ${esc(s.note)} | ${esc(errs.join(" / ")) || "-"} | ${esc(s.shots.join(", ")) || "-"} |`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const web = arg("web") ?? "https://ai-aca.github.io/w-hub/";
  const envName = arg("session-env") ?? "WHUB_LIVE_SESSION";
  const session = process.env[envName] ?? "";
  if (!session) { console.error(`세션 글자를 환경 변수 ${envName} 에 넣어 주세요(명령 줄에 쓰지 않음).`); process.exit(2); }
  const list = (k) => arg(k)?.split(",").map((x) => x.trim()).filter(Boolean);
  const bad = [...(list("only") ?? []), ...(list("skip") ?? [])].filter((k) => !STEPS.includes(k));
  if (bad.length) { console.error(`모르는 단계: ${bad.join(", ")} (있는 단계: ${STEPS.join(", ")})`); process.exit(2); }
  const year = arg("year") ? Number(arg("year")) : 2099;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) { console.error("--year 는 2000~2100 정수입니다."); process.exit(2); }
  const rep = await run({ web, session, runId: arg("run"), year, out: arg("out"), ai: flag("ai"), openClosed: flag("open-closed"),
    only: list("only"), skip: list("skip"), reuse: arg("reuse"), headed: flag("headed"), browser: arg("browser") });
  if (rep.steps.some((s) => s.result === "실패")) process.exitCode = 1;
}
