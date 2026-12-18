// 세부 점수표(항목 171) 분류·배점·기준 정의 — 한 곳. 줄마다 출처(파일·커밋·인용 글자 그대로, 또는 총괄 메시지 번호와 인용)를 단다.
//   줄 번호는 손으로 적지 않는다: tools/score/gen-criteria.mjs 가 인용 글자를 그 파일에서 찾아 줄 번호를 채운다(못 찾으면 멈춤).
//   p: true = 일꾼 제안(출처 없음) — 본표에 쓰되 '일꾼 제안' 으로 따로 모아 보인다(총괄 확정 전 초안).
//   w = 배점. 소분류 배점 합 = 중분류, 중분류 합 = 대분류, 대분류 합 = 1000(gen 이 검사).
// 출처 꼴: { f: 파일, c?: 커밋(다른 가지 파일), q: 인용 } 또는 { msg: 총괄 메시지 번호, q: 인용 }

const CALC = { f: "tools/ui-score-calc.mjs", c: "67bf4874" };
const QS = { f: "docs/품질_기준.md" };
const M_TOTAL = "msg_1a829102612d", M_TASK = "msg_679ca4faca21";
const s = (base, q) => ({ ...base, q });
const m = (msg, q) => ({ msg, q });
const EQ = "출처에 이 아래 배점이 없어 같게 나눔";

