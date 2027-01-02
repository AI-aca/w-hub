// 학생이 풀고 있는 시험지를 고칠 때 묻는 창. 서버(lib/diag_taking.ts)가 { taking: 풀고 있는 수, what: 달라지는 것 } 으로 답하면 아직 저장하지 않은 것이다 —
//   무엇이 달라지는지 알리고, [그래도 저장]을 누르면 본 수(taking)를 함께 다시 보낸다. 그사이 수가 늘었으면 서버가 새 수로 답해 다시 묻는다.
import { html, type TemplateResult } from "lit-html";
import { ask } from "../../../shared/ui/ui";
import { pressEnd } from "../../../shared/ui/leave_wait";
import { paperOf } from "./state";

/** 늘 적는 글: 학생은 시작할 때의 시험지로 풀고 채점된다(서버 lib/diag_paper.ts). 시험지 삭제만 새로 시작할 학생이 없어 아래 paper 한 줄로 */
const KEEP = "그 학생들은 고치기 전 시험지로 풀고 채점됩니다. 이어하기 코드로 다시 들어와도 같습니다. 고친 시험지는 이 뒤에 시작하는 학생부터 나옵니다.";

/** 달라지는 것 가운데 더 알릴 것이 있는 것만 한 줄(서버의 TakingWhat 과 같은 열쇠). 보기 · 배점 · 질문 · 순서 · 추가는 위 글로 충분하다 */
const WHAT_KO: Record<string, string> = {
  answer: "틀린 정답을 바로잡은 것이면, 그 학생들이 낸 뒤 채점 관리에서 [다시 채점]을 눌러야 새 정답으로 채점됩니다(객관식).",
  delete: "삭제한 문항도 그 학생들에게는 그대로 나오고 채점됩니다.",
  clear: "비운 문항도 그 학생들에게는 그대로 나오고 채점됩니다.",
  paper: "그 학생들은 그대로 풀고 낼 수 있습니다.",
};
interface Taking { taking?: number; what?: string[] }

const words = (name: string, n: number, was: number, what: string[]): TemplateResult => html`<div data-testid="diag-taking">
  <p>${name ? `‘${name}’ 시험지를 ` : ""}<b>지금 풀고 있는 학생 ${n}명</b>이 있습니다.${was ? ` 그사이 시작한 학생이 있어 ${was}명에서 ${n}명이 되었습니다.` : ""} 아직 저장하지 않았습니다.</p>
  ${what.includes("paper") ? "" : html`<p>${KEEP}</p>`}${what.map((k) => WHAT_KO[k] ? html`<p>${WHAT_KO[k]}</p>` : "")}</div>`;

/** 저장을 보내고, 서버가 물으면 묻는다. send(seen): 본 수를 body.taking 에 넣어 보냄. 취소했거나 보내지 않았으면 null(저장된 것 없음) */
export async function withTaking<R extends object>(send: (seen: number) => Promise<R | null | undefined>, pid = 0): Promise<R | null> {
  const name = paperOf(pid)?.name ?? ""; // 화면을 옮긴 뒤 다른 화면 위에서도 묻는다 — 어느 시험지인지 적는다(할 일 142번)
  for (let seen = 0;;) {
    const r = await send(seen), t = r as Taking | null | undefined;
    if (!r || !t?.taking) return r ?? null;
    if (!t.what?.some((k) => ["delete", "move", "clear", "paper"].includes(k))) pressEnd(); // 쓴 글(고치기 · 붙여넣기)을 두고 묻는 것만 화면을 옮겼어도 묻는다. 삭제 · 순서 · 비우기는 다시 누르면 된다
    if (!await ask("풀고 있는 시험지", words(name, t.taking, seen, t.what ?? []), "그래도 저장")) return null;
    seen = t.taking;
  }
}
