// 온라인 진단 설정 › 탭 'AI 지시문'(성적·온라인 진단 관리만): 키(공통 지침 · 주관형 채점 · 학습 TIP · 영역별 코멘트 · 문항 AI 도움 넷) 보기·고치기.
//   공용 AI 지시문 표 + 고치기 창(shared/ui/ai_prompts.ts — 내신 설정과 같은 꼴, 총괄 msg_50e8bd75bd03): [고치기] → 창에서 글 고치기 → [저장](새 버전) ·
//   이전 버전 골라 [이 버전으로 되돌리기]. 창 안에 쓰이는 때 · 함께 가는 자료 · 답 모양. 고친 채 창을 닫으면 공용 물음.
//   원본(옛 온라인 진단)은 지시문이 코드 안 글이라 개발자만 고쳤다 — W-HUB 는 코드에 지시문을 두지 않고 여기서 넣는다(비어 있으면 AI 채점·코멘트가 돌지 않음).
//   서버: diagPrompts · diagPromptGet · diagPromptSave · diagPromptRestore(supabase/functions/api/areas/diag/prompts.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { aiPromptTable } from "../../shared/ui/ai_prompts";
import { behind } from "../../shared/ui/behind";
import { card } from "../../shared/ui/card";
import { failHere } from "../../shared/ui/net";
import { qtip } from "../../shared/ui/qtip";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";

interface Row { key: string; name: string; version: number; created_at: string | null; chars: number; by_name: string }
interface Hist { version: number; created_at: string; note: string; chars: number; by_name: string }
interface One { content: string; current: number; history: Hist[] }

/** 지시문마다: 언제 쓰이나 · AI 에 함께 가는 자료 · 답 모양(서버가 읽는 이름 — 저장할 때 이 이름이 없으면 막힘) */
const HELP: Record<string, { when: string; data: string; shape: string }> = {
  common: { when: "주관형 채점·학습 TIP·영역별 코멘트 세 지시문 맨 앞에 늘 붙습니다(말투·금지 표현·학년별 어조처럼 모두에 쓰는 규칙). 문항 보조 지시문에는 붙지 않습니다.", data: "코멘트 자료에는 학년(grade)이 들어 있어 학년별 말투를 나눌 수 있습니다.", shape: "따로 없음" },
  grade: { when: "제출한 응시의 주관형 문항(답이 있고 점수가 빈 것)을 하나씩 매길 때.", data: "section(영역) · bundle(묶음 지문) · question(문항) · passage(개별 지문) · model_answer(모범답안) · answers(듣기 문항만 정답 목록) · student(학생 답) · max_score(배점)", shape: "{\"score\": 점수, \"feedback\": \"채점 근거\"}" },
  overall: { when: "성적표에서 [AI 로 학습 TIP·영역 코멘트 모두 만들기]를 누를 때 — 학습 TIP.", data: "name(이름 자리표 {{이름}} — 그대로 쓰면 저장할 때 학생 이름으로 바뀜) · grade(학년) · total·max(총점·만점) · overall(전체 백분위 pct · 성취 수준 level · 수준 글 label · 응시자 수 population · 전체 평균 avg) · sections(영역마다 점수·만점·백분위·성취 수준·전체 평균 avg·비교 학급 평균 class_avg) · compare(비교 학급: label 권장학급/최저학급 · class 이름 · total_avg 총점 평균 · total_pct 학급 안 총점 백분위, 최저학급이면 둘 다 빈 값) · difficulties(난이도마다 점수·만점·문항 수 n·틀린 수 wrong) · sub_types(영역·세부 유형마다 문항 수 n·맞은 수 right·정답률 rate·표시 mark — 모두 맞으면 강점, 정답률 50% 이하면 취약) · wrong(틀린 문항의 번호·영역·세부 유형·난이도)", shape: "{\"comment\": \"학습 TIP\"}" },
  section: { when: "같은 단추 — 영역별 코멘트(다섯 영역을 한 번에).", data: "학습 TIP 과 같은 자료 + sections_ko(영역 한글 이름)", shape: "{\"comments\": {\"Listening\": \"…\", \"Reading\": \"…\", \"Writing\": \"…\", \"Vocabulary\": \"…\", \"Grammar\": \"…\"}}" },
  q_analyze: { when: "문항 창의 [AI 도움 › 문항 분석] — 난이도·세부영역·키워드를 제안받을 때(바로 저장되지 않고 선생님이 넣기를 누름).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"difficulty\": \"최상·상·중·하·기초 중 하나\", \"sub_type\": \"세부영역\", \"keywords\": \"키워드, 키워드\"}" },
  q_choices: { when: "문항 창의 [AI 도움 › 보기 만들기] — 객관형 정답 하나와 그럴듯한 오답을 제안받을 때(넣으면 정답 자리를 섞음).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"answer\": \"정답 보기\", \"wrong\": [\"오답 보기\", \"오답 보기\", \"오답 보기\", \"오답 보기\"]}" },
  q_model: { when: "문항 창의 [AI 도움 › 모범답안 제안] — 주관형 모범답안(또는 핵심 내용)을 제안받을 때.", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"answer\": \"모범답안\"}" },
  q_refine: { when: "문항 창의 [AI 도움 › 지문 다듬기] — 지문을 자연스럽고 문법에 맞게 고친 글을 제안받을 때(원래 지문과 나란히 보고 넣기).", data: "문항 자료: section(영역)·section_ko(영역 한글) · qtype(유형) · difficulty(지금 난이도) · sub_type(지금 세부영역) · question(질문) · passage(문항 지문) · bundle_passage(묶음 지문) · choices(보기) · sub_types(그 영역의 세부영역 목록) · difficulties(난이도 다섯)", shape: "{\"text\": \"다듬은 지문\"}" },
};

