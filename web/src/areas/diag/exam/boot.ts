// 고정 PC 응시 화면 부팅 — 주소 `?diag=1` 이면 main.ts boot 첫머리가 여기로 보낸다(설계 Dg8 3-3).
//   선생님 화면(구글 로그인·whub_token·위 띠·해시 주소)을 전혀 그리지 않는다. 입장 코드는 주소에 넣지 않는다(학생이 화면에서 넣음).
//   [시험 시작]을 누르면 이 PC 의 선생님 로그인을 푼다(로그아웃 + whub_token·구글 로그인 지우기) — 학생이 주소에서 ?diag=1 을 지워도 선생님 화면이 열리지 않게.
//   머리: 작업공간 B 의 출력물 로고(core.brand_assets 'doc', 로그인 없이 받는 brandGet). 없으면 글자.
import { api, token } from "../../../shared/core/api";
import { loadBrand, logosOf, onBrand } from "../../../shared/core/brand";
import { googleSignOut } from "../../../shared/core/google";
import { diagClient } from "./client";
import { mountDiagExam } from "./exam";

/** 주소가 고정 PC 응시 화면인지(`?diag=1`) */
export const diagModeInUrl = (): boolean => new URLSearchParams(location.search).get("diag") === "1";

/** 로고를 쓰는 작업공간(진단은 작업공간 B 에만 있다 — 화면에 보이는 이름은 서버 로고 그림으로만) */
const DIAG_WS = "yonsei";

/** 이 PC 의 선생님 로그인 풀기(로그인이 없으면 아무것도 안 함). 서버 로그아웃이 실패해도 이 PC 의 값은 지운다 */
export async function signOutTeacher(): Promise<void> {
  if (!token.get()) return;
  try { await api("logout"); } catch { /* 연결이 끊겨도 이 PC 의 로그인은 지운다 */ }
  token.clear(); googleSignOut();
}

export function diagBoot(root: HTMLElement): void {
  document.title = "W-HUB 온라인 진단";
  document.body.classList.add("dx-page");
  const logo = () => logosOf("doc").find((l) => l.ws === DIAG_WS)?.url ?? "";
  const h = mountDiagExam(root, diagClient, { logo, beforeStart: signOutTeacher });
  void loadBrand();
  onBrand(() => h.redraw());
}
