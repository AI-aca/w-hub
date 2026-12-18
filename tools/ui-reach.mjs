#!/usr/bin/env node
// 기능 손실 점검표 만들기(docs/화면_기준.md 0장 기준 ④): 옛 사이트 기능(docs/feature-map.json legacy)마다
//   '그대로 있음 / 합쳐짐·바뀜 / 뺌(이유 있음) / 없앰(원장님 결정) / 아직 없음(예정) / 화면에서 못 닿음' 과 닿는 화면·누르는 횟수·코드 위치를 표로 낸다.
//   node tools/ui-reach.mjs [사이트 이름 …]  > 표.md      (사이트를 안 주면 화면이 이미 있는 세 사이트: 모의고사 · 내신 · 2028 영재학교반)
// 판정 방법(자동, 사람이 다시 볼 것):
//   - 비고(note)에 서버 액션 이름이 있으면 그 액션을 부르는 web/src 파일을 찾고, 파일 → 화면(SCREEN 표)으로 바꾼다. 부르는 곳이 없으면 '화면에서 못 닿음'.
//   - 비고에 '대신'·'대체'·'바꿈'·'로 바꿔'·'한 곳' 이 있으면 '합쳐짐·바뀜'(먼저 봄), 그 밖에 '만들지 않음'·'두지 않음' 이면 '뺌(이유 있음)'.
//   - 누르는 횟수 = 홈에서 위 메뉴(1) + 왼쪽 항목·탭(1) + 그 화면의 단추(1) + 창 안 단추(+1). 같은 화면 안이면 단추 1번.
// 다른 도구에서 쓰기: import { judge, reachReport, legacy } from "./ui-reach.mjs" (tools/quality-facts.mjs 가 판정을 그대로 다시 쓴다). 불러오기만 하면 표를 찍지 않는다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const rel = (p) => relative(ROOT, p).split(sep).join("/");
const fm = JSON.parse(readFileSync(join(ROOT, "docs/feature-map.json"), "utf8"));
const src = walk(join(ROOT, "web/src")).filter((f) => f.endsWith(".ts")).map((f) => [rel(f), readFileSync(f, "utf8")]);

/** 파일 → 화면 이름 · 홈에서 그 화면까지 누르는 횟수(메뉴 + 왼쪽/탭). 화면 파일을 새로 만들면 여기에 한 줄 더한다. */
const SCREEN = {
  "web/src/main.ts": ["로그인(공통)", 0], "web/src/areas/home/view.ts": ["홈", 0],
  "web/src/areas/admin/view.ts": ["관리(원장)", 2],
  "web/src/areas/students/view.ts": ["학생", 1], "web/src/areas/students/tracks.ts": ["학생 › 기본 정보 › 구분", 2],
  "web/src/areas/class/state.ts": ["실전특강(모든 화면)", 1], "web/src/areas/class/cond.ts": ["실전특강(조건 줄: 과정·학기)", 1],
  "web/src/areas/class/overview.ts": ["실전특강 › 수업 진행 현황", 1],
  "web/src/areas/class/timetable.ts": ["실전특강 › 시간표", 2], "web/src/areas/class/plan.ts": ["실전특강 › 진도", 2],
  "web/src/areas/class/weekly.ts": ["실전특강 › 성적 입력", 2], "web/src/areas/class/status.ts": ["실전특강 › 미입력 현황", 2],
  "web/src/areas/class/dash.ts": ["실전특강 › 평가 대시보드", 2], "web/src/areas/class/mocksheet.ts": ["실전특강 › 실전특강 성적표", 2],
  "web/src/areas/class/mockread.ts": ["실전특강 › 평가 대시보드·학생 리포트(모의고사 보기)", 2],
  "web/src/areas/class/report.ts": ["실전특강 › 학생 리포트", 2], "web/src/areas/class/focus.ts": ["실전특강 › 집중관리", 2],
  "web/src/areas/class/followup.ts": ["실전특강 › 집중관리(조치 기록)", 2], "web/src/areas/class/alerts.ts": ["실전특강 › 과목 경보", 2],
  "web/src/areas/class/rules.ts": ["실전특강 › 실전특강 설정 › 평가·경보 기준", 3], "web/src/areas/class/roster.ts": ["실전특강 › 학생·반편성", 2],
  "web/src/areas/class/setup.ts": ["실전특강 › 실전특강 설정 › 과정·반", 2],
  "web/src/areas/scores/state.ts": ["모의고사(모든 화면)", 1], "web/src/areas/scores/view.ts": ["모의고사 › 새 시험 만들기(머리 주 단추)", 1],
  "web/src/areas/scores/input.ts": ["모의고사 › 성적 입력", 1], "web/src/areas/scores/results.ts": ["모의고사 › 종합성적·순위별 정리", 2],
  "web/src/areas/scores/report.ts": ["모의고사 › 성적표", 2], "web/src/areas/scores/trend.ts": ["모의고사 › 학생별 성적 추이", 2],
  "web/src/areas/scores/manage.ts": ["모의고사 › 시험 목록·만들기", 2], "web/src/areas/scores/settings.ts": ["모의고사 › 모의고사 설정", 2],
  "web/src/areas/scores/log.ts": ["모의고사 › 바뀐 내역", 2],
  "web/src/shell/naesin.ts": ["내신(조건 줄: 센터·학년도·과목·학교·학년·시험)", 1],
  "web/src/areas/scores/naesin/state.ts": ["내신 › 성적(모든 화면)", 1], "web/src/areas/scores/naesin/save.ts": ["내신 › 성적 입력", 1],
  "web/src/areas/scores/naesin/pick.ts": ["내신 › 성적 입력(이름 고르기)", 1], "web/src/areas/scores/naesin/results.ts": ["내신 › 성적 통계·학교별·학생별 추이", 2],
  "web/src/areas/scores/naesin/log.ts": ["내신 › 성적 입력 › 바뀐 내역", 2], "web/src/areas/scores/naesin/honor.ts": ["내신 › 우수자 명단", 2],
  "web/src/areas/analysis/state.ts": ["내신 › 기출 분석(모든 화면)", 2], "web/src/areas/analysis/editor.ts": ["내신 › 기출 분석 › 문항 입력", 2],
  "web/src/areas/analysis/import.ts": ["내신 › 기출 분석 › 내신 설정 › 가져오기", 2], "web/src/areas/analysis/report.ts": ["내신 › 기출 분석 › 문항 리포트", 2],
  "web/src/areas/analysis/settings.ts": ["내신 › 기출 분석 › 내신 설정", 2], "web/src/areas/analysis/spell.ts": ["내신 › 기출 분석 › 문항 입력 › 존칭·오타", 2],
  "web/src/areas/analysis/stats.ts": ["내신 › 기출 분석 › 출제 통계·기출 시험 목록", 2],
};
const actions = fm.actions.map((a) => a.action);
const callers = (a) => src.filter(([, s]) => new RegExp(`["'\`]${a}["'\`]`).test(s)).map(([f]) => f);
const esc = (s) => String(s ?? "").replace(/\|/g, "／").replace(/\n/g, " ");

