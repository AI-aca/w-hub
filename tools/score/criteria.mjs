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
const SCREEN1 = "화면(주소·폭·상태·계정) 하나";
const probe = (what) => `그려진 화면에서 tests/e2e/ui_probe.ts(80061e6c) 가 잰 ${what} → tools/ui-score-calc.mjs scoreScreen 의 그 검사`;
const zero = "그 검사의 어긋남 0건";
const chk = (id, name, what, q, extra = {}) => ({ id, name, src: [s(CALC, q), ...(extra.src ?? [])], checks: [{ id: `${id}.t`, name, unit: extra.unit ?? SCREEN1, how: probe(what), pass: extra.pass ?? zero }] });
const gate = (k) => ({ ...k, w: 0, p: true, why: "출처는 이 검사로 위 항목을 깎거나 불합격으로 만들지만 따로 배점이 없음 → 배점 0, 문턱(어긋나면 불합격)" });
const kindQ = (k) => (/^[a-z]+$/.test(k) ? `${k}: ${RULE.LIMIT[k]}` : `"${k}": ${RULE.LIMIT[k]}`);

const scrMachine = [
  { id: "S.A", name: "A 같은 모양", w: 20 * SCR, why: "출처 배점 20 × 2.5", src: [s(CALC, "A 같은 모양 20")], kids: [
    { id: "S.A1", name: "종류마다 모양 가짓수", w: 15 * SCR, why: "출처 '종류마다 15/종류 수' — 15 × 2.5", src: [s(CALC, "const per = 15 / Object.keys(RULE.LIMIT).length;")],
      kids: Object.keys(RULE.LIMIT).map((k, i) => ({ id: `S.A1.${i + 1}`, name: `${k} 모양 가짓수 · 막힌 것 꼴`, w: (15 / Object.keys(RULE.LIMIT).length) * SCR, why: "출처 per × 2.5",
        src: [s(CALC, kindQ(k)), s(CALC, "if (n <= RULE.LIMIT[k] && !offBad.length) A += per;")],
        checks: [{ id: `S.A1.${i + 1}.t`, name: `${k} 모양 ≤ ${RULE.LIMIT[k]}가지 · 막힌 것이 열린 것과 같은 꼴`, unit: SCREEN1, how: probe("controls(KEY 꼴)"), pass: zero }] })) },
    { id: "S.A2", name: "표 꼴", w: 5 * SCR, why: "출처 '표 5' × 2.5", src: [s(CALC, "// A 같은 모양(20): 종류마다 15/종류 수 + 표 5")], kids: eqKids(5 * SCR, [
      chk("S.A2.1", "표 줄 높이 섞임", "tables.tdH", "표 줄 높이 ${tdSet.join(\"·\")}px 섞임"),
      chk("S.A2.2", "표 칸 사이 세로 선", "tables.vlines", "표에 칸 사이 세로 선 없음"),
      chk("S.A2.3", "표 칸 글 두 줄", "tables.cols.multi", "글이 두 줄로 쌓인 칸"),
      chk("S.A2.4", "칸 속 요소 종류 가짓수", "tables.cols.kinds", "칸 속 꼴 ${ks.length}가지(한 칸에 한 가지)", { src: [must("칸 속 요소 종류 가짓수")] }),
    ]) },
    { id: "S.A3", name: "A 에서 깎기만 하는 검사", w: 0, p: true, why: "출처는 A 에서 2점씩 깎지만 따로 배점이 없음 → 배점 0, 문턱", src: [s(CALC, "A = Math.max(0, A - 2)")], kids: [
      gate(chk("S.A3.1", "같은 줄 고르기 칸 폭", "selWidths", "같은 줄 고르기 칸 폭 ${ws.length}가지")),
      gate(chk("S.A3.2", "왼쪽 묶음 제목 구별", "side.grp · side.item", "왼쪽 묶음 제목이 줄과 구별 안 됨")),
      gate(chk("S.A3.3", "나란한 같은 칸 속 구성", "sets", "나란한 같은 칸(${s.cls})의 속 구성이 다름")),
    ] },
  ] },
  { id: "S.B", name: "B 되풀이", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "B 되풀이 15")], kids: eqKids(15 * SCR, [
    chk("S.B1", "같은 글자 두 번", "texts", "같은 글자 \"${text}\" ${ts.length}번"),
    chk("S.B2", "같은 수 두 곳", "nums", "같은 수 ${n} 이(가) ${hit.length}곳"),
    chk("S.B3", "거름 묶음 수", "filters", "거름 묶음 ${p.filters.length}곳(상한 ${RULE.FILTER_GROUPS})", { src: [must("거름 묶음 수")] }),
    chk("S.B4", "줄 하나짜리 묶음 제목", "sideOne", "에 줄이 하나뿐(묶음 제목이 줄을 되풀이)", { src: [must("줄 하나짜리 묶음 제목")] }),
    chk("S.B5", "같은 곳으로 가는 것 둘", "hrefs", "같은 곳(${h})으로 가는 것 ${sels.length}개"),
    chk("S.B6", "경로 끝 = 화면 제목", "crumb", "경로 마지막 마디 = 화면 제목"),
    chk("S.B7", "같은 것을 여는 단추 둘", "helps(눌러서 연 것 — 자료 있음 상태에서만 잼)", "같은 것을 여는 단추 ${l.length}개(연 것: ${o})"),
    chk("S.B8", "한 칸에 서로 다른 정보 둘", "tables.cols.two", "한 칸에 서로 다른 정보 둘 ${col.two}줄"),
  ]) },
  { id: "S.C", name: "C 이름·눌림", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "C 이름·눌림 15")], kids: eqKids(15 * SCR, [
    chk("S.C1", "글자 없는 누르는 것", "nameless", "if (p.nameless.length) { C -= 5 * p.nameless.length;"),
    chk("S.C2", "눌리지 않는데 눌리는 듯한 것", "looksPress", "눌리지 않는데 눌리는 듯한 것 ${p.looksPress.length}개"),
    chk("S.C3", "지우는 동작의 모양", "controls(del · del-row 와 다른 누르는 것의 꼴)", "지우는 것이 다른 누르는 것과 같은 꼴 ${same.length}개", { src: [must("지우는 동작의 모양")] }),
    chk("S.C4", "지우는 것을 누르면 묻는가", "delAsk", "지우는 것을 눌러도 묻지 않음"),
    chk("S.C5", "한 칸에 누르는 것 둘 이상", "tables.cols.many", "에 누르는 것이 ${RULE.CELL_CTL}개 넘는 줄 ${col.many}개", { src: [must("한 칸에 누르는 것 둘 이상")] }),
    chk("S.C6", "한 칸에 보는 일과 할 일", "tables.cols.acts", "에 보는 일과 할 일이 섞임"),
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
    { id: "S.E3", name: "화면 종류에 맞는 주된 단추 수", w: 0, p: true, why: "출처는 E 를 0 으로 하거나 5 깎지만 따로 배점이 없음 → 배점 0, 문턱",
      src: [s(CALC, "if (kind === \"모음\" && p.pri.length) { E = 0;"), s(CALC, "if (kind !== \"모음\" && !p.pri.length) { E = Math.max(0, E - 5);")],
      checks: [{ id: "S.E3.t", name: "모음 = 0개 · 넣는·목록 = 1개 이상", unit: SCREEN1, how: probe("pri") + " · 화면 종류는 docs/ui-score/화면종류.json", pass: zero }] },
  ] },
  { id: "S.F", name: "F 빈 곳·간격", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "F 빈 곳·간격 15")], kids: eqKids(15 * SCR, [
    chk("S.F1", "표 오른쪽 빈 폭", "tables.blankRight(넓은 폭)", "표 오른쪽 빈 폭 ${t.blankRight}%(상한 ${RULE.BLANK_RIGHT}%)"),
    chk("S.F2", "칸 사이 간격 상한", "tables.gaps", "칸 사이 글자 간격 최대 ${mx}px(상한 ${RULE.GAP_MAX})"),
    chk("S.F3", "칸 사이 간격 하한", "tables.gaps", "칸 사이 글자 간격 최소 ${mn}px(하한 ${RULE.GAP_MIN})"),
    chk("S.F4", "줄·띠의 한쪽 빈 폭", "strips(넓은 폭)", "빈 폭 ${side}%(상한 ${RULE.BLANK_RIGHT}%)", { src: [must("줄·띠의 한쪽 빈 폭")] }),
    chk("S.F5", "표 열의 빈 칸 비율", "tables.cols.blank", "빈 칸 ${col.blank}/${t.rows}줄"),
    chk("S.F6", "줄 안 정보와 누르는 것 사이", "rowGaps", "줄 안 정보와 누르는 것 사이 ${g.gap}px(상한 ${RULE.GAP_MAX})"),
    chk("S.F7", "왼쪽 목록 빈 면", "side.blank", "왼쪽 목록 빈 면 ${p.side.blank}%(상한 ${RULE.SIDE_BLANK}%)"),
    chk("S.F8", "본문 아래 빈 면", "screenBlank", "본문 아래 빈 면 ${p.screenBlank}%(상한 ${RULE.SCREEN_BLANK}%)"),
    chk("S.F9", "나란한 칸 아래 빈 곳", "blanks", "나란한 칸 아래 빈 곳 ${b.empty}px / ${b.of}px"),
  ]) },
  { id: "S.T", name: "T 글자 크기", w: 10 * SCR, why: "출처 배점 10 × 2.5", src: [s(CALC, "T 글자 크기 10")], kids: [
    { ...chk("S.T1", "글자 크기 가짓수", "sizes", "if (sizes.length <= RULE.FONT_SIZES) T += 5;"), w: 5 * SCR, why: "출처 'T += 5' × 2.5" },
    { ...chk("S.T2", "작은 글자", "small", "if (!p.small.length) T += 5;"), w: 5 * SCR, why: "출처 'T += 5' × 2.5" },
  ] },
  { id: "S.X", name: "즉시 불합격", w: 0, why: "출처: 점수와 상관없이 불합격 → 배점 0, 문턱", src: [s(CALC, "즉시 불합격: 가로 넘침 · 글자 잘림 · 머리와 칸 정렬 어긋남 · 글자 없는 누르는 것 · 없애라고 하신 이름")], kids: [
    { ...chk("S.X1", "가로 넘침", "overflowX", "if (p.overflowX > 1) instant.push"), w: 0, why: "위와 같음" },
    { ...chk("S.X2", "글자 잘림", "clipped", "if (p.clipped.length) { instant.push"), w: 0, why: "위와 같음" },
    { ...chk("S.X3", "없애라고 하신 이름", "forbidden(docs/ui-score/없앤이름.json)", "없애라고 하신 이름 ${p.forbidden.join(\" · \")}"), w: 0, why: "위와 같음" },
    { ...chk("S.X4", "보는 사람에 맞지 않는 말", "whoWords", "보는 사람에 맞지 않는 말 ${p.whoWords.length}곳"), w: 0, why: "위와 같음" },
  ] },
  { id: "S.N", name: "잴 수 없는 화면", w: 0, why: "출처: 잴 수 없음 = 불합격 → 배점 0, 문턱", src: [s(CALC, "잴 수 없음: 환경 알림(AI 키 없음 등)이 뜬 화면 — 막힌 단추를 판정할 수 없으므로 불합격.")], kids: [
    { ...chk("S.N1", "환경 알림", "env", "환경 알림 ${env.length}개", { src: [must("환경 알림")] }), w: 0, why: "위와 같음" },
    { ...chk("S.N2", "올림·초점 꼴 남음", "hoverLeft · focusLeft", "찍은 화면에 마우스 올림 · 초점 꼴이 남음"), w: 0, why: "위와 같음" },
    { id: "S.N3", name: "화면 종류 적힘", w: 0, why: "위와 같음", src: [s(CALC, "if (!kind) unscored.push(\"화면 종류\");")],
      checks: [{ id: "S.N3.t", name: "docs/ui-score/화면종류.json 에 그 주소 열쇠가 있음", unit: "화면 주소 하나", how: "화면종류.json kinds 열쇠 = 주소에서 작업공간 다음 부분", pass: "있음" }] },
  ] },
  { id: "S.K", name: "화면끼리 견줌", w: 0, why: "출처에 배점 없음(도구는 따로 목록만 냄) → 배점 0, 문턱", src: [must("화면끼리 견줌(표의 선 · 센터 자리 · 주된 단추 자리 · 거름 줄 순서가 화면마다 같은가)"), s(CALC, "/** 여러 화면을 같이 넣으면: 같은 폭에서 종류마다 모양을 합쳐 가짓수를 다시 센다")], kids: [
    ...[["S.K1", "종류마다 모양 가짓수(여러 화면 합침)", "모양 ${g.on.size}가지(세 화면 합침, 상한 ${RULE.LIMIT[k]})"],
      ["S.K2", "표 세로 선이 표마다 같음", "표 칸 사이 세로 선이 표마다 다름"],
      ["S.K3", "표 머리 높이·줄 높이·머리 꼴·세로 선 유무가 화면마다 같음", "{ th: \"머리 높이\", td: \"줄 높이\", st: \"머리 글자 꼴\", vl: \"세로 선 유무\" }"],
      ["S.K4", "센터 자리가 화면마다 같음", "제목 옆 센터 표시가 화면마다 있고 없음"],
      ["S.K5", "왼쪽 묶음 제목 꼴이 화면마다 같음", "왼쪽 묶음 제목 꼴이 화면마다 다름"]].map(([id, name, q]) => ({ id, name, w: 0, why: "위와 같음", src: [s(CALC, q)],
      checks: [{ id: `${id}.t`, name, unit: "폭 × 상태 × 계정 한 묶음(그 묶음의 화면 전부)", how: "tools/ui-score-calc.mjs crossScreens(80061e6c)", pass: zero }] })),
    ...[["S.K6", "주된 단추 자리가 화면마다 같음", "주된 단추 자리"], ["S.K7", "거름 줄 순서가 화면마다 같음", "거름 줄 순서"]].map(([id, name, q]) => ({ id, name, w: 0, why: "위와 같음", src: [must(q)],
      checks: [{ id: `${id}.t`, name, unit: "폭 × 상태 × 계정 한 묶음", how: `${NOMEANS}(재는 도구 80061e6c crossScreens 에 이 견줌이 없음)`, pass: "같음" }] })),
  ] },
];

