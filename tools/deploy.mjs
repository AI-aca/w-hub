#!/usr/bin/env node
// [새 통합 W-HUB] 실서버 배포 명령 하나: DB(migration 추가) → 서버 함수 → 배포 뒤 확인. 화면은 main 에 합치면 Actions 가 올린다.
//   node tools/deploy.mjs                    미리 보기(기본, 실서버 쓰기 0)
//   node tools/deploy.mjs --apply --confirm-prod=<프로젝트 ref> --approval="<승인 근거>" [--update-record]
//   node tools/deploy.mjs --help             플래그 전체
// 원장님 승인 없이 --apply 를 쓰지 않는다(AGENTS.md '하지 않는 것'). 속 로직과 단계는 tools/deploy_lib.mjs, 시험은 tools/deploy_test.mjs.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { whubTmpBase } from "./tmp.mjs";
import { API_URL, EXIT, USAGE, UsageError, bundleApi, findBin, parseArgs, runPipeline, spawnSafe } from "./deploy_lib.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

let opts;
try { opts = parseArgs(process.argv.slice(2)); }
catch (e) {
  if (!(e instanceof UsageError)) throw e;
  console.error(`✗ ${e.message}\n\n${USAGE}`);
  process.exit(EXIT.USAGE);
}
if (opts.help) { console.log(USAGE); process.exit(EXIT.OK); }

let supabaseBin = null;
const deps = {
  root: ROOT,
  tmpBase: whubTmpBase(), // 임시 자리 공용 규칙(tools/tmp.mjs) — 그 아래 whub-deploy-…
  env: process.env,
  now: () => new Date(),
  log: (s) => console.log(s),
  git: (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
  findSupabase: (o) => (supabaseBin = findBin("supabase", { explicit: o.supabaseBin, envVal: process.env.SUPABASE_BIN, root: ROOT, extra: [join(ROOT, "node_modules/supabase/bin/supabase")] })),
  supabase: (args, { cwd }) => spawnSafe(supabaseBin, args, { cwd, env: process.env }),
  bundle: bundleApi,
  fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30000) }),
  liveCheck: () => {
    if (!process.env.WHUB_LIVE_SESSION) return null;
    const deno = findBin("deno", { root: ROOT, extra: [join(ROOT, "node_modules/deno/deno")] });
    if (!deno) return null;
    // 출력은 runPipeline 이 비밀값을 가려 로그·증거에 남긴다(여기서 바로 찍지 않음)
    return spawnSafe(deno, ["run", "-A", "tools/live-check/admission.ts", `--api=${API_URL}`, "--no-ai"], { cwd: ROOT, env: process.env });
  },
  statusBoard: () => spawnSafe(process.execPath, [join(ROOT, "tools/status-board.mjs")], { cwd: ROOT, env: process.env }),
};

console.log(`== W-HUB 배포 (${opts.mode}${opts.only ? ` · only=${opts.only}` : ""}${opts.rollback ? ` · 되돌리기 ${opts.rollback}` : ""})`);
const { code } = await runPipeline(opts, deps);
process.exitCode = code;
