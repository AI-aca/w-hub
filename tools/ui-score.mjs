#!/usr/bin/env node
// 화면 점수표(항목 117): npm run ui-score -- [이름=작업공간열쇠/주소꼬리 ...] [--out 판들을 담는 폴더] [--widths 1707,390] [--seed] [--judge 판단.json] [--from 앞 판 폴더] [--seed-sql 저장소 밖 SQL] [--one]
//   1) 화면 시험 하나(tests/e2e/ui_score.spec.ts)로 고른 화면을 열어 그려진 화면의 계산된 값을 모은다(raw.json · 사진 shots/).
//   2) tools/ui-score-calc.mjs 로 화면 하나에 100점(기계 A~F·T) + 판단 칸(J1~J5, --judge 파일의 예/아니오 + 증거 사진)을 매겨 score.json · score.md 를 쓴다.
//   판마다 새 폴더(<out>/score-<날짜>-<시각>)를 만들고 덮어쓰지 않는다(원장님 12-19: 모든 점수의 산정 근거를 남김). 판 폴더에 남는 것:
//     raw.json(잰 값 전부) · score.json/score.md(어긋남 줄 전부: 선택자·잰 값·글자) · shots/ · parts/ · compare-*.png · meta.json(돌린 명령 · 커밋 · 작업 중 바뀐 파일과 그 지문 · 때 · 기준 숫자 · 화면 종류 · 없앤 이름 목록).
//   화면을 주지 않으면 홈 · 생기부 진단 목록 · 내신 성적 입력. --seed = 시험 DB 를 지우고 가상 자료를 넣음(자기 자리 DB 에서만, WHUB_TEST_SLOT 필요).
//   --seed-sql 파일 = --seed 때 시험 DB 에 더 넣을 SQL(저장소 밖 — 사진용 가짜 키 값·지어낸 지시문 등. {{wsA}} = 작업공간 A). meta 에 경로와 지문만 남김.
//   --from 앞판 = 측정은 건너뛰고 앞 판의 raw.json 으로 다시 계산(새 판 폴더에 raw 를 옮겨 적고 meta 에 출처를 적음).
//   판단 파일 꼴: { "home@1707": { "J1": { "ok": true, "evidence": "사진 경로" }, ... }, ... }
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crossScreens, JUDGE, RULE, scoreScreen, toMd } from "./ui-score-calc.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const flag = (k) => args.includes(k);
const valued = new Set(["--out", "--widths", "--judge", "--from", "--seed-sql"]);
const screens = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1]));
const base = resolve(ROOT, opt("--out") ?? "test-results/ui-score");
const now = new Date(), kst = new Date(now.getTime() + 9 * 3600_000).toISOString();
const stamp = `${kst.slice(0, 10).replace(/-/g, "")}-${kst.slice(11, 19).replace(/:/g, "")}`;
const out = resolve(base, `score-${stamp}`);
if (existsSync(out)) { console.error(`판 폴더가 이미 있습니다(덮어쓰지 않음): ${out}`); process.exit(1); }
mkdirSync(out, { recursive: true });
const git = (...a) => { try { return execFileSync("git", ["-c", "core.quotepath=false", ...a], { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return ""; } };
const readJson = (p) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"));
const kinds = readJson("docs/ui-score/화면종류.json").kinds;
const dirty = git("status", "--porcelain");
const meta = {
  time: `${kst.slice(0, 19)}+09:00`, command: `npm run ui-score -- ${args.join(" ")}`, commit: git("rev-parse", "HEAD"), branch: git("rev-parse", "--abbrev-ref", "HEAD"),
  dirty: dirty ? dirty.split("\n") : [], dirtyDiffSha256: dirty ? createHash("sha256").update(git("diff", "HEAD")).digest("hex") : "",
  rule: JSON.parse(JSON.stringify(RULE, (k, v) => (v instanceof RegExp ? String(v) : v))), judgeItems: JUDGE, kinds, gone: readJson("docs/ui-score/없앤이름.json").names,
  seedSql: opt("--seed-sql") ? { path: resolve(opt("--seed-sql")), sha256: createHash("sha256").update(readFileSync(resolve(opt("--seed-sql")))).digest("hex") } : null,
  measuredHere: !opt("--from"), from: opt("--from") ? resolve(opt("--from")) : "",
};
writeFileSync(resolve(out, "meta.json"), JSON.stringify(meta, null, 1));

if (opt("--from")) {
  const src = resolve(opt("--from"), "raw.json");
  if (!existsSync(src)) { console.error(`측정값이 없습니다: ${src}`); process.exit(1); }
  copyFileSync(src, resolve(out, "raw.json"));
} else {
  const env = { ...process.env, UI_SCORE_OUT: out, UI_SCORE_BASE: base };
  if (screens.length) env.UI_SCORE_SCREENS = screens.join(",");
  if (opt("--widths")) env.UI_SCORE_WIDTHS = opt("--widths");
  if (flag("--seed")) Object.assign(env, { FRAME_SEED: "1", FRAME_ADM: "1" });
  if (opt("--seed-sql")) env.FRAME_EXTRA_SQL = resolve(opt("--seed-sql"));
  if (flag("--one")) env.UI_SCORE_ONE = "1";
  if (flag("--kinds")) env.UI_SCORE_KINDS = "1"; // 계정 종류별 홈 1707 도(총괄 결정 msg_be2c5afd2fa6 6)
  const r = spawnSync(process.execPath, [resolve(ROOT, "tools/e2e.mjs"), "ui_score"], { cwd: ROOT, stdio: "inherit", env });
  if (r.status !== 0) { console.error("측정(화면 시험)이 실패했습니다. 위 출력을 보십시오."); process.exit(r.status ?? 1); }
}
// 실전특강 주소의 학기 번호(class/<학기>/화면)는 자료마다 달라 열쇠를 class/*/화면 으로도 찾는다(총괄 12-21)
const kindOfRoute = (r) => kinds[r] ?? kinds[r.replace(/^class\/[^/]+\//, "class/*/")] ?? "";
const raw = JSON.parse(readFileSync(resolve(out, "raw.json"), "utf8"));
const judge = opt("--judge") ? JSON.parse(readFileSync(resolve(opt("--judge")), "utf8")) : {};
const res = Object.entries(raw).map(([k, p]) => scoreScreen(k.split("@")[0], p, judge[k] ?? {}, kindOfRoute(p.route ?? "")));
const cross = crossScreens(raw);
writeFileSync(resolve(out, "score.json"), JSON.stringify({ meta, res, cross }, null, 1));
writeFileSync(resolve(out, "score.md"), `> 판: ${out}\n> 때 ${meta.time} · 커밋 ${meta.commit} (${meta.branch}) · 작업 중 바뀐 파일 ${meta.dirty.length}개(지문 ${meta.dirtyDiffSha256.slice(0, 12)}) · 명령 \`${meta.command}\`\n\n${toMd(res, cross)}`);
for (const r of res) console.log(`${r.name}@${r.w}\t${r.total}점\t${r.verdict}\t${r.instant.join(" / ")}`);
if (cross.length) console.log(`화면끼리 견준 A 어긋남 ${cross.length}건`);
console.log(`결과: ${resolve(out, "score.md")}`);
process.exit(res.every((r) => r.verdict === "합격") ? 0 : 2);
