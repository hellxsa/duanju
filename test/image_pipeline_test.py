import re, io, subprocess
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from PIL import Image

h = io.open(r'D:\work\02\test\home2.html', encoding='utf-8', errors='replace').read()
img = re.findall(r'data-src="([^"]+)"', h)[0].replace('&amp;', '&')
key = re.search(r'"imgEncKey":"([0-9a-fA-F]{16})"', h).group(1)
iv = re.search(r'"imgEncIV":"([0-9a-fA-F]{16})"', h).group(1)
print('img', img)
print('key', key, 'iv', iv)

UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
cmd = ['curl.exe', '-sS', '-k', '-x', 'http://127.0.0.1:10809', '-A', UA,
       '-H', 'Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
       '-H', 'Referer: https://aihuangdou.com/', '-o', r'D:\work\02\test\fresh.bin', img]
subprocess.run(cmd, check=True)
raw = open(r'D:\work\02\test\fresh.bin', 'rb').read()
print('raw', len(raw), raw[:4].hex())
if raw[:2] == b'\xff\xd8' or raw[:4] == b'\x89PNG':
    plain = raw
else:
    d = Cipher(algorithms.AES(key.encode()), modes.CBC(iv.encode())).decryptor()
    plain = d.update(raw) + d.finalize()
    plain = plain[:len(raw)]
print('plain', len(plain), plain[:4].hex())
im = Image.open(io.BytesIO(plain))
print('decoded', im.size, im.mode)
im.save(r'D:\work\02\test\fresh_decoded.png')
