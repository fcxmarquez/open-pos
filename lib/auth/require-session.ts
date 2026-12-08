import { auth } from "@/auth";

/**
 * Guard for server actions. Every export of a "use server" module is a public
 * POST endpoint, so each action checks the session itself instead of relying
 * only on `proxy.ts`. Throws before the action does any work.
 */
export async function requireSession() {
  const session = await auth();

  if (!session?.user) {
    throw new Error("Unauthorized");
  }

  return session;
}
