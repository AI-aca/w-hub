// 온라인 진단 설정 › AI 지시문(성적·온라인 진단 관리만): ai.prompts(작업공간 · 영역 'diag' · 키 4개 common·grade·overall·section, 가장 큰 버전을 씀).
//   입시 설정의 지시문 고치기(areas/admission/settings.ts admPromptGet·admPromptSave·admPromptRestore)와 같은 방식:
//   저장하면 새 버전 한 줄, 되돌리기 = 고른 옛 버전의 글로 새 버전을 한 줄 더(이력은 지우지 않음), 그새 다른 분이 고쳤으면(base 다름) 막는다.
//   원본(옛 온라인 진단)은 지시문이 화면 코드 안에 글로 박혀 있어 개발자만 고쳤다(gradeWithAI · generateOverallComment · generateSectionComments · getGradeTone).
//   W-HUB 는 코드에 지시문 글을 두지 않고(입시와 같은 규칙) 관리 권한이 여기서 넣는다. 감사 기록에는 글을 넣지 않는다(키·버전·글자 수만).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, strIn } from "../../lib/util.ts";
import { aiReady } from "../../lib/admission_ai.ts";
import { DIAG_PROMPT_AREA as AREA, DIAG_PROMPT_KEYS, DIAG_PROMPT_KO, type DiagPromptKey } from "../../lib/diag_ai.ts";
import { DIAG } from "../../lib/diag_data.ts";

const MAX_PROMPT = 100_000;
/** 답 모양(서버가 AI 답에서 읽는 이름). 지시문에 이 글자가 없으면 AI 답을 읽지 못하므로 저장을 막는다(입시 조언 지시문의 {{PAYLOAD}} 와 같은 뜻) */
export const DIAG_PROMPT_NEEDS: Partial<Record<DiagPromptKey, string>> = {
  grade: "score", overall: "comment", section: "comments", q_analyze: "difficulty", q_choices: "wrong", q_model: "answer", q_refine: "text",
};
const keyIn = (v: unknown): DiagPromptKey => {
  const k = String(v ?? "") as DiagPromptKey;
  if (!DIAG_PROMPT_KEYS.includes(k)) fail("지시문을 고르세요.");
  return k;
};

