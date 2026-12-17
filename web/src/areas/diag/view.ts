// 온라인 진단(위 메뉴, 영역 scores_diag·bank — 작업공간 B): 왼쪽 화면 목록 세 칸 틀(화면_기준 3장 2번).
//   위 칸 = '시험지' 고르기(메뉴 전체에 걸침, 주소 조건 p=) · 가운데 [문제] = 문항 관리(문제은행 편집) · 시험지 관리(문제은행 보기)
//   · 아래 칸 = 온라인 진단 설정(탭 '학급 목록' — 문제은행 관리). [평가·채점] 묶음의 화면들은 응시·채점을 만들 때 이 목록에 더한다(없는 줄은 그리지 않음).
// 주소: #/<작업공간>/diag/<questions|papers|settings>?p=<시험지 번호>
// 서버: supabase/functions/api/areas/bank/*. 권한 없는 화면 줄은 숨긴다(흐리게가 아님).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import "./diag.css";
import { href, markQ, qChanged, withQ } from "../../shared/core/route";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { screenNav } from "../../shell/layout";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { papersMain } from "./bank/papers";
import { questionsMain } from "./bank/questions";
import { settingsMain } from "./settings_classes";
import { loadParts, loadPapers, pickPaper, resetFor, S } from "./bank/state";

export const DIAG_SCREENS = [
  { key: "questions", label: "문항 관리", icon: "doc", group: "문제" },
  { key: "papers", label: "시험지 관리", icon: "list", group: "문제" },
  { key: "settings", label: "온라인 진단 설정", icon: "gear", group: "" },
] as const;
type Key = (typeof DIAG_SCREENS)[number]["key"];

/** 이 사람이 볼 수 있는 화면(권한 없는 줄은 숨김) */
function shown(app: App): Set<Key> {
  const s = new Set<Key>();
  if (can(app, "bank", "editor")) s.add("questions");
  if (can(app, "bank", "viewer")) s.add("papers");
  if (can(app, "bank", "admin")) s.add("settings");
  return s;
}

export function diagView(app: App): View {
  resetFor(app.ws);
  const want = app.route.parts[0] ?? "";
  const ok = shown(app);
  const first = DIAG_SCREENS.find((s) => ok.has(s.key))?.key;
  const scr = (want || first || "papers") as Key;
  if (qChanged("diag", app.route.q)) {
    const p = Number(app.route.q.p) || 0;
    if (p !== S.pid) { S.pid = p; S.parts = null; S.partsFor = 0; }
  }
  if (ok.size && S.papers === null && !S.err) void loadPapers(app);
  if (S.pid && S.partsFor !== S.pid && ok.has("papers")) { S.partsFor = S.pid; void loadParts(app); }
  markQ("diag", S.pid ? { p: S.pid } : {});
  const q: Record<string, number> = S.pid ? { p: S.pid } : {};
  const item = (s: (typeof DIAG_SCREENS)[number]) => ({ href: withQ(href(app.ws, "diag", s.key), q), label: s.label, icon: s.icon, on: s.key === scr });
  const mid = DIAG_SCREENS.filter((s) => s.group === "문제" && ok.has(s.key)).map(item);
  const nav = screenNav([{ title: "문제", items: mid }], {
    top: ok.has("papers") ? paperPick(app) : undefined,
    bottom: ok.has("settings") ? DIAG_SCREENS.filter((s) => s.key === "settings").map(item) : [],
    label: "온라인 진단 화면",
  });
  const missing = unknownScreen("온라인 진단", want, DIAG_SCREENS.map((s) => s.key), { href: href(app.ws, "diag"), label: "‘온라인 진단’ 첫 화면으로 가기" });
  if (missing) return { side: nav, main: missing };
  if (!ok.has(scr)) {
    const msg = ok.size
      ? `‘${DIAG_SCREENS.find((s) => s.key === scr)?.label}’ 화면은 문제은행 ${scr === "questions" ? "편집" : scr === "settings" ? "관리" : "보기"} 권한이 있어야 열 수 있습니다. 필요하면 원장님께 권한을 요청해 주세요.`
      : "온라인 진단 화면은 문제은행 권한이 있어야 열 수 있습니다. 필요하면 원장님께 권한을 요청해 주세요.";
    return { side: nav, main: deniedMain({ kind: "perm", msg, go: first ? { href: withQ(href(app.ws, "diag", first), q), label: "볼 수 있는 화면으로 가기" } : { href: href(app.ws, "home"), label: "홈으로 가기" } }) };
  }
  const main: TemplateResult = scr === "settings" ? settingsMain(app) : scr === "questions" ? questionsMain(app) : papersMain(app);
  return { side: nav, main };
}

/** 왼쪽 위 칸: 시험지 고르기(메뉴 전체에 걸침) */
function paperPick(app: App): TemplateResult {
  const rows = S.papers ?? [];
  return html`<label class="diag-pick"><span class="cf-l">시험지</span>
    <select class="sel" aria-label="시험지 고르기" data-testid="diag-paper-pick" .value=${live(String(S.pid || ""))}
      @change=${(e: Event) => pickPaper(app, Number((e.target as HTMLSelectElement).value) || 0)}>
      <option value="">${S.papers === null ? "불러오는 중…" : rows.length ? "시험지를 고르세요" : "시험지가 없습니다"}</option>
      ${rows.map((p) => html`<option value=${String(p.id)} ?selected=${p.id === S.pid}>${p.name}</option>`)}
    </select>${S.err ? html`<span class="note bad">${S.err}</span>` : nothing}</label>`;
}
