import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseConfig } from "@/lib/config";
import {
  createMemoryLimiter,
  type Admission,
  type ContactKeys,
} from "@/lib/contact-rules";
export { clientIp, contactKeys } from "@/lib/contact-rules";

const admitInMemory = createMemoryLimiter();

export async function admitContact(key: ContactKeys): Promise<Admission> {
  // Never silently degrade a configured live backend: fail closed instead.
  if (!isSupabaseConfigured())
    return process.env.PORTFOLIO_DEMO === "true"
      ? admitInMemory(key)
      : "unavailable";
  const { url, key: publishable } = supabaseConfig();
  const client = createClient(url, publishable, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.rpc("contact_admit", {
    p_ip_hash: key.ip,
    p_sender_hash: key.sender,
    p_body_hash: key.body,
  });
  if (error || !["ok", "duplicate", "limited"].includes(data))
    return "unavailable";
  return data as Admission;
}
