// 입시 채점 보고서 글 다듬기 — 작업공간 A(옛 과학고 채점, admission_scicards.ts sciReport)와 작업공간 B(외고·국제고 '종합 총평', areas/admission/foreign.ts)가 같이 쓴다.
//   원본: 옛 과학고·옛 외고 script.js openScoreDetailsModal 의 같은 두 식 — ① '## … SYSTEM_DATA' 뒤 전부 지우기 ② ADMIN_ONLY 구역(뒤에 '---' 가 올 때) 지우기.
//     원본은 이 창에서 관리자 전용 구역을 누구에게나 지웠다(관리자에게도). 그래서 W-HUB 도 서버에서 역할과 상관없이 지운다.
//   작업공간 A 는 원본과 글자까지 같게(admission_scibasis_test 무작위 대조) 기본값 그대로 쓴다.
//   작업공간 B(PR #132 검수 M-A)는 옮겨 온 옛 보고서(analysis_report 전체)가 열람에게 새지 않게 더 지운다(strict):
//     - 구역 표시가 깨진 글: START~END 쌍은 뒤에 '---' 가 없어도 지우고, START 만 있으면 그 뒤 전부, 겹친 START 는 END 가 그만큼 와야 닫히고, 홀로 남은 END 표시는 지운다.
//     - '##' 없이 SYSTEM_DATA 가 든 줄도 그 줄부터 뒤 전부.
//   dropTitle: 맨 위 '# … 보고서' 제목 줄(옛 외고 보고서는 학생 이름이 든 제목)을 지운다.
//   plain: 마크다운 기호(#·**·>·목록 기호·---·```·HTML 주석)를 지워 화면에 글자로만 보이게 한다(화면은 글자 그대로 넣음 — HTML 로 풀지 않음).
//   DB 의 원문(report_md)은 바꾸지 않는다(옛 자료 보존). 보여 줄 때만 다듬는다.

const ADMIN_RE = /\n*<!-- ADMIN_ONLY_START -->[\s\S]*?<!-- ADMIN_ONLY_END -->\n*(?=-{3})/g;
/** strict 의 구역 표시: 띄어쓰기·대소문자가 달라도 알아본다(확인 검수 L-C) */
const MARK = /(<!--\s*ADMIN_ONLY_(?:START|END)\s*-->)/i;

export interface ReportOpt {
  /** 원본 두 식 사이에 끼우는 일(작업공간 A: 영역·합계 점수 바꿔 끼우기 — 원본 순서 그대로) */
  between?: (s: string) => string;
  /** 깨진 구역 표시·'##' 없는 SYSTEM_DATA 까지 지움(작업공간 B) */
  strict?: boolean;
  /** 맨 위 '# … 보고서' 제목 줄을 지움 */
  dropTitle?: boolean;
  /** 마크다운 기호를 지워 글자로만 */
  plain?: boolean;
}

/** 채점 보고서 글 다듬기(누구에게 보이든 같은 결과). 기본값은 원본 openScoreDetailsModal 과 같다 */
export function cleanReport(text: string, opt: ReportOpt = {}): string {
  let r = text.replace(/##.*SYSTEM_DATA[\s\S]*/, "").trim();
  if (opt.between) r = opt.between(r);
  // strict 는 원본 식을 건너뛰고 깊이 세기만 쓴다: 원본 식(뒤에 '---' 오는 첫 START~첫 END)이 먼저 돌면 겹친 구역의 바깥 START 를 지워 남은 관리자 글이 보였다(확인 검수 L-C)
  if (!opt.strict) r = r.replace(ADMIN_RE, "\n");
  else {
    r = r.replace(/^.*SYSTEM_DATA[\s\S]*/m, "");
    // 구역 깊이를 세어 바깥(깊이 0) 글만 남긴다: 끝 표시가 없으면 그 뒤 전부, 겹친 START 는 END 도 그만큼 있어야 닫힘, 홀로 남은 END 는 지움(안전한 쪽)
    let out = "", depth = 0;
    r.split(MARK).forEach((part, i) => {
      if (i % 2 === 1) depth = /START/i.test(part) ? depth + 1 : Math.max(0, depth - 1); // 홀수 자리 = 표시
      else if (depth === 0) out += part;
    });
    r = out;
  }
  if (opt.dropTitle) r = r.replace(/^\s*#(?!#)[^\n]*보고서[^\n]*(\n|$)/, "");
  if (opt.plain) {
    r = r.replace(/<!--[\s\S]*?-->/g, "")
      .split("\n")
      .filter((l) => !/^\s*(-{3,}|\*{3,}|_{3,}|`{3}.*)\s*$/.test(l))
      .map((l) => l.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*>\s?/, "").replace(/^(\s*)[-*+]\s+/, "$1· ").replace(/\*\*|__/g, "").replace(/`/g, ""))
      .join("\n");
  }
  return opt.strict || opt.plain ? r.replace(/\n{3,}/g, "\n\n").trim() : r;
}
