"use client";
import posthog from "posthog-js";
import { useEffect } from "react";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Errors with a digest came from the server and are captured in instrumentation.ts.
    if (!error.digest) posthog.captureException(error);
  }, [error]);
  return (
    <main className="site-width py-24">
      <h1 className="section-title">The editorial office is unavailable.</h1>
      <p className="my-6">
        Check your connection and cloud setup, then try again. No content has
        been published by this page.
      </p>
      <button className="ink-button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
