import json, ssl, urllib.request

PROXY = "http://127.0.0.1:10809"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE
opener = urllib.request.build_opener(
    urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}),
    urllib.request.HTTPSHandler(context=ctx),
)

def call(url, data=None, headers=None):
    h = {"User-Agent": UA, "Referer": "https://aihuangdou.com/", "Accept-Language": "zh-CN,zh;q=0.9"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data=data, headers=h)
    with opener.open(req, timeout=30) as r:
        return r.read(), dict(r.headers)

body, _ = call(
    "https://aihuangdou.com/api/videos/34190/episodes/1/playback",
    data=b"{}",
    headers={"Content-Type": "application/json"},
)
j = json.loads(body)
print(json.dumps(j, ensure_ascii=False)[:600])
src = j["data"]["src"]
print("SRC:", src)
m3u8, hdr = call(src)
print("M3U8", hdr.get("Content-Type"), len(m3u8))
print(m3u8.decode("utf-8", "replace")[:600])
open(r"D:\work\02\stream.m3u8", "wb").write(m3u8)
