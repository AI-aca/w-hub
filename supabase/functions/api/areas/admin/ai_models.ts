// 관리(원장 전용) › 관리 설정 'AI 기능별 모델'(총괄 결정 12-27): 기능마다 부르는 모델의 차례를 보고 고친다. 기능 목록 · 옛 사이트 값 = lib/ai_models.ts.
//   저장 = core.settings 'gemini_models_<기능>' 한 줄(새 표 · 새 칸 없음). gemini_key · gemini_model · gemini_models 줄은 읽기만 하고 고치지 않는다. 키 값은 화면에 보내지 않는다.
//   비워 저장하면 줄은 남고 차례만 비어 지금처럼 gemini_model 로 돈다(지우지 않음).
//   이름 확인: 저장할 때 구글 모델 목록을 조회해 없는 이름이면 저장하지 않고 그 이름을 알린다(409 no_model). 그래도 넣겠다고 하면(anyway) 그대로 저장.
//     조회가 안 되면(키 없음 · 연결 실패) 막지 않고 checked: false 로 알린다. 바깥 조회를 기다리는 동안 DB 연결을 잡지 않는다(after).
//   최근 7일 = 'AI 호출' 기록(lib/admission_ai.ts tracked)을 기능마다 셈.
import { log } from "../../lib/audit.ts";
import { modelList } from "../../lib/admission_ai.ts";
import { AI_CALL, AI_FEATS, AI_FEATURES, type AiFeat, featureOf, rowOf, settingKey } from "../../lib/ai_models.ts";
import { modelsNow } from "../../lib/ai_names.ts";
import type { Tx } from "../../lib/db.ts";
import { afterAi } from "../../lib/diag_ai.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { josa } from "../../lib/josa.ts";

const KEYS = AI_FEATS.map(settingKey);
const DAYS = 7;
type Row = { models: string[]; no_temp: boolean };
const same = (a: Row, b: Row) => a.no_temp === b.no_temp && a.models.join("\n") === b.models.join("\n");
async function savedRows(tx: Tx): Promise<Map<string, Row>> {
  const rows = await tx`select key, value from core.settings where key = any(${KEYS})`;
  return new Map(rows.map((r) => [r.key as string, rowOf(r.value)]));
}
const show = (r: Row) => `${r.models.join(" → ") || "정하지 않음"}${r.no_temp ? " · 온도 보내지 않음" : ""}`;

const keyOf = async (tx: Tx) => String((await tx`select value #>> '{}' as v from core.settings where key = 'gemini_key'`)[0]?.v ?? "").trim();
interface Item { id: AiFeat; next: Row; from: Row }
/** 바뀐 것만 저장(잠금 안에서 지금 값이 화면이 읽은 값과 같은지 다시 봄) */
async function writeAll(tx: Tx, by: string, items: Item[]): Promise<number> {
  await tx`select pg_advisory_xact_lock(hashtext('ai-models'))`;
  const saved = await savedRows(tx), changes: string[] = [];
  for (const x of items) {
    const f = featureOf(x.id), cur = saved.get(settingKey(x.id)) ?? { models: [], no_temp: false };
    if (!same(cur, x.from)) fail("그사이 다른 창에서 이 모델 설정을 고쳤습니다. 다시 불러온 뒤 고쳐 주세요.", 409, "conflict");
    if (same(cur, x.next)) continue;
    await tx`insert into core.settings (key, value, updated_at) values (${settingKey(x.id)}, ${tx.json(x.next as never)}, now())
             on conflict (key) do update set value = excluded.value, updated_at = now()`;
    changes.push(`${f.group} ${f.name}: ${show(cur)} ⇒ ${show(x.next)}`);
  }
  if (changes.length) await log(tx, by, "AI 기능별 모델 저장", { changes });
  return changes.length;
}

/** 화면이 보낸 차례: 이름 모양 · 겹침 · 개수는 부를 때와 같은 검사(modelList)로 */
function modelsIn(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) fail("모델 차례가 올바르지 않습니다.");
  const list = (v as string[]).map((x) => x.trim()).filter(Boolean);
  if (!list.length) return [];
  for (const m of list) if (!/^[A-Za-z0-9_.-]{1,80}$/.test(m)) fail(`${name}: 모델 이름 ${josa(`"${m.slice(0, 40)}"`, "을")} 확인해 주세요. 영문 · 숫자 · 점 · 줄표(-)만 쓸 수 있습니다.`);
  return modelList(list[0], JSON.stringify(list.slice(1)));
}

