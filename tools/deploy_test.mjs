// [새 통합 W-HUB] tools/deploy.mjs 단위 시험 — 실서버·외부 네트워크 접근 0건. 가짜 supabase CLI · 가짜 fetch · 임시 폴더만 쓴다.
//   node tools/deploy_test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { whubTmp } from "./tmp.mjs";
import {
  EXIT, PROJECT_REF, StopError, UsageError, agentsEsbuildArgs, aliasMismatches, bundleApi, cliMajor, diffMigrations, findBin,
  parseArgs, parseMigrationFiles, parseMigrationList, runPipeline, scrub, sha256, spawnSafe,
} from "./deploy_lib.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRATCH = whubTmp("deploy-test"); // 임시 자리 공용 규칙(tools/tmp.mjs)
after(() => { rmSync(SCRATCH, { recursive: true, force: true }); assert.equal(existsSync(SCRATCH), false, "시험 임시 폴더가 남음"); });
const REAL_IMPORTS = JSON.parse(readFileSync(join(ROOT, "supabase/functions/api/deno.json"), "utf8")).imports;
const AGENTS = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
const APPLY = ["--apply", `--confirm-prod=${PROJECT_REF}`, "--approval=시험-승인"];

// ── 1. 플래그 ──────────────────────────────────────────────────────────────
test("플래그: 기본은 미리 보기", () => {
  const o = parseArgs([]);
  assert.equal(o.mode, "dry-run");
  assert.equal(o.apply, false);
  assert.equal(parseArgs(["--dry-run", "--only=fn"]).mode, "dry-run");
});

test("플래그: --apply 는 ref 일치 + 승인 근거가 둘 다 있어야", () => {
  assert.throws(() => parseArgs(["--apply"]), UsageError);
  assert.throws(() => parseArgs(["--apply", "--approval=x"]), UsageError);
  assert.throws(() => parseArgs(["--apply", "--confirm-prod=abcdefghijklmnopqrst", "--approval=x"]), /다릅니다/);
  assert.throws(() => parseArgs(["--apply", `--confirm-prod=${PROJECT_REF}`]), /승인 근거/);
  assert.throws(() => parseArgs(["--apply", `--confirm-prod=${PROJECT_REF}`, "--approval=   "]), /승인 근거/);
  assert.equal(parseArgs(APPLY).mode, "apply");
});

test("플래그: 함께 못 쓰는 것·모르는 것", () => {
  assert.throws(() => parseArgs(["--apply", "--dry-run"]), UsageError);
  assert.throws(() => parseArgs(["--only=all"]), UsageError);
  assert.throws(() => parseArgs([...APPLY, "--only=check"]), UsageError);
  assert.throws(() => parseArgs(["--rollback=x/index.ts", "--only=fn"]), UsageError);
  assert.throws(() => parseArgs(["--update-record"]), UsageError);
  assert.throws(() => parseArgs(["--rollback=x/index.ts", ...APPLY, "--update-record"]), UsageError);
  assert.throws(() => parseArgs(["--yes"]), /모르는 플래그/);
  assert.throws(() => parseArgs(["--only"]), UsageError);
  const o = parseArgs([...APPLY, "--only=fn", "--update-record", "--live-check", "--allow-dirty", "--force-hash-mismatch", "--supabase-bin=C:/x/supabase.exe"]);
  assert.deepEqual([o.only, o.updateRecord, o.liveCheck, o.allowDirty, o.forceHashMismatch, o.supabaseBin], ["fn", true, true, true, true, "C:/x/supabase.exe"]);
  assert.equal(parseArgs([...APPLY, "--live-check"]).liveCheck, true, "전체 배포 + --apply 는 허용");
});

test("플래그: --live-check 는 --apply 의 함수·전체 배포에서만(가상 학생을 실서버에 씀)", () => {
  for (const c of [["--only=check", "--live-check"], ["--only=db", "--live-check"], ["--dry-run", "--live-check"], ["--live-check"], [...APPLY, "--only=db", "--live-check"]]) {
    assert.throws(() => parseArgs(c), /--live-check/, c.join(" "));
    const r = spawnSync(process.execPath, [join(ROOT, "tools/deploy.mjs"), ...c], { encoding: "utf8" });
    assert.equal(r.status, EXIT.USAGE, `${c.join(" ")} → ${r.status}`);
  }
});

test("플래그: 실제 명령도 종료 코드 2 로 거부(실서버 접근 전)", () => {
  const cases = [["--apply"], ["--apply", "--confirm-prod=wrongref000000000000", "--approval=x"], ["--apply", `--confirm-prod=${PROJECT_REF}`], ["--only=check", ...APPLY], ["--bogus"]];
  for (const c of cases) {
    const r = spawnSync(process.execPath, [join(ROOT, "tools/deploy.mjs"), ...c], { encoding: "utf8" });
    assert.equal(r.status, EXIT.USAGE, `${c.join(" ")} → ${r.status} ${r.stderr}`);
    assert.match(r.stderr, /쓰는 법/);
  }
});

