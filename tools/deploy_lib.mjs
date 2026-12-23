// [새 통합 W-HUB] 실서버 배포 도구(tools/deploy.mjs)의 속: 플래그 읽기 · 묶기 · migration 대조 · 7단계 순서.
// 바깥(supabase CLI·git·네트워크·파일 위치)은 모두 deps 로 받는다 → tools/deploy_test.mjs 가 가짜 CLI 로 실서버 없이 끝까지 시험한다.
// 설계: 하네스 보강 6번(기본 미리 보기 · --apply 이중 확인 · 직전 해시 잠금 · 역방향 드리프트 차단 · 배포 뒤 64자 해시 대조 · 비밀값 가리기).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve } from "node:path";

export const PROJECT_REF = "bwohwhsrwasaykydjhkh";
export const FN_NAME = "api";
export const API_URL = `https://${PROJECT_REF}.supabase.co/functions/v1/${FN_NAME}`;
export const EXIT = { OK: 0, FAIL: 1, USAGE: 2 };
const API_DIR = "supabase/functions/api";
const MIG_DIR = "supabase/migrations";
const REC = "docs/진행/기록.json";

/** 사용법이 틀림 → 종료 코드 2. 실서버·파일에 아무것도 하지 않은 상태 */
export class UsageError extends Error {}
/** 단계 실패로 멈춤 → 종료 코드 1(기본) */
export class StopError extends Error {
  constructor(msg, code = EXIT.FAIL) { super(msg); this.code = code; }
}

export const USAGE = `쓰는 법 (기본은 미리 보기 — 실서버에 쓰지 않음):
  node tools/deploy.mjs                       미리 보기(--dry-run): migration 대조 + 실서버 함수 해시 대조
  node tools/deploy.mjs --apply --confirm-prod=${PROJECT_REF} --approval="<승인 근거>"
                                              실제 반영: DB(추가) → 서버 함수 → 배포 뒤 해시 · 응답 확인
  --only=db|fn|check     DB 만 / 서버 함수만 / 읽기 확인만(check 는 --apply 와 함께 못 씀)
  --update-record        성공하면 docs/진행/기록.json · 진행상황판 갱신(--apply 와 함께)
  --live-check           응답 확인 뒤 tools/live-check/admission.ts --no-ai (WHUB_LIVE_SESSION 있을 때)
  --rollback=<파일>      배포 전 자동 백업(verify-archive/deploy-backup/.../index.ts)으로 되돌리기
  --allow-dirty          커밋 안 한 변경이 있어도 진행
  --force-hash-mismatch  실서버 함수가 기록.json 과 달라도 진행(대시보드 등에서 바뀐 것을 덮어씀)
  --supabase-bin=<경로>  supabase CLI 위치(없으면 SUPABASE_BIN → node_modules → PATH 순. 자동 내려받기 안 함)`;

const BOOL = { "--apply": "apply", "--dry-run": "dryRun", "--update-record": "updateRecord", "--live-check": "liveCheck", "--allow-dirty": "allowDirty", "--force-hash-mismatch": "forceHashMismatch", "--help": "help", "-h": "help" };
const VAL = { "--confirm-prod": "confirmProd", "--approval": "approval", "--only": "only", "--rollback": "rollback", "--supabase-bin": "supabaseBin" };

