import re, io, sys

for name in ['rankings', 'updates', 'topics']:
    h = io.open(r'D:\work\02\test\%s.html' % name, encoding='utf-8', errors='replace').read()
    cards = len(re.findall(r'<article\s+class="drama-card', h))
    pages = re.search(r'data-pages="(\d+)"', h)
    pag = re.search(r'data-pager-dir="next"[^>]*', h)
    h1 = re.search(r'<h1[^>]*>(.*?)</h1>', h)
    h2 = re.findall(r'<h2[^>]*>(.*?)</h2>', h)
    print(name, 'cards=', cards, 'pages=', pages.group(1) if pages else None,
          'next=', bool(pag), 'h1=', re.sub('<[^>]+>', '', h1.group(1)).strip() if h1 else None,
          'h2=', [re.sub('<[^>]+>', '', x).strip() for x in h2[:3]])
    # show first topic link hrefs
    if name == 'topics':
        print('  links:', re.findall(r'href="([^"]+)"', h)[:12])
