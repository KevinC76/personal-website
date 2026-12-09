import { createHash } from "node:crypto";

export type Admission = "ok" | "duplicate" | "limited" | "unavailable";
export type ContactKeys = ReturnType<typeof contactKeys>;

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Vercel overwrites these headers at its edge, so client-supplied values cannot rotate the key. */
export function clientIp(headers: Headers) {
  const forwarded =
    headers.get("x-vercel-forwarded-for") ??
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

export function contactKeys(
  ip: string,
  email: string,
  name: string,
  message: string,
) {
  const sender = email.trim().toLowerCase();
  return {
    ip: sha256(`ip:${ip}`),
    sender: sha256(`sender:${sender}`),
    body: sha256(
      `body:${sender}\n${name.trim()}\n${message.replace(/\s+/g, " ").trim()}`,
    ),
  };
}

/** Demo/test only: a per-process limiter with the same rules as public.contact_admit. */
export function createMemoryLimiter(clock = Date.now) {
  const memory: { key: ContactKeys; at: number }[] = [];
  return function admit(key: ContactKeys): Admission {
    const now = clock();
    while (memory.length && now - memory[0].at > 864e5) memory.shift();
    if (memory.some((m) => m.key.body === key.body)) return "duplicate";
    const ip = memory.filter((m) => m.key.ip === key.ip);
    if (
      ip.filter((m) => now - m.at < 6e5).length >= 3 ||
      ip.length >= 10 ||
      memory.filter((m) => m.key.sender === key.sender).length >= 5 ||
      memory.filter((m) => now - m.at < 36e5).length >= 20
    )
      return "limited";
    memory.push({ key, at: now });
    return "ok";
  };
}