// ── 2. migration ──────────────────────────────────────────────────────────
test("migration: 파일 이름 파서(실제 저장소 + 겹침)", () => {
  const real = parseMigrationFiles(readdirSync(join(ROOT, "supabase/migrations")));
  assert.equal(real[0], "0001");
  real.forEach((v, i) => assert.equal(Number(v), i + 1, "번호가 1부터 빈칸 없이 이어져야"));
  assert.deepEqual(parseMigrationFiles(["0002_b.sql", "0001_a.sql", "README.md", "x.sql"]), ["0001", "0002"]);
  assert.throws(() => parseMigrationFiles(["0001_a.sql", "0001_b.sql"]), StopError);
});

test("migration: list 표 파서 · 미적용 · 역방향 드리프트", () => {
  const out = "\n  \n   Local | Remote | Time (UTC) \n  -------|--------|------------\n   0001  | 0001   | 0001\r\n   0002  |        | 0002\n         | 0003   | 0003\n";
  const p = parseMigrationList(out);
  assert.deepEqual(p, { local: ["0001", "0002"], remote: ["0001", "0003"] });
  assert.deepEqual(diffMigrations(["0001", "0002"], p.remote), { pending: ["0002"], drift: ["0003"], remoteLast: "0003" });
  assert.deepEqual(diffMigrations(["0001"], []), { pending: ["0001"], drift: [], remoteLast: null });
});

// ── 3. 묶기(esbuild JS API) ────────────────────────────────────────────────
const copyLf = (from, to) => {
  cpSync(from, to, { recursive: true });
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.ts$/.test(e.name)) writeFileSync(p, readFileSync(p, "utf8").replace(/\r\n/g, "\n"));
  });
  walk(to);
};
/** AGENTS.md 명령 줄 그대로 esbuild CLI 실행(셸 없이) */
const esbuildCli = (cwd) => {
  const bin = join(ROOT, "node_modules/esbuild/bin/esbuild");
  const args = agentsEsbuildArgs(AGENTS);
  const js = readFileSync(bin).subarray(0, 2).toString() === "#!";
  return execFileSync(js ? process.execPath : bin, js ? [bin, ...args] : args, { cwd, maxBuffer: 64 << 20 });
};

test("묶기: deno.json imports = AGENTS.md --alias", () => {
  const args = agentsEsbuildArgs(AGENTS);
  assert.ok(args.includes("--external:npm:*"), "작은따옴표를 벗긴 external");
  assert.deepEqual(aliasMismatches(REAL_IMPORTS, args), []);
  assert.equal(aliasMismatches({ ...REAL_IMPORTS, postgres: "npm:postgres@9.9.9" }, args).length, 1);
  assert.equal(aliasMismatches({ ...REAL_IMPORTS, extra: "npm:x@1" }, args).length, 1);
});

