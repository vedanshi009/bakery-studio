"use client";

import { useState } from "react";
import type { Customer, Order } from "@/lib/domain";
import OrderEditor from "@/components/order-editor";
import VoiceCapture from "@/components/voice-capture";

export default function NewOrderWorkspace({ initial, customers, ownerId }: {
  initial: Order;
  customers: Customer[];
  ownerId: string;
}) {
  const [voiceActive, setVoiceActive] = useState(false);
  return (
    <>
      <VoiceCapture customers={customers} ownerId={ownerId} onActiveChange={setVoiceActive} />
      {/* Keep the manual component mounted: recording/review must not replace typed data. */}
      <div hidden={voiceActive}>
        <OrderEditor initial={initial} customers={customers} ownerId={ownerId} isNew />
      </div>
    </>
  );
}
