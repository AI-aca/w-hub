/** 창 본문(.db)이 아래로 더 있으면 창에 data-below 를 단다(app.css — 아래 줄 위 그늘 · '아래에 더 있습니다'). 끝까지 내리면 뗀다 */
export function watchBelow(d: HTMLElement): { look: () => void; stop: () => void } {
  let db: HTMLElement | null = null, frame = 0;
  const set = () => { frame = 0; d.toggleAttribute("data-below", !!db && db.scrollHeight - db.clientHeight - db.scrollTop > 8); };
  const later = () => { if (!frame) frame = requestAnimationFrame(set); };
  const size = typeof ResizeObserver === "function" ? new ResizeObserver(later) : null;
  const look = () => {
    const now = d.querySelector<HTMLElement>(":scope>.db");
    if (now !== db) { db?.removeEventListener("scroll", later); db = now; db?.addEventListener("scroll", later, { passive: true }); }
    size?.disconnect();
    if (db) for (const e of [db, ...db.children]) size?.observe(e);
    later();
  };
  return { look, stop: () => { size?.disconnect(); cancelAnimationFrame(frame); } };
}
