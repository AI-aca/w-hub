// 세부 점수표(항목 171) 분류·배점·기준 정의 — 한 곳. 줄마다 출처(저장소 파일·커밋 · 총괄 홈 reports 파일 · 총괄 메시지)와 인용 글자를 단다.
//   줄 번호는 손으로 적지 않는다: tools/score/gen-criteria.mjs 가 인용 글자를 그 출처에서 찾아 채운다(못 찾으면 멈춤). 분류·기준 수도 손으로 적지 않는다(tools/score/count-criteria.mjs).
//   단계: 대분류(250 넷) › 중분류 › 소분류(배점이 붙는 마지막) › 기준(checks — 기준 하나 × 대상 하나가 잰 건 한 줄).
//   eq: true = 출처에 이 소분류 배점이 없어 같게 나눔 → '총괄 결정(같게 나눔)'(msg_7e04a641bf72 마). p: true = 일꾼 제안(총괄 확정 전).
//   총괄 확정 기준: 총괄 홈 reports/ui/Kz4Pm8Tq2Wd7Rx5.md — 이 정의가 그 파일과 어긋나면 안 된다.
// 출처 꼴: { f: 저장소 파일, c?: 커밋, q } · { r: 총괄 홈 reports 아래 경로, q } · { msg: 총괄 메시지 번호, q }
import { RULE } from "../ui-score-calc.mjs";

export const SCREEN_TOOL = "80061e6c"; // 재는 도구 커밋(ui/frame-117) — 총괄 msg_8fd925e29774
const CALC = { f: "tools/ui-score-calc.mjs", c: SCREEN_TOOL };
const QS = { f: "docs/품질_기준.md" };
const PASS = { r: "ui/Kz4Pm8Tq2Wd7Rx5.md" };
const SEVEN = { r: "ui/Fr117Ck4Tz8Wq3N/쳐낸기록.md" };
const M_REJ2 = "msg_5bdf196454ea", M_REJ3 = "msg_bb1aafde0e68";
const M_TOTAL = "msg_1a829102612d", M_TASK = "msg_679ca4faca21", M_RE = "msg_7e04a641bf72", M_53 = "msg_ae06dd346cb1", M_TOOL = "msg_8fd925e29774";
const s = (base, q) => ({ ...base, q });
const m = (msg, q) => ({ msg, q });
export const EQ_SRC = m(M_RE, "출처에 아래 배점이 없는 곳을 같게 나누는 것은 총괄이 받아들인다");
const BIG4 = [m(M_TOTAL, "대분류 넷에 250씩: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성)"), s(PASS, "- 대분류 넷, 각 250: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성).")];
const NOMEANS = "잴 수단 없음";
/** 같게 나눈 소분류 여럿 */
const eqKids = (parentW, list) => list.map((k) => ({ ...k, w: parentW / list.length, eq: true }));
const one = (id, name, w, src, checks) => ({ id, name, w, why: "이 중분류 아래 하나", src, checks });
/** 총괄이 반드시 넣으라고 한 화면 중분류(msg_7e04a641bf72 나) — 그 낱말 */
const must = (q) => m(M_RE, q);

// ── 화면 › 기계로 재는 중분류: 재는 도구 tools/ui-score-calc.mjs(커밋 80061e6c) 기계 항목 A·B·C·D·E·F·T × 2.5(250/100)
//    소분류 = 그 도구가 깎는 검사 하나. 한 건 = 화면(주소·폭·상태·계정) 하나에서 그 검사의 어긋남이 0 인가(요소·열 단위로 나누는 것은 P3 — 총괄 확정 전).
const SCR = 250 / 100;
const SCREEN1 = "화면(주소 · 폭 1707 또는 390 · 상태 · 계정) 하나 — 폭마다 따로 한 건";
const SCREEN_W = "화면(주소 · 폭 1707 또는 390) 하나 — 폭마다 따로 한 건";
/** 넓은 폭에서만 재는 검사(코드: 폭 768 이상) — 390 은 이 검사의 대상이 아님(세지 않음) */
const WIDE1 = "화면(주소 · 폭 1707 · 상태 · 계정) 하나 — 폭 390 은 이 검사의 대상이 아님(80061e6c ui-score-calc.mjs: 폭 768 이상에서만 잼, 390 건은 세지 않음)";
/** 보기 표만 재는 검사 */
const VIEWT1 = "보기 표가 있는 화면(주소 · 폭 1707 또는 390 · 상태 · 계정) 하나 — 폭마다 따로 한 건, 입력 표만 있는 화면은 이 검사의 대상이 아님(코드가 보기 표만 잼)";
const FAIL = "어긋나면 불합격";
const M_REJ4 = "msg_fe7f8339d953";
/** 사용자 편의 U.E1 · E2 · E4 · E5 도 두 폭(총괄 msg_fe7f8339d953 가 4 결정) */
const UW = (what) => `${what} × 폭(1707 · 390 — 폭마다 따로 한 건)`;
/** 원장님 기능 요구 한 줄(말씀 글자는 공개 저장소에 적지 않음 — 일꾼이 쓴 뜻과 번호만) */
const fw = (no, name) => ({ id: `F.W.${no}`, name: `요구 ${no}번: ${name}`, unit: "그 기능 하나", how: `${NOMEANS}(그 기능을 가상 자료로 끝까지 눌러 보는 시험이 없음)`, pass: `가상 자료로 끝까지 눌러 ${name} 됨` });
// 재는 도구가 하는 것만 적음(총괄 msg_f553881130bd 나): ui_probe 는 창(dialog) 안을 빼고 재고(21줄 등 — 창 안은 S.N6), 표 검사는 머리(thead)가 있는 표만(148~149줄 — 나머지는 S.N5)
const probe = (what) => `일부만 잼: 그려진 화면에서 tests/e2e/ui_probe.ts(80061e6c) 가 잰 ${what} → tools/ui-score-calc.mjs scoreScreen 의 그 검사. 못 잼: 창(dialog) 안(S.N6)${/tables/.test(what) ? " · 머리(thead) 없는 표와 칸 수가 머리와 다른 줄(S.N5)" : ""}`;
/** 재는 도구가 못 재는 부분을 떼어 낸 기준(잴 수단 없음 = 불합격) */
const cut = (id, name, unit, why) => ({ id, name, unit, how: `${NOMEANS}(${why})`, pass: `${name.replace(/(이|가|을|를)?\s*$/, "")} — 어긋남 0` });
const zero = "그 검사의 어긋남 0건";
const chk = (id, name, what, q, extra = {}) => ({ id, name, src: [s(CALC, q), ...(extra.src ?? [])], checks: [{ id: `${id}.t`, name, unit: extra.unit ?? SCREEN1, how: probe(what), pass: extra.pass ?? zero }] });
const gate = (k) => ({ ...k, w: 0, p: true, why: "출처는 이 검사로 위 항목을 깎거나 불합격으로 만들지만 따로 배점이 없음 → 배점 0, 문턱(어긋나면 불합격)" });
/** 기준 이름에 목록 파일의 수를 붙인다 — 수는 gen-criteria 가 그 파일(커밋)에서 세어 넣음(손으로 적지 않음) */
const withCount = (node, countOf) => ({ ...node, checks: node.checks.map((c) => ({ ...c, countOf })) });
/** 배점 0 문턱 소분류 하나(기준 하나) — 품질_기준 4절·7절·9절처럼 '하나라도 어긋나면 불합격'인 줄 */
const gx = (id, name, quotes, check, why = "출처: 하나라도 해당하면 불합격 → 배점 0, 문턱(어긋나면 불합격)") => ({ id, name, w: 0, why, src: quotes.map((q) => s(QS, q)), checks: [{ id: `${id}.t`, name, how: NOMEANS, ...check }] });
/** 총괄 확정 기준(reports/ui/Kz4Pm8Tq2Wd7Rx5.md) 줄로 문턱 하나 */
const gp = (id, name, quotes, check, why = "총괄 확정 기준 — 배점 0, 문턱(어긋나면 불합격)") => ({ id, name, w: 0, why, src: quotes.map((q) => s(PASS, q)), checks: [{ id: `${id}.t`, name, how: NOMEANS, ...check }] });
/** 대분류마다: 코드가 뽑은 대상 수 = 실제로 잰 수(총괄 확정 기준 2절 셋째) */
const ALLMEASURED = (big, what) => ({ id: `${big}.Z`, name: "빠짐없이 잼", w: 0, why: "총괄 확정 기준 2절 — 문턱은 건수가 아니라 빠짐없음 → 배점 0, 문턱(어긋나면 불합격)", src: [s(PASS, "- 문턱은 건수가 아니라 빠짐없음이다: 코드가 뽑은 대상 수 = 실제로 잰 수."), m(M_REJ3, "총괄 기준 13줄 \"코드가 뽑은 대상 수 = 실제로 잰 수\" 를 재는 기준이 없다. 대분류마다 문턱으로 넣는다.")],
  kids: [{ id: `${big}.Z1`, name: "코드가 뽑은 대상 수 = 실제로 잰 수", w: 0, why: "위와 같음(어긋나면 불합격)", src: [s(PASS, "코드가 뽑은 대상 수 = 실제로 잰 수")],
    checks: [{ id: `${big}.Z1.t`, name: `이 대분류 기준마다 코드가 뽑은 대상 수 = 실제로 잰 건 수(${what})`, unit: "이 대분류의 기준 하나", how: "score-all 이 대상 목록(tools/score/targets.mjs 출력)과 잰 결과 줄 수를 기준마다 견줌(아직 안 돌림)", pass: "뽑은 대상 수 = 잰 건 수" }] }] });
/** 일곱 기준 A~G 글(총괄 홈 reports/ui/Fr117Ck4Tz8Wq3N/쳐낸기록.md — 총괄이 쓴 기준. G 의 괄호 안은 총괄이 줄인 요약) */
/** 기준 E 글은 총괄 결정으로 고침(모음 화면(홈)은 주된 단추가 없음 — S.E3 과 맞춤, 총괄 msg_e4f117a06902 가 어긋남 3) */
const E_NAME = "기준 E: 넣는 · 목록 화면은 주된 단추가 하나이고 같은 자리(머리 오른쪽), 모음 화면(홈)은 주된 단추가 없다(총괄 msg_e4f117a06902 결정 — Fr117 글 '화면마다 주된 단추는 하나'를 고침)";
const SEVEN_TXT = {
  A: "같은 것은 같은 모양: 단추·링크·고르기·알약·표(줄·칸 선·머리)·정렬이 세 화면에서 한 벌.",
  B: "같은 정보·같은 기능이 한 화면에 두 번 나오지 않는다.",
  C: "눌리는 것은 눌리게 보이고 이름이 있다. 눌리지 않는 것은 눌리게 보이지 않는다.",
  D: "한 칸의 머리와 내용은 같은 정렬. 기본 가운데, 길게 쓰는 글만 왼쪽.",
  E: "화면마다 주된 단추는 하나, 같은 자리(머리 오른쪽).",
  F: "빈 곳이 한쪽에 뭉쳐 남지 않는다. 남으면 까닭이 있어야 한다.",
  G: "원장님이 이미 하신 말씀(reports 의 owner-words 요약: 표 가운데 정렬, 묶음 이름은 줄과 구별, 긴 안내 문장 금지, 글자 없는 단추 금지, 같은 정보 한 곳)에 어긋나지 않는다.",
};
const E1HOW = "검수 일꾼의 찾기 시험 — tests/e2e/score_ux.spec.ts U.E1(사용 안내 단계를 실제 브라우저로 따라 누름 · audit:find 가 들어오기 전 길, 품질_기준 81줄). 계정 = 선생님(편집) 계정, 원장 일(사용 안내 owner)만 원장 계정, 시작 화면이 스스로 다른 계정으로 들어가는 일(h-view 열람)은 그 계정. 이 가지에 올리기 전이라 지금 값은 참고";
const E2U = UW("화면 × 누르는 것 하나");
const B1NAME = ["가상 자료로 그 기능 화면에 실제로 눌러 들어감", "가상 자료를 그 기능에 실제로 눌러 넣음", "넣은 것을 실제로 눌러 저장함", "다시 열어 저장한 값이 그대로인지 확인함", "저장한 것을 실제로 눌러 고침", "지우기가 있는 기능은 실제로 눌러 지움, 지우기가 없는 기능만 되돌리기로 봄", "권한 없는 계정으로 그 기능의 서버 동작이 막힘"];
const B1UNIT = "기능 지도 legacy 줄(기능) 하나 × 그 기능을 쓰는 권한 계정(원장 · 관리자 · 선생님 편집 · 열람 가운데 그 기능 권한이 있는 계정마다 따로 한 건 — 품질_기준 163줄 '권한이 다른 계정으로도') — status '없앰'(원장님 결정으로 넣지 않음) 줄은 이 기준의 대상이 아님(그 줄은 F.B2a.decided · F.B2a.decdoc 만)";
const B1DONE = "(코드 읽기 · 계산 함수만 돌린 것은 치지 않음)";
const B1PASS = ["들어감" + B1DONE, "넣음" + B1DONE, "저장함" + B1DONE, "값이 그대로" + B1DONE, "고침" + B1DONE, "지움(지우기가 없는 기능만 되돌리기)" + B1DONE, "권한 없는 계정의 그 서버 동작이 모두 거부됨(401 · 403 · 404)"];
const M_REJ5 = "msg_68dc15daa130";
const M_REJ6 = "msg_f553881130bd";
const M_REJ7 = "msg_e4f117a06902";
const M_W6 = "msg_53d44d229d29"; // S.W6 를 바뀐 확정 절차에 맞춤
/** 재는 도구(80061e6c ui-score-calc.mjs scoreScreen)가 읽는 화면 결과 칸 — ui_probe.ts 398줄 return 의 칸 + score_screens 가 더하는 칸(delAsk · helps · forbidden) */
const PROBE_KEYS = ["side", "hasCenter", "crumb", "marks", "sets", "controls", "nameless", "looksPress", "texts", "hrefs", "tables", "pri", "priOut", "blanks", "sizes", "small", "clipped", "overflowX", "nums", "env", "filters", "strips", "sideOne", "whoWords", "rowGaps", "screenBlank", "selWidths", "hoverLeft", "focusLeft", "delAsk", "helps", "forbidden"];
const kindQ = (k) => (/^[a-z]+$/.test(k) ? `${k}: ${RULE.LIMIT[k]}` : `"${k}": ${RULE.LIMIT[k]}`);

