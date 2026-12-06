from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
data = open(r"D:\work\02\img.bin", "rb").read()
key = b"f5d965df75336270"
iv = b"97b60394abc2fbe1"
d = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor()
out = d.update(data) + d.finalize()
print("cipher", len(data), data[:8].hex())
print("plain ", len(out), out[:12].hex())
print("magic ", out[:4])
open(r"D:\work\02\img_plain.bin", "wb").write(out)
