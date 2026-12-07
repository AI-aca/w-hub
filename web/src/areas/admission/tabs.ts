// 입시 › 생기부 진단 위쪽 탭: 학생 목록 · 일괄 업로드·진단(입력 이상) · 합격 사례(관리, 6-6) · 입학요강·기출(모두, 6-8) · 설정(관리) · 사용 안내. 6-5.
// 원본 생기부분석 왼쪽 메뉴(초기 화면·생기부 일괄 업로드·설정·사용 안내 — 일괄·설정은 관리자만 보임)를 W-HUB 탭 모양으로.
import "./tabs.css";
import { href } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";

export type AdmTab = "list" | "bulk" | "exemplars" | "materials" | "settings" | "guide";
/** 학생 번호 자리(#/<작업공간>/admission/<여기>)에 오는 화면 이름 */
export const PAGES = new Set<string>(["bulk", "exemplars", "materials", "settings", "guide"]);

export function areaTabs(app: App): { key: AdmTab; label: string; href: string }[] {
  return [
    { key: "list" as const, label: "학생 목록", href: href(app.ws, "admission") },
    ...(can(app, "admission", "editor") ? [{ key: "bulk" as const, label: "일괄 업로드·진단", href: href(app.ws, "admission", "bulk") }] : []),
    ...(can(app, "admission", "admin") ? [{ key: "exemplars" as const, label: "합격 사례", href: href(app.ws, "admission", "exemplars") }] : []),
    { key: "materials" as const, label: "입학요강·기출", href: href(app.ws, "admission", "materials") },
    ...(can(app, "admission", "admin") ? [{ key: "settings" as const, label: "설정", href: href(app.ws, "admission", "settings") }] : []),
    { key: "guide" as const, label: "사용 안내", href: href(app.ws, "admission", "guide") },
  ];
}
