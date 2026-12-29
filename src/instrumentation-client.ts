import posthog from "posthog-js";
import { isAdminPath } from "@/lib/admin-path";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

if (token && host) {
  posthog.init(token, {
    // Same-origin proxy set up in next.config.ts.
    api_host: "/ingest",
    ui_host: host.replace(".i.posthog.com", ".posthog.com"),
    defaults: "2026-08-30",
    capture_exceptions: true,
    // Session replay is for public pages only: /admin shows unpublished drafts.
    disable_session_recording: isAdminPath(window.location.pathname),
    // Adds the distinct id and session id headers to same-origin requests.
    tracing_headers: [window.location.hostname],
    debug: process.env.NODE_ENV === "development",
  });
} else if (process.env.NODE_ENV === "development") {
  const missing = token
    ? "NEXT_PUBLIC_POSTHOG_HOST"
    : "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN";
  console.error(
    `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`,
  );
}

/** Stops the recording before an admin page appears. The next full page load may record again. */
export function onRouterTransitionStart(url: string) {
  if (token && host && isAdminPath(new URL(url, window.location.href).pathname))
    posthog.stopSessionRecording();
}
