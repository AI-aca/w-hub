// 분석 › 문항 — 저장 전 존칭·오타 분석(원본 spellCheck S-16·geminiCheck, 원본 서버 배포본 L215~L252·L408~L418). 5-D.
// 지시문·요청 설정(temperature 0, JSON 응답, thinkingLevel low)·결과 거르기·오류 문구는 원본 그대로(지시문 대조: tests/server/paper_server_compare_test.ts).
// 키·모델 이름은 core.settings 의 gemini_key·gemini_model(원장님이 직접 넣음, Q-10). 화면에는 키 값을 돌려주지 않는다. 키나 모델이 없으면 { disabled: true }.
// 원본과 다른 점(일부러): 입력 권한·작업공간 검사(원본은 로그인만, F-08), 모델 이름은 설정 값(원본은 코드에 고정),
//   계정당 1분 10번 한도 — 시작할 때 계정별 잠금 안에서 세고 기록부터 남김(실패한 호출도 셈), 보낸 글은 기록에 남기지 않음(개수만).
// 모델 차례(대조서 C-10·R-27): 바깥 호출은 공용 부품 geminiRaw(lib/admission_ai.ts) — gemini_models 차례 목록이 있으면 한도·과부하·시간 초과 때 다음 모델(모두 40초 안).
//   목록이 없으면 예전처럼 한 번. 실패 안내 글은 그대로(점검을 하지 못함 · 너무 오래 걸림).
// 바깥 AI 응답(최대 40초)을 기다리는 동안 DB 연결을 잡지 않는다: 권한 확인·설정 읽기·한도 세기는 run(짧은 트랜잭션), 호출은 after(트랜잭션이 끝난 뒤, 검수 M-3).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, Fail, str } from "../../lib/util.ts";
import { aiKey, type AiKey, geminiRaw } from "../../lib/admission_ai.ts";

const AREA = "analysis";
const MAX_ITEMS = 600, MAX_CHARS = 60000, TIMEOUT_MS = 40000, PER_MIN = 10;

export interface Item { id: string; text: string; honor?: boolean }
interface Fix { id: string; wrong: string; right: string; reason: string }
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** 원본 geminiCheck 의 지시문(L219~L227) 그대로 */
export const spellPrompt = (items: Item[]): string => `당신은 한국어 맞춤법 검사기입니다. 아래 JSON 배열의 각 text에서 맞춤법 오류와 오타만 찾으세요.
규칙:
- 띄어쓰기는 지적하지 마세요.
- 수식, 기호, 숫자, 영어 단어·문장, 고유명사, 줄임말, 학교·교재 이름은 건드리지 마세요.
- 문체·표현 개선, 문장 다듬기는 하지 마세요. 한글 맞춤법·표준어 규정상 확실한 오류와 글자 오타만.
- 단, honor가 true인 항목(총평)은 존댓말(합쇼체)이 아닌 문장 끝맺음도 모두 찾아 합쇼체로 바꾸세요. 반말(예: 느렸다→느렸습니다, 문제이다→문제입니다, 대비해야 한다→대비해야 합니다, 있었다→있었습니다)과 개조식 '~임/~함/~음/~됨'(예: 문제임→문제입니다, 필요함→필요합니다, 높음→높습니다, 출제됨→출제되었습니다) 모두 해당합니다. 이때 reason은 "존칭"으로 쓰세요. 이미 '~습니다/~ㅂ니다/~요'로 끝난 문장은 그대로 두세요.
- reason은 15자 이내로 짧게.
- wrong은 text 안에 그대로 있는 최소 부분(단어 단위), right는 고친 표현.
결과는 JSON만: {"fixes":[{"id":"...","wrong":"...","right":"...","reason":"짧은 이유"}]}. 없으면 {"fixes":[]}.
입력: ${JSON.stringify(items)}`;

/** 원본 요청 본문(L230~L232) */
export const spellRequest = (items: Item[]) => ({
  contents: [{ parts: [{ text: spellPrompt(items) }] }],
  generationConfig: { responseMimeType: "application/json", temperature: 0, thinkingConfig: { thinkingLevel: "low" } },
});

