// 화면 점검 도구(ui.mjs)의 순수 부분 — 브라우저·playwright 없이 시험한다(tests/server/live_check_ui_test.ts).
// 지키는 것(검수 K7 PR #79): 점검 브라우저는 이번에 자기가 만든 가상 학생('가상시험<점검 번호>-…') 밖의 어떤 것도 바꾸거나 이어 가지 않는다.
//   1) 요청 막기(decide): 서버로 가는 요청을 동작 이름·대상 번호로 보고 '허용 목록'에 있는 것만 보낸다(목록 밖 = 막음, 모르는 동작도 막음).
//      - READ: 읽기만 하는 동작(서버 코드를 열어 쓰기·기록·작업 진행이 없음을 확인한 것만).
//      - 그 밖(쓰기·작업 진행·열람 기록을 남기는 읽기): 대상(학생·입시 등록·생기부 파일·작업 번호)이 이 점검이 만든 것일 때만.
//        이 점검이 만든 것 = 이 브라우저가 보낸 새 학생 만들기의 응답에서 받은 번호, 그 학생의 화면 응답에서 받은 번호(learn).
//   2) 가리기(maskInPage): 사진 찍기 전 가상 학생 글이 없는 칸을 불투명하게 덮는다(글자 종류와 관계없이 · 입력 칸 · 계정 이름).
//   3) 기록: 학생 번호 기록 파일은 덮어쓰지 않고 합친다(mergeIds), 기록·사진 이름은 실행마다 다르게, 기록에 내 PC 경로를 남기지 않는다.
import { pathToFileURL } from "node:url";
import { Buffer } from "node:buffer";

export const PREFIX = "가상시험";
export const RUN_ID = /^[0-9A-Za-z]{1,20}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 점검 학년도: 실제 학생이 있을 수 없는 학년도만(오타로 실제 학년도를 고르지 않게). 서버 한도는 2100 */
export const YEAR_MIN = 2090, YEAR_MAX = 2100;
export const yearOk = (y) => Number.isInteger(y) && y >= YEAR_MIN && y <= YEAR_MAX;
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

/** 자소서 칸에 넣을 글: 이번 점검 이름 머리(사진 가리기가 이 칸을 남기게)를 넣고, 문항 제한 글자 수의 90%(AI 도움받기 하한 60% 위 · 한도 아래).
 *  제한이 없으면 300자 */
export function essayText(prefix, limit) {
  const n = Number.isInteger(limit) && limit > 0 ? Math.max(1, Math.floor(limit * 0.9)) : 300;
  return `${prefix} 가상 시험 글입니다. `.repeat(Math.ceil(n / (prefix.length + 12)) + 1).slice(0, n);
}

/** 읽기만 하는 동작(서버 코드 확인: 쓰기·감사 기록·작업 진행 없음). 여기 없는 동작은 아래 decide 의 규칙이 없으면 막는다 */
export const READ = [
  "me", "config", "homeData", "studentList", "studentGet", "studentScores", "studentClass", "studentAdmission", "userList", "orgList",
  "admList", "admSettings", "admSciSettings", "admSciBasis", "admPending", "admHiddenList", "admEssayList", "admIqList", "admExemplars", "admExFiles", "admExList", "admMatList",
  "admPromptGet", "admStudent", "admEssayGet", "admIqGet",
  "classTerm", "classMeta", "classUsage", "classLog", "evalClass", "focusData", "rosterList", "rosterHistory", "rulesGet", "alertsTerm",
  "mockList", "mockGet", "mockStudents", "mockTrend", "mockScoresOf", "mockMaxList", "mockLog", "mockChanged",
  "naesinBoot", "naesinPick", "naesinStudents", "naesinExamList", "naesinExamGet", "naesinQuery", "naesinChanged", "naesinRev", "naesinLog",
  "anaList", "anaCounts", "anaStats", "anaCodes", "anaScores", "anaGet", "anaSheet", "anaLog", "anaPushPreview", "logList",
];

/** 한 요청을 보낼지: "" = 보냄, 아니면 막는 까닭. own = 이 점검이 만든 번호들, cfg = { prefix, year, read }.
 *  브라우저 안(문자열로 옮겨 감)과 Node(경로 막기)에서 같은 함수를 쓴다 — 바깥 이름을 쓰지 않는다 */
