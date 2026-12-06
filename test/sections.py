import re, io

h = io.open(r'D:\work\02\home.html', encoding='utf-8').read()
for m in re.finditer(r'(?s)<section\s+class="section([^"]*)">(.*?)</section>', h):
    body = m.group(2)
    t = re.search(r'<h2[^>]*>(.*?)</h2>', body)
    if not t:
        continue
    title = re.sub(r'<[^>]+>', '', t.group(1)).strip()
    links = re.findall(r'href="([^"]+)"', body)
    print(repr(title), '=>', links[:4])
