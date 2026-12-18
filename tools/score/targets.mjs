#!/usr/bin/env node
// 세부 점수표(항목 171) 대상 목록: 저장소에서 코드로 뽑는다(손으로 적지 않음). 결과 = <out>/targets.json(목록 전부) + 수.
//   서버 동작 = tests/server/score_server.ts --list(handler.ts 가 실제로 싣는 동작 전부와 정의 파일·입력 칸)
//   기능 지도 줄 = docs/feature-map.json 의 legacy 전부(status 글자는 근거로 쓰지 않음 — 수만 나눠 셈)
//   선생님 일 = 사용 안내(web/src/shell/guide/content.ts)의 GENERAL_BASE · GENERAL_BY_MENU · BY_MENU 일 전부(일꾼 제안 P2)
//   화면 주소 = 화면 측정(tests/e2e/score_screens.spec.ts)이 계정마다 메뉴·왼쪽 목록을 눌러 모은 것 — 그 측정을 돌린 뒤에만 수가 나옴
//   돌리기: WHUB_TEST_SLOT=<자리> node tools/score/targets.mjs <out 폴더>   (서버 동작 목록에 시험 DB 환경이 필요)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = resolve(process.argv[2] ?? "");
if (!process.argv[2]) { console.error("out 폴더를 주세요"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

// 서버 동작
const listPath = resolve(OUT, "actions.json");
const deno = resolve(ROOT, "node_modules/deno/deno.exe");
const r = spawnSync("bash", ["-c", `source ../local/slot.sh && export PGHOST=localhost && "${deno.replace(/\\/g, "/")}" run -A score_server.ts "${listPath.replace(/\\/g, "/")}" --list`],
  { cwd: resolve(ROOT, "tests/server"), encoding: "utf8", env: process.env });
if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
const acts = JSON.parse(readFileSync(listPath, "utf8"));

// 기능 지도
const fm = JSON.parse(readFileSync(resolve(ROOT, "docs/feature-map.json"), "utf8"));
const legacy = fm.legacy.map((x, i) => ({ i, site: x.site, feature: x.feature, to: x.to, status: x.status, note: x.note ?? "" }));

// 선생님 일(사용 안내) — content.ts 를 묶어 불러 씀
const bundle = resolve(OUT, "guide_content.mjs");
execFileSync(process.execPath, [resolve(ROOT, "node_modules/esbuild/bin/esbuild"), resolve(ROOT, "web/src/shell/guide/content.ts"), "--bundle", "--format=esm", "--platform=node", `--outfile=${bundle}`, "--log-level=error"], { cwd: ROOT });
const g = await import(pathToFileURL(bundle).href);
const tasks = [
  ...g.GENERAL_BASE.map((t) => ({ menu: "(공통)", t })),
  ...Object.entries(g.GENERAL_BY_MENU).flatMap(([k, ts]) => ts.map((t) => ({ menu: k, t }))),
  ...Object.entries(g.BY_MENU).flatMap(([k, m]) => m.tasks.map((t) => ({ menu: k, t }))),
].map(({ menu, t }) => ({ menu, id: t.id, title: t.title, steps: t.steps.length, need: t.need ?? null, owner: !!t.owner, ws: t.ws ?? null, first: t.steps[0] ? g.uiNames(t.steps[0].text ?? "") : [] }));

// 화면 주소(측정 결과가 있을 때)
const scrPath = resolve(OUT, "screens_addr.json");
const screens = existsSync(scrPath) ? JSON.parse(readFileSync(scrPath, "utf8")) : null;

const by = (xs, k) => Object.entries(xs.reduce((a, x) => ((a[x[k]] = (a[x[k]] ?? 0) + 1), a), {})).sort();
const counts = [
  { name: "서버 동작(handler 가 싣는 수)", n: acts.loaded, from: "handler.ts actionNames()" },
  { name: "서버 동작(가져오기 목록에서 찾은 수)", n: acts.targets.length, from: "handler.ts import → 모듈 default" },
  { name: "서버 동작 중 입력 칸을 찾은 것", n: acts.targets.filter((t) => t.fields.length).length, from: "정의 구간의 body.<칸>" },
  { name: "서버 동작 중 누구나(public)", n: acts.targets.filter((t) => t.who === "public").length, from: "who" },
  { name: "기능 지도 legacy 줄", n: legacy.length, from: "docs/feature-map.json legacy" },
  ...by(legacy, "status").map(([k, n]) => ({ name: `  └ status '${k}'(근거 아님, 나눠 셈만)`, n, from: "legacy.status" })),
  { name: "기능 지도 사이트 수", n: new Set(legacy.map((x) => x.site)).size, from: "legacy.site" },
  { name: "선생님 일(사용 안내)", n: tasks.length, from: "content.ts GENERAL_BASE·GENERAL_BY_MENU·BY_MENU" },
  { name: "화면 주소(계정 합친 것)", n: screens ? screens.addrs.length : null, from: screens ? `화면 측정 ${screens.at}` : "화면 측정을 아직 돌리지 않음" },
];
const out = { command: `WHUB_TEST_SLOT=<자리> node tools/score/targets.mjs <out>`, at: new Date().toISOString(), commit, counts, actions: acts.targets, legacy, tasks, screens };
writeFileSync(resolve(OUT, "targets.json"), JSON.stringify(out, null, 1));
for (const c of counts) console.log(`${c.name}\t${c.n ?? "확인 못 함"}`);
