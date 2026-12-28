import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Creating the client also captures uncaught exceptions and unhandled rejections.
  const { getPostHogClient } = await import("@/lib/posthog-server");
  getPostHogClient();
}

/** Errors thrown by Server Components, route handlers, server actions and the proxy. */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getPostHogClient } = await import("@/lib/posthog-server");
  // The route pattern only: request.path can carry query strings such as auth codes.
  await getPostHogClient()
    ?.captureExceptionImmediate(error, {
      properties: {
        method: request.method,
        route_path: context.routePath,
        route_type: context.routeType,
      },
    })
    .catch(() => {});
};
