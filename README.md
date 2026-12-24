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

## 🐧 Running on Debian & Linux Distributions (Zero Installation)

The compiled `dist/` directory is included in the repository. End users do not need Node.js or any additional runtime installation. Standard `python3` is sufficient.

Simply run:

```bash
./play-linux.sh
```

To add a desktop shortcut and application icon to your desktop environment (GNOME, KDE Plasma, XFCE, Cinnamon):

```bash
./install-desktop.sh
```

---

## 🌐 Deploying to Your Website or GitHub Pages

The production build (`dist/`) is completely self-contained and uses relative `./` paths.

Simply upload the contents of the `dist/` directory to your web server or publish them through GitHub Pages.

No backend or web server-side application is required.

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

Includes unit tests for physics, grooved terrain, and the Crystal Balance game mode.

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
