// 입시 왼쪽 화면 목록(docs/화면_기준.md 3-0): 학생 현황 · 생기부 · 자소서 · 면접(12-14) · 일괄 업로드·진단(입력 이상) · 합격 사례(관리, 6-6) · 입학요강·기출(모두, 6-8) · 입시 설정(관리) · 사용 안내. 6-5.
// 원본 생기부분석 왼쪽 메뉴(초기 화면·생기부 일괄 업로드·설정·사용 안내 — 일괄·설정은 관리자만 보임)와 같은 자리.
import "./tabs.css";
import type { TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { screenNav } from "../../shell/layout";

export type AdmTab = "list" | "record" | "essays" | "interviews" | "bulk" | "exemplars" | "mock" | "materials" | "settings" | "guide";
/** 학생 번호 자리(#/<작업공간>/admission/<여기>)에 오는 화면 이름 */
export const PAGES = new Set<string>(["bulk", "exemplars", "mock", "materials", "settings", "guide"]);
/** 일 기준 학생 목록(원장님 12-14: 입시 왼쪽에 생기부·자소서·면접이 보이게) — 학생 현황 목록을 그 보기로 고정해 연다(표 보기 줄 없음) */
export const LIST_PAGES: Record<string, { view: "diag" | "essay" | "iq"; label: string }> = {
  record: { view: "diag", label: "생기부" }, essays: { view: "essay", label: "자소서" }, interviews: { view: "iq", label: "면접" },
};
const work = (app: App) => Object.entries(LIST_PAGES).map(([k, v]) => ({ key: k as AdmTab, label: v.label, icon: "doc", href: href(app.ws, "admission", k) }));

export function admScreens(app: App): { key: AdmTab; label: string; icon: string; href: string }[] {
  // 작업공간 B(외고·국제고, 7단계): 학생 현황 · 생기부 · 자소서 · 면접 · 모의면접 일정(입력 이상) · 입학요강(기출 없음) · 입시 설정(관리) · 사용 안내. 일괄 진단·합격 사례는 없음(54번 E-12)
  if (app.ws === "yonsei") return [
    { key: "list" as const, label: "학생 현황", icon: "users", href: href(app.ws, "admission") },
    ...work(app),
    ...(can(app, "admission", "editor") ? [{ key: "mock" as const, label: "모의면접 일정", icon: "list", href: href(app.ws, "admission", "mock") }] : []),
    { key: "materials" as const, label: "입학요강", icon: "doc", href: href(app.ws, "admission", "materials") },
    ...(can(app, "admission", "admin") ? [{ key: "settings" as const, label: "입시 설정", icon: "gear", href: href(app.ws, "admission", "settings") }] : []),
    { key: "guide" as const, label: "사용 안내", icon: "doc", href: href(app.ws, "admission", "guide") },
  ];
  return [
    { key: "list" as const, label: "학생 현황", icon: "users", href: href(app.ws, "admission") },
    ...work(app),
    ...(can(app, "admission", "editor") ? [{ key: "bulk" as const, label: "일괄 업로드·진단", icon: "doc", href: href(app.ws, "admission", "bulk") }] : []),
    ...(can(app, "admission", "admin") ? [{ key: "exemplars" as const, label: "합격 사례", icon: "target", href: href(app.ws, "admission", "exemplars") }] : []),
    { key: "materials" as const, label: "입학요강·기출", icon: "list", href: href(app.ws, "admission", "materials") },
    ...(can(app, "admission", "admin") ? [{ key: "settings" as const, label: "입시 설정", icon: "gear", href: href(app.ws, "admission", "settings") }] : []),
    { key: "guide" as const, label: "사용 안내", icon: "doc", href: href(app.ws, "admission", "guide") },
  ];
}
/** 왼쪽 = 화면 목록(on = 지금 화면) */
export const admNav = (app: App, on: string, listHref?: string): TemplateResult =>
  screenNav([{ items: admScreens(app).map((s) => ({ href: s.key === "list" && listHref ? listHref : s.href, label: s.label, icon: s.icon, on: s.key === on })) }], { label: "입시 화면" });
