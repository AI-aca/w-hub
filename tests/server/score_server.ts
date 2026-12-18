import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이(실서버에 닿지 않게)
// 세부 점수표(항목 171) 서버 줄: 서버 동작 전부 × 경우 7가지를 시험 DB 에서 실제로 불러 응답을 적는다(합격·불합격은 tools/score/rows.mjs 가 정함).
//   대상 = handler.ts 가 실제로 싣는 동작 전부(가져오기 목록을 읽어 모듈을 불러 셈) — actionNames() 와 수가 다르면 그 차이도 적는다.
//   입력 칸 이름 = 그 동작 정의 부분에서 body.<이름> 으로 읽는 칸(입력을 고를 때만 씀 — 합격 근거는 응답).
//   돌리기: tests/server 에서 deno run -A score_server.ts <out.jsonl> [동작이름 [경우]]  (score-all 이 부름. 시험 DB 를 지우고 계정만 넣은 뒤 차례대로)
//   같은 명령이면 같은 차례·같은 입력으로 부른다(시각만 다름).
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const OUT = Deno.args[0];
const ONLY = Deno.args[1] ?? "", ONLY_CASE = Deno.args[2] ?? "";
if (!OUT) { console.error("쓸 파일을 주세요: deno run -A score_server.ts <out.jsonl>"); Deno.exit(2); }
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8093);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const API = new URL("../../supabase/functions/api/", import.meta.url);
const { handle, actionNames } = await import(new URL("handler.ts", API).href);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const TIMEOUT = 20_000;
async function call(body: J): Promise<{ status: number; text: string; ms: number }> {
  const t0 = performance.now();
  const req = handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  let timer = 0;
  const res = await Promise.race([req, new Promise<null>((r) => { timer = setTimeout(() => r(null), TIMEOUT); })]);
  clearTimeout(timer);
  if (!res) return { status: 0, text: `시간 넘김 ${TIMEOUT}ms`, ms: TIMEOUT };
  return { status: res.status, text: await res.text(), ms: Math.round(performance.now() - t0) };
}
const login = async (email: string) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name: email }) });
  return (JSON.parse(r.text).token ?? "") as string;
};

// ── 대상: handler.ts 의 가져오기 목록 → 모듈마다 동작 정의(이름·누가)와 원본 글
const handlerSrc = await Deno.readTextFile(new URL("handler.ts", API));
const mods = [...handlerSrc.matchAll(/^import (\w+) from "(\.\/areas\/[^"]+)";$/gm)].map((m) => m[2]);
interface T { name: string; who: string; fields: string[]; mod: string; src: string }
const targets: T[] = [];
// 동작을 정의한 파일(handler 가 가져오는 모듈이 다른 파일의 동작을 합쳐 내보내기도 함): areas·lib 아래 .ts 전부에서 `name: "<동작>"` 을 찾는다
const files: { path: string; text: string }[] = [];
for (const dir of ["areas", "lib"]) {
  const walk = async (u: URL, rel: string) => {
    for await (const e of Deno.readDir(u)) {
      if (e.isDirectory) await walk(new URL(`${e.name}/`, u), `${rel}${e.name}/`);
      else if (e.name.endsWith(".ts")) files.push({ path: `${rel}${e.name}`, text: await Deno.readTextFile(new URL(e.name, u)) });
    }
  };
  await walk(new URL(`${dir}/`, API), `${dir}/`);
}
files.sort((a, b) => a.path.localeCompare(b.path));
/** 동작 정의 구간: 그 파일에서 `name: "<동작>"` 부터 다음 `name: "` 까지 */
function segOf(name: string): { path: string; seg: string } {
  for (const f of files) {
    const i = f.text.indexOf(`name: "${name}"`);
    if (i < 0) continue;
    const re = /name: "[a-z][a-zA-Z0-9]*"/g;
    re.lastIndex = i + 1;
    const n = re.exec(f.text);
    return { path: f.path, seg: f.text.slice(i, n ? n.index : f.text.length) };
  }
  return { path: "", seg: "" };
}
/** 구간에서 요청 몸통(body, 또는 body: b 처럼 바꾼 이름)으로 읽는 칸 이름 */
function fieldsOf(seg: string): string[] {
  const vars = new Set(["body", ...[...seg.matchAll(/\bbody:\s*(\w+)/g)].map((m) => m[1])]);
  const f = new Set<string>();
  for (const v of vars) {
    for (const x of seg.matchAll(new RegExp(`\\b${v}\\.([a-zA-Z_]\\w*)|\\b${v}\\[["'](\\w+)["']\\]`, "g"))) f.add(x[1] ?? x[2]);
    for (const x of seg.matchAll(new RegExp(`\\{([^{}]*)\\}\\s*=\\s*${v}\\b`, "g"))) for (const k of x[1].split(",")) { const n = k.trim().split(/[:=\s]/)[0]; if (/^\w+$/.test(n)) f.add(n); }
  }
  for (const k of ["ws", "action", "token"]) f.delete(k);
  return [...f].sort();
}
for (const m of mods) {
  const list = (await import(new URL(m, API).href)).default as { name: string; who: unknown }[];
  for (const a of list) {
    const { path, seg } = segOf(a.name);
    const who = typeof a.who === "string" ? a.who : `area:${[(a.who as J).area].flat().join("|")}:${(a.who as J).need}`;
    targets.push({ name: a.name, who, fields: fieldsOf(seg), mod: m.replace("./areas/", ""), src: path });
  }
}
targets.sort((x, y) => x.name.localeCompare(y.name));
const loaded = new Set<string>(actionNames());
const lines: string[] = [];
const put = (o: J) => lines.push(JSON.stringify({ ...o, at: new Date().toISOString() }));
// 뽑은 수와 실린 수가 다르면 그 차이를 적는다
for (const n of loaded) if (!targets.some((t) => t.name === n)) put({ kind: "target_gap", action: n, why: "handler 에 실렸는데 가져오기 목록 읽기로 못 찾음" });
if (ONLY === "--list") { // 대상만(부르지 않음): 동작 · 누가 · 정의 파일 · 입력 칸
  await Deno.writeTextFile(OUT, JSON.stringify({ loaded: loaded.size, targets: targets.map(({ name, who, mod, src, fields }) => ({ name, who, mod, src, fields })) }, null, 1));
  await sql.end(); await jwks.shutdown(); Deno.exit(0);
}

