import Link from "next/link";
import { EmptyState, btn } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="pt-10">
      <EmptyState
        icon="🧭"
        title="Страница не найдена"
        text="Похоже, такой страницы нет."
        action={
          <Link href="/" className={btn.primary}>
            На главную
          </Link>
        }
      />
    </div>
  );
}
