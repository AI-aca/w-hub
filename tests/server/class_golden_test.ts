// 실전특강 계산 고정 + 속도 (서버 바탕 5). 가상 자료(class_world.ts: 과정 2 · 반 8 · 학생 160 · 회차 40 · 과목 6)에서
// 지금 화면이 쓰는 조회의 응답을 글자 그대로(시각만 뺀 JSON 의 sha256) 고정한다. 기준값(class_golden.json)은 고치기 전 코드(99cfe4e)로 만들었다.
//   평가 규칙(반마다 과목이 다름 · 안 본 과목은 0점으로 합계·등수 · 등수는 그 시험을 본 학생 모두 기준)이 그대로인지를 이것으로 지킨다.
//   응답에 칸을 더한 동작(classMeta 강사 직함 · 학기마다 반 담임 homerooms(0057) · rosterList 지난 반·담임 — 항목 175, weeklyStatus · homeData 갈 곳의 보기·범위 칸 view·t·f·k·only·s — 항목 117 누름 점검 #10, weeklyBackup 시트의 머리 줄 수 head)은 옛 칸만 골라 비교한다(더하기만 했는지).
//   homeData 는 공용 틀(항목 117, ui/frame-117)이 응답을 바꿨다: 진행 판 progress · 재원 roster 를 더하고, 할 일 줄 5 → 8 · 이어서 하기 3 → 12 · 카드 4장 자르기에서 할 일 카드를 뺌,
//     이어서 하기 줄에 head · sub 를 더함. 옛 모양으로 되돌려(더한 칸 빼고 · 앞 5줄 · 앞 3건 · 앞 4장) 비교한다 — 실전특강 셈(숫자·줄·갈 곳)은 그대로인지 지킴(oldHome)
//   12-24 기준값 다시 만듦(손셈 대조): 고치기 전 · 뒤 응답 원문을 견줘 달라진 것이 두 가지뿐임을 확인 — 글 속 점수가 소수 오차로 0.1 낮던 것 · 손셈 동점의 석차가 갈라지던 것
//   12-24 기준값 둘만 다시 만듦(항목 185 — 옮겨 간 반의 과목은 수업 날이 한 번 지난 다음부터): 4-05 에 3반에서 4반으로 옮긴 학생의 1차(4-05 끝)에서 아직 안 들은 화학(첫 수업 4-06)이 빠짐.
//     응답 원문을 견줘 그 학생의 과목 · 최종(50.95 → 53.00)과 그에 따른 반 평균 · 석차 · 하위 5 만 달라진 것을 확인(reportData 0-4-1 · focusData P k1)
//   12-25 기준값 하나만 다시 만듦(과목 하위 3 은 과목 반 평균보다 낮은 학생만 — 총괄 결정): 응답 원문을 견줘 달라진 것은 한 명뿐인 과목에서 평균과 같은 학생(60.97 = 60.97) 하나가 빠진 것뿐임을 확인(focusData P k1)
//   12-29 기준값 73개 다시 만듦(안 본 과목은 0점 — 원장님 결정): 응답 원문 96개를 견줘 모의고사를 다 본 줄 1,032개의 점수 변화 0 · 수학만 본 줄 66개의 환산 변화 0 ·
//     과학만 본 줄 59개는 새로 나온 환산이 따로 짠 식과 모두 같음 · 모든 회를 다 본 학생 92명의 평가 점수 변화 0 · 최종이 바뀐 학생은 모두 내려감(28명)을 확인.
//     나머지는 그에 따른 반 평균 · 석차 · 하위 5 · 글이 바뀐 것
// 기준값 다시 만들기(계산을 일부러 바꿀 때만): CLASS_GOLDEN=write 로 돌린다.
// 속도: classTerm · weeklyStatus · alertsTerm · homeData(원장·담당 강사)를 5번씩 재어 가운데 값을 적는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { buildWorld, type World } from "./class_world.ts";
import { fill0052 } from "./fill_0052.ts";
import { classOn, membersOf, pausedOn } from "../../supabase/functions/api/lib/class_on.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8103);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
let w: World;
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const GOLD = new URL("./class_golden.json", import.meta.url);
/** homeData: 갈 곳(go·more·할 일 줄 go)의 params 에 더한 칸(view·t·f·k·only·s)만 빼고 나머지는 그대로 비교 */
const NEW_GO = ["view", "t", "f", "k", "only", "s"];
const oldGo = (j: J): unknown => JSON.parse(JSON.stringify(j), (k: string, v: unknown) => (k === "params" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([x]) => !NEW_GO.includes(x))) : v));
/** homeData 홈 짜임(항목 117 — 총괄 결정 msg_b381a217f346 · msg_4cb28463b030): 진행 판(progress) · 재원 학생 덧글(roster)을 더하고, 할 일 줄 상한 5 → 8 ·
 *  이어서 하기 3 → 12 건, 카드 4장 자르기에서 할 일로 옮겨 그리는 카드를 뺌(앞 4장은 그대로). 옛 모양(앞 4장 · 할 일 앞 5줄 · 이어서 하기 앞 3건, 더한 칸 뺌)으로 되돌려 비교 */
/** 카드 · 할 일 이름 셋('처리할 과목 경보' → '처리할 경보', '집중관리 학생 · 미조치' → '관리 대상 학생 · 조치 전')도 옛 이름으로 되돌려 비교 */
const HOME_OLD: Record<string, string> = { "처리할 경보": "처리할 과목 경보", "관리 대상 학생": "집중관리 학생", "관리 대상 조치 전": "집중관리 미조치",
  "주간 기록 안 쓴 수업": "실전특강 성적 미입력", "최근 모의고사에 넣은 학생": "최근 모의고사 응시", "주간 기록 입력": "성적 입력", "주간 기록 붙여넣기": "성적 붙여넣기", "학생 리포트 총평 저장": "리포트 총평 저장" }; // 홈 낱말(2026-12-30): 카드 · 할 일 · 이어서 하기 이름도 옛 이름으로 되돌려 비교
