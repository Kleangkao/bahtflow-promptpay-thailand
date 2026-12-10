import { redirect } from "next/navigation";
import { ConceptB } from "@/components/concepts/ConceptB";

export default function ConceptBPage() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return <ConceptB />;
}
