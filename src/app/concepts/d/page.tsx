import { redirect } from "next/navigation";
import { ConceptD } from "@/components/concepts/ConceptD";
import { BahtFlowCdpProvider } from "@/components/wallet/CdpWalletProvider";

export default function ConceptDPage() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return (
    <BahtFlowCdpProvider>
      <ConceptD />
    </BahtFlowCdpProvider>
  );
}