/** '조치' 하나로 모은 말(총괄 결정 2026-12-29)도 옛 말로: 조치 전 · 2일 지남 → 기한 경과, 조치 전 · 6일 남음 → 대응 대기, 조치 전 → 미조치, 기한 지남 n → 기한 경과 n */
const oldAct = (v: string): string => v.replace(/^전체 센터(?= · |$)/, "전 센터").replace(/ · 조치 전 · \d+일 지남$/, " · 기한 경과").replace(/ · 조치 전 · (?:\d+일 남음|오늘까지)$/, " · 대응 대기").replace(/ · 조치 전(?= \d+$|$)/, " · 미조치").replace(/ · 기한 지남(?= \d+$)/, " · 기한 경과");
const oldNames = (j: unknown): unknown => JSON.parse(JSON.stringify(j), (_k, v) => (typeof v === "string" ? HOME_OLD[v] ?? oldAct(v) : v));
/** 할 일 줄의 덧글(2026-12-31): 묶음 제목과 겹치는 '조치 전'을 빼고 며칠을 앞으로 옮김 — '5일 지남 · 가1반' → '가1반 · 조치 전 · 5일 지남', '가1반' → '가1반 · 조치 전' 으로 되돌려 비교 */
const oldSub = (key: string, sub: string): string => key === "weekly_alerts" ? sub.replace(/^(\d+일 (?:지남|남음)|오늘까지) · (.*)$/, "$2 · 조치 전 · $1") : key === "weekly_focus" ? `${sub} · 조치 전` : sub;
const oldHome = (j: J): unknown => {
  const { progress: _p, roster: _r, ...rest } = j;
  return oldNames(oldGo({ ...rest, cards: (j.cards as J[]).slice(0, 4), todos: (j.todos as J[]).filter((t) => t.key !== "class_todo").map((t) => ({ ...t, items: (t.items as J[]).slice(0, 5).map((i) => ({ ...i, sub: oldSub(t.key, i.sub) })) })),
    recent: (j.recent as J[]).slice(0, 3).map(({ head: _h, sub: _s, ...r }) => r) }) as J);
};
/** reportData: 자동 총평 글의 낱말만 바꿈(둘러보기 D2 — '1차 기간(… 1~3회)' → '리포트 1차 기간(… 1~3회)'. 번호 붙은 회차는 원본과 같은 'n회').
 *  실행 계획 목표 점수의 자리수('→ 74점' → '→ 74.0점')와 등급 과정의 이름('적극성' → '발표', '복습 테스트' → '테스트'), 등급이 B 아래일 때의 목표('유지하는' → '올리는'), 과제 목표의 'B 등급 · ' 뺀 것도 되돌린다.
 *  옛 낱말로 되돌려 비교한다 — 계산·나머지 글은 그대로인지 지킨다 */
/** 성적표 회마다 더한 석차 기준(basis)은 빼고 비교(더하기만 했는지 — 값은 아래 '성적표의 석차 기준' 시험이 봄) */
const noBasis = (j: J): J => ({ ...j, ...(j.reports ? { reports: (j.reports as J[]).map((r) => ({ ...r, mock: (r.mock as J[]).map(({ basis: _b, ...m }) => m) })) } : {}) });
/** 리포트 기간(0044)이 더한 칸 periods · saved, 표 머리 이름용 act_mode · test_mode 는 빼고 비교(더하기만 했는지) */
const oldWords = (j0: J): unknown => { const { periods: _p, saved: _s, act_mode: _a, test_mode: _t, ...j } = noBasis(j0); return oldWords0(j); };
/** 빈 회의 글 '결시' → '미응시'(빈 회 칸 · 그래프 설명 글의 'n회는 미응시') · 같은 글의 '본 회차만으로'('본 회만으로')도 되돌린다.
 *  성적표의 시험 날은 연도까지 보낸다(앞 학기 시험의 요일이 틀리던 것) — 옛 모양 '9/5' 로 되돌려 비교 */
