import { requireOwner } from "@/lib/supabase";
import { listCustomers } from "@/lib/orders";
import { newOrder } from "@/lib/domain";
import NewOrderWorkspace from "@/components/new-order-workspace";
export default async function NewOrderPage() {
  const { user } = await requireOwner();
  const customers = await listCustomers();
  return (
    <NewOrderWorkspace
      initial={newOrder()}
      customers={customers}
      ownerId={user.id}
    />
  );
}
