import { redirect } from "next/navigation";
import { ConceptD2 } from "@/components/concepts/ConceptD2";
import { BahtFlowCdpProvider } from "@/components/wallet/CdpWalletProvider";

export default function ConceptD2Page() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return (
    <BahtFlowCdpProvider>
      <ConceptD2 />
    </BahtFlowCdpProvider>
  );
}
