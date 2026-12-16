// 학생 링크 화면(6-11) — 로그인 없이 `?student=<링크>`(또는 옛 주소처럼 `?id=`)로 여는 화면. 원본(과학고 사이트 eb11e38)의 학생 모드:
//   메뉴 5개 = 자기소개서 · 예상질문 연습 · 입학요강 · 기출문제 · 사용안내. 처음은 자기소개서(원본과 같음).
//   - 이 화면은 선생님 화면(로그인·메뉴·작업공간)을 전혀 그리지 않는다. main.ts 의 boot 첫 줄이 주소를 보고 여기로 보낸다.
//   - 서버는 학생용 동작(stu*)만 부른다. 로그인한 선생님이 이 주소를 열어도 학생 화면만 보이고, 선생님 동작은 부르지 않는다
//     (보내는 요청에 선생님 로그인 값이 붙어도 학생용 동작은 링크만 보고 그 값을 쓰지 않는다 — 서버 lib/admission_studentlink.ts).
//   - 링크가 맞지 않으면(끝냄·만료·없는 값 등) 서버가 늘 같은 말을 주고, 화면도 그 말 하나만 보인다.
//   - 휴대폰 너비에서도 쓸 수 있게 한 칸으로 쌓는다(원본은 PC 크롬 권장 — 52번 4-11 일부러 다름).
import { html, nothing, render, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import { essayHome, essayPage } from "./stuessay";
import { iqHome } from "./stuiq";
import { helpPage, matPage } from "./stumore";
import { retryable, stuFail } from "./stufail";
import { stuAsgPage } from "./assignments";
import "./stu.css";

export type Menu = "ps" | "interview" | "guide" | "exam" | "help";
const MENUS: [Menu, string][] = [["ps", "자기소개서"], ["interview", "예상질문 연습"], ["guide", "입학요강"], ["exam", "기출문제"], ["help", "사용안내"]];
/** 작업공간 B(외고·국제고, 7단계): 4개 — 기출문제 없음, 예상질문 연습에 공통과제를 더해 '과제 및 예상질문 연습'(54번 E-6·E-12) */
const FO_MENUS: [Menu, string][] = [["ps", "자기소개서"], ["interview", "과제 및 예상질문 연습"], ["guide", "입학요강"], ["help", "사용안내"]];
export const isFoHome = (h: Home | null): boolean => h?.ws === "yonsei";
export interface Home {
  student: { name: string; school_name: string; center: string }; school_year: number; target: string; essay_status: string; locked: boolean;
  /** 자소서 학교(과학고·영재학교, 항목 116) */
  schools?: { kind: "sci" | "gifted" | "foreign"; name: string; status?: string; progress?: { written: number; limit: number; percent: number } | null }[];
  progress: { written: number; limit: number; percent: number } | null; math_teacher: string; science_teacher: string; interviews: Partial<Record<"ps" | "ps_gifted" | "record" | "record_gifted", number>>;
  /** 서버가 정한 작업공간 · 작업공간 B 만: 담당 1칸·학급·그 학년도 공통과제가 있는지·지원학교 미정 */
  ws?: string; teacher_name?: string; class_group?: string; has_common_assignment?: boolean; undecided?: boolean;
}
/** 화면 상태: 링크 · 메뉴 · 첫 화면 자료 · 열린 쪽(자소서 쓰기 / 뷰어) */
export const ST = { link: "", menu: "ps" as Menu, home: null as Home | null, err: "", again: false, page: "" as "" | "edit" | "view", root: null as HTMLElement | null };

/** 주소에 학생 링크가 있으면 그 값(없으면 빈 값) */
export function studentLinkInUrl(): string {
  const q = new URLSearchParams(location.search);
  return (q.get("student") ?? q.get("id") ?? "").trim();
}
/** 학생용 동작 부르기: 링크 값을 붙인다(학생·등록 줄 번호는 보내지 않음 — 서버가 링크로 정함) */
export const sapi = <T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}) => api<T>(action, { ...body, link: ST.link });
export const redraw = (): void => { if (ST.root) render(view(), ST.root); };

