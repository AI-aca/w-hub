#!/usr/bin/env node
// [새 통합 W-HUB] 진행 상황판을 만든다: 옛 7개 사이트의 기능(docs/feature-map.json 의 legacy)이 W-HUB 에서 어느 단계인지 센다.
//   node tools/status-board.mjs           docs/진행/진행상황판.md 를 새로 쓴다
//   node tools/status-board.mjs --check   새로 만든 내용이 파일과 다르면 실패(기능 지도·기록을 고치고 상황판을 안 고친 경우)
//   node tools/status-board.mjs --stdout  파일을 쓰지 않고 화면에 낸다
// 단계 근거는 저장소에서 기계적으로 확인되는 것만 쓴다(아래 STAGES 의 how). 손으로 세지 않는다.
// 실서버 배포·자료 옮기기·전환은 docs/진행/기록.json 에 적힌 것만 센다(그 파일을 고치는 사람이 how 에 확인 방법을 적는다).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pnMask } from "./arch-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = "docs/진행/진행상황판.md";
const REC = "docs/진행/기록.json";
const FM = "docs/feature-map.json";
const AREAS = "supabase/functions/api/areas";

const STAGES = [
  { id: "예정", how: "기능 지도에서 '예정'" },
  { id: "만드는 중", how: "기능 지도는 '예정'이지만 기록.json 의 in_progress 에 그 영역이 있음(브랜치 이름은 기록용 — GitHub 에 브랜치가 있는지는 보지 않는다. 결과가 저장소 내용만으로 정해지게)" },
  { id: "검수 통과", how: "main 의 기능 지도에서 '완료'(검수를 거쳐 main 에 합쳐짐). 그 기능이 쓰는 서버 기능이 있으면 서버 코드에 그 이름이 있어야 함" },
  { id: "배포됨", how: "기록.json 의 실서버 서버 판(커밋)과 화면 판(커밋) 두 곳의 기능 지도에서 모두 '완료'이고, 서버 기능이 있으면 실서버 판 서버 코드에도 있음" },
  { id: "자료 옮김", how: "배포됨 + 기록.json 의 data_copies 에 그 사이트의 옛 자료 옮기기 기록이 있음(1차 복사 포함)" },
  { id: "전환 끝", how: "기록.json 의 switchovers 에 그 사이트를 닫은 날이 있음" },
];
// 기능 지도에서 '없앰'(옮기지 않기로 한 옛 기능)은 단계에 넣지 않고 따로 센다. 비율의 분모에서도 뺀다.
const DROPPED = "없앰";
const FM_STATUS = new Set(["예정", "완료", DROPPED]);
// 공개 저장소: 상황판에는 기관·센터 이름을 내지 않는다. 작업공간 B 의 실제 이름은 기능 지도의 열쇠(site·to)와 맞추는 데만 쓴다.
// 아래 한 줄이 이 파일에서 그 이름이 나오는 유일한 줄이다(public-names 기준선 1줄). 마지막에 pnMask 로 한 번 더 가린다.
const WS_B = "연세";
const SITES = [
  ["2027 과학고", "과학고", ["과학고"]],
  ["외고국제고", "외고·국제고", ["외고"]],
  ["생기부 진단", "생기부분석", ["생기부 진단"]],
  ["모의고사", "모의고사", ["모의고사"]],
  ["내신(문항 분석·학생 성적)", "내신", ["내신"]],
  ["2028 영재학교반", "2028 영재학교반", ["2028win"]],
  [`${WS_B} 온라인 진단`, "작업공간 B 온라인 진단", [WS_B]],
  ["일일보고서(운영실 시트)", "일일보고서", ["일일보고서"]],
];
const AREA_NAME = { "core 로그인·관리": "로그인·관리(공통)" };
/** 영역 이름 표시: 기능 지도의 '작업공간 B 실제 이름 › …' 꼴은 '작업공간 B › …' 로 낸다(공개 저장소) */
const areaName = (to) => AREA_NAME[to] ?? to.replace(new RegExp(`^${WS_B}\\S* › `), "작업공간 B › ");
const siteName = (site) => SITES.find(([s]) => s === site)?.[1] ?? site;

const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
const tryGit = (...a) => { try { return git(...a); } catch { return null; } };
const readWork = (p) => readFileSync(join(ROOT, p), "utf8");
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const actionNames = (srcs) => new Set(srcs.flatMap((s) => [...s.matchAll(/name: "(\w+)"/g)].map((m) => m[1])));

/** 고칠 수 없는 입력이면 다른 숫자를 내지 않고 멈춘다(무엇이 없는지 쉬운 말로) */
function fail(msg) { console.error(`진행 상황판을 만들 수 없습니다: ${msg}`); process.exit(2); }

