import { inject, pageview } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { dev } from "$app/env";
import { page } from "$app/state";

/** Leaves out the page behind the link of a customer, because its address opens the order. */
export function withoutOrderLinks<T extends { url: string }>(event: T): T | null {
  return new URL(event.url, "https://localhost").pathname.startsWith("/order/status") ? null : event;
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
      { ...shared, mode: dev ? "development" : "production", disableAutoTrack: true, beforeSend: withoutOrderLinks },
      config
    );
    speed = injectSpeedInsights({ ...shared, beforeSend: withoutOrderLinks }, config);
  });

  $effect(() => {
    const route = page.route.id;
    if (!route) return;
    pageview({ route, path: page.url.pathname });
    speed?.setRoute(route);
  });
}
