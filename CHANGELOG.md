# Changelog

What changed for players in each release. Older releases: see the GitHub release pages.

## Unreleased

Saves from earlier versions keep loading.

### Enhanced Edition
- **Auto-scout:** a scout's info page has a new button with your nation's scout portrait, next to "go home". Click it and the scout explores on its own, like the computer players' scouts. It heads for the land your nation hasn't explored yet, nearest to your towns first, and doesn't pick spots in reach of hostile outposts it has seen (its way there can still pass them; if it gets attacked it flees and then carries on). Two scouts spread out. While it explores, the button has a frame in your nation's colour and the status line says "Exploring the land"; click the button again to stop it. Any other order (a move, go home, entering a building) ends it too. When everything in reach is explored, the scout keeps wandering to keep an eye on things. In multiplayer every player has it for their own scouts.
- **Silhouettes** (new option under Settings → Enhanced, off by default): units hidden behind buildings, trees, bushes and stones show the hidden part as a see-through silhouette in their nation's colour, so you can find lost workers and attack enemies behind buildings. A unit that is only partly hidden shows the silhouette only on the hidden part. Units standing in front of each other don't ghost through one another, and shadows don't count as cover. Clicking or right-clicking a silhouette reaches the unit behind the building. The silhouettes are drawn by the graphics card each frame; no extra pictures are made.

### Both editions
- **Edge scrolling with several monitors:** in full screen, pushing the mouse past the edge onto another monitor used to stop the scrolling. Now the view keeps scrolling in that direction, as in the original, where the mouse couldn't leave the screen. It stops when the mouse comes back, when you click on the other monitor, or when full screen ends.

## 0.6.1

A fix for players who added the Gold Edition's add-on files to a GOG copy of the game. Saves from earlier versions keep loading.

