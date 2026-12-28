"use client";
import NextError from "next/error";
import posthog from "posthog-js";
import { useEffect } from "react";

/** Catches errors thrown by the root layout, which the other error pages cannot. */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    // Errors with a digest came from the server and are captured in instrumentation.ts.
    if (!error.digest) posthog.captureException(error);
  }, [error]);
  return (
    <html lang="en">
      <body>
        <NextError statusCode={0} />
      </body>
    </html>
  );
}