const oldWords0 = (j: J): unknown => JSON.parse(JSON.stringify(j).replace(/"round":(\d+),"date":"\d{4}-(\d\d)-(\d\d)"/g, (_a, n, m, d) => `"round":${n},"date":"${+m}/${+d}"`).replace(/"t":"미응시"/g, '"t":"결시"').replace(/(\d+회는) 미응시/g, "$1 결시").replace(/기간 평균은 본 회차만으로/g, "기간 평균은 본 회만으로").replace(/리포트 (\d+)차 기간\(([^()]*?)~(\d+)회\)/g, "$1차 기간($2~$3회)")
  .replace(/→ (\d+)\.0점 이상/g, "→ $1점 이상").replace(/(과제 평균 \d+\.\d → \d+점 이상 \()반 평균/g, "$1B 등급 · 반 평균").replace(/등급을 B 이상으로 올리는 것/g, "등급을 B 이상으로 유지하는 것").replace(/발표 점수를 60점 이상으로 (?:유지하는|올리는) 것/g, "수업 중 적극성 등급을 B 이상으로 유지하는 것").replace(/발표 점수 (\d+\.\d)(점| →)/g, "적극성 $1$2").replace(/수업 발표/g, "수업 적극성").replace(/(?<!복습 |위클리)테스트/g, "복습 테스트"));
/** weeklyBackup: 시트마다 더한 머리 줄 수(head — 화면 xlsx.ts 가 굵게 · 틀 고정, 항목 117 출력물 둘째 차례)만 빼고 나머지는 그대로 비교 */
/** '성적기록' 시트 끝에 더한 두 칸(발표 횟수 · 위클리테스트)도 빼고 비교 — 앞 칸과 줄은 그대로인지 지킨다 */
/** 네 시트(성적기록 · 복습 테스트 · 모의고사 · 조치 기록)의 '학생' 다음에 더한 '학교' 칸도 빼고 비교 */
const noSchool = (s: J): unknown[][] => { const i = s.name === "학생" ? -1 : (s.rows[0] as unknown[]).indexOf("학교"); return i < 0 ? s.rows : s.rows.map((r: unknown[]) => r.filter((_, j) => j !== i)); };
/** 머리 줄의 이름 셋('입학연도' → '입학 연도', '적극성' → '발표(0~5점)'(값 A · B · C 는 5 · 3 · 1), '교사' → '선생님')과 시트 이름('사후관리' → '조치 기록')도 옛 이름으로 되돌려 비교 */
const HEAD_OLD: Record<string, string> = { "입학 연도": "입학연도", "발표(0~5점)": "적극성", "선생님": "교사" };
const oldHead = (rows: unknown[][]) => rows.map((r, i) => (i ? r : r.map((v) => HEAD_OLD[v as string] ?? v)));
/** 관리 대상의 까닭 글: '복습 테스트' → '테스트'(칸 하나로, 12-31)도 옛 이름으로 */
const oldTest = (j: J): unknown => JSON.parse(JSON.stringify(j).replace(/(?<!복습 |위클리)테스트/g, "복습 테스트"));
/** 복습 테스트 시트의 '빼기' 줄: 기준값은 점수를 비우고 '안 봄'으로 적은 꼴로 만들었다 — 지금은 점수를 남기고 '평균에서 뺌'으로 적으므로 그 꼴로 바꿔 견준다(점수가 남는지는 weekly_report_test 가 봄) */
const unseen = (r: unknown[]) => { const i = r.findIndex((v) => v === "빼기" || v === "평균에서 뺌" || v === "안 봄"); return i > 0 ? r.map((v, k) => (k === i ? "안 봄" : k === i - 1 ? "" : v)) : r; };
const noHead = (j: J): unknown => ({ ...j, sheets: (j.sheets as J[]).map((s) => ({ ...Object.fromEntries(Object.entries(s).filter(([k]) => k !== "head")), name: s.name === "조치 기록" ? "사후관리" : s.name,
  rows: oldHead(s.name === "성적기록" ? noSchool(s).map((r) => r.slice(0, 11).map((v, i) => (i === 10 ? ({ 5: "A", 3: "B", 1: "C" } as J)[v as number] ?? v : v))) : noSchool(s).map(unseen)) })) });
// 12-26: weeklyStatus · homeData 기준값 넷을 새로 씀 — '성적 미입력'의 셈을 입력 현황과 하나로(lib/week_fill.ts: 그 수업 날 학생에서 휴회 뺌 · 복습 테스트도 입력).
//   셈만 옛것으로 되돌리면 옛 기준값 그대로 통과함을 확인하고 바꿨다
// 12-26 이어서: homeData 둘 — 이 가상 자료의 수업은 진도 주차가 없어 미입력 셈('일부만 n')에서 빠지고 '정할 것이 남은 수업'(class_todo, 더한 묶음이라 비교에서 뺌)으로 간다
// 12-30: 1차 과정의 reportData 열둘을 새로 씀 — 이 과정은 과제 등급 점수를 처음 값과 다르게(B 70) 정해 두었는데 전에는 리포트가 처음 값(B 60)으로 셌다. 앞뒤 응답을 받아 견주니
//   달라진 칸은 과제 등급 글자(habit.hwL)와 실행 계획의 과제 목표 점수(plan.goal) 둘뿐이고, 나머지 열둘은 그대로다
// 01-02: weeklyBackup 둘을 새로 씀 — [조치 기록] 시트의 반 · 학생(쓸 때의 반 · 명부의 이름). 앞뒤 응답을 받아 견주니 과정마다 한 줄, 그만둔 날 없이 뺀 학생의 줄만 달라졌다(반: 빈칸 → 쓸 때의 반 · 학생: 학생 번호 → 이름)
// 01-02: reportData 다섯 · evalResult 하나 · evalScores 일곱 · mockSheet 아홉을 새로 씀 — 환산이 같은데 소수 끝자리만 다른 학생의 상위 %(예: 19등 ÷ 73명이 28.8 → 26)와 회차 합계 석차(50 → 49)가 석차와 어긋나던 것.
//   앞뒤 응답 95개를 칸마다 견주니 달라진 것은 상위 % · 합계 석차와 그 동점 학생끼리의 줄 차례뿐이다
// 01-03: evalClass · reportData · evalResult 열여덟을 새로 씀 — '안전' 을 환산 총점과 수학 환산을 함께 넘을 때로(원장님 답 01-03), 합격 안전선의 뜻 글. 앞뒤 응답 95개를 칸마다 견주니
//   달라진 것은 안전 → 근접 62칸과 그 칸의 수학 차이(math), 차트 아래 글의 안전선 뜻 95곳, 평가 결과 반 보기의 합격선을 넘은 학생 수(hope_ok — 이 판단으로 셈)뿐이다(점수 · 차이 · 석차는 그대로)
const WRITE = Deno.env.get("CLASS_GOLDEN") === "write";

/** 시각(만든·고친 때·오늘)은 비교에서 뺀다. 나머지는 글자 그대로.
 *  alertsTerm 의 alert.left 는 (due - today) 로 날짜가 지나면 하루씩 바뀌므로, 기준값(class_golden.json)을 만든 2026-12-11 기준으로 보정한다(계산 자체는 그대로 검증). */
const DROP = new Set(["at", "updated_at", "today", "created_at", "updated_by", "created_by", "staff_email"]); // 뒤 셋 = 메일 칸: 남의 메일을 싣지 않게 바꿈(12-31) — 기준값은 바꾸기 전 서버 코드로 이 칸만 빼고 다시 만듦
const GOLD_DAY = Date.parse("2026-12-11T00:00:00Z");
function norm(v: unknown, dayShift = 0): unknown {
  if (Array.isArray(v)) return v.map((x) => norm(x, dayShift));
  if (v && typeof v === "object") {
    const o = v as J;
    const shift = typeof o.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.today)
      ? Math.round((Date.parse(o.today + "T00:00:00Z") - GOLD_DAY) / 864e5) : dayShift;
    return Object.fromEntries(Object.entries(o).filter(([k]) => !DROP.has(k)).map(([k, x]) => [
      k, k === "left" && typeof x === "number" && shift ? x + shift : norm(x, shift),
    ]));
  }
  return v;
}
async function sha(v: unknown): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(norm(v))));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.test({ name: "준비: 가상 자료(과정 2 · 반 8 · 학생 160 · 회차 40 · 과목 6) · 원장 · 담당 강사(성적 입력 + 수업 입력)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const emails = Array.from({ length: 6 }, (_, i) => `gold_t${i + 1}@test.kr`);
  for (const e of emails) await login(e);
  w = await buildWorld(sql, emails);
  // 등급(A~C) · 복습으로 세던 학기에는 발표 · 테스트 숫자가 없었다(실제 1차 0건 — 12-31 조회). 이제 그 칸도 셈에 들어가므로 비우고 견준다 → 있던 자료의 점수가 그대로인지 지킨다
  await sql`update class.records r set act = null, test = null from class.sessions s join class.terms t on t.id = s.term_id left join class.rules u on u.course_id = t.course_id where s.id = r.session_id and coalesce(u.act_mode, 'count') = 'grade'`;
  // 12-31 기준값을 이 자료로 다시 만듦(원장님 답 12-31 — 빈 과제는 B · 결석이면 D · '미응시'는 0점이 아니라 안 본 것): 그 기본값을 자료에 글자로 넣고, 기준값은 고치기 전 코드(38d1aae36)가 이 자료에서 낸 응답으로 만들었다.
  //   통과하면 기본값 말고는 어떤 셈도 달라지지 않은 것이다. 빈칸 그대로의 셈이 글자로 넣은 것과 같은지는 weekly_eval_test · class_week_test 가 지킨다
  await sql`delete from class.review_scores where state = '미응시'`;
  // 01-01 기준값을 이 자료로 다시 만듦(원장님 말씀 12-31 — 본 점수가 하나도 없는 테스트는 0점이 아니라 그 몫을 뺌): 학생 × 과목마다 본 복습 점수가 하나는 있게 채우고, 기준값은 고치기 전 코드(42719ab2a)가 이 자료에서 낸 응답으로 만들었다.
  //   통과하면 테스트가 하나라도 있는 학생의 셈은 한 글자도 달라지지 않은 것이다. 하나도 없는 학생의 셈은 weekly_eval_test · class_review_test 가 지킨다
  await sql`update class.review_scores v set score = coalesce(v.score, 55), state = '응시' from class.terms t left join class.rules u on u.course_id = t.course_id where t.id = v.term_id and coalesce(u.test_mode, 'week') = 'review'
    and v.no = (select min(x.no) from class.review_scores x where x.term_id = v.term_id and x.subject_id = v.subject_id and x.student_id = v.student_id)
    and not exists (select 1 from class.review_scores x where x.term_id = v.term_id and x.subject_id = v.subject_id and x.student_id = v.student_id and x.state = '응시' and x.score is not null)`;
  await sql`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id, updated_by) select t.id, b.id, e.student_id, 1, 55, '응시', e.class_id, '' from class.terms t join class.subjects b on b.course_id = t.course_id
    join class.enrollments e on e.course_id = t.course_id left join class.rules u on u.course_id = t.course_id where coalesce(u.test_mode, 'week') = 'review'
    and not exists (select 1 from class.review_scores x where x.term_id = t.id and x.subject_id = b.id and x.student_id = e.student_id)`;
  for (const [i, course] of w.courses.entries()) {
    const mem = await sql.begin(async (tx) => await membersOf(tx as never, course));
    const cells = await sql`select s.id::int as s, s.on_date::text as d, c.class_id::int as c from class.sessions s join class.session_cells c on c.session_id = s.id where s.term_id = ${w.terms[i]} and exists (select 1 from class.records r where r.session_id = s.id and r.class_id = c.class_id) order by 1, 3`;
    for (const x of cells) {
      for (const r of await sql`select student_id::text as u, att, hw from class.records where session_id = ${x.s} and class_id = ${x.c}`) {
        const m = mem.get(r.u), hw = r.att === "결석" ? "D" : r.hw || "B";
        if (hw !== r.hw && !(m && pausedOn(m.e, m.moves, x.d))) await sql`update class.records set hw = ${hw} where session_id = ${x.s} and class_id = ${x.c} and student_id = ${r.u}`;
      }
      const add = [...mem].filter(([, m]) => classOn(m.e, m.moves, x.d) === x.c && !pausedOn(m.e, m.moves, x.d)).map(([u]) => ({ session_id: x.s, class_id: x.c, student_id: u, hw: "B", updated_by: "" }));
      if (add.length) await sql`insert into class.records ${sql(add)} on conflict do nothing`;
    }
  }
  // 옛 꼴로 넣은 회차 · 빼기를 실제 DB 에서처럼 0052 이 옮긴다 — 아래 기준값은 옮기기 전 코드로 만든 것이라, 통과하면 옮긴 뒤에도 평가 · 석차 · 관리 대상 · 리포트가 한 줄도 달라지지 않은 것
  await fill0052(sql);
  const [mv] = await sql`select (select count(*)::int from class.course_mocks where included) as on, (select count(*)::int from class.term_mocks) as was, (select count(*)::int from class.course_mock_skips) as skips, (select count(*)::int from class.mock_skips) as skips0`;
  eq([mv.on, mv.skips, mv.on > 0, mv.skips > 0], [mv.was, mv.skips0, true, true], "모두 옮김");
  for (const [i, e] of emails.entries()) {
    eq((await call({ action: "userSave", token: T.owner, email: e, status: "approved", memberships: [
      { workspace_id: "weiz", area: "scores_weekly", role: "editor" }, { workspace_id: "weiz", area: "class", role: "editor" }] })).status, 200);
    T[`t${i + 1}`] = await login(e);
  }
  for (const c of w.courses) schoolsOf[c] = Object.fromEntries((await sql`select s.id::text as id, s.school_name from people.students s join class.enrollments e on e.student_id = s.id where e.course_id = ${c} and s.school_name <> ''`).map((x) => [x.id, x.school_name]));
  eq(w.students.length, 160);
  eq(w.sessions[0].length, 40);
}});

