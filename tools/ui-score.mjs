#!/usr/bin/env node
// 화면 점수표(항목 117): npm run ui-score -- [이름=작업공간열쇠/주소꼬리 ...] [--out 폴더] [--widths 1707,390] [--seed] [--judge 판단.json] [--no-run] [--one]
//   1) 화면 시험 하나(tests/e2e/ui_score.spec.ts)로 고른 화면을 열어 그려진 화면의 계산된 값을 모은다(raw.json · 사진 shots/).
//   2) tools/ui-score-calc.mjs 로 화면 하나에 100점(기계 A~F·T) + 판단 칸(J1~J5, --judge 파일의 예/아니오 + 증거 사진)을 매겨 score.json · score.md 를 쓴다.
//   화면을 주지 않으면 홈 · 생기부 진단 목록 · 내신 성적 입력. --seed = 시험 DB 를 지우고 가상 자료를 넣음(자기 자리 DB 에서만, WHUB_TEST_SLOT 필요).
//   --no-run = 측정은 건너뛰고 out 의 raw.json 으로 다시 계산. 시험 DB·서버(serve.ts)·화면 서버는 화면 시험과 같게 띄워 둔다.
//   판단 파일 꼴: { "home@1707": { "J1": { "ok": true, "evidence": "사진 경로" }, ... }, ... }
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crossScreens, scoreScreen, toMd } from "./ui-score-calc.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const flag = (k) => args.includes(k);
const valued = new Set(["--out", "--widths", "--judge"]);
const screens = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1]));
const out = resolve(ROOT, opt("--out") ?? "test-results/ui-score");
mkdirSync(out, { recursive: true });

if (!flag("--no-run")) {
  const env = { ...process.env, UI_SCORE_OUT: out };
  if (screens.length) env.UI_SCORE_SCREENS = screens.join(",");
  if (opt("--widths")) env.UI_SCORE_WIDTHS = opt("--widths");
  if (flag("--seed")) Object.assign(env, { FRAME_SEED: "1", FRAME_ADM: "1" });
  if (flag("--one")) env.UI_SCORE_ONE = "1";
  const r = spawnSync(process.execPath, [resolve(ROOT, "tools/e2e.mjs"), "ui_score"], { cwd: ROOT, stdio: "inherit", env });
  if (r.status !== 0) { console.error("측정(화면 시험)이 실패했습니다. 위 출력을 보십시오."); process.exit(r.status ?? 1); }
}
const rawPath = resolve(out, "raw.json");
if (!existsSync(rawPath)) { console.error(`측정값이 없습니다: ${rawPath}`); process.exit(1); }
const raw = JSON.parse(readFileSync(rawPath, "utf8"));
const judge = opt("--judge") ? JSON.parse(readFileSync(resolve(opt("--judge")), "utf8")) : {};
const res = Object.entries(raw).map(([k, p]) => scoreScreen(k.split("@")[0], p, judge[k] ?? {}));
const cross = crossScreens(raw);
writeFileSync(resolve(out, "score.json"), JSON.stringify({ res, cross }, null, 1));
writeFileSync(resolve(out, "score.md"), toMd(res, cross));
for (const r of res) console.log(`${r.name}@${r.w}\t${r.total}점\t${r.verdict}\t${r.instant.join(" / ")}`);
if (cross.length) console.log(`화면끼리 견준 A 어긋남 ${cross.length}건`);
console.log(`결과: ${resolve(out, "score.md")}`);
process.exit(res.every((r) => r.verdict === "합격") ? 0 : 2);