test("묶기: 실제 서버 함수 — 결정적 · UTF-8/LF · AGENTS.md CLI 결과와 바이트 같음", async () => {
  const dir = join(ROOT, "supabase/functions/api");
  const a = await bundleApi(dir, REAL_IMPORTS), b = await bundleApi(dir, REAL_IMPORTS);
  assert.equal(a.sha256, b.sha256);
  assert.match(a.sha256, /^[0-9a-f]{64}$/);
  assert.equal(a.code.includes(Buffer.from("\r")), false, "CR 없음");
  assert.notDeepEqual([...a.code.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM 없음");
  assert.equal(Buffer.from(a.code.toString("utf8"), "utf8").equals(a.code), true, "UTF-8");
  assert.match(a.code.toString(), /from"npm:postgres@3\.4\.7"/);
  const lf = join(SCRATCH, "api-lf");
  copyLf(dir, lf);
  assert.equal(sha256(esbuildCli(lf)), a.sha256, "AGENTS.md 명령(LF 원본)과 JS API(작업 폴더 그대로) 결과가 같아야");
});

test("묶기: 기록된 실서버 판(d3dc327)을 다시 묶으면 기록.json 값과 같음(커밋이 없으면 건너뜀)", { skip: spawnSync("git", ["cat-file", "-e", "d3dc3273114bf59e80be63e1cf74f66bc37f522f"], { cwd: ROOT }).status !== 0 }, async () => {
  const out = join(SCRATCH, "old");
  mkdirSync(out);
  const tar = execFileSync("git", ["-c", "core.autocrlf=false", "archive", "d3dc3273114bf59e80be63e1cf74f66bc37f522f", "supabase/functions/api"], { cwd: ROOT, maxBuffer: 64 << 20 });
  execFileSync("tar", ["-x", "-C", "."], { cwd: out, input: tar });
  const r = await bundleApi(join(out, "supabase/functions/api"), REAL_IMPORTS);
  assert.equal(r.sha256.slice(0, 16), "7fa0edfd60ecdc85");
});

// ── 4. 가짜 CLI 로 7단계 ─────────────────────────────────────────────────────
const HEAD = "0123456789abcdef0123456789abcdef01234567";
function fakeRoot({ live = "export default 1;\n", recordLive = true, remote = ["0001"], linked = PROJECT_REF } = {}) {
  const root = mkdtempSync(join(SCRATCH, "root-"));
  const w = (p, s) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), s); };
  w("AGENTS.md", AGENTS.split("\n").filter((l) => /npx esbuild/.test(l)).join("\n") + "\n");
  w("supabase/functions/api/deno.json", JSON.stringify({ imports: REAL_IMPORTS }));
  w("supabase/functions/api/index.ts", 'import postgres from "postgres";\nimport { msg } from "./lib.ts";\nexport default () => [postgres, msg];\n');
  w("supabase/functions/api/lib.ts", "export const msg = `첫 줄\r\n둘째 줄`;\r\n");
  w("supabase/migrations/0001_a.sql", "select 1;\n");
  w("supabase/migrations/0002_b.sql", "select 2;\n");
  if (linked) w("supabase/.temp/project-ref", linked);
  const rec = { as_of: "2000-01-01", deploys: { server: { commit: "x", bundle_sha256_16: recordLive ? sha256(Buffer.from(live)).slice(0, 16) : "ffffffffffffffff", date: "2000-01-01", how: "시험" }, db: { last_migration: remote.at(-1) ?? null, date: "2000-01-01", how: "시험" }, screen: {} }, keep: [1] };
  w("docs/진행/기록.json", JSON.stringify(rec, null, 2).replace(/\n/g, "\r\n") + "\r\n");
  const tmpBase = mkdtempSync(join(SCRATCH, "tmp-"));
  return { root, tmpBase, live: Buffer.from(live), remote: [...remote] };
}
/** 가짜 `migration list` 표. bar = 세로선 글자(ASCII | 또는 유니코드 │) */
const listTable = (localV, remoteV, bar = "|") => `   Local ${bar} Remote ${bar} Time (UTC)\n  -------${bar}--------${bar}-----\n` +
  [...new Set([...localV, ...remoteV])].sort().map((v) => `   ${localV.includes(v) ? v : "    "} ${bar} ${remoteV.includes(v) ? v : "    "} ${bar} ${v}`).join("\n");
function fakeDeps(fx, { version = "2.0.0-mock", dirty = "", corruptAfterDeploy = false, failPush = false, health = 200, env = {}, leak = null, listOut = null, failDownloadAt = 0, live = null, statusBoard = 0 } = {}) {
  let downloads = 0;
  const calls = [], logs = [], fetches = [];
  const state = { live: fx.live, remote: fx.remote, staged: null, statusBoard: 0 };
  const wd = (args) => args[args.indexOf("--workdir") + 1];
  const supabase = (args) => {
    calls.push(args.join(" "));
    const k = args.slice(0, 2).join(" ");
    if (args[0] === "--version") return { status: 0, stdout: `${version}\n`, stderr: "" };
    if (k === "migration list") {
      const localV = parseMigrationFiles(readdirSync(join(fx.root, "supabase/migrations")));
      return { status: 0, stdout: listOut ? listOut(localV, state.remote) : listTable(localV, state.remote), stderr: "" };
    }
    if (k === "db push") {
      if (args.includes("--dry-run")) return { status: 0, stdout: "Would push migrations\n", stderr: "" };
      if (failPush) return { status: 1, stdout: "", stderr: `ERROR: syntax error ${leak ?? ""}` };
      state.remote = parseMigrationFiles(readdirSync(join(fx.root, "supabase/migrations")));
      return { status: 0, stdout: "Finished\n", stderr: "" };
    }
    if (k === "functions download") {
      if (++downloads === failDownloadAt) return { status: 1, stdout: "", stderr: "network error" };
      const f = join(wd(args), "supabase/functions/api/index.ts");
      mkdirSync(join(f, ".."), { recursive: true });
      writeFileSync(f, state.live);
      return { status: 0, stdout: "Downloaded\n", stderr: "" };
    }
    if (k === "functions deploy") {
      state.staged = readFileSync(join(wd(args), "supabase/functions/api/index.ts"));
      state.stagedFiles = readdirSync(join(wd(args), "supabase/functions/api"));
      state.live = corruptAfterDeploy ? Buffer.concat([state.staged, Buffer.from("//x")]) : state.staged;
      return { status: 0, stdout: "Deployed\n", stderr: "" };
    }
    return { status: 9, stdout: "", stderr: `모르는 명령 ${args.join(" ")}` };
  };
  return {
    calls, logs, fetches, state,
    deps: {
      root: fx.root, tmpBase: fx.tmpBase, env, now: () => new Date(2026, 11, 12, 9, 8, 7), log: (s) => logs.push(s),
      git: (a) => a[0] === "status" ? dirty : a.includes("--abbrev-ref") ? "test-branch\n" : HEAD + "\n",
      findSupabase: () => "/fake/supabase", supabase, bundle: bundleApi,
      fetch: async (url, init) => { fetches.push([url, init.body]); return { status: health, text: async () => (health === 200 ? '{"ok":true}' : "<html>") }; },
      liveCheck: () => live, statusBoard: () => { state.statusBoard++; return statusBoard ? { status: statusBoard, stdout: "", stderr: "feature-map 읽기 실패" } : { status: 0 }; },
    },
  };
}
const run = (fx, argv, o) => { const f = fakeDeps(fx, o); return runPipeline(parseArgs(argv), f.deps).then((r) => ({ ...r, ...f })); };
const writes = (calls) => calls.filter((c) => /^functions deploy|^db push --linked --yes/.test(c));
const tmpEmpty = (fx) => assert.deepEqual(readdirSync(fx.tmpBase), [], "임시 폴더(whub-deploy-*)가 지워져야");

