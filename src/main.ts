// Progressive enhancement only: every page is complete HTML without this file.

type Theme = "light" | "dark";

interface HtmxLike {
  config: { globalViewTransitions: boolean; scrollIntoViewOnBoost: boolean };
}

declare global {
  interface Window {
    htmx?: HtmxLike;
    holakoReady?: boolean;
  }
}

// head-support can re-insert this script after a rebuild; run once only.
if (!window.holakoReady) {
  window.holakoReady = true;
  init();
}

function init(): void {
  const root = document.documentElement;
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function currentTheme(): Theme {
    const set = root.dataset.theme;
    if (set === "light" || set === "dark") return set;
    return darkQuery.matches ? "dark" : "light";
  }

  function labelToggles(): void {
    const dark = String(currentTheme() === "dark");
    for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]")) {
      btn.setAttribute("aria-pressed", dark);
    }
  }

  function setTheme(theme: Theme): void {
    root.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
    labelToggles();
  }

  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    if (target?.closest("[data-theme-toggle]")) {
      setTheme(currentTheme() === "dark" ? "light" : "dark");
    }
  });

  darkQuery.addEventListener("change", labelToggles);

  // Same-page anchors like "/#now" when already on "/": scroll, don't refetch.
  document.addEventListener("htmx:confirm", (event) => {
    const elt = (event as CustomEvent<{ elt: Element }>).detail.elt;
    if (!(elt instanceof HTMLAnchorElement) || !elt.hash) return;
    if (elt.pathname === location.pathname && elt.origin === location.origin) {
      event.preventDefault();
      location.hash = elt.hash;
      focusTarget(elt.hash);
    }
  });

  function focusTarget(hash: string): void {
    const section = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    const heading = section?.querySelector<HTMLElement>("h1, h2") ?? document.querySelector<HTMLElement>("main h1, h1");
    const el = heading ?? document.getElementById("main");
    if (!el) return;
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: Boolean(section) });
    section?.scrollIntoView({ block: "start" });
  }

  // After a boosted page swap, move focus to the new page's heading so
  // screen readers announce the change, and honour a #hash in the URL.
  document.addEventListener("htmx:afterSettle", (event) => {
    const detail = (event as CustomEvent<{ boosted?: boolean }>).detail;
    if (!detail.boosted) return;
    labelToggles();
    focusTarget(location.hash);
  });

  function configureHtmx(): void {
    if (!window.htmx) return;
    window.htmx.config.globalViewTransitions = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.htmx.config.scrollIntoViewOnBoost = true;
  }

  // Analytics never competes with the page: load it once the page is idle.
  function loadAnalytics(): void {
    const script = document.createElement("script");
    script.src = "https://pl.holako.dev/js/script.js";
    script.dataset.domain = "holako.dev";
    script.defer = true;
    document.head.append(script);
  }

  function whenIdle(fn: () => void): void {
    if ("requestIdleCallback" in window) window.requestIdleCallback(fn, { timeout: 4000 });
    else setTimeout(fn, 1500);
  }

  if (location.hostname.endsWith("holako.dev")) {
    if (document.readyState === "complete") whenIdle(loadAnalytics);
    else window.addEventListener("load", () => whenIdle(loadAnalytics), { once: true });
  }

  configureHtmx();
  labelToggles();
}

export {};
