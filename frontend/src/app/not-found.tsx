import Link from "next/link";
import { CompassIcon } from "@/components/icons";
import { EmptyState, btn } from "@/components/ui";
import { withPageTransition } from "@/components/PageTransition";

function NotFound() {
  return (
    <div className="pt-10">
      <EmptyState
        icon={<CompassIcon size={26} />}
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

export default withPageTransition(NotFound);