test("7단계: 미리 보기 — 대조만 하고 쓰기 0, 백업·증거 남김", async () => {
  const fx = fakeRoot();
  const r = await run(fx, []);
  assert.equal(r.code, EXIT.OK, r.logs.join("\n"));
  assert.deepEqual(writes(r.calls), []);
  assert.deepEqual(r.calls.map((c) => c.split(" ").slice(0, 2).join(" ")), ["--version", "migration list", "functions download"]);
  assert.deepEqual(r.report.migrations.pending, ["0002"]);
  assert.equal(r.fetches.length, 0, "미리 보기는 응답 확인도 하지 않음");
  assert.ok(existsSync(join(fx.root, r.report.backup)));
  assert.ok(existsSync(join(fx.root, r.report.log_file)));
  assert.equal(r.report.tmp_removed, true);
  tmpEmpty(fx);
});

test("7단계: 실서버가 기록.json 과 다르면 멈춤(쓰기 0) · --force-hash-mismatch 로만 진행", async () => {
  const fx = fakeRoot({ recordLive: false });
  for (const argv of [[], APPLY]) {
    const r = await run(fx, argv);
    assert.equal(r.code, EXIT.FAIL);
    assert.match(r.report.error, /기록\.json/);
    assert.deepEqual(writes(r.calls), []);
  }
  const ok = await run(fx, [...APPLY, "--force-hash-mismatch"]);
  assert.equal(ok.code, EXIT.OK, ok.logs.join("\n"));
  tmpEmpty(fx);
});

test("7단계: 정상 반영 — DB → 함수(단일 묶음) → 64자 대조 → 응답 → 기록 갱신", async () => {
  const fx = fakeRoot();
  const r = await run(fx, [...APPLY, "--update-record"]);
  assert.equal(r.code, EXIT.OK, r.logs.join("\n"));
  const order = r.calls.map((c) => c.split(" ").slice(0, 2).join(" ") + (c.includes("--dry-run") ? " dry" : ""));
  assert.deepEqual(order, ["--version", "migration list", "functions download", "db push dry", "db push", "migration list", "functions deploy", "functions download"]);
  const dep = r.calls.find((c) => c.startsWith("functions deploy"));
  assert.match(dep, new RegExp(`--no-verify-jwt .*--project-ref ${PROJECT_REF} --workdir .*whub-deploy-`));
  assert.match(dep, / --yes$/, "CLI 3.x 는 터미널·에이전트가 아니면 --yes 없이 배포를 멈춤");
  assert.deepEqual(r.state.stagedFiles, ["index.ts"], "스테이징에는 묶은 index.ts 하나만");
  const b = await bundleApi(join(fx.root, "supabase/functions/api"), REAL_IMPORTS);
  assert.equal(sha256(r.state.staged), b.sha256);
  assert.equal(r.report.hash.after_64, b.sha256);
  assert.deepEqual(r.fetches.map((f) => f[1]), ['{"action":"config"}']);
  const recTxt = readFileSync(join(fx.root, "docs/진행/기록.json"), "utf8");
  const rec = JSON.parse(recTxt);
  assert.equal(rec.as_of, "2026-12-12");
  assert.equal(rec.deploys.server.bundle_sha256_16, b.sha256.slice(0, 16));
  assert.equal(rec.deploys.server.commit, HEAD);
  assert.equal(rec.deploys.db.last_migration, "0002");
  assert.deepEqual(rec.keep, [1], "다른 칸 유지");
  assert.ok(recTxt.includes("\r\n") && !/[^\r]\n/.test(recTxt), "원래 줄바꿈(CRLF) 유지");
  assert.notEqual(recTxt.charCodeAt(0), 0xfeff, "BOM 없음");
  assert.equal(r.state.statusBoard, 1);
  tmpEmpty(fx);
});

