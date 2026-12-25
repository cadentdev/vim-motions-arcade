# Arcade game ideas

**Status:** living document · started December 2026

The arcade is a set of small, stand-alone browser games. Each one borrows the
_idea_ of a classic arcade game, gives it a modern look, and is built so that
one specific vim skill is the winning strategy. The goal is muscle memory, and
the first audience is complete beginners.

The prototypes live in [`games/`](../games). They are separate from the
original game in `src/`, which stays as it is.

## Run the prototypes

```bash
npm install
npm run dev
```

Then open:

- `http://localhost:3000/games/` for the arcade lobby
- `http://localhost:3000/games/hop-count/` for Hop Count on its own page
- `http://localhost:3000/games/hop-count/?stage=6` to start on a given stage

There is no build step for the prototypes. Any static file server pointed at
`games/` also works.

## Design rules

1. **The playfield is a text buffer.** Games are monospace grids with a
   line-number gutter, so motions behave as they do in vim and the skill
   transfers to a real editor.
2. **The efficient motion must be the winning move.** If mashing `hjkl` still
   wins, nobody learns anything. Each game needs a mechanic that makes the
   target skill necessary. In Hop Count, firewalls cannot be walked on, so a
   count is the only way across.
3. **One shared engine, no other shared infrastructure.** Games share a key
   parser, a sound engine and a thin shell (status line, command line). No
   menus, saves or accounts.
4. **vim's own interface is the interface.** A status line shows the mode and
   file, pending keys appear where `showcmd` puts them, and errors read like
   vim's (`E492: Not an editor command`).
5. **Every screen can be quit with `:q` then `Enter`.** That leaves a game,
   and in the lobby it leaves the arcade. `ZZ` and `ZQ` work too. Always show
   the `Enter`: a beginner does not know a command needs it.
6. **Teach the home row.** Introduce keys one finger at a time, and name the
   finger. `:` is `Shift` + `;` under the right pinky, so Command mode comes
   early and keeps the hand in place.
7. **Arrow keys are off.** Pressing one plays a buzzer and shows which of
   `h j k l` to use instead.
8. **Sound on every action.** All audio is synthesized with Web Audio, so
   there are no asset files. Moves climb a scale, so a clean run plays a tune.
9. **Modern look.** Old arcade games are the inspiration for the mechanics,
   not the visuals: large display type, a small cast of colors, smooth motion.

## The games

Listed in teaching order. Hop Count and Ledge Runner are built.

| #   | Game             | Inspired by     | Skill                               |
| --- | ---------------- | --------------- | ----------------------------------- |
| 1   | Hop Count        | Frogger         | `h j k l`, counts, relative numbers |
| 2   | Pellet Maze      | Pac-Man         | `h j k l`, `w b e`                  |
| 3   | Ledge Runner     | side-scrollers  | `w e b`, `W E B`, `f t ; ,`         |
| 4   | Column Command   | Space Invaders  | `f F t T`, `0 ^ $`                  |
| 5   | Paragraph Plunge | descent games   | `{ }`, `Ctrl-d`, `Ctrl-u`, `%`      |
| 6   | Search & Destroy | Missile Command | `/ ? n N * #`                       |
| 7   | Delete Defense   | falling blocks  | `x dw dd D`, `.`                    |
| 8   | Bracket Blaster  | Bomberman       | text objects: `di(`, `ca"`, `dap`   |
| 9   | Waypoint Courier | delivery games  | marks and the jumplist              |

### 1. Hop Count (built)

Cross a busy file from one safe line to another. Roads carry moving tokens
(`null`, `TODO`, `=>`); touching one costs a life. The opening stages add one
finger at a time, so the right hand settles on the home row: index on `j`,
middle on `k`, ring on `l`, pinky on `;`.

| Stage | Keys               | Route                             | Teaches                                   |
| ----- | ------------------ | --------------------------------- | ----------------------------------------- |
| 1     | `j`, `:w`, `2j`    | straight down                     | Normal and Command mode, saving, one leap |
| 2     | `j` `h`            | top right to a pad at bottom left | the index finger's reach to `h`           |
| 3     | `h` `j` `k` `l`    | bottom left to a pad at top right | middle and ring fingers                   |
| 4     | all four           | across, a coin on every road      | the whole hand                            |
| 5     | + relative numbers | firewalls                         | reading the gutter: `3k`                  |
| 6     | all                | thicker firewalls                 | bigger counts                             |
| 7     | all                | an upright firewall               | sideways counts: `3h`                     |
| 8+    | all                | generated, faster each time       | speed                                     |