/** 받은 칸(원본 L412~L415): 600칸까지, 한글이 있는 글만, 다 합쳐 6만 자까지 */
export function itemsIn(v: unknown): Item[] {
  if (!Array.isArray(v)) fail("분석할 글이 올바르지 않습니다.");
  const list = v as Record<string, unknown>[];
  if (list.length > MAX_ITEMS) fail(`한 번에 ${MAX_ITEMS}칸까지 분석합니다.`);
  const items = list.map((x) => ({ id: str(x?.id, 50), text: str(x?.text, 10000), ...(x?.honor ? { honor: true } : {}) }))
    .filter((x) => x.id && /[가-힣]/.test(x.text));
  if (items.reduce((n, x) => n + x.text.length, 0) > MAX_CHARS) fail(`한 번에 ${MAX_CHARS.toLocaleString()}자까지 분석합니다.`);
  return items;
}

/** 모델 답 → 고칠 곳(원본 L236~L242): 읽지 못하면 오류, 보낸 칸 id 이고 원문에 있고 바뀌는 것만 */
export function fixesOf(raw: string, items: Item[]): Fix[] {
  let fixes: unknown = [];
  try { fixes = (JSON.parse(raw) as { fixes?: unknown }).fixes ?? []; } catch { fail("오타 점검 결과를 읽지 못했습니다.", 502, "ai_failed"); }
  if (!Array.isArray(fixes)) fail("오타 점검 결과를 읽지 못했습니다.", 502, "ai_failed");
  const byId = new Map(items.map((x) => [x.id, x.text]));
  return (fixes as unknown[]).map(obj).map((f) => ({ id: str(f.id, 50), wrong: str(f.wrong, 200), right: str(f.right, 200), reason: str(f.reason, 100) }))
    .filter((f) => f.wrong && f.wrong !== f.right && (byId.get(f.id) ?? "").includes(f.wrong));
}

type Go = { disabled: true } | { none: true } | { key: AiKey; items: Item[] };

export default [
  defineAction({
    name: "anaSpell", who: { area: AREA, need: "editor" },
    // ① 트랜잭션 안(짧게): 설정 읽기 → 계정별 잠금 안에서 최근 1분 호출 수 세기 → 기록(이 호출도 셈). 끝나면 DB 연결을 놓는다.
    run: async ({ tx, ws, me, body: b }): Promise<Go> => {
      const items = itemsIn(b.items);
      const rows = await tx`select key, value #>> '{}' as v from core.settings where key in ('gemini_key', 'gemini_model')`;
      const key = String(rows.find((r) => r.key === "gemini_key")?.v ?? "").trim(), model = String(rows.find((r) => r.key === "gemini_model")?.v ?? "").trim();
      if (!key || !model) return { disabled: true };
      if (!items.length) return { none: true };
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(model)) fail("AI 모델 이름 설정이 올바르지 않습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`ana-spell|${me.email}`}))`;
      const [{ n }] = await tx`select count(*)::int as n from core.audit_log where email = ${me.email} and action = '존칭·오타 분석' and at > now() - interval '1 minute'`;
      if (n >= PER_MIN) fail("잠시 뒤 다시 해 주세요(1분에 10번까지).", 429, "rate_limited");
      await log(tx, me.email, "존칭·오타 분석", { items: items.length, chars: items.reduce((t, x) => t + x.text.length, 0) }, ws, AREA);
      return { key: (await aiKey(tx, "spell"))!, items };
    },
    // ② 트랜잭션 밖에서 바깥 AI 호출(원본 geminiCheck)
    after: async (prep) => {
      const go = prep as Go;
      if ("disabled" in go) return { ok: true, disabled: true, fixes: [] };
      if ("none" in go) return { ok: true, fixes: [] };
      let res: { status: number; d: Record<string, unknown> };
      try {
        res = await geminiRaw(go.key, spellRequest(go.items), Date.now() + TIMEOUT_MS);
      } catch (e) {
        if (e instanceof Fail && e.code === "ai_timeout") fail("오타 점검이 너무 오래 걸려 중단했습니다.", 504, "ai_timeout");
        if (e instanceof Fail && e.code === "ai_failed") { console.error("오타 점검 AI 호출 실패", e.status); fail("오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.", 502, "ai_failed"); }
        throw e;
      }
      const d = res.d;
      if (res.status < 200 || res.status >= 300) {
        console.error("오타 점검 AI 응답 오류", res.status, typeof obj(d.error).status === "string" ? obj(d.error).status : ""); // 상태 번호·상태 이름만(글은 남기지 않음 — errlog.ts 와 같은 방식)
        fail("오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.", 502, "ai_failed");
      }
      const parts = obj(obj(arr(d.candidates)[0]).content).parts;
      const text = arr(parts).map((p) => String(obj(p).text ?? "")).join("");
      return { ok: true, fixes: fixesOf(text, go.items) };
    },
  }),
];
