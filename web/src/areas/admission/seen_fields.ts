// 고치기 창을 연 뒤 다른 분이 같은 줄을 바꿨을 때(서버 409 conflict): 안 고친 칸은 새 값으로 바꾸고, 내가 고친 칸은 그대로 두고 다른 분이 넣은 값을 적어 준다.
//   쓰는 법: 창을 열 때 base(그때의 값)를 적어 두고 저장할 때 seen 으로 함께 보낸다 → 409 면 목록을 다시 받아 takeNew → 사람이 확인하고 [저장]을 다시 누른다.
export function takeNew<K extends string>(f: Record<NoInfer<K>, string>, base: Record<NoInfer<K>, string>, now: Record<NoInfer<K>, string> | undefined, ko: Record<K, string>, show: (k: NoInfer<K>, v: string) => string = (_k, v) => v): string {
  if (!now) return "이 파일이 목록에 없습니다. 창을 닫고 목록을 확인하세요.";
  const both: string[] = [];
  for (const k of Object.keys(ko) as K[]) {
    if (now[k] === base[k]) continue;
    if (f[k] === base[k] || f[k] === now[k]) f[k] = now[k]; else both.push(`다른 분이 넣은 ${ko[k]}: ${show(k, now[k]) || "(빈칸)"}`);
    base[k] = now[k];
  }
  return ["고치지 않은 칸은 새 값으로 바꿨습니다. 확인한 뒤 다시 저장하세요.", ...both].join(" ");
}