/** 같은 이름 구별 글 same(틀24) · 학생의 학교 schools(실전특강 표의 '학교' 칸)는 더한 칸 — same 은 이 자료에 같은 이름이 없어 빈 것인지, schools 는 그 과정 학생의 명부 학교와 같은지 보고 뺀다 */
const schoolsOf: Record<string, J> = {};
const noSame = (course: number) => (j: J): J => { const { same, schools, ...x } = j; eq(same, {}, "같은 이름 없음"); eq(schools, schoolsOf[course], "학교 = 명부"); return x; };
/** 고정할 조회 목록: [이름, 사람, 동작, 보낼 값, 고를 칸(옛 응답 모양만)] */
function calls(): [string, string, string, J, ((j: J) => unknown)?][] {
  const [tP, tQ] = w.terms, [cP, cQ] = w.courses;
  const out: [string, string, string, J, ((j: J) => unknown)?][] = [
    // 반 줄에 정원 cap · 석차 묶음 rank_grp 를 더함(0040·실전특강 반편성) — 옛 칸만 비교
    ["classMeta", "owner", "classMeta", {}, (j) => ({ ...j, homerooms: undefined, links: undefined, courses: j.courses.map(({ school_year: _y, ...c }: J) => c), classes: j.classes.map(({ cap: _c, rank_grp: _g, ...k }: J) => k), staff: j.staff.map(({ title: _t, email: _e, phone: _h, memo: _o, ...x }: J) => x) })], // 메일 · 전화 · 비고는 12-31 에 뺌(남의 연락처 — class_test 가 지킴)
    // 강사 직함(0044, 항목 175)은 더한 칸 · homerooms(0057, 학기마다 반 담임)는 더한 목록 · links(왼쪽 바로가기 주소)는 더한 칸
    ["classTerm P", "owner", "classTerm", { term_id: tP }, noSame(cP)],
    ["classTerm Q", "owner", "classTerm", { term_id: tQ }, noSame(cQ)],
    ["weeklyStatus P", "owner", "weeklyStatus", { term_id: tP }, (j) => j.rows.map((r: J) => ({ session_id: r.session_id, class_id: r.class_id, total: r.total, filled: r.filled }))],
    ["weeklyStatus Q", "t1", "weeklyStatus", { term_id: tQ }, (j) => j.rows.map((r: J) => ({ session_id: r.session_id, class_id: r.class_id, total: r.total, filled: r.filled }))],
    ["rulesGet P", "owner", "rulesGet", { course_id: cP }, ({ used: _u, own_terms: _o, ...j }: J) => { const { own: _w, points: _p, ...rules } = j.rules; return { ...j, rules }; }], // 걸리는 학기 · 학생 수 used(바꾸기 확인 창) · 학기마다 따로 정했는지 own · own_terms(0047) · 감점 가점 points(0048)는 더한 칸
    ["mockMaxList P", "owner", "mockMaxList", { term_id: tP }],
    ["rosterList P", "owner", "rosterList", { course_id: cP }, (j) => { const { own, join: _j, ...x } = noSame(cP)(j) as J; eq(own, null); return { ...x, rows: j.rows.map(({ prev_class: _p, homeroom_staff_id: _h, home_inh: _i, moved: _m, ...r }: J) => r) }; }], // 지난 반 · 담임(0044, 항목 175) · 맡은 반(own, 원장은 null) · 들어온 날을 묻는 데 쓰는 join · moved 는 더한 칸
    ["alertsTerm P 원장", "owner", "alertsTerm", { term_id: tP }],
    ["alertsTerm P 강사", "t2", "alertsTerm", { term_id: tP }],
    ["alertsTerm P 칸", "t1", "alertsTerm", { term_id: tP, session_id: w.sessions[0][6], class_id: w.classes[0][1] }],
    ["focusData P", "owner", "focusData", { term_id: tP }, ({ classes, follows }: J) => oldTest({ classes, follows })], // 기간 글 · 오늘 날짜는 빼고 명단 · 점수 · 조치 기록을 고정(12-31 — 차수로 끊지 않고 반 명단과 같은 점수)
    ["homeData 원장", "owner", "homeData", {}, oldHome],
    ["homeData 강사", "t2", "homeData", {}, oldHome],
    ["weeklyBackup P", "owner", "weeklyBackup", { term_id: tP }, noHead],
    ["weeklyBackup Q", "owner", "weeklyBackup", { term_id: tQ }, noHead],
  ];
  // evalClass 에 더한 칸(모의 빼기 화면 — 총괄 결정 12-22): 셈 방식 mock_mode · act_mode · test_mode · mock_miss · 감점 가점 points(0048) · 빼기 skips · 회차 id · name. 빼고 비교(셈 숫자는 그대로인지 지킴) · 기록 수 nrec
  const oldEval = (j: J) => { const { points: _p, mock_mode: _m, act_mode: _a, test_mode: _t, mock_miss: _x, skips: _s, ...x } = j; return { ...x, on_date: null, rows: x.rows.map(({ nrec: _r, ...r }: J) => ({ ...r, comp: Object.fromEntries(Object.entries(r.comp as J).map(([k, { behN: _b, ...c }]: [string, J]) => [k, c])) })), rounds: x.rounds.map(({ id: _i, name: _n, ...r }: J) => r) }; }; // nrec(기록 수 — 총괄 12-23) · 과목 항목의 behN(태도 지적 횟수)도 더한 칸
  for (const [ti, t] of w.terms.entries()) {
    for (const c of w.classes[ti]) {
      out.push([`evalClass ${ti}-${c}`, "owner", "evalClass", { term_id: t, class_id: c, on_date: "2026-12-19" }, oldEval]); // 기준일을 정해 둠(없으면 오늘 — 입시 일꾼 보고 12-20). 이 가지의 기준값은 응답 on_date 를 뺀 것이라 빼기도 둠
      for (const k of [1, 2, 3]) out.push([`reportData ${ti}-${c}-${k}`, "owner", "reportData", { term_id: t, class_id: c, k }, oldWords]);
    }
    out.push([`evalRounds ${ti}`, "owner", "evalRounds", { term_id: t }, ({ year: _y, year_mocks: _m, ...j }) => ({ ...j, rounds: j.rounds.map(({ cuts: _c, skips: _s, ...r }: J) => r) })]); // 과정 학년도 목록 year · year_mocks(12-29) · 빼기 확인 창의 수 cuts · skips 는 더한 칸
    for (const v of ["group", "mock"]) out.push([`evalResult ${ti} ${v}`, "owner", "evalResult", { term_id: t, view: v, class_id: w.classes[ti][0], rank_grp: "", on_date: ti ? "2025-05-01" : "2025-07-01" }]);
    out.push([`evalResult ${ti} class`, "owner", "evalResult", { term_id: t, view: "class", class_id: w.classes[ti][1], on_date: ti ? "2025-05-01" : "2025-07-01" }, (j) => ({ ...j, side: { ...j.side, alerts_open: null } })]);
    for (let rd = 1; rd <= (ti ? 2 : 10); rd++) {
      out.push([`evalScores ${ti}-${rd}`, "owner", "evalScores", { term_id: t, round_no: rd }]);
      out.push([`mockSheet ${ti}-${rd}`, "owner", "mockSheet", { term_id: t, round: rd }]);
      out.push([`mockSheet ${ti}-${rd} 반`, "owner", "mockSheet", { term_id: t, round: rd, class_id: w.classes[ti][rd % 4] }]);
    }
  }
  // 기록 줄에 적극성 등급 act_g 를 더함(주간 기록 A1) — 옛 칸만 비교
  for (const s of [w.sessions[0][0], w.sessions[0][3], w.sessions[0][5]]) out.push([`weeklySheet ${s}`, "t1", "weeklySheet", { session_id: s, class_id: w.classes[0][0] }, (j) => ({ ...j, records: j.records.map(({ act_g: _a, ...r }: J) => r) })]);
  return out;
}

