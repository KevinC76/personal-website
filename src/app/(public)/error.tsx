"use client";
import posthog from "posthog-js";
import { useEffect } from "react";

export default function ErrorPage({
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
      <p className="eyebrow">Edition unavailable</p>
      <h1 className="section-title my-6">The press will be back shortly.</h1>
      <p className="mb-8">
        The published portfolio could not be loaded. Please try again in a
        moment.
      </p>
      <button className="ink-button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
