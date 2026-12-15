#!/usr/bin/env node
// 줄바꿈 검사(항목 117): 저장소에 올라간(git 색인에 있는) 글자 파일에 CR 이 있으면 막는다. 규칙은 .gitattributes(* text=auto eol=lf).
//   node tools/eol-check.mjs          검사: git ls-files --eol 로 색인의 줄바꿈을 본다(작업 폴더의 CRLF 는 보지 않음 — 올릴 때 LF 로 바뀜)
//   node tools/eol-check.mjs --self   표본으로 규칙이 걸리는지·통과하는지 확인
// 막는 것
//   crlf  : 색인에 CRLF 또는 LF·CRLF 섞임(i/crlf · i/mixed)
//   -text : 글자 파일(encoding-check 의 TEXT_FILE)인데 git 이 글자로 못 봄(i/-text — 홀로 있는 CR·NUL 등). .gitattributes 에서 -text 로 일부러 둔 파일은 뺀다
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TEXT_FILE } from "./encoding-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** git ls-files --eol 한 줄 → { index, attr, path } */
export function parseEol(line) {
  const tab = line.indexOf("\t");
  if (tab < 0) return null;
  const head = line.slice(0, tab);
  const index = (head.match(/^i\/(\S*)/) ?? ["", ""])[1];
  const a = head.indexOf("attr/");
  return { index, attr: a < 0 ? "" : head.slice(a + 5).trim(), path: line.slice(tab + 1) };
}

/** 줄들 → 위반 목록 */
export function checkEol(lines) {
  const bad = [];
  for (const l of lines) {
    const r = parseEol(l);
    if (!r) continue;
    if (r.index === "crlf" || r.index === "mixed") bad.push(`${r.path}: 올라간 내용에 CR 이 있습니다(${r.index}) → git add --renormalize ${r.path}`);
    else if (r.index === "-text" && TEXT_FILE.test(r.path) && !/(^|\s)-text\b/.test(r.attr)) {
      bad.push(`${r.path}: 글자 파일인데 git 이 글자로 보지 못합니다(홀로 있는 CR·NUL 등) → 줄바꿈을 LF 로 고치거나, 원본 사본이면 .gitattributes 에 -text 로 적으세요`);
    }
  }
  return bad;
}

function self() {
  const bad = [
    "i/crlf  w/crlf  attr/text=auto eol=lf \tweb/src/a.ts",
    "i/mixed w/mixed attr/text=auto eol=lf \tdocs/b.md",
    "i/-text w/-text attr/text=auto eol=lf \ttools/c.mjs",
  ];
  const good = [
    "i/lf    w/crlf  attr/text=auto eol=lf \tweb/src/a.ts",
    "i/lf    w/lf    attr/text=auto eol=lf \tdocs/b.md",
    "i/-text w/-text attr/-text              \ttests/server/wmock/report_original.js",
    "i/-text w/-text attr/binary             \tweb/src/shared/fonts/x.woff2",
    "i/      w/      attr/text=auto eol=lf \tempty.txt",
  ];
  const missed = bad.filter((l) => checkEol([l]).length === 0);
  const wrong = good.filter((l) => checkEol([l]).length !== 0);
  if (missed.length || wrong.length) {
    for (const l of missed) console.error(`✗ 위반 표본이 안 걸림: ${l}`);
    for (const l of wrong) console.error(`✗ 정상 표본이 걸림: ${l} → ${checkEol([l])}`);
    process.exit(1);
  }
  console.log(`줄바꿈 표본: 위반 ${bad.length}개 모두 걸림, 정상 ${good.length}개 모두 통과`);
}

if (process.argv.includes("--self")) self();
else {
  const out = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "--eol"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
  const lines = out.split("\n").filter(Boolean);
  const bad = checkEol(lines);
  if (bad.length) {
    for (const b of bad) console.error(`✗ [줄바꿈] ${b}`);
    console.error(`줄바꿈 검사 실패: ${bad.length}개 (규칙: .gitattributes · 이 PC 의 core.autocrlf 와 상관없이 올라가는 글자 파일은 LF)`);
    process.exit(1);
  }
  console.log(`줄바꿈 검사 통과(올라간 파일 ${lines.length}개)`);
}
