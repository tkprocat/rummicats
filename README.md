# 🐾 Rummicats

Rummikub, but every tile is a cat. 2 to 4 players in the browser, rooms joined by a 4-letter code.

## Run it

Needs Node 18 or newer. No `npm install` needed, there are no dependencies.

```
node src/server.js
```

Open http://localhost:3000, create a room, and send the invite link to friends.
Friends on the same Wi-Fi can use `http://<your-computer's-IP>:3000`. To play over the
internet, deploy the folder to any Node host (Render, Railway, Fly.io…) or use a tunnel
like `npx localtunnel --port 3000`. Set `PORT` to change the port.
Start with `KAT_JOKE=1` (PowerShell: `$env:KAT_JOKE=1; node src/server.js`) and anyone who joins as "Kat" gets a
very special avatar.

## Docker

Every push to `main` publishes an image to the GitHub Container Registry (see `.github/workflows/build.yml`):

```
docker run -p 3000:3000 -v rummicats-data:/data ghcr.io/tkprocat/rummicats
```

After publishing, GitHub Actions keeps `latest` and the ten most recent previous builds tagged `sha-<commit>`.
Older commit tags expire, so keep a separate copy if you need a specific build for longer.
Pull requests from this repository preview the cleanup in the build summary.

Pass settings with `-e`, e.g. `-e KAT_JOKE=1`.

### Games survive restarts

Games in progress are saved to `/data` at the start of every turn, one file per room. After a restart or an update,
each game comes back at the start of the turn it was on: that player starts their turn again with a fresh timer once
someone has the room open,
and everyone's browser reconnects by itself. Rooms still in the lobby, finished games, and chat or avatar changes
made since the turn began are not kept.

Mount a named volume on `/data`, as above, so the saves outlive the container. Docker creates it the first time,
writable by the server. Without it games still survive `docker restart`, but not an update, which replaces the
container. With Docker Compose:

```yaml
services:
  web:
    image: ghcr.io/tkprocat/rummicats:latest
    init: true
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - rummicats-data:/data

volumes:
  rummicats-data:
```

Saving only happens when `DATA_DIR` is set; the image sets it to `/data`. To try it outside Docker, run
`DATA_DIR=./data npm start`. If a save file can't be read, that game is skipped with a warning and the rest load.

## Leaderboard

The lobby shows the **🏆 leaderboard**: the top 10 players of **this week**, **this month** or **all time** (switch
between them in the card; your choice is remembered), with games played, wins, total score and average score per
game. Weeks start on Monday and months on the 1st, at midnight Danish time; set `LEADERBOARD_TZ` to another
[IANA time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) (say `UTC`) to change that. Players are matched by name (ignoring capitals and spaces), so use the same name each time.
Only games with at least two people count; bots and players who left the name blank never get a row.
Scoring is standard Rummikub: the winner scores the points left in everyone else's paws, and everyone else loses
the points left in their own. When nobody can play, the lowest hand wins the difference to each other hand.

Results are kept with the saved games, in `results.jsonl` in `DATA_DIR` (one finished game per line, with the time it
was played). Without `DATA_DIR`, the leaderboard starts empty again after every restart.

Leaders wear a **crown** on their cat in every room (the player cards, the turn cat, chat, the win dialog and the
public rooms list): **gold** for the all-time #1, **silver** for this month's #1 and **bronze** for this week's #1.
Someone who leads more than one board wears only the highest, and a lower crown isn't passed down to the #2. The
crown sits on top of whatever extra the player picked, and goes when they lose the top spot. Crowns can't be picked
in the avatar editor, so a crown always means a leader. Like the leaderboard it goes by name, so it's a bit of fun
rather than proof; bots and players who left the name blank never wear one.

## Public and private rooms

Rooms are **🔒 private** by default: only people with the code or invite link can join. Switch the slider on the
lobby card to **🌍 Public** before creating a room (the choice is remembered in your browser), or let the host flip
the slider next to the room code at any time. Public rooms are listed in the lobby under **Public rooms**:
rooms waiting for players can be joined with one click (or watched once all 4 seats are taken), and public games in
progress can be watched. Any game in progress, public or private, can also be watched by anyone with its code or
invite link; a finished game can't be joined. A room is only listed while someone has it open, and the list
refreshes every few seconds.

## Bots and spectators