Deno.test({ name: "계산 고정: 지금 화면이 쓰는 조회의 응답이 고치기 전과 글자 그대로 같음(시각만 뺌)", ...opts, fn: async () => {
  const got: Record<string, string> = {};
  for (const [name, who, action, body, pick] of calls()) {
    const r = await W(who, action, body);
    eq(r.status, 200, `${name}: ${JSON.stringify(r.json).slice(0, 200)}`);
    got[name] = await sha(pick ? pick(r.json) : r.json);
  }
  // 계산이 실제로 무언가를 내는지(빈 응답끼리 같은 것이 아닌지) 몇 가지를 손으로 본다
  const ev = (await W("owner", "evalClass", { term_id: w.terms[0], class_id: w.classes[0][0] })).json;
  ok(ev.rows.length >= 18 && ev.rows.some((r: J) => r.final != null && r.rank > 0), "평가 대시보드 계산 결과가 있음");
  const ms = (await W("owner", "mockSheet", { term_id: w.terms[0], round: 3 })).json;
  ok(ms.rows.some((r: J) => r.miss) && ms.rows.some((r: J) => r.skip) && ms.rows.some((r: J) => r.out && r.rank != null), "과학 빈칸·빼기·특강 밖 응시자(응시자 전체 석차)");
  ok(ev.rows.some((r: J) => r.paused) || (await W("owner", "evalClass", { term_id: w.terms[0], class_id: w.classes[0][0], on_date: "2025-06-01" })).json.rows.some((r: J) => r.paused), "휴회 학생");
  if (WRITE) {
    await Deno.writeTextFile(GOLD, JSON.stringify(got, null, 1) + "\n");
    console.log(`기준값 ${Object.keys(got).length}개를 썼습니다`);
    return;
  }
  const want = JSON.parse(await Deno.readTextFile(GOLD)) as Record<string, string>;
  eq(Object.keys(got).sort(), Object.keys(want).sort(), "고정한 조회 목록이 같음");
  const diff = Object.keys(want).filter((k) => want[k] !== got[k]);
  eq(diff, [], `응답이 달라진 조회: ${diff.join(", ")}`);
}});

