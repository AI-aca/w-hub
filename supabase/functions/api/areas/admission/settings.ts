// 입시 › 생기부 진단 설정(관리만). 6-5.
// 원본: 생기부분석(7f88baf) viewSettings + 서버 getSettings·setScoring·listPrompts·setPrompt·restorePrompt.
//   ① 목표 점수와 구간 기준 — core.settings 'admission_scoring'(진단이 읽는 곳, lib/admission_scope.ts scoringOf). 처음 값 310·290·270·250, 목표 310.
//      이미 만든 진단은 바뀌지 않고 새 진단·다시 진단부터 적용(진단마다 그때 점수가 남음 — 원본과 같음).
//   ② AI 지시문 — ai.prompts(키마다 버전 이력, 가장 큰 버전을 씀). 저장하면 새 버전 한 줄. 되돌리기 = 고른 옛 버전의 글로 새 버전을 한 줄 더
//      (이력은 지우지 않음). 원본은 직전 버전 하나만 보관(prompt_backup_<키>) → W-HUB 는 모든 버전이 남는다(52번 4-6).
//   원본 설정의 나머지: 센터 목록 = 관리 › 센터·학교·강사, 숨긴 학생·복구·완전 삭제 = 학생 화면(보관), 비밀번호 = 없음(구글 로그인) — 여기 두지 않는다.
// 지시문 글은 관리만 읽고 고친다(키·모델은 원장님이 서버 설정에 직접 넣는 core.settings, 화면에 보내지 않음). 감사 기록에는 지시문 글을 넣지 않는다(키·버전·글자 수만).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str, strIn } from "../../lib/util.ts";
import { admWideOnly, admWs, AREA, baseAtOpt, isForeign, onlyWeizAdm, sameAt, scoringOf } from "../../lib/admission_scope.ts";
import { aiReady, FOREIGN_ONLY_KEYS, PROMPT_AREA, PROMPT_KEYS, type PromptKey, SCI_ONLY_KEYS } from "../../lib/admission_ai.ts";

/** 지시문 이름(원본 viewSettings 의 PN 그대로). fo_report = 작업공간 B AI 자동 채점의 총평(7-D) */
export const PROMPT_NAME: Record<PromptKey, string> = {
  pdf: "PDF 읽기", common: "공통 지침", area1: "영역1 학업역량(1~12)", area2: "영역2 진로적합성(13~18)", area3: "영역3 인성(19~30)", gate: "내신 관문 뽑기", advice: "처방(조언) 만들기", ex_keep: "합격생 문장 거르기",
  essay_help: "자소서 AI 의견 받기", essay_check: "자소서 빠진 것 점검", iq_ps: "예상질문 만들기(자소서 기반)", iq_record: "예상질문 만들기(생기부 기반)",
  fo_report: "총평(외고·국제고)", guard: "성적 위조·환각 금지 규칙", sci_report: "영역별 감점 원인 총평",
};
const MAX_PROMPT = 100_000;
/** 작업공간마다 고를 수 있는 지시문(작업공간 B 전용 키는 B 에만) */
const keysOf = (ws: string): PromptKey[] => PROMPT_KEYS.filter((k) => !(isForeign(ws) ? SCI_ONLY_KEYS : FOREIGN_ONLY_KEYS).includes(k));
const keyIn = (v: unknown, ws: string): PromptKey => {
  const k = String(v ?? "") as PromptKey;
  if (!keysOf(ws).includes(k)) fail("지시문을 고르세요.");
  return k;
};
/** 구간(화면 모양): 마지막 줄은 '나머지 전부'(min = null) */
type Cut = { min: number | null; label: string };
const toScreen = (s: { target: number; cutoffs: { min: number; label: string }[] }) => ({
  target: s.target, cutoffs: s.cutoffs.map((c) => ({ min: Number.isFinite(c.min) ? c.min : null, label: c.label })),
});

/** 저장할 구간 확인(원본 setScoring 과 같은 모양 + lib normalizeScoring 이 받는 범위): 목표 0~400, 2~10줄, 문구 1~40자, 마지막 = 나머지.
 *  점수 차례는 원본처럼 저장할 때 높은 것부터 세운다(화면이 바뀐 차례를 바로 보인다). 같은 점수 둘은 어느 문구를 쓸지 알 수 없어 막는다 */