In the lobby, the host can fill empty seats with **🤖 bots** (✕ on a bot's chip removes it). Anyone in the lobby
can press **Watch instead** to give up their seat and spectate; the host stays host while watching, so for testing
you can watch 4 bots play each other. Spectators see the table and moves live, but no one's hand. A fifth person
joining a full room becomes a spectator, and so does anyone who joins once the game is running (with the code or
invite link, or from the public list).

**📴 Away players:** if a player has no page open when their turn comes (tab closed, connection lost), everyone
sees a 📴 countdown, and unless they come back within 20 seconds they draw a cat, which ends their turn (a pass when
the pile is empty). After 3 such draws in a row, their turns are skipped instead (no more cats) until they come back,
so a long absence can't drain the pile into paws nobody plays from. A refresh or a quick reconnect doesn't count. Nothing is drawn while nobody has the room open, so
an abandoned game just waits. `AWAY_DELAY_MS` changes the grace period.
An away player can come back any time while the game runs, from the same browser: reopening the tab or invite link,
or typing the code into **Join**, puts them back in their own seat with their paws (including any cats drawn while away).

Bots play on the server after a short pause (set `BOT_DELAY_MS`, default 1500, e.g. `BOT_DELAY_MS=200 node src/server.js`
to watch a fast game). They only see their own hand and the table, and their moves go through the same rule check as
everyone else's. They pause while nobody has the room open. The strategy is in `src/bot.js`: best combination of new sets
from its hand, adding cats to table sets, splitting long runs, and freeing wild cats. It doesn't do big table
rearrangements yet.

## Your cat

Tap the cat next to your name in the lobby (or your own cat on the player list during a game) to make your avatar:
ears, eyes, mouth, a coat pattern (tabby, tuxedo, Siamese points, calico, tortoiseshell, spotted, eye patch, split
face), an extra (bow, flower, glasses, bell collar) and colors from a curated palette. Breed presets fill in a
look in one tap, and 🎲 picks a random one. Your cat is saved in this browser (localStorage), and it shows on the
player list and next to your chat messages. Bots get a random cat. The server only accepts values from the lists in
`public/avatar.js`.

## Chat

Everyone in a room (players and spectators) can chat in the lobby and during the game. The chat panel sits on the
right and collapses to a 💬 tab that shows how many messages you haven't read; on wide screens it
starts open and remembers your choice, and on phones it always starts closed. Drag its left edge to make it wider or narrower (or focus the
edge and use the arrow keys, Shift for bigger steps); double-click the edge to reset. The width is remembered too.
The 😺 button opens an emoji picker (cats, faces, hands, fun, and your recently used ones). A message of only emoji is
shown big with no bubble, wrapping onto more lines when it is long. Messages are plain text, up to 200 characters (an emoji counts as one), and the server keeps the last 60
per room. Sending more than 5 messages in 5 seconds is refused.

A message with a **YouTube link** (`youtube.com/watch?v=…`, `youtu.be/…`, Shorts, with or without a start time) gets a
small ▶ card under it. Nothing is loaded from YouTube until you press it; then the video plays right in the chat,
from YouTube's privacy-enhanced `youtube-nocookie.com` player, for you only. Only the video id and start time are
taken from the message: the player address is always built by the page.

**Images and GIFs** can be sent with the 📎 button, by pasting one into the message box, or by dropping one on the
chat. PNG, JPEG, GIF and WebP are accepted, up to 4 MB each. GIFs are sent as they are, so they keep moving; other
images over 1280 px or 1 MB are scaled down in the browser first. The server checks each file by its bytes (never
SVG), reads its width and height from the file so the chat can save its space before it loads, and serves it only
to people in the room, with headers that stop a browser treating it as a page. Click an image to see it full size.
In a **public room**, other people's images start blurred with a 👀 Show image button. Your own images, and every
image in a private room, show right away. Images are kept in memory only, up to 30 MB per room (the oldest go first)
and only while their message is among the last 60. After a server restart the chat shows where each image was.

## The cats

Every tile is a cat with a number from 1 to 13. The 4 colors are fur colors: Ginger, Midnight,
Smoky and Pinky. Two rainbow **Wild** cats (★) are jokers.

## Rules

- Everyone starts with 14 cats. 106 tiles in total (2 of each cat in each color, plus 2 wilds).
- **Run**: 3+ cats of the same fur color with consecutive numbers (13 does not wrap to 1).
- **Group**: 3 or 4 cats with the same number, each a different color.
- **First meld**: your first play must be worth 30+ points (a cat is worth its number) using only cats from your paws.
- After that you can rearrange anything on the table, as long as every set is valid when you press Done and you played at least one cat.
- Each turn you either play at least one cat from your paws, or draw a cat. Drawing ends your turn.
- Optional turn timer (host picks 1, 2 or 3 minutes before starting). If time runs out your moves are undone and you draw a cat, or 3 cats if you left the table invalid.
- Optional idle timer (host picks 30 seconds to 5 minutes). Moving a cat restarts it; if you don't move one in time, your moves are undone and you draw a cat, as when the turn timer runs out. With an empty pile an idle turn counts as a pass. Bots never get one.
- Both timers pause while nobody has the room open, and carry on with the time that was left when someone comes back.
- The host's timer picks show up for everyone straight away under **📜 Rules** next to the invite link, along with these rules. Both countdowns show at the top right during a turn.
- When the pile is empty, you pass; if everyone passes, the lowest hand wins.
- First to empty their paws wins.

## How to play on screen
Your paws are a two-tier rack, like the real game: drag cats into any slot and leave gaps between bunches however you like (sort by color keeps each color together on one tier). Cats you play this turn leave a gap and go back to it if you take them back.
Tap cats to pick them up (as many as you like, e.g. a whole run or group; tap one again to put it back, Esc drops them all).
With a mouse, hold the left button and sweep across table cats to select or deselect them together. On your paws, hold briefly before sweeping; move immediately to rearrange a cat instead. A sweep stays within its starting table set or group of adjacent cats on one rack tier.
Then tap a gap in a set, the empty spot (new set), an empty slot on your rack, or the rack itself (only for cats you put down this turn).
To swap a wild cat on the table (after your first meld), pick up the cat it stands for and tap the wild cat: they trade places and the wild cat comes to your paws, picked up and ready to play in another set (you must play it that turn before Done).
Tap the draw pile to draw. Each player's chip shows their rack as face-down cats.
Choose Normal, Dark mode, Halloween, Christmas or New Year in the theme menu at the top right. Your browser remembers the choice.
In Christmas, click Santa to turn the sleigh around. In New Year, try the lobby kittens or the night sky.
During play, use the fireworks beside the title and game log. Three quick taps on the same firework launch a finale.
Fireworks are local to your browser and appear as still patterns with reduced motion.
Red sets are not valid yet. Undo move (or Ctrl+Z) steps back one move; Undo turn puts everything back. Other players watch your moves live.

## Tests

```
node --test
```

`test/replay.test.js` replays the first 22 turns of a real 3-player game (transcribed from a recording of the official Rummikub app) through the server's own move check, so rule changes that would reject a legal real-world move fail the test. It also checks that a few illegal moves are still refused.

## Files

- `src/server.js` handles startup, HTTP requests and Server-Sent Events.
- `src/rooms/` manages rooms, player views, turns and timers.
- `src/chat/` handles messages and sends chat events on the game stream.
- `src/storage.js` connects the game store in `src/persist.js` and the leaderboard.
- `src/bot.js`: the bots' strategy, `chooseMove(table, hand, hasMelded)`
- `src/leaderboard/`: scoring finished games and the standings (`score.js`), kept in `results.jsonl` (`index.js`)
- `src/openRooms/`: the public rooms listed in the lobby (`GET /api/rooms`)
- `src/chat/images/`: checking chat images and keeping them with their room (`POST /api/image`, `GET /chat-image`)
- `public/rules.js`: tile set and rule checks, shared by server and browser
- `public/chatLinks.js`: finds YouTube links in chat messages and builds the player address, shared by tests and browser
- `public/index.html`, `style.css`: the page and its look
- `public/js/`: the game client, as plain ES modules (no build step). `app.js` is the entry point: game state,
  moves and drawing the screen. The rest are self-contained pieces it imports:
  - `api.js`: the player's session and calls to the server
  - `rack.js`: rack slots and tiers, sliding cats into gaps, sort by color/number
  - `drag.js`: dragging cats around the rack
  - `art.js`: loads the SVG artwork and builds tiles and decorations from it
  - `theme.js` saves the theme choice and handles interactive decorations. `snow.js` and `sleigh.js` animate Christmas, and `fireworks.js` handles New Year.
  - `win.js`: the winner popup and confetti
  - `notify.js`: your-turn browser notifications
  - `leaderboard.js`: the lobby's leaderboard table
  - `openRooms.js`: the lobby's list of public rooms to join or watch
  - `chat.js`: the chat panel, its resizing and the emoji picker
  - `roomRules.js`: the 📜 Rules dropdown, with the timers picked for the room
  - `dom.js`: tiny shared helpers (`$`, settings storage)
- `public/art/*.svg`: the cats, kittens and holiday decorations, editable in any design tool (see `public/art/README.md`)
- `test/replay.test.js`: rule tests (Node's built-in test runner, no dependencies)
- `test/http.test.js`: malformed HTTP requests are refused without stopping the server
- `test/server.test.js`: checks that the server rejects malformed input from clients, plus the turn and idle timers
- `test/art.test.js`: artwork the page animates keeps its class names (Santa's sleigh)
- `test/turn-timers.test.js`: what a player draws when the turn or idle timer ends their turn, with either or both set
- `test/request-body.test.js`: characters split between network chunks, and bodies that are too big
- `test/bot.test.js`: bot strategy cases, plus 40 whole 4-bot games where every move must pass the rule check
- `test/leaderboard.test.js`: scoring, which games count, standings, saving, and the leaderboard endpoint
- `test/away.test.js`: away players drawing automatically, reconnecting in time, spectators coming and going, and timers pausing in an empty room
- `test/chat-links.test.js`: which YouTube links get a player, and the player address built from them
- `test/chat-events.test.js`: chat sent on its own over the event stream, never inside game updates
- `test/chat-panel.test.js`: whether the chat panel starts open, on wide screens and phones
- `test/chat-images.test.js`: chat images: which files count, uploading, fetching, and how long they're kept
- `test/rooms.test.js`: spectating, adding and removing bots, a 4-bot game played to the end, and chat
- `test/open-rooms.test.js`: public and private rooms, watching public games, and the public rooms endpoint

## License

MIT. See [LICENSE](LICENSE).
