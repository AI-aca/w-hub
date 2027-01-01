// 학생이 풀고 있는 시험지를 고칠 때 묻는 창. 서버(lib/diag_taking.ts)가 { taking: 풀고 있는 수, what: 달라지는 것 } 으로 답하면 아직 저장하지 않은 것이다 —
//   무엇이 달라지는지 알리고, [그래도 저장]을 누르면 본 수(taking)를 함께 다시 보낸다. 그사이 수가 늘었으면 서버가 새 수로 답해 다시 묻는다.
import { html, type TemplateResult } from "lit-html";
import { ask } from "../../../shared/ui/ui";

/** 달라지는 것마다 한 줄(서버의 TakingWhat 과 같은 열쇠) */
const WHAT_KO: Record<string, string> = {
  answer: "정답: 새 정답으로 채점됩니다. 이미 낸 학생은 채점 관리의 [다시 채점]으로 맞춥니다.",
  choices: "보기: 이미 고른 답이 같은 자리의 다른 보기로 채점됩니다.",
  score: "배점: 이미 시작한 학생은 시작할 때의 배점으로 채점됩니다.",
  text: "질문·지문·그림: 열어 둔 화면에는 고치기 전 내용이 보이고, 다시 들어오면 고친 내용이 보입니다.",
  delete: "문항 삭제: 그 학생들은 이 문항이 0점이 되고 만점은 그대로입니다.",
  move: "문항 순서: 답과 채점은 달라지지 않습니다. 다시 들어온 학생에게는 바뀐 번호가 보입니다.",
  add: "문항 추가: 지금 풀고 있는 학생에게는 추가한 문항이 나오지 않습니다.",
  clear: "시험지 비우기: 그 학생들은 모든 문항이 0점이 되고 만점은 그대로입니다. 다시 들어오면 문항이 보이지 않습니다.",
  paper: "시험지 삭제: 그 학생들은 그대로 풀고 낼 수 있습니다.",
};
interface Taking { taking?: number; what?: string[] }

const words = (n: number, was: number, what: string[]): TemplateResult => html`<div data-testid="diag-taking">
  <p><b>지금 풀고 있는 학생 ${n}명</b>이 있습니다.${was ? ` 그사이 시작한 학생이 있어 ${was}명에서 ${n}명이 되었습니다.` : ""} 아직 저장하지 않았습니다.</p>
  ${what.map((k) => html`<p>${WHAT_KO[k] ?? k}</p>`)}</div>`;

/** 저장을 보내고, 서버가 물으면 묻는다. send(seen): 본 수를 body.taking 에 넣어 보냄. 취소했거나 보내지 않았으면 null(저장된 것 없음) */
export async function withTaking<R extends object>(send: (seen: number) => Promise<R | null | undefined>): Promise<R | null> {
  for (let seen = 0;;) {
    const r = await send(seen), t = r as Taking | null | undefined;
    if (!r || !t?.taking) return r ?? null;
    if (!await ask("풀고 있는 시험지", words(t.taking, seen, t.what ?? []), "그래도 저장")) return null;
    seen = t.taking;
  }
}