- **Every stage opens as a split.** A briefing window sits on top and an
  empty buffer below, so nobody can study the traffic first. `:new` then
  `Enter` opens the stage in the buffer and starts the clock.
- **Help is a window.** `:h` then `Enter` opens help in the top window, with
  the keys for that stage and where each finger rests. `:q` then `Enter`
  closes it, as in vim; `Esc` does not. Stage 1 always asks for `:h`
  first, and offers `:new` once help has been opened and closed.
- **Big prompts.** Stage 1 shows the keys to press in large keycaps at each
  new step (`:w` at the save gate, `2j` at the firewall), and the coach line
  becomes a callout that points at the command line.
- **Saving.** Every safe line between the two ends is a save gate. Nothing
  gets past it, on foot or by leap, until you save there with `:w` then
  `Enter`. Saving also sets the spot a hit sends you back to. On the last
  line it finishes the stage.
- **Modes.** Typing `:` tints the board, freezes the traffic and labels the
  screen COMMAND MODE. The stage clock keeps running, so a quick pinky earns a
  better time bonus.
- **Locked keys.** Keys a stage has not introduced are dimmed on the on-screen
  keyboard and answer with the stage that unlocks them.
- **Springs power leaps.** A vertical count such as `3k` needs a spring: a
  tile of yellow arrows on the line before each firewall. It carries exactly
  far enough to clear that firewall and is spent by one leap, so `9j` cannot
  skip a stage. Springs stay put, so a wasted leap can be recharged. Sideways
  counts need no spring. Stages 2 and 3 have no firewalls, because their
  one-way routes could strand a player who missed the spring.
- **Coins.** Every road has one coin worth 100, with 300 more for taking them
  all. In stages 1 to 3 the coins mark the route.
- **Scoring.** 20 for each new line landed on (leapt lines earn nothing) and
  100 a coin, counted up on the HUD as you go. Finishing a stage adds a small
  time bonus (100 in full for the first 15 seconds plus one per par key,
  then fading over 45 seconds, because some stages reward patience), a key bonus (300 at par, less 20 for each motion key over
  it) and 100 for a clean run. Par is about the fewest keys that take every
  coin, using counts for sideways runs. A tally card counts it all up and stays until `Enter` (or a minute
  passes). If the stage has been finished before, the card also shows the
  last score, how this one compares, and the best. The last row gives the
  most the stage can pay (every line, every coin, full bonuses) and how far
  off this run was; a run that reaches it is marked `★ perfect`.
- **Missed a coin.** On the early stages, where some keys are still locked,
  a coin you step past cannot be reached again. The moment that happens the
  board prompts `u` and the status line adds `:e!`, so undo is taught when
  the player wants it.
- **Undo.** `u` undoes everything since the last save: you are back on that
  line (or the first line, before any save) and the coins, score and key
  count since then are as they were. Lives lost stay lost and the clock keeps
  running. With nothing to undo it answers `Already at oldest change`.
- **Column ruler.** The bottom edge numbers the columns. From stage 2 it
  counts columns away from the player, ready to type as a count (`4h`);
  numbers past the longest count of 5 are dimmed.
- **Firewalls** cannot be stood on. A count is the only way across. While a
  count is pending, the board outlines where each direction would land.
- **Counts are capped at 5**, the thickest firewall plus one.
- **Stage 1 has free tries.** Lives start counting at stage 2.
- **Quitting follows vim's rule from stage 2.** `:q` refuses with
  `E37: No write since last change` if you have moved since your last save.
  `:wq` keeps your best score and quits; `:q!` quits and discards it.

Commands, each run with `Enter`: `:new`, `:w`, `:q`, `:wq`, `:q!`, `:h`,
`:e!` (reload the stage and play it again, during play or from the tally
card; after a game over it starts a new game), `:set relativenumber`,
`:set norelativenumber`, and `:set noerrorbells` / `:set errorbells` (or
`:set noeb` / `:set eb`, or `:set belloff=all` / `:set belloff=`) for sound
off and on. `ZZ` and `ZQ` work as in vim. `:music` toggles the music; it is
the one arcade-only command on show. `:restart` and `:mute` still work as
quiet aliases but are not taught, because vim has neither.

### 2. Pellet Maze

A maze made of words. `w`, `b` and `e` jump along a corridor and eat every
pellet on the way. Chasers move on a clock, so one `w` outruns them where
`llll` gets caught.

