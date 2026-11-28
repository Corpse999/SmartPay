"""Static registry of demo merchants (ТСП). Legal data is fictional."""

from nspk_app.schemas import Merchant

MERCHANT_BANK = "100000000111"  # SBP member id of the merchants' bank (demo)

_RAW: list[tuple[str, str, str, str]] = [
    # (id, brand name, legal brand, mcc)
    ("m-pyaterochka", "Пятёрочка", "Пятёрочка", "5411"),
    ("m-perekrestok", "Перекрёсток", "Перекрёсток", "5411"),
    ("m-vkusvill", "ВкусВилл", "ВкусВилл", "5499"),
    ("m-yandex-taxi", "Яндекс Такси", "Яндекс Такси", "4121"),
    ("m-shokoladnitsa", "Шоколадница", "Шоколадница", "5814"),
    ("m-teremok", "Теремок", "Теремок", "5812"),
    ("m-lukoil", "Лукойл", "Лукойл", "5541"),
    ("m-mvideo", "М.Видео", "М.Видео", "5732"),
    ("m-apteka-366", "Аптека 36.6", "Аптека 36.6", "5912"),
    ("m-lamoda", "Lamoda", "Ламода", "5651"),
    ("m-ozon", "Ozon", "Озон", "5399"),
    ("m-kinopoisk", "Кинопоиск", "Кинопоиск", "5815"),
    ("m-aeroflot", "Аэрофлот", "Аэрофлот", "4511"),
    ("m-zolotoe-yabloko", "Золотое Яблоко", "Золотое Яблоко", "5977"),
    ("m-mts", "МТС", "МТС", "4814"),
]

MERCHANTS: list[Merchant] = [
    Merchant(
        id=mid,
        name=name,
        legal_name=f"ООО «{legal}» (демо)",
        inn=f"77{i:08d}",
        mcc=mcc,
        city="Москва",
    )
    for i, (mid, name, legal, mcc) in enumerate(_RAW, start=1)
]

_BY_ID: dict[str, Merchant] = {m.id: m for m in MERCHANTS}


def get_merchant(merchant_id: str) -> Merchant | None:
    return _BY_ID.get(merchant_id)
