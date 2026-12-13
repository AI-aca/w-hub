#!/usr/bin/env node
// 품질 점수표(docs/품질_기준.md)의 '기계가 채울 수 있는 칸' 사실표. 검수 워커가 여섯 곳(구조·화면 기준 검사, 기준선 3종, 기능 닿음률,
// 화면 시험 결과·흔들림, 화면 자동 감사)을 손으로 모으던 일을 한 번에 한다. 점수는 매기지 않는다 — 사실과 근거 파일만 적고, 판단 몫은 AI 검수자에게 남긴다.
//   node tools/quality-facts.mjs                      전체 사실표(마크다운)
//   node tools/quality-facts.mjs --area naesin        한 영역만(naesin|mock|class|admission|students|admin|home)
//   node tools/quality-facts.mjs --e2e <결과.json> --uiux <폴더>   화면 시험 결과·화면 감사 폴더를 따로 줄 때(기본 test-results/…)
//   node tools/quality-facts.mjs --json               기계가 읽는 JSON
//   node tools/quality-facts.mjs --out <파일>         파일로 쓰기(.json 이면 JSON)
//   node tools/quality-facts.mjs --no-run             검사(arch-check·ui-check)를 다시 돌리지 않고 파일만 읽기(빠름)
//   node tools/quality-facts.mjs --since <git 참조>   기준선·표본 수를 비교할 기준(기본 origin/redesign, 없으면 비교 생략)
// 없는 파일(시험을 아직 안 돌림 등)은 오류로 멈추지 않고 '미실행 (파일 없음)'으로 적는다(품질_기준 1절: 확인 못 한 것은 확인 못 함으로).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { reachReport, legacy } from "./ui-reach.mjs";
import { pnMask } from "./arch-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const AREA = opt("--area", "");
const E2E = opt("--e2e", "test-results/e2e-results.json");
const UIUX = opt("--uiux", "test-results/shots/uiux");
const FLAKY = opt("--flaky", "test-results/flaky.json");
const OUT = opt("--out", "");
const SINCE = opt("--since", "origin/redesign");
const RUN = !argv.includes("--no-run");
const NONE = "미실행 (파일 없음)";

