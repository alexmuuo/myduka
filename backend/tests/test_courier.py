from courier import parse_courier


def test_a_name_and_phone_are_accepted_and_trimmed():
    assert parse_courier({"name": "  Otieno ", "phone": " 0712 345 678 "}) == ("Otieno", "0712 345 678", None)


def test_international_numbers_are_accepted():
    assert parse_courier({"name": "Amina", "phone": "+254712345678"})[2] is None


def test_both_empty_clears_the_delivery_person():
    assert parse_courier({"name": "", "phone": ""}) == (None, None, None)


def test_a_phone_without_a_name_is_refused():
    assert parse_courier({"name": "", "phone": "0712345678"})[2] is not None


def test_a_name_without_a_phone_is_refused():
    assert "phone" in parse_courier({"name": "Otieno"})[2].lower()


def test_a_bad_phone_is_refused():
    assert parse_courier({"name": "Otieno", "phone": "call me"})[2] is not None


def test_a_very_long_name_is_refused():
    assert parse_courier({"name": "x" * 81, "phone": "0712345678"})[2] is not None


def test_non_objects_are_refused():
    assert parse_courier("Otieno")[2] is not None
