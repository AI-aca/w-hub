// 화면 시험을 시작하기 전에(Playwright globalSetup) 시험 서버가 지금 코드로 떠 있는지 본다.
//   serve.ts 는 띄울 때 읽은 서버 함수 코드의 지문을 /api-print 로 알려 준다(tests/local/api_print.mjs). 지금 코드의 지문과 다르면
//   (띄워 둔 채 가지를 바꿈·병합함) 낡은 서버가 새 서버 동작을 모르고 '알 수 없는 요청'으로 답해 시험이 엉뚱한 곳에서 실패하므로, 시작 전에 멈추고 까닭을 알린다.
//   서버가 아직 안 떠 있으면(받지 못함) 여기서는 멈추지 않는다 — 그때는 시험이 로그인에서 바로 실패해 까닭이 드러난다.
import { apiPrint } from "../local/api_print.mjs";
import { SIGN } from "./urls";

export default async function apiFresh(): Promise<void> {
  const url = SIGN.replace(/\/sign$/, "/api-print");
  let served = "";
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (r.ok) served = (await r.text()).trim();
  } catch { return; }
  if (!served) return;
  const now = apiPrint();
  if (served !== now) {
    throw new Error(`시험 서버(tests/local/serve.ts)가 낡았습니다: 띄울 때의 서버 함수 코드(${served})와 지금 코드(${now})가 다릅니다 — 띄워 둔 채 가지를 바꾸거나 병합했습니다. serve.ts 를 끄고 다시 띄운 뒤 돌려 주세요.`);
  }
}
