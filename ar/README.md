# Delta Bots AR cards

Scan the card's QR, allow the camera, point at the card: a delta portal opens in the ground and the bot rises through it. Drag turns it, pinch zooms, tap attacks. "See it life size" puts a 1.8 m bot on the floor.
The folder is static. Host it on **https**; browsers block the camera on http.

| File | Purpose |
|---|---|
| `cards.js` | One entry per card: model, colour, core and muzzle positions, moves |
| `viewer.js`, `viewer.css` | Full-screen viewer that any page can host: card camera, life size, 3D |
| `scene.js` | The bot, core glow, sparks, lightning, strikes and power-up, in metres |
| `sound.js`, `sounds/` | Effects and core hum |
| `index.html` | Bare test page. The Resonance site uses its own page around the same viewer |
| `print.html` | Test card and QR downloads |
| `cards.mind` | Tracking data for the card artwork |
| `delta-bot.glb`, `delta-bot.usdz` | The bot for the web viewer, and for the iPhone life-size viewer |

| Phone | On the card | Life size |
|---|---|---|
| Android, Chrome with ARCore | Everything | Everything |
| iPhone, Safari | Everything | Everything, but stand still: motion sensors steer it, there is no floor tracking. Apple's viewer is offered too (you can walk around it; no portal, sparks, sound or taps) |

## Adding a card
1. Export the bot with the same skeleton and clips as `delta-bot.glb`, plus a `.usdz`.
2. Compile all card fronts together, in order, at https://hiukim.github.io/mind-ar-js-doc/tools/compile and save as `cards.mind`.
3. Add an entry to `cards.js`; `index` is its position in that order.
