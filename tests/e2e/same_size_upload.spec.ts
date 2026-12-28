// 같은 요청 합치기(shared/core/api.ts)의 규칙: 올릴 자리를 묻는 요청은 내용이 똑같아도 합치지 않는다(틀118), 읽기는 작업공간을 적어 보냈든 저절로 붙었든 하나로 합친다(틀116).
//   크기가 똑같은 두 파일을 함께 올리면 한 자리를 나눠 받아 한 파일이 저장되지 않던 것. 그 일이 나던 화면(합격 사례 올리기 구역)은 뺐으므로 화면 대신 api.ts 를 그대로 묶어 브라우저에서 부른다.
//   서버는 가짜 응답(요청마다 새 자리). 자료는 모두 지어낸 가상 자료.
import { expect, test } from "@playwright/test";
import { build } from "esbuild";

const CORE = `${import.meta.dirname}/../../web/src/shared/core`, FAKE = "http://127.0.0.1:1/fake-api";
type J = Record<string, unknown>;

test("크기가 똑같은 두 파일의 올릴 자리는 따로 묻고, 같은 목록 읽기는 한 번만 보냄", async ({ page }) => {
  const js = (await build({ stdin: { contents: 'export { api } from "./api"; export { setCurrentWs } from "./ws";', resolveDir: CORE, loader: "ts" }, bundle: true, write: false, format: "iife", globalName: "WAPI",
    define: { "import.meta.env": JSON.stringify({ VITE_API_URL: FAKE }) }, loader: { ".css": "empty", ".svg": "empty", ".png": "empty" } })).outputFiles[0].text;
  const sent: J[] = [];
  await page.route(FAKE, async (r) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    const n = sent.push(r.request().postDataJSON() as J);
    await new Promise((ok) => setTimeout(ok, 300)); // 답을 기다리는 동안 둘째 요청이 나가게
    return r.fulfill({ headers, json: { ok: true, path: `가상/${n}.pdf` } });
  });
  await page.route("http://127.0.0.1:1/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html lang=ko><body><main></main></body></html>" }));
  await page.goto("http://127.0.0.1:1/"); await page.addScriptTag({ content: js });
  const run = (calls: [string, J][]) => page.evaluate(async (cs) => {
    const w = (globalThis as unknown as { WAPI: { api: (a: string, b: object) => Promise<{ path: string }>; setCurrentWs: (x: string) => void } }).WAPI;
    w.setCurrentWs("weiz");
    return (await Promise.all(cs.map(([a, b]) => w.api(a, b)))).map((x) => x.path);
  }, calls);
  for (const a of ["admExUploadUrl", "admUploadUrl", "admMatUploadUrl", "bankMediaUploadUrl"]) {
    sent.length = 0;
    const got = await run([[a, { size: 1000 }], [a, { size: 1000 }]]);
    expect(new Set(got).size, `${a}: 서로 다른 자리`).toBe(2); expect(sent.length).toBe(2);
  }
  sent.length = 0;
  await run([["admList", { include_done: false }], ["admList", { ws: "weiz", include_done: false }]]);
  expect(sent.length, "작업공간을 적은 것과 저절로 붙은 것은 같은 요청").toBe(1);
  sent.length = 0;
  await run([["admList", { include_done: false }], ["admList", { ws: "yonsei", include_done: false }]]);
  expect(sent.length, "작업공간이 다르면 따로").toBe(2);
});