test("7단계: 배포 뒤 해시가 다르면 실패 + 되돌리기 명령, 기록 그대로", async () => {
  const fx = fakeRoot();
  const before = readFileSync(join(fx.root, "docs/진행/기록.json"), "utf8");
  const r = await run(fx, [...APPLY, "--update-record"], { corruptAfterDeploy: true });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /배포 뒤 실서버/);
  assert.match(r.report.rollback_command, new RegExp(`--rollback=${r.report.backup.replace(/[.*]/g, "\\$&")} --apply --confirm-prod=${PROJECT_REF}`));
  assert.ok(r.logs.some((l) => l.startsWith("되돌리기: node tools/deploy.mjs --rollback=")));
  assert.equal(readFileSync(join(fx.root, "docs/진행/기록.json"), "utf8"), before);
  tmpEmpty(fx);
});

test("7단계: 응답 확인 실패도 되돌리기 명령", async () => {
  const fx = fakeRoot();
  const r = await run(fx, [...APPLY, "--only=fn"], { health: 503 });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /응답 확인 실패/);
  assert.ok(r.report.rollback_command);
  assert.equal(r.calls.some((c) => c.startsWith("db push") || c.startsWith("migration")), false, "--only=fn 은 DB 를 건드리지 않음");
});

test("7단계: --rollback — 백업본을 그대로 올리고 다시 내려받아 대조", async () => {
  const fx = fakeRoot({ recordLive: false });
  const old = Buffer.from("export default 'old';\n");
  mkdirSync(join(fx.root, "verify-archive/deploy-backup/x"), { recursive: true });
  writeFileSync(join(fx.root, "verify-archive/deploy-backup/x/index.ts"), old);
  const dry = await run(fx, ["--rollback=verify-archive/deploy-backup/x/index.ts"]);
  assert.equal(dry.code, EXIT.OK, dry.logs.join("\n"));
  assert.deepEqual(writes(dry.calls), []);
  const r = await run(fx, ["--rollback=verify-archive/deploy-backup/x/index.ts", ...APPLY], { dirty: " M web/x.ts" });
  assert.equal(r.code, EXIT.OK, r.logs.join("\n"));
  assert.deepEqual(r.state.staged, old);
  assert.equal(r.report.hash.after_64, sha256(old));
  assert.equal(r.calls.some((c) => c.startsWith("db push")), false);
  const bad = await run(fx, ["--rollback=verify-archive/none/index.ts", ...APPLY]);
  assert.equal(bad.code, EXIT.FAIL);
  tmpEmpty(fx);
});

test("7단계: 역방향 드리프트 · 연결 다름 · 미커밋 변경 · CLI 없음 → 쓰기 0", async () => {
  const drift = await run(fakeRoot({ remote: ["0001", "0002", "0003"] }), APPLY);
  assert.equal(drift.code, EXIT.FAIL);
  assert.match(drift.report.error, /0003.*역방향/);
  assert.deepEqual(writes(drift.calls), []);
  const link = await run(fakeRoot({ linked: "otherprojectref00000" }), APPLY);
  assert.equal(link.code, EXIT.FAIL);
  assert.deepEqual(link.calls, ["--version"]);
  const dirty = await run(fakeRoot(), APPLY, { dirty: " M tools/x.mjs" });
  assert.equal(dirty.code, EXIT.FAIL);
  assert.deepEqual(dirty.calls, []);
  assert.equal((await run(fakeRoot(), [...APPLY, "--allow-dirty"], { dirty: " M tools/x.mjs" })).code, EXIT.OK);
  const fx = fakeRoot();
  const f = fakeDeps(fx);
  const nocli = await runPipeline(parseArgs([]), { ...f.deps, findSupabase: () => null });
  assert.equal(nocli.code, EXIT.FAIL);
  assert.match(nocli.report.error, /supabase CLI/);
});

