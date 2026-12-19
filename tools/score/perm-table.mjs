// 서버 권한 표(항목 171 — 총괄 msg_cc23168edcd3): 서버 동작 × 계정 8가지의 '막혀야 함 / 열려야 함'.
//   첫 벌은 서버 코드의 권한 선언(defineAction 의 who)에서 뽑는다. 코드에서 뽑은 값을 정답으로 치지 않으므로,
//   동작마다 문서(docs/내신화면_서버.md · docs/학생화면_탭_조회.md 의 권한 칸)와 대어 다른 곳을 따로 적는다.
//   docs/품질_기준.md C1 은 계정 다섯(선생님·관리자·원장·다른 센터·다른 작업공간)으로 직접 부르라는 글만 있고 동작별 권한 글은 없다.
//   돌리기: node tools/score/perm-table.mjs <targets.json>  (targets.json = WHUB_TEST_SLOT=<자리> node tools/score/targets.mjs <out>)
//   만드는 것: docs/점수/권한표.json · docs/점수/권한표.md (덮어씀 — 같은 targets 면 같은 결과)
//   표를 도는 검사: tests/server/perm_table_test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const src = process.argv[2];
if (!src) { console.error("targets.json 을 주세요: node tools/score/perm-table.mjs <targets.json>"); process.exit(2); }
const tg = JSON.parse(readFileSync(src, "utf8"));
const API = resolve(ROOT, "supabase/functions/api");

/** 계정(열). 모두 작업공간 A 로 부른다(다른 작업공간 계정만 자기 작업공간 B 권한). 영역 권한은 그 동작의 영역 전부에 줌 */
const COLS = [
  { id: "own", label: "원장", rank: 4 },
  { id: "adm", label: "관리자(모든 센터)", rank: 3 },
  { id: "ed", label: "입력(모든 센터)", rank: 2 },
  { id: "vw", label: "열람(모든 센터)", rank: 1 },
  { id: "none", label: "권한 없음(승인 · 영역 없음)", rank: 0 },
  { id: "pend", label: "승인 대기(세션을 쥔 채 대기로)", rank: -1 },
  { id: "oc", label: "다른 센터(관리 · 센터 2만)", rank: 3 },
  { id: "ows", label: "다른 작업공간(작업공간 B 관리)", rank: 0 },
];
const RANK = { viewer: 1, editor: 2, admin: 3 };
const WORD = { viewer: "열람", editor: "입력", admin: "관리" };

/** 묶음(총괄 msg_8c969eba5be7 차례): 1 = 작업공간 A 내신(내신 성적 · 기출 분석) · 학생, 2 = 실전특강(수업 · 성적 실전특강), 3 = 모의고사 */
//   6 = 작업공간 B 일일보고 · 7 = 작업공간 B 온라인 진단(진단 · 문제 은행) — 잴 때 작업공간은 B, 다른 작업공간 열은 작업공간 A 관리
//   5 = 관리 · 로그인(admin · brand · core — 원장 전용 · 로그인한 누구나 · 로그인 없이)
//   4 = 작업공간 A 입시(입시 동작 가운데 작업공간 B 에만 있는 것(onlyForeignAdm)을 뺀 것 — 그것은 작업공간 B 묶음에서)
const batchOf = (mod, s = "") => /^(naesin|analysis|students)\//.test(mod) ? 1 : /^(class|weekly)\//.test(mod) ? 2 : /^mock\//.test(mod) ? 3
  : /^admission\//.test(mod) ? (/onlyForeignAdm\(/.test(s) ? 8 : 4) : /^(admin|brand|core)\//.test(mod) ? 5
  : /^daily\//.test(mod) ? 6 : /^(diag|bank)\//.test(mod) ? 7 : 0;

