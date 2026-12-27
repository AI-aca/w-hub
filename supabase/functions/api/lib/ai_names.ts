// 지금 부를 수 있는 AI 모델 이름(관리 › AI 기능별 모델의 이름 확인). 읽기 조회 하나 — 학생 자료 · 지시문은 보내지 않는다.
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** 이 키로 지금 부를 수 있는 모델 이름(구글 목록 조회 — 목록을 코드에 두지 않음). 키가 없거나 조회가 안 되면 null */
export async function modelsNow(key: string): Promise<string[] | null> {
  if (!key) return null;
  try {
    const out: string[] = [];
    let page = "";
    for (let i = 0; i < 5; i++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
        { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return null;
      const d = obj(await res.json());
      for (const m of arr(d.models)) if (arr(obj(m).supportedGenerationMethods).includes("generateContent")) out.push(String(obj(m).name ?? "").replace(/^models\//, ""));
      page = String(d.nextPageToken ?? "");
      if (!page) break;
    }
    return out.length ? out : null;
  } catch { return null; }
}
