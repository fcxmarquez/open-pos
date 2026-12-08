import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { type NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminRole } from "@/lib/auth/roles";
import { GoogleAwareLangGraphAgent } from "@/lib/copilotkit/google-aware-langgraph-agent";

const runtime = new CopilotRuntime({
  agents: {
    default: new GoogleAwareLangGraphAgent({
      deploymentUrl: process.env.LANGGRAPH_DEPLOYMENT_URL ?? "http://localhost:8123",
      graphId: "default",
    }),
  },
  // Scopes threads to the signed-in user. Without it, CopilotKit >=1.91 refuses
  // to list or clear threads (HTTP 403). This only names the caller: the admin
  // check in POST below remains the authorization gate.
  identifyUser: async () => {
    const session = await auth();
    const email = session?.user?.email;
    if (!email) {
      throw new Error("Unauthorized");
    }
    return { id: email, name: session.user.name ?? email };
  },
});

const handler = createCopilotRuntimeHandler({
  runtime,
  basePath: "/api/copilotkit",
  mode: "single-route",
});

export const POST = async (req: NextRequest) => {
  if (process.env.NEXT_PUBLIC_COPILOT_ENABLED !== "true") {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const session = await auth();

  if (!isAdminRole(session?.user?.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  return handler(req);
};