const scrMachine = [
  { id: "S.A", name: "A 같은 모양", w: 20 * SCR, why: "출처 배점 20 × 2.5", src: [s(CALC, "A 같은 모양 20")], kids: [
    { id: "S.A1", name: "종류마다 모양 가짓수", w: 15 * SCR, why: "출처 '종류마다 15/종류 수' — 15 × 2.5", src: [s(CALC, "const per = 15 / Object.keys(RULE.LIMIT).length;"), s(CALC, "if (!g) { A += per; continue; }")],
      kids: Object.keys(RULE.LIMIT).map((k, i) => ({ id: `S.A1.${i + 1}`, name: `${k} 모양 가짓수 · 막힌 것 꼴`, w: (15 / Object.keys(RULE.LIMIT).length) * SCR, why: "출처 per × 2.5",
        src: [s(CALC, kindQ(k)), s(CALC, "if (n <= RULE.LIMIT[k] && !offBad.length) A += per;")],
        checks: [{ id: `S.A1.${i + 1}.t`, name: `${k} 모양 ≤ ${RULE.LIMIT[k]}가지 · 막힌 것이 열린 것과 같은 꼴`, unit: SCREEN1, how: `${probe("controls(KEY 꼴) — main 안 단추 · 링크만(ui_probe 46)")} · 위 띠 · 왼쪽 목록의 단추 · 링크(S.N8)`, pass: zero }] })) },
    { id: "S.A2", name: "표 꼴", w: 5 * SCR, why: "출처 '표 5' × 2.5", src: [s(CALC, "// A 같은 모양(20): 종류마다 15/종류 수 + 표 5"), s(CALC, "A += Math.max(0, At);")], kids: eqKids(5 * SCR, [
      chk("S.A2.1", "표 줄 높이 섞임", "tables.tdH", "표 줄 높이 ${tdSet.join(\"·\")}px 섞임"),
      ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 칸 사이마다 선이 있는지(재는 도구는 선 있는 칸이 하나라도 있으면 있음 — ui_probe 184 · calc 83, S.A2.2.each)` }, cut("S.A2.2.each", "표의 칸 사이마다 세로 선이 있음", SCREEN1, "ui_probe 는 표에 선 있는 칸이 하나라도 있는지만 셈")] }))(chk("S.A2.2", "표 칸 사이 세로 선", "tables.vlines", "표에 칸 사이 세로 선 없음")),
      chk("S.A2.3", "표 칸 글이 두 줄로 쌓임", "tables.cols.multi", "글이 두 줄로 쌓인 칸"),
      chk("S.A2.4", "칸 속 요소 종류 가짓수", "tables.cols.kinds", "칸 속 꼴 ${ks.length}가지(한 칸에 한 가지)", { src: [must("칸 속 요소 종류 가짓수")] }),
    ]) },
    { id: "S.A3", name: "A 에서 깎기만 하는 검사", w: 0, p: true, why: "출처는 A 에서 2점씩 깎지만 따로 배점이 없음 → 배점 0, 문턱(어긋나면 불합격). 깎기만 하는 검사를 문턱으로 둔 것은 일꾼 제안(p) — S.X4(재는 도구가 즉시 불합격으로 만듦, 총괄 msg_5bdf196454ea 다) · S.N4(총괄 msg_68dc15daa130 1 지시)와 정한 이가 달라 p 가 다름", src: [s(CALC, "A = Math.max(0, A - 2)")], kids: [
      gate(chk("S.A3.1", "같은 줄 고르기 칸 폭", "selWidths", "같은 줄 고르기 칸 폭 ${ws.length}가지")),
      gate(chk("S.A3.2", "왼쪽 묶음 제목 구별", "side.grp · side.item", "왼쪽 묶음 제목이 줄과 구별 안 됨")),
      gate(chk("S.A3.3", "나란한 같은 칸 속 구성", "sets", "나란한 같은 칸(${s.cls})의 속 구성이 다름")),
    ] },
  ] },
  { id: "S.B", name: "B 되풀이", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "B 되풀이 15")], kids: eqKids(15 * SCR, [
    ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 본문 카드 글 · 목록 · 표 글(S.N9)` }] }))(chk("S.B1", "같은 글자 두 번", "texts(ui_probe 82 leafSel — 위 띠 · 왼쪽 목록 · 머리 · 숫자 카드 · 카드 머리 글자만)", "같은 글자 \"${text}\" ${ts.length}번")),
    chk("S.B2", "같은 수 두 곳", "nums", "같은 수 ${n} 이(가) ${hit.length}곳"),
    chk("S.B3", "거름 묶음 수", "filters", "거름 묶음 ${p.filters.length}곳(상한 ${RULE.FILTER_GROUPS})", { src: [must("거름 묶음 수")] }),
    chk("S.B4", "줄 하나짜리 묶음 제목", "sideOne", "에 줄이 하나뿐(묶음 제목이 줄을 되풀이)", { src: [must("줄 하나짜리 묶음 제목")] }),
    chk("S.B5", "같은 곳으로 가는 것 둘", "hrefs", "같은 곳(${h})으로 가는 것 ${sels.length}개"),
    chk("S.B6", "경로 끝 = 화면 제목", "crumb", "경로 마지막 마디 = 화면 제목"),
    ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 글자가 안내 · 도움 · 사용법이 아닌 단추끼리 같은 것을 여는지(S.B7.other)` }, cut("S.B7.other", "안내류가 아닌 단추 둘이 같은 것(창 · 화면)을 엶", "화면(주소 · 폭 1707 또는 390 · 자료 있음 상태 · 계정) 하나", "score_screens 102줄은 글자가 안내 · 도움 · 사용법인 단추만 눌러 봄")] }))(chk("S.B7", "같은 것을 여는 단추 둘", "helps(score_screens.spec.ts helpsOf 가 위 띠 · 왼쪽 목록 · 본문(머리 포함)에서 눌러서 연 것 — 글자가 안내 · 도움 · 사용법인 단추만, 자료 있음 상태에서만 잼)", "같은 것을 여는 단추 ${l.length}개(연 것: ${o})", { unit: "화면(주소 · 폭 1707 또는 390 · 자료 있음 상태 · 계정) 하나 — 다른 상태는 이 검사의 대상이 아님(코드가 자료 있음 상태에서만 잼)" })),
    chk("S.B8", "한 칸에 서로 다른 정보 둘", "tables.cols.two", "한 칸에 서로 다른 정보 둘 ${col.two}줄"),
  ]) },
  { id: "S.C", name: "C 이름·눌림", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "C 이름·눌림 15")], kids: eqKids(15 * SCR, [
    chk("S.C1", "글자 없는 누르는 것", "nameless", "if (p.nameless.length) { C -= 5 * p.nameless.length;"),
    chk("S.C2", "눌리지 않는데 눌리는 듯한 것", "looksPress", "눌리지 않는데 눌리는 듯한 것 ${p.looksPress.length}개"),
    chk("S.C3", "지우는 동작의 모양", "controls(del · del-row 와 다른 누르는 것의 꼴)", "지우는 것이 다른 누르는 것과 같은 꼴 ${same.length}개", { src: [must("지우는 동작의 모양")] }),
    ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 13번째부터 · 글자 없이 data-del 만 붙은 · main 밖의 지우는 단추(S.C4.rest)` }, cut("S.C4.rest", "13번째부터의 지우는 단추 · 글자 없이 data-del 만 붙은 단추 · main 밖의 지우는 단추도 누르면 물음", "화면(주소 · 폭 1707 또는 390 · 자료 있음 상태 · 계정) 하나", "score_screens 141 · 146 은 main 안에서 글자가 삭제 · 지우기 · 없애기로 끝나는 단추를 글자마다 첫 하나, 12가지까지만 누름")] }))(chk("S.C4", "지우는 것을 누르면 묻는가", "delAsk(score_screens.spec.ts delAskOf 가 보이는 지우는 단추를 글자마다 하나씩 12개까지 눌러 봄 — 묻지 않는 단추가 나오면 거기서 멈춤, 자료 있음 상태에서만 잼)", "지우는 것을 눌러도 묻지 않음", { unit: "화면(주소 · 폭 1707 또는 390 · 자료 있음 상태 · 계정) 하나 — 다른 상태는 이 검사의 대상이 아님(누를 자료가 없음)" })),
    chk("S.C5", "한 칸에 누르는 것 둘 이상", "tables.cols.many", "에 누르는 것이 ${RULE.CELL_CTL}개 넘는 줄 ${col.many}개", { src: [must("한 칸에 누르는 것 둘 이상")] }),
    chk("S.C6", "한 칸에 보는 일과 할 일", "tables.cols.acts", "{ C -= 3; add(\"C\", `표 칸 \"${col.head}\" 에 보는 일과 할 일이 섞임"),
    chk("S.C7", "뜻 모를 표시", "marks", "뜻을 알 수 없는 표시(범례·글자 이름표 없음)"),
  ]) },
  { id: "S.D", name: "D 정렬", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "D 정렬 15")], kids: eqKids(15 * SCR, [
    chk("S.D1", "머리 이름 없는 칸", "tables.cols.thAlign", ": 머리 이름 없음"),
    chk("S.D2", "머리·칸 맞춤 어긋남", "tables.cols.thAlign · tdAlign", "(어긋남)"),
    chk("S.D3", "같은 칸의 같은 요소 가로 자리 편차", "tables.cols.xDev", "의 가로 자리가 줄마다 ${x.range}px 다름", { src: [must("같은 칸의 같은 요소 가로 자리 편차")] }),
    chk("S.D4", "칸끼리 맞춤 섞임", "tables.cols.tdMixed", ": 칸끼리 맞춤 섞임"),
    chk("S.D5", "가운데 정렬 기본", "tables.cols 맞춤", "(기본은 가운데, 긴 글 칸만 왼쪽)"),
  ]) },
  { id: "S.E", name: "E 주된 단추", w: 10 * SCR, why: "출처 배점 10 × 2.5", src: [s(CALC, "E 주된 단추 10")], kids: [
    { ...chk("S.E1", "머리의 채운 단추 0~1", "pri", "if (p.pri.length <= 1) E += 5;"), w: 5 * SCR, why: "출처 'E += 5' × 2.5" },
    { ...chk("S.E2", "주된 단추 자리(머리 오른쪽)", "pri.rightGap · priOut", "if (!p.priOut.length && !far.length) E += 5;"), w: 5 * SCR, why: "출처 'E += 5' × 2.5" },
    { id: "S.E3", name: "화면 종류에 맞는 주된 단추 수", w: 0, p: true, why: "출처는 E 를 0 으로 하거나 5 깎지만 따로 배점이 없음 → 배점 0, 문턱(어긋나면 불합격). 깎기만 하는 검사를 문턱으로 둔 것은 일꾼 제안(p) — S.X4 는 재는 도구가 즉시 불합격(instant.push)으로 만들어 총괄 msg_5bdf196454ea 다('instant.push 하는 것을 전부 S.X 에')로, S.N4 는 총괄 msg_68dc15daa130 1 지시로 정해져 p 가 없음",
      src: [s(CALC, "if (kind === \"모음\" && p.pri.length) { E = 0;"), s(CALC, "if (kind !== \"모음\" && !p.pri.length) { E = Math.max(0, E - 5);")],
      checks: [{ id: "S.E3.t", name: "모음 = 0개 · 넣는·목록 = 1개 이상", unit: SCREEN1, how: probe("pri") + " · 화면 종류는 docs/ui-score/화면종류.json", pass: zero }] },
  ] },
  { id: "S.F", name: "F 빈 곳·간격", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "F 빈 곳·간격 15")], kids: eqKids(15 * SCR, [
    chk("S.F1", "보기 표 오른쪽 빈 폭(보기 표만 — 넣는 표는 이 검사의 대상이 아님)", "tables.blankRight(넓은 폭)", "표 오른쪽 빈 폭 ${t.blankRight}%(상한 ${RULE.BLANK_RIGHT}%)", { unit: WIDE1 }),
    chk("S.F2", "보기 표의 칸 사이 간격 상한", "tables.gaps(보기 표만 — 입력 표는 대상 아님)", "칸 사이 글자 간격 최대 ${mx}px(상한 ${RULE.GAP_MAX})", { unit: VIEWT1 }),
    chk("S.F3", "보기 표의 칸 사이 간격 하한", "tables.gaps(보기 표만 — 입력 표는 대상 아님)", "칸 사이 글자 간격 최소 ${mn}px(하한 ${RULE.GAP_MIN})", { unit: VIEWT1 }),
    chk("S.F4", "줄·띠의 한쪽 빈 폭", "strips(넓은 폭)", "빈 폭 ${side}%(상한 ${RULE.BLANK_RIGHT}%)", { src: [must("줄·띠의 한쪽 빈 폭")], unit: WIDE1 }),
    chk("S.F5", "표 열의 빈 칸 비율", "tables.cols.blank", "빈 칸 ${col.blank}/${t.rows}줄"),
    chk("S.F6", "줄 안 정보와 누르는 것 사이", "rowGaps", "줄 안 정보와 누르는 것 사이 ${g.gap}px(상한 ${RULE.GAP_MAX})"),
    ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 왼쪽 목록이 .s2 .item 꼴이 아닌 메뉴(ui_probe 266~267 은 그 꼴이 없으면 빈 면 0 — S.F7.other)` }, cut("S.F7.other", "왼쪽 목록이 .s2 .item 꼴이 아닌 메뉴의 빈 면", SCREEN1, "ui_probe 는 aside.side .s2 .item 이 없으면 빈 면을 0 으로 냄")] }))(chk("S.F7", "왼쪽 목록 빈 면", "side.blank", "왼쪽 목록 빈 면 ${p.side.blank}%(상한 ${RULE.SIDE_BLANK}%)")),
    chk("S.F8", "본문 아래 빈 면", "screenBlank", "본문 아래 빈 면 ${p.screenBlank}%(상한 ${RULE.SCREEN_BLANK}%)"),
    chk("S.F9", "나란한 칸 아래 빈 곳", "blanks", "나란한 칸 아래 빈 곳 ${b.empty}px / ${b.of}px"),
  ]) },
  { id: "S.T", name: "T 글자 크기", w: 10 * SCR, why: "출처 배점 10 × 2.5", src: [s(CALC, "T 글자 크기 10")], kids: [
    { ...chk("S.T1", "글자 크기 가짓수", "sizes", "if (sizes.length <= RULE.FONT_SIZES) T += 5;"), w: 5 * SCR, why: "출처 'T += 5' × 2.5" },
    { ...chk("S.T2", "작은 글자", "small", "if (!p.small.length) T += 5;"), w: 5 * SCR, why: "출처 'T += 5' × 2.5" },
  ] },
  { id: "S.X", name: "즉시 불합격", w: 0, why: "출처: 점수와 상관없이 불합격 → 배점 0, 문턱", src: [s(CALC, "즉시 불합격: 가로 넘침 · 글자 잘림 · 머리와 칸 정렬 어긋남 · 글자 없는 누르는 것 · 없애라고 하신 이름")], kids: [
    { ...chk("S.X1", "가로 넘침", "overflowX", "if (p.overflowX > 1) instant.push"), w: 0, why: "위와 같음(어긋나면 불합격)" },
    ((n) => ({ ...n, checks: [{ ...n.checks[0], how: `${n.checks[0].how} · 세로로 잘린 글자(ui_probe 259~260 은 가로로 넘친 것만 — S.X2.v)` }, cut("S.X2.v", "높이가 정해진 칸에서 세로로 잘린 글자(줄 수 제한 포함)", SCREEN1, "ui_probe 는 overflow-x 가 숨김 · 말줄임이고 가로로 넘친 것만 셈")] }))({ ...chk("S.X2", "글자 잘림", "clipped", "if (p.clipped.length) { instant.push"), w: 0, why: "위와 같음(어긋나면 불합격)" }),
    withCount({ ...chk("S.X3", "없애라고 하신 이름", "forbidden(score_screens.spec.ts forbiddenOf 가 docs/ui-score/없앤이름.json 이름을 화면 글자와 CSS ::before · ::after 글자에서 찾음 — 위 띠 이름은 앞뒤가 한글 · 영문 · 숫자가 아니면 '입시▾' 처럼 붙은 꼴도)", "없애라고 하신 이름 ${p.forbidden.join(\" · \")}"), w: 0, why: "위와 같음(어긋나면 불합격)" }, { c: SCREEN_TOOL, f: "docs/ui-score/없앤이름.json", key: "names", what: "없앨 이름" }),
    { ...chk("S.X4", "보는 사람에 맞지 않는 말", "whoWords", "instant.push(`보는 사람에 맞지 않는 말"), w: 0, why: "4줄 머리글의 즉시 불합격 다섯에는 없으나 코드(같은 파일)가 instant.push 함 → 코드대로 문턱(어긋나면 불합격, 총괄 msg_5bdf196454ea 다)" },
    { ...chk("S.X5", "글자 없는 누르는 것", "nameless", "instant.push(`글자 없는 누르는 것"), w: 0, why: "같은 검사가 S.C1(배점 있음)에도 있음 — 같은 잰 값 하나를 S.C1 은 깎기로, 여기는 문턱(어긋나면 불합격)으로 씀(건을 두 번 세지 않음: 불합격 건 집계는 이 문턱 줄로)" },
    { ...chk("S.X6", "머리·칸 정렬 어긋남", "tables.cols.thAlign · tdAlign", "instant.push(`${label} 머리 ${c.thAlign} ≠ 칸 ${c.tdAlign}`)"), w: 0, why: "같은 검사가 S.D2(배점 있음)에도 있음 — S.X5 와 같은 방식(문턱: 어긋나면 불합격)" },
  ] },
  { id: "S.N", name: "잴 수 없는 화면", w: 0, why: "출처: 잴 수 없음 = 불합격 → 배점 0, 문턱", src: [s(CALC, "잴 수 없음: 환경 알림(AI 키 없음 등)이 뜬 화면 — 막힌 단추를 판정할 수 없으므로 불합격.")], kids: [
    { ...chk("S.N1", "환경 알림", "env", "환경 알림 ${env.length}개", { src: [must("환경 알림")] }), w: 0, why: "위와 같음(어긋나면 불합격)" },
    { ...chk("S.N2", "올림·초점 꼴 남음", "hoverLeft · focusLeft", "찍은 화면에 마우스 올림 · 초점 꼴이 남음"), w: 0, why: "위와 같음(어긋나면 불합격)" },
    withCount({ id: "S.N3", name: "화면 종류 적힘", w: 0, why: "위와 같음(어긋나면 불합격)", src: [s(CALC, "if (!kind) unscored.push(\"화면 종류\");"), s(CALC, "//   E 는 화면 종류(docs/ui-score/화면종류.json")],
      checks: [{ id: "S.N3.t", name: "docs/ui-score/화면종류.json 에 그 주소 열쇠가 있음", unit: "화면 주소 하나", how: "화면종류.json kinds 열쇠 = 주소에서 작업공간 다음 부분", pass: "있음" }] }, { c: SCREEN_TOOL, f: "docs/ui-score/화면종류.json", key: "kinds", what: "종류가 적힌 화면" }),
    { id: "S.N4", name: "잰 칸이 빠짐없이 있음(없음과 빈 목록을 구별)", w: 0, why: "재는 도구는 잰 칸이 통째로 없어도 '?? []' 로 어긋남 0 을 냄 — 못 잰 것을 통과로 세지 않게 화면 · 폭마다 칸이 있었는지 봄(총괄 msg_68dc15daa130 1). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ5, "화면 · 폭마다 측정 칸 하나하나가 실제로 있었는지(없음과 빈 목록을 구별) 보는 문턱을 둔다."), s(CALC, "for (const ws of p.selWidths ?? []) {")],
      checks: [cut("S.N4.inner", "칸 안의 값이 '못 찾음'인 것(side.grp · side.item 이 null, side.blank 가 0 — 그 꼴을 못 찾아도 0)을 잰 값과 구별", SCREEN1, "ui_probe 264~267 은 못 찾음과 0 을 같은 값으로 냄 — 고칠 줄은 총괄에게 보냄"), { id: "S.N4.t", name: `재는 도구가 읽는 칸이 화면 결과에 모두 있음(칸: ${PROBE_KEYS.join(" · ")} — 맨 윗 칸만, 칸 안의 값은 S.N4.inner). 빈 목록은 '있음', 칸이 없으면 '없음'. helps · delAsk 는 자료 있음 상태에서만 재므로 다른 상태에서는 null(대상 아님)이고, 자료 있음 상태에서 칸이 없으면(undefined) '없음' — delAsk 가 null(그 화면에 지우는 단추가 없어 delAskOf 가 null 을 냄)인 것은 '있음'(잰 값 = 지우는 단추 0)`, unit: SCREEN1, how: "score-all 이 화면 결과(ui_probe 80061e6c 출력 + score_screens 가 더한 칸)에서 칸마다 undefined 인지 봄(아직 안 돌림). 재는 도구 쪽 고침(scoreScreen 머리에서 빠진 칸을 '잴 수 없음'으로)은 총괄에게 보냄", pass: "화면 결과에 빠진 칸 0" }] },
  ] },
  { id: "S.K", name: "화면끼리 견줌", w: 0, why: "출처에 배점 없음(도구는 따로 목록만 냄) → 배점 0, 문턱(어긋나면 불합격)", src: [must("화면끼리 견줌(표의 선 · 센터 자리 · 주된 단추 자리 · 거름 줄 순서가 화면마다 같은가)"), s(CALC, "/** 여러 화면을 같이 넣으면: 같은 폭에서 종류마다 모양을 합쳐 가짓수를 다시 센다")], kids: [
    ...[["S.K1", "종류마다 모양 가짓수(여러 화면 합침)", "모양 ${g.on.size}가지(세 화면 합침, 상한 ${RULE.LIMIT[k]})"],
      ["S.K2", "표 세로 선이 표마다 같음", "표 칸 사이 세로 선이 표마다 다름"],
      ["S.K3", "표 머리 높이·줄 높이·머리 꼴·세로 선 유무가 화면마다 같음", "{ th: \"머리 높이\", td: \"줄 높이\", st: \"머리 글자 꼴\", vl: \"세로 선 유무\" }"],
      ["S.K4", "제목 옆 센터 표시의 있고 없음이 화면마다 같음", "제목 옆 센터 표시가 화면마다 있고 없음"],
      ["S.K5", "왼쪽 묶음 제목 꼴이 화면마다 같음", "왼쪽 묶음 제목 꼴이 화면마다 다름"]].map(([id, name, q]) => ({ id, name, w: 0, why: "위와 같음(어긋나면 불합격)", src: [s(CALC, q)],
      checks: [{ id: `${id}.t`, name, unit: "crossScreens 에 함께 넣은 화면 묶음의 폭 하나", how: "일부만 잼: tools/ui-score-calc.mjs crossScreens(80061e6c) — 넣는 값은 ui_probe 가 창 안 · 머리 없는 표를 뺀 값. 못 잼: 창 안(S.N6) · 머리 없는 표(S.N5) · 그 폭에 넣은 화면이 하나뿐이라 calc 가 건너뛴 폭(어긋남 0 을 냄 — 대상 화면이 모두 들어갔는지는 S.K9)", pass: zero }] })),
    ...[["S.K6", "주된 단추 자리가 화면마다 같음", "주된 단추 자리"], ["S.K7", "거름 줄 순서가 화면마다 같음", "거름 줄 순서"], ["S.K8", "센터 표시 자리가 화면마다 같음", "센터 자리"]].map(([id, name, q]) => ({ id, name, w: 0, why: "위와 같음(어긋나면 불합격)", src: [must(q)],
      checks: [{ id: `${id}.t`, name, unit: "폭 하나에 함께 넣은 화면 묶음", how: `${NOMEANS}(재는 도구 80061e6c crossScreens 에 이 견줌이 없음${id === "S.K8" ? " — S.K4 는 있고 없음만 견줌" : ""})`, pass: "같음" }] })),
    { id: "S.N5", name: "머리 없는 표 · 칸 수가 다른 줄도 표 검사", w: 0, why: "표 검사(S.A2 · S.B8 · S.C5 · S.C6 · S.D1~D5 · S.X6 · S.F1~F3 · S.F5)는 머리(thead)가 있는 표의 머리와 칸 수가 같은 줄만 잼 — 못 재는 부분을 뗌(총괄 msg_f553881130bd 나). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ6, "표 머리 없는 표, 표가 아닌 목록의 조건 칸 시험도 같다.")],
      checks: [cut("S.N5.t", "머리(thead) 없는 표와 칸 수가 머리와 다른 줄(colspan)에도 표 검사 전부를 함", "보기 표가 있는 화면(주소 · 폭 1707 또는 390) 하나", "ui_probe 148~149 '머리가 없으면 건너뜀' · 151 — 고칠 줄은 총괄에게 보냄")] },
    { id: "S.N6", name: "창 안도 화면 검사", w: 0, why: "ui_probe 는 창(dialog) 안을 모든 검사에서 뺌 — 창 목록을 대상에 넣고 창 안도 같은 검사(총괄 msg_f553881130bd 나). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ6, "창 목록을 대상에 넣고 창 안도 같은 검사를 한다.")],
      checks: [cut("S.N6.t", "화면에서 여는 창마다 창 안에도 S 의 화면 검사 전부를 함", "창 하나 × 폭(1707 · 390 — 폭마다 따로 한 건)", "ui_probe 21 · 47 · 56 · 61 · 69 · 84 · 147 · 251 이 창 안이면 건너뜀, 대상 뽑기에 창 목록이 없음 — 고칠 줄은 총괄에게 보냄")] },
    { id: "S.N7", name: "모두 막힌 종류의 모양", w: 0, why: "S.A1 은 열린 것의 모양만 세고, 막힌 것은 열린 것이 있을 때만 견줌 — 그 종류가 모두 막힌 화면의 막힌 모양 가짓수는 못 잼(총괄 msg_f553881130bd 나 9). 배점 0, 문턱(어긋나면 불합격)", src: [s(CALC, "A = Math.max(0, A - 2)")],
      checks: [cut("S.N7.t", "그 종류가 모두 막힌(흐린) 화면에서도 막힌 꼴 가짓수가 한 벌", SCREEN1, "calc 73~75 는 열린 것이 하나도 없으면 막힌 꼴을 견주지 않음")] },
    { id: "S.N8", name: "위 띠 · 왼쪽 목록의 단추 · 링크 모양", w: 0, why: "S.A1 의 모양 가짓수는 ui_probe 46 이 main 안의 단추 · 링크만 셈 — 위 띠 · 왼쪽 목록을 뗌(총괄 msg_e4f117a06902 나 1). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ7, "[나] 구멍 10(고치거나 일부만 잼으로 적고 뗀다. 그중)")],
      checks: [cut("S.N8.t", "위 띠 · 왼쪽 목록의 단추 · 링크도 종류마다 모양 가짓수 상한 안", SCREEN1, "ui_probe 46 controls 는 main 안만 모음 — 고칠 줄은 총괄에게 보냄")] },
    { id: "S.N9", name: "본문 글의 같은 글자 두 번", w: 0, why: "S.B1 은 ui_probe 82 leafSel(위 띠 · 왼쪽 목록 · 머리 · 숫자 카드 · 카드 머리)의 글자만 견줌 — 본문 카드 글 · 목록 · 표 글을 뗌(총괄 msg_e4f117a06902 나 2). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ7, "[나] 구멍 10(고치거나 일부만 잼으로 적고 뗀다. 그중)")],
      checks: [cut("S.N9.t", "본문 카드 글 · 목록 · 표 글에도 같은 안내 문장이 두 번 나오지 않음", SCREEN1, "ui_probe 82 leafSel 밖의 글은 모으지 않음 — 고칠 줄은 총괄에게 보냄")] },
    { id: "S.K9", name: "화면끼리 견줄 때 그 폭의 대상 화면이 모두 들어감", w: 0, why: "일부 화면만 넣어 돌려도 S.K1~K8 이 통과하지 않게(총괄 msg_68dc15daa130 6). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ5, "대상 화면 목록 전부가 들어갔는지를 조건에 넣는다."), s(CALC, "if (list.length < 2) continue;")],
      checks: [{ id: "S.K9.t", name: "crossScreens 에 넣은 화면 목록 = 그 폭 · 상태 · 계정에서 잰 대상 화면 목록(tools/score/targets.mjs 화면 주소) 전부", unit: "폭 하나", how: "score-all 이 crossScreens 에 넣은 화면과 대상 화면 목록을 견줌(아직 안 돌림)", pass: "빠진 대상 화면 0" }] },
    { id: "S.K10", name: "화면끼리 본문 폭", w: 0, why: "요구 1 · 12 의 '어디는 화면 너비 넓고 어디는 낮고' · '일관성도 없고'는 화면끼리 견줘야 판정함 — S.W1.1 · S.W1.12 는 화면 하나 단위라 뗌(총괄 msg_e4f117a06902 가 일부만 1). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ7, "[가] 일부만(결과 파일의 다섯 줄 전부. 그중)")],
      checks: [cut("S.K10.t", "같은 폭에서 화면끼리 본문(main .content) 폭이 같음(일부러 다른 화면은 까닭이 적힘)", "폭 하나에 함께 넣은 화면 묶음", "ui_probe 가 본문 폭을 돌려주지 않고 crossScreens 에 본문 폭 견줌이 없음 — 고칠 줄은 총괄에게 보냄")] },
  ] },
];