export function checkScoring(raw: unknown): { target: number; cutoffs: { min: number; label: string }[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const target = Number(r.target);
  // 정수만(총괄 결정 12-23: 소수 · 빈 값 · 음수 · 400점 넘는 값은 막는다)
  if (r.target === "" || r.target == null || !Number.isInteger(target) || target < 0 || target > 400) fail("목표 점수는 0~400 사이 정수로 넣으세요.");
  const list = Array.isArray(r.cutoffs) ? r.cutoffs as Cut[] : [];
  if (list.length < 2 || list.length > 10) fail("구간은 2~10줄이어야 합니다.");
  const out: { min: number; label: string }[] = [];
  list.forEach((c0, i) => {
    const c = (c0 && typeof c0 === "object" ? c0 : {}) as Record<string, unknown>;
    const label = str(c.label, 100), last = i === list.length - 1;
    if (!label) fail(`${i + 1}번째 구간의 문구를 넣으세요.`);
    if (label.length > 40) fail(`${i + 1}번째 구간의 문구는 40자까지입니다.`);
    if (last) { out.push({ min: -1000, label }); return; }
    const min = Number(c.min);
    if (c.min === "" || c.min == null || !Number.isFinite(min) || min < -999 || min > 400) fail(`${i + 1}번째 구간의 점수를 -999~400 사이 숫자로 넣으세요.`);
    if (out.some((x) => x.min === min)) fail(`${min}점 구간이 두 줄입니다. 점수를 서로 다르게 넣으세요.`);
    out.push({ min, label });
  });
  return { target, cutoffs: out.sort((a, b) => b.min - a.min) }; // 나머지 줄(-1000)은 늘 맨 아래
}

export default [
  defineAction({
    // 설정 화면 한 번에: 목표·구간(지금 쓰는 값) + 지시문마다 지금 버전·고친 날·고친 사람 이름·글자 수(글은 admPromptGet 에서)
    name: "admSettings", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => {
      admWs(ws);
      // 작업공간 B(외고·국제고)는 AI 지시문만(400점 목표·구간은 작업공간 A 진단 전용 — 7단계). 지시문은 작업공간마다 따로(ai.prompts.workspace_id)
      const fo = isForeign(ws);
      const [raw] = fo ? [] : await tx`select value, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at from core.settings where key = 'admission_scoring'`;
      const rows = await tx`select distinct on (p.key) p.key, p.version, p.created_at, length(p.content)::int as chars, coalesce(u.name, '') as by_name
        from ai.prompts p left join core.users u on u.email = p.created_by
        where p.workspace_id = ${ws} and p.area = ${PROMPT_AREA} order by p.key, p.version desc`;
      return {
        ok: true, ai: await aiReady(tx), ...(fo ? { scoring: null } : { scoring: toScreen(await scoringOf(tx)), scoring_saved: !!raw, scoring_at: raw?.updated_at ?? null, updated_at: raw?.updated_at ?? null }),
        prompts: keysOf(ws).map((k) => { const r = rows.find((x) => x.key === k); return { key: k, name: PROMPT_NAME[k], version: r?.version ?? 0, created_at: r?.created_at ?? null, chars: r?.chars ?? 0, by_name: r?.by_name ?? "" }; }),
      };
    },
  }),

  defineAction({
    // 목표 점수와 구간 저장(원본 setScoring). 이후 진단부터 적용
    name: "admScoringSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyWeizAdm(ws); // 400점 구간 = 작업공간 A만
      admWideOnly(access!, "400점 진단 기준");
      const baseAt = baseAtOpt(b.base_at);
      const v = checkScoring(b);
      await tx`select pg_advisory_xact_lock(hashtext('adm-setting|admission_scoring'))`;
      const [cur] = await tx`select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at from core.settings where key = 'admission_scoring'`;
      sameAt(cur?.updated_at ?? null, baseAt);
      const [saved] = await tx`insert into core.settings (key, value, updated_at) values ('admission_scoring', ${tx.json(v as never)}, now())
               on conflict (key) do update set value = excluded.value, updated_at = greatest(now(), core.settings.updated_at + interval '1 microsecond')
               returning to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at`;
      await log(tx, me.email, "생기부 점수 기준 저장", { target: v.target, cutoffs: v.cutoffs.length }, ws, AREA);
      return { ok: true, scoring: toScreen(await scoringOf(tx)), updated_at: saved.updated_at };
    },
  }),

  defineAction({
    // 지시문 하나: 지금 글(또는 고른 버전의 글) + 버전 이력(글 없이)
    name: "admPromptGet", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b }) => {
      admWs(ws);
      const key = keyIn(b.key, ws);
      const hist = await tx`select p.version, p.created_at, p.note, length(p.content)::int as chars, coalesce(u.name, '') as by_name
        from ai.prompts p left join core.users u on u.email = p.created_by
        where p.workspace_id = ${ws} and p.area = ${PROMPT_AREA} and p.key = ${key} order by p.version desc limit 200`;
      const want = b.version == null || b.version === "" ? (hist[0]?.version ?? 0) : Number(b.version);
      if (want && !hist.some((h) => h.version === want)) fail("없는 버전입니다.", 404, "not_found");
      const [c] = want ? await tx`select content from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key} and version = ${want}` : [];
      return { ok: true, key, name: PROMPT_NAME[key], version: want, current: hist[0]?.version ?? 0, content: c?.content ?? "", history: hist };
    },
  }),

  defineAction({
    // 지시문 저장(원본 setPrompt): 새 버전 한 줄. base = 화면이 읽은 버전 — 그새 다른 사람이 고쳤으면 막는다(덮어쓰지 않게)
    name: "admPromptSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "AI 지시문");
      const key = keyIn(b.key, ws), content = String(b.content ?? ""), note = strIn(b.note, 200, "고친 까닭은"), base = Number(b.base ?? 0);
      if (!content.trim()) fail("지시문 내용을 넣으세요.");
      if (content.length > MAX_PROMPT) fail("지시문은 100,000자까지입니다.");
      // 조언 지시문의 필수 자리: {{PAYLOAD}}(학생 점수·항목이 들어갈 곳). 없으면 AI 가 학생 자료 없이 조언을 쓰므로 저장을 막는다(원본 setPrompt 와 같음, PR #53 검수 낮음 1)
      if (key === "advice" && !content.includes("{{PAYLOAD}}")) fail("조언 지시문에는 학생 자료 자리 표시 {{PAYLOAD}}가 꼭 있어야 합니다(학생 점수·항목이 들어갈 자리).");
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-prompt|${ws}|${key}`}))`;
      const [m] = await tx`select coalesce(max(version), 0)::int as v from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key}`;
      if (m.v !== base) fail("그사이 다른 분이 이 지시문을 고쳤습니다. 다시 열어 최신 글을 확인한 뒤 저장해 주세요.", 409, "conflict");
      const [same] = m.v ? await tx`select content = ${content} as same from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key} and version = ${m.v}` : [];
      if (same?.same) fail("바뀐 내용이 없습니다.");
      const version = m.v + 1;
      await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${ws}, ${PROMPT_AREA}, ${key}, ${version}, ${content}, ${note}, ${me.email})`;
      await log(tx, me.email, "AI 지시문 저장", { key, version, chars: content.length }, ws, AREA);
      return { ok: true, key, version, plan_ok: key !== "advice" || content.includes("{{PLAN}}") };
    },
  }),

  defineAction({
    // 되돌리기(원본 restorePrompt = 직전 버전으로): 고른 옛 버전(없으면 바로 앞 버전)의 글로 새 버전을 한 줄 더. 이력은 그대로
    name: "admPromptRestore", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "AI 지시문");
      const key = keyIn(b.key, ws), base = Number(b.base ?? 0);
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-prompt|${ws}|${key}`}))`;
      const [m] = await tx`select coalesce(max(version), 0)::int as v from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key}`;
      if (m.v !== base) fail("그사이 다른 분이 이 지시문을 고쳤습니다. 다시 열어 최신 글을 확인한 뒤 되돌려 주세요.", 409, "conflict");
      const from = b.version == null || b.version === "" ? m.v - 1 : Number(b.version);
      if (!Number.isSafeInteger(from) || from < 1 || from >= m.v) fail(m.v <= 1 ? "되돌릴 이전 버전이 없습니다." : "되돌릴 버전을 고르세요.");
      const [o] = await tx`select content from ai.prompts where workspace_id = ${ws} and area = ${PROMPT_AREA} and key = ${key} and version = ${from}`;
      if (!o) fail("없는 버전입니다.", 404, "not_found");
      const version = m.v + 1;
      await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${ws}, ${PROMPT_AREA}, ${key}, ${version}, ${o.content}, ${`${from}번째 버전으로 되돌림`}, ${me.email})`;
      await log(tx, me.email, "AI 지시문 되돌리기", { key, from, version }, ws, AREA);
      return { ok: true, key, version, from };
    },
  }),
];
