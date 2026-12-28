export const go = (h: string): void => { location.hash = h; };
export function onlyHere(): (move?: () => void) => boolean { const h = location.hash; return (move) => { const ok = location.hash === h; if (ok) move?.(); return ok; }; }
