import re, io, json, subprocess

h = io.open(r'D:\work\02\test\home2.html', encoding='utf-8', errors='replace').read()
urls = re.findall(r'data-src="([^"]+)"', h)
img = urls[0].replace('&amp;', '&')
print('IMG', img)

body = json.dumps({'url': img}, ensure_ascii=False)
cmd = [
    'curl.exe', '-sS', '-k', '-x', 'http://127.0.0.1:10809',
    '-A', 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    '-H', 'Content-Type: application/json; charset=utf-8',
    '-H', 'X-Requested-With: XMLHttpRequest',
    '-H', 'Origin: https://aihuangdou.com',
    '-H', 'Referer: https://aihuangdou.com/',
    '--data-raw', body,
    'https://aihuangdou.com/api/edge/image',
]
out = subprocess.check_output(cmd)
print(out.decode('utf-8', 'replace'))
