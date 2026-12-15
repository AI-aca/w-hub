#!/usr/bin/env node
// 시험 DB 지킴이 검사(#169 두 번째 확인 검수 새 2·3). npm run check 가 부른다. 쓰는 법: node tools/test-guard-check.mjs [--self]
//   규칙 1: tests/server · tests/migrate 의 *_test.ts 가운데 postgres 에 닿는 것(상대 경로 가져오기를 따라가 "postgres"·"npm:postgres" 를 가져오는 모듈에 닿음)은
//           첫 가져오기가 guard_first.ts 여야 한다 — 어느 폴더에서 돌려도 지킴이(pg_guard)를 거치게(N1). 새 DB 시험 파일에서 빠뜨리면 여기서 걸린다.
//   규칙 2: 그 시험들이 가져오는 도우미 모듈(시험 파일·pg_guard.ts 말고)은 맨 위(가져올 때)에서 DB 질의를 await 하지 않는다(`await sql\`…\`` · .unsafe( · .begin( · .file() —
//           pg_guard 가 표지를 보는 동안 다른 형제 모듈이 먼저 실행될 수 있어, 도우미가 가져올 때 DB 에 질의하면 guard_first 의 확인보다 앞설 수 있다(guard_first.ts 설명).
// --self: 일부러 틀린 본보기(규칙마다 하나)가 걸리고 맞는 본보기가 지나가는지 본다.
import fs from "node:fs";
import path from "node:path";
import { whubTmp } from "./tmp.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PG = /^(npm:)?postgres(@|$)/;
const specs = (src) => [...src.matchAll(/(?:^|\n)\s*(?:import|export)[^"'\n]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s*["']([^"']+)["']/g)]
  .map((m) => m[1] ?? m[2] ?? m[3]);
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

/** 한 저장소(또는 본보기 폴더) 검사. 걸린 것 글 목록 */
export function check(root) {
  const memo = new Map(), bad = [];
  const reach = (f, seen = new Set()) => {
    if (memo.has(f)) return memo.get(f);
    if (seen.has(f)) return false;
    seen.add(f);
    const s = read(f);
    if (s == null) return false;
    const r = specs(s).some((x) => PG.test(x) || (x.startsWith(".") && reach(path.resolve(path.dirname(f), x), seen)));
    memo.set(f, r);
    return r;
  };
  const helpers = new Set();
  const collect = (f, seen = new Set()) => {
    if (seen.has(f)) return;
    seen.add(f);
    const s = read(f);
    if (s == null) return;
    for (const x of specs(s)) if (x.startsWith(".")) { const g = path.resolve(path.dirname(f), x); if (/\.(ts|mjs|js)$/.test(g) && !g.endsWith("_test.ts")) helpers.add(g); collect(g, seen); }
  };
  for (const d of ["tests/server", "tests/migrate"]) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) continue;
    for (const n of fs.readdirSync(dir).filter((n) => n.endsWith("_test.ts")).sort()) {
      const f = path.join(dir, n);
      if (!reach(f)) continue;
      const first = /(?:^|\n)import\s[^\n]*?["']([^"']+)["']/.exec(read(f));
      if (!first || !/(^|\/)guard_first\.ts$/.test(first[1])) bad.push(`${d}/${n}: postgres 에 닿는데 첫 가져오기가 guard_first.ts 가 아님(${first ? first[1] : "가져오기 없음"}) — 맨 앞에 import "../local/guard_first.ts";`);
      collect(f);
    }
  }
  for (const g of [...helpers].sort()) {
    if (/[\\/]tests[\\/]local[\\/](pg_guard|guard_first)\.ts$/.test(g)) continue;
    const s = read(g);
    if (s == null) continue;
    s.split(/\r?\n/).forEach((l, i) => {
      // 맨 위(들여쓰기 없음) 문장에서 DB 질의를 기다림 — 함수 안(들여쓴 줄)은 보지 않는다. 열쇠 만들기·await import() 처럼 DB 가 아닌 기다림은 괜찮다
      if (/^(?:export\s+)?(?:(?:const|let|var)\s+[^=]+=\s*\(?)?await\s+[\w.]+(?:`|\.(?:unsafe|begin|file)\()/.test(l)) {
        bad.push(`${path.relative(root, g).replace(/\\/g, "/")}:${i + 1}: 시험 도우미가 가져올 때 DB 질의를 기다림(지킴이 확인보다 앞설 수 있음) — 함수 안으로 옮기세요`);
      }
    });
  }
  return bad;
}

function self() {
  const dir = whubTmp("test-guard-check"); // 임시 자리 공용 규칙(tools/tmp.mjs)
  const put = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s); };
  try {
    put("tests/local/guard_first.ts", "");
    put("tests/server/helper_ok.ts", 'import postgres from "postgres";\nconst key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, true, ["sign"]);\nconst api = await import("./x.ts");\nexport const mk = () => postgres("x");\nexport async function q() {\n  await mk()`select 1`;\n}\n');
    put("tests/server/helper_bad.ts", 'import postgres from "postgres";\nconst sql = postgres("x");\nawait sql`select 1`;\n');
    put("tests/server/good_test.ts", 'import "../local/guard_first.ts";\nimport { q } from "./helper_ok.ts";\nDeno.test("x", q);\n');
    put("tests/server/calc_test.ts", 'import { ok } from "node:assert";\nDeno.test("x", () => ok(1));\n');
    put("tests/server/missing_test.ts", 'import { q } from "./helper_ok.ts";\nimport "../local/guard_first.ts";\nDeno.test("x", q);\n');
    put("tests/migrate/top_await_test.ts", 'import "../local/guard_first.ts";\nimport "../server/helper_bad.ts";\n');
    const got = check(dir);
    const want = [/missing_test\.ts: postgres 에 닿는데/, /helper_bad\.ts:3: 시험 도우미가 가져올 때 DB 질의/];
    const miss = want.filter((w) => !got.some((g) => w.test(g)));
    const extra = got.filter((g) => !want.some((w) => w.test(g)));
    if (miss.length || extra.length) {
      console.error(`시험 DB 지킴이 검사 본보기 실패 — 못 잡음: ${miss.join(", ") || "없음"} · 잘못 잡음: ${extra.join(" | ") || "없음"}`);
      process.exit(1);
    }
    console.log(`시험 DB 지킴이 검사 본보기: 틀린 것 ${want.length}개 모두 걸림, 맞는 것(guard_first 맨 앞·계산만 하는 시험·함수 안 await) 통과`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv.includes("--self")) self();
else {
  const bad = check(ROOT);
  if (bad.length) { console.error(`시험 DB 지킴이 검사 ${bad.length}건:\n${bad.join("\n")}`); process.exit(1); }
  console.log("시험 DB 지킴이 검사 통과");
}
