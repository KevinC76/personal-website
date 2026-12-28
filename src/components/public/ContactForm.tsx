"use client";
import { useState } from "react";
import posthog from "posthog-js";
import type { PortfolioContent } from "@/lib/content/schema";
import { sendLetter } from "@/lib/letter";
export default function ContactForm({
  content,
  disabled = false,
}: {
  content: PortfolioContent["contact"];
  disabled?: boolean;
}) {
  const [status, setStatus] = useState<
    "idle" | "sending" | "success" | "error"
  >("idle");
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || status === "sending") return;
    const form = event.currentTarget;
    setStatus("sending");
    setError("");
    const data = new FormData(form);
    const accessKey = process.env.NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY;
    const delivery_method = accessKey ? "web3forms" : "site_mailer";
    // Only bots fill in the hidden field, so their letters are not counted.
    const fromBot = Boolean(data.get("website"));
    try {
      await sendLetter(data, accessKey);
      if (!fromBot) posthog.capture("contact_letter_sent", { delivery_method });
      setStatus("success");
      form.reset();
    } catch (err) {
      if (!fromBot)
        posthog.capture("contact_letter_failed", { delivery_method });
      setError(
        err instanceof Error ? err.message : "Unable to send your letter.",
      );
      setStatus("error");
    }
  }
  return (
    <section id="contact" className="border-t-2 border-black py-12" data-reveal>
      <div
        className="correspondence-card mx-auto max-w-4xl bg-white p-6 md:p-10 border border-black"
        data-letter-state={status}
      >
        <p className="eyebrow mb-5">
          Correspondence ·{" "}
          <a
            href={`mailto:${content.email}`}
            onClick={() => posthog.capture("contact_email_clicked")}
          >
            {content.email}
          </a>
        </p>
        <h2 className="section-title">{content.title}</h2>
        <p className="font-headline italic text-xl mb-8 mt-3">
          {content.intro}
        </p>
        <div aria-live="polite">
          {status === "success" && (
            <div className="letter-delivered py-8">
              <span className="letter-seal" aria-hidden="true">
                ✦
              </span>
              <h3 className="font-headline text-3xl italic">
                {content.success}
              </h3>
              <p className="mt-3">{content.successDetail}</p>
              <button
                className="text-link mt-6"
                onClick={() => setStatus("idle")}
              >
                Write another letter
              </button>
            </div>
          )}
        </div>
        {status !== "success" && (
          <form
            onSubmit={submit}
            className="space-y-6"
            aria-busy={status === "sending"}
          >
            <div className="grid gap-6 md:grid-cols-2">
              <label className="form-label letter-field">
                <span className="letter-label">Your name</span>
                <span className="letter-quill" aria-hidden="true">
                  ✧
                </span>
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={100}
                  className="public-input"
                />
              </label>
              <label className="form-label letter-field">
                <span className="letter-label">Email address</span>
                <span className="letter-quill" aria-hidden="true">
                  ✧
                </span>
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  className="public-input"
                />
              </label>
            </div>
            <label className="form-label letter-field">
              <span className="letter-label">Your letter</span>
              <span className="letter-quill" aria-hidden="true">
                ✧
              </span>
              <textarea
                name="message"
                required
                minLength={10}
                maxLength={5000}
                rows={5}
                className="public-input"
              />
            </label>
            <div hidden>
              <label>
                Company website
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            {error && (
              <p role="alert" className="text-red-800">
                {error}
              </p>
            )}
            <button
              disabled={disabled || status === "sending"}
              className="ink-button dispatch-button"
            >
              {disabled
                ? "Preview — sending disabled"
                : status === "sending"
                  ? "Dispatching…"
                  : "Send letter"}
              <span className="dispatch-glyph" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                >
                  <path d="m3 5 18-2-2 18-6-8-10-8Z" />
                  <path d="m13 13 8-10M13 13l-3 6-1-9" />
                </svg>
              </span>
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
