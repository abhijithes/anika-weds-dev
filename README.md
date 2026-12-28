# Anika weds Dev

A wedding page told by scrolling. Pull the curtains open, and the camera walks up to the couple, one line at a time.

**[See it live: anika-weds-dev.pages.dev](https://anika-weds-dev.pages.dev/)**

![Wine red curtains with a gold border being pulled open, with a drawn bride behind them and petals in the air](preview.jpg)

Plain HTML, CSS and JavaScript. No framework, no libraries, no build step. Made by [Meteolex](https://meteolex.in).

The wedding is invented: Anika, Dev and the yellow dog are made up.

## Run it

```sh
git clone https://github.com/abhijithes/anika-weds-dev.git
cd anika-weds-dev
python3 -m http.server 8000
```

Then open http://localhost:8000. Any small web server works. Opening `index.html` straight from the folder mostly works too, but the gold shine on the card needs a server.

## The pictures here are drawings

The live page uses stock photos from Pexels. Their terms don't allow passing the photos on as files, so this repo has drawings in their place, in the same sizes and with the same names. To see it with real photos, put yours over the files in `images/`. [CREDITS.md](CREDITS.md) links to every original photo.

If you change the main photo, change these too, all in `script.js`:

- `images/couple-w.webp`, `images/couple-p.webp` and `images/tiles/` are one photo: wide, tall, and in twelve sharp pieces for the close-ups. `TILES` says where each piece goes.
- `CAMERA_STOPS` says where the camera stops, for tall screens (`p`) and wide ones (`w`).
- `GLINTS` says where the light sparkles.
- `FACES`, and the two points in `findKeepClear()`, keep petals off people's faces.

## How it works

| What you see | How it's done | Where |
| --- | --- | --- |
| **Curtains you can pull** | 26 points down the edge of each curtain, each on a spring. The cloth picture is cut into thin strips, and each strip is squeezed to the width its row has now. | `moveCloth()`, `drawStage()` |
| **The camera** | Scroll becomes a place on one large photo. The camera travels between stops and keeps creeping closer while it rests. Sharp tiles load only for the parts this screen will pass over. | `cameraAt()`, `drawPhoto()` |
| **Petals** | One canvas over the whole page. Fast scrolling is wind, your pointer pushes them, and they fade near faces and text. Slow devices get fewer. | `movePetal()`, `findKeepClear()` |
| **The garland** | Flowers are placed along a path measured from the page's own layout, and fly in as you scroll. | `layGarland()`, `drawGarland()` |
| **The four days** | A tall section with a sticky box inside. Scrolling down moves the row sideways. | `moveWeek()` |
| **The camera button** | The shutter sound is two short bursts of noise made with Web Audio, not a sound file. | `takePhoto()`, `shutterSound()` |
| **The invitation** | CSS 3D. The script only sets variables like `--turn` and `--crack`, and the CSS does the rest. | `openCard()`, `#invite` in `styles.css` |
| **The rings** | A sheet of rendered frames that turn as far as they roll. One ring is drawn again over a corner of the other, so they look linked. | `drawRings()` |

It also works for people who ask their device for less motion: same story, no movement. Wishes stay in the visitor's own browser, and nothing is sent anywhere.

## Files

```
index.html     the page and its words
styles.css     layout, and the 3D card
script.js      everything that moves
images/        pictures, and images/tiles for the close-ups
audio/         30 seconds of music, looped
fonts/         Bodoni Moda and Hanken Grotesk, with their licences
```

## Where the words are

The names and most of the words are in `index.html`, and the few that the script writes are in `window.WORDS` near its end. The `og:` lines set the preview that chat apps show, and the `noindex` line keeps the page out of search engines.

## Credits

Photos, fonts and music are listed in [CREDITS.md](CREDITS.md).
