"""Read and check UIDAI's Aadhaar Secure QR code.

The QR printed on an Aadhaar letter, PVC card or e-Aadhaar PDF is one long
decimal number. As bytes it is gzip data that opens to::

    [V2|V3|...] 0xFF  flag 0xFF  reference id 0xFF  name 0xFF  date of birth 0xFF
    ... gender, address, photo, hashed mobile and email ...  256-byte RSA signature

The signature (SHA-256, PKCS#1 v1.5) covers every byte before it, so a valid
one proves UIDAI issued the data and nobody changed it. The reference id
starts with the last four digits of the Aadhaar number; the full number is not
in this QR at all. The older XML QR did hold it, unsigned, and is refused.

Only the reference digits, name and date of birth are read. Callers must not
log, store or return the payload.
"""

import re
import zlib
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.hashes import SHA256

from app.core.exceptions import ValidationException

#: UIDAI's published certificates. See the README in that folder.
CERT_DIR = Path(__file__).resolve().parents[1] / "certs" / "uidai"

#: A QR code holds at most 7,089 digits.
MAX_QR_DIGITS = 7100
_MAX_OPEN_BYTES = 64 * 1024
_SIGNATURE_BYTES = 256
_SEPARATOR = b"\xff"
_DIGITS_PER_STEP = 4000  # Python refuses int() on more than 4,300 digits at once.

UNREADABLE = "This isn't an Aadhaar QR code we can check. Use a clear photo of the large QR, or choose another ID."
NOT_SIGNED = "We couldn't confirm that UIDAI issued this QR code. Download a new e-Aadhaar, or choose another ID."


@dataclass(frozen=True, repr=False)
class AadhaarDetails:
    """The few signed fields HealAll looks at. No repr, so it can't reach a log."""

    last4: str
    name: str
    dob: str


def load_public_keys(folder: Path) -> tuple[RSAPublicKey, ...]:
    """RSA keys of every certificate (PEM or DER) in ``folder``.

    Expiry is not checked: it limits how long UIDAI signs with a key, while a
    card printed before that date stays valid.
    """
    keys = []
    for path in sorted(folder.glob("*.cer")):
        raw = path.read_bytes()
        load = x509.load_pem_x509_certificate if b"-----BEGIN" in raw else x509.load_der_x509_certificate
        key = load(raw).public_key()
        if not isinstance(key, RSAPublicKey) or key.key_size != _SIGNATURE_BYTES * 8:
            raise ValueError(f"{path.name} is not a 2048-bit RSA certificate")
        keys.append(key)
    return tuple(keys)


@lru_cache
def public_keys() -> tuple[RSAPublicKey, ...]:
    """UIDAI's keys. Empty until its certificates are added, and then nothing verifies."""
    return load_public_keys(CERT_DIR)


def _open(qr_data: str) -> bytes:
    """The bytes inside the QR, or a ValidationException."""
    if not re.fullmatch(rf"[0-9]{{600,{MAX_QR_DIGITS}}}", qr_data):
        raise ValidationException(UNREADABLE)
    number = 0
    for start in range(0, len(qr_data), _DIGITS_PER_STEP):
        chunk = qr_data[start : start + _DIGITS_PER_STEP]
        number = number * 10 ** len(chunk) + int(chunk)
    packed = number.to_bytes((number.bit_length() + 7) // 8, "big")
    opener = zlib.decompressobj(16 + zlib.MAX_WBITS)
    try:
        opened = opener.decompress(packed, _MAX_OPEN_BYTES)
    except zlib.error:
        raise ValidationException(UNREADABLE) from None
    if not opener.eof or len(opened) <= _SIGNATURE_BYTES:
        raise ValidationException(UNREADABLE)
    return opened


def _is_signed(opened: bytes, keys: tuple[RSAPublicKey, ...]) -> bool:
    signed, signature = opened[:-_SIGNATURE_BYTES], opened[-_SIGNATURE_BYTES:]
    for key in keys:
        try:
            key.verify(signature, signed, PKCS1v15(), SHA256())
        except InvalidSignature:
            continue
        return True
    return False


def read_verified(qr_data: str) -> AadhaarDetails:
    """Check UIDAI's signature, then read the fields. Raises ValidationException."""
    opened = _open(qr_data)
    if not _is_signed(opened, public_keys()):
        raise ValidationException(NOT_SIGNED)
    fields = opened[:-_SIGNATURE_BYTES].split(_SEPARATOR, 5)
    if re.fullmatch(rb"V[0-9]{1,2}", fields[0]):
        fields = fields[1:]
    if len(fields) < 5:
        raise ValidationException(UNREADABLE)
    reference, name, dob = (field.decode("iso-8859-1").strip() for field in fields[1:4])
    if not re.fullmatch(r"[0-9]{14,}", reference) or not name:
        raise ValidationException(UNREADABLE)
    return AadhaarDetails(last4=reference[:4], name=name, dob=dob)


def is_adult(dob: str, today: date) -> bool | None:
    """Whether someone born on ``dob`` is 18 or over. None when it can't be told.

    Aadhaar shows DD-MM-YYYY, DD/MM/YYYY or, for some people, only the year.
    """
    if re.fullmatch(r"[0-9]{4}", dob):
        years = today.year - int(dob)
        return None if years == 18 else years > 18
    match = re.fullmatch(r"([0-9]{2})[-/]([0-9]{2})[-/]([0-9]{4})", dob)
    if not match:
        return None
    day, month, year = (int(part) for part in match.groups())
    return today.year - year - ((today.month, today.day) < (month, day)) >= 18