export function decide(a, b, own, cfg) {
  const has = (k, v) => (typeof v === "string" || typeof v === "number") && String(v) !== "" && (own[k] || []).includes(String(v));
  const named = (n) => typeof n === "string" && n.startsWith(cfg.prefix) && n.trim().length > cfg.prefix.length;
  const track = () => has("tracks", b.track_id) ? "" : "이 점검이 만든 입시 등록이 아님";
  if (typeof a !== "string" || !a) return "동작 이름 없음";
  if (!b || typeof b !== "object") return "요청 본문 없음";
  if (cfg.read.includes(a)) return "";
  switch (a) {
    case "studentSave":
      if (b.id) return has("students", b.id) && named(b.name) ? "" : "이 점검이 만든 학생이 아님";
      return named(b.name) ? "" : `새 학생 이름이 '${cfg.prefix}'로 시작하지 않음`;
    case "studentBulkSave": {
      const rows = Array.isArray(b.rows) ? b.rows : [];
      if (!rows.length) return "줄 없음";
      if (b.sci === true && Number(b.school_year) !== cfg.year) return "점검 학년도가 아닌 입시 등록";
      for (const r of rows) {
        if (!r || typeof r !== "object") return "줄 모양이 아님";
        if (r.existing_id && !has("students", r.existing_id)) return "이미 있는 다른 학생으로 등록";
        if (!r.existing_id && !named(r.name)) return `이름이 '${cfg.prefix}'로 시작하지 않는 줄`;
      }
      return "";
    }
    case "studentTrackSave":
      if (!has("students", b.student_id)) return "이 점검이 만든 학생이 아님";
      return Number(b.school_year) === cfg.year ? "" : "점검 학년도가 아님";
    case "admProfileSave":
      if (b.school_year != null && Number(b.school_year) !== cfg.year) return "점검 학년도가 아님";
      return track();
    case "admPassSave": case "admEssaySave": case "admEssayAi": case "admIqAi":
      return track();
    case "admEssayAiJob": case "admIqAiJob":
      return track() || (has("jobs", b.job_id) ? "" : "이 점검이 시작한 작업이 아님");
    case "admUploadUrl":
      return has("students", b.student_id) ? "" : "이 점검이 만든 학생이 아님";
    case "admRecordAdd":
      if (!has("students", b.student_id)) return "이 점검이 만든 학생이 아님";
      return has("uploads", b.path) ? "" : "이 점검이 받은 올리기 위치가 아님";
    case "admDiagStart": case "admRecordOwnerOk":
      return has("files", b.record_file_id) ? "" : "이 점검이 올린 생기부가 아님";
    case "admReport": case "admDiagGet": // 읽기지만 서버가 '진단지 보기' 열람 기록을 남긴다 — 내 진단만
      return has("diags", b.diagnosis_id) ? "" : "이 점검이 만든 진단이 아님";
    case "admJobGet":
      return has("jobs", b.job_id) ? "" : "이 점검이 시작한 작업이 아님(남의 작업을 이어 가지 않음)";
    case "mockRev": // 읽기 + ping 이면 '함께 보는 중' 쓰기(assess.viewers) — ping 없는 읽기만(브라우저 안에서 ping 을 끄고 보냄)
      return b.ping === true ? "접속 표시(함께 보는 중) 쓰기" : "";
    case "admBackup":
      return Number(b.school_year) === cfg.year ? "" : "점검 학년도가 아닌 백업";
  }
  return "허용 목록에 없는 동작";
}

/** 화면을 열기만 해도 저절로 나가는 요청 중 서버에 보내지 않고 이 브라우저 안에서 답하는 것(검수 M4 중간):
 *  접속 표시(naesinPing — assess.viewers 쓰기·오래된 줄 지우기)는 화면이 기대하는 빈 모양으로 답한다(막으면 화면이 처리하지 못한 오류를 냄).
 *  mockRev 의 ping 은 끄고(false) 읽기만 보낸다. 엑셀 백업은 점검 학년도로. 돌려줌: { reply } = 보내지 않고 이 답, { body } = 이 본문으로 바꿔 보냄, null = 그대로 */
