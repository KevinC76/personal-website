"use client";
import posthog from "posthog-js";
import type { ComponentProps } from "react";

/** An outbound link that records a PostHog event when followed. */
export default function TrackedLink({
  event,
  properties,
  onClick,
  ...props
}: ComponentProps<"a"> & {
  event:
    | "cv_link_clicked"
    | "project_site_clicked"
    | "project_repository_clicked"
    | "social_link_clicked";
  properties?: Record<string, string>;
}) {
  return (
    <a
      {...props}
      onClick={(e) => {
        // The owner checking a draft in the private preview is not a visit.
        if (!location.pathname.startsWith("/admin"))
          posthog.capture(event, properties);
        onClick?.(e);
      }}
    />
  );
}
