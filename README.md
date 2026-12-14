# OpenSight

OpenSight is a browser-based party game with Classic, Spotlight, Casino, Openbox, and
Confessions modes. Spotlight offers Coin Toss and Reputation types; Casino
includes separate Blackjack and Roulette activities. It uses PeerJS data connections for
peer-to-peer rooms and loads question pools from local JSON files.

Player text supports Unicode and emoji. The UI uses emoji sparingly and includes
system emoji font fallbacks for cards and other player-provided text. Browser
haptics are best-effort: a device's haptic hardware alone does not guarantee
that its browser exposes the Vibration API, and browser policies/settings may
still suppress vibration. iPhone browsers do not expose webpage haptics, so
Taptic Engine feedback requires a native iOS app or wrapper. On supported
browsers, open OpenSight's phone settings and use **Test vibration** to check
whether the browser accepts a request; the operating system may still suppress
it.

## Run

Serve this folder over HTTP or HTTPS, then open `index.html`. A static server is
required because the game fetches its question files; opening the HTML file
directly with `file://` will not work reliably. Use HTTPS when hosting for
Android: vibration and PWA installation require a secure context. `localhost`
is treated as secure only on the device running the server. UI sounds are
synthesized in the browser or played from local audio assets. Keep the `image/`
and `sounds/` asset folders alongside `index.html` when hosting the game.

On Android, open the HTTPS site in Chrome or Samsung Internet and use the
browser menu's **Install app** or **Add to Home screen** action. The manifest
opens the installed game in a standalone portrait window. Browser and system
settings still determine whether vibration is available; use **Test vibration**
in the phone settings to check the current device.

## File ownership

- `networking.js` owns PeerJS connections, player identity, reconnects, and
  transport-level messages. Connections enter the broadcast roster only after
  the host processes their player-identity JOIN handshake.
- `players.js` owns lobby roster rendering and player-list actions.
- `blackjack.js` owns the host-authoritative lobby Blackjack side game; private
  hands go only to their owners until the hand ends.
- `blackjack.css` owns the dedicated Blackjack screen and table layout.
- `roulette.js` owns the host-authoritative Casino Roulette game; bets and
  personal results are sent privately to each player.
- `roulette.css` owns the dedicated Roulette screen and betting table layout.
- `game.js` owns Classic Mode state, rounds, scoring, game-level messages, and
  notebook page turns that reveal the lobby and gameplay screens.
- `animations.js` and `animations.css` own shared animation playback, CSS
  keyframes and animation rules, and reduced-motion behavior.
- `sounds.js` owns synthesized UI audio, sampled effects, shared volume, and
  optional background music playback. Phone button taps use a quieter vibration
  effect, while the simulated camera plays the photo effect when it opens.
  Effects use Web Audio and request ambient mixing where supported; browser and
  operating-system support can still limit mixing with other audio.
- `socialModes.js` coordinates Confessions round state, PeerJS messages,
  timers, player roster, and scores.
- `confessions.js` and `reputation.js` own their mode-specific question and
  scoring rules. `cards.js` provides the shared card reveal.
- `gambling.js` owns Classic Mode slot rewards, lobby toggle synchronization,
  and the repeatable Casino phone slot machine.
- `gambling.css` owns the slot-machine lobby toggle and gambling screen styling.
- `coinMode.js` owns Spotlight type selection, Coin Toss and Reputation round
  state, private voting, phone rendering, and transitions.
- `openbox.js` owns Openbox round state, host-authoritative submissions and
  voting, scoring, and phase transitions; `openbox_questions.json` contains its
  Open Answer prompts and True/False statements.
- `cards.js` owns card and voting interactions.
- `buttons.js` owns shared button actions; `vibrations.js` owns haptic feedback,
  including safe delegated feedback for buttons and lobby controls.
- `phone.js` and `phone.css` own the simulated phone and its quick-setting
  controls; the controls never affect game or device settings. `phone.css` also
  styles the notebook cover and shared notebook-paper page surfaces.
- `theme.css` contains shared design tokens; `design-system.css` applies the
  common visual language, control styling, and contrast on top of the page- and
  component-specific styles.
- `questions.json` and `target_questions.json` are the Classic and Spotlight
  Coin Toss question pools.
- Classic category keys in `questions.json` match the lobby dropdown names:
  Party, Trouble, Spicy, Deep, Flirt, Trash, NSFW (adults only), and Mixed.
  Mixed is assembled from the other Classic pools.
- `social_questions.json` contains separate Confessions and Reputation
  questions, grouped by the existing category names.

Confessions selects a prompt from its own `classic`, `trouble`, `deep`, `trash`,
and adults-only `nsfw` categories in `social_questions.json`. The `nsfw`
prompts are suggestive but non-explicit and should only be used by consenting
adults; players can pass. Everyone sees the same question,
then privately chooses a subject and writes one response; the subject's name
replaces `[Subject]` or `{subject}` in that player's prompt. Once all responses
are submitted, the lobby sees each anonymous submission once in shuffled
order; everyone except its writer guesses both the writer and subject, with
the same player disallowed as both guesses. The final reveal uses the shared
Classic card pile to show each response, author, subject, and which players
guessed each correctly. Each correct guess awards one point.
Confession bots use category-specific responses and avoid repeating an answer
in a round while unused options remain. The queue is based on actual
submissions rather than fixed slots.