// ── 계정: 원장 · 영역 없는 승인 계정(권한 없음) · 승인 안 된 계정
const owner0 = await login("owner@test.kr");
await login("sc-none@test.kr");
await call({ action: "userSave", token: owner0, email: "sc-none@test.kr", name: "가상권한없음", status: "approved", memberships: [] });
await login("sc-wait@test.kr"); // 승인 안 됨(로그인만)
const CASES = ["valid", "empty", "boundary", "badtype", "noperm", "othercenter", "twice"] as const;
const BIG = "가".repeat(100_001);
const BAD = { "$bad": [1] };
for (const t of targets) {
  if (ONLY && t.name !== ONLY) continue;
  const own = await login("owner@test.kr"); // 동작마다 새 열쇠(앞 동작이 로그아웃해도 영향 없게)
  const none = await login("sc-none@test.kr"), wait = await login("sc-wait@test.kr");
  const base = { action: t.name, ws: "weiz" };
  let valid: { status: number; text: string; ms: number } | null = null;
  for (const c of CASES) {
    if (ONLY_CASE && c !== ONLY_CASE && !(ONLY_CASE === "twice" && c === "valid")) continue;
    let body: J | null = null, note = "";
    if (c === "valid") body = { ...base, token: own };
    else if (c === "empty") body = { action: t.name, token: own };
    else if (c === "boundary") { if (t.fields.length) body = { ...base, token: own, ...Object.fromEntries(t.fields.map((f) => [f, BIG])) }; else note = "읽는 입력 칸 없음"; }
    else if (c === "badtype") { if (t.fields.length) body = { ...base, token: own, ...Object.fromEntries(t.fields.map((f) => [f, BAD])) }; else note = "읽는 입력 칸 없음"; }
    else if (c === "noperm") {
      if (t.who === "public") note = "누구나 부르는 동작";
      else body = { ...base, token: t.who === "user" ? wait : none };
    } else if (c === "othercenter") note = "다른 센터 자료를 만드는 가상 자료가 아직 없음";
    else if (c === "twice") { if (valid && valid.status === 200) body = { ...base, token: own }; else note = "바른 입력이 200 이 아님"; }
    const r = body ? await call(body) : null;
    if (c === "valid") valid = r;
    put({ kind: "server", action: t.name, who: t.who, mod: t.mod, src: t.src, fields: t.fields, case: c, sent: body ? Object.keys(body).filter((k) => k !== "token") : null,
      status: r?.status ?? null, ms: r?.ms ?? null, resp: r ? r.text.slice(0, 300) : null, note });
  }
}
await Deno.writeTextFile(OUT, lines.join("\n") + "\n");
console.log(`서버 줄 ${lines.length} → ${OUT}`);
await sql.end();
await jwks.shutdown();
Deno.exit(0);
