import type { Metadata } from "next";
import { CardForm } from "@/components/CardForm";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Новая карта" };

export default function NewCardPage() {
  return (
    <div className="animate-fade-up">
      <PageHeader title="Новая карта" backHref="/cards" />
      <CardForm />
    </div>
  );
}