Deno.test({ name: "상위 % · 합계 석차도 석차와 같은 셈: 같은 점수면 같은 상위 %(석차 ÷ 본 학생 수) · 회차 합계가 같으면 같은 석차", ...opts, fn: async () => {
  if (WRITE) return;
  const r9 = (x: number) => Math.round(x * 1e9) / 1e9; let ties = 0, sums = 0;
  for (const t of w.terms) {
    for (const r of (await W("owner", "evalRounds", { term_id: t })).json.rounds as J[]) {
      const A = (await W("owner", "mockSheet", { term_id: t, round: r.no })).json, L = (A.rows as J[]).filter((x) => x.rank != null);
      for (const x of L) eq(x.pconv, Math.round(x.rank / A.cnt * 1000) / 10, `${r.no}회 ${x.name}: 석차 ${x.rank} ÷ ${A.cnt}명`);
      ties += L.filter((x) => L.some((y) => y.conv !== x.conv && r9(y.conv) === r9(x.conv))).length;
    }
    const S = ((await W("owner", "evalResult", { term_id: t, view: "mock", on_date: "2025-07-01" })).json.rows as J[]).filter((x) => x.sum != null);
    for (const x of S) eq(x.sum_rank, 1 + S.filter((y) => r9(y.sum) > r9(x.sum)).length, `${x.student.name} 합계 석차`);
    sums += S.filter((x) => S.some((y) => y.sum !== x.sum && r9(y.sum) === r9(x.sum))).length;
  }
  ok(ties > 0 && sums > 0, `끝자리만 다른 동점이 자료에 있음: 회차 ${ties} · 합계 ${sums}`);
}});