export function stubOf(a, b, cfg) {
  if (a === "naesinPing") return { reply: { ok: true, viewers: [] }, why: "접속 표시 — 보내지 않음" };
  if (a === "mockRev" && b.ping === true) return { body: { ...b, ping: false }, why: "접속 표시 끔 — 읽기만 보냄" };
  if (a === "admBackup" && Number(b.school_year) !== cfg.year) return { body: { ...b, school_year: cfg.year }, why: "" };
  return null;
}

/** 읽기 응답에서 남의 끝나지 않은 작업 번호를 이 브라우저 안에서만 지운다(검수 M4 높음): 합격 사례·일괄 화면은 열릴 때
 *  응답의 job_id 로 그 작업을 이어 가려 하고(exemplars.ts:60 · bulk.ts:64), 막으면 화면이 목록을 끝없이 다시 부른다(admExFiles 958번 되살림).
 *  지우면 화면이 이어 가기를 시작하지 않는다. 서버·DB 는 그대로. 돌려줌: 지운 수(j 를 고침) */
export function hideForeignJobs(a, j, own) {
  const list = a === "admExFiles" ? j.files : a === "admPending" ? j.items : null;
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const x of list) if (x && x.job_id && !(own.jobs || []).includes(String(x.job_id))) { x.job_id = null; x.job_kind = null; n++; }
  return n;
}

/** 요청 폭주 멈추개: 같은 것이 windowMs 안에 perAction 번을 넘거나, 모두 합해 total 번을 넘으면 그 까닭(글)을 돌려준다.
 *  도구는 그때 모든 요청을 막고 브라우저를 닫고 멈춘다(실서버에 요청이 쏟아지지 않게). 화면의 정상 되풀이(3~5초 간격 확인)는 이 수에 한참 못 미친다 */
export function makeLimiter({ windowMs = 10_000, perAction = 30, total = 150 } = {}) {
  const hits = [];
  return (key, now = Date.now()) => {
    hits.push([key, now]);
    while (hits.length && now - hits[0][1] > windowMs) hits.shift();
    const same = hits.filter((h) => h[0] === key).length;
    if (same > perAction) return `'${key}' 를 ${windowMs / 1000}초 안에 ${same}번 — 화면이 같은 요청을 되풀이함`;
    if (hits.length > total) return `${windowMs / 1000}초 안에 요청 ${hits.length}번`;
    return "";
  };
}

/** 보낸 요청의 성공 응답에서 '이 점검이 만든 번호'를 배운다(decide 가 허용한 요청만 여기 온다). own 을 고친다 */
export function learn(a, b, j, own, cfg) {
  const add = (k, v) => { if ((typeof v === "string" || typeof v === "number") && String(v) !== "" && !own[k].includes(String(v))) own[k].push(String(v)); };
  const mine = (id) => (own.students || []).includes(String(id));
  const named = (n) => typeof n === "string" && n.startsWith(cfg.prefix) && n.trim().length > cfg.prefix.length;
  if (a === "studentSave" && !b.id && named(b.name)) add("students", j.id);
  if (a === "studentBulkSave") for (const r of Array.isArray(j.results) ? j.results : []) if (r && r.result === "saved") add("students", r.id);
  // --reuse: 기록 파일에 있던 학생이라도 서버가 돌려준 이름이 이 점검 이름일 때만 '내 것'으로
  if ((a === "admStudent" || a === "studentGet") && cfg.reuse && String(a === "admStudent" ? b.student_id : b.id) === cfg.reuse && named(j.student && j.student.name)) add("students", cfg.reuse);
  if (a === "admStudent" && mine(b.student_id) && j.student && String(j.student.id) === String(b.student_id)) {
    for (const r of Array.isArray(j.regs) ? j.regs : []) add("tracks", r.id);
    for (const f of Array.isArray(j.files) ? j.files : []) add("files", f.id);
    for (const d of Array.isArray(j.diagnoses) ? j.diagnoses : []) add("diags", d.id);
    if (j.job_id) add("jobs", j.job_id);
  }
  if (a === "admUploadUrl" && typeof j.path === "string") { add("uploads", j.path); if (typeof j.url === "string") add("puts", j.url); }
  if (a === "admRecordAdd") { add("files", j.record_file_id); if (j.job_id) add("jobs", j.job_id); }
  if (a === "admDiagStart" || a === "admEssayAi" || a === "admIqAi") add("jobs", j.job_id);
}