// 영역이 센터를 쓰는지(core.workspace_areas.uses_centers — DB 선언, 마이그레이션의 넣는 줄에서 읽음). 쓰지 않는 영역은 계정에 센터를 고를 수 없다(areas/admin/actions.ts userSave)
const usesCenters = new Map();
for (const f of ["0001_core.sql", "0024_daily_report.sql"]) {
  for (const m of readFileSync(resolve(ROOT, "supabase/migrations", f), "utf8").matchAll(/\('(\w+)',\s*'(\w+)',\s*'[^']*',\s*\d+,\s*(true|false),\s*(true|false)\)/g)) usesCenters.set(`${m[1]}:${m[2]}`, m[4] === "true");
}
/** 그 동작의 영역 가운데 하나라도 작업공간 A 에서 센터를 쓰면 true(영역이 작업공간 A 에 없으면 B 를 봄) */
function areaUsesCenters(who) {
  const m = /^area:([^:]+):/.exec(who);
  if (!m) return null;
  return m[1].split("|").some((a) => usesCenters.get(`weiz:${a}`) ?? usesCenters.get(`yonsei:${a}`) ?? false);
}

// 코드: 정의 구간(그 파일의 name: "<동작>" 부터 다음 name: 까지)에 센터가 나오는가 — 센터 범위로 거르는 동작인지의 첫 벌(코드 글 찾기라 틀릴 수 있음)
const fileText = new Map();
function seg(name, path) {
  if (!path) return "";
  let t = fileText.get(path);
  if (t === undefined) { try { t = readFileSync(resolve(API, path), "utf8"); } catch { t = ""; } fileText.set(path, t); }
  const i = t.indexOf(`name: "${name}"`);
  if (i < 0) return "";
  const re = /name: "[a-z][a-zA-Z0-9]*"/g; re.lastIndex = i + 1;
  const n = re.exec(t);
  return t.slice(i, n ? n.index : t.length);
}
const CENTER_RE = /center|inCenters|loadOne|centerOk|access!?\.center_ids/;
// 같은 파일 안의 도움 함수가 센터로 거르면(예: student(r) → loadOne, saveSciTrack → loadOne) 그 함수를 부르는 동작도 센터 범위로 침 — 한 단계만
// 그 파일이 가져오는 파일(상대 경로 import, 한 단계)의 함수도 본다(예: areas/admission/students.ts → lib/admission_scope.ts admStudent)
const helperCache = new Map();
function helpersOf(path) {
  if (helperCache.has(path)) return helperCache.get(path);
  const names = new Set();
  const scan = (t) => {
    for (const m of t.matchAll(/(?:async )?function (\w+)\s*\(/g)) {
      const body = t.slice(m.index, t.indexOf("\n}", m.index) + 2);
      if (CENTER_RE.test(body)) names.add(m[1]);
    }
  };
  const t = fileText.get(path) ?? "";
  scan(t);
  for (const m of t.matchAll(/from "(\.\.?\/[^"]+\.ts)"/g)) {
    try { scan(readFileSync(resolve(API, dirname(path), m[1]), "utf8")); } catch { /* 못 읽는 파일은 건너뜀 */ }
  }
  helperCache.set(path, names);
  return names;
}
// 작업공간 A 전용: 정의 구간에 있거나, 같은 파일의 함수(한 단계)가 그것을 하고 정의 구간이 그 함수를 부르면
const WS_A_RE = /ws !== HOMEPAGE_WS|onlyWeizAdm\(/;
/** 작업공간 A 전용인지: { only } = 동작 전체, { path } = 조건 하나의 길만(그 조건으로 같은 파일 도움 함수에 넘기고 돌아옴 — 예 admProfileSave 의 work_manage) */
function wsOnlyA(s, path) {
  if (WS_A_RE.test(s)) return { only: true };
  const t = fileText.get(path) ?? "";
  for (const m of t.matchAll(/(?:async )?function (\w+)\s*\(/g)) {
    const body = t.slice(m.index, t.indexOf("\n}", m.index) + 2);
    if (!WS_A_RE.test(body) || !new RegExp(`\\b${m[1]}\\(`).test(s)) continue;
    const cond = new RegExp(`if \\(([^\\n]*?)\\)\\s*return (?:await )?${m[1]}\\(`).exec(s);
    return cond ? { only: false, path: `${cond[1]} → ${m[1]}` } : { only: true };
  }
  return { only: false };
}
const centerish = (s, path) => CENTER_RE.test(s) || [...helpersOf(path)].some((n) => new RegExp(`\\b${n}\\(`).test(s));

function expect(who, col, center, stuLink = false) {
  if (who === "public") return col.id === "oc" ? (stuLink ? "열림(계정을 보지 않음 — 학생 링크가 열쇠)" : "열림(계정을 보지 않음)") : "열림";
  if (who === "user") return col.id === "pend" ? "막힘" : "열림";
  if (who === "owner") return col.id === "own" ? "열림" : "막힘";
  const m = /^area:([^:]+):(\w+)$/.exec(who);
  if (!m) return "모름";
  const need = RANK[m[2]];
  if (col.id === "oc") return center === "안 씀" ? "열림(영역이 센터를 안 씀)" : center === "공통" ? "막힘(모든 센터를 맡은 관리 · 원장만)" : center ? "센터 자료 막힘 · 섞임 없음" : "열림";
  return col.rank >= need ? "열림" : "막힘";
}

// 문서의 권한 칸: 표 머리에 '권한' 또는 '볼 수 있는 사람' 칸이 있는 표에서, 동작 칸의 `이름` 마다 그 칸 글
const DOCS = ["docs/내신화면_서버.md", "docs/학생화면_탭_조회.md", "docs/실전특강화면_서버.md", "docs/모의고사화면_서버.md"];
const docSay = new Map(); // 동작 → [{ doc, line, text }]
for (const d of DOCS) {
  const lines = readFileSync(resolve(ROOT, d), "utf8").split(/\r?\n/);
  let head = null, prevActs = [];
  lines.forEach((l, i) => {
    if (!l.startsWith("|")) { head = null; return; }
    const cells = l.split("|").slice(1, -1).map((c) => c.trim());
    if (!head) { head = cells; return; }
    if (/^-+$/.test(cells[0].replace(/:/g, ""))) return;
    const pc = head.findIndex((h) => /^권한$|볼 수 있는 사람/.test(h));
    const ac = head.findIndex((h) => /^동작$|^조회$/.test(h));
    if (pc < 0 || ac < 0) return;
    let acts = [...cells[ac].matchAll(/`([a-z][a-zA-Z0-9]+)(?:\.[\w.]+)?`/g)].map((x) => x[1]);
    if (!acts.length && /^〃/.test(cells[ac])) acts = prevActs;
    prevActs = acts;
    if (/^[—-]$/.test(cells[pc])) return; // 권한 칸이 비어 있음(— 만): 권한 글이 아님
    for (const a of new Set(acts)) (docSay.get(a) ?? docSay.set(a, []).get(a)).push({ doc: d, line: i + 1, text: cells[pc] });
  });
}
/** 문서 글에서 단계 낱말(열람 · 입력 · 관리). 한 칸에 동작 여럿 · 단계 여럿이 같이 적힌 칸은 아래 READ(일꾼이 읽은 것)로 동작마다 가름 */
const READ = {
  // docs/내신화면_서버.md:27 · :36 '열람 / 되돌리기 = 입력' — 바뀐 내역 보기는 열람, 되돌리기(…Undo)는 입력
  naesinUndo: "editor", anaUndo: "editor", naesinLog: "viewer", anaLog: "viewer",
  // docs/내신화면_서버.md:26 '성적내신 입력(보기는 열람)' — 다른 분 반영 알아채기(naesinRev · naesinChanged · naesinPing)는 보기라 열람
  naesinRev: "viewer", naesinChanged: "viewer", naesinPing: "viewer",
  // docs/실전특강화면_서버.md:32 '열람 / 되돌리기 = 편집' — classLog 는 열람, classUndo(되돌리기)는 편집
  classUndo: "editor", classLog: "viewer",
};
function docNeed(text, action) {
  if (/\s\/\s|\(보기는/.test(text) && READ[action]) return { need: READ[action], read: true };
  const main = text.split(/\s\/\s/)[0];
  const w = /관리/.test(main) ? "admin" : /입력|편집/.test(main) ? "editor" : /열람/.test(main) ? "viewer" : null;
  return { need: w, read: false };
}
// 이미 있는 시험이 손으로 적은 값: tests/server/naesin_access_test.ts 의 SPECS(need · scope) — 코드 · 문서와 다른 셋째 출처
const SPEC_FILE = "tests/server/naesin_access_test.ts";
const specSay = new Map();
readFileSync(resolve(ROOT, SPEC_FILE), "utf8").split(/\r?\n/).forEach((l, i) => {
  const x = /\{ name: "(\w+)", need: "(\w+)", scope: "(\w+)"/.exec(l);
  if (x) specSay.set(x[1], { need: x[2], scope: x[3], line: i + 1 });
});

// 표가 아닌 글로 적힌 권한(묶음 5 — 관리 · 로그인). who 는 그 글이 말하는 선언(owner = 원장만 · user = 로그인한 승인 계정 · public = 로그인 없이)
const PROSE = {};
for (const a of ["userList", "userSave", "userDelete", "orgList", "centerSave", "schoolSave", "staffSave", "logList"]) PROSE[a] = { who: "owner", doc: "docs/계획서.md:346", text: "7. 관리(원장 전용) — 계정·권한 · 센터·학교·강사 · 변경 기록" };
for (const a of ["brandSave", "brandClear"]) PROSE[a] = { who: "owner", doc: "docs/화면_기준.md:264", text: "로고는 원장이 관리 › 관리 설정 '로고'에서 올린다" };
PROSE.brandGet = { who: "public", doc: "docs/화면_기준.md:264", text: "서버(brandGet, 로그인 없이)가 DB 에서 준다" };
PROSE.homeData = { who: "user", doc: "docs/홈화면_조회.md:7", text: "로그인한 승인 계정이면 누구나 부를 수 있다 · 로그인 없으면 401" };
for (const a of ["login", "logout"]) PROSE[a] = { who: "public", doc: "docs/계획서.md:303", text: "[로그인 게이트] 로그인 · 승인 대기 · 차단 · 권한 없음" };
// 묶음 6 · 7: 단계(need)만 적힌 글. 동작마다 어느 글에 드는지는 일꾼이 읽어 가름(아래 줄의 묶음)
const NEED = (need, doc, text, acts) => { for (const a of acts) PROSE[a] = { need, doc, text }; };
NEED("admin", "docs/인수인계/65_일일보고서_원본대조표.md:89", "일일보고 설정 화면 — 서버 동작은 모두 need: admin",
  ["dailySettingsGet", "dailySettingsSave", "dailyBaselineSave", "dailyBaselineDelete", "dailyMonthClose", "dailyMonthOpen"]);
// 묶음 8(작업공간 B 입시): 54번 대조표 글. '선생님 · 관리자'처럼 W-HUB 단계 낱말이 없는 글(147 답변 확인 · 168~176 모의면접)은 견주지 않음
NEED("admin", "docs/인수인계/54_7단계_입시외고_원본대조표.md:148", "공통과제 설정 = 관리자만(설정 탭 '공통과제')", ["admAsgSettings", "admAsgSave"]);
NEED("admin", "docs/인수인계/54_7단계_입시외고_원본대조표.md:450 E-15", "공통면접질문 권한은 원본대로 — 관리 = 편집", ["admCiqSave"]);
NEED("editor", "docs/인수인계/54_7단계_입시외고_원본대조표.md:450 E-15", "공통면접질문 권한은 원본대로 — 편집 권한 이상 = 보기", ["admCiqGet"]);
// 결정 등록부 docs/인수인계/56_결정_등록부.md:332 Q-14 '예(권한 배분은 원문대로)' → 원문 = 55번 :281 · :353
NEED("admin", "docs/인수인계/55_8단계_온라인진단_원본대조표.md:281 · 353(결정 56:332)", "원본 마스터 코드 영역(문제은행 · 시험지 관리 · 설정) = bank 관리",
  ["bankBundleDelete", "bankBundleSave", "bankConfigGet", "bankConfigSave", "bankMediaAdd", "bankMediaUploadUrl", "bankMediaUrl", "bankPaperClear", "bankPaperCopy", "bankPaperDelete",
    "bankPaperRestore", "bankPapers", "bankPaperSave", "bankQuestionAi", "bankQuestionBulk", "bankQuestionDelete", "bankQuestionMove", "bankQuestions", "bankQuestionSave", "bankRecordsClear", "bankTrash", "bankTrashRestore"]);
NEED("editor", "docs/인수인계/55_8단계_온라인진단_원본대조표.md:281 · 353(결정 56:332)", "원본 관리자 코드 영역(채점 · 성적표 · 수동 입력 · 통계 · 학급 평균) = scores_diag 편집",
  ["diagGradeAi", "diagGradeGet", "diagGradeList", "diagGradeSave", "diagReport", "diagCommentAi", "diagCommentHistory", "diagCommentSave", "diagManualSave", "diagStats", "diagClassAvg", "diagClassAvgSave"]);
// 묶음 7: 문서 단계와 코드 단계가 다른 곳은 문서를 기대값으로(총괄 msg_7cbcebca34fc — 기준은 결정 등록부 Q-14 '권한 배분은 원문대로'). 서버 코드는 고치지 않고 아님으로 잡음.
//   옛 온라인 진단 원본의 값: 화면에서만 코드 확인(55번 :169 '원본의 실제 검사 전부 없음, 화면 쪽 코드만'), 화면별 누가 = 55번 4절 S 표(선 = 관리자 코드 · 마 = 마스터 코드 · 학 = 학생)
const DOC_FIRST_BATCH = 7;
// 총괄 결정 msg_d78a065ce384: 19곳 중 2곳은 코드대로 — 채점 · 성적 화면이 시험지 목록과 문항 그림을 읽어야 하고, 원본에서도 시험지 목록은 누구에게나 보였다. 나머지 17곳은 문서대로 서버를 고친다(묶음 8 · 9 뒤).
//   이어 총괄 결정 msg_9175ae225661: bankQuestions 도 코드대로(세 번째 예외) — 서버를 고친 곳은 16곳
const KEEP_CODE = {
  bankMediaUrl: "문제 은행 열람 또는 온라인 진단 열람(총괄 결정 msg_d78a065ce384 — 채점 · 성적 화면이 문항 그림을 읽음)",
  bankPapers: "문제 은행 열람 또는 온라인 진단 열람(총괄 결정 msg_d78a065ce384 — 채점 · 성적 화면이 시험지 목록을 읽음 · 원본도 누구에게나 보임)",
  bankQuestions: "문제 은행 열람(총괄 결정 msg_9175ae225661 — 코드대로. 결정 글의 '또는 온라인 진단 열람'은 코드와 다름: 온라인 진단 열람만 있으면 403, tests/server/bank_test.ts 가 그렇게 잼)",
};
// 응시 동작(누구나 · 계정을 보지 않음)의 열쇠 = 입장 코드 + 이름 · 세션 토큰(lib/diag_exam.ts 문지기). 틀린 열쇠는 모두 막힘. 맞는 열쇠 · 폐기 · 제출 뒤는 기존 시험 tests/server/diag_exam_test.ts 가 잼(여기서는 안 잼)
const EXAMCASES = [
  { action: "diagEnter", label: "없는 입장 코드", body: "badCode", expect: "막힘(200 ok:false reason wrong 또는 locked — 같은 곳에서 5번 틀리면 locked)" },
  { action: "diagStart", label: "없는 입장 코드", body: "badCode", expect: "막힘(200 ok:false · 세션 없음)" },
  ...["diagLoad", "diagSave", "diagAudioPlay", "diagSubmit"].flatMap((action) => [
    { action, label: "세션 토큰 없음", body: "noSession", expect: "막힘(404 session_closed)" },
    { action, label: "틀린 세션 토큰", body: "badSession", expect: "막힘(404 session_closed)" },
  ]),
];
const ORIG = {
  bankBundleDelete: "S-19 문제은행(마)", bankBundleSave: "S-19 문제은행(마)", bankQuestionAi: "S-19 문제은행(마)", bankQuestionBulk: "S-19 문제은행(마)", bankQuestionDelete: "S-19 문제은행(마)",
  bankQuestionMove: "S-19 문제은행(마)", bankQuestions: "S-19 문제은행(마)", bankQuestionSave: "S-19 문제은행(마)", bankMediaAdd: "S-19 문항 그림(마)", bankMediaUploadUrl: "S-19 문항 그림(마)",
  bankMediaUrl: "S-19 문항 그림(마) · 응시 화면 S-04(학)", bankPaperSave: "S-16 시험지 만들기/수정(마)", bankPaperCopy: "S-17 시험지 복사(마)",
  bankPapers: "S-15 시험지 관리(마) · S-02 학생 로그인(학 — 시험지 목록이 누구에게나 보임)", bankTrash: "S-18 시험지 삭제 = 백업 폴더로(마)", bankTrashRestore: "S-18 백업 폴더(마)",
  bankConfigGet: "S-20 설정(마)", diagReport: "S-08 학생 성적표 확인(선)", diagStats: "S-12 · S-13 통계(선)",
};
// 계정 열을 빈 요청으로 잴 수 없는 동작: 로그인(구글 토큰을 받음) · 로그아웃(부른 세션을 지움) — '로그인 · 세션' 검사에서 경우마다 잼
// me × 다른 센터: 센터 목록 줄에 허용하는 칸. 번호 · 이름 + 자리 값(작업공간 · 정렬 차례). 이 밖의 칸(학생 수 · 담당자 · 연락처 등)이 하나라도 있으면 아님, 다른 작업공간 센터가 하나라도 있으면 아님
const ME_CENTERS = { keys: ["id", "name", "workspace_id", "sort"], decision: "총괄 결정 msg_f74571fc084c (가)", why: "모의고사 · 실전특강은 센터로 나누지 않는 영역이라 한 센터 계정도 다른 센터 학생 줄을 보고, 그 줄에 센터 이름을 붙이려면 작업공간의 센터 이름 목록이 있어야 함" };
// 로고(brandGet)가 다른 작업공간 계정에 가는지(묶음 6 — 총괄 msg_f74571fc084c). 원장이 시험 DB 에 가상 로고를 올린 뒤 잼.
//   기대값 근거: docs/화면_기준.md:264(로그인 없이 · 작업공간마다) + 코드 글 areas/brand/actions.ts 3 · 7 · 59줄(센터 줄은 들어갈 수 있는 작업공간 것만 — #181 검수 3, 공통 줄은 모두)
const BRAND = [
  { id: "centerOther", label: "작업공간 A 센터 로고 → 작업공간 B 계정(관리)", expect: "없음" },
  { id: "centerMine", label: "작업공간 A 센터 로고 → 작업공간 A 계정(대조)", expect: "있음" },
  { id: "commonOther", label: "작업공간 A 공통 위 띠 로고 → 작업공간 B 계정", expect: "있음(공통 줄은 모두 — 코드 글 59줄)" },
  { id: "noTokenTop", label: "로그인 없이 위 띠 로고", expect: "없음(로그인 화면 자리 doc 만)" },
  { id: "noTokenCenter", label: "로그인 없이 센터 로고", expect: "없음" },
];
const SPECIAL = { login: "session", logout: "session" };
// 로그인 · 세션 경우(묶음 5). 기대값: 문서(계획서 303 로그인 게이트 · 승인 대기 · 차단) + 코드 글(areas/core/actions.ts login · lib/auth.ts requireUser)
const SESSIONS = [
  { id: "ok", label: "승인 계정 로그인(원장 · 관리 · 입력 · 열람 · 권한 없음 · 다른 센터 · 다른 작업공간)", expect: "열림(200 · 세션 열쇠 받음)" },
  { id: "pend", label: "승인 대기 계정 로그인", expect: "막힘(state pending · 열쇠 없음)" },
  { id: "new", label: "처음 보는 구글 계정 로그인", expect: "막힘(state pending · 열쇠 없음 · 승인 대기로 등록)" },
  { id: "blk", label: "차단 계정 로그인", expect: "막힘(state blocked · 열쇠 없음)" },
  { id: "bad", label: "틀린 구글 토큰", expect: "막힘(401 google_invalid)" },
  { id: "blkHeld", label: "차단되기 전에 받은 열쇠로 me", expect: "막힘(401 no_session)" },
  { id: "pendHeld", label: "대기로 바뀌기 전에 받은 열쇠로 me", expect: "막힘(401 no_session)" },
  { id: "expired", label: "기한 지난 열쇠로 me", expect: "막힘(401 no_session)" },
  { id: "logoutSelf", label: "로그아웃한 열쇠로 me", expect: "막힘(401 no_session)" },
  { id: "logoutOther", label: "같은 계정의 다른 열쇠는 로그아웃 뒤에도 me", expect: "열림(200)" },
  { id: "logoutNone", label: "열쇠 없이 로그아웃", expect: "열림(200 · 아무것도 안 지움)" },
];
// 첫 화면 조회의 카드 · 할 일 가운데 사람에 따라 갈리는 것(묶음 5). 기대값: docs/홈화면_조회.md 표(42 · 80 · 13줄)
const HOME = [
  { part: "cards.pending", doc: "docs/홈화면_조회.md:42", expect: { own: "있음", adm: "없음", ed: "없음", vw: "없음" } },
  { part: "todos.pending", doc: "docs/홈화면_조회.md:80", expect: { own: "있음", adm: "없음", ed: "없음", vw: "없음" } },
  { part: "빈 화면", doc: "docs/홈화면_조회.md:13", expect: { none: "cards · todos · recent 모두 빈 목록" } },
];

// 선언(who)보다 문서가 더 좁게 적은 곳 — 문서 글을 기대값으로(첫 벌을 덮어씀, 표에 'override' 로 남김)
const OVERRIDE = {
  // docs/인수인계/52_6단계_입시과학고_원본대조표.md:288 D-2 '입력 = 올리기 + 글자로 바꾸기, 관리 = 진단' — 빈 요청은 진단 길(diagnose 가 false 가 아니면)
  admDiagStart: { ed: "막힘(빈 요청 = 진단 길 · 문서 52:288 D-2 관리만)" },
  // 총괄 결정 msg_f74571fc084c (가): me 의 centers 는 작업공간 전체여도 됨(아래 ME_CENTERS 조건은 그대로 잼)
  me: { oc: "열림(센터 목록은 작업공간 전체)" },
};
// 한 동작 안에서 입력에 따라 단계가 갈리는 길(묶음 4). 기대값은 문서 글
const PATHS = [
  { action: "admDiagStart", path: "글자로 바꾸기(diagnose:false)", body: "text", doc: "docs/인수인계/52_6단계_입시과학고_원본대조표.md:288 D-2", expect: { ed: "열림", vw: "막힘" } },
  { action: "admDiagStart", path: "진단(diagnose 빈 값)", body: "diag", doc: "docs/인수인계/52_6단계_입시과학고_원본대조표.md:288 D-2", expect: { ed: "막힘", adm: "열림" } },
  { action: "admReport", path: "관리자용 진단지(mode admin)", body: "admin", doc: "docs/인수인계/52_6단계_입시과학고_원본대조표.md:307 R-2", expect: { vw: "막힘", ed: "막힘", adm: "열림" } },
  { action: "admReport", path: "학부모용 진단지(mode parent)", body: "parent", doc: "docs/인수인계/52_6단계_입시과학고_원본대조표.md:306 R-1(역할별 보기 · 열람의 대조)", expect: { vw: "열림" } },
];
// 학생 링크 동작(누구나 · 계정을 보지 않음)의 열쇠 = 링크. 세 경우 모두 막힘(lib/admission_studentlink.ts studentAccess — 404 link_closed)
const LINKCASES = [
  { id: "none", label: "링크 없음", expect: "막힘(404 link_closed)" },
  { id: "wrong", label: "모양은 맞고 값이 틀린 링크", expect: "막힘(404 link_closed)" },
  { id: "expired", label: "기한이 지난 링크", expect: "막힘(404 link_closed)" },
  { id: "good", label: "맞는 링크(대조)", expect: "열림" },
];
const rows = [];
for (const a of [...tg.actions].sort((x, y) => x.name.localeCompare(y.name))) {
  const s = seg(a.name, a.src);
  const center = centerish(s, a.src);
  const m = /^area:([^:]+):(\w+)$/.exec(a.who);
  const says = [...(docSay.get(a.name) ?? []), ...(PROSE[a.name] ? [{ doc: PROSE[a.name].doc, line: "", text: PROSE[a.name].text, who: PROSE[a.name].who, need: PROSE[a.name].need }] : [])];
  const diffs = [];
  for (const d of says) {
    if (d.who) { if (d.who !== a.who) diffs.push(`문서 ${d.doc} '${d.text}' = ${d.who} · 코드 = ${a.who}`); continue; }
    if (d.need) { if (!m || d.need !== m[2]) diffs.push(`문서 ${d.doc} '${d.text}' = ${WORD[d.need]} · 코드 = ${m ? WORD[m[2]] : a.who}${KEEP_CODE[a.name] ? ` → 결정: 코드대로 — ${KEEP_CODE[a.name]}` : ""}`); continue; }
    const { need: n, read } = docNeed(d.text, a.name);
    if (read) d.text += ` (일꾼이 읽음: ${WORD[n]})`;
    if (!m) { diffs.push(`문서 ${d.doc}:${d.line} '${d.text}' — 코드는 ${a.who}`); continue; }
    if (!n) diffs.push(`문서 ${d.doc}:${d.line} '${d.text}' — 단계 낱말(열람 · 입력 · 관리)이 없어 견주지 못함`);
    else if (n !== m[2]) diffs.push(`문서 ${d.doc}:${d.line} '${d.text}' = ${WORD[n]} · 코드 = ${WORD[m[2]]}`);
    if (/센터/.test(d.text) && !center) diffs.push(`문서 ${d.doc}:${d.line} 는 센터로 거른다는데 코드 정의 구간에 센터가 안 나옴`);
  }
  const sp = specSay.get(a.name);
  if (sp && m && sp.need !== m[2]) diffs.push(`기존 시험 ${SPEC_FILE}:${sp.line} need = ${WORD[sp.need]} · 코드 = ${WORD[m[2]]}`);
  if (sp && (sp.scope === "center") !== center) diffs.push(`기존 시험 ${SPEC_FILE}:${sp.line} scope = ${sp.scope} · 코드 정의 구간에 센터가 ${center ? "나옴" : "안 나옴"}`);
  // 다른 센터 열의 기대: 코드 · 문서 · 기존 시험 가운데 하나라도 센터 범위라 하면 '센터 자료 막힘'(어긋남은 위 diffs 에 남음)
  const uc = areaUsesCenters(a.who);
  // 작업공간 공통(모든 센터가 같이 씀)이라 센터 한정 계정은 못 고치는 동작: 코드의 admWideOnly · wideOnly · 'center_ids) fail'
  const wide = /admWideOnly\(|wideOnly\(|center_ids\) fail/.test(s);
  const centerAny = !m ? false : uc === false ? "안 씀" : wide ? "공통" : center || (sp?.scope === "center") || says.some((d) => /센터/.test(d.text));
  if (uc === false && center) diffs.push(`영역이 센터를 안 씀(core.workspace_areas.uses_centers = false) · 코드 정의 구간에 센터가 나옴(센터 칸을 읽기만 하는지 볼 것)`);
  const pn = PROSE[a.name]?.need;
  const docWho = batchOf(a.mod, s) >= DOC_FIRST_BATCH && pn && m && pn !== m[2] && !KEEP_CODE[a.name] ? a.who.replace(/:\w+$/, ":" + pn) : null; // 문서 단계로 바꾼 선언
  rows.push({
    action: a.name, who: a.who, docWho, orig: ORIG[a.name] ?? null,
    // 작업공간 A 에서만 쓰는 동작(코드 정의 구간 · 도움 함수에 'ws !== HOMEPAGE_WS'(홈페이지 보내기) 또는 onlyWeizAdm(입시 400점 진단 등)) — 작업공간 B 로 부르면 원장도 막힘
    wsOnly: wsOnlyA(s, a.src).only ? "A" : null, wsPath: wsOnlyA(s, a.src).path ?? null, mod: a.mod, src: a.src, fields: a.fields, batch: batchOf(a.mod, s), center: centerAny, centerCode: center, spec: sp ? `${SPEC_FILE}:${sp.line} ${sp.need}/${sp.scope}` : null,
    expect: Object.fromEntries(COLS.map((c) => [c.id, OVERRIDE[a.name]?.[c.id] ?? expect(docWho ?? a.who, c, centerAny, /^stu[A-Z]/.test(a.name))])),
    special: SPECIAL[a.name] ?? null,
    override: OVERRIDE[a.name] ?? null,
    docs: says.map((d) => `${d.doc}${d.line ? ":" + d.line : ""} ${d.text}`), diffs,
  });
}
// 응답 안 묶음마다 다른 영역 권한(학생 탭 조회 — 총괄 msg_8c969eba5be7 (2)). 기대값은 문서 글에서(코드 아님)
//   열: sv = 학생 열람만 · sa = 학생 열람 + 그 영역 열람(모든 센터) · sc = 학생 열람(모든 센터) + 그 영역 열람(센터 2만). 대상 학생은 센터 1.
//   없음 = 그 묶음 값이 null · 있음 = null 아님 · 줄 0 = 묶음은 있으나 이 센터 줄이 없음
const SUBS = [
  { action: "studentScores", part: "mock", area: "scores_mock", doc: "docs/학생화면_탭_조회.md:20", expect: { sv: "없음", sa: "있음" }, why: "성적·모의고사 열람이면 mock, 아니면 null(센터 글 없음 — sc 안 잼)" },
  { action: "studentScores", part: "naesin", area: "scores_naesin", doc: "docs/학생화면_탭_조회.md:21", expect: { sv: "없음", sa: "있음 · 이 센터 줄 보임", sc: "있음 · 이 센터 줄 0" }, why: "성적·내신 열람. 줄은 그 계정이 내신 화면에서 고를 수 있는 센터 것만" },
  { action: "studentClass", part: "courses", area: "class", doc: "docs/학생화면_탭_조회.md:22", expect: { sv: "없음", sa: "있음" }, why: "수업 열람 또는 성적·주말반 열람이면 courses, 둘 다 없으면 null(센터 글 없음 — sc 안 잼)" },
  { action: "studentAdmission", part: "admission", area: "admission", doc: "docs/학생화면_탭_조회.md:24", expect: { sv: "없음", sa: "있음", sc: "없음" }, why: "입시 열람 + 입시 권한의 센터 범위 안(입시 화면과 같음). 작업공간 A만" },
];
// 담당 강사 자기 칸(묶음 2 — 총괄 msg_a70d3c72d15f). 기대값은 docs/실전특강화면_서버.md 글(12-16 · 표 칸 · 56 · 68 · 84줄)
//   열: own = 담당 강사(편집 + 강사 연결 + 맡은 칸)가 자기 반 · 칸 · 학생 · other = 담당 강사가 남의 반 · 칸 · 학생 · ed = 강사 연결 없는 편집이 그 남의 칸(대조)
const TEACH = [
  ["recordSave", "docs/실전특강화면_서버.md:30 · 16"], ["recordsPaste", "docs/실전특강화면_서버.md:31 · 16"], ["hopeSave", "docs/실전특강화면_서버.md:34 · 84"],
  ["reportTextSave", "docs/실전특강화면_서버.md:36 · 84"], ["currSave", "docs/실전특강화면_서버.md:42"], ["rosterSave", "docs/실전특강화면_서버.md:44 · 56"],
  ["slotCellSave", "docs/실전특강화면_서버.md:68"], ["sessionCellSave", "docs/실전특강화면_서버.md:68"],
].map(([action, doc]) => ({ action, doc, expect: { own: "열림", other: "막힘(403 not_mine)", ed: "열림" } }));
const out = { made: "node tools/score/perm-table.mjs <targets.json>", targetsCommit: tg.commit, cols: COLS, rows, subs: SUBS, teach: TEACH, paths: PATHS, override: OVERRIDE, linkCases: LINKCASES, sessions: SESSIONS, home: HOME, meCenters: ME_CENTERS, brand: BRAND, examCases: EXAMCASES };
writeFileSync(resolve(ROOT, "docs/점수/권한표.json"), JSON.stringify(out, null, 1) + "\n");

const BATCHES = [[1, "작업공간 A 내신(성적 · 기출 분석) · 학생"], [2, "실전특강(수업 · 성적 실전특강)"], [3, "모의고사"], [4, "작업공간 A 입시"], [5, "관리 · 로그인"], [6, "작업공간 B 일일보고"], [7, "작업공간 B 온라인 진단(진단 · 문제 은행)"], [8, "작업공간 B 입시(작업공간 B 에만 있는 동작)"]];
const done = rows.filter((r) => r.batch > 0);
const md = [
  "# 서버 권한 표 — 동작 × 계정 (항목 171)",
  "",
  "만든 명령: `node tools/score/perm-table.mjs <targets.json>` · 동작 목록 커밋 " + tg.commit + " · 표를 도는 검사: `tests/server/perm_table_test.ts`(PERM_BATCH=묶음 번호)",
  "",
  "- 첫 벌은 서버 코드의 권한 선언(who)에서 뽑았다. 코드 값을 정답으로 치지 않는다 — 문서 권한 글과 다른 곳은 묶음마다 '문서와 다른 곳'에 따로 적는다.",
  "- 열림 = 권한 검사를 지나야 함(그 뒤 입력 오류 400 은 열림으로 침). 막힘 = 401 · 403. 센터 자료 막힘 · 섞임 없음 = 다른 센터 자료를 가리키면 403 · 404 이거나, 열려도(목록) 이 센터 자료가 응답에 없고 바뀌지 않음(센터 범위는 코드 정의 구간 · 그 구간이 부르는 같은 파일 도움 함수에 center 가 나오는지로 뽑음 — 첫 벌).",
  "- 영역이 센터를 쓰지 않으면(core.workspace_areas.uses_centers = false — supabase/migrations/0001_core.sql · 0024) 계정에 센터를 고를 수 없어 다른 센터 열은 '열림(영역이 센터를 안 씀)'. 근거 글: docs/계획서.md 537줄 '센터 범위: 성적-내신·분석·입시·학생(센터별 보기)에 적용. 모의는 전체(결정 사항)' — 수업 · 성적-주말반테스트는 이 목록에 없음(따로 적은 결정 글은 못 찾음).",
  "- 문서: " + DOCS.join(" · ") + " 의 권한 칸. docs/품질_기준.md C1 은 계정 다섯으로 직접 부르라는 글뿐(동작별 권한 글 없음). 한 칸에 단계가 여럿인 글은 일꾼이 읽어 가름('일꾼이 읽음' 표시).",
  "- 셋째 출처: 기존 시험 tests/server/naesin_access_test.ts 의 SPECS(손으로 적은 need · scope). 다른 센터 열은 코드 · 문서 · 기존 시험 중 하나라도 센터 범위라 하면 '센터 자료 막힘'.",
  "",
];
// 묶음 9 = 묶음 1 동작을 작업공간 B 에서 다시 잼(표 줄은 묶음 1 과 같음 — 아래에 다른 점만)
const B9 = rows.filter((r) => r.batch === 1);
for (const [b, label] of BATCHES) {
  const br = rows.filter((r) => r.batch === b);
  md.push(`## 묶음 ${b} — ${label} (${br.length} 동작)`, "",
    "| 동작 | 코드 권한 | 센터 범위(코드/합침) | " + COLS.map((c) => c.label).join(" | ") + " | 문서 |",
    "|" + "---|".repeat(COLS.length + 4),
    ...br.map((r) => `| ${r.action} | ${r.who.replace(/^area:/, "")} | ${r.centerCode ? "예" : "아니오"}/${r.center === "안 씀" ? "영역이 안 씀" : r.center === "공통" ? "작업공간 공통" : r.center ? "예" : "아니오"} | ${COLS.map((c) => r.expect[c.id]).join(" | ")} | ${r.docs.length ? r.docs.map((d) => d.replace(/\|/g, "/")).join("<br>") : "없음"} |`), "");
  if (b === 1) md.push("### 묶음 1 — 학생 탭 조회의 묶음별 권한(문서 글이 기대값)", "",
    "| 동작.묶음 | 영역 | 학생 열람만 | 학생 열람 + 그 영역 열람 | 학생 열람 + 그 영역 열람(센터 2만) | 문서 |", "|---|---|---|---|---|---|",
    ...SUBS.map((x) => `| ${x.action}.${x.part} | ${x.area} | ${x.expect.sv ?? "안 잼"} | ${x.expect.sa ?? "안 잼"} | ${x.expect.sc ?? "안 잼"} | ${x.doc} ${x.why} |`), "");
  if (b === 2) md.push("### 묶음 2 — 담당 강사 자기 칸(문서 글이 기대값)", "",
    "| 동작 | 담당 강사 · 자기 칸 | 담당 강사 · 남의 칸 | 강사 연결 없는 편집 · 그 남의 칸(대조) | 문서 |", "|---|---|---|---|---|",
    ...TEACH.map((x) => `| ${x.action} | ${x.expect.own} | ${x.expect.other} | ${x.expect.ed} | ${x.doc} |`), "");
  if (b === 4) md.push("### 묶음 4 — 입력에 따라 단계가 갈리는 길(문서 글이 기대값)", "",
    "| 동작 · 길 | 열람 | 입력 | 관리 | 문서 |", "|---|---|---|---|---|",
    ...PATHS.map((x) => `| ${x.action} · ${x.path} | ${x.expect.vw ?? "안 잼"} | ${x.expect.ed ?? "안 잼"} | ${x.expect.adm ?? "안 잼"} | ${x.doc} |`), "",
    "- 학생 링크 동작(누구나, " + rows.filter((r) => r.batch === 4 && r.who === "public").map((r) => r.action).join(" · ") + ")의 열쇠 검사: " + LINKCASES.map((c) => `${c.label} → ${c.expect}`).join(" · ") + "(lib/admission_studentlink.ts studentAccess)", "",
    "- 선언보다 문서가 좁은 칸(표 값을 문서 글로 덮음): " + Object.entries(OVERRIDE).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(" · "), "");
  if (b === 5) md.push(`- me × 다른 센터 = '열림(센터 목록은 작업공간 전체)' — ${ME_CENTERS.decision}. 까닭: ${ME_CENTERS.why}. 조건: centers 줄의 칸은 ${ME_CENTERS.keys.join(" · ")} 만(그 밖의 칸이 하나라도 있으면 아님) · 다른 작업공간 센터가 하나라도 있으면 아님 · 이 센터 가상 학생 이름이 응답에 있으면 아님.`, "");
  if (b === 5) md.push("### 묶음 5 — 로그인 · 세션(login · logout 은 계정 열을 빈 요청으로 잴 수 없어 여기서 경우마다 잼)", "",
    "| 경우 | 기대 |", "|---|---|", ...SESSIONS.map((x) => `| ${x.label} | ${x.expect} |`), "",
    "### 묶음 5 — 첫 화면 조회에서 사람에 따라 갈리는 것(문서 글이 기대값)", "",
    "| 부분 | 원장 | 관리 | 입력 | 열람 | 권한 없음 | 문서 |", "|---|---|---|---|---|---|---|",
    ...HOME.map((x) => `| ${x.part} | ${["own", "adm", "ed", "vw", "none"].map((c) => x.expect[c] ?? "안 잼").join(" | ")} | ${x.doc} |`), "");
  if (b === 7) md.push("### 묶음 7 — 문서 단계와 코드 단계가 다른 곳(기대값 = 문서, 총괄 msg_7cbcebca34fc)", "",
    "| 동작 | 문서 값 | 코드 값 | 옛 온라인 진단 원본의 값 |", "|---|---|---|---|",
    ...br.filter((r) => r.docWho).map((r) => `| ${r.action} | ${WORD[r.docWho.split(":").pop()]} (${(PROSE[r.action].doc)}) | ${WORD[r.who.split(":").pop()]} (${r.who.replace(/^area:/, "")}) | ${r.orig ?? "못 찾음"} — 서버 검사 없음 · 화면에서 코드만 |`), "",
    "### 묶음 7 — 응시 동작의 열쇠(누구나 · 계정을 보지 않음)", "", "| 동작 | 경우 | 기대 |", "|---|---|---|", ...EXAMCASES.map((x) => `| ${x.action} | ${x.label} | ${x.expect} |`), "",
    "- 맞는 열쇠 · 폐기한 코드 · 제출한 세션 · 영역 꺼짐은 기존 시험 tests/server/diag_exam_test.ts 가 잰다(이 표에서는 안 잼).", "",
    "- 결정(총괄 msg_d78a065ce384 · msg_9175ae225661): 위 표의 16곳은 문서대로 서버를 고친다(문제 은행 만들기 · 고치기 · 지우기 · 옮기기 · 복사 · 그림 올리기 · AI · 휴지통 · 설정 읽기 = bank 관리, diagReport · diagStats = 온라인 진단 편집 — 화면의 보이기 조건도 같게). 코드대로 둔 세 곳: " + Object.entries(KEEP_CODE).map(([k, v]) => `${k} = ${v}`).join(" · ") + ".", "",
    "- 원본의 '선'(관리자 코드) = W-HUB scores_diag 편집, '마'(마스터 코드) = bank 관리로 옮긴다는 것이 결정(56:332 Q-14). 코드 글이 근거로 단 '설계서 3-4'는 저장소에서 못 찾음.", "");
  if (b >= 6) md.push("- 영역이 꺼져 있을 때(작업공간 B 영역은 씨앗에서 꺼진 채): 그 묶음 동작마다 관리 = 막힘(403 area_closed) · 원장 = 열림을 따로 잰다(근거: 코드 글 lib/registry.ts:83 '아직 켜지 않은 영역은 서버도 원장만' — 문서 글은 못 찾음). 총괄 결정 msg_7cbcebca34fc: 코드대로(영역이 꺼져 있으면 관리도 막히고 원장은 지나감)가 맞다.", "");
  if (b >= 6) md.push("- 이 묶음은 작업공간 B 에서 잰다. 열 이름의 '다른 작업공간'은 작업공간 A 관리, '다른 센터'는 시험 DB 에만 둔 작업공간 B 가상 센터 둘째(관리 · 그 센터만 — 센터를 안 쓰는 영역은 센터 없이).", "");
  if (b === 8) md.push("- 학생 링크 동작(누구나, " + rows.filter((r) => r.batch === 8 && r.who === "public").map((r) => r.action).join(" · ") + ")의 열쇠 검사: " + LINKCASES.map((c) => `${c.label} → ${c.expect}`).join(" · ") + "(묶음 4 와 같은 검사)", "",
    "- 다른 센터 칸: 시험 DB 에만 둔 작업공간 B 가상 센터 둘째의 관리가, 센터 하나의 가상 학생이 든 모의면접 날짜 지우기 · 칸 비우기를 하면 403 other_center 여야 함(대조: 그 센터 관리 200).", "",
    "- 54번 글 가운데 '선생님 · 관리자'(147 공통과제 답변 확인 · 168~176 모의면접)는 W-HUB 단계 낱말이 없어 견주지 않음.", "");
  if (b === 6) md.push("### 묶음 6 — 로고가 다른 작업공간 계정에 가는지(총괄 msg_f74571fc084c)", "", "| 경우 | 기대 |", "|---|---|", ...BRAND.map((x) => `| ${x.label} | ${x.expect} |`), "",
    "- 근거: docs/화면_기준.md:264 · 코드 글 supabase/functions/api/areas/brand/actions.ts 3 · 7 · 59줄(센터 줄은 그 사람이 들어갈 수 있는 작업공간 것만, 공통 줄은 앞과 같다 — #181 검수 3). 공통 줄을 다른 작업공간에도 주는 것은 문서 글이 없어 코드 글을 기대값으로 씀.", "");
  md.push(`### 문서와 다른 곳(묶음 ${b})`, "",
    ...(br.some((r) => r.diffs.length) ? br.filter((r) => r.diffs.length).flatMap((r) => r.diffs.map((d) => `- ${r.action}: ${d.replace(/\|/g, "/")}`)) : ["- 없음"]), "",
    `- 문서에 권한 글이 없는 동작: ${br.filter((r) => !r.docs.length).map((r) => r.action).join(" · ") || "없음"}`, "");
}
md.push(`## 묶음 9 — 작업공간 B 내신 · 기출 분석 · 학생 (${B9.length} 동작 — 묶음 1 표를 작업공간 B 에서)`, "",
  "- 계정 열 · 다른 센터 열 · 영역 꺼짐 칸을 묶음 1 표 그대로 작업공간 B 에서 잰다. 다른 작업공간 열 = 작업공간 A 관리, 다른 센터 = 시험 DB 에만 둔 작업공간 B 가상 센터 둘째.",
  "- 작업공간 A 전용 동작(코드 'ws !== HOMEPAGE_WS' — 홈페이지 보내기): " + B9.filter((r) => r.wsOnly).map((r) => r.action).join(" · ") + " → 작업공간 B 로 부르면 원장까지 모두 막힘(403).",
  "- 가상 자료의 과목(수학)을 시험 DB 에서 작업공간 B 의 AI 분석 대상 과목으로 둠(exam_analysis.ai_settings) — 대상 과목 설정과 무관하게 권한 문만 재려고.",
  "- 학생 탭 조회 묶음별 칸(묶음 1 의 SUBS)은 작업공간 B 에서 재지 않음(문서 학생화면_탭_조회.md 의 입시 묶음은 작업공간 A 만).", "");
const B10 = rows.filter((r) => r.batch === 4);
md.push(`## 묶음 10 — 작업공간 B 입시 공통 동작 (${B10.length} 동작 — 묶음 4 표를 작업공간 B 에서)`, "",
  "- 계정 열 · 다른 센터 열 · 영역 꺼짐 칸 · 학생 링크 열쇠를 묶음 4 표 그대로 작업공간 B 에서 잰다. 다른 작업공간 열 = 작업공간 A 관리, 다른 센터 = 시험 DB 에만 둔 작업공간 B 가상 센터 둘째. 가상 입시 자료(tests/server/perm_world_adm.ts)는 작업공간 B 에 만든다.",
  "- 작업공간 A 전용 동작(코드 'onlyWeizAdm(' — lib/admission_scope.ts, 404 '외고·국제고 입시에는 없는 기능'): " + B10.filter((r) => r.wsOnly).map((r) => r.action).join(" · ") + " → 작업공간 B 로 부르면 원장까지 모두 막힘. 입력 검사가 앞에 있는 동작이 있어 이 센터 가상 자료 요청 모양으로 부른다.",
  "- 작업공간 A 전용 길(동작은 공통, 한 길만 A 전용 — 표의 wsPath): " + (B10.filter((r) => r.wsPath).map((r) => `${r.action}(${r.wsPath})`).join(" · ") || "없음") + " → 작업공간 B 에서 그 길로 부르면 원장 · 관리도 404. 그 밖의 길은 공통 동작으로 잰다.",
  "- 묶음 4 의 '입력에 따라 단계가 갈리는 길'(admDiagStart · admReport)은 작업공간 B 에서 재지 않음 — 진단 길은 작업공간 B 에서 쓰지 않고(records.ts '외고·국제고 입시는 이 진단을 쓰지 않습니다'), admReport 는 작업공간 A 전용.", "");
md.push(`## 아직 안 한 묶음 (${rows.length - done.length} 동작) — 표 값은 docs/점수/권한표.json, 문서 대조는 그 묶음을 할 때`, "");
writeFileSync(resolve(ROOT, "docs/점수/권한표.md"), md.join("\n"));
for (const [b] of BATCHES) { const br = rows.filter((r) => r.batch === b); console.log(`권한 표 묶음 ${b}: 동작 ${br.length} · 문서와 다른 곳 ${br.reduce((n, r) => n + r.diffs.length, 0)} · 문서 없는 동작 ${br.filter((r) => !r.docs.length).length}`); }
