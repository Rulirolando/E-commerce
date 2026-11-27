import { auth } from "@/app/auth";
import { redirect } from "next/navigation";
import AccessAdminClient from "./AccessAdminClient";

export default async function AccessAdminPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/auth/login");
  }

  if (session.user.role === "SUPER_ADMIN") {
    return <AccessAdminClient />;
  }

  if (session.user.role !== "ADMIN") {
    redirect("/");
  }

  const isVerified = Boolean(
    (session.user as { isOtpVerified?: boolean } | undefined)?.isOtpVerified,
  );

  if (!isVerified) {
    redirect("/accessadmin/login");
  }

  return <AccessAdminClient />;
}