test("7단계: DB 반영 실패면 함수 배포로 넘어가지 않고, 로그에 비밀값이 남지 않음", async () => {
  const token = "sbp_" + "a1b2c3d4e5".repeat(4);
  const fx = fakeRoot();
  const r = await run(fx, APPLY, { failPush: true, env: { SUPABASE_ACCESS_TOKEN: token }, leak: `token=${token} postgresql://postgres:pw123456@db.example.com:5432/postgres` });
  assert.equal(r.code, EXIT.FAIL);
  assert.equal(r.calls.some((c) => c.startsWith("functions deploy")), false);
  const file = readFileSync(join(fx.root, r.report.log_file), "utf8");
  for (const s of [token, "pw123456"]) { assert.equal(file.includes(s), false, `증거 파일에 ${s.slice(0, 6)}…`); assert.equal(r.logs.join("\n").includes(s), false); }
  tmpEmpty(fx);
});

test("7단계: --only=check 는 읽기만(쓰기 0), 기록과 다르면 실패 코드", async () => {
  const fx = fakeRoot({ recordLive: false });
  const r = await run(fx, ["--only=check"], { dirty: " M x" });
  assert.equal(r.code, EXIT.FAIL);
  assert.deepEqual(writes(r.calls), []);
  assert.equal(r.fetches.length, 1);
});

test("migration: 표를 하나도 못 읽으면 멈춤(fail-closed, 처음·다시 읽기 모두)", async () => {
  const fx = fakeRoot();
  const r = await run(fx, APPLY, { listOut: () => "Connecting to remote database...\nunexpected new format\n" });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /migration list 출력을 해석하지 못했습니다/);
  assert.deepEqual(writes(r.calls), []);
  let n = 0;
  const again = await run(fakeRoot(), APPLY, { listOut: (l, rem) => (++n === 1 ? listTable(l, rem) : "") });
  assert.equal(again.code, EXIT.FAIL);
  assert.match(again.report.error, /해석하지 못했습니다/);
  assert.equal(again.calls.some((c) => c.startsWith("functions deploy")), false, "다시 읽기 실패면 함수 배포로 안 넘어감");
  tmpEmpty(fx);
});

test("migration: 유니코드 │ 표에서도 역방향 드리프트 차단", async () => {
  assert.deepEqual(parseMigrationList(listTable(["0001"], ["0001", "0002"], "│")), { local: ["0001"], remote: ["0001", "0002"] });
  const r = await run(fakeRoot({ remote: ["0001", "0002", "0003"] }), APPLY, { listOut: (l, rem) => listTable(l, rem, "│") });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /0003.*역방향/);
  assert.deepEqual(writes(r.calls), []);
  const ok = await run(fakeRoot(), APPLY, { listOut: (l, rem) => listTable(l, rem, "│") });
  assert.equal(ok.code, EXIT.OK, ok.logs.join("\n"));
});

// ── CLI 3.x 실제 출력 꼴(supabase/cli v3.4.0 · v3.7.0 소스 그대로 — 가짜 꼴이 아님) ────────────────
// apps/cli/src/output/glamour-table.ts renderGlamourTable + commands/migration/list/list.format.ts migrationListTableCells 를 옮긴 것.
//   두 파일은 v3.4.0 ↔ v3.7.0 같음(표 그리기). 칸은 늘 백틱으로 싸고, 빈 칸은 "` `". 터미널이 아니어도 같은 꼴.
const glamour = (headers, rows) => {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const row = (cells) => "  " + cells.map((c, i) => " " + c.padEnd(widths[i] ?? 0) + " ").join("|");
  return ["", "  ", row(headers), "  " + widths.map((w) => "-".repeat(w + 2)).join("|"), ...rows.map(row), ""].join("\n") + "\n";
};
const v3Rows = (localV, remoteV) => [...new Set([...localV, ...remoteV])].sort().map((v) => ({ local: localV.includes(v) ? v : "", remote: remoteV.includes(v) ? v : "", time: v }));
const cell = (v) => (v.length > 0 ? `\`${v}\`` : "` `");
// target-deprecation.ts deprecationLead + aliasMessage(Linked) — --linked 를 쓰면 나오는 경고 한 줄(받는 쪽이 stdout 에 섞여도 읽히는지 본다)
const V4_WARN = "--linked is deprecated and will be removed in v4. Use --remote instead";
const v3Table = (localV, remoteV) => `${V4_WARN}\n` + glamour(["Local", "Remote", "Time (UTC)"], v3Rows(localV, remoteV).map((r) => [cell(r.local), cell(r.remote), `\`${r.time}\``]));
// list.handler.ts: 글 꼴이 아니면 output.success("Migrations listed", { migrations: rows }) → output.layer.ts jsonOutputLayer 가 { ...data, message } 를 한 줄 JSON 으로(대상 칸이 더 붙을 수 있음)
const v3Json = (localV, remoteV) => JSON.stringify({ migrations: v3Rows(localV, remoteV), message: "Migrations listed", project_ref: PROJECT_REF }) + "\n";