/** 화면 = ui-score-calc.mjs 기계 항목(A~T, 합 100) × 2.5 */
const SCR = 250 / 100;
export const TREE = [
  { id: "S", name: "화면", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [m(M_TOTAL, "대분류 넷에 250씩: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성)"), m(M_TOTAL, "프로젝트 총점 1000점 만점으로 가고")],
    kids: [
      { id: "S.A", name: "A 같은 모양", w: 20 * SCR, why: "출처 배점 20 × 2.5(250/100)", src: [s(CALC, "A 같은 모양 20")], kids: [
        { id: "S.A1", name: "누르는 것 종류마다 모양 가짓수", w: 15 * SCR, why: "출처 '종류 10개 × 1.5' = 15 × 2.5", src: [s(CALC, "A 같은 모양(20): 종류 10개 × 1.5 + 표 5"), s(CALC, "if (n > RULE.LIMIT[k]) add(\"A\"")],
          unit: "화면(주소·폭·상태·계정) 하나 × 그 안의 누르는 것·고르기·알약 하나", how: "ui_probe controls 의 KEY 값(높이·둥글기·글자 크기·굵기·바탕·글자색·테두리)", pass: "그 요소의 꼴이 같은 화면 같은 종류에서 많이 쓰인 꼴 상한(RULE.LIMIT) 안", attr: true },
        { id: "S.A2", name: "표 꼴(줄 높이·세로 선·한 줄 글)", w: 5 * SCR, why: "출처 '표 5' × 2.5", src: [s(CALC, "A 같은 모양(20): 종류 10개 × 1.5 + 표 5"), s(CALC, "표 줄 높이 ${tdSet.join(\"·\")}px 섞임")],
          unit: "화면 하나 × 표 하나", how: "ui_probe tables 의 tdH · vlines · cols.multi", pass: "줄 높이 한 가지 · 칸 둘 이상이면 세로 선 있음 · 긴 글 칸 밖 두 줄 칸 0" },
        { id: "S.A3", name: "왼쪽 묶음 제목 구별 · 나란한 같은 칸 구성", w: 0, p: true, why: "출처는 A 에서 깎기만 하고 배점이 없음 → 배점 0, 통과 문턱으로만", src: [s(CALC, "왼쪽 목록 묶음 제목이 메뉴 줄과 구별되는가(원장님 12-14)"), s(CALC, "나란한 같은 칸(${s.cls})의 속 구성이 다름")],
          unit: "화면 하나", how: "ui_probe side · sets", pass: "묶음 제목 글자 ≤ 줄 글자 × 0.9 이고 색이 다름 · sets 0" },
      ] },
      { id: "S.B", name: "B 되풀이", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "B 되풀이 15")], kids: [
        { id: "S.B1", name: "같은 글자 두 번", w: 15 * SCR / 5, p: true, why: EQ, src: [s(CALC, "B -= 3; add(\"B\", `같은 글자")], unit: "화면 하나 × 글자 하나", how: "ui_probe texts", pass: "같은 글자가 두 곳 이상(지금 고른 줄·제목 짝 제외) 없음" },
        { id: "S.B2", name: "같은 수 두 번", w: 15 * SCR / 5, p: true, why: EQ, src: [s(CALC, "같은 수 \"${k}\" ${sels.length}번(같은 뜻인지 확인)")], unit: "화면 하나", how: "ui_probe texts 의 'N명·건·줄·칸·개'", pass: "같은 수가 다른 두 곳에 없음" },
        { id: "S.B3", name: "같은 곳으로 가는 것 둘", w: 15 * SCR / 5, p: true, why: EQ, src: [s(CALC, "같은 곳(${h})으로 가는 것 ${sels.length}개")], unit: "화면 하나", how: "ui_probe hrefs", pass: "같은 주소로 가는 링크 하나" },
        { id: "S.B4", name: "경로 끝 = 화면 제목", w: 15 * SCR / 5, p: true, why: EQ, src: [s(CALC, "경로 마지막 마디 = 화면 제목")], unit: "화면 하나", how: "ui_probe crumb", pass: "경로 마지막 마디 ≠ 제목" },
        { id: "S.B5", name: "같은 것을 여는 단추 둘", w: 15 * SCR / 5, p: true, why: EQ, src: [s(CALC, "같은 것을 여는 단추 ${l.length}개(연 것: ${o})")], unit: "화면 하나", how: "ui_score.spec helps(눌러서 연 것)", pass: "같은 창·주소를 여는 단추 하나" },
      ] },
      { id: "S.C", name: "C 이름·눌림", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "C 이름·눌림 15")], kids: [
        { id: "S.C1", name: "글자 없는 누르는 것", w: 15 * SCR / 3, p: true, why: EQ, src: [s(CALC, "글자 없는 누르는 것 ${p.nameless.length}개`); add(\"C\"")], unit: "화면 하나 × 누르는 것 하나", how: "ui_probe nameless", pass: "그 요소가 nameless 에 없음", attr: true },
        { id: "S.C2", name: "눌리지 않는데 눌리는 듯한 것", w: 15 * SCR / 3, p: true, why: EQ, src: [s(CALC, "눌리지 않는데 눌리는 듯한 것")], unit: "화면 하나", how: "ui_probe looksPress", pass: "0개" },
        { id: "S.C3", name: "뜻 모를 표시", w: 15 * SCR / 3, p: true, why: EQ, src: [s(CALC, "뜻을 알 수 없는 표시(범례·글자 이름표 없음)")], unit: "화면 하나", how: "ui_probe marks", pass: "0개" },
      ] },
      { id: "S.D", name: "D 정렬", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "D 정렬 15")], kids: [
        { id: "S.D1", name: "머리 이름 없는 칸", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "${label}: 머리 이름 없음")], unit: "화면 하나 × 표 칸(열) 하나", how: "ui_probe tables.cols thAlign", pass: "내용 있는 열의 머리에 글자 있음" },
        { id: "S.D2", name: "머리·내용 맞춤 어긋남", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "(어긋남)`); }")], unit: "화면 하나 × 표 칸(열) 하나", how: "ui_probe tables.cols thAlign · tdAlign(그려진 글자 자리)", pass: "머리 맞춤 = 내용 맞춤" },
        { id: "S.D3", name: "칸끼리 맞춤 섞임", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "칸끼리 맞춤 섞임")], unit: "화면 하나 × 표 칸(열) 하나", how: "ui_probe tables.cols tdMixed", pass: "섞임 없음" },
        { id: "S.D4", name: "가운데 정렬 기본", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "(기본은 가운데, 긴 글 칸만 왼쪽)")], unit: "화면 하나 × 표 칸(열) 하나", how: "ui_probe tables.cols", pass: "가운데, 또는 긴 글 칸(RULE.LONG_TEXT·data-wrap)" },
      ] },
      { id: "S.E", name: "E 주된 단추", w: 10 * SCR, why: "출처 배점 10 × 2.5", src: [s(CALC, "E 주된 단추 10")], kids: [
        { id: "S.E1", name: "머리의 채운 단추 0~1", w: 5 * SCR, why: "출처 'E += 5' × 2.5", src: [s(CALC, "if (p.pri.length <= 1) E += 5;")], unit: "화면 하나", how: "ui_probe pri", pass: "1개 이하" },
        { id: "S.E2", name: "주된 단추가 머리 오른쪽 · 머리 밖 주된 단추 없음", w: 5 * SCR, why: "출처 'E += 5' × 2.5", src: [s(CALC, "if (!p.priOut.length && !far.length) E += 5;")], unit: "화면 하나", how: "ui_probe pri.rightGap · priOut", pass: "priOut 0 · 오른쪽 거리 ≤ 폭 × 0.4" },
        { id: "S.E3", name: "머리에 주된 단추 있음", w: 0, p: true, why: "출처는 E 에서 깎기만 → 배점 0, 문턱으로만", src: [s(CALC, "머리에 주된 단추 없음(보기 전용 화면이면 판단 칸 E0 에 까닭을 적어 면제)")], unit: "화면 하나", how: "ui_probe pri", pass: "1개 있음(보기 전용 면제는 판단 칸 — 지금 잴 수단 없음)" },
      ] },
      { id: "S.F", name: "F 빈 곳·간격", w: 15 * SCR, why: "출처 배점 15 × 2.5", src: [s(CALC, "F 빈 곳·간격 15")], kids: [
        { id: "S.F1", name: "표 오른쪽 빈 폭", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "표 오른쪽 빈 폭 ${t.blankRight}%(상한 ${RULE.BLANK_RIGHT}%)")], unit: "화면 하나 × 보기 표 하나(넓은 폭)", how: "ui_probe tables.blankRight", pass: "≤ RULE.BLANK_RIGHT" },
        { id: "S.F2", name: "칸 사이 글자 간격 상한", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "칸 사이 글자 간격 최대 ${mx}px(상한 ${RULE.GAP_MAX})")], unit: "화면 하나 × 보기 표 하나", how: "ui_probe tables.gaps", pass: "최대 ≤ RULE.GAP_MAX" },
        { id: "S.F3", name: "칸 사이 글자 간격 하한", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "칸 사이 글자 간격 최소 ${mn}px(하한 ${RULE.GAP_MIN})")], unit: "화면 하나 × 보기 표 하나", how: "ui_probe tables.gaps", pass: "최소 ≥ RULE.GAP_MIN" },
        { id: "S.F4", name: "나란한 칸 아래 빈 곳", w: 15 * SCR / 4, p: true, why: EQ, src: [s(CALC, "나란한 칸 아래 빈 곳 ${b.empty}px / ${b.of}px")], unit: "화면 하나", how: "ui_probe blanks", pass: "0개" },
      ] },
      { id: "S.T", name: "T 글자 크기", w: 10 * SCR, why: "출처 배점 10 × 2.5", src: [s(CALC, "T 글자 크기 10")], kids: [
        { id: "S.T1", name: "글자 크기 가짓수", w: 5 * SCR, why: "출처 'T += 5' × 2.5", src: [s(CALC, "if (sizes.length <= RULE.FONT_SIZES) T += 5;")], unit: "화면 하나", how: "ui_probe sizes", pass: "≤ RULE.FONT_SIZES" },
        { id: "S.T2", name: "작은 글자", w: 5 * SCR, why: "출처 'T += 5' × 2.5", src: [s(CALC, "if (!p.small.length) T += 5;")], unit: "화면 하나 × 글자 요소 하나", how: "ui_probe small", pass: "글자 크기 > RULE.FONT_MIN" },
      ] },
      { id: "S.X", name: "즉시 불합격", w: 0, why: "출처에 배점 없음(점수와 상관없이 불합격) → 배점 0, 문턱으로만", src: [s(CALC, "즉시 불합격: 가로 넘침 · 글자 잘림 · 머리와 칸 정렬 어긋남 · 글자 없는 누르는 것.")], kids: [
        { id: "S.X1", name: "가로 넘침", w: 0, why: "위와 같음", src: [s(CALC, "if (p.overflowX > 1) instant.push")], unit: "화면 하나", how: "ui_probe overflowX", pass: "≤ 1px" },
        { id: "S.X2", name: "글자 잘림", w: 0, why: "위와 같음", src: [s(CALC, "if (p.clipped.length) { instant.push")], unit: "화면 하나 × 글자 요소 하나", how: "ui_probe clipped", pass: "잘린 요소 0" },
      ] },
    ] },

  { id: "U", name: "사용자 편의", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [m(M_TOTAL, "대분류 넷에 250씩: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성)")],
    kids: [
      { id: "U.E1", name: "E1 찾기 시험", w: 250 / 4, p: true, why: "품질_기준 E 는 점수 없음 → 같게 나눔", src: [s(QS, "| E1 찾기 시험 | 선생님이 하려는 일을 **처음 보는 사람이 설명 없이 3번 안에 찾고 끝낸다.**")], kids: [
        { id: "U.E1a", name: "처음 화면에서 찾는가", w: 250 / 16, p: true, why: EQ, src: [m(M_TASK, "처음 화면에서 찾는가")], unit: "선생님 일 하나", how: "그 일의 메뉴 첫 화면에서 첫 단계 [이름] 글자가 보이는가", pass: "보임" },
        { id: "U.E1b", name: "누른 횟수", w: 250 / 16, p: true, why: EQ, src: [m(M_TASK, "누른 횟수"), s(QS, "3번 안에 찾고 끝낸다")], unit: "선생님 일 하나", how: "끝까지 해 보며 센 누름 수", pass: "3번 이하" },
        { id: "U.E1c", name: "막힌 곳", w: 250 / 16, p: true, why: EQ, src: [m(M_TASK, "막힌 곳")], unit: "선생님 일 하나", how: "끝까지 해 보며 단계마다 다음 누를 것이 보였는가", pass: "막힘 0" },
        { id: "U.E1d", name: "끝낸 뒤 결과가 보이는가", w: 250 / 16, p: true, why: EQ, src: [m(M_TASK, "끝낸 뒤 결과가 보이는가")], unit: "선생님 일 하나", how: "끝낸 뒤 화면에 결과 글자가 보이는가", pass: "보임" },
      ] },
      { id: "U.E2", name: "E2 누름 점검", w: 250 / 4, p: true, why: "품질_기준 E 는 점수 없음 → 같게 나눔", src: [s(QS, "| E2 누름 점검 |")], kids: [
        { id: "U.E2a", name: "누른 뒤 무반응", w: 250 / 20, p: true, why: EQ, src: [s(QS, "누른 뒤 아무 반응이 없는 곳")], unit: "화면 × 누르는 것 하나", how: "npm run audit:click 결과", pass: "무반응 0" },
        { id: "U.E2b", name: "불러오는 표시 없음", w: 250 / 20, p: true, why: EQ, src: [s(QS, "불러오는 동안 표시가 없는 곳")], unit: "화면 × 누르는 것 하나", how: "npm run audit:click 결과", pass: "0" },
        { id: "U.E2c", name: "실패 때 안내 없음", w: 250 / 20, p: true, why: EQ, src: [s(QS, "실패했는데 안내가 없는 곳")], unit: "화면 × 누르는 것 하나", how: "npm run audit:click 결과", pass: "0" },
        { id: "U.E2d", name: "두 번 눌림", w: 250 / 20, p: true, why: EQ, src: [s(QS, "두 번 눌리는 곳이 없다")], unit: "화면 × 누르는 것 하나", how: "npm run audit:click 결과", pass: "0" },
        { id: "U.E2e", name: "닿지 못함", w: 250 / 20, p: true, why: EQ, src: [s(QS, "눌러 보지 못한(닿지 못한) 곳도 없다")], unit: "화면 × 누르는 것 하나", how: "npm run audit:click 결과", pass: "0" },
      ] },
      { id: "U.E4", name: "E4 조건 칸", w: 250 / 4, p: true, why: "품질_기준 E 는 점수 없음 → 같게 나눔", src: [s(QS, "| E4 조건 칸 |")], kids: [
        { id: "U.E4a", name: "보이는 칸 값만 거름", w: 250 / 4, p: true, why: "이 중분류 아래 하나", src: [s(QS, "목록을 거르는 값은 **그 화면에 보이는 칸의 값뿐**이다.")], unit: "조건 칸 하나", how: "숨은 값을 바꿔 목록이 그대로인가", pass: "그대로" },
      ] },
      { id: "U.E5", name: "E5 창", w: 250 / 4, p: true, why: "품질_기준 E 는 점수 없음 → 같게 나눔", src: [s(QS, "| E5 창 |")], kids: [
        { id: "U.E5a", name: "고친 창은 닫기 전에 물음", w: 250 / 8, p: true, why: EQ, src: [s(QS, "고친 것이 있는 창은 닫기 전에 묻는다.")], unit: "창 하나", how: "고친 뒤 닫기", pass: "물음" },
        { id: "U.E5b", name: "창 위 알림 보이고 누름", w: 250 / 8, p: true, why: EQ, src: [s(QS, "알림은 창이 열려 있어도 보이고 누를 수 있다.")], unit: "창 하나", how: "창 위 알림 읽기·누르기", pass: "됨" },
      ] },
    ] },

  { id: "F", name: "기능 구현", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [m(M_TOTAL, "대분류 넷에 250씩: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성)")],
    kids: [
      { id: "F.B1", name: "B1 닿는 비율", w: 250 * 10 / 15, why: "품질_기준 B 칸 점수 10/15 × 250", src: [s(QS, "| B1 닿는 비율 | 10 |")], kids:
        ["들어가기", "넣기", "저장", "다시 열어 값 확인", "고치기", "지우기 또는 되돌리기", "권한 없는 계정으로 막힘 확인"].map((st, i) => ({
          id: `F.B1.${i + 1}`, name: st, w: 250 * 10 / 15 / 7, p: true, why: EQ, src: [m(M_TASK, st)], unit: "기능 지도 legacy 줄 하나", how: i === 0 ? "그 줄의 옮길 곳(to) 메뉴 화면이 원장 계정으로 열림(화면 측정의 주소 목록)" : i === 6 ? "그 줄 note 에 적힌 서버 동작이 서버 '권한 없음' 경우에서 모두 거부됨" : "잴 수단 없음", pass: "됨" })) },
      { id: "F.B2", name: "B2 빠짐 0", w: 250 * 5 / 15, why: "품질_기준 B 칸 점수 5/15 × 250", src: [s(QS, "| B2 빠짐 0 | 5 |")], kids: [
        { id: "F.B2a", name: "빠진 기능 없음", w: 250 * 5 / 15, why: "이 중분류 아래 하나", src: [s(QS, "'빠짐'이 0건. 1건이라도 있으면 0")], unit: "기능 지도 legacy 줄 하나", how: "F.B1.1(들어가기) 결과", pass: "들어가짐" },
      ] },
    ] },

  { id: "V", name: "서버(계산·권한·자료·안정성)", w: 250, why: "대분류 넷에 250씩(총괄 결정)", src: [m(M_TOTAL, "대분류 넷에 250씩: 화면 · 사용자 편의 · 기능 구현 · 서버(계산·권한·자료·안정성)")],
    kids: [
      { id: "V.A", name: "A 정확성(계산)", w: 250 * 20 / 55, why: "품질_기준 표 점수 20 / (A20+C15+D15+F1 5) × 250", src: [s(QS, "| A | 정확성 | 20 |")], kids: [
        { id: "V.A1", name: "A1 원본 대조", w: 250 * 10 / 55, why: "칸 점수 10", src: [s(QS, "| A1 원본 대조 | 10 |")], unit: "대조 시험 하나", how: "잴 수단 없음(대조 시험 목록을 아직 묶지 않음)", pass: "차이 0" },
        { id: "V.A2", name: "A2 어려운 경우", w: 250 * 5 / 55, why: "칸 점수 5", src: [s(QS, "| A2 어려운 경우 | 5 |")], unit: "대조 시험 하나", how: "잴 수단 없음", pass: "동점·반올림·빈 값·경계 포함" },
        { id: "V.A3", name: "A3 따로 만든 대조", w: 250 * 5 / 55, why: "칸 점수 5", src: [s(QS, "| A3 따로 만든 대조 | 5 |")], unit: "대조 시험 하나", how: "잴 수단 없음", pass: "차이 0" },
      ] },
      { id: "V.C", name: "C 권한·개인정보", w: 250 * 15 / 55, why: "품질_기준 표 점수 15", src: [s(QS, "| C | 권한·개인정보 | 15 |")], kids: [
        { id: "V.C1", name: "C1 서버에서 막음", w: 250 * 6 / 55, why: "칸 점수 6", src: [s(QS, "| C1 서버에서 막음 | 6 |")], unit: "서버 동작 하나", how: "영역 없는 승인 계정(user 동작은 승인 안 된 계정)으로 불러 응답 상태", pass: "401·403·404" },
        { id: "V.C2", name: "C2 섞임 0", w: 250 * 4 / 55, why: "칸 점수 4", src: [s(QS, "| C2 섞임 0 | 4 |")], unit: "서버 동작 하나", how: "다른 센터 자료 — 잴 수단 없음(가상 자료 없음)", pass: "섞이지 않음" },
        { id: "V.C3", name: "C3 새는 곳 0", w: 250 * 5 / 55, why: "칸 점수 5", src: [s(QS, "| C3 새는 곳 0 | 5 |")], unit: "서버 동작 하나", how: "잴 수단 없음", pass: "이름·비밀값이 기록·오류 문구로 나가지 않음" },
      ] },
      { id: "V.D", name: "D 안정성", w: 250 * 15 / 55, why: "품질_기준 표 점수 15", src: [s(QS, "| D | 안정성 | 15 |")], kids: [
        { id: "V.D1", name: "D1 같이 쓰기", w: 250 * 4 / 55, why: "칸 점수 4", src: [s(QS, "| D1 같이 쓰기 | 4 |")], unit: "서버 동작 하나", how: "잴 수단 없음", pass: "동시 실행에도 자료 그대로" },
        { id: "V.D2", name: "D2 오류 때", w: 250 * 3 / 55, why: "칸 점수 3", src: [s(QS, "| D2 오류 때 | 3 |")], unit: "서버 동작 하나", how: "잴 수단 없음", pass: "쉬운 말 안내" },
        { id: "V.D3", name: "D3 많은 자료", w: 250 * 3 / 55, why: "칸 점수 3", src: [s(QS, "| D3 많은 자료 | 3 |")], unit: "화면·동작 하나", how: "잴 수단 없음", pass: "3초·1초 안" },
        { id: "V.D4", name: "D4 자동 시험", w: 250 * 3 / 55, why: "칸 점수 3", src: [s(QS, "| D4 자동 시험 | 3 |")], unit: "CI 실행 하나", how: "그 커밋의 CI 결과(gh run)", pass: "통과 · 흔들림 0" },
        { id: "V.D5", name: "D5 시험이 잡는가", w: 250 * 2 / 55, why: "칸 점수 2", src: [s(QS, "| D5 시험이 잡는가 | 2 |")], unit: "바꿔 본 것 하나", how: "잴 수단 없음", pass: "잡음" },
      ] },
      { id: "V.F", name: "F1 정보 한 곳(자료)", w: 250 * 5 / 55, why: "품질_기준 칸 점수 5", src: [s(QS, "| F1 정보 한 곳 | 5 |")], kids: [
        { id: "V.F1", name: "F1 정보 한 곳", w: 250 * 5 / 55, why: "이 중분류 아래 하나", src: [s(QS, "| F1 정보 한 곳 | 5 |")], unit: "자료 표 하나", how: "잴 수단 없음", pass: "같은 정보를 두 곳에 저장하지 않음" },
      ] },
    ] },
];