/** 이 점검이 만든 번호 묶음(모두 글자로)
 * @param {string[]} [students]
 * @returns {{ students: string[], tracks: string[], files: string[], diags: string[], jobs: string[], uploads: string[], puts: string[] }} */
export const emptyOwn = (students = []) => ({ students: [...students], tracks: [], files: [], diags: [], jobs: [], uploads: [], puts: [] });

/** 한 요청(방법·주소·본문 글)을 보낼지 — 브라우저 fetch 감싸기와 Node 경로 막기가 같이 쓴다.
 *  GET·HEAD·OPTIONS = 읽기라 보냄 · PUT = 이 점검이 받은 올리기 주소만 · POST = 서버 동작(decide) · 그 밖 = 막음 */
export function decideRequest(method, url, body, own, cfg) {
  const m = String(method || "GET").toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return { a: "", why: "" };
  if (m === "PUT") return { a: "PUT", why: (own.puts || []).includes(String(url)) ? "" : "이 점검이 받은 올리기 주소가 아님" };
  if (m !== "POST") return { a: m, why: "쓰기 방법" };
  let j = null;
  try { j = typeof body === "string" ? JSON.parse(body) : null; } catch { j = null; }
  if (!j || typeof j !== "object" || typeof j.action !== "string") return { a: "POST", why: "서버 동작이 아닌 보내기" };
  return { a: j.action, why: decide(j.action, j, own, cfg), b: j };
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

/** 점검 브라우저에 먼저 넣는 글(화면 코드보다 먼저 돈다): fetch 를 감싸 decideRequest 로 막고, 배운 번호를 sessionStorage(새로 고침에도 남음)와
 *  Node(__lcSync — 경로 막기가 같은 번호로 다시 판단)에 넘긴다. XMLHttpRequest·sendBeacon 의 쓰기는 모두 막는다(화면 코드는 쓰지 않음).
 *  fetch 를 거치지 않는 요청(양식 보내기 등)은 Node 경로 막기(ui.mjs)가 같은 decideRequest 로 다시 막는다.
 *  막은 요청은 403 { ok:false, code:"live_check_blocked" } 로 답하고 __lcBlocked 로 알린다. 엑셀 백업은 학년도를 점검 학년도로 바꾼다. */
export function guardScript({ cfg, seed, ws, open }) {
  return `(() => {
  const cfg = ${JSON.stringify(cfg)}, ws = ${JSON.stringify(ws)}, open = ${JSON.stringify(!!open)};
  const decide = ${decide.toString()};
  const learn = ${learn.toString()};
  const decideRequest = ${decideRequest.toString()};
  const openClosedArea = ${openClosedArea.toString()};
  const stubOf = ${stubOf.toString()};
  const hideForeignJobs = ${hideForeignJobs.toString()};
  const KEY = "__lc_own_" + cfg.prefix;
  let own = ${JSON.stringify(seed)};
  try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s && typeof s === "object") for (const k of Object.keys(own)) for (const v of (s[k] || [])) if (!own[k].includes(v)) own[k].push(v); } catch (e) { /* 없음 */ }
  const keep = async () => { try { sessionStorage.setItem(KEY, JSON.stringify(own)); } catch (e) { /* 저장 불가 */ } if (window.__lcSync) await window.__lcSync(JSON.stringify(own)); };
  const tell = (a, why) => { try { if (window.__lcBlocked) window.__lcBlocked(JSON.stringify({ a, why })); } catch (e) { /* 알림 실패 */ } };
  const note = (a, what) => { try { if (window.__lcNote) window.__lcNote(JSON.stringify({ a, what })); } catch (e) { /* 알림 실패 */ } };
  const json = (o, res) => new Response(JSON.stringify(o), { status: res ? res.status : 200, statusText: res ? res.statusText : "OK", headers: res ? res.headers : { "content-type": "application/json" } });
  const blocked = (a, why) => { tell(a, why); return new Response(JSON.stringify({ ok: false, code: "live_check_blocked", error: "점검 도구가 막은 요청입니다(" + a + ": " + why + ")" }), { status: 403, headers: { "content-type": "application/json" } }); };
  const orig = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const isReq = typeof Request !== "undefined" && input instanceof Request;
    const url = typeof input === "string" ? input : isReq ? input.url : String(input);
    const method = String((init && init.method) || (isReq ? input.method : "GET")).toUpperCase();
    if (isReq && method !== "GET" && method !== "HEAD") return blocked(method, "Request 로 보낸 쓰기");
    let body = init && typeof init.body === "string" ? init.body : null;
    if (method === "POST" && body) {
      let j = null; try { j = JSON.parse(body); } catch (e) { j = null; }
      const st = j && typeof j.action === "string" ? stubOf(j.action, j, cfg) : null;
      if (st && st.why) note(j.action, st.why);
      if (st && st.reply) return json(st.reply);
      if (st && st.body) { body = JSON.stringify(st.body); init = { ...init, body }; }
    }
    const d = decideRequest(method, url, body, own, cfg);
    if (d.why) return blocked(d.a, d.why);
    const res = await orig(input, init);
    if (!d.b) return res;
    let j = null; try { j = await res.clone().json(); } catch (e) { j = null; }
    if (j && res.ok && j.ok !== false) { learn(d.a, d.b, j, own, cfg); await keep(); }
    const hid = j && res.ok ? hideForeignJobs(d.a, j, own) : 0;
    if (hid) { note(d.a, "남의 끝나지 않은 작업 " + hid + "건을 화면에서 숨김(이어 가지 않음)"); return json(j, res); }
    if (d.a !== "me" || !open || !j) return res;
    const r = openClosedArea(j, ws);
    return r.changed ? new Response(JSON.stringify(r.me), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
  };
  const xsend = XMLHttpRequest.prototype.send, xopen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, ...rest) { this.__lcM = String(m || "GET").toUpperCase(); return xopen.call(this, m, ...rest); };
  XMLHttpRequest.prototype.send = function (...x) { if (this.__lcM !== "GET" && this.__lcM !== "HEAD") { tell("XHR", "XMLHttpRequest 쓰기"); throw new Error("live_check_blocked"); } return xsend.apply(this, x); };
  if (navigator.sendBeacon) navigator.sendBeacon = () => { tell("beacon", "sendBeacon"); return false; };
  keep();
})();`;
}

/** 점검 브라우저(playwright 문맥)에 요청 막기를 건다 — ui.mjs 와 시험(tests/e2e/live_check_ui.spec.ts)이 같은 것을 쓴다.
 *  ① 브라우저 안 fetch 감싸기(guardScript) ② Node 경로 막기: fetch 를 거치지 않는 요청(양식 보내기·다른 창 등)까지 같은 decideRequest 로.
 *  own = 이 점검이 만든 번호(브라우저 안 막기가 배운 것을 __lcSync 로 합치기만 — 지우지 않음). onBlocked({ a, why, layer }) = 막은 요청 알림 */
export async function installGuard(ctx, { cfg, own, ws, open, onBlocked, onNote = () => {}, onTrip = () => {}, limits }) {
  // 폭주 멈추개(Node 쪽 — 화면 코드와 따로 센다): 서버로 가는 요청·막은 요청·안에서 답한 요청을 모두 센다. 넘으면 그 뒤 모든 요청을 막는다
  const limit = makeLimiter(limits);
  let tripped = "";
  const count = (key) => { if (tripped) return; const why = limit(key); if (why) { tripped = why; onTrip(why); } };
  const fulfill403 = (route) => route.fulfill({ status: 403, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: false, code: "live_check_blocked", error: "점검 도구가 막은 요청입니다." }) });
  await ctx.exposeBinding("__lcSync", (_src, s) => { try { const j = JSON.parse(s); for (const k of Object.keys(own)) for (const v of j[k] ?? []) if (!own[k].includes(String(v))) own[k].push(String(v)); } catch { /* 모양이 아님 */ } });
  await ctx.exposeBinding("__lcBlocked", (_src, s) => { try { const x = JSON.parse(s); count(`막음:${x.a}`); onBlocked(x); } catch { /* 모양이 아님 */ } });
  await ctx.exposeBinding("__lcNote", (_src, s) => { try { const x = JSON.parse(s); count(`답함:${x.a}`); onNote(x); } catch { /* 모양이 아님 */ } });
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const m = req.method();
    if (tripped) return m === "GET" || m === "HEAD" ? route.abort() : fulfill403(route);
    const d = decideRequest(m, req.url(), req.postData(), own, cfg);
    if (d.a) count(d.a);
    if (tripped) return fulfill403(route);
    if (!d.why) return route.fallback(); // 다른 경로 처리(없으면 그대로 네트워크)로 넘김
    onBlocked({ a: d.a, why: d.why, layer: "Node" });
    return fulfill403(route);
  });
  await ctx.addInitScript({ content: guardScript({ cfg, seed: emptyOwn(), ws, open }) });
}