### 3. Ledge Runner (built)

One long line of text scrolls sideways. Words are ledges and spaces are
pits. The motions follow vim's own rules, so the level design is the lesson:
punctuation is a small stepping stone that `w` stops on and `W` flies over.

| Stage | Keys      | Layout                                  | Teaches                                 |
| ----- | --------- | --------------------------------------- | --------------------------------------- |
| 1     | `w`       | a coin on every first letter            | `w` lands on the start of the next word |
| 2     | `w` `e`   | hot first letters, coins on last ones   | `e` lands on the end of a word          |
| 3     | + `b`     | runs right to left, bugs on long words  | `b`, and timing a landing               |
| 4     | + `h` `l` | fetch a key from the far end, come home | `e` out, `b` back                       |
| 5     | same      | code, with punctuation stones           | what vim counts as a word; counts: `3w` |
| 6     | + `W E B` | punctuation burns                       | a WORD only ends at a space             |
| 7     | all       | right to left, punctuation burns        | `B`                                     |
| 8+    | all       | generated, longer and faster each time  | speed                                   |

- **Hazards.** Hot letters burn on landing, bugs pace along long words, and
  from stage 5 an eraser follows from behind and deletes the line. `h` and
  `l` work, but walking off a ledge is a fall.
- **Counts.** Small numbers over the next ledges say what to type before
  the jump key. A count only touches the letter it lands on, so `2w` clears
  a hot one.
- **Commands.** The same as Hop Count: `:new` opens the stage, `:w` on the
  last ledge finishes it (and on a green ledge sets a checkpoint), `u` goes
  back to the last save, `:e!` replays, `:q` quits.
- **Scoring.** 100 a coin and 300 for all of them, plus the key, time and
  clean-run bonuses and the maximum-score row from Hop Count. Par is the
  true fewest keys for the route, found by searching the line.
- **Not built yet.** `f t ; ,` long jumps, which were part of the first
  sketch, are left for a later stage or for Column Command.

### 4. Column Command

You sit on the bottom line and letters descend. `fq` slides you under the `q`
and fires; `;` fires at the next one. Shields make `t` (stop one short)
useful.

### 5. Paragraph Plunge

A tall file scrolls upward. Blank lines are floors: `}` drops to the next
one, and `Ctrl-d` is a risky half-page fall. Matched brackets are elevators
ridden with `%`.

### 6. Search & Destroy

Words fall toward your city. `/war` locks onto the nearest match, `n` and `N`
cycle targets, and `*` hits every copy of the word under the cursor.

### 7. Delete Defense

Lines of text descend with junk highlighted. Delete exactly the junk in the
fewest keys (`x`, `dw`, `D`, `dd`, `dt;`). Repeating the last edit with `.`
builds a combo.

### 8. Bracket Blaster

A code-shaped arena where enemies hide inside brackets and quotes. `di(`
clears the inside; `da(` takes the walls too.

### 9. Waypoint Courier

Deliveries across a large map. Set marks at depots (`ma`) and jump back
(`'a`); `Ctrl-o` retraces your steps.

## Code layout

```
games/
  index.html          lobby page
  lobby.js            the game picker (a vim buffer: j k gg G Enter :q)
  registry.js         the list of games; add a `load` function to make one playable
  shared/
    vim-keys.js       pure key parser: counts, motions, gg, ZZ, the : command line
    audio.js          synthesized sound effects and music
    arcade.js         shell: keyboard, status line, command line, screen switching
    arcade.css        design tokens and all styles
  hop-count/
    index.html        stand-alone page
    model.js          pure game rules (stages, traffic, moves)
    game.js           rendering, sound and input
tests/unit/arcade/    unit tests for the parser and the Hop Count model
```

### Adding a game

1. Create `games/<id>/model.js` with the rules as pure functions, and test it.
2. Create `games/<id>/game.js` exporting `create<Name>(host, api, params)`.
   It returns `{ onEvent, onCommand, setPaused, destroy }`. The shell sends it
   parsed vim events (`{ type: 'motion', key: 'j', count: 3 }`) and commands.
3. Handle `q` in `onCommand` by calling `api.exit()`. `setPaused(paused,
reason)` is called with reason `'command'` when the command line opens.
4. Add a `load` function to the game's entry in `registry.js`, and a
   stand-alone `index.html` beside the game.
5. If the game needs new motions, pass them to `VimKeys` in the shell.
