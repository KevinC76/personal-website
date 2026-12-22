import test from "node:test";
import assert from "node:assert/strict";
import { sendLetter } from "../src/lib/letter";

const letter = (website = "") => {
  const form = new FormData();
  form.set("name", "A reader");
  form.set("email", "reader@example.com");
  form.set("message", "A letter to the editor.");
  form.set("website", website);
  return form;
};
function recorder(status: number, reply: unknown) {
  const calls: { url: string; body: Record<string, string> }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return typeof reply === "string"
      ? new Response(reply, { status })
      : Response.json(reply, { status });
  }) as unknown as typeof fetch;
  return { calls, send };
}

test("a Web3Forms key sends the letter to Web3Forms only", async () => {
  const { calls, send } = recorder(200, { success: true });
  await sendLetter(letter(), "test-key", send);
  assert.deepEqual(calls, [
    {
      url: "https://api.web3forms.com/submit",
      body: {
        name: "A reader",
        email: "reader@example.com",
        message: "A letter to the editor.",
        access_key: "test-key",
        subject: "A letter from the portfolio",
        from_name: "Kevin Chiputra Newspaper",
      },
    },
  ]);
});

test("without a key the letter goes to the site's own mailer", async () => {
  for (const key of [undefined, ""]) {
    const { calls, send } = recorder(200, { success: true });
    await sendLetter(letter(), key, send);
    assert.equal(calls[0].url, "/api/contact");
    assert.equal(calls[0].body.website, "");
    assert.equal("access_key" in calls[0].body, false);
  }
});

test("a filled honeypot never reaches Web3Forms", async () => {
  const { calls, send } = recorder(200, { success: true });
  await sendLetter(letter("https://spam.example"), "test-key", send);
  assert.equal(calls.length, 0);
});

test("failures are reported in readable words", async () => {
  const fallback = "Something went wrong. Please try again.";
  for (const [status, reply, expected] of [
    [400, { success: false, body: { message: "Invalid key" } }, "Invalid key"],
    [429, { success: false, message: "Try later" }, "Try later"],
    [200, { success: false, message: "Not sent" }, "Not sent"],
    [503, { error: "Use the email link." }, "Use the email link."],
    [502, "<html>Bad gateway</html>", fallback],
  ] as const)
    await assert.rejects(
      sendLetter(letter(), "test-key", recorder(status, reply).send),
      { message: expected },
    );
  const offline = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  await assert.rejects(sendLetter(letter(), "test-key", offline), {
    message: fallback,
  });
});
