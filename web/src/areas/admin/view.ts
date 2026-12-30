// 관리(원장): 계정·권한(users.ts) / 센터·학교·강사(org.ts) / 메뉴 켜기·끄기(areas.ts, 12-23) / 같은 학생 확인(merge.ts, 항목 67) / 변경 기록(logs.ts) / 아래 칸 관리 설정(settings.ts — 로고). 이 파일은 왼쪽 화면 목록과 화면 고르기만 맡는다.
import type { TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import type { App, View } from "../../shell/app";
import { unknownScreen } from "../../shell/denied";
import { screenNav } from "../../shell/layout";
import { areasMain, ensureAreas } from "./areas";
import { ensureLogs, logsMain } from "./logs";
import { ensureMerge, mergeMain } from "./merge";
import { ensureOrg, orgMain } from "./org";
import { ensureUsers, openAsked, pendingCount, usersMain } from "./users";
import { ensureAiModels } from "./ai_models";
import { settingsMain } from "./settings";

export function adminView(app: App): View {
  const sub = app.route.parts[0] ?? "users";
  const items = [["users", "계정·권한", "shield"], ["org", "센터·학교·선생님", "building"], ["areas", "메뉴 켜기·끄기", "grid"], ["merge", "같은 학생 확인", "users"], ["logs", "바뀐 내역", "history"]];
  const pending = pendingCount();
  // 왼쪽 = 화면 목록 5개 + 아래 칸 '관리 설정'(다른 메뉴의 'OO 설정'과 같은 자리). 원장 계정만 이 메뉴가 보임
  const side = screenNav([{ items: items.map(([k, n, ic]) => ({ href: href(app.ws, "admin", k), label: n, icon: ic, on: k === sub, badge: k === "users" ? pending : "" })) }],
    { label: "관리 화면", bottom: [{ href: href(app.ws, "admin", "settings"), label: "관리 설정", icon: "gear", on: sub === "settings" }] });
  // 없는 하위 주소(#/…/admin/xyz)를 말없이 계정 화면으로 보이지 않는다(검수 R-16) — 판정은 shell/denied.ts unknownScreen 하나로
  const missing = unknownScreen("관리", sub, [...items.map(([k]) => k), "settings"], { href: href(app.ws, "admin", "users"), label: "계정·권한으로 가기" });
  if (missing) return { side, main: missing };
  let main: TemplateResult;
  if (sub === "org") { ensureOrg(app); main = orgMain(app); }
  // 검색·종류·작업공간·기간은 조건 줄에서 고르고 주소(?q=&k=&w=&from=&to=)에 남는다(새로 열어도 그대로, 미리 훑기 ⑨)
  else if (sub === "logs") { ensureLogs(app); main = logsMain(app); }
  else if (sub === "areas") { ensureAreas(app); main = areasMain(app); }
  else if (sub === "merge") { ensureMerge(app); main = mergeMain(app); }
  else if (sub === "settings") { ensureAiModels(app); main = settingsMain(app); }
  else { ensureUsers(app); openAsked(app); main = usersMain(app); }
  return { side, main };
}
