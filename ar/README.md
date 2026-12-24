# AR print experience

Scan the QR, allow the camera, point at the print: Delta Bot climbs out and floats in front of it.
The folder is static and self-contained. Upload it to any **https** host (cameras are blocked on http).

| File | Purpose |
|---|---|
| `index.html`, `main.js` | Page, camera and tracking |
| `scene.js` | The floating content; size, height and moves are constants at the top |
| `print.html` | Test sheet and QR downloads. The QR defaults to wherever the folder is hosted |
| `print.jpg` | The artwork to print |
| `target.mind` | Tracking data compiled from `print.jpg` |
| `delta-bot.glb` | Phone-sized bot: 60k triangles, 15 clips |

## Using different artwork
1. Replace `print.jpg`.
2. Compile it at https://hiukim.github.io/mind-ar-js-doc/tools/compile and save the result as `target.mind`.
3. Adjust `PORTAL` in `scene.js` to where the fingerprint sits, if there is one.

Use detailed, high-contrast, irregular artwork. The fingerprint logo by itself did not track reliably at an angle.
