"""Static registry of demo merchants (ТСП). Legal data and addresses are fictional."""

from nspk_app.schemas import Merchant

_RAW: list[tuple[str, str, str, str, str]] = [
    # (id, brand name, legal brand, mcc, demo address in Moscow)
    ("m-pyaterochka", "Пятёрочка", "Пятёрочка", "5411", "ул. Тверская, 12"),
    ("m-perekrestok", "Перекрёсток", "Перекрёсток", "5411", "Ленинский пр-т, 45"),
    ("m-vkusvill", "ВкусВилл", "ВкусВилл", "5499", "ул. Профсоюзная, 27, корп. 2"),
    ("m-yandex-taxi", "Яндекс Такси", "Яндекс Такси", "4121", "ул. Садовническая, 82, стр. 2"),
    ("m-shokoladnitsa", "Шоколадница", "Шоколадница", "5814", "ул. Арбат, 19"),
    ("m-teremok", "Теремок", "Теремок", "5812", "ул. Мясницкая, 24/7"),
    ("m-lukoil", "Лукойл", "Лукойл", "5541", "Варшавское ш., 118"),
    ("m-mvideo", "М.Видео", "М.Видео", "5732", "пр-т Мира, 211, корп. 2"),
    ("m-apteka-366", "Аптека 36.6", "Аптека 36.6", "5912", "ул. Покровка, 3/7"),
    ("m-lamoda", "Lamoda", "Ламода", "5651", "Ленинградский пр-т, 39, стр. 80"),
    ("m-ozon", "Ozon", "Озон", "5399", "Пресненская наб., 10"),
    ("m-kinopoisk", "Кинопоиск", "Кинопоиск", "5815", "ул. Льва Толстого, 16"),
    ("m-aeroflot", "Аэрофлот", "Аэрофлот", "4511", "ул. Арбат, 1"),
    ("m-zolotoe-yabloko", "Золотое Яблоко", "Золотое Яблоко", "5977", "ул. Малая Дмитровка, 3/10"),
    ("m-mts", "МТС", "МТС", "4814", "ул. Марксистская, 4"),
]

MERCHANTS: list[Merchant] = [
    Merchant(
        id=mid,
        name=name,
        legal_name=f"ООО «{legal}» (демо)",
        inn=f"77{i:08d}",
        mcc=mcc,
        city="Москва",
        address=address,
        terminal_id=f"1{i:07d}",
    )
    for i, (mid, name, legal, mcc, address) in enumerate(_RAW, start=1)
]

_BY_ID: dict[str, Merchant] = {m.id: m for m in MERCHANTS}


def get_merchant(merchant_id: str) -> Merchant | None:
    return _BY_ID.get(merchant_id)
