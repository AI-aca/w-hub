// 점수 직접 넣기: 점수를 치는 사이 다른 분이 시험지의 문항을 더하거나 빼거나 배점을 바꿨을 때(서버 답 ask_items).
//   서버는 아무것도 넣지 않았다 — 새 문항을 불러와 무엇이 바뀌었는지 적고, 친 점수는 칸에 남긴다(빠진 문항의 것만 빼고 그 점수를 글에 적음).
import { SECTION_KO, SECTIONS } from "../../shared/core/diag_calc";
import type { App } from "../../shell/app";
import { loadParts, type Question, S } from "./bank/state";
import { pt } from "./common";

interface Typed { mode: "items" | "sections"; items: Record<string, string> }
const maxOf = (qs: Question[], sec: string) => qs.filter((q) => q.section === sec).reduce((a, q) => a + q.score, 0);
/** 보던 문항의 배점(문항별) 또는 영역 만점(영역별). 문항을 볼 권한이 없어 받지 못했으면 보내지 않는다 */
export function seenOf(mode: Typed["mode"]): Record<string, number> | undefined {
  const qs = S.parts?.questions;
  if (!qs) return undefined;
  return Object.fromEntries(mode === "items" ? qs.map((q) => [String(q.id), q.score]) : SECTIONS.map((s) => [s, maxOf(qs, s)]));
}
const koOf = (s: string) => SECTION_KO[s as keyof typeof SECTION_KO] ?? s;
/** 새 문항을 불러오고 바뀐 것을 적은 글을 돌려준다. f 의 점수 가운데 빠진 문항의 것은 지운다 */
export async function paperMoved(app: App, pid: number, f: Typed, btn: string): Promise<string> {
  const was = S.parts, old = was?.questions ?? [];
  await loadParts(app, pid);
  const head = `그사이 이 시험지의 문항이 바뀌어 아직 ${btn === "넣기" ? "넣지" : "저장하지"} 않았습니다.`, tail = `점수를 확인하고 [${btn}]${btn === "넣기" ? "를" : "을"} 다시 눌러 주세요.`;
  if (S.parts === was || !S.parts) return `${head} 바뀐 문항을 불러오지 못했습니다. 인터넷을 확인하고 다시 눌러 주세요.`;
  const now = S.parts.questions, said: string[] = [];
  if (f.mode === "sections") {
    for (const s of SECTIONS) { const a = maxOf(old, s), b = maxOf(now, s); if (a !== b) said.push(`${koOf(s)} 만점 ${pt(a)} → ${pt(b)}점.`); }
    return [head, ...said, tail].join(" ");
  }
  for (const q of old) {
    if (now.some((x) => x.id === q.id)) continue;
    const typed = (f.items[String(q.id)] ?? "").trim();
    delete f.items[String(q.id)];
    said.push(`보시던 ${q.no}번(${koOf(q.section)}) 문항이 빠졌습니다${typed ? `(넣은 ${typed}점도 뺐습니다)` : ""}.`);
  }
  for (const q of now) {
    const a = old.find((x) => x.id === q.id);
    if (!a) said.push(`${q.no}번(${koOf(q.section)}, ${pt(q.score)}점) 문항이 더해졌습니다.`);
    else if (a.score !== q.score) said.push(`${q.no}번 배점 ${pt(a.score)} → ${pt(q.score)}점.`);
  }
  return [head, ...said, tail].join(" ");
}
