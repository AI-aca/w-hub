// 진단 결과표의 [조언 다시 만들기] — 시작 · 진행 확인 · 다른 분이 먼저 만들었을 때. 화면은 report.ts
import { api, ApiError } from "../../shared/core/api";
import { failHandled } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, every, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { Job } from "./state";

/** report.ts 가 들고 있는 지금 결과표. key = 진단 번호/종류 */
export interface Shown { key: string; data: { diagnosis: { advice_sum?: string } } | null; busy: string; stop: (() => void) | null }

/** 조언 다시 만들기(관리, 원본 reAdv2): 확인 → 작업 시작 → 3초마다 진행 확인 → 끝나면 진단 결과표를 새로 읽음 */
export async function redoAdvice(app: App, did: number, R: Shown, load: (did: number, mode: string) => Promise<void>): Promise<void> {
  if (R.busy) return;
  const seen = R.data?.diagnosis.advice_sum; // 묻기 전에 보고 있던 조언
  if (!(await ask("조언 다시 만들기", "조언(보완 방법·실행 계획)만 새로 만듭니다. 점수는 바뀌지 않습니다.", "다시 만들기"))) return;
  if (R.busy) return;
  const key = R.key;
  // 보내기 전에 바쁨을 켠다(응답을 기다리는 동안 다시 누르면 같은 작업이 두 번 시작됨). 시작하지 못했으면 finally 에서 끈다
  R.busy = "만드는 중… (몇 분 걸릴 수 있습니다)"; app.redraw();
  let started = false;
  try {
    const { job_id } = await api<{ job_id: string }>("admAdviceRedo", { diagnosis_id: did, seen });
    if (R.key !== key) return; // 그사이 다른 결과표로 옮김(바쁨은 load 가 이미 비움)
    started = true;
    R.stop = every(3000, async () => {
      if (R.key !== key) return false;
      const j = (await api<{ job: Job }>("admJobGet", { job_id })).job;
      if (j.status === "done" || j.status === "failed" || j.status === "stopped") {
        R.busy = ""; R.stop = null;
        if (j.status === "done") toast(j.message, "ok"); else toast(j.error || j.message, "bad");
        const [d, m] = key.split("/");
        await load(Number(d), m!);
        return false;
      }
      return true;
    });
  } catch (e) {
    // 그사이 다른 분이 새로 만듦: 시작하지 않고 그 조언을 보인다. 읽어 보고 다시 누르면 전처럼 묻고 만든다
    if (e instanceof ApiError && e.code === "advice_changed" && R.key === key) {
      failHandled("admAdviceRedo"); // 아래 알림이 까닭과 다음에 할 일을 말한다(위 띠로 또 알리지 않게)
      const say = saidAs("그사이 다른 분이 이 조언을 새로 만들어, 다시 만들지 않고 새 조언을 불러왔습니다. 읽어 본 뒤에도 다시 만들려면 한 번 더 누르세요.", { why: errMsg(e) }), [d, m] = key.split("/");
      await load(Number(d), m!); toast(say, "bad");
    } else toast(errMsg(e), "bad");
  } finally {
    if (!started && R.key === key) { R.busy = ""; app.redraw(); }
  }
}