export default [
  defineAction({
    name: "aiModels", who: "owner",
    run: async ({ tx }) => {
      const base = await tx`select key, value #>> '{}' as v from core.settings where key in ('gemini_key', 'gemini_model', 'gemini_models')`;
      const val = (k: string) => String(base.find((r) => r.key === k)?.v ?? "").trim();
      const model = val("gemini_model");
      let common = model ? [model] : [];
      try { if (model) common = modelList(model, val("gemini_models")); } catch { /* 모양이 틀린 목록은 부를 때 까닭을 알린다 */ }
      const saved = await savedRows(tx);
      const stat = await tx`select detail->>'feat' as feat, count(*)::int as calls, (count(*) filter (where detail->>'ok' = 'false'))::int as failed,
          (count(*) filter (where detail->>'moved' = 'true'))::int as moved, coalesce(sum((detail->>'limit')::int), 0)::int as over, coalesce(sum((detail->>'busy')::int), 0)::int as busy,
          coalesce((array_agg(detail->>'model' order by at desc, id desc) filter (where detail->>'ok' = 'true'))[1], '') as last_model, max(at) as last_at
        from core.audit_log where action = ${AI_CALL} and at > now() - make_interval(days => ${DAYS}) group by 1`;
      return {
        ok: true, days: DAYS, has_key: !!val("gemini_key"), common,
        features: AI_FEATURES.map((f) => {
          const r = saved.get(settingKey(f.id)) ?? { models: [], no_temp: false }, s = stat.find((x) => x.feat === f.id);
          return { id: f.id, group: f.group, name: f.name, old: f.old, src: f.src ?? "", temp: f.temp, ...r,
            stat: s ? { calls: s.calls, failed: s.failed, moved: s.moved, limit: s.over, busy: s.busy, last_model: s.last_model, last_at: s.last_at } : null };
        }),
      };
    },
  }),

  /** 지금 구글 목록에 있는 모델 이름(화면이 '오늘 목록에 없음'을 붙이는 데 씀). 조회가 안 되면 null */
  defineAction({
    name: "aiModelNames", who: "owner",
    run: async ({ tx }) => ({ key: await keyOf(tx) }),
    after: async (prep) => ({ ok: true, names: await modelsNow((prep as { key: string }).key) }),
  }),

  /** items = 바꾼 기능만 [{ id, models, no_temp, from: { models, no_temp } }]. from = 화면이 읽은 값(그사이 바뀌었으면 409, 하나도 저장하지 않음) */
  defineAction({
    name: "aiModelsSave", who: "owner",
    run: async ({ tx, me, body: b }) => {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > AI_FEATS.length) fail("바뀐 내용이 없습니다.");
      const items: Item[] = [];
      for (const x of b.items as Record<string, unknown>[]) {
        const id = String(x?.id ?? "") as AiFeat;
        if (!AI_FEATS.includes(id) || items.some((y) => y.id === id)) fail("기능을 고르세요.");
        items.push({ id, next: { models: modelsIn(x.models, featureOf(id).name), no_temp: x.no_temp === true }, from: rowOf(x.from) });
      }
      return { items, by: me.email, key: await keyOf(tx), anyway: b.anyway === true };
    },
    after: async (prep) => {
      const p = prep as { items: Item[]; by: string; key: string; anyway: boolean };
      // 새로 넣는 이름만 본다(이미 저장돼 있던 이름 때문에 다른 칸을 못 고치지 않게)
      const fresh = [...new Set(p.items.flatMap((x) => x.next.models.filter((m) => !x.from.models.includes(m))))];
      const names = fresh.length && !p.anyway ? await modelsNow(p.key) : null, miss = names ? fresh.filter((m) => !names.includes(m)) : [];
      if (miss.length) fail(`구글의 지금 모델 목록에 없는 이름입니다: ${miss.join(", ")}`, 409, "no_model");
      const changed = await afterAi((tx) => writeAll(tx, p.by, p.items));
      return { ok: true, changed, checked: !fresh.length || !!names };
    },
  }),
];
