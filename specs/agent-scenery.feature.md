# Feature: Seasonal scenery on the message box

Spec: `specs/agent-scenery.spec.ts` (`SEASONS`, `SEASON_CHOICES`, `SCENERY_STORAGE_KEYS`, `SCENERY_TEXT`,
`SCENERY_ROOM`, `SCENERY_MIN_PANEL_HEIGHT`, `SCENERY_REST_AFTER_MS`, `seasonOn`). Code:
`apps/desktop/src/renderer/scenery.ts` (the preference), `components/agent/scenery/` (the scenes and
what runs them), `settings-appearance.tsx`. Each scenario names its test.

The Agent Composer's message box carries a small living scene for the season. The owner picked the four
from twelve working options (`docs/plans/seasonal-message-box-mockup.html`, "On the box"):

| Season | Scene | At rest | Pointer | Each key | Send |
| --- | --- | --- | --- | --- | --- |
| Winter | Snowfall | Snow builds up on the box. A robin hops along it. | Brushes the snow off; it settles again. The robin flies off. | A puff of snow by the caret | The snow is shaken loose |
| Spring | Wildflowers | A garden, a bee and a butterfly. | Parts the stems. | A breath of wind; new flowers fill the gap as the message grows | A gust |
| Summer | Out sailing | A boat on a swell before a low sun. | Makes waves and spray. | A puff of wind for the boat | A long swell |
| Autumn | Leaf pile | Leaves gather on the box. A hedgehog hides in them. | Sweeps the leaves; the pile mends. The hedgehog ducks. | A few leaves jump | The pile scatters |

## Decisions
- **Original art, drawn in code.** Each scene is canvas 2D drawing written for frost: no picture, font or
  code from anywhere else (the clean-room rule in `CONTRIBUTING.md`). Its paint is the picture's own and is
  not a design token. Everything around it (the box, its text, its focus ring) still reads tokens.
- **Decoration only.** The canvases are hidden from assistive technology, take no focus and let every
  press through to what is under them. Nothing about the message box's behaviour depends on them.
- **Never over words.** The composer keeps `SCENERY_ROOM.low` clear above the box, the same in an empty chat
  and a conversation, so sending the first message moves nothing. In an empty chat the note under the
  starters follows them, instead of sitting at the thread's end, and the scene rises into the blank room
  left below it, to `SCENERY_ROOM.tall` at most. While it does, the line between the thread and the foot, which
  would cross it, isn't drawn. In a conversation the scene is a lower one that fits the strip. Where the foot
  scrolls (a low panel, a long message, an open tab menu) the strip scrolls with it, and the scene shows only what is
  left of it. Once the message scrolls in its field, nothing hangs over the box's top edge. A scene that loses room
  is drawn again in that same frame.
- **Two canvases.** The scene is over the panel, placed on the box by CSS anchor positioning, because the
  panel's foot scrolls and would clip art that rises out of it. Its light on the box's face is a
  second canvas under the box's words.
- **On, with an off switch.** App Settings › Appearance has a switch and a Season choice, chrome
  preferences kept as the theme is. Off, nothing of it is mounted, loaded or laid out.
- **Season by date.** Automatic uses meteorological seasons (March, June, September, December) from the
  computer's own date, half a year apart south of the equator. The computer's time zone says which half;
  frost asks for no location and sends nothing. The Season choice corrects a wrong guess.
- **Light on the machine.** Each season's drawing is a chunk loaded on demand. A scene draws at most about
  60 frames a second, and not at all once it rests or is out of sight.

## Preference
- **Scenario: scenery-on-until-turned-off** (`scenery.test.ts`) — With nothing stored, or something
  unreadable, the scenery is on and its season automatic. Turning it off, and a chosen season, survive a
  reload. Turning it off keeps the season for when it is back on. With storage denied the choice lasts the
  session.
- **Scenario: scenery-season-by-date** (`scenery.test.ts`) — Each month gives its meteorological season in
  the north and the opposite one in the south, from the first day of the month to its last. Every
  listed time zone is one the platform knows.
- **Scenario: scenery-settings** (`settings-scenery.test.ts`) — Appearance has a labelled switch with
  its help, on by default, and a labelled Season select of Automatic and the four seasons. Each applies at
  once to an open Agent Panel. The select is disabled while the scenery is off and keeps its value.

## The message box
- **Scenario: scenery-is-decoration** (`agent-scenery.test.ts`) — The composer mounts both canvases,
  hidden from assistive technology and out of the tab order. Off, and while a request waits for an answer,
  there are none. The field, its value, Send and focus are the same with and without.
- **Scenario: scenery-hears-the-message** (`agent-scenery.test.ts`) — A longer message is a key press to
  the scene, a shorter one is not, a started send is one send, and switching to a chat with a longer draft is
  none of them.
- **Scenario: scenery-draws-every-season** (`scenery-stage.test.ts`) — Every scene loads, runs through
  pointer sweeps, typing, sending, resizing and both themes at the panel's narrowest and widest, and never
  hands the canvas a number that isn't finite.
- **Scenario: scenery-room** (`scenery-stage.test.ts`) — In an empty chat the scene's room ends 12px short
  of the last words, between `SCENERY_ROOM.low` and `SCENERY_ROOM.tall`, and is measured again as the panel changes.
  With a notice above the box, or a conversation, it is `SCENERY_ROOM.low`, less what the foot has scrolled away.
- **Scenario: scenery-rests** (`scenery-stage.test.ts`) — `SCENERY_REST_AFTER_MS` after the last pointer
  move, key or focus in the chrome, the scene eases to a stop, asks for no more frames and stays drawn. The
  next one wakes it. A scene with no size (a short panel, forced colours, a hidden
  composer, a page in full screen over the panel), or scrolled out of its room, asks for none. No display
  draws it more than 60 times a second, but losing room it is drawn again at once.
- **Scenario: scenery-reduced-motion** (`scenery-stage.test.ts`) — Under reduced motion the scene is one
  still picture, drawn again only for a new size, room or theme.
- **Scenario: scenery-styles** (`agent-scenery-styles.test.ts`) — The stylesheet keeps the spec's room and
  panel height, lets presses through, and draws nothing under forced colours. With the light on the box's face, the
  placeholder takes `--text-muted`: over it `--text-faint` fell to 3.7:1 in Dark.

## In the app (Electron `agent-scenery.e2e.ts`)
- **Scenario: scenery-on-the-box** — In the built app, with the page's own CSP and no report from it, the scene
  is painted on the box's top edge and above it in every season. In both themes `--text-muted`, the box's quietest
  text, keeps 4.5:1 over the light on it. Presses above the box reach the thread.
- **Scenario: scenery-clear-of-the-thread** — In a conversation nothing is painted above the thread's end,
  as the message grows to several lines and back, and as a crowded foot scrolls. Nothing is painted over a
  message scrolled in its field. In an empty chat nothing is painted over the note, however
  low the window. Sending the first message doesn't move the box.
- **Scenario: scenery-setting-applies-and-stays** — Turned off in App Settings the scene goes at once and the
  room above the box with it. It stays off after a relaunch. A chosen season is the one drawn.
- **Scenario: scenery-gives-way** — In a panel lower than `SCENERY_MIN_PANEL_HEIGHT`, and in forced
  colours, there is no scene and no room kept for it.

The screenshot baseline turns the scenery off (`visual-baseline.feature.md`): it moves, and follows the date.