/** 사진 찍기 전 가리기(브라우저 안에서 돈다 — 바깥 이름을 쓰지 않는다). 가린 칸은 불투명한 회색(흐림이 아님 — 글자를 되살릴 수 없게).
 *  prefix = 이번 점검 이름 머리('가상시험<번호>-'). 이 글이 들어 있는 칸만 그대로 둔다.
 *  mode "virtual" = 가상 학생만 보이게 좁힌 화면: 표 줄·목록 칸·그림 글자·왼쪽 목록 중 prefix 가 없는 것(글자 종류와 관계없이),
 *    머리 칩(함께 보는 중 이름 등), 글자가 든 입력 칸(입력·긴 글·고르기·편집 칸) 중 prefix 가 없는 것을 가린다.
 *  mode "strict" = 실제 자료가 보이는 화면: 본문은 화면 제목(h1)·경로·탭만 남기고 전부, 왼쪽 목록 전부, 열린 대화창 전부를 가린다(예외 없음).
 *  두 경우 모두 머리 오른쪽 계정 이름·주소는 늘 가린다. 돌려주는 값 = 가린 칸 수. 되돌리기는 unmaskPage */
export function maskInPage([prefix, mode]) {
  if (!document.getElementById("__lc_mask_css")) {
    const st = document.createElement("style");
    st.id = "__lc_mask_css";
    st.textContent = ".__lcm, .__lcm * { color: transparent !important; background: #5b6170 !important; border-color: #5b6170 !important; text-shadow: none !important;"
      + " fill: #5b6170 !important; stroke: #5b6170 !important; caret-color: transparent !important; box-shadow: none !important; }"
      + " .__lcm::placeholder, .__lcm *::placeholder { color: transparent !important; } .__lcm img, .__lcm svg image, .__lcm canvas, .__lcm video { visibility: hidden !important; }";
    document.head.appendChild(st);
  }
  const hide = (el) => el.classList.add("__lcm");
  const fields = (el) => [el, ...el.querySelectorAll("input, textarea, select")].filter((f) => "value" in f && typeof f.value === "string").map((f) => f.tagName === "SELECT" ? (f.selectedOptions[0]?.textContent || "") : f.value);
  const text = (el) => (el.textContent || "") + " " + fields(el).join(" ");
  const has = (el) => text(el).includes(prefix);
  const letters = /\p{L}/u;
  if (mode === "strict") {
    const keep = [...document.querySelectorAll("main h1, main .head .crumb, main .head > .tabs")];
    const walk = (el) => {
      for (const c of el.children) {
        if (keep.includes(c)) continue;
        if (keep.some((k) => c.contains(k))) walk(c); else hide(c);
      }
    };
    for (const m of document.querySelectorAll("main")) walk(m);
    for (const el of document.querySelectorAll("aside.side > *:not(.s0), [role=dialog], .pop")) hide(el);
  } else {
    const rows = "main tbody tr, main li, main .item, main svg text, main .head .chip, main .head .cond .cond-sum, aside.side .item, aside.side li, aside.side a, [role=dialog] tbody tr, [role=dialog] li, .pop";
    for (const el of document.querySelectorAll(rows)) if (!has(el) && letters.test(text(el))) hide(el);
    const inputs = "main input, main textarea, main select, main [contenteditable], aside.side input, aside.side select, [role=dialog] input, [role=dialog] textarea, [role=dialog] select, [role=dialog] [contenteditable]";
    for (const el of document.querySelectorAll(inputs)) {
      if (["checkbox", "radio", "hidden", "button", "submit", "file", "range", "color"].includes(el.type)) continue;
      const v = el.isContentEditable ? (el.textContent || "") : el.tagName === "SELECT" ? (el.selectedOptions[0]?.textContent || "") : String(el.value || "");
      if (!v.includes(prefix) && letters.test(v)) hide(el);
    }
  }
  for (const el of document.querySelectorAll("header.top .me")) hide(el);
  return document.querySelectorAll(".__lcm").length;
}
export function unmaskPage() {
  for (const el of document.querySelectorAll(".__lcm")) el.classList.remove("__lcm");
}

