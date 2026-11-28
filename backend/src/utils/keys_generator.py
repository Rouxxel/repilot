"""One-off asymmetric RSA key-pair generator utility."""

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from src.utils.custom_logger import log_handler


def generate_rsa_keypair(password: bytes = b"CHANGE_ME") -> None:
    """Generate a 2048-bit RSA private/public PEM key pair in the current directory."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()

    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.TraditionalOpenSSL,
        encryption_algorithm=serialization.BestAvailableEncryption(password),
    )
    with open("private_key.pem", "wb") as priv_file:
        priv_file.write(private_pem)

    public_pem = public_key.public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    with open("public_key.pem", "wb") as pub_file:
        pub_file.write(public_pem)

    log_handler.info("RSA keys generated successfully.")


if __name__ == "__main__":
    generate_rsa_keypair()
