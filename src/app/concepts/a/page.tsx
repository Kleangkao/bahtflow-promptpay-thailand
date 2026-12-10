import { redirect } from "next/navigation";
import { ConceptA } from "@/components/concepts/ConceptA";

export default function ConceptAPage() {
  if (process.env.NODE_ENV !== "development") {
    redirect("/");
  }
  return <ConceptA />;
}
