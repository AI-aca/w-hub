// 내신 설정 › AI 지시문(시험지 사진·PDF 올려 분석, 항목 150): ai.prompts area exam_analysis 의 키 6개(공통·① 쪽 방향·② 원문 읽기·③ 문항 분석 둘·④ 총평).
//   공용 AI 지시문 표 + 고치기 창(shared/ui/ai_prompts.ts): [저장] = 새 버전(anaAiPromptSave content, base = 본 버전 — 그사이 바뀌면 409) · [이 버전으로 되돌리기](restore).
//   보기·저장 = 관리 권한. 지시문은 모든 센터가 같이 쓰므로 센터 제한 관리는 보기만(서버도 403).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { aiPromptTable, type AiPromptKit } from "../../shared/ui/ai_prompts";
import { card } from "../../shared/ui/card";
import { errMsg } from "../../shared/ui/ui";
import { accessOf, type App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { AIS, loadReady } from "./ai_state";

interface Ver { version: number; at: string; by: string; note: string; chars: number }
interface Prompt { key: string; label: string; addon?: string; version: number; content: string; at: string | null; by: string; versions: Ver[] }
const P = { ws: "", list: null as Prompt[] | null, err: "" };
/** 지시문 이름의 동그라미 숫자(서버 이름 ① ~ ⑨)는 '1.' 꼴로 보인다 — 입시 쪽과 같게(항목 117 총괄 판정 msg_d25bb3d6a1a7) */
const nameOf = (label: string): string => label.replace(/[①-⑨]/g, (c) => `${c.charCodeAt(0) - 0x245f}.`);

/** 나중에 시작한 받기의 답이 이긴다(다른 메뉴에 다녀와 받는 답이 저장 뒤 받은 표를 옛 판으로 되돌리지 않게) */
let asked = 0, shown = 0;
const fetchList = async (): Promise<void> => { const my = ++asked, r = await api<{ prompts: Prompt[] }>("anaAiPrompts", {}); if (my > shown) { shown = my; P.list = r.prompts; P.err = ""; } };
async function load(app: App): Promise<void> {
  try { await fetchList(); } catch (e) { P.err = errMsg(e); }
  app.redraw();
}
export const stalePrompts = (): void => { P.ws = ""; };

const SEEN = newSeen();
/** 내신 설정 카드. 다른 메뉴에 다녀오면 보이던 표를 두고 새로 받는다 */
export function promptsCard(app: App): TemplateResult {
  const back = cameBack(SEEN);
  if (P.ws !== app.ws) { P.ws = app.ws; P.list = null; void load(app); } else if (back) void load(app);
  void loadReady(app);
  const wide = !accessOf(app, "analysis")?.center_ids;
  const ready = AIS.ready;
  const byKey = (k: string) => P.list?.find((x) => x.key === k);
  const kit: AiPromptKit = {
    label: "AI 지시문 목록", edit: wide, apply: "다음 분석부터", note: true,
    get rows() { return P.list ? P.list.map((p) => ({ key: p.key, name: nameOf(p.label), version: p.version, at: p.at, by: p.by })) : null; }, // 열려 있는 창의 '지금 버전'도 새로 받은 목록으로
    // 창을 열 때마다 새로 받는다: 다른 분이 고쳤거나 내 저장의 답을 잃은 뒤, 처음 받은 글 · 판 번호로는 다시 열어도 저장이 계속 막혔다(틀243)
    get: async (k) => { await fetchList(); app.redraw(); const p = byKey(k); return { content: p?.content ?? "", current: p?.version ?? 0, versions: p?.versions ?? [] }; },
    save: async (key, base, what) => (await api<{ version: number }>("anaAiPromptSave", { key, base, ...what })).version,
    after: async () => { AIS.readyWs = ""; await load(app); }, // 준비 상태(지시문 있음/없음) 다시 받기
    addon: (k) => byKey(k)?.addon,
    viewOnly: "지시문은 전체 센터가 같이 씁니다. 전체 센터를 맡은 관리 권한이 있어야 바꿀 수 있습니다(보기만).",
  };
  // 과목 형식마다 막힘(지시문 없음 등)은 아래 표의 '없음'과 같은 말이라 되풀이하지 않는다 — 키·모델만 제목 옆 작은 표시(항목 117 총괄 판정 msg_d25bb3d6a1a7)
  const key = !ready ? html`<span class="chip">AI 키·모델 …</span>` : ready.basic?.code === "ai_off" ? html`<span class="chip warn">AI 키·모델 없음</span>` : html`<span class="chip ok">AI 키·모델 있음</span>`;
  return card("AI 지시문(시험지 사진·PDF 올려 분석)", html`
    ${P.err ? html`<p class="ai-warn" role="alert">${P.err}</p>` : nothing}
    ${aiPromptTable(kit)}`,
  html`작업공간마다 · 저장하면 새 버전 ${key}`);
}
