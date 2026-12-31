// 온라인 진단 설정 › 고유명사 바꾸기·세부영역 목록(영역 bank). 원본은 PN_MAP(주관형 채점의 영↔한 음역 7묶음)이 코드에 박혀 있었다(대조표 C-09).
// 권한: 보기 = 문제은행 보기 · 저장 = 문제은행 관리. 줄이 없으면 원본 기본값(lib/diag_calc.ts DEFAULT_PROPER_NOUNS). 화면 탭은 8-B 에서 더한다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { BANK, textIn } from "../../lib/bank_data.ts";
import { diagBlock, Q_KEYS } from "../../lib/diag_ai.ts";
import { DEFAULT_PROPER_NOUNS, SECTIONS } from "../../lib/diag_calc.ts";

async function configOf(tx: Tx, ws: string, lock = false) {
  const [r] = lock
    ? await tx`select proper_nouns, sub_types, ver from bank.settings where workspace_id = ${ws} for update`
    : await tx`select proper_nouns, sub_types, ver from bank.settings where workspace_id = ${ws}`;
  return r ? { proper_nouns: r.proper_nouns as string[][], sub_types: r.sub_types as Record<string, string[]>, ver: r.ver as number }
    : { proper_nouns: DEFAULT_PROPER_NOUNS, sub_types: {} as Record<string, string[]>, ver: 0 };
}
/** 고유명사 묶음: 묶음 50개까지 · 묶음마다 2~6개 표기 · 표기 1~30자 */
function nounsIn(v: unknown): string[][] {
  if (!Array.isArray(v) || v.length > 50) fail("같은 이름으로 볼 낱말 목록이 올바르지 않습니다(50묶음까지).");
  return (v as unknown[]).map((g, i) => {
    if (!Array.isArray(g)) fail(`같은 이름으로 볼 낱말 ${i + 1}번째 묶음이 올바르지 않습니다.`);
    const ws = (g as unknown[]).map((w) => textIn(w, 30, "같은 이름으로 볼 낱말", true)).filter(Boolean);
    if (ws.length < 2 || ws.length > 6) fail(`같은 이름으로 볼 낱말 ${i + 1}번째 묶음에는 표기를 2개부터 6개까지 넣으세요(예: 영어 이름과 한글 이름).`);
    return ws;
  });
}
/** 세부영역 목록: 영역 5개 열쇠만, 영역마다 100개까지 */
function subTypesIn(v: unknown): Record<string, string[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("세부영역 목록이 올바르지 않습니다.");
  const out: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) {
    if (!(SECTIONS as readonly string[]).includes(k)) fail("세부영역 목록의 영역 이름이 올바르지 않습니다.");
    if (!Array.isArray(list) || list.length > 100) fail("세부영역은 영역마다 100개까지입니다.");
    out[k] = [...new Set((list as unknown[]).map((x) => textIn(x, 60, "세부영역", true)).filter(Boolean))];
  }
  return out;
}

export default [
  /** → config · ai(문항 창 AI 도움을 못 쓰는 까닭 — keys = 지시문이 없는 종류, 없으면 null) */
  defineAction({
    name: "bankConfigGet", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws }) => ({ ok: true, config: await configOf(tx, ws), ai: await diagBlock(tx, ws, Q_KEYS) }),
  }),

  /** 저장: { ver, proper_nouns?, sub_types? }(보낸 것만 바꿈) → { config } · 그사이 바뀜 { conflict: true, config } */
  defineAction({
    name: "bankConfigSave", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      await tx`select pg_advisory_xact_lock(hashtext(${"bank:config:" + ws}))`;
      const c = await configOf(tx, ws, true);
      if (Number(body.ver) !== c.ver) return { ok: true, conflict: true, config: c };
      const next = { proper_nouns: "proper_nouns" in body ? nounsIn(body.proper_nouns) : c.proper_nouns, sub_types: "sub_types" in body ? subTypesIn(body.sub_types) : c.sub_types };
      const changed = (["proper_nouns", "sub_types"] as const).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(c[k]));
      if (!changed.length) return { ok: true, same: true, config: c };
      if (c.ver === 0) {
        await tx`insert into bank.settings (workspace_id, proper_nouns, sub_types, updated_by) values (${ws}, ${tx.json(next.proper_nouns)}, ${tx.json(next.sub_types)}, ${me.email})`;
      } else {
        await tx`update bank.settings set proper_nouns = ${tx.json(next.proper_nouns)}, sub_types = ${tx.json(next.sub_types)}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where workspace_id = ${ws}`;
      }
      await log(tx, me.email, "문제은행 설정", { fields: changed }, ws, BANK);
      return { ok: true, config: await configOf(tx, ws) };
    },
  }),
];
