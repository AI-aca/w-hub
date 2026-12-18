#!/usr/bin/env node
// 세부 점수표(항목 171) 대상 목록: 저장소에서 코드로 뽑는다(손으로 적지 않음). 결과 = <out>/targets.json(목록 전부) + 수.
//   서버 동작 = tests/server/score_server.ts --list(handler.ts 가 실제로 싣는 동작 전부와 정의 파일·입력 칸)
//   기능 지도 줄 = docs/feature-map.json 의 legacy 전부(status 글자는 근거로 쓰지 않음 — 수만 나눠 셈)
//   선생님 일 = 사용 안내(web/src/shell/guide/content.ts)의 GENERAL_BASE · GENERAL_BY_MENU · BY_MENU 일 전부(일꾼 제안 P2)
//   화면 메뉴 = menu.ts 정의의 메뉴 열쇠(측정과 따로). 화면 주소 = 화면 측정(tests/e2e/score_screens.spec.ts)이 계정마다 메뉴·왼쪽 목록을 눌러 모은 것 — 그 측정을 돌린 뒤에만 수가 나옴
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

const by = (xs, k) => Object.entries(xs.reduce((a, x) => ((a[x[k]] = (a[x[k]] ?? 0) + 1), a), {})).sort();
// 사용 안내에 없는 일이 기능 지도에 있는가(총괄 msg_7e04a641bf72 사) — 규칙은 일꾼 제안:
//   기능 지도 줄의 옮길 곳(to) 글에 메뉴 이름이나 메뉴 묶음 이름(web/src/shared/core/menu.ts MENUS · ADMIN_MENU 의 name · group)이 들어 있으면 그 메뉴로 본다.
//   그 메뉴들 가운데 사용 안내 일이 하나라도 있으면 '안내 있음', 메뉴를 못 찾거나 찾은 메뉴에 안내 일이 없으면 차이 줄.
//   줄 하나하나를 안내 일 하나하나와 잇는 근거(대응표)는 저장소에 없어 메뉴 단위까지만 본다.
const menuSrc = readFileSync(resolve(ROOT, "web/src/shared/core/menu.ts"), "utf8");
const menus = [...menuSrc.matchAll(/\{ key: "([a-z]+)", name: "([^"]+)"(?:, areas: \[[^\]]*\])?(?:, group: "([^"]+)")?/g)].map((m) => ({ key: m[1], name: m[2], group: m[3] ?? null }));
const taskMenus = new Set(tasks.map((t) => t.menu));
const menusOf = (to) => menus.filter((m) => to.includes(m.name) || (m.group && to.includes(m.group))).map((m) => m.key);
const gaps = legacy.map((x) => ({ ...x, menus: menusOf(x.to) })).filter((x) => !x.menus.some((k) => taskMenus.has(k)));
const byTo = Object.entries(legacy.reduce((a, x) => ((a[x.to] ??= { rows: 0, menus: menusOf(x.to) }).rows++, a), {})).map(([to, v]) => ({ to, rows: v.rows, menus: v.menus, guideTasks: tasks.filter((t) => v.menus.includes(t.menu)).length }));
// 기능 B1 잴 수단을 만드는 차례(총괄 msg_7e04a641bf72 자) — 사이트·메뉴(to)마다 줄 수, 줄이 많은 곳부터(차례 매김은 일꾼 제안)
const b1Order = { bySite: by(legacy, "site").map(([k, n]) => ({ site: k, rows: n })).sort((a, b) => b.rows - a.rows), byTo: [...byTo].sort((a, b) => b.rows - a.rows) };

// 화면 메뉴(측정과 따로 — 정의에서): web/src/shared/core/menu.ts 의 MENUS 와 ADMIN_MENU 열쇠(총괄 msg_f553881130bd 나: 대상은 측정이 아니라 정의에서).
//   메뉴 안 화면(왼쪽 목록 · 탭)의 정의는 영역 코드마다 흩어져 있어 아직 정의에서 뽑지 못함 — 그 부분은 화면 측정이 모은 주소(screens)뿐이라 '대상 = 잰 것'이 됨(기준 S.Z1.inner 가 잴 수단 없음으로 받음)
const adminKey = (/ADMIN_MENU: MenuDef = \{ key: "([a-z]+)"/.exec(menuSrc) ?? [])[1];
const screenMenus = [...menus.map((m) => m.key), ...(adminKey ? [adminKey] : [])];
// 화면 주소(측정 결과가 있을 때)
const scrPath = resolve(OUT, "screens_addr.json");
const screens = existsSync(scrPath) ? JSON.parse(readFileSync(scrPath, "utf8")) : null;

const counts = [
  { name: "서버 동작(handler 가 싣는 수)", n: acts.loaded, from: "handler.ts actionNames()" },
  { name: "서버 동작(가져오기 목록에서 찾은 수)", n: acts.targets.length, from: "handler.ts import → 모듈 default" },
  { name: "서버 동작 중 입력 칸을 찾은 것", n: acts.targets.filter((t) => t.fields.length).length, from: "정의 구간의 body.<칸>" },
  { name: "서버 동작 중 누구나(public)", n: acts.targets.filter((t) => t.who === "public").length, from: "who" },
  { name: "기능 지도 legacy 줄", n: legacy.length, from: "docs/feature-map.json legacy" },
  ...by(legacy, "status").map(([k, n]) => ({ name: `  └ status '${k}'(근거 아님, 나눠 셈만)`, n, from: "legacy.status" })),
  { name: "기능 지도 사이트 수", n: new Set(legacy.map((x) => x.site)).size, from: "legacy.site" },
  { name: "선생님 일(사용 안내)", n: tasks.length, from: "content.ts GENERAL_BASE·GENERAL_BY_MENU·BY_MENU" },
  { name: "기능 지도 줄 중 사용 안내 일이 있는 메뉴를 못 찾은 것(차이 줄, 규칙은 일꾼 제안)", n: gaps.length, from: "legacy.to ↔ menu.ts name·group ↔ content.ts 메뉴" },
  { name: "화면 메뉴(정의: menu.ts MENUS + ADMIN_MENU)", n: screenMenus.length, from: "web/src/shared/core/menu.ts" },
  { name: "화면 주소(계정 합친 것)", n: screens ? screens.addrs.length : null, from: screens ? `화면 측정 ${screens.at}` : "화면 측정을 아직 돌리지 않음" },
];
const out = { command: `WHUB_TEST_SLOT=<자리> node tools/score/targets.mjs <out>`, at: new Date().toISOString(), commit, counts, actions: acts.targets, legacy, tasks, gaps, byTo, b1Order, screenMenus, screens };
writeFileSync(resolve(OUT, "targets.json"), JSON.stringify(out, null, 1));
for (const c of counts) console.log(`${c.name}\t${c.n ?? "확인 못 함"}`);
