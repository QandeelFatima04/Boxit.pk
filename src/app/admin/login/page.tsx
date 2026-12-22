import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/admin-client";
import { adminConfigured } from "@/lib/admin/auth";
import { currentAdmin } from "@/lib/admin/guard";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  if (await currentAdmin()) redirect("/admin");
  return (
    <section className="section">
      <div className="container-page max-w-sm">
        <div className="rounded-2xl border bg-card p-6 sm:p-8">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl font-bold">Staff sign-in</h1>
          {adminConfigured() ? (
            <div className="mt-6">
              <AdminLoginForm />
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              Sign-in isn&apos;t set up on this server yet. See DEPLOY.md, “Online orders”.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