/** 옛 기능 한 줄의 판정: 판정 · 닿는 화면 · 누르는 횟수(홈부터) · 코드 파일 */
export function judge(o) {
  const note = o.note ?? "";
  const acts = actions.filter((a) => new RegExp(`(^|[^A-Za-z])${a}([^A-Za-z]|$)`).test(note));
  // 액션 이름이 없으면 옛 단추·화면 글자(… 앞뒤 조각 중 가장 긴 것, 3글자 이상)를 web/src 에서 찾는다
  const label = (o.feature.split(":").slice(1).join(":").split(/…|\.\.\.|`|\$\{/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0] ?? "");
  const byText = !acts.length && label.length >= 3 ? src.filter(([, s]) => s.includes(label)).map(([f]) => f) : [];
  const files = [...new Set([...acts.flatMap(callers), ...byText])];
  const where = [...new Set(files.map((f) => SCREEN[f]?.[0] ?? f))];
  const clicks = files.length ? Math.min(...files.map((f) => (SCREEN[f]?.[1] ?? 2) + 1)) : "";
  let verdict;
  if (o.status === "없앰") verdict = "없앰(원장님 결정)";
  else if (o.status !== "완료") verdict = "아직 없음(예정)";
  else if (/대신|대체|바꿈|로 바꿔|한 곳|합침/.test(note)) verdict = "합쳐짐·바뀜";
  else if (/만들지 않음|두지 않음/.test(note)) verdict = "뺌(이유 있음)";
  else if (acts.length && !files.length) verdict = "화면에서 못 닿음";
  else if (acts.length) verdict = "그대로 있음";
  else if (byText.length) verdict = "그대로 있음(글자 찾음)";
  else verdict = o.to?.startsWith("core") ? "공통(로그인·관리)" : "확인 필요(코드에서 이름·글자 못 찾음)";
  return { verdict, where, clicks, files };
}
/** 옛 기능 여러 줄 → 판정별 개수(count) · 표 줄(lines) · 줄마다 판정(items) */
export function reachReport(rows) {
  const count = {}, lines = [], items = [];
  for (const o of rows) {
    const j = judge(o);
    count[j.verdict] = (count[j.verdict] ?? 0) + 1;
    items.push({ ...o, ...j });
    lines.push(`| ${esc(o.site)} | ${esc(o.feature)} | ${j.verdict} | ${esc(j.where.join(", "))} | ${j.clicks} | ${esc(j.files.map((f) => f.replace("web/src/", "")).join(", "))} | ${esc(o.note ?? "").slice(0, 140)} |`);
  }
  return { count, lines, items };
}
export const legacy = fm.legacy;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sites = process.argv.slice(2).length ? process.argv.slice(2) : ["모의고사", "내신(문항 분석·학생 성적)", "2028 영재학교반"];
  const rows = fm.legacy.filter((o) => sites.includes(o.site));
  const { count, lines } = reachReport(rows);
  console.log(`기능 ${rows.length}개 (${sites.join(" · ")}) — ` + Object.entries(count).map(([k, v]) => `${k} ${v}`).join(" · ") + "\n");
  console.log("| 사이트 | 옛 기능 | 판정 | 닿는 화면 | 누르는 횟수(홈부터) | 코드 위치 | feature-map 비고 |\n|---|---|---|---|---|---|---|");
  console.log(lines.join("\n"));
}
