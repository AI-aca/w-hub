// 관리 › 센터·학교·선생님 › 학교 [삭제](옛 내신 saveSchools 의 deleteIds). 한 번도 쓰이지 않은 학교만 — 쓰는 자료가 하나라도 있으면 어디에 몇 건인지 알리고 '사용 중' 끄기를 권한다.
import { schoolStamp, posInt, stampOpt } from "../../lib/admin_check.ts";
import { log } from "../../lib/audit.ts";
import { josa } from "../../lib/josa.ts";
import { defineAction } from "../../lib/registry.ts";
import { schoolUse, useText } from "../../lib/school_use.ts";
import { fail } from "../../lib/util.ts";
import { needWs } from "../../lib/need_ws.ts";

export default [
  /** id · stamp(창을 연 때의 지문). 이미 없는 학교면 gone(답만 잃고 다시 누름 · 다른 창에서 지움) */
  defineAction({
    name: "schoolDelete", who: "owner",
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws), id = posInt(b.id, "학교 번호"), stamp = stampOpt(b.stamp);
      // 학교 줄을 잠근 뒤 센다: 내신 줄 넣기(학교 줄 for share)와 겹치면 차례로 처리돼 그사이 들어온 줄을 놓치지 않는다(schoolSave 와 같음)
      const [s] = await tx`select id::int as id, center_id::int as center_id, name, level, sort, active from org.schools where id = ${id} and workspace_id = ${ws} for update`;
      if (!s) return { ok: true, gone: true };
      if (stamp !== undefined && (await schoolStamp(s as never)) !== stamp) fail("다른 창(또는 다른 분)이 이 학교를 먼저 바꿨습니다. 삭제하지 않았습니다. 다시 불러온 뒤 확인해 주세요.", 409, "conflict");
      const use = await schoolUse(tx, ws, s as never);
      if (use.length) fail(`${josa(`'${s.name}'`, "을")} 쓰는 자료가 있어 삭제할 수 없습니다: ${useText(use)}. 더 쓰지 않는 학교면 '사용 중'을 끄고 저장하세요.`, 409, "in_use");
      await tx`delete from org.schools where id = ${id} and workspace_id = ${ws}`;
      await log(tx, me.email, "학교 삭제", { name: s.name, level: s.level, center_id: s.center_id, sort: s.sort, active: s.active }, ws);
      return { ok: true };
    },
  }),
];
