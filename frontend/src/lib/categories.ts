import type { Category } from "./types";

/** Fixed category list from the API contract (ids are stable). */
export const CATEGORIES: Category[] = [
  { id: "groceries", name: "Супермаркеты", icon: "🛒" },
  { id: "restaurants", name: "Рестораны", icon: "🍽️" },
  { id: "cafe", name: "Кафе и фастфуд", icon: "☕" },
  { id: "taxi", name: "Такси", icon: "🚕" },
  { id: "transport", name: "Транспорт", icon: "🚇" },
  { id: "fuel", name: "АЗС", icon: "⛽" },
  { id: "pharmacy", name: "Аптеки", icon: "💊" },
  { id: "clothing", name: "Одежда и обувь", icon: "👕" },
  { id: "electronics", name: "Электроника", icon: "💻" },
  { id: "marketplace", name: "Маркетплейсы", icon: "📦" },
  { id: "travel", name: "Путешествия", icon: "✈️" },
  { id: "entertainment", name: "Развлечения", icon: "🎬" },
  { id: "beauty", name: "Красота", icon: "💅" },
  { id: "utilities", name: "ЖКУ и связь", icon: "💡" },
  { id: "other", name: "Прочее", icon: "💳" },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id: string): Category {
  return BY_ID.get(id) ?? { id, name: id, icon: "💳" };
}