/** 남길 글에서 세션 글자를 지운다(혹시 섞여도) */
export const scrub = (s, secret) => (secret && s ? String(s).split(secret).join("***") : String(s ?? ""));

/** 학생 번호 기록 파일: 앞 실행이 적은 번호를 지우지 않고 합친다(같은 점검 번호를 다시 돌려도 지우기 SQL 이 앞 학생을 놓치지 않게).
 *  다른 점검 번호의 파일이면 합치지 않고 오류(엉뚱한 파일을 덮지 않게) */
export function mergeIds(prev, runId, students, files) {
  if (prev != null && (typeof prev !== "object" || prev.run_id !== runId)) throw new Error(`기록 파일의 점검 번호가 ${runId} 가 아닙니다(덮어쓰지 않음).`);
  const uni = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...b].map(String))];
  return { run_id: runId, students: uni(prev?.students, students), files: uni(prev?.files, files) };
}

/** 실행마다 다른 이름 조각(기록·사진이 앞 실행을 덮지 않게) */
export const stampOf = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** 기록에 남길 파일 이름(내 PC 폴더 경로는 남기지 않음) */
export const fileLabel = (f) => String(f).split(/[\\/]/).pop() ?? ""; // 윈도·리눅스 경로 모두(어느 PC 에서 돌려도)

