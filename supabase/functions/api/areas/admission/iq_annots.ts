// 입시 › 예상질문 › 학생 답 첨삭(색·메모) — 조각 6-14. 원본(옛 과학고 저장소 8816c74 · 옛 외고 저장소 bb17e28 의 같은 파일 iv_annot.js, 문서 65, 결정 D-27).
//   표 admission.interview_annotations(0022). 위치 = 문장 + 몇 번째(0부터, 자소서 첨삭·원본과 같음). 학생 답 글은 바꾸지 않는다.
//   - 권한(원본 교사·관리자 쓰기와 같게): 달기·고치기·지우기 = 입력 이상(자소서 첨삭 admAnnotSave 와 같은 권한), 보기 = 열람 이상(admIqGet 이 함께 보냄).
//     맡은 센터·작업공간 확인은 ctxOf 한 곳(다른 센터 학생은 404). 학생 링크는 읽기만(studentpage.ts stuIqGet 이 iqAnnotsFor 로 받음 — 쓰는 학생 동작은 없음).
//   - 끝낸·보관 학생은 읽기만(mustBeOpen, 6-10 I-10 과 같음 — 원본은 막지 않음, 일부러 다름).
//   - 일부러 다른 곳: 원본은 고른 문장이 답 글에 있는지 서버가 보지 않는다. 여기서는 달 때 저장된 학생 답에서 그 문장(몇 번째)을 찾지 못하면 409
//     (선생님이 화면을 연 뒤 학생이 답을 고친 경우 — 새로 불러온 뒤 다시 고르게). 고치기·지우기는 ver 가 다르면 409(다른 선생님이 먼저 고침), 없으면 404.
//   - 예상질문 초기화·다시 만들기는 첨삭을 지우지 않는다(원본과 같음). 감사 기록에는 글(문장·메모·질문 제목)을 넣지 않는다(번호·종류만).
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, strIn } from "../../lib/util.ts";
import { AREA } from "../../lib/admission_scope.ts";
import { mustBeOpen } from "../../lib/admission_essaysave.ts";
import { basisOf, type IqKind, type IqQuestion, kindOf, questionTitle } from "../../lib/admission_interview.ts";
import { ctxOf } from "./essay.ts";
import { mustManage } from "../../lib/admission_work.ts";

const COLORS = ["red", "green", "blue"] as const;
/** full 안에서 q 의 n번째(0부터) 시작 위치, 없으면 -1 — 화면 annot_layout.ts nthIndex(원본 iv_annot.js nthIndex)와 같은 계산 */
export function nthIndex(full: string, q: string, n: number): number {
  let i = -1;
  for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; }
  return i;
}

/** 선생님 화면(admIqGet): 이 등록 줄의 첨삭 전부(지금 질문에 없는 제목 것도 — 화면이 묶음·질문마다 거름). basis = 그 첨삭이 달린 묶음의 기준(항목 116 (나)) */
export async function iqAnnots(tx: Tx, trackId: number) {
  return await tx`select id::int as id, kind, basis, question_title, quote, occurrence, color, memo, ver, created_at, updated_at
    from admission.interview_annotations where track_id = ${trackId} order by created_at, id`;
}
/** 학생 링크(stuIqGet): 지금 질문(종류|기준|제목)에 달린 첨삭만, 보는 데 필요한 칸만(쓴 선생님·버전은 보내지 않음) */
export async function iqAnnotsFor(tx: Tx, trackId: number, ok: Set<string>) {
  const rows = await tx`select id::int as id, kind, basis, question_title, quote, occurrence, color, memo, created_at
    from admission.interview_annotations where track_id = ${trackId} order by created_at, id`;
  return rows.filter((a) => ok.has(`${a.kind}|${a.basis}|${a.question_title}`));
}

const idIn = (v: unknown): number => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : fail("첨삭을 고르세요.");
};
const verIn = (v: unknown): number => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 1 ? n : fail("다시 불러온 뒤 해 주세요(버전 없음).");
};
/** 고치기·지우기가 0줄이면: 줄이 있으면 다른 선생님이 먼저 고친 것(409), 없으면 이미 지운 것(404) */
async function whyMissed(tx: Tx, id: number, trackId: number, what: string): Promise<never> {
  const [x] = await tx`select 1 from admission.interview_annotations where id = ${id} and track_id = ${trackId}`;
  if (x) fail(`다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 ${what}.`, 409, "conflict");
  return fail("이미 삭제된 첨삭입니다. 다시 불러온 뒤 확인하세요.", 404, "not_found");
}

