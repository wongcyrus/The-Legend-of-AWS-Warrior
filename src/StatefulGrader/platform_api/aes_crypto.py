"""AES-256-CBC encryption compatible byte-for-byte with legacy C# AesOperation.cs."""
from __future__ import annotations

import base64
import hashlib

from cryptography.hazmat.primitives import padding as sym_padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

_ZERO_IV = b"\x00" * 16


def _derive_key(secret: str) -> bytes:
    return hashlib.sha256(secret.encode("utf-8")).digest()


def encrypt_string(secret: str, plain_text: str) -> str:
    """Encrypt plain_text with AES-256-CBC (SHA-256 key, 16-byte zero IV, PKCS7, Base64)."""
    key = _derive_key(secret)
    padder = sym_padding.PKCS7(128).padder()
    padded = padder.update(plain_text.encode("utf-8")) + padder.finalize()
    cipher = Cipher(algorithms.AES(key), modes.CBC(_ZERO_IV))
    encryptor = cipher.encryptor()
    ciphertext = encryptor.update(padded) + encryptor.finalize()
    return base64.b64encode(ciphertext).decode("ascii")


def decrypt_string(secret: str, cipher_text: str) -> str:
    """Decrypt Base64 AES-256-CBC ciphertext produced by encrypt_string or C# AesOperation."""
    try:
        raw = base64.b64decode(cipher_text)
        key = _derive_key(secret)
        cipher = Cipher(algorithms.AES(key), modes.CBC(_ZERO_IV))
        decryptor = cipher.decryptor()
        padded = decryptor.update(raw) + decryptor.finalize()
        unpadder = sym_padding.PKCS7(128).unpadder()
        plain_bytes = unpadder.update(padded) + unpadder.finalize()
        return plain_bytes.decode("utf-8")
    except Exception as exc:
        raise ValueError(
            f"Decryption failed. The API key may be invalid or corrupted. CipherText length: {len(cipher_text or '')}"
        ) from exc
