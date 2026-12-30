# Train of Life

A quiet evening train, going on. A small WebGL scene: dusk, fog, hills, a steam
train receding toward a low sun, lanterns beside the track, one line of text at a time.

> Life is a train. Someone boards. Someone gets off before we are ready.
> The train keeps going. Leave something kind beside the track.

## Run it

No build step, no dependencies, no network requests. Open `site/index.html`
directly, or serve the folder:

    cd site && python3 -m http.server 8765

## Publish (GitHub Pages)

    ./scripts/build.sh        # copies site/ -> docs/
    git add -A && git commit -m "first slice"
    git push                  # Pages serves docs/ from main

Suggested domain: `train.mayden.id` (add `docs/CNAME` and a Cloudflare DNS
record when ready). `robots.txt` intentionally has no Sitemap line until the
domain is fixed.

## How it works (the whole thing is one file)

`site/app.js`, ~650 lines, raw WebGL2, two draw pipelines plus a sky shader:

- **Sky** — fullscreen triangle; a ray-per-pixel gradient (horizon → mauve →
  indigo), a low sun disc + glow, and hash-based stars that twinkle.
- **World** — one static vertex buffer of flat-coloured boxes (rails, sleepers,
  train, lanterns) and silhouette shapes (hills, pines). Per-face shading and
  warm window emissives are baked into vertex colours. Fog is computed per
  fragment from view distance, so distance is light, not geometry.
- **Endless motion** — the camera rides with the train; sleepers, lanterns,
  hills, trees and bushes are stationary in a 120 m window and wrap around the
  camera in the vertex shader (`mod(z + scroll, ZLEN)`). Rails, ballast and
  ground are uniform and don't move. A quadratic x-shear bends the track gently
  left in the distance.
- **Glow** — additive billboard sprites (lantern halos, headlight, window haze,
  low mist, chimney steam). Steam is 16 CPU-updated sprites on a life cycle.
- **Quiet** — pointer parallax (subtle camera lean), rail sway, a 7-second
  caption cycle, `prefers-reduced-motion` honoured (everything slows to 0.35×
  and sway/parallax stop), WebGL-less browsers get a gradient fallback.
- Payload: ~33 KB uncompressed, no external fonts, libs or requests. CSP meta
  allows only `'self'` scripts and styles.

## Tuning knobs (top of `app.js`)

| What | Where |
| --- | --- |
| Camera position / aim / lens | `EYE`, `TARGET`, `FOV` |
| Sun position | `SUN_DIR` (azimuth ~6° left, 1.5° up) |
| Track bend | `CURVE` (`-0.00034` bends left as it recedes) |
| Fog | `FOG_NEAR` 14, `FOG_FAR` 135, `FOG` colour |
| Sky stops | `SKY.horizon / mid / zenith / sun` |
| Palette | `C` (ground, hills, train, trim, window) |
| Speed | `scroll += dt * 5.2 * k * ...` in the frame loop |

## Next slices (not in this one)

- Lantern click → leave a short word for the next traveller (needs a tiny
  backend + moderation story; until then nothing is stored, nothing claimed).
- Real 3D hills instead of facing silhouettes; a bridge or a station passing.
- A slow day/night swing (the same scene at noon rain or snowfall).
- Multiple carriages boarded by small silhouettes when a station passes.

## Conventions

- No cookies, no analytics, no storage, no third-party requests.
- This is a static site; it is published by copying `site/` to `docs/`.
- Screenshots for check-ins live outside the repo (scratch dir).

## License

Code: MIT. No third-party assets are used.
