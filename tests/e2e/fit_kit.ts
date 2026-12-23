// 화면 재기(아래 잘림 · 겹친 굴림 · 표 가로 넘침 · 창 잘림). 부르는 곳: fit_sweep(사이트 전체 훑기) · wsb_teacher_day_walk2(하루 걷기). 이름의 뜻은 fit_sweep 머리글.
import type { Page } from "@playwright/test";

/** 지금 화면을 잰다(본문 맨 위에서 한 번, 맨 아래까지 굴린 뒤 한 번) */
export async function measure(page: Page): Promise<{ hits: string[]; detail: string[] }> {
  return await page.evaluate(() => {
    const hits = new Set<string>(), detail: string[] = [];
    const vh = innerHeight, c = document.querySelector("main.main>.content") as HTMLElement | null;
    const name = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${[...e.classList].slice(0, 3).map((x) => "." + x).join("")}${e.getAttribute("aria-label") ? `[${e.getAttribute("aria-label")}]` : ""}`;
    const shown = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const doc = document.scrollingElement!;
    if (doc.scrollHeight - vh > 2) { hits.add("문서굴림"); detail.push(`문서 ${doc.scrollHeight}/${vh}`); }
    const cScroll = c ? c.scrollHeight - c.clientHeight : 0;
    // 안쪽 굴림 상자: 세로로 굴러가는 것(글 칸 포함). 높이 40 아래 · 숨은 것은 뺌
    const inner = c ? [...c.querySelectorAll<HTMLElement>("*")].filter((e) => {
      const cs = getComputedStyle(e);
      return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 40 && shown(e);
    }) : [];
    if (cScroll > 2 && inner.length) { hits.add("겹친굴림"); detail.push(`본문 +${cScroll} · 안쪽 ${inner.slice(0, 4).map((e) => `${name(e)}(+${e.scrollHeight - e.clientHeight})`).join(", ")}`); }
    // 머리의 주된 단추가 제목 줄 아래로
    const pri = document.querySelector(".head .hrow .btn.pri"), ti = document.querySelector(".head .hrow>.title");
    if (pri && ti && shown(pri) && pri.getBoundingClientRect().top >= ti.getBoundingClientRect().bottom - 2) { hits.add("단추둘째줄"); detail.push(`주된 단추 ${(pri as HTMLElement).innerText.trim()}`); }
    // 표 가로 넘침
    for (const t of c ? [...c.querySelectorAll<HTMLElement>(".tbox, .gridwrap")] : []) {
      if (shown(t) && t.scrollWidth - t.clientWidth > 2) { hits.add("표가로넘침"); detail.push(`표 ${name(t.querySelector("table") ?? t)} ${t.scrollWidth}/${t.clientWidth}`); }
    }
    // 본문을 끝까지 내린 뒤: 붙박이 칸의 아래 끝
    if (c) c.scrollTop = c.scrollHeight;
    for (const e of [...document.querySelectorAll<HTMLElement>("main.main *, .side *")]) {
      const p = getComputedStyle(e).position;
      if ((p === "sticky" || p === "fixed") && shown(e) && e.getBoundingClientRect().bottom > vh + 1 && e.getBoundingClientRect().height > 60) {
        hits.add("붙박이잘림"); detail.push(`붙박이 ${name(e)} 아래 ${Math.round(e.getBoundingClientRect().bottom)}/${vh}`);
      }
    }
    if (c) c.scrollTop = 0;
    return { hits: [...hits], detail };
  });
}

/** 연 창을 잰다 */
export async function measureDialog(page: Page): Promise<{ hits: string[]; detail: string[] }> {
  return await page.evaluate(() => {
    const hits: string[] = [], detail: string[] = [], vh = innerHeight;
    const d = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].pop();
    if (!d) return { hits, detail };
    const r = d.getBoundingClientRect(), nm = d.querySelector(".dh h2")?.textContent?.trim() ?? "";
    if (r.bottom > vh + 1 || r.top < -1) { hits.push("창잘림"); detail.push(`창 ${nm} ${Math.round(r.top)}~${Math.round(r.bottom)}/${vh}`); }
    const f = d.querySelector(".df");
    if (f && f.getBoundingClientRect().bottom > vh + 1) { hits.push("창잘림"); detail.push(`창 ${nm} 아래 단추 줄이 창 밖`); }
    const db = d.querySelector<HTMLElement>(".db");
    if (db && db.scrollHeight - db.clientHeight > 2) {
      const inner = [...db.querySelectorAll<HTMLElement>("*")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 40);
      if (inner.length) { hits.push("창겹친굴림"); detail.push(`창 ${nm} 본문 +${db.scrollHeight - db.clientHeight} · 안쪽 ${inner.slice(0, 3).map((e) => e.className || e.tagName).join(", ")}`); }
    }
    return { hits, detail };
  });
}
