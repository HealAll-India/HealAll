# UIDAI certificates

`app/services/aadhaar_qr.py` accepts an Aadhaar QR code only if it was signed
with the key in one of the `.cer` files in this folder. While the folder has
none, the Aadhaar option stays off, whatever the settings say.

Add them by hand, from UIDAI's own page only:
<https://uidai.gov.in/en/data-and-download>

1. Under "Secure QR Code" and "Paperless Offline e-KYC", download the
   certificates. Keep the expired ones too: a card printed while a certificate
   was current is still valid.
2. Put the `.cer` files here, in a pull request that lists each file's SHA-256
   (`sha256sum *.cer`), and have a second person compare them with a fresh
   download.

These are public certificates, not secrets. Never add one from anywhere else:
whoever holds its private key could pass off any name as verified. Tests make
their own key and never put it here.
