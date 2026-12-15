# Rummicats artwork

The game's drawings, one SVG per piece. Open and edit them in any design tool (Figma, Illustrator, Inkscape,
or a text editor) and reload the game to see the change. No build step.

| File | Where it shows up |
| --- | --- |
| `cat.svg` | The cat on every tile (all four fur colors and the rainbow wild cat) |
| `kitten.svg` | The kittens on the lobby card and the holiday decorations |
| `pumpkin.svg` | Halloween pumpkins |
| `sky.svg` | Halloween moon, stars and clouds |
| `present.svg` | Christmas presents |
| `tree.svg` | Christmas tree |
| `sleigh.svg` | Christmas: Santa's sleigh and three reindeer, flying across the sky behind the page |
| `christmas-village.svg`, `christmas-lights.svg` | Christmas village and snowy ledge with lights |
| `newyear-cascade.svg` | Golden willow above the steeples in the New Year lobby |
| `newyear-town.svg`, `newyear-fireworks.svg`, `newyear-stars.svg` | Seasonal backgrounds loaded by the theme stylesheets |
| `newyear-spiral.svg`, `newyear-willow.svg` | New Year firework buttons beside the game log |
| `avatar.svg` | Player avatars: every ear, eye, mouth, pattern and extra option (see below) |
| `favicon.svg` | The browser tab icon. Shown as a plain image, so it has no class names and isn't recolored: edit its colors directly |

## Keep these class names

The game draws each file inline in the page, so the stylesheet (`public/style.css`) can recolor, animate and
hide parts of it **by class name**. You can change shapes, colors and add new parts freely, but keep the class on
anything that should keep its behaviour. A part without a class just keeps the colors from the file.

**Recolored by the game.** The color in the file is only a preview: the game picks the real one.

- `fur` (fill) and `fur-line` (stroke): kittens use `--ginger`, `--midnight`, `--smoky` and `--pinky`.
  Tile cats use the same `--tile-orange`, `--tile-black`, `--tile-blue` and `--tile-red` colors as their ranks.
  Wild cats use the `rainbow` gradient defined in `cat.svg`, recolored with those tile colors.
- `hat-fill`: the wizard hat color, set per cat.
- `box` and `ribbon` (`present.svg`): set per present.
- On black (midnight) cats, `eye`, `mouth` and `inner` are swapped to the light versions in `style.css`.

- `avatar.svg`: `fur`/`fur-line` (fur), `pat1`/`pat1-line` and `pat2` (pattern colors), `iris` (eye color),
  `inner` (nose and inner ears), `acc`/`acc-line` (extra color), `face-line` and `mouth-line` (drawn light on dark
  fur), `whisker`. Ear shapes also have `ear` (and `left` on the left one), so Siamese points and split faces can
  color them. The palettes live in `public/avatar.js`.

**Shown, hidden or animated.**

- `cat.svg`: `hat` (Halloween wizard hat) and `santa` (Christmas hat) are hidden outside their theme.
- `kitten.svg`: `kithat` bounces when a kitten is poked; it contains `wizard`, `santa`, `top-hat` and `party-hat`. The New Year theme pairs a `bow-tie` with the top hat.
- `pumpkin.svg`: `glow` is the flickering face (hidden on some pumpkins).
- `tree.svg`: every circle in `lights` blinks.
- `avatar.svg`: each option is a group named `<part>-<option>` (`ears-fold`, `pattern-tabby`, `extra-crown`…), and
  only the chosen one of each part is kept. To add an option, draw a new group and add its name to `PARTS` in
  `public/avatar.js`. The head outline used to clip patterns is the `av-head` clip path. `extra-crown` is the one
  exception: it isn't an option anyone picks, but the crown worn by leaderboard leaders, drawn on top of their own
  extra. The page keeps it only for them and sets its `acc` color to the metal (`CROWNS` in `public/avatar.js`).
- `sleigh.svg`: drawn flying right (the game mirrors it to fly left). Each `leg` gallops, `front` and `back` pairs
  out of step; `nose-glow` around the lead reindeer's nose glows.
- `sky.svg`: `twinkle` stars twinkle, `cloud one` and `cloud two` drift at different speeds.

## Tips

- Keep the `viewBox` on the root `<svg>`. The game sets the size, so any `width`/`height` there is ignored.
- Save as plain SVG (Inkscape: "Plain SVG"; Illustrator: "SVG 1.1", styling as presentation attributes) so
  colors stay as `fill="…"` attributes rather than a `<style>` block, which would apply to the whole page.
- Ids (`rainbow`, `crescent`, `moonglow`) are shared by the whole page, so don't reuse them in another file.
