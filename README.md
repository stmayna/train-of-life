# Train of Life

A quiet evening train, going on. A small WebGL scene: dusk, fog, hills, a steam
train receding toward a low sun, lanterns beside the track, one line of text at
a time — and the words strangers leave on the lanterns for whoever passes next.

> Life is a train. Someone boards. Someone gets off before we are ready.
> The train keeps going. Leave something kind beside the track.

Live: https://train.mayden.id

## Layout

    site/       static site source (index.html, style.css, app.js, favicon, robots)
    docs/       build output, copied from site/ by scripts/build.sh
    server/     lantern words API (stdlib Python + SQLite), lives on the VPS
    scripts/    build.sh (site -> docs)

## Run it locally

    cd site && python3 -m http.server 8765        # http://127.0.0.1:8765
    /usr/bin/python3 server/lantern.py            # API on 127.0.0.1:8790

When the page is opened on `localhost`/`127.0.0.1` it talks to
`http://127.0.0.1:8790`; on the live domain it talks to
`https://api.train.mayden.id`. For local tests, start the API with
`TOL_EXTRA_ORIGINS=http://127.0.0.1:8765` so CORS lets the page read it.

## Publish

- Hosting: **Cloudflare Pages** project `train-of-life`, connected to this
  GitHub repo; every push to `main` builds the `docs/` folder. Custom domain
  `train.mayden.id`. (GitHub Pages is off — one owner for the name.)
- Build: `./scripts/build.sh` regenerates `docs/` from `site/`.
- API: `train-lantern.service` (systemd --user) runs `server/lantern.py` on
  `127.0.0.1:8790`; the Cloudflare tunnel `cloudflared-own` publishes it as
  `api.train.mayden.id` (Zero Trust → Networks → Tunnels → public hostname
  `api.train.mayden.id` → `http://127.0.0.1:8790`).

    install -m 644 server/train-lantern.service ~/.config/systemd/user/
    systemctl --user daemon-reload && systemctl --user enable --now train-lantern.service

Data lives in `server/data/words.db` (git-ignored), with a per-install salt in
`server/data/salt`.

## The scene (site/app.js)

Raw WebGL2, no dependencies, two draw pipelines plus a sky shader:

- **Sky** — fullscreen triangle; a ray-per-pixel gradient (horizon → mauve →
  indigo), a low sun disc + glow, and hash-based stars that twinkle.
- **World** — one static vertex buffer of flat-coloured boxes (rails, sleepers,
  train, lanterns) and silhouette shapes (hills, pines). Per-face shading and
  warm window emissives are baked into vertex colours. Fog is computed per
  fragment from view distance.
- **Endless motion** — the camera rides with the train; sleepers, lanterns,
  hills, trees and bushes wrap around the camera in the vertex shader
  (`mod(z + scroll, ZLEN)`). Rails, ballast and ground are uniform and don't
  move. A quadratic x-shear bends the track gently left in the distance.
- **Glow** — additive billboard sprites (lantern halos, headlight, window haze,
  low mist, chimney steam). Steam is 16 CPU-updated sprites on a life cycle.
- **Quiet** — pointer parallax, rail sway, a 7-second caption cycle,
  `prefers-reduced-motion` honoured (0.35× speed, no sway/parallax),
  WebGL-less browsers get a gradient fallback.
- **Words** — `GET https://api.train.mayden.id/words`; up to 8 lanterns carry
  entries, one label at a time, while its lantern is 29 → 14.5 m out.
- Payload: ~30 KB uncompressed. CSP allows only `'self'` scripts/styles plus
  `connect-src https://api.train.mayden.id`.

## Lantern words API (server/lantern.py)

Stdlib only: `ThreadingHTTPServer` + SQLite (WAL). Bound to 127.0.0.1, behind
the tunnel. Two routes:

| Route | Behaviour |
| --- | --- |
| `GET /words` | `{"words":[{"t":"...","at":1767…}]}` — newest 400, oldest first |
| `POST /words` | `{"text":"..."}` → 201 `{"ok":true,"id":n,"t":"..."}` |

Rules on POST: 2–60 characters, plain single line, no links, must contain a
letter or digit; CORS only for `https://train.mayden.id` (plus
`train-of-life.pages.dev` and any `TOL_EXTRA_ORIGINS`); one word per 90 s and
12 per day per address (salted hash, raw IPs never stored or logged); the
track sleeps at 5000 words (503); body ≤ 2 KB. Errors: 400/403/413/429/503.

Moderation — look at or remove lines:

    /usr/bin/python3 server/moderate.py list [n]
    /usr/bin/python3 server/moderate.py delete <id>

## Tuning knobs (top of `site/app.js`)

| What | Where |
| --- | --- |
| Camera position / aim / lens | `EYE`, `TARGET`, `FOV` |
| Sun position | `SUN_DIR` |
| Track bend | `CURVE` (`-0.00034` bends left as it recedes) |
| Fog | `FOG_NEAR` 14, `FOG_FAR` 135, `FOG` colour |
| Sky stops | `SKY.horizon / mid / zenith / sun` |
| Palette | `C` (ground, hills, train, trim, window) |
| Speed | `scroll += dt * 5.2 * k * ...` in the frame loop |
| Word window | `zw > -29 && zw < -14.5` in the frame loop |

## Next slices (not in this one)

- A word for a *specific* lantern, and a quiet "read them all" list.
- Small silhouettes boarding when a station passes; a bridge.
- A slow day/night swing (the same scene at noon rain or snowfall).
- Moderation from the page itself (today: `server/moderate.py` over SSH).

## Conventions

- No cookies, no analytics, no third-party requests. One SQLite row per word
  plus a salted IP hash for rate limiting.
- Published from `docs/` by Cloudflare Pages on every push to `main`.

## License

Code: MIT. No third-party assets are used.