/** 본표에 넣지 못한 일꾼 제안(출처 없음) — 총괄 결정을 기다림 */
export const PROPOSALS = [
  { id: "P1", text: "서버 경우 '바른 입력' · '빈 값' · '경계 값' · '잘못된 형식' · '같은 요청 두 번' 은 총괄 지시의 경우 목록에는 있으나 품질_기준 칸에 맞는 줄을 찾지 못함(D2 '오류 때' 는 저장 실패·연결 끊김·로그인 만료를 말함). 지금은 재기만 하고(서버 줄에 응답을 남김) 배점에 넣지 않음. 넣을 칸을 정해 주십시오.", src: [m(M_TASK, "바른 입력 · 빈 값 · 경계 값 · 잘못된 형식 · 권한 없음 · 다른 센터 자료 · 같은 요청 두 번")] },
  { id: "P2", text: "선생님 일 목록: 총괄 지시는 '화면짜임 문서와 기능 지도에서 뽑는다'. 이 가지(redesign)에 화면짜임 문서가 없음(확인 못 함 — 원격 가지 docs/class-rebuild-structure 에만 실전특강 하나). 대신 사용 안내(web/src/shell/guide/content.ts)의 일(단계가 있는 일) 목록을 쓰는 안.", src: [m(M_TASK, "선생님이 하는 일 목록(화면짜임 문서와 기능 지도에서 뽑는다)")] },
  { id: "P3", text: "화면 요소 한 줄의 합격: 출처(ui-score-calc)는 화면 단위로 판정함. A1(모양)·C1(글자 없음)·T2(작은 글자)·X2(잘림)·D(표 칸)는 요소(또는 열)마다 줄을 만들고, 그 요소가 출처의 위반 목록에 들어 있으면 불합격으로 나눠 매기는 안. A1 은 같은 종류에서 많이 쓰인 꼴부터 상한 개수까지를 '허용 꼴'로 보고 그 밖의 꼴을 쓴 요소를 불합격으로.", src: [] },
  { id: "P4", text: "화면 상태 다섯(자료 있음 · 빈 자료 · 긴 글 · 불러오는 중 · 실패)을 만드는 법: 빈 자료 = 계정만 넣은 시험 DB, 자료 있음 = frame_seed 의 가상 자료, 긴 글 = 서버 응답의 한글 글자를 늘려 그림, 불러오는 중 = 응답을 붙잡아 둔 채 잼, 실패 = 응답을 500 으로 바꿔 잼.", src: [m(M_TASK, "상태(자료 있음 · 빈 자료 · 긴 글 · 불러오는 중 · 실패)")] },
];
