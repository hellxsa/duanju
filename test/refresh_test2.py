import re, io, json, subprocess, time

h = io.open(r'D:\work\02\test\home2.html', encoding='utf-8', errors='replace').read()
urls = [u.replace('&amp;', '&') for u in re.findall(r'data-src="([^"]+)"', h)]
img = urls[0]
print('IMG', img)

UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
body = json.dumps({'url': img})

def call(extra):
    cmd = ['curl.exe', '-sS', '-k', '-x', 'http://127.0.0.1:10809', '-A', UA,
           '-H', 'Content-Type: application/json', '--data-raw', body,
           'https://aihuangdou.com/api/edge/image']
    cmd[cmd.index('--data-raw'):cmd.index('--data-raw')] = extra
    out = subprocess.check_output(cmd)
    return out.decode('utf-8', 'replace')

sets = {
    'minimal': [],
    'with-xrw': ['-H', 'X-Requested-With: XMLHttpRequest'],
    'with-origin': ['-H', 'Origin: https://aihuangdou.com', '-H', 'Referer: https://aihuangdou.com/'],
}
for name, extra in sets.items():
    for attempt in range(4):
        out = call(extra)
        short = out[:160].replace('\n', ' ')
        print(name, attempt, short)
        if out.strip().startswith('{'):
            break
        time.sleep(1)
