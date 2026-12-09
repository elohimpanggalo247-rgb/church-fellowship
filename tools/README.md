# Alat pembaruan Portal Sidang

`build.py` membangun `index.html` dan `data.enc.json` (terenkripsi AES-GCM, kunci dari kata sandi lewat PBKDF2) dari `template.html` dan data notulen yang diekspor.

    PORTAL_PW=... python3 tools/build.py tools/template.html <folder-data> .

Kata sandi tidak pernah disimpan di repo ini. Kalau data dan template tidak berubah, skrip mencetak `unchanged` dan tidak menulis apa pun.