export const TREE = [
  { id: "S", name: "화면", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [...BIG4, m(M_TOOL, "화면 대분류의 출처는 이 커밋으로 댄다.")], kids: [
    ...scrMachine,
    { id: "S.W", name: "원장님 요구 대조", w: 0, why: "총괄 결정: 배점 0, 즉시 불합격 문턱", src: [m(M_RE, "화면에 중분류 \"원장님 요구 대조\"를 새로 둔다(배점 0, 즉시 불합격 문턱)"), s(PASS, "2. 원장님 요구 점검 목록(reports/ui/Ow7Rq2Kd9Lm4Xz8.md) 한 줄씩 대 보기. 어긴 줄 0, 안 본 줄 0.")],
      kids: [{ id: "S.W1", name: "요구 점검 목록 줄마다", w: 0, why: "위와 같음(어긋나거나 안 본 줄이 있으면 불합격)", src: [m(M_53, "요구 점검 목록은 53줄 전부를 대상으로 하되"), m(M_53, "목록은 덧붙여질 수 있으니 줄 수를 손으로 적지 말고 파일에서 센다.")], ownerRows: "ui/Ow7Rq2Kd9Lm4Xz8.md" },
        { id: "S.W2", name: "원장님이 보시고 좋다고 하심", w: 0, why: "품질_기준 6절: 점수보다 원장님 판단이 위 — 배점 0, 문턱(좋다고 하시기 전에는 불합격)", src: [s(QS, "원장님이 보시고 좋다고 하셔야 끝이다."), m(M_REJ3, "품질_기준 154줄 \"원장님이 보시고 좋다고 하셔야 끝\".")],
          checks: [{ id: "S.W2.t", name: "원장님이 보시고 좋다고 하심", unit: "원장님께 보인 화면 묶음 하나(세 장 → 메뉴)", how: "원장님 말씀(총괄이 전달한 글 그대로)", pass: "좋다고 하심" }] },
        { id: "S.W3", name: "화면 기준 만점이 아닌 화면은 원장님께 보이지 않음", w: 0, why: "요구 47번(말씀 글자는 공개 저장소에 적지 않음) — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ3, "47번(100 미만 화면은 보여 주지 않음)은 재는 줄이 표에 없다.")],
          checks: [{ id: "S.W3.t", name: "원장님께 보인 화면 사진마다 그 화면이 이 표의 화면 기준 전부 만점", unit: "원장님께 보인 화면 사진 하나", how: `${NOMEANS}(보낸 사진 목록과 그 판의 점수를 견주는 도구가 없음)`, pass: "화면 기준 만점이 아닌 사진 0" }] },
        { id: "S.W4", name: "원장님께 보이는 사진은 작은 사진(눌러 크게)", w: 0, why: "요구 45번 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ3, "화면 대조 대상이 아니면 어디서 재는지(다른 대분류의 기준 번호)를 적고, 없으면 만든다.")],
          checks: [{ id: "S.W4.t", name: "보낸 사진이 작은 사진으로 보이고 누르면 커짐", unit: "원장님께 보낸 사진 묶음 하나", how: `${NOMEANS}(보낸 사진 묶음을 읽는 도구가 없음)`, pass: "작은 사진으로 보이고 누르면 커짐" }] },
        { id: "S.W5", name: "원장님께 드린 사진은 노트북 폭(1707), 모바일(390)은 따로", w: 0, why: "요구 44번 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ4, "총괄이 원장님께 드린 사진의 폭 = 1707, 근거는 드린 파일")],
          checks: [{ id: "S.W5.t", name: "원장님께 드린 화면 사진의 폭이 1707(모바일 사진은 390 으로 따로 이름 붙임)", unit: "원장님께 드린 사진 파일 하나", how: `${NOMEANS}(총괄이 드린 파일 목록을 읽어 그림 폭을 재는 도구가 없음)`, pass: "폭 1707 또는 모바일로 따로 이름 붙은 390" }] },
        { id: "S.W6", name: "대조 세 번 기록", w: 0, why: "요구 50번 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ4, "대조기록.md 에 1회 · 2회 · 3회 줄이 판마다 있는지 보는 기준을 둔다.")],
          checks: [{ id: "S.W6.t", name: "확정으로 쓰는 판은 대조기록.md 에 1회 · 2회 · 3회 절이 있고 2회 어긋남 0, 3회 절은 둘 중 하나: (가) 전체 대조면 [가] 네 수 모두 0, (나) 남은 건 대조면 바로 앞 전체 대조 판의 커밋과 그 판의 남은 건수 N 이 적혀 있고 N건 모두 고쳐짐", unit: "확정으로 쓰는 기준표 판(커밋) 하나", how: "verify-criteria 기록 표의 마지막 줄('잰 값(S.W6 …)' — 번호는 붙으나 결과 칸이 '잰 값')이 docs/점수/대조기록.md 에서 판마다 '## 1회' · '## 2회' · '## 3회' 절과 2회 절의 '어긋남 N' · 3회 절의 (가) '[가] 빠짐 N · 일부만 N · 어긋남 N · 부당 N' 또는 (나) '앞 전체 대조 판 <커밋> … → 남은 N건, 고쳐진 N건' 을 적음(참고 값 — 맞음 · 어긋남을 내지 않음). 합격 · 불합격은 score-all 이 그 값으로 정함(아직 안 돌림)", pass: "세 절 있음 · 2회 어긋남 0 · 3회 (가) [가] 네 수 0 또는 (나) 앞 전체 대조 판 커밋 · 남은 N 이 적혀 있고 고쳐진 수 = N", src: [m(M_REJ7, "합격 조건: 확정으로 쓰는 판은 2회 · 3회 절이 있고 그 절의 [가] 네 수가 모두 0."), m(M_W6, "3회 절은 둘 중 하나: (가) 전체 대조면 [가] 네 수 모두 0, (나) 남은 건 대조면 바로 앞 전체 대조 판의 커밋과 그 판의 남은 건수 N 이 적혀 있고 N건 모두 고쳐짐")] }] },
        { id: "S.W7", name: "모든 점수의 산정 근거 기록", w: 0, why: "요구 49번 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ3, "화면 대조 대상이 아니면 어디서 재는지(다른 대분류의 기준 번호)를 적고, 없으면 만든다.")],
          checks: [{ id: "S.W7.t", name: "결과의 잰 건마다 근거(잰 값 · 사진 · 시험 이름 · 조회 결과 가운데 하나)가 비지 않음", unit: "결과(총괄 홈 reports/score/<때>/)의 잰 건 한 줄", how: "score-all 결과 줄마다 근거 칸을 셈(아직 안 돌림)", pass: "근거 빈 줄 0" },
            { id: "S.W7.fix", name: "결과의 어긋난 건마다 고칠 곳(화면 · 요소 · 잰 값)이 적힘", unit: "결과의 어긋난 건 한 줄", how: "score-all 결과의 어긋난 줄마다 고칠 곳 칸을 셈(아직 안 돌림)", pass: "고칠 곳 빈 어긋난 줄 0", src: [s(QS, "점수표를 매기고, 깎인 칸마다 \"무엇을 어떻게 고치면 몇 점이 오르는지\"를 적음")] }] },
        { id: "S.W8", name: "요구 목록이 원장님 말씀 원문 전체와 대조됨", w: 0, why: "요구 목록 파일이 스스로 원문 전체와의 대조가 남았다고 적음 — 남은 대조가 끝나기 전에는 목록에 없는 요구가 있을 수 있음. 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ5, "줄마다(의심 포함) 고치거나 까닭을 적는다.")],
          checks: [{ id: "S.W8.t", name: "요구 목록 파일에 '원문 전체와 대조가 남음'이라 적힌 곳 0(대조를 끝내고 빠진 요구를 번호 줄로 덧붙임)", unit: "요구 목록 파일 하나(총괄 홈 reports/ui/Ow7Rq2Kd9Lm4Xz8.md)", how: `${NOMEANS}(원문 전체 파일과 목록을 견주는 도구가 없음 — 남은 대조는 총괄 일)`, pass: "남은 대조 0" },
            cut("S.W8.photo", "사진으로만 짚으신 요구(사진 안의 무엇을 가리키셨는지 글에 없는 것)를 글로 풀어 번호 줄로 넣음", "요구 목록 파일 하나(총괄 홈 reports/ui/Ow7Rq2Kd9Lm4Xz8.md 108줄)", "사진과 요구 목록 줄을 견주는 도구가 없음 — 총괄 일")] },
        { id: "S.W9", name: "네 대분류 모두 만점이 아니면 통과로 보고하지 않음", w: 0, why: "요구 48번 — 규칙 R.pass 를 결과 보고가 지켰는지 판마다 봄. 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ5, "줄마다(의심 포함) 고치거나 까닭을 적는다.")],
          checks: [{ id: "S.W9.t", name: "결과 보고의 대분류 넷(화면 · 사용자 편의 · 기능 구현 · 서버)마다 끝 분류가 모두 만점일 때만 '통과'라 적힘", unit: "결과 보고(총괄 홈 reports/score/<때>/) 하나", how: "score-all 이 결과 보고의 대분류 판정과 끝 분류 점수를 견줌(아직 안 돌림)", pass: "만점 아닌 대분류를 통과로 적은 곳 0" }] },
        { id: "S.W10", name: "돌려보낸 판마다 쳐낸 기록 · 고친 판 · 대조 기록이 이어짐", w: 0, why: "요구 53번 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ5, "24: verify ⑦ 은 지운 줄 0 만 보고 판마다 줄이 덧붙었는지는 안 본다.")],
          checks: [{ id: "S.W10.t", name: "쳐낸기록.md 번호가 1부터 빈 곳 없이 이어지고 쳐낸 줄마다 근거 칸이 비지 않음, 기준표.json 을 올린 판(git 이력)마다 대조기록.md 에 그 판의 1회 대조 절이 있고, 마지막 판이 아닌 판(뒤에 고친 판이 올라간 판)은 쳐낸기록.md 에 그 판 커밋이 적힌 줄이 있음(미달 판을 돌려보낸 기록)", unit: "docs/점수 기록 묶음 하나(잰 커밋)", how: "verify-criteria ⑦ 이 셈 — 맞음 · 어긋남을 냄. 판이 미달이었는지 자체는 2회 · 3회 대조 결과(S.W6)", pass: "쳐낸 번호 빈 곳 0 · 근거 빈 줄 0 · 1회 기록 없는 판 0 · 쳐낸 줄 없는 지난 판 0", src: [m(M_REJ6, "쳐낸 기록의 근거 · 미달 판 돌려보냄")] }] },
        { id: "S.W11", name: "결과 점수표의 숫자를 실제 자료와 다시 대조한 뒤 보고", w: 0, why: "품질_기준 5절 '원장님께 보고하기 전 — 총괄이 점수표의 숫자를 실제 자료 · 저장소와 다시 대조'(넣지 않은 것 18 이 이 일을 R.records 2회로 잘못 보냈음 — 총괄 msg_f553881130bd 가 빠짐 1). 배점 0, 문턱(어긋나면 불합격)", src: [s(QS, "| 원장님께 보고하기 전 |"), s(QS, "총괄은 표의 숫자를 실제 자료와 다시 대조한 뒤 원장님께 보고한다")],
          checks: [{ id: "S.W11.t", name: "원장님께 보고한 결과 점수표마다 총괄이 숫자(잰 건 수 · 합격 수 · 점수)를 실제 자료(결과 파일 · 저장소)와 다시 대조한 기록이 결과 폴더에 있고 어긋남 0", unit: "원장님께 보고한 결과 점수표 하나(총괄 홈 reports/score/<때>/)", how: `${NOMEANS}(대조는 총괄 일 — score-all 이 결과 파일에서 숫자를 다시 세어 결과 보고의 숫자와 견주는 칸을 만들 수 있으나 아직 없음)`, pass: "다시 대조한 기록 있음 · 어긋남 0" }] },
        { id: "S.W12", name: "재는 판을 덮어쓰지 않음", w: 0, why: "총괄 확정 기준 '재는 판은 덮어쓰지 않는다'(총괄 msg_f553881130bd 가 일부만 6). 배점 0, 문턱(어긋나면 불합격)", src: [s(PASS, "재는 판은 덮어쓰지 않는다.")],
          checks: [{ id: "S.W12.t", name: "결과 때 폴더(총괄 홈 reports/score/<때>/)는 한 번만 씀 — 이미 있는 때 폴더에 다시 쓰지 않고, 쓴 뒤 그 폴더 파일 지문(sha256) 목록이 다음 판에도 같음", unit: "결과 때 폴더 하나", how: `${NOMEANS}(score-all 이 쓰기 전에 폴더가 없음을 확인하고 지문 목록을 남기는 일이 아직 없음)`, pass: "덮어쓴 폴더 0" }] },
        { id: "S.W13", name: "위 띠 관리 앞 빈 칸 자리(요구 15 일부)", w: 0, why: "요구 15 의 '실전특강 그 뒤 공란을 두고 우측에 관리' — 차례는 S.W1.15 가 ui_probe texts 로 재고, 관리 앞 빈 칸 자리는 재는 칸이 없어 뗌(총괄 msg_f553881130bd 반대 방향). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ6, "반대 방향 2(F.C4 · S.W1.15 는 잴 수단 없음이라 적었으나 일부를 잼)도 맞게 고친다.")],
          checks: [{ id: "S.W13.t", name: "관리가 맨 오른쪽이고 폭 768 이상에서 앞 메뉴와 관리 사이에 빈 칸 24px 이상", unit: SCREEN_W, how: "공용 틀 커밋 c8970351(가지 ui/frame-117 — 이 가지에 아직 없음)의 tests/e2e/ui_probe2.ts topOrder(위 메뉴 칸 링크마다 글자 · 왼쪽 끝 · 오른쪽 끝)를 tools/ui-score-calc.mjs 237~243 이 봄(768 이상에서 관리 왼쪽 끝 − 앞 링크 오른쪽 끝 < 24 면 어긋남). 그 커밋이 이 가지에 들어오기 전에는 잴 수 없음 = 불합격", pass: "관리 앞 빈 칸 24px 이상(768 이상) · 관리가 맨 오른쪽", src: [m(M_REJ7, "공용 틀 일꾼이 topOrder 를 새로 넣었으니 그쪽을 쓰도록 재는 법 글을 맞춘다. 그 커밋은 c8970351, 가지 ui/frame-117")] }] }] },
    ((z) => ({ ...z, kids: [{ ...z.kids[0], checks: [{ ...z.kids[0].checks[0], how: "일부만 잼: 메뉴 단위 대상 = tools/score/targets.mjs 가 화면 정의(web/src/shared/core/menu.ts MENUS · ADMIN_MENU)에서 뽑은 메뉴 — 메뉴마다 잰 화면이 있는지 score-all 이 견줌(아직 안 돌림). 못 잼: 메뉴 안 화면(왼쪽 목록 · 탭)은 정의가 영역 코드마다 흩어져 화면 측정이 모은 주소뿐(S.Z1.inner)" },
      cut("S.Z1.inner", "메뉴 안 화면(왼쪽 목록 · 탭 · 단추로만 열리는 화면)의 대상 목록을 측정과 따로 정의에서 뽑아 잰 것과 견줌", "메뉴 하나", "메뉴 안 화면 정의가 영역 코드마다 흩어져 있어 targets.mjs 가 아직 못 뽑음 — 지금은 화면 측정(score_screens.spec)이 모은 주소가 대상이자 잰 것")] }] }))(ALLMEASURED("S", "화면 주소 × 폭 1707·390 × 상태 × 계정")),
    { id: "S.R", name: "재는 규칙 지킴", w: 0, why: "총괄 확정 기준 · 재는 도구 머리글 — 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ3, "3~5 는 재는 조건이 아니라 과정 규칙이라고 본다면")], kids: [
      { id: "S.R1b", name: "총괄이 찾은 흠 종류를 빠짐없이 넣음", w: 0, why: "총괄 확정 기준 3절 — 배점 0, 문턱(어긋나면 불합격)", src: [s(PASS, "- 총괄이 찾은 흠의 종류는 프로그램이 재는 항목으로 넣고"), m(M_REJ4, "쳐낸 기록의 흠 종류 수 = 넣은 항목 수 + 잴 수단 없음으로 적은 수")],
        checks: [{ id: "S.R1b.t", name: "총괄이 쳐낸 기록에 적은 흠 종류 수 = 재는 항목으로 넣은 수 + 잴 수단 없음으로 적은 수", unit: "총괄이 쳐낸 기록 하나(총괄 홈 reports/ui/…/쳐낸기록.md)", how: `${NOMEANS}(쳐낸 기록에서 흠 종류를 가려 세는 도구가 없음)`, pass: "흠 종류 수가 같음(빠진 흠 종류 0)" }] },
      gp("S.R1", "총괄이 찾은 흠 종류를 넣은 재는 항목이 고치기 전 사진에서 실제로 잡힘", ["- 총괄이 찾은 흠의 종류는 프로그램이 재는 항목으로 넣고, 넣은 뒤 고치기 전 사진에 돌려 실제로 잡는지 확인한다."], { unit: "총괄이 찾은 흠 종류로 넣은 재는 항목 하나", how: `${NOMEANS}(넣은 항목과 고치기 전 사진을 짝지은 목록이 없음)`, pass: "잡힘" }),
      { id: "S.R2", name: "재는 도구 기준 숫자 · 판정 코드를 승인 없이 바꾸지 않음", w: 0, why: "재는 도구 머리글 — 배점 0, 문턱(어긋나면 불합격). RULE 항목 줄은 하나하나가 어느 화면 검사의 문턱이고(그 검사의 소분류가 그 줄을 쓰는 깎는 줄을 인용), 값을 바꾸면 S.R2.t 가 잡음 — 빠짐 대조가 RULE 항목 줄마다 이 분류를 대게 함(총괄 msg_68dc15daa130 8)", src: [s(CALC, "점수를 맞추려고 기준을 낮추지 않는다(바꾸려면 총괄·원장님 승인)."), s(CALC, "//   바꾼 기록: reports 의 규칙바꾼기록"), ...["PASS_TOTAL: 100, ITEM_MIN: 1,", "GAP_MAX: 96, GAP_MIN: 24, BLANK_RIGHT: 10, FONT_SIZES: 6, FONT_MIN: 11,", "LONG_TEXT: /비고", "X_DEV: 2,", "VIEW_WORDS: /보기", "FILTER_GROUPS: 1,", "BLANK_COL: 30,", "SIDE_BLANK: 50,", "SCREEN_BLANK: 30,", "CELL_CTL: 1,"].map((q) => s(CALC, q))],
        checks: [{ id: "S.R2.t", name: "재는 도구 파일(tools/ui-score-calc.mjs · tests/e2e/ui_probe.ts)이 80061e6c 와 다른 곳마다 바꾼기록에 그 곳의 줄(무엇 · 까닭 · 승인)이 있음 — 기준 숫자만이 아니라 판정 코드 · 재는 코드 전부. 이 가지에서 만든 tests/e2e/score_screens.spec.ts(80061e6c 에 없음)는 같은 방법이라 적은 80061e6c 의 tests/e2e/ui_score.spec.ts 와 견줌. 이 가지에서 만든 재는 파일(tests/e2e/score_ux.spec.ts · tools/score/targets.mjs · tools/score/verify-criteria.mjs · tests/server/score_server.ts · score-all)은 처음 올린 커밋 대비 바뀐 덩이마다(재는 범위를 좁힌 변경 — 표 줄 하나만 보게 · 누르지 않는 글자를 늘림 등 — 도 여기서 잡음, 총괄 msg_f553881130bd 나 17)", unit: "재는 파일의 기준 커밋 대비 git diff 덩이 하나", how: "git diff 80061e6c..잰 커밋 -- tools/ui-score-calc.mjs tests/e2e/ui_probe.ts 와 git diff 80061e6c:tests/e2e/ui_score.spec.ts 잰 커밋:tests/e2e/score_screens.spec.ts 의 덩이마다 바꾼기록 줄을 찾음(아직 안 돌림 — 지금 앞 둘은 80061e6c 와 같음)", pass: "바꾼기록 줄 없는 덩이 0", src: [m(M_REJ5, "재는 도구 파일 전체의 커밋 차이를 대상으로 하고, 바뀐 곳마다 규칙바꾼기록에 줄이 있는지 본다.")] }] },
    ] },
    { id: "S.J", name: "총괄 사진 판정(기준 A~G)", w: 0, why: "총괄 확정 기준 3절 셋째 — 배점 0, 문턱(어긋나면 불합격 · 판정하지 않은 것도 불합격)", src: [s(PASS, "3. 총괄이 사진을 직접 보고 일곱 기준으로 판정."), s(SEVEN, "> [통과 기준 — 하나라도 어긋나면 불합격]")],
      kids: [{ id: "S.J1", name: "일곱 기준 판정", w: 0, why: "위와 같음(어긋나면 불합격)", src: [s(PASS, "- 잴 수단이 없는 것 · 판정하지 않은 것은 불합격이다."), s(QS, "화면 사진과 판정 이유를 그대로 붙여 원장님이 직접 보시게 한다."), s(CALC, "const unscored = Object.entries(j).filter"), s(CALC, "//   판단 항목(J1~J5)은 예/아니오 + 증거 사진 경로만")],
        checks: [...Object.entries(SEVEN_TXT).map(([k, t]) => ({ id: `S.J1.${k}`, name: k === "E" ? E_NAME : `기준 ${k}: ${t}`, unit: k === "A" ? "폭 하나 · 상태 · 계정에서 함께 본 대상 화면 묶음(지금 세 화면 — '세 화면에서 한 벌'은 화면끼리 견줘야 판정함)" : SCREEN_W, how: "총괄 판정 칸(예/아니오 + 사진 + 판정 까닭)", pass: "예 — 그 기준에 어긋남 없음", src: [s(SEVEN, `> ${k}. ${t}`)] })),
          ...[["J1", "같은 정보가 뜻으로도 두 번 나오지 않음(글자가 달라도 같은 뜻 — 기준 B 에 보탬)", "J1: \"같은 정보가 뜻으로도 두 번 나오지 않는다(B 보완"], ["J2", "화면의 주된 일이 머리 오른쪽 주된 단추 하나로 있음(주된 일이 무엇인가 — 기준 E 에 보탬. 모음 화면(홈)은 주된 단추가 없음이 맞음 — 총괄 msg_e4f117a06902 가 어긋남 3)", "J2: \"화면의 주된 일이 머리 오른쪽 주된 단추 하나로 있다(E 보완"], ["J3", "남은 빈 곳마다 까닭이 있음(기준 F 에 보탬)", "J3: \"남은 빈 곳마다 까닭이 있다(F 보완)\""]].map(([k, name, q]) => ({ id: `S.J1.${k}`, name: `재는 도구 판단 항목 ${k}: ${name}`, unit: SCREEN_W, how: "총괄 판정 칸(예/아니오 + 사진 + 판정 까닭)", pass: "예 — 그 판단 항목에 어긋남 없음", src: [s(CALC, q)] })),
          { id: "S.J1.show", name: "판정마다 사진과 판정 까닭을 원장님께 드린 보고에 그대로 붙임", unit: "원장님께 드린 판정 보고 하나", how: `${NOMEANS}(드린 보고를 읽는 도구가 없음)`, pass: "사진 · 판정 까닭이 붙음", src: [s(QS, "화면 사진과 판정 이유를 그대로 붙여 원장님이 직접 보시게 한다.")] },
          { id: "S.J1.J5", name: "사진에 겹침·잘림·빈 상자·읽을 수 없는 글자가 없음(재는 도구 판단 항목 J5 — 일곱 기준 A~G 에 없는 것)", unit: SCREEN_W, how: "총괄 판정 칸(예/아니오 + 사진 + 판정 까닭)", pass: "겹침 · 잘림 · 빈 상자 · 읽을 수 없는 글자 없음(예)", src: [s(CALC, "J5: \"사진에 겹침·잘림·빈 상자·읽을 수 없는 글자가 없다\"")] }] }] },
  ] },

  { id: "U", name: "사용자 편의", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [...BIG4, s(QS, "| E | 화면 | 점수 없음 |"), s(QS, "확인하지 못한 조건은 '확인 못 함'으로 적고, 확인할 때까지 통과로 치지 않는다.")], kids: [...eqKids(250, [
    { id: "U.E1", name: "E1 찾기 시험", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E1 찾기 시험 | 선생님이 하려는 일을 **처음 보는 사람이 설명 없이 3번 안에 찾고 끝낸다.**")], kids: eqKids(250 / 5, [
      { id: "U.E1a", name: "처음 화면에서 찾는가", src: [m(M_TASK, "처음 화면에서 찾는가")], checks: [{ id: "U.E1a.t", name: "첫 단계 [이름]이 그 메뉴 첫 화면에 보임", unit: UW("선생님 일 하나"), how: E1HOW, pass: "첫 단계 이름이 보임" },
        cut("U.E1a.scope", "사용 안내에 없는 선생님 일(예: 반편성 바꾸기)도 찾기 시험 대상", UW("기능 지도 줄 가운데 사용 안내 일이 없는 일 하나"), "대상 뽑기(targets.mjs 35~39)가 사용 안내(content.ts)의 일만 뽑음")] },
      { id: "U.E1b", name: "누른 횟수", src: [m(M_TASK, "누른 횟수"), s(QS, "3번 안에 찾고 끝낸다")], checks: [{ id: "U.E1b.t", name: "찾고 끝낼 때까지 누른 횟수 3번 이하", unit: UW("선생님 일 하나"), how: `${E1HOW} — 누른 횟수 = 시험 쪽에 남은 사람 손 누름 · 고름 줄 수(첫 메뉴 누름 포함 · 화면을 새로 불러와도 빠지지 않음)`, pass: "누른 횟수 ≤ 3" }] },
      { id: "U.E1c", name: "막힌 곳", src: [m(M_TASK, "막힌 곳")], checks: [{ id: "U.E1c.t", name: "안내 단계 가운데 화면에서 못 찾아 막힌 단계 0", unit: UW("선생님 일 하나"), how: E1HOW, pass: "막힌 단계 0" }] },
      { id: "U.E1e", name: "설명 없이 찾기(찾기 시험 도구)", src: [s(QS, "`npm run audit:find` 가 들어오면 그 흠 0. 그 전에는 검수 일꾼의 찾기 시험 표에 '헷갈림'·'못 찾음' 0")], checks: [
        { id: "U.E1e.t", name: "npm run audit:find 흠 0(3번 넘는 길 · '헷갈림'(같은 단계에 일에서 멀어지는 길) · '못 찾음')", unit: UW("찾기 일 하나(tools/find-audit/tasks.json)"), how: "npm run audit:find(아직 안 돌림) — 안내 단계를 보지 않고 화면에 보이는 것만 눌러 길을 찾음", pass: "audit:find 흠 0" }] },
      { id: "U.E1d", name: "끝낸 뒤 결과가 보이는가", src: [m(M_TASK, "끝낸 뒤 결과가 보이는가")], checks: [{ id: "U.E1d.t", name: "끝낸 뒤 결과 화면의 뼈대가 안내 그림의 뼈대와 같음(결과가 보임)", unit: UW("선생님 일 하나"), how: E1HOW, pass: "뼈대가 같음(결과 보임)" }] },
    ]) },
    { id: "U.E2", name: "E2 누름 점검", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E2 누름 점검 |")], kids: eqKids(250 / 5, [
      { id: "U.E2a", name: "누른 뒤 무반응", src: [s(QS, "누른 뒤 아무 반응이 없는 곳")], checks: [{ id: "U.E2a.t", name: "누른 뒤 아무 반응이 없는 곳", unit: E2U, how: "npm run audit:click(아직 안 돌림)", pass: "누른 뒤 반응 없는 곳 0" }] },
      { id: "U.E2b", name: "불러오는 표시 없음", src: [s(QS, "불러오는 동안 표시가 없는 곳")], checks: [{ id: "U.E2b.t", name: "불러오는 동안 표시가 없는 곳", unit: E2U, how: "npm run audit:click(아직 안 돌림)", pass: "표시 없음 0곳" }] },
      { id: "U.E2c", name: "실패 때 안내 없음", src: [s(QS, "실패했는데 안내가 없는 곳")], checks: [{ id: "U.E2c.t", name: "실패했는데 안내가 없는 곳", unit: E2U, how: "npm run audit:click(아직 안 돌림)", pass: "안내 없음 0곳" }] },
      { id: "U.E2d", name: "두 번 눌림", src: [s(QS, "두 번 눌리는 곳이 없다")], checks: [{ id: "U.E2d.t", name: "두 번 눌리는 곳", unit: E2U, how: "npm run audit:click(아직 안 돌림)", pass: "두 번 눌리는 곳 0" }] },
      { id: "U.E2e", name: "닿지 못함", src: [s(QS, "눌러 보지 못한(닿지 못한) 곳도 없다")], checks: [{ id: "U.E2e.t", name: "눌러 보지 못한(닿지 못한) 곳", unit: E2U, how: "npm run audit:click(아직 안 돌림)", pass: "눌러 보지 못한 곳 0" }] },
    ]) },
    { id: "U.E3", name: "E3 화면 기준 검사", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E3 화면 기준 검사 |")], kids: [
      one("U.E3a", "화면 기준 검사 위반 0", 250 / 5, [s(QS, "화면 기준 검사(`tests/e2e/uiux_audit.ts`) 위반 0")], [{ id: "U.E3a.t", name: "화면 기준 검사(uiux_audit) 위반", unit: UW("화면 주소 하나"), how: "tests/e2e/uiux.spec.ts 를 그 화면에 돌린 결과 — 그 시험의 기본 폭에 1707 이 없어 UIUX_W1707=1 로 1707 을 더함(이 가지에 올리기 전이라 지금 값은 참고)", pass: "위반 0" },
        { id: "U.E3a.base", name: "새 예외·기준선 올림으로 통과시키지 않음", unit: "잰 커밋 하나", how: "기준 커밋과 잰 커밋 사이 git diff 로 tests/e2e/uiux_baseline.json 늘어남 · uiux_audit 예외 더함을 셈(아직 안 돌림)", pass: "새 예외 · 기준선 올림 0", src: [s(QS, "새 예외를 달거나 기준선(`uiux_baseline.json`)을 올려서 통과시키지 않는다")] }]),
    ] },
    { id: "U.E4", name: "E4 조건 칸", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E4 조건 칸 |")], kids: [
      one("U.E4a", "보이는 칸 값만 거름", 250 / 5, [s(QS, "목록을 거르는 값은 **그 화면에 보이는 칸의 값뿐**이다.")], [{ id: "U.E4a.t", name: "숨은 칸(이 화면 조건 줄 안에 있으나 안 보임)의 값을 바꿔도 목록 그대로", unit: UW("숨은 조건 칸 하나"), how: "tests/e2e/score_ux.spec.ts — 선생님(편집) 계정으로 칸 값을 바꾸고 본문의 목록(표 줄 · li · role=row · role=listitem)의 줄 수와 줄마다 글을 견줌. 값이 안 바뀌었거나 앞뒤 목록이 모두 비면 잴 수 없음, 잰 뒤 처음 값으로 되돌리고 되돌리기에 실패하면 그 판을 버림(시험 실패). 세 화면(SCORE_UX_SCREENS) 밖 화면은 U.Z1.cond(이 가지에 올리기 전이라 지금 값은 참고)", pass: "목록(줄 수 · 줄마다 글) 그대로" },
        { id: "U.E4a.prev", name: "전에 골라 둔 값(같은 메뉴 다른 화면에서 고른 값)을 바꿔도 이 화면 목록 그대로", unit: UW("같은 메뉴 다른 화면에만 있는 고르기 칸 하나"), how: "tests/e2e/score_ux.spec.ts — 그 화면의 보이는 고르기 칸 · 찾기 글 칸 값을 바꾸고 왼쪽 목록으로 돌아와 본문의 목록(표 줄 · li · role=row · role=listitem)의 줄 수와 줄마다 글을 견줌. 바꿀 다른 값이 없거나 · 바꾸기에 실패했거나(값이 그대로) · 앞뒤 목록이 모두 비면 잴 수 없음, 되돌리기에 실패하면 그 판을 버림(시험 실패 — 총괄 msg_e4f117a06902 나 9). 이 가지에 올리기 전이라 지금 값은 참고", pass: "목록(줄 수 · 줄마다 글) 그대로", src: [s(QS, "화면에 안 보이는 값(숨은 칸, 전에 골라 둔 값)이 목록을 거르지 않는다.")] }]),
    ] },
    { id: "U.E5", name: "E5 창", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E5 창 |")], kids: eqKids(250 / 5, [
      { id: "U.E5a", name: "고친 창은 닫기 전에 물음", src: [s(QS, "고친 것이 있는 창은 닫기 전에 묻는다.")], checks: [{ id: "U.E5a.t", name: "고친 것이 있는 창을 닫으려 할 때 물음", unit: UW("창 하나"), how: "일부만 잼: tests/e2e/score_ux.spec.ts U.E5(본문 단추로 연 창에서 글 칸 · 글 상자 · 고르기 · 체크 하나를 고친 뒤 닫기 — 고칠 칸이 없는 창은 대상 아님, 이 가지에 올리기 전이라 지금 값은 참고). 못 잼: U.E5a.scope", pass: "닫기 전에 물음" },
        cut("U.E5a.scope", "누르지 않는 단추(저장 · 올리기 · 내려받기 · 승인 등 글자) · 41번째부터의 단추 · 표 줄 링크(a)로 여는 창 · 위 띠 · 왼쪽 목록에서 여는 창 · 창 안에서 다시 여는 창, 같은 제목의 두 번째 창도 대상 — 대상 뽑기의 창 목록", UW("창 하나"), "score_ux 는 본문(main.main) 단추만 찾고 SKIP 글자 · 41번째부터는 누르지 않음, targets.mjs 에 창 목록이 없음(대상 수 대조는 U.Z1.dlg)")] },
      { id: "U.E5b", name: "창 위 알림 보이고 누름", src: [s(QS, "알림은 창이 열려 있어도 보이고 누를 수 있다.")], checks: [{ id: "U.E5b.t", name: "창이 열려 있어도 알림이 보이고 눌림", unit: UW("창 하나"), how: "일부만 잼: tests/e2e/score_ux.spec.ts U.E5(본문 단추로 연 창에서 알림을 띄워 보이는지 · 눌리는지 — 이 가지에 올리기 전이라 지금 값은 참고). 못 잼: U.E5b.scope", pass: "알림이 보이고 눌림" },
        cut("U.E5b.scope", "누르지 않는 단추 · 41번째부터의 단추 · 표 줄 링크로 여는 창 · 위 띠 · 왼쪽 목록에서 여는 창 · 창 안에서 다시 여는 창, 같은 제목의 두 번째 창도 대상 — 대상 뽑기의 창 목록", UW("창 하나"), "U.E5a.scope 와 같음")] },
    ]) },
  ]), { id: "U.E6", name: "E6 옛 사이트와 견주지 않음", w: 0, why: "품질_기준 E 불합격 조건 — 배점 0, 문턱(어긋나면 불합격). 판정 칸(S.J1 · S.W1)이 있어 '잰 값뿐'이 아님(총괄 msg_bb1aafde0e68 나 6)", src: [s(QS, "| E6 옛 사이트와 견주지 않음 |")],
      checks: [{ id: "U.E6.t", name: "판정 기록의 근거 글에 옛 사이트·옛 화면과의 비교가 없음", unit: "판정 기록 하나(S.J1 · S.W1 총괄 판정 칸, F.C7 사진 판정, 찾기 시험(U.E1) 기록 등 화면 모양 · 누르는 순서를 판정한 기록 전부 — 총괄 msg_e4f117a06902 가 일부만)", how: `${NOMEANS}(판정 기록이 아직 없음 — 판정 기록이 생기면 그 근거 글을 읽음)`, pass: "비교 0" }] }, ((z) => ({ ...z, kids: [{ ...z.kids[0], checks: [z.kids[0].checks[0], // 대상 목록(targets.mjs)에 있는 것은 선생님 일 · 화면뿐 — 조건 칸 · 창은 따로 뗌(총괄 msg_e4f117a06902 가 어긋남 1)
      cut("U.Z1.cond", "조건 칸 대상 수 = 잰 조건 칸 수(모든 화면의 조건 칸 · 숨은 칸)", "화면의 조건 칸 하나", "targets.mjs 에 조건 칸 목록이 없고 score_ux 는 SCORE_UX_SCREENS(기본 세 화면)에서만 조건 칸을 잼 — 세 화면 밖 화면의 숨은 조건 칸은 대상에도 결과에도 없음"),
      cut("U.Z1.dlg", "창 대상 수 = 잰 창 수(모든 화면에서 여는 창)", "창 하나", "targets.mjs 에 창 목록이 없음 — U.E5a.scope · U.E5b.scope 가 못 재는 창")] }] }))(ALLMEASURED("U", "선생님 일 · 화면"))] },

  { id: "F", name: "기능 구현", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [...BIG4, s(QS, "| B | 기능 보존 | 15 |")], kids: [
    { id: "F.B1", name: "B1 닿는 비율", w: 250 * 10 / 15, why: "품질_기준 B 칸 점수 10/15 × 250", src: [s(QS, "| B1 닿는 비율 | 10 |"), s(QS, "직접 시험하지 않은 기능이 하나라도 있으면 그 기능은 B1(기능 보존)에서 \"닿음\"으로 치지 않는다."), s(QS, "사람이 쓰는 순서대로 처음부터 끝까지 실제로 눌러 본다(만들기 → 고치기 → 보기 → 지우기, 권한이 다른 계정으로도)"), s(QS, "코드를 읽기만 한 것, 계산 함수만 돌린 것은 \"직접 시험\"으로 치지 않는다.")], kids: eqKids(250 * 10 / 15,
      ["들어가기", "넣기", "저장", "다시 열어 값 확인", "고치기", "지우기 또는 되돌리기", "권한 없는 계정으로 막힘 확인"].map((st, i) => ({
        id: `F.B1.${i + 1}`, name: st, src: [m(M_TASK, st)],
        checks: [{ id: `F.B1.${i + 1}.t`, name: B1NAME[i], unit: B1UNIT, pass: B1PASS[i],
          how: i === 0 ? `${NOMEANS}(기능 단위로 그 기능 화면에 실제로 눌러 들어가는 도구가 없음. 참고 값만: 그 줄의 옮길 곳 메뉴가 화면 측정 주소 목록에 있는가 — 메뉴 안에서 기능 하나가 빠져도 '있음'이라 통과로 세지 않음)` : i === 6 ? "일부만 잼: 그 줄 note 에 이름 그대로 적힌 서버 동작이 서버 측정 '권한 없음'에서 모두 거부됨(적힌 동작이 없으면 잴 수단 없음). 못 잼: note 에 줄여 적힌 동작(예: 'mockTakerAdd/Save/Delete' 의 Save · Delete — F.B1.7.abbr)" : NOMEANS },
          ...(i === 6 ? [cut("F.B1.7.abbr", "note 에 줄여 적힌 동작(이름이 그대로 없는 동작)도 권한 없는 계정에서 거부됨", B1UNIT, "note 가 동작 이름을 줄여 적어(feature-map.json 'mockTakerAdd/Save/Delete') 줄과 서버 동작(handler 동작 이름)을 잇는 도구가 없음 — 총괄 msg_e4f117a06902 가 어긋남 2. 동작마다의 거부는 V.C1.noperm 이 따로 잼")] : [])] }))) },
    { id: "F.B2", name: "B2 빠짐 0", w: 250 * 5 / 15, why: "품질_기준 B 칸 점수 5/15 × 250", src: [s(QS, "| B2 빠짐 0 | 5 |")], kids: [
      one("F.B2a", "빠진 기능 없음", 250 * 5 / 15, [s(QS, "'빠짐'이 0건. 1건이라도 있으면 0")], [{ id: "F.B2a.t", name: "그 기능이 새 화면에서 됨(빠짐 아님)", unit: B1UNIT, how: `${NOMEANS}(기능 단위로 재는 도구가 없음 — 메뉴 단위 F.B1.1 참고 값으로 대신하지 않음)`, pass: "새 화면에서 됨(빠짐 아님)" },
        { id: "F.B2a.table", name: "원본 대조표에서 빠진 것 0", unit: "원본 대조표(docs 의 대조표) 줄 하나", how: `${NOMEANS}(대조표 줄을 읽어 새 화면과 맞추는 도구가 없음)`, pass: "원본 대조표에서 빠진 것 0", src: [s(QS, "옛 기능 표(`docs/feature-map.json`, 원본 대조표)에서 빠진 것 0.")] },
        { id: "F.B2a.decided", name: "넣지 않은 줄은 결정 문서(번호·날짜)가 그 줄에 적힘 — 없으면 '빠짐'", unit: "기능 지도 legacy 줄 가운데 넣지 않은(없앰) 줄 하나", how: `${NOMEANS}(그 줄 글에서 결정 문서 번호·날짜를 가려 읽는 도구가 없음)`, pass: "적힘",
          src: [s(QS, "**원장님 결정으로 넣지 않은 기능**은 '빠짐'이 아니라 '바뀜'으로 센다."), s(QS, "결정 문서가 없거나 기능 지도에 적혀 있지 않으면 '빠짐'이다")] },
        { id: "F.B2a.decdoc", name: "그 줄에 적힌 결정 문서가 저장소에 실제로 있고 원장님 결정이라 적혀 있음", unit: "기능 지도 legacy 줄 가운데 넣지 않은(없앰) 줄 하나", how: `${NOMEANS}(적힌 문서를 찾아 원장님 결정 글을 읽는 도구가 없음)`, pass: "문서 있음 · 원장님 결정", src: [s(QS, "결정 문서(번호·날짜)가 있고 기능 지도 그 줄에 그 문서가 적혀 있어야 한다")] },
        { id: "F.B2a.merged", name: "'합쳐짐' 줄에 어디로 합쳤는지 적힘", unit: "기능 지도 legacy 줄 가운데 합친 줄 하나", how: `${NOMEANS}(합쳐짐을 가려 읽는 도구가 없음)`, pass: "적힘", src: [s(QS, "중복이라 합친 것은 '합쳐짐'이고 감점이 아니다. 어디로 합쳤는지 적혀 있어야 한다.")] }]),
      { id: "F.B3", name: "기능 지도에 없는 기능 없음(숨긴 새 기능 0)", w: 0, why: "품질_기준 9절 '조건을 채우려고 기능을 숨기거나 빼지 않는다' — 기능 지도에 줄이 없는 새 기능은 F.B1 · F.B2a 대상이 아니어서 숨겨도 잡히지 않음(넣지 않은 것 8 부당, 총괄 msg_f553881130bd). 배점 0, 문턱(어긋나면 불합격)", src: [s(QS, "- 조건을 채우려고 기능을 숨기거나 빼지 않는다.")],
        checks: [{ id: "F.B3.t", name: "서버 동작마다 그 동작을 쓰는 기능 지도 줄이 있음(줄 없는 동작 = 기능 지도에 없는 기능)", unit: "서버 동작 하나(tools/score/targets.mjs 의 서버 동작 목록)", how: `${NOMEANS}(기능 지도 줄의 note 가 동작 이름을 줄여 적어(예: mockTakerAdd/Save/Delete) 동작과 줄을 잇는 도구가 없음)`, pass: "기능 지도 줄 없는 서버 동작 0" },
          cut("F.B3.ui", "서버 동작 없이 화면에서만 하는 기능도 기능 지도 줄이 있음", "화면의 누르는 것 하나", "화면 기능과 기능 지도 줄을 잇는 도구가 없음")] },
    ] },
    { id: "F.X", name: "총점과 관계없이 불합격(품질_기준 4절)", w: 0, why: "출처: 하나라도 해당하면 불합격 → 배점 0, 문턱", src: [s(QS, "하나라도 해당하면 등급은 불합격이다. 고친 뒤 다시 매긴다."), m(M_REJ2, "이것들은 배점 0 문턱이나 해당 대분류의 소분류로 넣는다.")], kids: [
      gx("F.X1", "옛 기능이 빠졌는데 '빠짐'으로 적혀 있지 않음", ["- 옛 기능이 빠졌는데 '빠짐'으로 적혀 있지 않음"], { unit: "기능 지도 legacy 줄 하나", how: `${NOMEANS}(기능 지도 status 에 '빠짐' 값이 없음 — tools/score/targets.mjs 가 센 status: 없앰 · 예정 · 완료)`, pass: "빠진 줄은 '빠짐'으로 적힘" }),
    ] },
    { id: "F.W", name: "원장님 기능 요구", w: 0, why: "요구 목록 가운데 기능을 바꾸라는 줄 — 사진 판정(S.W1)으로는 기능이 되는지 볼 수 없어 기능 쪽에도 둠(총괄 msg_fe7f8339d953 다). 배점 0, 문턱(어긋나면 불합격)", src: [m(M_REJ4, "요구 23번(합격생 자동 등록) · 42번(반편성 상시 변경)은 기능 요구인데 사진 판정에만 있다. 기능 구현 쪽 기준에도 둔다.")], kids: [
      { id: "F.W1", name: "요구 목록 기능 줄마다", w: 0, why: "위와 같음(어긋나면 불합격)", src: [m(M_REJ4, "기능 구현 쪽 기준에도 둔다.")],
        checks: [fw(23, "합격한 학생이 합격 사례로 저절로 올라감(사례를 손으로 올리지 않음)"), fw(42, "반편성을 언제든 바꿈(오름 · 내림)"), { ...fw(42, "실전특강 시간표를 간략 · 상세 두 가지로 봄"), id: "F.W.42.tt" }, { ...fw(42, "진도 기록표를 적고 봄"), id: "F.W.42.prog" },
          fw(25, "모의면접 일정을 넣고 봄"), { ...fw(25, "영재학교 면접 일정과 과학고 면접 일정을 구분해 넣고 봄"), id: "F.W.25.kind" }, fw(39, "바로 저장되는 칸과 아닌 칸이 구분되어 보임"), fw(19, "왼쪽 목록을 접고 펼침(접으면 아이콘만, 펼치면 글자까지)")] }] },
    ((z) => ({ ...z, kids: [{ ...z.kids[0], checks: [...z.kids[0].checks, cut("F.Z1.piece", "조각(한 번에 올리는 기능 묶음) 목록을 뽑아 조각마다 잰 기준(F.C 등)이 있음", "조각 하나", "targets.mjs 에 조각 목록이 없음(넣지 않은 것 17)")] }] }))(ALLMEASURED("F", "기능 지도 legacy 줄 · 조각")),
    { id: "F.C", name: "상용화 조건(품질_기준 9절)", w: 0, why: "출처: 점수와 따로 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(하나라도 못 채우면 불합격)", src: [s(QS, "점수와 **따로**, 조각마다 아래 일곱 가지를 **모두** 채워야 끝난 것으로 본다."), s(QS, "근거가 없으면 '못 채움'이다."), m(M_REJ2, "이것들은 배점 0 문턱이나 해당 대분류의 소분류로 넣는다.")], kids: [
      gx("F.C1", "실제 사이트에서 끝까지 돌려 봄", ["| 1 | **실제 사이트에서 끝까지 돌려 봄** |", "1번(실제 사이트)은 시험 DB 시험을 대신하지 않고 **더하는** 것이다.", "실제 자료는 건드리지 않음"], { unit: "조각 하나", how: `${NOMEANS}(실서버 시험은 원장님 승인 뒤 — 승인 없음)`, pass: "만들기 → 고치기 → 보기 → 지우기 기록 · 넣은 것만 지우고 0건 확인 · 실제 자료 건드림 0" }, "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격)"),
      { id: "F.C2", name: "실패해도 자료를 잃지 않음", w: 0, why: "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격). 저장 실패·끊김·만료 때 '쉬운 말 · 입력 남음'은 V.D2 와 같은 판정이라 여기서 세지 않음(넣지 않은 것에 적음)", src: [s(QS, "| 2 | **실패해도 자료를 잃지 않음** |")], checks: [
        { id: "F.C2.first", name: "다른 분이 먼저 고쳤을 때 쉬운 말 안내 · 다시 할 길 · 입력하던 것이 남음", unit: "저장하는 화면 하나", how: `${NOMEANS}(먼저 고친 상태를 만들어 화면을 보는 시험 없음)`, pass: "보임 · 남음" },
        { id: "F.C2.retry", name: "저장 실패·연결 끊김·로그인 만료 때 다시 할 길(다시 저장·최신 불러오기 등)이 보임", unit: "저장하는 화면 하나", how: `${NOMEANS}(실패를 만들어 화면을 보는 시험 없음)`, pass: "보임" }] },
      gx("F.C3", "걸리는 시간을 실제 규모 자료로 재서 잰 숫자와 잰 방법을 적음", ["| 3 | **걸리는 시간을 재서 적음** |"], { unit: "자주 쓰는 동작 하나(처음 뜨기 · 저장 · 찾기 · 내려받기 등)", pass: "실제 규모 자료로 잰 숫자와 잰 방법이 적힘" }, "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격). 기준 시간(3초·1초) 안인가는 V.D3 와 같은 판정이라 여기서 세지 않음(넣지 않은 것에 적음)"),
      { id: "F.C4", name: "어떤 상태에서도 화면이 정리됨", w: 0, why: "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격)", src: [s(QS, "| 4 | **어떤 상태에서도 화면이 정리됨** |")], checks:
        [["empty", "빈 화면(자료 없음)"], ["noperm", "권한 없는 화면(보기만·막힘)"], ["many", "자료가 많을 때(가장 큰 시험·가장 많은 학생)"]].flatMap(([k, st]) => k === "many" ? [{ id: `F.C4.${k}`, name: `${st}: 다음에 무엇을 누를지 안내가 있고 깨지거나 넘치지 않음`, unit: "화면 하나", how: `${NOMEANS}(그 상태를 만들어 찍는 측정이 아직 없음 — P4 다섯 상태 측정이 돌면 그 결과로)`, pass: "안내 있음 · 깨짐·넘침 0" }]
          : [{ id: `F.C4.${k}`, name: `${st}: 가로 넘침 · 글자 잘림 없음`, unit: "화면(주소 · 폭 1707 또는 390 · 계정) 하나", how: `일부만 잼: tests/e2e/score_screens.spec.ts 가 ${k === "empty" ? "'빈 자료' 상태를 만들어" : "계정마다(원장 · 역할 계정 · 한 센터 계정) 그 계정이 닿는 주소의"} 화면을 ui_probe 로 잼 — 가로 넘침(overflowX) · 글자 잘림(clipped) 0 인지(score-all 아직 안 돌림). 못 잼: 다음에 누를 안내(F.C4.${k}.guide) · 깨짐(F.C4.${k}.broken)${k === "noperm" ? " · 권한 없는 주소로 직접 들어간 막힌 화면(F.C4.noperm.direct)" : ""}`, pass: "가로 넘침 · 글자 잘림 0" },
            cut(`F.C4.${k}.guide`, `${st}: 다음에 무엇을 누를지 안내가 있음`, "화면 하나", "안내 글이 있는지 · 맞는지 보는 측정이 없음"),
            cut(`F.C4.${k}.broken`, `${st}: 상자 겹침 · 빈 상자만 남음 같은 깨짐이 없음`, "화면(주소 · 폭 1707 또는 390 · 계정) 하나", "ui_probe 는 가로 넘침 · 글자 잘림만 돌려주고 겹침 · 빈 상자는 재는 칸이 없음(총괄 msg_e4f117a06902 가 일부만)"),
            ...(k === "noperm" ? [cut("F.C4.noperm.direct", "권한 없는 주소로 직접 들어간 막힌 화면도 정리됨(깨짐 · 넘침 0 · 안내 있음)", "계정 × 그 계정에 권한 없는 주소 하나", "score_screens 70~92 crawl 은 계정마다 닿는 주소만 모아 잼(총괄 msg_e4f117a06902 나 7)")] : [])]) },
      gx("F.C5", "AI 기능은 실제 AI 로 확인", ["| 5 | **AI 기능은 실제 AI 로 확인** |", "(가상 자료로, 학생 정보를 보내지 않음)"], { unit: "AI 를 쓰는 기능 하나", pass: "가상 자료로 실제 AI 결과가 화면에 나온 기록 · 학생 정보 보냄 0 · 키 없음·실패 때 안내" }, "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격)"),
      gx("F.C6", "더 낫게 고친 점을 대조표에 적음", ["| 6 | **옛 기능이 빠지지 않고, 더 낫게 고침** |"], { unit: "조각 하나", pass: "합치거나 쉽게 바꾼 점(무엇을 · 왜)이 대조표에 적힘" }, "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격). '빠진 것 0'은 F.B2a 와 같은 판정이라 여기서 세지 않음(넣지 않은 것에 적음)"),
      gx("F.C7", "처음 쓰는 선생님이 설명 없이 씀", ["| 7 | **처음 쓰는 선생님이 설명 없이 씀** |"], { unit: "화면 하나", how: `${NOMEANS}(만든 일꾼이 아닌 검수 일꾼의 사진 판정 기록이 없음)`, pass: "설명 없이 쓰다 막힌 곳 0" }, "출처: 일곱 가지를 모두 채워야 끝 → 배점 0, 문턱(못 채우면 불합격). U.E1(따라가며 잼)과 방법이 다르다 — 이것은 사진을 보는 판정"),
    ] },
  ] },

  { id: "V", name: "서버(계산·권한·자료·안정성)", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: BIG4, kids: (() => {
    const K = 250 / 65; // 총괄 결정: A20 · C15 · D15 · F10 · G5(합 65)
    const RATIO = m(M_RE, "서버 250 을 A20 · C15 · D15 · F10 · G5(합 65)의 비율로 다시 나눈다.");
    const cell = (id, name, pts, q, checks) => ({ id, name, w: pts * K, why: `품질_기준 칸 점수 ${pts} × 250/65`, src: [s(QS, q)], checks });
    const act = (c, extra = "") => ({ unit: "서버 동작 하나", how: `시험 DB 에서 실제로 부른 응답(tests/server/score_server.ts 경우 ${c})${extra}` });
    return [
      { id: "V.A", name: "A 정확성(계산)", w: 20 * K, why: "표 점수 20 × 250/65", src: [s(QS, "| A | 정확성 | 20 |"), RATIO], kids: [
        cell("V.A1", "A1 원본 대조", 10, "| A1 원본 대조 | 10 |", [{ id: "V.A1.t", name: "옛 사이트 원본 코드로 계산한 값과 W-HUB 값의 차이 0", unit: "대조 시험 하나", how: NOMEANS, pass: "차이 0" },
          { id: "V.A1.new", name: "옛 사이트에 없는 새 기능: 정한 규칙대로 계산됨을 보이는 시험", unit: "새 기능 하나", how: NOMEANS, pass: "그 시험이 있고 통과", src: [s(QS, "옛 사이트에 없는 새 기능은 A1 을 \"정한 규칙대로 계산됨을 보이는 시험\"으로 바꿔 본다.")] },
          { id: "V.A1.rule", name: "계산이 거의 없는 조각도 '해당 없음'으로 빼지 않고 값을 정하는 규칙을 원본(또는 '일부러 다름')과 대조해 차이 0", unit: "조각 하나", how: NOMEANS, pass: "차이 0", src: [s(QS, "계산이 거의 없는 조각(예: 학생 명부)도 A 영역은 '해당 없음'으로 빼지 않고")] }]),
        cell("V.A2", "A2 어려운 경우", 5, "| A2 어려운 경우 | 5 |", [...[["tie", "동점"], ["round", "반올림"], ["empty", "빈 값"], ["min", "경계(최소)"], ["max", "경계(최대)"]].map(([k, c]) => ({ id: `V.A2.${k}`, name: `${c} 경우가 대조에 들어 있음`, unit: "대조 시험 하나", how: NOMEANS, pass: `${c} 경우가 들어 있음`, src: [s(QS, "동점·반올림·빈 값·경계(최소·최대) 경우가 대조에 들어 있음")] })),
          { id: "V.A2.overlap", name: "겹친 빈칸 경우가 대조에 들어 있음", unit: "대조 시험 하나", how: NOMEANS, pass: "겹친 빈칸 경우가 들어 있음", src: [s(QS, "어려운 경우(빈 값·경계·겹친 빈칸 등)가 들어 있으면 A2")] }]),
        cell("V.A3", "A3 따로 만든 대조", 5, "| A3 따로 만든 대조 | 5 |", [{ id: "V.A3.t", name: "검수 일꾼이 개발자와 따로 만든 자료로 견준 차이 0", unit: "대조 시험 하나", how: NOMEANS, pass: "자료를 만든 이가 개발자와 다름 · 차이 0", src: [s(QS, "검수 워커가 개발자와 **별개로** 만든 자료로도 차이 0")] }]),
      ] },
      { id: "V.C", name: "C 권한·개인정보", w: 15 * K, why: "표 점수 15 × 250/65", src: [s(QS, "| C | 권한·개인정보 | 15 |"), RATIO], kids: [
        cell("V.C1", "C1 서버에서 막음", 6, "| C1 서버에서 막음 | 6 |", [cut("V.C1.rows", "허락된 동작이 그 계정이 볼 수 없어야 할 줄(맡지 않은 학생 · 다른 반 등)을 함께 돌려주지 않음", "서버 동작 하나 × 계정", "돌려준 줄마다 그 계정의 볼 수 있는 범위와 견주는 시험이 없음(넣지 않은 것 2 의심)"), { id: "V.C1.noperm", name: "권한 없는 계정 거부", ...act("noperm", " — 영역 없는 승인 계정, user 동작은 승인 안 된 계정"), pass: "거부(401·403·404)", note: "누구나(public) 동작은 대상 아님" },
          ...[["teacher", "선생님"], ["admin", "관리자"], ["owner", "원장"], ["othercenter", "다른 센터"], ["otherws", "다른 작업공간"]].map(([k, who]) => ({ id: `V.C1.${k}`, name: `${who} 계정으로 직접 불러 볼 수 없어야 할 것이 서버에서 거부됨(화면에서만 숨긴 것은 인정 안 함)`, unit: "서버 동작 하나", how: `${NOMEANS}(tests/server/score_server.ts 에 ${who} 계정 경우가 없음)`, pass: "거부",
            src: [s(QS, "기능마다 선생님·관리자·원장·다른 센터·다른 작업공간 계정으로 직접 불러 보았고"), s(QS, "(화면에서만 숨긴 것은 인정하지 않음)")] }))]),
        cell("V.C2", "C2 섞임 0", 4, "| C2 섞임 0 | 4 |", [{ id: "V.C2.other", name: "다른 센터 자료 안 섞임", ...act("othercenter"), pass: "다른 센터 자료 섞임 0" },
          { id: "V.C2.otherws", name: "다른 작업공간 자료 안 섞임", unit: "서버 동작 하나", how: `${NOMEANS}(tests/server/score_server.ts 에 다른 작업공간 경우가 없음)`, pass: "다른 작업공간 자료 섞임 0", src: [s(QS, "다른 센터·다른 작업공간 자료가 응답에 섞여 나오지 않음")] }]),
        cell("V.C3", "C3 새는 곳 0", 5, "| C3 새는 곳 0 | 5 |", [["log", "기록(로그)", "서버 기록 줄 하나"], ["err", "오류 문구", "오류 응답 하나"], ["file", "파일 이름", "내려받는 파일 하나"], ["repo", "저장소", "저장소 파일 하나"], ["ext", "바깥 서비스(AI 등)", "바깥으로 나가는 요청 하나"]].flatMap(([p, where, unit]) =>
          [["name", "학생 이름"], ["no", "학생 번호"], ["secret", "비밀값"]].map(([v, what]) => ({ id: `V.C3.${p}.${v}`, name: `${what}이(가) ${where}(으)로 나가지 않음`, unit, how: NOMEANS, pass: "나가지 않음(나간 곳 0)", src: [s(QS, "학생 이름·번호·비밀값이 기록(로그)·오류 문구·파일 이름·저장소·바깥 서비스(AI 등)로 나가지 않음")] })))),
      ] },
      { id: "V.D", name: "D 안정성", w: 15 * K, why: "표 점수 15 × 250/65", src: [s(QS, "| D | 안정성 | 15 |"), RATIO], kids: [
        cell("V.D1", "D1 같이 쓰기", 4, "| D1 같이 쓰기 | 4 |", [{ id: "V.D1.twice", name: "같은 요청을 두 번 보내도 둘째 응답이 5xx · 시간 넘김 아님", ...act("twice"), pass: "둘째 응답이 5xx·시간 넘김 아님(바른 입력이 200 일 때만 잼)", src: [m(M_RE, "같은 요청 두 번은 D1 같이 쓰기에 넣는다")] },
          ...[["save", "저장"], ["revert", "되돌리기"], ["delete", "삭제"]].map(([k, what]) => ({ id: `V.D1.${k}`, name: `여러 사람이 동시에 ${what}해도 자료가 사라지거나 섞이지 않음`, unit: `${what}하는 서버 동작 하나`, how: `${NOMEANS}(동시 실행 시험 없음)`, pass: "자료가 사라지거나 섞인 곳 0",
            src: [s(QS, "여러 사람이 동시에 저장·되돌리기·삭제해도 자료가 사라지거나 섞이지 않음")] }))]),
        cell("V.D2", "D2 오류 때", 3, "| D2 오류 때 | 3 |", [
          { id: "V.D2.valid", name: "바른 입력에 200", ...act("valid"), pass: "200(200 이 아니면 바른 입력을 아직 못 만든 것 = 잴 수단 없음)", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          { id: "V.D2.empty", name: "빈 값 입력에 5xx · 시간 넘김 없이 200 또는 한글 오류 글", ...act("empty"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          { id: "V.D2.boundary", name: "경계 값 입력에 5xx · 시간 넘김 없이 200 또는 한글 오류 글", ...act("boundary", " — 읽는 칸마다 10만1자"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          ...[["savefail", "저장 실패"], ["offline", "연결 끊김"], ["expired", "로그인 만료"]].map(([k, what]) => ({ id: `V.D2.${k}`, name: `${what} 때 무슨 일이 났는지 쉬운 말로 보이고 입력한 것이 조용히 사라지지 않음`, unit: "저장하는 화면 하나", how: `${NOMEANS}(${what}을 만들어 화면을 보는 시험 없음)`, pass: "쉬운 말 안내가 보이고 입력한 것이 남음",
            src: [s(QS, "저장 실패·연결 끊김·로그인 만료 때 무슨 일이 났는지 쉬운 말로 보이고, 입력한 것이 조용히 사라지지 않음")] })),
          { id: "V.D2.badtype", name: "잘못된 형식 입력에 5xx · 시간 넘김 없이 200 또는 한글 오류 글", ...act("badtype", " — 읽는 칸마다 객체"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
        ]),
        cell("V.D3", "D3 많은 자료", 3, "| D3 많은 자료 | 3 |", [{ id: "V.D3.first", name: "실제 규모(가장 큰 시험 · 가장 많은 학생) 자료로 처음 뜨기 3초 안", unit: "화면 하나", how: NOMEANS, pass: "3초 안", src: [s(QS, "실제 규모(가장 큰 시험·가장 많은 학생)에서 화면이 멈추지 않음. 처음 뜨기 3초, 저장 1초 안")] },
          { id: "V.D3.save", name: "실제 규모 자료로 저장 1초 안", unit: "저장 동작 하나", how: NOMEANS, pass: "1초 안" },
          { id: "V.D3.freeze", name: "실제 규모 자료에서 화면이 멈추지 않음", unit: "화면 하나", how: NOMEANS, pass: "화면 멈춤 0" }]),
        cell("V.D4", "D4 자동 시험", 3, "| D4 자동 시험 | 3 |", [{ id: "V.D4.ci", name: "CI 통과 · 흔들림 0", unit: "잰 커밋의 CI 실행 하나", how: "gh run 결과(잰 커밋)", pass: "통과 · 흔들림 0" }]),
        cell("V.D5", "D5 시험이 잡는가", 2, "| D5 시험이 잡는가 | 2 |", [{ id: "V.D5.t", name: "검수 일꾼이 코드를 일부러 틀리게 바꿨을 때 시험이 잡음", unit: "검수 일꾼이 바꿔 본 것 하나", how: NOMEANS, pass: "시험이 잡음", src: [s(QS, "코드를 일부러 틀리게 바꿨을 때 시험이 잡음(검수 워커가 바꿔 본 것 중 잡힌 비율 × 2)")] }]),
      ] },
      { id: "V.F", name: "F 일원화(자료)", w: 10 * K, why: "표 점수 10 × 250/65", src: [s(QS, "| F | 일원화 | 10 |"), RATIO], kids: [
        cell("V.F1", "F1 정보 한 곳", 5, "| F1 정보 한 곳 | 5 |", [{ id: "V.F1.t", name: "같은 정보를 두 곳에 저장하는 곳", unit: "자료 표 하나", how: NOMEANS, pass: "두 곳 저장 0" },
          { id: "V.F1.orphan", name: "우리 학생이 학생 목록 밖에 따로 남지 않음", unit: "학생을 담는 자료 표 하나", how: NOMEANS, pass: "목록 밖 학생 0", src: [s(QS, "우리 학생이 목록 밖에 따로 남지 않음")] }]),
        cell("V.F2", "F2 기능 하나", 5, "| F2 기능 하나 | 5 |", [{ id: "V.F2.t", name: "같은 일을 하는 코드 · 화면을 공통 부품 대신 따로 또 만든 곳", unit: "공통 부품 하나", how: NOMEANS, pass: "따로 만든 곳 0" }]),
      ] },
      { id: "V.G", name: "G 고치기 쉬움", w: 5 * K, why: "표 점수 5 × 250/65", src: [s(QS, "| G | 고치기 쉬움 | 5 |"), RATIO], kids: [
        cell("V.G1", "G1 구조 규칙", 3, "| G1 구조 규칙 | 3 |", [{ id: "V.G1.t", name: "저장소 구조 검사(arch-check) 경고 · 파일 크기 한도 넘김", unit: "검사 규칙 하나", how: "npm run check 출력", pass: "경고 0 · 한도 넘김 0" }]),
        cell("V.G2", "G2 문서", 2, "| G2 문서 | 2 |", [{ id: "V.G2.t", name: "작업 카드에 일부러 다르게 한 것·확인 못 한 것이 적힘", unit: "작업 카드 하나", how: NOMEANS, pass: "다르게 한 것 · 확인 못 한 것 적힘" },
          { id: "V.G2.table", name: "원본 대조표에 일부러 다르게 한 것·확인 못 한 것이 적힘", unit: "원본 대조표 하나", how: NOMEANS, pass: "다르게 한 것 · 확인 못 한 것 적힘", src: [s(QS, "| G2 문서 | 2 | 원본 대조표와 작업 카드에 일부러 다르게 한 것·확인 못 한 것이 적혀 있음 |")] }]),
      ] },
      ALLMEASURED("V", "서버 동작 × 경우 · 대조 시험 · 자료 표"),
      { id: "V.X", name: "총점과 관계없이 불합격(품질_기준 4절 · 7절)", w: 0, why: "출처: 하나라도 해당하면 불합격 → 배점 0, 문턱", src: [s(QS, "하나라도 해당하면 등급은 불합격이다. 고친 뒤 다시 매긴다."), m(M_REJ2, "이것들은 배점 0 문턱이나 해당 대분류의 소분류로 넣는다.")], kids: [
        gx("V.X1", "옛 사이트와 값이 다른데 이유가 적혀 있지 않음", ["- 옛 사이트와 값이 다른 곳이 있는데 이유가 적혀 있지 않음"], { unit: "옛 사이트와 값이 다른 곳 하나", pass: "다른 값마다 이유 적힘" }),
        gx("V.X2", "저장한 자료가 사라지거나 섞임", ["- 저장한 자료가 사라지거나 섞임"], { unit: "저장하는 서버 동작 하나", pass: "사라짐 · 섞임 0" }, "출처: 하나라도 해당하면 불합격 → 배점 0, 문턱. V.D1(동시에)·V.D2(실패 때)보다 넓다 — 동시·실패가 아닌 저장도 대상이라 따로 둠"),
        gx("V.X3", "검수에서 '높음'으로 나온 문제가 열려 있음", ["- 검수에서 '높음'으로 나온 문제가 열려 있음"], { unit: "검수 보고의 '높음' 문제 하나", how: `${NOMEANS}(검수 보고의 '높음' 문제 목록을 읽는 도구가 없음)`, pass: "'높음' 문제가 닫힘" }),
        gx("V.X4", "실제 학생 자료를 시험에 씀", ["**실제 학생 자료를 시험에 썼음.", "2. **실제 학생 자료를 시험에 쓰지 않는다.**"], { unit: "시험 자료(시드·고정 자료) 파일 하나", pass: "실제 학생 자료 0" }),
        gx("V.X5", "실서버에 가상 자료가 남음", ["실서버에 가상 자료가 남아 있음.**", "3. **시험은 시험용 DB 에서 한다.**"], { unit: "실서버 표 하나", how: `${NOMEANS}(실서버 읽기는 원장님 승인 뒤 — 승인 없음)`, pass: "남은 가상 자료 0" }),
        gx("V.X8", "실서버에 가상 자료를 넣을 때 원장님 승인 · 넣은 목록 · 그 목록대로 지운 뒤 0건 조회", ["실서버에서 꼭 확인해야 하는 일이 생기면 원장님 승인을 받고, 넣은 것의 목록을 남기고, 끝나면 그 목록대로 지운 뒤 0건임을 조회로 확인한다."], { unit: "실서버에 가상 자료를 넣은 일 하나", how: `${NOMEANS}(실서버에 넣은 일의 기록을 읽는 도구가 없음 — 넣은 일이 없으면 대상 0)`, pass: "승인 · 넣은 목록 · 지운 뒤 0건 조회가 모두 적힘" }),
        gx("V.X6", "시험 뒤 가상 DB·임시 폴더를 지우고 띄워 둔 DB 프로그램을 끄며, 무엇을 만들고 무엇을 지웠는지 · 남은 것 0 을 적음", ["4. **끝나면 가상 DB 를 지운다.**", "\"시험 뒤 지움: 확인함 / 확인 못 함\""], { unit: "시험한 일꾼 보고 하나", pass: "만든 것 · 지운 것 · 끈 DB 프로그램 · 남은 것 0 이 적힘" }),
        gx("V.X7", "점수를 올리려고 시험을 느슨하게 하거나 기준을 피해 가지 않음", ["| 3 | 개발 워커 | 고침. 점수를 올리려고 시험을 느슨하게 하거나 기준을 피해 가지 않음 |"], { unit: "잰 커밋에서 바뀐 시험 파일 하나(tests/ 아래)", how: "기준 커밋과 잰 커밋 사이 git diff 로 지운 expect · 더한 skip · 늘린 한도를 셈(아직 안 돌림)", pass: "느슨하게 한 곳 0" }, "출처: 6절 되풀이 셋째 줄 — 배점 0, 문턱(어긋나면 불합격). 화면 기준선은 U.E3a.base, 재는 도구 기준 숫자는 S.R2"),
      ] },
    ];
  })() },
];

/** 아직 총괄이 정하지 않은 일꾼 안(본표 밖) */
export const PROPOSALS = [
  { id: "P3", text: "화면 요소·열 단위 판정 — docs/점수/제안_P3_P4.md 1절(총괄 확정 전, 아직 하지 않음)", src: [m(M_RE, "P3(요소·열 단위로 나눠 매기기)과 P4(상태 다섯 만들기)는 안을 한 쪽으로 적어 먼저 보고하고 총괄 확정 뒤에 한다.")] },
  { id: "P4", text: "화면 상태 다섯 만들기 — docs/점수/제안_P3_P4.md 2절(총괄 확정 전)", src: [m(M_RE, "P3(요소·열 단위로 나눠 매기기)과 P4(상태 다섯 만들기)는 안을 한 쪽으로 적어 먼저 보고하고 총괄 확정 뒤에 한다.")] },
  { id: "W", text: "원장님 요구 대조에서 기계로 잴 줄과 그 조건(tools/score/owner_rows.mjs MACHINE) — 조건은 일꾼 안, 총괄 확정 전", src: [m(M_RE, "기계로 못 보는 줄은 총괄 판정 칸으로 두고 미채점은 불합격이다.")] },
];

/** 출처에 있으나 본표에 넣지 않은 것과 그 까닭(빠뜨린 것이 아님을 남김) */
export const EXCLUDED = [
  // ── 총괄 msg_bb1aafde0e68 나 6: E6 은 U.E6 으로 넣음(예전 '잰 값뿐이라 지켜짐'은 판정 칸이 있어 틀림)
  { what: "재는 도구의 판단 항목 J4", why: "기준 G 와 같은 판정이라 두 번 세지 않음 — 재는 도구 글이 '(G)'로 적고 괄호 안 다섯(표 가운데 정렬 · 묶음 이름은 줄과 구별 · 긴 안내 문장 금지 · 글자 없는 단추 금지 · 같은 정보 한 곳)이 기준 G 글의 괄호 안 다섯과 같음(S.J1.G 이름에 G 글 전체를 적음). J1 · J2 · J3 은 재는 도구가 '보완'(기준에 보탬)이라 적어 같은 판정이 아니므로 S.J1.J1 · J2 · J3 로 넣음(총괄 msg_fe7f8339d953 3회 대조 지적), J5 는 S.J1.J5. 지켜지는지: S.J1 판정 칸이 A~G · J1~J3 · J5 를 화면 · 폭마다 따로 받음", src: [s(CALC, "export const JUDGE = {"), s(CALC, "어긋나지 않는다(G)\""), s(CALC, "const unscored = Object.entries(j).filter"), s(SEVEN, "> G. 원장님이 이미 하신 말씀"), s(PASS, "3. 총괄이 사진을 직접 보고 일곱 기준으로 판정.")] },
  // ── 총괄 msg_5bdf196454ea 나: 품질_기준 4절·7절·9절 가운데 다른 줄과 같은 판정인 것 — 어느 번호와 같은지 줄마다
  { what: "품질_기준 4절 '볼 수 없어야 할 자료가 보임, 다른 센터·작업공간 자료가 섞임'", why: "V.C1(계정 다섯으로 직접 불러 서버에서 거부) · V.C2(다른 센터 · 다른 작업공간 자료 안 섞임)와 같은 판정 — 두 번 세지 않음. 같은 센터 안에서 허락된 동작이 볼 수 없어야 할 줄을 함께 돌려주는 경우는 V.C1.rows(잴 수단 없음)", src: [s(QS, "- 볼 수 없어야 할 자료가 보임, 다른 센터·작업공간 자료가 섞임")] },
  { what: "품질_기준 4절 '학생 이름·번호·비밀값이 밖으로 나감'", why: "V.C3(세 가지 값 × 다섯 곳, 15 기준)과 같은 판정 — 두 번 세지 않음", src: [s(QS, "- 학생 이름·번호·비밀값이 밖으로 나감")] },
  { what: "품질_기준 4절 '화면 불합격 조건(2절 E1~E6) 가운데 하나라도 어긋남'", why: "U.E1~U.E5 · U.E6(대분류 사용자 편의 — 끝 분류 하나라도 만점이 아니면 불합격, R.pass)과 같은 판정 — 두 번 세지 않음", src: [s(QS, "- 화면 불합격 조건(2절 E1~E6) 가운데 하나라도 어긋남")] },
  { what: "품질_기준 9절 2 가운데 '저장 실패·연결 끊김·로그인 만료 때 쉬운 말 안내 · 입력하던 것이 남음'", why: "V.D2.savefail · V.D2.offline · V.D2.expired 와 같은 판정 — 두 번 세지 않음(남은 '다른 분이 먼저 고침' · '다시 할 길'은 F.C2)", src: [s(QS, "| 2 | **실패해도 자료를 잃지 않음** |")] },
  { what: "품질_기준 9절 3 가운데 '기준(처음 뜨기 3초, 저장 1초)보다 느리면'", why: "V.D3.first · V.D3.save · V.D3.freeze(실제 규모에서 3초 · 1초 · 멈추지 않음)와 같은 판정 — 두 번 세지 않음(남은 '잰 숫자와 잰 방법을 적음'은 F.C3)", src: [s(QS, "기준(처음 뜨기 3초, 저장 1초, 2절 D3)보다 느리면 고친 뒤 다시 잼")] },
  { what: "품질_기준 9절 6 가운데 '옛 기능 표에서 빠진 것 0'", why: "F.B2a.t(기능 지도 legacy 줄 = 기능 하나마다, 메뉴 단위로 대신하지 않음) · F.B2a.table(원본 대조표 줄마다)와 같은 판정 — 두 번 세지 않음(남은 '더 낫게 고친 점을 적음'은 F.C6)", src: [s(QS, "옛 기능 표(`docs/feature-map.json`, 원본 대조표)에서 빠진 것 0.")] },
  { what: "품질_기준 9절 '조건을 채우려고 기능을 숨기거나 빼지 않는다' 첫 문장", why: "빼면 F.B2a.t · F.B2a.table(기능 하나마다 빠짐), 숨기면 F.B1(기능 하나마다 사람이 쓰는 순서대로 눌러 끝까지 됨 — 단추 하나를 숨겨도 그 기능 줄이 '닿음'이 아님)에서 잡힘 — 같은 판정. 기능 지도에 줄이 없는 새 기능을 숨기면 이 표가 잡지 못함: 그 구멍은 F.B3(서버 동작 · 화면 기능마다 기능 지도 줄이 있음 — 잴 수단 없음 = 불합격)이 받음. AGENTS.md 작업 순서 2 는 옛 기능 줄을 찾고 만든 뒤 status · actions 를 고치라는 것이라 새 기능 줄을 적으라는 규칙이 아님(총괄 msg_f553881130bd 가 어긋남 2). 둘째 문장은 아래 줄", src: [s(QS, "- 조건을 채우려고 기능을 숨기거나 빼지 않는다.")] },
  { what: "품질_기준 9절 같은 줄 둘째 문장 '채우기 어려운 조건은 이유를 적어 총괄이 원장님께 보고한다'", why: "총괄이 원장님께 하는 보고 과정 — 재는 조건이 아님. 일꾼 쪽: 잴 수단 없음 · 못 잰 건을 기준 번호와 까닭으로 결과 보고에 따로 셈(0점도 만점도 아님, 총괄 msg_d5425add749f 5). 지켜지는지: 결과 폴더(총괄 홈 reports/score/<때>/)의 보고에 그 목록이 있음 — 기계로 잴 수단 없음, 총괄이 결과를 받을 때 봄(이 표를 대조하는 R.records 의 2회 대조와 다른 일)", src: [s(QS, "채우기 어려운 조건은 이유를 적어 총괄이 원장님께 보고한다.")] },
  // ── 품질_기준 표 줄 · 2절 글 가운데 재는 기준이 아닌 것(빠짐 대조가 줄마다 요구)
  { what: "품질_기준 2절 '배점 나누기'(여섯 영역 합 × 1.25 = 100점)", why: "100점 총점 계산법 — 이 점수표는 1000점(대분류 넷 × 250, 총괄 결정)이라 쓰지 않음. 서버 안 비율은 V 의 '250/65'(총괄 결정)로 씀", src: [s(QS, "**배점 나누기(한 가지로 정함)**")] },
  { what: "품질_기준 2절 E 의 판정 바탕(원장님 말씀 세 가지)", why: "재는 줄이 아니라 E1~E6 을 세운 바탕 — 재는 줄은 U.E1~U.E6", src: [s(QS, "판정 기준은 원장님 말씀 세 가지다")] },
  { what: "품질_기준 2절 E '\"보기에 좋다\" 같은 느낌은 점수로도 조건으로도 만들지 않는다' 첫 문장", why: "느낌을 점수 · 기계 조건 · 총괄 판정 조건으로 만들지 않음. 요구 목록 '본 결과' 칸이 '판정 안 함'으로 시작하는 줄(2 · 8 — 느낌이라 총괄이 판정하지 않은 줄)과 원장님이 직접 보실 줄(36 · 37)은 원장님 판정 칸(합격 = 원장님이 좋다고 하심) — 느낌을 조건으로 만든 것이 아니라 원장님 말씀을 그대로 받음. 20번은 본 결과가 '…뜻이 맞는지는 판정 안 함'으로 '판정 안 함'이 줄 끝에 붙은 줄 — 아이콘이 뜻과 맞는지는 느낌이 아니라 총괄이 사진으로 판정할 일이라 총괄 판정 칸(총괄 msg_fe7f8339d953 가 5 결정). 36 · 37 의 본 결과 글자는 '그 밖' · '안 봄'(총괄이 보지 않음)이고 원장님 판정 칸으로 둔 까닭은 원장님이 직접 보실 일이라서(36 · 37 은 느낌 줄이 아님 — 위 '느낌'은 2 · 8 만). 지켜지는지: 만드는 명령과 verify-criteria ④ 가 본 결과가 '판정 안 함'으로 시작하는 줄이 원장님 판정 칸인지 봄(시작이 아닌 20 은 이 검사에 걸리지 않음). 같은 줄 둘째 문장(사진과 판정 이유를 붙임)은 S.J1.show", src: [s(QS, "\"보기에 좋다\" 같은 느낌은 점수로도 조건으로도 만들지 않는다.")] },
  { what: "품질_기준 3절 등급 표 네 줄", why: "100점 총점의 등급 이름 — 이 점수표는 끝 분류마다 만점이 아니면 불합격(R.pass)이라 등급을 쓰지 않음", src: ["| 90 이상 | 우수 |", "| 80 ~ 89 | 합격 |", "| 70 ~ 79 | 보완 |", "| 70 미만 | 불합격 |"].map((q) => s(QS, q)) },
  { what: "품질_기준 3절 '메뉴를 여는 것은 등급과 별개로 원장님 승인을 받는다'", why: "메뉴를 여는 결정 — 재는 조건이 아님. 이 표 만점은 '열어도 됨'이 아니고 끝 조건은 S.W2(원장님이 보시고 좋다고 하심). 지켜지는지: 기계로 잴 수단 없음 — 총괄이 봄. AGENTS.md 에는 '메뉴 열기'라는 글이 따로 없고 '하지 않는 것'의 main 에 올리기 원장님 승인만 있음(메뉴를 여는 화면 배포가 main 을 거침)", src: [s(QS, "메뉴를 여는 것은 등급과 별개로 원장님 승인을 받는다.")] },
  { what: "품질_기준 머리글 · 3절 · 6절 · 8절의 옛 목표(총점 97 · 불합격 0 · 여섯 영역 모두 90%)", why: "100점 표의 목표 — 이 표는 끝 분류 모두 만점(R.pass)이라 더 엄함: R.pass 를 지키면 97 · 90% 는 저절로 넘음. 함께 적힌 9절 상용화 조건은 F.C1~C7, 화면 조건(2절 E)은 U.E1~U.E6", src: [s(QS, "목표를 총점 97·불합격 경우 0·모든 영역 90% 이상으로 올리고"), s(QS, "**6절 목표(총점 97 이상 · 불합격 경우 0 · 모든 영역 90% 이상)와 9절 상용화 조건을 모두**"), s(QS, "- **목표**(2026-12-09 원장님 지시로 올림, 전에는 90·0·70%)"), s(QS, "목표(97 · 불합격 0 · 여섯 영역 모두 90% · 화면 조건 모두 통과): 닿음 / 못 닿음(무엇이 모자람)")] },
  { what: "품질_기준 머리글 '이미 올린 조각은 새 기준으로 전부 다시 매긴다'", why: "대상 범위 — 이 표의 대상은 대상 뽑기(tools/score/targets.mjs)가 기능 지도 legacy 줄 전부 · 화면 주소 전부 · 서버 동작 전부를 뽑음(이미 올린 조각 포함). 화면 주소 수는 화면 측정을 돌릴 때 채움(지금 기준표.json targets 의 화면 주소 수는 null — 그전에는 S.Z1 이 잴 수단 없음 = 불합격). 지켜지는지: S.Z · U.Z · F.Z · V.Z(대상 수 = 잰 수). 지난 점수표를 지우지 않음은 R.records", src: [s(QS, "**이미 올린 조각은 새 기준으로 전부 다시 매긴다**")] },
  { what: "품질_기준 1절 5 '점수 대상은 조각 … 영역·사이트 점수는 조각 점수를 모아서 낸다'", why: "100점 표의 모으는 법 — 이 표는 1000점 표 하나(총괄 확정 기준 1절)이고 대상 단위는 기준마다 따로 적음(화면 · 서버 동작 · 기능 지도 줄 등), 통과는 R.pass(끝 분류 모두 만점)라 조각 점수를 모으지 않음. 조각 하나를 대상으로 하는 기준(F.C 등)은 그 기준의 대상 단위 칸에 적음. 조각 목록을 뽑아 견주는 것은 F.Z1.piece(잴 수단 없음 — targets.mjs 에 조각 목록이 없음)", src: [s(QS, "5. 점수 대상은 **조각**(한 번에 올리는 기능 묶음. 예: 내신 성적 입력)이다."), s(PASS, "- 점수표는 1000점 표 하나다")] },
  { what: "품질_기준 5절 표 '누가 언제 매기는가' 네 줄 · 1절 3 '만든 사람이 매기지 않는다'", why: "제품(조각)을 매기는 사람과 때 — 재는 조건이 아니라 매기는 과정. 이 표에서는 규칙 R.grade 로 둠: 결과(총괄 홈 reports/score/<때>/) 머리에 매긴 이 · 대상 커밋 · 때 · 앞 판을 보았는지를 적고, 매긴 이가 대상 커밋의 고친 일꾼과 다른지 · 메뉴를 열기 전 판은 앞 판 결과를 보지 않은 새 검수 일꾼인지를 총괄이 결과를 받을 때 봄(기계로 잴 수단 없음). '원장님께 보고하기 전 — 점수표의 숫자를 실제 자료 · 저장소와 다시 대조'는 S.W11(R.records 의 2회는 이 기준표 대조라 다른 일 — 총괄 msg_f553881130bd 가 빠짐 1 · 어긋남 1)", src: ["| 조각 개발이 끝났을 때 |", "| 고친 뒤 |", "| 선생님에게 메뉴를 열기 전 |", "| 원장님께 보고하기 전 |"].map((q) => s(QS, q)) },
  { what: "품질_기준 5절 '점수표는 총괄 폴더 reports/quality/ 에 … 공개 저장소에는 올리지 않음'", why: "이 표의 결과(사진 포함)는 총괄 홈 reports/score/<때>/ 에 둠(같은 총괄 폴더, 항목 171 지시). 공개 저장소 docs/점수 에는 기준 · 기록만. 지켜지는지: verify-criteria ⑦ 이 docs/점수 아래 사진 파일 0 을 봄. 진행 상황판은 일꾼이 고치지 않음(AGENTS.md 6)", src: [s(QS, "점수표는 총괄 폴더 `reports/quality/` 에 조각·날짜별로 둔다")] },
  { what: "품질_기준 6절 되풀이 표 가운데 1 · 2 · 4 · 5 줄", why: "고치기 → 다시 매기기 과정(셋째 줄은 V.X7). 첫째 '깎인 칸마다 무엇을 어떻게 고치면 되는지 적음'과 넷째 '다른 칸이 깎이지 않았는지도 봄'은 규칙 R.grade 로 둠: 결과의 어긋난 건마다 고칠 곳(화면 · 요소 · 잰 값)을 적고, 판마다 바뀐 칸만이 아니라 기준 전부를 다시 잼. 지켜지는지: S.W7.t(결과 줄마다 근거가 비지 않음) · S.W7.fix(어긋난 줄마다 고칠 곳이 비지 않음) · S.Z · U.Z · F.Z · V.Z(판마다 대상 수 = 잰 수 — 바뀐 칸만 재면 어긋남). 둘째(총괄이 일로 묶음) · 다섯째(목표에 닿으면 끝)는 총괄 과정", src: ["| 1 | 품질 검수 워커 |", "| 2 | 총괄 |", "| 4 | 품질 검수 워커 |", "| 5 | — |"].map((q) => s(QS, q)) },
  { what: "품질_기준 8절 점수표 틀(조각 · 매긴 날 · 매긴 워커 · 대상 커밋 · 여섯 영역 칸 · 칸마다 점수 · 근거 · 확인 못 한 것)", why: "100점 표의 결과 양식 — 이 표의 결과 양식은 기준마다 잰 건 · 근거 · 못 잰 건(S.W7 · R.pass). 머리의 매긴 날 · 매긴 워커 · 대상 커밋은 R.grade 로 결과 머리에 적음. 여섯 영역 칸 · 총점 × 1.25 · 등급은 1000점 표 하나(총괄 확정 기준 1절)라 쓰지 않음. 183줄(목표)은 위 옛 목표 줄", src: ["조각: (예: 내신 성적 입력)", "A 정확성      __/20", "B 기능 보존   __/15", "C 권한·개인정보 __/15", "D 안정성      __/15", "F 일원화      __/10", "G 고치기 쉬움 __/5", "E 화면 불합격 조건(점수 없음): E1 찾기 __", "여섯 영역 합 __/80", "상용화 조건(9절) 1~7: 채움 __/7", "칸마다: 점수 · 근거 · 확인 못 한 것"].map((q) => s(QS, q)) },
  { what: "품질_기준 머리글 2026-12-15 바꿈(화면은 점수 한 칸으로 통과시키지 않고 불합격 조건으로) · 머리 두 줄", why: "총괄 확정 기준 1절이 화면을 250점 대분류(S)로 다시 둠. 그래도 '점수 한 칸으로 통과시키지 않음'과 같은 방향: R.pass 로 끝 분류 하나라도 만점이 아니면 불합격이라 점수 합으로 통과하는 일이 없음. 화면 불합격 조건(2절 E)은 U.E1~U.E6. 머리 첫 두 줄(여섯 영역은 점수 · 화면은 불합격 조건, 97점으로 올림)은 위 옛 목표 줄과 같은 까닭", src: [s(QS, "**2026-12-15 바꿈(총괄 지시서 항목 117)**: 화면은 더 이상 점수 한 칸(E 20점)으로 통과시키지 않는다."), s(QS, "> 화면(UI·UX)만 보는 기준이 아니다. 여섯 영역은 점수로, 화면은 불합격 조건으로 본다."), s(QS, "**2026-12-09 원장님 지시로 올림**")] },
  // ── 총괄 msg_68dc15daa130 8: 빠짐 대조를 품질_기준 모든 글 줄 · 재는 도구 머리 주석 · 판정 모으는 줄로 넓혀 새로 걸린 줄
  { what: "품질_기준 머리 3 · 4줄(문서를 세운 때 · 진행 상황판과 다른 문서라는 설명)", why: "문서 설명 — 재는 조건이 없음", src: [s(QS, "> 2026-12-05 원장님 지시로 총괄(W-HUB 봇)이 세움."), s(QS, "> 진행 상황판은 \"어디까지 들어왔나\"를")] },
  { what: "재는 도구 머리 1줄(화면 하나에 100점 · 기계 항목 배점)", why: "재는 도구가 화면마다 내는 100점 합계는 쓰지 않음 — 이 표는 화면 대분류 250점을 그 깎는 줄마다 소분류로 나눔(R.score). 기계 항목 A~T 배점은 S.A~S.T 중분류 배점의 출처(× 2.5)로 인용함", src: [s(CALC, "// 화면 점수표 계산(항목 117")] },
  { what: "재는 도구 판정을 모으는 두 줄(항목이 만점 미만이면 low · verdict 갈래)", why: "같은 판정: low(항목 점수 < 만점 × ITEM_MIN 1)는 R.pass(끝 분류 하나하나가 만점), verdict 의 잴 수 없음 · 즉시 불합격 · 판정 보류는 S.N1 · S.N2(잴 수 없음) · S.X(즉시) · S.J1 · S.N3(미채점)과 R.pass(잴 수단 없음 · 판정하지 않음 = 불합격) — 두 번 세지 않음", src: [s(CALC, "const low = Object.entries(items)"), s(CALC, "const verdict = env.length ?")] },
  { what: "총괄 확정 기준 머리(이 문서의 줄은 새 사실이 확인될 때만 바꿈)", why: "총괄 확정 기준 문서를 바꾸는 규칙 — 총괄이 지킴. 이 표는 그 문서의 줄을 글자 그대로 인용하고, 만드는 명령이 인용한 줄 전체의 지문(sha256 앞 16자, lineSha)을 기준표.json 에 적어 두며 1회 대조(①)가 그 줄 전체가 지금 문서의 그 줄과 같은지 봄 — 줄 끝에 글을 덧붙여도 어긋남으로 나옴(총괄 msg_f553881130bd 다)", src: [s(PASS, "이 문서의 줄은 새 사실이 확인될 때만 바꾸고")] },
  { what: "품질_기준 6절 '목표에 닿을 때까지 고치기 → 다시 매기기를 되풀이' · '멈추는 조건'", why: "되풀이와 멈춤 판단은 총괄 과정 — 재는 조건이 아님. 일꾼 쪽: 판마다 결과를 새 때 폴더로 남김(R.records)이라 '두 번 연속 안 오름'을 볼 수 있음. 지켜지는지: S.W10(verify-criteria ⑦ 이 쳐낸기록.md 번호가 빈 곳 없이 이어지는지 · 올린 기준표 판마다 대조기록.md 에 1회 대조 절이 있는지 봄) · S.W6(판마다 1 · 2 · 3회). 되풀이를 멈추는 판단 자체는 기계로 잴 수단 없음 — 총괄이 봄", src: [s(QS, "**목표에 닿을 때까지 고치기 → 다시 매기기를 되풀이한다.**"), s(QS, "- **멈추는 조건**: 목표에 닿음.")] },
  { what: "품질_기준 6절 '점수보다 원장님 판단이 위다' 가운데 '같은 지적이 다른 조각에도 해당하면 함께 고침 · 기준이 못 잡았으면 기준도 고침'", why: "'좋다고 하셔야 끝'은 S.W2 로 넣음. 기준도 고침은 S.R1(총괄이 찾은 흠 종류를 재는 항목으로 넣고 고치기 전 사진에서 잡히는지) · R.records(바꾼기록)로 잼. 다른 조각도 함께 고침은 고치는 과정 — 같은 기준이 모든 대상(S.Z 등 빠짐없이)에 걸려 남은 조각도 불합격으로 나옴. 원장님 지적이 기준에 들어가는 길: 총괄이 요구 목록 파일에 번호 줄로 덧붙임 → S.W1 에 그 번호 줄이 생김(verify-criteria ④ 가 요구 목록 번호 수 = S.W1 줄 수를 봄)", src: [s(QS, "- **점수보다 원장님 판단이 위다.**")] },
  { what: "품질_기준 6절 '실서버에 올리는 것은 되풀이와 별개로 계속 원장님 승인을 받는다'", why: "배포 승인 — 재는 조건이 아님. 지켜지는지: 기계로 잴 수단 없음 — 총괄이 봄. 규칙 글은 AGENTS.md '하지 않는 것'(main 에 올리기 · 서버 함수 배포는 원장님 승인 뒤)", src: [s(QS, "- 실서버에 올리는 것은 되풀이와 별개로 계속 원장님 승인을 받는다.")] },
  { what: "품질_기준 7절 첫 줄(적용 범위: 모든 기능)", why: "적용 범위 — 대상 뽑기(tools/score/targets.mjs)가 기능 지도 legacy 줄 전부를 대상으로 함. 지켜지는지: F.Z(대상 수 = 잰 수)", src: [s(QS, "온라인 진단·내신·입시를 포함한 **모든 기능**에 적용한다.")] },
  { what: "총괄 확정 기준 5절 일의 차례(세 장 먼저 · 실전특강 먼저)", why: "무엇부터 입히는가 — 재는 조건이 아님. 지켜지는지: 화면 대상은 세 장부터 잼(총괄 msg_1681d23c79aa), 다른 메뉴로 넓히는 지시는 총괄이 줌. 기계로 잴 수단 없음 — 지켜졌는지는 총괄이 봄", src: [s(PASS, "- 화면은 세 장(홈 · 생기부 진단 · 내신 성적 입력)이 3절을 통과하고 원장님이 보신 뒤에만 다른 메뉴에 입힌다."), s(PASS, "- 메뉴에 입힐 때는 실전특강이 먼저(원장님 지시).")] },
];

/** 표 전체에 걸린 규칙 — 기준표.json 'rules' 로 나감(총괄 msg_bb1aafde0e68 나 5 · 나 4). 요구 목록 줄이 같은 판정이면 이 번호를 가리킨다 */
export const RULES = [
  { id: "R.pass", name: "통과 규칙", text: "끝 분류(배점이 붙는 마지막 분류) 하나하나가 만점이어야 한다. 하나라도 아니면 그 분류 · 위 중분류 · 대분류가 불합격 — 네 대분류 모두 같음, 총점으로 통과시키지 않음. 배점 0 인 분류는 문턱: 그 아래 기준 한 건이라도 어긋나면 불합격. 잴 수단 없음 · 판정하지 않음 · 근거 없음 · '확인 못 함'으로 남긴 것 = 불합격(확인한 뒤 다시 판정. 결과 보고에서는 0점도 만점도 아닌 '못 잰 건'으로 따로 셈). 큰 문제(배점 0 문턱의 불합격 조건)가 하나라도 열려 있으면 총점과 관계없이 불합격. 합격 · 불합격은 그린 화면에서 잰 값 · 돌린 시험 결과 · 조회 결과로만 정함 — 기능 지도 '완료' 글자 · 일꾼이 적은 값은 근거가 아님. '지금 값은 참고'라 적힌 재는 법(이 가지에 올리기 전 시험)으로 잰 값과, 총괄이 확정하기 전 조건(기준표.json p:true · 제안 W)으로 낸 판정은 못 잰 건 = 불합격(올리거나 확정한 뒤 다시 잼)",
    src: [s(PASS, "- 점수표는 1000점 표 하나다"), s(PASS, "- 프로그램이 화면을 재는 100점짜리(ui-score)는 따로 된 점수가 아니라 화면 대분류의 소분류를 채우는 수단이다."), s(PASS, "- 소분류 하나하나가 만점이어야 한다. 하나라도 아니면 그 소분류 · 중분류 · 대분류가 불합격이다. 총점으로 통과시키지 않는다."), s(PASS, "- 잴 수단이 없는 것 · 판정하지 않은 것은 불합격이다."), s(PASS, "- 1만 통과한 것은 통과가 아니다."), s(PASS, "- 줄의 합격 · 불합격은 실제로 그린 화면에서 잰 값, 실제로 돌린 시험 결과, 실제 조회 결과로만 정한다."), s(QS, "1. **세어서 나오는 것만 점수로 쓴다.**"), s(QS, "2. **근거가 없는 칸은 0점이고 \"확인 못 함\"이라고 적는다.**"), s(QS, "4. **큰 문제가 하나라도 열려 있으면 총점과 관계없이 불합격이다**(4절)."), s(QS, "- 화면 불합격 조건(2절 E)을 \"확인 못 함\"으로 남긴 것은 고칠 것이 아니라 확인할 것이다.")] },
  { id: "R.score", name: "끝 분류 점수", text: "끝 분류 점수 = 그 아래 잰 건 가운데 합격한 건의 비율 × 그 분류 배점. 중분류 · 대분류 점수는 아래 분류 점수의 합. 통과는 점수가 아니라 R.pass 로 정함",
    src: [m(M_TOTAL, "소분류 점수 = 그 아래 잰 건 가운데 합격 비율 x 배점."), m(M_REJ4, "rules 에 넣는다.")] },
  { id: "R.widths", name: "잴 폭", widths: [1707, 390], text: "화면 기준(S)과 사용자 편의 U.E1 · U.E2 · U.E3 · U.E4 · U.E5 는 폭 1707 과 390 에서 따로 잰다 — 폭마다 한 건(U.E3 은 총괄 msg_68dc15daa130 3 으로 더함, 그 시험의 기본 폭에 1707 이 없어 UIUX_W1707 로 더함). 넓은 폭에서만 재는 화면 검사(S.F1 · S.F4)는 1707 만 대상이라고 그 기준의 대상 단위에 적음. 다른 폭(1280 등)에서 잰 값은 참고로만 적고 합격에 쓰지 않음. 원장님께 드리는 사진의 폭은 잴 폭과 따로 S.W5",
    src: [s(PASS, "1. 프로그램이 잰 소분류 전부 만점(1707 · 390)."), m(M_REJ4, "결정: U.E1 · E2 · E4 · E5 도 1707 과 390 두 폭")] },
  { id: "R.records", name: "근거와 기록", text: "분류 · 기준 · 배점마다 출처(파일과 줄 · 총괄 메시지)를 붙이고, 출처가 없어 총괄이 정한 것은 '총괄 결정'과 까닭. 이 표(분류 · 기준 · 배점)의 대조는 세 번 서로 다른 방법(1회 일꾼 기계 대조 · 2회 총괄이 출처 전부 열어 대조 · 3회 만든 과정을 모르는 검수자), 한 번이라도 어긋나면 고친 뒤 세 번 다시 — 세 번의 기록은 S.W6 이 셈. 재는 판은 덮어쓰지 않고 새 때 폴더로 남김(총괄 홈 reports/score/<때>/). docs/점수 의 쳐낸기록 · 바꾼기록 · 대조기록은 덧붙이기만(verify-criteria ⑦ 이 git 이력에서 지운 줄 0 을 봄)",
    src: [s(PASS, "- 분류 · 기준 · 배점은 출처(파일과 줄, 원장님 말씀 원문)를 붙인다."), s(PASS, "- 대조는 세 번, 서로 다른 방법"), s(PASS, "- 재는 판은 덮어쓰지 않는다."), s(QS, "6. 고치면 다시 매긴다. 지난 점수표는 지우지 않고 날짜를 붙여 남긴다."), s(QS, "- 되풀이할 때마다 점수표를 새 날짜로 남겨")] },
  { id: "R.grade", name: "제품을 매기는 이와 때", text: "제품(조각 · 화면 · 서버)을 이 표로 매긴 결과(총괄 홈 reports/score/<때>/)는 머리에 매긴 이(일꾼) · 대상 커밋 · 때 · 앞 판 결과를 보았는지를 적는다. 매긴 이는 대상 커밋을 고친 일꾼이 아님(만든 사람이 매기지 않음). 선생님에게 메뉴를 열기 전 판은 앞 판 결과를 보지 않은 새 검수 일꾼이 처음부터. 판마다 바뀐 칸만이 아니라 기준 전부를 다시 재고(S.Z 등 대상 수 = 잰 수), 어긋난 건마다 고칠 곳(화면 · 요소 · 잰 값)을 적음. 지켜지는지: 총괄이 결과를 받을 때 결과 머리와 대상 커밋의 고친 일꾼을 견줌(기계로 잴 수단 없음 — 이 표를 대조하는 R.records 의 2회 대조와 다른 일). 고칠 곳은 S.W7.fix",
    src: [s(QS, "3. **만든 사람이 매기지 않는다.**"), s(QS, "| 선생님에게 메뉴를 열기 전 |"), s(QS, "| 1 | 품질 검수 워커 |"), s(QS, "| 4 | 품질 검수 워커 |"), s(QS, "조각: (예: 내신 성적 입력)")] },
];
