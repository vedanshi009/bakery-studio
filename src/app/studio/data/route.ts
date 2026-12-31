import { ownerSession } from "@/lib/supabase";
import { listOrders } from "@/lib/orders";
import { getTasks } from "@/lib/task-data";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const session = await ownerSession();
  if (!session) return new Response(null, { status: 401, headers });
  const { data } = await session.client.auth.getClaims();
  if (!data || data.claims.session_id !== request.headers.get("X-Studio-Session"))
    return new Response(null, { status: 403, headers });

  const params = new URL(request.url).searchParams;
  const [orders, tasks] = await Promise.all([
    params.has("orders") ? listOrders(session).catch(() => null) : undefined,
    params.has("tasks") ? getTasks(session).catch(() => null) : undefined,
  ]);
  return Response.json({ orders, tasks }, { headers });
}
