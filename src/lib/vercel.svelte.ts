import { inject, pageview } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { dev } from "$app/env";
import { page } from "$app/state";

/** Leaves out the pages that open with a key in their address: an order, and signing in. */
export function withoutPrivateLinks<T extends { url: string }>(event: T): T | null {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- only read here
  const { pathname } = new URL(event.url, "https://localhost");
  return /^\/(order\/status|login)(\/|$)/.test(pathname) ? null : event;
}

/**
 * Starts Vercel Web Analytics and Speed Insights. Call it while the root layout is created.
 * Their own SvelteKit entry points still import `$app/stores`, which SvelteKit 3 removed.
 */
export function measureVisits(): void {
  const env = import.meta.env;
  const shared = { framework: "sveltekit", basePath: env.VITE_VERCEL_OBSERVABILITY_BASEPATH };
  const config = env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG;
  let speed: ReturnType<typeof injectSpeedInsights> = null;

  $effect(() => {
    inject(
      { ...shared, mode: dev ? "development" : "production", disableAutoTrack: true, beforeSend: withoutPrivateLinks },
      config
    );
    speed = injectSpeedInsights({ ...shared, beforeSend: withoutPrivateLinks }, config);
  });

  $effect(() => {
    const route = page.route.id;
    if (!route) return;
    pageview({ route, path: page.url.pathname });
    speed?.setRoute(route);
  });
}
