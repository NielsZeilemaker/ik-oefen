#!/usr/bin/env python3
"""Zet de site in elkaar voor Cloudflare (Workers met statische bestanden).

Gebruik:  python3 hulpmiddelen/publiceer.py <map-main> <map-dev of -> <uitvoer-main> <uitvoer-dev>

- main komt in <uitvoer-main> (https://ik-oefen.nl/, Worker "ik-oefen", wrangler.jsonc).
  Oude links naar /dev/... sturen door naar https://dev.ik-oefen.nl/... (_redirects).
- dev komt in <uitvoer-dev> (https://dev.ik-oefen.nl/, Worker "ik-oefen-dev", wrangler.dev.jsonc).
  Elke pagina krijgt <meta name="robots" content="noindex"> en "[dev]" voor de titel, plus een
  X-Robots-Tag-header en een robots.txt die alles verbiedt. Omdat dev een eigen domein is, heeft het
  vanzelf een eigen localStorage: een testversie kan de voortgang van een kind op de echte site niet raken.
"""
import os
import shutil
import sys

WEGLATEN = {".git", ".github", ".claude", "hulpmiddelen", "CLAUDE.md", "WENSLIJST.md",
            ".gitignore", ".env", ".env.local", "__pycache__",
            "wrangler.jsonc", "wrangler.dev.jsonc", "www", "_site", "_site_dev", ".wrangler", "node_modules"}
ALLEEN_MAIN = {"CNAME", "robots.txt", "sitemap.xml"}

DEV_KOP = '<meta charset="utf-8">\n<meta name="robots" content="noindex">'
DEV_DOMEIN = "https://dev.ik-oefen.nl"


def kopieer(bron, doel, dev):
    def negeer(map_, namen):
        weg = [n for n in namen if n in WEGLATEN]
        if dev and os.path.abspath(map_) == os.path.abspath(bron):
            weg += [n for n in namen if n in ALLEEN_MAIN]
        return weg
    shutil.copytree(bron, doel, ignore=negeer, dirs_exist_ok=True)


def markeer_dev(map_):
    for wortel, _, bestanden in os.walk(map_):
        for naam in bestanden:
            if not naam.endswith(".html"):
                continue
            pad = os.path.join(wortel, naam)
            with open(pad, encoding="utf-8") as f:
                tekst = f.read()
            if '<meta charset="utf-8">' not in tekst:
                sys.exit("Geen <meta charset=\"utf-8\"> in %s" % pad)
            tekst = tekst.replace('<meta charset="utf-8">', DEV_KOP, 1).replace("<title>", "<title>[dev] ", 1)
            with open(pad, "w", encoding="utf-8") as f:
                f.write(tekst)


def schrijf(pad, tekst):
    with open(pad, "w", encoding="utf-8") as f:
        f.write(tekst)


def main():
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main_map, dev_map, uit, uit_dev = sys.argv[1:]
    for map_ in (uit, uit_dev):
        if os.path.exists(map_):
            shutil.rmtree(map_)
    kopieer(main_map, uit, dev=False)
    schrijf(os.path.join(uit, "_redirects"), f"/dev {DEV_DOMEIN}/ 301\n/dev/* {DEV_DOMEIN}/:splat 301\n")
    if dev_map != "-":
        kopieer(dev_map, uit_dev, dev=True)
        markeer_dev(uit_dev)
    else:
        os.makedirs(uit_dev)
        schrijf(os.path.join(uit_dev, "index.html"),
                '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>[dev] ik-oefen</title>'
                f'<p>Er staat nu niets op dev. De echte site is <a href="https://ik-oefen.nl/">ik-oefen.nl</a>.</p>\n')
    schrijf(os.path.join(uit_dev, "robots.txt"), "User-agent: *\nDisallow: /\n")
    schrijf(os.path.join(uit_dev, "_headers"), "/*\n  X-Robots-Tag: noindex\n")
    print("Klaar:", uit, "en", uit_dev)


if __name__ == "__main__":
    main()
