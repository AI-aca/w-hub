// 온라인 진단·문제은행 잠금 차례 — 한 곳(검수 Rv282 1 · Rv285 1·2 에서 같은 모양의 교착이 되풀이되어 차례를 하나로 정함).
//   모든 쓰기 동작과 학생 응시 동작은 아래 번호 차례로만 잠근다. 앞 번호를 건너뛸 수는 있어도, 뒤 번호를 잡은 채 앞 번호를 기다리지 않는다.
//   같은 번호 안에서 여러 줄은 번호(id) 차례로 잡는다.
//     1 응시 지우기(lockDeletes, 작업공간)       advisory
//     2 시험지 이름(lockNames, 작업공간)          advisory
//     3 시험지(lockPaper, 시험지)                 advisory
//     4 같은 곳 오입력(diag:place — 학생 입장만)  advisory
//     5 시험지 줄(bank.papers)                    FOR NO KEY UPDATE — 문항·묶음·상자·응시 묶음을 넣을 때 외래 키가 거는 FOR KEY SHARE 와 부딪히지 않는다
//     6 입장 코드 줄(assess.diag_sessions)        FOR UPDATE
//     7 문항 줄 맞추기(diag:items, 진단 시험)     advisory — 학생은 입장 코드 줄을 잡은 뒤에 잡는다(응시 시작)
//     8 문항 줄(bank.questions, 문항 번호 차례)   지울 때 FOR UPDATE · 응시 시작의 문항 줄 맞추기는 FOR KEY SHARE(외래 키 잠금을 미리, 같은 차례로)
//     9 응시 줄(assess.attempts)                  FOR UPDATE
//    10 문항 점수·코멘트 줄(item_scores · attempt_comments)
//    11 되살리기 상자 줄(bank.trash)              FOR UPDATE
//   학생 쪽: 시작 4 → 6 → 7 → 8 → 9(새 줄) · 답 저장·제출·듣기 6 → 9 → 10. 선생님 쪽이 9·10 을 잡은 채 6 을 기다리면 학생 제출과 교착이 나므로
//     응시 줄을 고치는 선생님 동작(학생 기록 비우기 · 응시 지우기·되살리기)은 그 입장 코드 줄을 먼저(6) 잡는다.
//   AI 채점 저장(제출 뒤)은 9 → 10(점수 칸을 쓰기 전에 응시 줄) — 선생님 채점 저장과 같은 차례.
//   그래도 교착(40P01)·직렬화 실패(40001)가 나면 학생 응시 동작은 거래 전체를 다시 한다(lib/registry.ts retry · lib/diag_exam.ts). 화면도 못 쓴 답을 지니고 다시 보낸다.
import type { Tx } from "./db.ts";

const adv = (tx: Tx, k: string) => tx`select pg_advisory_xact_lock(hashtext(${k}))`;

/** 1 이 작업공간의 응시 지우기·되살리기를 차례대로(같은 거래 끝까지) */
export const lockDeletes = (tx: Tx, ws: string) => adv(tx, "diag:attempt-delete:" + ws);
/** 2 시험지 이름(같은 이름 막기 · 만들기·고치기·복사·되살리기) */
export const lockNames = (tx: Tx, ws: string) => adv(tx, "bank:papers:" + ws);
/** 3 시험지 하나의 문항·묶음을 고치는 동안 잠금(번호 다시 매기기·묶음 연결이 엇갈리지 않게, 트랜잭션 끝까지) */
export const lockPaper = (tx: Tx, paperId: number) => adv(tx, "bank:paper:" + paperId);
/** 4 같은 곳(접속 주소)의 잇단 오입력을 차례대로 센다 */
export const lockPlace = (tx: Tx, place: string) => adv(tx, "diag:place:" + place);
/** 8 시험지의 문항 줄을 지우기 전에 문항 번호 차례로 잠근다(응시 시작의 FOR KEY SHARE 와 같은 차례 — 엇갈려 잡으면 교착) */
export async function lockQuestionRows(tx: Tx, paperId: number): Promise<void> {
  await tx`select id from bank.questions where paper_id = ${paperId} order by no, id for update`;
}
/** 6 입장 코드 줄을 번호 차례로 잠근다: 시험지의 것 전부(paperId) · 고른 코드(ids) · 고른 응시의 코드(attemptIds) 가운데 준 것 모두(ws 를 주면 그 작업공간 것만) */
export async function lockSessions(tx: Tx, o: { paperId?: number; ids?: number[]; attemptIds?: number[]; ws?: string }): Promise<void> {
  const ids = o.ids ?? [], aids = o.attemptIds ?? [];
  if (o.paperId == null && !ids.length && !aids.length) return;
  await tx`select id from assess.diag_sessions
    where ((${o.paperId ?? null}::bigint is not null and paper_id = ${o.paperId ?? null}) or id = any(${ids}::bigint[]) or attempt_id = any(${aids}::bigint[]))
      and (${o.ws ?? null}::text is null or workspace_id = ${o.ws ?? null})
    order by id for update`;
}
/** 7 진단 시험의 문항 줄 맞추기 */
export const lockItems = (tx: Tx, assessmentId: number) => adv(tx, "diag:items:" + assessmentId);
/** 9 응시 줄을 번호 차례로 잠근다 */
export async function lockAttempts(tx: Tx, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await tx`select id from assess.attempts where id = any(${ids}::bigint[]) order by id for update`;
}
