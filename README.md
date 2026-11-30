# Hullprint

Star Citizen ship-ID trainer: learn every hull's print. Name the ship from its silhouette or target hologram, and ID the bogey before it IDs you.
Live at https://hullprint.starorg.tools
Static site in `site/`, deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Modes
- **Endless**: three strikes, with an **End run** button to bank your score, streaks add bonus points. Gets harder every 5 hits (level 1 to 8): timer 20 s down to 5 s, lookalike and then same-family wrong answers, 6 and then 8 choices, random angles, roll, long range, blur, partial contact and low-res. Each step only tightens your own settings, and score multipliers rise with it.
- **Sprint 20**: twenty contacts, chase a best score.
- **Daily 10**: the same seeded ten for everyone each UTC day, fixed settings, shareable emoji result.
- **Drill misses**: only ships you have got wrong before.
- **Study**: browse every ship, click to cycle angles, sort by your weakest.

## Leaderboard & sharing
- Local top 10 per mode (callsign, score, hits, best streak, multiplier, date), kept in the browser's localStorage. No server.
- The results screen shows a high-score banner and your rank, lets you edit your callsign, and shows that mode's board.
- **Share to Discord:** copy a ready-to-paste text summary (markdown-escaped, @mentions defused) or a 1200×630 PNG score card (copy to clipboard or save). The card shows the last ship you identified as a hologram.

## Tricky contacts
`scripts/shape_sim.py` scores every pair of ships by outline similarity (silhouette IoU over 4 views) and diffs their holograms at 160 px. A tricky round asks about a ship that has close twins, such as MOLE vs MOTH, Merlin vs Archimedes, Hornet F7A vs F7C, or the Connie Mk IV variants, and offers those twins as the choices. A tricky round pays ×1.5.

Pairs whose holograms differ by less than 0.015 render as the same image and are never offered together. Starlifter A2, C2 and M2 are in that group: in the exported models they differ only in turret and bomb-bay details too small to see. Lookalike wrong answers also use the shape twins first.

## Settings
- Image: hologram / silhouette / mixed / real in-game caps; angle (3/4, side, top, front, **Radar ID** head-on contacts, **Oblique** off-axis quarters, **Tail chase** from astern, or **any of 20** angles); tint (hostile red, friendly blue, neutral green, white, shadow).
- Hard mode (each multiplies score): blur, long range (tiny), random roll and flip, low-res sensor, partial contact (zoomed chunk), 1.2 s flash, lookalike wrong answers (same size and career, or same hull family), 4/6/8 choices, 20/10/5 s timer.
- Pool: variants (default **base hull only**: variants that share a silhouette, e.g. Avenger Titan/Stalker/Warlock, collapse into one "Aegis Avenger" answer and the reveal lists them; **all variants** for the hard way), manufacturers, ground vehicles, and weighting toward ships you miss. Hull groups use the rsi-plus rule (`assign_lines` in `scripts/build_data.py`): line = family word + mark (Constellation Mk IV ≠ Mk V), 100/300 series and Greycat M-series merged, Hull A/B/C kept as separate hulls (`LETTER_HULLS`).
- Hints (H): manufacturer, role, size and dimensions, crew, cross-section. Each hint costs 20% of the round's points.
- Speed bonus: a correct answer earns up to +50% for speed, fading to zero at the timer limit (or at 10 s with the timer off).

Keys: `1`–`8` answer, `H` hint, `S` skip, `Enter` next.

## Rebuilding the images and data
Needs `../sc-ship-models` (GLBs exported from the game with StarBreaker), `../sc-gamedata` (`data/game-ships.json`), Blender 4+ and ImageMagick.

```bash
JOBS=4 scripts/render_all.sh                 # Blender: GLB -> .tmp/renders/<entity>/<view>_<style>.png
uv run --no-project scripts/build_data.py    # -> site/ships/*.webp, site/caps/*.webp, site/data/ships.json
uv run --no-project --with pillow --with numpy scripts/shape_sim.py   # -> site/data/twins.json
# Idris-M: both GLB importers fail, so render its STL (Y-up) instead:
#   blender -b -P scripts/render_ships.py -- ../sc-ship-models/models/stl/AEGS_Idris_M.stl .tmp/renders/AEGS_Idris_M 512 yup
python3 -m http.server -d site 8000          # local preview
```

Only 2D renders are published. The 3D models never leave the local machine.

### Real hologram captures
Put in-game target-hologram screenshots, cropped so the ship name is not visible, at `caps/<entity>.png` (entity names are listed in `../sc-ship-models/ships.tsv`), then re-run `build_data.py`. They show up under the "Real in-game caps" and "Mixed" styles.

Fan-made. Not affiliated with Cloud Imperium Games. Star Citizen® and ship designs © Cloud Imperium. See [NOTICE.md](NOTICE.md) for the Fankit mark and the footer rules it comes with.
