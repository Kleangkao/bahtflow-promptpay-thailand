import { ConceptD2 } from "@/components/concepts/ConceptD2";
import { BahtFlowCdpProvider } from "@/components/wallet/CdpWalletProvider";

export default function AppPage() {
  return (
    <BahtFlowCdpProvider>
      <ConceptD2 defaultMode="live" />
    </BahtFlowCdpProvider>
  );
}