const P = { ws: "", rows: null as Row[] | null, ready: true, err: "" };

async function load(app: App): Promise<void> {
  try {
    const d = await api<{ prompts: Row[]; ai_ready: boolean }>("diagPrompts");
    P.rows = d.prompts; P.ready = d.ai_ready; P.err = "";
  } catch (e) { P.err = errMsg(e); }
  app.redraw();
}

const SEEN = newSeen();
/** 다른 메뉴 · 다른 탭에 다녀옴: 보이던 표를 둔 채 뒤에서 새로 받는다(그사이 다른 분이 저장한 버전 · 고친 사람) */
async function refresh(app: App): Promise<void> {
  const ws = app.ws, was = P.rows, d = await behind(() => api<{ prompts: Row[]; ai_ready: boolean }>("diagPrompts", { ws }), () => P.ws === ws && app.ws === ws && P.rows === was);
  if (d) { P.rows = d.prompts; P.ready = d.ai_ready; app.redraw(); }
}

/** 없으면 무엇이 안 되는지(창 위 알림) */
const emptyMsg = (k: string): string => `아직 이 지시문이 없습니다. 없으면 ${k === "grade" ? "주관형 문항을 AI 가 매기지 못합니다(점수 빈 칸 + 'AI 실패')." : k === "common" ? "공통 규칙 없이 다른 지시문만 보냅니다." : k.startsWith("q_") ? "문항 창의 AI 도움 가운데 이 종류를 쓸 수 없습니다." : "성적표의 AI 코멘트를 만들 수 없습니다."} 내용을 넣고 저장하면 첫 버전이 됩니다.`;

/** 탭 본문 */
export function promptsTab(app: App): TemplateResult {
  const back = cameBack(SEEN);
  if (P.ws !== app.ws) { Object.assign(P, { ws: app.ws, rows: null, err: "" }); void load(app); }
  else if (P.rows && back) void refresh(app);
  if (!P.rows) return html`<div class="content diag">${P.err ? failHere(P.err, () => { P.err = ""; void load(app); }) : html`<div class="loading">불러오는 중…</div>`}</div>`;
  const table = aiPromptTable({
    label: "AI 지시문 목록", edit: true, apply: "이후 AI 채점·코멘트부터", note: true,
    rows: P.rows.map((r) => ({ key: r.key, name: r.name, version: r.version, at: r.created_at, by: r.by_name })),
    get: async (key) => {
      const p = await api<One>("diagPromptGet", { key });
      return { content: p.content, current: p.current, versions: p.history.map((x) => ({ version: x.version, at: x.created_at, by: x.by_name, chars: x.chars, note: x.note })) };
    },
    save: async (key, base, what) => ("restore" in what
      ? (await api<{ version: number }>("diagPromptRestore", { key, version: what.restore, base })).version
      : (await api<{ version: number }>("diagPromptSave", { key, content: what.content, note: what.note, base })).version),
    after: () => load(app),
    help: (k) => HELP[k], empty: emptyMsg,
  });
  return html`<div class="content diag">
    ${P.ready ? nothing : html`<div class="callout al-in" role="status">AI 키가 아직 없어 AI 채점·코멘트를 쓸 수 없습니다. 키는 서버 설정에서 넣습니다.</div>`}
    ${card("AI 지시문", table, html`저장하면 새 버전 ${qtip("AI 채점 점수와 성적표 코멘트가 달라질 수 있습니다. 저장하면 새 버전으로 남고 이전 버전이 모두 보관되어 어느 버전으로든 되돌릴 수 있습니다. 지시문 안의 '답 모양'(중괄호 { } 로 된 부분)은 이름을 바꾸지 마세요(AI 가 이 모양대로 답해야 서버가 점수·코멘트를 읽습니다). 지시문이 비어 있으면 그 AI 는 돌지 않습니다.")}`)}
  </div>`;
}