/** 커밋 하나의 기능 지도와 서버 기능 이름. 기록이 없으면 null, 기록은 있는데 이력에서 못 읽으면 멈춘다 */
function atCommit(commit, label) {
  if (!commit) return null;
  const fm = tryGit("show", `${commit}:${FM}`);
  const files = tryGit("ls-tree", "-r", "--name-only", commit, AREAS);
  if (!fm || files == null) fail(`기록.json 의 실서버 ${label} 판 커밋 ${commit.slice(0, 7)} 을(를) 이 저장소 이력에서 읽지 못했습니다. 이력이 얕거나(얕은 받기) 받아 오지 않은 커밋입니다 → 'git fetch --unshallow' 또는 'git fetch origin' 뒤 다시 돌리세요(CI 는 checkout fetch-depth: 0).`);
  const srcs = files.split("\n").filter(Boolean).map((f) => tryGit("show", `${commit}:${f}`) ?? "");
  return { fm: JSON.parse(fm), names: actionNames(srcs) };
}

/** 옛 기능 한 줄 → 그 기능을 대신하는 서버 기능(actions[].from 의 '사이트 기능이름', note 에 적힌 서버 기능 이름) */
function linker(fm) {
  const byKey = new Map();
  const all = new Set(fm.actions.map((a) => a.action));
  for (const a of fm.actions) for (const f of a.from ?? []) for (const [site, , prefixes] of SITES) for (const p of prefixes) {
    if (!f.startsWith(p + " ")) continue;
    // 괄호가 붙은 것('bootstrap(센터·학교 부분)', 'upsert(강사)')은 일부만 대신하므로 잇지 않는다
    const rest = f.slice(p.length + 1).trim();
    for (const n of new Set([rest, ...rest.split("/")].map((s) => s.trim()).filter(Boolean))) {
      const k = `${site}|${n}`;
      if (!byKey.has(k)) byKey.set(k, new Set());
      byKey.get(k).add(a.action);
    }
  }
  return (o) => {
    const name = o.feature.slice(o.feature.indexOf(":") + 1);
    const got = new Set(byKey.get(`${o.site}|${name}`) ?? []);
    for (const w of String(o.note ?? "").match(/[A-Za-z]\w+/g) ?? []) if (all.has(w)) got.add(w);
    return [...got].sort();
  };
}

function build() {
  const fm = JSON.parse(readWork(FM));
  const rec = JSON.parse(readWork(REC));
  // 기록.json 에는 기관 이름을 적을 수 없어(공개 저장소) 상황판에 내는 이름(작업공간 B …)으로 적은 줄도 같은 사이트로 센다
  for (const x of [...(rec.data_copies ?? []), ...(rec.switchovers ?? [])]) x.site = SITES.find(([s, shown]) => x.site === s || x.site === shown)?.[0] ?? x.site;
  const head = { fm, names: actionNames(walk(join(ROOT, AREAS)).map((f) => readFileSync(f, "utf8"))) };
  const link = linker(fm);
  const testSrc = walk(join(ROOT, "tests")).filter((f) => /\.(ts|mjs|js)$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
  const tested = (a) => new RegExp(`["'\`]${a}["'\`]`).test(testSrc);
  const notes = [];
  const unknown = [];

  const srv = rec.deploys?.server, scr = rec.deploys?.screen, db = rec.deploys?.db;
  const atSrv = atCommit(srv?.commit, "서버"), atScr = atCommit(scr?.commit, "화면");
  for (const [label, d, at] of [["서버", srv, atSrv], ["화면", scr, atScr]]) {
    if (!d?.commit) unknown.push(`실서버 ${label} 판: 기록.json 에 없음 → '배포됨' 이상은 0으로 셈`);
    else if (tryGit("merge-base", "--is-ancestor", d.commit, "HEAD") == null) notes.push(`실서버 ${label} 판 ${d.commit.slice(0, 7)} 이(가) 지금 판의 조상이 아님 — 기록을 확인할 것`);
  }
  const doneAt = (at) => new Set((at?.fm.legacy ?? []).filter((o) => o.status === "완료").map((o) => `${o.site}|${o.feature}`));
  const doneSrv = doneAt(atSrv), doneScr = doneAt(atScr);
  const copied = new Set((rec.data_copies ?? []).map((c) => c.site));
  const closed = new Set((rec.switchovers ?? []).map((s) => s.site));
  const building = new Set();
  for (const p of rec.in_progress ?? []) building.add(p.to);
  const badStatus = fm.legacy.filter((o) => !FM_STATUS.has(o.status));
  if (badStatus.length) fail(`기능 지도 legacy 의 status 가 '예정'·'완료'·'없앰' 이 아닌 줄 ${badStatus.length}개(첫 줄: ${badStatus[0].site} ${badStatus[0].feature} → '${badStatus[0].status}')`);

  const rows = fm.legacy.map((o) => {
    const acts = link(o);
    const key = `${o.site}|${o.feature}`;
    const missHead = acts.filter((a) => !head.names.has(a));
    let st = "예정";
    if (o.status === DROPPED) st = DROPPED;
    else if (o.status === "완료") st = missHead.length ? "만드는 중" : "검수 통과";
    else if (building.has(o.to)) st = "만드는 중";
    if (o.status === "예정" && acts.length && !missHead.length) notes.push(`예정인데 서버 기능이 이미 있음: ${siteName(o.site)} ${o.feature} (${acts.join(", ")})`);
    if (o.status === "완료" && missHead.length) notes.push(`완료인데 서버 기능이 없음: ${siteName(o.site)} ${o.feature} (${missHead.join(", ")}) → '만드는 중'으로 셈`);
    if (st === "검수 통과" && doneSrv.has(key) && doneScr.has(key) && acts.every((a) => atSrv.names.has(a))) st = "배포됨";
    if (st === "배포됨" && copied.has(o.site)) st = "자료 옮김";
    if ((st === "배포됨" || st === "자료 옮김") && closed.has(o.site)) st = "전환 끝";
    return { ...o, st, acts, test: acts.some(tested) };
  });

  const newMig = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => /^\d{4}_.+\.sql$/.test(f) && f.slice(0, 4) > (db?.last_migration ?? "9999"));
  if (newMig.length) notes.push(`실서버에 아직 없는 DB 변경 ${newMig.length}개: ${newMig.join(", ")}`);
  if (atSrv) {
    const notDeployed = [...head.names].filter((n) => !atSrv.names.has(n)).sort();
    if (notDeployed.length) notes.push(`실서버에 아직 없는 서버 기능 ${notDeployed.length}개: ${notDeployed.join(", ")}`);
  }
  for (const c of rec.data_copies ?? []) if (/확인 못 함/.test(c.compare ?? "확인 못 함")) unknown.push(`${c.site} 자료 옮기기(${c.job}, ${c.date}): 원본과 값 대조 결과가 기록에 없음`);
  return { fm, rec, rows, notes, unknown };
}

