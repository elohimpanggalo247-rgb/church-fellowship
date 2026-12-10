"""Build the encrypted Portal Sidang from the artifact page + exported db JSON.
Usage: PORTAL_PW=... python3 build.py <artifact_html> <db_dir> <out_dir>"""
import os, sys, json, base64, glob, datetime
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes
src, dbdir, out = sys.argv[1:4]
pw = os.environ['PORTAL_PW']; WA = '6285156351835'; IT = 300000
def load(col):
    r = []
    for f in sorted(glob.glob(f'{dbdir}/{col}/*.json')):
        d = json.load(open(f)); d = d.get('data', d) if isinstance(d, dict) and 'data' in d and isinstance(d['data'], dict) else d
        r.append({'id': os.path.basename(f)[:-5], **d})
    return r
stat = load('stat'); stat = next((s for s in stat if s['id'] == 'umum'), {})
data = {'poin': load('poin'), 'minggu': load('minggu'), 'stat': stat,
        'updated': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=7))).strftime('%Y-%m-%d')}
import hashlib
body = {k: data[k] for k in ('poin', 'minggu', 'stat')}
digest = hashlib.sha256((json.dumps(body, sort_keys=True, ensure_ascii=False) + open(src).read()).encode()).hexdigest()
hp = f'{out}/data.hash'
if os.path.exists(hp) and open(hp).read().strip() == digest and os.path.exists(f'{out}/data.enc.json'):
    print('unchanged'); sys.exit(0)
open(hp, 'w').write(digest + '\n')
salt, iv = os.urandom(16), os.urandom(12)
key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=IT).derive(pw.encode())
ct = AESGCM(key).encrypt(iv, json.dumps(data, ensure_ascii=False).encode(), None)
b = lambda x: base64.b64encode(x).decode()
json.dump({'v': 1, 'it': IT, 'salt': b(salt), 'iv': b(iv), 'ct': b(ct)}, open(f'{out}/data.enc.json', 'w'))

h = open(src).read()
def rep(a, c, n=1):
    global h
    assert h.count(a) == n, ('missing', a[:60]); h = h.replace(a, c)
# strip claude-specific metas
import re
h = re.sub(r'<meta name="claude:[^>]*>\n?', '', h)
rep('<title>Notulen Rapat Inti</title>', '<title>Portal Sidang</title>\n<meta name="robots" content="noindex,nofollow">\n<meta name="theme-color" content="#2f7d74">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Portal Sidang">\n<link rel="icon" href="icon.svg">\n<link rel="apple-touch-icon" href="icon-180.png">\n<link rel="manifest" href="manifest.webmanifest">\n<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>\n<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js"></script>\n<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"></script>\n<script src="absen/config.js"></script>\n<script src="absen/data.js"></script>')
rep("const timer=setTimeout(()=>{if(!loaded)$('foot').textContent='Data belum bisa dimuat. Coba buka lagi sebentar lagi.'},10000);", '')
# WhatsApp feedback instead of Claude comments
rep('${cm?`<button class="ghost" data-c="${esc(p.id)}">Beri masukan</button>`:\'\'}',
    '<a class="ghost walink" href="https://wa.me/' + WA + '?text=${encodeURIComponent(\'Masukan untuk poin rapat \'+tgl(p.tanggal)+\': "\'+p.judul+\'"\\n\\n\')}" target="_blank" rel="noopener">Kirim masukan via WhatsApp</a>')
# loader replaces the claude db block
a = h.index("(async()=>{\n db=await claude.use('db');"); z = h.index('})();\n}\n</script>', a) + len('})();')
h = h[:a] + r'''const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function openData(pw){const r=await fetch('data.enc.json?v='+Date.now(),{cache:'no-store'});if(!r.ok)throw new Error('net');const e=await r.json();
 const km=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b64(e.salt),iterations:e.it,hash:'SHA-256'},km,{name:'AES-GCM',length:256},false,['decrypt']);
 let pt;try{pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64(e.iv)},key,b64(e.ct))}catch(x){throw new Error('pw')}
 return JSON.parse(new TextDecoder().decode(pt))}
function show(d){P=d.poin||[];W=d.minggu||[];S=d.stat||{};loaded=true;$('lock').hidden=true;rapatOpts();kpis();route();
 const f=$('foot');f.textContent='Data diperbarui '+tgl(d.updated)+'. ';const k=document.createElement('button');k.className='ghost';k.textContent='Kunci portal di HP ini';
 k.onclick=()=>{try{localStorage.removeItem('portal-kunci')}catch(e){}location.reload()};f.append(k)}
async function tryPw(pw,save){$('lerr').textContent='';$('lbtn').disabled=true;$('lbtn').textContent='Membuka…';
 try{const d=await openData(pw);if(save)try{localStorage.setItem('portal-kunci',pw)}catch(e){}show(d);window.__absen&&window.__absen(pw)}
 catch(x){$('lerr').textContent=x.message==='pw'?'Kata sandi salah. Coba lagi.':'Tidak bisa memuat data. Periksa internet lalu coba lagi.';if(x.message==='pw')try{localStorage.removeItem('portal-kunci')}catch(e){}}
 $('lbtn').disabled=false;$('lbtn').textContent='Buka portal'}
$('lform').onsubmit=e=>{e.preventDefault();tryPw($('lpw').value.trim(),true)};
{let s=null;try{s=localStorage.getItem('portal-kunci')}catch(e){}if(s)tryPw(s,false);else $('lpw').focus()}''' + h[z:]
lock = '''<div id="lock" class="lock"><form id="lform" class="lbox">
<img src="icon.svg" alt="" width="56" height="56">
<h1 style="font-size:28px;margin:0">Portal Sidang</h1>
<p class="sub" style="margin:0">Sidang Jemaat Kristus di Palembang. Dashboard dan notulen persekutuan untuk para inti.</p>
<label>Kata sandi<input id="lpw" type="password" autocomplete="current-password" required></label>
<button class="primary" id="lbtn">Buka portal</button>
<p id="lerr" class="warn" style="margin:0"></p>
<p class="note" style="margin:0">Cukup dimasukkan sekali. Setelah itu HP ini akan mengingatnya.</p>
</form></div>
'''
rep('<nav class="band bar0">', lock + '<nav class="band bar0">')
rep('</style>', '''[hidden]{display:none!important}
img{max-width:100%}
.lock{position:fixed;inset:0;background:var(--bg);display:grid;place-items:center;padding:16px;z-index:20;overflow:auto}
.lbox{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:28px;width:min(420px,100%);display:flex;flex-direction:column;gap:14px}
.lbox label{display:flex;flex-direction:column;gap:6px;color:var(--mute);font-size:15px}
.lbox input{font:inherit;font-size:18px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink)}
.lbox .primary{min-height:52px;font-size:17px}
.walink{text-decoration:none;display:inline-flex;align-items:center}
</style>''')
head, body = h.split('<div id="lock"', 1)
open(f'{out}/index.html', 'w').write('<!doctype html>\n<html lang="id">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
    + head + '</head>\n<body>\n<div id="lock"' + body + '\n</body>\n</html>\n')
print('ok', len(data['poin']), 'poin', len(data['minggu']), 'minggu')
