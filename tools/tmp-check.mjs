#!/usr/bin/env node
// 임시 자리 검사(항목 117): 도구·시험이 임시 파일을 공용 규칙(tools/tmp.mjs · tests/local/tmp.sh) 밖에서 만들면 막는다.
//   Windows 에서 임시 파일은 사용자 임시 폴더 아래 whub-… 폴더에만 둔다(그 밖은 백신이 경고를 띄운다).
//   node tools/tmp-check.mjs          검사: 저장소에 올라간 코드 파일(.ts .mjs .js .cjs .sh .yml)
//   node tools/tmp-check.mjs --self   표본으로 규칙이 걸리는지·통과하는지 확인
// 막는 것
//   tmpdir  : os.tmpdir() 를 직접 부름(Windows 에서 물려받은 TEMP 바로 아래에 생김) → tools/tmp.mjs 의 whubTmp(쓰임)·whubTmpBase()
//   mktemp  : 셸의 mktemp 를 직접 부름(Git Bash 의 TMPDIR 은 다른 프로그램의 폴더일 수 있음) → tests/local/tmp.sh 의 whub_tmp
//   deno    : Deno.makeTempDir·makeTempFile(…Sync)에 prefix: "whub-…" 가 없음(직접 deno test 를 돌리면 TEMP 바로 아래에 생김)
// 보지 않는 것(헛경보가 많아서): '/tmp' 글자(CI 리눅스 전용 자리·Postgres 소켓 자리), fs.mkdtemp 의 바탕(이미 whub- 폴더 아래이거나 작업 폴더 아래인 곳이 대부분 —
//   바탕이 tmpdir() 면 위 tmpdir 규칙이 잡는다). 주석 줄(// · #)은 보지 않는다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CODE = /\.(ts|mjs|js|cjs|sh|yml|yaml)$/;
/** 공용 규칙 자신과 이 검사(표본 글자), 바이트 그대로 떼어 온 대조 사본 */
const SKIP = new Set(["tools/tmp.mjs", "tests/local/tmp.sh", "tools/tmp-check.mjs", "tests/server/wmock/report_original.js"]);

/** 한 파일의 글 → 위반 목록 */
export function checkTmp(path, text) {
  const bad = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (line.startsWith("//") || line.startsWith("#") || line.startsWith("*")) return;
    const at = `${path}:${i + 1}`;
    if (/\btmpdir\(\)/.test(line)) bad.push(`${at}: tmpdir() 를 직접 씀 → tools/tmp.mjs 의 whubTmp(쓰임) 또는 whubTmpBase()`);
    if (/\bmktemp\b/.test(line)) bad.push(`${at}: mktemp 를 직접 씀 → tests/local/tmp.sh 의 whub_tmp <쓰임>`);
    for (const m of line.matchAll(/Deno\.makeTemp(?:Dir|File)(?:Sync)?\(([^)]*)\)/g)) {
      if (!/prefix:\s*["'`]whub-/.test(m[1])) bad.push(`${at}: ${m[0]} 에 prefix: "whub-…" 가 없음`);
    }
  });
  return bad;
}

const SAMPLES = {
  bad: [
    ["a.mjs", `const d = mkdtempSync(join(tmpdir(), "x-"));`],
    ["b.sh", `D="$(mktemp -d)"`],
    ["c.ts", `const d = Deno.makeTempDirSync({ prefix: "live-" });`],
    ["d.ts", `const f = await Deno.makeTempFile({ suffix: ".mjs" });`],
    ["e.ts", `const f = await Deno.makeTempFile();`],
  ],
  ok: [
    ["a.mjs", `const d = whubTmp("deploy-test");`],
    ["b.sh", `whub_tmp_use "slot3"`],
    ["c.ts", `const d = await Deno.makeTempDir({ prefix: "whub-sql-" });`],
    ["d.ts", `// tmpdir() 와 mktemp 는 주석에서는 보지 않는다`],
    ["e.sh", `# mktemp 설명`],
    ["f.yml", `run: cat /tmp/serve.log || true`],
  ],
};

function self() {
  const missed = SAMPLES.bad.filter(([p, t]) => !checkTmp(p, t).length);
  const wrong = SAMPLES.ok.filter(([p, t]) => checkTmp(p, t).length);
  if (missed.length || wrong.length) {
    for (const [p, t] of missed) console.error(`걸려야 하는데 통과: ${p} ${t}`);
    for (const [p, t] of wrong) console.error(`통과해야 하는데 걸림: ${p} ${t} → ${checkTmp(p, t).join("; ")}`);
    process.exit(1);
  }
  console.log(`임시 자리 표본: 위반 ${SAMPLES.bad.length}개 모두 걸림, 정상 ${SAMPLES.ok.length}개 모두 통과`);
}

function main() {
  const files = execFileSync("git", ["-c", "core.quotepath=false", "ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((f) => CODE.test(f) && !SKIP.has(f) && !f.includes("node_modules/"));
  const bad = files.flatMap((f) => { try { return checkTmp(f, readFileSync(`${ROOT}/${f}`, "utf8")); } catch { return []; } });
  if (bad.length) {
    console.error("임시 파일은 공용 규칙(tools/tmp.mjs · tests/local/tmp.sh)으로 whub- 폴더에만 만듭니다:");
    for (const b of bad) console.error("  " + b);
    process.exit(1);
  }
  console.log(`임시 자리 검사 통과(코드 파일 ${files.length}개)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self")) self(); else main();
}
