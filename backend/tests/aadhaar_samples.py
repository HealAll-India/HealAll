"""Made-up Aadhaar QR codes, signed with a key made for the test run."""

import gzip

from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
from cryptography.hazmat.primitives.hashes import SHA256

TEST_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)

ADDRESS = ["C/O Test Parent", "Test District", "Near Test Park", "1", "Test Nagar", "110001", "Test PO", "Delhi"]


def to_digits(data: bytes) -> str:
    """``data`` as one decimal number, in steps: str() stops at 4,300 digits."""
    number, parts = int.from_bytes(data, "big"), []
    while number:
        number, part = divmod(number, 10**4000)
        parts.append(str(part).zfill(4000))
    return "".join(reversed(parts)).lstrip("0")


def make_qr(
    name: str = "Asha Rao",
    dob: str = "01-01-1990",
    last4: str = "1234",
    version: str | None = "V2",
    key: rsa.RSAPrivateKey = TEST_KEY,
    photo: bytes = bytes(range(255)) * 3 + b"\xff\xff",
    tamper: tuple[bytes, bytes] | None = None,
) -> str:
    """The digits a Secure QR would hold. ``tamper`` swaps bytes after signing."""
    head = [version] if version else []
    fields = [*head, "0", f"{last4}20261227101500123", name, dob, "F", *ADDRESS]
    signed = b"\xff".join(f.encode("iso-8859-1") for f in fields) + b"\xff" + photo
    signature = key.sign(signed, PKCS1v15(), SHA256())
    if tamper:
        signed = signed.replace(*tamper)
    return to_digits(gzip.compress(signed + signature))
