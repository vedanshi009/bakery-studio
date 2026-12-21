import { requireOwner } from "@/lib/supabase";
import { listCustomers } from "@/lib/orders";
import { newOrder } from "@/lib/domain";
import OrderEditor from "@/components/order-editor";
export default async function NewOrderPage() {
  const { user } = await requireOwner();
  const customers = await listCustomers();
  return (
    <OrderEditor
      initial={newOrder()}
      customers={customers}
      ownerId={user.id}
      isNew
    />
  );
}
