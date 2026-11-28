"""Static reference data: categories, demo merchants, card colors."""

CATEGORIES: list[dict[str, str]] = [
    {"id": "groceries", "name": "Супермаркеты", "icon": "🛒"},
    {"id": "restaurants", "name": "Рестораны", "icon": "🍽️"},
    {"id": "cafe", "name": "Кафе и фастфуд", "icon": "☕"},
    {"id": "taxi", "name": "Такси", "icon": "🚕"},
    {"id": "transport", "name": "Транспорт", "icon": "🚇"},
    {"id": "fuel", "name": "АЗС", "icon": "⛽"},
    {"id": "pharmacy", "name": "Аптеки", "icon": "💊"},
    {"id": "clothing", "name": "Одежда и обувь", "icon": "👕"},
    {"id": "electronics", "name": "Электроника", "icon": "💻"},
    {"id": "marketplace", "name": "Маркетплейсы", "icon": "📦"},
    {"id": "travel", "name": "Путешествия", "icon": "✈️"},
    {"id": "entertainment", "name": "Развлечения", "icon": "🎬"},
    {"id": "beauty", "name": "Красота", "icon": "💅"},
    {"id": "utilities", "name": "ЖКУ и связь", "icon": "💡"},
    {"id": "other", "name": "Прочее", "icon": "💳"},
]

CATEGORY_IDS: frozenset[str] = frozenset(c["id"] for c in CATEGORIES)
CATEGORY_NAMES: dict[str, str] = {c["id"]: c["name"] for c in CATEGORIES}

CARD_COLORS: tuple[str, ...] = ("graphite", "ocean", "violet", "emerald", "sunset", "rose", "gold")

MERCHANTS: list[dict[str, str]] = [
    {"name": "Пятёрочка", "category": "groceries"},
    {"name": "Перекрёсток", "category": "groceries"},
    {"name": "ВкусВилл", "category": "groceries"},
    {"name": "Яндекс Такси", "category": "taxi"},
    {"name": "Ситимобил", "category": "taxi"},
    {"name": "Метро Москвы", "category": "transport"},
    {"name": "Ozon", "category": "marketplace"},
    {"name": "Wildberries", "category": "marketplace"},
    {"name": "Шоколадница", "category": "cafe"},
    {"name": "Вкусно — и точка", "category": "cafe"},
    {"name": "Теремок", "category": "restaurants"},
    {"name": "Лукойл", "category": "fuel"},
    {"name": "Газпромнефть", "category": "fuel"},
    {"name": "М.Видео", "category": "electronics"},
    {"name": "DNS", "category": "electronics"},
    {"name": "Аптека 36.6", "category": "pharmacy"},
    {"name": "Lamoda", "category": "clothing"},
    {"name": "Кинопоиск", "category": "entertainment"},
    {"name": "Аэрофлот", "category": "travel"},
    {"name": "Золотое Яблоко", "category": "beauty"},
    {"name": "МТС", "category": "utilities"},
]
