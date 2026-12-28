import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase/admin";
import { IdentifyAdmin } from "@/components/admin/Editor";
export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let user;
  try {
    ({ user } = await requireAdmin());
  } catch {
    redirect("/admin/login?error=access");
  }
  return (
    <>
      <IdentifyAdmin userId={user.id} email={user.email} />
      {children}
    </>
  );
}