const count = (rows) => Object.fromEntries([...STAGES.map((s) => s.id), DROPPED].map((id) => [id, rows.filter((r) => r.st === id).length]));
const pct = (n, d) => (d ? `${Math.round((n * 100) / d)}%` : "-");
const line = (cells) => `| ${cells.join(" | ")} |`;
const head = (cols) => [line(cols), line(cols.map(() => "---"))];
const statRow = (label, rs) => {
  const c = count(rs);
  const target = rs.length - c[DROPPED];
  const inW = target - c["예정"] - c["만드는 중"];
  return line([label, ...STAGES.map((s) => c[s.id] || "·"), c[DROPPED] || "·", rs.length, pct(inW, target)]);
};

function render({ fm, rec, rows, notes, unknown }) {
  const cols = ["", ...STAGES.map((s) => s.id), `(${DROPPED})`, "합", "W-HUB 에 들어온 비율"];
  const out = [];
  out.push("# [새 통합 W-HUB] 진행 상황판", "");
  out.push(`> 자동으로 만든 문서입니다. 손으로 고치지 않습니다. 다시 만들기: \`node tools/status-board.mjs\`.`);
  out.push(`> 기준: 기능 지도(\`${FM}\`)의 옛 기능 ${fm.legacy.length}개 + 실서버 기록(\`${REC}\`, ${rec.as_of} 기준).`);
  out.push("> 'W-HUB 에 들어온 비율' = 검수 통과 이상인 기능 ÷ (그 사이트 기능 전체 − 없앰). '(없앰)' = 기능 지도에서 옮기지 않기로 한 옛 기능(단계에 넣지 않음, 합에는 들어감). 버튼 하나·화면 하나가 1개입니다(크기가 다 같지는 않음).", "");

  out.push("## 1. 한눈에", "");
  out.push(...head(cols), statRow("**전체**", rows), "");
  out.push("단계는 왼쪽에서 오른쪽으로 갑니다: 예정 → 만드는 중 → 검수 통과 → 배포됨(실서버에 올라감) → 자료 옮김(옛 자료 복사) → 전환 끝(옛 사이트 닫음).", "");

  out.push("## 2. 사이트별", "");
  out.push(...head(cols));
  for (const [site, name] of SITES) out.push(statRow(name, rows.filter((r) => r.site === site)));
  const other = rows.filter((r) => !SITES.some(([s]) => s === r.site));
  if (other.length) out.push(statRow("(목록에 없는 사이트)", other));
  out.push("");

  out.push("## 3. 영역별 (W-HUB 어디로 옮기나)", "");
  out.push(...head(cols));
  for (const to of [...new Set(rows.map((r) => r.to))]) out.push(statRow(areaName(to), rows.filter((r) => r.to === to)));
  out.push("");

  out.push("## 4. 사이트를 닫기 전에 볼 숫자 (전환 점검표 `docs/진행/전환_점검표.md` 의 근거)", "");
  out.push(...head(["사이트", "아직 안 옮긴 기능(예정+만드는 중)", "서버 기능과 이어진 것 / 그중 시험 있음", "옛 자료 옮기기 기록", "원본과 대조", "남은 일", "닫은 날"]));
  for (const [site, name] of SITES) {
    const rs = rows.filter((r) => r.site === site);
    const c = count(rs);
    const linked = rs.filter((r) => r.acts.length && r.st !== DROPPED);
    const cp = (rec.data_copies ?? []).filter((x) => x.site === site);
    const sw = (rec.switchovers ?? []).find((x) => x.site === site);
    out.push(line([name, c["예정"] + c["만드는 중"], `${linked.length} / ${linked.filter((r) => r.test).length}`,
      cp.map((x) => `${x.job} ${x.round} ${x.date}`).join("<br>") || "없음",
      cp.map((x) => x.compare).join("<br>") || "-",
      cp.map((x) => [x.left, x.review_left ? `확인할 것 ${x.review_left}건` : ""].filter(Boolean).join(", ")).join("<br>") || "-",
      sw?.date ?? "아직"]));
  }
  out.push("");

  out.push("## 5. 실서버 기록 (기록.json 그대로)", "");
  const d = rec.deploys ?? {};
  out.push(...head(["무엇", "판", "날짜", "확인한 방법"]));
  out.push(line(["서버 기능", d.server?.commit?.slice(0, 7) ?? "없음", d.server?.date ?? "-", d.server?.how ?? "-"]));
  out.push(line(["DB", d.db?.last_migration ? `migration ${d.db.last_migration}까지` : "없음", d.db?.date ?? "-", d.db?.how ?? "-"]));
  out.push(line(["화면", d.screen?.commit?.slice(0, 7) ?? "없음", d.screen?.date ?? "-", d.screen?.how ?? "-"]));
  for (const x of rec.data_copies ?? []) out.push(line([`자료 옮기기: ${siteName(x.site)} (${x.job})`, `${x.round}${x.run_id ? `, 실행 ${x.run_id}` : ""}`, x.date, x.how]));
  out.push("");

  out.push("## 6. 단계를 어떻게 셌나", "");
  out.push(...head(["단계", "근거(저장소에서 기계적으로 확인)"]));
  for (const s of STAGES) out.push(line([s.id, s.how]));
  out.push(line([`(${DROPPED})`, "기능 지도에서 '없앰'. 단계·'아직 안 옮긴 기능'·비율 분모에 넣지 않는다"]));
  out.push("", "- 서버 기능 연결: 기능 지도 `actions` 의 `from`(예: '모의고사 cellSet')과 옛 기능 메모(`note`)에 적힌 서버 기능 이름으로 잇는다. 버튼·화면처럼 서버 기능이 없는 줄은 기능 지도 상태만 본다.");
  out.push("- 시험 있음: 이어진 서버 기능 이름이 `tests/` 파일에 글자 그대로 나오면 '시험 있음'으로 센다(시험 통과 여부는 CI 가 본다).", "");

  out.push("## 7. 맞춰 볼 것", "");
  out.push(...(notes.length ? [...new Set(notes)].map((n) => `- ${n}`) : ["- 없음"]), "");
  out.push("## 8. 확인 못 한 것", "");
  out.push(...(unknown.length ? unknown.map((n) => `- ${n}`) : ["- 없음"]), "");
  return out.join("\n");
}

// 공개 문서이므로 기능 지도 글(기능 이름·메모)에 금지 낱말이 섞여 들어와도 [가림:번호] 로 낸다(tools/arch-check.mjs public-names 와 같은 낱말)
const md = pnMask(render(build()));
const target = join(ROOT, OUT);
if (process.argv.includes("--stdout")) process.stdout.write(md);
else if (process.argv.includes("--check")) {
  const now = existsSync(target) ? readFileSync(target, "utf8").replace(/\r\n/g, "\n") : "";
  if (now !== md) { console.error(`진행 상황판이 기능 지도·기록과 다릅니다 → node tools/status-board.mjs 로 ${OUT} 를 다시 만들어 함께 올리세요.`); process.exit(1); }
  console.log("진행 상황판이 최신입니다.");
} else { writeFileSync(target, md); console.log(`${OUT} 를 새로 썼습니다.`); }
