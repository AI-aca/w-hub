// 온라인 진단 평가·채점 화면 시험(diag_exam · diag_admin)이 같이 쓰는 준비. 자료는 모두 지어낸 가상 자료. 영역(bank·scores_diag)은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { API, WEB } from "./urls";

export const WS = "yonsei";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let n = 0;
const key = () => `e2e${Date.now()}k${n++}abc`;

/** 계정: owner 원장 · de 진단 편집 · dv 진단 보기 · dm 진단 관리(이메일 앞 prefix) → 토큰 */
export async function diagAccounts(rq: APIRequestContext, prefix: string): Promise<Record<string, string>> {
  const T: Record<string, string> = { owner: await token(rq, "owner@test.kr", "원장") };
  sql(`update core.workspace_areas set ready = true where area in ('bank', 'scores_diag') and workspace_id = '${WS}'`);
  for (const [u, role] of [["de", "editor"], ["dv", "viewer"], ["dm", "admin"]]) {
    const em = `${prefix}-${u}@test.kr`;
    await token(rq, em, `가상${u}`);
    await apiCall(rq, "userSave", { email: em, name: `가상${u}`, status: "approved", memberships: [{ workspace_id: WS, area: "scores_diag", role, center_ids: null }] }, T.owner, WS);
    T[u] = await token(rq, em, `가상${u}`);
  }
  return T;
}

/** 가상 시험지(문항 넷: 객관형 · 객관형 정답 둘 · 주관형 · 서술형) → { pid, q } */
export async function diagPaper(rq: APIRequestContext, owner: string, name: string, minutes: number): Promise<{ pid: number; q: number[] }> {
  const pid = (await apiCall(rq, "bankPaperSave", { client_key: key(), values: { name, classification: "A", target_grade: "중2", time_limit_min: minutes } }, owner, WS)).id as number;
  const q: number[] = [];
  for (const v of [
    { section: "Listening", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 듣기 질문", choices: ["가상 하나", "가상 둘", "가상 셋"], answer: "2" },
    { section: "Grammar", qtype: "객관형", difficulty: "하", score: 1, title_html: "가상 문법 질문", choices: ["가상 가", "가상 나", "가상 다", "가상 라"], answer: "1,3" },
    { section: "Reading", qtype: "주관형", difficulty: "상", score: 3, title_html: "가상 독해 질문", answer: "apple, (red) car", model_answer: "가상 모범답안" },
    { section: "Writing", qtype: "주관형", difficulty: "최상", score: 4, title_html: "가상 작문 질문", answer: "", model_answer: "가상 작문 모범" },
  ]) {
    const r = await apiCall(rq, "bankQuestionSave", { paper_id: pid, client_key: key(), values: v }, owner, WS);
    q.push(r.questions.find((x: J) => !q.includes(x.id)).id);
  }
  return { pid, q };
}

/** 시험지에 듣기 묶음 하나(qid — 문항 하나 또는 여럿, 최대 max 번, 기본 2) — 가상 소리 파일(ID3 머리만)을 실제 올리기 길로 */
export async function diagAudio(rq: APIRequestContext, owner: string, pid: number, qid: number | number[], max = 2): Promise<number> {
  const snd = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 1]);
  const u = await apiCall(rq, "bankMediaUploadUrl", { paper_id: pid, kind: "audio", mime: "audio/mpeg", size: snd.length }, owner, WS);
  const put = await rq.put(u.url, { data: snd, headers: { "content-type": "audio/mpeg" } });
  if (!put.ok()) throw new Error(`올리기 ${put.status()}`);
  const m = await apiCall(rq, "bankMediaAdd", { paper_id: pid, kind: "audio", path: u.path, file_name: "가상 듣기.mp3" }, owner, WS);
  const b = await apiCall(rq, "bankBundleSave", { paper_id: pid, client_key: key(), values: { title: "가상 듣기 묶음", question_ids: Array.isArray(qid) ? qid : [qid], audio_max_play: max, audio_media_id: m.id } }, owner, WS);
  return b.bundles[0].id as number;
}

/** 입장 코드 발급(진단 편집) → { id, code } */
export async function diagIssue(rq: APIRequestContext, tk: string, pid: number, name: string, cls = ""): Promise<{ id: number; code: string }> {
  const r = await apiCall(rq, "diagSessionIssue", { client_key: key(), paper_id: pid, taker_name: name, grade: "중2", class_name: cls }, tk, WS);
  return { id: r.id, code: r.code };
}

/** 로그인 없는 응시 동작 */
export async function examCall(rq: APIRequestContext, action: string, body: J): Promise<J> {
  return await (await rq.post(API, { headers: { origin: WEB }, data: { action, ...body } })).json();
}

/** 발급 → 시작 → 제출까지(답: 문항 번호 → 글자) */
export async function diagTake(rq: APIRequestContext, tk: string, pid: number, name: string, answers: Record<number, string>, cls = ""): Promise<number> {
  const c = await diagIssue(rq, tk, pid, name, cls);
  const s = await examCall(rq, "diagStart", { code: c.code, name });
  if (!s.session) throw new Error(`diagStart: ${JSON.stringify(s)}`);
  const r = await examCall(rq, "diagSubmit", { session: s.session, answers });
  if (r.ok === false) throw new Error(`diagSubmit: ${r.error}`);
  return c.id;
}

/** 응시 화면에서 쪽을 옮기는 누름: 옮기기 전에 묻는 창(답하지 않은 문항 · 끊기는 듣기)이 뜨면 [옮기기] */
export async function hop(page: Page, to: Locator): Promise<void> {
  await to.click();
  const yes = page.getByTestId("dx-ask-yes");
  if (await yes.count()) await yes.click();
}

/** 응시 화면의 [듣기] → 확인 창 [듣기 시작] */
export async function listen(page: Page): Promise<void> {
  await page.locator(".dx-audio").getByRole("button", { name: "듣기" }).click();
  await page.getByTestId("dx-ask").getByRole("button", { name: "듣기 시작" }).click();
}
