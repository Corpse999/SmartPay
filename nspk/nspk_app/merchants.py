"""Static registry of demo merchants (ТСП): real stores near Строгинский бул., 30 (Строгино, Москва) with their
real operating legal entities (ИНН from public ЕГРЮЛ data). Terminal ids are demo values."""

from nspk_app.schemas import Merchant

_RAW: list[tuple[str, str, str, str, str, str]] = [
    # (id, brand name, legal name, ИНН, mcc, address in Moscow)
    ("m-pyaterochka", "Пятёрочка", "ООО «Агроторг»", "7825706086", "5411", "Строгинский бул., 1, ТЦ «Дарья»"),
    ("m-perekrestok", "Перекрёсток", "АО «Торговый дом «Перекрёсток»", "7728029110", "5411",
     "Строгинский бул., 1, корп. 2, ТЦ «Лукоморье»"),
    ("m-vkusvill", "ВкусВилл", "АО «Вкусвилл»", "7734443270", "5499", "Строгинский бул., 30"),
    ("m-shokoladnitsa", "Шоколадница", "ООО «Галерея-Алекс»", "7704520601", "5814",
     "Строгинский бул., 1, корп. 2, ТЦ «Лукоморье»"),
    ("m-gorzdrav", "Горздрав", "ООО «Аптека-А.в.е-1»", "7714844316", "5912", "Строгинский бул., 9"),
]

MERCHANTS: list[Merchant] = [
    Merchant(
        id=mid,
        name=name,
        legal_name=legal,
        inn=inn,
        mcc=mcc,
        city="Москва",
        address=address,
        terminal_id=f"1{i:07d}",
    )
    for i, (mid, name, legal, inn, mcc, address) in enumerate(_RAW, start=1)
]

_BY_ID: dict[str, Merchant] = {m.id: m for m in MERCHANTS}


def get_merchant(merchant_id: str) -> Merchant | None:
    return _BY_ID.get(merchant_id)
