// 물어보기(챗봇) ① 사용법 답 · ② 화면 찾기. 읽기만 한다 — 자료를 바꾸는 명령은 없다.
//   물음 → 안내 글에서 찾기(lib/ask_find.ts, AI 없음) → 걸음 글 그대로 + 그림 이름 + 갈 주소. 찾지 못하면 못 찾았다고 한다.
//   볼 수 있는가 = 위 띠 메뉴와 같은 판정(lib/area_open.ts menuAreas): 메뉴에 없는 화면은 답에도 없고, 있다는 말도 하지 않는다.
//   AI 는 켜 두었을 때만, 찾기가 자신 없을 때만 제목 하나를 고른다(lib/ask_ai.ts). 실패하면 찾기 결과로 답한다.
import { menuAreas } from "../../lib/area_open.ts";
import { log } from "../../lib/audit.ts";
import { type AiKey, geminiJson } from "../../lib/admission_ai.ts";
import { ASK_AI, askPrompt, askReady, pickOf } from "../../lib/ask_ai.ts";
import { ASK_TASKS, type AskTask } from "../../lib/ask_data.ts";
import { find, type Hit, seeScreen, type See, seeTask } from "../../lib/ask_find.ts";
import { ASK_MENUS, ASK_SCREENS, type AskScreen } from "../../lib/ask_screens.ts";
import { type Need, ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { chars, fail, str } from "../../lib/util.ts";

const MAX_Q = 300, AI_MS = 15_000;
const AREAS = [...new Set([...ASK_SCREENS.flatMap((s) => s.any.map(([a]) => a)), ...ASK_TASKS.flatMap((t) => (t.need ? [t.need[0]] : []))])];
const NONE = "사용 안내에서 찾지 못했습니다. 다른 말로 물어보시거나 [사용 안내]를 열어 보세요. 권한이 필요한 일이면 관리자에게 물어보세요.";
const NEAR = "딱 맞는 안내는 찾지 못했습니다. 비슷한 것입니다.";

/** 이 주소를 이 사람이 열 수 있는가. 메뉴 이름만 있는 주소(class)는 그 메뉴에 볼 화면이 하나라도 있으면 된다 */
function canGo(to: string, v: See): boolean {
  const on = ASK_SCREENS.filter((s) => s.to === to || to.startsWith(`${s.to}/`) || to.startsWith(`${s.to}?`));
  const best = Math.max(0, ...on.map((s) => s.to.length));
  const same = on.filter((s) => s.to.length === best);
  return (same.length && to.includes("/") ? same : ASK_SCREENS.filter((s) => s.menu === to.split(/[/?]/)[0])).some((s) => seeScreen(s, v));
}
const menuName = (m: string) => (m.startsWith("all") ? "" : ASK_MENUS[m] ?? "");
const link = (to: string, v: See) => `#/${v.ws}/${to}`;
const guideOf = (t: AskTask, best: number, v: See) => ({
  key: t.id, menu: menuName(t.menu), title: t.title, best: best + 1,
  steps: t.steps.map((s, i) => ({ n: i + 1, text: s.text, ...(s.clip ? { clip: s.clip } : {}), ...(s.to && canGo(s.to, v) ? { href: link(s.to, v) } : {}) })),
});
const screenOf = (s: AskScreen, v: See) => ({ menu: ASK_MENUS[s.menu], name: s.name, href: link(s.to, v) });
const brief = (h: Hit, v: See) => (h.task ? { key: h.task.id, menu: menuName(h.task.menu), title: h.task.title } : screenOf(h.screen!, v));

type Ask = { reply: Record<string, unknown> } | { reply: Record<string, unknown>; ai: { key: AiKey; q: string }; v: See };

export default [
  /** 보냄: { ws, q(300자까지), menu(지금 보는 메뉴, 없어도 됨) } 또는 { ws, key(답의 more 에서 고른 안내) }
   *  받음: { ok, kind: guide|screen|near|none, answer, guide{ key, menu, title, best, steps[{ n, text, clip, href }] }, screens[{ menu, name, href }], more[], via: find|ai } */
  defineAction({
    name: "guideAsk", who: "user",
    run: async ({ tx, me, body }): Promise<Ask> => {
      const ws = str(body.ws, 20);
      if (!ws || !(await tx`select 1 from core.workspaces where id = ${ws}`).length) fail("없는 작업공간입니다.", 404, "not_found");
      const picked = typeof body.key === "string" && body.key ? body.key : "";
      if (!picked && (typeof body.q !== "string" || !body.q.trim())) fail("물어볼 말을 적어 주세요.");
      const q = str(body.q, Infinity).normalize("NFC");
      if (chars(q) > MAX_Q) fail(`물음은 ${MAX_Q}자까지입니다. 줄여서 다시 물어보세요.`);
      const mine = await menuAreas(tx, me, ws, AREAS);
      const v: See = { ws, owner: me.is_owner, can: (a, n) => !!mine[a] && ROLE_RANK[mine[a].role] >= ROLE_RANK[n as Need] };
      if (picked) { // 고른 안내 하나. 볼 수 없는 것과 없는 것은 같은 답(있다는 것을 알리지 않음)
        const p = ASK_TASKS.find((x) => x.id === picked && seeTask(x, v));
        return { reply: { ok: true, kind: p ? "guide" : "none", answer: p ? "고른 안내입니다." : NONE, guide: p ? guideOf(p, 0, v) : null, screens: [], more: [], via: "find" } };
      }
      const here = Object.keys(ASK_MENUS).find((m) => m === body.menu); // 아는 메뉴만(그 메뉴 것을 조금 먼저)
      const f = find(q, v, here), [t, ...rest] = f.tasks, screens = f.screens.map((h) => screenOf(h.screen!, v));
      if (t || screens.length) {
        return { reply: { ok: true, kind: t ? "guide" : "screen", answer: t ? "사용 안내에서 찾았습니다." : "이 화면입니다.", guide: t ? guideOf(t.task!, t.step, v) : null, screens, more: rest.map((h) => brief(h, v)), via: "find" } };
      }
      const near = f.near.map((h) => brief(h, v));
      const reply = { ok: true, kind: near.length ? "near" : "none", answer: near.length ? NEAR : NONE, guide: null, screens: [], more: near, via: "find" };
      const ai = f.veiled ? null : await askReady(tx, me.email, ws, q);
      if (!ai) return { reply };
      await log(tx, me.email, ASK_AI, { chars: chars(q) }, ws); // 물음 글은 남기지 않는다(글자 수만)
      return { reply, ai, v };
    },
    after: async (prep) => {
      const p = prep as Ask;
      if (!("ai" in p)) return p.reply;
      const list = ASK_TASKS.filter((t) => seeTask(t, p.v));
      try {
        const { data } = await geminiJson(p.ai.key, askPrompt(p.ai.q, list.map((t) => `${menuName(t.menu)} ${t.title}`.trim())), Date.now() + AI_MS);
        const n = pickOf(data, list.length);
        return n === null ? p.reply : { ...p.reply, kind: "guide", answer: "비슷한 안내를 골랐습니다. 맞는지 걸음을 보고 확인해 주세요.", guide: guideOf(list[n], 0, p.v), via: "ai" };
      } catch {
        return p.reply; // AI 가 안 되면 찾기 결과 그대로
      }
    },
  }),
];