/** 명령 줄 → 설정. 틀리면 UsageError(종료 코드 2) */
export function parseArgs(argv) {
  const o = { apply: false, dryRun: false, updateRecord: false, liveCheck: false, allowDirty: false, forceHashMismatch: false, help: false, confirmProd: null, approval: null, only: null, rollback: null, supabaseBin: null };
  for (const a of argv) {
    if (BOOL[a]) { o[BOOL[a]] = true; continue; }
    const i = a.indexOf("=");
    const k = i > 0 ? a.slice(0, i) : a;
    if (!VAL[k]) throw new UsageError(`모르는 플래그: ${k}`);
    if (i < 0) throw new UsageError(`${k} 는 ${k}=<값> 꼴로 씁니다`);
    o[VAL[k]] = a.slice(i + 1);
  }
  if (o.help) return o;
  if (o.apply && o.dryRun) throw new UsageError("--apply 와 --dry-run 을 함께 쓸 수 없습니다");
  if (o.only !== null && !["db", "fn", "check"].includes(o.only)) throw new UsageError(`--only 는 db · fn · check 중 하나입니다(받은 값: ${o.only})`);
  if (o.apply) {
    if (o.confirmProd === null) throw new UsageError(`--apply 에는 --confirm-prod=${PROJECT_REF} 가 함께 있어야 합니다`);
    if (o.confirmProd !== PROJECT_REF) throw new UsageError(`--confirm-prod 값이 대상 프로젝트와 다릅니다(대상 ${PROJECT_REF})`);
    if (!o.approval || !o.approval.trim()) throw new UsageError("--apply 에는 --approval=<승인 근거>(빈 글 아님)가 함께 있어야 합니다");
  }
  if (o.only === "check" && o.apply) throw new UsageError("--only=check 는 읽기 확인만 합니다(--apply 와 함께 못 씀)");
  if (o.rollback !== null) {
    if (!o.rollback.trim()) throw new UsageError("--rollback=<백업 index.ts 경로> 가 비었습니다");
    if (o.only !== null) throw new UsageError("--rollback 과 --only 를 함께 쓸 수 없습니다");
    if (o.updateRecord) throw new UsageError("--rollback 은 기록.json 을 고치지 않습니다(되돌린 뒤 총괄이 확인해 적습니다)");
  }
  if (o.updateRecord && !o.apply) throw new UsageError("--update-record 는 --apply 와 함께만 씁니다");
  // live-check 는 실서버 DB 에 가상 학생을 쓰는 도구 → 실제 반영(--apply)의 함수·전체 배포에서만
  if (o.liveCheck && (!o.apply || o.only === "db" || o.only === "check")) throw new UsageError("--live-check 는 실서버에 가상 학생을 씁니다. --apply 와 함께, --only=db·check 가 아닐 때만 씁니다");
  o.mode = o.apply ? "apply" : "dry-run";
  return o;
}

