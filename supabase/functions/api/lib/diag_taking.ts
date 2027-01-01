// 학생이 풀고 있는 시험지를 선생님이 고칠 때 한 번 묻기(총괄 결정 01-01). 풀고 있는 학생은 시작할 때의 시험지로 풀고 채점된다(lib/diag_paper.ts). 저장하기 전에 몇 명이 풀고 있는지와 무엇이 달라지는지 알린다.
//   화면은 taking(내가 알고 누른 수, 처음에는 0)을 늘 함께 보낸다. 서버가 센 수가 그보다 많으면 저장하지 않고 { taking: 센 수, what } 으로 답하고, 화면이 다시 묻는다.
//   taking 을 모르는 앞 화면(새로 고치지 않은 탭)은 저장된 줄 알지 않게 409 로 막는다.
import type { Tx } from "./db.ts";
import { overGrace } from "./diag_exam.ts";
import { Fail, numIn } from "./util.ts";

/** 무엇이 달라지는지(화면의 글 — web/src/areas/diag/bank/taking.ts): 정답 · 보기(자리) · 배점 · 질문 등 보이는 글 · 문항 삭제 · 순서 · 더하기 · 비우기 · 시험지 삭제 */
export type TakingWhat = "answer" | "choices" | "score" | "text" | "delete" | "move" | "add" | "clear" | "paper";

/** 시간 제한이 없는 시험지에서 시작만 하고 둔 응시를 세는 한도(시간) */
export const OPEN_HOURS = 24;

/** 지금 이 시험지를 풀고 있는 응시 수: 시작했고 내지 않았고 막히지 않은 응시 가운데 아직 답을 쓸 수 있는 것.
 *  답을 받는 한도(diag_exam.ts overGrace — 저장을 막는 식과 같은 것)가 지난 응시는 세지 않는다. 응시 관리의 상태는 '응시 중'으로 남아도 창만 닫고 간 응시라 매번 묻게 된다.
 *  시간 제한이 없으면 서버는 늘 받아 주므로 시작한 지 OPEN_HOURS 까지만 센다.
 *  그만둠 · 이어하기 코드를 준 응시도 센다(다시 들어오면 같은 문항으로 이어 푼다) */
export async function takingNow(tx: Tx, paperId: number): Promise<number> {
  const rows = await tx`select s.started_at, s.time_limit_min from assess.diag_sessions s join assess.attempts a on a.id = s.attempt_id
    where s.paper_id = ${paperId} and s.status in ('open', 'active') and s.started_at is not null and a.status = 'in_progress' and a.deleted_at is null`;
  const now = new Date();
  return rows.filter((r) => r.time_limit_min ? !overGrace(r as never, now) : now.getTime() - r.started_at.getTime() <= OPEN_HOURS * 3600_000).length;
}

/** 저장하기 바로 전에 부른다(시험지 잠금 안). 물어야 하면 { taking, what }, 아니면 null */
export async function askTaking(tx: Tx, paperId: number, seen: unknown, what: TakingWhat[]): Promise<{ taking: number; what: TakingWhat[] } | null> {
  if (!what.length) return null;
  const n = await takingNow(tx, paperId);
  if (seen === undefined) {
    if (n) throw new Fail(`지금 풀고 있는 학생 ${n}명이 있어 저장하지 않았습니다. 화면을 새로 고친 뒤 다시 해 주세요.`, 409, "taking");
    return null;
  }
  return n > numIn(seen, "풀고 있는 수", 0) ? { taking: n, what } : null;
}

interface QPart { qtype: unknown; answer: unknown; model_answer: unknown; choices: unknown; score: unknown; title_html: unknown; passage_html: unknown; image_media_id: unknown; label_type: unknown }
/** 문항 고치기가 풀고 있는 학생에게 바꾸는 것. 영역 · 난이도 · 묶음처럼 답과 채점에 닿지 않는 칸만 고쳤으면 빈 목록(묻지 않음) */
export function questionWhat(was: QPart, now: QPart): TakingWhat[] {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []), a = list(was.choices), b = list(now.choices), out: TakingWhat[] = [];
  if (was.qtype !== now.qtype || was.answer !== now.answer || was.model_answer !== now.model_answer) out.push("answer");
  if (a.some((x, i) => x !== b[i])) out.push("choices"); // 있던 자리의 보기가 바뀌거나 빠짐(맨 뒤에 더한 것만이면 자리가 그대로)
  if (Number(was.score) !== Number(now.score)) out.push("score");
  if (!out.includes("choices") && b.length > a.length || was.title_html !== now.title_html || was.passage_html !== now.passage_html || was.image_media_id !== now.image_media_id || was.label_type !== now.label_type) out.push("text");
  return out;
}