Reputation is a selectable Spotlight type alongside Coin Toss. It uses separate
`Who ...?` prompts from its own category arrays, including an adults-only
`nsfw` set. Voting and the results chart run inside the Spotlight phone app.
It excludes each voter from their own choices and keeps votes private until
the reveal. Correct Confessions writer/subject guesses and each Reputation
vote received add one point to the shared game scores. Both modes use their
own `nsfw` prompts rather than borrowing from the existing adult question
decks.

While waiting in the lobby, any player can open the separate Blackjack screen,
join or leave the table, and return to the lobby at any time. The first human
player seated becomes table lead and can deal when at least two participants
have joined; the lobby host alone can add or remove the Blackjack test bot.
Blackjack uses a shuffled 52-card deck, standard card values, and Aces counted
as 1 or 11. Players independently hit or stand; the closest total at or below
21 wins, with a two-card 21 beating other 21s and tied best hands sharing the
win. Hands stay private until everyone stands or busts, or the table lead ends
the hand. The screen's information button displays the complete rules.
Blackjack is a waiting-room activity and does not affect the
main game's score. The test bot is Blackjack-only and is not added to the main
game roster.
Casino Roulette is selected from the Casino lobby and uses a shared European
single-zero wheel with private bets and results. The host opens the table, every
participant locks their bets, and only then can the host spin. Players start
with 1,000 virtual credits; while bets are open, the phone lets players call
three repayable lenders or Admin at any balance, with Admin giving a free
reward after a three-second wall ad. Each contact can be called once per round.
The lobby's optional five-round deadline setting makes repayable loans due five
Roulette rounds after they are taken; overdue debt is paid from available
credits and new advances cover overdue loans first. With the setting off, loans
have no fixed deadline and are repaid from future winnings. Credits and loans
have no real-money value.
The game's regular test bots automatically spin, use any bonus spin, and only
begin writing after their spin sequence resolves.

Openbox supports Open Answer and True/False rounds. Open Answer prompts may use
one subject or a pair; the host never chooses the subjects. The game randomly
selects from the least-used players, with pair counts used to avoid repeatedly
choosing the same duo. True/False rounds use one subject, who writes a question
or statement and marks its true answer. Other players predict independently.
Correct predictions earn 1 point; a True/False subject earns 1 point for each
player fooled. In Open Answer, writers earn 1 point per distinct player who
chooses their answer. Reveals show answer authors and player votes, and scores
carry across rounds. Hosts choose the category, Openbox round type, and
answer/vote timers. Openbox uses the shared lobby round-limit presets. Open
Answer prompt pools are stored in `openbox_questions.json`; no external AI
service is used.

Open Answer question-bank entries can be plain strings for one subject. To
author a two-subject prompt, use an object such as
`{"text":"How would {subject} react if {other} asked them out?","subjectCount":2}`.
The game displays a personalized version for each subject and automatically
assigns the pair. True/False rounds do not use the question bank; the subject
writes a new question or statement each round.

In Classic Mode, a writer sees submitted cards only after submitting their own;
the host starts anonymous community voting when writing ends. The subject
receives the cards only after voting closes and sees the community favourite
only after choosing their own; community votes stay hidden until then, and each
eligible bot casts one vote. A card submitted after time expires gets a randomly
cycled timeout line and cannot be selected as either favourite.
The single community favourite is the uniquely highest-voted card; a tie means
there is no community favourite. Subject selection is randomized among the
least-selected players, with the remaining rounds distributed randomly.
The host can enable or disable the Classic Mode slot machine in the lobby.
When enabled, every round opens a full-screen slot machine before the writing
or subject screen appears for writers; the subject does not gamble. Writers can
start a spin or skip it; their writing timer starts after their last spin, with a
two-second result hold. The host rolls results; a reward requires three matching
symbols, with an 80% win chance per spin and a miss granting nothing. Rewards
are +15 seconds, Lucky Vote, 2x Points, and one bounded +1 Spin. The extra spin
has a 5% share of winning outcomes and cannot award another extra spin; 2x Points
also has a 5% share. Lucky Vote lets you vote for another player's card and
awards you 1 point for voting, whether or not that card becomes a favourite.
Players can never vote for their own card. The reels spin vertically, stop one
at a time on the host-selected symbols, and play a spin sound. 2x Points doubles
all points the player earns in that round. A blue dot marks your community vote
only on your own screen; other players' votes remain private. Community voting
still uses a long press on the centered card. A +15-second boost is banked up
to one charge, persists across rounds, and can be activated manually at any
time before submitting a card. The separate Casino-mode phone slot can be spun
repeatedly while the room is in its lobby. Spotlight's lobby type selector
chooses between Coin Toss and Reputation. Coin Toss uses balanced subject
selection. The subject chooses Heads or Tails privately before picking a target;
choosing a target starts the coin flip automatically on every phone, with a
phone notification naming the chosen player. A matching side protects the
prompt, while the other side reveals it. Coin Toss has no gambling and ends
without a points or winner board. Its Reputation type uses private votes and
awards 1 point per vote received. Voting and results are presented in the same
Spotlight phone app as the toss controls. Browser vibration is optional and may
be unavailable due to device or browser restrictions.
