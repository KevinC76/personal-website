import "server-only";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from "@opentelemetry/sdk-logs";
import { after } from "next/server";

const severity = {
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

let provider: LoggerProvider | null = null;
let warned = false;

function getLoggerProvider(): LoggerProvider | null {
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
  // Not registered globally: only lines written through logToPostHog are sent.
  provider ??= new LoggerProvider({
    resource: resourceFromAttributes({ "service.name": "portfolio" }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host.replace(/\/+$/, "")}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          timeoutMillis: 2000,
        }),
      }),
    ],
  });
  return provider;
}

/**
 * Sends one server log line to PostHog Logs. Call it while handling a request.
 * Never throws, and sends after the response so the request does not wait.
 * Never pass names, emails, letter contents or raw error messages.
 */
export function logToPostHog(
  level: keyof typeof severity,
  body: string,
  attributes: Record<string, string | number | boolean> = {},
) {
  try {
    const logs = getLoggerProvider();
    if (!logs) return;
    logs.getLogger("portfolio").emit({
      severityNumber: severity[level],
      severityText: level.toUpperCase(),
      body,
      attributes,
    });
    after(() => logs.forceFlush().catch(() => {}));
  } catch {
    /* Logging is best effort. */
  }
}
