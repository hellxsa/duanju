import json, subprocess, re, sys

UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
PROXY = ['-x', 'http://127.0.0.1:10809']

def curl(args):
    out = subprocess.check_output(['curl.exe', '-sS', '-k'] + PROXY + ['-A', UA] + args)
    return out

# 1. ask the site for a fresh playback ticket
body = b'{}'
raw = curl(['-H', 'Content-Type: application/json; charset=utf-8',
            '-H', 'X-Requested-With: XMLHttpRequest',
            '-H', 'Origin: https://aihuangdou.com',
            '-H', 'Referer: https://aihuangdou.com/',
            '--data-raw', '{}',
            'https://aihuangdou.com/api/videos/34190/episodes/1/playback'])
print('playback bytes', len(raw), raw[:40])
try:
    j = json.loads(raw)
    src = j['data']['src']
except Exception as e:
    print('playback failed:', e)
    sys.exit(1)
print('src', src[:100], '...')

# 2. fetch the media playlist and sum #EXTINF
m3u8 = curl([src]).decode('utf-8', 'replace')
print('m3u8 bytes', len(m3u8), 'master' if '#EXT-X-STREAM-INF' in m3u8 else 'media')
extinf = [float(x.split(',')[0]) for x in re.findall(r'#EXTINF:([^\r\n]+)', m3u8)]
print('segments', len(extinf), 'sum_seconds', round(sum(extinf), 3), 'ms', int(round(sum(extinf) * 1000)))
print('first_line', m3u8.splitlines()[0] if m3u8 else '')