/** 영역: 옛 기능(legacy.to) · 서버 동작 영역(actions.area) · 화면 시험 파일 · 화면 감사 화면 번호(uiux.spec SCREENS key) · 원본 대조표 이름 */
const AREAS = {
  naesin: { name: "내신(성적·기출 분석)", to: /^내신/, act: ["scores_naesin", "analysis"], spec: /^(naesin|analysis|paper)/, screen: /^(4\d|5\d|72|73)_/, doc: /내신/ },
  mock: { name: "모의고사", to: /^모의고사/, act: ["scores_mock"], spec: /^mock/, screen: /^3\d_/, doc: /모의고사/ },
  class: { name: "실전특강", to: /^실전특강/, act: ["class", "scores_weekly"], spec: /^(class|weekly)/, screen: /^[12]\d[a-z]?_/, doc: /실전특강|영재학교반/ },
  admission: { name: "입시", to: /입시|온라인 진단/, act: ["admission"], spec: /^admission/, screen: /^8\d_/, doc: /입시|진단/ },
  students: { name: "학생", to: /^학생/, act: ["students"], spec: /^students/, screen: /^(0[2-6]|71)_/, doc: /학생/ },
  admin: { name: "관리·로그인", to: /^core/, act: ["admin", "core"], spec: /^(privacy|session_end|shell)/, screen: /^(6\d|74)_/, doc: /관리/ },
  home: { name: "홈", to: /^홈/, act: ["core"], spec: /^(shell|look|top_narrow)/, screen: /^(01|70)_/, doc: /홈/ },
};
if (AREA && !AREAS[AREA]) { console.error(`--area 는 ${Object.keys(AREAS).join("|")} 중 하나`); process.exit(2); }
const A = AREAS[AREA];

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const rel = (p) => relative(ROOT, p).split(sep).join("/");
const abs = (p) => (/^[A-Za-z]:|^\//.test(p) ? p : join(ROOT, p));
const readJson = (p) => { try { return existsSync(abs(p)) ? JSON.parse(readFileSync(abs(p), "utf8")) : null; } catch (e) { return { 읽기오류: String(e.message ?? e) }; } };
const git = (...a) => { const r = spawnSync("git", ["-C", ROOT, ...a], { encoding: "utf8" }); return r.status === 0 ? r.stdout : null; };
const gitJson = (ref, p) => { const s = git("show", `${ref}:${p}`); try { return s ? JSON.parse(s) : null; } catch { return null; } };
const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");
const sum = (o) => Object.values(o ?? {}).reduce((a, v) => a + (typeof v === "number" ? v : sum(v)), 0);

// ── 1. 정적 검사(구조·화면 기준)와 표본 수 ─────────────────────────────────────────
function runTool(args) {
  if (!RUN) return { ran: false, ok: null, last: "미실행 (--no-run)" };
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  const lines = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").map((l) => l.trim()).filter(Boolean);
  return { ran: true, ok: r.status === 0, last: lines.at(-1) ?? "", errors: lines.filter((l) => l.startsWith("✗")).length };
}
const uiSelfCount = (src) => (src ?? "").split("if (process.argv.includes(\"--self\"))")[1]?.split("let bad = 0")[0]?.match(/\["(?:a|web\/src[^"]*)\.(?:ts|css)",/g)?.length ?? null;
const strictCount = (src) => (src ?? "").match(/export const STRICT = new Set\(\[([^\]]*)\]/)?.[1].match(/"[^"]+"/g)?.length ?? null;
const read = (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : null);
const STRICT = new Set(((read("tests/e2e/uiux_audit.ts") ?? "").match(/export const STRICT = new Set\(\[([^\]]*)\]/)?.[1].match(/"[^"]+"/g) ?? []).map((s) => s.slice(1, -1)));

function samples(ref) {
  const at = (p) => (ref ? git("show", `${ref}:${p}`) : read(p));
  const archList = ref ? (git("ls-tree", "-r", "--name-only", ref, "tools/arch-samples") ?? "").split("\n").filter(Boolean)
    : walk(join(ROOT, "tools/arch-samples")).map(rel);
  if (ref && !archList.length) return null;
  const ok = archList.filter((f) => basename(f).startsWith("ok.")).length;
  return { arch_bad: archList.length - ok, arch_ok: ok, ui_self: uiSelfCount(at("tools/ui-check.mjs")), uiux_strict_rules: strictCount(at("tests/e2e/uiux_audit.ts")) };
}

// ── 2. 기준선 3종 ────────────────────────────────────────────────────────────
const fm = JSON.parse(readFileSync(join(ROOT, "docs/feature-map.json"), "utf8"));
const actArea = new Map(fm.actions.map((a) => [a.action, a.area]));
function baselines(get) {
  const ui = get("tools/ui-baseline.json"), ux = get("tests/e2e/uiux_baseline.json"), race = get("tests/server/race_map.json");
  if (!ui && !ux && !race) return null;
  const uxKeys = Object.keys(ux ?? {}).filter((k) => !A || A.screen.test(k));
  return {
    ui_color: ui ? sum(ui.color) : null, ui_color_files: ui ? Object.keys(ui.color ?? {}).length : null, ui_word: ui ? sum(ui.word) : null,
    uiux: ux ? uxKeys.reduce((a, k) => a + ux[k].length, 0) : null, uiux_screens: ux ? uxKeys.length : null,
    race_missing_cap: race?.["아직없음_기준선"] ?? null,
  };
}

// ── 3. 동시 저장 시험 커버율 ───────────────────────────────────────────────────
function raceCover() {
  const m = readJson("tests/server/race_map.json");
  if (!m) return null;
  const all = Object.entries(m["저장"] ?? {});
  const pick = A ? all.filter(([a]) => A.act.includes(actArea.get(a))) : all;
  const has = pick.filter(([, v]) => v === "있음").length;
  return { total: pick.length, has, rate: pct(has, pick.length), missing: pick.filter(([, v]) => v !== "있음").map(([a]) => a).sort(),
    all_total: all.length, all_has: all.filter(([, v]) => v === "있음").length, cap: m["아직없음_기준선"] };
}

// ── 4. 옛 기능 닿음률(ui-reach 판정 그대로) ──────────────────────────────────────
const REACHED = ["그대로 있음", "그대로 있음(글자 찾음)", "합쳐짐·바뀜", "공통(로그인·관리)"];
function reach() {
  const rows = A ? legacy.filter((o) => A.to.test(o.to ?? "")) : legacy;
  const bySite = {};
  for (const o of rows) (bySite[o.site] ??= []).push(o);
  const one = (rs) => {
    const { count, items } = reachReport(rs);
    const n = (k) => count[k] ?? 0, reached = REACHED.reduce((a, k) => a + n(k), 0);
    const denom = rs.length - n("없앰(원장님 결정)") - n("뺌(이유 있음)");
    const clicks = items.map((x) => x.clicks).filter((x) => x !== "");
    return { total: rs.length, count, reached, denom, rate: pct(reached, denom), unreachable: n("화면에서 못 닿음"), todo: n("아직 없음(예정)"), check: n("확인 필요(코드에서 이름·글자 못 찾음)"),
      clicks_max: clicks.length ? Math.max(...clicks) : null, clicks_avg: clicks.length ? Math.round((clicks.reduce((a, b) => a + b, 0) / clicks.length) * 10) / 10 : null,
      unreachable_list: items.filter((x) => x.verdict === "화면에서 못 닿음").map((x) => `${x.site} · ${x.feature}`) };
  };
  return { all: one(rows), sites: Object.fromEntries(Object.entries(bySite).map(([s, rs]) => [s, one(rs)])) };
}

// ── 5. 화면 시험 결과 · 흔들림 · 화면 자동 감사 ─────────────────────────────────
function e2e() {
  const r = readJson(E2E);
  if (!r) return { missing: `${NONE}: ${E2E} — CI 산출물 evidence-<커밋> 또는 npm run verify 필요` };
  if (r.읽기오류) return { missing: `읽기 오류: ${r.읽기오류}` };
  const rows = [];
  const walkS = (s, file) => { for (const c of s.suites ?? []) walkS(c, c.file ?? file); for (const sp of s.specs ?? []) for (const t of sp.tests ?? []) rows.push({ file: basename(sp.file ?? file ?? ""), title: sp.title, status: t.status, ms: (t.results ?? []).reduce((a, x) => a + (x.duration ?? 0), 0) }); };
  for (const s of r.suites ?? []) walkS(s, s.file);
  const pick = A ? rows.filter((x) => A.spec.test(x.file)) : rows;
  const st = (k) => pick.filter((x) => x.status === k).length;
  const by = (re) => { const xs = rows.filter((x) => re.test(x.file)); return xs.length ? `${xs.filter((x) => x.status === "expected").length}/${xs.length} 통과${xs.some((x) => x.status === "flaky") ? " (흔들림 있음)" : ""}` : "시험 없음"; };
  const perf = rows.filter((x) => /_perf\.spec/.test(x.file) && (!A || A.spec.test(x.file))).map((x) => `${x.file} › ${x.title}: ${x.status} ${Math.round(x.ms / 100) / 10}초`);
  return { total: pick.length, passed: st("expected"), failed: st("unexpected"), flaky: st("flaky"), skipped: st("skipped"), flaky_list: pick.filter((x) => x.status === "flaky").map((x) => `${x.file} › ${x.title}`),
    failed_list: pick.filter((x) => x.status === "unexpected").map((x) => `${x.file} › ${x.title}`), by, perf, files: [...new Set(rows.map((x) => x.file))] };
}
function flaky() {
  const f = readJson(FLAKY);
  if (!f) return { missing: `${NONE}: ${FLAKY} — tools/flaky-report.mjs 가 만든다` };
  return { sha: f.sha ?? "", total: f.total, flaky: (f.flaky ?? []).length, failed: (f.failed ?? []).length };
}
function uiux() {
  const dir = abs(UIUX);
  const res = existsSync(dir) ? readdirSync(dir).filter((f) => /^결과_.+\.json$/.test(f)) : [];
  if (!res.length) return { missing: `${NONE}: ${UIUX}/결과_*.json — 화면 점검(uiux.spec.ts)을 돌려야 생긴다` };
  const rows = res.flatMap((f) => readJson(join(dir, f)) ?? []).filter((r) => !A || A.screen.test(r.screen));
  const rule = {}, width = {}, strict = [];
  for (const r of rows) for (const f of r.findings ?? []) {
    rule[f.rule] = (rule[f.rule] ?? 0) + 1;
    (width[r.width] ??= {})[f.rule] = (width[r.width][f.rule] ?? 0) + 1;
    if (STRICT.has(f.rule)) strict.push(`${r.screen} ${r.role} ${r.width}px :: ${f.rule} ${f.sig}`);
  }
  const now = readJson(join(dir, "위반_지금.json"));
  return { screens: new Set(rows.map((r) => r.screen)).size, runs: rows.length, rule, width, strict: [...new Set(strict)], now_total: now ? sum(Object.fromEntries(Object.entries(now).filter(([k]) => !A || A.screen.test(k)).map(([k, v]) => [k, v.length]))) : null };
}

// ── 모으기 ───────────────────────────────────────────────────────────────────
const sinceOk = git("rev-parse", "--verify", "--quiet", `${SINCE}^{commit}`) !== null;
const facts = {
  made: new Date().toISOString(), commit: (git("rev-parse", "--short", "HEAD") ?? "").trim() || "알 수 없음", area: AREA || "전체", area_name: A?.name ?? "전체",
  checks: { arch_self: runTool(["tools/arch-check.mjs", "--self"]), arch: runTool(["tools/arch-check.mjs"]), ui_self: runTool(["tools/ui-check.mjs", "--self"]), ui: runTool(["tools/ui-check.mjs"]) },
  samples: { now: samples(null), since: sinceOk ? samples(SINCE) : null },
  baselines: { now: baselines(readJson), since: sinceOk ? baselines((p) => gitJson(SINCE, p)) : null, ref: sinceOk ? SINCE : `비교 기준 없음(${SINCE} 를 찾지 못함)` },
  race: raceCover(), reach: reach(), e2e: e2e(), flaky: flaky(), uiux: uiux(),
};

// ── 판정 보조: 불합격 위험 · 영역 칸 사실 ───────────────────────────────────────
const { checks: C, e2e: E, uiux: U, reach: R, race: RC } = facts;
const ruleN = (...ks) => (U.missing ? null : ks.reduce((a, k) => a + (U.rule[k] ?? 0), 0));
const nOr = (v, unit = "건") => (v === null || v === undefined ? NONE : `${v}${unit}`);
const chk = (c) => (c.ok === null ? c.last : c.ok ? `통과 (${c.last})` : `실패 (${c.last})`);
const risk = [];
if (C.arch.ok === false) risk.push("구조 검사(arch-check) 실패");
if (C.ui.ok === false) risk.push("화면 기준 검사(ui-check) 실패");
if (C.arch_self.ok === false || C.ui_self.ok === false) risk.push("검사 표본(--self) 실패 — 규칙이 표본을 못 잡음");
if (!E.missing && E.failed > 0) risk.push(`화면 시험 실패 ${E.failed}건`);
if (!E.missing && E.flaky > 0) risk.push(`화면 시험 흔들림 ${E.flaky}건(통과로 치지 않음)`);
if (E.missing && !facts.flaky.missing && facts.flaky.failed > 0) risk.push(`흔들림 집계의 화면 시험 실패 ${facts.flaky.failed}건`);
if (E.missing && !facts.flaky.missing && facts.flaky.flaky > 0) risk.push(`흔들림 집계의 흔들림 ${facts.flaky.flaky}건(통과로 치지 않음)`);
if (!U.missing && U.strict.length) risk.push(`화면 감사 예외 0 규칙(STRICT) 위반 ${U.strict.length}건`);
if (R.all.unreachable > 0) risk.push(`옛 기능 '화면에서 못 닿음' ${R.all.unreachable}건`);
const unknown = [E.missing, U.missing, facts.flaky.missing, RUN ? null : "정적 검사 미실행(--no-run)"].filter(Boolean);
facts.risk = risk; facts.unknown = unknown;

const specs = (re) => (E.missing ? NONE : E.by(re));
const docs = (() => { try { return readdirSync(join(ROOT, "docs/인수인계")).filter((f) => /원본대조표/.test(f) && (!A || A.doc.test(f))); } catch { return []; } })();
const revertActs = fm.actions.filter((a) => /revert|undo|restore/i.test(a.action) && (!A || A.act.includes(a.area))).map((a) => a.action);
const widths = U.missing ? `화면 감사 ${NONE}` : Object.entries(U.width).map(([w, r]) => `${w}px: ${["가로_넘침", "표_카드밖", "표_겹침", "표_꺾임", "표_잘림", "짧은글_꺾임"].map((k) => `${k} ${r[k] ?? 0}`).join(" · ")}`).join(" / ") || "위반 0";
const TABLE = [
  ["A1", 10, "반자동", `대조 시험: ${specs(/(compare|golden|calc)/)} · 서버 대조 시험 파일 ${walk(join(ROOT, "tests/server")).map((f) => basename(f)).filter((f) => /(compare|golden|calc)/.test(f)).length}개(결과는 CI 서버 시험 단계)`, "원본 최신 커밋 해시 일치 · 계산식 누락 · '일부러 다름' 타당성"],
  ["A2", 5, "AI 판단", "대조 시험 제목 목록은 e2e 결과·tests/server 에 있음", "동점·반올림·빈 값·경계값이 대조에 빠짐없이 들었는지"],
  ["A3", 5, "AI 판단", "(기계 사실 없음)", "검수 워커가 개발자와 별개 자료로 직접 대조"],
  ["B1", 10, "기계 자동", `닿음률 ${R.all.rate} (닿음 ${R.all.reached} / 분모 ${R.all.denom} = 전체 ${R.all.total} − 없앰·뺌) · 확인 필요 ${R.all.check} · 예정 ${R.all.todo}`, "'확인 필요' 항목의 실제 화면 도달 확인(직접 시험)"],
  ["B2", 5, "기계 자동", `화면에서 못 닿음 ${R.all.unreachable}건 · 아직 없음(예정) ${R.all.todo}건 · 없앰 ${R.all.count["없앰(원장님 결정)"] ?? 0}건`, "'합쳐짐·바뀜' 사유가 원장님 의도와 맞는지"],
  ["C1", 6, "반자동", `서버 동작 ${fm.actions.filter((a) => !A || A.act.includes(a.area)).length}개 · 권한 시험: ${specs(/access|privacy/)}`, "계정별(선생님·관리자·원장·다른 센터·다른 작업공간) 빠진 경우"],
  ["C2", 4, "반자동", `섞임 시험 파일: ${["area_multi_test.ts", "naesin_access_test.ts"].filter((f) => existsSync(join(ROOT, "tests/server", f))).join(", ") || "없음"}(결과는 CI 서버 시험 단계)`, "응답에 다른 센터·작업공간 자료가 섞이는지 깊이 확인"],
  ["C3", 5, "반자동", `구조 검사(공개 버킷·저장소 정책·RLS·공개 금지 낱말) ${chk(C.arch)} · privacy: ${specs(/^privacy/)}`, "로그·오류 문구·파일 이름·바깥 AI 호출에 학생 정보가 나가는지"],
  ["D1", 4, "기계 자동", RC ? `동시 저장 시험 ${RC.has}/${RC.total} (${RC.rate}) · 아직 없음 ${RC.missing.length}건 · 전체 ${RC.all_has}/${RC.all_total} · 기준선 ${RC.cap} · 두 브라우저: ${specs(/two_browsers/)}` : NONE, "동시 시험이 실제 충돌 경로(버전 충돌·중복 생성)를 찌르는지"],
  ["D2", 3, "반자동", `session_end: ${specs(/^session_end/)}`, "쉬운 말 안내·입력값 보존·복구 길 화면 사진"],
  ["D3", 3, "반자동", E.missing ? NONE : E.perf.length ? E.perf.join(" / ") : "성능 시험 없음", "실제 최대 규모와 시험 규모가 같은지, 3초/1초"],
  ["D4", 3, "기계 자동", E.missing ? NONE : `전체 ${E.total} · 통과 ${E.passed} · 실패 ${E.failed} · 흔들림 ${E.flaky} · 건너뜀 ${E.skipped}${E.failed || E.flaky ? "" : " → 실패·흔들림 0"}`, "CI 실행 번호 대조"],
  ["D5", 2, "AI 판단", "(기계 사실 없음)", "코드를 일부러 틀리게 바꿨을 때 시험이 잡는지"],
  ["E1", 4, "반자동", `머리_제목·머리_경로·주_단추_하나 ${nOr(ruleN("머리_제목", "머리_경로", "주_단추_하나"))}`, "처음 보는 선생님 눈으로 화면 사진 판정"],
  ["E2", 3, "기계 자동", `화면 기준 검사 ${chk(C.ui)} · 낱말 기준선 ${facts.baselines.now?.ui_word ?? "-"}건 · 금지_문구 ${nOr(ruleN("금지_문구"))} · 영어_낱말 ${nOr(ruleN("영어_낱말"))}`, "용어의 자연스러움·문맥상 어색함"],
  ["E3", 3, "기계 자동", `색 기준선 ${facts.baselines.now?.ui_color ?? "-"}건 · 규격_높이·규격_글자 ${nOr(ruleN("규격_높이", "규격_글자"))} · 조건본문_중복 ${nOr(ruleN("조건본문_중복"))}`, "모양·동작 흐름 일치를 사진으로"],
  ["E4", 3, "반자동", `누르는 횟수(홈부터, ui-reach) 평균 ${R.all.clicks_avg ?? "-"} · 최대 ${R.all.clicks_max ?? "-"}`, "옛 사이트 대비 늘었는지"],
  ["E5", 3, "반자동", `browser-dialogs 등 구조 검사 ${chk(C.arch)} · 되돌리기 동작 ${revertActs.length}개${revertActs.length ? `(${revertActs.slice(0, 6).join(", ")}${revertActs.length > 6 ? " …" : ""})` : ""}`, "저장 상태 표시·떠날 때 경고·되돌리기 실제 화면"],
  ["E6", 2, "기계 자동", `${widths} · top_narrow: ${specs(/^top_narrow/)}`, "키보드만 입력·큰 글씨(150%)·사진 확인"],
  ["E7", 2, "기계 자동", `접근성 규칙 ${nOr(ruleN("입력칸_이름없음", "입력칸_안내글만", "단추_이름없음", "그림_설명없음", "id_중복", "제목_없음", "제목_여럿", "글자_대비부족", "누르는곳_24px미만"))}`, "남은 항목이 serious 이상인지"],
  ["F1", 5, "AI 판단", `마이그레이션 ${existsSync(join(ROOT, "supabase/migrations")) ? readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).length : 0}개`, "같은 정보 두 곳 저장·목록 밖 학생 기록"],
  ["F2", 5, "반자동", `공용 부품 규칙(grow()·tbox·filePick) 포함 화면 기준 검사 ${chk(C.ui)}`, "같은 일을 하는 표·창·저장 코드를 따로 만들었는지"],
  ["G1", 3, "기계 자동", `구조 검사 ${chk(C.arch)} · 표본 ${chk(C.arch_self)}`, "없음(완전 자동)"],
  ["G2", 2, "반자동", `원본 대조표 ${docs.length}개${docs.length ? `: ${docs.slice(0, 4).join(", ")}${docs.length > 4 ? " …" : ""}` : ""}`, "'일부러 다름'·'확인 못 한 것'이 빠짐없이 적혔는지"],
];
facts.table = TABLE.map(([id, max, kind, fact, ai]) => ({ id, max, kind, fact, ai }));

// ── 출력 ─────────────────────────────────────────────────────────────────────
const trend = (k, now, was) => `| ${k} | ${now ?? "-"} | ${was ?? "-"} | ${now !== null && now !== undefined && was !== null && was !== undefined ? (now - was > 0 ? `+${now - was}` : `${now - was}`) : "-"} |`;
function md() {
  const B = facts.baselines, S = facts.samples, esc = (s) => String(s).replace(/\|/g, "／");
  const L = [];
  L.push(`# 품질 기계 사실표 — ${facts.area_name}`, "", `만든 때 ${facts.made} · 커밋 ${facts.commit} · 영역 ${facts.area} · 점수는 매기지 않음(사실과 근거만, 판단은 검수자)`, "");
  L.push(risk.length ? `> **[불합격 위험]** ${risk.join(" · ")} (docs/품질_기준.md 4절 — 고친 뒤 다시 매긴다)` : "> 불합격 위험 신호 없음(기계가 보는 범위 안에서).");
  if (unknown.length) L.push(">", `> **확인 못 함**: ${unknown.join(" · ")}`);
  L.push("", "## 1. 검사·기준선·표본 수", "", "| 검사 | 결과 |", "|---|---|");
  for (const [k, c] of Object.entries(C)) L.push(`| ${k} | ${esc(chk(c))} |`);
  L.push("", `기준선 · 표본 수 추이 (비교: ${B.ref}) — 기준선은 줄어야, 표본·엄격 규칙은 늘어야 하네스가 자란다`, "", "| 항목 | 지금 | 비교 기준 | 차이 |", "|---|---|---|---|");
  const bn = B.now ?? {}, bs = B.since ?? {}, sn = S.now ?? {}, ss = S.since ?? {};
  L.push(trend("ui-baseline color(건)", bn.ui_color, bs.ui_color), trend("ui-baseline word(건)", bn.ui_word, bs.ui_word), trend(`uiux_baseline(건${A ? ", 이 영역 화면" : ""})`, bn.uiux, bs.uiux),
    trend("race_map 아직없음_기준선", bn.race_missing_cap, bs.race_missing_cap), trend("arch-samples 위반 표본", sn.arch_bad, ss.arch_bad), trend("arch-samples 정상 표본", sn.arch_ok, ss.arch_ok),
    trend("ui-check --self 표본", sn.ui_self, ss.ui_self), trend("uiux STRICT 규칙 수", sn.uiux_strict_rules, ss.uiux_strict_rules));
  L.push("", "## 2. 동시 저장 시험(race_map)", "");
  L.push(RC ? `${A ? `${A.name}: ` : ""}있음 ${RC.has}/${RC.total} (${RC.rate}) · 전체 ${RC.all_has}/${RC.all_total} (${pct(RC.all_has, RC.all_total)}) · 기준선 ${RC.cap}` : NONE);
  if (RC?.missing.length) L.push("", `아직 없음 ${RC.missing.length}건: ${RC.missing.join(", ")}`);
  L.push("", "## 3. 옛 기능 닿음률(ui-reach 판정)", "", "| 사이트 | 전체 | 닿음 | 닿음률(없앰·뺌 제외) | 화면에서 못 닿음 | 확인 필요 | 예정 |", "|---|---|---|---|---|---|---|");
  for (const [s, r] of [...Object.entries(R.sites), ["합계", R.all]]) L.push(`| ${esc(s)} | ${r.total} | ${r.reached} | ${r.rate} | ${r.unreachable} | ${r.check} | ${r.todo} |`);
  L.push("", R.all.unreachable ? `화면에서 못 닿음 ${R.all.unreachable}건: ${R.all.unreachable_list.map(esc).join(" / ")}` : "화면에서 못 닿음 0건.");
  L.push("", "## 4. 시험·흔들림·화면 감사", "");
  L.push(`- 화면 시험(${E2E}): ${E.missing ?? `전체 ${E.total} · 통과 ${E.passed} · 실패 ${E.failed} · 흔들림 ${E.flaky} · 건너뜀 ${E.skipped}`}`);
  if (!E.missing && E.flaky_list.length) L.push(`  - 흔들림: ${E.flaky_list.join(" / ")}`);
  if (!E.missing && E.failed_list.length) L.push(`  - 실패: ${E.failed_list.join(" / ")}`);
  L.push(`- 흔들림 집계(${FLAKY}): ${facts.flaky.missing ?? `흔들림 ${facts.flaky.flaky} · 실패 ${facts.flaky.failed} · 전체 ${facts.flaky.total}${facts.flaky.sha ? ` · 커밋 ${facts.flaky.sha.slice(0, 7)}` : ""}`}`);
  L.push(`- 화면 감사(${UIUX}): ${U.missing ?? `화면 ${U.screens}개 · 실행 ${U.runs}번 · STRICT 위반 ${U.strict.length}건 · 기준 대조용 위반(위반_지금.json) ${U.now_total ?? "-"}건`}`);
  if (!U.missing) { L.push(`  - 규칙별: ${Object.entries(U.rule).map(([k, v]) => `${k} ${v}`).join(" · ") || "0건"}`); for (const s of U.strict.slice(0, 20)) L.push(`  - STRICT: ${esc(s)}`); }
  L.push("", "## 5. 점수표 일곱 영역 — 기계가 채운 사실 (점수는 검수자가)", "", "| 칸 | 배점 | 나눔 | 기계 사실(근거) | 검수자 판단 몫 |", "|---|---|---|---|---|");
  for (const t of facts.table) L.push(`| ${t.id} | ${t.max} | ${t.kind} | ${esc(t.fact)} | ${esc(t.ai)} |`);
  L.push("", "9절 상용화 조건 근거 자리: 1 실서버(docs/진행/기록.json·tools/live-check) · 3 성능(D3) · 4 화면 감사(E6) · 6 빠짐 0(B2)는 위 사실을 근거로 붙이고, 2·5·7 은 검수자가 채운다.");
  L.push("", "## 검수 지적 되먹임(이번 검수에서 기계가 놓친 것)", "", "검수자가 기계 사실표 밖에서 찾은 지적은 아래 갈래 하나에 적고, 같은 지적이 두 번 나오지 않게 규칙 + 표본으로 옮긴다(표본 수가 1절 추이에 잡힌다).", "",
    "- [ ] 코드 규칙(tools/arch-check.mjs) → 규칙 + tools/arch-samples/ 위반 표본 1건 이상",
    "- [ ] 표현 규칙(tools/ui-check.mjs) → WORDS/BANS + --self 위반·정상 표본",
    "- [ ] 화면 DOM 규칙(tests/e2e/uiux_audit.ts) → 규칙 + uiux.spec.ts '검사 표본' 위반·정상 표본(0건이면 STRICT)",
    "- [ ] 동시성(tests/server/race_map.json) → race() 시험 + '있음'으로 바꾸고 아직없음_기준선 낮추기",
    "- [ ] 기계화 불가(사람 판단) → 왜 기계로 못 잡는지 한 줄", "");
  return L.join("\n");
}

const json = argv.includes("--json") || OUT.endsWith(".json");
// 공개 출력이므로 금지 낱말(옛 기준선 사이트 이름에 든 기관 이름 등)은 날글자로 내지 않는다 — 마크다운·JSON·--out 모두 같은 가리기(tools/arch-check.mjs pnMask)
const text = pnMask(json ? JSON.stringify(facts, (k, v) => (typeof v === "function" ? undefined : v), 2) : md());
if (OUT) { writeFileSync(abs(OUT), text + "\n"); console.log(`품질 사실표를 ${OUT} 에 썼습니다${risk.length ? ` — 불합격 위험 ${risk.length}건` : ""}.`); }
else console.log(text);