// ── 해시·비밀값 ────────────────────────────────────────────────────────────
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** 로그·보고에서 비밀값을 가린다: 알려진 비밀 값 그대로, 토큰 꼴, 주소 안 계정·비밀번호, 키=값 꼴 */
export function scrub(text, secrets = []) {
  let s = String(text);
  for (const v of secrets) if (v && v.length >= 6) s = s.split(v).join("***");
  return s
    .replace(/sbp_[A-Za-z0-9]{8,}/g, "sbp_***")
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "sb_secret_***")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "***jwt***")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@'"]+@/gi, "$1***@")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1***")
    .replace(/((?:password|passwd|pwd|token|secret|api[_-]?key|access[_-]?token|session)["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi, "$1***");
}

// ── migration ──────────────────────────────────────────────────────────────
/** supabase/migrations 파일 이름들 → 번호 목록(정렬). 번호가 겹치면 멈춤 */
export function parseMigrationFiles(names) {
  const seen = new Map();
  for (const n of names) {
    const m = /^(\d{4,14})_.+\.sql$/.exec(n);
    if (!m) continue;
    if (seen.has(m[1])) throw new StopError(`migration 번호 ${m[1]} 이 두 파일에 있습니다: ${seen.get(m[1])}, ${n}`);
    seen.set(m[1], n);
  }
  return [...seen.keys()].sort();
}

/** JSON 글 안에서 { local, remote } 줄이 든 migrations 배열을 찾는다(맨 위 · data/result 아래 어디든) */
function findMigrationRows(v, depth = 0) {
  if (!v || typeof v !== "object" || depth > 4) return null;
  if (Array.isArray(v.migrations) && v.migrations.every((m) => m && typeof m === "object" && ("local" in m || "remote" in m))) return v.migrations;
  for (const x of Object.values(v)) { const r = findMigrationRows(x, depth + 1); if (r) return r; }
  return null;
}
/**
 * `supabase migration list --linked` 출력 → { local, remote } 번호 목록. 세 가지 꼴을 읽는다.
 *   ① 표(CLI 2.x): 세로선은 ASCII | 와 유니코드 │ 둘 다. 칸 = 번호만.
 *   ② 표(CLI 3.x, apps/cli list.format.ts migrationListTableCells): 칸을 백틱으로 싼다(`0001`, 빈 칸은 ` `).
 *   ③ JSON(CLI 3.x 가 에이전트 환경변수(CLAUDECODE 등)를 보거나 --output-format json 일 때): {"migrations":[{"local","remote","time"}],"message":…} 한 줄.
 *      stream-json(줄마다 JSON)도 마지막 결과 줄에서 읽는다. 빈 쪽은 "".
 * 경고 줄(--linked 가 v4 에서 없어진다는 글 등)은 세로선 · JSON 이 아니라 건너뛴다.
 */
export function parseMigrationList(out) {
  const local = [], remote = [];
  const num = (c) => { const t = String(c ?? "").trim().replace(/^`\s*([^`]*?)\s*`$/, "$1"); return /^\d+$/.test(t) ? t : null; };
  const add = (l, r) => { const a = num(l), b = num(r); if (a) local.push(a); if (b) remote.push(b); };
  for (const line of String(out).split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith("{")) {
      let j = null; try { j = JSON.parse(t); } catch { /* JSON 이 아니면 표 줄로 */ }
      const rows = j && findMigrationRows(j);
      if (rows) { for (const m of rows) add(m.local, m.remote); continue; }
    }
    if (!/[|│]/.test(line)) continue;
    const [l = "", r = ""] = line.split(/[|│]/);
    add(l, r);
  }
  return { local: [...new Set(local)].sort(), remote: [...new Set(remote)].sort() };
}

/** `supabase --version` 출력(글 · JSON 어느 꼴이든)의 큰 판 번호. 못 읽으면 null */
export function cliMajor(out) {
  const m = /(\d+)\.\d+\.\d+/.exec(String(out));
  return m ? Number(m[1]) : null;
}

/** 로컬 vs 실서버: 미적용(pending)과 역방향 드리프트(실서버에만 있음) */
export function diffMigrations(local, remote) {
  const L = new Set(local), R = new Set(remote);
  return { pending: local.filter((v) => !R.has(v)), drift: remote.filter((v) => !L.has(v)), remoteLast: remote.length ? [...remote].sort().at(-1) : null };
}

// ── 묶기(esbuild) ──────────────────────────────────────────────────────────
/** AGENTS.md 의 esbuild 명령 줄 → 인자 배열(셸처럼 작은따옴표를 벗김) */
export function agentsEsbuildArgs(agentsText) {
  const line = String(agentsText).split(/\r?\n/).find((l) => /npx esbuild index\.ts/.test(l));
  if (!line) throw new StopError("AGENTS.md 에서 esbuild 명령 줄을 찾지 못했습니다");
  const cmd = /npx esbuild (index\.ts[^`]*)/.exec(line)[1].trim();
  return cmd.split(/\s+/).map((a) => a.replace(/'/g, ""));
}

/** deno.json imports 와 AGENTS.md --alias 가 같은지. 다르면 틀린 곳 목록 */
export function aliasMismatches(imports, agentsArgs) {
  const fromAgents = Object.fromEntries(agentsArgs.filter((a) => a.startsWith("--alias:")).map((a) => a.slice(8).split("=")));
  const errs = [];
  for (const k of new Set([...Object.keys(imports), ...Object.keys(fromAgents)])) {
    if (imports[k] !== fromAgents[k]) errs.push(`${k}: deno.json=${imports[k] ?? "(없음)"} · AGENTS.md=${fromAgents[k] ?? "(없음)"}`);
    else if (!/^npm:/.test(imports[k])) errs.push(`${k}: npm: 이 아닌 주소(${imports[k]})는 --external:npm:* 로 빠지지 않습니다`);
  }
  return errs;
}

/** AGENTS.md 규격 그대로 esbuild JS API 로 하나로 묶는다 → { code: Buffer, sha256 }
 *  셸을 거치지 않아 cmd.exe 의 --external:'npm:*' 작은따옴표 문제가 없다. Windows 작업 폴더(CRLF)에서도 결과가 LF 원본과 같은지는 deploy_test.mjs 가 확인한다. */
export async function bundleApi(apiDir, alias) {
  const esbuild = await import("esbuild");
  const r = await esbuild.build({
    entryPoints: ["index.ts"], absWorkingDir: resolve(apiDir), bundle: true, format: "esm", platform: "neutral",
    external: ["npm:*"], alias, minifyWhitespace: true, minifySyntax: true, charset: "utf8", write: false, logLevel: "silent",
  });
  const code = Buffer.from(r.outputFiles[0].contents);
  return { code, sha256: sha256(code) };
}

// ── 바깥 프로그램 ──────────────────────────────────────────────────────────
/** 셸 없이 실행. Windows .cmd/.bat 은 cmd.exe 로 감싸되 위험 글자가 있으면 거부 */
export function spawnSafe(bin, args, { cwd, env } = {}) {
  let cmd = bin, a = args, verbatim = false;
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(bin)) {
    for (const x of [bin, ...args]) if (/["%^&|<>!\r\n]/.test(x)) throw new StopError(`cmd.exe 로 넘길 수 없는 글자가 있습니다: ${x}`);
    cmd = process.env.ComSpec || "cmd.exe";
    a = ["/d", "/s", "/c", `"${[bin, ...args].map((x) => `"${x}"`).join(" ")}"`];
    verbatim = true;
  }
  const r = spawnSync(cmd, a, { cwd, env, shell: false, encoding: "utf8", windowsHide: true, windowsVerbatimArguments: verbatim, maxBuffer: 256 << 20 });
  return { status: r.error ? -1 : r.status, stdout: r.stdout ?? "", stderr: (r.stderr ?? "") + (r.error ? String(r.error.message) : "") };
}

/** 실행 파일 찾기: 후보들 → PATH(Windows 는 .exe 먼저). 자동 내려받기는 하지 않는다 */
export function findBin(name, { explicit, envVal, root, extra = [], env = process.env, platform = process.platform }) {
  const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
  if (explicit) { if (isFile(explicit)) return resolve(explicit); throw new StopError(`--${name}-bin 경로에 파일이 없습니다: ${explicit}`); }
  if (envVal) { if (isFile(envVal)) return resolve(envVal); throw new StopError(`환경 변수의 ${name} 경로에 파일이 없습니다: ${envVal}`); }
  const exts = platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  const cands = [...extra, join(root, "node_modules/.bin", name)].flatMap((p) => exts.map((e) => p + e));
  for (const d of String(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) for (const e of exts) cands.push(join(d, name + e));
  return cands.find(isFile) ?? null;
}

// ── 시각·폴더 ──────────────────────────────────────────────────────────────
const p2 = (n) => String(n).padStart(2, "0");
export const stamp = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
export const day = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const listFiles = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? listFiles(join(d, e.name)).map((x) => `${e.name}/${x}`) : [e.name]);

/** 기록.json 쓰기: 원래 줄바꿈(LF/CRLF) 유지, BOM 없음 */
export function writeRecord(path, rec) {
  const eol = readFileSync(path, "utf8").includes("\r\n") ? "\r\n" : "\n";
  writeFileSync(path, (JSON.stringify(rec, null, 2) + "\n").replace(/\n/g, eol), { encoding: "utf8" });
}

export const rollbackCmd = (file) => `node tools/deploy.mjs --rollback=${file} --apply --confirm-prod=${PROJECT_REF} --approval="<승인 근거>-롤백"`;

// ── 7단계 순서 ─────────────────────────────────────────────────────────────
// deps: { root, tmpBase, env, now(), log(line), git(args)→글, supabase(args, {cwd})→{status,stdout,stderr},
//         findSupabase(opts)→경로|null, bundle(apiDir, alias)→{code,sha256}, fetch, liveCheck()→{status,stdout,stderr}|null, statusBoard()→{status} }
// 돌려줌: { code(종료 코드), report(증거 JSON 과 같은 것) }
export async function runPipeline(opts, deps) {
  const secrets = ["SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "WHUB_LIVE_SESSION", "SUPABASE_SERVICE_ROLE_KEY"].map((k) => deps.env?.[k]).filter(Boolean);
  const lines = [];
  const log = (s) => { const t = scrub(s, secrets); lines.push(t); deps.log(t); };
  const R = (p) => join(deps.root, p);
  const t0 = deps.now();
  const only = opts.only, rb = opts.rollback !== null;
  const doDb = !rb && (only === null || only === "db");
  const doFn = rb || only === null || only === "fn";
  const doCheck = only === "check";
  const report = { tool: "tools/deploy.mjs", started: t0.toISOString(), mode: opts.mode, only, rollback: opts.rollback, approval: opts.approval ? scrub(opts.approval, secrets) : null, project_ref: PROJECT_REF, steps: [], result: null };
  const step = (no, name, result, note = "") => { report.steps.push({ no, name, result, note: scrub(note, secrets) }); log(`[${no}] ${name}: ${result}${note ? " — " + note : ""}`); };
  // 배포가 확인까지 끝난 뒤(7단계 기록 갱신)의 실패에는 되돌리기를 안내하지 않는다
  let tmp = null, backup = null, code = EXIT.OK, verified = false;
  /** migration 목록 읽기. 로컬 파일이 있는데 표에서 번호를 하나도 못 읽으면 출력 모양이 바뀐 것 → 멈춤(fail-closed) */
  const listMigrations = (local, what) => {
    const listed = parseMigrationList(sb(["migration", "list", "--linked"], deps.root, what));
    if (local.length > 0 && listed.local.length === 0 && listed.remote.length === 0) throw new StopError("supabase migration list 출력을 해석하지 못했습니다");
    return listed;
  };
  const sb = (args, cwd, what) => {
    log(`  $ supabase ${args.join(" ")}`);
    const r = deps.supabase(args, { cwd });
    if (r.status !== 0) throw new StopError(`${what} 실패(종료 ${r.status}): ${scrub((r.stderr || r.stdout).trim().split(/\r?\n/).slice(-5).join(" / "), secrets)}`);
    return r.stdout;
  };
  const download = (name) => {
    const wd = join(tmp, name);
    mkdirSync(join(wd, "supabase/functions"), { recursive: true });
    sb(["functions", "download", FN_NAME, "--project-ref", PROJECT_REF, "--use-api", "--workdir", wd], wd, "실서버 함수 내려받기");
    const f = join(wd, API_DIR, "index.ts");
    if (!existsSync(f)) throw new StopError(`내려받은 곳에 ${API_DIR}/index.ts 가 없습니다(받은 파일: ${existsSync(wd) ? listFiles(wd).join(", ") : "없음"})`);
    const buf = readFileSync(f);
    return { buf, sha: sha256(buf), files: listFiles(join(wd, API_DIR)) };
  };
  try {
    // 0. 사전 점검(실서버 접근 0)
    const head = deps.git(["rev-parse", "HEAD"]).trim();
    const branch = deps.git(["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    const dirty = deps.git(["status", "--porcelain"]).trim();
    Object.assign(report, { commit: head, branch, dirty: Boolean(dirty) });
    if (dirty && !opts.allowDirty && !rb && !doCheck) throw new StopError(`커밋 안 한 변경이 있습니다(배포 코드와 커밋이 어긋남). 커밋하거나 --allow-dirty:\n${dirty}`);
    const bin = deps.findSupabase(opts);
    if (!bin) throw new StopError("supabase CLI 를 찾지 못했습니다. --supabase-bin=<경로> 또는 SUPABASE_BIN 으로 알려 주세요(npx 자동 내려받기는 하지 않습니다)");
    report.supabase_version = sb(["--version"], deps.root, "supabase --version").trim();
    // CLI 3.x 는 --linked · --project-ref 를 받되 'v4 에서 없어짐' 경고를 낸다. 4 이상은 그 플래그가 없으므로 아무것도 하기 전에 멈춘다
    const major = cliMajor(report.supabase_version);
    if (major !== null && major >= 4) throw new StopError(`supabase CLI ${report.supabase_version} — 이 도구는 3.x 까지 시험했습니다(4 에서 --linked · --project-ref 가 없어짐). 3.x 로 돌리거나 도구를 먼저 고치세요`);
    const rec = JSON.parse(readFileSync(R(REC), "utf8"));
    const recSha16 = rec?.deploys?.server?.bundle_sha256_16 ?? null;
    const imports = JSON.parse(readFileSync(R(`${API_DIR}/deno.json`), "utf8")).imports ?? {};
    const am = aliasMismatches(imports, agentsEsbuildArgs(readFileSync(R("AGENTS.md"), "utf8")));
    if (am.length) throw new StopError(`deno.json imports 와 AGENTS.md esbuild --alias 가 다릅니다: ${am.join("; ")}`);
    if (doDb) {
      const refFile = R("supabase/.temp/project-ref");
      const linked = existsSync(refFile) ? readFileSync(refFile, "utf8").trim() : null;
      if (linked !== PROJECT_REF) throw new StopError(`이 폴더의 supabase 연결(${linked ?? "없음"})이 대상 ${PROJECT_REF} 가 아닙니다. supabase link --project-ref ${PROJECT_REF} 뒤 다시`);
    }
    tmp = mkdtempSync(join(deps.tmpBase, "whub-deploy-"));
    report.tmp = tmp;
    let next;
    if (rb) {
      const f = resolve(deps.root, opts.rollback);
      if (basename(f) !== "index.ts" || !existsSync(f)) throw new StopError(`되돌릴 파일이 없거나 index.ts 가 아닙니다: ${opts.rollback}`);
      const code0 = readFileSync(f);
      next = { code: code0, sha256: sha256(code0), from: opts.rollback };
    } else {
      next = await deps.bundle(R(API_DIR), imports);
      next.from = `${API_DIR} 묶음(커밋 ${head.slice(0, 7)})`;
    }
    report.next_sha256 = next.sha256;
    step(0, "사전 점검", "통과", `브랜치 ${branch} · HEAD ${head} · CLI ${report.supabase_version} · 새 함수 ${next.sha256.slice(0, 16)}(${next.from})`);

    // 1. migration 대조(읽기)
    let mig = null;
    if (doDb) {
      const local = parseMigrationFiles(readdirSync(R(MIG_DIR)));
      const listed = listMigrations(local, "migration 목록 읽기");
      mig = diffMigrations(local, listed.remote);
      report.migrations = { local_last: local.at(-1) ?? null, remote_last: mig.remoteLast, pending: mig.pending, drift: mig.drift, record_last: rec?.deploys?.db?.last_migration ?? null };
      if (mig.drift.length) throw new StopError(`실서버에만 있는 migration: ${mig.drift.join(", ")} — 저장소에 없는 DB 변경입니다(역방향 드리프트). 멈춥니다`);
      const recNote = report.migrations.record_last === mig.remoteLast ? "기록.json 과 같음" : `기록.json 은 ${report.migrations.record_last} — 다름(기록을 확인하세요)`;
      step(1, "migration 대조", "통과", `실서버 마지막 ${mig.remoteLast ?? "없음"} · 미적용 ${mig.pending.length ? mig.pending.join(", ") : "없음"} · ${recNote}`);
    }

    // 2. 실서버 함수 내려받기 · 백업 · 3자 대조(읽기)
    let live = null;
    if (doFn || doCheck) {
      live = download("before");
      backup = `verify-archive/deploy-backup/${stamp(t0)}_${live.sha.slice(0, 16)}/index.ts`;
      mkdirSync(dirname(R(backup)), { recursive: true });
      writeFileSync(R(backup), live.buf);
      report.backup = backup;
      report.hash = { record_16: recSha16, live_64: live.sha, next_64: next.sha256 };
      log(`  기록.json ${recSha16 ?? "없음"} | 실서버 지금 ${live.sha.slice(0, 16)} | 새 함수 ${next.sha256.slice(0, 16)}  (백업 ${backup})`);
      const locked = !rb && live.sha.slice(0, 16) !== recSha16;
      if (locked && doCheck) { code = EXIT.FAIL; step(2, "실서버 함수 대조", "다름", "실서버 함수가 기록.json 과 다릅니다(기록 밖에서 바뀜)"); }
      else if (locked && !opts.forceHashMismatch) throw new StopError(`실서버 함수(${live.sha.slice(0, 16)})가 기록.json(${recSha16})과 다릅니다 — 대시보드 등 기록 밖에서 바뀐 것으로 봅니다. 확인 뒤 --force-hash-mismatch 로만 덮어씁니다`);
      else step(2, "실서버 함수 대조", "통과", `${locked ? "기록과 다르지만 --force-hash-mismatch 로 진행 · " : ""}${live.sha === next.sha256 ? "새 함수와 같음(배포할 것 없음)" : "새 함수와 다름(배포 대상)"}`);
    }
    if (opts.mode === "dry-run" && !doCheck) {
      step("-", "미리 보기 끝", "실서버 쓰기 0", "반영하려면 --apply --confirm-prod=… --approval=… ");
    } else {
      // 3. DB migration 반영
      if (doDb && mig.pending.length) {
        log(sb(["db", "push", "--linked", "--dry-run"], deps.root, "db push 미리 보기"));
        sb(["db", "push", "--linked", "--yes"], deps.root, "db push");
        const local2 = parseMigrationFiles(readdirSync(R(MIG_DIR)));
        const again = diffMigrations(local2, listMigrations(local2, "migration 목록 다시 읽기").remote);
        if (again.pending.length || again.drift.length) throw new StopError(`db push 뒤에도 미반영 ${again.pending.join(", ") || "-"} · 실서버에만 ${again.drift.join(", ") || "-"} — 서버 함수 배포로 넘어가지 않습니다`);
        report.migrations.applied_last = again.remoteLast;
        step(3, "DB migration 반영", "통과", `${mig.pending.join(", ")} 반영 · 실서버 마지막 ${again.remoteLast}`);
      } else if (doDb) { report.migrations.applied_last = mig.remoteLast; step(3, "DB migration 반영", "건너뜀", "미적용 없음"); }

      // 4. 서버 함수 배포(단일 묶음 스테이징)
      let deployed = false;
      if (doFn && live.sha !== next.sha256) {
        const stage = join(tmp, "stage");
        mkdirSync(join(stage, API_DIR), { recursive: true });
        writeFileSync(join(stage, API_DIR, "index.ts"), next.code);
        // --yes: CLI 3.x 는 터미널이 아니거나 에이전트가 돌리면 묻지 못해 'Re-run with --yes' 로 멈춘다(shared/functions/deploy.ts requireHostedMutationConsent).
        //   실서버에 쓰는 승인은 이 도구의 --apply · --confirm-prod · --approval 이 이미 받았다. 2.x 도 같은 전역 --yes 를 받는다
        try { sb(["functions", "deploy", FN_NAME, "--no-verify-jwt", "--use-api", "--project-ref", PROJECT_REF, "--workdir", stage, "--yes"], stage, "서버 함수 배포"); }
        catch (e) { throw new StopError(`${e.message} — 기존 서버 함수는 그대로입니다. 확인 뒤 --only=fn 으로 다시(백업 ${backup})`); }
        deployed = true;
        report.deployed = true;
        step(4, "서버 함수 배포", "통과", `${next.sha256.slice(0, 16)} 올림`);
      } else if (doFn) step(4, "서버 함수 배포", "건너뜀", "실서버와 같음");

      // 5. 배포 뒤 다시 내려받아 64자 대조
      if (deployed) {
        const after = download("after");
        report.hash.after_64 = after.sha;
        if (after.sha !== next.sha256) throw new StopError(`배포 뒤 실서버 ${after.sha} ≠ 올린 함수 ${next.sha256}`);
        step(5, "배포 뒤 해시 대조", "통과", `64자 같음 ${after.sha}`);
      }

      // 6. 응답 확인(무상태 config) · 선택 live-check
      if (doFn || doCheck) {
        const s = Date.now();
        let ok = false, note;
        try {
          const res = await deps.fetch(API_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "config" }) });
          const txt = await res.text();
          let json = true; try { JSON.parse(txt); } catch { json = false; }
          ok = res.status === 200 && json;
          note = `HTTP ${res.status} · JSON ${json ? "정상" : "아님"} · ${Date.now() - s}ms`;
        } catch (e) { note = `요청 실패: ${e.message}`; }
        report.health = { ok, note };
        if (!ok) { if (doCheck) { code = EXIT.FAIL; step(6, "응답 확인", "실패", note); } else throw new StopError(`응답 확인 실패(${note})`); }
        else step(6, "응답 확인", "통과", note);
        if (opts.liveCheck) {
          const lc = deps.liveCheck();
          // 점검 도구 출력도 비밀값을 가려 로그·증거(report.log)에 남긴다
          for (const [k, v] of [["stdout", lc?.stdout], ["stderr", lc?.stderr]]) if (v && v.trim()) log(`  live-check ${k}:\n${v.trimEnd()}`);
          if (!lc) step(6, "live-check", "건너뜀", "WHUB_LIVE_SESSION 없음 또는 deno 없음");
          else if (lc.status !== 0) { throw new StopError(`live-check 실패(종료 ${lc.status}). 가상 학생 지우기: deno run -A tools/live-check/admission.ts --cleanup --run=<점검 번호>`); }
          else step(6, "live-check", "통과", "가상 학생 지우기: deno run -A tools/live-check/admission.ts --cleanup --run=<점검 번호>");
        }
      }

      verified = true;
      // 7. 기록 갱신(성공 · --update-record 만)
      if (opts.updateRecord && code === EXIT.OK) {
        const today = day(t0);
        rec.as_of = today;
        if (doDb) rec.deploys.db = { last_migration: report.migrations.applied_last, date: today, how: `${today} tools/deploy.mjs --apply: supabase migration list --linked 재조회로 저장소 migration 이 실서버에 모두 있음(마지막 ${report.migrations.applied_last})` };
        if (doFn) rec.deploys.server = { commit: head, bundle_sha256_16: next.sha256.slice(0, 16), date: today, how: `${today} tools/deploy.mjs --apply: 배포 뒤 supabase functions download api 로 받은 index.ts 의 sha256(64자) = 이 커밋 ${API_DIR} 을 AGENTS.md esbuild 규격으로 묶은 결과` };
        writeRecord(R(REC), rec);
        const sbd = deps.statusBoard();
        if (sbd.status === 0) step(7, "기록 갱신", "통과", `${REC} · docs/진행/진행상황판.md`);
        else {
          code = EXIT.FAIL;
          const why = String(sbd.stderr || sbd.stdout || "").trim().split(/\r?\n/).slice(-5).join(" / ");
          report.error = scrub(`진행상황판 만들기 실패(종료 ${sbd.status}): ${why}`, secrets);
          step(7, "기록 갱신", "진행상황판 실패", `${REC} 는 고침 · 진행상황판 실패(종료 ${sbd.status}): ${why || "출력 없음"} — 배포는 확인까지 끝났으니 되돌리지 말고 node tools/status-board.mjs 를 다시 돌리세요`);
        }
      }
      if (doFn && code === EXIT.OK && !rb) log("화면(GitHub Pages)은 main 에 PR 을 합치면 Actions(test → build-pages → deploy)가 올립니다.");
    }
  } catch (e) {
    if (!(e instanceof StopError)) { e = new StopError(`예상 못 한 오류: ${e.stack ?? e}`); }
    code = e.code;
    log(`✗ 멈춤: ${e.message}`);
    report.error = scrub(e.message, secrets);
    if (backup && report.deployed && !verified) { report.rollback_command = rollbackCmd(backup); log(`되돌리기: ${report.rollback_command}`); }
  } finally {
    if (tmp) {
      rmSync(tmp, { recursive: true, force: true });
      report.tmp_removed = !existsSync(tmp);
      if (!report.tmp_removed) { code = EXIT.FAIL; log(`✗ 임시 폴더가 남았습니다: ${tmp}`); }
    }
    report.result = code === EXIT.OK ? "성공" : "실패";
    report.finished = deps.now().toISOString();
    report.log = lines;
    const logFile = `verify-archive/deploy-logs/${stamp(t0)}_${(report.commit ?? "nogit").slice(0, 7)}.json`;
    try {
      mkdirSync(dirname(R(logFile)), { recursive: true });
      writeFileSync(R(logFile), JSON.stringify(report, null, 2) + "\n", "utf8");
      report.log_file = logFile;
      deps.log(`증거: ${logFile}${report.tmp_removed === undefined ? "" : ` · 임시 폴더 지움 ${report.tmp_removed ? "확인" : "실패"}`}`);
    } catch (e) { deps.log(`증거 파일을 쓰지 못함: ${e.message}`); }
  }
  return { code, report };
}
