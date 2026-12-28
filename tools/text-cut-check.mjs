#!/usr/bin/env node
// 글 자르기 검사(긴 글 칸 훑기 둘째): 사람이 쓴 글을 칸이나 서버가 말없이 자르면 막는다.
//   node tools/text-cut-check.mjs          검사: 자르는 곳이 아래 두 목록(그대로 둠 · 아직)에 없으면 실패
//   node tools/text-cut-check.mjs --list   자르는 곳 전부 + 자르지 않고 알리는 칸(data-max) 목록(표)
//   node tools/text-cut-check.mjs --self   표본으로 규칙이 걸리는지·통과하는지 확인
// 고치는 법: 화면 칸은 maxlength 대신 data-max="N"(shared/ui/lenguard.ts — 넘친 글이 칸에 남고 몇 자까지인지 알림), 표의 칸은 shared/ui/kept_text.ts.
//   서버는 str(v, N) 대신 strIn(v, N, "메모는")(넘으면 자르지 않고 거절). 화면만 고치고 서버가 자르면 '저장했습니다'라고 한 뒤 글이 없어진다 — 둘을 같이 고친다.
// 찾는 것
//   칸     : maxlength= · maxLength=            붙여넣은 글의 뒷부분을 브라우저가 말없이 버린다
//   서버글 : str(값, N)(N 이 Infinity 면 자르지 않음) 한도에서 말없이 자른다
//   자르기 : .slice(0, N) · substring · substr   N 이 20 이상 숫자이거나 이름(MAX · n)일 때
// 저절로 빼는 것: 주석 · 뒤에 … 을 붙여 줄여 보이는 것 · 목록에 바로 이어 쓰는 것(.map 등) · 고르는 값과 열쇠(KEYS — 잘려도 맞는 것이 없어 거절되거나 못 찾을 뿐, 글이 바뀌어 저장되지 않음)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { KEEP, KEYS, TODO } from "./text-cut-list.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FILES = ["web/src", "supabase/functions"];
const LISTY = /^\s*\.(map|forEach|some|every|filter|flatMap|flat|reverse|sort|includes|find|reduce|join\(["'`](?:,|, | · | \/ |-|\|)["'`])/;

/** 한 파일의 글 → 자르는 곳 [{ line, kind, max, code }] */
export function findCuts(path, text) {
  const out = [], server = path.startsWith("supabase/");
  text.split("\n").forEach((raw, i) => {
    if (/^\s*(\/\/|\/?\*)/.test(raw)) return;
    const c = raw.replace(/\s\/\/ .*$/, "").replace(/\s\/\*\*? .*?\*\//g, "");
    const add = (kind, max, at, len) => out.push({ path, line: i + 1, kind, max, code: c.slice(Math.max(0, at - 60), at + len + 20).trim(), full: raw });
    for (const m of c.matchAll(/\bmax[lL]ength\s*=\s*["'{$]*([\w.]+)/g)) add("칸", m[1], m.index, m[0].length);
    if (server) {
      for (const m of c.matchAll(/(?<![.\w])str\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*),\s*([\w.]+)\)/g)) {
        const name = m[1].replace(/\s+as\s+\w+$/, "").match(/([A-Za-z_]\w*)\W*$/)?.[1] ?? "";
        if (m[2] !== "Infinity" && !KEYS.names.has(name)) add("서버글", m[2], m.index, m[0].length);
      }
    }
    for (const m of c.matchAll(/\.(?:slice|substring|substr)\(0,\s*([\w.]+)\)/g)) {
      const after = c.slice(m.index + m[0].length);
      if (/^\d/.test(m[1]) ? Number(m[1].replaceAll("_", "")) < 20 : !/^([A-Z][A-Z_\d]*|n|max|limit|o\.limit)$/.test(m[1])) continue;
      if (/^[}`"' +)]*…/.test(after) || LISTY.test(after)) continue;
      add("자르기", m[1], m.index, m[0].length);
    }
  });
  return out;
}
/** 목록의 한 줄이 맞는지: 파일 끝 이름 + 그 줄에 든 글 */
const inList = (list, h) => list.find((x) => h.path.endsWith(x.file) && (!x.has || h.full.includes(x.has)));
const place = (h) => {
  if (inList(KEEP, h)) return { state: "그대로 둠", ...inList(KEEP, h) };
  if (inList(TODO, h)) return { state: "아직", ...inList(TODO, h) };
  return { state: "목록에 없음", why: "" };
};
function scan() {
  const files = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", ...FILES], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".ts"));
  const text = new Map(files.flatMap((f) => { try { return [[f, readFileSync(`${ROOT}/${f}`, "utf8")]]; } catch { return []; } }));
  const cuts = [...text].flatMap(([f, t]) => findCuts(f, t).map((h) => ({ ...h, ...place(h) })));
  const told = [...text].flatMap(([f, t]) => t.split("\n").flatMap((l, i) => (/^\s*(\/\/|\/?\*)/.test(l) ? [] : [...l.matchAll(/data-max=["'{$]*([\w.]+)/g)].map((m) => ({ path: f, line: i + 1, max: m[1], name: nameNear(l, m.index) })))));
  return { files, cuts, told };
}
/** 칸 이름: 같은 줄의 aria-label · 앞 글(<span>) · placeholder */
const nameNear = (l, at) => {
  const span = [...l.slice(0, at).matchAll(/<span>([^<]*)<\/span>/g)].at(-1)?.[1], near = l.slice(l.lastIndexOf("<", at), at + 400);
  return (near.match(/aria-label=(?:"([^"]*)"|\$\{`([^`]*)`)/)?.slice(1).find(Boolean) ?? span ?? near.match(/placeholder="([^"]*)"/)?.[1] ?? "").replace(/\s+/g, " ").slice(0, 40);
};

const SAMPLES = {
  bad: [
    ["web/src/a.ts", `<input maxlength="40" .value=\${v}>`],
    ["web/src/a.ts", `<textarea maxlength=\${MAX}></textarea>`],
    ["web/src/a.ts", `await api("save", { name: file.name.slice(0, 200) });`],
    ["supabase/functions/api/a.ts", `const memo = str(b.memo, 300);`],
    ["supabase/functions/api/a.ts", `const text = String(b.text ?? "").slice(0, 100000);`],
    ["supabase/functions/api/a.ts", `const t = v.trim().slice(0, NOTE_MAX);`],
  ],
  ok: [
    ["web/src/a.ts", `<input data-max="40" .value=\${v}>`],
    ["web/src/a.ts", `// maxlength="40" 은 글을 자른다`],
    ["web/src/a.ts", `const s = t.length > 30 ? \`\${t.slice(0, 30)}…\` : t;`],
    ["web/src/a.ts", `\${rows.slice(0, 400).map(row)}`],
    ["web/src/a.ts", `const day = at.slice(0, 10);`],
    ["supabase/functions/api/a.ts", `const memo = strIn(b.memo, 300, "메모는");`],
    ["supabase/functions/api/a.ts", `const ws = str(body.ws, 20), all = str(v, Infinity);`],
  ],
};
function self() {
  const missed = SAMPLES.bad.filter(([p, t]) => !findCuts(p, t).length), wrong = SAMPLES.ok.filter(([p, t]) => findCuts(p, t).length);
  for (const [p, t] of missed) console.error(`걸려야 하는데 통과: ${p} ${t}`);
  for (const [p, t] of wrong) console.error(`통과해야 하는데 걸림: ${p} ${t}`);
  const noWhy = [...KEEP.filter((x) => !x.why), ...TODO.filter((x) => !x.why || !x.no)];
  for (const x of noWhy) console.error(`까닭(아직은 틀 번호도)이 없음: ${x.file} ${x.has ?? ""}`);
  if (missed.length || wrong.length || noWhy.length) process.exit(1);
  console.log(`글 자르기 표본: 위반 ${SAMPLES.bad.length}개 모두 걸림, 정상 ${SAMPLES.ok.length}개 모두 통과`);
}
function list() {
  const { cuts, told } = scan(), cell = (s) => String(s ?? "").replaceAll("|", "\\|").replace(/\s+/g, " ");
  console.log("| 상태 | 파일:줄 | 무엇 | 한도 | 틀 | 까닭 · 어느 칸 |\n|---|---|---|---|---|---|");
  for (const s of ["목록에 없음", "아직", "그대로 둠"]) for (const h of cuts.filter((x) => x.state === s)) console.log(`| ${s} | ${h.path}:${h.line} | ${h.kind} | ${h.max} | ${h.no ?? ""} | ${cell(h.why || h.code)} |`);
  for (const h of told) console.log(`| 자르지 않고 알림 | ${h.path}:${h.line} | 칸 | ${h.max} | | ${cell(h.name)} |`);
}
function main() {
  const { files, cuts } = scan(), bad = cuts.filter((h) => h.state === "목록에 없음"), n = (s) => cuts.filter((h) => h.state === s).length;
  if (bad.length) {
    console.error("사람이 쓴 글을 말없이 자르는 곳이 새로 생겼습니다. 화면은 data-max(또는 kept_text), 서버는 strIn 으로 바꾸세요(넘으면 글을 남기고 알림).");
    console.error("자르는 것이 맞는 곳(고르는 값 · 기록용 · AI 가 준 글)만 tools/text-cut-list.mjs 의 KEEP 에 까닭과 함께 적습니다:");
    for (const h of bad) console.error(`  ${h.path}:${h.line} [${h.kind} ${h.max}] ${h.code}`);
    process.exit(1);
  }
  const gone = [...KEEP, ...TODO].filter((x) => !cuts.some((h) => inList([x], h)));
  for (const x of gone) console.log(`  이제 없는 줄(tools/text-cut-list.mjs 에서 지우세요): ${x.file} ${x.has ?? ""}`);
  console.log(`글 자르기 검사 통과(코드 파일 ${files.length}개 · 그대로 둠 ${n("그대로 둠")}곳 · 아직 ${n("아직")}곳)`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--self")) self(); else if (process.argv.includes("--list")) list(); else main();
}
