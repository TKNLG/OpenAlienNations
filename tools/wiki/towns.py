#!/usr/bin/env python3
"""Town screenshots for the wiki (input of portraits.py --towns): the remake running with the player's game.

  towns.py <server URL, e.g. http://127.0.0.1:8123/> <output folder>

Starts the campaign missions below, lets the town run for 900 ticks and saves t-<nation>.png at zoom 1.
Needs Python Playwright and Chromium, and a running server (node dist/server.mjs --game "<game folder>").
"""
import sys, os
from playwright.sync_api import sync_playwright

URL, OUT = sys.argv[1], sys.argv[2]
GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=GL)
    for c, m, dx, dy in (('amazons', 8, -1, -5), ('pimmons', 4, 0, -2), ('sajiki', 4, -1, -2)):
        pg = b.new_page(viewport={'width': 1800, 'height': 1000})
        pg.goto(f'{URL}?c={c}&m={m}&nobrief')
        pg.wait_for_function('window.anReady === true', timeout=90000)
        pg.add_style_tag(content='#help,#overlay,#fps,#status,#bar{display:none!important}')
        vw = pg.evaluate(f'''()=>{{const g=window.anGame,w=g.world;for(let i=0;i<900;i++)w.step();const t=w.economy.towns.find(t=>t.race===g.player);g.cam.x=t.x+({dx});g.cam.y=t.y+({dy});g.cam.zoom=1;return document.getElementById('view').getBoundingClientRect().width}}''')
        pg.wait_for_timeout(3000)
        pg.screenshot(path=os.path.join(OUT, f't-{c}.png'), clip={'x': 0, 'y': 0, 'width': vw, 'height': 1000})
        pg.close()
