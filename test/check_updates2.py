import re, io
h = io.open(r'D:\work\02\test\updates2.html', encoding='utf-8', errors='replace').read()
print('cards', len(re.findall(r'<article\s+class="drama-card', h)))
m = re.search(r'data-pages="(\d+)"', h)
print('pages', m.group(1) if m else None)
