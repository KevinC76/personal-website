const WEB3FORMS_URL = "https://api.web3forms.com/submit";
const FAILED = "Something went wrong. Please try again.";

/**
 * Sends the contact form from the browser. With a Web3Forms access key the
 * letter goes to Web3Forms, whose free plan does not accept server requests.
 * Without a key it goes to the site's own mailer at /api/contact.
 */
export async function sendLetter(
  form: FormData,
  accessKey = "",
  send: typeof fetch = fetch,
) {
  const fields = Object.fromEntries(form);
  const { website, ...letter } = fields;
  // Only bots fill in the hidden field; /api/contact makes the same check.
  if (accessKey && website) return;
  const body = accessKey
    ? {
        ...letter,
        access_key: accessKey,
        subject: "A letter from the portfolio",
        from_name: "Kevin Chiputra Newspaper",
      }
    : fields;
  let response: Response;
  try {
    response = await send(accessKey ? WEB3FORMS_URL : "/api/contact", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error(FAILED);
  }
  const reply = await response.json().catch(() => ({}));
  if (!response.ok || reply.success === false)
    throw new Error(
      reply.error || reply.body?.message || reply.message || FAILED,
    );
}
