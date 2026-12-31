// 모의고사 설정 저장이 '저장하기 전에 한 번 묻는' 답 두 가지(setup_save.ts 가 씀): 줄인 배점보다 큰 점수 · 시행일이 바뀌어 같이 바뀌는 학년.
//   서버는 쓰지 않고 목록만 돌려준다 → 화면이 묻고, 본 것(cap · regrade)을 같이 다시 보낸다. 그사이 달라졌으면 서버가 새 목록을 다시 준다.
import { ApiError } from "../../shared/core/api";
import { josa } from "../../shared/core/josa";

/** 줄인 배점보다 큰 점수(누구 · 몇 점) */
export interface Over { a: number; who: string; score: number }
/** 시행일을 바꾸면 학년이 바뀌는 학생(저절로 채워진 학년만, 20명까지) */
export interface Turn { n: number; list: { who: string; was: string; to: string }[] }
/** 줄인 배점을 넘는 점수가 있어 아직 저장하지 않음(확인 창으로) */
export class OverMax extends ApiError { constructor(public over: Over[]) { super("줄인 배점보다 큰 점수가 있어 저장하지 않았습니다.", "over_max", 400); } }
/** 시행일이 바뀌면 학년도 바뀌는 학생이 있어 아직 저장하지 않음(확인 창으로) */
export class TurnGrade extends ApiError { constructor(public turn: Turn) { super("학년이 함께 바뀌는 학생이 있어 저장하지 않았습니다.", "regrade", 409); } }

const more = (n: number, shown: number) => (n > shown ? ` … 외 ${n - shown}명` : "");
export function overMsg(label: string, raw: string, over: Over[]): string {
  const to = raw.trim() || 0;
  return `${label}을 ${to}점으로 줄이면 이미 넣은 점수 ${over.length}개가 배점을 넘습니다: ${over.slice(0, 12).map((o) => `${o.who} ${o.score}점`).join(", ")}${more(over.length, 12)}. 이 점수를 만점(${to}점)으로 맞추고 저장할까요? 맞춘 점수는 [바뀐 내역]에 남습니다.`;
}
export const turnMsg = (day: string, t: Turn): string =>
  `시행일을 ${josa(day, "으로")} 바꾸면 저절로 채워졌던 ${t.n}명의 학년이 그날의 학교 학년으로 함께 바뀝니다: ${t.list.slice(0, 12).map((x) => `${x.who} ${x.was} → ${x.to || "빈칸"}`).join(", ")}${more(t.n, 12)}. 선생님이 고친 학년은 그대로 두고, 바뀐 학년은 [바뀐 내역]에 남습니다. 저장할까요?`;