export const TREE = [
  { id: "S", name: "화면", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [...BIG4, m(M_TOOL, "화면 대분류의 출처는 이 커밋으로 댄다.")], kids: [
    ...scrMachine,
    { id: "S.W", name: "원장님 요구 대조", w: 0, why: "총괄 결정: 배점 0, 즉시 불합격 문턱", src: [m(M_RE, "화면에 중분류 \"원장님 요구 대조\"를 새로 둔다(배점 0, 즉시 불합격 문턱)"), s(PASS, "2. 원장님 요구 점검 목록(reports/ui/Ow7Rq2Kd9Lm4Xz8.md) 한 줄씩 대 보기. 어긴 줄 0, 안 본 줄 0.")],
      kids: [{ id: "S.W1", name: "요구 점검 목록 줄마다", w: 0, why: "위와 같음", src: [m(M_53, "요구 점검 목록은 53줄 전부를 대상으로 하되"), m(M_53, "목록은 덧붙여질 수 있으니 줄 수를 손으로 적지 말고 파일에서 센다.")], ownerRows: "ui/Ow7Rq2Kd9Lm4Xz8.md" }] },
    { id: "S.J", name: "총괄 사진 판정(기준 A~G)", w: 0, why: "총괄 확정 기준 3절 셋째 — 배점 0, 문턱", src: [s(PASS, "3. 총괄이 사진을 직접 보고 일곱 기준으로 판정."), s(SEVEN, "> [통과 기준 — 하나라도 어긋나면 불합격]")],
      kids: [{ id: "S.J1", name: "일곱 기준 판정", w: 0, why: "위와 같음", src: [s(PASS, "- 잴 수단이 없는 것 · 판정하지 않은 것은 불합격이다.")],
        checks: ["A", "B", "C", "D", "E", "F", "G"].map((k) => ({ id: `S.J1.${k}`, name: `기준 ${k}`, unit: "화면(주소·폭) 하나", how: "총괄 판정 칸(예/아니오 + 사진)", pass: "예", src: [s(SEVEN, `> ${k}. `)] })) }] },
  ] },

  { id: "U", name: "사용자 편의", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: BIG4, kids: eqKids(250, [
    { id: "U.E1", name: "E1 찾기 시험", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E1 찾기 시험 | 선생님이 하려는 일을 **처음 보는 사람이 설명 없이 3번 안에 찾고 끝낸다.**")], kids: eqKids(250 / 5, [
      { id: "U.E1a", name: "처음 화면에서 찾는가", src: [m(M_TASK, "처음 화면에서 찾는가")], checks: [{ id: "U.E1a.t", name: "첫 단계 [이름]이 그 메뉴 첫 화면에 보임", unit: "선생님 일 하나", how: NOMEANS, pass: "보임" }] },
      { id: "U.E1b", name: "누른 횟수", src: [m(M_TASK, "누른 횟수"), s(QS, "3번 안에 찾고 끝낸다")], checks: [{ id: "U.E1b.t", name: "3번 이하", unit: "선생님 일 하나", how: NOMEANS, pass: "≤ 3" }] },
      { id: "U.E1c", name: "막힌 곳", src: [m(M_TASK, "막힌 곳")], checks: [{ id: "U.E1c.t", name: "막힘 0", unit: "선생님 일 하나", how: NOMEANS, pass: "0" }] },
      { id: "U.E1d", name: "끝낸 뒤 결과가 보이는가", src: [m(M_TASK, "끝낸 뒤 결과가 보이는가")], checks: [{ id: "U.E1d.t", name: "결과 보임", unit: "선생님 일 하나", how: NOMEANS, pass: "보임" }] },
    ]) },
    { id: "U.E2", name: "E2 누름 점검", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E2 누름 점검 |")], kids: eqKids(250 / 5, [
      { id: "U.E2a", name: "누른 뒤 무반응", src: [s(QS, "누른 뒤 아무 반응이 없는 곳")], checks: [{ id: "U.E2a.t", name: "0", unit: "화면 × 누르는 것 하나", how: "npm run audit:click(아직 안 돌림)", pass: "0" }] },
      { id: "U.E2b", name: "불러오는 표시 없음", src: [s(QS, "불러오는 동안 표시가 없는 곳")], checks: [{ id: "U.E2b.t", name: "0", unit: "화면 × 누르는 것 하나", how: "npm run audit:click(아직 안 돌림)", pass: "0" }] },
      { id: "U.E2c", name: "실패 때 안내 없음", src: [s(QS, "실패했는데 안내가 없는 곳")], checks: [{ id: "U.E2c.t", name: "0", unit: "화면 × 누르는 것 하나", how: "npm run audit:click(아직 안 돌림)", pass: "0" }] },
      { id: "U.E2d", name: "두 번 눌림", src: [s(QS, "두 번 눌리는 곳이 없다")], checks: [{ id: "U.E2d.t", name: "0", unit: "화면 × 누르는 것 하나", how: "npm run audit:click(아직 안 돌림)", pass: "0" }] },
      { id: "U.E2e", name: "닿지 못함", src: [s(QS, "눌러 보지 못한(닿지 못한) 곳도 없다")], checks: [{ id: "U.E2e.t", name: "0", unit: "화면 × 누르는 것 하나", how: "npm run audit:click(아직 안 돌림)", pass: "0" }] },
    ]) },
    { id: "U.E3", name: "E3 화면 기준 검사", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E3 화면 기준 검사 |")], kids: [
      one("U.E3a", "화면 기준 검사 위반 0", 250 / 5, [s(QS, "화면 기준 검사(`tests/e2e/uiux_audit.ts`) 위반 0")], [{ id: "U.E3a.t", name: "위반 0", unit: "화면(주소·폭) 하나", how: "tests/e2e/uiux_audit.ts 를 그 화면에 돌린 결과(아직 안 돌림)", pass: "위반 0" }]),
    ] },
    { id: "U.E4", name: "E4 조건 칸", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E4 조건 칸 |")], kids: [
      one("U.E4a", "보이는 칸 값만 거름", 250 / 5, [s(QS, "목록을 거르는 값은 **그 화면에 보이는 칸의 값뿐**이다.")], [{ id: "U.E4a.t", name: "숨은 값을 바꿔도 목록 그대로", unit: "조건 칸 하나", how: NOMEANS, pass: "그대로" }]),
    ] },
    { id: "U.E5", name: "E5 창", why: "품질_기준 E 는 점수 없음", src: [s(QS, "| E5 창 |")], kids: eqKids(250 / 5, [
      { id: "U.E5a", name: "고친 창은 닫기 전에 물음", src: [s(QS, "고친 것이 있는 창은 닫기 전에 묻는다.")], checks: [{ id: "U.E5a.t", name: "물음", unit: "창 하나", how: NOMEANS, pass: "물음" }] },
      { id: "U.E5b", name: "창 위 알림 보이고 누름", src: [s(QS, "알림은 창이 열려 있어도 보이고 누를 수 있다.")], checks: [{ id: "U.E5b.t", name: "됨", unit: "창 하나", how: NOMEANS, pass: "됨" }] },
    ]) },
  ]) },

  { id: "F", name: "기능 구현", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: BIG4, kids: [
    { id: "F.B1", name: "B1 닿는 비율", w: 250 * 10 / 15, why: "품질_기준 B 칸 점수 10/15 × 250", src: [s(QS, "| B1 닿는 비율 | 10 |")], kids: eqKids(250 * 10 / 15,
      ["들어가기", "넣기", "저장", "다시 열어 값 확인", "고치기", "지우기 또는 되돌리기", "권한 없는 계정으로 막힘 확인"].map((st, i) => ({
        id: `F.B1.${i + 1}`, name: st, src: [m(M_TASK, st)],
        checks: [{ id: `F.B1.${i + 1}.t`, name: st, unit: "기능 지도 legacy 줄 하나", pass: "됨",
          how: i === 0 ? "그 줄의 옮길 곳(to) 메뉴가 화면 측정의 원장 주소 목록에 있음" : i === 6 ? "그 줄 note 에 적힌 서버 동작이 서버 측정 '권한 없음'에서 모두 거부됨(적힌 동작이 없으면 잴 수단 없음)" : NOMEANS }] }))) },
    { id: "F.B2", name: "B2 빠짐 0", w: 250 * 5 / 15, why: "품질_기준 B 칸 점수 5/15 × 250", src: [s(QS, "| B2 빠짐 0 | 5 |")], kids: [
      one("F.B2a", "빠진 기능 없음", 250 * 5 / 15, [s(QS, "'빠짐'이 0건. 1건이라도 있으면 0")], [{ id: "F.B2a.t", name: "들어가짐", unit: "기능 지도 legacy 줄 하나", how: "F.B1.1 결과", pass: "들어가짐" }]),
    ] },
  ] },

  { id: "V", name: "서버(계산·권한·자료·안정성)", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: BIG4, kids: (() => {
    const K = 250 / 65; // 총괄 결정: A20 · C15 · D15 · F10 · G5(합 65)
    const RATIO = m(M_RE, "서버 250 을 A20 · C15 · D15 · F10 · G5(합 65)의 비율로 다시 나눈다.");
    const cell = (id, name, pts, q, checks) => ({ id, name, w: pts * K, why: `품질_기준 칸 점수 ${pts} × 250/65`, src: [s(QS, q)], checks });
    const act = (c, extra = "") => ({ unit: "서버 동작 하나", how: `시험 DB 에서 실제로 부른 응답(tests/server/score_server.ts 경우 ${c})${extra}` });
    return [
      { id: "V.A", name: "A 정확성(계산)", w: 20 * K, why: "표 점수 20 × 250/65", src: [s(QS, "| A | 정확성 | 20 |"), RATIO], kids: [
        cell("V.A1", "A1 원본 대조", 10, "| A1 원본 대조 | 10 |", [{ id: "V.A1.t", name: "차이 0", unit: "대조 시험 하나", how: NOMEANS, pass: "차이 0" }]),
        cell("V.A2", "A2 어려운 경우", 5, "| A2 어려운 경우 | 5 |", [{ id: "V.A2.t", name: "경우 포함", unit: "대조 시험 하나", how: NOMEANS, pass: "포함" }]),
        cell("V.A3", "A3 따로 만든 대조", 5, "| A3 따로 만든 대조 | 5 |", [{ id: "V.A3.t", name: "차이 0", unit: "대조 시험 하나", how: NOMEANS, pass: "차이 0" }]),
      ] },
      { id: "V.C", name: "C 권한·개인정보", w: 15 * K, why: "표 점수 15 × 250/65", src: [s(QS, "| C | 권한·개인정보 | 15 |"), RATIO], kids: [
        cell("V.C1", "C1 서버에서 막음", 6, "| C1 서버에서 막음 | 6 |", [{ id: "V.C1.noperm", name: "권한 없는 계정 거부", ...act("noperm", " — 영역 없는 승인 계정, user 동작은 승인 안 된 계정"), pass: "401·403·404", note: "누구나(public) 동작은 대상 아님" }]),
        cell("V.C2", "C2 섞임 0", 4, "| C2 섞임 0 | 4 |", [{ id: "V.C2.other", name: "다른 센터 자료 안 섞임", ...act("othercenter"), pass: "섞이지 않음" }]),
        cell("V.C3", "C3 새는 곳 0", 5, "| C3 새는 곳 0 | 5 |", [{ id: "V.C3.t", name: "새지 않음", unit: "서버 동작 하나", how: NOMEANS, pass: "0" }]),
      ] },
      { id: "V.D", name: "D 안정성", w: 15 * K, why: "표 점수 15 × 250/65", src: [s(QS, "| D | 안정성 | 15 |"), RATIO], kids: [
        cell("V.D1", "D1 같이 쓰기", 4, "| D1 같이 쓰기 | 4 |", [{ id: "V.D1.twice", name: "같은 요청 두 번", ...act("twice"), pass: "둘째 응답이 5xx·시간 넘김 아님(바른 입력이 200 일 때만 잼)", src: [m(M_RE, "같은 요청 두 번은 D1 같이 쓰기에 넣는다")] }]),
        cell("V.D2", "D2 오류 때", 3, "| D2 오류 때 | 3 |", [
          { id: "V.D2.valid", name: "바른 입력", ...act("valid"), pass: "200(200 이 아니면 바른 입력을 아직 못 만든 것 = 잴 수단 없음)", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          { id: "V.D2.empty", name: "빈 값", ...act("empty"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          { id: "V.D2.boundary", name: "경계 값", ...act("boundary", " — 읽는 칸마다 10만1자"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
          { id: "V.D2.badtype", name: "잘못된 형식", ...act("badtype", " — 읽는 칸마다 객체"), pass: "5xx·시간 넘김 아님, 그리고 200 이거나 한글 오류 글", src: [m(M_RE, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식은 D2 오류 때에")] },
        ]),
        cell("V.D3", "D3 많은 자료", 3, "| D3 많은 자료 | 3 |", [{ id: "V.D3.t", name: "3초·1초 안", unit: "화면·동작 하나", how: NOMEANS, pass: "안" }]),
        cell("V.D4", "D4 자동 시험", 3, "| D4 자동 시험 | 3 |", [{ id: "V.D4.ci", name: "CI 통과 · 흔들림 0", unit: "잰 커밋의 CI 실행 하나", how: "gh run 결과(잰 커밋)", pass: "통과 · 흔들림 0" }]),
        cell("V.D5", "D5 시험이 잡는가", 2, "| D5 시험이 잡는가 | 2 |", [{ id: "V.D5.t", name: "잡음", unit: "바꿔 본 것 하나", how: NOMEANS, pass: "잡음" }]),
      ] },
      { id: "V.F", name: "F 일원화(자료)", w: 10 * K, why: "표 점수 10 × 250/65", src: [s(QS, "| F | 일원화 | 10 |"), RATIO], kids: [
        cell("V.F1", "F1 정보 한 곳", 5, "| F1 정보 한 곳 | 5 |", [{ id: "V.F1.t", name: "두 곳 저장 0", unit: "자료 표 하나", how: NOMEANS, pass: "0" }]),
        cell("V.F2", "F2 기능 하나", 5, "| F2 기능 하나 | 5 |", [{ id: "V.F2.t", name: "따로 만든 곳 0", unit: "공통 부품 하나", how: NOMEANS, pass: "0" }]),
      ] },
      { id: "V.G", name: "G 고치기 쉬움", w: 5 * K, why: "표 점수 5 × 250/65", src: [s(QS, "| G | 고치기 쉬움 | 5 |"), RATIO], kids: [
        cell("V.G1", "G1 구조 규칙", 3, "| G1 구조 규칙 | 3 |", [{ id: "V.G1.t", name: "arch-check 경고 0 · 파일 크기 한도", unit: "검사 규칙 하나", how: "npm run check 출력", pass: "0" }]),
        cell("V.G2", "G2 문서", 2, "| G2 문서 | 2 |", [{ id: "V.G2.t", name: "다르게 한 것·확인 못 한 것 적힘", unit: "작업 카드 하나", how: NOMEANS, pass: "적힘" }]),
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
  { what: "품질_기준 E6 옛 사이트와 견주지 않음", why: "재는 대상이 아니라 판정하는 법에 관한 규칙(판정 기록에 옛 화면 비교를 근거로 쓰지 않음) — 이 점수표의 줄 근거는 잰 값뿐이라 지켜짐. 일꾼 판단", src: [s(QS, "| E6 옛 사이트와 견주지 않음 |")] },
  { what: "재는 도구의 판단 항목 J1~J5", why: "총괄 확정 기준은 사진 판정을 일곱 기준 A~G 로 한다(S.J). J1~J5 를 따로 두면 같은 판정을 두 번 셈. 일꾼 판단", src: [s(CALC, "export const JUDGE = {"), s(PASS, "3. 총괄이 사진을 직접 보고 일곱 기준으로 판정.")] },
];
