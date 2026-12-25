[🇬🇧 English](./README.md) | [🇹🇷 Türkçe](./README.tr.md)
# 🧙‍♂️ Arcane Towers

**Arcane Towers** is a physics-based tower-building game inspired by the core mechanics of *Tricky Towers*, enhanced with an original game mode called **Crystal Balance**.

Built to run at high frame rates on **Debian and all major Linux distributions** (X11 & Wayland), the game can also be deployed directly to any static web hosting service or **GitHub Pages**.

## ✨ Features

- **120Hz Interpolated Box2D Physics (Planck.js):**
  - Smooth sub-frame motion interpolation for 60Hz, 120Hz, 144Hz, and 240Hz displays.
  - Precise horizontal alignment with half-block (`0.5m`) and quarter-block (`0.25m`, using `Shift`) positioning.
  - **Accurate Ghost Landing Preview**, matching the underlying terrain's grooves and indentations.
  - Chamfered polygon collision geometry, controlled momentum-based sliding while falling, and an **Interlock Stability Bonus** when blocks settle into place.
  - Dynamic east/west wind gusts and tower stress particles.

- **Ancient Island Architecture with Grooved Terrain:**
  - Gear Fortress Walls
  - Stepped Ziggurat
  - Recessed Goblet Fortress
  - Split Twin Towers
  - Randomly Grooved Island
  - Classic Temple

- **5 Diverse Game Modes:**

  1. **🏁 Race:** Reach the finish line first on a mostly flat platform featuring 1–2 supporting protrusions, then keep your tower standing for **3 seconds** to claim victory.

  2. **❤️ Survival:** Complete the entire block quota without dropping blocks into the water. You start with 3 lives!

  3. **🔮 Puzzle — Solo & Multiplayer AI Race:** Compete across 15 fully grid-notched islands, either solo or against AI / another player. Regular **Magical Vine** support is provided. Dropping a block into the water lowers the laser boundary instead of immediately ending the game. If the laser overlaps a placed block beyond a certain threshold, that block is engulfed in flames and destroyed, ending the affected lane!

  4. **♾️ Endless Tower:** No ceiling limit! Receive a magical blessing every `5m` and gain `+1 Life` and a `Basic Seal` every `10m`. As your tower grows, block falling speed gradually increases. Dynamic events such as **Altitude Storm**, **Frost Front**, and **Slow Motion Wave** can also occur.

  5. **⚖️ Crystal Balance — Original 4-Stage Game Mode:** Start with 5 lives on an `8m` fully grid-notched balance island and master the art of torque-based stability! Collect different crystals across 4 stages:
     - **Mana:** Magical energy.
     - **Sun:** Balance Lock.
     - **Emerald:** Magical Vine.
     - **Heart:** Gain +1 Life.
     - **×2 Chaos:** Cast curses on your opponents.

- **☀ Light & ☾ Dark Magic + Reserve Pocket (`[C]`):**

  - **Light Magic (`E` / `1`):**
    - Magical Vine (`WeldJoint`)
    - Petrification
    - Crystal Support
    - Vaporization
    - Mini Block

  - **Dark Magic (`R` / `F` / `2`):**
    - Giant Block Curse
    - Glacial Curse
    - Dark Fog
    - Rotation Lock
    - Chaos Meteor

  - **Tactical Features:**
    - `[C]` Reserve Pocket (Hold)
    - `[T]` Quick Restart
    - `[F3]` Live FPS & 120Hz Physics Performance Monitor

- **Multiple Lanes, Intelligent AI & Local Multiplayer:**
  - Three AI difficulty levels capable of evaluating terrain indentations and balance torque, supporting up to 4 lanes.
  - **2-Player Local Versus Mode** on the same computer.
  - Split-keyboard controls and Linux gamepad/controller support.

---

## Playing in the browser

Nothing to install: **https://aakyol2855.github.io/Minare-Mystica/** (Windows, macOS, Linux). You can play alone, with two players on one computer, or join a friend's invite link. Progress is kept in that browser. To host a room, download the game as described below.

## Playing on Windows