export default [
  defineAction({
    // 달기(id 없음: 종류·질문 제목·문장·몇 번째·색·메모) · 고치기(id·ver: 색·메모만 — 문장 자리는 못 바꿈, 원본과 같음)
    name: "admIqAnnotSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      mustBeOpen(c, "선생님", "iq");
      const color = COLORS.includes(b.color as never) ? String(b.color) : fail("색을 고르세요.");
      if (b.memo != null && typeof b.memo !== "string") fail("메모의 모양이 맞지 않습니다.");
      const memo = strIn(b.memo, 2000, "메모는");
      if (b.id != null) {
        const id = idIn(b.id), ver = verIn(b.ver);
        const [r] = await tx`update admission.interview_annotations set color = ${color}, memo = ${memo}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
          where id = ${id} and track_id = ${c.track_id} and ver = ${ver} returning id::int as id, kind, ver`;
        if (!r) return await whyMissed(tx, id, c.track_id, "고치세요");
        await log(tx, me.email, "예상질문 첨삭 고치기", { track_id: c.track_id, kind: r.kind, id }, ws, AREA);
        return { ok: true, id, ver: r.ver };
      }
      const kind: IqKind = kindOf(b.kind), basis = await basisOf(tx, c, kind, b.basis, true);
      const title = typeof b.question_title === "string" ? b.question_title : "";
      if (!title || title.length > 1000) fail("질문을 고르세요.");
      const quote = typeof b.quote === "string" ? b.quote : "", occ = Number(b.occurrence ?? 0);
      if (!quote.trim() || quote.length > 2000) fail("첨삭할 문장을 다시 골라 주세요(2,000자까지).");
      if (!Number.isSafeInteger(occ) || occ < 0) fail("첨삭할 문장을 다시 골라 주세요.");
      const [set] = await tx`select questions_json as q from admission.interviews where track_id = ${c.track_id} and kind = ${kind} and basis = ${basis}`;
      const titles = (Array.isArray(set?.q) ? set.q as IqQuestion[] : []).map(questionTitle);
      if (!titles.includes(title)) fail("질문이 바뀌었습니다. 다시 불러온 뒤 고르세요.", 409, "conflict");
      const [a] = await tx`select answer from admission.interview_answers where track_id = ${c.track_id} and kind = ${kind} and basis = ${basis} and question_title = ${title}`;
      if (nthIndex(String(a?.answer ?? ""), quote, occ) < 0) fail("그사이 학생 답이 바뀌어 고른 문장을 찾지 못했습니다. 다시 불러온 뒤 골라 주세요.", 409, "conflict");
      const rs = await resendOf(tx, ws, "admIqAnnotSave", b.client_key, me.email, b.was_keys); // 다시 보내기(항목 128). 답을 못 받고 색 · 메모를 고쳐 보냈으면 앞서 단 것을 고친다
      // 앞서 단 것이 그사이 지워졌으면 404 로 막지 않고 새로 단다 — keep 이 열쇠를 새 번호로 덮는다(#168 확인 검수 N5)
      const [sent] = rs.had ? await tx`select id::int as id, ver from admission.interview_annotations where id = ${Number(rs.had)} and track_id = ${c.track_id} for update` : [];
      if (sent && !rs.fix) return { ok: true, id: sent.id, ver: sent.ver, again: true };
      if (sent) sameAsSent(sent.ver, rs);
      const [r] = sent
        ? await tx`update admission.interview_annotations set kind = ${kind}, basis = ${basis}, question_title = ${title}, quote = ${quote}, occurrence = ${occ}, color = ${color}, memo = ${memo},
            ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${sent.id} returning id::int as id, ver`
        : await tx`insert into admission.interview_annotations (workspace_id, track_id, kind, basis, question_title, quote, occurrence, color, memo, created_by, updated_by)
            values (${c.workspace_id}, ${c.track_id}, ${kind}, ${basis}, ${title}, ${quote}, ${occ}, ${color}, ${memo}, ${me.email}, ${me.email}) returning id::int as id, ver`;
      await rs.keep(r.id as number, r.ver as number);
      await log(tx, me.email, sent ? "예상질문 첨삭 고치기" : "예상질문 첨삭 달기", { track_id: c.track_id, kind, id: r.id, ...(basis ? { basis } : {}) }, ws, AREA);
      return { ok: true, id: r.id, ver: r.ver };
    },
  }),

  defineAction({
    // 지우기(원본 [삭제] — 확인 뒤). 학생 답은 바뀌지 않는다
    name: "admIqAnnotDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      mustBeOpen(c, "선생님", "iq");
      const id = idIn(b.id), ver = verIn(b.ver);
      const [r] = await tx`delete from admission.interview_annotations where id = ${id} and track_id = ${c.track_id} and ver = ${ver} returning kind`;
      if (!r) return await whyMissed(tx, id, c.track_id, "삭제하세요");
      await log(tx, me.email, "예상질문 첨삭 삭제", { track_id: c.track_id, kind: r.kind, id }, ws, AREA);
      return { ok: true };
    },
  }),
];
