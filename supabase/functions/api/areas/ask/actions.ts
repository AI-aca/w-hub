// 물어보기(챗봇) ① 사용법 답 · ② 화면 찾기 · ③ 말로 열기(화면 · 학생 · 그 학생의 그 화면 — lib/ask_open.ts · ask_kids.ts). 읽기만 한다 — 자료를 바꾸는 명령은 없다.
//   물음 → 안내 글에서 찾기(lib/ask_find.ts, AI 없음) → 걸음 글 그대로 + 그림 이름 + 갈 주소. 찾지 못하면 못 찾았다고 한다.
//   볼 수 있는가 = 위 띠 메뉴와 같은 판정(lib/area_open.ts menuAreas): 메뉴에 없는 화면은 답에도 없고, 있다는 말도 하지 않는다.
//   못 찾은 물음은 이름 · 숫자를 가려 90일 남긴다(lib/ask_miss.ts — 누가 물었는지는 남기지 않음).
//   학생은 이 사람이 열 수 있는 학생만 찾고, 학생이 든 물음은 AI 로 보내지 않는다. open = 바로 열 주소(갈 곳이 하나로 분명할 때만, 아니면 빈 글).
//   AI 는 켜 두었을 때만, 찾기가 자신 없을 때만 제목 하나를 고른다(lib/ask_ai.ts). 실패하면 찾기 결과로 답한다.
import { menuAreas } from "../../lib/area_open.ts";
import { log } from "../../lib/audit.ts";
import { type AiKey, geminiJson } from "../../lib/admission_ai.ts";
import { ASK_AI, askPrompt, askReady, pickOf } from "../../lib/ask_ai.ts";
import { ASK_TASKS, type AskTask } from "../../lib/ask_data.ts";
import { find, type Hit, seeScreen, type See, seeTask } from "../../lib/ask_find.ts";
import { keepMiss } from "../../lib/ask_miss.ts";
import { type Found, kidsIn, linksOf } from "../../lib/ask_kids.ts";
import { aim, screenAsk } from "../../lib/ask_open.ts";
import { ASK_MENUS, ASK_SCREENS, type AskScreen } from "../../lib/ask_screens.ts";
import type { Tx } from "../../lib/db.ts";
import { type Need, ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { chars, fail, str } from "../../lib/util.ts";

const MAX_Q = 300, AI_MS = 15_000;
const AREAS = [...new Set(["students", "admission", ...ASK_SCREENS.flatMap((s) => s.any.map(([a]) => a)), ...ASK_TASKS.flatMap((t) => (t.need ? [t.need[0]] : []))])];
const NONE = "사용 안내에서 찾지 못했습니다. 다른 말로 물어보시거나 [사용 안내]를 열어 보세요. 권한이 필요한 일이면 관리자에게 물어보세요.";
/** 답의 꼴(칸은 늘 다 있음) */
const BLANK = { ok: true, kind: "none", answer: NONE, guide: null as unknown, screens: [] as unknown[], students: [] as unknown[], more: [] as unknown[], open: "", via: "find" };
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
/** 찾기 결과 그대로 답(안내 · 화면 · 비슷한 것 · 못 찾음) */
function plainReply(q: string, v: See, here?: string) {
  const f = find(q, v, here), [t, ...rest] = f.tasks, screens = f.screens.map((h) => screenOf(h.screen!, v));
  if (t || screens.length) return { sure: true, veiled: false, reply: { ...BLANK, kind: t ? "guide" : "screen", answer: t ? "사용 안내에서 찾았습니다." : "이 화면입니다.", guide: t ? guideOf(t.task!, t.step, v) : null, screens, more: rest.map((h) => brief(h, v)) } };
  const near = f.near.map((h) => brief(h, v));
  return { sure: false, veiled: f.veiled, reply: { ...BLANK, kind: near.length ? "near" : "none", answer: near.length ? NEAR : NONE, more: near } };
}
const brief = (h: Hit, v: See) => (h.task ? { key: h.task.id, menu: menuName(h.task.menu), title: h.task.title } : screenOf(h.screen!, v));

/** 학생 이름이 든 물음의 답. 하는 법을 물었으면 안내 + 그 학생, 아니면 그 학생의 그 화면 */
async function kidReply(tx: Tx, got: Found, v: See, here?: string): Promise<{ reply: Record<string, unknown>; miss?: "near" | "none" }> {
  const a = aim(got.rest), { links, more, hidden } = await linksOf(tx, got.kids, a, v);
  if (a.guide || hidden || (!a.bare && !a.to.length)) { // 하는 법 · 학생 화면에 없는 일 · 볼 수 없는 화면(셋을 가르지 않음 — 있다는 것을 알리지 않음): 이름을 빼고 안내에서 찾는다
    const { sure, veiled, reply } = plainReply(got.rest, v, here), none = reply.kind === "none";
    return { reply: none ? { ...reply, kind: "student", answer: "말씀하신 것은 찾지 못했습니다. 학생은 여기서 엽니다.", students: links } : { ...reply, students: links },
      ...(sure || veiled ? {} : { miss: none ? "none" : "near" }) };
  }
  const many = got.kids.length > 1, one = got.one && links.length === 1 && a.clean;
  return { reply: { ...BLANK, kind: "student", students: links, open: one ? links[0].href : "", answer: many
    ? `학생이 둘 이상입니다. 맞는 학생을 고르세요.${more ? ` ${more}줄이 더 있어 학교나 번호를 같이 적으면 좁혀집니다.` : ""}` : links.length > 1 ? "어느 화면을 열까요?" : one ? `${links[0].at} 화면을 엽니다.` : "이 학생이 맞으면 누르세요." } };
}

type Ask = { reply: Record<string, unknown> } | { reply: Record<string, unknown>; ai: { key: AiKey; q: string }; v: See };

export default [
  /** 보냄: { ws, q(300자까지), menu(지금 보는 메뉴, 없어도 됨) } 또는 { ws, key(답의 more 에서 고른 안내) }
   *  받음: { ok, kind: guide|screen|student|near|none, answer, guide{ key, menu, title, best, steps[{ n, text, clip, href }] }, screens[{ menu, name, href }],
   *         students[{ name, school, center, entry_year, archived, at(열리는 곳), href }], more[], open(바로 열 주소, 없으면 ""), via: find|ai } */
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
        return { reply: { ...BLANK, kind: p ? "guide" : "none", answer: p ? "고른 안내입니다." : NONE, guide: p ? guideOf(p, 0, v) : null } };
      }
      const here = Object.keys(ASK_MENUS).find((m) => m === body.menu); // 아는 메뉴만(그 메뉴 것을 조금 먼저)
      const got = await kidsIn(tx, ws, q, mine);
      if (got) {
        const r = await kidReply(tx, got, v, here);
        if (r.miss) await keepMiss(tx, ws, here ?? "", r.miss, q);
        return { reply: r.reply };
      }
      const go = screenAsk(q, v, here);
      if (go) {
        const only = go.menu ? { menu: ASK_MENUS[go.menu], name: ASK_MENUS[go.menu], href: link(go.menu, v) } : go.only ? screenOf(go.only, v) : null;
        return { reply: { ...BLANK, kind: "screen", answer: only ? "이 화면을 엽니다." : "이름이 비슷한 화면이 여럿입니다. 열 것을 고르세요.", screens: only ? [only] : go.many.map((s) => screenOf(s, v)), open: only?.href ?? "" } };
      }
      const { sure, veiled, reply } = plainReply(q, v, here);
      if (!sure && !veiled) await keepMiss(tx, ws, here ?? "", reply.kind === "near" ? "near" : "none", q);
      const ai = sure || veiled ? null : await askReady(tx, me.email, q);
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
