import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { EditCard } from "./EditCard";
import { withPageTransition } from "@/components/PageTransition";

export const metadata: Metadata = { title: "Карта" };

function EditSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="mx-auto aspect-[1.586] w-full max-w-[340px] rounded-card" />
      <Skeleton className="mt-6 h-72 rounded-surface" />
    </div>
  );
}

function CardPage({ params }: PageProps<"/cards/[id]">) {
  return (
    <div className="animate-fade-up">
      <PageHeader title="Карта" backHref="/cards" />
      <Suspense fallback={<EditSkeleton />}>
        {params.then(({ id }) => (
          <EditCard id={id} />
        ))}
      </Suspense>
    </div>
  );
}

export default withPageTransition(CardPage);
