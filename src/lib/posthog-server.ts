import "server-only";
import { PostHog } from "posthog-node";

let client: PostHog | null = null;
let warned = false;

/** Records an action by a signed-in user. Never throws, so it cannot fail the action. */
export async function captureUserEvent(
  distinctId: string,
  event: string,
  properties: Record<string, unknown> = {},
  sessionId?: string | null,
) {
  try {
    const posthog = getPostHogClient();
    posthog?.capture({
      distinctId,
      event,
      properties: {
        ...properties,
        ...(sessionId ? { $session_id: sessionId } : {}),
      },
    });
    await posthog?.flush();
  } catch {
    /* Analytics is best effort. */
  }
}

/** Returns null when PostHog is not configured. Await `flush()` before a handler returns. */
export function getPostHogClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  if (!token || !host) {
    if (!warned && process.env.NODE_ENV !== "production") {
      warned = true;
      const missing = token
        ? "NEXT_PUBLIC_POSTHOG_HOST"
        : "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN";
      console.warn(
        `${missing} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missing} is configured`,
      );
    }
    return null;
  }
  client ??= new PostHog(token, {
    host,
    flushAt: 1,
    flushInterval: 0,
    requestTimeout: 2000,
    fetchRetryCount: 0,
    enableExceptionAutocapture: true,
  });
  return client;
}