test("migration: CLI 3.4.0 표 — 백틱 칸 · 빈 칸 ` ` · v4 경고 줄", async () => {
  const out = v3Table(["0001", "0002"], ["0001", "0003"]);
  assert.match(out, /^ {3}`0002` \| ` ` {4}\| `0002`/m, "빈 칸은 백틱 안 공백");
  assert.deepEqual(parseMigrationList(out), { local: ["0001", "0002"], remote: ["0001", "0003"] });
  const ok = await run(fakeRoot(), APPLY, { version: "3.4.0", listOut: v3Table });
  assert.equal(ok.code, EXIT.OK, ok.logs.join("\n"));
  assert.equal(ok.report.migrations.applied_last, "0002");
  const drift = await run(fakeRoot({ remote: ["0001", "0002", "0003"] }), APPLY, { version: "3.4.0", listOut: v3Table });
  assert.equal(drift.code, EXIT.FAIL);
  assert.match(drift.report.error, /0003.*역방향/);
  assert.deepEqual(writes(drift.calls), []);
});

test("migration: CLI 3.x JSON 꼴(에이전트 환경변수가 있을 때) · stream-json · 꼴이 달라지면 멈춤", async () => {
  assert.deepEqual(parseMigrationList(v3Json(["0001", "0002"], ["0001", "0003"])), { local: ["0001", "0002"], remote: ["0001", "0003"] });
  const stream = ['{"type":"log","level":"warn","message":"' + V4_WARN + '"}', JSON.stringify({ type: "result", data: { migrations: v3Rows(["0001"], ["0001"]), message: "Migrations listed" } })].join("\n");
  assert.deepEqual(parseMigrationList(stream), { local: ["0001"], remote: ["0001"] });
  const ok = await run(fakeRoot(), [...APPLY, "--update-record"], { version: "3.7.0", listOut: v3Json });
  assert.equal(ok.code, EXIT.OK, ok.logs.join("\n"));
  assert.equal(ok.report.migrations.applied_last, "0002");
  const drift = await run(fakeRoot({ remote: ["0001", "0002", "0003"] }), APPLY, { version: "3.7.0", listOut: v3Json });
  assert.equal(drift.code, EXIT.FAIL);
  assert.match(drift.report.error, /0003.*역방향/);
  assert.deepEqual(writes(drift.calls), []);
  // migrations 칸이 없는 JSON(다른 꼴) · 깨진 JSON → 번호 0 → fail-closed
  for (const bad of ['{"message":"Migrations listed"}\n', '{"migrations":\n']) {
    const r = await run(fakeRoot(), APPLY, { version: "3.4.0", listOut: () => bad });
    assert.equal(r.code, EXIT.FAIL);
    assert.match(r.report.error, /해석하지 못했습니다/);
    assert.deepEqual(writes(r.calls), []);
  }
});

test("CLI 판: 글 · JSON 어느 꼴이든 큰 판을 읽고, 4 이상이면 아무것도 하기 전에 멈춤(--linked · --project-ref 없어짐)", async () => {
  assert.equal(cliMajor("3.4.0\n"), 3);
  assert.equal(cliMajor('{"version":"3.7.0"}'), 3);
  assert.equal(cliMajor("2.67.1"), 2);
  assert.equal(cliMajor("모름"), null);
  const r = await run(fakeRoot(), APPLY, { version: "4.0.0" });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /3\.x 까지 시험/);
  assert.deepEqual(r.calls, ["--version"]);
});