/** 직접 실행인지(파일 주소로 정확히 비교 — 같은 이름의 다른 파일과 헷갈리지 않게) */
export const isMain = (metaUrl, argv1) => !!argv1 && metaUrl === pathToFileURL(argv1).href;

/** 사람이 읽는 요약표(단계 · 결과 · 시간 · 오류 · 막은 요청 · 사진) */
export function mdReport(rep) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [`# 화면 점검 ${rep.run_id}`, "", `사이트 ${rep.web} · 학년도 ${rep.year} · 입시 영역 ${rep.area_ready ? "켜짐" : "꺼짐"}${rep.area_opened_in_browser ? "(점검 브라우저에서만 엶)" : ""} · AI ${rep.ai ? "켜짐" : "꺼짐/미확인"}`, "",
    `통과 ${rep.summary?.통과 ?? 0} · 실패 ${rep.summary?.실패 ?? 0} · 막음 ${rep.summary?.막음 ?? 0} · 건너뜀 ${rep.summary?.건너뜀 ?? 0}(AI 미점검 ${rep.ai_unchecked ?? 0}) · 만든 가상 학생 ${rep.students.length}명`, "",
    ...(rep.halted ? [`**도구가 스스로 멈춤**: ${rep.halted} — 그 뒤 모든 요청을 막고 브라우저를 닫음(남은 단계는 돌리지 않음)`, ""] : []),
    "| 번호 | 단계 | 결과 | 초 | 메모 | 오류(콘솔·화면·서버·알림) | 막은 요청 | 보내지 않거나 숨긴 것 | 사진 |", "|---|---|---|---|---|---|---|---|---|"];
  for (const s of rep.steps) {
    const errs = [...s.console.map((x) => `콘솔: ${x}`), ...s.pageerror.map((x) => `화면: ${x}`), ...s.api.map((x) => `서버: ${x}`), ...s.toasts.map((x) => `알림: ${x}`)];
    lines.push(`| ${s.no} | ${esc(s.name)} | ${s.result}${s.ai_unchecked ? "(AI)" : ""} | ${(s.ms / 1000).toFixed(1)} | ${esc(s.note)} | ${esc(errs.join(" / ")) || "-"} | ${esc((s.blocked ?? []).join(" / ")) || "-"} | ${esc((s.notes ?? []).join(" / ")) || "-"} | ${esc(s.shots.join(", ")) || "-"} |`);
  }
  return lines.join("\n") + "\n";
}
