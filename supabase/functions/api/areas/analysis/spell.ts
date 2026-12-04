// 분석 › 문항 — 저장 전 존칭·오타 분석(원본 spellCheck S-16, Gemini). 5-D.
// 키·모델 이름은 core.settings 의 gemini_key·gemini_model(원장님이 직접 넣음, Q-10). 화면에는 키 값을 돌려주지 않는다.
// 둘 중 하나라도 없으면 { disabled: true } — 화면은 분석 없이 저장한다(원본과 같음).
// 원본과 다른 점: 입력 권한·작업공간 검사(원본은 로그인만, F-08), 계정당 1분 10번 한도, 보낸 글은 기록에 남기지 않음(개수만).
// 지시문은 원본 서버 줄을 다시 받지 못해 53번 §3-1 서술(오타 + 총평은 합쇼체 끝맺음)대로 새로 씀 — 대조표 '확인 못 한 것'.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";

const AREA = "analysis";
const MAX_ITEMS = 600, MAX_CHARS = 60000, TIMEOUT_MS = 40000, PER_MIN = 10;

interface Item { id: string; text: string; honor: boolean }
interface Fix { id: string; wrong: string; right: string; reason: string }

const PROMPT = `너는 한국어 교정자다. 아래 JSON 배열의 각 글(id, text)에서 맞춤법·띄어쓰기·오타만 찾아라.
honor 가 true 인 글은 학부모에게 보내는 총평이다. 문장 끝이 반말·해요체이면 합쇼체(습니다/입니다)로 고치는 것도 찾고 reason 에 "존칭" 을 넣어라.
수학·과학 용어, 학교 이름, 단원 이름, 숫자, 영어 지문은 고치지 마라. 뜻을 바꾸거나 문장을 다시 쓰지 마라.
wrong 은 원문에 그대로 있는 짧은 부분(앞뒤 몇 글자 포함), right 는 고친 글이다. 고칠 것이 없으면 빈 배열.
JSON 만 답한다: {"fixes":[{"id":"…","wrong":"…","right":"…","reason":"…"}]}`;

const itemsIn = (v: unknown): Item[] => {
  if (!Array.isArray(v)) fail("분석할 글이 올바르지 않습니다.");
  const list = (v as Record<string, unknown>[]).map((o) => ({ id: String(o?.id ?? "").slice(0, 40), text: String(o?.text ?? ""), honor: o?.honor === true }))
    .filter((x) => x.id && x.text.trim());
  if (list.length > MAX_ITEMS) fail(`한 번에 ${MAX_ITEMS}칸까지 분석합니다.`);
  if (list.reduce((t, x) => t + x.text.length, 0) > MAX_CHARS) fail(`한 번에 ${MAX_CHARS.toLocaleString()}자까지 분석합니다.`);
  return list;
};

/** 모델 답에서 고칠 곳만 추림: 보낸 칸 id 이고, 고칠 글이 원문에 있고, 바뀌는 것만 */
export function fixesOf(raw: string, items: Item[]): Fix[] {
  let o: unknown;
  try { o = JSON.parse(raw.replace(/^```(json)?\s*|\s*```$/g, "")); } catch { return []; }
  const byId = new Map(items.map((x) => [x.id, x.text]));
  const fixes = (o as { fixes?: unknown })?.fixes;
  if (!Array.isArray(fixes)) return [];
  return fixes.map((f) => ({ id: String(f?.id ?? ""), wrong: String(f?.wrong ?? ""), right: String(f?.right ?? ""), reason: String(f?.reason ?? "").slice(0, 60) }))
    .filter((f) => f.wrong && f.wrong !== f.right && byId.get(f.id)?.includes(f.wrong)).slice(0, 300);
}

export default [
  defineAction({
    name: "anaSpell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b }) => {
      const items = itemsIn(b.items);
      const rows = await tx`select key, value #>> '{}' as v from core.settings where key in ('gemini_key', 'gemini_model')`;
      const key = String(rows.find((r) => r.key === "gemini_key")?.v ?? "").trim(), model = String(rows.find((r) => r.key === "gemini_model")?.v ?? "").trim();
      if (!key || !model || !items.length) return { ok: true, disabled: !key || !model, fixes: [] };
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(model)) fail("AI 모델 이름 설정이 올바르지 않습니다.");
      const [{ n }] = await tx`select count(*)::int as n from core.audit_log where email = ${me.email} and action = '존칭·오타 분석' and at > now() - interval '1 minute'`;
      if (n >= PER_MIN) fail("잠시 뒤 다시 해 주세요(1분에 10번까지).", 429, "rate_limited");
      await log(tx, me.email, "존칭·오타 분석", { items: items.length, chars: items.reduce((t, x) => t + x.text.length, 0) }, ws, AREA);
      let res: Response;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: `${PROMPT}\n\n${JSON.stringify(items)}` }] }],
            generationConfig: { temperature: 0, responseMimeType: "application/json" },
          }),
        });
      } catch {
        return fail("AI 분석이 시간 안에 끝나지 않았습니다.", 504, "ai_timeout");
      }
      if (!res.ok) fail(`AI 분석을 하지 못했습니다(${res.status}).`, 502, "ai_failed");
      const j = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      return { ok: true, fixes: fixesOf(text, items) };
    },
  }),
];
