import { redirect } from "next/navigation";
import { ConceptC } from "@/components/concepts/ConceptC";

export default function ConceptCPage() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return <ConceptC />;
}
