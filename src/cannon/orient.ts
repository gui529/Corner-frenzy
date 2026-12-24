const root = document.documentElement;
let landscapePlay = false;

export function setLandscapePlay(on: boolean): void {
  landscapePlay = on;
  syncOrientation();
}

function phonePortrait(): boolean {
  const touch = matchMedia("(pointer: coarse)").matches || matchMedia("(hover: none)").matches;
  const portrait = window.innerHeight > window.innerWidth;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  return touch && portrait && shortSide <= 920;
}

export function forcedLandscape(): boolean {
  return root.classList.contains("force-landscape");
}

export function syncOrientation(): void {
  const force = landscapePlay && phonePortrait();
  const changed = force !== forcedLandscape();
  root.classList.toggle("force-landscape", force);
  if (changed) window.dispatchEvent(new Event("resize"));
}

export function pointerOn(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  if (!forcedLandscape()) {
    const rect = el.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }
  const stage = document.getElementById("app");
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== stage) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return {
    x: clientY - x,
    y: window.innerWidth - clientX - y,
  };
}

export async function lockLandscape(): Promise<void> {
  if (!phonePortrait() && window.innerWidth >= window.innerHeight) {
    try {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      await orientation.lock?.("landscape");
    } catch {
      // Browsers that refuse the lock still get the rotated layout while the phone is upright.
    }
    return;
  }
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
  } catch {
    // Fullscreen is optional. The rotated layout still forces landscape play.
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
    await orientation.lock?.("landscape");
  } catch {
    // iPhone browsers cannot lock orientation, so the page stays rotated instead.
  }
  syncOrientation();
}

export function watchOrientation(): void {
  syncOrientation();
  window.addEventListener("resize", syncOrientation);
  window.addEventListener("orientationchange", syncOrientation);
  window.visualViewport?.addEventListener("resize", syncOrientation);
}