1. Install [Node.js](https://nodejs.org) 18 or newer.
2. Download the game with **Code → Download ZIP** on this page and extract the ZIP into a folder.
3. Double-click `play-windows.bat`. If Windows shows a warning, choose **More info → Run anyway**.

The game opens in its own Edge window. The black window next to it is the game's server; keep it open while you play. If Windows Firewall asks when you host a room, allow private networks.

## Playing on Linux

The compiled `dist/` directory is included in the repository, so there is nothing to build. With **Node.js 18+** every feature works. With only `python3` you can play alone and join a friend's invite link, but you cannot host a room.

Simply run:

```bash
./play-linux.sh
```

To add a desktop shortcut and application icon to your desktop environment (GNOME, KDE Plasma, XFCE, Cinnamon):

```bash
./install-desktop.sh
```

---

## Playing with friends

One player hosts the room and up to three friends join. The host needs the game and Node.js 18+; friends only need a browser.

1. The host opens the game and picks **Arkadaşınla oyna → Oda kur**.
2. The room screen shows how to invite:
   - **Same Wi-Fi:** send the first link. If your friend also runs the game, the room appears in their list on its own.
   - **Different networks:** press **İnternet daveti oluştur** and send the link it gives you.
3. Friends press **Hazırım**, then the host starts the match.

**How the internet invite works:** the game opens a temporary public address with [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/). No router setup or account is needed. Only the host installs it, once; if it is missing, the room screen shows the command. Anyone with the address can enter the room, and it closes when the host leaves. This is a free third-party service without an uptime guarantee.

**If a friend on the same Wi-Fi cannot connect**, the host's firewall may be blocking the game. Allow TCP port 8787, plus UDP port 8788 for the automatic room list. Guest Wi-Fi networks often block devices from seeing each other; use the internet invite there.

To keep a server running for others without opening the game window, use `./start-pvp-server.sh`.

### Room list, passwords and accounts

**Arkadaşınla oyna** lists open rooms with a refresh button; when you create one you can give it a name and a password. Rooms on the same network always show up. Rooms over the internet, sign-in (e-mail or Google) and progress shared between devices need the small online service in [`online/`](./online/README.md). Put its address in `public/online.json` and run `npm run build`; while it is empty or unreachable, the game keeps working with local rooms, invite links and local progress.

## Progress and updates

- Unlocked puzzle islands, best scores, statistics and achievements are kept in browser storage. The downloaded game also writes them to a file: `~/.local/share/arcane-towers/progress.json` on Linux, `%APPDATA%\arcane-towers\progress.json` on Windows.
- With an account, progress from all your devices is merged.
- When the downloaded game starts, it checks the repository and asks before updating. A `git clone` updates itself; a downloaded ZIP opens the download page. Copies with their own commits or edited files are never overwritten. Without Node.js there is no update check.

---

## 🌐 Deploying to Your Website or GitHub Pages

This repository publishes `dist/` to GitHub Pages on every push to `main` (`.github/workflows/pages.yml`). Choose **Settings → Pages → Source: GitHub Actions** once to turn it on.

The production build (`dist/`) is completely self-contained and uses relative `./` paths.

Simply upload the contents of the `dist/` directory to your web server or publish them through GitHub Pages.

No backend is required for playing alone or on one computer. The room list and accounts need the service in [`online/`](./online/README.md).

---

## 🛠️ Development & Build Commands

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Development server: `http://127.0.0.1:5173`

Run the test suite:

```bash
npm test
```

Covers physics, game modes, saved progress, online matches, the online service and updates. The online service tests need Node.js 22.13+.

Build the production version:

```bash
npm run build
```

The production-ready output will be generated in `dist/`.

---

## 🎨 Adding Custom Assets

You can customize the game by adding your own:

- Wizard characters
- Block textures
- Magic spell icons
- Background illustrations

For detailed instructions, see **[ASSETS_GUIDE.md](./ASSETS_GUIDE.md)**.

After adding your assets, run:

```bash
./scripts/sync-assets.sh
```

---

## 📄 License

This project is licensed under the **MIT License**.

Fonts: Lato (SIL OFL 1.1) and TeX Gyre Bonum (GUST Font License), see `src/fonts/LICENSE.txt`.
