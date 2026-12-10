import { ConceptD2 } from "@/components/concepts/ConceptD2";
import { BahtFlowCdpProvider } from "@/components/wallet/CdpWalletProvider";

export default function HomePage() {
  return (
    <BahtFlowCdpProvider>
      <ConceptD2 defaultMode="live" />
    </BahtFlowCdpProvider>
  );
}