Deno.test({ name: "성적표의 석차 기준: 회차에 정한 기준이 그대로 실리고(3회 = 응시자 전체 · 나머지 = 특강 수강생), 평균은 그 기준 인원의 평균", ...opts, fn: async () => {
  if (WRITE) return;
  const t = w.terms[0], want = new Map(((await W("owner", "evalRounds", { term_id: t })).json.rounds as J[]).map((r) => [r.no, r.rank_basis])), avg = new Map<number, number>();
  eq([want.get(1), want.get(2), want.get(3)], ["course", "course", "all"]);
  let outs = 0, seen = 0;
  for (const no of [1, 2, 3]) {
    const L = ((await W("owner", "mockSheet", { term_id: t, round: no })).json.rows as J[]).filter((x) => x.conv != null && !x.skip), kids = want.get(no) === "all" ? L : L.filter((x) => !x.out);
    if (no === 3) outs = L.filter((x) => x.out).length;
    avg.set(no, kids.reduce((a, x) => a + x.conv, 0) / kids.length);
  }
  for (const c of w.classes[0]) for (const r of (await W("owner", "reportData", { term_id: t, class_id: c, k: 1 })).json.reports as J[]) for (const m of r.mock as J[]) {
    eq(m.basis, want.get(m.round), `${m.round}회 기준`);
    if (m.conv.v != null) { ok(Math.abs(m.conv.avg - avg.get(m.round)!) < 1e-6, `${m.round}회 평균`); seen++; }
  }
  ok(outs > 0 && seen > 30, `${outs} · ${seen}`);
}});

/** 화면이 처음 보내는 명단 기준일: 오늘, 끝난 학기는 끝 날(web cond.ts onFirst) */
const firstOn = async (t: number): Promise<string> => { const [x] = await sql`select ends_on::text as e from class.terms where id = ${t}`, now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); return x.e && x.e < now ? x.e : now; };
const recOn = (r: J) => r.final != null && r.nrec !== 0; // 화면 표의 '기록 있는 학생'(dash.ts list)

Deno.test({ name: "관리 대상의 반 하위 5 = 반 명단에서 가장 낮은 5명(원장님 12-31): 반마다 같은 학생 · 같은 점수 — 반을 옮긴 학생 · 휴회 · 진행 중인 학기도", ...opts, fn: async () => {
  if (WRITE) return;
  const { focusPick } = await import("../../supabase/functions/api/lib/class_focus.ts");
  let seen = 0;
  const same = async (what: string) => {
    for (const [ti, t] of w.terms.entries()) {
      const on_date = await firstOn(t), fo = (await W("owner", "focusData", { term_id: t })).json;
      eq(fo.classes.map((c: J) => c.id), w.classes[ti], "반마다 한 묶음");
      for (const c of fo.classes as J[]) {
        const ev = (await W("owner", "evalClass", { term_id: t, class_id: c.id, on_date })).json, list = (ev.rows as J[]).filter(recOn);
        const five = list.length > 5 ? [...list].sort((a, b) => a.final - b.final).slice(0, 5).map((r) => r.final) : null; // 손으로 센 가장 낮은 다섯
        const low = focusPick(list as { final: number | null }[]) as unknown as J[];
        eq((c.focus as J[]).map((r) => [r.student_id, r.score]), low.map((r) => [r.student_id, r.final]), `${what} · 학기 ${ti} 반 ${c.id}`);
        if (five) eq(low.map((r) => r.final), five, "다섯 명 모두 가장 낮은 점수");
        seen += low.length;
      }
    }
  };
  await same("끝난 학기");
  // 진행 중인 학기: 끝 날을 앞날로 늘리면 두 화면 모두 오늘의 반으로 본다. 그 사이 한 명이 반을 옮긴다
  const t = w.terms[0], [e0] = await sql`select ends_on::text as e from class.terms where id = ${t}`, [c1, c2] = w.classes[0];
  const [k] = await sql`select student_id::text as id from class.enrollments where course_id = ${w.courses[0]} and class_id = ${c1} and status = 'active' order by student_id limit 1`;
  await sql`update class.terms set ends_on = current_date + 30 where id = ${t}`;
  const [mv] = await sql`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind) values (${w.courses[0]}, ${k.id}, current_date - 3, ${c1}, ${c2}, '기타') returning id`;
  await sql`update class.enrollments set class_id = ${c2} where course_id = ${w.courses[0]} and student_id = ${k.id}`;
  await same("진행 중인 학기 · 반 옮김");
  await sql`delete from class.class_moves where id = ${mv.id}`;
  await sql`update class.enrollments set class_id = ${c1} where course_id = ${w.courses[0]} and student_id = ${k.id}`;
  await sql`update class.terms set ends_on = ${e0.e} where id = ${t}`;
  ok(seen >= 40, `견준 학생 ${seen}명`);
}});