### Fixed
- **Add-on games on a GOG install with the add-on files copied in:** GOG sells only the base game, so players with the English or French GOG edition have copied the add-on files of a (German) Gold Edition into their game folder. In such an install, add-on games had no storage at all: town halls and warehouses held nothing, every delivery of wood, stone, food and other goods was lost, and the computer towns stopped building. Units also never wore paths, and merchants were missing their trader flag. Add-on games on such an install now play exactly like the Gold Edition. Real Gold Edition installs and base games are unchanged.
- **Saves of such games** get their towns' storage back when loaded, so a game where wood never went up can be continued.
- Tip for these installs: copy all the add-on files (`Addon.*`, `addon.wdb`, every `*AO.mdb` and `*AO.dvm`, the race folders' `AO.idb`), but keep your own `dv.odb`. Without `PimmonsAO.mdb` and `SajikisAO.mdb` those two add-on campaigns can't be started, and a missing map stops its mission.

## 0.6.0

The big one: the game now comes in two editions. **Classic** stays the faithful rebuild of the original, quirks included. The new **Enhanced Edition** adds a much smarter computer player, difficulty levels, peace time, new map types and a set of fixes and comfort features. On top of that: HD fonts, text and panels laid out exactly like the original, and a player wiki. Saves from earlier versions keep loading (as Classic games).

### Two editions
- A new first screen asks for the edition: **Classic** or **Enhanced Edition**. The main menu's quit button leads back to it.
- Saves, autosaves and campaign progress are kept per edition, and a save is listed only in its own edition. Saves from earlier versions belong to Classic.
- Multiplayer: a session runs in the host's edition, and the session list shows only the sessions of your edition.
- The comfort options under Settings → Enhanced (selection rings, smooth movement, cursor hints, mentor queue, smooth terrain) now belong to the Enhanced Edition. They are still off by default, and Classic always plays without them.
- The main menu picture got an "Enhanced Edition" plank in that edition, and in both editions a scrap of parchment that makes the board read "Open Alien Nations".

### Enhanced Edition: a smarter computer player
The Classic computer player is the original's, stalls and all. The Enhanced one keeps the original's build order as its backbone but fixes where it gets stuck or wastes:
- **Economy:** workshops pause while their goods aren't needed, goods are set aside for the next building, gatherers go wherever the resources are, and the size of each gathering crew follows what is actually short. Storehouses and outposts are built toward missing resources, sites are searched across the whole territory with the same placement test you have, every town keeps at least two builders (towns lend them to each other), and stuck construction sites are rebuilt. Research follows a priority order.
- **Iron like a player:** no more turning wood into iron. Iron comes only from mines and merchants.
- **Towns:** new towns are founded at well-chosen sites, but more slowly than before (a pause between foundings and a limit on towns per difficulty), and buildings are spaced like the original's instead of in an even grid. Watchtowers go to the border, spread out, facing unexplored and foreign land.
- **War:** every town keeps defenders according to its size and the threats it has seen. Beyond that, one field army gathers at a rally point and attacks only with a clear advantage, waits at a staging point until it is together, and retreats when the fight turns against it. While it grows, small raiding parties of two to four hunters or archers go after workers outside and construction sites (never towers, outposts or finished buildings), within a loss budget. Six personalities, from aggressive to builder, set how bold each nation is.
- **Islands (add-on):** computer armies that cross the water no longer get stuck at their own coast. A ship now takes only as many units as fit and the rest wait for the next trip, and only the units already on the target island attack. Island wars got noticeably bloodier as a result.
- **Diplomacy:** opinions of the other nations change with power, borders, attacks and time, so truces and wars come and go instead of settling for good.
- **Difficulty:** Easy, Normal and Hard in the world settings, for free play and multiplayer (missions play on Normal). Easy wants a bigger advantage and a larger army before it attacks, makes no main attack in the first 80 minutes, raids half as often and not before 50 minutes, and is more peaceful. Hard attacks with a smaller advantage, raids twice as often, is more warlike and founds new towns sooner. The economy is the same on every level.

### Enhanced Edition: rules and comfort
- **Peace time:** 5, 15, 30 or 60 minutes in the world settings. Nobody can attack another nation until it is over; hunters may still hunt animals. A countdown shows in the world view, and the attack cursor appears only for hunters.
- **Map types:** besides the classic map, **Lakes**, **Inland sea** and **Coasts**, with beaches along the shores and every start on the main land. With the Gold Edition's data, the **Seafaring** setting adds harbours, ships and the computer's navy to them.
- **Food:** one crop gives 4 food, and crops are only converted as far as the storehouse has room.
- **Larger selections:** up to 100 units at once. The group page scrolls.
- **Founding only on reachable land:** a founder can only found a town on the land it stands on. The original let founders found across narrow water. The founding marker turns red over land the founder can't reach.
- **Porters for scarce goods:** when only one unit of a good is in stock, one porter goes for it instead of a whole crowd that comes back empty and waits at the storehouse door. Short inputs reach workshops in a fraction of the time.
- **Foreign luxuries count as one need:** the luxury goods of the other nations, which you can only get by trade, now count together as a single open need for happiness instead of one each. A town with everything else in order reaches 83 happiness with 75 people or more (the original: 77). This applies to every town, yours and the computer's.
- **Needs page:** the explanation texts appear in their meaningful order. The original swaps two of them and never shows "your people are starving".
- **Research page:** stopping a project no longer clears another town's mark, the start and stop buttons no longer get stuck, a lost town releases its project, the list is always up to date, and every row shows the real price.
- **No more objects floating on the fog:** a tree, bush, stone or building standing behind a tall hill whose front you haven't explored yet showed on top of the black hill (the original draws every object over the ground). Such objects now stay hidden until the ground in front of them is explored. Units and ships are never hidden this way.
- **Selection rings:** centred on what is drawn, sized to each object, drawn on the ground under every object, in the nation's colour (Amazons red, Pimmons blue, Sajiki gold).

### Closer to the original (both editions)
- **Text layout:** fonts, spacing, word wrap, alignment and clipping now follow the original's rules exactly: lists, briefings, message boxes, the money counter, tooltips and the side panel's labels. Checked against the running original: the save list and the briefing text are pixel-identical.
- **Side panel:** the finance, needs and stock pages put every caption, value, bar and wish icon where the original does. The needs page shows at most four wishes, luxuries first.
- **Crops:** a growing crop shows its first growth frame until it ripens, then plays its growth animation once and shows its ripe picture (the Sajiki crops keep moving). Crops placed by a map start growing like freshly planted ones and nobody picks them automatically.
- **Research page:** lists only the inventions nobody of your nation has started and whose prerequisites are done, at the price the original shows (4 × the cost). The finance balance shows its sign.
- **Rubble:** a destroyed construction site leaves as much stone as had been delivered to it. Wood, iron and other goods at the site are lost.
- **Computer towns build their need buildings as in the original:** the tavern first, and they stop at two taverns, two news stands, one police station, one temple and one cultural building.
- **Smaller things:** the add-on fishing boats attack with their fishing animation; the market and harbour trade pages have no frame around the selected good; woodcutter trips have the original's timing; the computer player's site test is the original's; the research cursor starts at the top after loading.
- **English and French fonts:** HD text in the English and French editions is no longer scrambled (their font files hold some characters twice, and the last copy now wins as in the original).

### HD pack
- **HD fonts:** the four big fonts of the game, upscaled and traced into clean outlines, and a crisp version of the small menu font that keeps the original's weight and letter shapes.
- **Every edition:** HD versions of the English and French menu pictures, loading screen, race buttons and briefing pictures, and of the icons the Gold Edition redrew.
- The Pimmon watchtower's panel picture shows the tower at rest, as the original picture does.

### Wiki
- A player wiki in English, German and French: **https://tknlg.github.io/OpenAlienNations/**. It covers the nations, every building, unit and good, research, and guides on happiness, taxes and money, research, experience and both computer players. The computer players' numbers come straight from the game's code, so they stay up to date.

### Behind the scenes
- Work has started on an Enhanced computer player that plays by exactly the same rules as you: real happiness, no free food or goods, and only what it has seen with its own eyes. For now it can only be switched on in the benchmark tool, where it is measured before any of it reaches the game.

## 0.5.2

Game speed, cheats, edge scrolling and units that react to a lost target like in the original, plus fixes for the launcher on Windows. Saves from earlier versions keep loading.

### Closer to the original

**Units stop when their target is gone**
- When the building or unit a unit is heading for is destroyed, the unit now stops where it is (it finishes the step it is taking) instead of walking on to an empty spot. This covers builders, porters and deliveries, workers and trainees, town founders, farmers, police and escorts, units boarding a ship, diplomats, merchants, and units you sent somewhere with a right-click.
- A destroyed or demolished construction site sends its builders away within a few ticks (at the site's next 10-tick check, as in the original), and no new builder is called to it.

**Game speed**
- The original's three game speeds are back: **1** = normal, **2** = double, **3** = four times as fast. The original used F5 to F7, but browsers reserve those keys (F5 reloads the page). As in the original, nothing on screen shows the speed.
- In a multiplayer game only the host can change the speed, for everyone. A loaded game starts at normal speed.

**Zoom keys**
- **+** and **−** zoom in or out one step, and **Page Up** / **Page Down** jump to the closest or farthest zoom, as in the original. The mouse wheel still zooms too.

**Cheats**
- All twelve cheat words of the original work. Type them during the game: CASHCOW (+5000 money), RAIN, LUMBERJACK, STONEMASON, IRONMAN, IAMHUNGRY, WARTIME, CHOCO, JUICE, LOLLY (50 of the matching good each into your current town), MAGICEYE (fog of war off and back on) and WINNER (win the mission; not in free play).
- As in the original, cheats only work in single player.

**Edge scrolling**
- Moving the mouse to the edge of the screen scrolls the map, as in the original. This only happens while the game is full screen (the setting or the browser's F11), so the map does not run away while you move the mouse to another monitor in a window. As in the original, the bottom edge does not scroll over the side panel.

### Launcher and server
- **No administrator rights needed.** A game folder with entries your Windows user is not allowed to read (for example folders created by an installer running as administrator, broken shortcuts or junctions, or files locked by antivirus) used to stop the server, so it only worked when run as administrator. Such entries are now skipped and listed in the console with the reason, and a file that cannot be opened fails only that one request. The program writes only its own settings file in your user profile (`%APPDATA%\OpenAlienNations` on Windows).
- **Switching between installs:** after pointing the program at another install (for example from an English to a German one), the browser could keep playing cached files of the old one, such as English advisor speech with German texts. Game files are now always checked against the current install.
- **New start option `--verbose`** (or `AN_VERBOSE=1`): prints the settings file, the game and music folders and every game file the browser loads, with its full path. Useful when the wrong files seem to be used.

## 0.5.1

A small follow-up to 0.5.0.

- Trees now play their falling sound when they are cut down (the original's felling sound, as the tree starts to fall).
- The build menu no longer draws a frame around the building you are placing (the original has none).

## 0.5.0

A large fidelity release. The original's function names from the Mac version of the game were matched onto the PC executables, and every part of the game was audited against the original code: about 130 differences were found and fixed, so the default ("vanilla") mode plays much closer to the original. Saves from 0.4.0 keep loading.

### Closer to the original

**Walking and transport**
- Units now use the original path finder: they search from both ends at once, prefer worn paths and avoid slopes as in the original, re-plan up to 15 times and never walk towards an unreachable spot. The long-distance walking shortcuts of earlier versions are gone.
- Uphill steps take as long as in the original (uphill and downhill are not treated alike).
- Move orders: each unit gets its own cell around the click, as in the original; a unit already standing on the clicked cell stays, and repeating the same order does nothing.
- Porters: a porter who already carries the needed good goes straight to the destination; a store that has run out makes the transport fail and the need is re-filed; the leisure job uses the dispatcher's list of free porters; store, porter and worker distances are measured from the building's position; trainee requests follow the original order and timing.

**Economy and nature**
- Saplings grow as many steps as their tree sprite has growth frames (3 to 6), not always 5.
- Farmers: the crop type is decided when the farm sends the farmer out, the planting spot is searched around the chosen cell, and a farmer who finds no spot still walks out and back.
- Construction sites gain hit points and frames in the original steps (about 10 % slower than before for most buildings); training starts 1 tick after the order; workshops over-order materials like the original.
- Map buildings start with the original's occupancy count, so many shipped maps start with houses holding one resident more than their capacity.
- Smaller fixes: research selection and toggling, bank / laboratory / library checks use the town's first building of that type, tax income, finances, the town's happiness bonus.

**Combat, crime and social jobs**
- Ranged units use the original line of fire: their reach is lopsided (longer diagonally, shorter along one axis and uphill), and nobody shoots across the map edge.
- Buildings are found through any cell of their footprint (help, guards, outposts, priests and the computer players).
- Clicking the same attack, heal, harvest or go-to target again no longer restarts the order.
- A wounded priest on auto-heal heals himself first; the patrol button works like the original's.
- Diplomats: an offer is decided after the host embassy sends the diplomat out (about 100 ticks later than before), and recalling a diplomat from your last embassy can turn peace into war, exactly as in the original.
- Merchants: a war turns a merchant round mid-walk, a failed leg flips the route, and clicking a town redirects a running route.
- Scouts walk to random map cells with the original pauses; the attack job's firing-position search is the original's.

**Computer players**
- Raid armies keep their last candidates (soldiers before hunters) and keep fighting around a fallen target town; each think sends up to that many extra scouts exploring; new towns are founded with the original site search; intruders draw defenders in proportion to how often they move and strike; a computer town starts research as soon as its laboratory is active.
- (Kept deliberately: Pimmon and Sajiki computer towns react to a porter shortage like the Amazons. The original has a bug there that makes them stall.)

**Towns, goals and multiplayer**
- A multiplayer game is won once every other nation is dead (mission goals do not count in network games, as in the original).
- A nation is defeated when its last town is destroyed, not when it has no units left.
- Goals naming a city that does not exist are false; a mission without win goals is won at once.
- Units of a destroyed town move into the nearest town's houses right away.
- Towns can be renamed (the RENAME button works).

**Add-on (Gold Edition)**
- A transport takes 6 passengers when six or more queue at once, as in the original.
- Unloading goes through the normal leave routine with retries; a landing cell on coastal water works as in the original; docking and shipyard launches hold the ship for 35 ticks.
- Ships cut diagonal corners like units, so straits joined only at a corner are passable.
- Fishing: the catch and its random draws follow the original; right-clicking a fishing boat on a fish gives the original's useless endless harvest again (use a move order to fish, as in the original).

### HD graphics
- Settings → Graphics → **HD graphics** now has three levels:
  - **All** (default): HD menus and side panels, and every building icon rendered sharp from the game's own building sprites;
  - **Partly**: the same, but only the building icons that can be reproduced exactly; the others (22 Sajiki buildings drawn from another camera angle) stay original;
  - **Off**: the original art.
- Unit portraits show the game's own picture, smoothed.
- English and French players no longer get German pictures from the HD pack (the Amazons are dressed in those editions, and the English luxury good is a lollipop).
- A building portrait that cannot be loaded is generated from the building sprite and reported in the browser console.

### Languages
- Everything OpenAlienNations adds (settings, saves, multiplayer, free play, mission goals, hints and messages) is now in German, English or French, following the language of your game files. The launcher console also speaks French (`--lang fr`).
- French GOG installs start correctly (two font files they lack are no longer required).

### Saves
- Saves from 0.4.0 and earlier load and continue; they keep the fishing-boat behaviour they were saved with.
