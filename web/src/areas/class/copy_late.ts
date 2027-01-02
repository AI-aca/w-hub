// 누른 뒤 서버에서 새 글을 받아 복사하는 단추([처리할 것 복사] · 보낸 날 적기의 [번호 복사] · [글 복사])의 복사(목록 139번).
//   사파리는 누른 그 순간에 시작하지 않은 복사를 막는다 → 누른 자리에서 복사를 먼저 시작하고 글은 온 뒤에 채운다(ClipboardItem).
//   그 길이 없거나 막힌 브라우저는 전처럼 글이 온 뒤에 복사한다.

/** get 이 글을 주면 복사한다. 결과: true = 복사함, false = 브라우저가 막음, null = get 이 글을 주지 않음(복사하지 않음 — 알림은 get 쪽에서). get 이 던지면 복사하지 않고 그대로 던진다.
 *  누른 그 자리에서(기다리는 것 없이) 불러야 한다 */
export async function copyLate(get: () => Promise<string | null>): Promise<boolean | null> {
  const text = get();
  let put: Promise<void> | null = null;
  try {
    const blob = text.then((t) => { if (t === null) throw new Error("복사할 글 없음"); return new Blob([t], { type: "text/plain" }); });
    blob.catch(() => {}); // 글이 오지 않으면 시작한 복사도 그만두고, 앞서 복사해 둔 것이 남는다
    put = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    put.catch(() => {});
  } catch { /* 이 길이 없는 브라우저 */ }
  const t = await text;
  if (t === null) return null;
  if (put && await put.then(() => true, () => false)) return true;
  return await Promise.resolve().then(() => navigator.clipboard.writeText(t)).then(() => true, () => false);
}
