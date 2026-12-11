# Vendored libraries

Third-party JavaScript, copied in unchanged so the QR feature works with no internet at the venue (no npm, no CDN).
Each file is a plain browser script: load it with `<script src="/js/vendor/…">` and it defines a global.

| File | Library | Version | License | Global | Used by |
|---|---|---|---|---|---|
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase | 1.4.4 (npm tarball, `qrcode.js`) | MIT, [`qrcode-generator.LICENSE.txt`](qrcode-generator.LICENSE.txt) | `qrcode` | `/api/qr/sheet` printable codes, dashboard LAN-URL code |
| `jsQR.js` | [jsQR](https://github.com/cozmo/jsQR) | 1.4.0 (npm tarball, `dist/jsQR.js`) | Apache-2.0, [`jsQR.LICENSE.txt`](jsQR.LICENSE.txt) | `jsQR` | `/scan.html` decoding (photo fallback, and camera where `BarcodeDetector` is missing) |

SHA-256 of the files as downloaded:

```
18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780  qrcode.js
bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859  jsQR.js
```

"QR Code" is a registered trademark of DENSO WAVE INCORPORATED.
