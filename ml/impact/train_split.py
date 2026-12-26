import hashlib


def fold(key):
    return int(hashlib.sha256(str(key).encode()).hexdigest()[:8], 16) % 5
