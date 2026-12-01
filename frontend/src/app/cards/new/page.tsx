import type { Metadata } from "next";
import { CardForm } from "@/components/CardForm";
import { PageHeader } from "@/components/ui";
import { withPageTransition } from "@/components/PageTransition";

export const metadata: Metadata = { title: "Новая карта" };

function NewCardPage() {
  return (
    <div className="animate-fade-up">
      <PageHeader title="Новая карта" backHref="/cards" />
      <CardForm />
    </div>
  );
}

export default withPageTransition(NewCardPage);
