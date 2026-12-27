"""Reading and checking Aadhaar Secure QR codes. Every ID here is made up."""

import gzip
from datetime import date
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import Encoding

from app.core.exceptions import ValidationException
from app.core.sentry_scrub import drop_identity_data
from app.services import aadhaar_qr
from app.services.name_match import names_match
from tests.aadhaar_samples import OTHER_KEY, TEST_KEY, make_qr, to_digits


@pytest.fixture(autouse=True)
def _test_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(aadhaar_qr, "public_keys", lambda: (OTHER_KEY.public_key(), TEST_KEY.public_key()))


@pytest.mark.parametrize("version", [None, "V2", "V3", "V5"])
def test_reads_every_layout(version: str | None) -> None:
    details = aadhaar_qr.read_verified(make_qr(version=version))
    assert (details.last4, details.name, details.dob) == ("1234", "Asha Rao", "01-01-1990")


def test_reads_a_code_longer_than_pythons_int_limit() -> None:
    import random

    noise = random.Random(1).randbytes(2200)
    qr = make_qr(photo=noise)
    assert 4300 < len(qr) <= aadhaar_qr.MAX_QR_DIGITS
    assert aadhaar_qr.read_verified(qr).name == "Asha Rao"


def test_refuses_a_changed_name() -> None:
    with pytest.raises(ValidationException, match="couldn't confirm that UIDAI"):
        aadhaar_qr.read_verified(make_qr(tamper=(b"Asha Rao", b"Ravi Rao")))


def test_refuses_someone_elses_key() -> None:
    stranger = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(ValidationException, match="couldn't confirm that UIDAI"):
        aadhaar_qr.read_verified(make_qr(key=stranger))


def test_refuses_everything_without_certificates(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(aadhaar_qr, "public_keys", lambda: ())
    with pytest.raises(ValidationException):
        aadhaar_qr.read_verified(make_qr())


@pytest.mark.parametrize(
    "data",
    [
        "",
        "123",
        "9" * 700,
        "٣" * 700,  # digits, but not 0-9
        '<PrintLetterBarcodeData uid="000000000000" name="Asha Rao"/>' * 12,
        to_digits(gzip.compress(b"\x00" * 5_000_000))[:7000],
    ],
)
def test_refuses_what_is_not_a_secure_qr(data: str) -> None:
    with pytest.raises(ValidationException, match="isn't an Aadhaar QR"):
        aadhaar_qr.read_verified(data)


def test_opening_is_capped() -> None:
    bomb = to_digits(gzip.compress(b"\x00" * 1_000_000))
    assert len(bomb) <= aadhaar_qr.MAX_QR_DIGITS
    with pytest.raises(ValidationException):
        aadhaar_qr.read_verified(bomb)


def test_details_never_print_themselves() -> None:
    assert "Asha" not in repr(aadhaar_qr.read_verified(make_qr()))


@pytest.mark.parametrize(
    ("dob", "adult"),
    [
        ("27-12-2008", True),
        ("28/12/2008", False),
        ("2007", True),
        ("2008", None),
        ("2009", False),
        ("", None),
        ("1990-01-01", None),
    ],
)
def test_age(dob: str, adult: bool | None) -> None:
    assert aadhaar_qr.is_adult(dob, date(2026, 12, 27)) is adult


@pytest.mark.parametrize(
    ("account", "on_id", "same"),
    [
        ("Asha Rao", "ASHA RAO", True),
        ("Rao Asha", "Asha Rao", True),
        ("Asha Rao", "Asha Devi Rao", True),
        ("A Rao", "Asha Rao", True),
        ("Asha Rao", "A. Rao", True),
        ("Dr. Asha Rao", "Asha Rao", True),
        ("José Pérez", "Jose Perez", True),
        ("Meera", "Meera", True),
        ("Asha", "Asha Rao", False),
        ("Asha Rao Singh", "Asha Rao", False),
        ("Asha Roy", "Asha Rao", False),
        ("A R", "Asha Rao", False),
        ("", "Asha Rao", False),
        ("Asha Rao", "आशा राव", False),
    ],
)
def test_names(account: str, on_id: str, same: bool) -> None:
    assert names_match(account, on_id) is same


def test_loads_certificates_and_ignores_other_files(tmp_path: Path) -> None:
    from datetime import UTC, datetime

    from cryptography import x509
    from cryptography.hazmat.primitives.hashes import SHA256

    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Test")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(TEST_KEY.public_key())
        .serial_number(1)
        .not_valid_before(datetime(2018, 1, 1, tzinfo=UTC))
        .not_valid_after(datetime(2020, 1, 1, tzinfo=UTC))
        .sign(TEST_KEY, SHA256())
    )
    (tmp_path / "a.cer").write_bytes(cert.public_bytes(Encoding.PEM))
    (tmp_path / "b.cer").write_bytes(cert.public_bytes(Encoding.DER))
    (tmp_path / "README.md").write_text("notes")
    keys = aadhaar_qr.load_public_keys(tmp_path)
    assert [key.public_numbers() for key in keys] == [TEST_KEY.public_key().public_numbers()] * 2


def test_error_reports_lose_identity_data() -> None:
    event = {
        "request": {"url": "https://api.example.com/v1/identity/aadhaar", "data": {"qr_data": "1"}},
        "exception": {"values": [{"stacktrace": {"frames": [{"vars": {"name": "Asha"}, "lineno": 3}]}}]},
    }
    clean = drop_identity_data(event, {})
    assert "data" not in clean["request"]
    assert clean["exception"]["values"][0]["stacktrace"]["frames"] == [{"lineno": 3}]
    other = {"request": {"url": "https://api.example.com/v1/posts", "data": {"title": "x"}}}
    assert drop_identity_data(other, {})["request"]["data"] == {"title": "x"}
