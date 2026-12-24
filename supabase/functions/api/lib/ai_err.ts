// AI(구글)가 돌려준 실패를 선생님이 읽을 수 있는 글로 바꾼다(총괄 결정 12-25 — 실제 AI 확인에서 "API key not valid. …" 가 영어 그대로 나오던 것).
//   까닭마다 글 하나 + 관리자가 고칠 곳 한 줄. 열쇠 · 모델 · 한도 · 시간 · 붐빔이 아니면 '' (부르는 쪽이 원래 글을 그대로 보인다).
//   AI 키와 모델 이름은 서버 설정에 있다(화면에서 고치는 칸 없음 — 입시 · 내신의 'AI 키가 아직 없어 …' 안내와 같은 말).

export const AI_KEY_BAD = "AI 키가 맞지 않아 멈췄습니다. 관리자가 서버 설정의 AI 키를 새로 넣은 뒤 다시 해 주세요.";
export const AI_MODEL_BAD = "AI 모델 이름이 맞지 않아 멈췄습니다. 관리자가 서버 설정의 AI 모델 이름을 고친 뒤 다시 해 주세요.";
export const AI_LIMIT = "AI 사용 한도를 넘어 멈췄습니다. 몇 분 뒤 다시 해 주세요. 계속되면 관리자가 구글 AI 계정의 사용 한도와 결제를 확인해 주세요.";
export const AI_SLOW = "AI 응답이 너무 오래 걸려 멈췄습니다. 다시 해 주세요. 계속되면 쪽을 나누어 올리거나, 관리자가 서버 설정의 AI 모델을 더 빠른 것으로 바꿔 주세요.";
export const AI_BUSY = "AI 서버가 잠시 붐벼 멈췄습니다. 몇 분 뒤 다시 해 주세요. 고칠 곳은 없습니다.";

/** 저장해 둔 실패 글들 가운데 위 다섯 까닭이 있으면 그 글(뒤에 붙은 '(모델 n개 …)' 는 뺌), 없으면 ''. 쪽마다 따로 실패하는 단계(기출 분석 ① · ②)가 까닭을 같이 보일 때 */
export const aiWhy = (errors: string[]): string => [AI_KEY_BAD, AI_MODEL_BAD, AI_LIMIT, AI_SLOW, AI_BUSY].find((m) => errors.some((e) => e.startsWith(m))) ?? "";

export function aiErrKo(status: number, message = ""): string {
  if (status === 401 || status === 403 || (status === 400 && /api[ _]?key/i.test(message))) return AI_KEY_BAD;
  if (status === 404) return AI_MODEL_BAD;
  if (status === 429) return AI_LIMIT;
  if (status === 408 || status === 504) return AI_SLOW;
  if (status === 503) return AI_BUSY;
  return "";
}