export function studentBoot(root: HTMLElement): void {
  ST.root = root; ST.link = studentLinkInUrl();
  document.title = "W-HUB 학생";
  document.body.classList.add("stu-body");
  redraw();
  void loadHome();
}
export async function loadHome(): Promise<void> {
  try { ST.home = await sapi<Home>("stuHome"); ST.err = ""; } catch (e) { ST.err = errMsg(e); ST.again = retryable(e); }
  redraw();
}
export function go(m: Menu): void { ST.menu = m; ST.page = ""; redraw(); scrollTo(0, 0); }

function view(): TemplateResult {
  if (ST.err && !ST.home) return html`<div class="stu-wrap"><header class="stu-top"><b>W-HUB</b><span class="note">학생 화면</span></header>
    <main class="stu-main"><h1 class="stu-h">${ST.again ? "화면을 불러오지 못했습니다" : "링크를 열 수 없습니다"}</h1>
    <div class="card">${stuFail(ST.err, ST.again ? () => { ST.err = ""; redraw(); void loadHome(); } : null)}</div></main></div>`;
  if (!ST.home) return html`<div class="stu-wrap"><div class="loading">불러오는 중…</div></div>`;
  const h = ST.home;
  return html`<div class="stu-wrap">
    <header class="stu-top"><b>W-HUB</b><span class="note">${h.student.name} 학생 · ${h.school_year}학년도 입시</span></header>
    <nav class="stu-nav" aria-label="학생 메뉴">${(isFoHome(h) ? FO_MENUS : MENUS).map(([k, l]) => html`<button class=${ST.menu === k ? "on" : ""} aria-current=${ST.menu === k ? "page" : "false"} @click=${() => go(k)}>${l}</button>`)}</nav>
    <main class="stu-main">${ST.page ? essayPage() : body(h)}</main>
  </div>`;
}

function body(h: Home): TemplateResult {
  switch (ST.menu) {
    case "ps": return html`<h1 class="stu-h">자기소개서</h1>${warning()}${essayHome(h)}`;
    case "interview": return (isFoHome(h) ? stuAsgPage(sapi, redraw, h.student.name) : null) ?? iqHome(h);
    case "guide": return matPage(ST.menu, isFoHome(h));
    case "exam": return isFoHome(h) ? matPage("guide", true) : matPage(ST.menu);
    default: return helpPage(isFoHome(h));
  }
}

/** 원본 학생 경고 띠(자기소개서 메뉴). 기기 권장은 W-HUB 에 맞게 고침(휴대폰에서도 씀) — 공용 PC 주의는 원본 그대로 */
const warning = () => html`<div class="callout al-in stu-warn" role="note"><b>[기기 권장 및 보안 경고]</b>
  긴 글은 PC 의 크롬(Chrome) 브라우저에서 쓰는 것이 가장 편합니다(휴대폰에서도 쓸 수 있습니다). 공용 PC 사용 후에는 개인 정보 및 합격 전략 노출을 방지하기 위해 반드시 브라우저를 완전히 종료해 주시기 바랍니다.
  이 화면의 주소(링크)는 다른 사람에게 보내지 마세요.</div>`;

/** 원본 표의 한 줄을 칸 이름 · 값으로 쌓아 보인다(휴대폰에서 옆으로 밀지 않게) */
export const rowCard = (cells: [string, TemplateResult | string][], label: string): TemplateResult => html`<div class="card" aria-label=${label}><dl class="stu-kv">
  ${cells.map(([k, v]) => html`<dt>${k}</dt><dd>${v === "" ? html`<span class="note">-</span>` : v}</dd>`)}</dl></div>`;
const stChip = (st: string, pre = "") => (st === "최종제출" ? html`<span class="chip ok">${pre}최종제출</span>` : html`<span class="chip">${pre}${st}</span>`);
/** 최종여부: 학교가 둘이면 학교마다(항목 116 — 최종 제출은 학교마다 따로), 하나면 지금처럼 */
export const chips = (h: Home) => html`${(h.schools?.length ?? 0) > 1 ? h.schools!.map((s) => html`${stChip(s.status ?? h.essay_status, `${s.kind === "gifted" ? "영재학교" : "과학고"} `)} `) : stChip(h.essay_status)}
  ${h.locked ? html` <span class="chip warn">🔒 선생님 잠금</span>` : nothing}`;