export default [
  defineAction({
    // 지시문마다 지금 버전·고친 날·고친 사람 이름·글자 수(글은 diagPromptGet 에서) + AI 키가 있는지(값은 보내지 않음)
    name: "diagPrompts", who: { area: DIAG, need: "admin" },
    run: async ({ tx, ws }) => {
      const rows = await tx`select distinct on (p.key) p.key, p.version, p.created_at, length(p.content)::int as chars, coalesce(u.name, '') as by_name
        from ai.prompts p left join core.users u on u.email = p.created_by
        where p.workspace_id = ${ws} and p.area = ${AREA} order by p.key, p.version desc`;
      return {
        ok: true, ai_ready: await aiReady(tx),
        prompts: DIAG_PROMPT_KEYS.map((k) => { const r = rows.find((x) => x.key === k); return { key: k, name: DIAG_PROMPT_KO[k], version: r?.version ?? 0, created_at: r?.created_at ?? null, chars: r?.chars ?? 0, by_name: r?.by_name ?? "" }; }),
      };
    },
  }),

  defineAction({
    // 지시문 하나: 지금 글(또는 고른 버전의 글) + 버전 이력(글 없이)
    name: "diagPromptGet", who: { area: DIAG, need: "admin" },
    run: async ({ tx, ws, body: b }) => {
      const key = keyIn(b.key);
      const hist = await tx`select p.version, p.created_at, p.note, length(p.content)::int as chars, coalesce(u.name, '') as by_name
        from ai.prompts p left join core.users u on u.email = p.created_by
        where p.workspace_id = ${ws} and p.area = ${AREA} and p.key = ${key} order by p.version desc limit 200`;
      const want = b.version == null || b.version === "" ? (hist[0]?.version ?? 0) : Number(b.version);
      if (want && !hist.some((h) => h.version === want)) fail("없는 버전입니다.", 404, "not_found");
      const [c] = want ? await tx`select content from ai.prompts where workspace_id = ${ws} and area = ${AREA} and key = ${key} and version = ${want}` : [];
      return { ok: true, key, name: DIAG_PROMPT_KO[key], version: want, current: hist[0]?.version ?? 0, content: c?.content ?? "", history: hist };
    },
  }),

  defineAction({
    // 저장: 새 버전 한 줄. base = 화면이 읽은 버전 — 그새 다른 분이 고쳤으면 막는다(덮어쓰지 않게)
    name: "diagPromptSave", who: { area: DIAG, need: "admin" },
    run: async ({ tx, ws, me, body: b }) => {
      const key = keyIn(b.key), content = String(b.content ?? ""), note = strIn(b.note, 200, "고친 까닭은"), base = Number(b.base ?? 0);
      if (!content.trim()) fail("지시문 내용을 넣으세요.");
      if (content.length > MAX_PROMPT) fail("지시문은 100,000자까지입니다.");
      const need = DIAG_PROMPT_NEEDS[key];
      if (need && !content.includes(need)) fail(`${DIAG_PROMPT_KO[key]} 지시문에는 답 모양의 이름 ${need} 가 꼭 있어야 합니다(서버가 AI 답에서 이 이름을 읽습니다).`);
      await tx`select pg_advisory_xact_lock(hashtext(${`diag-prompt|${ws}|${key}`}))`;
      const [m] = await tx`select coalesce(max(version), 0)::int as v from ai.prompts where workspace_id = ${ws} and area = ${AREA} and key = ${key}`;
      if (m.v !== base) fail("그사이 다른 분이 이 지시문을 고쳤습니다. 다시 열어 최신 글을 확인한 뒤 저장해 주세요.", 409, "conflict");
      const [same] = m.v ? await tx`select content = ${content} as same from ai.prompts where workspace_id = ${ws} and area = ${AREA} and key = ${key} and version = ${m.v}` : [];
      if (same?.same) fail("바뀐 내용이 없습니다.");
      const version = m.v + 1;
      await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${ws}, ${AREA}, ${key}, ${version}, ${content}, ${note}, ${me.email})`;
      await log(tx, me.email, "진단 AI 지시문 저장", { key, version, chars: content.length }, ws, DIAG);
      return { ok: true, key, version };
    },
  }),

  defineAction({
    // 되돌리기: 고른 옛 버전(없으면 바로 앞 버전)의 글로 새 버전을 한 줄 더. 이력은 그대로
    name: "diagPromptRestore", who: { area: DIAG, need: "admin" },
    run: async ({ tx, ws, me, body: b }) => {
      const key = keyIn(b.key), base = Number(b.base ?? 0);
      await tx`select pg_advisory_xact_lock(hashtext(${`diag-prompt|${ws}|${key}`}))`;
      const [m] = await tx`select coalesce(max(version), 0)::int as v from ai.prompts where workspace_id = ${ws} and area = ${AREA} and key = ${key}`;
      if (m.v !== base) fail("그사이 다른 분이 이 지시문을 고쳤습니다. 다시 열어 최신 글을 확인한 뒤 되돌려 주세요.", 409, "conflict");
      const from = b.version == null || b.version === "" ? m.v - 1 : Number(b.version);
      if (!Number.isSafeInteger(from) || from < 1 || from >= m.v) fail(m.v <= 1 ? "되돌릴 이전 버전이 없습니다." : "되돌릴 버전을 고르세요.");
      const [o] = await tx`select content from ai.prompts where workspace_id = ${ws} and area = ${AREA} and key = ${key} and version = ${from}`;
      if (!o) fail("없는 버전입니다.", 404, "not_found");
      const version = m.v + 1;
      await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${ws}, ${AREA}, ${key}, ${version}, ${o.content}, ${`${from}번째 버전으로 되돌림`}, ${me.email})`;
      await log(tx, me.email, "진단 AI 지시문 되돌리기", { key, from, version }, ws, DIAG);
      return { ok: true, key, version, from };
    },
  }),
];
