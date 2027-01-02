// 성적 › 모의고사 › 다른 분 입력 반영(서버 바탕 4 — 속도 1, 열람): 5초 확인(mockRev)에서 변경 번호가 바뀌면 시험 한 장 전체(mockGet) 대신 바뀐 응시 줄·설정만 받는다
// (내신 naesinChanged 와 같은 방식 — 기준 시각 at 을 30초 겹쳐 본다: 그 사이에 시작해 늦게 끝난 저장도 빠지지 않게).
// 무엇이 바뀌었나는 바뀐 내역(assess.attempt_log)으로 안다: 점수·학년·응시자 넣기/삭제는 모두 기록을 남긴다. 문항 줄이 생기거나 없어지거나 옮겨진 경우·
// 통째 저장·엑셀 가져오기·옛 기록(지운 응시 줄을 알 수 없음)은 점수 칸 자리가 바뀌므로 시험 한 장 전체를 준다(full: true).
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail, numOpt, str } from "../../lib/util.ts";
import { examOf, examTags, loadSheet, sheetOut, stuSum } from "../../lib/mock_data.ts";
import { cutRows, examPart, itemRows } from "../../lib/mock_setup.ts";
import { ownPart } from "../../lib/mock_own.ts";
import { itemOut } from "../../lib/mock_setcell.ts";

const AREA = "scores_mock";
/** 점수 칸 자리가 바뀌는 기록 → 시험 한 장 전체 */
const WHOLE = ["item_add", "item_delete", "item_move", "config_save", "exam_import"];

export default [
  defineAction({
    // body id · since(앞 응답의 at, 빼면 처음 받기 = 시험 한 장 전체) · ver(화면이 가진 시험 ver, 다르면 설정도 줌) · people(앞 응답의 people, 다르면 명부에서 이름 · 학교를 고친 학생의 줄도 줌. 안 보내는 옛 화면은 전과 같음).
    // 돌려줌: 처음·전체 = mockGet 과 같은 시험 한 장 + { full: true, at } · 바뀐 줄만 = { full: false, at, ver, revs, takers(바뀐 응시 줄, mockGet 의 takers 모양), removed(없어진 응시 줄 번호), same(바뀐 줄이 있을 때: 응시자 모두의 같은 이름 구별 글, 학생 번호 → 글),
    //   exam·items·cutoffs(ver 가 다를 때만, 아니면 null) }. 화면은 받은 at 을 다음 since 로 쓴다.
    name: "mockChanged", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const seeKeep = ROLE_RANK[access!.role] >= ROLE_RANK.editor;
      const e = await examOf(tx, ws, b.id);
      const [{ at }] = await tx`select now() as at`;
      const since = b.since == null || b.since === "" ? null : str(b.since, 40);
      if (since !== null && Number.isNaN(Date.parse(since))) fail("since 가 올바르지 않습니다.");
      const people = await stuSum(tx, e.id); // 아래 줄들보다 먼저 읽는다(나중에 읽으면 그사이 고친 이름이 빠진 채 새 번호만 간다)
      const whole = async () => ({ ...(await sheetOut(tx, e, seeKeep)), ...(await ownPart(tx, ws, e.id, me, access!)), full: true, at, people });
      if (since === null) return await whole();
      const ver = numOpt(b.ver, "시험 ver", 0);
      const exam = await examPart(tx, e); // 변경 번호는 바뀐 줄보다 먼저 읽는다: 나중에 읽으면 그사이 끝난 저장의 번호만 가고 값은 빠져, 화면이 다시 받지 않는다
      const logs = await tx`select attempt_id::int as attempt_id, field, before from assess.attempt_log
                            where assessment_id = ${e.id} and at > ${since}::timestamptz - interval '30 seconds'`;
      const removedIds = logs.filter((l) => l.field === "taker_remove").map((l) => Number((l.before as Record<string, unknown> | null)?.id)).filter(Number.isInteger);
      const orphan = logs.some((l) => l.attempt_id == null && l.field === "taker_delete") && !removedIds.length;
      if (orphan || logs.some((l) => WHOLE.includes(l.field))) return await whole();
      const renamed = b.people == null || Number(b.people) === people ? [] : await tx`select a.id::int as id from assess.attempts a join people.students s on s.id = a.student_id
                            where a.assessment_id = ${e.id} and s.updated_at > ${since}::timestamptz - interval '30 seconds'`;
      const ids = [...new Set([...renamed.map((r) => r.id as number), ...logs.map((l) => l.attempt_id as number | null).filter((x): x is number => x != null), ...removedIds])];
      const sh = ids.length ? await loadSheet(tx, e.id, ids) : null;
      const tags = ids.length ? await examTags(tx, e.id) : null; // 응시자가 늘거나 줄면 바뀌지 않은 줄의 구별 글도 달라진다 → 시험 전체의 것을 준다
      const takers = sh ? sh.takers.map((t) => ({
        ...t, name: t.keep && !seeKeep ? "" : t.name, taker_name: seeKeep ? t.taker_name : "", tag: tags?.[t.student_id ?? ""] ?? "", m: sh.scores.get(t.id)!.math, s: sh.scores.get(t.id)!.sci,
      })) : [];
      const setup = ver === e.ver ? null : { exam, items: { math: (await itemRows(tx, e.id, "math")).map(itemOut), sci: (await itemRows(tx, e.id, "sci")).map(itemOut) }, cutoffs: await cutRows(tx, e.id) };
      return {
        ...(await ownPart(tx, ws, e.id, me, access!)), // 과목 선생님이 맡은 과목(lib/mock_own.ts)
        ok: true, full: false, at, people, ver: e.ver, revs: exam.revs, takers, same: tags, removed: ids.filter((id) => !takers.some((t) => t.id === id)),
        exam: setup?.exam ?? null, items: setup?.items ?? null, cutoffs: setup?.cutoffs ?? null,
      };
    },
  }),
];