test("7단계: 배포 뒤 다시 내려받기 자체가 실패해도 되돌리기 명령", async () => {
  const fx = fakeRoot();
  const r = await run(fx, [...APPLY, "--only=fn"], { failDownloadAt: 2 });
  assert.equal(r.code, EXIT.FAIL);
  assert.match(r.report.error, /실서버 함수 내려받기 실패/);
  assert.equal(r.report.deployed, true);
  assert.match(r.report.rollback_command, /^node tools\/deploy\.mjs --rollback=verify-archive\/deploy-backup\//);
  tmpEmpty(fx);
});

test("7단계: 진행상황판만 실패하면 종료 코드 1 · 되돌리기 안내 없음 · 재실행 안내", async () => {
  const fx = fakeRoot();
  const r = await run(fx, [...APPLY, "--update-record"], { statusBoard: 3 });
  assert.equal(r.code, EXIT.FAIL);
  assert.equal(r.report.rollback_command ?? null, null);
  assert.match(r.report.error, /진행상황판 만들기 실패\(종료 3\): feature-map 읽기 실패/);
  assert.ok(r.report.steps.some((s) => s.no === 7 && /node tools\/status-board\.mjs/.test(s.note)));
  assert.equal(r.report.result, "실패");
  tmpEmpty(fx);
});

test("7단계: live-check 출력도 비밀값을 가려 로그·증거에 남김", async () => {
  const token = "sbp_" + "z9y8x7w6v5".repeat(4);
  const fx = fakeRoot();
  const r = await run(fx, [...APPLY, "--live-check"], {
    env: { WHUB_LIVE_SESSION: "live-session-secret-1234" },
    live: { status: 0, stdout: "1 로그인 통과 session=live-session-secret-1234\n", stderr: `경고 Bearer abc.def ${token}\n` },
  });
  assert.equal(r.code, EXIT.OK, r.logs.join("\n"));
  const file = readFileSync(join(fx.root, r.report.log_file), "utf8");
  assert.ok(r.report.log.some((l) => l.includes("live-check stdout") && l.includes("1 로그인 통과")));
  assert.ok(r.report.log.some((l) => l.includes("live-check stderr")));
  for (const s of ["live-session-secret-1234", token, "abc.def"]) { assert.equal(file.includes(s), false, s.slice(0, 6)); assert.equal(r.logs.join("\n").includes(s), false); }
  const bad = await run(fakeRoot(), [...APPLY, "--live-check"], { live: { status: 1, stdout: "", stderr: "실패 token=abcdef123456" } });
  assert.equal(bad.code, EXIT.FAIL);
  assert.ok(bad.report.rollback_command, "live-check 실패는 배포 뒤 실패 → 되돌리기 안내");
  assert.equal(bad.report.log.join("\n").includes("abcdef123456"), false);
  tmpEmpty(fx);
});

test("증거: 승인 근거(--approval)를 증거 JSON 에 남김(비밀값은 가림)", async () => {
  const fx = fakeRoot();
  const r = await run(fx, ["--apply", `--confirm-prod=${PROJECT_REF}`, "--approval=원장님-2026-12-12 token=abcdef123456"]);
  assert.equal(r.code, EXIT.OK, r.logs.join("\n"));
  const ev = JSON.parse(readFileSync(join(fx.root, r.report.log_file), "utf8"));
  assert.equal(ev.approval, "원장님-2026-12-12 token=***");
  assert.equal((await run(fakeRoot(), [])).report.approval, null);
});

// ── 5. 비밀값 가리기 · 실행 파일 찾기 ─────────────────────────────────────────
test("scrub: 토큰·JWT·주소 계정·키=값", () => {
  const s = scrub("a sbp_0123456789abcdef b eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig c postgres://u:secretpw@h:5432/db d https://user:pw@example.com/x?token=abc123&x=1 Bearer abc.def SUPABASE_DB_PASSWORD=hunter22 sb_secret_xyzXYZ123 e", ["mysecretvalue"]);
  for (const bad of ["0123456789abcdef", "eyJzdWIi", "secretpw", "user:pw", "abc123", "abc.def", "hunter22", "xyzXYZ123"]) assert.equal(s.includes(bad), false, bad);
  assert.match(s, /postgres:\/\/\*\*\*@h:5432\/db/);
  assert.match(s, /https:\/\/\*\*\*@example\.com\/x\?token=\*\*\*&x=1/);
  assert.equal(scrub("값 mysecretvalue 끝", ["mysecretvalue"]), "값 *** 끝");
  assert.equal(scrub("sb_publishable_abc 공개 키는 그대로"), "sb_publishable_abc 공개 키는 그대로");
});

test("findBin: 지정 경로 → PATH, 없으면 null(내려받지 않음)", () => {
  const d = mkdtempSync(join(SCRATCH, "bin-"));
  const name = process.platform === "win32" ? "supabase.exe" : "supabase";
  writeFileSync(join(d, name), "");
  assert.equal(findBin("supabase", { root: SCRATCH, env: { PATH: d } }), join(d, name));
  assert.equal(findBin("supabase", { root: SCRATCH, env: { PATH: "" } }), null);
  assert.equal(findBin("supabase", { explicit: join(d, name), root: SCRATCH, env: {} }), join(d, name));
  assert.throws(() => findBin("supabase", { explicit: join(d, "none"), root: SCRATCH, env: {} }), StopError);
  assert.throws(() => findBin("supabase", { envVal: join(d, "none"), root: SCRATCH, env: {} }), StopError);
});

test("spawnSafe: 셸 없이 실행 · Windows .cmd 에 위험 글자 거부", () => {
  const r = spawnSafe(process.execPath, ["-e", "process.stdout.write(process.argv[1])", "a b&c|d"]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "a b&c|d", "셸 해석 없이 그대로 전달");
  if (process.platform === "win32") assert.throws(() => spawnSafe("C:/x/supabase.cmd", ["a&b"]), StopError);
});
