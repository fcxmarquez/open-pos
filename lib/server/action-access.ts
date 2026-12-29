import { auth } from "@/auth";
import { isAdminRole } from "@/lib/auth/roles";

export async function requireActionAccess(access: "pos" | "admin"): Promise<void> {
  const session = await auth();
  const role = session?.user?.role;

  if (isAdminRole(role)) return;
  if (access === "pos" && role === "cashier") return;

  throw new Error("Unauthorized");
}