Deno.test({ name: "반 명단 '전체'(원장님 12-31): 보이는 반 학생을 모두 한 번씩 · 반 석차 · 반 평균은 반 하나를 볼 때와 같음 · 전체 석차 · 카드 평균은 모두 가운데 · 숨긴 반은 빠짐", ...opts, fn: async () => {
  if (WRITE) return;
  for (const [ti, t] of w.terms.entries()) {
    const on_date = await firstOn(t), all = (await W("owner", "evalClass", { term_id: t, class_id: "all", on_date })).json as J, one = new Map<number, J>();
    for (const c of w.classes[ti]) one.set(c, (await W("owner", "evalClass", { term_id: t, class_id: c, on_date })).json);
    eq(all.rows.length, [...one.values()].reduce((n, x) => n + x.rows.length, 0), "학생 수");
    eq(new Set(all.rows.map((r: J) => r.student_id)).size, all.rows.length, "한 번씩");
    for (const r of all.rows as J[]) {
      const { crank, rank: _k, ...x } = r, { rank, ...y } = (one.get(r.class_id)!.rows as J[]).find((z) => z.student_id === r.student_id)!;
      eq([crank, x], [rank, y], "점수 · 지망은 그대로, 반 석차 = 반 하나를 볼 때 석차");
    }
    const list = (all.rows as J[]).filter(recOn), avg = (f: (r: J) => number) => list.reduce((s, r) => s + f(r), 0) / list.length;
    for (const r of list) eq(r.rank, 1 + list.filter((x) => Math.round((x.final - r.final) * 1e9) > 0).length, "전체 석차");
    ok(list.some((r) => r.rank !== r.crank), "두 석차가 다른 학생이 있음");
    ok(Math.abs(all.st.final - avg((r) => r.final)) < 1e-9 && Math.abs(all.st.note - avg((r) => r.note)) < 1e-9, "카드 평균 = 표의 학생 모두");
    eq(all.class_st, Object.fromEntries([...one].map(([c, x]) => [c, x.st])), "반마다의 평균");
    eq(one.get(w.classes[ti][0])!.class_st, undefined, "반 하나를 볼 때는 전과 같은 응답");
  }
  const hide = w.classes[0][3];
  await sql`update class.classes set active = false where id = ${hide}`;
  const less = (await W("owner", "evalClass", { term_id: w.terms[0], class_id: "all", on_date: await firstOn(w.terms[0]) })).json;
  eq([less.rows.some((r: J) => r.class_id === hide), Object.keys(less.class_st).length], [false, 3], "숨긴 반");
  await sql`update class.classes set active = true where id = ${hide}`;
}});

Deno.test({ name: "학생 화면 [실전특강] 탭의 평가 = 평가 화면의 그 학생 줄 · '최근 모의고사 N번'의 N = 그 학생이 본 회 수(값 대조 2026-12-31)", ...opts, fn: async () => {
  let seen = 0, fewer = 0;
  for (const cls of w.classes[0]) {
    const kids = (await W("owner", "evalClass", { term_id: w.terms[0], class_id: cls })).json.rows as J[];
    for (const k of kids.slice(0, 12)) {
      const c = ((await W("owner", "studentClass", { id: k.student_id })).json.courses as J[]).find((x) => x.class_id === cls && x.weekly?.eval);
      if (!c) continue; // 기록이 없는 학생은 평가가 없음
      const d = (await W("owner", "evalClass", { term_id: c.term_id, class_id: cls })).json, me = d.rows.find((x: J) => x.student_id === k.student_id), e = c.weekly.eval;
      eq([e.final, e.rank, e.math, e.sci, e.mock_recent, e.mock_n], [me.final, me.rank, me.math, me.sci, me.mockRecent, me.trend.length], `${cls} ${k.student_id}`);
      seen++; if (me.trend.length < d.rounds.filter((x: J) => x.has).length) fewer++;
    }
  }
  ok(seen > 5 && fewer > 0, `반보다 적게 본 학생이 있어야 뜻이 있다: 본 학생 ${seen} · 적게 본 학생 ${fewer}`);
}});

Deno.test({ name: "리포트 기간(0044): 3회씩과 같은 기간을 저장해도 리포트 · 관리 대상 응답이 고치기 전과 같음 · 저장본을 지우면 처음으로", ...opts, fn: async () => {
  if (WRITE) return;
  const want = JSON.parse(await Deno.readTextFile(GOLD)) as Record<string, string>;
  const pick = calls().filter(([n]) => n.startsWith("reportData") || n.startsWith("focusData"));
  for (const t of w.terms) {
    const v = (await W("owner", "reportPeriods", { term_id: t })).json;
    eq([v.saved, v.periods.every((p: J) => p.rounds.length === 3)], [false, true], "저장본 없음 = 3회씩");
    if (!v.periods.length) continue; // 회차가 3회 미만인 학기(Q)는 기간이 없음
    const r = await W("owner", "reportPeriodSave", { term_id: t, from: [], periods: v.periods.map((p: J) => ({ no: p.no, name: p.name, ids: p.ids })) });
    eq([r.status, r.json.saved], [200, true], JSON.stringify(r.json).slice(0, 200));
  }
  const diff: string[] = [];
  for (const [name, who, action, body, pick1] of pick) {
    const r = await W(who, action, body);
    eq(r.status, 200, name);
    if (await sha(pick1 ? pick1(r.json) : r.json) !== want[name]) diff.push(name);
  }
  eq(diff, [], `3회씩과 같은 기간 저장 뒤 달라진 조회: ${diff.join(", ")}`);
  await sql`delete from class.report_periods`;
}});

Deno.test({ name: "속도: classTerm · weeklyStatus · alertsTerm · homeData(원장·담당 강사) — 5번 재어 가운데 값", ...opts, fn: async () => {
  const t = w.terms[0];
  const cases: [string, string, string, J][] = [
    ["classTerm", "owner", "classTerm", { term_id: t }], ["weeklyStatus", "owner", "weeklyStatus", { term_id: t }],
    ["alertsTerm", "owner", "alertsTerm", { term_id: t }], ["homeData 원장", "owner", "homeData", {}], ["homeData 강사", "t2", "homeData", {}],
  ];
  const line: string[] = [];
  for (const [name, who, action, body] of cases) {
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) { const a = performance.now(); eq((await W(who, action, body)).status, 200); ms.push(performance.now() - a); }
    const mid = ms.sort((a, b) => a - b)[2];
    line.push(`${name} ${Math.round(mid)}ms`);
    ok(mid < 3000, `${name} ${Math.round(mid)}ms`); // 흔들림을 감안한 넉넉한 상한(목표는 1초 — 보고에 잰 값)
  }
  console.log(`속도(가운데 값): ${line.join(" · ")}`);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
